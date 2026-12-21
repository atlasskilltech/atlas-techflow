/**
 * KPI changes made on KPI Targets & Settings, layered over a team type:
 * renamed KPIs (`kpiNames`) and added KPIs (`extraKpis`). The result is an
 * ordinary WorkspaceConfig, so the Dashboard, Productivity Matrix, Team
 * Actuals, Scorecard, Trends and exports all pick the changes up unchanged.
 *
 * Who a KPI is for follows its weights: on for the whole team (weight > 0 in
 * the "Whole team" column) = a Team KPI; on for at least one role = an
 * Individual KPI. Views show only the KPIs that are on for them. Pure.
 */
import type { ConfigState, ExtraKpi, KpiDef, LogDef, WorkspaceConfig } from "@/lib/types";
import { KPI_UNIT, actualFor, slugKey, type KpiKind } from "@/lib/teamtypes/def";

/** Area that added KPIs on a built-in team type are grouped under (Scorecard → Score by area). */
export const ADDED_AREA = { key: "__added", label: "Added KPIs" };

type KpiSettings = Pick<ConfigState, "kpiNames" | "extraKpis">;

/** The fields of a log that can place an entry in a period (date / date & time). */
export function dateFieldsOf(log: LogDef | undefined) {
  return (log?.fields ?? []).filter((f) => f.type === "date" || f.type === "datetime");
}

/** The fields of a log that name a team member (an entry is credited to them). */
export function creditFieldsOf(log: LogDef | undefined) {
  return (log?.fields ?? []).filter((f) => f.listKey === "members");
}

/** Plain-English description of an added KPI's formula. */
export function describeExtraKpi(k: ExtraKpi, log: LogDef | undefined): string {
  const label = (key?: string) => log?.fields.find((f) => f.key === key)?.label ?? key ?? "?";
  const entries = log ? log.label : "entries";
  const where = k.filterField && k.filterValues?.length ? ` where ${label(k.filterField)} is ${k.filterValues.join(" / ")}` : "";
  switch (k.kind) {
    case "count":
      return `Number of ${entries} entries${where}.`;
    case "sum":
      return `Total ${label(k.field)} across ${entries}${where}.`;
    case "average":
      return `Average ${label(k.field)} across ${entries}${where}.`;
    case "percent":
      return `% of ${entries} entries${where} where ${label(k.field)} is ${(k.values ?? []).join(" / ") || "?"}.`;
    case "within":
      return `% of ${entries} entries${where} with ${label(k.endField)} within ${k.hours ?? 24}h of ${label(k.startField)}.`;
  }
}

/** An added KPI as a working KpiDef. */
export function extraKpiDef(k: ExtraKpi, base: WorkspaceConfig): KpiDef {
  const log = base.logs.find((l) => l.key === k.logKey);
  return {
    id: k.id,
    name: k.name,
    shortName: k.name,
    area: base.areas.some((a) => a.key === k.logKey) ? k.logKey : ADDED_AREA.key,
    unit: KPI_UNIT[k.kind],
    measure: describeExtraKpi(k, log),
    isCount: k.kind === "count" || k.kind === "sum",
    defaultTarget: k.target,
    added: true,
    source: {
      log: k.logKey,
      date: k.dateField,
      credit: k.byField,
      uses: [k.field, k.filterField, k.startField, k.endField].filter((f): f is string => !!f),
    },
    actual: actualFor(k),
  };
}

/** A KPI with its name changed: the short name, and the full name's last part ("Area: name"). */
function renamed(k: KpiDef, name: string): KpiDef {
  const full = k.name.endsWith(k.shortName) && k.name !== k.shortName ? k.name.slice(0, k.name.length - k.shortName.length) + name : name;
  return { ...k, shortName: name, name: full };
}

const cache = new WeakMap<WorkspaceConfig, Map<string, WorkspaceConfig>>();

