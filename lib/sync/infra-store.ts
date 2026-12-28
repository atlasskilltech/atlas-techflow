/**
 * The daily backup / patch / cost check: reads AWS and GitHub and fills the Platform Health Log
 * rows of the platforms that have an owner. SERVER-ONLY. Rules: infra-rules.ts.
 */
import type { RowDataPacket } from "mysql2";
import { getSetting, putSetting } from "@/lib/agent/settings-store";
import { shortHash } from "@/lib/agent/proposal-wire";
import { getPool } from "@/lib/db/mysql";
import { resolveConfig } from "@/lib/db/team-types";
import { getRecord, insertRecords, listLogRecords, writeRecord } from "@/lib/db/workspace";
import { HEALTH_LOG, platformMonths } from "@/lib/kpi/infra";
import type { ConfigState, LogRecord } from "@/lib/types";
import { loadConnections } from "./connections";
import { readCosts, readResources } from "./infra-aws";
import { applyFindings, checksDue, findingsFor, parseAwsKey, parseAwsSettings, platformsOf, type AwsResource, type CostLine, type RepoAlerts } from "./infra-rules";
import { SYNC_WORKSPACE, platformForRepo } from "./map";
import { GhError, ghWith, listOwnerRepos } from "./sources/github";
import { monthOf, previousMonth } from "./uptime";

/** The connection id on Portal Activity → Connections. */
export const AWS = "aws";
const STATE_KEY = "infra_checks";

export interface InfraReport {
  at: string;
  ok: boolean;
  /** Hash of the platforms with an owner, so a new one is checked soon. */
  owners: string;
  platforms: number;
  updated: number;
  problems: string[];
}

export const lastInfraReport = () => getSetting<InfraReport>(STATE_KEY);

/** Whether the token can read Dependabot alerts, tried on up to three repos. */
export async function canReadAlerts(key: string, org: string, repos: string[]): Promise<boolean> {
  for (const repo of repos.slice(0, 3)) {
    try {
      await alertsOf(key, org, repo, "critical");
      return true;
    } catch (err) {
      if (!(err instanceof GhError)) throw err;
    }
  }
  return false;
}

/** When the oldest open Dependabot alert of this severity was raised. */
async function alertsOf(key: string, org: string, repo: string, severity: "critical" | "high"): Promise<Date | null> {
  const rows = await ghWith<{ created_at?: string }[]>(
    key,
    `/repos/${encodeURIComponent(org)}/${encodeURIComponent(repo)}/dependabot/alerts?state=open&severity=${severity}&sort=created&direction=asc&per_page=1`,
  );
  return rows[0]?.created_at ? new Date(rows[0].created_at) : null;
}

