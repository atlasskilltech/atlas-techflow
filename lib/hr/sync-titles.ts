/** Write HRMS designations onto every team's roster. SERVER-ONLY. */
import { allConfigs } from "@/lib/db/team-types";
import { listRoster, writeMember } from "@/lib/db/workspace";
import { getHrDirectory } from "./directory";
import { planTitleSync } from "./titles";

const REFRESH_MS = 10 * 60_000;
let lastRun = 0;
let inFlight: Promise<number> | null = null;

/**
 * Bring designations up to date when a team is opened, at most once every 10
 * minutes per process — so the roster never waits on a portal sync running.
 * Never throws.
 */
export async function refreshRosterTitles(): Promise<number> {
  if (inFlight) return inFlight;
  if (Date.now() - lastRun < REFRESH_MS) return 0;
  lastRun = Date.now();
  inFlight = syncRosterTitles().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Returns how many roster entries changed. Never throws. */
export async function syncRosterTitles(): Promise<number> {
  try {
    const dir = await getHrDirectory();
    if (!dir) return 0;
    let changed = 0;
    for (const cfg of await allConfigs()) {
      const roster = await listRoster(cfg.id);
      const byId = new Map(roster.map((m) => [m.id, m]));
      for (const row of planTitleSync(roster, dir, cfg.roleGroups)) {
        const member = byId.get(row.memberId);
        if (!row.change || !member) continue;
        await writeMember(cfg.id, { ...member, title: row.newTitle, roleGroup: row.newTargetRole });
        changed += 1;
      }
    }
    return changed;
  } catch (err) {
    console.error("[hr-titles] could not update designations", err);
    return 0;
  }
}
