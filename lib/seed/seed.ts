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
  // Builder team types start on the current month; built-in ones keep the workbook period.
  const period = cfg.custom ? currentMonth() : { ...DEMO_PERIOD };
  return {
    roster: [],
    records,
    config: defaultConfigState(cfg),
    reviews: [],
    period,
    scorecard: { memberId: "", reviewer: "", start: period.start, end: period.end },
    trendFirstMonth: cfg.custom ? monthsBack(5) : DEMO_TREND_FIRST_MONTH,
  };
}

/** First day of the month n months ago, "YYYY-MM-01". */
function monthsBack(n: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function currentMonth(now = new Date()): { start: string; end: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const last = new Date(y, m, 0).getDate();
  return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(last)}` };
}

export async function seedWorkspace(cfg: WorkspaceConfig): Promise<WorkspaceState> {
  const raw = await fetchSeed(cfg.id);
  return buildSeedState(cfg, raw);
}
