import type { Group } from "@/types/models";

const GROUP_COLORS = [
  "#2563eb", // blue
  "#7c3aed", // violet
  "#059669", // emerald
  "#d97706", // amber
  "#dc2626", // red
  "#0891b2", // cyan
  "#db2777", // pink
  "#4f46e5", // indigo
  "#65a30d", // lime
  "#ea580c", // orange
];

export function pickGroupColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return GROUP_COLORS[hash % GROUP_COLORS.length];
}

export function normalizeGroupString(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(inc|org|committee|club|assoc|association|the|of|and)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function similarityScore(a: string, b: string): number {
  const na = normalizeGroupString(a);
  const nb = normalizeGroupString(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) {
    return 0.85;
  }
  const dist = levenshtein(na, nb);
  const maxLen = Math.max(na.length, nb.length);
  return Math.max(0, 1 - dist / maxLen);
}

/**
 * Finds the best matching existing Group for a candidate name (checking name + aliases).
 */
export function findBestGroupMatch(
  candidateName: string | null | undefined,
  groups: Group[],
  threshold = 0.78
): { group: Group; score: number } | null {
  if (!candidateName || !candidateName.trim()) return null;
  let best: { group: Group; score: number } | null = null;

  for (const g of groups) {
    const names = [g.name, ...g.aliases];
    for (const n of names) {
      const score = similarityScore(candidateName, n);
      if (score >= threshold && (!best || score > best.score)) {
        best = { group: g, score };
      }
    }
  }
  return best;
}

/**
 * Finds potential duplicate pairs among existing groups for the Groups merge UI.
 */
export function findDuplicateGroupCandidates(
  groups: Group[],
  threshold = 0.72
): Array<{ a: Group; b: Group; score: number }> {
  const pairs: Array<{ a: Group; b: Group; score: number }> = [];
  for (let i = 0; i < groups.length; i += 1) {
    for (let j = i + 1; j < groups.length; j += 1) {
      const a = groups[i];
      const b = groups[j];
      const score = Math.max(
        similarityScore(a.name, b.name),
        ...a.aliases.map((al) => similarityScore(al, b.name)),
        ...b.aliases.map((al) => similarityScore(a.name, al))
      );
      if (score >= threshold) {
        pairs.push({ a, b, score });
      }
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}
