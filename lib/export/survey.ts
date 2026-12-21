/**
 * "Export report" on a survey: the report as an Excel file. Summary (the cost
 * and efficiency parameters and the AI analysis), then By portal, By
 * department, By function, Department × portal, Remarks, every Response
 * (one row per person per portal) and the Survey setup (questions, portals and
 * owners). Built with ExcelJS, client-side.
 */
import ExcelJS from "exceljs";
import { DIMENSIONS, QUESTION_TYPES, ownerList, questionText, type PortalOwner, type SurveyDef, type SurveyResponse } from "@/lib/survey/def";
import { analyseSurvey, responseHours, WEEKS_PER_MONTH, type GroupStat, type SurveySummary } from "@/lib/survey/analysis";
import type { AiSurveyInsights } from "@/lib/survey/insights";

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
const GREY = { argb: "FF6B7280" };
const INR = '"₹"#,##0';
const STATUS_LABEL = { draft: "Draft", open: "Open", closed: "Closed" } as const;

function header(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = HEAD_FILL;
    c.alignment = { vertical: "middle", wrapText: true };
  });
}

function title(ws: ExcelJS.Worksheet, text: string, sub?: string) {
  ws.addRow([text]).font = { bold: true, size: 14 };
  if (sub) ws.addRow([sub]).font = { color: GREY };
  ws.addRow([]);
}

function widths(ws: ExcelJS.Worksheet, w: number[]) {
  w.forEach((v, i) => (ws.getColumn(i + 1).width = v));
}

function groupSheet(wb: ExcelJS.Workbook, name: string, label: string, rows: GroupStat[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }] });
  title(ws, name);
  header(ws.addRow([label, "Respondents", "Man-hours saved / week", "Man-hours saved / month", "Est. saving / month (₹)", "Impact (0–100)", "Satisfaction (1–5)"]));
  for (const r of rows) {
    const row = ws.addRow([r.name, r.respondents, r.hoursPerWeek, r.hoursPerMonth, r.costPerMonth, r.impact, r.satisfaction]);
    row.getCell(5).numFmt = INR;
  }
  widths(ws, [34, 12, 14, 14, 18, 12, 14]);
}

