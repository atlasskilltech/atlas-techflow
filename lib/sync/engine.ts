/**
 * Portal sync runner. SERVER-ONLY.
 *
 * Reads (never writes) support tickets from the ATLAS portals and commits /
 * PRs from GitHub, keeps only what the Software Development team worked on,
 * and writes it into TechTrack. Incremental: each source remembers where it
 * got to, so a run only reads what changed since the last one. A full re-read
 * from the start date happens by itself when the team, aliases, connected
 * portals or crediting rules change, and every few hours (see full-resync.ts).
 */
import { crmSource } from "./sources/crm";
import { dashboardSource } from "./sources/dashboard";
import { githubSource } from "./sources/github";
import { careerSource, hrSource, internationalSource } from "./sources/tickets-mysql";
import { apiSource } from "./sources/portal-api";
import { loadConnections } from "./connections";
import { syncRosterTitles } from "@/lib/hr/sync-titles";
import {
  aliasMap,
  clearSourceActivity,
  listAliases,
  listTeam,
  loadStates,
  prepareWorkspace,
  resetStates,
  saveState,
  withSyncLock,
  writeItems,
} from "./store";
import { withKnownAliases } from "./map";
import { runAutoFill } from "./autofill-store";
import { fillMissingUptime, runUptime, WEBINSIGHT, type UptimeReport } from "./uptime-store";
import { AWS, runInfraChecks, type InfraReport } from "./infra-store";
import { FULL_RESYNC_KEY, fullResyncReason, syncFingerprint, type FullResyncReason } from "./full-resync";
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

/** The portals, in run order, with their database (fallback) reader. */
export const PORTALS: { id: string; label: string; db: () => SyncSource }[] = [
  { id: "crm", label: "CRM", db: crmSource },
  { id: "career", label: "Career Service", db: careerSource },
  { id: "international", label: "ATLAS International", db: internationalSource },
  { id: "hr", label: "HRMS", db: hrSource },
  { id: "dashboard", label: "ATLAS Dashboard", db: dashboardSource },
  // Procurement has no database reader: it is read only through its Agent API feed.
  { id: "procurement", label: "Procurement", db: () => noDbSource("procurement", "Procurement") },
];

/** A portal with no database fallback: skipped (not failed) until its API connection is saved. */
function noDbSource(id: string, label: string): SyncSource {
  return {
    id,
    label,
    mode: "db",
    configured: () => false,
    fetch: async () => ({ items: [], cursor: null, more: false }),
  };
}

export const SOURCE_IDS = [...PORTALS.map((p) => p.id), "github"];

/** Everything on Portal Activity → Connections: the sync sources, plus Web Insights (uptime) and AWS (backups, patches, cost). */
export const CONNECTION_IDS = [...SOURCE_IDS, WEBINSIGHT, AWS];

/**
 * Every source, in run order. A portal with a saved connection (API address +
 * key, set on the Portal Activity page) is read through its API; otherwise
 * through its database if SYNC_DB / SYNC_CRM_MONGO_URI are set. GitHub uses
 * the saved token, else the env token. SYNC_SOURCES (comma list) narrows it.
 */
export async function resolveSources(): Promise<SyncSource[]> {
  const conns = await loadConnections().catch(() => new Map());
  const out: SyncSource[] = [];
  for (const p of PORTALS) {
    const c = conns.get(p.id);
    if (c?.enabled && c.baseUrl && c.secret) out.push(apiSource(p.id, p.label, c.baseUrl, c.secret));
    else out.push({ ...p.db(), mode: "db" });
  }
  const gh = conns.get("github");
  out.push(githubSource(gh?.enabled ? { token: gh.secret, org: gh.baseUrl } : {}));
  const only = (process.env.SYNC_SOURCES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return only.length ? out.filter((s) => only.includes(s.id)) : out;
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
  /** Why this run re-read every portal from the start date, if it did. */
  fullResync?: FullResyncReason;
  /** Entries whose story points, committed date or post-release defects were filled. */
  autoFilled?: number;
  /** Platform uptime read from Web Insights. */
  uptime?: UptimeReport;
  /** Backup / patch / cost checks from AWS and GitHub, when they ran. */
  infra?: InfraReport | null;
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
      await syncRosterTitles(); // real designations from HRMS on every roster
      const team = await listTeam();
      report.team = team.length;
      if (team.length === 0) {
        report.reason = "No Software Development team members with an email on the roster.";
        return;
      }
      const aliasList = await listAliases();
      const aliases = withKnownAliases(aliasMap(aliasList), team);
      let states = await loadStates();
      const since = syncSince();
      const sources = await resolveSources();

      // Re-read every portal from the start date by itself when what decides credit changed.
      const fingerprint = syncFingerprint({
        team,
        aliases: aliasList,
        sources: sources.map((s) => ({ id: s.id, stateKey: s.stateKey, mode: s.mode, configured: s.configured() })),
      });
      const fullReason = fullResyncReason(states.get(FULL_RESYNC_KEY), fingerprint);
      if (fullReason) {
        await resetStates();
        await saveState(FULL_RESYNC_KEY, { cursor: fingerprint, ok: true });
        states = await loadStates();
        report.fullResync = fullReason;
        console.log(`[sync] full re-read from ${since.toISOString()} (${fullReason})`);
      }

      for (const src of sources) {
        const row: SourceRunReport = { source: src.id, status: "ok", items: 0, credited: 0, records: 0 };
        report.sources.push(row);
        if (!src.configured()) {
          row.status = "not_configured";
          continue;
        }
        const stateKey = src.stateKey ?? src.id;
        const st = states.get(stateKey);
        if (!opts.force && !fullReason && src.minIntervalMin && st?.lastRunAt) {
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
            // GitHub read again from the start: only once the read has SUCCEEDED, swap its
            // old rows (e.g. side-branch commits no longer read) for the new ones. A failed
            // read (rate limit, timeout) leaves the old numbers in place.
            if (b === 0 && fullReason && src.id === "github" && res.items.length) await clearSourceActivity("github");
            const w = await writeItems(res.items, team, aliases);
            row.items += w.items;
            row.credited += w.credited;
            row.records += w.records;
            if (res.cursor) cursor = res.cursor;
            await saveState(stateKey, { cursor, ok: !res.more, count: row.items });
            if (!res.more) break;
          }
          await saveState(stateKey, { cursor, ok: true, count: row.items });
        } catch (err) {
          row.status = "error";
          row.error = err instanceof Error ? err.message : String(err);
          console.error(`[sync:${src.id}]`, err);
          await saveState(stateKey, { error: row.error, count: row.items }).catch(() => undefined);
        }
      }

      // Platform uptime from Web Insights' site monitor (Platform Health Log).
      try {
        report.uptime = await runUptime();
      } catch (err) {
        report.uptime = { status: "error", sites: 0, records: 0, error: err instanceof Error ? err.message : String(err) };
        console.error("[sync:uptime]", err);
      }
      // Platforms Web Insights has no reading for are taken as up.
      try {
        await fillMissingUptime(report.uptime);
      } catch (err) {
        console.error("[sync:uptime:fill]", err);
      }

      // Backups, patches and cost from AWS and GitHub (once a day).
      try {
        report.infra = await runInfraChecks({ force: opts.force });
      } catch (err) {
        console.error("[sync:infra]", err);
      }

      // Story points, committed dates and post-release defects, for synced and typed entries alike.
      try {
        report.autoFilled = await runAutoFill();
      } catch (err) {
        console.error("[sync:autofill]", err);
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
