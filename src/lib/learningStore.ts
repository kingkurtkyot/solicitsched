import crypto from "crypto";
import { detectStorageBackend, readJsonKV, writeJsonKV } from "@/lib/kvStore";
import type { Correction } from "@/types/models";

export interface RootLearningPool {
  enabled: boolean;
  corrections: Correction[];
  totalContributions: number;
  updatedAt: string;
}

export type RootCorrectionInput = Omit<
  Correction,
  "id" | "createdAt" | "updatedAt" | "count"
>;

const ROOT_LEARNING_KV_OPTIONS = {
  redisKey: "solicitsched:learning:root:v1",
  blobPath: "solicitsched-admin/learning.json",
  memoryKey: "rootLearningPool",
};

const MAX_ROOT_CORRECTIONS = 200;

// Exclude sensitive payment fields from shared cross-account learning
const ALLOWED_SHARED_FIELDS = new Set([
  "kind",
  "title",
  "category",
  "organizerName",
  "startISO",
  "endISO",
  "venue",
  "address",
  "fees",
  "rsvpDeadlineISO",
  "dressCode",
  "requirements",
]);

function defaultPool(): RootLearningPool {
  return {
    enabled: true,
    corrections: [],
    totalContributions: 0,
    updatedAt: new Date().toISOString(),
  };
}

function redactSensitiveText(text: string | null | undefined, maxLen: number): string {
  if (!text) return "";
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/(?:\+?\d[\d\s\-()]{6,}\d)/g, "[phone]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeRootCorrectionInput(
  raw: Partial<RootCorrectionInput>
): RootCorrectionInput | null {
  const field = typeof raw.field === "string" ? raw.field.trim() : "";
  if (!ALLOWED_SHARED_FIELDS.has(field)) return null;

  const aiValue = redactSensitiveText(raw.aiValue, 120);
  const correctedValue = redactSensitiveText(raw.correctedValue, 120);
  if (!aiValue && !correctedValue) return null;
  if (aiValue.toLowerCase() === correctedValue.toLowerCase()) return null;

  const groupName = redactSensitiveText(raw.groupName, 60) || null;
  const organizerName = redactSensitiveText(raw.organizerName, 60) || null;
  const context = redactSensitiveText(raw.context, 90) || null;

  return {
    field,
    aiValue: aiValue || "(empty)",
    correctedValue: correctedValue || "(empty)",
    groupId: null,
    groupName,
    organizerName,
    context,
  };
}

function correctionSignature(c: {
  field: string;
  aiValue: string;
  correctedValue: string;
  groupName?: string | null;
  organizerName?: string | null;
}): string {
  return [
    c.field.toLowerCase().trim(),
    c.aiValue.toLowerCase().trim(),
    c.correctedValue.toLowerCase().trim(),
    (c.groupName || "").toLowerCase().trim(),
    (c.organizerName || "").toLowerCase().trim(),
  ].join("::");
}

export async function loadRootLearningPool(): Promise<RootLearningPool> {
  const loaded = await readJsonKV<RootLearningPool>(ROOT_LEARNING_KV_OPTIONS);
  if (!loaded) {
    const init = defaultPool();
    if (detectStorageBackend() === "memory") {
      await writeJsonKV({ ...ROOT_LEARNING_KV_OPTIONS, value: init });
    }
    return init;
  }
  return {
    enabled: typeof loaded.enabled === "boolean" ? loaded.enabled : true,
    corrections: Array.isArray(loaded.corrections) ? loaded.corrections : [],
    totalContributions:
      typeof loaded.totalContributions === "number" ? loaded.totalContributions : 0,
    updatedAt: loaded.updatedAt || new Date().toISOString(),
  };
}

export async function saveRootLearningPool(pool: RootLearningPool): Promise<RootLearningPool> {
  const updated: RootLearningPool = {
    ...pool,
    updatedAt: new Date().toISOString(),
  };
  await writeJsonKV({
    ...ROOT_LEARNING_KV_OPTIONS,
    value: updated,
  });
  return updated;
}

export async function contributeRootCorrections(
  entries: Array<Partial<RootCorrectionInput>>,
  options?: { force?: boolean }
): Promise<{ pool: RootLearningPool; savedCount: number }> {
  const pool = await loadRootLearningPool();
  if (!pool.enabled && !options?.force) {
    return { pool, savedCount: 0 };
  }

  const now = new Date().toISOString();
  const bySig = new Map<string, Correction>();
  for (const existing of pool.corrections) {
    bySig.set(correctionSignature(existing), { ...existing });
  }

  let savedCount = 0;
  for (const raw of entries.slice(0, 30)) {
    const clean = sanitizeRootCorrectionInput(raw);
    if (!clean) continue;

    const sig = correctionSignature(clean);
    const existing = bySig.get(sig);
    if (existing) {
      existing.count += 1;
      existing.updatedAt = now;
      if (clean.context && !existing.context) {
        existing.context = clean.context;
      }
      bySig.set(sig, existing);
    } else {
      bySig.set(sig, {
        ...clean,
        id: crypto.randomUUID(),
        count: 1,
        createdAt: now,
        updatedAt: now,
      });
    }
    savedCount += 1;
  }

  if (savedCount === 0) {
    return { pool, savedCount: 0 };
  }

  const sorted = Array.from(bySig.values())
    .sort((a, b) => {
      if (a.count !== b.count) return b.count - a.count;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, MAX_ROOT_CORRECTIONS);

  const savedPool = await saveRootLearningPool({
    ...pool,
    corrections: sorted,
    totalContributions: pool.totalContributions + savedCount,
  });
  return { pool: savedPool, savedCount };
}

export async function toggleRootLearningEnabled(
  enabled: boolean
): Promise<RootLearningPool> {
  const pool = await loadRootLearningPool();
  return saveRootLearningPool({ ...pool, enabled });
}

export async function deleteRootCorrectionById(
  id: string
): Promise<RootLearningPool> {
  const pool = await loadRootLearningPool();
  return saveRootLearningPool({
    ...pool,
    corrections: pool.corrections.filter((c) => c.id !== id),
  });
}

export async function clearAllRootCorrections(): Promise<RootLearningPool> {
  const pool = await loadRootLearningPool();
  return saveRootLearningPool({
    ...pool,
    corrections: [],
  });
}
