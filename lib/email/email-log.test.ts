import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

// agent_settings_techtrack, in memory
const settings: Record<string, string> = {};
const DB = { fail: false };
vi.mock("@/lib/db/mysql", () => ({
  ensureSchema: async () => undefined,
  getPool: () => ({
    query: async (sql: string, args: unknown[]) => {
      if (DB.fail) throw new Error("db down");
      if (/^SELECT value FROM agent_settings/.test(sql)) return [settings[String(args[0])] ? [{ value: settings[String(args[0])] }] : []];
      if (/^\s*INSERT INTO agent_settings/.test(sql)) return ((settings[String(args[0])] = String(args[1])), [{}]);
      return [[]];
    },
  }),
}));
const KEY = { id: "k1", name: "IntelligenceOS", last4: "abcd", scopes: ["read"], createdBy: "a@x", createdAt: "", expiresAt: null, revokedAt: null, lastUsedAt: null };
vi.mock("@/lib/intos/keys", async (orig) => {
  const real = await orig<typeof import("@/lib/intos/keys")>();
  return { ...real, findKey: async (b: string) => (b === "atl_good" ? KEY : null) };
});
vi.mock("@/lib/db/users", () => ({ findByEmail: async () => null, findById: async () => null }));

type Sent = { url: string; body: Record<string, unknown>; headers: Record<string, string> };
let calls: Sent[] = [];
let fetchFail: (url: string) => boolean = () => false;

beforeEach(async () => {
  for (const k of Object.keys(settings)) delete settings[k];
  DB.fail = false;
  calls = [];
  fetchFail = () => false;
  process.env.SENDGRID_API_KEY = "sg";
  process.env.AUTH_SECRET = "x".repeat(40);
  vi.stubGlobal("fetch", async (url: string, init: { body: string; headers: Record<string, string> }) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers });
    if (fetchFail(String(url))) throw new Error("network down");
    return new Response("{}", { status: 202 });
  });
  (await import("./blocklist"))._resetBlocklistCache();
  (await import("@/lib/intos/events"))._resetEvents();
});
afterEach(() => vi.unstubAllGlobals());

const sendgridCalls = () => calls.filter((c) => c.url.includes("sendgrid"));
const push = async (blocked: unknown[], bearer = "atl_good") => {
  const { POST } = await import("@/app/agent-api/email-blocklist/route");
  return POST(
    new Request("https://tt.test/agent-api/email-blocklist", {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
      body: JSON.stringify({ version: "2026-12-20T00:00:00Z", blocked }),
    }) as never,
  );
};

describe("email block list: pure rules", () => {
  it("reads the bare address of 'Name <a@b>' and removes blocked ones from to / cc / bcc", async () => {
    const { applyBlocklist, bareAddress } = await import("./blocklist");
    expect(bareAddress(" Riya <RIYA@X.EDU> ")).toBe("riya@x.edu");
    const r = applyBlocklist({ to: ["Riya <Riya@x.edu>", "a@x.edu"], cc: ["b@x.edu"], bcc: ["TECH@x.edu", "a@x.edu"] }, new Set(["riya@x.edu", "tech@x.edu"]));
    expect(r).toEqual({ to: ["a@x.edu"], cc: ["b@x.edu"], bcc: ["a@x.edu"], blocked: ["riya@x.edu", "tech@x.edu"] });
  });
  it("cleans a pushed body: valid, de-duplicated addresses only", async () => {
    const { normalizeBlocklist } = await import("./blocklist");
    expect(normalizeBlocklist({ blocked: "x" })).toBeNull();
    const l = normalizeBlocklist({ version: "v", blocked: [{ email: "A@x.edu", reason: "spam" }, { email: "a@x.edu" }, { email: "nope" }, "b@y.in"] })!;
    expect(l.blocked.map((e) => e.email)).toEqual(["a@x.edu", "b@y.in"]);
  });
});

describe("email block list: push endpoint", () => {
  it("needs the IntelligenceOS key and REPLACES the list", async () => {
    expect((await push([{ email: "a@x.edu" }], "nope")).status).toBe(401);
    const r1 = await push([{ email: "a@x.edu" }, { email: "b@x.edu" }]);
    expect(await r1.json()).toEqual({ ok: true, count: 2 });
    const r2 = await push([{ email: "c@x.edu" }]);
    expect(await r2.json()).toEqual({ ok: true, count: 1 });
    const stored = JSON.parse(settings.email_blocklist);
    expect(stored.blocked.map((e: { email: string }) => e.email)).toEqual(["c@x.edu"]);
    const { blockedSet } = await import("./blocklist");
    expect([...(await blockedSet())]).toEqual(["c@x.edu"]);
  });
});

