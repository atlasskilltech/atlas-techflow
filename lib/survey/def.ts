/**
 * Stakeholder surveys of the ATLAS portals / platforms. Client-safe, pure.
 *
 * A survey is built from SECTIONS that are put together for each respondent:
 *   1. About you        — department, function, role level, how often they use the portals
 *   2. Portals you use  — they tick the portals they use. A PORTAL OWNER (set in
 *      Build, checked against HRMS) skips this: they rate their own portals only.
 *   3. One section per ticked portal — the "per portal" questions, {portal} filled in
 *   4. Overall          — questions about the portals as a whole
 *
 * Questions carry a DIMENSION (efficiency, time saved, cost, …) so the
 * analysis can roll them up into the cost / efficiency parameters.
 */

export type QuestionType = "rating" | "hours" | "choice" | "text";

export type Dimension = "satisfaction" | "efficiency" | "time" | "cost" | "insights" | "usability" | "support" | "quality" | "improvement";

export const DIMENSIONS: { key: Dimension; label: string }[] = [
  { key: "satisfaction", label: "Satisfaction" },
  { key: "efficiency", label: "Efficiency" },
  { key: "time", label: "Time saved" },
  { key: "cost", label: "Cost reduction" },
  { key: "insights", label: "Insights & decisions" },
  { key: "usability", label: "Ease of use" },
  { key: "support", label: "Tech support" },
  { key: "quality", label: "Data quality" },
  { key: "improvement", label: "Improvements" },
];

export const QUESTION_TYPES: { type: QuestionType; label: string; help: string }[] = [
  { type: "rating", label: "Rating (1–5)", help: "A score from 1 (very poor) to 5 (excellent)." },
  { type: "hours", label: "Hours saved per week", help: "A number of hours; feeds the man-hours and cost saving figures." },
  { type: "choice", label: "Tick boxes", help: "Pick any of the options listed." },
  { type: "text", label: "Written remark", help: "Free text, read and summarised by AI in the analysis." },
];

export interface SurveyQuestion {
  id: string;
  /** "{portal}" is replaced by the portal's name in a per-portal question. */
  text: string;
  type: QuestionType;
  dimension: Dimension;
  /** true = asked once for every portal the respondent uses; false = asked once, in the Overall section. */
  perPortal: boolean;
  required?: boolean;
  help?: string;
  /** type "choice": the options. */
  options?: string[];
}

export type SurveyStatus = "draft" | "open" | "closed";

/** Someone responsible for a portal. Name, department and designation come from HRMS. */
export interface PortalOwner {
  email: string;
  name: string;
  department: string;
  designation: string;
}

