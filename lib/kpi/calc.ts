/** Aggregation helpers used by KPI calculators (mirror the COUNTIFS/AVERAGEIFS logic). */
import type { LogRecord, LogValue } from "@/lib/types";
import { addDays, toDate } from "@/lib/utils";
import type { Flag } from "./derive";
import { hasValue, splitMulti } from "@/lib/log/multi";

/** date(value) within [start, end] inclusive (COUNTIFS ">="&start, "<"&(end+1)). */
export function inPeriod(value: LogValue | undefined, start: Date, end: Date): boolean {
  const d = toDate(value);
  if (!d) return false;
  const lo = start.getTime();
  const hi = addDays(end, 1).getTime();
  const t = d.getTime();
  return t >= lo && t < hi;
}

/**
 * For a log with ONE row per month, dated the 1st (Platform Health Log): true when that
 * month overlaps the period. A period from the 10th still counts the month's row.
 */
export function monthInPeriod(value: LogValue | undefined, start: Date, end: Date): boolean {
  const d = toDate(value);
  if (!d) return false;
  const m = (x: Date) => x.getFullYear() * 12 + x.getMonth();
  return m(d) >= m(start) && m(d) <= m(end);
}

export function periodStartsInFuture(start: Date, today: Date): boolean {
  return start.getTime() > today.getTime();
}

function str(v: LogValue | undefined): string {
  return typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);
}

function num(v: LogValue | undefined): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

/** member === null means whole team (no ownership filter). */
export function ownedBy(rec: LogRecord, field: string, member: string | null): boolean {
  if (member === null) return true;
  // a work item assigned to several people counts for each of them
  return hasValue(rec[field], member);
}

export function isOneOf(rec: LogRecord, field: string, values: string[]): boolean {
  return splitMulti(rec[field]).some((v) => values.includes(v)) || values.includes(str(rec[field]));
}

export function count(rows: LogRecord[], pred: (r: LogRecord) => boolean): number {
  let n = 0;
  for (const r of rows) if (pred(r)) n++;
  return n;
}

export function sum(rows: LogRecord[], field: string, pred: (r: LogRecord) => boolean): number {
  let s = 0;
  for (const r of rows) {
    if (!pred(r)) continue;
    const v = num(r[field]);
    if (v !== null) s += v;
  }
  return s;
}

export function average(rows: LogRecord[], field: string, pred: (r: LogRecord) => boolean): number | null {
  let s = 0;
  let n = 0;
  for (const r of rows) {
    if (!pred(r)) continue;
    const v = num(r[field]);
    if (v !== null) {
      s += v;
      n++;
    }
  }
  return n === 0 ? null : s / n;
}

/** share of rows matching pred where `field` === yes. null if no rows match pred. */
export function share(
  rows: LogRecord[],
  pred: (r: LogRecord) => boolean,
  field: string,
  yes = "Yes",
): number | null {
  const denom = count(rows, pred);
  if (denom === 0) return null;
  const n = count(rows, (r) => pred(r) && str(r[field]) === yes);
  return n / denom;
}

/**
 * Flag ratio: count(flag==1) / (count(flag==1)+count(flag==0)), null if denom 0.
 * Matches the workbook "within SLA / success / on-time / compliance" ratios.
 */
export function flagRatio(
  rows: LogRecord[],
  pred: (r: LogRecord) => boolean,
  flagFn: (r: LogRecord) => Flag,
): number | null {
  let ones = 0;
  let zeros = 0;
  for (const r of rows) {
    if (!pred(r)) continue;
    const f = flagFn(r);
    if (f === 1) ones++;
    else if (f === 0) zeros++;
  }
  const denom = ones + zeros;
  return denom === 0 ? null : ones / denom;
}

export { str as readStr, num as readNum };
