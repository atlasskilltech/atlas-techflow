/**
 * Applies the auto-filled KPI fields (lib/kpi/autofill.ts) to the Software
 * Development workspace. SERVER-ONLY. Runs after every sync, so entries typed by
 * hand are filled within one sync interval too.
 */
import type { RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db/mysql";
import { resolveConfig } from "@/lib/db/team-types";
import { autoFillAll } from "@/lib/kpi/autofill";
import { storyPointDefaults, turnaroundDays } from "@/lib/kpi/derive";
import type { ConfigState, LogRecord } from "@/lib/types";
import { SYNC_WORKSPACE } from "./map";

function parse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

/** Fill story points, committed dates and post-release defects. Returns how many entries changed. */
export async function runAutoFill(now: Date = new Date()): Promise<number> {
  const cfg = await resolveConfig(SYNC_WORKSPACE);
  if (!cfg) return 0;
  const pool = getPool();
  const [ws] = await pool.query<RowDataPacket[]>("SELECT config FROM workspaces_techtrack WHERE workspace_id = ?", [cfg.id]);
  const config = parse<ConfigState>(ws[0]?.config, {} as ConfigState);
  const rules = { storyPoints: storyPointDefaults(cfg, config), turnaroundDays: turnaroundDays(cfg, config) };

  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT record_id, log_key, source, data FROM records_techtrack WHERE workspace_id = ? AND log_key IN ('workItems', 'releases', 'bugs')",
    [cfg.id],
  );
  const raw = new Map<string, string>();
  const byLog: { workItems: LogRecord[]; releases: LogRecord[]; bugs: LogRecord[] } = { workItems: [], releases: [], bugs: [] };
  for (const r of rows) {
    const id = String(r.record_id);
    const text = typeof r.data === "string" ? r.data : JSON.stringify(r.data ?? {});
    raw.set(id, text);
    const rec = { id, source: r.source, ...parse<Record<string, unknown>>(text, {}) } as LogRecord;
    byLog[String(r.log_key) as keyof typeof byLog]?.push(rec);
  }

  let changed = 0;
  for (const c of autoFillAll(byLog, rules, now)) {
    const before = raw.get(c.id);
    if (before === undefined) continue;
    const next = { ...parse<Record<string, unknown>>(before, {}), ...c.patch };
    // Only if nobody saved the entry in the meantime; otherwise the next run does it.
    const [res] = await pool.query("UPDATE records_techtrack SET data = ? WHERE workspace_id = ? AND record_id = ? AND data = ?", [
      JSON.stringify(next),
      cfg.id,
      c.id,
      before,
    ]);
    if ((res as { affectedRows?: number }).affectedRows) changed++;
  }
  return changed;
}
