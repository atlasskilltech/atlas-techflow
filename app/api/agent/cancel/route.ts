/** POST /api/agent/cancel — { chatId, token }: the person pressed Cancel on a card. Nothing is changed in the logs. */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { appendMessage, findCard, setCardState } from "@/lib/agent/chats";
import { canDecide } from "@/lib/agent/owner";
import { getAgentOwner } from "@/lib/agent/owner-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { chatId?: unknown; token?: unknown; via?: unknown };
  const chatId = String(body.chatId ?? "");
  const token = String(body.token ?? "");
  if (!chatId || !token) return Response.json({ ok: true });
  // a card TARA prepared by herself is rejected only by her owner / backup / a Super Admin
  const card = await findCard(me.id, chatId, token);
  if (card?.state === "expired") return Response.json({ ok: true }); // already closed
  let approvedAs: "owner" | "backup" | "super_admin" | "requester" = "requester";
  if (card?.origin === "agent") {
    const d = canDecide({ origin: "agent", requesterId: null }, me, await getAgentOwner());
    if (!d.ok) return Response.json({ error: d.error }, { status: 403 });
    approvedAs = d.as;
  }
  if (await setCardState(me.id, chatId, token, { state: "cancelled", approvedBy: me.email, approvedAs })) {
    await appendMessage(chatId, { role: "assistant", content: "👍 Okay, I won't save that.", via: body.via === "voice" ? "voice" : "text" });
  }
  return Response.json({ ok: true });
}