export function buildSurveyWorkbook(def: SurveyDef, responses: SurveyResponse[], ai: AiSurveyInsights | null, now = new Date()): ExcelJS.Workbook {
  const a = analyseSurvey(def, responses);
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";

  // Summary
  const s = wb.addWorksheet("Summary");
  title(s, def.title, `Report of ${now.toISOString().slice(0, 10)} · ${a.responses} responses · cost of a man-hour ₹${def.hourlyCost}`);
  header(s.addRow(["Parameter", "Value", "How it is worked out"]));
  const kv: [string, number | string | null, string, string?][] = [
    ["Responses", a.responses, "People who answered"],
    ["Departments covered", a.departments, ""],
    ["Portals used", a.portalsUsed, "Portals with at least one answer"],
    ["Man-hours saved per week", a.hoursPerWeek, "Sum of “hours saved a week” answers"],
    ["Man-hours saved per month", a.hoursPerMonth, "Per week × 52 / 12"],
    ["Estimated saving per month (₹)", a.costPerMonth, "Man-hours per month × cost of a man-hour", INR],
    ["Estimated saving per year (₹)", a.costPerYear, "Man-hours per week × 52 × cost of a man-hour", INR],
    ["Impact index (0–100)", a.impact, "Average efficiency / cost / time / insight rating, 1 → 0 and 5 → 100"],
    ["Satisfaction (1–5)", a.satisfaction, "Average satisfaction rating"],
    ...a.dimensions.map((d): [string, number | null, string] => [`${d.label} (1–5)`, d.avg.avg, `${d.avg.n} answers`]),
    ...a.overallRatings.map((o): [string, number | null, string] => [o.question, o.avg.avg, `${o.avg.n} answers (1–5)`]),
  ];
  for (const [k, v, how, fmt] of kv) {
    const row = s.addRow([k, v, how]);
    if (fmt) row.getCell(2).numFmt = fmt;
    row.getCell(3).font = { color: GREY };
  }
  if (ai) {
    s.addRow([]);
    s.addRow(["AI analysis"]).font = { bold: true, size: 12 };
    const sum = s.addRow([ai.summary]);
    s.mergeCells(sum.number, 1, sum.number, 3);
    sum.getCell(1).alignment = { wrapText: true, vertical: "top" };
    sum.height = Math.min(200, 15 * Math.ceil(ai.summary.length / 110) + 6);
    const block = (head: string, cols: string[], rows: (string | number)[][]) => {
      if (!rows.length) return;
      s.addRow([]);
      s.addRow([head]).font = { bold: true };
      header(s.addRow(cols));
      for (const r of rows) s.addRow(r).eachCell((c) => (c.alignment = { wrapText: true, vertical: "top" }));
    };
    block("What is reducing cost", ["Parameter", "Detail", "Portals"], ai.costDrivers.map((c) => [c.parameter, c.detail, c.portals.join(", ")]));
    block("Where efficiency improved", ["Area", "Detail", "Portals"], ai.efficiencyGains.map((c) => [c.area, c.detail, c.portals.join(", ")]));
    block("Recommendations", ["Action", "Expected impact", "Portal · priority"], ai.recommendations.map((r) => [r.action, r.impact, `${r.portal || "—"} · ${r.priority}`]));
    block("Pain points", ["Issue", "Portals", "Severity · mentions"], ai.painPoints.map((p) => [p.issue, p.portals.join(", "), `${p.severity} · ${p.mentions}`]));
    block("Portal by portal", ["Portal · sentiment", "Strengths", "Issues"], ai.portals.map((p) => [`${p.portal} · ${p.sentiment}`, p.strengths.join("; "), p.issues.join("; ")]));
    block("By department", ["Department", "Insight", ""], ai.departments.map((d) => [d.department, d.insight, ""]));
    block("Move into a portal next", ["Process", "", ""], ai.nextToDigitise.map((x) => [x, "", ""]));
  }
  widths(s, [40, 60, 50]);

  // By portal
  const p = wb.addWorksheet("By portal", { views: [{ state: "frozen", ySplit: 3 }] });
  title(p, "By portal");
  const ratingQs = def.questions.filter((q) => q.perPortal && q.type === "rating");
  header(
    p.addRow([
      "Portal",
      "Users",
      "Man-hours / week",
      "Man-hours / month",
      "Est. saving / month (₹)",
      "Hours per user / week",
      "Impact (0–100)",
      "Satisfaction (1–5)",
      ...ratingQs.map((q) => questionText(q, "the portal")),
      "Most reduced",
      "Top departments",
    ]),
  );
  p.getRow(p.lastRow!.number).height = 60;
  for (const x of a.portals) {
    const row = p.addRow([
      x.name,
      x.respondents,
      x.hoursPerWeek,
      x.hoursPerMonth,
      x.costPerMonth,
      x.avgHours,
      x.impact,
      x.satisfaction,
      ...ratingQs.map((q) => x.ratings[q.id]?.avg ?? null),
      x.reduced.map((r) => `${r.option} (${r.count})`).join(", "),
      x.departments.slice(0, 5).map((d) => `${d.name} (${d.count})`).join(", "),
    ]);
    row.getCell(5).numFmt = INR;
  }
  widths(p, [26, 8, 12, 12, 16, 12, 11, 12, ...ratingQs.map(() => 16), 50, 50]);

  groupSheet(wb, "By department", "Department", a.departmentStats);
  groupSheet(wb, "By function", "Function", a.functionStats);

  // Department × portal
  if (a.grid.portals.length) {
    const g = wb.addWorksheet("Department x portal", { views: [{ state: "frozen", xSplit: 1, ySplit: 3 }] });
    title(g, "Impact index (0–100): department × portal");
    header(g.addRow(["Department", ...a.grid.portals]));
    for (const d of a.grid.departments) g.addRow([d, ...a.grid.portals.map((x) => a.grid.cells[d]?.[x]?.impact ?? null)]);
    widths(g, [34, ...a.grid.portals.map(() => 14)]);
  }

  // Remarks
  const r = wb.addWorksheet("Remarks", { views: [{ state: "frozen", ySplit: 3 }] });
  title(r, "Written remarks");
  header(r.addRow(["Portal", "Department", "Function", "Role level", "Question", "Remark"]));
  for (const m of a.remarks) {
    const row = r.addRow([m.portal ?? "Overall", m.department, m.function, m.level, m.question, m.text]);
    row.getCell(6).alignment = { wrapText: true, vertical: "top" };
  }
  widths(r, [22, 26, 22, 22, 50, 80]);

  answersSheet(wb, "Responses", def, responses);
  setupSheet(wb, def);
  return wb;
}

/** The survey as built: its questions, then its portals and their owners (useful before any answers too). */
function setupSheet(wb: ExcelJS.Workbook, def: SurveyDef) {
  const ws = wb.addWorksheet("Survey setup");
  title(ws, "Survey setup", `${STATUS_LABEL[def.status]} · ${def.anonymous ? "anonymous" : "named"} · ₹${def.hourlyCost.toLocaleString("en-IN")} a man-hour · created by ${def.createdBy || "—"} on ${def.createdAt.slice(0, 10)}`);
  header(ws.addRow(["#", "Question", "Type", "Measures", "Asked", "Required", "Options / help"]));
  def.questions.forEach((q, i) => {
    const row = ws.addRow([
      i + 1,
      q.text,
      QUESTION_TYPES.find((t) => t.type === q.type)?.label ?? q.type,
      DIMENSIONS.find((d) => d.key === q.dimension)?.label ?? q.dimension,
      q.perPortal ? "For every portal" : "Once (Overall)",
      q.required ? "Yes" : "No",
      [q.options?.join(", "), q.help].filter(Boolean).join(" · "),
    ]);
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.getCell(7).alignment = { wrapText: true, vertical: "top" };
  });
  ws.addRow([]);
  header(ws.addRow(["#", "Portal", "Owner", "Designation", "Department", "E-mail", ""]));
  def.portals.forEach((portal, i) => {
    const owners = def.owners?.[portal] ?? [];
    if (!owners.length) ws.addRow([i + 1, portal, "No owner yet"]).getCell(3).font = { italic: true, color: GREY };
    owners.forEach((o, j) => ws.addRow([j ? null : i + 1, j ? null : portal, o.name || o.email, o.designation, o.department, o.email]));
  });
  widths(ws, [6, 60, 22, 22, 26, 32, 50]);
}

