/**
 * Portal sync runner. SERVER-ONLY.
 *
 * Reads (never writes) support tickets from the ATLAS portals and commits /
 * PRs from GitHub, keeps only what the Software Development team worked on,
 * and writes it into TechTrack. Incremental: each source remembers where it
 * got to, so a run only reads what changed since the last one.
 */
import { crmSource } from "./sources/crm";
import { dashboardSource } from "./sources/dashboard";
import { githubSource } from "./sources/github";
import { careerSource, hrSource, internationalSource } from "./sources/tickets-mysql";
import { aliasMap, listAliases, listTeam, loadStates, prepareWorkspace, saveState, withSyncLock, writeItems } from "./store";
import type { SyncSource } from "./types";

/** Batches per source per run (each up to SYNC_BATCH rows) — bounds one run's work. */
const MAX_BATCHES = Math.max(1, Number(process.env.SYNC_MAX_BATCHES) || 10);

/** Work done on or after this date is synced (default 1 July 2026, IST). */
export function syncSince(): Date {
  const raw = (process.env.SYNC_SINCE ?? "").trim() || "2026-07-01";
  const d = new Date(/T/.test(raw) ? raw : `${raw}T00:00:00+05:30`);
  return isNaN(d.getTime()) ? new Date("2026-07-01T00:00:00+05:30") : d;
}

export function syncIntervalMin(): number {
  return Math.max(1, Number(process.env.SYNC_INTERVAL_MIN) || 2);
}

export function syncEnabled(): boolean {
  return String(process.env.SYNC_ENABLED ?? "true").toLowerCase() !== "false";
}

/** Every source, in run order. SYNC_SOURCES (comma list) narrows it. */
export function allSources(): SyncSource[] {
  const all = [crmSource(), careerSource(), internationalSource(), hrSource(), dashboardSource(), githubSource()];
  const only = (process.env.SYNC_SOURCES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return only.length ? all.filter((s) => only.includes(s.id)) : all;
}

export interface SourceRunReport {
  source: string;
  status: "ok" | "error" | "skipped" | "not_configured" | "not_due";
  items: number;
  credited: number;
  records: number;
  error?: string;
}

export interface RunReport {
  ran: boolean;
  reason?: string;
  startedAt: string;
  finishedAt?: string;
  team: number;
  sources: SourceRunReport[];
}

let running = false;

export function isRunning(): boolean {
  return running;
}

/** Run every due source once. `force` ignores per-source minimum intervals. */
export async function runSync(opts: { force?: boolean } = {}): Promise<RunReport> {
  const report: RunReport = { ran: false, startedAt: new Date().toISOString(), team: 0, sources: [] };
  if (running) return { ...report, reason: "A sync is already running." };
  running = true;
  try {
    const locked = await withSyncLock(async () => {
      await prepareWorkspace();
      const team = await listTeam();
      report.team = team.length;
      if (team.length === 0) {
        report.reason = "No Software Development team members with an email on the roster.";
        return;
      }
      const aliases = aliasMap(await listAliases());
      const states = await loadStates();
      const since = syncSince();

      for (const src of allSources()) {
        const row: SourceRunReport = { source: src.id, status: "ok", items: 0, credited: 0, records: 0 };
        report.sources.push(row);
        if (!src.configured()) {
          row.status = "not_configured";
          continue;
        }
        const st = states.get(src.id);
        if (!opts.force && src.minIntervalMin && st?.lastRunAt) {
          const due = new Date(st.lastRunAt).getTime() + src.minIntervalMin * 60_000;
          if (Date.now() < due) {
            row.status = "not_due";
            continue;
          }
        }
        let cursor = st?.cursor ?? null;
        try {
          for (let b = 0; b < MAX_BATCHES; b++) {
            const res = await src.fetch(cursor, since);
            const w = await writeItems(res.items, team, aliases);
            row.items += w.items;
            row.credited += w.credited;
            row.records += w.records;
            if (res.cursor) cursor = res.cursor;
            await saveState(src.id, { cursor, ok: !res.more, count: row.items });
            if (!res.more) break;
          }
          await saveState(src.id, { cursor, ok: true, count: row.items });
        } catch (err) {
          row.status = "error";
          row.error = err instanceof Error ? err.message : String(err);
          console.error(`[sync:${src.id}]`, err);
          await saveState(src.id, { error: row.error, count: row.items }).catch(() => undefined);
        }
      }
    });
    if (!locked.ran) return { ...report, reason: "Another server process is syncing right now." };
    report.ran = true;
    return report;
  } catch (err) {
    console.error("[sync]", err);
    return { ...report, reason: err instanceof Error ? err.message : String(err) };
  } finally {
    report.finishedAt = new Date().toISOString();
    running = false;
  }
}
