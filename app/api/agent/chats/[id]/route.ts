/**
 * /api/agent/chats/[id] — one of the signed-in person's own chats.
 *   GET    → its messages     PATCH { title } → rename     DELETE → remove it
 * A chat that is not theirs answers 404.
 */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { deleteChat, loadMessages, ownsChat, renameChat } from "@/lib/agent/chats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function GET(_req: NextRequest, ctx: Ctx) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const { id } = await ctx.params;
  if (!(await ownsChat(me.id, id))) return json({ error: "Chat not found" }, 404);
  return json({ id, messages: await loadMessages(me.id, id) });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { title?: unknown };
  const title = String(body.title ?? "").trim();
  if (!title) return json({ error: "Type a name." }, 400);
  return (await renameChat(me.id, id, title)) ? json({ ok: true }) : json({ error: "Chat not found" }, 404);
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const { id } = await ctx.params;
  return (await deleteChat(me.id, id)) ? json({ ok: true }) : json({ error: "Chat not found" }, 404);
}
