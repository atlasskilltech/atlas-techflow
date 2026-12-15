import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { createUser, emailExists, listAll, listByTeam } from "@/lib/db/users";
import { ensureTeams, getTeam, setMemberTeam, setTeamManager, teamOfManager } from "@/lib/db/teams";
import { sendInviteEmail } from "@/lib/email/sendgrid";
import type { Role } from "@/lib/auth/types";
import { canAssignRole, canLeadTeam, isAdmin, isRole, roleLabel } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — Admin: all users; Manager: the employees of the team they lead. */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  await ensureTeams();
  if (isAdmin(me.role)) return Response.json(await listAll());
  if (me.role === "Manager") {
    const team = await teamOfManager(me.id);
    return Response.json(team ? await listByTeam(team.id) : []);
  }
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

/**
 * POST — create a user. They sign in with Google using this email (no password).
 * Nobody picks a workspace: a user works in their team's workspace.
 *   Admin   — { name, email, role, teamId? } (Standard User: their team; Manager, Admin or
 *             Super Admin: the team they lead). Only a Super Admin adds a Super Admin.
 *   Manager — { name, email } → an employee in the manager's own team
 */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me.role) && me.role !== "Manager") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await req.json()) as { email?: string; name?: string; role?: string; teamId?: string | null };
  const email = String(body.email ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return Response.json({ error: "A valid email is required." }, { status: 400 });
  }

  let role: Role;
  let teamId: string | null;
  if (isAdmin(me.role)) {
    role = isRole(body.role) ? body.role : "Member";
    if (!canAssignRole(me.role, role)) {
      return Response.json({ error: "Only a Super Admin can add a Super Admin." }, { status: 403 });
    }
    // Standard User: their team. Manager / Admin / Super Admin: the team they lead (optional).
    teamId = body.teamId || null;
  } else {
    // A Manager adds employees to the one team they lead.
    const team = await teamOfManager(me.id);
    if (!team) return Response.json({ error: "You don't lead a team yet. Ask an admin to assign you one." }, { status: 400 });
    role = "Member";
    teamId = team.id;
  }

  const team = teamId ? await getTeam(teamId) : null;
  if (teamId && !team) return Response.json({ error: "Team not found." }, { status: 404 });
  if (canLeadTeam(role) && team?.managerId) {
    return Response.json({ error: `${team.name} already has a manager.` }, { status: 409 });
  }
  if (await emailExists(email)) {
    return Response.json({ error: "A user with this email already exists." }, { status: 409 });
  }

  const user = await createUser({ email, name, role, workspace: team?.workspace ?? null });
  if (team && role === "Member") await setMemberTeam(user, team.id);
  // A Manager — or an Admin / Super Admin who also leads a team — becomes its manager.
  if (team && canLeadTeam(role)) await setTeamManager(team.id, user.id);

  const emailResult = await sendInviteEmail({ to: email, name, role: roleLabel(role) });
  return Response.json({
    user,
    emailed: emailResult.sent,
    emailError: emailResult.sent ? undefined : emailResult.reason,
  });
}
