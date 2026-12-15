import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth";
import { resolveConfig } from "@/lib/db/team-types";
import { listRoster, writeMember } from "@/lib/db/workspace";
import { getHrDirectory } from "@/lib/hr/directory";
import { planTitleSync } from "@/lib/hr/titles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/hr/titles?workspace=<id>[&apply=1] — HRMS designations for the roster
 * (Admin / Manager), matched by e-mail only.
 *   without apply: a PREVIEW — what a sync would change, member by member; nothing is written.
 *   apply=1:       writes each change (Role / Title = designation, targets follow it).
 * Every member is answered with how they matched, so a member who doesn't change says why.
 */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("workspace") ?? "";
  const apply = req.nextUrl.searchParams.get("apply") === "1";
  const config = await resolveConfig(id);
  if (!config) return Response.json({ error: "Unknown team type" }, { status: 404 });
  if (!canOpenWorkspace(me, id) || !can(me.role, "editRoster")) {
    return Response.json({ error: "Only an Admin or Manager can do this." }, { status: 403 });
  }
  const dir = await getHrDirectory();
  if (!dir) return Response.json({ connected: false, applied: false, members: [] });
  const roster = await listRoster(id);
  const byId = new Map(roster.map((m) => [m.id, m]));
  const rows = planTitleSync(roster, dir, config.roleGroups);
  let updated = 0;
  if (apply) {
    for (const row of rows) {
      const member = byId.get(row.memberId);
      if (!row.change || !member) continue;
      await writeMember(id, { ...member, title: row.newTitle, roleGroup: row.newTargetRole });
      updated += 1;
    }
  }
  return Response.json({ connected: true, applied: apply, updated, members: rows });
}