/** Every answer: one row per person per portal, their Overall answers on the first row. */
function answersSheet(wb: ExcelJS.Workbook, name: string, def: SurveyDef, responses: SurveyResponse[]) {
  const raw = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }] });
  title(raw, name === "Responses" ? "Responses" : "Answers by portal", def.anonymous ? "Anonymous survey: names and e-mails were not collected." : undefined);
  const per = def.questions.filter((q) => q.perPortal);
  const overall = def.questions.filter((q) => !q.perPortal);
  const who = def.anonymous ? [] : ["Name", "E-mail"];
  header(raw.addRow(["Submitted", ...who, "Department", "Function", "Role level", "Usage", "Portal", ...per.map((q) => questionText(q, "the portal")), ...overall.map((q) => questionText(q))]));
  raw.getRow(raw.lastRow!.number).height = 60;
  const val = (v: unknown) => (Array.isArray(v) ? v.join(", ") : (v ?? null)) as ExcelJS.CellValue;
  for (const x of responses) {
    const base = [x.submittedAt.slice(0, 16).replace("T", " "), ...(def.anonymous ? [] : [x.respondent.name, x.respondent.email]), x.respondent.department, x.respondent.function, x.respondent.level, x.respondent.usage];
    const portals = x.portals.length ? x.portals : [""];
    portals.forEach((portal, i) => {
      raw.addRow([
        ...base,
        portal || "—",
        ...per.map((q) => (portal ? val(x.perPortal[portal]?.[q.id]) : null)),
        ...overall.map((q) => (i === 0 ? val(x.overall[q.id]) : null)),
      ]);
    });
  }
  widths(raw, [16, ...(def.anonymous ? [] : [22, 28]), 26, 22, 22, 18, 22, ...per.map(() => 18), ...overall.map(() => 24)]);
}

/**
 * "Export" on the Responses tab: the responses shown (all, or one department /
 * portal). Responses has one row per person with hours and rupees saved; Answers
 * by portal has every answer, one row per person per portal.
 */
