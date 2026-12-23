/**
 * TARA's missions — the pure half (schedules, seeds, the watcher's alert rule). Client-safe.
 * The store and runner are ./missions.ts. ATLAS Agent Autonomy Standard v1, Phases 2 and 5.
 */
import { AGENT_NAME } from "./persona";

export type MissionKind = "analysis" | "watcher" | "eval" | "custom";
/** "weekdays" = Monday to Friday (IST), at the daily time — the same meaning in every ATLAS portal. */
export type MissionSchedule = "daily" | "hourly" | "weekdays";

export interface MissionView {
  id: string;
  key: string | null;
  name: string;
  kind: MissionKind;
  schedule: MissionSchedule;
  /** daily: minutes after IST midnight; hourly: minute past the hour. */
  atMinute: number;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastSummary: string | null;
  /** May it prepare changes (they wait for TARA's owner)? Missing = yes (the seeded missions). */
  mayPrepare?: boolean;
  /** Only act when something new is found: a run that finds nothing new sends nothing (a quiet run). */
  onlyWhenAlert?: boolean;
}

/** The first line a mission run replies with when it found nothing new (onlyWhenAlert). */
export const NOTHING_NEW = "NOTHING_NEW";
/** The stored summary of a quiet run starts with this; the previous report follows it. */
export const QUIET_PREFIX = "Quiet run — nothing new since the last run.";

/** Did the reply say nothing new was found? Pure. */
export function isNothingNew(reply: string): boolean {
  return /^\W*NOTHING[_\s-]?NEW\b/i.test(String(reply || "").trim());
}

/** The last real report of a mission (a quiet run keeps the one before it). Pure. */
export function lastReport(summary: string | null): string {
  const s = String(summary || "");
  if (!s.startsWith(QUIET_PREFIX)) return s;
  const i = s.indexOf("\n---\n");
  return i >= 0 ? s.slice(i + 5) : "";
}

const IST_MS = 5.5 * 3600_000;

/** The next run strictly after `from`. Pure. */
export function nextRunAt(schedule: MissionSchedule, atMinute: number, from: Date): Date {
  const t = from.getTime();
  if (schedule === "hourly") {
    const m = ((Math.round(atMinute) % 60) + 60) % 60;
    const hourStart = Math.floor(t / 3600_000) * 3600_000;
    let next = hourStart + m * 60_000;
    if (next <= t) next += 3600_000;
    return new Date(next);
  }
  const m = ((Math.round(atMinute) % 1440) + 1440) % 1440;
  const istMidnight = Math.floor((t + IST_MS) / 86_400_000) * 86_400_000 - IST_MS;
  let next = istMidnight + m * 60_000;
  if (next <= t) next += 86_400_000;
  if (schedule === "weekdays") {
    // skip Saturday and Sunday in India time
    while ([0, 6].includes(new Date(next + IST_MS).getUTCDay())) next += 86_400_000;
  }
  return new Date(next);
}

/**
 * The agent page's schedule ("hourly", "daily 07:00", "weekdays 09:00") as TARA's schedule +
 * minute, or null for one she can't run (weekly / monthly). Pure.
 */
export function parseSchedule(v: unknown): { schedule: MissionSchedule; atMinute: number } | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (s === "hourly") return { schedule: "hourly", atMinute: 5 };
  const m = /^(daily|weekdays) (\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[2]);
  const min = Number(m[3]);
  if (h > 23 || min > 59) return null;
  return { schedule: m[1] as MissionSchedule, atMinute: h * 60 + min };
}

