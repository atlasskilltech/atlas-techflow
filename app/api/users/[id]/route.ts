import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { countActiveSuperAdmins, countAdmins, countSuperAdmins, deleteUser, findByEmail, findById, updateUser, type UpdateUserInput } from "@/lib/db/users";
import type { Role } from "@/lib/auth/types";
import { allConfigs } from "@/lib/db/team-types";
import { getTeam, releaseManager, releaseMember, setMemberTeam, setTeamManager, teamOfManager } from "@/lib/db/teams";
import { listRoster, renameInRecords, writeMember } from "@/lib/db/workspace";
import { ownerFields } from "@/lib/repo/ops";
import { canAssignRole, canLeadTeam, canManageRole, isAdmin, isRole, isSuperAdmin } from "@/lib/auth/roles";

/** Keep roster entries linked to this user in step with their name / email. */
async function syncRoster(oldEmail: string, patch: UpdateUserInput) {
  if (patch.name === undefined && patch.email === undefined) return;
  for (const cfg of await allConfigs()) {
    const ws = cfg.id;
    const roster = await listRoster(ws);
    const m = roster.find((x) => (x.email ?? "").toLowerCase() === oldEmail.toLowerCase());
    if (!m) continue;
    const name = patch.name && !roster.some((o) => o.id !== m.id && o.name.toLowerCase() === patch.name!.toLowerCase())
      ? patch.name
      : m.name;
    await writeMember(ws, { ...m, name, email: patch.email ?? m.email });
    await renameInRecords(ws, ownerFields(cfg), m.name, name);
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Is `target` an employee in the team `managerId` leads? */
async function inMyTeam(managerId: string, target: { role: string; teamId?: string | null }): Promise<boolean> {
  const team = await teamOfManager(managerId);
  return !!team && target.role === "Member" && target.teamId === team.id;
}

/**
 * PUT — Admin edits anyone but a Super Admin (a Super Admin edits anyone): name,
 * email, role, active (false = deactivated: no sign-in, no IntelligenceOS acting as them), teamId (Standard User: their team; Manager / Admin / Super Admin:
 * the team they lead; null = none). Manager edits own employee's name.
 */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const target = await findById(id);
  if (!target) return Response.json({ error: "User not found" }, { status: 404 });

  const body = (await req.json()) as {
    name?: string;
    email?: string;
    role?: string;
    teamId?: string | null;
    active?: boolean;
  };
  if (typeof body.name === "string") body.name = body.name.trim();

  if (isAdmin(me.role)) {
    if (!canManageRole(me.role, target.role)) {
      return Response.json({ error: "Only a Super Admin can change a Super Admin." }, { status: 403 });
    }
    const patch: UpdateUserInput = {};
    if (typeof body.name === "string") patch.name = body.name;
    if (typeof body.email === "string") {
      const email = body.email.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) {
        return Response.json({ error: "A valid email is required." }, { status: 400 });
      }
      if (email !== target.email) {
        const other = await findByEmail(email);
        if (other && other.id !== id) {
          return Response.json({ error: "A user with this email already exists." }, { status: 409 });
        }
        patch.email = email;
      }
    }
    if (isRole(body.role) && body.role !== target.role) patch.role = body.role;
    if (patch.role && !canAssignRole(me.role, patch.role)) {
      return Response.json({ error: "Only a Super Admin can make someone a Super Admin." }, { status: 403 });
    }
    if (patch.role && isSuperAdmin(target.role) && (await countSuperAdmins()) <= 1) {
      return Response.json({ error: "Cannot change the role of the only Super Admin." }, { status: 400 });
    }
    if (patch.role && isAdmin(target.role) && !isAdmin(patch.role) && (await countAdmins()) <= 1) {
      return Response.json({ error: "Cannot change the role of the only admin." }, { status: 400 });
    }
    if (typeof body.active === "boolean" && body.active !== (target.active !== false)) {
      if (!body.active && id === me.id) {
        return Response.json({ error: "You can't deactivate your own account." }, { status: 400 });
      }
      if (!body.active && isSuperAdmin(target.role) && (await countActiveSuperAdmins()) <= 1) {
        return Response.json({ error: "Cannot deactivate the only active Super Admin." }, { status: 400 });
      }
      patch.active = body.active;
    }
    const role: Role = patch.role ?? target.role;
    if (body.teamId) {
      const team = await getTeam(body.teamId);
      if (!team) return Response.json({ error: "Team not found." }, { status: 404 });
      if (canLeadTeam(role) && team.managerId && team.managerId !== id) {
        return Response.json({ error: `${team.name} already has a manager.` }, { status: 409 });
      }
    }
    await updateUser(id, patch);
    await syncRoster(target.email, patch);

    // Role change: leave what the old role had. Someone who can still lead a team keeps it.
    if (patch.role && canLeadTeam(target.role) && !canLeadTeam(role)) await releaseManager(id);
    if (patch.role && target.role === "Member") await releaseMember(id);
    const who = { id, name: patch.name ?? target.name, email: patch.email ?? target.email };
    const teamId = body.teamId !== undefined ? body.teamId || null : patch.role && !canLeadTeam(role) ? null : undefined;
    if (teamId !== undefined) {
      if (role === "Member") await setMemberTeam(who, teamId);
      else if (canLeadTeam(role)) {
        if (teamId) await setTeamManager(teamId, id);
        else await releaseManager(id);
      }
    }
  } else if (me.role === "Manager") {
    if (!(await inMyTeam(me.id, target))) return Response.json({ error: "Forbidden" }, { status: 403 });
    const patch: UpdateUserInput = {};
    if (typeof body.name === "string") patch.name = body.name;
    await updateUser(id, patch);
    await syncRoster(target.email, patch);
  } else {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  return Response.json({ ok: true });
}

/** DELETE — Admin deletes anyone (a manager's team and employees are kept); Manager deletes own employee. */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (id === me.id) return Response.json({ error: "You cannot delete your own account." }, { status: 400 });
  const target = await findById(id);
  if (!target) return Response.json({ error: "User not found" }, { status: 404 });

  if (isAdmin(me.role)) {
    if (!canManageRole(me.role, target.role)) {
      return Response.json({ error: "Only a Super Admin can remove a Super Admin." }, { status: 403 });
    }
    if (isSuperAdmin(target.role) && (await countSuperAdmins()) <= 1) {
      return Response.json({ error: "Cannot delete the only Super Admin." }, { status: 400 });
    }
    if (isAdmin(target.role) && (await countAdmins()) <= 1) {
      return Response.json({ error: "Cannot delete the only admin." }, { status: 400 });
    }
    await deleteUser(id);
  } else if (me.role === "Manager") {
    if (!(await inMyTeam(me.id, target))) return Response.json({ error: "Forbidden" }, { status: 403 });
    await deleteUser(id);
  } else {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  return Response.json({ ok: true });
}
