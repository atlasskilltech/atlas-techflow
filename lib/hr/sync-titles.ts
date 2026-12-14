/** Write HRMS designations onto every team's roster. SERVER-ONLY. */
import { allConfigs } from "@/lib/db/team-types";
import { listRoster, writeMember } from "@/lib/db/workspace";
import { getHrDirectory } from "./directory";
import { titleUpdates } from "./titles";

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
      for (const { member, title } of titleUpdates(await listRoster(cfg.id), dir)) {
        await writeMember(cfg.id, { ...member, title });
        changed += 1;
      }
    }
    return changed;
  } catch (err) {
    console.error("[hr-titles] could not update designations", err);
    return 0;
  }
}
