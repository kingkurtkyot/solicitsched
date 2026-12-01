import { pad2, parseLocalDateTime, splitISO } from "@/lib/dates";
import type {
  Group,
  Settings,
  SolicitFolderBasis,
  SolicitRecord,
} from "@/types/models";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatMonthLabel(monthNum: string): string {
  const idx = Number(monthNum) - 1;
  return MONTH_NAMES[idx] ?? monthNum;
}

/**
 * Extracts { year, month, day } strings ("2026", "03", "14") from an ISO string,
 * respecting timezone when the string includes a UTC/offset designator (e.g. Z or +08:00),
 * and preserving the wall date for naive YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss strings.
 */
export function extractDatePartsInTimezone(
  iso: string | null | undefined,
  timezone?: string
): { year: string; month: string; day: string } | null {
  if (!iso) return null;

  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso.trim());
  if (!hasOffset) {
    const { date } = splitISO(iso);
    if (!date) return null;
    const [y, m, d] = date.split("-");
    if (!y || !m || !d) return null;
    return { year: y, month: m, day: d };
  }

  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;

  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(parsed);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return { year, month, day };
    }
  } catch {
    // Fallback to local wall time if timezone string is invalid
  }

  return {
    year: String(parsed.getFullYear()),
    month: pad2(parsed.getMonth() + 1),
    day: pad2(parsed.getDate()),
  };
}

/**
 * Derives the folder segments and key for an archived/history record dynamically from its fields.
 * Never treats stored folder keys as source of truth.
 */
export function deriveArchiveFolder(
  record: SolicitRecord,
  options: {
    basis: SolicitFolderBasis;
    groupsById?: Map<string, Group>;
    timezone?: string;
  }
): { key: string; segments: Array<{ id: string; label: string }> } {
  const tz = record.timezone || options.timezone;

  if (record.kind === "schedule") {
    // Schedule History: always placed by event start date; undated -> "Undated"
    const parts = extractDatePartsInTimezone(record.startISO, tz);
    if (!parts) {
      return {
        key: "Undated",
        segments: [{ id: "Undated", label: "Undated" }],
      };
    }
    return {
      key: `${parts.year}/${parts.month}/${parts.day}`,
      segments: [
        { id: parts.year, label: parts.year },
        { id: parts.month, label: formatMonthLabel(parts.month) },
        { id: parts.day, label: String(Number(parts.day)) },
      ],
    };
  }

  // Solicit Archive
  if (options.basis === "group") {
    const groupLabel =
      (record.groupId && options.groupsById?.get(record.groupId)?.name) ||
      record.organizerName ||
      "Ungrouped";
    const groupId = record.groupId || `org:${groupLabel}`;
    const refIso = record.archivedAt || record.doneAt || record.startISO || record.createdAt;
    const parts = extractDatePartsInTimezone(refIso, tz);
    if (!parts) {
      return {
        key: `${groupId}/Undated`,
        segments: [
          { id: groupId, label: groupLabel },
          { id: "Undated", label: "Undated" },
        ],
      };
    }
    return {
      key: `${groupId}/${parts.year}/${parts.month}`,
      segments: [
        { id: groupId, label: groupLabel },
        { id: parts.year, label: parts.year },
        { id: parts.month, label: formatMonthLabel(parts.month) },
      ],
    };
  }

  const targetIso =
    options.basis === "eventDate"
      ? record.dualPurpose && record.startISO
        ? record.startISO
        : record.rsvpDeadlineISO || record.startISO || record.endISO
      : record.archivedAt || record.doneAt || record.updatedAt;

  const parts = extractDatePartsInTimezone(targetIso, tz);
  if (!parts) {
    return {
      key: "Undated",
      segments: [{ id: "Undated", label: "Undated" }],
    };
  }
  return {
    key: `${parts.year}/${parts.month}/${parts.day}`,
    segments: [
      { id: parts.year, label: parts.year },
      { id: parts.month, label: formatMonthLabel(parts.month) },
      { id: parts.day, label: String(Number(parts.day)) },
    ],
  };
}

