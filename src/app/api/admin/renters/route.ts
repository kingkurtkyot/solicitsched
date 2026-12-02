import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  detectStorageBackend,
  generateAccessCode,
  isAdminKeyValid,
  loadAccessRegistry,
  saveAccessRegistry,
} from "@/lib/accessStore";
import type { RenterRecord } from "@/types/access";

export const runtime = "nodejs";
export const maxDuration = 30;

function summarizeStats(renters: RenterRecord[]) {
  const today = new Date().toISOString().slice(0, 10);
  let activeRenters = 0;
  let inactiveRenters = 0;
  let expiredRenters = 0;
  let totalScans = 0;
  let todayScans = 0;
  let totalExports = 0;
  let totalSessions = 0;

  for (const r of renters) {
    const isExpired = Boolean(r.expiresAt && today > r.expiresAt);
    if (!r.active) inactiveRenters += 1;
    else if (isExpired) expiredRenters += 1;
    else activeRenters += 1;

    totalScans += r.stats.totalScans;
    if (r.stats.todayDate === today) {
      todayScans += r.stats.todayScans;
    }
    totalExports += r.stats.totalExports;
    totalSessions += r.stats.totalSessions;
  }

  return {
    totalRenters: renters.length,
    activeRenters,
    inactiveRenters,
    expiredRenters,
    totalScans,
    todayScans,
    totalExports,
    totalSessions,
  };
}

function unauthorizedResponse() {
  return NextResponse.json(
    { error: "Unauthorized. Valid Admin key required." },
    { status: 401 }
  );
}

export async function GET(req: NextRequest) {
  if (!isAdminKeyValid(req.headers.get("x-admin-key"))) {
    return unauthorizedResponse();
  }
  const registry = await loadAccessRegistry();
  return NextResponse.json({
    registry,
    summary: summarizeStats(registry.renters),
    storageBackend: detectStorageBackend(),
  });
}

