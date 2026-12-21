/**
 * Confirm / Cancel of a card TARA prepared in a person's chat — the one path behind
 * POST /api/agent/confirm, /api/agent/cancel and the agent page's /proposals/:id/confirm|cancel.
 * SERVER-ONLY.
 *
 * The token is checked (signed, theirs, not expired), the card must be in the person's own chat
 * and undecided (a card is used once), and a card TARA prepared by herself (origin "agent") is
 * decided by her owner / backup / a Super Admin (Agent Owner Standard v1). A confirmed change goes
 * through POST /api/workspace/[id] — the same route the forms use — so every role rule applies again.
 */
import type { User } from "@/lib/auth/types";
import { verifyAction } from "./action-token";
import { appendMessage, findCard, setCardState } from "./chats";
import { executeAction } from "./execute";
import { canDecide, type ApproverRole } from "./owner";
import { getAgentOwner } from "./owner-store";

/** Cards being saved right now (a double click must not save twice). */
const inFlight = new Set<string>();

export type ConfirmOutcome =
  | { ok: true; kind: "add" | "update" | "delete"; id: string; workspace: string; logKey: string; logLabel: string; note: string }
  | { ok: false; error: string; status: number };

export async function confirmCard(req: Request, me: User, chatId: string, token: string, via: "text" | "voice" = "text"): Promise<ConfirmOutcome> {
  const checked = verifyAction(token, me.id);
  if ("error" in checked) return { ok: false, error: checked.error, status: 400 };
  const a = checked.action;
  const card = chatId ? await findCard(me.id, chatId, token) : null;
  if (!card) return { ok: false, error: "This card is not in your chat any more.", status: 404 };
  if (card.state === "done") return { ok: false, error: "Already saved.", status: 409 };
  if (card.state === "cancelled") return { ok: false, error: "This card was cancelled. Ask TARA again.", status: 409 };
  if (card.state === "expired") return { ok: false, error: "This card has expired. Ask TARA again.", status: 409 };
  // A card asked for in this chat is confirmed by its requester. One TARA prepared by herself
  // (origin "agent") is decided by her owner (Agent Owner Standard v1).
  const agentMade = card.origin === "agent";
  const decision = canDecide({ origin: agentMade ? "agent" : "person", requesterId: agentMade ? null : me.id }, me, agentMade ? await getAgentOwner() : undefined);
  if (!decision.ok) return { ok: false, error: decision.error, status: 403 };
  if (inFlight.has(token)) return { ok: false, error: "Already saving.", status: 409 };
  inFlight.add(token);
  try {
    return await save(req, me, a, chatId, token, via, decision.as);
  } finally {
    inFlight.delete(token);
  }
}

async function save(req: Request, me: User, a: Parameters<typeof executeAction>[2], chatId: string, token: string, via: "text" | "voice", as: ApproverRole): Promise<ConfirmOutcome> {
  const r = await executeAction(req, me, a);
  if (!r.ok) {
    await setCardState(me.id, chatId, token, { state: "error", note: r.error }).catch(() => false);
    return { ok: false, error: r.error, status: r.status };
  }
  const verb = a.kind === "add" ? "Created" : a.kind === "update" ? "Updated" : "Deleted";
  const note = `✅ ${verb} in ${r.logLabel}.`;
  if (await setCardState(me.id, chatId, token, { state: "done", logKey: r.logKey, approvedBy: me.email, approvedAs: as }).catch(() => false)) {
    await appendMessage(chatId, { role: "assistant", content: note, via }).catch(() => undefined);
  }
  return { ok: true, kind: a.kind, id: r.id, workspace: r.workspace, logKey: r.logKey, logLabel: r.logLabel, note };
}

/** Cancel: nothing is changed in the logs. A card TARA prepared by herself is rejected only by her owner / backup / a Super Admin. */
export async function cancelCard(me: User, chatId: string, token: string, via: "text" | "voice" = "text"): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!chatId || !token) return { ok: true };
  const card = await findCard(me.id, chatId, token);
  if (card?.state === "expired") return { ok: true }; // already closed
  let approvedAs: ApproverRole = "requester";
  if (card?.origin === "agent") {
    const d = canDecide({ origin: "agent", requesterId: null }, me, await getAgentOwner());
    if (!d.ok) return { ok: false, error: d.error, status: 403 };
    approvedAs = d.as;
  }
  if (await setCardState(me.id, chatId, token, { state: "cancelled", approvedBy: me.email, approvedAs })) {
    await appendMessage(chatId, { role: "assistant", content: "👍 Okay, I won't save that.", via });
  }
  return { ok: true };
}
