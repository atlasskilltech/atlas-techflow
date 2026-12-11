/**
 * Excel export for team types made in the Team Type Builder. There is no
 * workbook template for these, so the file is built from scratch: a
 * scorecard sheet for the current period, then one sheet per log, the
 * roster and the KPI targets.
 */
import ExcelJS from "exceljs";
import type { LogValue, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { periodFromState, scoreAllMembers, teamScore } from "@/lib/kpi/engine";
import { toDate } from "@/lib/utils";

const HEADER: Partial<ExcelJS.Style> = {
  font: { bold: true, color: { argb: "FFFFFFFF" } },
  fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } },
};

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = HEADER.font!;
    c.fill = HEADER.fill!;
  });
}

function cellValue(type: string, v: LogValue | undefined): ExcelJS.CellValue {
  if (v === null || v === undefined || v === "") return null;
  if (type === "date" || type === "datetime") return toDate(v) ?? String(v);
  if (type === "number" || type === "rating") return typeof v === "number" ? v : Number(v);
  return String(v);
}

function safeSheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Sheet";
  let n = 2;
  const start = base;
  while (used.has(base.toLowerCase())) base = `${start.slice(0, 28)} ${n++}`;
  used.add(base.toLowerCase());
  return base;
}

export function buildCustomWorkbook(config: WorkspaceConfig, state: WorkspaceState, now = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  const period = periodFromState(state.period.start, state.period.end);
  const pct = (unit: string) => (unit === "ratio" ? "0%" : unit === "rating" ? "0.00" : "0");

  // Scorecard
  const sc = wb.addWorksheet(safeSheetName("Scorecard", used));
  sc.addRow([`${config.name} — scorecard`]).font = { bold: true, size: 14 };
  sc.addRow([`Period: ${state.period.start} to ${state.period.end}`]);
  sc.addRow([]);
  styleHeader(sc.addRow(["Team member", "Role group", ...config.kpis.map((k) => k.shortName), "Score", "Rating"]));
  const team = teamScore(config, state, period, now);
  const addScoreRow = (name: string, group: string, cells: typeof team.cells, score: number | null, rating: string | null) => {
    const row = sc.addRow([name, group, ...cells.map((c) => c.actual), score, rating ?? ""]);
    config.kpis.forEach((k, i) => (row.getCell(3 + i).numFmt = pct(k.unit)));
    row.getCell(3 + config.kpis.length).numFmt = "0%";
    return row;
  };
  styleHeader(sc.addRow(["Target (whole team)", "", ...config.kpis.map((k) => state.config.targets[k.id]?.wholeTeam ?? 0)]));
  for (const m of scoreAllMembers(config, state, period, now)) {
    addScoreRow(m.member.name, m.member.roleGroup, m.cells, m.score, m.rating);
  }
  addScoreRow("Whole team", "", team.cells, team.score, team.rating).font = { bold: true };
  sc.columns.forEach((c) => (c.width = 18));
  sc.getColumn(1).width = 26;

  // One sheet per log
  for (const log of config.logs) {
    const ws = wb.addWorksheet(safeSheetName(log.label, used));
    styleHeader(ws.addRow(log.fields.map((f) => f.label)));
    for (const rec of state.records[log.key] ?? []) {
      const row = ws.addRow(log.fields.map((f) => cellValue(f.type, rec[f.key])));
      log.fields.forEach((f, i) => {
        if (f.type === "date") row.getCell(i + 1).numFmt = "dd-mmm-yyyy";
        if (f.type === "datetime") row.getCell(i + 1).numFmt = "dd-mmm-yyyy hh:mm";
      });
    }
    ws.columns.forEach((c) => (c.width = 20));
  }

  // Roster
  const ro = wb.addWorksheet(safeSheetName("Team Roster", used));
  styleHeader(ro.addRow(["Team member", "Email", "Role / title", "Role group", "Notes"]));
  for (const m of state.roster) ro.addRow([m.name, m.email ?? "", m.title, m.roleGroup, m.notes ?? ""]);
  ro.columns.forEach((c) => (c.width = 24));

  // KPI targets & weights
  const kt = wb.addWorksheet(safeSheetName("KPI Targets", used));
  styleHeader(kt.addRow(["KPI", "How it is measured", "Whole-team target", "Weight"]));
  for (const k of config.kpis) {
    const row = kt.addRow([k.name, k.measure, state.config.targets[k.id]?.wholeTeam ?? 0, state.config.weights[k.id]?.wholeTeam ?? 0]);
    row.getCell(3).numFmt = pct(k.unit);
    row.getCell(4).numFmt = "0%";
  }
  kt.getColumn(1).width = 30;
  kt.getColumn(2).width = 60;
  kt.getColumn(3).width = 18;
  kt.getColumn(4).width = 10;

  return wb;
}