export function buildResponsesWorkbook(def: SurveyDef, responses: SurveyResponse[], filter = "", now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const ws = wb.addWorksheet("Responses", { views: [{ state: "frozen", ySplit: 4 }] });
  const sub = [
    `${responses.length} response${responses.length === 1 ? "" : "s"}${filter ? ` · ${filter}` : ""}`,
    `₹${def.hourlyCost.toLocaleString("en-IN")} a man-hour`,
    def.anonymous ? "anonymous: names and e-mails were not collected" : "",
    `exported ${now.toISOString().slice(0, 10)}`,
  ].filter(Boolean).join(" · ");
  title(ws, def.title, sub);
  const who = def.anonymous ? [] : ["Name", "E-mail"];
  header(ws.addRow(["Submitted", ...who, "Department", "Function", "Role level", "Usage", "Portals", "No. of portals", "Hours saved / week", "Hours saved / month", "Saving / month", "Saving / year"]));
  const first = ws.lastRow!.number + 1;
  for (const x of responses) {
    const h = responseHours(def, x);
    ws.addRow([
      x.submittedAt.slice(0, 16).replace("T", " "),
      ...(def.anonymous ? [] : [x.respondent.name, x.respondent.email]),
      x.respondent.department, x.respondent.function, x.respondent.level, x.respondent.usage,
      x.portals.join(", "), x.portals.length,
      round1(h), round1(h * WEEKS_PER_MONTH), Math.round(h * WEEKS_PER_MONTH * def.hourlyCost), Math.round(h * 52 * def.hourlyCost),
    ]);
  }
  const n = 7 + who.length; // the column before "Hours saved / week"
  if (responses.length) {
    const t = ws.addRow([]);
    t.getCell(1).value = "Total";
    for (let c = n + 1; c <= n + 4; c++) {
      const col = ws.getColumn(c).letter;
      t.getCell(c).value = { formula: `SUM(${col}${first}:${col}${t.number - 1})` };
    }
    t.font = { bold: true };
  }
  ws.getColumn(n + 3).numFmt = INR;
  ws.getColumn(n + 4).numFmt = INR;
  widths(ws, [16, ...(def.anonymous ? [] : [22, 28]), 26, 22, 22, 18, 40, 10, 12, 12, 14, 14]);
  answersSheet(wb, "Answers by portal", def, responses);
  return wb;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export function responsesFilename(def: SurveyDef, filter = "", date = new Date()): string {
  const slug = (t: string) => t.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const part = filter ? `_${slug(filter).slice(0, 40)}` : "";
  return `ATLAS_TechFlow_${slug(def.title).slice(0, 60) || "Survey"}_Responses${part}_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadResponsesExcel(def: SurveyDef, responses: SurveyResponse[], filter = ""): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildResponsesWorkbook(def, responses, filter).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), responsesFilename(def, filter));
}

/**
 * "Export" on the Portal owners list: one row per portal per owner (portals
 * with no owner too, so the gaps show), whether they answered and, if so, their
 * own scores for that portal; then a summary per portal.
 */
export function buildOwnersWorkbook(def: SurveyDef, responses: SurveyResponse[], ownerResponses: Record<string, string>, now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const owners = ownerList(def);
  const byId = new Map(responses.map((r) => [r.id, r]));
  const answerOf = (email: string) => byId.get(ownerResponses[email] ?? "");
  const answered = owners.filter((o) => answerOf(o.email)).length;
  const scored = def.questions.filter((q) => q.perPortal && (q.type === "rating" || q.type === "hours"));

  const ws = wb.addWorksheet("Portal owners", { views: [{ state: "frozen", ySplit: 4 }] });
  title(
    ws,
    `${def.title}: portal owners`,
    `${owners.length} owner${owners.length === 1 ? "" : "s"} · ${answered} answered · ${owners.length - answered} not yet · exported ${now.toISOString().slice(0, 10)}`,
  );
  const hoursQ = scored.filter((q) => q.type === "hours");
  header(
    ws.addRow([
      "Portal",
      "Owner",
      "Designation",
      "Department",
      "E-mail",
      "Status",
      "Answered on",
      ...scored.map((q) => questionText(q, "the portal")),
      ...(hoursQ.length ? ["Hours saved / month", "Saving / month"] : []),
    ]),
  );
  ws.getRow(4).height = 60;
  const fixed = 7;
  for (const portal of def.portals) {
    const list = def.owners?.[portal] ?? [];
    if (!list.length) {
      const row = ws.addRow([portal, "No owner yet"]);
      row.getCell(2).font = { italic: true, color: GREY };
      continue;
    }
    for (const o of list) {
      const r = answerOf(o.email);
      const mine = r?.perPortal[portal] ?? {};
      const hours = hoursQ.reduce((t, q) => t + (typeof mine[q.id] === "number" ? (mine[q.id] as number) : 0), 0);
      const row = ws.addRow([
        portal,
        o.name || o.email,
        o.designation,
        o.department,
        o.email,
        r ? "Answered" : "Not yet",
        r ? r.submittedAt.slice(0, 16).replace("T", " ") : null,
        ...scored.map((q) => (typeof mine[q.id] === "number" ? (mine[q.id] as number) : null)),
        ...(hoursQ.length ? (r ? [Math.round(hours * WEEKS_PER_MONTH * 10) / 10, Math.round(hours * WEEKS_PER_MONTH * def.hourlyCost)] : [null, null]) : []),
      ]);
      row.getCell(6).font = { bold: true, color: { argb: r ? "FF15803D" : "FFB45309" } };
    }
  }
  if (hoursQ.length) ws.getColumn(fixed + scored.length + 2).numFmt = INR;
  widths(ws, [22, 24, 24, 26, 32, 11, 16, ...scored.map(() => 16), ...(hoursQ.length ? [14, 14] : [])]);

  const sum = wb.addWorksheet("By portal", { views: [{ state: "frozen", ySplit: 4 }] });
  title(sum, "Owners by portal", `₹${def.hourlyCost.toLocaleString("en-IN")} a man-hour`);
  header(sum.addRow(["Portal", "Owners", "Answered", "Not yet", "Owner names"]));
  for (const portal of def.portals) {
    const list = def.owners?.[portal] ?? [];
    const done = list.filter((o) => answerOf(o.email)).length;
    sum.addRow([portal, list.length, done, list.length - done, list.map((o) => o.name || o.email).join(", ") || "No owner yet"]);
  }
  widths(sum, [24, 10, 10, 10, 60]);
  return wb;
}

export function ownersFilename(def: SurveyDef, date = new Date()): string {
  const slug = def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "Survey";
  return `ATLAS_TechFlow_${slug}_Portal_Owners_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadOwnersExcel(def: SurveyDef, responses: SurveyResponse[], ownerResponses: Record<string, string>): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildOwnersWorkbook(def, responses, ownerResponses).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), ownersFilename(def));
}

export interface SurveyListItem {
  def: SurveyDef;
  responses: number;
  analysedAt: string | null;
  summary?: SurveySummary;
}


/**
 * "Export" on the survey list: one row per survey with its headline numbers
 * (responses, man-hours and rupees saved, impact, satisfaction, portal owners)
 * and a total; then every survey's portals, one row each.
 */
