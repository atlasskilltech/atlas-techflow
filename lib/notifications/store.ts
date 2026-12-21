/**
 * In-app notifications (notifications_techtrack). SERVER-ONLY.
 * Rows are keyed by e-mail; every read and write is scoped to the signed-in
 * person's own e-mail. Never throws from notify(): a failed notification must
 * not fail the save that caused it.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import type { AppNotification } from "./types";

const MAX_LIST = 50;

export interface NewNotification {
  kind: string;
  workspace: string;
  logKey: string;
  recordId: string;
  title: string;
  body: string;
  actor?: string | null;
}

/** One row per address (lower-cased, de-duplicated, blanks dropped). */
export async function notify(emails: string[], n: NewNotification): Promise<void> {
  const to = [...new Set(emails.map((e) => String(e ?? "").trim().toLowerCase()).filter((e) => e.includes("@")))];
  if (!to.length) return;
  try {
    await ensureSchema();
    const now = new Date();
    const rows = to.map((email) => [
      email,
      n.kind.slice(0, 32),
      n.workspace.slice(0, 32),
      n.logKey.slice(0, 64),
      n.recordId.slice(0, 128),
      n.title.slice(0, 255),
      n.body.slice(0, 1024),
      n.actor ? n.actor.slice(0, 255) : null,
      now,
    ]);
    await getPool().query(
      "INSERT INTO notifications_techtrack (user_email, kind, workspace, log_key, record_id, title, body, actor, created_at) VALUES ?",
      [rows],
    );
  } catch (err) {
    console.error("[notifications] could not save", err);
  }
}

/** The person's newest notifications and how many are unread. */
export async function listFor(email: string): Promise<{ items: AppNotification[]; unread: number }> {
  await ensureSchema();
  const e = email.trim().toLowerCase();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, kind, workspace, log_key, record_id, title, body, actor, created_at, read_at FROM notifications_techtrack WHERE user_email = ? ORDER BY id DESC LIMIT ?",
    [e, MAX_LIST],
  );
  const [count] = await getPool().query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM notifications_techtrack WHERE user_email = ? AND read_at IS NULL",
    [e],
  );
  return {
    unread: Number(count[0]?.n ?? 0),
    items: rows.map((r) => ({
      id: Number(r.id),
      kind: String(r.kind),
      workspace: String(r.workspace),
      logKey: String(r.log_key),
      recordId: String(r.record_id),
      title: String(r.title),
      body: String(r.body),
      actor: r.actor ? String(r.actor) : null,
      at: new Date(r.created_at).toISOString(),
      read: r.read_at !== null,
    })),
  };
}

/**
 * TARA's own notices to this person (mission reports, changes waiting for them) — the agent page's
 * Inbox. status todo = unread, done = read, all = both. Newest first.
 */
export async function listAgentNotices(email: string, status: "todo" | "done" | "all" = "todo"): Promise<{ items: AppNotification[]; unread: number }> {
  await ensureSchema();
  const e = email.trim().toLowerCase();
  const filter = status === "todo" ? " AND read_at IS NULL" : status === "done" ? " AND read_at IS NOT NULL" : "";
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT id, kind, workspace, log_key, record_id, title, body, actor, created_at, read_at FROM notifications_techtrack WHERE user_email = ? AND log_key = 'agent'${filter} ORDER BY id DESC LIMIT ?`,
    [e, MAX_LIST],
  );
  const [count] = await getPool().query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM notifications_techtrack WHERE user_email = ? AND log_key = 'agent' AND read_at IS NULL",
    [e],
  );
  return {
    unread: Number(count[0]?.n ?? 0),
    items: rows.map((r) => ({
      id: Number(r.id),
      kind: String(r.kind),
      workspace: String(r.workspace),
      logKey: String(r.log_key),
      recordId: String(r.record_id),
      title: String(r.title),
      body: String(r.body),
      actor: r.actor ? String(r.actor) : null,
      at: new Date(r.created_at).toISOString(),
      read: r.read_at !== null,
    })),
  };
}

/** Mark some (or all) of the person's own notifications read. */
export async function markRead(email: string, ids: number[] | "all"): Promise<void> {
  await ensureSchema();
  const e = email.trim().toLowerCase();
  if (ids === "all") {
    await getPool().query("UPDATE notifications_techtrack SET read_at = ? WHERE user_email = ? AND read_at IS NULL", [new Date(), e]);
    return;
  }
  const list = ids.filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
  if (!list.length) return;
  await getPool().query("UPDATE notifications_techtrack SET read_at = ? WHERE user_email = ? AND read_at IS NULL AND id IN (?)", [new Date(), e, list]);
}
