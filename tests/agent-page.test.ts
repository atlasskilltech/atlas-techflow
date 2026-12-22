import { beforeEach, describe, expect, it, vi } from "vitest";
import { signAction, type AgentAction } from "@/lib/agent/action-token";
import type { AgentCard, AgentMessage } from "@/lib/agent/types";
import type { User } from "@/lib/auth/types";

// The agent page contract (atlas-agent-ui, IntelligenceOS docs/AGENT_UI_KIT.md) as TARA serves it
// at /<team type>/agent/ui/… — every endpoint called with a fake session, the response shapes
// checked against the contract (field lists copied from tools/agent-ui-demo/mock-server.mjs), and
// the permission rules: All users / org memory / settings for Admins (or TARA's managers) only,
// Just do it refused when the role may not, someone else's chat read-only, new tickets confirmed.

const USERS: Record<string, User> = {
  boss: { id: "s1", email: "boss@x.edu", name: "Sara Boss", role: "Super Admin", workspace: null },
  admin: { id: "a1", email: "admin@x.edu", name: "Adi Admin", role: "Admin", workspace: null },
  member: { id: "m1", email: "member@x.edu", name: "Mo Member", role: "Member", workspace: "internal" },
};
let me: User | null = USERS.member;

vi.mock("@/lib/auth/guard", () => ({
  currentUser: async () => me,
  canOpenWorkspace: (u: User, ws: string) => u.role === "Admin" || u.role === "Super Admin" || u.workspace === ws,
}));
vi.mock("@/lib/db/users", () => ({ listAll: async () => Object.values(USERS), findById: async (id: string) => Object.values(USERS).find((u) => u.id === id) ?? null }));

// ---- chats (in memory, scoped like lib/agent/chats.ts)
type Chat = { id: string; userId: string; title: string; kind: "agent" | "chat"; pinned: boolean; at: string; messages: AgentMessage[] };
const S = {
  chats: [] as Chat[],
  seq: 0,
  prefs: new Map<string, Record<string, unknown>>(),
  policy: { doRoles: [] as string[], questionsPerDay: null as number | null, changesPerDay: null as number | null },
  memory: [] as { id: string; scope: "me" | "org"; userId: string | null; text: string }[],
  feedback: [] as Record<string, unknown>[],
  saved: [] as AgentAction[],
  runs: [] as Record<string, unknown>[],
  decided: [] as { id: string; decision: string; note: string | null | undefined; by: string }[],
  missions: [] as Record<string, unknown>[],
  notices: [] as { id: number; email: string; read: boolean }[],
  ai: null as null | ((m: unknown) => Promise<unknown>),
};
vi.mock("@/lib/agent/chats", () => {
  const own = (u: string, id: string) => S.chats.find((c) => c.id === id && c.userId === u);
  return {
    ownsChat: async (u: string, id: string) => !!own(u, id),
    createChat: async (u: string, title: string, kind: "agent" | "chat" = "agent") => {
      const id = `c${++S.seq}`;
      S.chats.unshift({ id, userId: u, title: title.slice(0, 80), kind, pinned: false, at: new Date().toISOString(), messages: [] });
      return id;
    },
    chatInfo: async (id: string) => {
      const c = S.chats.find((x) => x.id === id);
      return c ? { id: c.id, userId: c.userId, title: c.title, kind: c.kind, pinned: c.pinned } : null;
    },
    listChatsFor: async (o: { userId: string | null; kind?: string | null; q?: string }) =>
      S.chats
        .filter((c) => (!o.userId || c.userId === o.userId) && (!o.kind || c.kind === o.kind) && (!o.q || c.title.includes(o.q)))
        .map((c) => ({ id: c.id, title: c.title, kind: c.kind, pinned: c.pinned, at: c.at, count: c.messages.length, userId: c.userId })),
    loadMessages: async (u: string, id: string) => own(u, id)?.messages.map((m) => ({ ...m, at: m.at ?? new Date().toISOString() })) ?? [],
    readMessages: async (id: string) => S.chats.find((c) => c.id === id)?.messages ?? [],
    appendMessage: async (id: string, m: AgentMessage) => void S.chats.find((c) => c.id === id)!.messages.push({ ...m, at: new Date().toISOString() }),
    renameChat: async (u: string, id: string, t: string) => !!own(u, id) && ((own(u, id)!.title = t), true),
    setPinned: async (u: string, id: string, p: boolean) => !!own(u, id) && ((own(u, id)!.pinned = p), true),
    deleteChat: async (u: string, id: string) => !!own(u, id) && ((S.chats = S.chats.filter((c) => c.id !== id)), true),
    knownAnswers: () => ({}),
    findCard: async (u: string, chatId: string, token: string) => own(u, chatId)?.messages.flatMap((m) => m.cards ?? []).find((c) => c.token === token) ?? null,
    setCardState: async (u: string, chatId: string, token: string, patch: Partial<AgentCard>) => {
      const c = own(u, chatId);
      if (!c) return false;
      for (const m of c.messages) m.cards = (m.cards ?? []).map((x) => (x.token === token ? { ...x, ...patch } : x));
      return true;
    },
  };
});

