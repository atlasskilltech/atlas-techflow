import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Tailwind-aware className combiner. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Parse a stored value into a Date, or null if it is not a usable date. */
export function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Start of day (local) for a date. */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Add days to a date (returns new Date). */
export function addDays(d: Date, days: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + days);
  return r;
}

/** First day of the month containing d. */
export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** Last day of the month containing d. */
export function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

/** Add whole months (mirrors Excel EDATE). */
export function addMonths(d: Date, months: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + months, 1);
}

/** Hours difference (b - a) as a floating number. */
export function hoursBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 36e5;
}

/** Round to n decimals. */
export function round(n: number, decimals = 0): number {
  const f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}

/** Every date and time in TechTrack is Indian Standard Time, whatever the browser or server is set to. */
export const IST_ZONE = "Asia/Kolkata";

/** A Date whose LOCAL getters read IST wall-clock time, whatever the machine's timezone. */
export function istClock(now: Date = new Date()): Date {
  return new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60_000);
}

/** "YYYY-MM-DDTHH:mm:ss" in IST of a moment. */
const istIso = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 19);

/** "YYYY-MM-DD" in IST of a moment (default: now). */
export function istDay(at: Date | string = new Date()): string {
  const d = toDate(at);
  return d ? istIso(d).slice(0, 10) : "";
}

/** "YYYY-MM-DD HH:mm" in IST of a moment, for exports. */
export function istStamp(at: Date | string): string {
  const d = toDate(at);
  return d ? istIso(d).slice(0, 16).replace("T", " ") : "";
}

/**
 * The wall-clock "YYYY-MM-DDTHH:mm:ss" a value stands for:
 *  - a moment (ISO text with Z / an offset, or epoch ms) is read in IST;
 *  - text without a zone ("2026-12-23", "2026-12-23T00:03") already IS the IST wall clock;
 *  - a Date object is a calendar date built from local parts (period starts, istClock()), read as such.
 */
function wallClock(value: unknown): string | null {
  const d = toDate(value);
  if (!d) return null;
  if (typeof value === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(:\d{2})?(?:\.\d+)?)?$/.exec(value.trim());
    if (m) return `${m[1]}T${m[2] ?? "00:00"}${m[3] ?? ":00"}`;
    if (/(?:z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) return istIso(d);
  }
  if (typeof value === "number") return istIso(d);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

/** Format an ISO/stored date as a short IST date (e.g. 30 Nov 2026). */
export function fmtDate(value: unknown): string {
  const w = wallClock(value);
  if (!w) return "";
  return new Date(`${w}Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

/** The IST time of a value (e.g. 10:15). */
export function fmtTime(value: unknown): string {
  return wallClock(value)?.slice(11, 16) ?? "";
}

/** fmtTime, or "" when only the day is known (stored as exactly midnight IST), so no 00:00 is invented. */
export function fmtKnownTime(value: unknown): string {
  const w = wallClock(value);
  return w && !w.endsWith("T00:00:00") ? w.slice(11, 16) : "";
}

/** Format a date-time in IST (e.g. 30 Nov 2026, 10:15). */
export function fmtDateTime(value: unknown): string {
  const day = fmtDate(value);
  return day ? `${day}, ${fmtTime(value)}` : "";
}

/** For a date input value="YYYY-MM-DD" (IST). */
export function toDateInput(value: unknown): string {
  return wallClock(value)?.slice(0, 10) ?? "";
}

/** For a datetime-local input value="YYYY-MM-DDTHH:mm" (IST). */
export function toDateTimeInput(value: unknown): string {
  return wallClock(value)?.slice(0, 16) ?? "";
}

/** Format a ratio as a percentage string. */
export function fmtPct(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${(value * 100).toFixed(decimals)}%`;
}

/** Format a number for display (rounds, strips trailing zeros). */
export function fmtNum(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${round(value, decimals)}`;
}

/** Indian rupee formatter. */
export function fmtInr(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    value,
  );
}

/** A stable short id. */
export function uid(prefix = "id"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Today's date in India, at local midnight. The whole app reads "now" through here. */
export function today(): Date {
  return startOfDay(istClock());
}
