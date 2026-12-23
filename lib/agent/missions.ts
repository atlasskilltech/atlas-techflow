/**
 * TARA's missions (agent_missions_techtrack): the store, the scheduler tick and the runner.
 * SERVER-ONLY. ATLAS Agent Autonomy Standard v1. Rules in ./missions-core.ts and ./autonomy.ts.
 *
 * - A run is CLAIMED with a conditional UPDATE that moves next_run_at forward (compare-and-set on
 *   the value read), so several server processes never run one mission twice. A missed run is
 *   skipped, not replayed. The tick runs in the web process (lib/sync/scheduler.ts) — TechTrack has
 *   no separate worker, so missions never depend on an optional process.
 * - It runs as TARA's owner (fallback: the first active Super Admin). Reads use Super-Admin-equivalent
 *   scope (every team type + techtrack_database); writes go through POST /api/workspace/[id] as the
 *   runner, inside their own permissions.
 * - Each card it prepares is auto-run (kinds in autoRunKinds) or waits for the owner (notifyOwnerWaiting).
 *   Every outcome is recorded (agent_proposals_techtrack + activity, source "mission"); a failure is
 *   recorded and never thrown out of the sweep.
 * - The hourly watcher only reads and alerts; where the fix is clear (an open entry with nobody
 *   assigned whose platform has a Platform owner) it PROPOSES it (./watcher-fixes.ts) — always
 *   waiting for a person, whatever the autonomy setting; never the same fix twice while one waits,
 *   never again for 14 days after a person rejected it. Turning the watcher off stops it.
 * - The daily analysis is told what people rejected lately, with their notes, before it proposes.
 * - The report goes to the owner + backup in-app and by e-mail. With no owner the in-app bell goes to the
 *   Super Admins and the e-mail to the Tech mailbox ONLY — never to the Super Admins (owner rule, Dec 2026).
 */
import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { findById, listAll } from "@/lib/db/users";
import { allConfigs, defaultTypeId } from "@/lib/db/team-types";
import { loadWorkspace } from "@/lib/db/workspace";
import { isActiveUser } from "@/lib/auth/active";
import { isSuperAdmin } from "@/lib/auth/roles";
import type { User } from "@/lib/auth/types";
import { notify } from "@/lib/notifications/store";
import { sendMail } from "@/lib/email/sendgrid";
import { renderMissionEmail } from "@/lib/email/agent";
import { AGENT_FROM_NAME } from "@/lib/email/shell";
import { record } from "@/lib/intos/activity";
import { runAs } from "@/lib/intos/acting";
import { buildBrain } from "@/lib/intos/brain";
import { runAgent } from "./agent";
import { AiError } from "./openai";
import { portalTickets, visiblePortalTickets } from "./portal-tickets";
import { verifyAction } from "./action-token";
import { executeAction } from "./execute";
import { getAgentOwner, notifyOwnerWaiting } from "./owner-store";
import { agentEmailRecipients, waitingRecipients } from "./owner";
import { getAutonomy } from "./autonomy-store";
import { KIND_LABELS, kindOf, routeFor, type AutonomySetting } from "./autonomy";
import { insertProposal, proposalBlock, proposeChange, recentRejections } from "./proposals";
import { assignOwnerFixes } from "./watcher-fixes";
import { dedupeKeyFor } from "./proposal-wire";
import { isNothingNew, lastReport, nextRunAt, NOTHING_NEW, QUIET_PREFIX, SEEDS, watcherDecision, type MissionKind, type MissionSchedule, type MissionView } from "./missions-core";
import type { AgentCard } from "./types";
import { aiKey } from "./openai";
import { putSetting } from "./settings-store";

interface MissionRow extends MissionView {
  prompt: string | null;
  lastAlertKey: string | null;
}

