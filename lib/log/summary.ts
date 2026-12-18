/**
 * The summary above a log table (the layout of the CRM's Live Application
 * Tracking page): status tiles, a people × status break-up whose every number
 * is a filter, and timing / quality tiles for the entries listed. Pure and
 * client-safe; the counts go through the table's own filters
 * (matchesLogFilters), so a number always says how many rows clicking it shows.
 */
import type { LogDef, LogField, LogRecord, LogValue } from "@/lib/types";
import { BLANK, matchesLogFilters, valuesOf, type LogFilterEnv, type LogFilters } from "./filter";
import { round, toDate } from "@/lib/utils";

/**
 * The field the tiles and the break-up columns split by: the status workflow,
 * else a dropdown that means something (status, outcome, severity, priority).
 */
export function groupFieldOf(log: LogDef): LogField | null {
  if (log.statusFlow) return log.fields.find((f) => f.key === log.statusFlow!.field) ?? null;
  const selects = log.fields.filter((f) => f.type === "select" && f.listKey !== "members" && f.hrSource !== "people");
  return (
    selects.find((f) => /status|outcome/i.test(`${f.key} ${f.listKey ?? ""}`)) ??
    selects.find((f) => /severity|priority/i.test(`${f.key} ${f.listKey ?? ""}`)) ??
    null
  );
}

/** The field the break-up rows split by: the owner (Assigned to, Released by…), else the first other dropdown. */
export function rowFieldOf(log: LogDef, ownerKey: string | null, groupKey: string | null): LogField | null {
  if (ownerKey) {
    const f = log.fields.find((x) => x.key === ownerKey);
    if (f) return f;
  }
  return log.fields.find((f) => f.type === "select" && f.key !== groupKey) ?? null;
}

export interface ValueCount {
  value: string;
  count: number;
}

/**
 * One tile per value of the group field, in the list's own order (values in
 * use but not on the list after it, blanks last). Counts respect every other filter.
 */
