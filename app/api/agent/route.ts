/**
 * POST /api/agent — one turn with Vincenzo Cassano (lib/agent/agent.ts).
 * Body: { chatId?, content, images?: data URLs, via: "text"|"voice", workspace }.
 * The conversation is read from and saved to the person's own chat
 * (lib/agent/chats.ts); a missing / foreign chatId starts a new chat.
 * Answers { chatId, reply, proposals, options }. Any signed-in user; scoped to them.
 */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { runAgent } from "@/lib/agent/agent";
import { AiError } from "@/lib/agent/openai";
import { GET as ticketsGET } from "@/app/api/tickets/route";
import type { PortalTicket } from "@/lib/tickets/visibility";
import { appendMessage, createChat, knownAnswers, loadMessages, ownsChat } from "@/lib/agent/chats";
import { executeAction } from "@/lib/agent/execute";
import { cleanImages, type AgentMessage } from "@/lib/agent/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// the agent's own turn budget is 45 s (lib/agent/agent.ts)
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** The Portal Tickets page's own answer (same visibility rule), narrowed for the agent. */
async function portalTickets(args: Record<string, unknown>): Promise<unknown> {
  const res = await ticketsGET();
  const data = (await res.json()) as { tickets?: PortalTicket[]; scope?: string; error?: string };
  if (!res.ok) return { error: data.error ?? "Portal tickets can't be read right now." };
  const text = String(args.text ?? "").toLowerCase().trim();
  const status = String(args.status ?? "").toLowerCase().trim();
  const list = (data.tickets ?? []).filter(
    (t) =>
      (!status || t.status === status) &&
      (!text || [t.ref, t.title, t.requester, t.category, t.assigneeName, t.source].some((v) => String(v ?? "").toLowerCase().includes(text))),
  );
  const limit = Math.min(40, Number(args.limit) || 20);
  return {
    scope: data.scope,
    total: list.length,
    rows: list.slice(0, limit).map((t) => ({
      ref: t.ref,
      portal: t.source,
      title: t.title,
      status: t.status,
      priority: t.priority,
      requester: t.requester,
      assignee: t.assigneeName,
      created: t.createdAt?.slice(0, 10),
      resolved: t.resolvedAt?.slice(0, 10),
    })),
  };
}

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as {
    chatId?: unknown;
    content?: unknown;
    images?: unknown;
    via?: unknown;
    workspace?: unknown;
  };
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 4000) : "";
  const images = cleanImages(body.images);
  if (!content && !images.length) return json({ error: "Type a message or attach a picture." }, 400);
  const via = body.via === "voice" ? "voice" : "text";
  try {
    let chatId = typeof body.chatId === "string" && body.chatId ? body.chatId : "";
    if (chatId && !(await ownsChat(me.id, chatId))) chatId = "";
    if (!chatId) chatId = await createChat(me.id, content);
    const history = await loadMessages(me.id, chatId);
    const user: AgentMessage = { role: "user", content, images, via };
    await appendMessage(chatId, user);
    const out = await runAgent({
      me,
      current: typeof body.workspace === "string" ? body.workspace : null,
      history: [...history, user].map((m) => ({ role: m.role, content: withCardNotes(m), images: m.images })),
      portalTickets,
      voice: via === "voice",
      pendingCards: history.flatMap((m) => m.cards ?? []).filter((c) => !c.state),
      // a new ticket is saved straight away, through the same route (and role rules) as the forms
      save: (a) => executeAction(req, me, a),
      known: knownAnswers(history),
    });
    const reply: AgentMessage = { role: "assistant", content: out.reply || "Done ✅", cards: out.proposals, facts: out.facts, via };
    await appendMessage(chatId, reply);
    return json({ chatId, reply: reply.content, proposals: out.proposals, options: out.options ?? [] });
  } catch (err) {
    if (err instanceof AiError) return json({ error: err.message }, err.status);
    console.error("[agent:POST]", err);
    return json({ error: "Vincenzo couldn't answer just now. Try again." }, 500);
  }
}

/** What became of the cards on a message, so the model knows what is already saved. */
function withCardNotes(m: AgentMessage): string {
  const notes = (m.cards ?? []).map((c) => `[card "${c.title}": ${c.state === "done" ? "saved" : c.state === "cancelled" ? "cancelled" : c.state === "error" ? `failed (${c.note ?? ""})` : "waiting for Confirm"}]`);
  return [m.content, ...notes].filter(Boolean).join("\n");
}
