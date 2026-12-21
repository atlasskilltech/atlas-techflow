/**
 * The numbers behind the survey report. Pure — unit tested.
 *
 *  - Man-hours saved: the "hours saved per week" answers, added up; per month = × 52 / 12.
 *  - Cost saving: man-hours × the survey's cost of one man-hour.
 *  - Impact index (0–100): the average of the rating answers on efficiency,
 *    cost, time and insights, where 1 → 0 and 5 → 100.
 *  - Satisfaction: the average of the satisfaction ratings (1–5).
 * Each is given for the whole organisation, every portal, every department
 * and every function, plus a department × portal grid.
 */
import { DIMENSIONS, questionText, type Dimension, type SurveyDef, type SurveyQuestion, type SurveyResponse } from "./def";

export const WEEKS_PER_MONTH = 52 / 12;
/** Ratings that count towards the impact index. */
export const IMPACT_DIMENSIONS: Dimension[] = ["efficiency", "cost", "time", "insights"];

export interface Avg {
  avg: number | null;
  n: number;
}

export interface GroupStat {
  name: string;
  respondents: number;
  hoursPerWeek: number;
  hoursPerMonth: number;
  costPerMonth: number;
  impact: number | null;
  satisfaction: number | null;
}

export interface PortalStat extends GroupStat {
  /** Average per rating question. */
  ratings: Record<string, Avg>;
  /** Average rating per dimension. */
  dimensions: Partial<Record<Dimension, Avg>>;
  /** Average hours saved per respondent per week. */
  avgHours: number | null;
  /** Ticked options of the tick-box questions, most ticked first. */
  reduced: { option: string; count: number; share: number }[];
  remarks: number;
  /** Departments using it, most respondents first. */
  departments: { name: string; count: number }[];
}

export interface Remark {
  portal: string | null;
  questionId: string;
  question: string;
  dimension: Dimension;
  department: string;
  function: string;
  level: string;
  text: string;
}

export interface SurveyAnalysis {
  responses: number;
  departments: number;
  portalsUsed: number;
  hoursPerWeek: number;
  hoursPerMonth: number;
  costPerMonth: number;
  costPerYear: number;
  impact: number | null;
  satisfaction: number | null;
  /** Average of the Overall-section rating questions (1–5). */
  overallRatings: { question: string; avg: Avg }[];
  dimensions: { key: Dimension; label: string; avg: Avg }[];
  portals: PortalStat[];
  departmentStats: GroupStat[];
  functionStats: GroupStat[];
  /** Department → portal → impact index. */
  grid: { departments: string[]; portals: string[]; cells: Record<string, Record<string, { impact: number | null; n: number }>> };
  remarks: Remark[];
  /** The 1–5 count for every portal's satisfaction (portal → [n1..n5]). */
  satisfactionSpread: Record<string, number[]>;
}

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const toIndex = (avg: number | null) => (avg === null ? null : Math.round(((avg - 1) / 4) * 100));

class Acc {
  sum = 0;
  n = 0;
  add(v: number) {
    this.sum += v;
    this.n += 1;
  }
  get avg(): Avg {
    return { avg: this.n ? round(this.sum / this.n, 2) : null, n: this.n };
  }
}

/** Running totals for one group (a portal, department, function, cell). */
class Group {
  people = new Set<string>();
  hours = 0;
  impact = new Acc();
  satisfaction = new Acc();
  stat(name: string, hourlyCost: number): GroupStat {
    const perMonth = this.hours * WEEKS_PER_MONTH;
    return {
      name,
      respondents: this.people.size,
      hoursPerWeek: round(this.hours),
      hoursPerMonth: round(perMonth),
      costPerMonth: Math.round(perMonth * hourlyCost),
      impact: toIndex(this.impact.avg.avg),
      satisfaction: this.satisfaction.avg.avg,
    };
  }
}

const groupOf = (m: Map<string, Group>, key: string) => {
  let g = m.get(key);
  if (!g) m.set(key, (g = new Group()));
  return g;
};