export function buildSurveyListWorkbook(rows: SurveyListItem[], team = "", now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const ws = wb.addWorksheet("Surveys", { views: [{ state: "frozen", ySplit: 4 }] });
  title(ws, `Stakeholder surveys${team ? ` · ${team}` : ""}`, `${rows.length} survey${rows.length === 1 ? "" : "s"} · exported ${now.toISOString().slice(0, 10)}`);
  header(
    ws.addRow([
      "Survey",
      "Status",
      "Created",
      "Created by",
      "Portals",
      "Questions",
      "Anonymous",
      "Cost / man-hour",
      "Responses",
      "Departments",
      "Portal owners",
      "Owners answered",
      "Man-hours saved / month",
      "Saving / month",
      "Saving / year",
      "Impact index (0–100)",
      "Satisfaction (1–5)",
      "Top portal (hours saved)",
      "AI analysis",
    ]),
  );
  const first = ws.lastRow!.number + 1;
  for (const r of rows) {
    const s = r.summary;
    const top = s ? [...s.portals].sort((a, b) => b.hoursPerMonth - a.hoursPerMonth)[0] : undefined;
    ws.addRow([
      r.def.title,
      STATUS_LABEL[r.def.status],
      r.def.createdAt.slice(0, 10),
      r.def.createdBy,
      r.def.portals.length,
      r.def.questions.length,
      r.def.anonymous ? "Yes" : "No",
      r.def.hourlyCost,
      r.responses,
      s?.departments ?? null,
      s?.owners ?? null,
      s?.ownersAnswered ?? null,
      s?.hoursPerMonth ?? null,
      s?.costPerMonth ?? null,
      s?.costPerYear ?? null,
      s?.impact ?? null,
      s?.satisfaction ?? null,
      top && top.hoursPerMonth > 0 ? top.name : null,
      r.analysedAt ? r.analysedAt.slice(0, 10) : "Not yet",
    ]);
  }
  if (rows.length) {
    const t = ws.addRow([]);
    t.getCell(1).value = "Total";
    for (const c of [9, 13, 14, 15]) {
      const col = ws.getColumn(c).letter;
      t.getCell(c).value = { formula: `SUM(${col}${first}:${col}${t.number - 1})` };
    }
    t.font = { bold: true };
  }
  for (const c of [8, 14, 15]) ws.getColumn(c).numFmt = INR;
  widths(ws, [40, 10, 12, 22, 9, 10, 11, 13, 11, 12, 12, 13, 14, 14, 14, 13, 13, 24, 13]);

  const p = wb.addWorksheet("By portal", { views: [{ state: "frozen", ySplit: 4 }] });
  title(p, "Every survey's portals", "Man-hours and rupees saved a month, impact and satisfaction, from each survey's answers.");
  header(p.addRow(["Survey", "Status", "Portal", "Owners", "Users", "Man-hours saved / month", "Saving / month", "Impact index (0–100)", "Satisfaction (1–5)"]));
  for (const r of rows) {
    for (const x of r.summary?.portals ?? r.def.portals.map((name) => ({ name, owners: (r.def.owners?.[name] ?? []).length, respondents: 0, hoursPerMonth: 0, costPerMonth: 0, impact: null, satisfaction: null }))) {
      p.addRow([r.def.title, STATUS_LABEL[r.def.status], x.name, x.owners, x.respondents, x.hoursPerMonth, x.costPerMonth, x.impact, x.satisfaction]);
    }
  }
  p.getColumn(7).numFmt = INR;
  widths(p, [40, 10, 24, 9, 9, 14, 14, 13, 13]);
  return wb;
}

export function surveyListFilename(team = "", date = new Date()): string {
  const slug = team.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
  return `ATLAS_TechFlow_Stakeholder_Surveys${slug ? `_${slug}` : ""}_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadSurveyListExcel(rows: SurveyListItem[], team = ""): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildSurveyListWorkbook(rows, team).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), surveyListFilename(team));
}

/**
 * "Export" on the Build tab: the survey as built (what is on screen, unsaved
 * changes included): its settings, then the Survey setup sheet (questions,
 * portals and owners).
 */
export function buildSetupWorkbook(def: SurveyDef, opts: { unsaved?: boolean } = {}, now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const ws = wb.addWorksheet("Settings");
  title(ws, def.title, `Survey as built · exported ${now.toISOString().slice(0, 10)}${opts.unsaved ? " · includes changes not saved yet" : ""}`);
  header(ws.addRow(["Setting", "Value"]));
  const owners = ownerList(def);
  const rows: [string, string | number][] = [
    ["Title", def.title],
    ["Introduction", def.intro],
    ["Status", STATUS_LABEL[def.status]],
    ["Anonymous", def.anonymous ? "Yes: name and e-mail are not asked for" : "No"],
    ["Cost of one man-hour (₹)", def.hourlyCost],
    ["Portals", def.portals.length],
    ["Portal owners", owners.length],
    ["Portals with no owner", def.portals.filter((p) => !(def.owners?.[p] ?? []).length).join(", ") || "None"],
    ["Questions asked for every portal", def.questions.filter((q) => q.perPortal).length],
    ["Questions asked once (Overall)", def.questions.filter((q) => !q.perPortal).length],
    ["Functions / areas of work", def.functions.join(", ")],
    ["Created", `${def.createdAt.slice(0, 10)} by ${def.createdBy || "—"}`],
    ["Last saved", def.updatedAt.slice(0, 16).replace("T", " ")],
  ];
  for (const [k, v] of rows) {
    const row = ws.addRow([k, v]);
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    if (k.startsWith("Cost")) row.getCell(2).numFmt = INR;
  }
  widths(ws, [34, 100]);
  setupSheet(wb, def);
  return wb;
}

export function setupFilename(def: SurveyDef, date = new Date()): string {
  const slug = def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "Survey";
  return `ATLAS_TechFlow_${slug}_Setup_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadSetupExcel(def: SurveyDef, opts: { unsaved?: boolean } = {}): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildSetupWorkbook(def, opts).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), setupFilename(def));
}

