import { beforeEach, describe, expect, it, vi } from "vitest";
import { internalConfig } from "@/lib/config";
import type { AgentAction } from "@/lib/agent/action-token";
import type { AgentCard } from "@/lib/agent/types";

// IntelligenceOS Approvals (AGENT_API_SPEC §2d): list / approve / reject TARA's waiting
// proposals AS the named person, through decideProposal; signed events; 14-day learning.

type Row = Record<string, unknown>;
const db = { rows: [] as Row[] };

/** A tiny in-memory agent_proposals_techtrack for the statements proposals.ts runs. */
function query(sql: string, args: unknown[] = []): [unknown] {
  const s = sql.replace(/\s+/g, " ").trim();
  const t = (v: unknown) => new Date(v as string).getTime();
  if (s.startsWith("INSERT INTO agent_proposals_techtrack")) {
    const cols = /\(([^)]+)\) VALUES/.exec(s)![1].split(",").map((c) => c.trim());
    const vals = [...args];
    const row: Row = {};
    for (const c of cols) row[c] = c === "origin" ? "agent" : vals.shift();
    db.rows.push(row);
    return [{ affectedRows: 1 }];
  }
  if (s.startsWith("SELECT * FROM agent_proposals_techtrack WHERE id = ?")) return [db.rows.filter((r) => r.id === args[0])];
  if (s.startsWith("SELECT * FROM agent_proposals_techtrack WHERE status = 'pending' AND expires_at > ?")) {
    return [db.rows.filter((r) => r.status === "pending" && t(r.expires_at) > t(args[0])).slice(0, Number(args[1]))];
  }
  if (s.startsWith("SELECT id FROM agent_proposals_techtrack WHERE dedupe_key = ?")) {
    return [db.rows.filter((r) => r.dedupe_key === args[0] && (r.status === "running" || (r.status === "pending" && t(r.expires_at) > t(args[1]))))];
  }
  if (s.startsWith("SELECT id, decision_note, decided_at, decided_by FROM agent_proposals_techtrack WHERE dedupe_key = ?")) {
    return [db.rows.filter((r) => r.dedupe_key === args[0] && r.status === "cancelled" && t(r.decided_at) >= t(args[1]))];
  }
  if (s.startsWith("SELECT title, kind, decision_note, decided_at, dedupe_key FROM agent_proposals_techtrack WHERE status = 'cancelled'")) {
    return [db.rows.filter((r) => r.status === "cancelled" && t(r.decided_at) >= t(args[0]))];
  }
  if (s.startsWith("UPDATE agent_proposals_techtrack SET status = 'running'")) {
    const [by, as, at, note, id, now] = args;
    const r = db.rows.find((x) => x.id === id && x.status === "pending" && t(x.expires_at) > t(now));
    if (!r) return [{ affectedRows: 0 }];
    Object.assign(r, { status: "running", decided_by: by, decided_as: as, decided_at: at, decision_note: note });
    return [{ affectedRows: 1 }];
  }
  let m = /^UPDATE agent_proposals_techtrack SET status = '(\w+)'(, note = \?)? WHERE id = \?$/.exec(s);
  if (m) {
    const r = db.rows.find((x) => x.id === args[m![2] ? 1 : 0]);
    if (r) Object.assign(r, { status: m[1], ...(m[2] ? { note: args[0] } : {}) });
    return [{ affectedRows: r ? 1 : 0 }];
  }
  m = /^SELECT (id|\*) FROM agent_proposals_techtrack WHERE status = '(pending|expired)'/.exec(s);
  if (m) return [db.rows.filter((r) => r.status === m![2] && (m![2] === "expired" ? (args[0] as string[]).includes(String(r.id)) : t(r.expires_at) <= t(args[0])))];
  if (s.startsWith("UPDATE agent_proposals_techtrack SET status = 'expired'")) {
    const hit = db.rows.filter((r) => r.status === "pending" && t(r.expires_at) <= t(args[0]) && (args[1] as string[]).includes(String(r.id)));
    hit.forEach((r) => Object.assign(r, { status: "expired" }));
    return [{ affectedRows: hit.length }];
  }
  throw new Error(`unexpected SQL in test: ${s.slice(0, 120)}`);
}

vi.mock("@/lib/db/mysql", () => ({ ensureSchema: async () => undefined, getPool: () => ({ query: async (sql: string, args?: unknown[]) => query(sql, args) }) }));