/** The other way round: "daily 07:00" / "weekdays 09:00" / "hourly". Pure. */
export function scheduleCode(schedule: MissionSchedule, atMinute: number): string {
  if (schedule === "hourly") return "hourly";
  const h = Math.floor(atMinute / 60) % 24;
  const m = atMinute % 60;
  return `${schedule} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "Every day at 07:00 IST", "Every hour at :05". Pure. */
export function scheduleLabel(schedule: MissionSchedule, atMinute: number): string {
  if (schedule === "hourly") return `Every hour at :${String(((atMinute % 60) + 60) % 60).padStart(2, "0")}`;
  const h = Math.floor(atMinute / 60) % 24;
  const m = atMinute % 60;
  return `${schedule === "weekdays" ? "Weekdays (Mon–Fri)" : "Every day"} at ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} IST`;
}

export const DAILY_KEY = "tara_daily_analysis";
export const WATCHER_KEY = "tara_hourly_watcher";
export const EVAL_KEY = "tara_nightly_eval";

export const DAILY_PROMPT = [
  `${AGENT_NAME} daily analysis. Read the whole TechTrack database (techtrack_database: start with op tables, then count / group / find) and the brain below.`,
  "Analyse the main entities — work items / tickets per team type (records_techtrack), portal tickets (portal_tickets_techtrack), reviews and scorecards (reviews_techtrack, workspaces_techtrack.scorecard), uptime (uptime_techtrack), sync health (sync_state_techtrack), Claude projects activity.",
  "Cover: volumes, changes vs the prior 7 days, backlogs, stuck items (no movement), overdue and unassigned work, anomalies, and the top risks.",
  "Give 5–10 concrete insights, each with a number from the tools, then the recommended next actions.",
  "If the data clearly calls for a change (e.g. an entry stuck with no owner), you may prepare it — at most a few, never a deletion unless clearly a duplicate.",
].join("\n");

export interface MissionSeed {
  key: string;
  name: string;
  kind: MissionKind;
  schedule: MissionSchedule;
  atMinute: number;
  prompt: string | null;
}

/** TARA's standing missions, seeded once by their fixed key. */
export const SEEDS: MissionSeed[] = [
  { key: DAILY_KEY, name: `${AGENT_NAME} daily analysis`, kind: "analysis", schedule: "daily", atMinute: 7 * 60, prompt: DAILY_PROMPT },
  { key: WATCHER_KEY, name: `${AGENT_NAME} hourly watcher`, kind: "watcher", schedule: "hourly", atMinute: 5, prompt: null },
  { key: EVAL_KEY, name: `${AGENT_NAME} nightly eval`, kind: "eval", schedule: "daily", atMinute: 2 * 60 + 30, prompt: null },
];

/** A short stable key for a set of alerts (so the watcher alerts only when something changed). Pure. */
export function alertKey(alerts: string[]): string {
  const text = [...alerts].map((a) => a.replace(/\d+/g, "#")).sort().join("|");
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${alerts.length}:${(h >>> 0).toString(36)}`;
}

/** How long the watcher stays quiet about the SAME set of alerts after it last sent them. */
export const WATCHER_RESEND_MS = 24 * 3600_000;

/** last_alert_key is stored as "<key>@<sent at, ms>"; an older plain "<key>" has no time. Pure. */
export function parseAlertStamp(stored: string | null | undefined): { key: string | null; sentAt: number | null } {
  const s = String(stored ?? "").trim();
  if (!s) return { key: null, sentAt: null };
  const at = s.lastIndexOf("@");
  if (at > 0 && /^\d{10,}$/.test(s.slice(at + 1))) return { key: s.slice(0, at), sentAt: Number(s.slice(at + 1)) };
  return { key: s, sentAt: null };
}

/**
 * What the hourly watcher alerts on: the brain's observations that need attention.
 * Alerts only when there is something AND it is not the same set it sent in the last 24 h
 * (a quiet hour in between does not make the same alert new again). `stamp` is what to store
 * in last_alert_key after the run (null = leave it as it is). Pure.
 */
export function watcherDecision(
  observations: string[],
  lastKey: string | null,
  now: number = Date.now(),
): { alert: boolean; alerts: string[]; key: string | null; stamp: string | null } {
  const alerts = observations.filter((o) =>
    /past the committed date|nobody assigned|backlog is growing|one person holds|scorecard is|below target|have a review|SLA|uptime|down right now|breach|stuck/i.test(o),
  );
  if (!alerts.length) return { alert: false, alerts: [], key: null, stamp: null };
  const key = alertKey(alerts);
  const last = parseAlertStamp(lastKey);
  const same = last.key === key && (last.sentAt === null || now - last.sentAt < WATCHER_RESEND_MS);
  return { alert: !same, alerts, key, stamp: same ? null : `${key}@${now}` };
}

/** mission_health for the activity status. Pure. */
export function missionHealth(missions: Pick<MissionView, "key" | "enabled" | "lastRunAt" | "lastOk">[]) {
  const daily = missions.find((m) => m.key === DAILY_KEY);
  return {
    lastDailyRunAt: daily?.lastRunAt ?? null,
    lastDailyOk: daily?.lastOk ?? null,
    missionsEnabled: missions.filter((m) => m.enabled).length,
  };
}