// ---- the page's own store: pure parts real, the database parts in memory
vi.mock("@/lib/agent/page/store", async (orig) => {
  const real = await orig<typeof import("@/lib/agent/page/store")>();
  return {
    ...real,
    getPrefs: async (u: string) => ({ ...real.DEFAULT_PREFS, ...(S.prefs.get(u) ?? {}) }),
    savePrefs: async (u: string, p: Record<string, unknown>) => void S.prefs.set(u, p),
    getPolicy: async () => real.parsePolicy(S.policy),
    savePolicy: async (raw: unknown) => (S.policy = real.parsePolicy(raw) as typeof S.policy),
    usageFor: async (_u: string, p: { questionsPerDay: number | null; changesPerDay: number | null }) => ({ questions: { used: 2, limit: p.questionsPerDay }, changes: { used: 0, limit: p.changesPerDay } }),
    listMemory: async (u: string) => ({
      me: S.memory.filter((m) => m.scope === "me" && m.userId === u).map(({ id, text }) => ({ id, text })),
      org: S.memory.filter((m) => m.scope === "org").map(({ id, text }) => ({ id, text })),
    }),
    addMemory: async (u: { id: string }, scope: "me" | "org", text: string) => {
      const id = `k${++S.seq}`;
      S.memory.push({ id, scope, userId: scope === "me" ? u.id : null, text });
      return id;
    },
    forgetMemory: async (u: string, id: string, org: boolean) => {
      const before = S.memory.length;
      S.memory = S.memory.filter((m) => !(m.id === id && ((m.scope === "me" && m.userId === u) || (org && m.scope === "org"))));
      return S.memory.length < before;
    },
    saveFeedback: async (f: Record<string, unknown>) => void S.feedback.push(f),
  };
});

// ---- TARA's engine: one stubbed turn. "raise" prepares a new-ticket card, "change" in Chat mode asks for Agent mode
vi.mock("@/lib/agent/openai", async (orig) => {
  const o = await orig<typeof import("@/lib/agent/openai")>();
  return {
    ...o,
    aiKey: () => "sk-test",
    completeJson: async (m: unknown) => {
      if (!S.ai) throw new o.AiError("no AI in this test", 504);
      return S.ai(m);
    },
  };
});
vi.mock("@/lib/agent/agent", () => ({
  runAgent: async (input: { me: User; history: { content: string }[]; save?: (a: AgentAction) => Promise<{ ok: boolean; logKey?: string }>; chatOnly?: boolean; extraContext?: string }) => {
    S.runs.push({ save: !!input.save, chatOnly: !!input.chatOnly, extra: input.extraContext ?? "" });
    const q = input.history[input.history.length - 1].content;
    if (/raise/i.test(q)) {
      const action: AgentAction = { kind: "add", workspace: "internal", logKey: "workItems", values: { workItem: "CRM: export fails" } };
      const card: AgentCard = { token: signAction(input.me.id, action), kind: "add", title: "New Work Item: CRM: export fails", workspace: "internal", workspaceName: "Software Development", logLabel: "Work Item Log", fields: [{ label: "Work item", value: "CRM: export fails" }] };
      if (input.save) {
        const r = await input.save(action);
        return { reply: "✅ Ticket has been created", proposals: [{ ...card, state: "done", logKey: r.logKey }], facts: {} };
      }
      return { reply: "🎫 Here is the ticket — check it and press Confirm.", proposals: [card], facts: {} };
    }
    if (input.chatOnly && /change/i.test(q)) return { reply: "That needs Agent mode.", proposals: [], facts: {}, switchToAgent: true };
    return {
      reply: "**3 open** work items:\n\n| Title | Status |\n|---|---|\n| CRM bug | To do |\n| WATI fix | In progress |\n\nTap one to open it.",
      proposals: [],
      options: ["Show done ones"],
      links: [{ title: "CRM bug", href: "/internal/logs/workItems?open=w1", status: "To do" }],
      facts: {},
    };
  },
}));
vi.mock("@/lib/agent/execute", () => ({ executeAction: async (_r: Request, _me: User, a: AgentAction) => (S.saved.push(a), { ok: true, id: "w9", workspace: "internal", logKey: "workItems", logLabel: "Work Item Log" }) }));
vi.mock("@/lib/agent/portal-tickets", () => ({ portalTickets: async () => ({}), visiblePortalTickets: async () => [] }));
vi.mock("@/lib/intos/activity", async (orig) => ({
  ...(await orig<typeof import("@/lib/intos/activity")>()),
  record: () => undefined,
  recordTurn: () => undefined,
  summarize: async (o: { userId: string | null }) => ({
    recent: [
      { id: "x1", kind: "ask", state: "done", title: "Answered a Standard User", startedAt: "2026-12-21T10:00:00Z", endedAt: "2026-12-21T10:00:02Z", ...(o.userId ? {} : {}) },
      { id: "x2", kind: "action", state: "failed", title: "Approved but failed: Assign", startedAt: "2026-12-21T09:00:00Z", endedAt: null },
      { id: "x3", kind: "proposal", state: "done", title: "Rejected by the owner: Assign X", startedAt: "2026-12-21T08:00:00Z", endedAt: null },
      ...(o.userId ? [] : [{ id: "x4", kind: "ask", state: "done", title: "Answered an Admin", startedAt: "2026-12-21T07:00:00Z", endedAt: null }]),
    ],
  }),
}));
vi.mock("@/lib/intos/brain", () => ({
  buildBrain: async () => ({ builtAt: "2026-12-21T09:00:00.000Z", observations: ["Software Development: 4 open entries have nobody assigned.", "Portal sync \"crm\" is stuck: no successful run in over 24 hours (timeout)."] }),
  buildMemory: async () => ({ data: { builtAt: "2026-12-21T09:00:00.000Z" } }),
}));
vi.mock("@/lib/agent/owner-store", () => ({ getAgentOwner: async () => ({ owner: { userId: "s1", email: "boss@x.edu", name: "Sara Boss" }, backup: null }), notifyOwnerWaiting: () => undefined }));
vi.mock("@/lib/agent/page/health", () => ({ aiHealth: async () => ({ state: "ready", note: "" }) }));
vi.mock("@/lib/agent/autonomy-store", () => ({ getAutonomy: async () => ({ autoRunKinds: [], maxProposalsPerRun: 10 }) }));

