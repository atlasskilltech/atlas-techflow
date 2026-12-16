/** Quick date ranges for the date filter, and how a range reads on the filter pill. Pure — unit tested. */

export interface DateRange {
  /** YYYY-MM-DD */
  start: string;
  /** YYYY-MM-DD */
  end: string;
}

export interface DatePreset {
  id: string;
  label: string;
  range: (today: Date) => DateRange;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** A local date as YYYY-MM-DD. */
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (y: number, m: number, d: number) => isoDay(new Date(y, m, d));
const back = (t: Date, days: number) => isoDay(new Date(t.getFullYear(), t.getMonth(), t.getDate() - days));

export const DATE_PRESETS: DatePreset[] = [
  { id: "this-month", label: "This month", range: (t) => ({ start: day(t.getFullYear(), t.getMonth(), 1), end: day(t.getFullYear(), t.getMonth() + 1, 0) }) },
  { id: "last-month", label: "Last month", range: (t) => ({ start: day(t.getFullYear(), t.getMonth() - 1, 1), end: day(t.getFullYear(), t.getMonth(), 0) }) },
  { id: "last-7", label: "Last 7 days", range: (t) => ({ start: back(t, 6), end: isoDay(t) }) },
  { id: "last-30", label: "Last 30 days", range: (t) => ({ start: back(t, 29), end: isoDay(t) }) },
  {
    id: "this-quarter",
    label: "This quarter",
    range: (t) => {
      const q = Math.floor(t.getMonth() / 3) * 3;
      return { start: day(t.getFullYear(), q, 1), end: day(t.getFullYear(), q + 3, 0) };
    },
  },
  { id: "last-3-months", label: "Last 3 months", range: (t) => ({ start: day(t.getFullYear(), t.getMonth() - 2, 1), end: day(t.getFullYear(), t.getMonth() + 1, 0) }) },
  {
    id: "academic-year",
    label: "Academic year (Jul–Jun)",
    range: (t) => {
      const y = t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1;
      return { start: day(y, 6, 1), end: day(y + 1, 6, 0) };
    },
  },
  { id: "this-year", label: "This year", range: (t) => ({ start: day(t.getFullYear(), 0, 1), end: day(t.getFullYear(), 11, 31) }) },
];

/** The preset a range matches, if any. */
export function presetOf(range: DateRange, today: Date): DatePreset | undefined {
  return DATE_PRESETS.find((p) => {
    const r = p.range(today);
    return r.start === range.start && r.end === range.end;
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? [Number(m[1]), Number(m[2]) - 1, Number(m[3])] : null;
}

/** "1 – 30 Nov 2026", "1 Jul – 16 Dec 2026", "1 Dec 2025 – 31 Jan 2026". */
export function rangeLabel(range: DateRange): string {
  const a = parts(range.start);
  const b = parts(range.end);
  if (!a && !b) return "Any date";
  if (!a) return `Until ${b![2]} ${MONTHS[b![1]]} ${b![0]}`;
  if (!b) return `From ${a[2]} ${MONTHS[a[1]]} ${a[0]}`;
  if (a[0] !== b[0]) return `${a[2]} ${MONTHS[a[1]]} ${a[0]} – ${b[2]} ${MONTHS[b[1]]} ${b[0]}`;
  if (a[1] !== b[1]) return `${a[2]} ${MONTHS[a[1]]} – ${b[2]} ${MONTHS[b[1]]} ${b[0]}`;
  if (a[2] !== b[2]) return `${a[2]} – ${b[2]} ${MONTHS[b[1]]} ${b[0]}`;
  return `${a[2]} ${MONTHS[a[1]]} ${a[0]}`;
}

/** "Jul 2026" for a YYYY-MM-DD or YYYY-MM value. */
export function monthLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "Any month";
}

export { MONTHS };
