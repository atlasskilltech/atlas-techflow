import { joinMulti, splitMulti } from "@/lib/log/multi";
/**
 * Server-side persistence for a workspace, backed by MySQL. SERVER-ONLY.
 *
 * Reads assemble the whole WorkspaceState. Writes are per entry (one record,
 * one roster member, one review, a config patch) so several people can work
 * in the same workspace at once without overwriting each other's changes.
 */
import { shortHash } from "@/lib/agent/proposal-wire";
import { withReportedBy } from "@/lib/sync/map";
import type { RowDataPacket } from "mysql2";
import type {
  ConfigState,
  LogRecord,
  LogValue,
  Member,
  PeriodState,
  Review,
  ScorecardState,
  WorkspaceState,
} from "@/lib/types";
import { ensureSchema, getPool } from "./mysql";
import { stampCreatedTime } from "@/lib/log/created";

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
    const rec = withReportedBy(logKey, { id: String(row.record_id), source: row.source, ...fields }) as LogRecord;
    (records[logKey] ??= []).push(rec);
  }

  const [rosterRows] = await pool.query<RowDataPacket[]>(
    "SELECT member_id, name, title, role_group, shift_area, notes, email, sort_order, team_label FROM roster_techtrack WHERE workspace_id = ? ORDER BY sort_order IS NULL, sort_order ASC, created_at ASC, member_id ASC",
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
    if (r.email != null) m.email = r.email;
    if (r.sort_order != null) m.sortOrder = Number(r.sort_order);
    if (r.team_label != null) m.teamLabel = r.team_label;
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

type Row = (string | number | null)[];

/**
 * Create the workspace row (config, period, …) if it doesn't exist yet.
 * Never overwrites an existing workspace.
 */
export async function initWorkspace(
  workspaceId: string,
  state: Pick<WorkspaceState, "config" | "period" | "scorecard" | "trendFirstMonth">,
): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT IGNORE INTO workspaces_techtrack (workspace_id, config, period, scorecard, trend_first_month)
     VALUES (?, ?, ?, ?, ?)`,
    [
      workspaceId,
      JSON.stringify(state.config ?? {}),
      JSON.stringify(state.period ?? {}),
      JSON.stringify(state.scorecard ?? {}),
      state.trendFirstMonth ?? "",
    ],
  );
}

/** Shallow-merge a patch into the stored config (inside a row lock). */
export async function patchConfig(workspaceId: string, patch: Partial<ConfigState>): Promise<void> {
  await ensureSchema();
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT config FROM workspaces_techtrack WHERE workspace_id = ? FOR UPDATE",
      [workspaceId],
    );
    if (rows.length === 0) throw new Error("Workspace not initialised");
    const next = { ...parseJson<ConfigState>(rows[0].config, {} as ConfigState), ...patch };
    await conn.query("UPDATE workspaces_techtrack SET config = ? WHERE workspace_id = ?", [
      JSON.stringify(next),
      workspaceId,
    ]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// ── Records ──────────────────────────────────────────────────────────────

function recordRow(workspaceId: string, logKey: string, rec: LogRecord): Row {
  const { id, source, ...fields } = rec;
  return [String(id), workspaceId, logKey, (source as string) || "manual", JSON.stringify(fields)];
}

export async function insertRecords(workspaceId: string, logKey: string, recs: LogRecord[]): Promise<void> {
  if (recs.length === 0) return;
  const now = new Date();
  for (const r of recs) stampCreatedTime(logKey, r, now);
  await ensureSchema();
  await getPool().query(
    "INSERT INTO records_techtrack (record_id, workspace_id, log_key, source, data) VALUES ?",
    [recs.map((r) => recordRow(workspaceId, logKey, r))],
  );
}

export async function getRecord(
  workspaceId: string,
  recordId: string,
): Promise<{ logKey: string; record: LogRecord } | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id, log_key, source, data FROM records_techtrack WHERE workspace_id = ? AND record_id = ? LIMIT 1",
    [workspaceId, recordId],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  const fields = parseJson<Record<string, unknown>>(r.data, {});
  return { logKey: String(r.log_key), record: { id: String(r.record_id), source: r.source, ...fields } as LogRecord };
}

/** Every entry of one log (e.g. the Work Item Log). */
export async function listLogRecords(workspaceId: string, logKey: string): Promise<LogRecord[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id, source, data FROM records_techtrack WHERE workspace_id = ? AND log_key = ?",
    [workspaceId, logKey],
  );
  return rows.map((r) => withReportedBy(logKey, { id: String(r.record_id), source: r.source, ...parseJson<Record<string, unknown>>(r.data, {}) }) as LogRecord);
}

/** Replace one record's fields (the caller merges the patch first). */
export async function writeRecord(workspaceId: string, rec: LogRecord): Promise<void> {
  await ensureSchema();
  const { id, source, ...fields } = rec;
  await getPool().query(
    "UPDATE records_techtrack SET source = ?, data = ? WHERE workspace_id = ? AND record_id = ?",
    [(source as string) || "manual", JSON.stringify(fields), workspaceId, String(id)],
  );
}

export async function deleteRecord(workspaceId: string, recordId: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM records_techtrack WHERE workspace_id = ? AND record_id = ?", [
    workspaceId,
    recordId,
  ]);
}

/**
 * Re-point records credited to `oldName` to `newName` (after a roster rename).
 * `ownerFields` maps each log key to its member ("Assigned to"-style) field.
 */
export async function renameInRecords(
  workspaceId: string,
  ownerFields: Record<string, string>,
  oldName: string,
  newName: string,
): Promise<void> {
  if (!oldName || oldName === newName) return;
  await ensureSchema();
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT record_id, log_key, data FROM records_techtrack WHERE workspace_id = ? AND data LIKE ?",
    [workspaceId, `%${JSON.stringify(oldName).slice(1, -1).replace(/[\\%_]/g, (c) => "\\" + c)}%`],
  );
  for (const r of rows) {
    const field = ownerFields[String(r.log_key)];
    if (!field) continue;
    const data = parseJson<Record<string, unknown>>(r.data, {});
    // a field may name several people ("A; B")
    const names = splitMulti(data[field] as LogValue);
    if (!names.includes(oldName)) continue;
    data[field] = joinMulti(names.map((n) => (n === oldName ? newName : n)));
    await pool.query("UPDATE records_techtrack SET data = ? WHERE record_id = ?", [JSON.stringify(data), r.record_id]);
  }
}

/** The same rename in KPI Targets & Settings → Platform owners. */
export async function renamePlatformOwner(workspaceId: string, oldName: string, newName: string): Promise<void> {
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT config FROM workspaces_techtrack WHERE workspace_id = ?", [workspaceId]);
  const owners = parseJson<ConfigState>(rows[0]?.config, {} as ConfigState).platformOwners ?? {};
  if (!Object.values(owners).some((o) => splitMulti(o).includes(oldName))) return;
  const renamed = Object.entries(owners).map(([p, o]) => [p, joinMulti(splitMulti(o).map((n) => (n === oldName ? newName : n)))]);
  await patchConfig(workspaceId, { platformOwners: Object.fromEntries(renamed) });
}

// ── Roster ───────────────────────────────────────────────────────────────

export async function getMember(workspaceId: string, memberId: string): Promise<Member | null> {
  const state = await listRoster(workspaceId);
  return state.find((m) => m.id === memberId) ?? null;
}

export async function listRoster(workspaceId: string): Promise<Member[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT member_id, name, title, role_group, shift_area, notes, email, sort_order, team_label FROM roster_techtrack WHERE workspace_id = ? ORDER BY sort_order IS NULL, sort_order ASC, created_at ASC, member_id ASC",
    [workspaceId],
  );
  return rows.map((r) => ({
    id: String(r.member_id),
    name: r.name ?? "",
    title: r.title ?? "",
    roleGroup: r.role_group ?? "",
    shiftArea: r.shift_area ?? undefined,
    notes: r.notes ?? undefined,
    email: r.email ?? null,
    sortOrder: r.sort_order != null ? Number(r.sort_order) : undefined,
    teamLabel: r.team_label ?? undefined,
  }));
}

/** The roster entry linked to a login email in a workspace, if any. */
export async function memberByEmail(workspaceId: string, email: string): Promise<Member | null> {
  const roster = await listRoster(workspaceId);
  const e = email.trim().toLowerCase();
  return roster.find((m) => (m.email ?? "").toLowerCase() === e) ?? null;
}

export async function insertMember(workspaceId: string, m: Member): Promise<void> {
  await ensureSchema();
  await getPool().query(
    "INSERT INTO roster_techtrack (member_id, workspace_id, name, title, role_group, shift_area, notes, email, sort_order, team_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      m.id,
      workspaceId,
      m.name ?? null,
      m.title ?? null,
      m.roleGroup ?? null,
      m.shiftArea ?? null,
      m.notes ?? null,
      m.email ? m.email.trim().toLowerCase() : null,
      m.sortOrder ?? null,
      m.teamLabel ?? null,
    ],
  );
}

export async function writeMember(workspaceId: string, m: Member): Promise<void> {
  await ensureSchema();
  await getPool().query(
    "UPDATE roster_techtrack SET name = ?, title = ?, role_group = ?, shift_area = ?, notes = ?, email = ?, sort_order = ?, team_label = ? WHERE workspace_id = ? AND member_id = ?",
    [
      m.name ?? null,
      m.title ?? null,
      m.roleGroup ?? null,
      m.shiftArea ?? null,
      m.notes ?? null,
      m.email ? m.email.trim().toLowerCase() : null,
      m.sortOrder ?? null,
      m.teamLabel ?? null,
      workspaceId,
      m.id,
    ],
  );
}

/** Set the roster sequence: each listed member gets its index as sort_order. */
export async function reorderMembers(workspaceId: string, ids: string[]): Promise<void> {
  await ensureSchema();
  const pool = getPool();
  for (let i = 0; i < ids.length; i++) {
    await pool.query("UPDATE roster_techtrack SET sort_order = ? WHERE workspace_id = ? AND member_id = ?", [
      i,
      workspaceId,
      ids[i],
    ]);
  }
}

export async function deleteMember(workspaceId: string, memberId: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM roster_techtrack WHERE workspace_id = ? AND member_id = ?", [
    workspaceId,
    memberId,
  ]);
}

// ── Reviews ──────────────────────────────────────────────────────────────

export async function upsertReview(workspaceId: string, r: Review): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO reviews_techtrack
       (review_id, workspace_id, member_id, period_start, period_end, strengths, improve, actions, focus, comments, reviewer, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       member_id = VALUES(member_id), period_start = VALUES(period_start), period_end = VALUES(period_end),
       strengths = VALUES(strengths), improve = VALUES(improve), actions = VALUES(actions), focus = VALUES(focus),
       comments = VALUES(comments), reviewer = VALUES(reviewer), updated_at = VALUES(updated_at)`,
    [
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
    ],
  );
}

/** Remove all stored rows for a workspace (used by "Reset demo data"). */
export async function clearWorkspace(workspaceId: string): Promise<void> {
  await ensureSchema();
  const pool = getPool();
  await pool.query("DELETE FROM records_techtrack WHERE workspace_id = ?", [workspaceId]);
  await pool.query("DELETE FROM roster_techtrack WHERE workspace_id = ?", [workspaceId]);
  await pool.query("DELETE FROM reviews_techtrack WHERE workspace_id = ?", [workspaceId]);
  await pool.query("DELETE FROM workspaces_techtrack WHERE workspace_id = ?", [workspaceId]);
  // TARA's saved briefs on the matrix (keyed as in lib/kpi/insights-store.ts)
  await pool.query("DELETE FROM agent_settings_techtrack WHERE setting_key LIKE ?", [`matrix\\_ai:${shortHash(workspaceId)}:%`]);
}
