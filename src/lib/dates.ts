import type { DateFormatPref, Group, SolicitRecord } from "@/types/models";

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export interface NormalizedDateResult {
  isoDate: string | null; // YYYY-MM-DD
  yearInferred: boolean;
  ambiguous: boolean;
  ambiguityNote?: string;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Resolves a year-less (month, day) against a reference date.
 * Picks current year unless that date is already more than 60 days in the past,
 * in which case it assumes the next occurrence (next year).
 */
export function resolveYearForMonthDay(
  month: number,
  day: number,
  referenceDate: Date = new Date()
): number {
  const refYear = referenceDate.getFullYear();
  const candidate = new Date(refYear, month - 1, day);
  const diffDays = (referenceDate.getTime() - candidate.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays > 60) {
    return refYear + 1;
  }
  return refYear;
}

/**
 * Normalizes a freeform or semi-structured date string into ISO YYYY-MM-DD.
 * Respects regional preference ("MM/DD" vs "DD/MM") when slash/dash dates are ambiguous.
 */
export function normalizeDateInput(
  raw: string | null | undefined,
  options?: {
    dateOrderPref?: "auto" | "MM/DD" | "DD/MM";
    referenceDate?: Date;
  }
): NormalizedDateResult {
  if (!raw) {
    return { isoDate: null, yearInferred: false, ambiguous: false };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { isoDate: null, yearInferred: false, ambiguous: false };
  }

  const refDate = options?.referenceDate ?? new Date();
  const pref = options?.dateOrderPref ?? "auto";

  // 1. ISO YYYY-MM-DD (optionally followed by T...)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return { isoDate: `${y}-${pad2(m)}-${pad2(d)}`, yearInferred: false, ambiguous: false };
    }
    return { isoDate: null, yearInferred: false, ambiguous: false };
  }

  // 2. Named month formats: "March 14, 2026", "14 Mar 2026", "March 14", "14 Mar"
  const monthFirst = trimmed.match(
    /^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/i
  );
  if (monthFirst) {
    const m = MONTH_MAP[monthFirst[1].toLowerCase()];
    const d = Number(monthFirst[2]);
    const hasYear = Boolean(monthFirst[3]);
    if (m) {
      const y = hasYear ? Number(monthFirst[3]) : resolveYearForMonthDay(m, d, refDate);
      if (isValidCalendarDate(y, m, d)) {
        return {
          isoDate: `${y}-${pad2(m)}-${pad2(d)}`,
          yearInferred: !hasYear,
          ambiguous: false,
        };
      }
    }
  }

  const dayFirst = trimmed.match(
    /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?(?:,?\s+(\d{4}))?$/i
  );
  if (dayFirst) {
    const d = Number(dayFirst[1]);
    const m = MONTH_MAP[dayFirst[2].toLowerCase()];
    const hasYear = Boolean(dayFirst[3]);
    if (m) {
      const y = hasYear ? Number(dayFirst[3]) : resolveYearForMonthDay(m, d, refDate);
      if (isValidCalendarDate(y, m, d)) {
        return {
          isoDate: `${y}-${pad2(m)}-${pad2(d)}`,
          yearInferred: !hasYear,
          ambiguous: false,
        };
      }
    }
  }

  // 3. Numeric slash/dash: MM/DD/YYYY, DD/MM/YYYY, MM/DD, DD/MM
  const numeric = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?$/);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[2]);
    const hasYear = Boolean(numeric[3]);
    let y: number;
    if (hasYear) {
      const rawY = Number(numeric[3]);
      y = rawY < 100 ? 2000 + rawY : rawY;
    } else {
      y = refDate.getFullYear();
    }

    let month: number;
    let day: number;
    let ambiguous = false;
    let ambiguityNote: string | undefined;

    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a <= 12) {
      month = a;
      day = b;
    } else if (a <= 12 && b <= 12) {
      if (pref === "DD/MM") {
        day = a;
        month = b;
      } else {
        month = a;
        day = b;
        if (a !== b && pref === "auto") {
          ambiguous = true;
          ambiguityNote = `Date "${trimmed}" could be ${pad2(a)}/${pad2(b)} (MM/DD) or ${pad2(b)}/${pad2(a)} (DD/MM)`;
        }
      }
    } else {
      return { isoDate: null, yearInferred: false, ambiguous: false };
    }

    if (!hasYear) {
      y = resolveYearForMonthDay(month, day, refDate);
    }

    if (isValidCalendarDate(y, month, day)) {
      return {
        isoDate: `${y}-${pad2(month)}-${pad2(day)}`,
        yearInferred: !hasYear,
        ambiguous,
        ambiguityNote,
      };
    }
  }

  return { isoDate: null, yearInferred: false, ambiguous: false };
}

