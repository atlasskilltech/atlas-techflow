import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { listTeamTypeDefs, saveTeamTypeDef } from "@/lib/db/team-types";
import { initWorkspace } from "@/lib/db/workspace";
import { emptyState } from "@/lib/seed/seed";
import { buildCustomConfig, validateDef, type TeamTypeDef } from "@/lib/teamtypes/def";
import { isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — every custom team type definition (built-in ones are in the app code). */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json(await listTeamTypeDefs());
}

/** POST — Admin creates a team type from the builder. */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me.role)) return Response.json({ error: "Only admins can create team types." }, { status: 403 });

  const def = (await req.json()) as TeamTypeDef;
  def.id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  def.name = String(def.name ?? "").trim();
  const problem = validateDef(def);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  if ((await listTeamTypeDefs()).some((d) => d.name.toLowerCase() === def.name.toLowerCase())) {
    return Response.json({ error: "A team type with this name already exists." }, { status: 409 });
  }
  await saveTeamTypeDef(def);
  await initWorkspace(def.id, emptyState(buildCustomConfig(def)));
  return Response.json(def);
}