describe("the one send choke point", () => {
  it("removes a blocked address from To and from the automatic Tech BCC copy", async () => {
    await push([{ email: "tech@atlasuniversity.edu.in" }, { email: "boss@x.edu" }]);
    const { sendMail } = await import("./sendgrid");
    const res = await sendMail({ to: "riya@x.edu", bcc: ["tech@atlasuniversity.edu.in", "boss@x.edu", "ok@x.edu"], subject: "Hi", html: "<p>x</p>", text: "x" });
    expect(res.sent).toBe(true);
    const p = (sendgridCalls()[0].body.personalizations as { to: { email: string }[]; bcc?: { email: string }[] }[])[0];
    expect(p.to).toEqual([{ email: "riya@x.edu" }]);
    expect(p.bcc).toEqual([{ email: "ok@x.edu" }]);
  });

  it("a blocked To with a live BCC still goes, addressed to the BCC", async () => {
    await push([{ email: "riya@x.edu" }]);
    const { sendMail } = await import("./sendgrid");
    expect((await sendMail({ to: "Riya@x.edu", bcc: ["tech@atlasuniversity.edu.in"], subject: "Hi", html: "", text: "" })).sent).toBe(true);
    const p = (sendgridCalls()[0].body.personalizations as { to: { email: string }[]; bcc?: unknown }[])[0];
    expect(p.to).toEqual([{ email: "tech@atlasuniversity.edu.in" }]);
    expect(p.bcc).toBeUndefined();
  });

  it("all recipients blocked → nothing sent, result blocked, logged as blocked", async () => {
    await push([{ email: "riya@x.edu" }, { email: "tech@atlasuniversity.edu.in" }]);
    const { sendMail } = await import("./sendgrid");
    const res = await sendMail({ to: "riya@x.edu", bcc: ["tech@atlasuniversity.edu.in"], subject: "Hi", html: "", text: "" });
    expect(res).toMatchObject({ sent: false, blocked: true });
    expect(sendgridCalls()).toHaveLength(0);
    const ev = await import("@/lib/intos/events");
    expect(ev._bufferSize()).toBe(1);
  });

  it("fails open when the list cannot be read", async () => {
    DB.fail = true;
    const { sendMail } = await import("./sendgrid");
    expect((await sendMail({ to: "a@x.edu", subject: "Hi", html: "", text: "" })).sent).toBe(true);
  });
});

describe("email.sent events", () => {
  it("are batched, signed with the registered secret, and carry no body", async () => {
    const secret = "whsec_" + "s".repeat(30);
    const { POST } = await import("@/app/agent-api/connect/route");
    const c = await POST(
      new Request("https://tt.test/agent-api/connect", {
        method: "POST",
        headers: { authorization: "Bearer atl_good", "content-type": "application/json" },
        body: JSON.stringify({ callbackUrl: "https://intos.test/api/connectors/projects/p1/events", webhookSecret: secret }),
      }) as never,
    );
    expect(c.status).toBe(200);
    await push([{ email: "boss@x.edu" }]);
    const { sendMail } = await import("./sendgrid");
    await sendMail({ to: "a@x.edu", bcc: ["boss@x.edu"], subject: "One", html: "<p>secret body</p>", text: "secret body", fromName: "TARA · ATLAS TechTrack" });
    await sendMail({ to: "b@x.edu", subject: "Two", html: "", text: "" });
    const ev = await import("@/lib/intos/events");
    expect(calls.filter((x) => x.url.includes("intos"))).toHaveLength(0); // buffered, not per send
    await ev.flushEmails();
    const out = calls.filter((x) => x.url.includes("intos"));
    expect(out).toHaveLength(1);
    const raw = JSON.stringify(out[0].body);
    const sig = createHmac("sha256", secret).update(raw).digest("hex");
    expect(out[0].headers["x-atlas-signature"]).toBe(`sha256=${sig}`);
    expect(out[0].body).toMatchObject({ event: "email.sent", portal: "techtrack" });
    const emails = (out[0].body.data as { emails: Record<string, unknown>[] }).emails;
    expect(emails).toHaveLength(2);
    expect(emails[0]).toMatchObject({ subject: "One", to: ["a@x.edu"], bcc: [], blocked: ["boss@x.edu"], kind: "agent", agent: "TARA", status: "sent" });
    expect(emails[1]).toMatchObject({ kind: "system", agent: null });
    expect(raw).not.toContain("secret body");
  });

  it("a failed post never breaks a send, and is dropped", async () => {
    const ev = await import("@/lib/intos/events");
    await ev.saveConnection({ callbackUrl: "https://intos.test/e", webhookSecret: "w".repeat(20) }, "t");
    fetchFail = (u) => u.includes("intos");
    const { sendMail } = await import("./sendgrid");
    expect((await sendMail({ to: "a@x.edu", subject: "Hi", html: "", text: "" })).sent).toBe(true);
    await ev.flushEmails();
    expect(ev._bufferSize()).toBe(0);
  });

  it("flushes by itself at 50 rows", async () => {
    const ev = await import("@/lib/intos/events");
    await ev.saveConnection({ callbackUrl: "https://intos.test/e", webhookSecret: "w".repeat(20) }, "t");
    const item = { id: "x", at: "", subject: "s", from: "f", to: ["a@x.edu"], cc: [], bcc: [], blocked: [], kind: "system" as const, agent: null, status: "sent" as const, error: null };
    for (let i = 0; i < 50; i++) ev.logEmail({ ...item, id: String(i) });
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.filter((x) => x.url.includes("intos"))).toHaveLength(1);
  });
});
