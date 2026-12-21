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
 *
 * IntelligenceOS Approvals (AGENT_API_SPEC §2d): the same pending rows are listed, approved and
 * rejected from IntelligenceOS (app/agent-api/actions/*) through decideProposal — the one confirm
 * path — AS the named person. action.proposed / action.decided go out through the signed emitter
 * (./proposal-events.ts), detached. A person's reject note is kept (decision_note); a fix with the
 * same dedupe_key that a person rejected in the last 14 days is not proposed again (proposalBlock).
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
import { announce, labelsFor } from "./proposal-events";
import { dedupeKeyFor, SUPPRESS_MS, type ProposalMeta } from "./proposal-wire";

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
  /** What the person wrote when deciding (a reject note is what TARA learns from). */
  decisionNote: string | null;
  dedupeKey: string | null;
}

/** The full stored row (server-only: the change itself and who the mission ran as). */
export interface ProposalRow extends AgentProposal {
  // structurally a ./proposal-wire StoredProposal (toWire / wireOf take it as is)
  action: AgentAction | null;
  runAsUserId: string | null;
  meta: ProposalMeta | null;
}

function parseJson<T>(v: unknown): T | null {
  if (v == null || v === "") return null;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return null;
  }
}

export function toRow(r: RowDataPacket): ProposalRow {
  return {
    ...toProposal(r),
    action: parseJson<AgentAction>(r.action),
    runAsUserId: r.run_as_user_id ? String(r.run_as_user_id) : null,
    meta: parseJson<ProposalMeta>(r.meta),
  };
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
    decisionNote: r.decision_note ? String(r.decision_note) : null,
    dedupeKey: r.dedupe_key ? String(r.dedupe_key) : null,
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
  dedupeKey?: string | null;
  meta?: ProposalMeta | null;
  source?: "mission" | "watcher";
  now?: Date;
}): Promise<string> {
  await ensureSchema();
  const id = randomUUID();
  const now = p.now ?? new Date();
  const done = p.status !== "pending";
  await getPool().query(
    `INSERT INTO agent_proposals_techtrack (id, origin, source, status, kind, title, card, action, mission_id, mission_name, run_as_user_id, created_at, expires_at, decided_at, decided_by, decided_as, note, dedupe_key, meta)
     VALUES (?, 'agent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      p.source ?? "mission",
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
      (p.dedupeKey || dedupeKeyFor(p.action, p.card.title)).slice(0, 200),
      p.meta ? JSON.stringify(p.meta) : null,
    ],
  );
  return id;
}

export type Block = { reason: "pending"; id: string } | { reason: "rejected"; id: string; note: string | null; decidedAt: string; decidedBy: string | null };

/**
 * Why a fix with this dedupe key must not be proposed now, or null: one is still waiting
 * (pending / running), or a person rejected it in the last 14 days.
 */
export async function proposalBlock(dedupeKey: string, now = new Date()): Promise<Block | null> {
  if (!dedupeKey) return null;
  await ensureSchema();
  const p = getPool();
  const [live] = await p.query<RowDataPacket[]>(
    "SELECT id FROM agent_proposals_techtrack WHERE dedupe_key = ? AND (status = 'running' OR (status = 'pending' AND expires_at > ?)) LIMIT 1",
    [dedupeKey, now],
  );
  if (live.length) return { reason: "pending", id: String(live[0].id) };
  const [rejected] = await p.query<RowDataPacket[]>(
    "SELECT id, decision_note, decided_at, decided_by FROM agent_proposals_techtrack WHERE dedupe_key = ? AND status = 'cancelled' AND decided_at >= ? ORDER BY decided_at DESC LIMIT 1",
    [dedupeKey, new Date(now.getTime() - SUPPRESS_MS)],
  );
  if (rejected.length) {
    const r = rejected[0];
    return { reason: "rejected", id: String(r.id), note: r.decision_note ? String(r.decision_note) : null, decidedAt: new Date(r.decided_at).toISOString(), decidedBy: r.decided_by ? String(r.decided_by) : null };
  }
  return null;
}

export type ProposeOutcome = { id: string } | { skipped: Block };

/**
 * Propose one agent-originated change (it waits for TARA's owner). Never a duplicate of one still
 * waiting, never again within 14 days of a person rejecting the same fix. Labels it for
 * IntelligenceOS Approvals and sends action.proposed (detached).
 */
export async function proposeChange(p: {
  card: AgentCard;
  action: AgentAction;
  mission: { id: string; name: string } | null;
  runAsUserId: string | null;
  dedupeKey?: string | null;
  meta?: ProposalMeta | null;
  source?: "mission" | "watcher";
  now?: Date;
}): Promise<ProposeOutcome> {
  const dedupeKey = (p.dedupeKey || dedupeKeyFor(p.action, p.card.title)).slice(0, 200);
  const block = await proposalBlock(dedupeKey, p.now);
  if (block) {
    console.info(`[agent:proposals] not proposed again (${block.reason}): ${dedupeKey}`);
    return { skipped: block };
  }
  const labels = await labelsFor(p.action).catch(() => ({}) as ProposalMeta);
  const id = await insertProposal({ ...p, status: "pending", dedupeKey, meta: { ...labels, ...(p.meta ?? {}) } });
  void getProposalRow(id)
    .then((row) => row && announce("action.proposed", [row]))
    .catch(() => undefined);
  return { id };
}

/** One stored proposal, or null. */
export async function getProposalRow(id: string): Promise<ProposalRow | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM agent_proposals_techtrack WHERE id = ? LIMIT 1", [id]);
  return rows.length ? toRow(rows[0]) : null;
}

/** What is still waiting that this person may decide (IntelligenceOS list_pending_actions). */
export async function listPendingFor(me: Pick<User, "id" | "role">, limit = 200): Promise<ProposalRow[]> {
  const who = canDecide({ origin: "agent", requesterId: null }, me, await getAgentOwner());
  if (!who.ok) return [];
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT * FROM agent_proposals_techtrack WHERE status = 'pending' AND expires_at > ? ORDER BY created_at DESC LIMIT ?",
    [new Date(), Math.min(200, Math.max(1, Math.trunc(Number(limit)) || 200))],
  );
  return rows.map(toRow);
}

/** What people rejected lately, with their notes: TARA reads these before she proposes again. */
export async function recentRejections(opts: { days?: number; limit?: number; now?: Date } = {}): Promise<{ title: string; kind: string; note: string | null; decidedAt: string; dedupeKey: string | null }[]> {
  await ensureSchema();
  const now = opts.now ?? new Date();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT title, kind, decision_note, decided_at, dedupe_key FROM agent_proposals_techtrack WHERE status = 'cancelled' AND decided_at >= ? ORDER BY decided_at DESC LIMIT ?",
    [new Date(now.getTime() - (opts.days ?? 14) * 24 * 3600_000), Math.min(50, Math.max(1, opts.limit ?? 15))],
  );
  return rows.map((r) => ({
    title: String(r.title),
    kind: String(r.kind),
    note: r.decision_note ? String(r.decision_note) : null,
    decidedAt: new Date(r.decided_at).toISOString(),
    dedupeKey: r.dedupe_key ? String(r.dedupe_key) : null,
  }));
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
 * The owner / backup / a Super Admin approves (confirm) or rejects (cancel) a pending proposal —
 * in TechTrack or from IntelligenceOS (as the named person). The row is CLAIMED first
 * (pending → running), so a double click acts once. `note` is kept with the decision.
 * 404 unknown, 409 no longer waiting, 403 this person may not decide it.
 */
export async function decideProposal(
  req: Request,
  me: User,
  id: string,
  decision: "confirm" | "cancel",
  opts: { note?: string | null } = {},
): Promise<{ ok: true; status: ProposalStatus; note: string } | { ok: false; error: string; status: number; decided?: ProposalStatus }> {
  await ensureSchema();
  const p = getPool();
  const [rows] = await p.query<RowDataPacket[]>("SELECT * FROM agent_proposals_techtrack WHERE id = ? LIMIT 1", [id]);
  if (!rows.length) return { ok: false, error: "That proposal no longer exists.", status: 404 };
  const row = rows[0];
  if (row.status !== "pending") return { ok: false, error: `Already ${row.status}.`, status: 409 };
  if (new Date(row.expires_at).getTime() <= Date.now()) return { ok: false, error: "This proposal has expired.", status: 409 };
  const who = canDecide({ origin: "agent", requesterId: null }, me, await getAgentOwner());
  if (!who.ok) return { ok: false, error: who.error, status: 403 };
  const note = String(opts.note ?? "").replace(/\s+/g, " ").trim().slice(0, 500) || null;
  const [claim] = await p.query<ResultSetHeader>(
    "UPDATE agent_proposals_techtrack SET status = 'running', decided_by = ?, decided_as = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'pending' AND expires_at > ?",
    [me.email, who.as, new Date(), note, id, new Date()],
  );
  if (claim.affectedRows !== 1) return { ok: false, error: "Someone else is deciding this right now.", status: 409 };
  const title = String(row.title);
  const mission = row.mission_name ? String(row.mission_name) : null;
  const decided = () => announceById(id);
  if (decision === "cancel") {
    await p.query("UPDATE agent_proposals_techtrack SET status = 'cancelled' WHERE id = ?", [id]);
    record({ kind: "proposal", state: "done", title: `Rejected by the owner: ${title}${note ? ` — ${note}` : ""}`.slice(0, 255), role: me.role, userId: me.id, source: "mission", mission });
    decided();
    return { ok: true, status: "cancelled", note: "Rejected." };
  }
  let action: AgentAction;
  try {
    action = JSON.parse(String(row.action)) as AgentAction;
  } catch {
    await p.query("UPDATE agent_proposals_techtrack SET status = 'failed', note = ? WHERE id = ?", ["The stored change could not be read.", id]);
    decided();
    return { ok: false, error: "The stored change could not be read.", status: 500, decided: "failed" };
  }
  const r = await executeAction(req, me, action).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : "Could not save.", status: 500 }));
  if (!r.ok) {
    await p.query("UPDATE agent_proposals_techtrack SET status = 'failed', note = ? WHERE id = ?", [String(r.error).slice(0, 500), id]);
    record({ kind: "action", state: "failed", title: `Approved but failed: ${title}`, role: me.role, userId: me.id, source: "mission", mission });
    decided();
    return { ok: false, error: r.error, status: r.status, decided: "failed" };
  }
  await p.query("UPDATE agent_proposals_techtrack SET status = 'done', note = ? WHERE id = ?", [`Saved in ${r.logLabel}.`, id]);
  record({ kind: "action", state: "done", title: `Approved and saved: ${title}`, role: me.role, userId: me.id, source: "mission", mission });
  decided();
  return { ok: true, status: "done", note: `✅ Saved in ${r.logLabel}.` };
}

/** action.decided for one proposal, detached: never throws, never delays the decision. */
function announceById(id: string): void {
  void getProposalRow(id)
    .then((row) => row && announce("action.decided", [row]))
    .catch(() => undefined);
}

/** Expire every pending proposal past its expiry (status only; never deleted). Returns how many. */
export async function expireAgentProposals(now = new Date()): Promise<number> {
  await ensureSchema();
  const p = getPool();
  const [due] = await p.query<RowDataPacket[]>("SELECT id FROM agent_proposals_techtrack WHERE status = 'pending' AND expires_at <= ? LIMIT 1000", [now]);
  if (!due.length) return 0;
  const ids = due.map((r) => String(r.id));
  const [res] = await p.query<ResultSetHeader>(
    "UPDATE agent_proposals_techtrack SET status = 'expired', note = COALESCE(note, 'Expired without a decision.') WHERE status = 'pending' AND expires_at <= ? AND id IN (?)",
    [now, ids],
  );
  // tell IntelligenceOS (≤ 200 per event), detached
  void (async () => {
    const [rows] = await p.query<RowDataPacket[]>("SELECT * FROM agent_proposals_techtrack WHERE status = 'expired' AND id IN (?)", [ids]);
    const list = rows.map(toRow);
    for (let i = 0; i < list.length; i += 200) await announce("action.decided", list.slice(i, i + 200));
  })().catch(() => undefined);
  return res.affectedRows ?? 0;
}