const USERS = {
  owner: { id: "o1", email: "owner@x.edu", name: "Olivia Owner", role: "Admin" },
  member: { id: "m1", email: "member@x.edu", name: "Mo Member", role: "Member" },
  boss: { id: "s1", email: "boss@x.edu", name: "Boss", role: "Super Admin" },
};
vi.mock("@/lib/db/users", () => ({
  findByEmail: async (e: string) => Object.values(USERS).find((u) => u.email === e.trim().toLowerCase()) ?? null,
  findById: async (id: string) => Object.values(USERS).find((u) => u.id === id) ?? null,
  listAll: async () => Object.values(USERS),
}));
vi.mock("@/lib/agent/owner-store", () => ({
  getAgentOwner: async () => ({ owner: { userId: "o1", email: "owner@x.edu", name: "Olivia Owner" }, backup: null }),
  notifyOwnerWaiting: () => undefined,
}));
vi.mock("@/lib/intos/keys", async (orig) => {
  const real = await orig<typeof import("./keys")>();
  const key = (scopes: string[]) => ({ id: "k", name: "IntelligenceOS", last4: "abcd", scopes, createdBy: "a", createdAt: "", expiresAt: null, revokedAt: null, lastUsedAt: null });
  return { ...real, findKey: async (b: string) => (b === "atl_approve" ? key(["read", "approve"]) : b === "atl_read" ? key(["read"]) : null) };
});
const emitted: { event: string; data: { action?: Record<string, unknown>; actions?: Record<string, unknown>[] } }[] = [];
vi.mock("@/lib/intos/events", () => ({
  EVENTS: ["email.sent", "action.proposed", "action.decided"],
  emit: async (event: string, data: never) => (emitted.push({ event, data }), true),
}));
vi.mock("@/lib/intos/activity", () => ({ record: () => undefined }));
const executed: { as: string; acting: string | null; action: AgentAction }[] = [];
let executeResult: { ok: true; id: string; workspace: string; logKey: string; logLabel: string } | { ok: false; error: string; status: number } = {
  ok: true,
  id: "w1",
  workspace: "internal",
  logKey: "workItems",
  logLabel: "Work Item Log",
};
vi.mock("@/lib/agent/execute", async () => {
  const { actingUserId } = await import("./acting");
  return { executeAction: async (_req: Request, me: { id: string }, action: AgentAction) => (executed.push({ as: me.id, acting: actingUserId(), action }), executeResult) };
});
vi.mock("@/lib/db/team-types", () => ({ resolveConfig: async (id: string) => (id === "internal" ? internalConfig : null), allConfigs: async () => [internalConfig] }));
vi.mock("@/lib/db/workspace", () => ({
  getRecord: async (_ws: string, id: string) => ({ logKey: "workItems", record: { id, source: "manual", workItem: "Old bug", status: "To do", assignedTo: "", platform: "Website" } }),
}));
const pushes = { linked: false };
vi.mock("@/lib/portalsync/sync", () => ({ shouldPushPortal: async () => pushes.linked }));

const settle = () => new Promise((r) => setTimeout(r, 0));
const hdr = (key: string, user?: string) => ({ authorization: `Bearer ${key}`, ...(user ? { "x-intelligenceos-user": user } : {}) });
const get = (path: string, h: Record<string, string>) => new Request(`https://techtrack.test/agent-api${path}`, { headers: h });
const post = (path: string, h: Record<string, string>, body: unknown = {}) =>
  new Request(`https://techtrack.test/agent-api${path}`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify(body) });

const card: AgentCard = {
  token: "",
  kind: "update",
  title: "Update work item: Old bug",
  workspace: "internal",
  workspaceName: "Software Development",
  logLabel: "Work Item Log",
  fields: [{ label: "Assigned to", value: "— → Faizan Shaikh" }],
  origin: "agent",
};
const assign: AgentAction = { kind: "update", workspace: "internal", logKey: "workItems", id: "w1", values: { assignedTo: "Faizan Shaikh" } };

async function proposeOne(extra: Partial<Parameters<typeof import("@/lib/agent/proposals").proposeChange>[0]> = {}) {
  const { proposeChange } = await import("@/lib/agent/proposals");
  return proposeChange({ card, action: assign, mission: { id: "mi", name: "TARA hourly watcher" }, runAsUserId: "o1", ...extra });
}

