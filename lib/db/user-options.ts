/**
 * Dropdown choices a user added with "Other". Only that user sees them in the
 * dropdown (an entry that uses one still shows it to everyone). SERVER-ONLY.
 */
import type { RowDataPacket } from "mysql2";
import { OTHER_MAX_PER_LIST } from "@/lib/log/other";
import { ensureSchema, getPool } from "./mysql";

export async function listUserOptions(userId: string, workspace: string): Promise<Record<string, string[]>> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT list_key, value FROM user_options_techtrack WHERE user_id = ? AND workspace_id = ? ORDER BY created_at, value",
    [userId, workspace],
  );
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[String(r.list_key)] ??= []).push(String(r.value));
  return out;
}

/** Add one; false when the user already has the most allowed for that list. */
export async function addUserOption(userId: string, workspace: string, listKey: string, value: string): Promise<boolean> {
  await ensureSchema();
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM user_options_techtrack WHERE user_id = ? AND workspace_id = ? AND list_key = ?",
    [userId, workspace, listKey],
  );
  if (Number(rows[0]?.n ?? 0) >= OTHER_MAX_PER_LIST) return false;
  await pool.query(
    "INSERT IGNORE INTO user_options_techtrack (user_id, workspace_id, list_key, value) VALUES (?, ?, ?, ?)",
    [userId, workspace, listKey, value],
  );
  return true;
}

/** Rename one of the user's own choices (merges if the new name already exists). */
export async function renameUserOption(userId: string, workspace: string, listKey: string, from: string, to: string): Promise<void> {
  await ensureSchema();
  const pool = getPool();
  await pool.query(
    "INSERT IGNORE INTO user_options_techtrack (user_id, workspace_id, list_key, value) VALUES (?, ?, ?, ?)",
    [userId, workspace, listKey, to],
  );
  if (from !== to) {
    await pool.query(
      "DELETE FROM user_options_techtrack WHERE user_id = ? AND workspace_id = ? AND list_key = ? AND value = ?",
      [userId, workspace, listKey, from],
    );
  }
}

export async function removeUserOption(userId: string, workspace: string, listKey: string, value: string): Promise<void> {
  await ensureSchema();
  await getPool().query(
    "DELETE FROM user_options_techtrack WHERE user_id = ? AND workspace_id = ? AND list_key = ? AND value = ?",
    [userId, workspace, listKey, value],
  );
}
