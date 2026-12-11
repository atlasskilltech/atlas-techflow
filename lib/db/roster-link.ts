/**
 * Put a login user on a workspace roster, linked by email. SERVER-ONLY.
 */
import { getWorkspaceConfig } from "@/lib/config";
import { defaultRoleGroup } from "@/lib/repo/ops";
import { emptyState } from "@/lib/seed/seed";
import { uid } from "@/lib/utils";
import { initWorkspace, insertMember, listRoster, writeMember } from "./workspace";

/** Returns true if a roster entry was added or linked. */
export async function addToRoster(workspace: string, user: { name: string; email: string }): Promise<boolean> {
  const cfg = getWorkspaceConfig(workspace);
  if (!cfg) return false;
  await initWorkspace(cfg.id, emptyState(cfg));
  const roster = await listRoster(cfg.id);
  const email = user.email.trim().toLowerCase();
  if (roster.some((m) => (m.email ?? "").toLowerCase() === email)) return false;
  const name = (user.name || email.split("@")[0]).trim();
  const sameName = roster.find((m) => m.name.trim().toLowerCase() === name.toLowerCase());
  if (sameName) {
    if (sameName.email) return false; // a different person already uses this name
    await writeMember(cfg.id, { ...sameName, email }); // link the existing entry
    return true;
  }
  await insertMember(cfg.id, { id: uid("m"), name, email, title: "", roleGroup: defaultRoleGroup(cfg) });
  return true;
}
