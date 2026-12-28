/**
 * AI-first Productivity Matrix: the facts TARA reads, the rule-based next step shown
 * when there is no AI answer, the prompt, and the check of what comes back.
 * Pure, client-safe; lib/kpi/insights-store.ts runs the AI and keeps the result.
 *
 * Rules that keep it fair:
 *  - the engine computes every number; the AI only explains them, and a sentence with a
 *    figure that is not in the facts is dropped (lib/agent/number-check.ts);
 *  - people are sent as M1, M2 … — names never leave the server;
 *  - a score resting on little data is flagged, not judged.
 */
import type { CellResult, MemberScore, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { extractFigures, sourceNumbers } from "@/lib/agent/number-check";
import { formatActual, formatTarget } from "@/components/kpi/format";
import { ownedBy } from "./calc";
import { scoreAllMembers, teamScore, type Period } from "./engine";
import { infraGap } from "./infra";
import { toDate } from "@/lib/utils";

/** Below this share of the applicable weight having data, a score is "thin". */
export const THIN_DATA = 0.5;
const BUGS_RESOLVED = "in_bugs_resolved";

/** Share of the KPI weight that applies to this person and has data (0-1); null when no KPI applies. */
export function dataConfidence(cells: CellResult[]): number | null {
  let all = 0;
  let has = 0;
  for (const c of cells) {
    all += c.weight;
    if (c.attainment !== null) has += c.weight;
  }
  return all > 0 ? has / all : null;
}

/** Points (0-100) the score would gain if this KPI met its target. */
export function gainOf(cell: CellResult, cells: CellResult[]): number {
  if (cell.attainment === null) return 0;
  const denom = cells.reduce((s, c) => s + (c.attainment === null ? 0 : c.weight), 0);
  return denom ? (cell.weight * (1 - cell.attainment) * 100) / denom : 0;
}

export type StepKind = "improve" | "review-target" | "thin" | "no-data" | "on-track";

export interface NextStep {
  kind: StepKind;
  text: string;
  kpiId: string | null;
}

/** Bugs assigned to the person and not resolved; null for a team type with no bug log. */
export function openBugs(config: WorkspaceConfig, state: Pick<WorkspaceState, "records">, name: string): number | null {
  if (!config.kpis.some((k) => k.id === BUGS_RESOLVED)) return null;
  return (state.records.bugs ?? []).filter((b) => ownedBy(b, "assignedTo", name) && !toDate(b.resolvedAt)).length;
}

/** The one thing that would help this person's score most, from the numbers alone. */
export function nextStep(config: WorkspaceConfig, state: Pick<WorkspaceState, "records">, row: MemberScore): NextStep {
  const conf = dataConfidence(row.cells);
  if (row.score === null || conf === null) return { kind: "no-data", kpiId: null, text: "No KPI data in this period yet." };
  if (conf < THIN_DATA) {
    return { kind: "thin", kpiId: null, text: `Score rests on ${Math.round(conf * 100)}% of the KPI weight. Check the role's KPIs and that work is logged before acting on it.` };
  }
  const top = [...row.cells].map((c) => ({ c, gain: gainOf(c, row.cells) })).sort((a, b) => b.gain - a.gain)[0];
  if (!top || top.gain < 0.5) return { kind: "on-track", kpiId: null, text: "Every KPI with data is on target." };
  const kpi = config.kpis.find((k) => k.id === top.c.kpiId);
  if (!kpi) return { kind: "on-track", kpiId: null, text: "Every KPI with data is on target." };
  const now = `${kpi.shortName}: ${formatActual(kpi.unit, top.c.actual)} of ${formatTarget(kpi.unit, top.c.target)}`;
  if (kpi.id === BUGS_RESOLVED && openBugs(config, state, row.member.name) === 0) {
    return { kind: "review-target", kpiId: kpi.id, text: `${now}, but no open bugs are assigned. Review the target rather than the person.` };
  }
  return { kind: "improve", kpiId: kpi.id, text: `${now}. Meeting it adds ${Math.round(top.gain)} points.` };
}

/* ------------------------------ Facts for the AI ------------------------------ */

const pct = (v: number | null) => (v === null ? null : Math.round(v * 100));

function kpiFacts(config: WorkspaceConfig, state: WorkspaceState, period: Period, cells: CellResult[], name: string | null) {
  const label = (id: string) => config.kpis.find((k) => k.id === id);
  return {
    kpis: cells
      .filter((c) => c.attainment !== null)
      .map((c) => {
        const k = label(c.kpiId)!;
        return {
          kpi: k.shortName,
          actual: formatActual(k.unit, c.actual),
          target: formatTarget(k.unit, c.target),
          attainmentPct: pct(c.attainment),
          pointsGainedIfMet: Math.round(gainOf(c, cells)),
        };
      }),
    noData: cells
      .filter((c) => c.status === "No data")
      .map((c) => ({ kpi: label(c.kpiId)!.shortName, why: infraGap(state, period, c.kpiId, name) ?? "No entries in the period" })),
  };
}

export interface MatrixFacts {
  period: { start: string; end: string };
  team: Record<string, unknown> | null;
  members: ({ id: string } & Record<string, unknown>)[];
}

export interface BuiltFacts {
  facts: MatrixFacts;
  /** "M1" → the roster member. */
  people: Map<string, { id: string; name: string }>;
}

/** The numbers of the whole matrix (or of one member only), with no names in them. */
export function buildFacts(
  config: WorkspaceConfig,
  state: WorkspaceState,
  period: Period,
  periodKey: { start: string; end: string },
  now: Date,
  onlyMemberId?: string,
): BuiltFacts {
  const rows = scoreAllMembers(config, state, period, now).filter((r) => !onlyMemberId || r.member.id === onlyMemberId);
  const people = new Map<string, { id: string; name: string }>();
  const members = rows.map((r, i) => {
    const id = `M${i + 1}`;
    people.set(id, { id: r.member.id, name: r.member.name });
    return {
      id,
      role: r.member.roleGroup,
      scorePct: pct(r.score),
      rating: r.rating,
      dataCoveragePct: pct(dataConfidence(r.cells)),
      openBugsAssigned: openBugs(config, state, r.member.name),
      ...kpiFacts(config, state, period, r.cells, r.member.name),
    };
  });
  let team: Record<string, unknown> | null = null;
  if (!onlyMemberId) {
    const t = teamScore(config, state, period, now);
    team = {
      scorePct: pct(t.score),
      rating: t.rating,
      members: rows.length,
      ratings: rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.rating ?? "No data"]: (m[r.rating ?? "No data"] ?? 0) + 1 }), {}),
      ...kpiFacts(config, state, period, t.cells, null),
    };
  }
  return { facts: { period: periodKey, team, members }, people };
}