async function readRepos(key: string, org: string, targets: string[], problems: string[]): Promise<RepoAlerts[]> {
  const wanted = new Set(targets.map((t) => t.toLowerCase()));
  let queue: string[];
  try {
    queue = (await listOwnerRepos(key, org)).filter((r) => wanted.has(platformForRepo(r).toLowerCase()));
  } catch (err) {
    problems.push(`GitHub: ${err instanceof Error ? err.message : "could not be read"}`);
    return [];
  }
  const out: RepoAlerts[] = [];
  const unread: string[] = [];
  const worker = async () => {
    for (let repo = queue.shift(); repo; repo = queue.shift()) {
      try {
        const oldestCritical = await alertsOf(key, org, repo, "critical");
        out.push({ repo, platform: platformForRepo(repo), oldestCritical, oldestHigh: await alertsOf(key, org, repo, "high") });
      } catch {
        unread.push(repo);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (unread.length) {
    problems.push(`GitHub: Dependabot alerts could not be read on ${unread.sort().join(", ")}. Turn on Dependabot alerts there and give the token read access to them.`);
  }
  return out;
}

/** Runs when due (see checksDue), or now with `force`. Null = not due, or neither AWS nor GitHub is connected. */
export async function runInfraChecks(opts: { force?: boolean; now?: Date } = {}): Promise<InfraReport | null> {
  const now = opts.now ?? new Date();
  const conns = await loadConnections();
  const aws = conns.get(AWS);
  const gh = conns.get("github");
  const awsOn = !!aws?.enabled && !!aws.secret;
  const token = ((gh?.enabled && gh.secret) || process.env.SYNC_GITHUB_TOKEN || process.env.GITHUB_TOKEN || "").trim();
  if (!awsOn && !token) return null;

  const cfg = await resolveConfig(SYNC_WORKSPACE);
  if (!cfg) return null;
  const [ws] = await getPool().query<RowDataPacket[]>("SELECT config FROM workspaces_techtrack WHERE workspace_id = ?", [cfg.id]);
  if (!ws.length) return null;
  const config = (typeof ws[0].config === "string" ? JSON.parse(ws[0].config) : ws[0].config) as ConfigState;
  const month = monthOf(now);
  const pick = (rows: LogRecord[], m: string) => platformMonths({ records: { [HEALTH_LOG]: rows }, config }, m).filter((p) => p.owner);
  const before = pick(await listLogRecords(cfg.id, HEALTH_LOG), month);
  const targets = before.map((p) => p.platform);
  const owners = shortHash(targets.join("|"));
  if (!opts.force && !checksDue(await lastInfraReport(), owners, now)) return null;

  const report: InfraReport = { at: now.toISOString(), ok: true, owners, platforms: targets.length, updated: 0, problems: [] };
  if (!targets.length) report.problems.push("No platform has an owner yet. Set owners on Productivity Matrix → Set up platforms.");

  let resources: AwsResource[] = [];
  let costs: CostLine[] = [];
  let lastMonthCosts: CostLine[] = [];
  let repos: RepoAlerts[] = [];
  if (targets.length && awsOn) {
    const key = parseAwsKey(aws.secret);
    const settings = parseAwsSettings(aws.baseUrl);
    if (!key || !settings) report.problems.push("AWS: the saved key or region is not valid. Save the connection again.");
    else {
      const [res, cost] = await Promise.all([readResources(key, settings.regions), readCosts(key, settings, month, now)]);
      resources = res.resources;
      costs = cost.costs;
      report.problems.push(...res.problems, ...cost.problems);
      // AWS settles a month's bill over its first days after it ends
      if (Number(new Date(now.getTime() + 330 * 60_000).toISOString().slice(8, 10)) <= 5) {
        lastMonthCosts = (await readCosts(key, settings, previousMonth(month), now)).costs;
      }
      const lost = resources.filter((r) => !r.tag && !platformsOf(r.tag, r.name, targets).length).map((r) => r.name);
      if (lost.length) report.problems.push(`AWS: no Platform tag on ${lost.slice(0, 10).join(", ")}${lost.length > 10 ? ` and ${lost.length - 10} more` : ""}, so not counted.`);
    }
  }
  if (targets.length && token) {
    const org = (gh?.baseUrl || process.env.SYNC_GITHUB_ORG || "atlasskilltech").trim();
    repos = await readRepos(token, org, targets, report.problems);
  }

  // read the rows again: the calls above take a while and someone may have saved a check meanwhile
  const rows = await listLogRecords(cfg.id, HEALTH_LOG);
  const last = pick(rows, previousMonth(month));
  const budgetOf = (platform: string) => {
    const b = last.find((p) => p.platform.toLowerCase() === platform.toLowerCase())?.record?.budget;
    return b === null || b === undefined || b === "" ? null : Number(b);
  };
  const save = async (stored: LogRecord | null, next: LogRecord | null) => {
    if (!next) return;
    if (stored) await writeRecord(cfg.id, next);
    else {
      // two platforms can shorten to the same id ("ATLAS Dashboard", "atlas-dashboard")
      const taken = await getRecord(cfg.id, next.id);
      await insertRecords(cfg.id, HEALTH_LOG, [taken ? { ...next, id: `${next.id}:${shortHash(String(next.platform).toLowerCase())}` } : next]);
    }
    report.updated++;
  };
  for (const p of pick(rows, month)) {
    if (!targets.includes(p.platform)) continue;
    const f = findingsFor(p.platform, targets, { resources, costs, repos }, now);
    await save(p.record, applyFindings(p.record, f, { platform: p.platform, month, owner: p.owner, lastBudget: budgetOf(p.platform) }));
  }
  for (const p of lastMonthCosts.length ? last : []) {
    if (!p.record) continue;
    const { cost } = findingsFor(p.platform, last.map((x) => x.platform), { resources: [], costs: lastMonthCosts, repos: [] }, now);
    if (cost) await save(p.record, applyFindings(p.record, { cost }, { platform: p.platform, month: p.month, owner: p.owner, lastBudget: null }));
  }

  report.ok = report.problems.length === 0;
  await putSetting(STATE_KEY, report, null);
  return report;
}
