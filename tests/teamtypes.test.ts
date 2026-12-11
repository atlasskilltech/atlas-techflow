import { describe, expect, it } from "vitest";
import { buildCustomConfig, validateDef, type TeamTypeDef } from "@/lib/teamtypes/def";
import { emptyState } from "@/lib/seed/seed";
import { scoreAllMembers, teamScore } from "@/lib/kpi/engine";
import { buildCustomWorkbook } from "@/lib/export/custom";
import { contextMetrics } from "@/lib/kpi/context";

const def: TeamTypeDef = {
  id: "tlab",
  name: "Lab Operations",
  tagline: "Computer labs",
  roleGroups: ["Lab Assistant"],
  logs: [
    {
      key: "visits",
      label: "Lab Visit Log",
      singular: "lab visit",
      fields: [
        { key: "status", label: "Status", type: "select", options: ["Done", "Pending"] },
        { key: "reported", label: "Reported at", type: "datetime" },
        { key: "fixed", label: "Fixed at", type: "datetime" },
        { key: "rating", label: "Rating", type: "rating" },
      ],
    },
  ],
  kpis: [
    { id: "k1", name: "Visits", logKey: "visits", kind: "count", target: 2 },
    { id: "k2", name: "% done", logKey: "visits", kind: "percent", field: "status", values: ["Done"], target: 0.5 },
    { id: "k3", name: "Fixed in 4h", logKey: "visits", kind: "within", startField: "reported", endField: "fixed", hours: 4, target: 0.5 },
    { id: "k4", name: "Avg rating", logKey: "visits", kind: "average", field: "rating", target: 4 },
    { id: "k5", name: "Done visits", logKey: "visits", kind: "count", filterField: "status", filterValues: ["Done"], target: 1 },
  ],
};

const PERIOD = { start: new Date("2026-11-01"), end: new Date("2026-11-30") };
const NOW = new Date("2026-12-01T12:00:00");

function state() {
  const cfg = buildCustomConfig(def);
  const st = emptyState(cfg);
  st.period = { start: "2026-11-01", end: "2026-11-30" };
  st.roster = [
    { id: "m1", name: "Asha", title: "", roleGroup: "Lab Assistant" },
    { id: "m2", name: "Ravi", title: "", roleGroup: "Lab Assistant" },
  ];
  st.records.visits = [
    { id: "1", source: "manual", date: "2026-11-03", by: "Asha", status: "Done", reported: "2026-11-03T09:00", fixed: "2026-11-03T10:00", rating: 5 },
    { id: "2", source: "manual", date: "2026-11-04", by: "Asha", status: "Pending", reported: "2026-11-04T09:00", fixed: "2026-11-04T19:00", rating: 3 },
    { id: "3", source: "manual", date: "2026-11-05", by: "Ravi", status: "Done", reported: "2026-11-05T09:00", fixed: "2026-11-05T12:00", rating: 4 },
    { id: "4", source: "manual", date: "2026-10-30", by: "Ravi", status: "Done", rating: 1 }, // outside the period
  ];
  return { cfg, st };
}

describe("Team Type Builder", () => {
  it("validates definitions", () => {
    expect(validateDef(def)).toBeNull();
    expect(validateDef({ ...def, kpis: [] })).toMatch(/KPI/);
    expect(validateDef({ ...def, kpis: [{ ...def.kpis[1], values: [] }] })).toMatch(/values/);
    expect(validateDef({ ...def, logs: [{ ...def.logs[0], fields: [{ key: "s", label: "S", type: "select", options: [] }] }] })).toMatch(/choice/);
  });

  it("builds a working config with fixed Date and Done-by fields", () => {
    const cfg = buildCustomConfig(def);
    expect(cfg.custom).toBe(true);
    expect(cfg.logs[0].fields.slice(0, 2).map((f) => f.key)).toEqual(["date", "by"]);
    expect(cfg.defaultLists.visits__status).toEqual(["Done", "Pending"]);
    const st = emptyState(cfg);
    expect(st.config.targets.k2.wholeTeam).toBe(0.5);
    expect(st.config.targets.k1.byRole["Lab Assistant"]).toBe(2);
  });

  it("computes each KPI kind per member and for the team", () => {
    const { cfg, st } = state();
    const rows = scoreAllMembers(cfg, st, PERIOD, NOW);
    const asha = Object.fromEntries(rows[0].cells.map((c) => [c.kpiId, c.actual]));
    expect(asha).toEqual({ k1: 2, k2: 0.5, k3: 0.5, k4: 4, k5: 1 });
    const team = Object.fromEntries(teamScore(cfg, st, PERIOD, NOW).cells.map((c) => [c.kpiId, c.actual]));
    expect(team.k1).toBe(3);
    expect(team.k2).toBeCloseTo(2 / 3);
    expect(team.k3).toBeCloseTo(2 / 3);
    expect(team.k4).toBe(4);
    expect(rows[0].score).not.toBeNull();
  });

  it("context metrics and Excel export work without a template", async () => {
    const { cfg, st } = state();
    const m = contextMetrics({ config: cfg, state: st, member: "Asha", start: PERIOD.start, end: PERIOD.end, today: NOW, now: NOW });
    expect(m).toEqual([{ label: "Lab Visit Log entries", display: "2" }]);
    const wb = buildCustomWorkbook(cfg, st, NOW);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Scorecard", "Lab Visit Log", "Team Roster", "KPI Targets"]);
    expect(wb.getWorksheet("Lab Visit Log")!.rowCount).toBe(5);
    expect((await wb.xlsx.writeBuffer()).byteLength).toBeGreaterThan(1000);
  });
});