/* ------------------------------ Prompt and answer ------------------------------ */

export interface TeamBrief {
  headline: string;
  strengths: string[];
  risks: string[];
  actions: string[];
}

export interface MemberBrief {
  summary: string;
  nextStep: string;
  actions: string[];
}

export interface MatrixBrief {
  team: TeamBrief | null;
  /** By roster member id. */
  members: Record<string, MemberBrief>;
}

export function briefPrompt(f: MatrixFacts): { system: string; user: string } {
  const system = [
    "You are TARA, the productivity coach of a university technology team. You read KPI numbers already computed by the scorecard and say what to do next.",
    "Rules:",
    "- Use only the facts given. Never compute, estimate or invent a figure; copy figures exactly as they appear.",
    "- Refer to people only by their id (M1, M2 …), and only in the team part. In a member's own entry, address them as \"you\" and never mention another member.",
    "- Be specific, fair and constructive: name the KPI, the gap and one concrete action. No praise padding, no comments on personality, no advice on pay, discipline or employment.",
    "- pointsGainedIfMet shows which KPI matters most to a score. Lead with the highest.",
    "- dataCoveragePct below 50 means the score rests on too little data. Do not judge that person: say the role's KPIs or the logging must be checked first.",
    "- A low 'Bugs resolved' while openBugsAssigned is 0 means there were no more bugs to fix. Suggest reviewing the target, not fixing more bugs.",
    "- 'noData' is a gap in tracking, not poor performance. Say what must be set up, using 'why'.",
    "- Short, plain sentences. No markdown.",
    "Answer with ONE JSON object:",
    ...(f.team
      ? ['{"team": {"headline": string (1-2 sentences), "strengths": string[] (1-3), "risks": string[] (1-4), "actions": string[] (2-4, most valuable first)},']
      : ["{"]),
    ' "members": [{"id": string, "summary": string (1-2 sentences), "nextStep": string (one action, under 20 words), "actions": string[] (1-3)}] (one entry for EVERY member given)}',
  ].join("\n");
  return { system, user: JSON.stringify(f) };
}

const str = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => str(x, 300)).filter(Boolean).slice(0, max) : []);

/** The AI's answer made safe: untraceable figures and other people's ids dropped, ids turned into names. */
export function normalizeBrief(raw: unknown, built: BuiltFacts): MatrixBrief {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const { facts, people } = built;
  // stricter than TARA's chat check: about people, only figures that are in the facts as they stand
  const traced = (text: string, source: unknown) => {
    const nums = new Set(sourceNumbers([JSON.stringify(source)]));
    return extractFigures(text).every((f) => nums.has(f.value));
  };
  const names = (text: string) => text.replace(/\bM\d+\b/g, (id) => people.get(id)?.name ?? "a team member");

  let team: TeamBrief | null = null;
  if (facts.team && o.team && typeof o.team === "object") {
    const t = o.team as Record<string, unknown>;
    const ok = (xs: string[]) => xs.filter((x) => traced(x, facts)).map(names);
    team = {
      headline: ok([str(t.headline, 500)].filter(Boolean))[0] ?? "",
      strengths: ok(list(t.strengths, 3)),
      risks: ok(list(t.risks, 4)),
      actions: ok(list(t.actions, 4)),
    };
    if (!team.headline && !team.risks.length && !team.actions.length) team = null;
  }

  const members: Record<string, MemberBrief> = {};
  for (const x of Array.isArray(o.members) ? o.members : []) {
    if (!x || typeof x !== "object") continue;
    const m = x as Record<string, unknown>;
    const id = String(m.id ?? "");
    const who = people.get(id);
    const own = facts.members.find((f) => f.id === id);
    if (!who || !own) continue;
    const ok = (text: string) => {
      const others = (text.match(/\bM\d+\b/g) ?? []).some((ref) => ref !== id);
      return text && !others && traced(text, own) ? text.replace(/\bM\d+\b/g, "you") : "";
    };
    const brief = { summary: ok(str(m.summary, 500)), nextStep: ok(str(m.nextStep, 220)), actions: list(m.actions, 3).map(ok).filter(Boolean) };
    if (brief.summary || brief.nextStep || brief.actions.length) members[who.id] = brief;
  }
  return { team, members };
}