// ---- TARA's own proposals (agent_proposals_techtrack)
const ROW = {
  id: "11111111-2222-3333-4444-555555555555",
  status: "pending",
  kind: "update",
  title: "Assign the CRM bug to Neha",
  card: { token: "", kind: "update", title: "Update Work Item: CRM bug", workspace: "internal", workspaceName: "Software Development", logLabel: "Work Item Log", fields: [{ label: "Assigned to", value: " → Neha" }] },
  action: null,
  missionName: "TARA hourly watcher",
  createdAt: "2026-12-21T08:00:00.000Z",
  expiresAt: "2099-01-01T00:00:00.000Z",
  decidedAt: null,
  decidedBy: null,
  decidedAs: null,
  note: null,
  decisionNote: null,
  dedupeKey: "k",
  meta: { audience: "internal", category: "assign", origin: "watcher", evidence: "4 open entries have nobody assigned." },
};
vi.mock("@/lib/agent/proposals", () => ({
  listPendingFor: async (u: User) => (u.role === "Super Admin" ? [ROW] : []),
  listProposals: async () => [],
  getProposalRow: async (id: string) => (id === ROW.id ? ROW : id.startsWith("new-") ? { ...ROW, id } : null),
  decideProposal: async (_req: Request, u: User, id: string, decision: string, o: { note?: string | null }) => {
    if (u.role !== "Super Admin") return { ok: false, error: "Only TARA's owner can decide this.", status: 403 };
    S.decided.push({ id, decision, note: o.note, by: u.id });
    return decision === "confirm" ? { ok: true, status: "done", note: "✅ Saved in Work Item Log." } : { ok: true, status: "cancelled", note: "Rejected." };
  },
  proposeChange: async () => ({ id: `new-${++S.seq}` }),
}));
vi.mock("@/lib/agent/proposal-events", async () => {
  const { toWire } = await import("@/lib/agent/proposal-wire");
  return { labelsFor: async () => ({ audience: "internal", category: "task", count: 1, reversible: true }), wireOf: async (r: typeof ROW) => toWire(r as never, { appUrl: "https://tt.test" }) };
});

// ---- missions, notices, team types, sync
vi.mock("@/lib/agent/missions", () => {
  const view = (m: Record<string, unknown>) => m;
  return {
    listMissions: async () => S.missions.map(view),
    getMission: async (id: string) => S.missions.find((m) => m.id === id) ?? null,
    createMission: async (i: Record<string, unknown>) => {
      const id = `m${++S.seq}`;
      S.missions.push({ id, key: null, kind: "custom", enabled: true, nextRunAt: "2026-12-22T01:30:00.000Z", lastRunAt: null, lastOk: null, lastSummary: null, ...i });
      return id;
    },
    updateMission: async (id: string, p: Record<string, unknown>) => (Object.assign(S.missions.find((m) => m.id === id)!, p), { ok: true }),
    deleteMission: async (id: string) => {
      const m = S.missions.find((x) => x.id === id);
      if (m?.kind !== "custom") return { ok: false, error: "A standing mission can't be deleted — turn it off instead.", status: 400 };
      S.missions = S.missions.filter((x) => x !== m);
      return { ok: true };
    },
    setMissionEnabled: async (id: string, on: boolean) => !!S.missions.find((m) => m.id === id) && ((S.missions.find((m) => m.id === id)!.enabled = on), true),
    runMissionNow: async (id: string) => !!S.missions.find((m) => m.id === id),
  };
});
vi.mock("@/lib/notifications/store", () => ({
  listAgentNotices: async (email: string, st: string) => {
    const mine = S.notices.filter((n) => n.email === email);
    const items = mine.filter((n) => (st === "todo" ? !n.read : st === "done" ? n.read : true));
    return { items: items.map((n) => ({ id: n.id, kind: "agent_mission", workspace: "internal", logKey: "agent", recordId: "r", title: "TARA daily analysis", body: "3 things", actor: "TARA", at: "2026-12-21T07:00:00.000Z", read: n.read })), unread: mine.filter((n) => !n.read).length };
  },
  markRead: async (email: string, ids: number[]) => S.notices.forEach((n) => n.email === email && ids.includes(n.id) && (n.read = true)),
}));
vi.mock("@/lib/db/team-types", async () => {
  const { internalConfig } = await import("@/lib/config");
  return { allConfigs: async () => [internalConfig], resolveConfig: async (id: string) => (id === internalConfig.id ? internalConfig : null) };
});
vi.mock("@/lib/db/workspace", () => ({ loadWorkspace: async () => ({ records: {}, roster: [] }) }));
vi.mock("@/lib/agent/watcher-fixes", () => ({
  assignOwnerFixes: () => [{ card: ROW.card, action: { kind: "update", workspace: "internal", logKey: "workItems", id: "w1", values: { assignedTo: "Neha" } }, dedupeKey: "d1", meta: { origin: "watcher" } }],
}));
vi.mock("@/lib/sync/engine", () => ({
  resolveSources: async () => [{ id: "crm", label: "CRM", configured: () => true }, { id: "hr", label: "HRMS", configured: () => false }],
  syncEnabled: () => true,
  syncIntervalMin: () => 2,
}));
vi.mock("@/lib/sync/store", () => ({ loadStates: async () => new Map([["crm", { lastError: "timeout", lastOkAt: null }]]) }));