/**
 * Normalizes a time string ("2:30 PM", "14:30", "9am", "14:30:00") to 24-hour "HH:mm".
 */
export function normalizeTime24h(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const ampmMatch = trimmed.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)$/i);
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    const minute = Number(ampmMatch[2] ?? "0");
    const meridiem = ampmMatch[3].toLowerCase();
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (meridiem === "pm" && hour !== 12) hour += 12;
    return `${pad2(hour)}:${pad2(minute)}`;
  }

  const h24Match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (h24Match) {
    const hour = Number(h24Match[1]);
    const minute = Number(h24Match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return `${pad2(hour)}:${pad2(minute)}`;
  }

  return null;
}

/**
 * Combines normalized YYYY-MM-DD and HH:mm into a local-style ISO string.
 */
export function combineDateAndTimeISO(
  dateStr: string | null | undefined,
  timeStr: string | null | undefined
): { iso: string | null; allDay: boolean } {
  if (!dateStr) return { iso: null, allDay: true };
  const cleanDate = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { iso: null, allDay: true };
  }
  const normTime = normalizeTime24h(timeStr);
  if (!normTime) {
    return { iso: cleanDate, allDay: true };
  }
  return { iso: `${cleanDate}T${normTime}:00`, allDay: false };
}

/**
 * Extracts date part (YYYY-MM-DD) and optional time part (HH:mm) from startISO / endISO.
 */
export function splitISO(iso: string | null | undefined): {
  date: string;
  time: string;
} {
  if (!iso) return { date: "", time: "" };
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/);
  if (!match) return { date: "", time: "" };
  return {
    date: match[1] ?? "",
    time: match[2] ?? "",
  };
}

/**
 * Parses an ISO date or datetime into a Date object in local wall time (without UTC shift on date-only strings).
 */
export function parseLocalDateTime(iso: string | null | undefined, endOfDayIfDateOnly = false): Date | null {
  if (!iso) return null;
  const dateOnly = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]) - 1;
    const d = Number(dateOnly[3]);
    return endOfDayIfDateOnly
      ? new Date(y, m, d, 23, 59, 59, 999)
      : new Date(y, m, d, 0, 0, 0, 0);
  }
  const dtMatch = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (dtMatch) {
    return new Date(
      Number(dtMatch[1]),
      Number(dtMatch[2]) - 1,
      Number(dtMatch[3]),
      Number(dtMatch[4]),
      Number(dtMatch[5]),
      Number(dtMatch[6] ?? "0")
    );
  }
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Formats an ISO date/time string for user display according to Settings.dateFormat.
 */
export function formatDateDisplay(
  iso: string | null | undefined,
  pref: DateFormatPref = "locale"
): string {
  if (!iso) return "";
  const { date } = splitISO(iso);
  if (!date) return iso;
  const [y, m, d] = date.split("-").map(Number);

  if (pref === "YYYY-MM-DD") return `${y}-${pad2(m)}-${pad2(d)}`;
  if (pref === "MM/DD/YYYY") return `${pad2(m)}/${pad2(d)}/${y}`;
  if (pref === "DD/MM/YYYY") return `${pad2(d)}/${pad2(m)}/${y}`;

  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(dt);
}

export function formatTimeDisplay(iso: string | null | undefined): string {
  const { time } = splitISO(iso);
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  const dt = new Date(2000, 0, 1, h, m);
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(dt);
}

export function formatDateTimeRange(
  record: Pick<SolicitRecord, "startISO" | "endISO" | "allDay" | "timezone">,
  pref: DateFormatPref = "locale"
): string {
  if (!record.startISO) return "Date TBD";
  const startDateStr = formatDateDisplay(record.startISO, pref);
  const startTimeStr = record.allDay ? "" : formatTimeDisplay(record.startISO);
  const endDateStr = record.endISO ? formatDateDisplay(record.endISO, pref) : "";
  const endTimeStr = record.endISO && !record.allDay ? formatTimeDisplay(record.endISO) : "";

  const startPart = startTimeStr ? `${startDateStr} at ${startTimeStr}` : startDateStr;
  if (!record.endISO) {
    return record.timezone ? `${startPart} (${record.timezone})` : startPart;
  }

  const sameDay = splitISO(record.startISO).date === splitISO(record.endISO).date;
  let result: string;
  if (sameDay) {
    if (endTimeStr && endTimeStr !== startTimeStr) {
      result = `${startPart} – ${endTimeStr}`;
    } else {
      result = startPart;
    }
  } else {
    const endPart = endTimeStr ? `${endDateStr} at ${endTimeStr}` : endDateStr;
    result = `${startPart} → ${endPart}`;
  }

  return record.timezone ? `${result} (${record.timezone})` : result;
}

