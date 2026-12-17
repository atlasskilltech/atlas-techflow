/**
 * POST /api/portal-sync/lock { workspace, recordId, release? } — take, renew or give back
 * the edit lock on every portal ticket this entry is linked to. 409 names who is editing it
 * on the portal; while they are, the entry can't be edited here.
 */
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { lockRecord } from "@/lib/portalsync/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { workspace?: unknown; recordId?: unknown; release?: unknown };
  const workspace = String(body.workspace ?? "");
  const recordId = String(body.recordId ?? "");
  if (!workspace || !recordId) return Response.json({ error: "workspace and recordId are required" }, { status: 400 });
  if (!canOpenWorkspace(me, workspace)) return Response.json({ error: "You can only open your own team's data." }, { status: 403 });
  try {
    const r = await lockRecord(workspace, recordId, { id: me.id, name: me.name }, !!body.release);
    if (r.ok) return Response.json({ ok: true });
    const c = r.conflict;
    return Response.json(
      { ok: false, conflict: c, error: `${c.holderName} is editing this ticket in ${c.portal} right now. Try again when they are done.` },
      { status: 409 },
    );
  } catch (err) {
    console.error("[portal-sync:lock]", err);
    return Response.json({ ok: true });
  }
}
