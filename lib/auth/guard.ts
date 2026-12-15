/**
 * Server-side current-user helper for Route Handlers. SERVER-ONLY.
 * Re-reads the user from the DB so role changes and deletions take effect
 * immediately (a stale cookie can't keep elevated access).
 */
import { findById, updateUser } from "@/lib/db/users";
import { memberByEmail } from "@/lib/db/workspace";
import { ensureTeams } from "@/lib/db/teams";
import { allConfigs, defaultTypeId } from "@/lib/db/team-types";
import { readSession } from "./session";
import type { User } from "./types";
import { isAdmin } from "@/lib/auth/roles";

export async function currentUser(): Promise<User | null> {
  const session = await readSession();
  if (!session) return null;
  let user = await findById(session.sub);
  if (user && !isAdmin(user.role) && !user.workspace) {
    await ensureTeams(); // the one-time teams upgrade sets most people's workspace
    user = await findById(session.sub);
  }
  if (user && !isAdmin(user.role) && !user.workspace) {
    user.workspace = await resolveWorkspace(user);
    await updateUser(user.id, { workspace: user.workspace }); // remember it
  }
  return user;
}

/**
 * Workspace for a Manager/Member created before workspaces were assigned:
 * the roster they're on, else their manager's workspace, else IT.
 */
async function resolveWorkspace(user: User): Promise<string> {
  for (const { id } of await allConfigs()) {
    if (await memberByEmail(id, user.email)) return id;
  }
  if (user.managerId) {
    const mgr = await findById(user.managerId);
    if (mgr?.workspace) return mgr.workspace;
  }
  return defaultTypeId();
}

/** Admins open every workspace; everyone else only their own. */
export function canOpenWorkspace(user: User, workspace: string): boolean {
  return isAdmin(user.role) || user.workspace === workspace;
}
