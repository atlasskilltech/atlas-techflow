/**
 * The AI part of the survey report: what the written remarks say, read together
 * with the numbers. This file builds the prompt and checks the answer (pure,
 * client-safe); lib/survey/ai.ts sends it. Names and e-mails never leave the
 * server: the AI sees department, function, role level, portal and the text.
 */
import type { SurveyDef } from "./def";
import type { SurveyAnalysis } from "./analysis";

export type Level = "high" | "medium" | "low";

export interface AiSurveyInsights {
  /** 4–6 sentences for leadership. */
  summary: string;
  /** The parameters that are reducing cost, with evidence. */
  costDrivers: { parameter: string; detail: string; portals: string[] }[];
  /** Where work got faster / better. */
  efficiencyGains: { area: string; detail: string; portals: string[] }[];
  portals: { portal: string; sentiment: "positive" | "mixed" | "negative"; strengths: string[]; issues: string[]; quote: string }[];
  departments: { department: string; insight: string }[];
  painPoints: { issue: string; portals: string[]; mentions: number; severity: Level }[];
  recommendations: { action: string; portal: string; impact: string; priority: Level }[];
  /** Processes people asked to move into a portal next. */
  nextToDigitise: string[];
  /** Remarks the AI read (the rest were cut to fit). */
  remarksRead: number;
}

/** At most this many characters of remarks go to the AI. */
export const MAX_REMARK_CHARS = 60_000;

export function insightsPrompt(def: SurveyDef, a: SurveyAnalysis): { system: string; user: string; remarksRead: number } {
  const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
  const numbers = {
    responses: a.responses,
    departmentsCovered: a.departments,
    hourlyCostRupees: def.hourlyCost,
    manHoursSavedPerMonth: a.hoursPerMonth,
    estimatedSavingPerMonth: money(a.costPerMonth),
    estimatedSavingPerYear: money(a.costPerYear),
    impactIndex0to100: a.impact,
    satisfaction1to5: a.satisfaction,
    ratingsByDimension1to5: Object.fromEntries(a.dimensions.map((d) => [d.label, d.avg.avg])),
    portals: a.portals
      .filter((p) => p.respondents)
      .map((p) => ({
        portal: p.name,
        respondents: p.respondents,
        hoursSavedPerMonth: p.hoursPerMonth,
        savingPerMonth: money(p.costPerMonth),
        impact: p.impact,
        satisfaction: p.satisfaction,
        reduced: p.reduced.slice(0, 5).map((r) => `${r.option} (${r.count})`),
        topDepartments: p.departments.slice(0, 4).map((d) => d.name),
      })),
    departments: a.departmentStats.map((d) => ({ department: d.name, respondents: d.respondents, hoursSavedPerMonth: d.hoursPerMonth, impact: d.impact })),
  };
  let used = 0;
  let read = 0;
  const lines: string[] = [];
  for (const r of a.remarks) {
    const line = `- [${r.portal ?? "Overall"} | ${r.department} | ${r.function}${r.level ? ` | ${r.level}` : ""}] (${r.question}) ${r.text.replace(/\s+/g, " ").slice(0, 600)}`;
    if (used + line.length > MAX_REMARK_CHARS) break;
    lines.push(line);
    used += line.length;
    read += 1;
  }
  const system = [
    "You analyse a stakeholder survey of a university's internal software portals for its leadership and Tech Team.",
    "Main objective: show which parameters are REDUCING COST for departments and IMPROVING EFFICIENCY (man-hours saved), and give an overall picture by organisation, department and function.",
    "Use only the numbers and remarks given. Do not invent figures; quote numbers from the data when you use them. Keep each item short and specific.",
    "Answer with ONE JSON object with exactly these keys:",
    '{"summary": string (4-6 sentences),',
    ' "costDrivers": [{"parameter": string, "detail": string, "portals": string[]}] (3-6 items, e.g. "Paperwork & printing removed"),',
    ' "efficiencyGains": [{"area": string, "detail": string, "portals": string[]}] (3-6),',
    ' "portals": [{"portal": string, "sentiment": "positive"|"mixed"|"negative", "strengths": string[], "issues": string[], "quote": string (a short quote from a remark, or "")}] (every portal that has answers),',
    ' "departments": [{"department": string, "insight": string}] (main departments),',
    ' "painPoints": [{"issue": string, "portals": string[], "mentions": number, "severity": "high"|"medium"|"low"}],',
    ' "recommendations": [{"action": string, "portal": string, "impact": string, "priority": "high"|"medium"|"low"}] (4-8, most cost/time-saving first),',
    ' "nextToDigitise": string[] (processes people want moved into a portal)}',
  ].join("\n");
  const user = `Survey: ${def.title}\n\nNumbers (from the ratings and hours):\n${JSON.stringify(numbers, null, 1)}\n\nWritten remarks (${read} of ${a.remarks.length}):\n${lines.join("\n") || "(none)"}`;
  return { system, user, remarksRead: read };
}

const str = (v: unknown, n = 400) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const strs = (v: unknown, max = 8, n = 200) => (Array.isArray(v) ? v.map((x) => str(x, n)).filter(Boolean).slice(0, max) : []);
const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, max) : []) as Record<string, unknown>[];
const level = (v: unknown): Level => (v === "high" || v === "low" ? v : "medium");

/** The AI's answer made safe to store and show (missing parts become empty). */
export function normalizeInsights(raw: unknown, remarksRead: number): AiSurveyInsights {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    summary: str(o.summary, 2000),
    costDrivers: arr(o.costDrivers, 10).map((x) => ({ parameter: str(x.parameter, 120), detail: str(x.detail), portals: strs(x.portals) })).filter((x) => x.parameter),
    efficiencyGains: arr(o.efficiencyGains, 10).map((x) => ({ area: str(x.area, 120), detail: str(x.detail), portals: strs(x.portals) })).filter((x) => x.area),
    portals: arr(o.portals, 40)
      .map((x) => ({
        portal: str(x.portal, 80),
        sentiment: (x.sentiment === "positive" || x.sentiment === "negative" ? x.sentiment : "mixed") as "positive" | "mixed" | "negative",
        strengths: strs(x.strengths, 6),
        issues: strs(x.issues, 6),
        quote: str(x.quote, 300),
      }))
      .filter((x) => x.portal),
    departments: arr(o.departments, 40).map((x) => ({ department: str(x.department, 120), insight: str(x.insight) })).filter((x) => x.department && x.insight),
    painPoints: arr(o.painPoints, 15)
      .map((x) => ({ issue: str(x.issue, 200), portals: strs(x.portals), mentions: Math.max(0, Math.round(Number(x.mentions) || 0)), severity: level(x.severity) }))
      .filter((x) => x.issue),
    recommendations: arr(o.recommendations, 12)
      .map((x) => ({ action: str(x.action, 240), portal: str(x.portal, 80), impact: str(x.impact, 240), priority: level(x.priority) }))
      .filter((x) => x.action),
    nextToDigitise: strs(o.nextToDigitise, 12),
    remarksRead,
  };
}
