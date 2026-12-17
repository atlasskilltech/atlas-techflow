/**
 * Forgiving match of what a person typed against a list of choices, so that
 * spelling mistakes, short forms and initials still find the right one:
 * "humn resorces" / "HR" → "Human Resources", "swati" → "Swati Khanna",
 * "bug fx" → "Bug fix". Pure, client-safe, unit tested.
 */

const STOP = new Set(["and", "of", "the", "&", "for"]);

/** Lower case, letters and digits only, single spaces. */
export function norm(s: string): string {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const squash = (s: string) => norm(s).replace(/ /g, "");

function initials(s: string): string {
  return norm(s)
    .split(" ")
    .filter((w) => w && !STOP.has(w))
    .map((w) => w[0])
    .join("");
}

/** Edit distance (Levenshtein), stopping early once it is past `max`. */
export function distance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1, how alike two strings are (1 = the same once squashed). */
function similarity(a: string, b: string): number {
  const x = squash(a);
  const y = squash(b);
  if (!x || !y) return 0;
  const len = Math.max(x.length, y.length);
  return 1 - distance(x, y, len) / len;
}

/** Best similarity of the typed text to the choice or to any run of its words ("swati" ~ "Swati Khanna"). */
function score(typed: string, choice: string): number {
  const t = norm(typed);
  const words = norm(choice).split(" ").filter(Boolean);
  let best = similarity(t, choice);
  const n = t.split(" ").length;
  for (let i = 0; i + n <= words.length; i++) best = Math.max(best, similarity(t, words.slice(i, i + n).join(" ")) - 0.02);
  return best;
}

export type FuzzyResult = { match: string } | { candidates: string[] } | { none: true };

/**
 * The one choice `typed` means, or the few it could mean (ask the person), or none.
 * In order: exact (ignoring case, spaces, punctuation) → initials ("HR") →
 * the only choice that starts with / contains it → closest spelling.
 */
export function fuzzyPick(typed: string, choices: string[]): FuzzyResult {
  const t = squash(typed);
  if (!t || !choices.length) return { none: true };
  const exact = choices.filter((c) => squash(c) === t);
  if (exact.length) return { match: exact[0] };

  if (t.length >= 2 && t.length <= 6) {
    const byInitials = choices.filter((c) => initials(c) === t);
    if (byInitials.length === 1) return { match: byInitials[0] };
    if (byInitials.length > 1) return { candidates: byInitials.slice(0, 5) };
  }

  if (t.length >= 3) {
    const starts = choices.filter((c) => squash(c).startsWith(t) || norm(c).split(" ").some((w) => w.startsWith(norm(typed))));
    if (starts.length === 1) return { match: starts[0] };
    const contains = choices.filter((c) => squash(c).includes(t));
    if (contains.length === 1) return { match: contains[0] };
    if (starts.length > 1 && starts.length <= 5) return { candidates: starts };
  }

  const ranked = choices
    .map((c) => ({ c, s: score(typed, c) }))
    .filter((x) => x.s >= 0.7)
    .sort((a, b) => b.s - a.s);
  if (!ranked.length) return { none: true };
  // a clear winner is taken; near ties are asked about
  if (ranked.length === 1 || ranked[0].s - ranked[1].s >= 0.08) return { match: ranked[0].c };
  return { candidates: ranked.slice(0, 5).map((x) => x.c) };
}

/** The `n` choices closest to what was typed, best first (for "did you mean …" buttons). */
export function fuzzyRank(typed: string, choices: string[], n = 6): string[] {
  if (!squash(typed)) return [];
  return choices
    .map((c) => ({ c, s: Math.max(score(typed, c), squash(c).includes(squash(typed)) ? 0.9 : 0) }))
    .filter((x) => x.s >= 0.4)
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.c);
}