beforeEach(() => {
  db.rows.length = 0;
  emitted.length = 0;
  executed.length = 0;
  pushes.linked = false;
  executeResult = { ok: true, id: "w1", workspace: "internal", logKey: "workItems", logLabel: "Work Item Log" };
  process.env.APP_URL = "https://techtrack.test";
});

describe("TARA Approvals: manifest", () => {
  it("lists the three actions only for a key with the approve scope, and the two events", async () => {
    const { manifestFor } = await import("./api");
    const ids = (scopes: ("read" | "ask" | "approve")[]) => manifestFor({ name: "k", scopes, expiresAt: null }, "https://t.test").actions.map((a) => a.id);
    expect(ids(["read"])).not.toContain("approve_action");
    expect(ids(["read", "approve"])).toEqual(expect.arrayContaining(["list_pending_actions", "approve_action", "reject_action"]));
    const m = manifestFor({ name: "k", scopes: ["approve"], expiresAt: null }, "https://t.test");
    expect(m.actions.find((a) => a.id === "approve_action")).toMatchObject({ method: "POST", path: "/actions/{actionId}/approve", risk: "write" });
    expect(m.actions.find((a) => a.id === "list_pending_actions")).toMatchObject({ method: "GET", path: "/actions/pending", risk: "read" });
    expect(m.events.types).toEqual(expect.arrayContaining(["action.proposed", "action.decided"]));
  });
});

describe("TARA Approvals: proposing", () => {
  it("labels a mission's proposal honestly and sends action.proposed", async () => {
    const r = await proposeOne({ meta: { origin: "watcher", evidence: "3 open entries have nobody assigned" } });
    expect("id" in r).toBe(true);
    await settle();
    expect(emitted.map((e) => e.event)).toEqual(["action.proposed"]);
    const a = emitted[0].data.action!;
    expect(a).toMatchObject({
      status: "proposed",
      kind: "update_entry",
      category: "assign",
      audience: "internal",
      count: 1,
      reversible: true,
      agentOriginated: true,
      origin: "watcher",
      agentName: "TARA",
      requestedBy: { name: "Olivia Owner", email: "owner@x.edu" },
      evidence: "3 open entries have nobody assigned",
      preview: { changes: [{ record: "Old bug", field: "Assigned to", from: "—", to: "Faizan Shaikh" }] },
    });
    expect(String(a.url)).toMatch(/^https:\/\/techtrack\.test\/internal\/intelligence-os\?proposal=/);
    expect(String(a.dedupeKey)).toMatch(/^update_entry:internal:workItems:w1:/);
  });

  it("is external and not reversible when the entry is pushed to a connected portal", async () => {
    pushes.linked = true;
    await proposeOne();
    await settle();
    expect(emitted[0].data.action).toMatchObject({ audience: "external", reversible: false });
  });

  it("never duplicates one still waiting; never repeats one a person rejected in the last 14 days", async () => {
    const first = await proposeOne();
    expect("id" in first).toBe(true);
    const dup = await proposeOne();
    expect(dup).toMatchObject({ skipped: { reason: "pending" } });
    // a person rejects it, with a note
    const { decideResponse } = await import("./approvals");
    const id = (first as { id: string }).id;
    const res = await decideResponse(post(`/actions/${id}/reject`, hdr("atl_approve", "owner@x.edu"), { note: "Faizan is on leave" }), id, "reject");
    expect(res.status).toBe(200);
    const again = await proposeOne();
    expect(again).toMatchObject({ skipped: { reason: "rejected", note: "Faizan is on leave" } });
    expect(db.rows).toHaveLength(1);
    // 15 days later it may be proposed again
    db.rows[0].decided_at = new Date(Date.now() - 15 * 24 * 3600_000);
    expect("id" in (await proposeOne())).toBe(true);
    // the agent can read the recent rejections with their notes
    db.rows[0].decided_at = new Date();
    const { recentRejections } = await import("@/lib/agent/proposals");
    expect((await recentRejections())[0]).toMatchObject({ note: "Faizan is on leave", title: "Update work item: Old bug" });
  });
});

