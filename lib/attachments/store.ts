/**
 * Attachments of log entries, stored in MySQL. SERVER-ONLY.
 * A file is uploaded first (no entry yet, owned by whoever uploaded it) and
 * claimed by the save that creates or edits its entry; only the uploader's own
 * pending files can be claimed, so nobody can move someone else's file.
 */
import { randomUUID } from "node:crypto";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { MAX_FILES_PER_RECORD, MAX_FILES_PER_SAVE, PENDING_TTL_HOURS, type AttachmentInfo, type AttachmentStage } from "./rules";

const META = "attachment_id, record_id, file_name, mime_type, size_bytes, stage, uploaded_by, uploaded_name, created_at";

function infoOf(r: RowDataPacket): AttachmentInfo {
  return {
    id: String(r.attachment_id),
    name: String(r.file_name),
    type: String(r.mime_type),
    size: Number(r.size_bytes),
    stage: (r.stage as AttachmentStage | null) ?? null,
    uploadedBy: String(r.uploaded_by),
    uploadedName: String(r.uploaded_name ?? ""),
    at: new Date(r.created_at).toISOString(),
  };
}

/** Store an uploaded file, not yet joined to an entry. Also clears old abandoned uploads. */
export async function savePending(params: {
  workspace: string;
  name: string;
  type: string;
  data: Buffer;
  userId: string;
  userName: string;
}): Promise<AttachmentInfo> {
  await ensureSchema();
  const pool = getPool();
  await pool
    .query("DELETE FROM attachments_techtrack WHERE record_id IS NULL AND created_at < (NOW() - INTERVAL ? HOUR)", [PENDING_TTL_HOURS])
    .catch(() => undefined);
  const id = `att_${randomUUID().replace(/-/g, "")}`;
  await pool.query(
    "INSERT INTO attachments_techtrack (attachment_id, workspace_id, record_id, file_name, mime_type, size_bytes, uploaded_by, uploaded_name, data) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)",
    [id, params.workspace, params.name, params.type, params.data.length, params.userId, params.userName.slice(0, 255), params.data],
  );
  return {
    id,
    name: params.name,
    type: params.type,
    size: params.data.length,
    stage: null,
    uploadedBy: params.userId,
    uploadedName: params.userName,
    at: new Date().toISOString(),
  };
}

export interface ClaimedFile extends AttachmentInfo {
  data: Buffer;
}

/** Clean the ids a save sent: strings only, once each, at most MAX_FILES_PER_SAVE. */
export function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const v of raw) {
    const s = typeof v === "string" ? v.trim() : "";
    if (/^att_[a-f0-9]{32}$/.test(s)) out.add(s);
  }
  return [...out].slice(0, MAX_FILES_PER_SAVE);
}

/**
 * Join the uploader's own pending files to an entry and return them, bytes
 * included (for the mail). Files that are not theirs, not pending or over the
 * per-entry limit are left alone.
 */
export async function claimForRecord(params: {
  workspace: string;
  recordId: string;
  ids: string[];
  userId: string;
  stage: AttachmentStage;
}): Promise<ClaimedFile[]> {
  const ids = cleanIds(params.ids);
  if (!ids.length) return [];
  await ensureSchema();
  const pool = getPool();
  const [cnt] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM attachments_techtrack WHERE workspace_id = ? AND record_id = ?",
    [params.workspace, params.recordId],
  );
  const room = Math.max(0, MAX_FILES_PER_RECORD - Number(cnt[0]?.n ?? 0));
  const take = ids.slice(0, room);
  if (!take.length) return [];
  await pool.query<ResultSetHeader>(
    "UPDATE attachments_techtrack SET record_id = ?, stage = ? WHERE attachment_id IN (?) AND workspace_id = ? AND record_id IS NULL AND uploaded_by = ?",
    [params.recordId, params.stage, take, params.workspace, params.userId],
  );
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${META}, data FROM attachments_techtrack WHERE attachment_id IN (?) AND workspace_id = ? AND record_id = ? ORDER BY created_at, attachment_id`,
    [take, params.workspace, params.recordId],
  );
  return rows.map((r) => ({ ...infoOf(r), data: Buffer.from(r.data as Buffer) }));
}

/** The files of one entry, oldest first (no bytes). */
export async function listForRecord(workspace: string, recordId: string): Promise<AttachmentInfo[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT ${META} FROM attachments_techtrack WHERE workspace_id = ? AND record_id = ? ORDER BY created_at, attachment_id`,
    [workspace, recordId],
  );
  return rows.map(infoOf);
}

/** How many files each entry has (for the table's paperclip). */
export async function countsByRecord(workspace: string): Promise<Record<string, number>> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id, COUNT(*) AS n FROM attachments_techtrack WHERE workspace_id = ? AND record_id IS NOT NULL GROUP BY record_id",
    [workspace],
  );
  const out: Record<string, number> = {};
  for (const r of rows) out[String(r.record_id)] = Number(r.n);
  return out;
}

/** One file with its bytes. */
export async function getAttachment(workspace: string, id: string): Promise<(ClaimedFile & { recordId: string | null }) | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT ${META}, data FROM attachments_techtrack WHERE attachment_id = ? AND workspace_id = ? LIMIT 1`,
    [id, workspace],
  );
  if (!rows.length) return null;
  const r = rows[0];
  return { ...infoOf(r), recordId: r.record_id == null ? null : String(r.record_id), data: Buffer.from(r.data as Buffer) };
}

export async function deleteAttachment(workspace: string, id: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM attachments_techtrack WHERE attachment_id = ? AND workspace_id = ?", [id, workspace]);
}

/** When an entry is deleted, its files go with it. */
export async function deleteForRecord(workspace: string, recordId: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM attachments_techtrack WHERE workspace_id = ? AND record_id = ?", [workspace, recordId]);
}