export interface ArchiveFolderNode {
  id: string;
  path: string; // e.g. "2026" or "2026/03" or "2026/03/14"
  label: string;
  level: number;
  count: number;
  previewTitles: string[];
  recordIds: string[];
  children: ArchiveFolderNode[];
}

/**
 * Builds a non-empty folder tree from a list of archived records.
 */
export function buildArchiveFolderTree(
  records: SolicitRecord[],
  options: {
    basis: SolicitFolderBasis;
    groupsById?: Map<string, Group>;
    timezone?: string;
  }
): ArchiveFolderNode[] {
  const rootMap = new Map<string, ArchiveFolderNode>();

  for (const record of records) {
    const { segments } = deriveArchiveFolder(record, options);
    let currentMap = rootMap;
    let currentPath = "";

    segments.forEach((seg, idx) => {
      currentPath = currentPath ? `${currentPath}/${seg.id}` : seg.id;
      let node = currentMap.get(seg.id);
      if (!node) {
        node = {
          id: seg.id,
          path: currentPath,
          label: seg.label,
          level: idx,
          count: 0,
          previewTitles: [],
          recordIds: [],
          children: [],
        };
        currentMap.set(seg.id, node);
      }
      node.count += 1;
      node.recordIds.push(record.id);
      if (node.previewTitles.length < 3 && record.title) {
        node.previewTitles.push(record.title);
      }

      // Build child lookup map transiently via a symbol-free helper
      const nextMap = new Map<string, ArchiveFolderNode>(
        node.children.map((c) => [c.id, c])
      );
      if (idx < segments.length - 1) {
        const childSeg = segments[idx + 1];
        if (!nextMap.has(childSeg.id)) {
          const childNode: ArchiveFolderNode = {
            id: childSeg.id,
            path: `${currentPath}/${childSeg.id}`,
            label: childSeg.label,
            level: idx + 1,
            count: 0,
            previewTitles: [],
            recordIds: [],
            children: [],
          };
          node.children.push(childNode);
          nextMap.set(childSeg.id, childNode);
        }
      }
      currentMap = nextMap;
    });
  }

  const sortNodes = (nodes: ArchiveFolderNode[]): ArchiveFolderNode[] => {
    return nodes
      .map((n) => ({
        ...n,
        children: sortNodes(n.children),
      }))
      .sort((a, b) => {
        if (a.id === "Undated") return 1;
        if (b.id === "Undated") return -1;
        // Numeric descending for years/months/days, alphabetical ascending for group names
        const numA = Number(a.id);
        const numB = Number(b.id);
        if (!Number.isNaN(numA) && !Number.isNaN(numB)) {
          return numB - numA;
        }
        return a.label.localeCompare(b.label);
      });
  };

  return sortNodes(Array.from(rootMap.values()));
}

/**
 * Finds all records matching a given folder path prefix.
 */
export function getRecordsInFolder(
  records: SolicitRecord[],
  folderPath: string,
  options: {
    basis: SolicitFolderBasis;
    groupsById?: Map<string, Group>;
    timezone?: string;
  }
): SolicitRecord[] {
  if (!folderPath) return records;
  return records.filter((r) => {
    const { key } = deriveArchiveFolder(r, options);
    return key === folderPath || key.startsWith(`${folderPath}/`);
  });
}

/**
 * Evaluates active schedule records whose end date/time + grace period has passed.
 * Returns only records that should transition to archived History.
 */
