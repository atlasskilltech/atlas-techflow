/**
 * Server-side persistence for a workspace's full state, backed by MySQL.
 * SERVER-ONLY (imports the mysql pool). Mirrors the Repository contract:
 * load / save / clear a whole WorkspaceState, assembled across the
 * `_techtrack` tables.
 */
import type { RowDataPacket } from "mysql2";
import type {
  ConfigState,
  LogRecord,
  Member,
  PeriodState,
  Review,
  ScorecardState,
  WorkspaceState,
} from "@/lib/types";
import { ensureSchema, getPool } from "./mysql";

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Load the full state for a workspace, or null if nothing is stored yet. */
export async function loadWorkspace(workspaceId: string): Promise<WorkspaceState | null> {
  await ensureSchema();
  const pool = getPool();

  const [wsRows] = await pool.query<RowDataPacket[]>(
    "SELECT config, period, scorecard, trend_first_month FROM workspaces_techtrack WHERE workspace_id = ?",
    [workspaceId],
  );
  if (wsRows.length === 0) return null;
  const ws = wsRows[0];

  const [recordRows] = await pool.query<RowDataPacket[]>(
    "SELECT record_id, log_key, source, data FROM records_techtrack WHERE workspace_id = ? ORDER BY created_at DESC, record_id DESC",
    [workspaceId],
  );
  const records: Record<string, LogRecord[]> = {};
  for (const row of recordRows) {
    const logKey = String(row.log_key);
    const fields = parseJson<Record<string, unknown>>(row.data, {});
    const rec = { id: String(row.record_id), source: row.source, ...fields } as LogRecord;
    (records[logKey] ??= []).push(rec);
  }

  const [rosterRows] = await pool.query<RowDataPacket[]>(
    "SELECT member_id, name, title, role_group, shift_area, notes FROM roster_techtrack WHERE workspace_id = ? ORDER BY created_at ASC, member_id ASC",
    [workspaceId],
  );
  const roster: Member[] = rosterRows.map((r) => {
    const m: Member = {
      id: String(r.member_id),
      name: r.name ?? "",
      title: r.title ?? "",
      roleGroup: r.role_group ?? "",
    };
    if (r.shift_area != null) m.shiftArea = r.shift_area;
    if (r.notes != null) m.notes = r.notes;
    return m;
  });

  const [reviewRows] = await pool.query<RowDataPacket[]>(
    "SELECT review_id, member_id, period_start, period_end, strengths, improve, actions, focus, comments, reviewer, updated_at FROM reviews_techtrack WHERE workspace_id = ? ORDER BY created_at ASC, review_id ASC",
    [workspaceId],
  );
  const reviews: Review[] = reviewRows.map((r) => ({
    id: String(r.review_id),
    memberId: r.member_id ?? "",
    periodStart: r.period_start ?? "",
    periodEnd: r.period_end ?? "",
    strengths: r.strengths ?? "",
    improve: r.improve ?? "",
    actions: r.actions ?? "",
    focus: r.focus ?? "",
    comments: r.comments ?? "",
    reviewer: r.reviewer ?? "",
    updatedAt: r.updated_at ?? "",
  }));

  return {
    roster,
    records,
    config: parseJson<ConfigState>(ws.config, {} as ConfigState),
    reviews,
    period: parseJson<PeriodState>(ws.period, { start: "", end: "" }),
    scorecard: parseJson<ScorecardState>(ws.scorecard, {
      memberId: "",
      reviewer: "",
      start: "",
      end: "",
    }),
    trendFirstMonth: ws.trend_first_month ?? "",
  };
}

/** Persist the full state for a workspace (atomic replace of its rows). */
export async function saveWorkspace(workspaceId: string, state: WorkspaceState): Promise<void> {
  await ensureSchema();
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO workspaces_techtrack (workspace_id, config, period, scorecard, trend_first_month)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         config = VALUES(config),
         period = VALUES(period),
         scorecard = VALUES(scorecard),
         trend_first_month = VALUES(trend_first_month)`,
      [
        workspaceId,
        JSON.stringify(state.config ?? {}),
        JSON.stringify(state.period ?? {}),
        JSON.stringify(state.scorecard ?? {}),
        state.trendFirstMonth ?? "",
      ],
    );

    // Records — replace all for this workspace.
    await conn.query("DELETE FROM records_techtrack WHERE workspace_id = ?", [workspaceId]);
    const recordValues: (string | number | null)[][] = [];
    for (const [logKey, recs] of Object.entries(state.records ?? {})) {
      for (const rec of recs ?? []) {
        const { id, source, ...fields } = rec;
        recordValues.push([
          String(id),
          workspaceId,
          logKey,
          (source as string) ?? "manual",
          JSON.stringify(fields),
        ]);
      }
    }
    if (recordValues.length > 0) {
      await conn.query(
        "INSERT INTO records_techtrack (record_id, workspace_id, log_key, source, data) VALUES ?",
        [recordValues],
      );
    }

    // Roster — replace all for this workspace.
    await conn.query("DELETE FROM roster_techtrack WHERE workspace_id = ?", [workspaceId]);
    const rosterValues = (state.roster ?? []).map((m) => [
      m.id,
      workspaceId,
      m.name ?? null,
      m.title ?? null,
      m.roleGroup ?? null,
      m.shiftArea ?? null,
      m.notes ?? null,
    ]);
    if (rosterValues.length > 0) {
      await conn.query(
        "INSERT INTO roster_techtrack (member_id, workspace_id, name, title, role_group, shift_area, notes) VALUES ?",
        [rosterValues],
      );
    }

    // Reviews — replace all for this workspace.
    await conn.query("DELETE FROM reviews_techtrack WHERE workspace_id = ?", [workspaceId]);
    const reviewValues = (state.reviews ?? []).map((r) => [
      r.id,
      workspaceId,
      r.memberId ?? null,
      r.periodStart ?? null,
      r.periodEnd ?? null,
      r.strengths ?? null,
      r.improve ?? null,
      r.actions ?? null,
      r.focus ?? null,
      r.comments ?? null,
      r.reviewer ?? null,
      r.updatedAt ?? null,
    ]);
    if (reviewValues.length > 0) {
      await conn.query(
        `INSERT INTO reviews_techtrack
           (review_id, workspace_id, member_id, period_start, period_end, strengths, improve, actions, focus, comments, reviewer, updated_at)
         VALUES ?`,
        [reviewValues],
      );
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Remove all stored rows for a workspace (used by "Reset demo data"). */
export async function clearWorkspace(workspaceId: string): Promise<void> {
  await ensureSchema();
  const pool = getPool();
  await pool.query("DELETE FROM records_techtrack WHERE workspace_id = ?", [workspaceId]);
  await pool.query("DELETE FROM roster_techtrack WHERE workspace_id = ?", [workspaceId]);
  await pool.query("DELETE FROM reviews_techtrack WHERE workspace_id = ?", [workspaceId]);
  await pool.query("DELETE FROM workspaces_techtrack WHERE workspace_id = ?", [workspaceId]);
}