export interface SurveyDef {
  id: string;
  workspace: string;
  title: string;
  intro: string;
  status: SurveyStatus;
  /** The portals / platforms the survey covers. */
  portals: string[];
  /** Portal → its owner(s). An owner rates their own portal(s) only. */
  owners: Record<string, PortalOwner[]>;
  questions: SurveyQuestion[];
  /** Respondent's name and e-mail are not asked for (department and function still are). */
  anonymous: boolean;
  /** Cost of one man-hour (₹), to turn hours saved into money. */
  hourlyCost: number;
  /** Department choices when HRMS can't be read. */
  departments: string[];
  /** Function / area choices (About you). */
  functions: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Who answered (About you). Name / e-mail are empty for an anonymous survey. */
export interface Respondent {
  name: string;
  email: string;
  department: string;
  function: string;
  level: string;
  usage: string;
}

/** One answer value: a rating 1–5, hours, ticked options, or text. */
export type AnswerValue = number | string | string[];

export interface SurveyResponse {
  id: string;
  surveyId: string;
  submittedAt: string;
  respondent: Respondent;
  portals: string[];
  /** Per-portal answers: portal → question id → value. */
  perPortal: Record<string, Record<string, AnswerValue>>;
  /** Overall answers: question id → value. */
  overall: Record<string, AnswerValue>;
}

export const LEVELS = ["Leadership (Dean / Director / HoD)", "Manager / Lead", "Executive / Officer", "Associate / Assistant", "Faculty", "Other"];
export const USAGE = ["Every day", "A few times a week", "A few times a month", "Rarely"];

/** The portals asked for, in the order the organisation lists them. */
export const DEFAULT_PORTALS = [
  "ATLAS CRM",
  "ATLAS Dashboard",
  "ATLAS Career Service",
  "ATLAS International",
  "ATLAS HRMS",
  "ATLAS Admissions",
  "Procurement",
  "Research Portal",
  "ATLAS Fordge",
];

export const DEFAULT_FUNCTIONS = [
  "Admissions & Outreach",
  "Academics",
  "Student Services",
  "Career Services",
  "International Relations",
  "Human Resources",
  "Finance & Accounts",
  "Procurement & Purchase",
  "Research",
  "Marketing",
  "Administration",
  "Leadership",
  "Other",
];

export const REDUCED_OPTIONS = [
  "Paperwork & printing",
  "Manual data entry",
  "E-mail / phone follow-ups",
  "Waiting for approvals",
  "Preparing reports",
  "Errors & rework",
  "Physical visits / courier",
  "Excel trackers",
];

/**
 * The 12 suggested questions: 10 asked for each portal, 2 about the portals overall.
 * Ratings + hours give the numbers; remarks are summarised by AI.
 */
export const SUGGESTED_QUESTIONS: SurveyQuestion[] = [
  { id: "q_satisfaction", perPortal: true, type: "rating", dimension: "satisfaction", required: true, text: "Overall, how satisfied are you with {portal}?" },
  { id: "q_efficiency", perPortal: true, type: "rating", dimension: "efficiency", required: true, text: "How much has {portal} improved the speed and efficiency of your work?", help: "1 = no improvement, 5 = work is much faster." },
  { id: "q_hours", perPortal: true, type: "hours", dimension: "time", required: true, text: "About how many hours a WEEK does {portal} save you, compared with doing the same work manually / before the portal?", help: "Your own time only. 0 if it saves none." },
  { id: "q_reduced", perPortal: true, type: "choice", dimension: "cost", text: "What has {portal} reduced or removed for you?", options: REDUCED_OPTIONS },
  { id: "q_cost", perPortal: true, type: "rating", dimension: "cost", required: true, text: "How much has {portal} reduced costs for your department (paper, printing, courier, overtime, vendors, rework)?", help: "1 = no reduction, 5 = a large reduction." },
  { id: "q_insights", perPortal: true, type: "rating", dimension: "insights", text: "How well does {portal} give you the data and reports you need to make decisions?" },
  { id: "q_ease", perPortal: true, type: "rating", dimension: "usability", text: "How easy is {portal} to use for you and your team?" },
  { id: "q_support", perPortal: true, type: "rating", dimension: "support", text: "How quickly and well are your issues and requests on {portal} resolved by the Tech Team?" },
  { id: "q_example", perPortal: true, type: "text", dimension: "time", text: "Give one example of where {portal} saved your team time or money.", help: "e.g. “Offer letters now take 10 minutes instead of a day.”" },
  { id: "q_gaps", perPortal: true, type: "text", dimension: "improvement", text: "What still slows you down in {portal}, or is still done outside it (Excel, paper, e-mail)? What one change would save the most time?" },
  { id: "q_org", perPortal: false, type: "rating", dimension: "efficiency", required: true, text: "Overall, how much have the ATLAS portals improved the way your department works?" },
  { id: "q_overall", perPortal: false, type: "text", dimension: "improvement", text: "Which processes in your department should move to a portal next, and any other comments for the Tech Team?" },
];

export const DEFAULT_HOURLY_COST = 400;

/** A new survey with the suggested portals and questions. */
export function newSurvey(p: { id: string; workspace: string; createdBy: string; departments?: string[]; now?: Date }): SurveyDef {
  const at = (p.now ?? new Date()).toISOString();
  return {
    id: p.id,
    workspace: p.workspace,
    title: `ATLAS Portals Stakeholder Survey ${new Date(at).getFullYear()}`,
    intro:
      "Help us measure how the ATLAS portals have improved your work: the time they save, the costs they cut and the insights they give. It takes about 5 minutes per portal. Your answers shape what the Tech Team builds next.",
    status: "draft",
    portals: [...DEFAULT_PORTALS],
    owners: {},
    questions: SUGGESTED_QUESTIONS.map((q) => ({ ...q, options: q.options ? [...q.options] : undefined })),
    anonymous: false,
    hourlyCost: DEFAULT_HOURLY_COST,
    departments: p.departments ?? [],
    functions: [...DEFAULT_FUNCTIONS],
    createdBy: p.createdBy,
    createdAt: at,
    updatedAt: at,
  };
}

/** A question's text for a portal. */
export function questionText(q: SurveyQuestion, portal?: string): string {
  return q.text.replace(/\{portal\}/g, portal || "the portals");
}

/** The sections a respondent sees, given the portals they ticked. */
export function sectionsFor(def: SurveyDef, portals: string[]): { key: string; title: string; portal?: string; questions: SurveyQuestion[] }[] {
  const per = def.questions.filter((q) => q.perPortal);
  const overall = def.questions.filter((q) => !q.perPortal);
  const picked = def.portals.filter((p) => portals.includes(p));
  return [
    ...(per.length ? picked.map((p) => ({ key: `portal:${p}`, title: p, portal: p, questions: per })) : []),
    ...(overall.length ? [{ key: "overall", title: "Overall", questions: overall }] : []),
  ];
}

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const list = (v: unknown, n = 60, max = 80) =>
  Array.isArray(v) ? [...new Set(v.map((x) => clip(x, n)).filter(Boolean))].slice(0, max) : [];

/** Make a stored / submitted definition safe (types, lengths, ids). */
export function cleanDef(raw: Partial<SurveyDef>, base: SurveyDef): SurveyDef {
  const seen = new Set<string>();
  const questions: SurveyQuestion[] = [];
  for (const q of Array.isArray(raw.questions) ? raw.questions : base.questions) {
    const type = (QUESTION_TYPES.some((t) => t.type === q?.type) ? q.type : "rating") as QuestionType;
    const dimension = (DIMENSIONS.some((d) => d.key === q?.dimension) ? q.dimension : "satisfaction") as Dimension;
    let id = clip(q?.id, 40).replace(/[^a-z0-9_]/gi, "_") || `q_${questions.length + 1}`;
    while (seen.has(id)) id = `${id}_2`;
    seen.add(id);
    const text = clip(q?.text, 300);
    if (!text) continue;
    questions.push({
      id,
      text,
      type,
      dimension,
      perPortal: !!q?.perPortal,
      required: !!q?.required,
      help: clip(q?.help, 200) || undefined,
      options: type === "choice" ? list(q?.options, 80, 20) : undefined,
    });
  }
  const portals = raw.portals ? list(raw.portals, 80, 40) : base.portals;
  const status: SurveyStatus = raw.status === "open" || raw.status === "closed" || raw.status === "draft" ? raw.status : base.status;
  const cost = Number(raw.hourlyCost ?? base.hourlyCost);
  return {
    ...base,
    title: clip(raw.title ?? base.title, 160) || base.title,
    intro: String(raw.intro ?? base.intro).trim().slice(0, 2000),
    status,
    portals,
    owners: cleanOwners(raw.owners ?? base.owners, portals),
    questions: questions.slice(0, 40),
    anonymous: raw.anonymous === undefined ? base.anonymous : !!raw.anonymous,
    hourlyCost: Number.isFinite(cost) && cost >= 0 ? Math.round(cost) : base.hourlyCost,
    departments: raw.departments ? list(raw.departments, 120, 200) : base.departments,
    functions: raw.functions ? list(raw.functions, 80, 40) : base.functions,
  };
}

export const MAX_OWNERS = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Owners of the survey's portals only, valid and distinct e-mails, at most MAX_OWNERS each. */
export function cleanOwners(raw: unknown, portals: string[]): Record<string, PortalOwner[]> {
  const out: Record<string, PortalOwner[]> = {};
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  for (const p of portals) {
    const list = Array.isArray(src[p]) ? (src[p] as Partial<PortalOwner>[]) : [];
    const seen = new Set<string>();
    const owners: PortalOwner[] = [];
    for (const o of list) {
      const email = clip(o?.email, 200).toLowerCase();
      if (!EMAIL_RE.test(email) || seen.has(email)) continue;
      seen.add(email);
      owners.push({ email, name: clip(o?.name, 120), department: clip(o?.department, 120), designation: clip(o?.designation, 120) });
    }
    if (owners.length) out[p] = owners.slice(0, MAX_OWNERS);
  }
  return out;
}

/** The portals this e-mail owns, in the survey's order. */
export function ownedPortals(def: Pick<SurveyDef, "portals" | "owners">, email: string): string[] {
  const e = String(email ?? "").trim().toLowerCase();
  if (!e) return [];
  return def.portals.filter((p) => (def.owners?.[p] ?? []).some((o) => o.email === e));
}

/** Every owner once, with the portals they own (for the e-mail to owners). */
export function ownerList(def: Pick<SurveyDef, "portals" | "owners">): (PortalOwner & { portals: string[] })[] {
  const by = new Map<string, PortalOwner & { portals: string[] }>();
  for (const p of def.portals) {
    for (const o of def.owners?.[p] ?? []) {
      const cur = by.get(o.email);
      if (cur) cur.portals.push(p);
      else by.set(o.email, { ...o, portals: [p] });
    }
  }
  return [...by.values()];
}

/** A role level (About you) from an HRMS designation, or "" when it isn't clear. */
export function levelFromDesignation(designation: string): string {
  const d = ` ${String(designation ?? "").toLowerCase()} `;
  if (/\b(dean|director|head|hod|vice|chancellor|registrar|president|chief|cxo|ceo|coo|cfo|principal)\b/.test(d)) return LEVELS[0];
  if (/\b(manager|lead|incharge|in-charge|coordinator)\b/.test(d)) return LEVELS[1];
  if (/\b(assistant|associate|intern|trainee)\b/.test(d) && !/professor/.test(d)) return LEVELS[3];
  if (/\b(executive|officer|analyst|engineer|developer|specialist|consultant)\b/.test(d)) return LEVELS[2];
  if (/\b(professor|faculty|lecturer)\b/.test(d)) return LEVELS[4];
  return "";
}

/** The function (About you) that matches a department's name, or "". */
export function functionForDepartment(functions: string[], department: string): string {
  const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !["services", "department", "office"].includes(w));
  const dept = department.trim().toLowerCase();
  if (!dept) return "";
  const exact = functions.find((f) => f.toLowerCase() === dept);
  if (exact) return exact;
  const dw = new Set(words(department));
  return functions.find((f) => words(f).some((w) => dw.has(w))) ?? "";
}

