import { beforeEach, describe, expect, it } from "vitest";
import { mergeCorrections } from "@/lib/learning";
import {
  clearAllRootCorrections,
  contributeRootCorrections,
  deleteRootCorrectionById,
  loadRootLearningPool,
  sanitizeRootCorrectionInput,
  toggleRootLearningEnabled,
} from "@/lib/learningStore";
import type { Correction } from "@/types/models";

describe("Root Shared Learning Store", () => {
  beforeEach(async () => {
    await clearAllRootCorrections();
    await toggleRootLearningEnabled(true);
  });

  it("sanitizes inputs by excluding paymentInfo and redacting emails and phone numbers", () => {
    expect(
      sanitizeRootCorrectionInput({
        field: "paymentInfo",
        aiValue: "GCash 09171234567",
        correctedValue: "GCash 09189999999",
      })
    ).toBeNull();

    const cleaned = sanitizeRootCorrectionInput({
      field: "venue",
      aiValue: "Old Hall 0917-555-1234",
      correctedValue: "Barangay Hall test@example.com",
      groupName: "Council",
      organizerName: "Sec. Reyes",
      context: "Call +63 917 222 3333 or email clerk@city.gov for confirmation",
    });

    expect(cleaned).not.toBeNull();
    expect(cleaned!.aiValue).toContain("[phone]");
    expect(cleaned!.correctedValue).toContain("[email]");
    expect(cleaned!.context).toContain("[phone]");
    expect(cleaned!.context).toContain("[email]");
    expect(cleaned!.groupId).toBeNull();
  });

  it("accumulates contributions and increments reinforcement count on matching patterns", async () => {
    const first = await contributeRootCorrections([
      {
        field: "category",
        aiValue: "Meeting",
        correctedValue: "Solicitation",
        groupName: "Rotary Club",
        organizerName: "Rotary",
        context: "Annual fund drive",
      },
    ]);
    expect(first.savedCount).toBe(1);
    expect(first.pool.corrections).toHaveLength(1);
    expect(first.pool.corrections[0].count).toBe(1);

    // Repeat same pattern from a renter/another account
    const second = await contributeRootCorrections([
      {
        field: "category",
        aiValue: "meeting",
        correctedValue: "solicitation",
        groupName: "rotary club",
        organizerName: "rotary",
      },
    ]);
    expect(second.savedCount).toBe(1);
    expect(second.pool.corrections).toHaveLength(1);
    expect(second.pool.corrections[0].count).toBe(2);
    expect(second.pool.totalContributions).toBeGreaterThanOrEqual(2);
  });

  it("respects paused root learning for renters unless forced by owner admin", async () => {
    await toggleRootLearningEnabled(false);

    const renterAttempt = await contributeRootCorrections([
      {
        field: "venue",
        aiValue: "Room A",
        correctedValue: "Main Auditorium",
      },
    ]);
    expect(renterAttempt.savedCount).toBe(0);

    const adminAttempt = await contributeRootCorrections(
      [
        {
          field: "venue",
          aiValue: "Room A",
          correctedValue: "Main Auditorium",
        },
      ],
      { force: true }
    );
    expect(adminAttempt.savedCount).toBe(1);

    const idToDelete = adminAttempt.pool.corrections[0].id;
    const afterDelete = await deleteRootCorrectionById(idToDelete);
    expect(afterDelete.corrections).toHaveLength(0);
  });

  it("merges local and root corrections cleanly without duplicates", () => {
    const local: Correction[] = [
      {
        id: "loc-1",
        field: "venue",
        aiValue: "Brgy Hall",
        correctedValue: "Ang Nuno Hall",
        groupId: "g-1",
        groupName: "Konsehal",
        organizerName: "Konsehal Office",
        context: null,
        count: 1,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
      },
    ];
    const root: Correction[] = [
      {
        id: "root-1",
        field: "venue",
        aiValue: "Brgy Hall",
        correctedValue: "Ang Nuno Hall",
        groupId: null,
        groupName: "Konsehal",
        organizerName: "Konsehal Office",
        context: "Municipal hall",
        count: 4,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-03T00:00:00Z",
      },
      {
        id: "root-2",
        field: "kind",
        aiValue: "schedule",
        correctedValue: "solicit",
        groupId: null,
        groupName: "Fiesta Committee",
        organizerName: "Fiesta",
        context: null,
        count: 2,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];

    const merged = mergeCorrections(local, root);
    expect(merged).toHaveLength(2);
    expect(merged[0].field).toBe("venue");
    expect(merged[0].count).toBe(4);
    expect(merged[1].field).toBe("kind");
  });

  it("loads root learning pool cleanly", async () => {
    const pool = await loadRootLearningPool();
    expect(pool.enabled).toBe(true);
    expect(Array.isArray(pool.corrections)).toBe(true);
  });
});
