/**
 * Proposal expiry and waiting counts (ATLAS Agent Autonomy Standard v1, Phase 3). Client-safe and pure.
 *
 * Agent-originated proposals (a mission's, waiting for TARA's owner) expire after
 * AGENT_PROPOSAL_TTL_HOURS (default 168 = 7 days). Person-originated cards keep their own TTL
 * (the signed card is valid ACTION_TTL_MS = 30 min). Expiry only sets status "expired" — nothing
 * is deleted. Only LIVE items (pending, not expired) are counted as waiting.
 */
import { ACTION_TTL_MS } from "./action-token";

export const DEFAULT_AGENT_TTL_HOURS = 168;

export function agentProposalTtlMs(env: Record<string, string | undefined> = process.env): number {
  const h = Number(env.AGENT_PROPOSAL_TTL_HOURS);
  return (Number.isFinite(h) && h > 0 ? h : DEFAULT_AGENT_TTL_HOURS) * 3600_000;
}

/** A person-originated card's lifetime: its signed token's (30 min). */
export const PERSON_CARD_TTL_MS = ACTION_TTL_MS;

export function isLive(p: { status: string; expiresAt: string | Date }, now = Date.now()): boolean {
  return p.status === "pending" && new Date(p.expiresAt).getTime() > now;
}

/** Cards on a stored chat message that are past their TTL and still undecided → expired. Pure. */
export function expireCards<T extends { state?: string }>(cards: T[], createdAt: Date, now = Date.now()): { cards: T[]; changed: number } {
  if (now - createdAt.getTime() <= PERSON_CARD_TTL_MS) return { cards, changed: 0 };
  let changed = 0;
  const out = cards.map((c) => {
    if (c.state) return c;
    changed++;
    return { ...c, state: "expired" };
  });
  return { cards: out, changed };
}

/** waitingConfirmations / waitingForOwner / oldestWaitingAt from live items. Pure. */
export function waitingSummary(
  personCards: { createdAt: Date | string }[],
  agentProposals: { status: string; expiresAt: string | Date; createdAt: string | Date }[],
  now = Date.now(),
): { waitingConfirmations: number; waitingForOwner: number; oldestWaitingAt: string | null } {
  const livePerson = personCards.filter((c) => now - new Date(c.createdAt).getTime() <= PERSON_CARD_TTL_MS);
  const liveAgent = agentProposals.filter((p) => isLive(p, now));
  const times = [...livePerson, ...liveAgent].map((x) => new Date(x.createdAt).getTime()).filter((t) => Number.isFinite(t));
  return {
    waitingConfirmations: livePerson.length + liveAgent.length,
    waitingForOwner: liveAgent.length,
    oldestWaitingAt: times.length ? new Date(Math.min(...times)).toISOString() : null,
  };
}
