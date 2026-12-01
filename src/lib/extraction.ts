import {
  combineDateAndTimeISO,
  normalizeDateInput,
  normalizeTime24h,
  resolveDateOrderPref,
} from "@/lib/dates";
import { findBestGroupMatch } from "@/lib/fuzzy";
import type {
  Correction,
  ExtractionDraft,
  Group,
  Settings,
  SolicitRecord,
} from "@/types/models";

export const LOW_CONFIDENCE_THRESHOLD = 0.75;

/**
 * Computes calibrated overall confidence over POPULATED fields only (so absent optional
 * fields never drag down the score) and factors in learned group/correction maturity.
 */
export function getOverallConfidence(
  input: SolicitRecord | Record<string, number>,
  groups: Group[] = [],
  corrections: Correction[] = []
): number {
  const isFullRecord = "id" in input && "title" in input;
  const confMap: Record<string, number> = isFullRecord
    ? (input as SolicitRecord).confidence || {}
    : (input as Record<string, number>);

  let relevantScores: number[];
  if (isFullRecord) {
    const rec = input as SolicitRecord;
    const activeKeys: Array<[string, boolean]> = [
      ["kind", true],
      ["title", Boolean(rec.title)],
      ["summary", Boolean(rec.summary)],
      ["category", Boolean(rec.category)],
      ["groupName", Boolean(rec.groupId || rec.organizerName)],
      ["startDate", Boolean(rec.startISO)],
      ["startTime", Boolean(rec.startISO && !rec.allDay)],
      ["venue", Boolean(rec.venue)],
      ["contacts", rec.contacts.length > 0],
      ["fees", Boolean(rec.fees)],
      ["paymentDetails", Boolean(rec.paymentInfo)],
      ["agenda", Boolean(rec.agenda)],
    ];
    relevantScores = activeKeys
      .filter(([k, present]) => present && typeof confMap[k] === "number" && Number.isFinite(confMap[k]))
      .map(([k]) => confMap[k]);
  } else {
    relevantScores = Object.values(confMap).filter(
      (v) => typeof v === "number" && Number.isFinite(v) && v > 0
    );
  }

  if (relevantScores.length === 0) return 0.96;
  const baseAvg =
    relevantScores.reduce((sum, v) => sum + v, 0) / relevantScores.length;

  if (!isFullRecord) {
    return Math.min(0.99, Math.max(0, baseAvg));
  }

  const rec = input as SolicitRecord;
  // Learning adaptation boost: matching known group profile + confirmed corrections
  let learningBoost = 0;
  if (rec.groupId && groups.some((g) => g.id === rec.groupId)) {
    learningBoost += 0.03;
  }
  const matchingCorrections = corrections.filter(
    (c) =>
      (rec.groupId && c.groupId === rec.groupId) ||
      (rec.organizerName &&
        c.organizerName?.toLowerCase() === rec.organizerName.toLowerCase())
  );
  if (matchingCorrections.length > 0) {
    learningBoost += Math.min(0.06, matchingCorrections.length * 0.02);
  } else if (corrections.length >= 3) {
    learningBoost += 0.02;
  }

  return Math.min(0.99, Math.max(0, baseAvg + learningBoost));
}

export function recordNeedsReview(
  record: Pick<SolicitRecord, "confidence" | "ambiguities" | "yearInferred" | "title" | "summary" | "category" | "groupId" | "organizerName" | "startISO" | "allDay" | "venue" | "contacts" | "fees" | "paymentInfo" | "agenda">
): boolean {
  if (record.yearInferred) return true;
  if (record.ambiguities && record.ambiguities.length > 0) return true;

  const populatedChecks: Array<[string, boolean]> = [
    ["title", Boolean(record.title)],
    ["startDate", Boolean(record.startISO)],
    ["startTime", Boolean(record.startISO && !record.allDay)],
    ["venue", Boolean(record.venue)],
    ["contacts", record.contacts.length > 0],
    ["paymentDetails", Boolean(record.paymentInfo)],
  ];
  return populatedChecks.some(([k, present]) => {
    if (!present) return false;
    const score = record.confidence?.[k];
    return typeof score === "number" && score < LOW_CONFIDENCE_THRESHOLD;
  });
}

function inferDualPurpose(
  draft: ExtractionDraft,
  hasEventStart: boolean
): boolean {
  if (typeof draft.dualPurpose === "boolean" && draft.dualPurpose) return true;
  if (!hasEventStart) return false;
  const text = `${draft.title || ""} ${draft.category || ""} ${draft.summary || ""}`.toLowerCase();
  const hasEventWord =
    /\b(party|fiesta|event|meeting|assembly|dinner|gala|celebration|program|concert|tournament|seminar|mass|service)\b/.test(
      text
    );
  const hasSolicitWord =
    draft.kind === "solicit" ||
    Boolean(draft.fees) ||
    Boolean(draft.paymentDetails) ||
    /\b(solicit|solicitation|donation|donate|sponsor|sponsorship|fundrais|pledge|contribution|cash or in-kind)\b/.test(
      text
    );
  return hasEventWord && hasSolicitWord;
}

