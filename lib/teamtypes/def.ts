/**
 * Custom team types, made by an Admin in the Team Type Builder (no code).
 *
 * A TeamTypeDef is plain JSON stored in the database. buildCustomConfig()
 * turns it into the same WorkspaceConfig the two built-in types use, so
 * every page (dashboard, matrix, scorecard, trends, logs, roster, targets)
 * works for it unchanged. Client-safe: no server imports.
 */
import type { FieldType, KpiContext, KpiDef, KpiUnit, LogDef, LogField, LogRecord, WorkspaceConfig } from "@/lib/types";
import { average, count, inPeriod, isOneOf, ownedBy, sum } from "@/lib/kpi/calc";
import { toDate } from "@/lib/utils";

/** Field types offered in the builder (labels shown to admins). */
export const FIELD_TYPES: { type: FieldType; label: string }[] = [
  { type: "text", label: "Text" },
  { type: "number", label: "Number" },
  { type: "date", label: "Date" },
  { type: "datetime", label: "Date & time" },
  { type: "select", label: "Dropdown" },
  { type: "yesno", label: "Yes / No" },
  { type: "rating", label: "Rating (1–5)" },
];

export interface CustomField {
  key: string;
  label: string;
  type: FieldType;
  /** Dropdown choices (type "select"). */
  options?: string[];
  required?: boolean;
}

/** Every custom log also has two fixed fields: DATE_KEY ("Date") and BY_KEY ("Done by"). */
export interface CustomLog {
  key: string;
  label: string; // e.g. "Lab Visit Log"
  singular: string; // e.g. "lab visit"
  fields: CustomField[];
}

export type KpiKind = "count" | "percent" | "average" | "sum" | "within";

export const KPI_KINDS: { kind: KpiKind; label: string; help: string }[] = [
  { kind: "count", label: "Count of entries", help: "How many entries were logged in the period." },
  { kind: "percent", label: "% of entries where…", help: "Share of entries whose field has one of the chosen values." },
  { kind: "average", label: "Average of a field", help: "Average of a number or rating field." },
  { kind: "sum", label: "Total of a field", help: "Sum of a number field." },
  { kind: "within", label: "% done within N hours", help: "Share of entries where the time between two date fields is within N hours." },
];

export interface CustomKpi {
  id: string;
  name: string;
  logKey: string;
  kind: KpiKind;
  /** percent: the field tested · average/sum: the field averaged/summed. */
  field?: string;
  /** percent: values that count as a "yes". */
  values?: string[];
  /** Optional filter for count/average/sum/within: only entries where filterField is one of filterValues. */
  filterField?: string;
  filterValues?: string[];
  /** within: start and end date fields, and the hour limit. */
  startField?: string;
  endField?: string;
  hours?: number;
  /** Whole-team target. percent/within as a fraction (0.9 = 90%). */
  target: number;
  /** Field that places an entry in a period (default: the fixed "date"). */
  dateField?: string;
  /** Field that credits an entry to a person (default: the fixed "by"). */
  byField?: string;
}

export interface TeamTypeDef {
  id: string;
  name: string;
  tagline: string;
  roleGroups: string[];
  logs: CustomLog[];
  kpis: CustomKpi[];
}

export const DATE_KEY = "date";
export const BY_KEY = "by";

/** Ids of the two built-in, code-defined team types. */
export const BUILTIN_IDS = ["it", "internal"];

/** A short, stable key from a label ("Lab visit" → "lab_visit"). */
export function slugKey(label: string, taken: string[] = []): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 30) || "item";
  let key = /^[a-z]/.test(base) ? base : `f_${base}`;
  // never collide with the fixed fields or record id/source
  const reserved = [DATE_KEY, BY_KEY, "id", "source", ...taken];
  let n = 2;
  const start = key;
  while (reserved.includes(key)) key = `${start}_${n++}`;
  return key;
}

export const KPI_UNIT: Record<KpiKind, KpiUnit> = {
  count: "count",
  sum: "count",
  percent: "ratio",
  within: "ratio",
  average: "rating",
};

const listKeyOf = (logKey: string, fieldKey: string) => `${logKey}__${fieldKey}`;

