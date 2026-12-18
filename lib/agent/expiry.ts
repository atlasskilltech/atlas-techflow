/**
 * The expiry sweep (Agent Autonomy Standard v1, Phase 3). SERVER-ONLY. Runs at least hourly from
 * TARA's tick. Agent-originated proposals past AGENT_PROPOSAL_TTL_HOURS → status "expired";
 * person-originated cards in chats past their 30-minute TTL and still undecided → state "expired".
 * Nothing is deleted. The first run expires the whole backlog (a cursor walks the old messages).
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { record } from "@/lib/intos/activity";
import { expireCards, PERSON_CARD_TTL_MS } from "./hygiene";
import { expireAgentProposals } from "./proposals";
import { getSetting, putSetting } from "./settings-store";
import type { AgentCard } from "./types";

const CURSOR_KEY = "card_expiry_cursor";
const BATCH = 500;

/** Expire undecided chat cards older than their TTL, walking messages by id from the saved cursor. */
export async function expireChatCards(now = Date.now(), maxBatches = 20): Promise<number> {
  await ensureSchema();
  const p = getPool();
  let cursor = Number((await getSetting<number>(CURSOR_KEY)) ?? 0) || 0;
  const cutoff = new Date(now - PERSON_CARD_TTL_MS);
  let expired = 0;
  for (let b = 0; b < maxBatches; b++) {
    const [rows] = await p.query<RowDataPacket[]>(
      "SELECT id, cards, created_at FROM agent_messages_techtrack WHERE id > ? AND created_at < ? ORDER BY id ASC LIMIT ?",
      [cursor, cutoff, BATCH],
    );
    if (!rows.length) break;
    for (const r of rows) {
      cursor = Number(r.id);
      if (!r.cards) continue;
      let cards: AgentCard[];
      try {
        cards = JSON.parse(String(r.cards)) as AgentCard[];
      } catch {
        continue;
      }
      if (!Array.isArray(cards) || !cards.length) continue;
      const out = expireCards(cards, new Date(r.created_at), now);
      if (!out.changed) continue;
      await p.query("UPDATE agent_messages_techtrack SET cards = ? WHERE id = ?", [JSON.stringify(out.cards), r.id]);
      expired += out.changed;
    }
    if (rows.length < BATCH) break;
  }
  await putSetting(CURSOR_KEY, cursor, "expiry-sweep");
  return expired;
}

/** Both halves. Never throws; logs one activity row only when something expired. */
export async function runExpirySweep(now = new Date()): Promise<{ proposals: number; cards: number }> {
  let proposals = 0;
  let cards = 0;
  try {
    proposals = await expireAgentProposals(now);
  } catch (err) {
    console.error("[agent:expiry] proposals", err instanceof Error ? err.message : err);
  }
  try {
    cards = await expireChatCards(now.getTime());
  } catch (err) {
    console.error("[agent:expiry] cards", err instanceof Error ? err.message : err);
  }
  if (proposals || cards) record({ kind: "proposal", state: "done", title: `Expired ${proposals + cards} undecided change(s)`, count: proposals + cards });
  return { proposals, cards };
}
