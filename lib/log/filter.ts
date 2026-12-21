/**
 * The log table's filters (Work Item Log and every other log). Pure,
 * client-safe, unit tested — the table only holds the state.
 *
 * Within one field the chosen values are an OR ("Platform: CRM or HRMS");
 * different fields are an AND. A field that holds several values ("A; B")
 * matches when any of them is chosen. "(blank)" finds entries with no value.
 */
import { statusLabel } from "./status-label";
import type { LogDef, LogRecord } from "@/lib/types";
import { toDate } from "@/lib/utils";
import { splitMulti } from "./multi";

export const BLANK = "(blank)";

export type LogRangePreset = "any" | "7" | "30" | "90" | "custom";

export interface LogFilters {
  q: string;
  /** "all", or "mine" = entries the viewer is on. */
  scope: "all" | "mine";
  /** field key → chosen values. */
  fields: Record<string, string[]>;
  sources: string[];
  dateField: string;
  datePreset: LogRangePreset;
  from: string;
  to: string;
  redOnly: boolean;
}

export function emptyLogFilters(log: Pick<LogDef, "dateKey">): LogFilters {
  return { q: "", scope: "all", fields: {}, sources: [], dateField: log.dateKey, datePreset: "any", from: "", to: "", redOnly: false };
}

/** The fields offered as filters: every dropdown, plus Yes/No fields. Order follows the form. */
export function filterableFields(log: LogDef): LogDef["fields"] {
  return log.fields.filter((f) => f.type === "select" || f.type === "yesno");
}

/** The date fields a range can be set on (the log's main date first). */
export function dateFields(log: LogDef): LogDef["fields"] {
  const list = log.fields.filter((f) => f.type === "date" || f.type === "datetime");
  return [...list.filter((f) => f.key === log.dateKey), ...list.filter((f) => f.key !== log.dateKey)];
}

export function valuesOf(rec: LogRecord, key: string): string[] {
  const v = splitMulti(rec[key]);
  return v.length ? v : [BLANK];
}

function inRange(rec: LogRecord, f: LogFilters, now: Date): boolean {
  if (f.datePreset === "any") return true;
  const d = toDate(rec[f.dateField]);
  if (!d) return false;
  const at = d.getTime();
  if (f.datePreset === "custom") {
    const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : -Infinity;
    const to = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : Infinity;
    return at >= from && at <= to;
  }
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return at >= start.getTime() - (Number(f.datePreset) - 1) * 86_400_000;
}

export interface LogFilterEnv {
  now: Date;
  /** Whether a row is red (overdue / late / reworked) — isRedRow bound to the log. */
  isRed: (rec: LogRecord) => boolean;
  /** For scope "mine": whether the viewer is on the entry. */
  isMine: (rec: LogRecord) => boolean;
}

/** `skipField`: a field (or fields) whose own filter is ignored — for counts that say what picking a value would show. */
export function matchesLogFilters(rec: LogRecord, log: LogDef, f: LogFilters, env: LogFilterEnv, skipField?: string | string[]): boolean {
  const skip = Array.isArray(skipField) ? skipField : skipField ? [skipField] : [];
  if (f.scope === "mine" && !env.isMine(rec)) return false;
  if (f.sources.length && !f.sources.includes(rec.source)) return false;
  if (f.redOnly && !env.isRed(rec)) return false;
  for (const [key, chosen] of Object.entries(f.fields)) {
    if (skip.includes(key) || !chosen?.length) continue;
    const have = valuesOf(rec, key);
    if (!chosen.some((c) => have.includes(c))) return false;
  }
  if (!inRange(rec, f, env.now)) return false;
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = log.fields
      .map((fl) => {
        const v = String(rec[fl.key] ?? "");
        // a status is also found by its on-screen name ("Completed" finds Done)
        return fl.key === log.statusFlow?.field ? `${v} ${statusLabel(v)}` : v;
      })
      .join(" ")
      .toLowerCase();
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

export function filterLog(records: LogRecord[], log: LogDef, f: LogFilters, env: LogFilterEnv): LogRecord[] {
  return records.filter((r) => matchesLogFilters(r, log, f, env));
}

/**
 * The choices for one field filter, with counts that already respect every
 * OTHER filter — so a count says how many rows picking it would show.
 */
export function fieldOptions(
  records: LogRecord[],
  log: LogDef,
  key: string,
  f: LogFilters,
  env: LogFilterEnv,
  listValues: string[] = [],
): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const v of listValues) counts.set(v, 0);
  for (const r of records) {
    if (!matchesLogFilters(r, log, f, env, key)) continue;
    for (const v of valuesOf(r, key)) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  for (const v of f.fields[key] ?? []) if (!counts.has(v)) counts.set(v, 0);
  return [...counts.entries()]
    .filter(([v, n]) => n > 0 || (f.fields[key] ?? []).includes(v) || v !== BLANK)
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => (a.value === BLANK ? 1 : b.value === BLANK ? -1 : 0) || b.count - a.count || a.value.localeCompare(b.value));
}

