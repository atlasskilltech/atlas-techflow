/**
 * The time a work item was created, shown beside its "Date created".
 *
 * "Date created" stays a DATE field — KPI periods, filters, the committed-date auto-fill, the
 * ticket email and the portal sync all read it as a day. The time lives in a separate auto field
 * (`createdTime`, "YYYY-MM-DDTHH:mm" in IST, like "Resolved at") and is only ever SHOWN with the
 * date when both name the same day: if someone edits "Date created" later, the stale time is not
 * shown beside a different day.
 */
import type { LogRecord, LogValue } from "@/lib/types";
import { toDateInput } from "@/lib/utils";

export const CREATED_TIME_KEY = "createdTime";
/** The logs whose rows carry a creation time. */
export const CREATED_TIME_LOGS = new Set(["workItems"]);

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DDTHH:mm" in IST, whatever the server's time zone. */
export function istDateTimeOf(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

/**
 * Stamp the creation time on a new row of a log that carries one. Only when the row is dated
 * TODAY (IST) or has no date yet: an imported or back-dated entry was not created now, so no
 * time is invented for it. A time already on the row is kept.
 */
export function stampCreatedTime(logKey: string, rec: LogRecord, now: Date = new Date()): void {
  if (!CREATED_TIME_LOGS.has(logKey)) return;
  if (typeof rec[CREATED_TIME_KEY] === "string" && rec[CREATED_TIME_KEY]) return;
  const stamp = istDateTimeOf(now);
  const day = typeof rec.dateCreated === "string" ? rec.dateCreated.slice(0, 10) : "";
  if (day && day !== stamp.slice(0, 10)) return;
  rec[CREATED_TIME_KEY] = stamp;
}

/** The creation time to show for this date, or null when it does not belong to the same day. */
export function timeForDate(dateValue: LogValue | undefined, time: LogValue | undefined): string | null {
  if (typeof time !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time)) return null;
  const day = typeof dateValue === "string" ? dateValue.slice(0, 10) : toDateInput(dateValue);
  return day && time.slice(0, 10) === day ? time : null;
}

/**
 * The creation time of an EXISTING manually added row, from its database insert time, under the
 * same rule as a new one (only when that time falls on the row's own "Date created"). Synced
 * portal rows are not touched here: the sync fills theirs with the portal's own raise time.
 */
export function backfillTimeFor(rec: Record<string, unknown>, insertedAt: Date): string | null {
  if (typeof rec[CREATED_TIME_KEY] === "string" && rec[CREATED_TIME_KEY]) return null;
  const stamp = istDateTimeOf(insertedAt);
  const day = typeof rec.dateCreated === "string" ? rec.dateCreated.slice(0, 10) : "";
  return day && day === stamp.slice(0, 10) ? stamp : null;
}
