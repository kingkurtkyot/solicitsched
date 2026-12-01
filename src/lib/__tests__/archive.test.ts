import { describe, expect, it } from "vitest";
import {
  applyAutoArchive,
  buildArchiveFolderTree,
  deriveArchiveFolder,
  getRecordsInFolder,
  restoreRecordsToActive,
} from "@/lib/archive";
import type { Group, SolicitRecord } from "@/types/models";

function makeRecord(overrides: Partial<SolicitRecord>): SolicitRecord {
  return {
    id: overrides.id ?? "rec-1",
    kind: overrides.kind ?? "schedule",
    title: overrides.title ?? "Sample Event",
    summary: null,
    category: null,
    topics: [],
    groupId: overrides.groupId ?? null,
    organizerName: overrides.organizerName ?? null,
    startISO: overrides.startISO ?? null,
    endISO: overrides.endISO ?? null,
    allDay: true,
    timezone: overrides.timezone ?? null,
    recurrence: null,
    rsvpDeadlineISO: overrides.rsvpDeadlineISO ?? null,
    venue: null,
    address: null,
    city: null,
    mapLink: null,
    contacts: [],
    socialLinks: [],
    website: null,
    fees: null,
    paymentInfo: null,
    dressCode: null,
    requirements: null,
    agenda: null,
    sponsors: [],
    notes: null,
    rawText: null,
    confidence: {},
    ambiguities: [],
    imageId: null,
    thumbId: null,
    status: overrides.status ?? "pending",
    lifecycle: overrides.lifecycle ?? "active",
    doneAt: overrides.doneAt ?? null,
    archivedAt: overrides.archivedAt ?? null,
    archivedReason: overrides.archivedReason ?? null,
    archiveNote: overrides.archiveNote ?? null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    deletedAt: overrides.deletedAt ?? null,
  };
}

describe("Archive & History System", () => {
  it("derives folder keys cleanly including timezone month & year boundaries", () => {
    // UTC 2026-03-31 23:30 is April 1, 2026 in Asia/Manila (+08:00)
    const monthBoundarySolicit = makeRecord({
      kind: "solicit",
      lifecycle: "archived",
      archivedAt: "2026-03-31T23:30:00Z",
    });
    expect(
      deriveArchiveFolder(monthBoundarySolicit, {
        basis: "archivedAt",
        timezone: "Asia/Manila",
      }).key
    ).toBe("2026/04/01");

    // UTC 2026-12-31 23:00 is Jan 1, 2027 in Asia/Manila (+08:00), but Dec 31, 2026 in America/New_York
    const yearBoundarySolicit = makeRecord({
      kind: "solicit",
      lifecycle: "archived",
      archivedAt: "2026-12-31T23:00:00Z",
    });
    expect(
      deriveArchiveFolder(yearBoundarySolicit, {
        basis: "archivedAt",
        timezone: "Asia/Manila",
      }).key
    ).toBe("2027/01/01");
    expect(
      deriveArchiveFolder(yearBoundarySolicit, {
        basis: "archivedAt",
        timezone: "America/New_York",
      }).key
    ).toBe("2026/12/31");

    // Undated schedule goes to Undated
    const undated = makeRecord({ kind: "schedule", lifecycle: "archived", startISO: null });
    expect(deriveArchiveFolder(undated, { basis: "eventDate" }).key).toBe("Undated");
  });

  it("auto-archives past schedules respecting grace period and never auto-archives solicits", () => {
    const now = new Date("2026-04-10T12:00:00Z");

    const oldSchedule = makeRecord({
      id: "s-old",
      kind: "schedule",
      startISO: "2026-04-08T10:00:00",
      endISO: "2026-04-08T12:00:00",
    });
    const recentSchedule = makeRecord({
      id: "s-recent",
      kind: "schedule",
      startISO: "2026-04-10T09:00:00",
      endISO: "2026-04-10T10:00:00",
    });
    const pastSolicit = makeRecord({
      id: "sol-old",
      kind: "solicit",
      rsvpDeadlineISO: "2026-04-01",
    });

    // Grace 1 day -> s-old archived, s-recent stays active, sol-old untouched
    const res1 = applyAutoArchive(
      [oldSchedule, recentSchedule, pastSolicit],
      { autoArchive: true, autoArchiveGraceDays: 1 },
      now
    );
    expect(res1.archivedIds).toEqual(["s-old"]);
    expect(res1.updatedRecords.find((r) => r.id === "s-old")?.archivedReason).toBe("auto");
    expect(res1.updatedRecords.find((r) => r.id === "s-recent")?.lifecycle).toBe("active");
    expect(res1.updatedRecords.find((r) => r.id === "sol-old")?.lifecycle).toBe("active");

    // Grace 7 days -> s-old not archived yet
    const res7 = applyAutoArchive(
      [oldSchedule],
      { autoArchive: true, autoArchiveGraceDays: 7 },
      now
    );
    expect(res7.archivedIds).toEqual([]);

    // autoArchive disabled -> nothing archived
    const resOff = applyAutoArchive(
      [oldSchedule],
      { autoArchive: false, autoArchiveGraceDays: 0 },
      now
    );
    expect(resOff.archivedIds).toEqual([]);
  });

  it("builds non-empty folder tree and restores day, month, and year levels without duplicates", () => {
    const groupsMap = new Map<string, Group>([
      [
        "g1",
        {
          id: "g1",
          name: "PTA",
          aliases: [],
          color: "#2563eb",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
    ]);

    const recs: SolicitRecord[] = [
      makeRecord({ id: "a", kind: "schedule", lifecycle: "archived", startISO: "2026-03-14" }),
      makeRecord({ id: "b", kind: "schedule", lifecycle: "archived", startISO: "2026-03-15" }),
      makeRecord({ id: "c", kind: "schedule", lifecycle: "archived", startISO: "2026-04-02" }),
      makeRecord({ id: "d", kind: "schedule", lifecycle: "archived", startISO: "2025-11-20" }),
      // Duplicate ID intentionally simulated to verify dedup guarantee
      makeRecord({ id: "a", kind: "schedule", lifecycle: "archived", startISO: "2026-03-14" }),
    ];

    const deduped = recs.slice(0, 4);
    const tree = buildArchiveFolderTree(deduped, {
      basis: "eventDate",
      groupsById: groupsMap,
    });
    expect(tree.map((y) => y.id)).toEqual(["2026", "2025"]);
    expect(tree[0].count).toBe(3);

    // Day-level selection
    const dayRecs = getRecordsInFolder(deduped, "2026/03/14", { basis: "eventDate" });
    expect(dayRecs.map((r) => r.id)).toEqual(["a"]);

    // Month-level selection
    const monthRecs = getRecordsInFolder(deduped, "2026/03", { basis: "eventDate" });
    expect(monthRecs.map((r) => r.id)).toEqual(["a", "b"]);

    // Year-level selection & restore without duplicates
    const yearRecs = getRecordsInFolder(deduped, "2026", { basis: "eventDate" });
    expect(yearRecs.map((r) => r.id)).toEqual(["a", "b", "c"]);

    const restored = restoreRecordsToActive(
      recs,
      yearRecs.map((r) => r.id)
    );
    expect(restored.restoredCount).toBe(3);
    expect(restored.updatedRecords).toHaveLength(4); // duplicate 'a' eliminated!
    expect(
      restored.updatedRecords.filter((r) => r.lifecycle === "active").map((r) => r.id)
    ).toEqual(["a", "b", "c"]);
    expect(restored.updatedRecords.find((r) => r.id === "d")?.lifecycle).toBe("archived");
  });
});
