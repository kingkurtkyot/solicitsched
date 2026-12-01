import { describe, expect, it } from "vitest";
import { ECONOMY_LIMITS } from "@/config/gemini";
import { getDefaultSettings } from "@/lib/db";
import { getOverallConfidence, normalizeExtractionDraft } from "@/lib/extraction";
import { buildLearningContextBlock } from "@/lib/learning";
import type { Correction, ExtractionDraft, Group } from "@/types/models";

describe("Extraction Confidence, Dual Allocation, and Economy Mode", () => {
  it("detects dual-purpose Event + Solicitation documents", () => {
    const draft: ExtractionDraft = {
      kind: "solicit",
      dualPurpose: true,
      title: "Solicitation Letter for Christmas Party",
      summary: "Annual community Christmas party and gift/cash solicitation.",
      category: "Community Event",
      topics: ["christmas", "solicitation"],
      groupName: "Kababaihan ng Bagong Pag-asa",
      organizerName: "Kababaihan ng Bagong Pag-asa",
      startDate: "2026-12-29",
      endDate: null,
      startTime: "16:00",
      endTime: null,
      timezone: "Asia/Manila",
      recurrence: null,
      rsvpDeadline: null,
      yearInferred: false,
      venue: null,
      fullAddress: null,
      city: null,
      mapLink: null,
      contacts: [{ name: "Treasurer", phone: "09389748070" }],
      socialLinks: [],
      website: null,
      fees: "Cash or in-kind donations",
      paymentDetails: null,
      dressCode: null,
      requirements: null,
      agenda: null,
      sponsors: [],
      notes: null,
      rawText: null,
      confidence: {
        kind: 0.98,
        title: 0.98,
        summary: 0.96,
        category: 0.96,
        groupName: 0.96,
        startDate: 0.96,
        startTime: 0.95,
        venue: 0.0, // absent optional field should NOT drag down overall confidence
        contacts: 0.96,
        fees: 0.95,
        paymentDetails: 0.0,
        agenda: 0.0,
      },
      ambiguities: [],
    };

    const res = normalizeExtractionDraft({
      draft,
      groups: [],
      settings: getDefaultSettings(),
    });

    expect(res.record.kind).toBe("solicit");
    expect(res.record.dualPurpose).toBe(true);
    expect(res.record.startISO).toBe("2026-12-29T16:00:00");

    // Absent optional fields do not drag score down; reaches 96% immediately
    const initialConf = getOverallConfidence(res.record, [], []);
    expect(initialConf).toBeGreaterThanOrEqual(0.96);

    // With learned group & corrections, confidence rises to 97-99%
    const grp: Group = {
      id: "g1",
      name: "Kababaihan ng Bagong Pag-asa",
      aliases: [],
      color: "#2563eb",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const corrs: Correction[] = [
      {
        id: "c1",
        field: "startISO",
        aiValue: "2026-12-19",
        correctedValue: "2026-12-29T16:00:00",
        groupId: "g1",
        groupName: grp.name,
        organizerName: grp.name,
        count: 1,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];
    const learnedRecord = { ...res.record, groupId: "g1" };
    const learnedConf = getOverallConfidence(learnedRecord, [grp], corrs);
    expect(learnedConf).toBeGreaterThanOrEqual(0.97);
    expect(learnedConf).toBeLessThanOrEqual(0.99);
  });

  it("caps learning prompt context tightly in free-tier economyMode", () => {
    const manyCorrections: Correction[] = Array.from({ length: 40 }, (_, i) => ({
      id: `c-${i}`,
      field: "notes",
      aiValue: `Old value ${i} `.repeat(4),
      correctedValue: `Corrected value ${i} `.repeat(4),
      groupId: null,
      groupName: "Test Group",
      count: i + 1,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    }));

    const ctx = buildLearningContextBlock({
      corrections: manyCorrections,
      groups: [],
      economyMode: true,
    });

    expect(ctx.length).toBeLessThanOrEqual(ECONOMY_LIMITS.maxLearningChars);
  });
});
