/** Write HRMS designations onto every team's roster. SERVER-ONLY. */
import { allConfigs } from "@/lib/db/team-types";
import { listRoster, writeMember } from "@/lib/db/workspace";
import { getHrDirectory } from "./directory";
import { titleUpdates } from "./titles";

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