/**
 * Converts raw Gemini ExtractionDraft into a normalized SolicitRecord candidate + matched group info.
 */
export function normalizeExtractionDraft(params: {
  draft: ExtractionDraft;
  groups: Group[];
  settings: Settings;
  imageId?: string | null;
  thumbId?: string | null;
  existingRecordId?: string;
}): {
  record: SolicitRecord;
  matchedGroup: Group | null;
  suggestedGroupName: string | null;
} {
  const { draft, groups, settings } = params;
  const matched = findBestGroupMatch(draft.groupName, groups);
  const matchedGroup = matched?.group ?? null;

  const datePref = resolveDateOrderPref(settings.dateFormat, matchedGroup);
  const startNorm = normalizeDateInput(draft.startDate, { dateOrderPref: datePref });
  const endNorm = normalizeDateInput(draft.endDate, { dateOrderPref: datePref });
  const rsvpNorm = normalizeDateInput(draft.rsvpDeadline, { dateOrderPref: datePref });

  const startTime = normalizeTime24h(draft.startTime);
  const endTime = normalizeTime24h(draft.endTime);

  const startCombined = combineDateAndTimeISO(startNorm.isoDate, startTime);
  const endCombined = combineDateAndTimeISO(
    endNorm.isoDate || (endTime ? startNorm.isoDate : null),
    endTime
  );

  const ambiguities = [...(draft.ambiguities ?? [])];
  if (startNorm.ambiguityNote) ambiguities.push(startNorm.ambiguityNote);
  if (endNorm.ambiguityNote) ambiguities.push(endNorm.ambiguityNote);
  if (rsvpNorm.ambiguityNote) ambiguities.push(rsvpNorm.ambiguityNote);

  const yearInferred = Boolean(
    draft.yearInferred ||
      startNorm.yearInferred ||
      endNorm.yearInferred ||
      rsvpNorm.yearInferred
  );
  if (yearInferred && !ambiguities.some((a) => a.toLowerCase().includes("year"))) {
    ambiguities.push(
      "Year was missing from source and inferred automatically — please verify."
    );
  }

  const now = new Date().toISOString();
  const dualPurpose = inferDualPurpose(draft, Boolean(startCombined.iso));

  const record: SolicitRecord = {
    id: params.existingRecordId || crypto.randomUUID(),
    kind: draft.kind === "solicit" ? "solicit" : "schedule",
    dualPurpose,
    title: (draft.title || "").trim() || "Untitled Notice",
    summary: draft.summary || null,
    category: draft.category || null,
    topics: Array.isArray(draft.topics) ? draft.topics.filter(Boolean) : [],
    groupId: matchedGroup ? matchedGroup.id : null,
    organizerName: draft.organizerName || draft.groupName || null,
    startISO: startCombined.iso,
    endISO: endCombined.iso,
    allDay: startCombined.allDay,
    timezone: draft.timezone || settings.timezone || null,
    recurrence: draft.recurrence || null,
    rsvpDeadlineISO: rsvpNorm.isoDate
      ? rsvpNorm.isoDate
      : draft.rsvpDeadline || null,
    yearInferred,
    venue: draft.venue || null,
    address: draft.fullAddress || null,
    city: draft.city || null,
    mapLink: draft.mapLink || null,
    contacts: Array.isArray(draft.contacts)
      ? draft.contacts.filter((c) => c && c.name)
      : [],
    socialLinks: Array.isArray(draft.socialLinks)
      ? draft.socialLinks.filter(Boolean)
      : [],
    website: draft.website || null,
    fees: draft.fees || null,
    paymentInfo: draft.paymentDetails || null,
    dressCode: draft.dressCode || null,
    requirements: draft.requirements || null,
    agenda: draft.agenda || null,
    sponsors: Array.isArray(draft.sponsors) ? draft.sponsors.filter(Boolean) : [],
    notes: draft.notes || null,
    rawText: draft.rawText || null,
    confidence: draft.confidence ?? {},
    ambiguities: Array.from(new Set(ambiguities)),
    imageId: params.imageId ?? null,
    thumbId: params.thumbId ?? null,
    status: "pending",
    lifecycle: "active",
    doneAt: null,
    archivedAt: null,
    archivedReason: null,
    archiveNote: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  return {
    record,
    matchedGroup,
    suggestedGroupName: matchedGroup ? null : draft.groupName || draft.organizerName || null,
  };
}