export function analyseSurvey(def: SurveyDef, responses: SurveyResponse[]): SurveyAnalysis {
  const perQs = def.questions.filter((q) => q.perPortal);
  const overallQs = def.questions.filter((q) => !q.perPortal);
  const cost = def.hourlyCost;

  const org = new Group();
  const portals = new Map<string, Group>();
  const depts = new Map<string, Group>();
  const funcs = new Map<string, Group>();
  const cells = new Map<string, Group>();
  const dims = new Map<Dimension, Acc>();
  const portalRatings = new Map<string, Map<string, Acc>>();
  const portalDims = new Map<string, Map<Dimension, Acc>>();
  const portalReduced = new Map<string, Map<string, number>>();
  const portalRemarks = new Map<string, number>();
  const portalDepts = new Map<string, Map<string, number>>();
  const spread: Record<string, number[]> = {};
  const overall = new Map<string, Acc>();
  const remarks: Remark[] = [];

  for (const r of responses) {
    const who = r.id;
    const dept = r.respondent.department || "Not given";
    const fn = r.respondent.function || "Not given";
    org.people.add(who);
    groupOf(depts, dept).people.add(who);
    groupOf(funcs, fn).people.add(who);

    const note = (q: SurveyQuestion, portal: string | null, v: unknown) => {
      if (q.type === "text" && typeof v === "string" && v.trim()) {
        remarks.push({
          portal,
          questionId: q.id,
          question: questionText(q, portal ?? undefined),
          dimension: q.dimension,
          department: dept,
          function: fn,
          level: r.respondent.level,
          text: v.trim(),
        });
        if (portal) portalRemarks.set(portal, (portalRemarks.get(portal) ?? 0) + 1);
      }
    };

    for (const portal of r.portals) {
      if (!def.portals.includes(portal)) continue;
      const answers = r.perPortal[portal] ?? {};
      const groups = [org, groupOf(portals, portal), groupOf(depts, dept), groupOf(funcs, fn), groupOf(cells, `${dept}\u0000${portal}`)];
      groups[1].people.add(who);
      groups[4].people.add(who);
      const pd = portalDepts.get(portal) ?? new Map<string, number>();
      pd.set(dept, (pd.get(dept) ?? 0) + 1);
      portalDepts.set(portal, pd);

      for (const q of perQs) {
        const v = answers[q.id];
        if (v === undefined) continue;
        if (q.type === "rating" && typeof v === "number") {
          const ratings = portalRatings.get(portal) ?? new Map<string, Acc>();
          portalRatings.set(portal, ratings);
          (ratings.get(q.id) ?? ratings.set(q.id, new Acc()).get(q.id)!).add(v);
          const pdims = portalDims.get(portal) ?? new Map<Dimension, Acc>();
          portalDims.set(portal, pdims);
          (pdims.get(q.dimension) ?? pdims.set(q.dimension, new Acc()).get(q.dimension)!).add(v);
          (dims.get(q.dimension) ?? dims.set(q.dimension, new Acc()).get(q.dimension)!).add(v);
          if (IMPACT_DIMENSIONS.includes(q.dimension)) for (const g of groups) g.impact.add(v);
          if (q.dimension === "satisfaction") {
            for (const g of groups) g.satisfaction.add(v);
            (spread[portal] ??= [0, 0, 0, 0, 0])[v - 1] += 1;
          }
        } else if (q.type === "hours" && typeof v === "number") {
          for (const g of groups) g.hours += v;
        } else if (q.type === "choice" && Array.isArray(v)) {
          const m = portalReduced.get(portal) ?? new Map<string, number>();
          portalReduced.set(portal, m);
          for (const o of v) m.set(o, (m.get(o) ?? 0) + 1);
        }
        note(q, portal, v);
      }
    }

    for (const q of overallQs) {
      const v = r.overall[q.id];
      if (v === undefined) continue;
      if (q.type === "rating" && typeof v === "number") {
        (overall.get(q.id) ?? overall.set(q.id, new Acc()).get(q.id)!).add(v);
        (dims.get(q.dimension) ?? dims.set(q.dimension, new Acc()).get(q.dimension)!).add(v);
      } else if (q.type === "hours" && typeof v === "number") {
        org.hours += v;
        groupOf(depts, dept).hours += v;
        groupOf(funcs, fn).hours += v;
      }
      note(q, null, v);
    }
  }

  const portalStats: PortalStat[] = def.portals.map((p) => {
    const g = portals.get(p) ?? new Group();
    const base = g.stat(p, cost);
    const reduced = [...(portalReduced.get(p) ?? new Map<string, number>())]
      .map(([option, count]) => ({ option, count, share: base.respondents ? round(count / base.respondents, 2) : 0 }))
      .sort((a, b) => b.count - a.count);
    return {
      ...base,
      ratings: Object.fromEntries([...(portalRatings.get(p) ?? new Map<string, Acc>())].map(([id, a]) => [id, a.avg])),
      dimensions: Object.fromEntries([...(portalDims.get(p) ?? new Map<Dimension, Acc>())].map(([d, a]) => [d, a.avg])),
      avgHours: base.respondents ? round(g.hours / base.respondents) : null,
      reduced,
      remarks: portalRemarks.get(p) ?? 0,
      departments: [...(portalDepts.get(p) ?? new Map<string, number>())].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    };
  });
  portalStats.sort((a, b) => b.hoursPerWeek - a.hoursPerWeek || b.respondents - a.respondents);

  const sortGroups = (m: Map<string, Group>) =>
    [...m].map(([name, g]) => g.stat(name, cost)).sort((a, b) => b.hoursPerWeek - a.hoursPerWeek || b.respondents - a.respondents);
  const departmentStats = sortGroups(depts);
  const total = org.stat("Organisation", cost);
  const gridDepts = departmentStats.map((d) => d.name);
  const gridPortals = portalStats.filter((p) => p.respondents > 0).map((p) => p.name);
  const gridCells: SurveyAnalysis["grid"]["cells"] = {};
  for (const d of gridDepts) {
    gridCells[d] = {};
    for (const p of gridPortals) {
      const g = cells.get(`${d}\u0000${p}`);
      gridCells[d][p] = { impact: g ? toIndex(g.impact.avg.avg) : null, n: g?.people.size ?? 0 };
    }
  }

  return {
    responses: responses.length,
    departments: departmentStats.filter((d) => d.name !== "Not given").length,
    portalsUsed: gridPortals.length,
    hoursPerWeek: total.hoursPerWeek,
    hoursPerMonth: total.hoursPerMonth,
    costPerMonth: total.costPerMonth,
    costPerYear: Math.round(total.hoursPerWeek * 52 * cost),
    impact: total.impact,
    satisfaction: total.satisfaction,
    overallRatings: overallQs.filter((q) => q.type === "rating").map((q) => ({ question: questionText(q), avg: overall.get(q.id)?.avg ?? { avg: null, n: 0 } })),
    dimensions: DIMENSIONS.filter((d) => dims.has(d.key)).map((d) => ({ key: d.key, label: d.label, avg: dims.get(d.key)!.avg })),
    portals: portalStats,
    departmentStats,
    functionStats: sortGroups(funcs),
    grid: { departments: gridDepts, portals: gridPortals, cells: gridCells },
    remarks,
    satisfactionSpread: spread,
  };
}

