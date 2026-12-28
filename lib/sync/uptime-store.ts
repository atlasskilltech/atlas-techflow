/**
 * Reads Atlas Web Insights' site monitor and keeps TechTrack's uptime history and
 * Platform Health Log rows up to date. READ-ONLY on Web Insights (GET requests
 * with an Agent API key that has the operations.read scope). SERVER-ONLY.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { resolveConfig } from "@/lib/db/team-types";
import type { ConfigState } from "@/lib/types";
import { loadConnections } from "./connections";
import { getSetting, putSetting } from "@/lib/agent/settings-store";
import { insertRecords, listLogRecords, writeRecord } from "@/lib/db/workspace";
import { HEALTH_LOG, platformMonths } from "@/lib/kpi/infra";
import { fillUptime } from "./uptime-fill";
import { SYNC_WORKSPACE } from "./map";
import { healthRecords, isProductionSite, lateOwner, mergeHealth, monthOf, observe, previousMonth, type UptimeRow, type WiAsset } from "./uptime";

/** The connection id on Portal Activity → Connections. */
export const WEBINSIGHT = "webinsight";

function parse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

/** Every site Web Insights monitors. Throws with a readable message on failure. */
export async function fetchWebInsightAssets(baseUrl: string, key: string): Promise<WiAsset[]> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/operations/assets?limit=200`, {
    method: "GET",
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "User-Agent": "atlas-techtrack-sync" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(`Web Insights ${res.status}${body.error ? `: ${body.error}` : ""}`);
  }
  const data = (await res.json()) as { assets?: WiAsset[] };
  if (!Array.isArray(data.assets)) throw new Error("Web Insights answered without a list of sites — is this the Agent API address?");
  return data.assets.filter((a) => a && a.id);
}

function toRow(r: RowDataPacket): UptimeRow {
  return {
    assetId: String(r.asset_id),
    month: String(r.month),
    name: String(r.name ?? ""),
    url: String(r.url ?? ""),
    platform: String(r.platform ?? ""),
    upMs: Number(r.up_ms) || 0,
    downMs: Number(r.down_ms) || 0,
    incidents: Number(r.incidents) || 0,
    lastState: r.last_state ?? null,
    lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at) : null,
  };
}

export interface UptimeReport {
  status: "ok" | "not_configured" | "error";
  sites: number;
  records: number;
  error?: string;
}

/**
 * Earlier months' synced rows that nobody was credited with (the owner was set after the month
 * ended): give them the platform's owner. A row that has an owner is never changed.
 */
async function creditEarlierMonths(workspaceId: string, owners: Record<string, string>, month: string): Promise<void> {
  if (!Object.keys(owners).length) return;
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id, data FROM records_techtrack WHERE workspace_id = ? AND log_key = 'platformHealth' AND source = 'sync'",
    [workspaceId],
  );
  for (const r of rows) {
    const data = parse<Record<string, unknown>>(r.data, {});
    const owner = lateOwner(data, owners, month);
    if (!owner) continue;
    await getPool().query("UPDATE records_techtrack SET data = ? WHERE workspace_id = ? AND record_id = ?", [
      JSON.stringify({ ...data, owner, autoOwner: owner }),
      workspaceId,
      r.record_id,
    ]);
  }
}

/** One look at every production site, then refresh this month's Platform Health rows. */
export async function runUptime(now: Date = new Date()): Promise<UptimeReport> {
  const conn = (await loadConnections()).get(WEBINSIGHT);
  if (!conn?.enabled || !conn.baseUrl || !conn.secret) return { status: "not_configured", sites: 0, records: 0 };
  await ensureSchema();
  const pool = getPool();
  const sites = (await fetchWebInsightAssets(conn.baseUrl, conn.secret)).filter(isProductionSite);

  const month = monthOf(now);
  const prevMonth = previousMonth(month);
  const [stored] = await pool.query<RowDataPacket[]>("SELECT * FROM uptime_techtrack WHERE month IN (?, ?)", [month, prevMonth]);
  const latest = new Map<string, UptimeRow>();
  for (const r of stored.map(toRow)) {
    const had = latest.get(r.assetId);
    if (!had || r.month > had.month) latest.set(r.assetId, r);
  }

  for (const site of sites) {
    const row = observe(site, latest.get(String(site.id)) ?? null, now);
    await pool.query(
      `INSERT INTO uptime_techtrack (asset_id, month, name, url, platform, up_ms, down_ms, incidents, last_state, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), url = VALUES(url), platform = VALUES(platform), up_ms = VALUES(up_ms),
         down_ms = VALUES(down_ms), incidents = VALUES(incidents), last_state = VALUES(last_state), last_seen_at = VALUES(last_seen_at)`,
      [row.assetId.slice(0, 191), row.month, row.name, row.url, row.platform, row.upMs, row.downMs, row.incidents, row.lastState, row.lastSeenAt],
    );
  }

  const cfg = await resolveConfig(SYNC_WORKSPACE);
  if (!cfg) return { status: "ok", sites: sites.length, records: 0 };
  const [ws] = await pool.query<RowDataPacket[]>("SELECT config FROM workspaces_techtrack WHERE workspace_id = ?", [cfg.id]);
  const owners = parse<ConfigState>(ws[0]?.config, {} as ConfigState).platformOwners ?? {};
  await creditEarlierMonths(cfg.id, owners, month);

  // Platform Health Log: one row per platform for this month.
  const [monthRows] = await pool.query<RowDataPacket[]>("SELECT * FROM uptime_techtrack WHERE month = ?", [month]);
  const fresh = healthRecords(monthRows.map(toRow));
  if (!fresh.length) return { status: "ok", sites: sites.length, records: 0 };

  const ids = fresh.map((r) => r.id);
  const [recRows] = await pool.query<RowDataPacket[]>(
    "SELECT record_id, data FROM records_techtrack WHERE workspace_id = ? AND record_id IN (?)",
    [cfg.id, ids],
  );
  const have = new Map(recRows.map((r) => [String(r.record_id), parse<Record<string, unknown>>(r.data, {})]));
  for (const rec of fresh) {
    const prev = have.get(rec.id) ?? null;
    const merged = mergeHealth(prev, rec, owners[String(rec.platform)] ?? null);
    const { id: _id, source: _source, ...fields } = merged;
    void _id;
    void _source;
    if (prev) {
      await pool.query("UPDATE records_techtrack SET data = ? WHERE workspace_id = ? AND record_id = ?", [JSON.stringify(fields), cfg.id, rec.id]);
    } else {
      await pool.query(
        "INSERT INTO records_techtrack (record_id, workspace_id, log_key, source, data) VALUES (?, ?, 'platformHealth', 'sync', ?)",
        [rec.id, cfg.id, JSON.stringify(fields)],
      );
    }
  }
  return { status: "ok", sites: sites.length, records: fresh.length };
}

/** What the last sync read, for Portal Activity → Connections. */
export interface UptimeStatus {
  at: string;
  status: UptimeReport["status"];
  error?: string;
  sites: number;
  /** Platforms with an owner and a real reading this month. */
  read: string[];
  /** Platforms with an owner taken as up. */
  assumed: string[];
}

const STATUS_KEY = "uptime_status";
export const lastUptimeStatus = () => getSetting<UptimeStatus>(STATUS_KEY);

/**
 * After runUptime(), connected or not: gives every platform with an owner an uptime for this month
 * (see uptime-fill.ts) and keeps the status shown on Portal Activity.
 */
export async function fillMissingUptime(report: UptimeReport, now: Date = new Date()): Promise<void> {
  const cfg = await resolveConfig(SYNC_WORKSPACE);
  if (!cfg) return;
  const pool = getPool();
  const [ws] = await pool.query<RowDataPacket[]>("SELECT config FROM workspaces_techtrack WHERE workspace_id = ?", [cfg.id]);
  if (!ws.length) return;
  const config = parse<ConfigState>(ws[0].config, {} as ConfigState);
  const month = monthOf(now);
  const [siteRows] = await pool.query<RowDataPacket[]>("SELECT * FROM uptime_techtrack WHERE month = ?", [month]);
  const plan = fillUptime(await listLogRecords(cfg.id, HEALTH_LOG), config.platformOwners ?? {}, siteRows.map(toRow), month);
  for (const r of plan.update) await writeRecord(cfg.id, r);
  await insertRecords(cfg.id, HEALTH_LOG, plan.insert);

  const after = await listLogRecords(cfg.id, HEALTH_LOG);
  const owned = platformMonths({ records: { [HEALTH_LOG]: after }, config }, month).filter((p) => p.owner);
  const status: UptimeStatus = {
    at: now.toISOString(),
    status: report.status,
    ...(report.error ? { error: report.error.slice(0, 300) } : {}),
    sites: report.sites,
    read: owned.filter((p) => p.uptime !== null && !p.assumed).map((p) => p.platform),
    assumed: owned.filter((p) => p.assumed).map((p) => p.platform),
  };
  await putSetting(STATUS_KEY, status, null);
}
