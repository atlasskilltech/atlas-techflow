import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { internalConfig } from "@/lib/config/internal";
import { emptyState } from "@/lib/seed/seed";
import { scoreSubject, teamScore } from "./engine";
import { ADDED_AREA, individualKpis, kpiReach, teamKpis, validateExtraKpi, withKpiSettings } from "./settings";
import { buildTargetsWorkbook } from "@/lib/export/targets";
import type { ExtraKpi, WorkspaceState } from "@/lib/types";

const hotfixes: ExtraKpi = {
  id: "x_hotfixes",
  name: "Hotfixes shipped",
  logKey: "releases",
  kind: "count",
  filterField: "releaseType",
  filterValues: ["Hotfix"],
  dateField: "releaseDate",
  byField: "releasedBy",
  target: 4,
};

function stateWith(extra: ExtraKpi[], names: Record<string, string> = {}): WorkspaceState {
  const s = emptyState(internalConfig);
  const rg = internalConfig.roleGroups[0];
  s.roster = [{ id: "m1", name: "Asha", title: "", roleGroup: rg }];
  s.records.releases = [
    { id: "r1", source: "manual", releaseDate: "2026-11-03", releasedBy: "Asha", releaseType: "Hotfix" },
    { id: "r2", source: "manual", releaseDate: "2026-11-09", releasedBy: "Asha", releaseType: "Minor" },
    { id: "r3", source: "manual", releaseDate: "2026-11-12", releasedBy: "Ravi", releaseType: "Hotfix" },
  ];
  s.config.extraKpis = extra;
  s.config.kpiNames = names;
  for (const k of extra) {
    s.config.targets[k.id] = { wholeTeam: k.target, byRole: { [rg]: k.target } };
    s.config.weights[k.id] = { wholeTeam: 0, byRole: { [rg]: 0.1 } }; // Individual only
  }
  return s;
}

const period = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) };

describe("withKpiSettings", () => {
  it("returns the team type unchanged when nothing is set", () => {
    expect(withKpiSettings(internalConfig, {})).toBe(internalConfig);
  });

  it("renames a KPI everywhere (short and full name) and keeps the same object for the same settings", () => {
    const id = internalConfig.kpis[0].id;
    const a = withKpiSettings(internalConfig, { kpiNames: { [id]: "Points done" } });
    expect(a.kpis[0].shortName).toBe("Points done");
    expect(a.kpis[0].name.endsWith("Points done")).toBe(true);
    expect(withKpiSettings(internalConfig, { kpiNames: { [id]: "Points done" } })).toBe(a);
  });

  it("adds a KPI that counts from a built-in log, in an 'Added KPIs' area", () => {
    const cfg = withKpiSettings(internalConfig, { extraKpis: [hotfixes] });
    const k = cfg.kpis.at(-1)!;
    expect(k).toMatchObject({ id: "x_hotfixes", shortName: "Hotfixes shipped", unit: "count", added: true, area: ADDED_AREA.key });
    expect(cfg.areas.some((a) => a.key === ADDED_AREA.key)).toBe(true);
  });

  it("scores an added KPI per person and for the team", () => {
    const s = stateWith([hotfixes]);
    const cfg = withKpiSettings(internalConfig, s.config);
    const me = scoreSubject(cfg, s, internalConfig.roleGroups[0], "Asha", period, new Date(2026, 11, 1));
    const cell = me.cells.find((c) => c.kpiId === "x_hotfixes")!;
    expect(cell.actual).toBe(1); // only Asha's hotfix
    expect(cell.status).not.toBe("Not applicable");
    const team = teamScore(cfg, s, period, new Date(2026, 11, 1));
    const tc = team.cells.find((c) => c.kpiId === "x_hotfixes")!;
    expect(tc.actual).toBe(2);
    expect(tc.status).toBe("Not applicable"); // switched on for individuals only
  });
});

describe("who a KPI is for", () => {
  it("follows the weights: Individual (a role) and / or Team (whole team)", () => {
    const s = stateWith([hotfixes]);
    const cfg = withKpiSettings(internalConfig, s.config);
    expect(kpiReach(s.config, "x_hotfixes", cfg.roleGroups)).toEqual({ team: false, individual: true });
    expect(individualKpis(cfg, s.config).map((k) => k.id)).toContain("x_hotfixes");
    expect(teamKpis(cfg, s.config).map((k) => k.id)).not.toContain("x_hotfixes");
  });
});

describe("validateExtraKpi", () => {
  it("needs a name, a real date and credit field, and no duplicate name", () => {
    expect(validateExtraKpi(hotfixes, internalConfig)).toBeNull();
    expect(validateExtraKpi({ ...hotfixes, name: " " }, internalConfig)).toMatch(/name/);
    expect(validateExtraKpi({ ...hotfixes, dateField: "nope" }, internalConfig)).toMatch(/date/);
    expect(validateExtraKpi({ ...hotfixes, name: internalConfig.kpis[0].shortName }, internalConfig)).toMatch(/already/);
    expect(validateExtraKpi({ ...hotfixes, kind: "percent", field: "outcome", values: [] }, internalConfig)).toMatch(/values/);
  });
});

describe("targets export", () => {
  it("has an overview plus one sheet for the whole team and each role, with added + renamed KPIs", async () => {
    const id = internalConfig.kpis[0].id;
    const s = stateWith([hotfixes], { [id]: "Points done" });
    const cfg = withKpiSettings(internalConfig, s.config);
    const wb = buildTargetsWorkbook(cfg, s.config);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await wb.xlsx.writeBuffer());
    const names: string[] = [];
    back.eachSheet((ws) => names.push(ws.name));
    expect(names[0]).toBe("All roles");
    expect(names[1]).toBe("Whole team");
    expect(names).toHaveLength(2 + internalConfig.roleGroups.length);
    const team = back.getWorksheet("Whole team")!;
    const kpiNames: string[] = [];
    team.eachRow((r, i) => i > 3 && kpiNames.push(String(r.getCell(2).value ?? "")));
    expect(kpiNames).toContain("Points done");
    expect(kpiNames).toContain("Hotfixes shipped");
    const hotfixRow = kpiNames.indexOf("Hotfixes shipped") + 4;
    expect(team.getRow(hotfixRow).getCell(5).value).toBe("No"); // not on for the whole team
  });
});
