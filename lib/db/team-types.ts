/**
 * Custom team types (Team Type Builder), stored as JSON. SERVER-ONLY.
 */
import type { RowDataPacket } from "mysql2";
import type { WorkspaceConfig } from "@/lib/types";
import { WORKSPACES } from "@/lib/config";
import { buildCustomConfig, type TeamTypeDef } from "@/lib/teamtypes/def";
import { ensureSchema, getPool } from "./mysql";

export async function listTeamTypeDefs(): Promise<TeamTypeDef[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT type_id, definition FROM team_types_techtrack ORDER BY created_at ASC",
  );
  const out: TeamTypeDef[] = [];
  for (const r of rows) {
    try {
      out.push({ ...(JSON.parse(r.definition) as TeamTypeDef), id: String(r.type_id) });
    } catch {
      /* skip a corrupt row rather than break every page */
    }
  }
  return out;
}

export async function getTeamTypeDef(id: string): Promise<TeamTypeDef | null> {
  return (await listTeamTypeDefs()).find((d) => d.id === id) ?? null;
}

export async function saveTeamTypeDef(def: TeamTypeDef): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO team_types_techtrack (type_id, name, definition) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE name = VALUES(name), definition = VALUES(definition)`,
    [def.id, def.name, JSON.stringify(def)],
  );
}

export async function deleteTeamTypeDef(id: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM team_types_techtrack WHERE type_id = ?", [id]);
}

/** Config for a built-in or custom team type, or null if there is no such type. */
export async function resolveConfig(id: string): Promise<WorkspaceConfig | null> {
  if (Object.hasOwn(WORKSPACES, id)) return WORKSPACES[id];
  const def = await getTeamTypeDef(id);
  return def ? buildCustomConfig(def) : null;
}

/** Every team type: built-in first, then custom. */
export async function allConfigs(): Promise<WorkspaceConfig[]> {
  const custom = (await listTeamTypeDefs()).map(buildCustomConfig);
  return [...Object.values(WORKSPACES), ...custom];
}

export async function typeExists(id: string): Promise<boolean> {
  return (await resolveConfig(id)) !== null;
}
