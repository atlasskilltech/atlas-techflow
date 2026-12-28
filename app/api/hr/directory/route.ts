import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { listRoster } from "@/lib/db/workspace";
import { rosterInHr } from "@/lib/hr/owner-options";
import { getHrDirectory, publicDirectory } from "@/lib/hr/directory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/hr/directory — departments and the people in each, from HRMS.
 * Any signed-in user (it fills the Work Item Log form). Names + designation only.
 * With `?workspace=<id>` also `onTeam`: HRMS name → roster name of that team's members (matched here, by e-mail).
 * `{ source: "hr", departments, people }`, or `{ source: "none" }` when HRMS can't be read.
 */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const dir = await getHrDirectory();
  if (!dir) return Response.json({ source: "none", departments: [], people: {} });
  const workspace = new URL(req.url).searchParams.get("workspace");
  const onTeam = workspace && canOpenWorkspace(me, workspace) ? { onTeam: rosterInHr(await listRoster(workspace), dir) } : {};
  return Response.json({ source: "hr", ...publicDirectory(dir), ...onTeam }, { headers: { "Cache-Control": "private, max-age=300" } });
}
