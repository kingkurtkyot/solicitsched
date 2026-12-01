import { parseLocalDateTime, splitISO } from "@/lib/dates";
import { recordNeedsReview } from "@/lib/extraction";
import type { Group, RecordFilterState, SolicitRecord } from "@/types/models";

export const DEFAULT_FILTER_STATE: RecordFilterState = {
  search: "",
  groupId: "all",
  category: "all",
  topic: "all",
  dateFrom: "",
  dateTo: "",
  timeBucket: "all",
  hasImage: "all",
  needsReview: false,
  status: "all",
  kind: "all",
  sortBy: "date",
  sortDir: "asc",
};

export function filterAndSortRecords(
  records: SolicitRecord[],
  filters: RecordFilterState,
  groupsById: Map<string, Group>,
  now: Date = new Date()
): SolicitRecord[] {
  const q = filters.search.trim().toLowerCase();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;

  const filtered = records.filter((r) => {
    if (filters.kind === "both" && !r.dualPurpose) return false;
    if (filters.kind === "schedule" && r.kind !== "schedule" && !r.dualPurpose) return false;
    if (filters.kind === "solicit" && r.kind !== "solicit" && !r.dualPurpose) return false;
    if (filters.groupId !== "all") {
      if (filters.groupId === "none") {
        if (r.groupId) return false;
      } else if (r.groupId !== filters.groupId) {
        return false;
      }
    }
    if (filters.category !== "all" && (r.category || "").toLowerCase() !== filters.category.toLowerCase()) {
      return false;
    }
    if (
      filters.topic !== "all" &&
      !r.topics.some((t) => t.toLowerCase() === filters.topic.toLowerCase())
    ) {
      return false;
    }
    if (filters.status !== "all" && r.status !== filters.status) return false;
    if (filters.hasImage === "yes" && !r.imageId && !r.thumbId) return false;
    if (filters.hasImage === "no" && (r.imageId || r.thumbId)) return false;
    if (filters.needsReview && !recordNeedsReview(r)) return false;

    const startDate = splitISO(r.startISO).date;
    if (filters.dateFrom && (!startDate || startDate < filters.dateFrom)) return false;
    if (filters.dateTo && (!startDate || startDate > filters.dateTo)) return false;

    if (filters.timeBucket === "unscheduled" && r.startISO) return false;
    if (filters.timeBucket === "upcoming") {
      if (!startDate || startDate < todayStr) return false;
    }
    if (filters.timeBucket === "past") {
      if (!startDate || startDate >= todayStr) return false;
    }

    if (q) {
      const groupName = r.groupId ? groupsById.get(r.groupId)?.name || "" : "";
      const haystack = [
        r.title,
        r.summary,
        groupName,
        r.organizerName,
        r.venue,
        r.address,
        r.city,
        r.category,
        r.fees,
        r.paymentInfo,
        r.agenda,
        r.notes,
        r.rawText,
        ...r.topics,
        ...r.contacts.flatMap((c) => [c.name, c.role, c.phone, c.email]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const dir = filters.sortDir === "desc" ? -1 : 1;
  return [...filtered].sort((a, b) => {
    if (filters.sortBy === "recent") {
      return a.createdAt.localeCompare(b.createdAt) * dir;
    }
    if (filters.sortBy === "title") {
      return a.title.localeCompare(b.title) * dir;
    }
    if (filters.sortBy === "group") {
      const ga = (a.groupId ? groupsById.get(a.groupId)?.name : a.organizerName) || "zzz";
      const gb = (b.groupId ? groupsById.get(b.groupId)?.name : b.organizerName) || "zzz";
      return ga.localeCompare(gb) * dir;
    }
    // sortBy === "date": unscheduled goes last
    if (!a.startISO && !b.startISO) return a.createdAt.localeCompare(b.createdAt);
    if (!a.startISO) return 1;
    if (!b.startISO) return -1;
    return a.startISO.localeCompare(b.startISO) * dir;
  });
}

/**
 * Detects overlapping timed events on the calendar (returns a Set of conflicting record IDs).
 */
export function findConflictingRecordIds(records: SolicitRecord[]): Set<string> {
  const timed = records
    .map((r) => {
      if (!r.startISO || r.allDay || !splitISO(r.startISO).time) return null;
      const start = parseLocalDateTime(r.startISO, false);
      if (!start) return null;
      let end = r.endISO ? parseLocalDateTime(r.endISO, false) : null;
      if (!end || end.getTime() <= start.getTime()) {
        end = new Date(start.getTime() + 60 * 60 * 1000);
      }
      return { id: r.id, startMs: start.getTime(), endMs: end.getTime() };
    })
    .filter((x): x is { id: string; startMs: number; endMs: number } => Boolean(x));

  const conflicts = new Set<string>();
  for (let i = 0; i < timed.length; i += 1) {
    for (let j = i + 1; j < timed.length; j += 1) {
      const a = timed[i];
      const b = timed[j];
      if (a.startMs < b.endMs && b.startMs < a.endMs) {
        conflicts.add(a.id);
        conflicts.add(b.id);
      }
    }
  }
  return conflicts;
}

export function computeQuickStats(records: SolicitRecord[], now: Date = new Date()) {
  const active = records.filter((r) => !r.deletedAt && r.lifecycle === "active");
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfWeek = startOfToday + 7 * 24 * 60 * 60 * 1000;

  let upcomingThisWeek = 0;
  let needsReview = 0;

  for (const r of active) {
    if (recordNeedsReview(r)) needsReview += 1;
    if (r.startISO) {
      const dt = parseLocalDateTime(r.startISO, false);
      if (dt && dt.getTime() >= startOfToday && dt.getTime() <= endOfWeek) {
        upcomingThisWeek += 1;
      }
    }
  }

  return {
    totalActive: active.length,
    upcomingThisWeek,
    needsReview,
  };
}