export function findAutoArchiveCandidates(
  records: SolicitRecord[],
  settings: Pick<Settings, "autoArchive" | "autoArchiveGraceDays">,
  now: Date = new Date()
): SolicitRecord[] {
  if (!settings.autoArchive) return [];
  const graceMs = Math.max(0, settings.autoArchiveGraceDays) * 24 * 60 * 60 * 1000;
  const nowMs = now.getTime();

  const candidates: SolicitRecord[] = [];
  for (const r of records) {
    if (r.deletedAt) continue;
    if (r.kind !== "schedule") continue;
    if (r.lifecycle !== "active") continue;

    const endRef = r.endISO || r.startISO;
    if (!endRef) continue;

    const parsedEnd = parseLocalDateTime(endRef, true);
    if (!parsedEnd) continue;

    if (nowMs >= parsedEnd.getTime() + graceMs) {
      candidates.push(r);
    }
  }
  return candidates;
}

/**
 * Checks whether an active solicit record has passed its deadline/event date.
 */
export function isSolicitOverdue(
  record: SolicitRecord,
  now: Date = new Date()
): boolean {
  if (record.deletedAt) return false;
  if (record.kind !== "solicit") return false;
  if (record.lifecycle !== "active") return false;

  const refIso = record.rsvpDeadlineISO || record.endISO || record.startISO;
  if (!refIso) return false;

  const parsed = parseLocalDateTime(refIso, true);
  if (!parsed) return false;
  return now.getTime() > parsed.getTime();
}

/**
 * Applies auto-archive transition cleanly to eligible schedule records.
 */
export function applyAutoArchive(
  records: SolicitRecord[],
  settings: Pick<Settings, "autoArchive" | "autoArchiveGraceDays">,
  now: Date = new Date()
): { updatedRecords: SolicitRecord[]; archivedIds: string[] } {
  const candidates = findAutoArchiveCandidates(records, settings, now);
  if (candidates.length === 0) {
    return { updatedRecords: records, archivedIds: [] };
  }
  const candidateIds = new Set(candidates.map((c) => c.id));
  const nowISO = now.toISOString();

  const updatedRecords: SolicitRecord[] = records.map((r) => {
    if (!candidateIds.has(r.id)) return r;
    return {
      ...r,
      lifecycle: "archived",
      status: r.status === "cancelled" ? "cancelled" : "done",
      doneAt: r.doneAt || nowISO,
      archivedAt: nowISO,
      archivedReason: "auto",
      updatedAt: nowISO,
    };
  });

  return {
    updatedRecords,
    archivedIds: Array.from(candidateIds),
  };
}

/**
 * Restores a set of record IDs back to Active lifecycle without creating duplicates.
 */
export function restoreRecordsToActive(
  allRecords: SolicitRecord[],
  idsToRestore: string[],
  options?: {
    nowISO?: string;
    newStartISO?: string | null;
    newEndISO?: string | null;
  }
): {
  updatedRecords: SolicitRecord[];
  restoredCount: number;
  previousSnapshots: SolicitRecord[];
} {
  const targetSet = new Set(idsToRestore);
  const nowISO = options?.nowISO ?? new Date().toISOString();
  const previousSnapshots: SolicitRecord[] = [];
  let restoredCount = 0;

  const seenIds = new Set<string>();
  const updatedRecords: SolicitRecord[] = [];

  for (const r of allRecords) {
    if (seenIds.has(r.id)) continue; // guarantee no duplicates
    seenIds.add(r.id);

    if (targetSet.has(r.id) && !r.deletedAt && r.lifecycle !== "active") {
      previousSnapshots.push({ ...r });
      restoredCount += 1;
      updatedRecords.push({
        ...r,
        lifecycle: "active",
        status: "pending",
        doneAt: null,
        archivedAt: null,
        archivedReason: null,
        archiveNote: null,
        startISO: options?.newStartISO !== undefined ? options.newStartISO : r.startISO,
        endISO: options?.newEndISO !== undefined ? options.newEndISO : r.endISO,
        updatedAt: nowISO,
      });
    } else {
      updatedRecords.push(r);
    }
  }

  return { updatedRecords, restoredCount, previousSnapshots };
}
