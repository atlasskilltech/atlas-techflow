/**
 * Derived (auto) columns and red-row rules, mirroring the workbook formulas.
 * These are the single source of truth for both the KPI engine and the log UI.
 */
import type { ConfigState, LogRecord, WorkspaceConfig } from "@/lib/types";
import { hoursBetween, round, toDate } from "@/lib/utils";
import { splitMulti } from "@/lib/log/multi";

export type Flag = 1 | 0 | null;

function str(v: LogValue | undefined): string {
  return typeof v === "string" ? v : v === null || v === undefined ? "" : String(v);
}
type LogValue = string | number | null;

function num(v: LogValue | undefined): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

/** Resolution SLA hours for a bucket name, with a fallback. */
/** Hours used when a severity / priority has no SLA set (by the field it comes from). */
export const SLA_FALLBACK_HOURS: Record<string, number> = { priority: 24, severity: 72 };

export function slaFor(bucket: string, slaHours: Record<string, number>, fallback: number): number {
  const v = slaHours[bucket];
  return typeof v === "number" ? v : fallback;
}

/* ----------------------------- IT Ticket Log ----------------------------- */

export function ticketResolutionHours(rec: LogRecord): number | null {
  const a = toDate(rec.loggedAt);
  const b = toDate(rec.resolvedAt);
  if (!a || !b) return null;
  return round(hoursBetween(a, b), 1);
}

/**
 * Within SLA (1/0/null). null = still open inside SLA (not yet counted).
 * sla default for tickets = 24h.
 */
export function ticketWithinSla(rec: LogRecord, slaHours: Record<string, number>, now: Date): Flag {
  const logged = toDate(rec.loggedAt);
  if (!logged) return null;
  const sla = slaFor(str(rec.priority), slaHours, SLA_FALLBACK_HOURS.priority);
  const resolved = toDate(rec.resolvedAt);
  if (!resolved) {
    return hoursBetween(logged, now) > sla ? 0 : null;
  }
  return hoursBetween(logged, resolved) <= sla ? 1 : 0;
}

/* --------------------------- Onboarding & Exit --------------------------- */

export function onboardingCompletedOn(rec: LogRecord): Date | null {
  const account = toDate(rec.accountOn);
  if (!account) return null;
  if (str(rec.checklistComplete) !== "Yes") return null;
  const device = toDate(rec.deviceOn);
  // MAX(account, device)
  if (device && device.getTime() > account.getTime()) return device;
  return account;
}

export function onboardingOnTime(rec: LogRecord, today: Date): Flag {
  const required = toDate(rec.requiredBy);
  if (!required) return null;
  const completed = onboardingCompletedOn(rec);
  if (!completed) {
    return required.getTime() < today.getTime() ? 0 : null;
  }
  return completed.getTime() <= required.getTime() ? 1 : 0;
}

/* ------------------------------ Work Item Log ---------------------------- */

export function workItemOnTime(rec: LogRecord, today: Date): Flag {
  const committed = toDate(rec.committedDate);
  if (!committed) return null;
  const completed = toDate(rec.completedDate);
  if (!completed) {
    return committed.getTime() < today.getTime() ? 0 : null;
  }
  return completed.getTime() <= committed.getTime() ? 1 : 0;
}

/** Hours from "Started at" to "Resolved at" (null until both are set). */
export function workItemHours(rec: LogRecord): number | null {
  const a = toDate(rec.startedAt);
  const b = toDate(rec.doneAt);
  if (!a || !b || b.getTime() < a.getTime()) return null;
  return round(hoursBetween(a, b), 1);
}

/** The team's story-point defaults: as saved in settings, else the team type's built-in ones. */
export function storyPointDefaults(
  cfg: Pick<WorkspaceConfig, "defaultStoryPoints">,
  config: Pick<ConfigState, "storyPointDefaults"> | undefined,
): Record<string, number> | undefined {
  return config?.storyPointDefaults ?? cfg.defaultStoryPoints;
}

/** The team's turnaround days: as saved in settings, else the team type's built-in ones. */
export function turnaroundDays(
  cfg: Pick<WorkspaceConfig, "defaultTurnaroundDays">,
  config: Pick<ConfigState, "turnaroundDays"> | undefined,
): Record<string, number> | undefined {
  return config?.turnaroundDays ?? cfg.defaultTurnaroundDays;
}

/**
 * Story points a work item counts for: the number typed on it, else the default
 * for its work type (the largest when it has several), else null.
 */
export function effectiveStoryPoints(rec: LogRecord, defaults: Record<string, number> | undefined): number | null {
  const typed = num(rec.storyPoints);
  if (typed !== null) return typed;
  if (!defaults) return null;
  let best: number | null = null;
  for (const t of splitMulti(rec.workType)) {
    const v = defaults[t];
    if (typeof v === "number" && Number.isFinite(v) && (best === null || v > best)) best = v;
  }
  return best;
}

/** Rating given when a resolved ticket was not rated: the problem was resolved. */
export const UNRATED_RATING = 5;

/**
 * The requester rating a finished work item / resolved bug counts for: the rating
 * given (1-5), else 5. Null while it is not finished, or when a portal closed it
 * as invalid / cancelled (nothing was resolved).
 */
