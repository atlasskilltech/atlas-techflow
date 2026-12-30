import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { SYNC_WORKSPACE } from "@/lib/sync/map";
import { listActivity } from "@/lib/sync/store";
import { listLogRecords, listRoster } from "@/lib/db/workspace";
import { techtrackActivity, techtrackBugActivity } from "@/lib/sync/techtrack-activity";
import { TICKET_LOG_KEY } from "@/lib/email/ticket-send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/workspace/[id]/activity?from=YYYY-MM-DD&to=YYYY-MM-DD&member=email
 * Portal work of the Software Development team (synced read-only from the
 * other ATLAS portals and GitHub) plus tickets raised in TechTrack's own Work
 * Item Log and Bug & Incident Log. Anyone who can open the workspace.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (id !== SYNC_WORKSPACE) return Response.json([]);
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!canOpenWorkspace(me, id)) return Response.json({ error: "You can only open your own team's data." }, { status: 403 });

  const q = req.nextUrl.searchParams;
  const day = (v: string | null, end: boolean): Date | null => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    const d = new Date(`${v}T${end ? "23:59:59" : "00:00:00"}+05:30`);
    return isNaN(d.getTime()) ? null : d;
  };
  const from = day(q.get("from"), false) ?? new Date("2026-07-01T00:00:00+05:30");
  const to = day(q.get("to"), true) ?? new Date();
  try {
    const member = q.get("member");
    const [portal, records, bugRecords, roster] = await Promise.all([
      listActivity({ from, to, memberEmail: member }),
      listLogRecords(id, TICKET_LOG_KEY),
      listLogRecords(id, "bugs"),
      listRoster(id),
    ]);
    // tickets raised in TechTrack itself (Work Item Log and Bug & Incident Log), beside the portal ones (newest first)
    const all = [
      ...portal,
      ...techtrackActivity(records, roster, from, to, member, `/${id}/logs/${TICKET_LOG_KEY}`),
      ...techtrackBugActivity(bugRecords, roster, from, to, member, `/${id}/logs/bugs`),
    ];
    const at = (r: { actedAt: string | null; eventAt: string | null }) => r.actedAt ?? r.eventAt ?? "";
    all.sort((a, b) => at(b).localeCompare(at(a)));
    return Response.json(all);
  } catch (err) {
    console.error("[activity:GET]", err);
    return Response.json({ error: "Failed to load activity" }, { status: 500 });
  }
}
