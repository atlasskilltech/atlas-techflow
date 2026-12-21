import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { internalConfig } from "@/lib/config/internal";
import { emptyState } from "@/lib/seed/seed";
import { scoreAllMembers } from "@/lib/kpi/engine";
import { individualKpis } from "@/lib/kpi/settings";
import { buildMatrixWorkbook, matrixFilename } from "./matrix";

function setup() {
  const s = emptyState(internalConfig);
  const [rg1, rg2] = internalConfig.roleGroups;
  s.roster = [
    { id: "m1", name: "Asha", title: "Backend", roleGroup: rg1 },
    { id: "m2", name: "Ravi", title: "", roleGroup: rg2 },
  ];
  s.records.releases = [{ id: "r1", source: "manual", releaseDate: "2026-11-03", releasedBy: "Asha", outcome: "Successful" }];
  const off = internalConfig.kpis[0].id;
  s.config.weights[off].byRole[rg2] = 0; // N/A for Ravi only
  const period = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) };
  const rows = scoreAllMembers(internalConfig, s, period, new Date(2026, 11, 1));
  return { s, period, rows, kpis: individualKpis(internalConfig, s.config), off };
}

async function reopen(wb: ExcelJS.Workbook) {
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  return back;
}

describe("productivity matrix export", () => {
  it("has the matrix (attainment) and actual vs target, one row per member shown", async () => {
    const { s, period, rows, kpis, off } = setup();
    const back = await reopen(
      buildMatrixWorkbook({ config: internalConfig, rows, kpis, period, thresholds: s.config.statusThresholds, filterNote: "Filtered (Search: a)" }),
    );
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Productivity Matrix", "Actual vs target"]);

    const ws = back.getWorksheet("Productivity Matrix")!;
    expect(String(ws.getCell(2, 1).value)).toContain("Filtered (Search: a)");
    const head = ws.getRow(4);
    expect(head.getCell(1).value).toBe("Team member");
    expect(head.getCell(3).value).toBe(internalConfig.kpis.find((k) => k.id === off)!.shortName);
    expect(head.getCell(3 + kpis.length).value).toBe("Score");
    expect(ws.getCell(5, 1).value).toBe("Asha");
    expect(ws.getCell(6, 1).value).toBe("Ravi");
    expect(ws.getCell(6, 3).value).toBe("N/A"); // off for Ravi's role

    const av = back.getWorksheet("Actual vs target")!;
    expect(av.getCell(5, 3).value).toBe("Actual");
    expect(av.getCell(5, 4).value).toBe("Target");
    expect(av.getCell(7, 3).value).toBe("N/A");
  });

  it("only exports the rows it is given (the filtered list)", async () => {
    const { s, period, rows, kpis } = setup();
    const back = await reopen(buildMatrixWorkbook({ config: internalConfig, rows: rows.slice(1), kpis, period, thresholds: s.config.statusThresholds }));
    const ws = back.getWorksheet("Productivity Matrix")!;
    expect(ws.getCell(5, 1).value).toBe("Ravi");
    expect(ws.getCell(6, 1).value).not.toBe("Asha");
  });

  it("names the file after the team and the period", () => {
    expect(matrixFilename(internalConfig, setup().period)).toMatch(/_Productivity_Matrix_2026-11-01_to_2026-11-30\.xlsx$/);
  });
});
