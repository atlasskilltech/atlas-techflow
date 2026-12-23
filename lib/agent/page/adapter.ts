/**
 * TARA's agent page contract (atlas-agent-ui — IntelligenceOS docs/AGENT_UI_KIT.md), served at
 * /<team type>/agent/ui/… (app/[workspace]/agent/ui/[...path]/route.ts). SERVER-ONLY.
 *
 * Every endpoint maps onto what TechTrack already has, with the SAME permission checks as TARA's
 * current endpoints — the portal's own session (currentUser), the person's own chats, the owner
 * rule (owner / backup / Super Admin for what TARA prepared by herself and for her missions), the
 * Admin rule for org-wide views — and every change still goes through POST /api/workspace/[id]:
 *
 *   boot / status / prefs      persona (lib/agent/persona), health (./health), prefs + policy + usage (./store)
 *   ask                        runAgent (the chat engine of /api/agent) → a structured answer; a new
 *                              ticket is a card to Confirm unless the person chose Just do it AND
 *                              their role may (page policy) — then it is saved as before
 *   proposals/:id/confirm|cancel, waiting/:id/approve|reject
 *                              a chat card → lib/agent/cards (the /api/agent/confirm path);
 *                              TARA's own proposal → decideProposal (the /api/agent/proposals path)
 *   history                    the person's saved chats (lib/agent/chats); Admins: All users, read-only
 *   waiting                    listPendingFor (what this person may decide) + their own live chat cards
 *   inbox                      TARA's notices to this person (notifications_techtrack, log "agent")
 *   missions                   lib/agent/missions (owner / backup / Super Admin)
 *   automations                the portal syncs (lib/sync) — Admins; TARA's workflows (custom missions,
 *                              canToggle) switch on / off with POST automations/mission_<id>/on|off
 *   activity                   TARA's activity log (lib/intos/activity: own; Admins everyone)
 *   memory                     ./store memory; the data memory is buildMemory (IntelligenceOS tara_memory)
 *   noticed                    buildBrain observations (IntelligenceOS tara_brain); the stored fix is
 *                              the hourly watcher's assign-the-platform-owner fix → proposeChange
 *   transcript                 the chat as text (TechTrack has no PDF helper)
 *   feedback                   ./store feedback (+ a correction goes into the person's memory)
 */
import type { User } from "@/lib/auth/types";
import { currentUser, canOpenWorkspace } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { isAdmin, isSuperAdmin, roleLabel } from "@/lib/auth/roles";
import { allConfigs, resolveConfig } from "@/lib/db/team-types";
import { loadWorkspace } from "@/lib/db/workspace";
import { listAll } from "@/lib/db/users";
import { listAgentNotices, markRead } from "@/lib/notifications/store";
import { notificationHref } from "@/lib/notifications/types";
import { recordTurn, summarize } from "@/lib/intos/activity";
import { buildBrain, buildMemory } from "@/lib/intos/brain";
import { AGENT_AVATAR, AGENT_COLOR, AGENT_MEANING, AGENT_NAME, AGENT_PORTAL, AGENT_TAGLINE } from "../persona";
import { runAgent } from "../agent";
import { AiError, aiKey } from "../openai";
import { portalTickets, visiblePortalTickets } from "../portal-tickets";
import { appendMessage, chatInfo, createChat, deleteChat, knownAnswers, listChatsFor, loadMessages, ownsChat, readMessages, renameChat, setPinned } from "../chats";
import { executeAction } from "../execute";
import { cancelCard, confirmCard } from "../cards";
import { canDecide } from "../owner";
import { getAgentOwner, notifyOwnerWaiting } from "../owner-store";
import { managerAs, NOT_MANAGER } from "../owner-access";
import { decideProposal, getProposalRow, listPendingFor, listProposals, proposeChange } from "../proposals";
import { labelsFor, wireOf } from "../proposal-events";
import { shortHash } from "../proposal-wire";
import { verifyAction } from "../action-token";
import { PERSON_CARD_TTL_MS } from "../hygiene";
import { createMission, deleteMission, getMission, listMissions, runMissionNow, setMissionEnabled, updateMission } from "../missions";
import { parseSchedule, scheduleCode, scheduleLabel, type MissionView } from "../missions-core";
import { getAutonomy } from "../autonomy-store";
import { draftWorkflow, WORKFLOW_DESCRIPTION_MAX } from "../workflow-draft";
import { assignOwnerFixes } from "../watcher-fixes";
import { cleanImages, forStorage, type AgentCard, type AgentMessage } from "../types";
import { aiHealth } from "./health";
import { classicPage } from "./flags";
import { ACCEPT, MAX_FILES, readFiles } from "./files";
import { settingsLinkFor } from "./settings-return";
import {
  addMemory,
  canDo,
  cleanPrefs,
  forgetMemory,
  getPolicy,
  getPrefs,
  LANGUAGES,
  listMemory,
  memoryContext,
  replyLangLine,
  saveFeedback,
  savePolicy,
  savePrefs,
  usageFor,
  type PagePrefs,
} from "./store";
import {
  activityStatus,
  answerOf,
  cardToProposal,
  noticedItems,
  pageMessages,
  parseCardProposalId,
  transcriptText,
  wireToPage,
  type NoticedItem,
  type PageProposal,
} from "./shape";

const MAX_CHARS = 4000;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status: number) => json({ error }, status);


interface Ctx {
  req: Request;
  me: User;
  /** The team type the person is on (the page's URL), or their own when they can't open it. */
  ws: string;
  url: URL;
}