function toMission(r: RowDataPacket): MissionRow {
  const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
  return {
    id: String(r.id),
    key: r.mission_key ? String(r.mission_key) : null,
    name: String(r.name),
    kind: r.kind as MissionKind,
    schedule: r.schedule as MissionSchedule,
    atMinute: Number(r.at_minute ?? 0),
    enabled: !!Number(r.enabled),
    nextRunAt: iso(r.next_run_at)!,
    lastRunAt: iso(r.last_run_at),
    lastOk: r.last_ok == null ? null : !!Number(r.last_ok),
    lastSummary: r.last_summary ? String(r.last_summary) : null,
    mayPrepare: r.may_prepare == null ? true : !!Number(r.may_prepare),
    onlyWhenAlert: r.kind === "watcher" ? true : !!Number(r.only_when_alert ?? 0),
    prompt: r.prompt ? String(r.prompt) : null,
    lastAlertKey: r.last_alert_key ? String(r.last_alert_key) : null,
  };
}

let seeded: Promise<void> | null = null;

/** Seed TARA's standing missions once (INSERT IGNORE on the fixed key: an admin's change is kept). */
export function ensureSeeds(): Promise<void> {
  if (!seeded) {
    seeded = (async () => {
      await ensureSchema();
      const now = new Date();
      for (const s of SEEDS) {
        await getPool().query(
          `INSERT IGNORE INTO agent_missions_techtrack (id, mission_key, name, kind, prompt, schedule, at_minute, enabled, run_as_user_id, created_by, next_run_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, 'seed', ?, ?, ?)`,
          [randomUUID(), s.key, s.name, s.kind, s.prompt, s.schedule, s.atMinute, nextRunAt(s.schedule, s.atMinute, now), now, now],
        );
      }
    })().catch((err) => {
      seeded = null;
      throw err;
    });
  }
  return seeded;
}

export async function listMissions(): Promise<MissionView[]> {
  await ensureSeeds();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM agent_missions_techtrack ORDER BY created_at ASC");
  return rows.map(toMission).map((m) => {
    const { prompt, lastAlertKey, ...view } = m;
    void prompt;
    void lastAlertKey;
    return view;
  });
}

export async function setMissionEnabled(id: string, enabled: boolean, me: Pick<User, "id" | "role">): Promise<boolean> {
  await ensureSeeds();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM agent_missions_techtrack WHERE id = ? LIMIT 1", [id]);
  if (!rows.length) return false;
  const m = toMission(rows[0]);
  const now = new Date();
  await getPool().query("UPDATE agent_missions_techtrack SET enabled = ?, next_run_at = ?, updated_at = ? WHERE id = ?", [
    enabled ? 1 : 0,
    nextRunAt(m.schedule, m.atMinute, now),
    now,
    id,
  ]);
  record({ kind: "settings", state: "done", title: `${enabled ? "Turned on" : "Turned off"} the mission "${m.name}"`, role: me.role, userId: me.id });
  return true;
}

/** One mission with its prompt (the agent page's Edit), or null. */
export async function getMission(id: string): Promise<(MissionView & { prompt: string | null }) | null> {
  await ensureSeeds();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM agent_missions_techtrack WHERE id = ? LIMIT 1", [id]);
  if (!rows.length) return null;
  const { lastAlertKey, ...m } = toMission(rows[0]);
  void lastAlertKey;
  return m;
}

