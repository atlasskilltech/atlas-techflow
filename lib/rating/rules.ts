/**
 * When a resolved ticket's requester is asked for a rating. Pure — unit tested.
 * Going forward only: a ticket resolved in the last day, never asked before,
 * not rated already, and not closed as invalid. Turn it off with RATING_MAILS=false.
 */
import type { LogRecord } from "@/lib/types";
import { toDate } from "@/lib/utils";

/** A ticket resolved longer ago than this is not asked (old tickets count as 5/5 unrated). */
export const RATING_ASK_WITHIN_MS = 24 * 3_600_000;

export function ratingMailsOn(): boolean {
  return (
    String(process.env.RATING_MAILS ?? "true").toLowerCase() !== "false" &&
    Boolean(process.env.SENDGRID_API_KEY) &&
    Boolean((process.env.APP_URL ?? "").trim())
  );
}

export function shouldAskForRating(rec: LogRecord, now: Date): boolean {
  const done = toDate(rec.completedDate) ?? toDate(rec.resolvedAt);
  if (!done) return false;
  const age = now.getTime() - done.getTime();
  if (age < 0 || age > RATING_ASK_WITHIN_MS) return false;
  if (rec.ratingRequestedAt) return false;
  const r = Number(rec.stakeholderRating);
  if (Number.isFinite(r) && r >= 1 && r <= 5) return false;
  if (String(rec.syncStatus ?? "") === "invalid") return false;
  return true;
}
