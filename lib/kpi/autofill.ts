/**
 * Fields TechTrack fills by itself so the KPI table fills from the tickets
 * alone. Pure — no DB — and unit tested; lib/sync/autofill-store.ts applies it
 * after every sync run.
 *
 * Every value filled here is remembered in a hidden marker field (auto*). On
 * the next pass a field that still equals its marker is recalculated (the
 * rules or the work type changed); a field someone changed by hand no longer
 * equals its marker and is left alone.
 *
 *  - Work Item Log · Story points: 5 for a ticket raised on a portal (synced in); otherwise the
 *    work type's default (largest of several).
 *  - Work Item Log · Committed date: date created + the work type's turnaround
 *    days, when nothing (the portal's due date, a person) set one.
 *  - Release Log · Post-release defects (7 days) and Critical defect within 7
 *    days: bugs on the release's platform reported in the 7 days after it went
 *    live, and whether any was P1. "No" only once the 7 days have passed.
 */
import type { LogRecord, LogValue } from "@/lib/types";
import { splitMulti } from "@/lib/log/multi";
import { toDate } from "@/lib/utils";

export interface AutoRules {
  /** Story points by work type. */
  storyPoints?: Record<string, number>;
  /** Days from "Date created" to the committed date, by work type. */
  turnaroundDays?: Record<string, number>;
}

const DAY_MS = 86_400_000;

/** Story points a ticket raised on a portal gets when it arrives in TechTrack (portals have no such field). */
export const PORTAL_STORY_POINTS = 5;

function blank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
}

function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

function same(a: unknown, b: unknown): boolean {
  if (blank(a) && blank(b)) return true;
  const na = num(a);
  const nb = num(b);
  if (na !== null && nb !== null) return na === nb;
  return String(a ?? "") === String(b ?? "");
}

/** A field the pass may (re)calculate: blank, or still holding the value it filled last time. */
function isAuto(rec: LogRecord, field: string, marker: string): boolean {
  if (blank(rec[field])) return true;
  return !blank(rec[marker]) && same(rec[field], rec[marker]);
}

/** The rule's value for a work item's work type(s): the largest when it has several. */
export function ruleFor(workType: LogValue | undefined, table: Record<string, number> | undefined): number | null {
  if (!table) return null;
  let best: number | null = null;
  for (const t of splitMulti(workType)) {
    const v = table[t];
    if (typeof v === "number" && Number.isFinite(v) && (best === null || v > best)) best = v;
  }
  return best;
}

/** "YYYY-MM-DD" + n days. */
export function addDaysIso(date: string, days: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + Math.round(days) * DAY_MS);
  return d.toISOString().slice(0, 10);
}

/** Set (or clear, with null) an auto field and its marker; record what changed. */
function put(out: Record<string, LogValue>, rec: LogRecord, field: string, marker: string, value: LogValue) {
  if (!same(rec[field], value)) out[field] = value;
  if (!same(rec[marker], value)) out[marker] = value;
}

/** Changes for one Work Item Log entry, or null when nothing changes. */
export function autoWorkItem(rec: LogRecord, rules: AutoRules): Record<string, LogValue> | null {
  const out: Record<string, LogValue> = {};
  if (isAuto(rec, "storyPoints", "autoStoryPoints")) {
    // a ticket raised on a portal arrives with none: it counts as 5 (a value typed by hand is kept)
    const points = rec.source === "sync" ? PORTAL_STORY_POINTS : ruleFor(rec.workType, rules.storyPoints);
    put(out, rec, "storyPoints", "autoStoryPoints", points);
  }
  if (isAuto(rec, "committedDate", "autoCommittedDate")) {
    const days = ruleFor(rec.workType, rules.turnaroundDays);
    const created = typeof rec.dateCreated === "string" ? rec.dateCreated : "";
    put(out, rec, "committedDate", "autoCommittedDate", days !== null && created ? addDaysIso(created, days) : null);
  }
  return Object.keys(out).length ? out : null;
}

function samePlatform(a: LogValue | undefined, b: LogValue | undefined): boolean {
  const left = splitMulti(a).map((s) => s.toLowerCase());
  return left.length > 0 && splitMulti(b).some((s) => left.includes(s.toLowerCase()));
}

/** Changes for one Release Log entry from the bugs reported after it, or null. */
export function autoReleaseDefects(rec: LogRecord, bugs: LogRecord[], now: Date): Record<string, LogValue> | null {
  const start = toDate(rec.releasedAt) ?? toDate(rec.releaseDate);
  if (!start || blank(rec.platform)) return null;
  const end = start.getTime() + 7 * DAY_MS;
  let count = 0;
  let critical = false;
  for (const b of bugs) {
    const at = toDate(b.reportedAt);
    if (!at || at.getTime() < start.getTime() || at.getTime() >= end) continue;
    if (!samePlatform(rec.platform, b.platform)) continue;
    count++;
    if (/^p1\b/i.test(String(b.severity ?? "").trim())) critical = true;
  }
  const out: Record<string, LogValue> = {};
  if (isAuto(rec, "postReleaseDefects", "autoPostReleaseDefects")) {
    put(out, rec, "postReleaseDefects", "autoPostReleaseDefects", count);
  }
  if (isAuto(rec, "criticalDefect7d", "autoCriticalDefect7d")) {
    put(out, rec, "criticalDefect7d", "autoCriticalDefect7d", critical ? "Yes" : now.getTime() >= end ? "No" : null);
  }
  return Object.keys(out).length ? out : null;
}

/** Every change the pass makes, by record. */
export function autoFillAll(
  records: { workItems: LogRecord[]; releases: LogRecord[]; bugs: LogRecord[] },
  rules: AutoRules,
  now: Date,
): { logKey: "workItems" | "releases"; id: string; patch: Record<string, LogValue> }[] {
  const out: { logKey: "workItems" | "releases"; id: string; patch: Record<string, LogValue> }[] = [];
  for (const r of records.workItems) {
    const patch = autoWorkItem(r, rules);
    if (patch) out.push({ logKey: "workItems", id: r.id, patch });
  }
  for (const r of records.releases) {
    const patch = autoReleaseDefects(r, records.bugs, now);
    if (patch) out.push({ logKey: "releases", id: r.id, patch });
  }
  return out;
}