const { handle } = await import("@/lib/agent/page/adapter");
const { parseCardProposalId, extractTables } = await import("@/lib/agent/page/shape");

async function call(method: string, path: string, body?: unknown) {
  const url = new URL(`https://tt.test/internal/agent/ui/${path}`);
  const req = new Request(url, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
  const res = await handle(req, "internal", url.pathname.split("/").slice(4).filter(Boolean));
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, type, body: /json/.test(type) ? await res.json() : await res.text() };
}
const as = (u: keyof typeof USERS) => (me = USERS[u]);
const keys = (o: object) => Object.keys(o).sort();
const has = (o: Record<string, unknown>, fields: string[]) => fields.forEach((f) => expect(o, f).toHaveProperty(f));

const PROPOSAL_FIELDS = ["id", "title", "summary", "status", "category", "audience", "count", "reversible", "agentOriginated", "origin", "requestedBy", "createdAt", "expiresAt", "evidence", "preview", "canDecide"];

beforeEach(() => {
  as("member");
  Object.assign(S, { ai: null, chats: [], seq: 0, prefs: new Map(), policy: { doRoles: [], questionsPerDay: null, changesPerDay: null }, memory: [], feedback: [], saved: [], runs: [], decided: [], notices: [] });
  S.missions = [
    { id: "md", key: "tara_daily_analysis", name: "TARA daily analysis", kind: "analysis", schedule: "daily", atMinute: 420, enabled: true, nextRunAt: "2026-12-22T01:30:00.000Z", lastRunAt: "2026-12-21T01:30:00.000Z", lastOk: true, lastSummary: "All clear.", prompt: "Analyse", mayPrepare: true },
  ];
});

