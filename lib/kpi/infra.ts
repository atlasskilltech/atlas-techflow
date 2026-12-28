/**
 * What the two infrastructure KPIs (Platform uptime; Backup / patch / cost compliance)
 * need before they can score anyone, and what is still missing. Pure, client-safe.
 *
 * Both read the Platform Health Log: one row per platform per month, credited to the
 * row's Platform owner. Uptime is filled from Web Insights; backups, patches and cost
 * are confirmed by a person. No owner = nobody is credited.
 */
import type { ConfigState, LogRecord, Member, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { splitMulti } from "@/lib/log/multi";
import { addDays, addMonths, startOfMonth, toDate } from "@/lib/utils";
import { inPeriod, monthInPeriod, ownedBy, readNum, readStr } from "./calc";
import { platformAllOk } from "./derive";
import type { Period } from "./engine";

export const HEALTH_LOG = "platformHealth";
export const UPTIME_KPI = "in_uptime";
export const COMPLIANCE_KPI = "in_compliance";

/** Whether this team type has the infrastructure KPIs at all. */
export function hasInfraKpis(config: WorkspaceConfig): boolean {
  return config.logs.some((l) => l.key === HEALTH_LOG) && config.kpis.some((k) => k.id === UPTIME_KPI || k.id === COMPLIANCE_KPI);
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "YYYY-MM" of a calendar date. */
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** The months of the period, oldest first, up to the current one (at most the last 12). */
export function periodMonths(period: Period, today: Date): string[] {
  const out: string[] = [];
  const last = Math.min(startOfMonth(period.end).getTime(), startOfMonth(today).getTime());
  for (let m = startOfMonth(period.start); m.getTime() <= last; m = addMonths(m, 1)) out.push(monthKey(m));
  return out.slice(-12);
}

function rowMonth(r: LogRecord): string {
  const d = toDate(r.month);
  return d ? monthKey(d) : "";
}

/** The 100% on this row is an assumption (no Web Insights reading), not a measurement. */
export function uptimeAssumed(r: LogRecord): boolean {
  return readNum(r.autoUptime) !== null && readNum(r.uptime) === readNum(r.autoUptime);
}

/** One platform's month, over all its rows (a synced uptime row and a typed one may both exist). */
export interface PlatformMonth {
  platform: string;
  month: string;
  /** One name, or several joined with "; ": each is credited. */
  owner: string;
  uptime: number | null;
  /** `uptime` is not measured: the platform is taken as up. */
  assumed: boolean;
  /** The row the backup / patch / cost checks are on, else the one they should go on; null = none yet. */
  record: LogRecord | null;
  /** Both checks are filled in. */
  checked: boolean;
  /** 1 passed, 0 failed, null not filled in. */
  allOk: 1 | 0 | null;
}

/** Platforms the team runs: in the health log, with an owner set, or released / worked on lately (`evidence`). */
export function platformMonths(state: Pick<WorkspaceState, "records" | "config">, month: string, evidence: string[] = []): PlatformMonth[] {
  const rows = state.records[HEALTH_LOG] ?? [];
  const owners = state.config.platformOwners ?? {};
  const names = new Map<string, string>();
  for (const n of [...rows.map((r) => readStr(r.platform)), ...Object.keys(owners), ...evidence]) {
    const clean = n.trim();
    if (clean && !names.has(clean.toLowerCase())) names.set(clean.toLowerCase(), clean);
  }
  return [...names.values()]
    .sort((a, b) => a.localeCompare(b))
    .map((platform) => {
      const mine = rows.filter((r) => readStr(r.platform).trim().toLowerCase() === platform.toLowerCase() && rowMonth(r) === month);
      const withChecks = mine.find((r) => readStr(r.backupsVerified) || readStr(r.patchesOnTime) || readNum(r.cloudCost) !== null);
      const record = withChecks ?? mine.find((r) => r.source === "sync") ?? mine[0] ?? null;
      const measured = mine.filter((r) => readNum(r.uptime) !== null && !uptimeAssumed(r));
      const uptimes = (measured.length ? measured : mine).map((r) => readNum(r.uptime)).filter((v): v is number => v !== null);
      return {
        platform,
        month,
        owner: (record && readStr(record.owner).trim()) || owners[platform] || "",
        uptime: uptimes.length ? uptimes.reduce((s, v) => s + v, 0) / uptimes.length : null,
        assumed: !measured.length && uptimes.length > 0,
        record,
        checked: !!record && !!readStr(record.backupsVerified) && !!readStr(record.patchesOnTime),
        allOk: record ? platformAllOk(record) : null,
      };
    });
}

/* ------------------------------ Owner suggestions ------------------------------ */

export interface OwnerSuggestion {
  platform: string;
  /** The clearest one first; others only when they did at least half as much. */
  owners: string[];
  /** e.g. "Asha (6 releases, 14 work items), Bilal (4 releases) in the last 90 days". */
  evidence: string;
}

const EVIDENCE_DAYS = 90;
/** Less than this (a release = 3, a work item or bug = 1) is too little to suggest anyone. */
const MIN_EVIDENCE = 3;
const MAX_OWNERS = 3;
/** The team's shared account does releases for everyone; it is nobody to hold responsible. */
const SHARED_ACCOUNT = /^atlas\s*(skill)?tech$/i;

/**
 * Who most clearly runs each platform, from the releases, work items and bugs on it in the
 * 90 days to `until`. Only people the infrastructure KPIs apply to. A suggestion: a manager applies it.
 */
export function suggestOwners(
  state: Pick<WorkspaceState, "records" | "config" | "roster">,
  until: Date,
): { platforms: string[]; suggestions: Map<string, OwnerSuggestion> } {
  const from = addDays(until, -EVIDENCE_DAYS);
  const eligible = new Set(state.roster.filter((m) => infraApplies(state.config, m) && !SHARED_ACCOUNT.test(m.name.trim())).map((m) => m.name));
  type Tally = { releases: number; items: number; bugs: number };
  const by = new Map<string, Map<string, Tally>>();
  const platforms = new Set<string>();
  const add = (rows: LogRecord[], date: string, people: string[], kind: keyof Tally) => {
    for (const r of rows) {
      if (!inPeriod(r[date], from, until)) continue;
      const names = new Set(people.flatMap((f) => splitMulti(r[f])));
      for (const p of splitMulti(r.platform)) {
        if (kind === "releases") platforms.add(p); // something released is something that must stay up
        const t = by.get(p) ?? new Map<string, Tally>();
        by.set(p, t);
        for (const n of names) {
          if (!eligible.has(n)) continue;
          const c = t.get(n) ?? { releases: 0, items: 0, bugs: 0 };
          c[kind]++;
          t.set(n, c);
        }
      }
    }
  };
  add(state.records.releases ?? [], "releaseDate", ["releasedBy", "developers"], "releases");
  add(state.records.workItems ?? [], "completedDate", ["assignedTo"], "items");
  add(state.records.bugs ?? [], "resolvedAt", ["assignedTo"], "bugs");

  const suggestions = new Map<string, OwnerSuggestion>();
  const points = (t: Tally) => t.releases * 3 + t.items + t.bugs;
  for (const [platform, tally] of by) {
    const ranked = [...tally].filter(([, t]) => points(t) >= MIN_EVIDENCE).sort((a, b) => points(b[1]) - points(a[1]) || a[0].localeCompare(b[0]));
    if (!ranked.length) continue;
    const best = ranked.filter(([, t]) => points(t) * 2 >= points(ranked[0][1])).slice(0, MAX_OWNERS);
    const part = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
    suggestions.set(platform, {
      platform,
      owners: best.map(([name]) => name),
      evidence: `${best.map(([name, t]) => `${name} (${[...part(t.releases, "release"), ...part(t.items, "work item"), ...part(t.bugs, "bug")].join(", ")})`).join(", ")} in the last ${EVIDENCE_DAYS} days`,
    });
  }
  return { platforms: [...platforms], suggestions };
}

/** At least one infrastructure KPI counts for this person. */
export function infraApplies(cfg: ConfigState, m: Pick<Member, "id" | "roleGroup">): boolean {
  const off = cfg.memberNa?.[m.id] ?? [];
  return [UPTIME_KPI, COMPLIANCE_KPI].some((id) => (cfg.weights[id]?.byRole[m.roleGroup] ?? 0) > 0 && !off.includes(id));
}

/**
 * The health rows to re-credit when a platform's owner is set: this platform's rows with no owner,
 * and `month`'s rows still on the owner set from Platform owners or on `shown`, the owner being
 * replaced on screen. Any other row changed by hand is kept.
 */
export function ownerPatches(records: LogRecord[], platform: string, owner: string, month: string, shown = ""): { id: string; patch: Partial<LogRecord> }[] {
  const out: { id: string; patch: Partial<LogRecord> }[] = [];
  for (const r of records) {
    if (readStr(r.platform).trim().toLowerCase() !== platform.toLowerCase()) continue;
    const current = readStr(r.owner).trim();
    const auto = readStr(r.autoOwner).trim();
    if (current === owner) continue;
    if (current && !(rowMonth(r) === month && (current === auto || current === shown))) continue;
    out.push({ id: r.id, patch: { owner: owner || null, autoOwner: owner || null } });
  }
  return out;
}

/* ------------------------------ Why a cell is blank ------------------------------ */

/** Why this person has no value for an infrastructure KPI in the period; null when it is not one or has a value. */
export function infraGap(state: Pick<WorkspaceState, "records">, period: Period, kpiId: string, memberName: string | null): string | null {
  if (kpiId !== UPTIME_KPI && kpiId !== COMPLIANCE_KPI) return null;
  const all = state.records[HEALTH_LOG] ?? [];
  const rows = all.filter((r) => monthInPeriod(r.month, period.start, period.end));
  if (!rows.length) return all.length ? "No platform checks were recorded in this period" : "No platform checks recorded yet";
  const mine = rows.filter((r) => ownedBy(r, "owner", memberName));
  if (!mine.length) return "Not set as the owner of any platform in this period";
  if (kpiId === UPTIME_KPI) {
    return mine.some((r) => readNum(r.uptime) !== null) ? null : "No uptime reading yet for the platforms owned";
  }
  if (mine.some((r) => platformAllOk(r) !== null)) return null;
  return `Backup and patch checks not filled in for ${[...new Set(mine.map((r) => readStr(r.platform)))].join(", ")}`;
}
