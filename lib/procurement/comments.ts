/**
 * Work Item comment thread (work_item_comments_techtrack). SERVER-ONLY.
 * Comments written here have origin "techtrack"; the ones that arrive from Procurement have
 * origin "procurement" and their key there in external_key (so each is stored once).
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { uid } from "@/lib/utils";

export const MAX_COMMENT = 5000;

export interface WorkItemComment {
  id: string;
  recordId: string;
  authorName: string | null;
  authorEmail: string | null;
  body: string;
  origin: "techtrack" | "procurement" | "portal";
  /** For a comment from a portal: which one ("crm", "hr", …). */
  via: string | null;
  syncedAt: string | null;
  createdAt: string;
}

const toIso = (v: unknown): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
};

function fromRow(r: RowDataPacket): WorkItemComment {
  return {
    id: String(r.comment_id),
    recordId: String(r.record_id),
    authorName: r.author_name ?? null,
    authorEmail: r.author_email ?? null,
    body: String(r.body ?? ""),
    origin: r.origin === "procurement" ? "procurement" : r.origin === "portal" ? "portal" : "techtrack",
    via: r.origin === "portal" ? String(r.external_key ?? "").split("|")[0] || null : null,
    syncedAt: toIso(r.synced_at),
    createdAt: toIso(r.created_at) ?? new Date().toISOString(),
  };
}

export async function listComments(workspace: string, recordId: string): Promise<WorkItemComment[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT * FROM work_item_comments_techtrack WHERE workspace_id = ? AND record_id = ? ORDER BY created_at, comment_id",
    [workspace, recordId],
  );
  return rows.map(fromRow);
}

/** How many comments each entry has (for the table's comment badge). */
export async function countsByRecord(workspace: string): Promise<Record<string, number>> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id, COUNT(*) AS n FROM work_item_comments_techtrack WHERE workspace_id = ? GROUP BY record_id",
    [workspace],
  );
  return Object.fromEntries(rows.map((r) => [String(r.record_id), Number(r.n)]));
}

export async function addComment(p: {
  workspace: string;
  recordId: string;
  authorName: string | null;
  authorEmail: string | null;
  body: string;
  origin?: "techtrack" | "procurement" | "portal";
  externalKey?: string | null;
  createdAt?: Date;
  synced?: boolean;
}): Promise<string> {
  await ensureSchema();
  const id = uid("cmt");
  await getPool().query(
    `INSERT INTO work_item_comments_techtrack
       (comment_id, workspace_id, record_id, author_name, author_email, body, origin, external_key, synced_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      p.workspace,
      p.recordId,
      p.authorName?.slice(0, 255) ?? null,
      p.authorEmail?.slice(0, 255).toLowerCase() ?? null,
      p.body.slice(0, 20000),
      p.origin ?? "techtrack",
      p.externalKey?.slice(0, 128) ?? null,
      p.synced ? new Date() : null,
      p.createdAt && Number.isFinite(p.createdAt.getTime()) ? p.createdAt : new Date(),
    ],
  );
  return id;
}

export async function commentByKey(externalKey: string): Promise<{ id: string } | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT comment_id FROM work_item_comments_techtrack WHERE external_key = ? LIMIT 1",
    [externalKey],
  );
  return rows[0] ? { id: String(rows[0].comment_id) } : null;
}

/** Local comments of an entry not yet delivered to Procurement. */
export async function unsyncedComments(workspace: string, recordId: string): Promise<WorkItemComment[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT * FROM work_item_comments_techtrack
      WHERE workspace_id = ? AND record_id = ? AND origin = 'techtrack' AND synced_at IS NULL
      ORDER BY created_at, comment_id`,
    [workspace, recordId],
  );
  return rows.map(fromRow);
}

export async function markSynced(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await getPool().query("UPDATE work_item_comments_techtrack SET synced_at = ? WHERE comment_id IN (?)", [new Date(), ids]);
}

/** Entries that still have comments waiting to reach Procurement (for the retry loop). */
export async function recordsWithUnsynced(workspace: string): Promise<string[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT DISTINCT record_id FROM work_item_comments_techtrack
      WHERE workspace_id = ? AND origin = 'techtrack' AND synced_at IS NULL`,
    [workspace],
  );
  return rows.map((r) => String(r.record_id));
}

export async function deleteForRecord(workspace: string, recordId: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM work_item_comments_techtrack WHERE workspace_id = ? AND record_id = ?", [workspace, recordId]);
}