/** Everything under /<team type>/agent/ui/. `path` = the segments after /ui. */
export async function handle(req: Request, workspace: string, path: string[]): Promise<Response> {
  const me = await currentUser();
  if (!me) return fail("Please sign in again.", 401);
  const ws = canOpenWorkspace(me, workspace) ? workspace : (me.workspace ?? workspace);
  const c: Ctx = { req, me, ws, url: new URL(req.url) };
  const M = req.method.toUpperCase();
  const [a, b, d] = path.map(safeDecode);
  try {
    if (a === "boot" && M === "GET") return json(await boot(c));
    if (a === "status" && M === "GET") return json(await status(c));
    if (a === "page-mode" && M === "GET") return json({ classic: classicPage() });
    if (a === "prefs" && M === "PUT") return await putPrefs(c);
    if (a === "policy") return await policy(c, M);
    if (a === "ask" && M === "POST") return await ask(c);
    if (a === "feedback" && M === "POST") return await feedback(c);
    if (a === "proposals" && b && (d === "confirm" || d === "cancel") && M === "POST") return await decide(c, b, d === "confirm", false);
    if (a === "waiting" && b && (d === "approve" || d === "reject") && M === "POST") return await decide(c, b, d === "approve", true);
    if (a === "waiting" && !b && M === "GET") return await waiting(c);
    if (a === "history" && !b && M === "GET") return await history(c);
    if (a === "history" && b) return await historyOne(c, b, M);
    if (a === "inbox" && !b && M === "GET") return await inbox(c);
    if (a === "inbox" && b && d === "read" && M === "POST") return await inboxRead(c, b);
    if (a === "missions") return await missions(c, M, b, d);
    if (a === "automations") return await automationsRoute(c, M, b, d);
    if (a === "activity" && M === "GET") return json(await activity(c));
    if (a === "memory") return await memory(c, M, b);
    if (a === "noticed" && !b && M === "GET") return json(await noticed(c, c.url.searchParams.get("refresh") === "1"));
    if (a === "noticed" && b && d === "fix" && M === "POST") return await noticedFix(c, b);
    if (a === "transcript" && b && M === "GET") return await transcript(c, b);
    return fail("Not found.", 404);
  } catch (err) {
    if (err instanceof AiError) return fail(err.message, err.status);
    console.error(`[agent:page] ${M} ${path.join("/")}`, err);
    return fail(`${AGENT_NAME} couldn't do that just now. Try again.`, 500);
  }
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

async function body(req: Request): Promise<Record<string, unknown>> {
  return ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
}

// ------------------------------------------------------------------ boot, status, prefs

async function modesFor(me: User): Promise<PagePrefs & { canDo: boolean; languages: typeof LANGUAGES }> {
  const [prefs, policy] = await Promise.all([getPrefs(me.id), getPolicy()]);
  const allowed = canDo(me.role, policy);
  return { ...prefs, act: allowed ? prefs.act : "ask", canDo: allowed, languages: LANGUAGES };
}

/** Is "Just do it" on for this person right now (they chose it AND their role may)? */
export async function justDoIt(me: Pick<User, "id" | "role">): Promise<boolean> {
  const [prefs, policy] = await Promise.all([getPrefs(me.id), getPolicy()]);
  return prefs.act === "do" && canDo(me.role, policy);
}

function cardsFor(me: User) {
  const change = can(me.role, "editLogs") ? "Raise tickets, change status or assignee, add remarks" : "Raise tickets and update your own work items";
  return [
    { icon: "🎫", title: "Raise a ticket by describing it", text: "Tell me the issue (or paste a screenshot) — I fill the ticket for you to confirm.", prompt: "Raise a ticket" },
    { icon: "📋", title: "Your open work", text: "Work items and portal tickets still open for you.", prompt: "What are my open work items?" },
    { icon: "📊", title: "Numbers, one question", text: "Counts by status, platform, person or month.", prompt: "How many tickets were done this month?" },
    { icon: "⚡", title: "I act for you", text: `${change} — always as you, within your role.`, prompt: "Show my portal tickets" },
  ];
}

function catalogueFor(me: User) {
  const db = isAdmin(me.role);
  return [
    { name: "Search entries", kind: "look", text: "Find work items, tickets and other log entries by any field, status or person." },
    { name: "Count entries", kind: "look", text: "Counts by status, platform, team type, person or period." },
    { name: "Portal tickets", kind: "look", text: "The tickets synced from the other ATLAS portals that you may see." },
    { name: "Forms and choices", kind: "look", text: "What a log's form asks for, and its dropdown choices." },
    ...(db ? [{ name: "Read the TechTrack database", kind: "look", text: "Scorecards, reviews, uptime, sync state and more (Admins)." }] : []),
    { name: "Raise a ticket", kind: "change", text: "Creates a work item / ticket in your team type — you press Confirm." },
    { name: "Change an entry", kind: "change", text: can(me.role, "editLogs") ? "Status, assignee, remarks, story points … on any entry you can open." : "Entries you are on." },
    ...(can(me.role, "deleteLogs") ? [{ name: "Delete an entry", kind: "change", text: "Removes an entry (never a portal-synced one) — always asks first." }] : []),
  ];
}

async function boot(c: Ctx) {
  const { me, ws } = c;
  const policy = await getPolicy();
  const [modes, usage, health, manage] = await Promise.all([modesFor(me), usageFor(me.id, policy), aiHealth(), managerAs(me)]);
  const admin = isAdmin(me.role);
  return {
    agent: { name: AGENT_NAME, meaning: AGENT_MEANING, tagline: AGENT_TAGLINE, portal: AGENT_PORTAL, color: AGENT_COLOR, avatar: AGENT_AVATAR },
    user: { name: me.name, firstName: (me.name || "").split(/\s+/)[0] || "", role: roleLabel(me.role), isAdmin: admin },
    status: health,
    usage,
    modes,
    links: {
      // owner / autonomy / missions / IntelligenceOS keys live on the IntelligenceOS page
      settings: manage ? settingsLinkFor(ws) : null,
      // TechTrack has no MCP server: AI tools connect through an IntelligenceOS key (Super Admins)
      connect: isSuperAdmin(me.role) ? settingsLinkFor(ws, "#keys") : null,
      portalHome: `/${encodeURIComponent(ws)}/dashboard`,
    },
    // kit 1.6: every section is served at its own address (app/[workspace]/agent/[section])
    // kit 1.6: ＋ New workflow posts to /automations and gets a DRAFT mission back (TARA's managers)
    features: { pages: true, inbox: true, automations: admin || !!manage, createWorkflow: !!manage, report: false, allUsers: admin, rebuildMemory: admin, orgMemory: admin },
    cards: cardsFor(me),
    starters: ["Raise a ticket", "What are my open work items?", "How many tickets were done this month?", "Show my portal tickets"],
    catalogue: catalogueFor(me),
    limits: { maxChars: MAX_CHARS, maxFiles: MAX_FILES, accept: ACCEPT, missionChars: MISSION_CHARS },
    // kit 1.1: only the mission schedules TARA's missions run (parseSchedule refuses the rest)
    schedules: SCHEDULES,
    notice: noticeFor(health, isSuperAdmin(me.role)),
    // chats are kept until the person deletes them (TechTrack has no chat retention limit)
    retentionDays: null,
  };
}

const MISSION_CHARS = 4000;
const SCHEDULES = [
  { value: "hourly", text: "Every hour" },
  { value: "daily 07:00", text: "Every day at 07:00" },
  { value: "daily 09:00", text: "Every day at 09:00" },
  { value: "weekdays 09:00", text: "Weekdays (Mon–Fri) at 09:00" },
];

function noticeFor(health: Awaited<ReturnType<typeof aiHealth>>, superAdmin: boolean) {
  if (health.state === "basic") return { tone: "info", text: superAdmin ? "Basic mode — add an AI key on the IntelligenceOS page to turn on full answers." : "Basic mode — full answers are off until an admin adds an AI key." };
  if (health.state === "offline") return { tone: "warn", text: `${AGENT_NAME} can't reach the AI right now — try again in a minute.` };
  return null;
}

async function status(c: Ctx) {
  const [health, usage] = await Promise.all([aiHealth(), getPolicy().then((p) => usageFor(c.me.id, p))]);
  return { status: health, usage };
}

async function putPrefs(c: Ctx): Promise<Response> {
  const patch = cleanPrefs(await body(c.req));
  const policy = await getPolicy();
  if (patch.act === "do" && !canDo(c.me.role, policy)) return fail("Your role can't use Just do it — ask an admin.", 403);
  const next = { ...(await getPrefs(c.me.id)), ...patch };
  await savePrefs(c.me.id, next);
  return json({ modes: await modesFor(c.me) });
}

async function policy(c: Ctx, M: string): Promise<Response> {
  if (!(await managerAs(c.me))) return fail(NOT_MANAGER, 403);
  if (M === "GET") return json({ policy: await getPolicy() });
  if (M === "PUT") return json({ policy: await savePolicy(await body(c.req), c.me) });
  return fail("Not found.", 404);
}

// ------------------------------------------------------------------ ask

interface AskInput {
  message: string;
  chatId: string;
  mode: "chat" | "agent";
  replyLang: string;
  files: File[];
}

async function askInput(req: Request): Promise<AskInput> {
  const type = req.headers.get("content-type") || "";
  if (/multipart\/form-data/i.test(type)) {
    const form = await req.formData();
    const files = [...form.getAll("files[]"), ...form.getAll("files")].filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
    return { message: String(form.get("message") ?? ""), chatId: String(form.get("chatId") ?? ""), mode: form.get("mode") === "chat" ? "chat" : "agent", replyLang: String(form.get("replyLang") ?? ""), files };
  }
  const b = await body(req);
  return { message: String(b.message ?? ""), chatId: typeof b.chatId === "string" ? b.chatId : "", mode: b.mode === "chat" ? "chat" : "agent", replyLang: String(b.replyLang ?? ""), files: [] };
}

/** Basic mode (no AI key): fixed-rule answers, and the setup steps for admins (Agent Page Standard B7). */
function basicAnswer(me: User, ws: string): string {
  return [
    `I'm in **basic mode**: no AI key is set on the server, so I can't read questions yet.`,
    `You can still use TechTrack directly: [your work items](/${encodeURIComponent(ws)}/logs/workItems) · [portal tickets](/${encodeURIComponent(ws)}/tickets) · [dashboard](/${encodeURIComponent(ws)}/dashboard).`,
    ...(isAdmin(me.role) ? ["", "**To switch me on** (server admin):", "- Add `AI_API_KEY=<key>` (and optionally `AI_MODEL`) to the server .env", "- Restart TechTrack — the status pill turns ● Ready"] : ["", "Ask an admin to set up the AI key."]),
  ].join("\n");
}

async function ask(c: Ctx): Promise<Response> {
  const { me, req, ws } = c;
  const input = await askInput(req);
  const read = input.files.length ? await readFiles(input.files) : { images: [], text: "", skipped: [] };
  const question = input.message.trim().slice(0, MAX_CHARS);
  const content = [question, read.text ? `\n\nATTACHED FILES:\n${read.text}` : ""].join("").trim().slice(0, MAX_CHARS + 20_000);
  const images = cleanImages(read.images);
  if (!content && !images.length) return fail(read.skipped.length ? `📎 Not read: ${read.skipped.join("; ")}.` : "Type a message or attach a file.", 400);
  const policy = await getPolicy();
  const before = await usageFor(me.id, policy);
  if (before.questions.limit != null && before.questions.used >= before.questions.limit) {
    return fail(`You've reached today's ${before.questions.limit} questions. The count starts again at midnight (India time).`, 429);
  }
  // a chat that isn't theirs is read-only (an Admin reading it); an unknown one starts a new chat
  let chatId = input.chatId;
  if (chatId && !(await ownsChat(me.id, chatId))) {
    if (await chatInfo(chatId)) return fail("This is someone else's chat — start a New chat to ask.", 403);
    chatId = "";
  }
  const started = Date.now();
  const firstLine = question || (images.length ? "Picture" : "Files");
  if (!chatId) chatId = await createChat(me.id, firstLine, input.mode);
  const history = await loadMessages(me.id, chatId);
  const user: AgentMessage = { role: "user", content, images, via: "text" };
  await appendMessage(chatId, forStorage(user));

  if (!aiKey()) {
    const text = basicAnswer(me, ws);
    await appendMessage(chatId, { role: "assistant", content: text, via: "text" });
    recordTurn(me, { proposals: [] }, { kind: "ask", ms: Date.now() - started });
    return json({ chatId, title: (await chatInfo(chatId))?.title ?? firstLine, answer: answerOf({ reply: text }), proposals: [], usage: before });
  }

  const prefs = await getPrefs(me.id);
  const chatOnly = input.mode === "chat";
  // Just do it only when they chose it AND their role may; else a new ticket waits for Confirm
  const doIt = !chatOnly && prefs.act === "do" && canDo(me.role, policy) && (before.changes.limit == null || before.changes.used < before.changes.limit);
  const remembered = memoryContext(await listMemory(me.id));
  const lang = replyLangLine(input.replyLang || prefs.replyLang);
  const out = await runAgent({
    me,
    current: ws,
    history: [...history, user].map((m) => ({ role: m.role, content: withCardNotes(m), images: m.images })),
    portalTickets,
    pendingCards: history.flatMap((m) => m.cards ?? []).filter((x) => !x.state),
    ...(doIt ? { save: (x) => executeAction(req, me, x) } : {}),
    chatOnly,
    known: knownAnswers(history),
    extraContext: [remembered, lang].filter(Boolean).join("\n\n") || undefined,
  }).catch(async (err) => {
    recordTurn(me, { proposals: [] }, { kind: "ask", ms: Date.now() - started, failed: true });
    throw err;
  });
  recordTurn(me, out, { kind: "ask", ms: Date.now() - started });
  const skippedNote = read.skipped.length ? `\n\n📎 Not read: ${read.skipped.join("; ")}.` : "";
  const reply: AgentMessage = { role: "assistant", content: `${out.reply || "Done ✅"}${skippedNote}`, cards: out.proposals, facts: out.facts, links: out.links, via: "text" };
  await appendMessage(chatId, reply);
  const at = new Date().toISOString();
  const proposals = await Promise.all(out.proposals.map((card) => cardProposal(me, chatId, card, at, true)));
  const usage = await usageFor(me.id, policy);
  usage.questions.used = Math.max(usage.questions.used, before.questions.used + 1); // the activity row is written detached
  return json({
    chatId,
    title: (await chatInfo(chatId))?.title ?? firstLine,
    answer: answerOf({ reply: reply.content, options: out.options, links: out.links, switchToAgent: out.switchToAgent }),
    proposals,
    usage,
  });
}

/** What became of the cards on a message, so the model knows what is already saved (as /api/agent does). */
function withCardNotes(m: AgentMessage): string {
  const notes = (m.cards ?? []).map((x) => `[card "${x.title}": ${x.state === "done" ? "saved" : x.state === "cancelled" ? "cancelled" : x.state === "expired" ? "expired" : x.state === "error" ? `failed (${x.note ?? ""})` : "waiting for Confirm"}]`);
  return [m.content, ...notes].filter(Boolean).join("\n");
}

/** A chat card as a PROPOSAL, with its honest labels when `labels` (one lookup per card). */
async function cardProposal(me: User, chatId: string, card: AgentCard, createdAt: string, labels: boolean): Promise<PageProposal> {
  let meta = null;
  if (labels && card.token) {
    const v = verifyAction(card.token, me.id);
    if ("action" in v) meta = await labelsFor(v.action).catch(() => null);
  }
  const agentMade = card.origin === "agent";
  const decider = agentMade ? canDecide({ origin: "agent", requesterId: null }, me, await getAgentOwner()).ok : true;
  return cardToProposal(card, { chatId, createdAt, requestedBy: { name: me.name, email: me.email }, canDecide: decider, labels: meta });
}

// ------------------------------------------------------------------ deciding

/** Find a card in the person's own chat by its proposal id (the token's hash). */
async function findChatCard(me: User, chatId: string, hash: string): Promise<{ card: AgentCard; at: string } | null> {
  for (const m of await loadMessages(me.id, chatId)) {
    for (const card of m.cards ?? []) if (card.token && shortHash(card.token) === hash) return { card, at: m.at ?? new Date().toISOString() };
  }
  return null;
}

async function decide(c: Ctx, id: string, approve: boolean, viaInbox: boolean): Promise<Response> {
  const { me, req } = c;
  const note = String((await body(req)).note ?? "").slice(0, 500);
  const chat = parseCardProposalId(id);
  if (chat) {
    const found = await findChatCard(me, chat.chatId, chat.hash);
    if (!found) return fail("That change is not in your chats any more.", 404);
    if (approve) {
      const policy = await getPolicy();
      const usage = await usageFor(me.id, policy);
      if (usage.changes.limit != null && usage.changes.used >= usage.changes.limit) return fail(`You've reached today's ${usage.changes.limit} changes. The count starts again at midnight (India time).`, 429);
      const out = await confirmCard(req, me, chat.chatId, found.card.token);
      if (!out.ok) return fail(out.error, out.status);
      const after = (await findChatCard(me, chat.chatId, chat.hash)) ?? found;
      return json({ proposal: await cardProposal(me, chat.chatId, after.card, after.at, false), result: { status: "done", summary: out.note.replace(/^✅\s*/, "") } });
    }
    const out = await cancelCard(me, chat.chatId, found.card.token);
    if (!out.ok) return fail(out.error, out.status);
    const after = (await findChatCard(me, chat.chatId, chat.hash)) ?? found;
    return json({ proposal: await cardProposal(me, chat.chatId, after.card, after.at, false), result: null });
  }
  // a change TARA prepared by herself: the owner / backup / a Super Admin (decideProposal checks)
  const out = await decideProposal(req, me, id, approve ? "confirm" : "cancel", { note: viaInbox || !approve ? note : null });
  const row = await getProposalRow(id);
  if (!out.ok && !out.decided) return fail(out.error, out.status);
  if (!row) return fail("That change no longer exists.", 404);
  const proposal = wireToPage(await wireOf(row), false);
  if (!approve) return json({ proposal, result: null });
  return json({ proposal, result: out.ok ? { status: "done", summary: out.note.replace(/^✅\s*/, "") } : { status: "failed", summary: `Approved, but TechTrack could not save it: ${out.error}` } });
}

async function feedback(c: Ctx): Promise<Response> {
  const b = await body(c.req);
  const chatId = typeof b.chatId === "string" ? b.chatId : "";
  if (chatId && !(await ownsChat(c.me.id, chatId))) return fail("Not your chat.", 403);
  const index = Number.isInteger(b.index) ? Number(b.index) : null;
  let answer: string | null = null;
  if (chatId && index != null) {
    const m = (await loadMessages(c.me.id, chatId))[index];
    if (m?.role === "assistant") answer = m.content;
  }
  const correction = typeof b.correction === "string" ? b.correction.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
  await saveFeedback({ userId: c.me.id, email: c.me.email, chatId: chatId || null, index, up: b.up === true, answer, correction: correction || null });
  return json({ ok: true });
}

// ------------------------------------------------------------------ history

async function history(c: Ctx): Promise<Response> {
  const { me, url } = c;
  const scope = url.searchParams.get("scope") === "all" ? "all" : "mine";
  if (scope === "all" && !isAdmin(me.role)) return fail("Only Admins see everyone's chats.", 403);
  const kind = url.searchParams.get("kind");
  const who = url.searchParams.get("user") || "";
  const items = await listChatsFor({
    userId: scope === "mine" ? me.id : who || null,
    kind: kind === "agent" || kind === "chat" ? kind : null,
    q: url.searchParams.get("q") || "",
  });
  const strip = ({ userId, ...x }: (typeof items)[number]) => ({ x, userId });
  if (scope === "mine") return json({ items: items.map((i) => strip(i).x) });
  const people = new Map((await listAll().catch(() => [] as User[])).map((u) => [u.id, u.name || u.email]));
  return json({
    items: items.map((i) => {
      const { x, userId } = strip(i);
      return { ...x, user: { id: userId, name: userId === me.id ? "You" : (people.get(userId) ?? "Someone") } };
    }),
    users: [...new Set(items.map((x) => x.userId))].map((id) => ({ id, name: people.get(id) ?? id })),
  });
}

async function historyOne(c: Ctx, id: string, M: string): Promise<Response> {
  const { me } = c;
  const info = await chatInfo(id);
  if (!info) return fail("No such chat.", 404);
  const mine = info.userId === me.id;
  if (M === "GET") {
    if (!mine && !isAdmin(me.role)) return fail("No such chat.", 404);
    const msgs = mine ? await loadMessages(me.id, id) : await readMessages(id);
    const messages = pageMessages(msgs, (m) =>
      (m.cards ?? []).map((card) => cardToProposal(card, { chatId: id, createdAt: m.at ?? new Date().toISOString(), requestedBy: { name: me.name, email: me.email }, canDecide: mine && card.origin !== "agent" })),
    );
    return json({ id, title: info.title, kind: info.kind, readOnly: !mine, messages });
  }
  if (!mine) return fail(isAdmin(me.role) ? "You can read someone else's chat, not change it." : "No such chat.", isAdmin(me.role) ? 403 : 404);
  if (M === "PATCH") {
    const b = await body(c.req);
    if (typeof b.title === "string" && b.title.trim()) await renameChat(me.id, id, b.title);
    if (typeof b.pinned === "boolean") await setPinned(me.id, id, b.pinned);
    return json({ ok: true });
  }
  if (M === "DELETE") return (await deleteChat(me.id, id)) ? json({ ok: true }) : fail("No such chat.", 404);
  return fail("Not found.", 404);
}

async function transcript(c: Ctx, id: string): Promise<Response> {
  const info = await chatInfo(id);
  if (!info || (info.userId !== c.me.id && !isAdmin(c.me.role))) return fail("No such chat.", 404);
  const owner = info.userId === c.me.id ? c.me.name : ((await listAll().catch(() => [] as User[])).find((u) => u.id === info.userId)?.name ?? "Someone");
  const text = transcriptText({ title: info.title, owner }, await readMessages(id), AGENT_NAME);
  const file = `${AGENT_NAME}-${info.title.replace(/[^\w -]+/g, "").trim().slice(0, 40) || "chat"}.txt`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" } });
}

// ------------------------------------------------------------------ waiting + inbox

/** The person's own cards still waiting for Confirm (within their 30-minute life), and recently decided ones. */
async function ownCards(me: User, live: boolean): Promise<PageProposal[]> {
  const since = Date.now() - (live ? PERSON_CARD_TTL_MS : 7 * 24 * 3600_000);
  const chats = (await listChatsFor({ userId: me.id, limit: 20 })).filter((x) => Date.parse(x.at) >= since);
  const out: PageProposal[] = [];
  for (const ch of chats) {
    for (const m of await loadMessages(me.id, ch.id)) {
      for (const card of m.cards ?? []) {
        if (!card.token || card.origin === "agent") continue;
        const p = cardToProposal(card, { chatId: ch.id, createdAt: m.at ?? ch.at, requestedBy: { name: me.name, email: me.email }, canDecide: true });
        if (live ? p.status === "proposed" : p.status !== "proposed") out.push(p);
      }
    }
  }
  return out;
}

async function waiting(c: Ctx): Promise<Response> {
  const { me, url } = c;
  const decided = url.searchParams.get("status") === "decided";
  const q = (url.searchParams.get("q") || "").toLowerCase();
  let items: PageProposal[];
  if (!decided) {
    const rows = await listPendingFor(me); // empty when this person may not decide TARA's own
    items = [...(await Promise.all(rows.map(async (r) => wireToPage(await wireOf(r), true)))), ...(await ownCards(me, true))];
  } else {
    const owner = await getAgentOwner();
    const may = canDecide({ origin: "agent", requesterId: null }, me, owner).ok;
    const recent = may ? (await listProposals({ status: "recent", limit: 50 })).filter((p) => p.status !== "pending") : [];
    const rows = (await Promise.all(recent.map((p) => getProposalRow(p.id)))).filter((r): r is NonNullable<typeof r> => !!r);
    items = [...(await Promise.all(rows.map(async (r) => wireToPage(await wireOf(r), false)))), ...(await ownCards(me, false))];
  }
  items.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
  return json({ items: q ? items.filter((p) => p.title.toLowerCase().includes(q)) : items });
}

async function inbox(c: Ctx): Promise<Response> {
  const st = c.url.searchParams.get("status");
  const out = await listAgentNotices(c.me.email, st === "done" ? "done" : st === "all" ? "all" : "todo");
  return json({ items: out.items.map((n) => ({ id: String(n.id), title: n.title, text: n.body, at: n.at, read: n.read, url: notificationHref(n) })), unread: out.unread });
}

async function inboxRead(c: Ctx, id: string): Promise<Response> {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return fail("No such message.", 404);
  await markRead(c.me.email, [n]); // scoped to the person's own e-mail
  return json({ ok: true });
}

// ------------------------------------------------------------------ missions

const TEMPLATES = [
  { id: "t_stuck", name: "Stuck work items", text: "Every weekday at 09:00 — open work items with no movement for 7 days, by person.", prompt: "List the open work items / tickets that have not moved for 7 days or more, grouped by the person they are assigned to, with how long each has been stuck.", schedule: "weekdays 09:00" },
  { id: "t_overdue", name: "Overdue by team type", text: "Every day at 08:30 — entries past their committed date, per team type.", prompt: "Count the open entries past their committed date in every team type and list the 10 oldest, with who holds them.", schedule: "daily 08:30" },
  { id: "t_portal", name: "Portal tickets waiting", text: "Every weekday at 10:00 — portal tickets open for more than 3 days.", prompt: "List the portal tickets that have been open for more than 3 days, by portal, oldest first.", schedule: "weekdays 10:00" },
];

function missionView(m: MissionView & { prompt?: string | null }, canEdit: boolean) {
  return {
    id: m.id,
    name: m.name,
    prompt: m.prompt ?? "",
    schedule: scheduleCode(m.schedule, m.atMinute),
    scheduleText: scheduleLabel(m.schedule, m.atMinute),
    on: m.enabled,
    mayPrepare: m.mayPrepare !== false,
    onlyWhenAlert: m.onlyWhenAlert === true,
    nextAt: m.enabled ? m.nextRunAt : null,
    lastRun: m.lastRunAt ? { at: m.lastRunAt, status: m.lastOk === false ? "failed" : "ok", summary: (m.lastSummary ?? "").slice(0, 600) } : null,
    canEdit,
  };
}

async function missions(c: Ctx, M: string, id?: string, action?: string): Promise<Response> {
  const manage = await managerAs(c.me);
  if (M === "GET" && !id) {
    // the same rule as /api/agent/missions: TARA's owner, the backup or a Super Admin
    if (!manage) return json({ items: [], templates: [], canCreate: false });
    const list = await listMissions();
    const full = await Promise.all(list.map((m) => getMission(m.id)));
    return json({ items: full.filter(Boolean).map((m) => missionView(m!, true)), templates: TEMPLATES.map(({ id: tid, name, text }) => ({ id: tid, name, text })), canCreate: true });
  }
  if (!manage) return fail(NOT_MANAGER, 403);
  if (M === "POST" && !id) {
    const b = await body(c.req);
    const t = typeof b.templateId === "string" ? TEMPLATES.find((x) => x.id === b.templateId) : null;
    if (b.templateId && !t) return fail("No such template.", 404);
    const name = String(t ? t.name : (b.name ?? "")).trim();
    const prompt = String(t ? t.prompt : (b.prompt ?? "")).trim();
    const sched = parseSchedule(t ? t.schedule : (b.schedule ?? "daily 07:00"));
    if (!name || !prompt) return fail("Give it a name and say what it should do.", 400);
    if (!sched) return fail(`${AGENT_NAME} runs missions every hour, every day or on weekdays (Mon–Fri) for now.`, 400);
    const mid = await createMission({ name, prompt, ...sched, mayPrepare: t ? false : b.mayPrepare === true, onlyWhenAlert: b.onlyWhenAlert !== false }, c.me);
    return json({ mission: missionView((await getMission(mid))!, true) });
  }
  if (!id) return fail("Not found.", 404);
  if (M === "POST" && (action === "on" || action === "off")) {
    if (!(await setMissionEnabled(id, action === "on", c.me))) return fail("No such mission.", 404);
    return json({ mission: missionView((await getMission(id))!, true) });
  }
  if (M === "POST" && action === "run") {
    if (!(await runMissionNow(id))) return fail("No such mission, or it is already running.", 409);
    return json({ mission: missionView((await getMission(id))!, true), result: { summary: "Started — the report arrives in your Inbox when it is done (a mission set to act only when something new is found sends nothing when nothing new matches; its last run shows here)." } });
  }
  if (M === "PATCH" && !action) {
    const b = await body(c.req);
    const sched = b.schedule !== undefined ? parseSchedule(b.schedule) : null;
    if (b.schedule !== undefined && !sched) return fail(`${AGENT_NAME} runs missions every hour, every day or on weekdays (Mon–Fri) for now.`, 400);
    const out = await updateMission(
      id,
      {
        ...(typeof b.name === "string" && b.name.trim() ? { name: b.name.trim() } : {}),
        ...(typeof b.prompt === "string" && b.prompt.trim() ? { prompt: b.prompt.trim() } : {}),
        ...(sched ?? {}),
        ...(typeof b.mayPrepare === "boolean" ? { mayPrepare: b.mayPrepare } : {}),
        ...(typeof b.onlyWhenAlert === "boolean" ? { onlyWhenAlert: b.onlyWhenAlert } : {}),
      },
      c.me,
    );
    if (!out.ok) return fail(out.error, out.status);
    return json({ mission: missionView((await getMission(id))!, true) });
  }
  if (M === "DELETE" && !action) {
    const out = await deleteMission(id, c.me);
    return out.ok ? json({ ok: true }) : fail(out.error, out.status);
  }
  return fail("Not found.", 404);
}

// ------------------------------------------------------------------ automations + activity

const MISSION_ITEM = "mission_";

/**
 * A custom mission as a Workflows item (the id carries its kind, so on/off reaches the mission).
 * Only TARA's managers (owner / backup / Super Admin) are ever handed one, and that is exactly the
 * rule POST /automations/<id>/on|off re-checks — so every mission item carries canToggle.
 */
function missionItem(m: MissionView, ws: string) {
  return {
    canToggle: true,
    id: `${MISSION_ITEM}${m.id}`,
    name: m.name,
    on: m.enabled,
    trigger: scheduleLabel(m.schedule, m.atMinute),
    text: m.onlyWhenAlert ? "Acts only when something new is found." : "Reports on every run.",
    url: `/${encodeURIComponent(ws)}/agent/missions`,
  };
}

async function automationsRoute(c: Ctx, M: string, id?: string, action?: string): Promise<Response> {
  if (M === "GET" && !id) return json(await automations(c));
  if (M === "POST" && !id) return await newWorkflow(c);
  if (M === "POST" && id && (action === "on" || action === "off")) {
    // only TARA's workflows (custom missions) switch from here; the portal syncs follow SYNC_ENABLED
    // (no canToggle on them) — a sync id is a 400, anything else an unknown item (404)
    if (!id.startsWith(MISSION_ITEM)) {
      const { resolveSources } = await import("@/lib/sync/engine");
      const sources = await resolveSources().catch(() => []);
      return sources.some((s) => s.id === id) ? fail("The portal syncs are switched on the Portal Activity page.", 400) : fail("No such workflow.", 404);
    }
    if (!(await managerAs(c.me))) return fail(NOT_MANAGER, 403);
    const mid = id.slice(MISSION_ITEM.length);
    const m = await getMission(mid);
    if (!m || m.kind !== "custom") return fail("No such workflow.", 404);
    await setMissionEnabled(mid, action === "on", c.me);
    return json({ item: missionItem((await getMission(mid))!, c.ws) });
  }
  return fail("Not found.", 404);
}

/** ＋ New workflow: the description becomes a DRAFT custom mission, switched off. */
async function newWorkflow(c: Ctx): Promise<Response> {
  // the same rule as POST /missions: TARA's owner, the backup or a Super Admin
  if (!(await managerAs(c.me))) return fail(NOT_MANAGER, 403);
  const b = await body(c.req);
  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (!description) return fail("Say in your own words what it should do.", 400);
  if (description.length > WORKFLOW_DESCRIPTION_MAX) return fail(`Keep it under ${WORKFLOW_DESCRIPTION_MAX} characters.`, 400);
  const onlyWhenAlert = b.onlyWhenAlert !== false;
  const d = await draftWorkflow(description, onlyWhenAlert);
  const mid = await createMission({ name: d.name, prompt: d.prompt, schedule: d.schedule, atMinute: d.atMinute, mayPrepare: false, onlyWhenAlert, enabled: false }, c.me);
  const m = (await getMission(mid))!;
  const when = scheduleLabel(m.schedule, m.atMinute).replace(/^E/, "e").replace(/^W/, "on w");
  return json({
    item: missionItem(m, c.ws),
    mission: missionView(m, true),
    answer: { text: `Draft **${m.name}** saved, switched off. It will run ${when}${onlyWhenAlert ? " and act only when something new is found" : ""}. Switch it on in Workflows when you're happy.` },
  });
}

async function automations(c: Ctx) {
  const manage = await managerAs(c.me);
  // TARA's workflows = the custom missions (the same rule as /missions: her managers)
  const missionItems = manage ? (await listMissions()).filter((m) => m.kind === "custom").map((m) => missionItem(m, c.ws)) : [];
  // the portal syncs run by themselves; the same rule as the Portal Activity page's connections: Admins
  if (!isAdmin(c.me.role)) return { active: missionItems.filter((i) => i.on).length, total: missionItems.length, items: missionItems, advice: [] };
  const { resolveSources, syncEnabled, syncIntervalMin } = await import("@/lib/sync/engine");
  const { loadStates } = await import("@/lib/sync/store");
  const [sources, states] = await Promise.all([resolveSources().catch(() => []), loadStates().catch(() => new Map())]);
  const on = syncEnabled();
  const syncItems = sources.map((s) => {
    const live = on && s.configured();
    return { id: s.id, name: `Portal sync — ${s.label}`, on: live, trigger: live ? `Every ${syncIntervalMin()} min` : on ? "Not connected" : "Sync is off (SYNC_ENABLED=false)", url: `/${encodeURIComponent(c.ws)}/activity` };
  });
  const items = [...syncItems, ...missionItems];
  const advice = sources
    .map((s) => ({ s, st: states.get(s.id) }))
    .filter(({ s, st }) => on && s.configured() && st?.lastError && (!st.lastOkAt || Date.now() - new Date(st.lastOkAt).getTime() > 24 * 3600_000))
    .map(({ s, st }) => ({ title: `Fix the ${s.label} sync`, text: `No successful run in over 24 hours: ${String(st!.lastError).slice(0, 120)}`, prompt: `Why is the ${s.label} portal sync failing, and what should I check?` }));
  return { active: items.filter((i) => i.on).length, total: items.length, items, advice };
}

async function activity(c: Ctx) {
  const all = c.url.searchParams.get("all") === "1" && isAdmin(c.me.role);
  const q = (c.url.searchParams.get("q") || "").toLowerCase();
  const out = await summarize({ userId: all ? null : c.me.id, limit: 100 });
  const rows = out.recent.filter((a) => a.state !== "started");
  const items = rows
    .map((a) => ({ id: a.id, title: a.title, status: activityStatus(a), at: a.endedAt ?? a.startedAt }))
    .filter((a) => !q || a.title.toLowerCase().includes(q));
  const tiles = {
    done: rows.filter((a) => activityStatus(a) === "done").length,
    waiting: (await listPendingFor(c.me)).length + (await ownCards(c.me, true)).length,
    failed: rows.filter((a) => activityStatus(a) === "failed").length,
    declined: rows.filter((a) => activityStatus(a) === "declined").length,
  };
  return { tiles, items, canSeeAll: isAdmin(c.me.role) };
}

// ------------------------------------------------------------------ memory + noticed

const brains = new Map<string, { at: number; asOf: string; items: NoticedItem[]; fixes: Map<string, string> }>();
const BRAIN_TTL_MS = 10 * 60_000;

async function memory(c: Ctx, M: string, id?: string): Promise<Response> {
  const admin = isAdmin(c.me.role);
  if (M === "GET" && !id) {
    const m = await listMemory(c.me.id);
    const data = await buildMemory(c.me).catch(() => null);
    return json({ me: m.me, org: admin ? m.org : null, data: { asOf: brains.get(c.me.id)?.asOf ?? data?.data.builtAt ?? null, canRebuild: admin } });
  }
  if (M === "POST" && id === "rebuild") {
    if (!admin) return fail("Only Admins rebuild TARA's memory.", 403);
    brains.clear(); // What I noticed and the data memory are read afresh for everyone
    return json({ ok: true });
  }
  if (M === "POST" && !id) {
    const b = await body(c.req);
    const text = String(b.text ?? "").trim();
    if (!text) return fail("Write what I should remember.", 400);
    const scope = b.scope === "org" ? "org" : "me";
    if (scope === "org" && !admin) return fail("Only Admins add rules for everyone.", 403);
    await addMemory(c.me, scope, text);
    return json({ ok: true });
  }
  if (M === "DELETE" && id) return (await forgetMemory(c.me.id, id, admin)) ? json({ ok: true }) : fail("Nothing to forget there.", 404);
  return fail("Not found.", 404);
}

async function noticed(c: Ctx, refresh: boolean) {
  const { me } = c;
  const hit = brains.get(me.id);
  if (hit && !refresh && Date.now() - hit.at < BRAIN_TTL_MS) return { asOf: hit.asOf, items: hit.items };
  const brain = await buildBrain(me, visiblePortalTickets);
  // the stored fix: an open entry with nobody assigned whose platform has a Platform owner → assign them
  // (the hourly watcher's fix). Offered to those who decide TARA's proposals, where it really applies.
  const fixes = new Map<string, string>();
  const manage = await managerAs(me);
  const configs = manage ? await allConfigs() : [];
  const fixable = new Map<string, string>();
  for (const o of brain.observations) {
    if (!manage || !/nobody assigned/i.test(o)) continue;
    const cfg = configs.find((x) => o.startsWith(`${x.name}:`));
    if (!cfg) continue;
    const state = await loadWorkspace(cfg.id).catch(() => null);
    if (state && assignOwnerFixes(cfg, { records: state.records, roster: state.roster }, 1).length) fixable.set(o, cfg.id);
  }
  const items = noticedItems(brain.observations, (o) => fixable.has(o));
  for (const o of brain.observations) {
    const it = items.find((x) => x.title === (o.length > 110 ? `${o.slice(0, 107)}…` : o));
    if (it && fixable.has(o)) fixes.set(it.id, fixable.get(o)!);
  }
  brains.set(me.id, { at: Date.now(), asOf: brain.builtAt, items, fixes });
  return { asOf: brain.builtAt, items };
}

async function noticedFix(c: Ctx, id: string): Promise<Response> {
  const { me } = c;
  if (!(await managerAs(me))) return fail(NOT_MANAGER, 403);
  if (!brains.get(me.id)) await noticed(c, false);
  const ws = brains.get(me.id)?.fixes.get(id);
  if (!ws) return fail("There is no prepared fix for that.", 404);
  const cfg = await resolveConfig(ws);
  const state = cfg ? await loadWorkspace(cfg.id) : null;
  if (!cfg || !state) return fail("That team type can't be read right now.", 409);
  const { maxProposalsPerRun } = await getAutonomy();
  const proposed: string[] = [];
  let lastSkip = "";
  // the existing propose path: one proposal per entry, never twice while one waits, not again
  // within 14 days of a person saying no — it waits for TARA's owner, whatever the autonomy setting
  for (const fix of assignOwnerFixes(cfg, { records: state.records, roster: state.roster }, maxProposalsPerRun)) {
    const r = await proposeChange({ card: fix.card, action: fix.action, mission: null, runAsUserId: me.id, dedupeKey: fix.dedupeKey, meta: { ...fix.meta, origin: "noticed" }, source: "watcher" });
    if ("id" in r) proposed.push(r.id);
    else lastSkip = r.skipped.reason === "pending" ? "it is already waiting for a decision" : `a person said no to it lately${r.skipped.note ? ` (“${r.skipped.note}”)` : ""}`;
  }
  if (!proposed.length) return fail(`Nothing new to prepare: ${lastSkip || "no clear fix right now"}.`, 409);
  notifyOwnerWaiting({ id: `noticed-fix:${proposed[0]}`, title: `${proposed.length} fix(es) from What I noticed are waiting for you`, workspace: cfg.id, logKey: "agent" });
  const rows = (await Promise.all(proposed.map((pid) => getProposalRow(pid)))).filter((r): r is NonNullable<typeof r> => !!r);
  const may = canDecide({ origin: "agent", requesterId: null }, me, await getAgentOwner()).ok;
  const list = await Promise.all(rows.map(async (r) => wireToPage(await wireOf(r), may)));
  return json({ proposal: list[0], proposals: list });
}