/** A readable problem that stops the survey from opening, or null. */
export function surveyProblem(def: SurveyDef): string | null {
  if (!def.title.trim()) return "Give the survey a title.";
  if (!def.portals.length) return "Add at least one portal / platform.";
  if (!def.questions.length) return "Add at least one question.";
  const bad = def.questions.find((q) => q.type === "choice" && !(q.options ?? []).length);
  if (bad) return `“${bad.text.slice(0, 60)}” needs at least one option.`;
  return null;
}

export const MAX_HOURS = 60;

function cleanAnswer(q: SurveyQuestion, v: unknown): AnswerValue | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  switch (q.type) {
    case "rating": {
      const n = Number(v);
      return Number.isInteger(n) && n >= 1 && n <= 5 ? n : undefined;
    }
    case "hours": {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.min(MAX_HOURS, Math.round(n * 10) / 10) : undefined;
    }
    case "choice": {
      const allowed = new Set(q.options ?? []);
      const picked = (Array.isArray(v) ? v : [v]).map((x) => String(x)).filter((x) => allowed.has(x));
      return picked.length ? [...new Set(picked)] : undefined;
    }
    case "text": {
      const s = String(v).trim().slice(0, 2000);
      return s || undefined;
    }
  }
}

/**
 * A submitted response checked against the survey: known portals and questions
 * only, values of the right type, required answers present. Returns the clean
 * response, or the first problem to show the respondent.
 */