export function ratingCounted(rec: LogRecord): number | null {
  const done = toDate(rec.completedDate) ?? toDate(rec.resolvedAt);
  if (!done) return null;
  if (str(rec.syncStatus) === "invalid") return null;
  const v = num(rec.stakeholderRating);
  return v !== null && v >= 1 && v <= 5 ? v : UNRATED_RATING;
}

/* ------------------------------- Release Log ----------------------------- */

export function releaseSuccess(rec: LogRecord): Flag {
  if (!toDate(rec.releaseDate)) return null;
  const ok = str(rec.outcome) === "Successful" && str(rec.criticalDefect7d) !== "Yes";
  return ok ? 1 : 0;
}

/* --------------------------- Bug & Incident Log -------------------------- */

export function bugResolutionHours(rec: LogRecord): number | null {
  const a = toDate(rec.reportedAt);
  const b = toDate(rec.resolvedAt);
  if (!a || !b) return null;
  return round(hoursBetween(a, b), 1);
}

export function bugWithinSla(rec: LogRecord, slaHours: Record<string, number>, now: Date): Flag {
  const reported = toDate(rec.reportedAt);
  if (!reported) return null;
  const sla = slaFor(str(rec.severity), slaHours, SLA_FALLBACK_HOURS.severity);
  const resolved = toDate(rec.resolvedAt);
  if (!resolved) {
    return hoursBetween(reported, now) > sla ? 0 : null;
  }
  return hoursBetween(reported, resolved) <= sla ? 1 : 0;
}

/* --------------------------- Platform Health Log ------------------------- */

export function platformAllOk(rec: LogRecord): Flag {
  if (!toDate(rec.month)) return null;
  const cost = num(rec.cloudCost);
  const budget = num(rec.budget);
  const costOk = cost === null || budget === null ? true : cost <= budget;
  const backups = str(rec.backupsVerified);
  const patches = str(rec.patchesOnTime);
  if (backups === "No" || patches === "No" || !costOk) return 0;
  // A check nobody has answered yet (uptime-only rows, one automatic check of two) is no data, not a fail.
  return backups === "Yes" && patches === "Yes" ? 1 : null;
}

/* ------------------------------ Derived map ------------------------------ */

export interface DeriveEnv {
  slaHours: Record<string, number>;
  now: Date;
  today: Date;
  storyPointDefaults?: Record<string, number>;
}

/** Compute all derived (auto) fields for a record in a given log. */
export function deriveFields(logKey: string, rec: LogRecord, env: DeriveEnv): Record<string, LogValue> {
  switch (logKey) {
    case "tickets":
      return {
        resolutionHours: ticketResolutionHours(rec),
        withinSla: ticketWithinSla(rec, env.slaHours, env.now),
      };
    case "onboarding": {
      const c = onboardingCompletedOn(rec);
      return {
        completedOn: c ? c.toISOString() : null,
        onTime: onboardingOnTime(rec, env.today),
      };
    }
    case "workItems":
      return {
        timeTaken: workItemHours(rec),
        onTime: workItemOnTime(rec, env.today),
        pointsCounted: effectiveStoryPoints(rec, env.storyPointDefaults),
        ratingCounted: ratingCounted(rec),
      };
    case "releases":
      return { success: releaseSuccess(rec) };
    case "bugs":
      return {
        resolutionHours: bugResolutionHours(rec),
        withinSla: bugWithinSla(rec, env.slaHours, env.now),
        ratingCounted: ratingCounted(rec),
      };
    case "platformHealth":
      return { allChecksOk: platformAllOk(rec) };
    default:
      return {};
  }
}

/** Whether a record should be highlighted as a red row. */
export function isRedRow(logKey: string, rec: LogRecord, env: DeriveEnv): boolean {
  switch (logKey) {
    case "tickets": {
      const flag = ticketWithinSla(rec, env.slaHours, env.now);
      const logged = toDate(rec.loggedAt);
      const resolved = toDate(rec.resolvedAt);
      const outOfOrder = !!(logged && resolved && resolved.getTime() < logged.getTime());
      return flag === 0 || str(rec.reopened) === "Yes" || outOfOrder;
    }
    case "onboarding":
      return onboardingOnTime(rec, env.today) === 0;
    case "workItems":
      return workItemOnTime(rec, env.today) === 0 || str(rec.reworked) === "Yes";
    case "releases":
      return releaseSuccess(rec) === 0;
    case "bugs": {
      const flag = bugWithinSla(rec, env.slaHours, env.now);
      const reported = toDate(rec.reportedAt);
      const resolved = toDate(rec.resolvedAt);
      const outOfOrder = !!(reported && resolved && resolved.getTime() < reported.getTime());
      return flag === 0 || str(rec.reopened) === "Yes" || outOfOrder;
    }
    case "assets": {
      const inUseManaged =
        str(rec.status) === "In use" && (str(rec.type) === "Laptop" || str(rec.type) === "Desktop");
      const avMissing = inUseManaged && str(rec.antivirus) !== "Yes";
      const purchase = toDate(rec.purchaseDate);
      const warranty = toDate(rec.warrantyExpiry);
      const outOfOrder = !!(purchase && warranty && warranty.getTime() < purchase.getTime());
      return avMissing || outOfOrder;
    }
    case "platformHealth":
      return platformAllOk(rec) === 0;
    default:
      return false;
  }
}
