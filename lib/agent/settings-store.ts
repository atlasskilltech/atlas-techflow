/**
 * TARA's key/value settings (agent_settings_techtrack). SERVER-ONLY.
 * One row per key, JSON value. Used by the autonomy setting, mission health and the eval score.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";

/** The stored value (parsed JSON), or null when the key is absent / the read fails. */
export async function getSetting<T = unknown>(key: string): Promise<T | null> {
  try {
    await ensureSchema();
    const [rows] = await getPool().query<RowDataPacket[]>("SELECT value FROM agent_settings_techtrack WHERE setting_key = ? LIMIT 1", [key]);
    if (!rows.length) return null;
    return JSON.parse(String(rows[0].value)) as T;
  } catch (err) {
    console.error(`[agent:settings] read ${key}`, err instanceof Error ? err.message : err);
    return null;
  }
}

export async function putSetting(key: string, value: unknown, by: string | null): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO agent_settings_techtrack (setting_key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
    [key, JSON.stringify(value), by, new Date()],
  );
}
