/**
 * Server-side current-user helper for Route Handlers. SERVER-ONLY.
 * Re-reads the user from the DB so role changes, deletions and deactivation take effect
 * immediately (a stale cookie can't keep elevated access).
 */
import { findById, updateUser } from "@/lib/db/users";
import { isActiveUser } from "./active";
import { memberByEmail } from "@/lib/db/workspace";
import { ensureTeams, releaseMember } from "@/lib/db/teams";
import { allConfigs, defaultTypeId } from "@/lib/db/team-types";
import { readSession } from "./session";
import { actingUserId } from "@/lib/intos/acting";
import type { User } from "./types";
import { bootstrapSuperAdmins, isAdmin } from "@/lib/auth/roles";

export async function currentUser(): Promise<User | null> {
  // an IntelligenceOS Agent API call acting as a named person (lib/intos/acting.ts)
  const acting = actingUserId();
  if (acting) {
    const who = await findById(acting);
    return isActiveUser(who) ? who : null; // never act as a deactivated person
  }
  const session = await readSession();
  if (!session) return null;
  let user = await findById(session.sub);
  if (user && !isActiveUser(user)) return null; // a deactivated account's cookie stops working at once
  if (user) await promoteBootstrapSuperAdmin(user);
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
 * SUPER_ADMIN_EMAILS, ADMIN_EMAIL and the built-in owner are always Super
 * Admin — on their next request, no new sign-in needed. A team they manage
 * stays theirs; a Standard User leaves their team (Super Admins aren't members).
 */
export async function promoteBootstrapSuperAdmin(user: User): Promise<void> {
  if (user.role === "Super Admin" || !bootstrapSuperAdmins().includes(user.email.toLowerCase())) return;
  if (user.role === "Member") await releaseMember(user.id);
  await updateUser(user.id, { role: "Super Admin" });
  user.role = "Super Admin";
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