export function cleanResponse(
  def: SurveyDef,
  raw: { respondent?: Partial<Respondent>; portals?: unknown; perPortal?: unknown; overall?: unknown },
  /** Who is answering (the invitation's e-mail, else the one typed), even in an anonymous survey: owners rate their own portals only. */
  identity = "",
): { response: Omit<SurveyResponse, "id" | "surveyId" | "submittedAt"> } | { error: string } {
  const r = raw.respondent ?? {};
  const respondent: Respondent = {
    name: def.anonymous ? "" : clip(r.name, 120),
    email: def.anonymous ? "" : clip(r.email, 200).toLowerCase(),
    department: clip(r.department, 120),
    function: clip(r.function, 80),
    level: clip(r.level, 80),
    usage: clip(r.usage, 60),
  };
  if (!respondent.department) return { error: "Choose your department." };
  if (respondent.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(respondent.email)) return { error: "Check your e-mail address." };
  const owned = ownedPortals(def, identity || clip(r.email, 200));
  const portals = owned.length ? owned : def.portals.filter((p) => Array.isArray(raw.portals) && raw.portals.includes(p));
  const per = def.questions.filter((q) => q.perPortal);
  if (per.length && !portals.length) return { error: "Tick at least one portal you use." };

  const perIn = (raw.perPortal ?? {}) as Record<string, Record<string, unknown>>;
  const perPortal: SurveyResponse["perPortal"] = {};
  for (const p of portals) {
    const out: Record<string, AnswerValue> = {};
    for (const q of per) {
      const v = cleanAnswer(q, perIn?.[p]?.[q.id]);
      if (v === undefined && q.required) return { error: `${p}: please answer “${questionText(q, p).slice(0, 80)}”.` };
      if (v !== undefined) out[q.id] = v;
    }
    perPortal[p] = out;
  }
  const overallIn = (raw.overall ?? {}) as Record<string, unknown>;
  const overall: SurveyResponse["overall"] = {};
  for (const q of def.questions.filter((x) => !x.perPortal)) {
    const v = cleanAnswer(q, overallIn?.[q.id]);
    if (v === undefined && q.required) return { error: `Please answer “${questionText(q).slice(0, 80)}”.` };
    if (v !== undefined) overall[q.id] = v;
  }
  return { response: { respondent, portals, perPortal, overall } };
}

/** A short, unused question id from its text. */
export function newQuestionId(text: string, taken: string[]): string {
  const base = `q_${text.toLowerCase().replace(/\{portal\}/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "question"}`;
  let id = base;
  let n = 2;
  while (taken.includes(id)) id = `${base}_${n++}`;
  return id;
}
