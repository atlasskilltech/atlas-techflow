/** Status workflow helpers: automatic time stamps for each status change. */
import type { LogRecord, LogValue, StatusChange, StatusFlow } from "@/lib/types";
import { toDateInput, toDateTimeInput } from "@/lib/utils";

/** The stored status history (a JSON list), tolerant of blanks and bad data. */
export function parseStatusLog(value: LogValue | undefined): StatusChange[] {
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const list = JSON.parse(value) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (h): h is StatusChange => !!h && typeof h === "object" && typeof h.status === "string" && typeof h.at === "string",
    );
  } catch {
    return [];
  }
}

/**
 * Fields to add to `values` when an entry is saved. If the status changed
 * (or a new entry has one), the change is appended to the history with the
 * current time, and the start / done times (plus the completed date) are
 * filled in when they are still blank. Times the user typed are kept.
 */
export function stampStatus(
  flow: StatusFlow,
  previous: LogRecord | undefined,
  values: Record<string, LogValue>,
  now: Date,
  by?: string,
): Record<string, LogValue> {
  const before = previous?.[flow.field] ?? null;
  const next = values[flow.field] ?? null;
  if (!next || next === before) return {};

  const at = toDateTimeInput(now);
  const history = parseStatusLog(previous?.[flow.historyKey]);
  history.push(by ? { status: String(next), at, by } : { status: String(next), at });
  const out: Record<string, LogValue> = { [flow.historyKey]: JSON.stringify(history) };

  const status = String(next);
  if (flow.startOn.includes(status) && !values[flow.startKey]) out[flow.startKey] = at;
  if (flow.doneOn.includes(status)) {
    const doneAt = values[flow.doneKey] || at;
    if (!values[flow.doneKey]) out[flow.doneKey] = at;
    // the completed date is the day it was resolved
    if (flow.completedDateKey && !values[flow.completedDateKey]) out[flow.completedDateKey] = toDateInput(doneAt);
  }
  return out;
}
