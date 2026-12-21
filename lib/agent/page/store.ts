/**
 * What the shared agent page (atlas-agent-ui) keeps for TARA that TechTrack had no place for.
 * SERVER-ONLY. Stored like TARA's other data (`*_techtrack` tables, agent_settings_techtrack):
 *
 *   - prefs       per person: mode (chat | agent), act (ask | do), replyLang, speechLang, rate
 *   - policy      the page policy (agent_settings_techtrack "agent_page_policy"): which roles may
 *                 use "Just do it", and the daily question / change limits (null = no limit)
 *   - usage       today's questions and changes, counted from TARA's own activity log (IST day)
 *   - memory      "What I remember": about one person (me) or a rule for everyone (org)
 *   - feedback    👍 / 👎 on an answer; a correction is also kept in the person's memory
 */
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { isRole } from "@/lib/auth/roles";
import type { Role, User } from "@/lib/auth/types";
import { istDayStart, record } from "@/lib/intos/activity";
import { getSetting, putSetting } from "../settings-store";

export interface PagePrefs {
  mode: "chat" | "agent";
  act: "ask" | "do";
  replyLang: string;
  speechLang: string;
  rate: number;
}

export const DEFAULT_PREFS: PagePrefs = { mode: "agent", act: "ask", replyLang: "auto", speechLang: "en-IN", rate: 1 };

/** Reply languages offered on the page (Replies in). */
export const LANGUAGES = [
  { code: "auto", label: "Auto (like me)" },
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी" },
  { code: "hinglish", label: "Hinglish" },
  { code: "mr", label: "मराठी" },
];
const LANGUAGE_NAMES: Record<string, string> = { en: "English", hi: "Hindi (Devanagari)", hinglish: "Hinglish (Hindi in Latin letters)", mr: "Marathi" };
const SPEECH_RE = /^[a-z]{2}-[A-Z]{2}$/;
const RATES = [0.75, 1, 1.25, 1.5, 2];

/** Clean a prefs patch from the page. Unknown keys and bad values are dropped. Pure. */
export function cleanPrefs(raw: unknown): Partial<PagePrefs> {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Partial<PagePrefs> = {};
  if (x.mode === "chat" || x.mode === "agent") out.mode = x.mode;
  if (x.act === "ask" || x.act === "do") out.act = x.act;
  if (typeof x.replyLang === "string" && LANGUAGES.some((l) => l.code === x.replyLang)) out.replyLang = x.replyLang;
  if (typeof x.speechLang === "string" && SPEECH_RE.test(x.speechLang)) out.speechLang = x.speechLang;
  const rate = Number(x.rate);
  if (x.rate !== undefined && RATES.includes(rate)) out.rate = rate;
  return out;
}

/** A line for the model: the reply language the person chose ("" for Auto). Pure. */
export function replyLangLine(code: string): string {
  const name = LANGUAGE_NAMES[code];
  return name ? `REPLY LANGUAGE: the person chose to get replies in ${name}. Reply in it${code === "en" ? "" : ", and keep names, numbers and entry titles as they are"}.` : "";
}

export async function getPrefs(userId: string): Promise<PagePrefs> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT prefs FROM agent_prefs_techtrack WHERE user_id = ? LIMIT 1", [userId]);
  if (!rows.length) return { ...DEFAULT_PREFS };
  try {
    return { ...DEFAULT_PREFS, ...cleanPrefs(JSON.parse(String(rows[0].prefs))) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export async function savePrefs(userId: string, prefs: PagePrefs): Promise<void> {
  await ensureSchema();
  await getPool().query(
    "INSERT INTO agent_prefs_techtrack (user_id, prefs, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE prefs = VALUES(prefs), updated_at = VALUES(updated_at)",
    [userId, JSON.stringify(prefs), new Date()],
  );
}

// ---------------------------------------------------------------- policy + usage

export interface PagePolicy {
  /** Roles that may switch on "Just do it" (a new ticket is then saved without a Confirm card). */
  doRoles: Role[];
  /** Questions per person per day (IST), null = no limit. */
  questionsPerDay: number | null;
  /** Changes saved per person per day, null = no limit. */
  changesPerDay: number | null;
}

export const DEFAULT_POLICY: PagePolicy = { doRoles: [], questionsPerDay: null, changesPerDay: null };
const POLICY_KEY = "agent_page_policy";

const limitOf = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100_000) : null;
};

/** Pure. */
export function parsePolicy(raw: unknown): PagePolicy {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const roles = Array.isArray(x.doRoles) ? [...new Set(x.doRoles.filter(isRole))] : [];
  return { doRoles: roles, questionsPerDay: limitOf(x.questionsPerDay), changesPerDay: limitOf(x.changesPerDay) };
}

