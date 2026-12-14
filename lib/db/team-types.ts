/**
 * Custom team types (Team Type Builder), stored as JSON. SERVER-ONLY.
 */
import type { RowDataPacket } from "mysql2";
import type { WorkspaceConfig } from "@/lib/types";
import { WORKSPACES } from "@/lib/config";
import { buildCustomConfig, type TeamTypeDef } from "@/lib/teamtypes/def";
import {
  BUILTIN_STATE_ID,
  EMPTY_BUILTIN_STATE,
  applyOverride,
  homeTypeId,
  normalizeBuiltinState,
  type BuiltinState,
} from "@/lib/teamtypes/builtin";
import { ensureSchema, getPool } from "./mysql";

export async function listTeamTypeDefs(): Promise<TeamTypeDef[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT type_id, definition FROM team_types_techtrack ORDER BY created_at ASC",
  );
  const out: TeamTypeDef[] = [];
  for (const r of rows) {
    if (String(r.type_id).startsWith("__")) continue; // reserved rows (built-in state)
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

/** What the Admin changed on the built-in types (hidden ones, new names). */
export async function getBuiltinState(): Promise<BuiltinState> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT definition FROM team_types_techtrack WHERE type_id = ?",
    [BUILTIN_STATE_ID],
  );
  if (!rows.length) return EMPTY_BUILTIN_STATE;
  try {
    return normalizeBuiltinState(JSON.parse(rows[0].definition), Object.keys(WORKSPACES));
  } catch {
    return EMPTY_BUILTIN_STATE;
  }
}

export async function saveBuiltinState(state: BuiltinState): Promise<void> {
  await ensureSchema();
  const clean = normalizeBuiltinState(state, Object.keys(WORKSPACES));
  await getPool().query(
    `INSERT INTO team_types_techtrack (type_id, name, definition) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE definition = VALUES(definition)`,
    [BUILTIN_STATE_ID, "Built-in team type settings", JSON.stringify(clean)],
  );
}

/**
 * Config for a built-in or custom team type, or null if there is no such type.
 * A hidden built-in still resolves, so its saved entries stay reachable.
 */
export async function resolveConfig(id: string): Promise<WorkspaceConfig | null> {
  if (Object.hasOwn(WORKSPACES, id)) return applyOverride(WORKSPACES[id], await getBuiltinState());
  const def = await getTeamTypeDef(id);
  return def ? buildCustomConfig(def) : null;
}

/** Every team type: built-in first, then custom. */
export async function allConfigs(): Promise<WorkspaceConfig[]> {
  const custom = (await listTeamTypeDefs()).map(buildCustomConfig);
  const state = await getBuiltinState();
  return [...Object.values(WORKSPACES).map((c) => applyOverride(c, state)), ...custom];
}

/** Team type an Admin lands on (deleted built-ins are skipped). */
export async function defaultTypeId(): Promise<string> {
  try {
    const [state, defs] = await Promise.all([getBuiltinState(), listTeamTypeDefs()]);
    return homeTypeId(Object.keys(WORKSPACES), state.hidden, defs.map((d) => d.id));
  } catch {
    return "internal";
  }
}

/** A type a team may use: any custom type, or a built-in that isn't hidden. */
export async function typeExists(id: string): Promise<boolean> {
  if (Object.hasOwn(WORKSPACES, id)) return !(await getBuiltinState()).hidden.includes(id);
  return (await resolveConfig(id)) !== null;
}
