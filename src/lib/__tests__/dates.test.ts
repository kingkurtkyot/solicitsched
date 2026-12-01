import { describe, expect, it } from "vitest";
import {
  buildICS,
  combineDateAndTimeISO,
  normalizeDateInput,
  normalizeTime24h,
} from "@/lib/dates";
import type { Group, SolicitRecord } from "@/types/models";

describe("Date and Time Normalization", () => {
  it("normalizes ISO and named-month dates accurately", () => {
    expect(normalizeDateInput("2026-03-14")).toEqual({
      isoDate: "2026-03-14",
      yearInferred: false,
      ambiguous: false,
    });

    expect(normalizeDateInput("March 14, 2026")).toEqual({
      isoDate: "2026-03-14",
      yearInferred: false,
      ambiguous: false,
    });

    expect(normalizeDateInput("14 Mar 2026")).toEqual({
      isoDate: "2026-03-14",
      yearInferred: false,
      ambiguous: false,
    });
  });

  it("resolves year-less dates sensibly and flags yearInferred", () => {
    const ref = new Date(2026, 10, 1); // Nov 1, 2026
    // Dec 15 is upcoming in 2026
    const upcoming = normalizeDateInput("Dec 15", { referenceDate: ref });
    expect(upcoming.isoDate).toBe("2026-12-15");
    expect(upcoming.yearInferred).toBe(true);

    // Jan 10 is >60 days past Nov 1, 2026 -> resolves to 2027
    const nextYear = normalizeDateInput("January 10", { referenceDate: ref });
    expect(nextYear.isoDate).toBe("2027-01-10");
    expect(nextYear.yearInferred).toBe(true);
  });

  it("handles MM/DD vs DD/MM preferences and flags ambiguity in auto mode", () => {
    const auto = normalizeDateInput("03/04/2026", { dateOrderPref: "auto" });
    expect(auto.isoDate).toBe("2026-03-04");
    expect(auto.ambiguous).toBe(true);
    expect(auto.ambiguityNote).toContain("MM/DD");

    const ddmm = normalizeDateInput("03/04/2026", { dateOrderPref: "DD/MM" });
    expect(ddmm.isoDate).toBe("2026-04-03");
    expect(ddmm.ambiguous).toBe(false);

    const unambiguous = normalizeDateInput("25/03/2026", { dateOrderPref: "auto" });
    expect(unambiguous.isoDate).toBe("2026-03-25");
    expect(unambiguous.ambiguous).toBe(false);
  });

  it("rejects invalid calendar dates like Feb 30", () => {
    expect(normalizeDateInput("2026-02-30").isoDate).toBeNull();
    expect(normalizeDateInput("Feb 30, 2026").isoDate).toBeNull();
  });

  it("normalizes 12h and 24h times to HH:mm", () => {
    expect(normalizeTime24h("2:30 PM")).toBe("14:30");
    expect(normalizeTime24h("12:00 am")).toBe("00:00");
    expect(normalizeTime24h("12:15 pm")).toBe("12:15");
    expect(normalizeTime24h("09:05")).toBe("09:05");
    expect(normalizeTime24h("25:00")).toBeNull();
  });

  it("combines date and time into ISO string and builds valid ICS", () => {
    const combined = combineDateAndTimeISO("2026-05-20", "1:45 PM");
    expect(combined).toEqual({ iso: "2026-05-20T13:45:00", allDay: false });

    const rec: SolicitRecord = {
      id: "r1",
      kind: "schedule",
      title: "Parish Fiesta Meeting",
      summary: "Planning session",
      category: "Meeting",
      topics: ["fiesta"],
      groupId: "g1",
      organizerName: "Parish Council",
      startISO: combined.iso,
      endISO: "2026-05-20T15:00:00",
      allDay: false,
      timezone: "Asia/Manila",
      recurrence: null,
      rsvpDeadlineISO: null,
      venue: "Parish Hall",
      address: "123 Main St",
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
      status: "pending",
      lifecycle: "active",
      doneAt: null,
      archivedAt: null,
      archivedReason: null,
      archiveNote: null,
      createdAt: "2026-05-01T00:00:00Z",
      updatedAt: "2026-05-01T00:00:00Z",
      deletedAt: null,
    };
    const groupsMap = new Map<string, Group>([
      [
        "g1",
        {
          id: "g1",
          name: "Parish Council",
          aliases: [],
          color: "#2563eb",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
    ]);

    const ics = buildICS([rec], groupsMap);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART:20260520T134500");
    expect(ics).toContain("SUMMARY:Parish Fiesta Meeting");
    expect(ics).toContain("LOCATION:Parish Hall\\, 123 Main St");
    expect(ics).toContain("END:VCALENDAR");
  });
});
