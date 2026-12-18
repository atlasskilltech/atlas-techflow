/**
 * TARA's live activity (ATLAS Agent Activity spec v1). SERVER-ONLY.
 *
 * record() writes one row to agent_activity_techtrack — detached and best-effort,
 * never on a request's critical path, never throws. summarize() answers the
 * tara_activity pull: { persona, status, today, recent }. Titles never carry
 * personal values (scrubTitle drops e-mails, long digit runs, PAN / Aadhaar).
 * Rows are kept 7 days.
 */
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { roleLabel } from "@/lib/auth/roles";
import { AGENT_NAME } from "@/lib/agent/persona";
import { ACTION_TTL_MS } from "@/lib/agent/action-token";

export type ActivityKind = "ask" | "intos" | "proposal" | "action" | "brain" | "memory" | "settings" | "mission";
export type ActivityState = "started" | "done" | "failed" | "waiting";

export interface Activity {
  id: string;
  kind: ActivityKind;
  state: ActivityState;
  title: string;
  ref: string | null;
  count: number | null;
  durationMs: number | null;
  actorRole: string | null;
  startedAt: string;
  endedAt: string | null;
}

const KEEP_MS = 7 * 24 * 3600 * 1000;
const WORKING_MS = 30 * 60 * 1000;

/** A title with no personal values, at most 140 characters. Pure. */
export function scrubTitle(t: string): string {
  return String(t ?? "")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "[id]")
    .replace(/\d[\d\s-]{6,}\d/g, "[number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

/** "a Standard User", "an Admin". */
export function actorOf(role: string | null | undefined): string {
  const label = roleLabel(role) || "user";
  return `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label}`;
}

export function record(a: {
  kind: ActivityKind;
  state: ActivityState;
  title: string;
  ref?: string | null;
  count?: number | null;
  durationMs?: number | null;
  role?: string | null;
  userId?: string | null;
  /** "mission" for work a mission did by itself (Agent Autonomy Standard v1). */
  source?: string | null;
  /** The mission's name, when source = mission. */
  mission?: string | null;
}): void {
  const now = new Date();
  void (async () => {
    try {
      await ensureSchema();
      const p = getPool();
      await p.query(
        `INSERT INTO agent_activity_techtrack (id, kind, state, title, ref, item_count, duration_ms, actor_role, user_id, source, mission, started_at, ended_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(),
          a.kind,
          a.state,
          scrubTitle(a.title),
          a.ref ?? null,
          a.count ?? null,
          a.durationMs ?? null,
          a.role ? roleLabel(a.role) : null,
          a.userId ?? null,
          a.source ? String(a.source).slice(0, 16) : null,
          a.mission ? scrubTitle(a.mission).slice(0, 160) : null,
          a.durationMs ? new Date(now.getTime() - a.durationMs) : now,
          a.state === "started" || a.state === "waiting" ? null : now,
        ],
      );
      if (Math.random() < 0.02) await p.query("DELETE FROM agent_activity_techtrack WHERE started_at < ?", [new Date(Date.now() - KEEP_MS)]);
    } catch (err) {
      console.error("[intos:activity]", err instanceof Error ? err.message : err);
    }
  })();
}

/** Start of today in IST, as a Date. */
export function istDayStart(now = Date.now()): Date {
  const IST = 5.5 * 3600 * 1000;
  const d = new Date(now + IST);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST);
}

/** status / today / recent from activity rows (newest first). Pure. */
export function summarizeRows(rows: Activity[], waitingConfirmations: number, now = Date.now()) {
  const closed = new Set(rows.filter((r) => r.ref && (r.state === "done" || r.state === "failed")).map((r) => r.ref));
  const workingNow = rows.filter((r) => r.state === "started" && now - Date.parse(r.startedAt) < WORKING_MS && !(r.ref && closed.has(r.ref)));
  const since = istDayStart(now).getTime();
  const today = { asks: 0, proposals: 0, actions: 0, missions: 0, failures: 0 };
  for (const r of rows) {
    if (Date.parse(r.startedAt) < since) continue;
    if ((r.kind === "ask" || r.kind === "intos") && r.state !== "started") today.asks++;
    if (r.kind === "proposal") today.proposals++;
    if (r.kind === "action" && r.state === "done") today.actions++;
    if (r.state === "failed") today.failures++;
  }
  return {
    persona: AGENT_NAME,
    status: {
      state: workingNow.length ? "working" : waitingConfirmations > 0 ? "waiting" : "idle",
      workingNow,
      waitingConfirmations,
      lastActivityAt: rows[0]?.endedAt ?? rows[0]?.startedAt ?? null,
    },
    today,
  };
}

/** The tara_activity answer. A non-admin (userId given) sees only their own rows. */
export async function summarize(opts: { userId: string | null; since?: string | null; limit?: number }) {
  await ensureSchema();
  const p = getPool();
  const limit = Math.min(100, Math.max(1, Number(opts.limit) || 30));
  const where: string[] = ["started_at >= ?"];
  const args: unknown[] = [new Date(Date.now() - KEEP_MS)];
  if (opts.userId) {
    where.push("user_id = ?");
    args.push(opts.userId);
  }
  const [rows] = await p.query<RowDataPacket[]>(
    `SELECT * FROM agent_activity_techtrack WHERE ${where.join(" AND ")} ORDER BY started_at DESC LIMIT 300`,
    args,
  );
  const acts: Activity[] = rows.map((r) => ({
    id: String(r.id),
    kind: r.kind,
    state: r.state,
    title: String(r.title),
    ref: r.ref ? String(r.ref) : null,
    count: r.item_count == null ? null : Number(r.item_count),
    durationMs: r.duration_ms == null ? null : Number(r.duration_ms),
    actorRole: r.actor_role ? String(r.actor_role) : null,
    startedAt: new Date(r.started_at).toISOString(),
    endedAt: r.ended_at ? new Date(r.ended_at).toISOString() : null,
  }));
  // cards still waiting for Confirm in TARA chats (an org-wide count, or the person's own)
  const [cards] = await p.query<RowDataPacket[]>(
    `SELECT m.cards FROM agent_messages_techtrack m ${opts.userId ? "JOIN agent_chats_techtrack c ON c.id = m.chat_id" : ""}
      WHERE m.cards IS NOT NULL AND m.created_at >= ? ${opts.userId ? "AND c.user_id = ?" : ""} LIMIT 500`,
    opts.userId ? [new Date(Date.now() - ACTION_TTL_MS), opts.userId] : [new Date(Date.now() - ACTION_TTL_MS)],
  );
  let waiting = 0;
  for (const r of cards) {
    try {
      waiting += (JSON.parse(String(r.cards)) as { state?: string }[]).filter((c) => !c.state).length;
    } catch {
      /* a damaged row counts as nothing */
    }
  }
  const sinceMs = opts.since ? Date.parse(opts.since) : NaN;
  const recent = acts.filter((a) => Number.isNaN(sinceMs) || Date.parse(a.startedAt) > sinceMs).slice(0, limit);
  return { ...summarizeRows(acts, waiting), recent, scope: opts.userId ? "own" : "org" };
}

/** One finished TARA turn → activity rows (the ask, plus a raised ticket or a card waiting). */
export function recordTurn(
  me: { id: string; role: string },
  out: { proposals: { kind: string; state?: string; logLabel?: string }[] },
  opts: { kind: "ask" | "intos"; ms: number; failed?: boolean },
): void {
  const who = actorOf(me.role);
  record({
    kind: opts.kind,
    state: opts.failed ? "failed" : "done",
    title: opts.kind === "intos" ? `Answered ${who} asking through IntelligenceOS` : `Answered ${who}`,
    durationMs: opts.ms,
    role: me.role,
    userId: me.id,
  });
  for (const p of out.proposals) {
    const what = p.kind === "add" ? "a new" : p.kind === "update" ? "a change to a" : "removing a";
    const entry = (p.logLabel || "log entry").replace(/ log$/i, "").toLowerCase();
    if (p.state === "done") record({ kind: "action", state: "done", title: `Raised ${what === "a new" ? "a" : what} ${entry} for ${who}`, role: me.role, userId: me.id });
    else if (!p.state) record({ kind: "proposal", state: "waiting", title: `Prepared ${what} ${entry} for ${who} to confirm`, role: me.role, userId: me.id });
  }
}
