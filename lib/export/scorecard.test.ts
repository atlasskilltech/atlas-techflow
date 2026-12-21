import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { internalConfig } from "@/lib/config/internal";
import { emptyState } from "@/lib/seed/seed";
import { buildScorecardWorkbook, scorecardFilename } from "./scorecard";
import type { WorkspaceState } from "@/lib/types";

function state(): WorkspaceState {
  const s = emptyState(internalConfig);
  const rg = internalConfig.roleGroups[0];
  s.roster = [
    { id: "m1", name: "Asha", title: "Backend", roleGroup: rg },
    { id: "m2", name: "Ravi", title: "", roleGroup: rg },
  ];
  s.records.releases = [
    { id: "r1", source: "manual", releaseDate: "2026-11-03", releasedBy: "Asha", outcome: "Successful" },
  ];
  s.reviews = [
    { id: "v1", memberId: "m1", periodStart: "2026-11-01", periodEnd: "2026-11-30", strengths: "Ships fast", improve: "", actions: "", focus: "", comments: "", reviewer: "Lead", updatedAt: "" },
  ];
  // one KPI off for the role: it must not be exported
  s.config.weights[internalConfig.kpis[0].id].byRole[rg] = 0;
  return s;
}

const base = (s: WorkspaceState) => ({
  config: internalConfig,
  state: s,
  period: { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) },
  periodKey: { start: "2026-11-01", end: "2026-11-30" },
  reviewer: "",
  now: new Date(2026, 11, 1),
});

async function reopen(wb: ExcelJS.Workbook) {
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  return back;
}

const column = (ws: ExcelJS.Worksheet, col: number) => {
  const out: string[] = [];
  ws.eachRow((r) => out.push(String(r.getCell(col).value ?? "")));
  return out;
};

describe("scorecard export", () => {
  it("one member: one sheet with score, switched-on KPIs, context metrics and review notes", async () => {
    const s = state();
    const back = await reopen(buildScorecardWorkbook({ ...base(s), members: [s.roster[0]] }));
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Asha"]);
    const ws = back.getWorksheet("Asha")!;
    const a = column(ws, 1);
    expect(a[0]).toBe("Individual Scorecard — Asha");
    expect(a).toContain("KPI detail");
    expect(a).toContain("Context metrics (not scored)");
    expect(a).not.toContain(internalConfig.kpis[0].shortName); // off for the role
    expect(a).toContain(internalConfig.kpis[1].shortName);
    expect(column(ws, 2)).toContain("Ships fast");
    expect(column(ws, 2)).toContain("Lead"); // reviewer from the saved review
  });

  it("everyone: an overview first, then one sheet per member", async () => {
    const s = state();
    const back = await reopen(buildScorecardWorkbook({ ...base(s), members: s.roster }));
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Overview", "Asha", "Ravi"]);
    expect(column(back.getWorksheet("Overview")!, 1)).toEqual(expect.arrayContaining(["Asha", "Ravi"]));
  });

  it("names the file after the team, the person and the period", () => {
    expect(scorecardFilename(internalConfig, "Asha K", base(state()).period)).toMatch(/_Scorecard_Asha_K_2026-11-01_to_2026-11-30\.xlsx$/);
  });
});
