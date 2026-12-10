/** Builds the initial demo state for a workspace from /public/seed JSON + defaults. */
import type { LogRecord, Member, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { defaultConfigState } from "./defaults";

/** Demo period defaults — the seed data spans Jul–Nov 2026. */
export const DEMO_PERIOD = { start: "2026-11-01", end: "2026-11-30" };
export const DEMO_TREND_FIRST_MONTH = "2026-07-01";

interface RawSeed {
  roster: Member[];
  [logKey: string]: unknown;
}

export async function fetchSeed(workspace: string): Promise<RawSeed> {
  const res = await fetch(`/seed/${workspace}.json`, { cache: "force-cache" });
  if (!res.ok) throw new Error(`Failed to load seed data for ${workspace}`);
  return (await res.json()) as RawSeed;
}

/** Build state from demo seed JSON. Used by tests and the Excel export fallback. */
export function buildSeedState(cfg: WorkspaceConfig, raw: RawSeed): WorkspaceState {
  const records: Record<string, LogRecord[]> = {};
  for (const log of cfg.logs) {
    const rows = (raw[log.key] as LogRecord[] | undefined) ?? [];
    records[log.key] = rows.map((row, i) => {
      // Demo: mark ~1/3 of the primary "projects" log as Claude-managed.
      const source = log.key === cfg.projectLogKey && i % 3 === 0 ? "claude" : "manual";
      return { ...row, source };
    });
  }

  const roster = (raw.roster ?? []).map((m) => ({ ...m }));
  const firstMemberId = roster[0]?.id ?? "";

  return {
    roster,
    records,
    config: defaultConfigState(cfg),
    reviews: [],
    period: { ...DEMO_PERIOD },
    scorecard: {
      memberId: firstMemberId,
      reviewer: "",
      start: DEMO_PERIOD.start,
      end: DEMO_PERIOD.end,
    },
    trendFirstMonth: DEMO_TREND_FIRST_MONTH,
  };
}

/**
 * EMPTY initial state for a fresh workspace — no demo roster or records. This is
 * what the live app seeds a brand-new workspace with; real data is added through
 * the app. Only the editable config defaults are included so the app is usable.
 */
export function emptyState(cfg: WorkspaceConfig): WorkspaceState {
  const records: Record<string, LogRecord[]> = {};
  for (const log of cfg.logs) records[log.key] = [];
  return {
    roster: [],
    records,
    config: defaultConfigState(cfg),
    reviews: [],
    period: { ...DEMO_PERIOD },
    scorecard: { memberId: "", reviewer: "", start: DEMO_PERIOD.start, end: DEMO_PERIOD.end },
    trendFirstMonth: DEMO_TREND_FIRST_MONTH,
  };
}

export async function seedWorkspace(cfg: WorkspaceConfig): Promise<WorkspaceState> {
  const raw = await fetchSeed(cfg.id);
  return buildSeedState(cfg, raw);
}