/** A new custom mission (the agent page's + New). It runs as TARA's owner, like the standing ones. */
export async function createMission(
  input: { name: string; prompt: string; schedule: MissionSchedule; atMinute: number; mayPrepare: boolean; onlyWhenAlert?: boolean; enabled?: boolean },
  me: Pick<User, "id" | "role" | "email">,
): Promise<string> {
  await ensureSeeds();
  const id = randomUUID();
  const now = new Date();
  await getPool().query(
    `INSERT INTO agent_missions_techtrack (id, mission_key, name, kind, prompt, schedule, at_minute, enabled, may_prepare, only_when_alert, run_as_user_id, created_by, next_run_at, created_at, updated_at)
     VALUES (?, NULL, ?, 'custom', ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
    [id, input.name.slice(0, 160), input.prompt.slice(0, 4000), input.schedule, input.atMinute, input.enabled === false ? 0 : 1, input.mayPrepare ? 1 : 0, input.onlyWhenAlert === false ? 0 : 1, me.email, nextRunAt(input.schedule, input.atMinute, now), now, now],
  );
  record({ kind: "settings", state: "done", title: `Added the ${input.enabled === false ? "draft (off) " : ""}mission "${input.name.slice(0, 80)}"`, role: me.role, userId: me.id });
  return id;
}

/** Edit a mission: name and prompt (custom missions only), schedule and "may prepare changes" (any). */
export async function updateMission(
  id: string,
  patch: { name?: string; prompt?: string; schedule?: MissionSchedule; atMinute?: number; mayPrepare?: boolean; onlyWhenAlert?: boolean },
  me: Pick<User, "id" | "role">,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const m = await getMission(id);
  if (!m) return { ok: false, error: "No such mission.", status: 404 };
  if ((patch.name !== undefined || patch.prompt !== undefined) && m.kind !== "custom") {
    if ((patch.name !== undefined && patch.name !== m.name) || (patch.prompt !== undefined && patch.prompt !== (m.prompt ?? ""))) {
      return { ok: false, error: "A standing mission keeps its name and task — you can change when it runs, or turn it off.", status: 400 };
    }
  }
  const schedule = patch.schedule ?? m.schedule;
  const atMinute = patch.atMinute ?? m.atMinute;
  const now = new Date();
  await getPool().query(
    "UPDATE agent_missions_techtrack SET name = ?, prompt = ?, schedule = ?, at_minute = ?, may_prepare = ?, only_when_alert = ?, next_run_at = ?, updated_at = ? WHERE id = ?",
    [
      (patch.name ?? m.name).slice(0, 160),
      m.kind === "custom" ? (patch.prompt ?? m.prompt ?? "").slice(0, 4000) : m.prompt,
      schedule,
      atMinute,
      (patch.mayPrepare ?? m.mayPrepare ?? true) ? 1 : 0,
      (patch.onlyWhenAlert ?? m.onlyWhenAlert ?? false) ? 1 : 0,
      nextRunAt(schedule, atMinute, now),
      now,
      id,
    ],
  );
  record({ kind: "settings", state: "done", title: `Changed the mission "${(patch.name ?? m.name).slice(0, 80)}"`, role: me.role, userId: me.id });
  return { ok: true };
}

/** Delete a custom mission (the standing ones can only be turned off). */
export async function deleteMission(id: string, me: Pick<User, "id" | "role">): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const m = await getMission(id);
  if (!m) return { ok: false, error: "No such mission.", status: 404 };
  if (m.kind !== "custom") return { ok: false, error: "A standing mission can't be deleted — turn it off instead.", status: 400 };
  await getPool().query("DELETE FROM agent_missions_techtrack WHERE id = ? AND kind = 'custom'", [id]);
  record({ kind: "settings", state: "done", title: `Deleted the mission "${m.name.slice(0, 80)}"`, role: me.role, userId: me.id });
  return { ok: true };
}

/** Missions running in this process right now (Run now + the tick never overlap here). */
const running = new Set<string>();

/** Run one mission now, detached. False when it is unknown or already running. */
export async function runMissionNow(id: string): Promise<boolean> {
  await ensureSeeds();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM agent_missions_techtrack WHERE id = ? LIMIT 1", [id]);
  if (!rows.length || running.has(id)) return false;
  void runMission(toMission(rows[0])).catch((err) => console.error("[agent:missions] run", err));
  return true;
}

/** Claim and run every due mission. Never throws. */
export async function tickMissions(now = new Date()): Promise<number> {
  try {
    await ensureSeeds();
    const p = getPool();
    const [due] = await p.query<RowDataPacket[]>("SELECT * FROM agent_missions_techtrack WHERE enabled = 1 AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT 5", [now]);
    let ran = 0;
    for (const r of due) {
      const m = toMission(r);
      // compare-and-set on the next_run_at we read: only one process wins the claim
      const [claim] = await p.query<ResultSetHeader>("UPDATE agent_missions_techtrack SET next_run_at = ?, updated_at = ? WHERE id = ? AND next_run_at = ?", [
        nextRunAt(m.schedule, m.atMinute, now),
        now,
        m.id,
        r.next_run_at,
      ]);
      if (claim.affectedRows !== 1) continue;
      await runMission(m).catch((err) => console.error("[agent:missions] run", err));
      ran++;
    }
    return ran;
  } catch (err) {
    console.error("[agent:missions] tick", err instanceof Error ? err.message : err);
    return 0;
  }
}

/** Who runs, who reads, and who is told. */
export async function missionPeople(): Promise<{ runner: User | null; reader: User | null; recipients: string[]; mailTo: string[] }> {
  const setting = await getAgentOwner();
  const users = await listAll().catch(() => [] as User[]);
  const supers = users.filter((u) => isActiveUser(u) && isSuperAdmin(u.role));
  let owner: User | null = null;
  if (setting.owner) {
    const u = await findById(setting.owner.userId).catch(() => null);
    if (u && isActiveUser(u)) owner = u;
  }
  const runner = owner ?? supers[0] ?? null;
  return { runner, reader: supers[0] ?? runner, recipients: waitingRecipients(setting, supers.map((u) => u.email)), mailTo: agentEmailRecipients(setting) };
}

/** A Request for the work a mission does with no browser behind it (runAs gives the identity). */
function missionRequest(): Request {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return new Request(`${base}/api/agent/missions`);
}

export interface CardOutcome {
  title: string;
  kind: string;
  outcome: "saved" | "waiting" | "failed" | "skipped";
  note?: string;
}

/**
 * Auto-run or send to the owner each card a mission prepared. One failure never stops the rest. Exported for tests.
 * A fix that is already waiting, or that a person rejected in the last 14 days (same dedupe key), is skipped.
 */
export async function applyMissionCards(
  cards: AgentCard[],
  opts: { runner: User; mission: { id: string; name: string }; autonomy: AutonomySetting; recipients: string[]; workspace: string },
  deps: {
    execute?: typeof executeAction;
    insert?: typeof insertProposal;
    propose?: typeof proposeChange;
    block?: typeof proposalBlock;
    notifyOwner?: typeof notifyOwnerWaiting;
  } = {},
): Promise<CardOutcome[]> {
  const execute = deps.execute ?? executeAction;
  const insert = deps.insert ?? insertProposal;
  const propose = deps.propose ?? proposeChange;
  const block = deps.block ?? proposalBlock;
  const notifyOwner = deps.notifyOwner ?? notifyOwnerWaiting;
  const out: CardOutcome[] = [];
  for (const card of cards.slice(0, Math.max(0, opts.autonomy.maxProposalsPerRun))) {
    try {
      if (card.state === "done") {
        out.push({ title: card.title, kind: card.kind, outcome: "saved" });
        continue;
      }
      const checked = verifyAction(card.token, opts.runner.id);
      if ("error" in checked) {
        out.push({ title: card.title, kind: card.kind, outcome: "failed", note: checked.error });
        continue;
      }
      const action = checked.action;
      const kind = kindOf(action);
      const dedupeKey = dedupeKeyFor(action, card.title);
      if (routeFor(kind, opts.autonomy) === "auto") {
        const b = await block(dedupeKey);
        if (b) {
          out.push({ title: card.title, kind: card.kind, outcome: "skipped", note: b.reason === "rejected" ? `rejected by a person lately${b.note ? `: ${b.note}` : ""}` : "already waiting" });
          continue;
        }
        const r = await runAs(opts.runner.id, () => execute(missionRequest(), opts.runner, action)).catch((err: unknown) => ({
          ok: false as const,
          error: err instanceof Error ? err.message : "Could not save.",
          status: 500,
        }));
        await insert({
          status: r.ok ? "done" : "failed",
          card: { ...card, origin: "agent" },
          action,
          mission: opts.mission,
          runAsUserId: opts.runner.id,
          note: r.ok ? `Saved by itself in ${r.logLabel}.` : r.error,
          decidedBy: "auto-run",
        }).catch((err) => console.error("[agent:missions] ledger", err));
        record({
          kind: "action",
          state: r.ok ? "done" : "failed",
          title: `${r.ok ? "Did by itself" : "Could not do by itself"}: ${KIND_LABELS[kind]} — ${card.title}`,
          role: opts.runner.role,
          userId: opts.runner.id,
          source: "mission",
          mission: opts.mission.name,
        });
        out.push({ title: card.title, kind: card.kind, outcome: r.ok ? "saved" : "failed", ...(r.ok ? {} : { note: r.error }) });
      } else {
        const r = await propose({ card: { ...card, origin: "agent" }, action, mission: opts.mission, runAsUserId: opts.runner.id, dedupeKey, meta: { origin: "mission" } });
        if ("skipped" in r) {
          const b = r.skipped;
          out.push({ title: card.title, kind: card.kind, outcome: "skipped", note: b.reason === "rejected" ? `rejected by a person lately${b.note ? `: ${b.note}` : ""}` : "already waiting" });
          continue;
        }
        const id = r.id;
        record({ kind: "proposal", state: "waiting", title: `Waiting for the owner: ${card.title}`, role: opts.runner.role, userId: opts.runner.id, source: "mission", mission: opts.mission.name });
        notifyOwner({ id, title: `${opts.mission.name}: ${card.title}`, workspace: card.workspace || opts.workspace, logKey: "agent" }, opts.recipients);
        out.push({ title: card.title, kind: card.kind, outcome: "waiting" });
      }
    } catch (err) {
      console.error("[agent:missions] card", err);
      out.push({ title: card.title, kind: card.kind, outcome: "failed", note: err instanceof Error ? err.message : "failed" });
    }
  }
  return out;
}

/**
 * The hourly watcher's fixes: read-only detection → one PROPOSAL per entry (never a direct write).
 * One "waiting" bell / e-mail per run for everything it proposed. Never throws. Exported for tests.
 */
export async function proposeWatcherFixes(
  opts: { runner: User; mission: { id: string; name: string }; recipients: string[]; workspace: string; max: number },
  deps: {
    configs?: () => Promise<Awaited<ReturnType<typeof allConfigs>>>;
    load?: typeof loadWorkspace;
    propose?: typeof proposeChange;
    notifyOwner?: typeof notifyOwnerWaiting;
  } = {},
): Promise<{ proposed: { id: string; title: string }[]; skipped: { title: string; note: string }[] }> {
  const propose = deps.propose ?? proposeChange;
  const notifyOwner = deps.notifyOwner ?? notifyOwnerWaiting;
  const proposed: { id: string; title: string }[] = [];
  const skipped: { title: string; note: string }[] = [];
  try {
    for (const cfg of await (deps.configs ?? allConfigs)()) {
      if (proposed.length >= opts.max) break;
      const state = await (deps.load ?? loadWorkspace)(cfg.id).catch(() => null);
      if (!state) continue;
      for (const fix of assignOwnerFixes(cfg, { records: state.records, roster: state.roster }, opts.max - proposed.length)) {
        try {
          const r = await propose({ card: fix.card, action: fix.action, mission: opts.mission, runAsUserId: opts.runner.id, dedupeKey: fix.dedupeKey, meta: fix.meta, source: "watcher" });
          if ("id" in r) proposed.push({ id: r.id, title: fix.card.title });
          else if (r.skipped.reason === "rejected") skipped.push({ title: fix.card.title, note: `rejected by a person lately${r.skipped.note ? `: ${r.skipped.note}` : ""}` });
        } catch (err) {
          console.error("[agent:missions] watcher fix", err);
        }
      }
    }
  } catch (err) {
    console.error("[agent:missions] watcher fixes", err instanceof Error ? err.message : err);
  }
  if (proposed.length) {
    record({ kind: "proposal", state: "waiting", title: `Waiting for the owner: ${proposed.length} assignment(s) proposed by the watcher`, count: proposed.length, role: opts.runner.role, userId: opts.runner.id, source: "mission", mission: opts.mission.name });
    notifyOwner(
      { id: `watcher-fixes:${proposed[0].id}`, title: `${opts.mission.name}: ${proposed.length} fix(es) waiting — ${proposed.map((p) => p.title).join("; ")}`.slice(0, 900), workspace: opts.workspace, logKey: "agent" },
      opts.recipients,
    );
  }
  return { proposed, skipped };
}

/** What people rejected lately, as prompt context for a mission that proposes (empty when none). */
async function rejectionContext(): Promise<string> {
  const list = await recentRejections({ days: 14, limit: 15 }).catch(() => []);
  if (!list.length) return "";
  return [
    "RECENTLY REJECTED BY PEOPLE (last 14 days) — do not propose these again, and learn from the reasons:",
    ...list.map((r) => `- ${r.title}${r.note ? ` — "${r.note}"` : " (no reason given)"}`),
  ].join("\n");
}

/** What missions did by themselves in the last 24 h (for the daily summary). */
async function lastDayMissionWork(): Promise<string[]> {
  try {
    const [rows] = await getPool().query<RowDataPacket[]>(
      "SELECT title, state, mission FROM agent_activity_techtrack WHERE source = 'mission' AND kind = 'action' AND started_at >= ? ORDER BY started_at DESC LIMIT 30",
      [new Date(Date.now() - 24 * 3600_000)],
    );
    return rows.map((r) => `${r.mission ? `[${r.mission}] ` : ""}${r.title}${r.state === "failed" ? " (failed)" : ""}`);
  } catch {
    return [];
  }
}

/** "Sat, 19 Dec 2026" for a YYYY-MM-DD day. */
function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

async function deliver(
  recipients: { bell: string[]; mail: string[] },
  workspace: string,
  subject: string,
  body: string,
  recordId: string,
  ctx: { mission: Pick<MissionRow, "name" | "kind">; day: string },
): Promise<void> {
  if (!recipients.bell.length && !recipients.mail.length) return;
  await notify(recipients.bell, { kind: "agent_mission", workspace, logKey: "agent", recordId, title: subject.slice(0, 255), body: body.slice(0, 1000), actor: "TARA" });
  const mail = renderMissionEmail({
    missionName: ctx.mission.name,
    kind: ctx.mission.kind,
    subject,
    body,
    dayLabel: dayLabel(ctx.day),
    path: workspace ? `/${encodeURIComponent(workspace)}/agent` : "/",
  });
  for (const to of recipients.mail) {
    await sendMail({ to, subject, text: mail.text, html: mail.html, fromName: AGENT_FROM_NAME }).catch(() => undefined);
  }
}

async function finish(m: MissionRow, ok: boolean, summary: string, alertKey?: string | null): Promise<void> {
  const now = new Date();
  await getPool()
    .query(
      `UPDATE agent_missions_techtrack SET last_run_at = ?, last_ok = ?, last_summary = ?, updated_at = ?${alertKey !== undefined ? ", last_alert_key = ?" : ""} WHERE id = ?`,
      alertKey !== undefined ? [now, ok ? 1 : 0, summary.slice(0, 20_000), now, alertKey, m.id] : [now, ok ? 1 : 0, summary.slice(0, 20_000), now, m.id],
    )
    .catch((err) => console.error("[agent:missions] finish", err));
}

/** Run one mission. Never throws: the outcome is recorded on the mission row and in the activity log. */
export async function runMission(m: MissionRow): Promise<{ ok: boolean; summary: string }> {
  if (running.has(m.id)) return { ok: false, summary: "Already running." };
  running.add(m.id);
  const started = Date.now();
  const ref = randomUUID();
  // the hourly watcher is a repeated system event: it is logged only when its outcome changes
  const quiet = m.kind === "watcher";
  if (!quiet) record({ kind: "mission", state: "started", title: `Mission started: ${m.name}`, ref, source: "mission", mission: m.name });
  try {
    const result = await runMissionBody(m);
    await finish(m, result.ok, result.summary, result.alertKey);
    record({
      kind: "mission",
      state: result.ok ? "done" : "failed",
      title: result.quiet ? `Mission ran quietly (nothing new): ${m.name}` : `Mission ${result.ok ? "finished" : "failed"}: ${m.name}`,
      ref,
      durationMs: Date.now() - started,
      source: "mission",
      mission: m.name,
      ...(quiet ? { dedupe: { key: `mission:${m.id}`, signature: `${result.ok}|${result.signature ?? result.alertKey ?? ""}` } } : {}),
    });
    return result;
  } catch (err) {
    const summary = `Failed: ${err instanceof Error ? err.message : String(err)}`;
    await finish(m, false, summary);
    record({ kind: "mission", state: "failed", title: `Mission failed: ${m.name}`, ref, durationMs: Date.now() - started, source: "mission", mission: m.name });
    return { ok: false, summary };
  } finally {
    running.delete(m.id);
  }
}

async function runMissionBody(m: MissionRow): Promise<{ ok: boolean; summary: string; alertKey?: string | null; signature?: string; quiet?: boolean }> {
  const { runner, reader, recipients, mailTo } = await missionPeople();
  const audience = { bell: recipients, mail: mailTo };
  if (!runner || !reader) return { ok: false, summary: "Nobody to run as: set TARA's owner, or add an active Super Admin." };
  if (m.kind === "eval") {
    // golden questions against stubbed tools: nothing reads or writes the database; the score is kept
    if (!aiKey()) return { ok: false, summary: "No AI key (AI_API_KEY) — the eval could not run." };
    const { runEvals } = await import("./evals");
    const out = await runEvals(reader);
    const failed = out.results.filter((r) => !r.pass);
    await putSetting("eval_last", { at: new Date().toISOString(), passed: out.passed, total: out.total, failed: failed.map((r) => ({ id: r.id, reasons: r.reasons })) }, "eval").catch(() => undefined);
    const summary = `${out.passed}/${out.total} golden questions passed.${failed.length ? `\nFailed: ${failed.map((r) => `${r.id} (${r.reasons.join("; ")})`).join("\n")}` : ""}`;
    return { ok: failed.length === 0, summary };
  }
  const workspace = runner.workspace || (await defaultTypeId());
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const brain = await runAs(reader.id, () => buildBrain(reader, visiblePortalTickets, { all: true }));

  if (m.kind === "watcher") {
    const d = watcherDecision(brain.observations, m.lastAlertKey);
    // the clear fixes become proposals (waiting for a person), announced on their own
    const autonomy = await getAutonomy();
    const fixes =
      m.mayPrepare === false
        ? { proposed: [], skipped: [] }
        : await proposeWatcherFixes({ runner, mission: { id: m.id, name: m.name }, recipients, workspace, max: autonomy.maxProposalsPerRun });
    const fixLines = [
      ...(fixes.proposed.length ? ["", "Proposed (waiting for your approval):", ...fixes.proposed.map((p) => `• ${p.title}`)] : []),
      ...(fixes.skipped.length ? ["", "Not proposed again:", ...fixes.skipped.map((p) => `• ${p.title} — ${p.note}`)] : []),
    ].join("\n");
    const fixSig = fixes.proposed.length ? `|proposed:${fixes.proposed.length}` : "";
    // nothing to report: no e-mail, and the last alert's stamp is kept, so the same set
    // coming back within 24 h is not sent again
    if (!d.alerts.length) return { ok: true, summary: `Nothing needs attention.${fixLines ? `\n${fixLines}` : ""}`, signature: fixSig };
    const summary = `Needs attention:\n${d.alerts.map((a) => `• ${a}`).join("\n")}`;
    if (d.alert) await deliver(audience, workspace, `${m.name}: ${d.alerts.length} thing(s) need attention`, `${summary}${fixLines ? `\n${fixLines}` : ""}`, `mission:${m.id}:${d.key}`, { mission: m, day });
    return {
      ok: true,
      summary: `${d.alert ? summary : `${summary}\n(Same as last sent within 24 h — not sent again.)`}${fixLines ? `\n${fixLines}` : ""}`,
      ...(d.stamp ? { alertKey: d.stamp } : {}),
      signature: `${d.key ?? ""}${fixSig}`,
    };
  }

  const autonomy = await getAutonomy();
  const prompt = m.prompt || m.name;
  const learned = await rejectionContext();
  // "Only act when something new is found": TARA looks only at what is NEW since the previous run
  // and says NOTHING_NEW when nothing new matches; such a run sends nothing (a quiet run).
  const onlyNew = m.kind === "custom" && m.onlyWhenAlert === true;
  const previous = onlyNew ? lastReport(m.lastSummary) : "";
  const newOnlyRule = onlyNew
    ? [
        "ONLY ACT WHEN SOMETHING NEW IS FOUND — this mission reports only what is NEW since its previous run" +
          (m.lastRunAt ? ` (${m.lastRunAt})` : " (this is its first run: everything that matches counts as new)") +
          ". Look only at records created or changed since then that match what the mission asks.",
        `If nothing new matches, reply with exactly ${NOTHING_NEW} on the first line and nothing else (no "nothing found" report) — nothing is sent. Otherwise report only the new items.`,
        previous ? `The previous run reported (do not report these again unless they changed):\n${previous.slice(0, 4000)}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";
  let reply = "";
  let cards: AgentCard[] = [];
  let ok = true;
  let numberNote = "";
  try {
    const out = await runAs(runner.id, () =>
      runAgent({
        me: runner,
        current: workspace,
        history: [{ role: "user", content: prompt }],
        portalTickets: (a) => runAs(reader.id, () => portalTickets(a)),
        mission: { name: m.name, maxProposals: m.mayPrepare === false ? 0 : autonomy.maxProposalsPerRun, readAll: true },
        evidence: [JSON.stringify(brain)],
        extraContext: [newOnlyRule, `BRAIN (built just now, every team type):\n${JSON.stringify(brain).slice(0, 12_000)}`, learned].filter(Boolean).join("\n\n"),
      }),
    );
    reply = out.reply;
    cards = out.proposals;
    if (out.unsupported?.length) numberNote = ` (${out.unsupported.length} figure(s) could not be traced)`;
  } catch (err) {
    ok = false;
    const why = err instanceof AiError ? err.message : "TARA couldn't think just now.";
    reply = [`${why} Here is what the brain shows:`, ...brain.observations.map((o) => `• ${o}`)].join("\n");
  }
  const outcomes = cards.length ? await applyMissionCards(cards, { runner, mission: { id: m.id, name: m.name }, autonomy, recipients, workspace }) : [];
  if (onlyNew && ok && isNothingNew(reply) && !outcomes.some((o) => o.outcome === "saved" || o.outcome === "waiting")) {
    // a quiet run: no e-mail, no inbox item, no notification; the previous report is kept for the next run
    return { ok: true, quiet: true, summary: `${QUIET_PREFIX}${previous ? `\n---\n${previous}` : ""}` };
  }
  const lines = [(onlyNew && isNothingNew(reply) ? "Nothing new matched since the last run." : reply.trim()) || "(no report)"];
  const saved = outcomes.filter((o) => o.outcome === "saved");
  const waiting = outcomes.filter((o) => o.outcome === "waiting");
  const failed = outcomes.filter((o) => o.outcome === "failed");
  if (saved.length) lines.push("", "Done by itself:", ...saved.map((o) => `• ${o.title}`));
  if (waiting.length) lines.push("", "Waiting for your approval (Waiting for you, on TARA's page in TechTrack):", ...waiting.map((o) => `• ${o.title}`));
  if (failed.length) lines.push("", "Could not do:", ...failed.map((o) => `• ${o.title}${o.note ? ` — ${o.note}` : ""}`));
  const skipped = outcomes.filter((o) => o.outcome === "skipped");
  if (skipped.length) lines.push("", "Not proposed again:", ...skipped.map((o) => `• ${o.title}${o.note ? ` — ${o.note}` : ""}`));
  if (m.kind === "analysis") {
    const work = await lastDayMissionWork();
    if (work.length) lines.push("", "What missions did by themselves in the last 24 h:", ...work.map((w) => `• ${w}`));
  }
  const summary = lines.join("\n");
  await deliver(audience, workspace, `${m.name} — ${day}${numberNote}`, summary, `mission:${m.id}:${day}:${Date.now()}`, { mission: m, day });
  return { ok, summary };
}