export interface ShareLinks {
  link: string;
  owners: (PortalOwner & { portals: string[]; answered: boolean; link: string })[];
}

/**
 * "Export" on the Share tab: the survey link, then every portal owner's
 * personal link (send it on WhatsApp / Teams as well as by e-mail) with their
 * portals and whether they have answered; portals with no owner are listed.
 */
export function buildShareWorkbook(def: SurveyDef, links: ShareLinks, responses: number, now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const answered = links.owners.filter((o) => o.answered).length;
  const noOwner = def.portals.filter((p) => !(def.owners?.[p] ?? []).length);

  const ws = wb.addWorksheet("Share");
  title(ws, def.title, `Sharing the survey · exported ${now.toISOString().slice(0, 10)}`);
  header(ws.addRow(["Item", "Value"]));
  const rows: [string, string | number][] = [
    ["Status", `${STATUS_LABEL[def.status]}${def.status === "open" ? "" : ": the link does not take answers until the survey is open"}`],
    ["Survey link (anyone)", links.link],
    ["Who it is for", "Anyone with the link can answer: share it on WhatsApp, Teams or a staff e-mail."],
    ["Responses so far", responses],
    ["Portal owners", links.owners.length],
    ["Owners answered", answered],
    ["Owners not yet", links.owners.length - answered],
    ["Portals with no owner", noOwner.join(", ") || "None"],
    ["Anonymous", def.anonymous ? "Yes: name and e-mail are not recorded" : "No"],
  ];
  for (const [k, v] of rows) {
    const row = ws.addRow([k, v]);
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    if (k.startsWith("Survey link")) row.getCell(2).value = { text: links.link, hyperlink: links.link };
  }
  widths(ws, [26, 100]);

  const o = wb.addWorksheet("Owner links", { views: [{ state: "frozen", ySplit: 4 }] });
  title(o, "Portal owners' personal links", "Each link is personal: it fills the owner's details from HRMS and keeps them to their own portal(s). Send it to that owner only.");
  header(o.addRow(["Owner", "Designation", "Department", "E-mail", "Portals", "Status", "Personal link"]));
  for (const x of links.owners) {
    const row = o.addRow([x.name || x.email, x.designation, x.department, x.email, x.portals.join(", "), x.answered ? "Answered" : "Not yet", x.link]);
    row.getCell(6).font = { bold: true, color: { argb: x.answered ? "FF15803D" : "FFB45309" } };
    row.getCell(7).value = { text: x.link, hyperlink: x.link };
  }
  if (noOwner.length) {
    o.addRow([]);
    for (const p of noOwner) o.addRow(["No owner yet", "", "", "", p]).getCell(1).font = { italic: true, color: GREY };
  }
  widths(o, [24, 24, 26, 32, 30, 11, 70]);
  return wb;
}

