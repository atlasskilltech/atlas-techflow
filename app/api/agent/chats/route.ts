/** GET /api/agent/chats — the signed-in person's saved conversations with Vincenzo, newest first. */
import { currentUser } from "@/lib/auth/guard";
import { listChats } from "@/lib/agent/chats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json({ chats: await listChats(me.id) });
  } catch (err) {
    console.error("[agent:chats:GET]", err);
    return Response.json({ error: "Could not load your chats." }, { status: 500 });
  }
}
