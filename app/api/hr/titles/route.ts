import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth";
import { resolveConfig } from "@/lib/db/team-types";
import { listRoster, writeMember } from "@/lib/db/workspace";
import { getHrDirectory } from "@/lib/hr/directory";
import { titleMatches } from "@/lib/hr/titles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/hr/titles?workspace=<id> — read HRMS now and copy each roster
 * member's designation onto the roster (Admin / Manager). Answers how each
 * member matched, so a member who still shows the wrong designation says why:
 * not found in HRMS, more than one person with that name, or no designation.
 */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("workspace") ?? "";
  if (!(await resolveConfig(id))) return Response.json({ error: "Unknown team type" }, { status: 404 });
  if (!canOpenWorkspace(me, id) || !can(me.role, "editRoster")) {
    return Response.json({ error: "Only an Admin or Manager can do this." }, { status: 403 });
  }
  const dir = await getHrDirectory();
  if (!dir) return Response.json({ connected: false, members: [] });
  const out = [];
  for (const m of titleMatches(await listRoster(id), dir)) {
    let updated = false;
    if (m.designation && m.designation !== (m.member.title ?? "").trim()) {
      await writeMember(id, { ...m.member, title: m.designation });
      updated = true;
    }
    out.push({ memberId: m.member.id, name: m.member.name, how: m.how, designation: m.designation, hrName: m.hrName, updated });
  }
  return Response.json({ connected: true, members: out });
}
