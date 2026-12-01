import crypto from "crypto";
import { get as blobGet, put as blobPut } from "@vercel/blob";
import type {
  AccessPermissions,
  AccessRegistry,
  AccessVerifyResponse,
  RenterRecord,
} from "@/types/access";

const REGISTRY_BLOB_PATH = "solicitsched-admin/registry.json";
const REDIS_REGISTRY_KEY = "solicitsched:access:registry:v1";

declare global {
  var __solicitschedRegistry: AccessRegistry | undefined;
}

function getTodayYMD(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultRegistry(): AccessRegistry {
  return {
    lockEnabled: true,
    renters: [],
    updatedAt: new Date().toISOString(),
  };
}

export function detectStorageBackend(): "redis" | "blob" | "memory" {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    return "redis";
  }
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return "blob";
  }
  return "memory";
}

export function getConfiguredAdminKey(): string | null {
  const envKey = process.env.ADMIN_ACCESS_KEY?.trim();
  if (envKey) return envKey;
  if (process.env.NODE_ENV !== "production" && process.env.VERCEL !== "1") {
    return "admin-dev";
  }
  return null;
}

export function isAdminKeyValid(candidate: string | null | undefined): boolean {
  const expected = getConfiguredAdminKey();
  if (!expected || !candidate) return false;
  const a = Buffer.from(candidate.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function generateAccessCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = (len: number) =>
    Array.from(crypto.randomBytes(len))
      .map((b) => chars[b % chars.length])
      .join("");
  return `SOL-${part(4)}-${part(4)}`;
}

export function parseDeviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return "Unknown";
  const ua = userAgent.toLowerCase();
  if (ua.includes("iphone")) return "iPhone";
  if (ua.includes("ipad")) return "iPad";
  if (ua.includes("android")) return "Android";
  if (ua.includes("macintosh") || ua.includes("mac os")) return "Mac";
  if (ua.includes("windows")) return "Windows";
  return "Browser";
}

async function readFromRedis(): Promise<AccessRegistry | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL!;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  const res = await fetch(`${url}/get/${encodeURIComponent(REDIS_REGISTRY_KEY)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: string | null };
  if (!data.result) return null;
  return JSON.parse(data.result) as AccessRegistry;
}

async function writeToRedis(reg: AccessRegistry): Promise<void> {
  const url = process.env.UPSTASH_REDIS_REST_URL!;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  await fetch(`${url}/set/${encodeURIComponent(REDIS_REGISTRY_KEY)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(JSON.stringify(reg)),
  });
}

async function readFromBlob(): Promise<AccessRegistry | null> {
  try {
    const res = await blobGet(REGISTRY_BLOB_PATH, {
      access: "private",
      useCache: false,
    });
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    const text = await new Response(res.stream).text();
    if (!text) return null;
    return JSON.parse(text) as AccessRegistry;
  } catch {
    return null;
  }
}