/** The team type with the renamed and added KPIs of its settings applied. */
export function withKpiSettings(base: WorkspaceConfig, settings: KpiSettings | null | undefined): WorkspaceConfig {
  const names = settings?.kpiNames ?? {};
  const extras = (settings?.extraKpis ?? []).filter((k) => k && k.id && !base.kpis.some((b) => b.id === k.id));
  if (!extras.length && !Object.keys(names).length) return base;

  // Same settings → same object, so pages that memo on `config` don't recompute.
  const key = JSON.stringify([names, extras]);
  const seen = cache.get(base) ?? new Map<string, WorkspaceConfig>();
  cache.set(base, seen);
  const hit = seen.get(key);
  if (hit) return hit;

  const kpis = [...base.kpis, ...extras.map((k) => extraKpiDef(k, base))].map((k) => {
    const n = names[k.id]?.trim();
    return n && n !== k.shortName ? renamed(k, n) : k;
  });
  const needsArea = kpis.some((k) => k.area === ADDED_AREA.key) && !base.areas.some((a) => a.key === ADDED_AREA.key);
  const out: WorkspaceConfig = { ...base, kpis, areas: needsArea ? [...base.areas, ADDED_AREA] : base.areas };
  if (seen.size > 20) seen.clear();
  seen.set(key, out);
  return out;
}

/** Whether a KPI is on for the whole team (Team) and / or for at least one role (Individual). */
export function kpiReach(
  cfg: Pick<ConfigState, "weights">,
  kpiId: string,
  roleGroups: string[],
): { team: boolean; individual: boolean } {
  const w = cfg.weights[kpiId];
  return {
    team: (w?.wholeTeam ?? 0) > 0,
    individual: roleGroups.some((rg) => (w?.byRole[rg] ?? 0) > 0),
  };
}

/** KPIs switched on for at least one role: the per-person views (Matrix, Scorecard, Team Actuals). */
export function individualKpis(config: WorkspaceConfig, cfg: Pick<ConfigState, "weights">): KpiDef[] {
  return config.kpis.filter((k) => kpiReach(cfg, k.id, config.roleGroups).individual);
}

/** KPIs switched on for the whole team: the team views (Dashboard, Team Actuals' team row). */
export function teamKpis(config: WorkspaceConfig, cfg: Pick<ConfigState, "weights">): KpiDef[] {
  return config.kpis.filter((k) => kpiReach(cfg, k.id, config.roleGroups).team);
}

/** KPIs switched on for one role group. */
export function roleKpis(config: WorkspaceConfig, cfg: Pick<ConfigState, "weights">, roleGroup: string): KpiDef[] {
  return config.kpis.filter((k) => (cfg.weights[k.id]?.byRole[roleGroup] ?? 0) > 0);
}

/** A new, unused id for an added KPI. */
export function newExtraKpiId(name: string, taken: string[]): string {
  return slugKey(`x_${name}`, taken);
}

/** Check an added KPI against its log; a readable problem, or null if it is usable. */
export function validateExtraKpi(k: ExtraKpi, config: WorkspaceConfig): string | null {
  if (!k.name?.trim()) return "Give the KPI a name.";
  if (config.kpis.some((x) => x.id !== k.id && x.shortName.trim().toLowerCase() === k.name.trim().toLowerCase())) {
    return `There is already a KPI called "${k.name.trim()}".`;
  }
  const log = config.logs.find((l) => l.key === k.logKey);
  if (!log) return "Choose the log the KPI counts.";
  const has = (key?: string) => !!key && log.fields.some((f) => f.key === key);
  if (!has(k.dateField)) return "Choose the date that places an entry in a month.";
  if (!has(k.byField)) return "Choose who an entry is credited to.";
  const needsField: KpiKind[] = ["sum", "average", "percent"];
  if (needsField.includes(k.kind) && !has(k.field)) return "Choose the field the KPI reads.";
  if (k.kind === "percent" && !(k.values ?? []).length) return "Choose which values count.";
  if (k.kind === "within" && (!has(k.startField) || !has(k.endField) || !(Number(k.hours) > 0))) {
    return "Choose a start field, an end field and the hours.";
  }
  if (k.filterField && !has(k.filterField)) return "The filter uses a field that doesn't exist.";
  if (!(Number(k.target) >= 0)) return "Set a target.";
  return null;
}
