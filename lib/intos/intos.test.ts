import { afterEach, describe, expect, it, vi } from "vitest";
import { internalConfig } from "@/lib/config";

const KEY = { id: "k1", name: "IntelligenceOS", last4: "abcd", scopes: ["read"], createdBy: "a@x", createdAt: "", expiresAt: null, revokedAt: null, lastUsedAt: null };
const USERS: Record<string, { id: string; email: string; name: string; role: string; workspace?: string; active?: boolean }> = {
  "riya@x.edu": { id: "u1", email: "riya@x.edu", name: "Riya", role: "Member", workspace: "internal" },
  "gone@x.edu": { id: "u9", email: "gone@x.edu", name: "Gone", role: "Admin", active: false },
};
const OWNER = { current: { owner: null, backup: null } as { owner: { userId: string; email: string; name: string } | null; backup: { userId: string; email: string; name: string } | null } };
vi.mock("@/lib/agent/owner-store", () => ({ getAgentOwner: async () => OWNER.current }));

vi.mock("@/lib/intos/keys", async (orig) => {
  const real = await orig<typeof import("./keys")>();
  return { ...real, findKey: async (b: string) => (b === "atl_good" ? KEY : b === "atl_both" ? { ...KEY, id: "k2", scopes: ["read", "ask"] } : null) };
});
vi.mock("@/lib/db/users", () => ({
  findByEmail: async (e: string) => USERS[e.trim().toLowerCase()] ?? null,
  findById: async (id: string) => Object.values(USERS).find((u) => u.id === id) ?? null,
}));

afterEach(() => vi.restoreAllMocks());

const req = (path: string, headers: Record<string, string> = {}) => new Request(`https://techtrack.test/agent-api${path}`, { headers });