describe("agent page contract — shapes", () => {
  it("boot has every field the kit reads", async () => {
    const r = await call("GET", "boot");
    expect(r.status).toBe(200);
    expect(keys(r.body)).toEqual(["agent", "cards", "catalogue", "features", "limits", "links", "modes", "notice", "retentionDays", "schedules", "starters", "status", "usage", "user"].sort());
    has(r.body.agent, ["name", "meaning", "tagline", "portal", "color", "avatar"]);
    expect(r.body.agent).toMatchObject({ name: "TARA", meaning: "Technology Assistant for Requests & Actions", avatar: "/agents/tara.svg" });
    has(r.body.user, ["name", "firstName", "role", "isAdmin"]);
    expect(r.body.user).toMatchObject({ firstName: "Mo", role: "Standard User", isAdmin: false });
    expect(r.body.status.state).toBe("ready");
    expect(r.body.usage).toEqual({ questions: { used: 2, limit: null }, changes: { used: 0, limit: null } });
    has(r.body.modes, ["mode", "act", "replyLang", "speechLang", "rate", "canDo", "languages"]);
    expect(r.body.modes).toMatchObject({ mode: "agent", act: "ask", canDo: false });
    has(r.body.features, ["pages", "inbox", "automations", "report", "allUsers", "rebuildMemory", "orgMemory"]);
    has(r.body.links, ["settings", "connect"]);
    r.body.cards.forEach((c: Record<string, unknown>) => has(c, ["icon", "title", "text", "prompt"]));
    r.body.catalogue.forEach((c: Record<string, unknown>) => expect(["look", "change"]).toContain(c.kind));
    expect(r.body.limits).toMatchObject({ maxChars: 4000, maxFiles: 5, missionChars: 4000 });
    // kit 1.1: only the schedules TARA's missions accept
    expect(r.body.schedules.map((x: { value: string }) => x.value)).toEqual(["hourly", "daily 07:00", "daily 09:00", "weekdays 09:00"]);
    expect(r.body.notice).toBeNull();
  });

  it("status is the real health + usage", async () => {
    const r = await call("GET", "status");
    expect(keys(r.body)).toEqual(["status", "usage"]);
    expect(r.body.status.state).toBe("ready");
  });

  it("ask returns a structured answer (tables, chips, links — never HTML) and saves the chat", async () => {
    const r = await call("POST", "ask", { message: "my open work items", mode: "agent", act: "ask", replyLang: "auto" });
    expect(r.status).toBe(200);
    expect(keys(r.body)).toEqual(["answer", "chatId", "proposals", "title", "usage"]);
    expect(r.body.answer.text).toContain("**3 open**");
    expect(r.body.answer.text).not.toContain("|");
    expect(r.body.answer.tables).toEqual([{ columns: ["Title", "Status"], rows: [["CRM bug", "To do"], ["WATI fix", "In progress"]] }]);
    expect(r.body.answer.chips).toEqual(["Show done ones"]);
    expect(r.body.answer.links).toEqual([{ label: "CRM bug", url: "/internal/logs/workItems?open=w1", status: "To do" }]);
    expect(JSON.stringify(r.body)).not.toMatch(/<\w+[^>]*>/);
    expect(S.chats[0].messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("ask in Chat mode never changes anything and offers the switch", async () => {
    const r = await call("POST", "ask", { message: "change the status", mode: "chat" });
    expect(r.body.answer.switchToAgent).toBe(true);
    expect(S.runs.at(-1)).toMatchObject({ chatOnly: true, save: false });
    expect(S.chats[0].kind).toBe("chat");
  });

  it("ask takes files (multipart)", async () => {
    const form = new FormData();
    form.append("message", "look at this");
    form.append("mode", "agent");
    form.append("files[]", new File(["a,b\n1,2"], "data.csv", { type: "text/csv" }));
    form.append("files[]", new File(["%PDF"], "spec.pdf", { type: "application/pdf" }));
    const res = await handle(new Request("https://tt.test/internal/agent/ui/ask", { method: "POST", body: form }), "internal", ["ask"]);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(S.chats[0].messages[0].content).toContain("data.csv");
    expect(body.answer.text).toContain("Not read: spec.pdf");
  });

  it("the person's memory and reply language go into the turn", async () => {
    S.memory.push({ id: "k1", scope: "me", userId: "m1", text: "I work on the CRM" }, { id: "k2", scope: "org", userId: null, text: "Never assign to interns" });
    await call("POST", "ask", { message: "hi", mode: "agent", replyLang: "hi" });
    expect(S.runs.at(-1)!.extra).toContain("I work on the CRM");
    expect(S.runs.at(-1)!.extra).toContain("Never assign to interns");
    expect(S.runs.at(-1)!.extra).toContain("Hindi");
  });

  it("history list, one chat, rename / pin / delete, transcript", async () => {
    const a = await call("POST", "ask", { message: "first question", mode: "agent" });
    const list = await call("GET", "history?scope=mine&kind=all");
    expect(list.body.items).toHaveLength(1);
    expect(keys(list.body.items[0])).toEqual(["at", "count", "id", "kind", "pinned", "title"]);
    const one = await call("GET", `history/${a.body.chatId}`);
    expect(keys(one.body)).toEqual(["id", "kind", "messages", "readOnly", "title"]);
    expect(one.body.readOnly).toBe(false);
    expect(one.body.messages[0]).toMatchObject({ role: "user", text: "first question" });
    expect(one.body.messages[1].role).toBe("agent");
    expect(one.body.messages[1].answer.tables).toHaveLength(1);
    expect((await call("PATCH", `history/${a.body.chatId}`, { title: "Renamed", pinned: true })).body).toEqual({ ok: true });
    expect(S.chats[0]).toMatchObject({ title: "Renamed", pinned: true });
    const t = await call("GET", `transcript/${a.body.chatId}`);
    expect(t.type).toMatch(/text\/plain/);
    expect(t.body).toContain("first question");
    expect((await call("DELETE", `history/${a.body.chatId}`)).body).toEqual({ ok: true });
    expect(S.chats).toHaveLength(0);
  });

  it("waiting, inbox, missions, automations, activity, memory, noticed — shapes", async () => {
    as("boss");
    const w = await call("GET", "waiting?status=waiting");
    expect(w.body.items).toHaveLength(1);
    has(w.body.items[0], PROPOSAL_FIELDS);
    has(w.body.items[0].preview, ["lines", "changes"]);
    expect(w.body.items[0]).toMatchObject({ status: "proposed", canDecide: true, agentOriginated: true, url: "https://tt.test/internal/agent?open=waiting" });
    expect((await call("GET", "waiting?status=decided")).body).toEqual({ items: [] });

    S.notices.push({ id: 7, email: "boss@x.edu", read: false });
    const ib = await call("GET", "inbox?status=todo");
    expect(ib.body.unread).toBe(1);
    expect(keys(ib.body.items[0])).toEqual(["at", "id", "read", "text", "title", "url"]);
    expect(ib.body.items[0].url).toBe("/internal/agent");
    expect((await call("POST", "inbox/7/read")).body).toEqual({ ok: true });
    expect((await call("GET", "inbox?status=todo")).body.unread).toBe(0);

    const ms = await call("GET", "missions");
    expect(keys(ms.body)).toEqual(["canCreate", "items", "templates"]);
    expect(keys(ms.body.items[0])).toEqual(["canEdit", "id", "lastRun", "mayPrepare", "name", "nextAt", "on", "onlyWhenAlert", "prompt", "schedule", "scheduleText"].sort());
    expect(ms.body.items[0]).toMatchObject({ schedule: "daily 07:00", scheduleText: "Every day at 07:00 IST", on: true, lastRun: { status: "ok" } });
    ms.body.templates.forEach((t: Record<string, unknown>) => expect(keys(t)).toEqual(["id", "name", "text"]));

    const au = await call("GET", "automations");
    expect(keys(au.body)).toEqual(["active", "advice", "items", "total"]);
    expect(au.body).toMatchObject({ active: 1, total: 2 });
    has(au.body.items[0], ["id", "name", "on", "trigger"]);
    expect(au.body.advice[0]).toMatchObject({ title: "Fix the CRM sync" });

    const ac = await call("GET", "activity?all=0");
    expect(keys(ac.body)).toEqual(["canSeeAll", "items", "tiles"]);
    expect(ac.body.tiles).toEqual({ done: 1, waiting: 1, failed: 1, declined: 1 });
    expect(keys(ac.body.items[0])).toEqual(["at", "id", "status", "title"]);

    const mem = await call("GET", "memory");
    expect(keys(mem.body)).toEqual(["data", "me", "org"]);
    expect(mem.body.data).toMatchObject({ canRebuild: true }); // an Admin

    const n = await call("GET", "noticed?refresh=1");
    expect(keys(n.body)).toEqual(["asOf", "items"]);
    n.body.items.forEach((x: Record<string, unknown>) => expect(keys(x)).toEqual(["ask", "fix", "id", "severity", "text", "title"]));
    expect(n.body.items[0]).toMatchObject({ severity: "high", fix: false }); // the stuck sync first
    const fixable = n.body.items.find((x: { fix: boolean }) => x.fix);
    expect(fixable.title).toMatch(/nobody assigned/);
    const fx = await call("POST", `noticed/${fixable.id}/fix`);
    expect(fx.status).toBe(200);
    has(fx.body.proposal, PROPOSAL_FIELDS);
  });

  it("missions: + New (and from a template), edit, run, off, delete", async () => {
    as("boss");
    const c = await call("POST", "missions", { name: "Stuck items", prompt: "List stuck items", schedule: "weekdays 09:00", mayPrepare: true });
    expect(c.status).toBe(200);
    expect(c.body.mission).toMatchObject({ name: "Stuck items", schedule: "weekdays 09:00", scheduleText: "Weekdays (Mon–Fri) at 09:00 IST", mayPrepare: true });
    expect((await call("POST", "missions", { name: "x", prompt: "y", schedule: "weekly mon 09:00" })).status).toBe(400);
    expect((await call("POST", "missions", { templateId: "t_stuck" })).body.mission.name).toBe("Stuck work items");
    const id = c.body.mission.id;
    expect((await call("PATCH", `missions/${id}`, { schedule: "hourly" })).body.mission.schedule).toBe("hourly");
    expect((await call("POST", `missions/${id}/run`)).body.result.summary).toMatch(/Inbox/);
    expect((await call("POST", `missions/${id}/off`)).body.mission.on).toBe(false);
    expect((await call("DELETE", `missions/${id}`)).body).toEqual({ ok: true });
    expect((await call("DELETE", "missions/md")).status).toBe(400); // a standing mission is only turned off
  });

  it("missions: only act when something new is found (kit 1.6) — stored, returned, editable", async () => {
    as("boss");
    const a = await call("POST", "missions", { name: "New issues", prompt: "New P1 issues", schedule: "hourly" });
    expect(a.body.mission.onlyWhenAlert).toBe(true); // default for a new mission
    const b = await call("POST", "missions", { name: "Every run", prompt: "Daily digest", schedule: "daily 09:00", onlyWhenAlert: false });
    expect(b.body.mission.onlyWhenAlert).toBe(false);
    expect((await call("PATCH", `missions/${b.body.mission.id}`, { onlyWhenAlert: true })).body.mission.onlyWhenAlert).toBe(true);
    const list = await call("GET", "missions");
    list.body.items.forEach((m: Record<string, unknown>) => expect(typeof m.onlyWhenAlert).toBe("boolean"));
  });
});


describe("agent page contract — ＋ New workflow makes a draft (kit 1.6 createWorkflow)", () => {
  it("boot says so for TARA's managers only", async () => {
    as("boss");
    expect((await call("GET", "boot")).body.features).toMatchObject({ createWorkflow: true, automations: true });
    as("member");
    expect((await call("GET", "boot")).body.features.createWorkflow).toBe(false);
  });

  it("the AI writes it; it is saved switched off, only-when-new kept, and listed in Workflows", async () => {
    as("boss");
    let asked: unknown = null;
    S.ai = async (m) => ((asked = m), { name: "Tell owners about new P1 tickets", prompt: "Look at new P1 work items and tell the assignee.", schedule: "hourly" });
    const r = await call("POST", "automations", { description: "When a P1 ticket comes in, tell the assignee", onlyWhenAlert: true });
    expect(r.status).toBe(200);
    expect(JSON.stringify(asked)).toMatch(/P1 ticket/);
    expect(r.body.item).toMatchObject({ name: "Tell owners about new P1 tickets", on: false, trigger: "Every hour at :05" });
    expect(r.body.item.id).toMatch(/^mission_/);
    expect(r.body.answer.text).toMatch(/Draft \*\*Tell owners about new P1 tickets\*\* saved, switched off/);
    const m = S.missions.find((x) => x.name === "Tell owners about new P1 tickets")!;
    expect(m).toMatchObject({ enabled: false, onlyWhenAlert: true, mayPrepare: false, schedule: "hourly" });
    expect(String(m.prompt)).toMatch(/NOTHING_NEW/);

    const au = await call("GET", "automations");
    const item = au.body.items.find((i: { id: string }) => i.id === r.body.item.id);
    expect(item).toMatchObject({ on: false, canToggle: true });
    expect(r.body.item.canToggle).toBe(true);
    // the portal syncs follow SYNC_ENABLED — nobody switches them from the Workflows list
    au.body.items.filter((i: { id: string }) => !i.id.startsWith("mission_")).forEach((i: Record<string, unknown>) => expect(i.canToggle).toBeUndefined());
    expect(au.body).toMatchObject({ active: 1, total: 3 });

    const onR = await call("POST", `automations/${r.body.item.id}/on`);
    expect(onR.status).toBe(200);
    expect(onR.body.item).toMatchObject({ id: r.body.item.id, on: true, canToggle: true });
    expect(m.enabled).toBe(true);
    expect((await call("GET", "automations")).body.active).toBe(2);
    expect((await call("POST", `automations/${r.body.item.id}/off`)).body.item.on).toBe(false);
    expect((await call("POST", "automations/crm/off")).status).toBe(400);
    expect((await call("POST", "automations/mission_md/on")).status).toBe(404); // a standing mission is not a workflow
    expect((await call("POST", "automations/mission_nope/on")).status).toBe(404);
    expect((await call("POST", "automations/no-such-thing/on")).status).toBe(404);
    // the switch is re-checked on the server: someone who is not TARA's manager is refused
    as("member");
    expect((await call("POST", `automations/${r.body.item.id}/on`)).status).toBe(403);
    expect(m.enabled).toBe(false);
  });

  it("a bad AI answer or a failed call falls back to a plain draft", async () => {
    as("boss");
    S.ai = async () => ({ name: "x", schedule: "weekly" });
    const a = await call("POST", "automations", { description: "Every morning remind people about stuck work items", onlyWhenAlert: false });
    expect(a.status).toBe(200);
    const ma = S.missions.find((x) => x.id === a.body.item.id.slice(8))!;
    expect(ma).toMatchObject({ enabled: false, onlyWhenAlert: false, schedule: "daily", atMinute: 540, prompt: "Every morning remind people about stuck work items" });
    S.ai = null; // the call throws
    const b = await call("POST", "automations", { description: "Watch for new portal tickets", onlyWhenAlert: true });
    expect(b.status).toBe(200);
    expect(S.missions.find((x) => x.id === b.body.item.id.slice(8))).toMatchObject({ schedule: "hourly", enabled: false, name: "Watch for new portal tickets" });
  });

  it("refuses an empty or too-long description, and anyone who is not TARA's manager", async () => {
    as("boss");
    expect((await call("POST", "automations", { description: "  " })).status).toBe(400);
    expect((await call("POST", "automations", { description: "x".repeat(3001) })).status).toBe(400);
    as("member");
    const n = S.missions.length;
    expect((await call("POST", "automations", { description: "Do something" })).status).toBe(403);
    expect(S.missions.length).toBe(n);
    expect((await call("GET", "automations")).body).toMatchObject({ total: 0, items: [] });
  });
});

describe("agent page contract — the ticket bug: a new ticket waits for Confirm", () => {
  it("a ticket asked for in chat is a proposal, saved only on Confirm", async () => {
    const r = await call("POST", "ask", { message: "raise a ticket: CRM export fails", mode: "agent", act: "ask" });
    expect(S.saved).toHaveLength(0); // nothing saved yet
    expect(r.body.proposals).toHaveLength(1);
    const p = r.body.proposals[0];
    has(p, PROPOSAL_FIELDS);
    expect(p).toMatchObject({ status: "proposed", category: "task", canDecide: true, agentOriginated: false, origin: "chat", requestedBy: { name: "Mo Member" } });
    expect(parseCardProposalId(p.id)?.chatId).toBe(r.body.chatId);
    expect(JSON.stringify(r.body)).not.toContain(S.chats[0].messages[1].cards![0].token); // the signed token stays on the server
    // it is in the person's own Waiting for you
    expect((await call("GET", "waiting?status=waiting")).body.items.map((x: { id: string }) => x.id)).toEqual([p.id]);
    const ok = await call("POST", `proposals/${p.id}/confirm`);
    expect(ok.status).toBe(200);
    expect(keys(ok.body)).toEqual(["proposal", "result"]);
    expect(ok.body.proposal.status).toBe("done");
    expect(ok.body.result).toMatchObject({ status: "done" });
    expect(S.saved).toEqual([{ kind: "add", workspace: "internal", logKey: "workItems", values: { workItem: "CRM: export fails" } }]);
    // used once
    expect((await call("POST", `proposals/${p.id}/confirm`)).status).toBe(409);
  });

  it("cancel saves nothing", async () => {
    const r = await call("POST", "ask", { message: "raise a ticket", mode: "agent" });
    const c = await call("POST", `proposals/${r.body.proposals[0].id}/cancel`);
    expect(c.body.proposal.status).toBe("cancelled");
    expect(S.saved).toHaveLength(0);
  });

  it("Just do it saves straight away only when the role may", async () => {
    S.prefs.set("m1", { act: "do" }); // a stale preference: the role may not
    await call("POST", "ask", { message: "raise a ticket", mode: "agent" });
    expect(S.runs.at(-1)!.save).toBe(false);
    expect(S.saved).toHaveLength(0);
    S.policy.doRoles = ["Member"];
    const r = await call("POST", "ask", { message: "raise a ticket", mode: "agent" });
    expect(S.runs.at(-1)!.save).toBe(true);
    expect(S.saved).toHaveLength(1);
    expect(r.body.proposals[0].status).toBe("done");
  });

  it("someone else's card can't be confirmed", async () => {
    const r = await call("POST", "ask", { message: "raise a ticket", mode: "agent" });
    as("boss");
    expect((await call("POST", `proposals/${r.body.proposals[0].id}/confirm`)).status).toBe(404);
    expect(S.saved).toHaveLength(0);
  });
});

describe("agent page contract — permissions", () => {
  it("act: do is refused when the role may not; allowed once the policy lets it", async () => {
    const no = await call("PUT", "prefs", { act: "do" });
    expect(no.status).toBe(403);
    expect(no.body.error).toMatch(/Just do it/);
    const ok = await call("PUT", "prefs", { mode: "chat", replyLang: "hi", rate: 1.5 });
    expect(ok.body.modes).toMatchObject({ mode: "chat", act: "ask", replyLang: "hi", rate: 1.5, canDo: false });
    S.policy.doRoles = ["Member"];
    expect((await call("PUT", "prefs", { act: "do" })).body.modes).toMatchObject({ act: "do", canDo: true });
  });

  it("a non-admin can't see All users, org memory or settings", async () => {
    expect((await call("GET", "history?scope=all")).status).toBe(403);
    const mem = await call("GET", "memory");
    expect(mem.body.org).toBeNull();
    expect((await call("POST", "memory", { text: "rule", scope: "org" })).status).toBe(403);
    expect((await call("POST", "memory/rebuild")).status).toBe(403);
    const boot = await call("GET", "boot");
    expect(boot.body.links.settings).toBeNull();
    expect(boot.body.links.connect).toBeNull();
    expect(boot.body.features).toMatchObject({ allUsers: false, orgMemory: false, automations: false });
    expect((await call("GET", "policy")).status).toBe(403);
    expect((await call("GET", "missions")).body).toEqual({ items: [], templates: [], canCreate: false });
    expect((await call("POST", "missions", { name: "x", prompt: "y" })).status).toBe(403);
    expect((await call("GET", "automations")).body).toMatchObject({ total: 0, items: [] });
    expect((await call("GET", "activity?all=1")).body.canSeeAll).toBe(false);
  });

  it("their own memory: teach and forget; never someone else's", async () => {
    expect((await call("POST", "memory", { text: "I handle CRM", scope: "me" })).body).toEqual({ ok: true });
    const id = (await call("GET", "memory")).body.me[0].id;
    as("admin");
    expect((await call("GET", "memory")).body.me).toEqual([]);
    expect((await call("DELETE", `memory/${id}`)).status).toBe(404);
    as("member");
    expect((await call("DELETE", `memory/${id}`)).body).toEqual({ ok: true });
  });

  it("someone else's chat is read-only for an Admin and invisible to others", async () => {
    const a = await call("POST", "ask", { message: "member question", mode: "agent" });
    as("admin");
    const all = await call("GET", "history?scope=all");
    expect(all.status).toBe(200);
    expect(all.body.items[0].user).toEqual({ id: "m1", name: "Mo Member" });
    expect(all.body.users).toEqual([{ id: "m1", name: "Mo Member" }]);
    const one = await call("GET", `history/${a.body.chatId}`);
    expect(one.body.readOnly).toBe(true);
    expect((await call("PATCH", `history/${a.body.chatId}`, { title: "x" })).status).toBe(403);
    expect((await call("DELETE", `history/${a.body.chatId}`)).status).toBe(403);
    expect((await call("POST", "ask", { message: "more", chatId: a.body.chatId, mode: "agent" })).status).toBe(403);
    expect((await call("POST", "feedback", { chatId: a.body.chatId, index: 1, up: true })).status).toBe(403);
    // another Standard User can't open it at all
    USERS.other = { id: "m2", email: "o@x.edu", name: "Other", role: "Member", workspace: "internal" };
    as("other" as keyof typeof USERS);
    expect((await call("GET", `history/${a.body.chatId}`)).status).toBe(404);
    expect((await call("GET", `transcript/${a.body.chatId}`)).status).toBe(404);
    delete USERS.other;
  });

  it("TARA's own proposals: only her owner / a Super Admin decides; a reject note is kept", async () => {
    expect((await call("GET", "waiting?status=waiting")).body.items).toEqual([]);
    expect((await call("POST", `waiting/${ROW.id}/approve`)).status).toBe(403);
    as("boss");
    const ok = await call("POST", `waiting/${ROW.id}/reject`, { note: "Neha is on leave" });
    expect(ok.status).toBe(200);
    expect(keys(ok.body)).toEqual(["proposal", "result"]);
    expect(S.decided).toEqual([{ id: ROW.id, decision: "cancel", note: "Neha is on leave", by: "s1" }]);
    const ap = await call("POST", `proposals/${ROW.id}/confirm`);
    expect(ap.body.result).toMatchObject({ status: "done" });
  });

  it("Prepare fix is for TARA's managers; the boot shows settings to them", async () => {
    await call("GET", "noticed?refresh=1");
    const n = await call("GET", "noticed");
    expect(n.body.items.every((x: { fix: boolean }) => !x.fix)).toBe(true);
    expect((await call("POST", `noticed/${n.body.items[0].id}/fix`)).status).toBe(403);
    as("boss");
    const boot = await call("GET", "boot");
    expect(boot.body.links.settings).toBe("/internal/intelligence-os?from=agent");
    expect(boot.body.links.connect).toBe("/internal/intelligence-os?from=agent#keys");
    expect(boot.body.user.isAdmin).toBe(true);
  });

  it("feedback: 👎 with a correction feeds the person's memory", async () => {
    const a = await call("POST", "ask", { message: "q", mode: "agent" });
    expect((await call("POST", "feedback", { chatId: a.body.chatId, index: 1, up: false, correction: "Say the count first" })).body).toEqual({ ok: true });
    expect(S.feedback[0]).toMatchObject({ up: false, correction: "Say the count first", chatId: a.body.chatId });
    expect(String(S.feedback[0].answer)).toContain("3 open");
  });

  it("the daily question limit is enforced", async () => {
    S.policy.questionsPerDay = 2; // usageFor says 2 used
    const r = await call("POST", "ask", { message: "q", mode: "agent" });
    expect(r.status).toBe(429);
  });

  it("no session → 401", async () => {
    me = null;
    expect((await call("GET", "boot")).status).toBe(401);
  });
});

describe("answer shape helpers", () => {
  it("extracts a captioned markdown table", () => {
    const out = extractTables("Here:\n**Open items**:\n| A | B |\n| --- | :-: |\n| 1 | 2 |\nDone");
    expect(out.tables).toEqual([{ title: "Open items", columns: ["A", "B"], rows: [["1", "2"]] }]);
    expect(out.text).toBe("Here:\nDone");
  });
});
