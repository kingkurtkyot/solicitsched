import { describe, expect, it } from "vitest";
import { evaluateDueAlerts } from "@/lib/notifications";
import type { SolicitRecord } from "@/types/models";

function makeRecord(overrides: Partial<SolicitRecord>): SolicitRecord {
  return {
    id: overrides.id ?? "rec-1",
    kind: overrides.kind ?? "schedule",
    title: overrides.title ?? "Test Notice",
    summary: null,
    category: null,
    topics: [],
    groupId: null,
    organizerName: null,
    startISO: overrides.startISO ?? null,
    endISO: null,
    allDay: overrides.allDay ?? false,
    timezone: null,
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
    status: "pending",
    lifecycle: overrides.lifecycle ?? "active",
    doneAt: null,
    archivedAt: null,
    archivedReason: null,
    archiveNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    deletedAt: overrides.deletedAt ?? null,
  };
}

describe("Notification Alert Evaluator", () => {
  it("triggers upcoming event, deadline, and overdue solicit alerts without duplicates", () => {
    const now = new Date(2026, 11, 10, 10, 0, 0); // Dec 10, 2026 10:00

    const soonEvent = makeRecord({
      id: "ev-1",
      title: "Barangay Meeting",
      startISO: "2026-12-10T11:00:00", // 60 mins from now
      allDay: false,
    });

    const deadlineEvent = makeRecord({
      id: "dl-1",
      title: "Sponsor Pledge",
      kind: "solicit",
      rsvpDeadlineISO: "2026-12-11", // within 48h
    });

    const overdueSolicit = makeRecord({
      id: "ov-1",
      title: "Christmas Gift Letter",
      kind: "solicit",
      rsvpDeadlineISO: "2026-12-08", // passed
    });

    const archivedEvent = makeRecord({
      id: "ar-1",
      title: "Old Done Event",
      startISO: "2026-12-10T10:30:00",
      lifecycle: "done",
    });

    const res1 = evaluateDueAlerts({
      records: [soonEvent, deadlineEvent, overdueSolicit, archivedEvent],
      settings: { reminderMinutesBefore: [1440, 120, 15], dateFormat: "locale" },
      now,
    });

    expect(res1.alerts).toHaveLength(3);
    expect(res1.newlyTriggered).toHaveLength(3);
    expect(res1.alerts.find((a) => a.recordId === "ev-1")?.severity).toBe("urgent");
    expect(res1.alerts.find((a) => a.recordId === "ov-1")?.severity).toBe("overdue");

    // Once marked fired, newlyTriggered is empty while alerts remain visible in drawer
    const firedMap = Object.fromEntries(res1.alerts.map((a) => [a.alertKey, now.getTime()]));
    const res2 = evaluateDueAlerts({
      records: [soonEvent, deadlineEvent, overdueSolicit],
      settings: { reminderMinutesBefore: [1440, 120, 15], dateFormat: "locale" },
      now,
      firedKeys: firedMap,
    });
    expect(res2.alerts).toHaveLength(3);
    expect(res2.newlyTriggered).toHaveLength(0);

    // Dismissed alert disappears; snoozed alert hides until snooze expires
    const evKey = res1.alerts.find((a) => a.recordId === "ev-1")!.alertKey;
    const dlKey = res1.alerts.find((a) => a.recordId === "dl-1")!.alertKey;
    const res3 = evaluateDueAlerts({
      records: [soonEvent, deadlineEvent, overdueSolicit],
      settings: { reminderMinutesBefore: [1440, 120, 15], dateFormat: "locale" },
      now,
      dismissedKeys: { [evKey]: now.getTime() },
      snoozedUntil: { [dlKey]: now.getTime() + 15 * 60 * 1000 },
    });
    expect(res3.alerts.map((a) => a.recordId)).toEqual(["ov-1"]);
  });
});
