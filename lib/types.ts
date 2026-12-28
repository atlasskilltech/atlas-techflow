/* Shared domain types for ATLAS TechFlow. */

/** "it" / "internal" for the built-in team types, or a custom team type's id. */
export type WorkspaceId = string;

export type Source = "claude" | "manual" | "sync";

/** A single stored value in a log record. */
export type LogValue = string | number | null;

/** A roster member. */
export interface Member {
  id: string;
  name: string;
  title: string;
  roleGroup: string;
  shiftArea?: string;
  notes?: string;
  /** Login email of the user this roster entry belongs to (links Users ↔ Roster). */
  email?: string | null;
  /** Position in the roster (lower = earlier). Decides the order members are listed in, KPI views included. */
  sortOrder?: number;
  /**
   * Display-only label for the Role group (team) column, e.g. "Leadership"
   * for the team's own manager. Changes nothing else — targets, access and
   * team membership are unaffected.
   */
  teamLabel?: string;
}

/** A generic log record. Fields beyond id/source are defined per log. */
export interface LogRecord {
  id: string;
  source: Source;
  [field: string]: LogValue | undefined;
}

/** Review notes captured on the Individual Scorecard. */
export interface Review {
  id: string;
  memberId: string;
  periodStart: string;
  periodEnd: string;
  strengths: string;
  improve: string;
  actions: string;
  focus: string;
  comments: string;
  reviewer: string;
  updatedAt: string;
}

export type FieldType =
  | "text"
  | "number"
  | "datetime"
  | "date"
  | "select"
  | "rating"
  | "yesno";

export interface LogField {
  key: string;
  label: string;
  /** Its name before a rename: CSV files and requests that still use it are understood. */
  formerLabel?: string;
  type: FieldType;
  listKey?: string; // for select: key into lists
  required?: boolean;
  min?: number;
  max?: number;
  help?: string;
  /** Long text: shown as a full-width multi-line box. */
  multiline?: boolean;
  /** App-only field: kept in TechTrack but not written into the Excel workbook template. */
  appOnly?: boolean;
  /**
   * Options come from the HRMS directory: "departments" (department names) or
   * "people" (the people in the department chosen in `dependsOn`).
   */
  hrSource?: "departments" | "people";
  /** For hrSource "people": the field holding the department. */
  dependsOn?: string;
  /**
   * For hrSource "people": in the form, anyone in HRMS can be picked and the `dependsOn`
   * department is filled in from the people picked (that field is not shown).
   */
  departmentFromPeople?: boolean;
  /** Select several values; stored joined with "; " (lib/log/multi.ts). */
  multiple?: boolean;
  /** Team-member field: a new entry starts with the person adding it. */
  defaultToMe?: boolean;
  /**
   * Dropdown offers "Other": the user types a new value, which is saved as a
   * choice only THEY see from then on (lib/db/user-options.ts).
   */
  allowOther?: boolean;
  /** Required when adding an entry (not when editing an older one that has none). */
  requiredOnAdd?: boolean;
  /** Filled in by the app (status changes); not shown in the add / edit form. */
  auto?: boolean;
  /** Kept and exported, but not shown as a column in the log table. */
  hideInTable?: boolean;
  /** Yes/No field where "Yes" is the bad answer (Reopened?, Reworked?): shown red instead of green. */
  yesIsBad?: boolean;
  /** A date field shown with the time held in this key, when that time falls on the same day. */
  timeKey?: string;
}

/**
 * A status workflow on a log: when `field` changes, the time is stamped
 * automatically into `historyKey` (JSON list), and into the start / done
 * fields the first time the status reaches one of their values.
 */
export interface StatusFlow {
  field: string;
  /** status given to a brand-new entry. */
  initial: string;
  historyKey: string;
  startKey: string;
  startOn: string[];
  doneKey: string;
  doneOn: string[];
  /** date-only field also filled when the entry is done (drives KPIs). */
  completedDateKey?: string;
}

/** One stamped status change. */
export interface StatusChange {
  status: string;
  at: string; // "YYYY-MM-DDTHH:mm" local
  by?: string;
}

export interface DerivedField {
  key: string;
  label: string;
  /** how to render: "hours" | "pct" | "flag" | "date" */
  render: "hours" | "flag" | "date" | "number";
}

export interface LogDef {
  key: string;
  label: string;
  sheet: string; // matching template sheet name
  singular: string;
  fields: LogField[];
  derived: DerivedField[];
  /** primary date field used for default sort (desc). */
  dateKey: string;
  /** whether records carry a claude/manual source badge. */
  hasSource: boolean;
  /** optional status workflow with automatic time stamps. */
  statusFlow?: StatusFlow;
}

export type KpiUnit = "count" | "ratio" | "rating";

/** Context passed to a KPI's actual() calculator. */
export interface KpiContext {
  records: Record<string, LogRecord[]>;
  /** member NAME to credit, or null for whole team. */
  member: string | null;
  start: Date;
  end: Date;
  today: Date;
  /** wall-clock "now" (datetime) used for open-item SLA checks. */
  now: Date;
  slaHours: Record<string, number>;
  /** Work points counted for a work item left blank, by work type (see effectiveStoryPoints). */
  storyPointDefaults?: Record<string, number>;
}