export async function getPolicy(): Promise<PagePolicy> {
  return parsePolicy(await getSetting(POLICY_KEY));
}

export async function savePolicy(raw: unknown, me: Pick<User, "id" | "email" | "role">): Promise<PagePolicy> {
  const p = parsePolicy(raw);
  await putSetting(POLICY_KEY, p, me.email);
  record({
    kind: "settings",
    state: "done",
    title: `Agent page policy: Just do it for ${p.doRoles.length ? p.doRoles.join(", ") : "nobody"}; ${p.questionsPerDay ?? "no"} questions / ${p.changesPerDay ?? "no"} changes a day`,
    role: me.role,
    userId: me.id,
  });
  return p;
}

/** May this person use "Just do it"? Pure. */
export function canDo(role: Role | string, policy: PagePolicy): boolean {
  return policy.doRoles.includes(role as Role);
}

export interface Usage {
  questions: { used: number; limit: number | null };
  changes: { used: number; limit: number | null };
}

/** Today's (IST) questions and saved changes of one person, from TARA's activity log. */
export async function usageFor(userId: string, policy: PagePolicy, now = Date.now()): Promise<Usage> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT kind, COUNT(*) AS n FROM agent_activity_techtrack WHERE user_id = ? AND started_at >= ? AND ((kind = 'ask') OR (kind = 'action' AND state = 'done')) GROUP BY kind",
    [userId, istDayStart(now)],
  );
  const n = (k: string) => Number(rows.find((r) => r.kind === k)?.n ?? 0);
  return { questions: { used: n("ask"), limit: policy.questionsPerDay }, changes: { used: n("action"), limit: policy.changesPerDay } };
}

// ---------------------------------------------------------------- memory

export interface MemoryItem {
  id: string;
  text: string;
}

export async function listMemory(userId: string): Promise<{ me: MemoryItem[]; org: MemoryItem[] }> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, scope, text FROM agent_memory_techtrack WHERE scope = 'org' OR (scope = 'me' AND user_id = ?) ORDER BY created_at ASC LIMIT 400",
    [userId],
  );
  const pick = (s: string) => rows.filter((r) => r.scope === s).map((r) => ({ id: String(r.id), text: String(r.text) }));
  return { me: pick("me"), org: pick("org") };
}

export async function addMemory(me: Pick<User, "id" | "email">, scope: "me" | "org", text: string): Promise<string> {
  await ensureSchema();
  const id = randomUUID();
  await getPool().query("INSERT INTO agent_memory_techtrack (id, scope, user_id, text, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
    id,
    scope,
    scope === "me" ? me.id : null,
    text.replace(/\s+/g, " ").trim().slice(0, 500),
    me.email,
    new Date(),
  ]);
  return id;
}

/** Forget one item: the person's own, or (orgAllowed) a rule for everyone. False when not theirs / unknown. */
export async function forgetMemory(userId: string, id: string, orgAllowed: boolean): Promise<boolean> {
  await ensureSchema();
  const [res] = await getPool().query(
    `DELETE FROM agent_memory_techtrack WHERE id = ? AND ((scope = 'me' AND user_id = ?)${orgAllowed ? " OR scope = 'org'" : ""})`,
    [id, userId],
  );
  return ((res as { affectedRows?: number }).affectedRows ?? 0) > 0;
}

/** What TARA remembers, as system context for one person's turn ("" when nothing). Pure. */
export function memoryContext(m: { me: MemoryItem[]; org: MemoryItem[] }): string {
  if (!m.me.length && !m.org.length) return "";
  return [
    "WHAT YOU REMEMBER (taught on your page — follow it unless it conflicts with the rules above or the person's role):",
    ...m.org.slice(-40).map((x) => `- Rule for everyone: ${x.text}`),
    ...m.me.slice(-40).map((x) => `- About this person: ${x.text}`),
  ].join("\n");
}

// ---------------------------------------------------------------- feedback

export async function saveFeedback(f: { userId: string; email: string; chatId: string | null; index: number | null; up: boolean; answer: string | null; correction: string | null }): Promise<void> {
  await ensureSchema();
  await getPool().query(
    "INSERT INTO agent_feedback_techtrack (user_id, chat_id, msg_index, up, answer, correction, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [f.userId, f.chatId, f.index, f.up ? 1 : 0, f.answer ? f.answer.slice(0, 20_000) : null, f.correction ? f.correction.slice(0, 1000) : null, new Date()],
  );
  // a correction is what TARA learns from: it goes into the person's own memory (What I remember)
  if (!f.up && f.correction) await addMemory({ id: f.userId, email: f.email }, "me", `Correction: ${f.correction}`);
}