export async function POST(req: NextRequest) {
  if (!isAdminKeyValid(req.headers.get("x-admin-key"))) {
    return unauthorizedResponse();
  }

  const body = (await req.json()) as {
    action?: "toggleLock" | "createRenter";
    lockEnabled?: boolean;
    name?: string;
    contact?: string;
    planLabel?: string;
    notes?: string;
    expiresAt?: string | null;
    allowAI?: boolean;
    allowFallbackAI?: boolean;
    allowExport?: boolean;
    maxScansTotal?: number | null;
    maxScansDaily?: number | null;
    accessCode?: string;
  };

  const registry = await loadAccessRegistry();

  if (body.action === "toggleLock") {
    registry.lockEnabled = Boolean(body.lockEnabled);
    await saveAccessRegistry(registry);
    return NextResponse.json({
      registry,
      summary: summarizeStats(registry.renters),
      storageBackend: detectStorageBackend(),
    });
  }

  const name = (body.name || "").trim();
  if (!name) {
    return NextResponse.json({ error: "Renter name is required." }, { status: 400 });
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const code = (body.accessCode || generateAccessCode()).trim().toUpperCase();

  if (registry.renters.some((r) => r.accessCode.toUpperCase() === code)) {
    return NextResponse.json(
      { error: "Access code already exists. Choose a different code." },
      { status: 409 }
    );
  }

  const newRenter: RenterRecord = {
    id: crypto.randomUUID(),
    name,
    contact: body.contact?.trim() || null,
    planLabel: body.planLabel?.trim() || null,
    notes: body.notes?.trim() || null,
    accessCode: code,
    active: true,
    expiresAt: body.expiresAt || null,
    allowAI: body.allowAI !== false,
    allowFallbackAI: body.allowFallbackAI !== false,
    allowExport: body.allowExport !== false,
    maxScansTotal:
      typeof body.maxScansTotal === "number" && body.maxScansTotal > 0
        ? body.maxScansTotal
        : null,
    maxScansDaily:
      typeof body.maxScansDaily === "number" && body.maxScansDaily > 0
        ? body.maxScansDaily
        : null,
    stats: {
      totalScans: 0,
      todayScans: 0,
      todayDate: today,
      totalExports: 0,
      totalSessions: 0,
      lastActiveAt: null,
      lastDevice: null,
    },
    createdAt: now,
    updatedAt: now,
  };

  registry.renters.unshift(newRenter);
  await saveAccessRegistry(registry);

  return NextResponse.json({
    renter: newRenter,
    registry,
    summary: summarizeStats(registry.renters),
    storageBackend: detectStorageBackend(),
  });
}

export async function PATCH(req: NextRequest) {
  if (!isAdminKeyValid(req.headers.get("x-admin-key"))) {
    return unauthorizedResponse();
  }

  const body = (await req.json()) as {
    id?: string;
    name?: string;
    contact?: string | null;
    planLabel?: string | null;
    notes?: string | null;
    active?: boolean;
    expiresAt?: string | null;
    allowAI?: boolean;
    allowFallbackAI?: boolean;
    allowExport?: boolean;
    maxScansTotal?: number | null;
    maxScansDaily?: number | null;
    resetStats?: boolean;
    regenerateCode?: boolean;
  };

  if (!body.id) {
    return NextResponse.json({ error: "Missing renter id." }, { status: 400 });
  }

  const registry = await loadAccessRegistry();
  const idx = registry.renters.findIndex((r) => r.id === body.id);
  if (idx === -1) {
    return NextResponse.json({ error: "Renter not found." }, { status: 404 });
  }

  const cur = registry.renters[idx];
  const today = new Date().toISOString().slice(0, 10);

  const updated: RenterRecord = {
    ...cur,
    name: body.name !== undefined ? body.name.trim() || cur.name : cur.name,
    contact: body.contact !== undefined ? body.contact : cur.contact,
    planLabel: body.planLabel !== undefined ? body.planLabel : cur.planLabel,
    notes: body.notes !== undefined ? body.notes : cur.notes,
    active: body.active !== undefined ? body.active : cur.active,
    expiresAt: body.expiresAt !== undefined ? body.expiresAt : cur.expiresAt,
    allowAI: body.allowAI !== undefined ? body.allowAI : cur.allowAI,
    allowFallbackAI:
      body.allowFallbackAI !== undefined
        ? body.allowFallbackAI
        : cur.allowFallbackAI !== false,
    allowExport: body.allowExport !== undefined ? body.allowExport : cur.allowExport,
    maxScansTotal:
      body.maxScansTotal !== undefined ? body.maxScansTotal : cur.maxScansTotal,
    maxScansDaily:
      body.maxScansDaily !== undefined ? body.maxScansDaily : cur.maxScansDaily,
    accessCode: body.regenerateCode ? generateAccessCode() : cur.accessCode,
    stats: body.resetStats
      ? {
          totalScans: 0,
          todayScans: 0,
          todayDate: today,
          totalExports: 0,
          totalSessions: 0,
          lastActiveAt: null,
          lastDevice: null,
        }
      : cur.stats,
    updatedAt: new Date().toISOString(),
  };

  registry.renters[idx] = updated;
  await saveAccessRegistry(registry);

  return NextResponse.json({
    renter: updated,
    registry,
    summary: summarizeStats(registry.renters),
    storageBackend: detectStorageBackend(),
  });
}

export async function DELETE(req: NextRequest) {
  if (!isAdminKeyValid(req.headers.get("x-admin-key"))) {
    return unauthorizedResponse();
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id query param." }, { status: 400 });
  }

  const registry = await loadAccessRegistry();
  registry.renters = registry.renters.filter((r) => r.id !== id);
  await saveAccessRegistry(registry);

  return NextResponse.json({
    registry,
    summary: summarizeStats(registry.renters),
    storageBackend: detectStorageBackend(),
  });
}