export function groupCounts(
  records: LogRecord[],
  log: LogDef,
  groupKey: string,
  f: LogFilters,
  env: LogFilterEnv,
  listValues: string[] = [],
): ValueCount[] {
  const counts = new Map<string, number>(listValues.map((v) => [v, 0]));
  for (const r of records) {
    if (!matchesLogFilters(r, log, f, env, groupKey)) continue;
    for (const v of valuesOf(r, groupKey)) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const extra = [...counts.keys()].filter((v) => !listValues.includes(v) && v !== BLANK).sort();
  const out = [...listValues, ...extra].map((value) => ({ value, count: counts.get(value) ?? 0 }));
  if (counts.get(BLANK)) out.push({ value: BLANK, count: counts.get(BLANK)! });
  return out;
}

export interface BreakupRow {
  value: string;
  total: number;
  red: number;
  cells: Record<string, number>;
}

export interface Breakup {
  cols: string[];
  rows: BreakupRow[];
  totals: BreakupRow;
}

/**
 * Rows (e.g. Assigned to) × columns (e.g. Status), over the entries every
 * OTHER filter keeps. An entry with two people counts in each person's row;
 * the totals row counts each entry once.
 */
export function breakup(
  records: LogRecord[],
  log: LogDef,
  rowKey: string,
  colKey: string | null,
  cols: string[],
  f: LogFilters,
  env: LogFilterEnv,
): Breakup {
  const blank = (value: string): BreakupRow => ({ value, total: 0, red: 0, cells: Object.fromEntries(cols.map((c) => [c, 0])) });
  const rows = new Map<string, BreakupRow>();
  const totals = blank("All");
  // the Red column is a filter too, so "Red rows only" must not empty it
  const fNoRed = { ...f, redOnly: false };
  for (const r of records) {
    if (!matchesLogFilters(r, log, fNoRed, env, colKey ? [rowKey, colKey] : rowKey)) continue;
    const red = env.isRed(r);
    const colVals = colKey ? valuesOf(r, colKey) : [];
    const add = (row: BreakupRow) => {
      row.total += 1;
      if (red) row.red += 1;
      for (const c of colVals) if (c in row.cells) row.cells[c] += 1;
    };
    add(totals);
    for (const v of valuesOf(r, rowKey)) {
      if (!rows.has(v)) rows.set(v, blank(v));
      add(rows.get(v)!);
    }
  }
  const list = [...rows.values()].sort((a, b) => (a.value === BLANK ? 1 : b.value === BLANK ? -1 : 0) || b.total - a.total || a.value.localeCompare(b.value));
  return { cols, rows: list, totals };
}

/** "2h 15m", "45m", "3d 4h". */
export function fmtDuration(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return "—";
  const mins = Math.max(0, Math.round(hours * 60));
  if (mins < 60) return `${mins}m`;
  if (mins < 48 * 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(mins / 1440);
  const h = Math.round((mins % 1440) / 60);
  return h ? `${d}d ${h}h` : `${d}d`;
}

/** How long ago, short: "5m", "2h 10m", "3d". */
export function sinceShort(at: LogValue | undefined, now: Date): string | null {
  const d = toDate(at);
  if (!d) return null;
  const hrs = (now.getTime() - d.getTime()) / 3_600_000;
  if (hrs < 0) return null;
  return hrs >= 48 ? `${Math.floor(hrs / 24)}d` : fmtDuration(hrs);
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface Insight {
  key: string;
  label: string;
  value: string;
  sub: string;
  /** Hover text: how it is worked out. */
  tip: string;
  /** For a rate: whether it reads as good, so the tile can be coloured. */
  tone?: "good" | "watch" | "bad";
}

const toneOf = (pct: number, good = true): Insight["tone"] => {
  const p = good ? pct : 100 - pct;
  return p >= 80 ? "good" : p >= 60 ? "watch" : "bad";
};

/**
 * Timing and quality for the entries listed: every "hours" figure the log
 * works out (average, with the median), every ✓/✗ figure (its rate), each
 * rating's average, the share of red rows, and the most common value of
 * one dropdown. At most `max` tiles.
 */
export function insights(
  rows: LogRecord[],
  log: LogDef,
  derivedOf: (rec: LogRecord) => Record<string, unknown>,
  isRed: (rec: LogRecord) => boolean,
  topField: LogField | null,
  max = 6,
): Insight[] {
  const out: Insight[] = [];
  const derived = rows.map(derivedOf);
  for (const d of log.derived) {
    if (d.render === "hours") {
      const xs = derived.map((x) => x[d.key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (!xs.length) continue;
      const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
      out.push({
        key: d.key,
        label: `Avg. ${d.label.toLowerCase()}`,
        value: fmtDuration(avg),
        sub: `Median ${fmtDuration(median(xs))} · ${xs.length} ${xs.length === 1 ? "entry" : "entries"}`,
        tip: `The average ${d.label.toLowerCase()} of the entries listed that have one.`,
      });
    } else if (d.render === "flag") {
      const xs = derived.map((x) => x[d.key]).filter((v) => v === 0 || v === 1) as number[];
      if (!xs.length) continue;
      const yes = xs.filter((v) => v === 1).length;
      const pct = round((yes / xs.length) * 100);
      out.push({
        key: d.key,
        label: d.label,
        value: `${pct}%`,
        sub: `${yes} of ${xs.length}`,
        tip: `Share of the entries listed (where it applies) marked ✓ for ${d.label}.`,
        tone: toneOf(pct),
      });
    }
  }
  for (const fl of log.fields.filter((x) => x.type === "rating")) {
    const xs = rows.map((r) => Number(r[fl.key])).filter((n) => Number.isFinite(n) && n > 0);
    if (!xs.length) continue;
    const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
    out.push({
      key: fl.key,
      label: `Avg. ${fl.label.replace(/\s*\(.*\)\s*$/, "").toLowerCase()}`,
      value: `${round(avg, 1)} / ${fl.max ?? 5}`,
      sub: `${xs.length} rated`,
      tip: `Average of the ratings given, over the entries listed.`,
      tone: avg >= 4 ? "good" : avg >= 3 ? "watch" : "bad",
    });
  }
  if (rows.length) {
    const red = rows.filter(isRed).length;
    const pct = round((red / rows.length) * 100);
    out.push({
      key: "red",
      label: "Needs attention",
      value: `${pct}%`,
      sub: `${red} of ${rows.length} entries`,
      tip: "Share of the entries listed that need attention (red rows): overdue, finished late, reworked or failed a check.",
      tone: toneOf(pct, false),
    });
  }
  if (topField && rows.length) {
    const counts = new Map<string, number>();
    for (const r of rows) for (const v of valuesOf(r, topField.key)) if (v !== BLANK) counts.set(v, (counts.get(v) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (top) {
      out.push({
        key: `top:${topField.key}`,
        label: `Top ${topField.label.toLowerCase()}`,
        value: top[0],
        sub: `${top[1]} ${top[1] === 1 ? "entry" : "entries"} (${round((top[1] / rows.length) * 100)}%)`,
        tip: `The ${topField.label.toLowerCase()} with the most entries listed.`,
      });
    }
  }
  return out.slice(0, max);
}