export function shareFilename(def: SurveyDef, date = new Date()): string {
  const slug = def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "Survey";
  return `ATLAS_TechFlow_${slug}_Share_Links_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadShareExcel(def: SurveyDef, links: ShareLinks, responses: number): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildShareWorkbook(def, links, responses).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), shareFilename(def));
}

/**
 * "Export" on the AI analysis: the analysis on its own. Summary (with the
 * headline numbers it was read with), then one sheet per part: cost drivers,
 * efficiency gains, recommendations, pain points, portal by portal, by
 * department, and what to move into a portal next.
 */
export function buildAiWorkbook(def: SurveyDef, responses: SurveyResponse[], ai: AiSurveyInsights, analysedAt: string | null, now = new Date()): ExcelJS.Workbook {
  const a = analyseSurvey(def, responses);
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const stale = !!analysedAt && responses.some((r) => r.submittedAt > analysedAt);
  const when = analysedAt ? analysedAt.slice(0, 16).replace("T", " ") : "—";

  const s = wb.addWorksheet("Summary");
  title(s, `${def.title}: AI analysis`, `Analysed ${when} from ${ai.remarksRead} written remark${ai.remarksRead === 1 ? "" : "s"}${stale ? " · new answers have come in since" : ""} · exported ${now.toISOString().slice(0, 10)}`);
  const sum = s.addRow([ai.summary]);
  s.mergeCells(sum.number, 1, sum.number, 3);
  sum.getCell(1).alignment = { wrapText: true, vertical: "top" };
  sum.height = Math.min(240, 15 * Math.ceil(ai.summary.length / 120) + 8);
  s.addRow([]);
  header(s.addRow(["Read with these numbers", "Value", ""]));
  const kv: [string, number | string | null, string?][] = [
    ["Responses", a.responses],
    ["Departments covered", a.departments],
    ["Man-hours saved per month", a.hoursPerMonth],
    ["Estimated saving per month (₹)", a.costPerMonth, INR],
    ["Estimated saving per year (₹)", a.costPerYear, INR],
    ["Impact index (0–100)", a.impact],
    ["Satisfaction (1–5)", a.satisfaction],
  ];
  for (const [k, v, fmt] of kv) {
    const row = s.addRow([k, v]);
    if (fmt) row.getCell(2).numFmt = fmt;
  }
  s.addRow([]);
  s.addRow(["Names and e-mails are not sent to the AI: it reads department, function, role level, portal and the text."]).getCell(1).font = { italic: true, color: GREY };
  widths(s, [40, 18, 60]);

  const sheet = (name: string, cols: string[], rows: (string | number)[][], w: number[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 4 }] });
    title(ws, name, `${def.title} · AI analysis of ${when}`);
    header(ws.addRow(cols));
    if (!rows.length) ws.addRow(["None found"]).getCell(1).font = { italic: true, color: GREY };
    for (const r of rows) ws.addRow(r).eachCell((c) => (c.alignment = { wrapText: true, vertical: "top" }));
    widths(ws, w);
  };
  const cap = (v: string) => (v ? v[0].toUpperCase() + v.slice(1) : v);
  sheet("Cost drivers", ["What is reducing cost", "Detail", "Portals"], ai.costDrivers.map((c) => [c.parameter, c.detail, c.portals.join(", ")]), [36, 70, 30]);
  sheet("Efficiency gains", ["Where efficiency improved", "Detail", "Portals"], ai.efficiencyGains.map((c) => [c.area, c.detail, c.portals.join(", ")]), [36, 70, 30]);
  sheet("Recommendations", ["Priority", "Action", "Portal", "Expected impact"], ai.recommendations.map((r) => [cap(r.priority), r.action, r.portal || "—", r.impact]), [10, 60, 24, 40]);
  sheet("Pain points", ["Severity", "Issue", "Portals", "Mentions"], ai.painPoints.map((p) => [cap(p.severity), p.issue, p.portals.join(", "), p.mentions]), [10, 60, 30, 10]);
  sheet(
    "Portal by portal",
    ["Portal", "Sentiment", "Strengths", "Issues", "Quote"],
    ai.portals.map((p) => [p.portal, cap(p.sentiment), p.strengths.join("\n"), p.issues.join("\n"), p.quote ? `“${p.quote}”` : ""]),
    [24, 11, 45, 45, 50],
  );
  sheet("By department", ["Department", "Insight"], ai.departments.map((d) => [d.department, d.insight]), [30, 90]);
  sheet("Move into a portal next", ["#", "Process people asked to move into a portal"], ai.nextToDigitise.map((x, i) => [i + 1, x]), [6, 90]);
  return wb;
}

export function aiFilename(def: SurveyDef, date = new Date()): string {
  const slug = def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "Survey";
  return `ATLAS_TechFlow_${slug}_AI_Analysis_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadAiExcel(def: SurveyDef, responses: SurveyResponse[], ai: AiSurveyInsights, analysedAt: string | null): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildAiWorkbook(def, responses, ai, analysedAt).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), aiFilename(def));
}

/**
 * "Export" on the Portals editor (Build): every portal with its owner(s), as on
 * screen (unsaved changes included). One row per owner; a portal with no owner
 * gets one row saying so.
 */
export function buildPortalsWorkbook(def: SurveyDef, opts: { unsaved?: boolean } = {}, now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const owned = def.portals.filter((p) => (def.owners?.[p] ?? []).length).length;
  const ws = wb.addWorksheet("Portals", { views: [{ state: "frozen", ySplit: 4 }] });
  title(
    ws,
    `${def.title}: portals and owners`,
    `${def.portals.length} portal${def.portals.length === 1 ? "" : "s"} · ${owned} with an owner · ${def.portals.length - owned} without · ${ownerList(def).length} owner${ownerList(def).length === 1 ? "" : "s"} · exported ${now.toISOString().slice(0, 10)}${opts.unsaved ? " · includes changes not saved yet" : ""}`,
  );
  header(ws.addRow(["#", "Portal", "Owners", "Owner", "Designation", "Department", "E-mail"]));
  def.portals.forEach((portal, i) => {
    const owners = def.owners?.[portal] ?? [];
    if (!owners.length) {
      const row = ws.addRow([i + 1, portal, 0, "No owner yet"]);
      row.getCell(4).font = { italic: true, color: GREY };
      return;
    }
    owners.forEach((o) => ws.addRow([i + 1, portal, owners.length, o.name || o.email, o.designation, o.department, o.email]));
  });
  widths(ws, [6, 26, 9, 26, 26, 28, 34]);
  return wb;
}

