/**
 * Built-in team types (IT Support, Software Development) are code, so they
 * can't be stored or rebuilt like builder types. What an Admin CAN change is
 * kept in one small saved state:
 *  - hidden:    built-ins the Admin "deleted". Their saved entries are kept
 *               (nothing is destroyed) and Restore brings them back.
 *  - overrides: a new name / description for a built-in.
 * Duplicating a built-in turns it into an editable builder type (builtinToDef).
 * Client-safe: no server imports.
 */
import type { LogField, WorkspaceConfig } from "@/lib/types";
import { slugKey, type CustomField, type CustomKpi, type CustomLog, type TeamTypeDef } from "./def";

export interface BuiltinOverride {
  name?: string;
  tagline?: string;
}

export interface BuiltinState {
  hidden: string[];
  overrides: Record<string, BuiltinOverride>;
}

export const EMPTY_BUILTIN_STATE: BuiltinState = { hidden: [], overrides: {} };

/** Stored row id (team_types_techtrack); "__" ids are never builder types. */
export const BUILTIN_STATE_ID = "__builtin_state__";

/**
 * The team type to open by default (Admin home, "/"): the first built-in that
 * isn't hidden, else the first builder type, else Software Development.
 */
export function homeTypeId(builtinIds: string[], hidden: string[], customIds: string[]): string {
  return builtinIds.find((id) => !hidden.includes(id)) ?? customIds[0] ?? "internal";
}

/** Read a stored state safely (unknown shapes become empty). */
export function normalizeBuiltinState(raw: unknown, builtinIds: string[]): BuiltinState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<BuiltinState>;
  const known = new Set(builtinIds);
  const hidden = Array.isArray(r.hidden) ? [...new Set(r.hidden.map(String).filter((id) => known.has(id)))] : [];
  const overrides: Record<string, BuiltinOverride> = {};
  for (const [id, o] of Object.entries(r.overrides && typeof r.overrides === "object" ? r.overrides : {})) {
    if (!known.has(id) || !o || typeof o !== "object") continue;
    const name = typeof o.name === "string" ? o.name.trim().slice(0, 80) : "";
    const tagline = typeof o.tagline === "string" ? o.tagline.trim().slice(0, 300) : "";
    if (name || tagline) overrides[id] = { ...(name ? { name } : {}), ...(tagline ? { tagline } : {}) };
  }
  return { hidden, overrides };
}

/** A built-in config with the Admin's name / description applied. */
export function applyOverride(cfg: WorkspaceConfig, state: BuiltinState): WorkspaceConfig {
  const o = state.overrides[cfg.id];
  if (!o) return cfg;
  return {
    ...cfg,
    ...(o.name ? { name: o.name } : {}),
    ...(o.tagline ? { tagline: o.tagline, description: o.tagline } : {}),
  };
}

const isMembers = (f: LogField) => f.listKey === "members";

/**
 * A built-in type as a builder definition, for "Duplicate". Logs and fields
 * are copied (dropdown choices from the built-in's lists). Built-in KPIs are
 * code formulas the builder can't express, so each log gets a simple
 * "entries logged" KPI to start with — the Admin edits them in the builder.
 */
export function builtinToDef(cfg: WorkspaceConfig, name: string): TeamTypeDef {
  const logs: CustomLog[] = cfg.logs.map((log) => {
    const owner = log.fields.find(isMembers)?.key;
    const taken: string[] = [];
    const fields: CustomField[] = [];
    for (const f of log.fields) {
      if (f.key === log.dateKey || f.key === owner) continue; // the copy has fixed Date / Done by
      const key = slugKey(f.key, taken);
      taken.push(key);
      let type = f.type;
      let options: string[] | undefined;
      if (type === "select") {
        options = f.listKey && !isMembers(f) ? (cfg.defaultLists[f.listKey] ?? []).filter(Boolean) : [];
        if (!options.length) type = "text"; // people / HR pickers have no fixed choices
      }
      fields.push({ key, label: f.label, type, ...(options && type === "select" ? { options } : {}), ...(f.required ? { required: true } : {}) });
    }
    return { key: log.key, label: log.label, singular: log.singular, fields };
  });
  const kpis: CustomKpi[] = logs.map((l) => ({
    id: `k_${l.key}`,
    name: `${l.label.replace(/\s*log$/i, "")} entries`,
    logKey: l.key,
    kind: "count",
    target: 10,
  }));
  return {
    id: "",
    name,
    tagline: cfg.tagline,
    roleGroups: [...cfg.roleGroups],
    logs,
    kpis,
  };
}

/** A builder type copied for "Duplicate" (fresh id is set when saved). */
export function copyDef(def: TeamTypeDef, name: string): TeamTypeDef {
  return { ...(JSON.parse(JSON.stringify(def)) as TeamTypeDef), id: "", name };
}

/** "Name (copy)", "Name (copy 2)"… not already taken. */
export function copyName(name: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let out = `${name} (copy)`;
  let n = 2;
  while (used.has(out.toLowerCase())) out = `${name} (copy ${n++})`;
  return out;
}

