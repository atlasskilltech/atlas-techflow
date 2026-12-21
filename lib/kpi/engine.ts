/** Pure KPI engine: attainment, scores, ratings, re-weighting — mirrors the workbook. */
import type {
  CellResult,
  ConfigState,
  KpiContext,
  KpiDef,
  KpiStatus,
  Member,
  MemberScore,
  Rating,
  WorkspaceConfig,
  WorkspaceState,
} from "@/lib/types";
import { toDate, today as todayFn } from "@/lib/utils";
import { storyPointDefaults } from "./derive";

export function targetFor(config: ConfigState, kpiId: string, roleGroup: string | null): number {
  const t = config.targets[kpiId];
  if (!t) return 0;
  return roleGroup === null ? t.wholeTeam : t.byRole[roleGroup] ?? 0;
}

export function weightFor(config: ConfigState, kpiId: string, roleGroup: string | null): number {
  const w = config.weights[kpiId];
  if (!w) return 0;
  return roleGroup === null ? w.wholeTeam : w.byRole[roleGroup] ?? 0;
}

/** Attainment: capped % of target, with the workbook's zero-target and N/A rules. */
export function attainment(actual: number | null, target: number, weight: number): number | null {
  if (weight === 0) return null; // not applicable
  if (actual === null) return null; // no data
  if (target === 0) return actual <= 0 ? 1 : 0;
  return Math.min(1, actual / target);
}

export function statusOf(
  attain: number | null,
  weight: number,
  thresholds: { green: number; amber: number },
): KpiStatus {
  if (weight === 0) return "Not applicable";
  if (attain === null) return "No data";
  if (attain >= thresholds.green) return "On target";
  if (attain >= thresholds.amber) return "Watch";
  return "Below target";
}

export function ratingOf(
  score: number | null,
  t: { excellent: number; good: number; needsImprovement: number },
): Rating | null {
  if (score === null) return null;
  if (score >= t.excellent) return "Excellent";
  if (score >= t.good) return "Good";
  if (score >= t.needsImprovement) return "Needs improvement";
  return "Critical focus";
}

export interface Period {
  start: Date;
  end: Date;
}

function buildContext(
  wsConfig: WorkspaceConfig,
  state: WorkspaceState,
  memberName: string | null,
  period: Period,
  now: Date,
): KpiContext {
  return {
    records: state.records,
    member: memberName,
    start: period.start,
    end: period.end,
    today: todayFn(),
    now,
    slaHours: state.config.slaHours,
    storyPointDefaults: storyPointDefaults(wsConfig, state.config),
  };
}

/** Compute cells + score for one subject (a member, or the whole team if member is null). */
export function scoreSubject(
  wsConfig: WorkspaceConfig,
  state: WorkspaceState,
  roleGroup: string | null,
  memberName: string | null,
  period: Period,
  now: Date,
): { cells: CellResult[]; score: number | null; rating: Rating | null; weakestKpiId: string | null } {
  const ctx = buildContext(wsConfig, state, memberName, period, now);
  const { config } = state;
  // KPIs set N/A for this one person (KPI Targets & Settings → Not applicable by person).
  const memberId = memberName === null ? null : (state.roster.find((m) => m.name === memberName)?.id ?? null);
  const naForMember = new Set(memberId ? (config.memberNa?.[memberId] ?? []) : []);

  const raw: { kpi: KpiDef; actual: number | null; target: number; weight: number; attain: number | null }[] =
    wsConfig.kpis.map((kpi) => {
      const target = targetFor(config, kpi.id, roleGroup);
      const weight = naForMember.has(kpi.id) ? 0 : weightFor(config, kpi.id, roleGroup);
      let actual = kpi.actual(ctx);
      // count KPIs: blank when the period starts in the future
      if (kpi.isCount && ctx.start.getTime() > ctx.today.getTime()) actual = null;
      const attain = attainment(actual, target, weight);
      return { kpi, actual, target, weight, attain };
    });

  // re-normalising denominator: sum of weights for KPIs with numeric attainment
  let denom = 0;
  for (const r of raw) if (r.attain !== null) denom += r.weight;

  const cells: CellResult[] = raw.map((r) => ({
    kpiId: r.kpi.id,
    actual: r.actual,
    target: r.target,
    weight: r.weight,
    attainment: r.attain,
    status: statusOf(r.attain, r.weight, config.statusThresholds),
    contribution: r.attain === null || denom === 0 ? null : (r.attain * r.weight) / denom,
  }));

  let score: number | null = null;
  if (denom > 0) {
    let acc = 0;
    for (const r of raw) if (r.attain !== null) acc += r.attain * r.weight;
    score = acc / denom;
  }

  // weakest = KPI with the lowest numeric attainment
  let weakestKpiId: string | null = null;
  let min = Infinity;
  for (const r of raw) {
    if (r.attain !== null && r.attain < min) {
      min = r.attain;
      weakestKpiId = r.kpi.id;
    }
  }

  return { cells, score, rating: ratingOf(score, config.ratingThresholds), weakestKpiId };
}

/** Productivity matrix for all roster members. */
export function scoreAllMembers(
  wsConfig: WorkspaceConfig,
  state: WorkspaceState,
  period: Period,
  now: Date,
): MemberScore[] {
  return state.roster.map((member: Member) => {
    const r = scoreSubject(wsConfig, state, member.roleGroup, member.name, period, now);
    return {
      member,
      cells: r.cells,
      score: r.score,
      rating: r.rating,
      weakestKpiId: r.weakestKpiId,
    };
  });
}

/** Whole-team score for a period (team-wide actuals vs whole-team targets/weights). */
export function teamScore(
  wsConfig: WorkspaceConfig,
  state: WorkspaceState,
  period: Period,
  now: Date,
): { cells: CellResult[]; score: number | null; rating: Rating | null; weakestKpiId: string | null } {
  return scoreSubject(wsConfig, state, null, null, period, now);
}

/** Weighted attainment of a group of KPIs (cells with no data are left out). */
export function areaRollup(cells: CellResult[]): { attain: number | null; weight: number } {
  let weightedSum = 0;
  let weightWithData = 0;
  let totalWeight = 0;
  for (const c of cells) {
    totalWeight += c.weight;
    if (c.attainment !== null) {
      weightedSum += c.attainment * c.weight;
      weightWithData += c.weight;
    }
  }
  return { attain: weightWithData === 0 ? null : weightedSum / weightWithData, weight: totalWeight };
}

/** Parse a workspace PeriodState into Date objects. */
export function periodFromState(start: string, end: string): Period {
  const s = toDate(start) ?? todayFn();
  const e = toDate(end) ?? todayFn();
  return { start: s, end: e };
}
