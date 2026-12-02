import { beforeEach, describe, expect, it } from "vitest";
import {
  authorizeAndRecordAIScan,
  loadAccessRegistry,
  saveAccessRegistry,
  trackRenterUsageEvent,
  verifyAndTouchAccess,
} from "@/lib/accessStore";
import type { RenterRecord } from "@/types/access";

function makeRenter(overrides: Partial<RenterRecord> = {}): RenterRecord {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: overrides.id ?? "renter-1",
    name: overrides.name ?? "Maria Santos",
    contact: null,
    planLabel: "Monthly",
    notes: null,
    accessCode: overrides.accessCode ?? "SOL-TEST-1234",
    active: overrides.active ?? true,
    expiresAt: overrides.expiresAt ?? null,
    allowAI: overrides.allowAI ?? true,
    allowFallbackAI: overrides.allowFallbackAI ?? true,
    allowExport: overrides.allowExport ?? true,
    maxScansTotal: overrides.maxScansTotal ?? null,
    maxScansDaily: overrides.maxScansDaily ?? null,
    stats: {
      totalScans: 0,
      todayScans: 0,
      todayDate: today,
      totalExports: 0,
      totalSessions: 0,
      lastActiveAt: null,
      lastDevice: null,
      ...(overrides.stats ?? {}),
    },
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

describe("Renter Access Control & Usage Tracking", () => {
  beforeEach(async () => {
    await saveAccessRegistry({
      lockEnabled: true,
      renters: [],
      updatedAt: new Date().toISOString(),
    });
  });

  it("blocks missing, invalid, inactive, and expired invite codes", async () => {
    await saveAccessRegistry({
      lockEnabled: true,
      renters: [
        makeRenter({ id: "r1", accessCode: "SOL-ACTV-1111", active: true }),
        makeRenter({ id: "r2", accessCode: "SOL-PAUS-2222", active: false }),
        makeRenter({
          id: "r3",
          accessCode: "SOL-EXPD-3333",
          active: true,
          expiresAt: "2020-01-01",
        }),
      ],
      updatedAt: new Date().toISOString(),
    });

    const missing = await verifyAndTouchAccess({ code: "" });
    expect(missing.valid).toBe(false);
    expect(missing.reason).toBe("missing");

    const invalid = await verifyAndTouchAccess({ code: "NOPE" });
    expect(invalid.valid).toBe(false);
    expect(invalid.reason).toBe("invalid");

    const inactive = await verifyAndTouchAccess({ code: "SOL-PAUS-2222" });
    expect(inactive.valid).toBe(false);
    expect(inactive.reason).toBe("inactive");

    const expired = await verifyAndTouchAccess({ code: "SOL-EXPD-3333" });
    expect(expired.valid).toBe(false);
    expect(expired.reason).toBe("expired");

    const ok = await verifyAndTouchAccess({
      code: "sol-actv-1111",
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      countSession: true,
    });
    expect(ok.valid).toBe(true);
    expect(ok.role).toBe("renter");
    expect(ok.renterName).toBe("Maria Santos");

    const reg = await loadAccessRegistry();
    expect(reg.renters[0].stats.totalSessions).toBe(1);
    expect(reg.renters[0].stats.lastDevice).toBe("iPhone");
  });

  it("enforces daily AI scan limits, allowAI restriction, and tracks exports", async () => {
    await saveAccessRegistry({
      lockEnabled: true,
      renters: [
        makeRenter({
          id: "r-lim",
          accessCode: "SOL-LIMT-4444",
          maxScansDaily: 2,
        }),
        makeRenter({
          id: "r-noai",
          accessCode: "SOL-NOAI-5555",
          allowAI: false,
        }),
      ],
      updatedAt: new Date().toISOString(),
    });

    const s1 = await authorizeAndRecordAIScan({ code: "SOL-LIMT-4444", increment: true });
    expect(s1.allowed).toBe(true);
    const s2 = await authorizeAndRecordAIScan({ code: "SOL-LIMT-4444", increment: true });
    expect(s2.allowed).toBe(true);
    const s3 = await authorizeAndRecordAIScan({ code: "SOL-LIMT-4444", increment: true });
    expect(s3.allowed).toBe(false);
    if (!s3.allowed) expect(s3.status).toBe(429);

    const noAi = await authorizeAndRecordAIScan({ code: "SOL-NOAI-5555", increment: false });
    expect(noAi.allowed).toBe(false);

    await trackRenterUsageEvent({ code: "SOL-LIMT-4444", event: "export" });
    const reg = await loadAccessRegistry();
    expect(reg.renters[0].stats.totalScans).toBe(2);
    expect(reg.renters[0].stats.totalExports).toBe(1);
  });

  it("enforces allowFallbackAI: blocks fallback AI when false unless renter supplies own Gemini key", async () => {
    await saveAccessRegistry({
      lockEnabled: true,
      renters: [
        makeRenter({
          id: "r-byok",
          accessCode: "SOL-BYOK-7777",
          allowAI: true,
          allowFallbackAI: false,
        }),
      ],
      updatedAt: new Date().toISOString(),
    });

    const verified = await verifyAndTouchAccess({ code: "SOL-BYOK-7777" });
    expect(verified.valid).toBe(true);
    expect(verified.permissions.allowAI).toBe(true);
    expect(verified.permissions.allowFallbackAI).toBe(false);

    const noOwnKey = await authorizeAndRecordAIScan({
      code: "SOL-BYOK-7777",
      increment: false,
      hasOwnApiKey: false,
    });
    expect(noOwnKey.allowed).toBe(false);
    if (!noOwnKey.allowed) {
      expect(noOwnKey.status).toBe(403);
    }

    const withOwnKey = await authorizeAndRecordAIScan({
      code: "SOL-BYOK-7777",
      increment: true,
      hasOwnApiKey: true,
    });
    expect(withOwnKey.allowed).toBe(true);
    if (withOwnKey.allowed) {
      expect(withOwnKey.allowFallbackAI).toBe(false);
    }

    const reg = await loadAccessRegistry();
    expect(reg.renters[0].stats.totalScans).toBe(1);
  });
});
