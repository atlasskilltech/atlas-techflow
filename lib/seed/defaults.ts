/** Default targets, weights, SLA hours and thresholds from the two workbooks. */
import type { ConfigState, KpiTargets, WorkspaceConfig } from "@/lib/types";
import { itConfig } from "@/lib/config/it";
import { internalConfig } from "@/lib/config/internal";

/** Each row: [wholeTeam, ...byRoleInConfigOrder]. Row order matches config.kpis. */
const IT_TARGETS: number[][] = [
  [350, 60, 150, 200, 80], // tickets resolved
  [0.9, 0.9, 0.9, 0.9, 0.9], // within SLA
  [0.7, 0.7, 0.7, 0.7, 0.7], // FCR
  [0.95, 0.95, 0.95, 0.95, 0.95], // no reopen
  [4.3, 4.3, 4.3, 4.3, 4.3], // satisfaction
  [0.9, 0.9, 0.9, 0.9, 0.9], // net & wifi SLA
  [0.95, 0.95, 0.95, 0.95, 0.95], // accounts SLA
  [0.95, 0.95, 0.95, 0.95, 0.95], // onboarding on time
  [120, 30, 50, 60, 20], // assets verified
  [1, 1, 1, 1, 1], // AV coverage
];
const IT_WEIGHTS: number[][] = [
  [0.1, 0.05, 0.1, 0.15, 0.05],
  [0.15, 0.1, 0.15, 0.2, 0.1],
  [0.08, 0.05, 0.1, 0.1, 0.05],
  [0.06, 0.05, 0.05, 0.1, 0.05],
  [0.08, 0.05, 0.1, 0.15, 0.05],
  [0.1, 0.15, 0.1, 0, 0.45],
  [0.1, 0.15, 0.1, 0, 0],
  [0.1, 0.15, 0.1, 0.05, 0],
  [0.1, 0.1, 0.1, 0.15, 0.1],
  [0.13, 0.15, 0.1, 0.1, 0.15],
];

const IN_TARGETS: number[][] = [
  [300, 40, 30, 30, 15, 30, 25, 30, 30, 15, 15], // story points
  [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9], // on time
  [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9], // first time right
  [4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2], // stakeholder
  [20, 3, 2, 2, 2, 2, 0, 3, 3, 2, 3], // releases
  [0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95], // release success
  [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9], // bugs within SLA
  [120, 20, 20, 12, 5, 12, 5, 15, 15, 15, 8], // bugs resolved
  [0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995, 0.995], // uptime
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], // compliance
];
const IN_WEIGHTS: number[][] = [
  [0.12, 0.2, 0.25, 0.2, 0.05, 0.2, 0.3, 0.2, 0.2, 0.1, 0.05],
  [0.12, 0.15, 0.15, 0.15, 0.15, 0.15, 0.25, 0.15, 0.15, 0.2, 0.1],
  [0.08, 0.1, 0.15, 0.1, 0.05, 0.1, 0.15, 0.1, 0.1, 0.05, 0],
  [0.08, 0.05, 0.05, 0.05, 0.1, 0.05, 0.3, 0.1, 0.1, 0.15, 0.05],
  [0.08, 0.1, 0.05, 0.15, 0.1, 0.15, 0, 0.1, 0.1, 0.05, 0.1],
  [0.1, 0.1, 0.05, 0.1, 0.15, 0.1, 0, 0.1, 0.1, 0.05, 0.15],
  [0.12, 0.15, 0.15, 0.15, 0.1, 0.15, 0, 0.15, 0.15, 0.2, 0.1],
  [0.08, 0.1, 0.15, 0.1, 0, 0.1, 0, 0.1, 0.1, 0.1, 0.05],
  [0.12, 0, 0, 0, 0.15, 0, 0, 0, 0, 0.05, 0.2],
  [0.1, 0.05, 0, 0, 0.15, 0, 0, 0, 0, 0.05, 0.2],
];

function buildTargets(cfg: WorkspaceConfig, table: number[][]): Record<string, KpiTargets> {
  const out: Record<string, KpiTargets> = {};
  cfg.kpis.forEach((kpi, k) => {
    const row = table[k];
    const byRole: Record<string, number> = {};
    cfg.roleGroups.forEach((rg, i) => {
      byRole[rg] = row[i + 1] ?? 0;
    });
    out[kpi.id] = { wholeTeam: row[0], byRole };
  });
  return out;
}

/** Custom team types: the builder's target for everyone, and equal weights. */
function customTables(cfg: WorkspaceConfig): { targets: number[][]; weights: number[][] } {
  const cols = cfg.roleGroups.length + 1;
  const w = cfg.kpis.length ? Math.round((1 / cfg.kpis.length) * 1000) / 1000 : 0;
  return {
    targets: cfg.kpis.map((k) => Array(cols).fill(k.defaultTarget ?? 0)),
    weights: cfg.kpis.map(() => Array(cols).fill(w)),
  };
}

export function defaultConfigState(cfg: WorkspaceConfig): ConfigState {
  const isIt = cfg.id === "it";
  const custom = cfg.custom ? customTables(cfg) : null;
  return {
    targets: buildTargets(cfg, custom ? custom.targets : isIt ? IT_TARGETS : IN_TARGETS),
    weights: buildTargets(cfg, custom ? custom.weights : isIt ? IT_WEIGHTS : IN_WEIGHTS),
    slaHours: { ...cfg.defaultSlaHours },
    ...(cfg.defaultStoryPoints ? { storyPointDefaults: { ...cfg.defaultStoryPoints } } : {}),
    ...(cfg.defaultTurnaroundDays ? { turnaroundDays: { ...cfg.defaultTurnaroundDays } } : {}),
    ratingThresholds: { excellent: 0.9, good: 0.75, needsImprovement: 0.6 },
    statusThresholds: { green: 0.9, amber: 0.7 },
    lists: structuredClone(cfg.defaultLists),
  };
}

export { itConfig, internalConfig };
