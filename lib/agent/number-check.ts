/**
 * The number check (ATLAS Agent Autonomy Standard v1, Phase 4). Client-safe and pure.
 *
 * After every final answer (chat, IntelligenceOS ask, mission) the figures in the answer are
 * checked against the turn's tool results. Ignored: years 1900–2100, dates, times, list ordinals,
 * and numbers ≤ 10 that are not followed by %. A figure is supported when it appears in the tool
 * results (as a value, or formatted with commas / Indian grouping / %), or is a percentage
 * computed from two tool values to 1 decimal.
 */

export interface NumberCheck {
  /** Figures checked (after the ignore rules). */
  checked: number;
  /** The figures not found in the tool results, as written in the answer. */
  unsupported: string[];
}

export interface Figure {
  text: string;
  value: number;
  percent: boolean;
  decimals: number;
}

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";

/** Text with dates, times, URLs and list ordinals blanked out. Pure. */
export function stripNonFigures(text: string): string {
  return String(text ?? "")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\b\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?\b/g, " ")
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, " ")
    .replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}(?:\\s*,?\\s*\\d{4})?`, "gi"), " ")
    .replace(new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s*,?\\s*\\d{4})?`, "gi"), " ")
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi, " ")
    .replace(/\b\d{1,2}\s*(?:am|pm)\b/gi, " ")
    .replace(/^\s*\d+[.)]\s+/gm, " ");
}

const decimalsOf = (s: string) => (s.includes(".") ? s.split(".")[1].length : 0);

/** The figures in an answer that must be traced. Pure. */
export function extractFigures(text: string): Figure[] {
  const out: Figure[] = [];
  const re = /(?<![\w.,])(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?!\w|\.\d|,\d)(\s*%)?/g;
  const clean = stripNonFigures(text);
  for (const m of clean.matchAll(re)) {
    const raw = m[1].replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const percent = !!m[2];
    if (!percent && !raw.includes(".") && value >= 1900 && value <= 2100) continue; // a year
    if (!percent && value <= 10) continue;
    out.push({ text: m[0].trim(), value, percent, decimals: decimalsOf(raw) });
  }
  return out;
}

/** Every number found in the tool results (and other evidence). Pure. */
export function sourceNumbers(sources: string[]): number[] {
  const set = new Set<number>();
  for (const s of sources) {
    for (const m of String(s ?? "").matchAll(/-?\d[\d,]*(?:\.\d+)?/g)) {
      const v = Number(m[0].replace(/,/g, ""));
      if (Number.isFinite(v)) set.add(Math.abs(v));
      if (set.size >= 2000) break;
    }
  }
  return [...set];
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Is this figure in the tool results, or a percentage of two of them? Pure. */
export function isSupported(f: Figure, nums: number[], numSet = new Set(nums)): boolean {
  if (numSet.has(f.value)) return true;
  // a rounded form of a tool value ("12.3" for 12.34), never a different integer
  if (f.decimals > 0 && nums.some((n) => round(n, f.decimals) === f.value)) return true;
  if (!f.percent) return false;
  const d = Math.min(1, f.decimals);
  const pool = nums.filter((n) => n > 0).slice(0, 400);
  for (const a of pool) for (const b of pool) if (a <= b * 10 && round((a / b) * 100, d) === round(f.value, d)) return true;
  return false;
}

/** Check an answer against the turn's tool results. Pure. */
export function checkNumbers(answer: string, sources: string[]): NumberCheck {
  const figures = extractFigures(answer);
  if (!figures.length) return { checked: 0, unsupported: [] };
  const nums = sourceNumbers(sources);
  const numSet = new Set(nums);
  const unsupported = [...new Set(figures.filter((f) => !isSupported(f, nums, numSet)).map((f) => f.text))];
  return { checked: figures.length, unsupported };
}

export function unsupportedNote(n: number): string {
  return `Note: ${n} figure(s) above could not be traced to the data and may be inaccurate.`;
}

export function fixPrompt(unsupported: string[]): string {
  return `These figures in your answer could not be found in the tool results: ${unsupported.join(", ")}. Fix them using only the tool results, or remove them. Reply with the corrected answer only.`;
}
