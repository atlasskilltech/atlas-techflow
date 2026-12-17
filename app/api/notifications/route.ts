/** GET /api/notifications — the signed-in person's own notifications, newest first, and the unread count. */
import { currentUser } from "@/lib/auth/guard";
import { listFor } from "@/lib/notifications/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json(await listFor(me.email));
  } catch (err) {
    console.error("[notifications:GET]", err);
    return Response.json({ error: "Could not load notifications." }, { status: 500 });
  }
}