export function portalsFilename(def: SurveyDef, date = new Date()): string {
  const slug = def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "Survey";
  return `ATLAS_TechFlow_${slug}_Portals_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadPortalsExcel(def: SurveyDef, opts: { unsaved?: boolean } = {}): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildPortalsWorkbook(def, opts).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), portalsFilename(def));
}

/**
 * "Export questions" on the Questions editor (Build): every question as on
 * screen (unsaved changes included), with its settings; then the survey as a
 * respondent sees it, section by section, with each portal's name filled in.
 */
export function buildQuestionsWorkbook(def: SurveyDef, opts: { unsaved?: boolean } = {}, now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  wb.created = now;
  const per = def.questions.filter((q) => q.perPortal);
  const once = def.questions.filter((q) => !q.perPortal);
  const typeLabel = (t: string) => QUESTION_TYPES.find((x) => x.type === t)?.label ?? t;
  const dimLabel = (d: string) => DIMENSIONS.find((x) => x.key === d)?.label ?? d;

  const ws = wb.addWorksheet("Questions", { views: [{ state: "frozen", ySplit: 4 }] });
  title(
    ws,
    `${def.title}: questions`,
    `${per.length} asked for every portal · ${once.length} asked once (Overall) · exported ${now.toISOString().slice(0, 10)}${opts.unsaved ? " · includes changes not saved yet" : ""}`,
  );
  header(ws.addRow(["#", "Asked", "Question", "Type", "Measures", "Required", "Help text", "Options", "Id"]));
  const add = (q: SurveyDef["questions"][number], n: number) => {
    const row = ws.addRow([
      n,
      q.perPortal ? "For every portal" : "Once (Overall)",
      q.text,
      typeLabel(q.type),
      dimLabel(q.dimension),
      q.required ? "Yes" : "No",
      q.help ?? "",
      (q.options ?? []).join(", "),
      q.id,
    ]);
    for (const c of [3, 7, 8]) row.getCell(c).alignment = { wrapText: true, vertical: "top" };
  };
  per.forEach((q, i) => add(q, i + 1));
  once.forEach((q, i) => add(q, i + 1));
  widths(ws, [5, 16, 60, 20, 18, 9, 36, 40, 16]);

  const v = wb.addWorksheet("As respondents see it");
  title(v, "As respondents see it", "About you, then the portals they tick, one section each, then Overall. A portal owner skips “Portals you use” and gets their own portal(s) only.");
  const section = (name: string) => {
    v.addRow([]);
    const r = v.addRow([name]);
    r.font = { bold: true, size: 12, color: { argb: "FF0F766E" } };
  };
  const line = (n: number | string, text: string, extra: string) => {
    const r = v.addRow([n, text, extra]);
    r.getCell(2).alignment = { wrapText: true, vertical: "top" };
    r.getCell(3).font = { color: GREY };
  };
  section("About you");
  for (const [i, f] of [
    def.anonymous ? null : "Your name",
    def.anonymous ? null : "E-mail",
    "Department (required)",
    "Function / area of work",
    "Your role level",
    "How often do you use the portals?",
  ]
    .filter((x): x is string => !!x)
    .entries())
    line(i + 1, f, "");
  if (per.length) {
    section("Portals you use");
    line("", "Which portals / platforms do you use? (tick every one)", def.portals.join(", "));
    for (const portal of def.portals) {
      section(portal);
      per.forEach((q, i) => line(i + 1, `${questionText(q, portal)}${q.required ? " *" : ""}`, [typeLabel(q.type), q.options?.join(", ")].filter(Boolean).join(" · ")));
    }
  }
  if (once.length) {
    section("Overall");
    once.forEach((q, i) => line(i + 1, `${questionText(q)}${q.required ? " *" : ""}`, [typeLabel(q.type), q.options?.join(", ")].filter(Boolean).join(" · ")));
  }
  v.addRow([]);
  v.addRow(["", "* required"]).getCell(2).font = { italic: true, color: GREY };
  widths(v, [5, 80, 50]);
  return wb;
}

export function questionsFilename(def: SurveyDef, date = new Date()): string {
  const slug = def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "Survey";
  return `ATLAS_TechFlow_${slug}_Questions_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadQuestionsExcel(def: SurveyDef, opts: { unsaved?: boolean } = {}): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildQuestionsWorkbook(def, opts).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), questionsFilename(def));
}

export function surveyFilename(def: SurveyDef, date = new Date()): string {
  const slug = def.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "Survey";
  return `ATLAS_TechFlow_${slug}_Report_${date.toISOString().slice(0, 10)}.xlsx`;
}

export async function downloadSurveyExcel(def: SurveyDef, responses: SurveyResponse[], ai: AiSurveyInsights | null): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildSurveyWorkbook(def, responses, ai).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), surveyFilename(def));
}
