/**
 * POST /api/agent — one turn with TARA (lib/agent/agent.ts).
 * Body: { chatId?, content, images?: data URLs, via: "text"|"voice", workspace }.
 * The conversation is read from and saved to the person's own chat
 * (lib/agent/chats.ts); a missing / foreign chatId starts a new chat.
 * Answers { chatId, reply, proposals, options }. Any signed-in user; scoped to them.
 * A new ticket is a card the person confirms (POST /api/agent/confirm), like every other change —
 * unless they chose "Just do it" on TARA's page AND the page policy lets their role (then it is
 * saved straight away, through the same route and role rules as the forms).
 */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { runAgent } from "@/lib/agent/agent";
import { AiError } from "@/lib/agent/openai";
import { portalTickets } from "@/lib/agent/portal-tickets";
import { appendMessage, createChat, knownAnswers, loadMessages, ownsChat } from "@/lib/agent/chats";
import { executeAction } from "@/lib/agent/execute";
import { cleanImages, forStorage, type AgentMessage } from "@/lib/agent/types";
import { recordTurn } from "@/lib/intos/activity";
import { justDoIt } from "@/lib/agent/page/adapter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// the agent's own turn budget is 45 s (lib/agent/agent.ts)
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status });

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
  const started = Date.now();
  try {
    let chatId = typeof body.chatId === "string" && body.chatId ? body.chatId : "";
    if (chatId && !(await ownsChat(me.id, chatId))) chatId = "";
    if (!chatId) chatId = await createChat(me.id, content);
    const history = await loadMessages(me.id, chatId);
    const user: AgentMessage = { role: "user", content, images, via };
    await appendMessage(chatId, forStorage(user));
    const out = await runAgent({
      me,
      current: typeof body.workspace === "string" ? body.workspace : null,
      history: [...history, user].map((m) => ({ role: m.role, content: withCardNotes(m), images: m.images })),
      portalTickets,
      voice: via === "voice",
      pendingCards: history.flatMap((m) => m.cards ?? []).filter((c) => !c.state),
      // a new ticket waits for Confirm, unless Just do it is on for this person (and their role may)
      ...((await justDoIt(me)) ? { save: (a: Parameters<typeof executeAction>[2]) => executeAction(req, me, a) } : {}),
      known: knownAnswers(history),
    });
    recordTurn(me, out, { kind: "ask", ms: Date.now() - started }); // TARA's live activity (IntelligenceOS)
    const reply: AgentMessage = { role: "assistant", content: out.reply || "Done ✅", cards: out.proposals, facts: out.facts, links: out.links, via };
    await appendMessage(chatId, reply);
    return json({
      chatId,
      reply: reply.content,
      proposals: out.proposals,
      options: out.options ?? [],
      links: out.links ?? [],
      // the number check on this answer (Agent Autonomy Standard v1, Phase 4)
      meta: { numbersChecked: out.numbersChecked ?? 0, unsupported: out.unsupported ?? [] },
    });
  } catch (err) {
    if (err instanceof AiError) return json({ error: err.message }, err.status);
    console.error("[agent:POST]", err);
    return json({ error: "TARA couldn't answer just now. Try again." }, 500);
  }
}

/** What became of the cards on a message, so the model knows what is already saved. */
function withCardNotes(m: AgentMessage): string {
  const notes = (m.cards ?? []).map((c) => `[card "${c.title}": ${c.state === "done" ? "saved" : c.state === "cancelled" ? "cancelled" : c.state === "expired" ? "expired" : c.state === "error" ? `failed (${c.note ?? ""})` : "waiting for Confirm"}]`);
  return [m.content, ...notes].filter(Boolean).join("\n");
}
