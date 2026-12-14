/**
 * "Other" in a dropdown: the user types a value that isn't in the list. It is
 * kept as a choice only that user sees (see lib/db/user-options.ts).
 * Client-safe, pure.
 */
export const OTHER_VALUE = "__other__";
export const OTHER_MAX_LEN = 80;
/** Most personal choices kept per user per list. */
export const OTHER_MAX_PER_LIST = 100;

/** Tidy a typed value: single spaces, trimmed, bounded. "" when unusable. */
export function cleanOther(raw: string): string {
  // ";" separates several values in one cell (lib/log/multi.ts), so it can't be inside one
  const v = String(raw ?? "").replace(/;/g, ",").replace(/\s+/g, " ").trim().slice(0, OTHER_MAX_LEN);
  return v === OTHER_VALUE ? "" : v;
}

/** The list value matching `v` ignoring case, else `v` itself (so "aws" picks "AWS"). */
export function matchExisting(v: string, list: string[]): string {
  const low = v.toLowerCase();
  return list.find((o) => o.toLowerCase() === low) ?? v;
}

/**
 * Choices for a field: the shared list, then the user's own, then any value
 * already on the entry (someone else's own choice stays visible on their entry).
 */
export function mergeChoices(base: string[], mine: string[], current: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of [...base, ...mine, ...current]) {
    const k = v.toLowerCase();
    if (!v || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}