export interface KpiDef {
  id: string;
  name: string; // full name incl. area prefix, e.g. "Support: Tickets resolved"
  shortName: string; // e.g. "Tickets resolved"
  area: string; // area key
  unit: KpiUnit;
  measure: string;
  /** true for count KPIs: blank when the period starts in the future. */
  isCount?: boolean;
  /** Custom team types: the target the admin set in the builder. */
  defaultTarget?: number;
  /**
   * Which log entries feed this KPI, for the KPI guide on KPI Targets & Settings:
   * the log, the date field that places an entry in a period, the field that
   * credits it to a person, and the other fields it reads. Display only.
   */
  source?: KpiSource;
  /** Added on KPI Targets & Settings (not part of the team type itself). */
  added?: boolean;
  /** compute the raw actual value, or null when there is no data. */
  actual: (ctx: KpiContext) => number | null;
  /** classify a log record as a "red row" for this KPI's log (optional). */
}

export interface KpiSource {
  log: string;
  date: string;
  credit: string;
  uses?: string[];
  /** The log has one row per month, dated the 1st: it counts when that month overlaps the period. */
  monthly?: boolean;
}

export interface AreaDef {
  key: string;
  label: string;
}

/** Static, code-defined configuration for a workspace. */
export interface WorkspaceConfig {
  id: WorkspaceId;
  name: string;
  tagline: string;
  description: string;
  roleGroups: string[];
  areas: AreaDef[];
  kpis: KpiDef[];
  logs: LogDef[];
  /** field name holding the SLA bucket on tickets/bugs. */
  slaField: string;
  slaLabel: string; // "Ticket priority" | "Bug severity"
  defaultLists: Record<string, string[]>;
  defaultSlaHours: Record<string, number>;
  /** Work points counted for a work item left blank, by work type. Absent = no defaults. */
  defaultStoryPoints?: Record<string, number>;
  /** Days from "Date created" to the committed date of a work item, by work type. */
  defaultTurnaroundDays?: Record<string, number>;
  /** which logs feed the "projects" (source-aware) views. */
  projectLogKey: string;
  rosterHasShift: boolean;
  /** True for team types made in the Team Type Builder (not code-defined). */
  custom?: boolean;
}

/** Per-KPI targets/weights, whole-team plus by role group. */
export interface KpiTargets {
  wholeTeam: number;
  byRole: Record<string, number>;
}

export interface RatingThresholds {
  excellent: number;
  good: number;
  needsImprovement: number;
}

export interface StatusThresholds {
  green: number;
  amber: number;
}

/** Editable configuration state (seeded from the workbook defaults). */
export interface ConfigState {
  targets: Record<string, KpiTargets>;
  weights: Record<string, KpiTargets>;
  slaHours: Record<string, number>;
  ratingThresholds: RatingThresholds;
  statusThresholds: StatusThresholds;
  lists: Record<string, string[]>;
  /** Work points counted for a blank work item, by work type. Absent = the team type's defaults. */
  storyPointDefaults?: Record<string, number>;
  /** Days from "Date created" to a work item's committed date, by work type. Absent = the team type's defaults. */
  turnaroundDays?: Record<string, number>;
  /** Who owns each platform (roster names, several joined with "; "), for the uptime rows filled from Web Insights. */
  platformOwners?: Record<string, string>;
  /** KPIs that are N/A for one person (roster member id → KPI ids), on top of their role group's weights. */
  memberNa?: Record<string, string[]>;
  /** KPI names changed on KPI Targets & Settings (KPI id → name shown everywhere). */
  kpiNames?: Record<string, string>;
  /** KPIs added on KPI Targets & Settings, on top of the team type's own (see lib/kpi/settings.ts). */
  extraKpis?: ExtraKpi[];
  /** One-time list additions already applied to this team (see store.prepareWorkspace). */
  seeds?: string[];
}

/**
 * A KPI added on KPI Targets & Settings: a formula over one log, like a
 * Team Type Builder KPI, with the date field that places an entry in a period
 * and the field that credits it to a person (any log, built-in ones included).
 */
export interface ExtraKpi {
  id: string;
  name: string;
  logKey: string;
  /** Same kinds as the Team Type Builder (KpiKind in lib/teamtypes/def). */
  kind: "count" | "percent" | "average" | "sum" | "within";
  field?: string;
  values?: string[];
  filterField?: string;
  filterValues?: string[];
  startField?: string;
  endField?: string;
  hours?: number;
  /** Target set when it was added (percent / within as a fraction). */
  target: number;
  dateField: string;
  byField: string;
}

export interface PeriodState {
  start: string;
  end: string;
}

export interface ScorecardState {
  memberId: string;
  reviewer: string;
  start: string;
  end: string;
}

/** The full persisted state for one workspace. */
export interface WorkspaceState {
  roster: Member[];
  records: Record<string, LogRecord[]>;
  config: ConfigState;
  reviews: Review[];
  period: PeriodState;
  scorecard: ScorecardState;
  trendFirstMonth: string;
}

export type Rating = "Excellent" | "Good" | "Needs improvement" | "Critical focus";
export type KpiStatus = "On target" | "Watch" | "Below target" | "Not applicable" | "No data";

/** Computed attainment for one member + one KPI. */
export interface CellResult {
  kpiId: string;
  actual: number | null;
  target: number;
  weight: number;
  attainment: number | null; // null = N/A or no data
  status: KpiStatus;
  contribution: number | null; // weighted, re-normalised
}

export interface MemberScore {
  member: Member;
  cells: CellResult[];
  score: number | null;
  rating: Rating | null;
  weakestKpiId: string | null;
}
