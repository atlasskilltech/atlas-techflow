/**
 * Backup, patch and cost checks filled from AWS and GitHub. Pure — no network, no DB — unit
 * tested; infra-aws.ts reads AWS, infra-store.ts reads GitHub and writes the rows.
 *
 *  Backups verified  every volume / database of the platform has a backup from the last 8 days
 *                    (a backup exists; it is not a restore test)
 *  Patches on time   no critical Dependabot alert open over 7 days, no high one over 30, and no
 *                    security patch missing on its servers where Systems Manager reports them
 *  Cloud cost        the month so far, of what is tagged with the platform
 *
 * What could not be read is left blank, never "No". A value changed by a person is kept.
 */
import type { LogRecord } from "@/lib/types";
import { REPO_PLATFORMS } from "./map";
import { healthRecordId, platformForSite } from "./uptime";

export const TAG = "Platform";
export const BACKUP_DAYS = 8;
export const PATCH_DAYS = { critical: 7, high: 30 } as const;
const DAY = 86_400_000;

/* ------------------------------ The AWS connection ------------------------------ */

export interface AwsSettings {
  regions: string[];
  /** Rupees per US dollar, for a bill in dollars; null = not set. */
  usd: number | null;
}

/** Saved in the connection's address column: "ap-south-1,us-east-1;usd=88". Null when it isn't valid. */
export function parseAwsSettings(text: unknown): AwsSettings | null {
  const [list = "", rate = ""] = String(text ?? "").split(";");
  const regions = [...new Set(list.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (!regions.length || regions.some((r) => !/^[a-z]{2}(-[a-z]+)+-\d$/.test(r))) return null;
  const raw = rate.replace(/^\s*usd=/i, "").trim();
  const usd = raw ? Number(raw) : null;
  if (usd !== null && !(usd > 0)) return null;
  return { regions, usd };
}

/** "ACCESS_KEY_ID:SECRET" → its two parts, or null. */
export function parseAwsKey(secret: string): { accessKeyId: string; secretAccessKey: string } | null {
  const m = /^([A-Z0-9]{16,128}):(\S{30,})$/.exec(secret.trim());
  return m ? { accessKeyId: m[1], secretAccessKey: m[2] } : null;
}

/* ------------------------------ Which platform is it ------------------------------ */

const KNOWN = new Set([...Object.values(REPO_PLATFORMS), "University website"]);

/**
 * The platforms an AWS resource (or a cost tag) belongs to, out of `targets` (platforms with an owner).
 * The tag wins: "CRM", "CRM + HRMS" for a server they share, "Shared" for one every platform uses.
 * With no tag, a clear production name ("crm-prod") is matched like a monitored site's.
 */
export function platformsOf(tag: string | null | undefined, name: string | null | undefined, targets: string[]): string[] {
  const t = String(tag ?? "").trim();
  if (/^shared$/i.test(t)) return targets;
  const names = t ? t.split("+").map((s) => s.trim().toLowerCase()) : [];
  const n = String(name ?? "").trim();
  if (!t && n && !/(^|[^a-z])(uat|staging|stage|test|dev)([^a-z]|$)/i.test(n)) {
    const guess = platformForSite({ name: n, url: null });
    if (KNOWN.has(guess)) names.push(guess.toLowerCase());
  }
  return targets.filter((p) => names.includes(p.toLowerCase()));
}

/* ------------------------------ The evidence ------------------------------ */

export interface AwsResource {
  kind: "server" | "database";
  id: string;
  name: string;
  tag: string | null;
  /** Its oldest "latest backup" (every volume must have one); null = none, undefined = could not be read. */
  backupAt: Date | null | undefined;
  /** Security patches missing; undefined = not reported by Systems Manager. */
  missingPatches: number | undefined;
}

export interface CostLine {
  /** The Platform tag's value; "" = untagged. */
  tag: string;
  rupees: number;
}

/** A repo's open Dependabot alerts of one severity: when the oldest was raised. */
export interface RepoAlerts {
  repo: string;
  platform: string;
  oldestCritical: Date | null;
  oldestHigh: Date | null;
}

export interface Finding<T> {
  value: T;
  note: string;
}

export interface PlatformFindings {
  backups?: Finding<"Yes" | "No">;
  patches?: Finding<"Yes" | "No">;
  cost?: Finding<number>;
}

const days = (from: Date, now: Date) => Math.floor((now.getTime() - from.getTime()) / DAY);

export function findingsFor(
  platform: string,
  targets: string[],
  ev: { resources: AwsResource[]; costs: CostLine[]; repos: RepoAlerts[] },
  now: Date,
): PlatformFindings {
  const out: PlatformFindings = {};
  const mine = ev.resources.filter((r) => platformsOf(r.tag, r.name, targets).includes(platform));

  // backups: one missing or old = No; else, one that could not be read = unknown
  const read = mine.filter((r) => r.backupAt !== undefined);
  const bad = read.filter((r) => !r.backupAt || now.getTime() - r.backupAt.getTime() > BACKUP_DAYS * DAY);
  if (bad.length) {
    out.backups = { value: "No", note: `AWS: ${bad.map((r) => (r.backupAt ? `${r.name} last backed up ${days(r.backupAt, now)} days ago` : `${r.name} has no full backup`)).join("; ")}` };
  } else if (mine.length && read.length === mine.length) {
    out.backups = { value: "Yes", note: `AWS: backed up in the last ${BACKUP_DAYS} days: ${mine.map((r) => r.name).join(", ")}` };
  }

  // patches: code dependencies (GitHub) and servers (Systems Manager)
  const repos = ev.repos.filter((r) => r.platform.toLowerCase() === platform.toLowerCase());
  const patched = mine.filter((r) => r.missingPatches !== undefined);
  const late: string[] = [];
  for (const r of repos) {
    for (const [sev, at] of [["critical", r.oldestCritical], ["high", r.oldestHigh]] as const) {
      if (at && now.getTime() - at.getTime() > PATCH_DAYS[sev] * DAY) late.push(`${r.repo} has a ${sev} alert open ${days(at, now)} days`);
    }
  }
  for (const r of patched) if (r.missingPatches) late.push(`${r.name} is missing ${r.missingPatches} security patch${r.missingPatches === 1 ? "" : "es"}`);
  if (late.length) out.patches = { value: "No", note: late.join("; ") };
  else if (repos.length || patched.length) {
    const servers = mine.filter((r) => r.kind === "server");
    const parts = [
      ...(repos.length ? [`no overdue alerts in ${repos.map((r) => r.repo).join(", ")}`] : []),
      ...(patched.length ? [`servers patched: ${patched.map((r) => r.name).join(", ")}`] : []),
      ...(servers.some((r) => r.missingPatches === undefined) || !servers.length ? ["server patches not reported"] : []),
    ];
    out.patches = { value: "Yes", note: parts.join("; ") };
  }

  // cost: a shared tag is split equally between its platforms
  let rupees = 0;
  let tagged = false;
  let shared = false;
  for (const c of ev.costs) {
    if (!c.tag) continue;
    const on = platformsOf(c.tag, null, targets);
    if (!on.includes(platform)) continue;
    // every platform named on the tag carries its part, one with no owner too
    const parts = /^shared$/i.test(c.tag.trim()) ? on.length : c.tag.split("+").length;
    tagged = true;
    if (parts > 1) shared = true;
    rupees += c.rupees / parts;
  }
  if (tagged) out.cost = { value: Math.round(rupees), note: `AWS cost tagged ${TAG}${shared ? ", shared costs split equally" : ""}` };
  return out;
}

/* ------------------------------ Writing the row ------------------------------ */

const FIELDS = [
  ["backups", "backupsVerified", "autoBackups", "backupsNote"],
  ["patches", "patchesOnTime", "autoPatches", "patchesNote"],
  ["cost", "cloudCost", "autoCost", "costNote"],
] as const;

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

/** Whether a check still holds the automatic value (so its note applies). */
export function isAuto(rec: LogRecord | null | undefined, field: "backupsVerified" | "patchesOnTime" | "cloudCost"): boolean {
  const auto = FIELDS.find((f) => f[1] === field)![2];
  return !!rec && !blank(rec[auto]) && String(rec[auto]) === String(rec[field] ?? "");
}

/**
 * The platform's row with the findings filled in; null when nothing changes. Only blank fields and
 * ones still holding the last automatic value are set. A blank budget is carried from `lastBudget`.
 */
export function applyFindings(
  stored: LogRecord | null,
  f: PlatformFindings,
  ctx: { platform: string; month: string; owner: string; lastBudget: number | null },
): LogRecord | null {
  if (!f.backups && !f.patches && !f.cost) return null;
  const base: LogRecord =
    stored ??
    ({ id: healthRecordId(ctx.platform, ctx.month), source: "sync", month: `${ctx.month}-01`, platform: ctx.platform, owner: ctx.owner || null, autoOwner: ctx.owner || null } as LogRecord);
  const out: Record<string, unknown> = { ...base };
  // a row nobody owns yet would credit no one
  if (blank(out.owner) && ctx.owner) out.owner = out.autoOwner = ctx.owner;
  for (const [key, field, auto, note] of FIELDS) {
    const hit = f[key];
    if (!hit) continue;
    if (!blank(out[field]) && String(out[field]) !== String(out[auto] ?? "")) continue; // a person's value
    out[field] = hit.value;
    out[auto] = hit.value;
    out[note] = hit.note.slice(0, 500);
  }
  if (f.cost && blank(out.budget) && ctx.lastBudget !== null) out.budget = ctx.lastBudget;
  return stored && JSON.stringify(out) === JSON.stringify(stored) ? null : (out as LogRecord);
}

/** When the checks run again: daily; an hour after a problem; 15 minutes after the owners changed. */
export function checksDue(last: { at: string; ok: boolean; owners: string } | null, owners: string, now: Date): boolean {
  if (!last) return true;
  const min = (now.getTime() - Date.parse(last.at)) / 60_000;
  return min >= (last.owners !== owners ? 15 : last.ok ? 24 * 60 : 60);
}
