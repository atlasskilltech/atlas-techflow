/**
 * "Export" on Team Actuals: the page's table for the chosen period (each
 * member's actual value per KPI, the whole-team target and the whole-team
 * row), then the whole team's KPIs against their targets. Only the KPIs
 * switched on for the team or for a role. Built with ExcelJS, client-side.
 */
import ExcelJS from "exceljs";
import type { CellResult, KpiDef, MemberScore, StatusThresholds, WorkspaceConfig } from "@/lib/types";
import type { Period } from "@/lib/kpi/engine";

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
const GREY = { argb: "FF6B7280" };
const MUTED = { color: { argb: "FF9CA3AF" } };
const TONE_FONT: Record<"green" | "amber" | "red", string> = { green: "FF15803D", amber: "FFB45309", red: "FFB91C1C" };
const TONE_FILL: Record<"green" | "amber" | "red", string> = { green: "FFDCFCE7", amber: "FFFEF3C7", red: "FFFEE2E2" };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtOf = (unit: KpiDef["unit"]) => (unit === "ratio" ? "0%" : unit === "rating" ? "0.00" : "0");

function header(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = HEAD_FILL;
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  row.getCell(1).alignment = { vertical: "middle", wrapText: true };
}

const toneOf = (a: number, t: StatusThresholds) => (a >= t.green ? "green" : a >= t.amber ? "amber" : "red");

export interface ActualsKpi {
  k: KpiDef;
  reach: { team: boolean; individual: boolean };
}

export interface ActualsExport {
  config: WorkspaceConfig;
  rows: MemberScore[];
  team: { cells: CellResult[]; score: number | null; rating: string | null };
  kpis: ActualsKpi[];
  /** Whole-team target per KPI id. */
  targets: Record<string, number>;
  period: Period;
  thresholds: StatusThresholds;
}

const scopeLabel = (r: ActualsKpi["reach"]) => (r.individual && r.team ? "Individual · Team" : r.team ? "Team" : "Individual");

export function buildActualsWorkbook(x: ActualsExport): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  const teamCell = new Map(x.team.cells.map((c) => [c.kpiId, c]));
  const lead = (ws: ExcelJS.Worksheet, title: string, note: string) => {
    ws.addRow([`${title} — ${x.config.name}`]).font = { bold: true, size: 14 };
    ws.addRow([`Period ${ymd(x.period.start)} to ${ymd(x.period.end)}`]).font = { color: GREY };
    ws.addRow([note]).font = { italic: true, color: GREY };
  };

  // Sheet 1: the page's table.
  const ws = wb.addWorksheet("Team Actuals", { views: [{ state: "frozen", xSplit: 2, ySplit: 6 }] });
  lead(ws, "Team Actuals", "Actual KPI values by member, against whole-team targets. N/A = not switched on for the member's role.");
  const head = ws.addRow(["Team member", "Role / title", ...x.kpis.map(({ k }) => k.shortName)]);
  header(head);
  head.height = 42;
  const scope = ws.addRow(["", "Applies to", ...x.kpis.map(({ reach }) => scopeLabel(reach))]);
  scope.font = { italic: true, color: GREY };
  const target = ws.addRow(["Whole-team target", "", ...x.kpis.map(({ k, reach }) => (reach.team ? (x.targets[k.id] ?? 0) : "—"))]);
  target.font = { bold: true, color: { argb: "FF0F766E" } };
  x.kpis.forEach(({ k }, i) => {
    target.getCell(3 + i).numFmt = fmtOf(k.unit);
    target.getCell(3 + i).alignment = { horizontal: "center" };
    scope.getCell(3 + i).alignment = { horizontal: "center" };
  });

  for (const r of x.rows) {
    const byId = new Map(r.cells.map((c) => [c.kpiId, c]));
    const row = ws.addRow([
      r.member.name,
      r.member.title || r.member.roleGroup,
      ...x.kpis.map(({ k }) => {
        const c = byId.get(k.id);
        return !c || c.status === "Not applicable" ? "N/A" : c.actual;
      }),
    ]);
    x.kpis.forEach(({ k }, i) => {
      const cell = row.getCell(3 + i);
      cell.alignment = { horizontal: "center" };
      if (cell.value === "N/A") cell.font = MUTED;
      else cell.numFmt = fmtOf(k.unit);
    });
  }

  const totals = ws.addRow(["Whole team", "", ...x.kpis.map(({ k }) => teamCell.get(k.id)?.actual ?? null)]);
  totals.font = { bold: true };
  totals.getCell(1).border = { top: { style: "medium" } };
  x.kpis.forEach(({ k }, i) => {
    const cell = totals.getCell(3 + i);
    cell.numFmt = fmtOf(k.unit);
    cell.alignment = { horizontal: "center" };
    cell.border = { top: { style: "medium" } };
    const tc = teamCell.get(k.id);
    if (tc && tc.status !== "Not applicable" && tc.attainment !== null) {
      const t = toneOf(tc.attainment, x.thresholds);
      cell.font = { bold: true, color: { argb: TONE_FONT[t] } };
    }
  });
  ws.getColumn(1).width = 26;
  ws.getColumn(2).width = 30;
  x.kpis.forEach((_, i) => (ws.getColumn(3 + i).width = 14));

  // Sheet 2: the whole team's KPIs against their targets.
  const sum = wb.addWorksheet("Whole team", { views: [{ state: "frozen", ySplit: 4 }] });
  lead(sum, "Whole team", "KPIs switched on for the whole team, against whole-team targets.");
  header(sum.addRow(["KPI", "Applies to", "Target", "Actual", "Attainment", "Weight", "Status"]));
  for (const { k, reach } of x.kpis) {
    const c = teamCell.get(k.id);
    if (!reach.team || !c) continue;
    const row = sum.addRow([k.shortName, scopeLabel(reach), c.target, c.actual, c.attainment, c.weight, c.status]);
    row.getCell(3).numFmt = fmtOf(k.unit);
    row.getCell(4).numFmt = fmtOf(k.unit);
    row.getCell(5).numFmt = "0%";
    row.getCell(6).numFmt = "0%";
    if (c.attainment !== null) {
      const t = toneOf(c.attainment, x.thresholds);
      row.getCell(7).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TONE_FILL[t] } };
      row.getCell(7).font = { bold: true, color: { argb: TONE_FONT[t] } };
    }
  }
  const score = sum.addRow(["Team score", "", "", "", x.team.score, "", x.team.rating ?? "No data"]);
  score.font = { bold: true };
  score.getCell(5).numFmt = "0%";
  [34, 18, 12, 12, 12, 10, 16].forEach((w, i) => (sum.getColumn(i + 1).width = w));
  return wb;
}

export function actualsFilename(config: WorkspaceConfig, period: Period): string {
  const slug = config.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "Team";
  return `ATLAS_TechFlow_${slug}_Team_Actuals_${ymd(period.start)}_to_${ymd(period.end)}.xlsx`;
}

export async function downloadActualsExcel(x: ActualsExport): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildActualsWorkbook(x).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), actualsFilename(x.config, x.period));
}
