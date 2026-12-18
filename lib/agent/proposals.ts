/**
 * The changes TARA prepared BY HERSELF (agent_proposals_techtrack) — the ledger of mission
 * work. SERVER-ONLY. Agent Autonomy Standard v1.
 *
 * A mission's card is either auto-run (saved straight away as the mission's runner, recorded
 * here as done / failed with source "mission") or waits here as pending for TARA's owner
 * (notifyOwnerWaiting). The owner, the backup or a Super Admin decides it on the IntelligenceOS
 * page; the change then goes through POST /api/workspace/[id] as the person who approved it,
 * so every role rule applies again. A pending row expires (status "expired") after
 * AGENT_PROPOSAL_TTL_HOURS; nothing is ever deleted.
 */
import { randomUUID } from "node:crypto";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import type { User } from "@/lib/auth/types";
import { record } from "@/lib/intos/activity";
import type { AgentAction } from "./action-token";
import type { AgentCard } from "./types";
import { executeAction } from "./execute";
import { canDecide } from "./owner";
import { getAgentOwner } from "./owner-store";
import { agentProposalTtlMs } from "./hygiene";
import { kindOf } from "./autonomy";

export type ProposalStatus = "pending" | "running" | "done" | "cancelled" | "expired" | "failed";

export interface AgentProposal {
  id: string;
  origin: "agent";
  source: string;
  status: ProposalStatus;
  kind: string;
  title: string;
  card: AgentCard;
  missionId: string | null;
  missionName: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decidedAs: string | null;
  note: string | null;
}

function toProposal(r: RowDataPacket): AgentProposal {
  let card: AgentCard;
  try {
    card = JSON.parse(String(r.card)) as AgentCard;
  } catch {
    card = { token: "", kind: "update", title: String(r.title), workspace: "", workspaceName: "", logLabel: "", fields: [] };
  }
  const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
  return {
    id: String(r.id),
    origin: "agent",
    source: String(r.source),
    status: r.status as ProposalStatus,
    kind: String(r.kind),
    title: String(r.title),
    card: { ...card, token: "" }, // the signed token never leaves the server
    missionId: r.mission_id ? String(r.mission_id) : null,
    missionName: r.mission_name ? String(r.mission_name) : null,
    createdAt: iso(r.created_at)!,
    expiresAt: iso(r.expires_at)!,
    decidedAt: iso(r.decided_at),
    decidedBy: r.decided_by ? String(r.decided_by) : null,
    decidedAs: r.decided_as ? String(r.decided_as) : null,
    note: r.note ? String(r.note) : null,
  };
}

