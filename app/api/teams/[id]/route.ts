import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { typeExists } from "@/lib/db/team-types";
import { deleteTeam, getTeam, listTeams, renameTeam, setTeamManager, setTeamWorkspace, teamOfManager } from "@/lib/db/teams";
import { findById } from "@/lib/db/users";
import { canLeadTeam, isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PUT — Admin: { name?, workspace?, managerId? (null = no manager) }.
 * Manager: { name } for the team they lead (nothing else).
 */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me.role) && me.role !== "Manager") {
    return Response.json({ error: "Only admins and the team's manager can change a team." }, { status: 403 });
  }
  const { id } = await ctx.params;
  const team = await getTeam(id);
  if (!team) return Response.json({ error: "Team not found" }, { status: 404 });

  const body = (await req.json()) as { name?: string; workspace?: string; managerId?: string | null };
  if (me.role === "Manager") {
    if (team.managerId !== me.id) return Response.json({ error: "You can only edit the team you lead." }, { status: 403 });
    if (body.workspace !== undefined || body.managerId !== undefined) {
      return Response.json({ error: "Only an admin can change a team's type or manager." }, { status: 403 });
    }
  }
  if (typeof body.name === "string") {
    const name = body.name.trim();
    if (!name) return Response.json({ error: "Team name is required." }, { status: 400 });
    if ((await listTeams()).some((t) => t.id !== id && t.name.toLowerCase() === name.toLowerCase())) {
      return Response.json({ error: "A team with this name already exists." }, { status: 409 });
    }
    await renameTeam(id, name);
  }
  if (body.workspace !== undefined) {
    if (!(await typeExists(body.workspace))) return Response.json({ error: "Unknown team type." }, { status: 400 });
    await setTeamWorkspace(id, body.workspace);
  }
  if (body.managerId !== undefined) {
    if (body.managerId) {
      const mgr = await findById(body.managerId);
      if (!mgr || !canLeadTeam(mgr.role)) return Response.json({ error: "Pick a Manager, Admin or Super Admin." }, { status: 400 });
      const leads = await teamOfManager(mgr.id);
      if (leads && leads.id !== id) {
        return Response.json({ error: `${mgr.name || mgr.email} already leads ${leads.name}.` }, { status: 409 });
      }
    }
    await setTeamManager(id, body.managerId || null);
  }
  return Response.json({ ok: true });
}

/** DELETE — Admin. The team's employees and manager are kept (employees become unassigned). */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me.role)) return Response.json({ error: "Only admins can delete teams." }, { status: 403 });
  const { id } = await ctx.params;
  await deleteTeam(id);
  return Response.json({ ok: true });
}
