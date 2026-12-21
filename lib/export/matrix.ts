/**
 * "Export" on the Productivity Matrix: the matrix as shown (the members in the
 * list, in its order, and the KPIs switched on for individuals), for the
 * chosen period. Sheet 1: attainment (% of target) coloured like the page,
 * score, rating and weakest KPI. Sheet 2: the actual values against each
 * member's role target. Built with ExcelJS, client-side.
 */
import ExcelJS from "exceljs";
import type { KpiDef, MemberScore, StatusThresholds, WorkspaceConfig } from "@/lib/types";
import type { Period } from "@/lib/kpi/engine";

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
const MUTED = { color: { argb: "FF9CA3AF" } };
const TONE_FILL: Record<"green" | "amber" | "red", string> = { green: "FFDCFCE7", amber: "FFFEF3C7", red: "FFFEE2E2" };
const TONE_FONT: Record<"green" | "amber" | "red", string> = { green: "FF15803D", amber: "FFB45309", red: "FFB91C1C" };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtOf = (unit: KpiDef["unit"]) => (unit === "ratio" ? "0%" : unit === "rating" ? "0.00" : "0");

function header(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = HEAD_FILL;
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  row.getCell(1).alignment = { vertical: "middle", wrapText: true };
  row.height = 42;
}

function tone(cell: ExcelJS.Cell, attain: number, t: StatusThresholds) {
  const k = attain >= t.green ? "green" : attain >= t.amber ? "amber" : "red";
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TONE_FILL[k] } };
  cell.font = { bold: true, color: { argb: TONE_FONT[k] } };
}

export interface MatrixExport {
  config: WorkspaceConfig;
  rows: MemberScore[];
  kpis: KpiDef[];
  period: Period;
  thresholds: StatusThresholds;
  /** e.g. "Search: asha · Rating: Good", when the list on the page is filtered. */
  filterNote?: string;
}

export function buildMatrixWorkbook(x: MatrixExport): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  const name = (id: string | null) => (id ? (x.config.kpis.find((k) => k.id === id)?.shortName ?? "") : "");
  const lead = (ws: ExcelJS.Worksheet, title: string, note: string) => {
    ws.addRow([`${title} — ${x.config.name}`]).font = { bold: true, size: 14 };
    ws.addRow([`Period ${ymd(x.period.start)} to ${ymd(x.period.end)}${x.filterNote ? ` · ${x.filterNote}` : ""}`]).font = { color: { argb: "FF6B7280" } };
    ws.addRow([note]).font = { italic: true, color: { argb: "FF6B7280" } };
  };

  // Sheet 1: attainment, as on the page.
  const ws = wb.addWorksheet("Productivity Matrix", { views: [{ state: "frozen", xSplit: 2, ySplit: 4 }] });
  lead(ws, "Productivity Matrix", "% of each member's role target, capped at 100%. N/A = not applicable to the member; blank = no data.");
  header(ws.addRow(["Team member", "Role / title", ...x.kpis.map((k) => k.shortName), "Score", "Rating", "Weakest KPI"]));
  for (const r of x.rows) {
    const byId = new Map(r.cells.map((c) => [c.kpiId, c]));
    const row = ws.addRow([
      r.member.name,
      r.member.title || r.member.roleGroup,
      ...x.kpis.map((k) => {
        const c = byId.get(k.id);
        return !c || c.status === "Not applicable" ? "N/A" : c.attainment;
      }),
      r.score,
      r.rating ?? "",
      name(r.weakestKpiId),
    ]);
    x.kpis.forEach((k, i) => {
      const cell = row.getCell(3 + i);
      cell.alignment = { horizontal: "center" };
      if (typeof cell.value === "number") {
        cell.numFmt = "0%";
        tone(cell, cell.value, x.thresholds);
      } else if (cell.value === "N/A") cell.font = MUTED;
    });
    const score = row.getCell(3 + x.kpis.length);
    score.numFmt = "0%";
    score.font = { bold: true };
  }
  ws.getColumn(1).width = 26;
  ws.getColumn(2).width = 30;
  x.kpis.forEach((_, i) => (ws.getColumn(3 + i).width = 13));
  [9, 18, 26].forEach((w, i) => (ws.getColumn(3 + x.kpis.length + i).width = w));
  ws.addRow([]);
  ws.addRow([`On target ≥ ${Math.round(x.thresholds.green * 100)}% · Watch ≥ ${Math.round(x.thresholds.amber * 100)}% · Below under ${Math.round(x.thresholds.amber * 100)}%`]).font = { color: { argb: "FF6B7280" } };

  // Sheet 2: actual values and the member's role target for each KPI.
  const av = wb.addWorksheet("Actual vs target", { views: [{ state: "frozen", xSplit: 2, ySplit: 5 }] });
  lead(av, "Actual vs target", "Each KPI: the member's actual value, then the target for their role.");
  const top = av.addRow(["", "", ...x.kpis.flatMap((k) => [k.shortName, ""])]);
  x.kpis.forEach((_, i) => av.mergeCells(top.number, 3 + i * 2, top.number, 4 + i * 2));
  header(top);
  header(av.addRow(["Team member", "Role / title", ...x.kpis.flatMap(() => ["Actual", "Target"])]));
  av.lastRow!.height = 20;
  for (const r of x.rows) {
    const byId = new Map(r.cells.map((c) => [c.kpiId, c]));
    const row = av.addRow([
      r.member.name,
      r.member.title || r.member.roleGroup,
      ...x.kpis.flatMap((k): ExcelJS.CellValue[] => {
        const c = byId.get(k.id);
        return !c || c.status === "Not applicable" ? ["N/A", ""] : [c.actual, c.target];
      }),
    ]);
    x.kpis.forEach((k, i) => {
      const a = row.getCell(3 + i * 2);
      const t = row.getCell(4 + i * 2);
      a.numFmt = fmtOf(k.unit);
      t.numFmt = fmtOf(k.unit);
      t.font = { color: { argb: "FF6B7280" } };
      if (a.value === "N/A") a.font = MUTED;
    });
  }
  av.getColumn(1).width = 26;
  av.getColumn(2).width = 30;
  x.kpis.forEach((_, i) => {
    av.getColumn(3 + i * 2).width = 10;
    av.getColumn(4 + i * 2).width = 10;
  });
  return wb;
}

export function matrixFilename(config: WorkspaceConfig, period: Period): string {
  const slug = config.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "Team";
  return `ATLAS_TechFlow_${slug}_Productivity_Matrix_${ymd(period.start)}_to_${ymd(period.end)}.xlsx`;
}

export async function downloadMatrixExcel(x: MatrixExport): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildMatrixWorkbook(x).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), matrixFilename(x.config, x.period));
}
