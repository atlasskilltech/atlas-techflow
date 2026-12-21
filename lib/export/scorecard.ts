/**
 * "Export" on the Individual Scorecard: one person's scorecard for the chosen
 * period, or everyone's (an overview, then one sheet per person). Shows what
 * the page shows: score, rating, score by area, the KPIs switched on for the
 * person, context metrics and review notes. Built with ExcelJS, client-side.
 */
import ExcelJS from "exceljs";
import type { KpiDef, Member, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { areaRollup, scoreSubject, type Period } from "@/lib/kpi/engine";
import { contextMetrics } from "@/lib/kpi/context";

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
const MUTED = { color: { argb: "FF6B7280" } };

function header(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = HEAD_FILL;
  });
}

function section(ws: ExcelJS.Worksheet, title: string) {
  ws.addRow([]);
  ws.addRow([title]).font = { bold: true, size: 12 };
}

function sheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Sheet";
  const start = base;
  let n = 2;
  while (used.has(base.toLowerCase())) base = `${start.slice(0, 27)} (${n++})`;
  used.add(base.toLowerCase());
  return base;
}

const fmtOf = (unit: KpiDef["unit"]) => (unit === "ratio" ? "0%" : unit === "rating" ? "0.00" : "0");
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export interface ScorecardExport {
  config: WorkspaceConfig;
  state: WorkspaceState;
  members: Member[];
  period: Period;
  /** The period as stored ("YYYY-MM-DD"), to find the review notes saved for it. */
  periodKey: { start: string; end: string };
  reviewer: string;
  now: Date;
}

function memberSheet(ws: ExcelJS.Worksheet, x: ScorecardExport, m: Member) {
  const { config, state, period, now } = x;
  const r = scoreSubject(config, state, m.roleGroup, m.name, period, now);
  const cells = r.cells.filter((c) => c.status !== "Not applicable");
  const kpiOf = new Map(config.kpis.map((k) => [k.id, k]));
  const areaLabel = new Map(config.areas.map((a) => [a.key, a.label]));
  const review = state.reviews.find((v) => v.memberId === m.id && v.periodStart === x.periodKey.start && v.periodEnd === x.periodKey.end);

  ws.addRow([`Individual Scorecard — ${m.name}`]).font = { bold: true, size: 14 };
  const info: [string, ExcelJS.CellValue][] = [
    ["Role / title", m.title || m.roleGroup],
    ["Role group", m.roleGroup],
    ["Period", `${ymd(period.start)} to ${ymd(period.end)}`],
    ["Reviewer / manager", review?.reviewer || x.reviewer || ""],
    ["Score", r.score],
    ["Rating", r.rating ?? "No data yet"],
    ["Weakest KPI", r.weakestKpiId ? (kpiOf.get(r.weakestKpiId)?.shortName ?? "") : ""],
  ];
  for (const [k, v] of info) {
    const row = ws.addRow([k, v]);
    row.getCell(1).font = MUTED;
    if (k === "Score") {
      row.getCell(2).numFmt = "0%";
      row.getCell(2).font = { bold: true };
    }
  }

  section(ws, "Score by area");
  header(ws.addRow(["Area", "Score", "Weight"]));
  for (const area of config.areas) {
    const inArea = cells.filter((c) => kpiOf.get(c.kpiId)?.area === area.key);
    if (!inArea.length) continue;
    const { attain, weight } = areaRollup(inArea);
    const row = ws.addRow([area.label, attain, weight]);
    row.getCell(2).numFmt = "0%";
    row.getCell(3).numFmt = "0%";
  }

  section(ws, "KPI detail");
  header(ws.addRow(["KPI", "Area", "Target", "Actual", "Attainment", "Weight", "Contribution", "Status"]));
  for (const c of cells) {
    const k = kpiOf.get(c.kpiId)!;
    const row = ws.addRow([k.shortName, areaLabel.get(k.area) ?? k.area, c.target, c.actual, c.attainment, c.weight, c.contribution, c.status]);
    row.getCell(3).numFmt = fmtOf(k.unit);
    row.getCell(4).numFmt = fmtOf(k.unit);
    [5, 6].forEach((i) => (row.getCell(i).numFmt = "0%"));
    row.getCell(7).numFmt = "0.0%";
  }
  const hidden = r.cells.length - cells.length;
  if (hidden) ws.addRow([`${hidden} KPI${hidden === 1 ? "" : "s"} not applicable to this person, left out.`]).font = MUTED;

  section(ws, "Context metrics (not scored)");
  header(ws.addRow(["Metric", "Value"]));
  for (const cm of contextMetrics({ config, state, member: m.name, start: period.start, end: period.end, today: new Date(), now })) {
    ws.addRow([cm.label, cm.display]);
  }

  section(ws, "Review notes");
  header(ws.addRow(["Note", "Text"]));
  const notes: [string, string][] = [
    ["Key strengths", review?.strengths ?? ""],
    ["Areas to improve", review?.improve ?? ""],
    ["Actions agreed", review?.actions ?? ""],
    ["Focus for next period", review?.focus ?? ""],
    ["Employee comments", review?.comments ?? ""],
  ];
  for (const [k, v] of notes) {
    const row = ws.addRow([k, v]);
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
  }

  [32, 26, 12, 12, 12, 10, 13, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  return r;
}

/** One person: one sheet. Several: an overview sheet first, then one sheet each. */
export function buildScorecardWorkbook(x: ScorecardExport): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  const used = new Set<string>();
  const overview = x.members.length > 1 ? wb.addWorksheet(sheetName("Overview", used)) : null;
  const rows: (string | number | null)[][] = [];
  for (const m of x.members) {
    const r = memberSheet(wb.addWorksheet(sheetName(m.name, used)), x, m);
    const weakest = r.weakestKpiId ? (x.config.kpis.find((k) => k.id === r.weakestKpiId)?.shortName ?? "") : "";
    rows.push([m.name, m.title || m.roleGroup, m.roleGroup, r.score, r.rating ?? "No data", weakest]);
  }
  if (overview) {
    overview.addRow([`Individual Scorecards — ${x.config.name}`]).font = { bold: true, size: 14 };
    overview.addRow([`Period ${ymd(x.period.start)} to ${ymd(x.period.end)}`]).font = MUTED;
    overview.addRow([]);
    header(overview.addRow(["Team member", "Role / title", "Role group", "Score", "Rating", "Weakest KPI"]));
    for (const r of rows) overview.addRow(r).getCell(4).numFmt = "0%";
    [28, 30, 30, 10, 18, 28].forEach((w, i) => (overview.getColumn(i + 1).width = w));
  }
  return wb;
}

export function scorecardFilename(config: WorkspaceConfig, who: string, period: Period): string {
  const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "Team";
  return `ATLAS_TechFlow_${slug(config.name)}_Scorecard_${slug(who)}_${ymd(period.start)}_to_${ymd(period.end)}.xlsx`;
}

export async function downloadScorecardExcel(x: ScorecardExport, who: string): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildScorecardWorkbook(x).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), scorecardFilename(x.config, who, x.period));
}
