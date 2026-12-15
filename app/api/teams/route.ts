import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { typeExists } from "@/lib/db/team-types";
import { createTeam, listTeams, teamOfManager } from "@/lib/db/teams";
import { findById } from "@/lib/db/users";
import { canLeadTeam, isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — Admin: every team. Manager: the one team they lead. */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (isAdmin(me.role)) return Response.json(await listTeams());
  if (me.role === "Manager") {
    const team = await teamOfManager(me.id);
    return Response.json(team ? [team] : []);
  }
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

/** POST — Admin creates a team (any number): { name, workspace, managerId? }. */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me.role)) return Response.json({ error: "Only admins can create teams." }, { status: 403 });

  const body = (await req.json()) as { name?: string; workspace?: string; managerId?: string | null };
  const name = String(body.name ?? "").trim();
  if (!name) return Response.json({ error: "Team name is required." }, { status: 400 });
  if (!body.workspace || !(await typeExists(body.workspace))) {
    return Response.json({ error: "Choose the team type." }, { status: 400 });
  }
  if ((await listTeams()).some((t) => t.name.toLowerCase() === name.toLowerCase())) {
    return Response.json({ error: "A team with this name already exists." }, { status: 409 });
  }
  if (body.managerId) {
    const mgr = await findById(body.managerId);
    if (!mgr || !canLeadTeam(mgr.role)) return Response.json({ error: "Pick a Manager, Admin or Super Admin." }, { status: 400 });
    const leads = await teamOfManager(mgr.id);
    if (leads) return Response.json({ error: `${mgr.name || mgr.email} already leads ${leads.name}.` }, { status: 409 });
  }
  const team = await createTeam({ name, workspace: body.workspace, managerId: body.managerId || null });
  return Response.json(team);
}