describe("TARA Approvals: list / approve / reject as the named person", () => {
  it("lists what the named person may decide: the owner sees it, a member gets an empty list", async () => {
    await proposeOne();
    const { pendingResponse } = await import("./approvals");
    const own = await (await pendingResponse(get("/actions/pending", hdr("atl_approve", "Owner@x.edu")))).json();
    expect(own.actions).toHaveLength(1);
    expect(own.actions[0]).toMatchObject({ status: "proposed", category: "assign", agentOriginated: true });
    const mem = await (await pendingResponse(get("/actions/pending", hdr("atl_approve", "member@x.edu")))).json();
    expect(mem.actions).toEqual([]);
    // a key without the approve scope, or no named person, is refused
    expect((await pendingResponse(get("/actions/pending", hdr("atl_read", "owner@x.edu")))).status).toBe(403);
    expect((await pendingResponse(get("/actions/pending", hdr("atl_approve")))).status).toBe(403);
  });

  it("approve runs through the confirm path AS that person and answers the outcome; action.decided is sent", async () => {
    const { id } = (await proposeOne()) as { id: string };
    await settle();
    emitted.length = 0;
    const { decideResponse } = await import("./approvals");
    const res = await decideResponse(post(`/actions/${id}/approve`, hdr("atl_approve", "boss@x.edu"), { note: "ok" }), id, "approve");
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.action).toMatchObject({ id, status: "done", decidedBy: { email: "boss@x.edu", name: "Boss" }, decisionNote: "ok" });
    expect(out.result).toMatchObject({ status: "done" });
    expect(executed).toEqual([{ as: "s1", acting: "s1", action: assign }]);
    await settle();
    expect(emitted.map((e) => [e.event, e.data.action?.status])).toEqual([["action.decided", "done"]]);
  });

  it("a failed save is the outcome (200, failed), not a refusal", async () => {
    const { id } = (await proposeOne()) as { id: string };
    executeResult = { ok: false, error: "That entry no longer exists.", status: 404 };
    const { decideResponse } = await import("./approvals");
    const out = await (await decideResponse(post(`/actions/${id}/approve`, hdr("atl_approve", "owner@x.edu")), id, "approve")).json();
    expect(out.action.status).toBe("failed");
    expect(out.result).toMatchObject({ status: "failed", error: "That entry no longer exists." });
  });

  it("reject keeps the note; 403 for someone who may not decide; 409 once decided; 404 unknown", async () => {
    const { id } = (await proposeOne()) as { id: string };
    const { decideResponse } = await import("./approvals");
    const no = await decideResponse(post(`/actions/${id}/reject`, hdr("atl_approve", "member@x.edu"), { note: "x" }), id, "reject");
    expect(no.status).toBe(403);
    expect((await no.json()).error).toMatch(/Only TARA's owner/);
    expect(db.rows[0].status).toBe("pending");

    const ok = await decideResponse(post(`/actions/${id}/reject`, hdr("atl_approve", "owner@x.edu"), { note: "  Not needed —  duplicate " }), id, "reject");
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.action).toMatchObject({ status: "cancelled", decisionNote: "Not needed — duplicate", result: { summary: "Rejected: Not needed — duplicate" } });
    expect(db.rows[0].decision_note).toBe("Not needed — duplicate");
    expect(executed).toHaveLength(0);

    const late = await decideResponse(post(`/actions/${id}/approve`, hdr("atl_approve", "owner@x.edu")), id, "approve");
    expect(late.status).toBe(409);
    expect((await decideResponse(post("/actions/nope/approve", hdr("atl_approve", "owner@x.edu")), "nope", "approve")).status).toBe(404);
    expect((await decideResponse(post("/actions/bad id/approve", hdr("atl_approve", "owner@x.edu")), "bad id", "approve")).status).toBe(404);
  });

  it("a decision made inside TechTrack, and expiry, also send action.decided", async () => {
    const { decideProposal, expireAgentProposals } = await import("@/lib/agent/proposals");
    const a = (await proposeOne()) as { id: string };
    const b = (await proposeOne({ action: { ...assign, id: "w2" } })) as { id: string };
    await settle();
    emitted.length = 0;
    const r = await decideProposal(new Request("https://techtrack.test/api/agent/proposals"), USERS.owner as never, a.id, "cancel");
    expect(r).toMatchObject({ ok: true, status: "cancelled" });
    db.rows.find((x) => x.id === b.id)!.expires_at = new Date(Date.now() - 1000);
    expect(await expireAgentProposals()).toBe(1);
    await settle();
    await settle();
    expect(emitted.map((e) => [e.event, e.data.action?.id, e.data.action?.status])).toEqual([
      ["action.decided", a.id, "cancelled"],
      ["action.decided", b.id, "expired"],
    ]);
  });
});