describe("TARA Agent API: keys", () => {
  it("makes long random keys, keeps only the hash, and reads scopes safely", async () => {
    const { generateKey, hashKey, cleanScopes, keyUsable } = await import("./keys");
    const a = generateKey();
    expect(a).toMatch(/^atl_[A-Za-z0-9_-]{32}$/);
    expect(generateKey()).not.toBe(a);
    expect(hashKey(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(cleanScopes("ask, READ, delete")).toEqual(["ask", "read"]);
    expect(cleanScopes("delete")).toEqual(["read"]);
    expect(keyUsable({ revokedAt: null, expiresAt: null })).toBe(true);
    expect(keyUsable({ revokedAt: "2026-01-01", expiresAt: null })).toBe(false);
    expect(keyUsable({ revokedAt: null, expiresAt: "2000-01-01T00:00:00Z" })).toBe(false);
  });
});

describe("TARA Agent API: every data call names a person", () => {
  it("401 for a bad key, USER_REQUIRED without a person, a plain 403 for an unknown one", async () => {
    const { guard } = await import("./api");
    const bad = await guard(req("/brain", { authorization: "Bearer nope" }), { scope: "read", needUser: true });
    expect("response" in bad && bad.response.status).toBe(401);
    const noUser = await guard(req("/brain", { authorization: "Bearer atl_good" }), { scope: "read", needUser: true });
    expect("response" in noUser && noUser.response.status).toBe(403);
    if ("response" in noUser) expect(await noUser.response.json()).toMatchObject({ code: "USER_REQUIRED" });
    const unknown = await guard(req("/brain", { authorization: "Bearer atl_good", "x-intelligenceos-user": "nobody@x.edu" }), { scope: "read", needUser: true });
    expect("response" in unknown && unknown.response.status).toBe(403);
    const ok = await guard(req("/brain", { authorization: "Bearer atl_good", "x-intelligenceos-user": "RIYA@x.edu" }), { scope: "read", needUser: true });
    expect("user" in ok && ok.user?.id).toBe("u1");
  });

  it("refuses a deactivated person with USER_INACTIVE, even when the key alone would do", async () => {
    const { guard } = await import("./api");
    for (const needUser of [true, false]) {
      const g = await guard(req("/brain", { authorization: "Bearer atl_good", "x-intelligenceos-user": "Gone@x.edu" }), { scope: "read", needUser });
      expect("response" in g && g.response.status).toBe(403);
      if ("response" in g) expect(await g.response.json()).toMatchObject({ code: "USER_INACTIVE" });
    }
  });

  it("never acts as a deactivated person, even inside runAs", async () => {
    vi.doMock("@/lib/auth/session", () => ({ readSession: async () => null }));
    const { runAs } = await import("./acting");
    const { currentUser } = await import("@/lib/auth/guard");
    expect(await runAs("u9", () => currentUser())).toBeNull();
  });

  it("names TARA's owner and who approves what in the manifest", async () => {
    const { manifestFor } = await import("./api");
    const none = manifestFor({ name: "k", scopes: ["read"], expiresAt: null }, "https://techtrack.test");
    expect(none.agent).toMatchObject({ owner: null, backup: null });
    expect(none.approvals).toEqual({ agentOriginated: "owner", personOriginated: "requester" });
    const set = manifestFor({ name: "k", scopes: ["read"], expiresAt: null }, "https://techtrack.test", {
      owner: { userId: "u1", email: "riya@x.edu", name: "Riya" },
      backup: { userId: "u2", email: "dev@x.edu", name: "Dev" },
    });
    expect(set.agent.owner).toEqual({ name: "Riya", email: "riya@x.edu" });
    expect(set.agent.backup).toEqual({ name: "Dev", email: "dev@x.edu" });
    expect(JSON.stringify(set.agent)).not.toContain("u1");
  });

  it("the manifest and activity routes carry the stored owner (name + email only)", async () => {
    OWNER.current = { owner: { userId: "u1", email: "riya@x.edu", name: "Riya" }, backup: null };
    vi.doMock("./activity", async (orig) => ({
      ...(await orig<typeof import("./activity")>()),
      summarize: async () => ({ persona: "TARA", status: { state: "idle", workingNow: [], waitingConfirmations: 0, lastActivityAt: null }, today: {}, recent: [], scope: "own" }),
    }));
    const { GET: manifest } = await import("@/app/agent-api/manifest/route");
    const m = await (await manifest(req("/manifest", { authorization: "Bearer atl_good" }) as never)).json();
    expect(m.agent.owner).toEqual({ name: "Riya", email: "riya@x.edu" });
    const { GET: activity } = await import("@/app/agent-api/activity/route");
    const a = await (await activity(req("/activity", { authorization: "Bearer atl_good", "x-intelligenceos-user": "riya@x.edu" }) as never)).json();
    expect(a.status.owner).toEqual({ name: "Riya", email: "riya@x.edu" });
    OWNER.current = { owner: null, backup: null };
    vi.doUnmock("./activity");
  });

  it("refuses an action the key's scopes don't allow, and lists only what they do", async () => {
    const { guard, manifestFor } = await import("./api");
    const ask = await guard(req("/ask", { authorization: "Bearer atl_good", "x-intelligenceos-user": "riya@x.edu" }), { scope: "ask", needUser: true });
    expect("response" in ask && ask.response.status).toBe(403);
    const readOnly = manifestFor({ name: "k", scopes: ["read"], expiresAt: null }, "https://techtrack.test");
    expect(readOnly.spec).toBe("atlas-agent-api/1");
    expect(readOnly.actions.map((a) => a.id)).not.toContain("ask_tara");
    expect(readOnly.actions.map((a) => a.id)).toEqual(expect.arrayContaining(["tara_brain", "tara_memory", "tara_activity", "search_work_items"]));
    const both = manifestFor({ name: "k", scopes: ["read", "ask"], expiresAt: null }, "https://techtrack.test/");
    expect(both.actions.map((a) => a.id)).toContain("ask_tara");
    expect(both.agent).toMatchObject({ name: "TARA", avatarUrl: "https://techtrack.test/agents/tara.svg" });
    for (const a of both.actions) {
      expect(a.id).toMatch(/^[a-z0-9_]+$/);
      expect(a).not.toHaveProperty("scope");
      expect(a.risk === "write").toBe(a.method === "POST");
    }
  });

  it("the manifest answers on the key alone", async () => {
    const { GET } = await import("@/app/agent-api/manifest/route");
    const res = await GET(req("/manifest", { authorization: "Bearer atl_both" }) as never);
    expect(res.status).toBe(200);
    expect((await res.json()).actions.map((a: { id: string }) => a.id)).toContain("ask_tara");
  });

  it("acts as the named person inside runAs, and as nobody outside it", async () => {
    vi.doMock("@/lib/auth/session", () => ({ readSession: async () => null }));
    const { runAs } = await import("./acting");
    const { currentUser } = await import("@/lib/auth/guard");
    expect(await currentUser()).toBeNull();
    expect(await runAs("u1", () => currentUser())).toMatchObject({ id: "u1", role: "Member" });
  });

  it("rate-limits each key", async () => {
    const { underLimit } = await import("./api");
    let allowed = 0;
    for (let i = 0; i < 200; i++) if (underLimit("rl", 1_000_000)) allowed++;
    expect(allowed).toBe(120);
    expect(underLimit("rl", 1_000_000 + 61_000)).toBe(true);
  });
});

describe("TARA activity and brain", () => {
  it("never puts a personal value in a title", async () => {
    const { scrubTitle, actorOf } = await import("./activity");
    expect(scrubTitle("Mail riya.shah@atlas.edu on 98765 43210, PAN ABCDE1234F")).toBe("Mail [email] on [number], PAN [id]");
    expect(scrubTitle("x".repeat(300))).toHaveLength(140);
    expect(actorOf("Member")).toBe("a Standard User");
    expect(actorOf("Admin")).toBe("an Admin");
  });

  it("derives working / waiting / idle and today's counts", async () => {
    const { summarizeRows } = await import("./activity");
    const now = Date.parse("2026-12-17T10:00:00Z");
    const row = (o: Record<string, unknown>) => ({ id: String(Math.random()), kind: "ask", state: "done", title: "t", ref: null, count: null, durationMs: null, actorRole: null, startedAt: "2026-12-17T09:00:00Z", endedAt: null, ...o }) as never;
    const idle = summarizeRows([row({}), row({ kind: "action" }), row({ state: "failed" }), row({ startedAt: "2026-12-10T09:00:00Z" })], 0, now);
    expect(idle.status.state).toBe("idle");
    expect(idle.today).toMatchObject({ asks: 2, actions: 1, failures: 1 });
    expect(summarizeRows([row({})], 2, now).status.state).toBe("waiting");
    const working = summarizeRows([row({ state: "started", ref: "r1", startedAt: "2026-12-17T09:55:00Z" })], 2, now);
    expect(working.status.state).toBe("working");
    const closed = summarizeRows([row({ state: "done", ref: "r1" }), row({ state: "started", ref: "r1", startedAt: "2026-12-17T09:55:00Z" })], 0, now);
    expect(closed.status.state).toBe("idle");
  });

  it("pictures a log and names what needs attention", async () => {
    const { logPicture, observe } = await import("./brain");
    const log = internalConfig.logs.find((l) => l.key === "workItems")!;
    const recs = [
      { id: "1", source: "manual", status: "To do", assignedTo: "A", dateCreated: "2026-12-16", committedDate: "2026-12-01" },
      { id: "2", source: "manual", status: "In progress", assignedTo: "", dateCreated: "2026-12-15" },
      { id: "3", source: "manual", status: "Done", assignedTo: "A", dateCreated: "2026-11-01", completedDate: "2026-12-16" },
    ];
    const p = logPicture(log, recs as never, "assignedTo", "2026-12-17");
    expect(p).toMatchObject({ total: 3, open: 2, overdue: 1, unassigned: 1, createdThisWeek: 2, doneThisWeek: 1 });
    expect(p.openByPerson).toEqual([{ name: "A", open: 1 }]);
    const obs = observe([{ workspace: "Software Development", picture: p }], { open: 3, byPortal: { crm: 3 } });
    expect(obs.join(" ")).toMatch(/past the committed date/);
    expect(obs.join(" ")).toMatch(/nobody assigned/);
    expect(obs.join(" ")).toMatch(/3 portal tickets/);
  });
});