function logFields(log: CustomLog): LogField[] {
  return [
    { key: DATE_KEY, label: "Date", type: "date", required: true },
    { key: BY_KEY, label: "Done by", type: "select", listKey: "members", required: true },
    ...log.fields.map((f) => {
      const out: LogField = { key: f.key, label: f.label, type: f.type, required: !!f.required };
      if (f.type === "select") out.listKey = listKeyOf(log.key, f.key);
      if (f.type === "yesno") out.listKey = "yesNo";
      if (f.type === "rating") {
        out.min = 1;
        out.max = 5;
      }
      return out;
    }),
  ];
}

/** The KPI's formula over the log's entries, for one person (or the whole team). */
export function actualFor(k: CustomKpi): (ctx: KpiContext) => number | null {
  const dateKey = k.dateField || DATE_KEY;
  const byKey = k.byField || BY_KEY;
  return (ctx) => {
    const rows: LogRecord[] = ctx.records[k.logKey] ?? [];
    const filter = (r: LogRecord) =>
      !k.filterField || !k.filterValues?.length || isOneOf(r, k.filterField, k.filterValues);
    const base = (r: LogRecord) =>
      inPeriod(r[dateKey], ctx.start, ctx.end) && ownedBy(r, byKey, ctx.member) && filter(r);

    switch (k.kind) {
      case "count":
        return count(rows, base);
      case "sum":
        return k.field ? sum(rows, k.field, base) : null;
      case "average":
        return k.field ? average(rows, k.field, base) : null;
      case "percent": {
        if (!k.field) return null;
        const total = count(rows, base);
        if (total === 0) return null;
        const yes = k.values ?? [];
        return count(rows, (r) => base(r) && isOneOf(r, k.field!, yes)) / total;
      }
      case "within": {
        if (!k.startField || !k.endField) return null;
        const limit = (k.hours ?? 24) * 3_600_000;
        let total = 0;
        let ok = 0;
        for (const r of rows) {
          if (!base(r)) continue;
          const a = toDate(r[k.startField]);
          const b = toDate(r[k.endField]);
          if (!a || !b) continue;
          total += 1;
          if (b.getTime() - a.getTime() <= limit) ok += 1;
        }
        return total === 0 ? null : ok / total;
      }
    }
  };
}

/** Turn a saved definition into a working config. */
export function buildCustomConfig(def: TeamTypeDef): WorkspaceConfig {
  const logs: LogDef[] = def.logs.map((log) => ({
    key: log.key,
    label: log.label,
    sheet: log.label.slice(0, 31),
    singular: log.singular || log.label.replace(/\s*log$/i, "").toLowerCase() || "entry",
    fields: logFields(log),
    derived: [],
    dateKey: DATE_KEY,
    hasSource: false,
  }));

  const defaultLists: Record<string, string[]> = { yesNo: ["Yes", "No"] };
  for (const log of def.logs) {
    for (const f of log.fields) {
      if (f.type === "select") defaultLists[listKeyOf(log.key, f.key)] = [...(f.options ?? [])];
    }
  }

  const logLabel = new Map(def.logs.map((l) => [l.key, l.label]));
  const kpis: KpiDef[] = def.kpis.map((k) => ({
    id: k.id,
    name: k.name,
    shortName: k.name,
    area: k.logKey,
    unit: KPI_UNIT[k.kind],
    measure: describeKpi(k, def),
    isCount: k.kind === "count" || k.kind === "sum",
    defaultTarget: k.target,
    source: {
      log: k.logKey,
      date: DATE_KEY,
      credit: BY_KEY,
      uses: [k.field, k.filterField, k.startField, k.endField].filter((f): f is string => !!f),
    },
    actual: actualFor(k),
  }));

  return {
    id: def.id,
    name: def.name,
    tagline: def.tagline,
    description: def.tagline,
    roleGroups: def.roleGroups.length ? def.roleGroups : ["Team member"],
    areas: def.logs.map((l) => ({ key: l.key, label: logLabel.get(l.key) ?? l.key })),
    kpis,
    logs,
    slaField: "",
    slaLabel: "",
    defaultLists,
    defaultSlaHours: {},
    projectLogKey: def.logs[0]?.key ?? "",
    rosterHasShift: false,
    custom: true,
  };
}

