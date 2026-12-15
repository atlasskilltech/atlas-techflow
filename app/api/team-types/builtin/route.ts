import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { getBuiltinState, saveBuiltinState } from "@/lib/db/team-types";
import { listTeams } from "@/lib/db/teams";
import { WORKSPACES } from "@/lib/config";
import { isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — which built-in team types are hidden and their new names (any signed-in user). */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json(await getBuiltinState());
}

interface Body {
  id?: string;
  action?: "hide" | "restore" | "edit";
  name?: string;
  tagline?: string;
}

/**
 * PUT — Admin.
 *  hide:    "delete" a built-in. Refused while a team uses it; its saved
 *           entries are kept, so Restore brings it back as it was.
 *  restore: show a hidden built-in again.
 *  edit:    new name / description (logs and KPIs are code and stay as they are).
 */
export async function PUT(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(me.role)) return Response.json({ error: "Only admins can change team types." }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as Body;
  const id = String(body.id ?? "");
  if (!Object.hasOwn(WORKSPACES, id)) return Response.json({ error: "Team type not found." }, { status: 404 });
  const state = await getBuiltinState();

  if (body.action === "hide") {
    const using = (await listTeams()).filter((t) => t.workspace === id);
    if (using.length) {
      return Response.json(
        { error: `Move or delete these teams first: ${using.map((t) => t.name).join(", ")}.` },
        { status: 409 },
      );
    }
    state.hidden = [...new Set([...state.hidden, id])];
  } else if (body.action === "restore") {
    state.hidden = state.hidden.filter((h) => h !== id);
  } else if (body.action === "edit") {
    const name = String(body.name ?? "").trim();
    if (!name) return Response.json({ error: "Give the team type a name." }, { status: 400 });
    const tagline = String(body.tagline ?? "").trim();
    const base = WORKSPACES[id];
    state.overrides[id] = {
      ...(name !== base.name ? { name } : {}),
      ...(tagline && tagline !== base.tagline ? { tagline } : {}),
    };
  } else {
    return Response.json({ error: "Unknown action." }, { status: 400 });
  }

  await saveBuiltinState(state);
  return Response.json(await getBuiltinState());
}
