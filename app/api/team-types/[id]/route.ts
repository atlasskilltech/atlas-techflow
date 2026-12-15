import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { deleteTeamTypeDef, getTeamTypeDef, listTeamTypeDefs, saveTeamTypeDef } from "@/lib/db/team-types";
import { clearWorkspace, initWorkspace, loadWorkspace, patchConfig } from "@/lib/db/workspace";
import { listTeams } from "@/lib/db/teams";
import { emptyState } from "@/lib/seed/seed";
import { buildCustomConfig, validateDef, type TeamTypeDef } from "@/lib/teamtypes/def";
import { isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function adminOnly() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me.role)) return Response.json({ error: "Only admins can change team types." }, { status: 403 });
  return null;
}

/** PUT — Admin edits a custom team type. Existing entries are kept. */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await adminOnly();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!(await getTeamTypeDef(id))) return Response.json({ error: "Team type not found." }, { status: 404 });

  const def = (await req.json()) as TeamTypeDef;
  def.id = id;
  def.name = String(def.name ?? "").trim();
  const problem = validateDef(def);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  if ((await listTeamTypeDefs()).some((d) => d.id !== id && d.name.toLowerCase() === def.name.toLowerCase())) {
    return Response.json({ error: "A team type with this name already exists." }, { status: 409 });
  }
  await saveTeamTypeDef(def);

  // Dropdown choices come from the builder: refresh them in the stored settings.
  const config = buildCustomConfig(def);
  await initWorkspace(id, emptyState(config));
  const stored = await loadWorkspace(id);
  await patchConfig(id, { lists: { ...(stored?.config.lists ?? {}), ...config.defaultLists } });
  return Response.json(def);
}

/** DELETE — Admin. Only when no team uses it; deletes all its entries too. */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await adminOnly();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!(await getTeamTypeDef(id))) return Response.json({ error: "Team type not found." }, { status: 404 });
  const using = (await listTeams()).filter((t) => t.workspace === id);
  if (using.length) {
    return Response.json(
      { error: `Move or delete these teams first: ${using.map((t) => t.name).join(", ")}.` },
      { status: 409 },
    );
  }
  await clearWorkspace(id);
  await deleteTeamTypeDef(id);
  return Response.json({ ok: true });
}