/** Plain-English description of how a KPI is calculated. */
export function describeKpi(k: CustomKpi, def: TeamTypeDef): string {
  const log = def.logs.find((l) => l.key === k.logKey);
  const label = (key?: string) =>
    key === DATE_KEY ? "Date" : key === BY_KEY ? "Done by" : (log?.fields.find((f) => f.key === key)?.label ?? key ?? "?");
  const where = k.filterField && k.filterValues?.length ? ` where ${label(k.filterField)} is ${k.filterValues.join(" / ")}` : "";
  const entries = log ? log.label : "entries";
  switch (k.kind) {
    case "count":
      return `Number of ${entries} entries${where}.`;
    case "sum":
      return `Total ${label(k.field)} across ${entries}${where}.`;
    case "average":
      return `Average ${label(k.field)} across ${entries}${where}.`;
    case "percent":
      return `% of ${entries} entries where ${label(k.field)} is ${(k.values ?? []).join(" / ") || "?"}.`;
    case "within":
      return `% of ${entries} entries${where} with ${label(k.endField)} within ${k.hours ?? 24}h of ${label(k.startField)}.`;
  }
}

/** Check a definition; returns a readable problem, or null if it is usable. */
export function validateDef(def: TeamTypeDef): string | null {
  if (!def.name?.trim()) return "Give the team type a name.";
  if (!def.logs?.length) return "Add at least one log (what the team records).";
  const logKeys = new Set<string>();
  for (const log of def.logs) {
    if (!log.label?.trim()) return "Every log needs a name.";
    if (!log.key || logKeys.has(log.key)) return `Log "${log.label}" has a duplicate key.`;
    logKeys.add(log.key);
    const fieldKeys = new Set<string>([DATE_KEY, BY_KEY]);
    for (const f of log.fields) {
      if (!f.label?.trim()) return `A field in "${log.label}" has no name.`;
      if (!f.key || fieldKeys.has(f.key)) return `"${log.label}" has two fields with the same key (${f.key}).`;
      fieldKeys.add(f.key);
      if (f.type === "select" && !(f.options ?? []).filter(Boolean).length) {
        return `Dropdown "${f.label}" in "${log.label}" needs at least one choice.`;
      }
    }
  }
  if (!def.kpis?.length) return "Add at least one KPI (what you measure).";
  const kpiIds = new Set<string>();
  for (const k of def.kpis) {
    if (!k.name?.trim()) return "Every KPI needs a name.";
    if (!k.id || kpiIds.has(k.id)) return `KPI "${k.name}" has a duplicate id.`;
    kpiIds.add(k.id);
    const log = def.logs.find((l) => l.key === k.logKey);
    if (!log) return `KPI "${k.name}" uses a log that doesn't exist.`;
    const has = (key?: string) => !!key && (key === DATE_KEY || key === BY_KEY || log.fields.some((f) => f.key === key));
    if ((k.kind === "sum" || k.kind === "average" || k.kind === "percent") && !has(k.field)) {
      return `Choose the field for KPI "${k.name}".`;
    }
    if (k.kind === "percent" && !(k.values ?? []).length) return `Choose which values count for KPI "${k.name}".`;
    if (k.kind === "within" && (!has(k.startField) || !has(k.endField) || !(Number(k.hours) > 0))) {
      return `KPI "${k.name}" needs a start field, an end field and the hours.`;
    }
    if (k.filterField && !has(k.filterField)) return `KPI "${k.name}" filters on a field that doesn't exist.`;
    if (!(Number(k.target) >= 0)) return `KPI "${k.name}" needs a target.`;
  }
  return null;
}

/** A fresh, minimal definition to start the builder with. */
export function blankDef(id: string): TeamTypeDef {
  return {
    id,
    name: "",
    tagline: "",
    roleGroups: ["Team member"],
    logs: [{ key: "work", label: "Work Log", singular: "entry", fields: [] }],
    kpis: [{ id: "k_entries", name: "Entries logged", logKey: "work", kind: "count", target: 20 }],
  };
}
