/**
 * Excel export: loads the matching workbook template and writes the app's data
 * into the yellow input cells only, leaving formulas, styling, validations and
 * conditional formatting intact. Uses ExcelJS, fully client-side.
 */
import ExcelJS from "exceljs";
import type { LogDef, LogValue, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { toDate } from "@/lib/utils";
import { buildCustomWorkbook } from "./custom";

const TEMPLATE_FILE: Record<string, string> = {
  it: "IT_Team_Productivity_Scorecard.xlsx",
  internal: "Internal_Tech_Team_Productivity_Scorecard.xlsx",
};

/** Lists sheet column (1-based) → list key, per workbook. */
const LIST_COLUMNS: Record<string, Record<number, string>> = {
  it: { 1: "ticketCategory", 2: "channel", 3: "yesNo", 4: "lifecycleType", 5: "assetType", 6: "assetStatus" },
  internal: {
    1: "platform",
    2: "department",
    3: "workType",
    4: "releaseType",
    5: "releaseOutcome",
    6: "rootCause",
    7: "yesNo",
  },
};

/** KPI Targets column layout per workbook. */
const TARGET_LAYOUT: Record<string, { targetWhole: number; targetRole: number; weightWhole: number; weightRole: number }> = {
  it: { targetWhole: 3, targetRole: 4, weightWhole: 8, weightRole: 9 },
  internal: { targetWhole: 3, targetRole: 4, weightWhole: 14, weightRole: 15 },
};

const DATA_START = 6;
const ROSTER_START = 8;

type Cell = ExcelJS.Cell;

function setInput(cell: Cell, field: LogDef["fields"][number], value: LogValue | undefined) {
  if (value === null || value === undefined || value === "") {
    cell.value = null;
    return;
  }
  if (field.type === "date" || field.type === "datetime") {
    const d = toDate(value);
    cell.value = d ?? null;
  } else if (field.type === "number" || field.type === "rating") {
    cell.value = typeof value === "number" ? value : Number(value);
  } else {
    cell.value = String(value);
  }
}

function writeLog(ws: ExcelJS.Worksheet, log: LogDef, records: WorkspaceState["records"][string]) {
  // App-only fields have no column in the workbook template.
  const fields = log.fields.filter((f) => !f.appOnly);
  const inputCount = fields.length;
  const lastRow = Math.max(ws.rowCount, DATA_START + records.length - 1);
  // Clear all input cells (removes example rows); formula/auto columns untouched.
  for (let r = DATA_START; r <= lastRow; r++) {
    for (let c = 1; c <= inputCount; c++) {
      ws.getCell(r, c).value = null;
    }
  }
  records.forEach((rec, i) => {
    const row = DATA_START + i;
    fields.forEach((f, ci) => setInput(ws.getCell(row, ci + 1), f, rec[f.key]));
  });
}

function writeRoster(ws: ExcelJS.Worksheet, config: WorkspaceConfig, state: WorkspaceState) {
  const cols = config.rosterHasShift ? 5 : 4;
  const lastRow = Math.max(ws.rowCount, ROSTER_START + state.roster.length - 1);
  for (let r = ROSTER_START; r <= lastRow; r++) {
    for (let c = 1; c <= cols; c++) ws.getCell(r, c).value = null;
  }
  state.roster.forEach((m, i) => {
    const row = ROSTER_START + i;
    ws.getCell(row, 1).value = m.name || null;
    ws.getCell(row, 2).value = m.title || null;
    ws.getCell(row, 3).value = m.roleGroup || null;
    if (config.rosterHasShift) {
      ws.getCell(row, 4).value = m.shiftArea || null;
      ws.getCell(row, 5).value = m.notes || null;
    } else {
      ws.getCell(row, 4).value = m.notes || null;
    }
  });
}

function writeTargets(ws: ExcelJS.Worksheet, config: WorkspaceConfig, state: WorkspaceState) {
  const layout = TARGET_LAYOUT[config.id];
  // Only the team type's own KPIs have rows in the workbook template.
  config.kpis.filter((kpi) => !kpi.added).forEach((kpi, k) => {
    const row = 4 + k;
    const t = state.config.targets[kpi.id];
    const w = state.config.weights[kpi.id];
    ws.getCell(row, layout.targetWhole).value = t.wholeTeam;
    ws.getCell(row, layout.weightWhole).value = w.wholeTeam;
    config.roleGroups.forEach((rg, i) => {
      ws.getCell(row, layout.targetRole + i).value = t.byRole[rg] ?? 0;
      ws.getCell(row, layout.weightRole + i).value = w.byRole[rg] ?? 0;
    });
  });
  // rating thresholds + status thresholds
  ws.getCell(17, 2).value = state.config.ratingThresholds.excellent;
  ws.getCell(18, 2).value = state.config.ratingThresholds.good;
  ws.getCell(19, 2).value = state.config.ratingThresholds.needsImprovement;
  ws.getCell(23, 2).value = state.config.statusThresholds.green;
  ws.getCell(24, 2).value = state.config.statusThresholds.amber;
  // SLA hours (rows 28..31 in A28:A31 order)
  const slaKeys = Object.keys(config.defaultSlaHours);
  slaKeys.forEach((key, i) => {
    ws.getCell(28 + i, 2).value = state.config.slaHours[key] ?? config.defaultSlaHours[key];
  });
}

function writeLists(ws: ExcelJS.Worksheet, config: WorkspaceConfig, state: WorkspaceState) {
  const map = LIST_COLUMNS[config.id];
  const lastRow = ws.rowCount;
  for (const [colStr, listKey] of Object.entries(map)) {
    const col = Number(colStr);
    for (let r = 2; r <= lastRow; r++) ws.getCell(r, col).value = null;
    const items = state.config.lists[listKey] ?? [];
    items.forEach((item, i) => {
      ws.getCell(2 + i, col).value = item;
    });
  }
}

function writePeriods(wb: ExcelJS.Workbook, config: WorkspaceConfig, state: WorkspaceState) {
  const pm = wb.getWorksheet("Productivity Matrix");
  if (pm) {
    pm.getCell(3, 2).value = toDate(state.period.start);
    pm.getCell(4, 2).value = toDate(state.period.end);
  }
  const sc = wb.getWorksheet("Individual Scorecard");
  if (sc) {
    const member = state.roster.find((m) => m.id === state.scorecard.memberId);
    sc.getCell(3, 2).value = member?.name ?? null;
    sc.getCell(5, 2).value = state.scorecard.reviewer || null;
    sc.getCell(3, 5).value = toDate(state.scorecard.start);
    sc.getCell(4, 5).value = toDate(state.scorecard.end);
  }
  const tt = wb.getWorksheet("Team Trend");
  if (tt) tt.getCell(3, 2).value = toDate(state.trendFirstMonth);
  const it = wb.getWorksheet("Individual Trend");
  if (it) it.getCell(3, 2).value = toDate(state.trendFirstMonth);
}

/** Load the template and return an ExcelJS workbook filled with the app's data. */
export async function buildWorkbook(
  config: WorkspaceConfig,
  state: WorkspaceState,
  loadTemplate: (file: string) => Promise<ArrayBuffer>,
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  const buf = await loadTemplate(TEMPLATE_FILE[config.id]);
  await wb.xlsx.load(buf);

  for (const log of config.logs) {
    const ws = wb.getWorksheet(log.sheet);
    if (ws) writeLog(ws, log, state.records[log.key] ?? []);
  }
  const roster = wb.getWorksheet("Team Roster");
  if (roster) writeRoster(roster, config, state);
  const targets = wb.getWorksheet("KPI Targets");
  if (targets) writeTargets(targets, config, state);
  const lists = wb.getWorksheet("Lists");
  if (lists) writeLists(lists, config, state);
  writePeriods(wb, config, state);

  return wb;
}

export function exportFilename(config: WorkspaceConfig): string {
  const date = new Date().toISOString().slice(0, 10);
  const slug =
    config.id === "it"
      ? "IT_Team"
      : config.id === "internal"
        ? "Internal_Tech_Team"
        : config.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "Team";
  return `ATLAS_TechFlow_${slug}_Scorecard_${date}.xlsx`;
}

/** Browser: fetch the template from /public/templates. */
async function fetchTemplate(file: string): Promise<ArrayBuffer> {
  const res = await fetch(`/templates/${file}`);
  if (!res.ok) throw new Error(`Could not load template ${file}`);
  return res.arrayBuffer();
}

export async function workspaceBlob(config: WorkspaceConfig, state: WorkspaceState): Promise<Blob> {
  const wb = config.custom ? buildCustomWorkbook(config, state) : await buildWorkbook(config, state, fetchTemplate);
  const out = await wb.xlsx.writeBuffer();
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadWorkspaceExcel(config: WorkspaceConfig, state: WorkspaceState): Promise<void> {
  const blob = await workspaceBlob(config, state);
  triggerDownload(blob, exportFilename(config));
}
