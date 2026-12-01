import { ECONOMY_LIMITS } from "@/config/gemini";
import type { Correction, Group, SolicitRecord } from "@/types/models";

const DEFAULT_MAX_LEARNING_CHARS = ECONOMY_LIMITS.standardLearningChars;

/**
 * Compares original AI draft values with user-confirmed values and returns Correction entries
 * for every meaningful difference.
 */
export function collectCorrectionsFromDiff(
  original: Partial<Record<string, unknown>>,
  updated: SolicitRecord,
  groupName?: string | null
): Array<Omit<Correction, "id" | "createdAt" | "updatedAt" | "count">> {
  const fieldsToTrack: Array<{
    key: string;
    origVal: unknown;
    newVal: unknown;
  }> = [
    { key: "kind", origVal: original.kind, newVal: updated.kind },
    { key: "title", origVal: original.title, newVal: updated.title },
    { key: "category", origVal: original.category, newVal: updated.category },
    { key: "organizerName", origVal: original.organizerName, newVal: updated.organizerName },
    { key: "startISO", origVal: original.startISO, newVal: updated.startISO },
    { key: "endISO", origVal: original.endISO, newVal: updated.endISO },
    { key: "venue", origVal: original.venue, newVal: updated.venue },
    { key: "address", origVal: original.address, newVal: updated.address },
    { key: "fees", origVal: original.fees, newVal: updated.fees },
    { key: "paymentInfo", origVal: original.paymentInfo, newVal: updated.paymentInfo },
    { key: "rsvpDeadlineISO", origVal: original.rsvpDeadlineISO, newVal: updated.rsvpDeadlineISO },
    { key: "dressCode", origVal: original.dressCode, newVal: updated.dressCode },
    { key: "requirements", origVal: original.requirements, newVal: updated.requirements },
  ];

  const contextSnippet = (updated.rawText || updated.summary || updated.title || "")
    .slice(0, 140)
    .replace(/\s+/g, " ")
    .trim();

  const out: Array<Omit<Correction, "id" | "createdAt" | "updatedAt" | "count">> = [];

  for (const item of fieldsToTrack) {
    const a = String(item.origVal ?? "").trim();
    const b = String(item.newVal ?? "").trim();
    if (!a && !b) continue;
    if (a === b) continue;
    out.push({
      field: item.key,
      aiValue: a || "(empty)",
      correctedValue: b || "(empty)",
      groupId: updated.groupId,
      groupName: groupName || null,
      organizerName: updated.organizerName,
      context: contextSnippet || null,
    });
  }

  return out;
}

/**
 * Builds the few-shot learning-context block sent to Gemini during extraction.
 * Prefers corrections matching targetGroup / organizerName, then most frequent global ones.
 * Strictly capped to ~1,500 tokens (~6,000 characters).
 */
export function buildLearningContextBlock(options: {
  corrections: Correction[];
  groups: Group[];
  targetGroupHint?: string | null;
  customInstructions?: string;
  economyMode?: boolean;
}): string {
  const { corrections, groups, targetGroupHint, customInstructions, economyMode } = options;
  const maxChars = economyMode
    ? ECONOMY_LIMITS.maxLearningChars
    : DEFAULT_MAX_LEARNING_CHARS;
  const sections: string[] = [];

  if (customInstructions && customInstructions.trim()) {
    sections.push(`USER CUSTOM INSTRUCTIONS:\n${customInstructions.trim()}`);
  }

  // Group profiles summary (known aliases, usual venue, date preference)
  if (groups.length > 0) {
    const matchedGroups = targetGroupHint
      ? groups.filter(
          (g) =>
            g.name.toLowerCase().includes(targetGroupHint.toLowerCase()) ||
            g.aliases.some((a) => a.toLowerCase().includes(targetGroupHint.toLowerCase()))
        )
      : [];
    const profilePool = matchedGroups.length > 0 ? matchedGroups : groups.slice(0, economyMode ? 6 : 12);
    const profileLines = profilePool.map((g) => {
      const parts = [`Group: "${g.name}"`];
      if (g.aliases.length > 0) parts.push(`aliases=[${g.aliases.join(", ")}]`);
      if (g.usualVenue) parts.push(`usualVenue="${g.usualVenue}"`);
      if (g.dateFormatPref && g.dateFormatPref !== "auto") {
        parts.push(`dateFormat=${g.dateFormatPref}`);
      }
      if (g.typicalContact?.name) {
        parts.push(`typicalContact="${g.typicalContact.name}"`);
      }
      return `- ${parts.join("; ")}`;
    });
    if (profileLines.length > 0) {
      sections.push(`KNOWN GROUP PROFILES:\n${profileLines.join("\n")}`);
    }
  }

  // Rank corrections: matching group/organizer first, then by frequency and recency
  if (corrections.length > 0) {
    const hintLower = targetGroupHint?.toLowerCase().trim() || "";
    const scored = [...corrections].sort((a, b) => {
      const aMatch =
        hintLower &&
        ((a.groupName && a.groupName.toLowerCase().includes(hintLower)) ||
          (a.organizerName && a.organizerName.toLowerCase().includes(hintLower)))
          ? 1
          : 0;
      const bMatch =
        hintLower &&
        ((b.groupName && b.groupName.toLowerCase().includes(hintLower)) ||
          (b.organizerName && b.organizerName.toLowerCase().includes(hintLower)))
          ? 1
          : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      if (a.count !== b.count) return b.count - a.count;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    const correctionLines: string[] = [];
    let runningLen = sections.join("\n\n").length;

    for (const c of scored) {
      const scope = c.groupName || c.organizerName || "Global";
      const line = `- [${scope}] "${c.field}": "${c.aiValue}" -> "${c.correctedValue}"${
        !economyMode && c.context ? ` ("${c.context.slice(0, 60)}")` : ""
      }`;
      if (runningLen + line.length + 60 > maxChars) {
        break;
      }
      correctionLines.push(line);
      runningLen += line.length + 1;
    }

    if (correctionLines.length > 0) {
      sections.push(
        `PAST USER CORRECTIONS:\n${correctionLines.join("\n")}`
      );
    }
  }

  return sections.join("\n\n").slice(0, maxChars);
}

/**
 * Merges device-local corrections with shared Root corrections,
 * deduplicating matching signatures and summing reinforcement counts.
 */
export function mergeCorrections(
  localCorrections: Correction[],
  rootCorrections: Correction[]
): Correction[] {
  const bySig = new Map<string, Correction>();
  const makeSig = (c: Correction) =>
    [
      c.field.toLowerCase().trim(),
      c.aiValue.toLowerCase().trim(),
      c.correctedValue.toLowerCase().trim(),
      (c.groupName || "").toLowerCase().trim(),
      (c.organizerName || "").toLowerCase().trim(),
    ].join("::");

  for (const c of rootCorrections) {
    bySig.set(makeSig(c), { ...c });
  }
  for (const c of localCorrections) {
    const sig = makeSig(c);
    const existing = bySig.get(sig);
    if (existing) {
      bySig.set(sig, {
        ...c,
        count: Math.max(c.count, existing.count),
        updatedAt: c.updatedAt > existing.updatedAt ? c.updatedAt : existing.updatedAt,
      });
    } else {
      bySig.set(sig, { ...c });
    }
  }

  return Array.from(bySig.values()).sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}
