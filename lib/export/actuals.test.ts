import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { internalConfig } from "@/lib/config/internal";
import { emptyState } from "@/lib/seed/seed";
import { scoreAllMembers, teamScore } from "@/lib/kpi/engine";
import { kpiReach } from "@/lib/kpi/settings";
import { actualsFilename, buildActualsWorkbook } from "./actuals";

function setup() {
  const s = emptyState(internalConfig);
  const [rg1, rg2] = internalConfig.roleGroups;
  s.roster = [
    { id: "m1", name: "Asha", title: "Backend", roleGroup: rg1 },
    { id: "m2", name: "Ravi", title: "", roleGroup: rg2 },
  ];
  s.records.releases = [
    { id: "r1", source: "manual", releaseDate: "2026-11-03", releasedBy: "Asha", outcome: "Successful" },
    { id: "r2", source: "manual", releaseDate: "2026-11-05", releasedBy: "Ravi", outcome: "Successful" },
  ];
  const first = internalConfig.kpis[0].id;
  s.config.weights[first].byRole[rg2] = 0; // N/A for Ravi only
  const period = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) };
  const now = new Date(2026, 11, 1);
  const kpis = internalConfig.kpis
    .map((k) => ({ k, reach: kpiReach(s.config, k.id, internalConfig.roleGroups) }))
    .filter((x) => x.reach.team || x.reach.individual);
  return {
    config: internalConfig,
    rows: scoreAllMembers(internalConfig, s, period, now),
    team: teamScore(internalConfig, s, period, now),
    kpis,
    targets: Object.fromEntries(kpis.map(({ k }) => [k.id, s.config.targets[k.id].wholeTeam])),
    period,
    thresholds: s.config.statusThresholds,
  };
}

async function reopen(wb: ExcelJS.Workbook) {
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  return back;
}

describe("team actuals export", () => {
  it("has the page's table (target row, members, whole-team row) and a whole-team sheet", async () => {
    const x = setup();
    const back = await reopen(buildActualsWorkbook(x));
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names).toEqual(["Team Actuals", "Whole team"]);

    const ws = back.getWorksheet("Team Actuals")!;
    expect(ws.getCell(4, 1).value).toBe("Team member");
    expect(ws.getCell(4, 3).value).toBe(internalConfig.kpis[0].shortName);
    expect(ws.getCell(6, 1).value).toBe("Whole-team target");
    expect(ws.getCell(7, 1).value).toBe("Asha");
    expect(ws.getCell(8, 1).value).toBe("Ravi");
    expect(ws.getCell(8, 3).value).toBe("N/A");
    expect(ws.getCell(9, 1).value).toBe("Whole team");

    const releases = x.kpis.findIndex(({ k }) => k.id === "in_releases");
    expect(releases).toBeGreaterThanOrEqual(0);
    expect(ws.getCell(7, 3 + releases).value).toBe(1); // Asha's release
    expect(ws.getCell(9, 3 + releases).value).toBe(2); // the whole team's

    const team = back.getWorksheet("Whole team")!;
    expect(team.getCell(4, 1).value).toBe("KPI");
    const col: string[] = [];
    team.eachRow((r) => col.push(String(r.getCell(1).value ?? "")));
    expect(col).toContain("Team score");
  });

  it("names the file after the team and the period", () => {
    expect(actualsFilename(internalConfig, setup().period)).toMatch(/_Team_Actuals_2026-11-01_to_2026-11-30\.xlsx$/);
  });
});
