/**
 * POST /api/agent/confirm — the person pressed Confirm on a card TARA
 * prepared. Body: { token }. The token is checked (signed, theirs, not
 * expired), then the change is sent through POST /api/workspace/[id] — the
 * same route the forms use — so every role rule is enforced again here.
 * Body: { token, chatId } — the card must be in the person's own chat and not
 * already saved or cancelled (a card is used once), and its outcome is saved there.
 */
import { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { verifyAction, type AgentAction } from "@/lib/agent/action-token";
import type { User } from "@/lib/auth/types";
import { appendMessage, findCard, setCardState } from "@/lib/agent/chats";
import { executeAction } from "@/lib/agent/execute";
import { canDecide, type ApproverRole } from "@/lib/agent/owner";
import { getAgentOwner } from "@/lib/agent/owner-store";

/** Cards being saved right now (a double click must not save twice). */
const inFlight = new Set<string>();

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as { token?: unknown; chatId?: unknown; via?: unknown };
  const chatId = typeof body.chatId === "string" ? body.chatId : "";
  const token = String(body.token ?? "");
  const checked = verifyAction(token, me.id);
  if ("error" in checked) return json({ error: checked.error }, 400);
  const a = checked.action;
  const card = chatId ? await findCard(me.id, chatId, token) : null;
  if (!card) return json({ error: "This card is not in your chat any more." }, 404);
  if (card.state === "done") return json({ error: "Already saved." }, 409);
  if (card.state === "cancelled") return json({ error: "This card was cancelled. Ask TARA again." }, 409);
  if (card.state === "expired") return json({ error: "This card has expired. Ask TARA again." }, 409);
  // A card asked for in this chat is confirmed by its requester (today's rule). One TARA
  // prepared by herself (origin "agent") is decided by her owner (Agent Owner Standard v1).
  const agentMade = card.origin === "agent";
  const decision = canDecide({ origin: agentMade ? "agent" : "person", requesterId: agentMade ? null : me.id }, me, agentMade ? await getAgentOwner() : undefined);
  if (!decision.ok) return json({ error: decision.error }, 403);
  if (inFlight.has(token)) return json({ error: "Already saving." }, 409);
  inFlight.add(token);
  try {
    return await save(req, me, a, chatId, token, body.via === "voice" ? "voice" : "text", decision.as);
  } finally {
    inFlight.delete(token);
  }
}

async function save(req: NextRequest, me: User, a: AgentAction, chatId: string, token: string, via: "text" | "voice", as: ApproverRole) {
  const r = await executeAction(req, me, a);
  if (!r.ok) {
    await setCardState(me.id, chatId, token, { state: "error", note: r.error }).catch(() => false);
    return json({ error: r.error }, r.status);
  }
  const verb = a.kind === "add" ? "Created" : a.kind === "update" ? "Updated" : "Deleted";
  const note = `✅ ${verb} in ${r.logLabel}.`;
  if ((await setCardState(me.id, chatId, token, { state: "done", logKey: r.logKey, approvedBy: me.email, approvedAs: as }).catch(() => false))) {
    await appendMessage(chatId, { role: "assistant", content: note, via }).catch(() => undefined);
  }
  return json({ ok: true, kind: a.kind, id: r.id, workspace: r.workspace, logKey: r.logKey, logLabel: r.logLabel, note });
}