/** How many filters are on (the scope and the date field don't count). */
export function logActiveCount(f: LogFilters): number {
  return (
    (f.q.trim() ? 1 : 0) +
    Object.values(f.fields).reduce((n, v) => n + (v?.length ?? 0), 0) +
    f.sources.length +
    (f.datePreset !== "any" ? 1 : 0) +
    (f.redOnly ? 1 : 0)
  );
}

// ── Filters carried in a link (the Dashboard's drill-downs) ─────────────────

/** The query keys a link to a log page may carry to open it filtered. */
const QUERY_KEYS = ["date", "from", "to", "red", "q", "by"] as const;

export interface LogFilterQuery {
  /** the date field the range is on (defaults to the log's main date). */
  date?: string;
  /** YYYY-MM-DD, inclusive. */
  from?: string;
  to?: string;
  /** only the red rows (overdue / past SLA / late / reworked). */
  red?: boolean;
  q?: string;
  /** one person on a field, e.g. { field: "assignedTo", name: "Asha" }. */
  by?: { field: string; name: string };
}

/** `?date=…&from=…&to=…&red=1&q=…&by=field:name` for a link that opens a log filtered. */
export function logFilterQuery(q: LogFilterQuery): string {
  const p = new URLSearchParams();
  if (q.date) p.set("date", q.date);
  if (q.from) p.set("from", q.from);
  if (q.to) p.set("to", q.to);
  if (q.red) p.set("red", "1");
  if (q.q) p.set("q", q.q);
  if (q.by) p.set("by", `${q.by.field}:${q.by.name}`);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Whether a URL's query asks for filters (so the saved ones are set aside). */
export function hasLogFilterQuery(params: URLSearchParams): boolean {
  return QUERY_KEYS.some((k) => params.has(k));
}

/** The filters a link asks for, over a clean slate; null when it asks for none. An unknown field is ignored. */
export function filtersFromQuery(params: URLSearchParams, log: LogDef): LogFilters | null {
  if (!hasLogFilterQuery(params)) return null;
  const f = emptyLogFilters(log);
  const date = params.get("date");
  if (date && dateFields(log).some((x) => x.key === date)) f.dateField = date;
  const iso = /^\d{4}-\d\d-\d\d$/;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (iso.test(from) || iso.test(to)) {
    f.datePreset = "custom";
    f.from = iso.test(from) ? from : "";
    f.to = iso.test(to) ? to : "";
  }
  if (params.get("red") === "1") f.redOnly = true;
  f.q = params.get("q") ?? "";
  const by = params.get("by");
  const at = by ? by.indexOf(":") : -1;
  if (by && at > 0 && at < by.length - 1 && log.fields.some((x) => x.key === by.slice(0, at))) {
    f.fields = { [by.slice(0, at)]: [by.slice(at + 1)] };
  }
  return f;
}

/** Drops the filter keys from a query (after they were applied), keeping anything else. */
export function withoutLogFilterQuery(params: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(params);
  for (const k of QUERY_KEYS) p.delete(k);
  return p;
}