/**
 * Resolves the date preference string for normalizeDateInput from Settings and optional Group profile.
 */
export function resolveDateOrderPref(
  settingsPref: DateFormatPref,
  group?: Group | null
): "auto" | "MM/DD" | "DD/MM" {
  if (group?.dateFormatPref && group.dateFormatPref !== "auto") {
    return group.dateFormatPref;
  }
  if (settingsPref === "MM/DD/YYYY") return "MM/DD";
  if (settingsPref === "DD/MM/YYYY") return "DD/MM";
  return "auto";
}

function escapeICS(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function formatICSDateTime(iso: string, allDay: boolean): string {
  const { date, time } = splitISO(iso);
  const compactDate = date.replace(/-/g, "");
  if (allDay || !time) {
    return compactDate;
  }
  const compactTime = time.replace(/:/g, "") + "00";
  return `${compactDate}T${compactTime}`;
}

/**
 * Builds an RFC 5545 .ics calendar file string for one or more records.
 */
export function buildICS(
  records: SolicitRecord[],
  groupsById: Map<string, Group>
): string {
  const nowStamp =
    new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SolicitSched//Scheduler//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const r of records) {
    if (!r.startISO) continue;
    const groupName = r.groupId ? groupsById.get(r.groupId)?.name : null;
    const organizerLabel = groupName || r.organizerName || "";
    const location = [r.venue, r.address, r.city].filter(Boolean).join(", ");
    const descParts: string[] = [];
    if (organizerLabel) descParts.push(`Organized by: ${organizerLabel}`);
    if (r.summary) descParts.push(r.summary);
    if (r.fees) descParts.push(`Fees/Donation: ${r.fees}`);
    if (r.paymentInfo) descParts.push(`Payment: ${r.paymentInfo}`);
    if (r.contacts.length > 0) {
      descParts.push(
        "Contacts: " +
          r.contacts
            .map((c) => [c.name, c.role, c.phone, c.email].filter(Boolean).join(" | "))
            .join("; ")
      );
    }
    if (r.notes) descParts.push(`Notes: ${r.notes}`);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${r.id}@solicitsched`);
    lines.push(`DTSTAMP:${nowStamp}`);

    if (r.allDay || !splitISO(r.startISO).time) {
      const startCompact = formatICSDateTime(r.startISO, true);
      lines.push(`DTSTART;VALUE=DATE:${startCompact}`);
      // End date in ICS all-day is exclusive; add 1 day
      const endBase = parseLocalDateTime(r.endISO || r.startISO, false);
      if (endBase) {
        endBase.setDate(endBase.getDate() + 1);
        const endY = endBase.getFullYear();
        const endM = pad2(endBase.getMonth() + 1);
        const endD = pad2(endBase.getDate());
        lines.push(`DTEND;VALUE=DATE:${endY}${endM}${endD}`);
      }
    } else {
      lines.push(`DTSTART:${formatICSDateTime(r.startISO, false)}`);
      if (r.endISO && splitISO(r.endISO).time) {
        lines.push(`DTEND:${formatICSDateTime(r.endISO, false)}`);
      } else {
        const endDt = parseLocalDateTime(r.startISO, false);
        if (endDt) {
          endDt.setHours(endDt.getHours() + 1);
          const endIso = `${endDt.getFullYear()}-${pad2(endDt.getMonth() + 1)}-${pad2(
            endDt.getDate()
          )}T${pad2(endDt.getHours())}:${pad2(endDt.getMinutes())}:00`;
          lines.push(`DTEND:${formatICSDateTime(endIso, false)}`);
        }
      }
    }

    lines.push(`SUMMARY:${escapeICS(r.title)}`);
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeICS(descParts.join("\n\n"))}`);
    }
    if (location) {
      lines.push(`LOCATION:${escapeICS(location)}`);
    }
    if (r.mapLink || r.website) {
      lines.push(`URL:${r.mapLink || r.website}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