/** Record a mission's card: pending (waiting for the owner) or already done / failed (auto-run). */
export async function insertProposal(p: {
  status: ProposalStatus;
  card: AgentCard;
  action: AgentAction;
  mission: { id: string; name: string } | null;
  runAsUserId: string | null;
  note?: string | null;
  decidedBy?: string | null;
  now?: Date;
}): Promise<string> {
  await ensureSchema();
  const id = randomUUID();
  const now = p.now ?? new Date();
  const done = p.status !== "pending";
  await getPool().query(
    `INSERT INTO agent_proposals_techtrack (id, origin, source, status, kind, title, card, action, mission_id, mission_name, run_as_user_id, created_at, expires_at, decided_at, decided_by, decided_as, note)
     VALUES (?, 'agent', 'mission', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      p.status,
      kindOf(p.action),
      String(p.card.title).slice(0, 255),
      JSON.stringify({ ...p.card, token: "" }),
      JSON.stringify(p.action),
      p.mission?.id ?? null,
      p.mission?.name ? p.mission.name.slice(0, 160) : null,
      p.runAsUserId,
      now,
      new Date(now.getTime() + agentProposalTtlMs()),
      done ? now : null,
      done ? (p.decidedBy ?? "auto-run") : null,
      done ? "auto" : null,
      p.note ? String(p.note).slice(0, 500) : null,
    ],
  );
  return id;
}

/** Proposals, newest first. status "waiting" = live pending only. */
export async function listProposals(opts: { status?: "waiting" | "recent"; limit?: number } = {}): Promise<AgentProposal[]> {
  await ensureSchema();
  const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50));
  const [rows] =
    opts.status === "waiting"
      ? await getPool().query<RowDataPacket[]>(
          "SELECT * FROM agent_proposals_techtrack WHERE status = 'pending' AND expires_at > ? ORDER BY created_at DESC LIMIT ?",
          [new Date(), limit],
        )
      : await getPool().query<RowDataPacket[]>("SELECT * FROM agent_proposals_techtrack ORDER BY created_at DESC LIMIT ?", [limit]);
  return rows.map(toProposal);
}

/** Live (pending, unexpired) proposals: for the waiting counts. */
export async function liveProposalStats(): Promise<{ status: string; expiresAt: Date; createdAt: Date }[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT status, expires_at, created_at FROM agent_proposals_techtrack WHERE status = 'pending' AND expires_at > ? LIMIT 1000",
    [new Date()],
  );
  return rows.map((r) => ({ status: String(r.status), expiresAt: new Date(r.expires_at), createdAt: new Date(r.created_at) }));
}

/**
 * The owner / backup / a Super Admin approves (confirm) or rejects (cancel) a pending proposal.
 * The row is CLAIMED first (pending → running), so a double click acts once.
 */
export async function decideProposal(
  req: Request,
  me: User,
  id: string,
  decision: "confirm" | "cancel",
): Promise<{ ok: true; status: ProposalStatus; note: string } | { ok: false; error: string; status: number }> {
  await ensureSchema();
  const p = getPool();
  const [rows] = await p.query<RowDataPacket[]>("SELECT * FROM agent_proposals_techtrack WHERE id = ? LIMIT 1", [id]);
  if (!rows.length) return { ok: false, error: "That proposal no longer exists.", status: 404 };
  const row = rows[0];
  if (row.status !== "pending") return { ok: false, error: `Already ${row.status}.`, status: 409 };
  if (new Date(row.expires_at).getTime() <= Date.now()) return { ok: false, error: "This proposal has expired.", status: 409 };
  const who = canDecide({ origin: "agent", requesterId: null }, me, await getAgentOwner());
  if (!who.ok) return { ok: false, error: who.error, status: 403 };
  const [claim] = await p.query<ResultSetHeader>(
    "UPDATE agent_proposals_techtrack SET status = 'running', decided_by = ?, decided_as = ?, decided_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?",
    [me.email, who.as, new Date(), id, new Date()],
  );
  if (claim.affectedRows !== 1) return { ok: false, error: "Someone else is deciding this right now.", status: 409 };
  const title = String(row.title);
  const mission = row.mission_name ? String(row.mission_name) : null;
  if (decision === "cancel") {
    await p.query("UPDATE agent_proposals_techtrack SET status = 'cancelled' WHERE id = ?", [id]);
    record({ kind: "proposal", state: "done", title: `Rejected by the owner: ${title}`, role: me.role, userId: me.id, source: "mission", mission });
    return { ok: true, status: "cancelled", note: "Rejected." };
  }
  let action: AgentAction;
  try {
    action = JSON.parse(String(row.action)) as AgentAction;
  } catch {
    await p.query("UPDATE agent_proposals_techtrack SET status = 'failed', note = ? WHERE id = ?", ["The stored change could not be read.", id]);
    return { ok: false, error: "The stored change could not be read.", status: 500 };
  }
  const r = await executeAction(req, me, action).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : "Could not save.", status: 500 }));
  if (!r.ok) {
    await p.query("UPDATE agent_proposals_techtrack SET status = 'failed', note = ? WHERE id = ?", [String(r.error).slice(0, 500), id]);
    record({ kind: "action", state: "failed", title: `Approved but failed: ${title}`, role: me.role, userId: me.id, source: "mission", mission });
    return { ok: false, error: r.error, status: r.status };
  }
  await p.query("UPDATE agent_proposals_techtrack SET status = 'done', note = ? WHERE id = ?", [`Saved in ${r.logLabel}.`, id]);
  record({ kind: "action", state: "done", title: `Approved and saved: ${title}`, role: me.role, userId: me.id, source: "mission", mission });
  return { ok: true, status: "done", note: `✅ Saved in ${r.logLabel}.` };
}

/** Expire every pending proposal past its expiry (status only; never deleted). Returns how many. */
export async function expireAgentProposals(now = new Date()): Promise<number> {
  await ensureSchema();
  const [res] = await getPool().query<ResultSetHeader>(
    "UPDATE agent_proposals_techtrack SET status = 'expired', note = COALESCE(note, 'Expired without a decision.') WHERE status = 'pending' AND expires_at <= ?",
    [now],
  );
  return res.affectedRows ?? 0;
}
