import { currentUser } from "@/lib/auth/guard";
import { listTeams, teamOfManager } from "@/lib/db/teams";
import { listRoster } from "@/lib/db/workspace";
import { isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET — each user's designation, read from the Team Roster (Role / Title,
 * kept in step with HRMS) and matched by email.
 *   Admin   — every team's workspace
 *   Manager — the workspace of the team they lead
 * Answers { [email]: designation }. A user not on a roster is absent.
 */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  let workspaces: string[] = [];
  if (isAdmin(me.role)) workspaces = [...new Set((await listTeams()).map((t) => t.workspace))];
  else if (me.role === "Manager") {
    const team = await teamOfManager(me.id);
    workspaces = team ? [team.workspace] : [];
  } else return Response.json({ error: "Forbidden" }, { status: 403 });

  const out: Record<string, string> = {};
  for (const ws of workspaces) {
    for (const m of await listRoster(ws).catch(() => [])) {
      const email = (m.email ?? "").trim().toLowerCase();
      if (email && m.title && !out[email]) out[email] = m.title;
    }
  }
  return Response.json(out);
}