async function writeToBlob(reg: AccessRegistry): Promise<void> {
  await blobPut(REGISTRY_BLOB_PATH, JSON.stringify(reg), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

export async function loadAccessRegistry(): Promise<AccessRegistry> {
  const backend = detectStorageBackend();
  let loaded: AccessRegistry | null = null;

  if (backend === "redis") {
    loaded = await readFromRedis();
  } else if (backend === "blob") {
    loaded = await readFromBlob();
  } else {
    loaded = globalThis.__solicitschedRegistry ?? null;
  }

  if (!loaded) {
    const init = defaultRegistry();
    if (backend === "memory") globalThis.__solicitschedRegistry = init;
    return init;
  }

  return {
    lockEnabled: typeof loaded.lockEnabled === "boolean" ? loaded.lockEnabled : true,
    renters: Array.isArray(loaded.renters) ? loaded.renters : [],
    updatedAt: loaded.updatedAt || new Date().toISOString(),
  };
}

export async function saveAccessRegistry(reg: AccessRegistry): Promise<void> {
  const updated: AccessRegistry = {
    ...reg,
    updatedAt: new Date().toISOString(),
  };
  const backend = detectStorageBackend();

  if (backend === "redis") {
    await writeToRedis(updated);
  } else if (backend === "blob") {
    await writeToBlob(updated);
  } else {
    globalThis.__solicitschedRegistry = updated;
  }
}

function normalizeRenterDailyCounter(renter: RenterRecord, today: string): RenterRecord {
  if (renter.stats.todayDate === today) return renter;
  return {
    ...renter,
    stats: {
      ...renter.stats,
      todayDate: today,
      todayScans: 0,
    },
  };
}

function computePermissions(renter: RenterRecord, today: string): AccessPermissions {
  const r = normalizeRenterDailyCounter(renter, today);
  const remDaily =
    r.maxScansDaily !== null ? Math.max(0, r.maxScansDaily - r.stats.todayScans) : null;
  const remTotal =
    r.maxScansTotal !== null ? Math.max(0, r.maxScansTotal - r.stats.totalScans) : null;
  return {
    allowAI: r.allowAI,
    allowExport: r.allowExport,
    scansRemainingToday: remDaily,
    scansRemainingTotal: remTotal,
  };
}

export async function verifyAndTouchAccess(params: {
  code?: string | null;
  adminKey?: string | null;
  userAgent?: string | null;
  countSession?: boolean;
}): Promise<AccessVerifyResponse> {
  const adminValid =
    isAdminKeyValid(params.adminKey) || isAdminKeyValid(params.code);

  const registry = await loadAccessRegistry();

  if (adminValid) {
    return {
      valid: true,
      role: "admin",
      lockEnabled: registry.lockEnabled,
      renterName: "Owner (Admin)",
      permissions: {
        allowAI: true,
        allowExport: true,
        scansRemainingToday: null,
        scansRemainingTotal: null,
      },
    };
  }

  // If private lock is disabled, visitors can access freely
  if (!registry.lockEnabled) {
    return {
      valid: true,
      role: "open",
      lockEnabled: false,
      permissions: {
        allowAI: true,
        allowExport: true,
        scansRemainingToday: null,
        scansRemainingTotal: null,
      },
    };
  }

  const cleanCode = (params.code || "").trim().toUpperCase();
  if (!cleanCode) {
    return {
      valid: false,
      role: "renter",
      lockEnabled: true,
      reason: "missing",
      message: "Invite code required. Ask the owner for an access link or code.",
      permissions: {
        allowAI: false,
        allowExport: false,
        scansRemainingToday: 0,
        scansRemainingTotal: 0,
      },
    };
  }

  const idx = registry.renters.findIndex(
    (r) => r.accessCode.trim().toUpperCase() === cleanCode
  );
  if (idx === -1) {
    return {
      valid: false,
      role: "renter",
      lockEnabled: true,
      reason: "invalid",
      message: "Invalid access code. Please check your code or contact the owner.",
      permissions: {
        allowAI: false,
        allowExport: false,
        scansRemainingToday: 0,
        scansRemainingTotal: 0,
      },
    };
  }

  const today = getTodayYMD();
  const renter = normalizeRenterDailyCounter(registry.renters[idx], today);

  if (!renter.active) {
    return {
      valid: false,
      role: "renter",
      lockEnabled: true,
      renterName: renter.name,
      reason: "inactive",
      message: "Your access has been deactivated by the owner.",
      permissions: {
        allowAI: false,
        allowExport: false,
        scansRemainingToday: 0,
        scansRemainingTotal: 0,
      },
    };
  }

  if (renter.expiresAt && today > renter.expiresAt) {
    return {
      valid: false,
      role: "renter",
      lockEnabled: true,
      renterName: renter.name,
      expiresAt: renter.expiresAt,
      reason: "expired",
      message: `Your access expired on ${renter.expiresAt}. Contact the owner to renew.`,
      permissions: {
        allowAI: false,
        allowExport: false,
        scansRemainingToday: 0,
        scansRemainingTotal: 0,
      },
    };
  }

  // Update lightweight presence / session counter
  const nowISO = new Date().toISOString();
  const updatedRenter: RenterRecord = {
    ...renter,
    stats: {
      ...renter.stats,
      totalSessions: renter.stats.totalSessions + (params.countSession ? 1 : 0),
      lastActiveAt: nowISO,
      lastDevice: parseDeviceLabel(params.userAgent),
    },
  };
  registry.renters[idx] = updatedRenter;
  await saveAccessRegistry(registry);

  return {
    valid: true,
    role: "renter",
    lockEnabled: true,
    renterName: updatedRenter.name,
    planLabel: updatedRenter.planLabel,
    expiresAt: updatedRenter.expiresAt,
    permissions: computePermissions(updatedRenter, today),
  };
}

/**
 * Checks whether a caller can run an AI scan and increments scan counters if allowed.
 * Returns { allowed: true } or { allowed: false, status, error }.
 */
export async function authorizeAndRecordAIScan(params: {
  code?: string | null;
  adminKey?: string | null;
  userAgent?: string | null;
  increment?: boolean;
}): Promise<{ allowed: true } | { allowed: false; status: number; error: string }> {
  if (isAdminKeyValid(params.adminKey) || isAdminKeyValid(params.code)) {
    return { allowed: true };
  }

  const registry = await loadAccessRegistry();
  if (!registry.lockEnabled) {
    return { allowed: true };
  }

  const cleanCode = (params.code || "").trim().toUpperCase();
  if (!cleanCode) {
    return {
      allowed: false,
      status: 403,
      error: "Access code required to use AI scanning.",
    };
  }

  const idx = registry.renters.findIndex(
    (r) => r.accessCode.trim().toUpperCase() === cleanCode
  );
  if (idx === -1) {
    return { allowed: false, status: 403, error: "Invalid access code." };
  }

  const today = getTodayYMD();
  const renter = normalizeRenterDailyCounter(registry.renters[idx], today);

  if (!renter.active) {
    return {
      allowed: false,
      status: 403,
      error: "Your access has been deactivated by the owner.",
    };
  }
  if (renter.expiresAt && today > renter.expiresAt) {
    return {
      allowed: false,
      status: 403,
      error: `Your rental access expired on ${renter.expiresAt}.`,
    };
  }
  if (!renter.allowAI) {
    return {
      allowed: false,
      status: 403,
      error: "AI scanning is restricted for your account by the owner.",
    };
  }
  if (renter.maxScansDaily !== null && renter.stats.todayScans >= renter.maxScansDaily) {
    return {
      allowed: false,
      status: 429,
      error: `Daily AI scan limit (${renter.maxScansDaily}/day) reached.`,
    };
  }
  if (renter.maxScansTotal !== null && renter.stats.totalScans >= renter.maxScansTotal) {
    return {
      allowed: false,
      status: 429,
      error: `Total AI scan quota (${renter.maxScansTotal}) reached.`,
    };
  }

  if (params.increment !== false) {
    const nowISO = new Date().toISOString();
    registry.renters[idx] = {
      ...renter,
      stats: {
        ...renter.stats,
        totalScans: renter.stats.totalScans + 1,
        todayScans: renter.stats.todayScans + 1,
        lastActiveAt: nowISO,
        lastDevice: parseDeviceLabel(params.userAgent),
      },
      updatedAt: nowISO,
    };
    await saveAccessRegistry(registry);
  }

  return { allowed: true };
}

export async function trackRenterUsageEvent(params: {
  code?: string | null;
  event: "export";
  userAgent?: string | null;
}): Promise<void> {
  const cleanCode = (params.code || "").trim().toUpperCase();
  if (!cleanCode) return;
  const registry = await loadAccessRegistry();
  const idx = registry.renters.findIndex(
    (r) => r.accessCode.trim().toUpperCase() === cleanCode
  );
  if (idx === -1) return;
  const today = getTodayYMD();
  const renter = normalizeRenterDailyCounter(registry.renters[idx], today);
  const nowISO = new Date().toISOString();

  registry.renters[idx] = {
    ...renter,
    stats: {
      ...renter.stats,
      totalExports: renter.stats.totalExports + (params.event === "export" ? 1 : 0),
      lastActiveAt: nowISO,
      lastDevice: parseDeviceLabel(params.userAgent),
    },
  };
  await saveAccessRegistry(registry);
}
