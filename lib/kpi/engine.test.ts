import { describe, expect, it } from "vitest";
import { attainment, ratingOf, scoreSubject, statusOf } from "./engine";
import { itConfig } from "@/lib/config/it";
import { internalConfig } from "@/lib/config/internal";
import { defaultConfigState } from "@/lib/seed/defaults";
import type { KpiDef, WorkspaceConfig, WorkspaceState } from "@/lib/types";

describe("attainment rules", () => {
  it("caps at 100% and divides by target", () => {
    expect(attainment(5, 10, 0.5)).toBe(0.5);
    expect(attainment(20, 10, 0.5)).toBe(1);
  });
  it("weight 0 → N/A (null); no data → null", () => {
    expect(attainment(5, 10, 0)).toBeNull();
    expect(attainment(null, 10, 0.5)).toBeNull();
  });
  it("zero target → 1 if actual<=0 else 0", () => {
    expect(attainment(0, 0, 0.5)).toBe(1);
    expect(attainment(3, 0, 0.5)).toBe(0);
  });
});

describe("status + rating thresholds", () => {
  it("status bands", () => {
    const t = { green: 0.9, amber: 0.7 };
    expect(statusOf(0.95, 0.5, t)).toBe("On target");
    expect(statusOf(0.8, 0.5, t)).toBe("Watch");
    expect(statusOf(0.5, 0.5, t)).toBe("Below target");
    expect(statusOf(0.5, 0, t)).toBe("Not applicable");
    expect(statusOf(null, 0.5, t)).toBe("No data");
  });
  it("rating bands", () => {
    const t = { excellent: 0.9, good: 0.75, needsImprovement: 0.6 };
    expect(ratingOf(0.92, t)).toBe("Excellent");
    expect(ratingOf(0.8, t)).toBe("Good");
    expect(ratingOf(0.65, t)).toBe("Needs improvement");
    expect(ratingOf(0.4, t)).toBe("Critical focus");
    expect(ratingOf(null, t)).toBeNull();
  });
});

describe("score re-weighting when a KPI has no data", () => {
  const k1: KpiDef = {
    id: "k1",
    name: "A: one",
    shortName: "one",
    area: "A",
    unit: "ratio",
    measure: "",
    actual: () => 0.8,
  };
  const k2: KpiDef = {
    id: "k2",
    name: "A: two",
    shortName: "two",
    area: "A",
    unit: "ratio",
    measure: "",
    actual: () => null, // no data → excluded + re-weight
  };
  const cfg: WorkspaceConfig = { ...itConfig, kpis: [k1, k2], roleGroups: ["R"] };
  const state: WorkspaceState = {
    roster: [],
    records: {},
    config: {
      targets: { k1: { wholeTeam: 1, byRole: { R: 1 } }, k2: { wholeTeam: 1, byRole: { R: 1 } } },
      weights: { k1: { wholeTeam: 0.5, byRole: { R: 0.5 } }, k2: { wholeTeam: 0.5, byRole: { R: 0.5 } } },
      slaHours: {},
      ratingThresholds: { excellent: 0.9, good: 0.75, needsImprovement: 0.6 },
      statusThresholds: { green: 0.9, amber: 0.7 },
      lists: {},
    },
    reviews: [],
    period: { start: "2026-11-01", end: "2026-11-30" },
    scorecard: { memberId: "", reviewer: "", start: "2026-11-01", end: "2026-11-30" },
    trendFirstMonth: "2026-07-01",
  };

  it("re-weights across the KPI that has data", () => {
    const r = scoreSubject(
      cfg,
      state,
      "R",
      "Someone",
      { start: new Date("2026-11-01"), end: new Date("2026-11-30") },
      new Date("2027-01-01"),
    );
    // only k1 has data → score equals its attainment (0.8), not 0.4
    expect(r.score).toBeCloseTo(0.8, 6);
    expect(r.cells.find((c) => c.kpiId === "k2")?.attainment).toBeNull();
    expect(r.weakestKpiId).toBe("k1");
  });

  it("a KPI marked N/A for one person is left out of that person's score only", () => {
    const period = { start: new Date("2026-11-01"), end: new Date("2026-11-30") };
    const now = new Date("2027-01-01");
    const k2Data: KpiDef = { ...k2, actual: () => 0.4 };
    const both: WorkspaceConfig = { ...cfg, kpis: [k1, k2Data] };
    const roster = [
      { id: "m1", name: "Asha", title: "", roleGroup: "R" },
      { id: "m2", name: "Ben", title: "", roleGroup: "R" },
    ];
    const st: WorkspaceState = { ...state, roster, config: { ...state.config, memberNa: { m1: ["k2"] } } };
    const asha = scoreSubject(both, st, "R", "Asha", period, now);
    expect(asha.score).toBeCloseTo(0.8, 6);
    expect(asha.cells.find((c) => c.kpiId === "k2")?.attainment).toBeNull();
    const ben = scoreSubject(both, st, "R", "Ben", period, now);
    expect(ben.score).toBeCloseTo(0.6, 6);
  });
});

describe("default weight columns total 100%", () => {
  for (const cfg of [itConfig, internalConfig]) {
    it(`${cfg.id}: every role + whole team sums to 1`, () => {
      const state = defaultConfigState(cfg);
      const cols = ["wholeTeam", ...cfg.roleGroups];
      for (const col of cols) {
        let sum = 0;
        for (const kpi of cfg.kpis) {
          const w = state.weights[kpi.id];
          sum += col === "wholeTeam" ? w.wholeTeam : w.byRole[col];
        }
        expect(Math.round(sum * 10000) / 10000).toBe(1);
      }
    });
  }
});
