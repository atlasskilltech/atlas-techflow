/**
 * "Export" on KPI Targets & Settings: the targets and weights for the whole
 * team and for every role, one Excel file. Built from scratch with ExcelJS
 * (client-side), so added and renamed KPIs are included as they are shown.
 */
import ExcelJS from "exceljs";
import { istDay } from "@/lib/utils";
import type { ConfigState, KpiDef, WorkspaceConfig } from "@/lib/types";

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
const UNIT: Record<KpiDef["unit"], string> = { ratio: "%", rating: "/ 5", count: "per month" };

type Grids = Pick<ConfigState, "targets" | "weights">;

const valueOf = (g: Grids["targets"], kpiId: string, col: string) => {
  const t = g[kpiId];
  return t ? (col === "wholeTeam" ? t.wholeTeam : (t.byRole[col] ?? 0)) : 0;
};

function header(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = HEAD_FILL;
    c.alignment = { vertical: "middle", wrapText: true };
  });
  row.height = 22;
}

function sheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Sheet";
  const start = base;
  let n = 2;
  while (used.has(base.toLowerCase())) base = `${start.slice(0, 27)} (${n++})`;
  used.add(base.toLowerCase());
  return base;
}

/** A target as the person reads it: ratios as a percentage number (90), the rest as is. */
const shown = (k: KpiDef, v: number) => (k.unit === "ratio" ? Math.round(v * 100 * 10000) / 10000 : v);

/** One sheet per column ("Whole team", then each role) + an "All roles" overview first. */
export function buildTargetsWorkbook(config: WorkspaceConfig, grids: Grids): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ATLAS TechFlow";
  const used = new Set<string>();
  const columns = ["wholeTeam", ...config.roleGroups];
  const label = (c: string) => (c === "wholeTeam" ? "Whole team" : c);
  const areaLabel = new Map(config.areas.map((a) => [a.key, a.label]));
  const logLabel = new Map(config.logs.map((l) => [l.key, l.label]));

  // Overview: every KPI × every column, target and weight side by side.
  const all = wb.addWorksheet(sheetName("All roles", used), { views: [{ state: "frozen", xSplit: 2, ySplit: 2 }] });
  const top = all.addRow(["", "", ...columns.flatMap((c) => [label(c), ""])]);
  columns.forEach((_, i) => all.mergeCells(1, 3 + i * 2, 1, 4 + i * 2));
  header(top);
  header(all.addRow(["KPI", "Unit", ...columns.flatMap(() => ["Target", "Weight"])]));
  for (const k of config.kpis) {
    const row = all.addRow([
      k.shortName,
      UNIT[k.unit],
      ...columns.flatMap((c) => {
        const w = valueOf(grids.weights, k.id, c);
        return w > 0 ? [shown(k, valueOf(grids.targets, k.id, c)), w] : ["N/A", 0];
      }),
    ]);
    columns.forEach((_, i) => (row.getCell(4 + i * 2).numFmt = "0%"));
  }
  const totals = all.addRow([
    "Weights total",
    "",
    ...columns.flatMap((c) => ["", config.kpis.reduce((s, k) => s + valueOf(grids.weights, k.id, c), 0)]),
  ]);
  totals.font = { bold: true };
  columns.forEach((_, i) => (totals.getCell(4 + i * 2).numFmt = "0%"));
  all.getColumn(1).width = 34;
  all.getColumn(2).width = 11;
  columns.forEach((_, i) => {
    all.getColumn(3 + i * 2).width = 12;
    all.getColumn(4 + i * 2).width = 9;
  });

  // One sheet per column, laid out like the table on the page.
  for (const c of columns) {
    const ws = wb.addWorksheet(sheetName(label(c), used), { views: [{ state: "frozen", ySplit: 3 }] });
    ws.addRow([label(c)]).font = { bold: true, size: 14 };
    ws.addRow([
      c === "wholeTeam"
        ? "Targets for the team as a whole, per month (Dashboard, Team Actuals)."
        : "Targets per person in this role, per month (Productivity Matrix, Scorecard).",
    ]).font = { italic: true, color: { argb: "FF6B7280" } };
    header(ws.addRow(["#", "KPI", "Area", "Logged in", "Applies", "Target", "Unit", "Weight"]));
    config.kpis.forEach((k, i) => {
      const w = valueOf(grids.weights, k.id, c);
      const row = ws.addRow([
        i + 1,
        k.shortName,
        areaLabel.get(k.area) ?? k.area,
        (k.source && logLabel.get(k.source.log)) ?? "",
        w > 0 ? "Yes" : "No",
        shown(k, valueOf(grids.targets, k.id, c)),
        UNIT[k.unit],
        w,
      ]);
      row.getCell(8).numFmt = "0%";
      if (w === 0) row.font = { color: { argb: "FF9CA3AF" } };
    });
    const total = ws.addRow(["", "Weights total", "", "", "", "", "", config.kpis.reduce((s, k) => s + valueOf(grids.weights, k.id, c), 0)]);
    total.font = { bold: true };
    total.getCell(8).numFmt = "0%";
    [5, 34, 26, 22, 9, 10, 11, 9].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  }
  return wb;
}

export function targetsFilename(config: WorkspaceConfig, date = new Date()): string {
  const slug = config.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "Team";
  return `ATLAS_TechFlow_${slug}_KPI_Targets_${istDay(date)}.xlsx`;
}

export async function downloadTargetsExcel(config: WorkspaceConfig, grids: Grids): Promise<void> {
  const { triggerDownload } = await import("./excel");
  const buf = await buildTargetsWorkbook(config, grids).xlsx.writeBuffer();
  triggerDownload(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), targetsFilename(config));
}
