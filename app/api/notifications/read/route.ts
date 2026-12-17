/** POST /api/notifications/read — body { ids: number[] } or { all: true }. Only the person's own. */
import { currentUser } from "@/lib/auth/guard";
import { markRead } from "@/lib/notifications/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown; all?: unknown };
  try {
    if (body.all === true) await markRead(me.email, "all");
    else await markRead(me.email, Array.isArray(body.ids) ? body.ids.map(Number) : []);
    return Response.json({ ok: true });
  } catch (err) {
    console.error("[notifications:read]", err);
    return Response.json({ error: "Could not update notifications." }, { status: 500 });
  }
}