/** The question a remark answered, from its id (for the Excel export). */
export function questionLabel(def: SurveyDef, id: string): string {
  const q = def.questions.find((x) => x.id === id);
  return q ? questionText(q) : id;
}

/** Hours saved a week by one response, across the portals they answered for. */
export function responseHours(def: SurveyDef, r: SurveyResponse): number {
  const hoursQ = def.questions.filter((q) => q.perPortal && q.type === "hours");
  let t = 0;
  for (const p of r.portals) for (const q of hoursQ) {
    const v = r.perPortal[p]?.[q.id];
    if (typeof v === "number") t += v;
  }
  return t;
}

/** A survey's headline numbers, for the survey list and its export. */
export interface SurveySummary {
  responses: number;
  departments: number;
  hoursPerMonth: number;
  costPerMonth: number;
  costPerYear: number;
  impact: number | null;
  satisfaction: number | null;
  owners: number;
  ownersAnswered: number;
  /** Every portal, in the survey's order (no answers: zeros and nulls). */
  portals: (GroupStat & { owners: number })[];
}

export function summarizeSurvey(def: SurveyDef, responses: SurveyResponse[], ownersAnswered: number): SurveySummary {
  const a = analyseSurvey(def, responses);
  const by = new Map(a.portals.map((p) => [p.name, p]));
  const owners = new Set(Object.values(def.owners ?? {}).flatMap((l) => l.map((o) => o.email)));
  return {
    responses: a.responses,
    departments: a.departments,
    hoursPerMonth: a.hoursPerMonth,
    costPerMonth: a.costPerMonth,
    costPerYear: a.costPerYear,
    impact: a.impact,
    satisfaction: a.satisfaction,
    owners: owners.size,
    ownersAnswered,
    portals: def.portals.map((name) => {
      const p = by.get(name);
      const base = p
        ? { name, respondents: p.respondents, hoursPerWeek: p.hoursPerWeek, hoursPerMonth: p.hoursPerMonth, costPerMonth: p.costPerMonth, impact: p.impact, satisfaction: p.satisfaction }
        : { name, respondents: 0, hoursPerWeek: 0, hoursPerMonth: 0, costPerMonth: 0, impact: null, satisfaction: null };
      return { ...base, owners: (def.owners?.[name] ?? []).length };
    }),
  };
}
