import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentEmailRecipients, candidateError, canDecide, parseSetting, waitingRecipients, NO_OWNER, type AgentOwnerSetting } from "./owner";

const ENV = { GOOGLE_ALLOWED_DOMAIN: "atlas.edu" };
const OWNER: AgentOwnerSetting = {
  owner: { userId: "o1", email: "owner@atlas.edu", name: "Olivia" },
  backup: { userId: "b1", email: "backup@atlas.edu", name: "Bharat" },
};
const member = (id: string) => ({ id, role: "Member" as const });

describe("TARA's owner: who can be one", () => {
  it("accepts an active institutional user and names every refusal", () => {
    expect(candidateError({ email: "owner@atlas.edu", name: "Olivia" }, "owner", ENV)).toBeNull();
    expect(candidateError({ email: "owner@atlas.edu", name: "Olivia", active: true }, "owner", ENV)).toBeNull();
    expect(candidateError({ email: "gone@atlas.edu", name: "Gone", active: false }, "owner", ENV)).toMatch(/Gone's account is deactivated/);
    expect(candidateError({ email: "agency@partner.com", name: "Agency" }, "backup", ENV)).toMatch(/backup must be an institutional user \(@atlas\.edu\)/);
    expect(candidateError(null, "owner", ENV)).toMatch(/no account/);
    // no domain configured: any active TechTrack account is institutional
    expect(candidateError({ email: "a@b.com", name: "A" }, "owner", {})).toBeNull();
  });
});

describe("TARA's owner: who approves what", () => {
  it("a person-originated card is still confirmed only by the person who asked", () => {
    expect(canDecide({ origin: "person", requesterId: "u1" }, member("u1"), OWNER)).toEqual({ ok: true, as: "requester" });
    const owner = canDecide({ origin: "person", requesterId: "u1" }, member("o1"), OWNER);
    expect(owner.ok).toBe(false);
  });

  it("an agent-originated item goes to the owner, the backup or a Super Admin — nobody else", () => {
    const item = { origin: "agent" as const, requesterId: "creator" };
    expect(canDecide(item, member("o1"), OWNER)).toEqual({ ok: true, as: "owner" });
    expect(canDecide(item, member("b1"), OWNER)).toEqual({ ok: true, as: "backup" });
    expect(canDecide(item, { id: "s1", role: "Super Admin" }, OWNER)).toEqual({ ok: true, as: "super_admin" });
    const other = canDecide(item, member("x9"), OWNER);
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.error).toMatch(/Olivia \(owner@atlas\.edu\)/);
    // the routine's own creator is refused once an owner is set
    expect(canDecide(item, member("creator"), OWNER).ok).toBe(false);
    // an Admin who is not a Super Admin is refused too
    expect(canDecide(item, { id: "a1", role: "Admin" }, OWNER).ok).toBe(false);
  });

  it("with no owner nothing changes: the creator or a Super Admin decides", () => {
    const item = { origin: "agent" as const, requesterId: "creator" };
    expect(canDecide(item, member("creator"), NO_OWNER)).toEqual({ ok: true, as: "requester" });
    expect(canDecide(item, { id: "s1", role: "Super Admin" })).toEqual({ ok: true, as: "super_admin" });
    expect(canDecide(item, member("x9")).ok).toBe(false);
    expect(canDecide({ origin: "person", requesterId: "u1" }, member("u1"))).toEqual({ ok: true, as: "requester" });
  });

  it("tells the owner and backup, or the old fallback when there is no owner", () => {
    expect(waitingRecipients(OWNER, ["creator@atlas.edu"])).toEqual(["owner@atlas.edu", "backup@atlas.edu"]);
    expect(waitingRecipients(NO_OWNER, ["Creator@atlas.edu"])).toEqual(["creator@atlas.edu"]);
  });

  it("agent e-mail: owner + backup, else the Tech mailbox only — never a Super Admin by role", () => {
    expect(agentEmailRecipients(OWNER)).toEqual(["owner@atlas.edu", "backup@atlas.edu"]);
    expect(agentEmailRecipients(NO_OWNER)).toEqual(["tech@atlasuniversity.edu.in"]);
    expect(agentEmailRecipients({ owner: OWNER.owner, backup: null })).toEqual(["owner@atlas.edu"]);
  });

  it("reads a stored value safely", () => {
    expect(parseSetting(JSON.stringify(OWNER))).toEqual(OWNER);
    expect(parseSetting("nope")).toEqual(NO_OWNER);
    expect(parseSetting({ backup: OWNER.backup })).toEqual(NO_OWNER); // a backup without an owner is ignored
  });
});

describe("TARA's owner: saving", () => {
  const USERS: Record<string, { id: string; email: string; name: string; role: string; active?: boolean }> = {
    o1: { id: "o1", email: "owner@atlas.edu", name: "Olivia", role: "Manager" },
    b1: { id: "b1", email: "backup@atlas.edu", name: "Bharat", role: "Member" },
    g1: { id: "g1", email: "gone@atlas.edu", name: "Gone", role: "Member", active: false },
    p1: { id: "p1", email: "agency@partner.com", name: "Agency", role: "Member" },
  };
  const queries: { sql: string; args: unknown[] }[] = [];
  const recorded: unknown[] = [];

  beforeEach(() => {
    queries.length = 0;
    recorded.length = 0;
    vi.resetModules();
    vi.stubEnv("GOOGLE_ALLOWED_DOMAIN", "atlas.edu");
    vi.doMock("@/lib/db/users", () => ({ findById: async (id: string) => USERS[id] ?? null }));
    vi.doMock("@/lib/db/mysql", () => ({
      ensureSchema: async () => undefined,
      getPool: () => ({ query: async (sql: string, args: unknown[]) => (queries.push({ sql, args }), [[]]) }),
    }));
    vi.doMock("@/lib/intos/activity", () => ({ record: (a: unknown) => recorded.push(a) }));
    vi.doMock("@/lib/notifications/store", () => ({ notify: async () => undefined }));
    vi.doMock("@/lib/email/sendgrid", () => ({ sendMail: async () => ({ sent: false }) }));
  });

  const me = { id: "s1", email: "super@atlas.edu", role: "Super Admin" as const };

  it("saves a valid owner + backup and logs the change", async () => {
    const { saveAgentOwner, getAgentOwner } = await import("./owner-store");
    const out = await saveAgentOwner({ ownerId: "o1", backupId: "b1" }, me);
    expect(out).toMatchObject({ ok: true, setting: { owner: { email: "owner@atlas.edu" }, backup: { email: "backup@atlas.edu" } } });
    expect(queries.some((q) => /INSERT INTO agent_settings_techtrack/.test(q.sql))).toBe(true);
    expect(recorded).toHaveLength(1);
    expect((await getAgentOwner()).owner?.userId).toBe("o1");
  });

  it("refuses an inactive or outside user, naming the problem, and writes nothing", async () => {
    const { saveAgentOwner } = await import("./owner-store");
    const inactive = await saveAgentOwner({ ownerId: "g1" }, me);
    expect(inactive).toMatchObject({ ok: false });
    if (!inactive.ok) expect(inactive.error).toMatch(/deactivated/);
    const outside = await saveAgentOwner({ ownerId: "o1", backupId: "p1" }, me);
    if (!outside.ok) expect(outside.error).toMatch(/institutional/);
    expect(outside.ok).toBe(false);
    expect((await saveAgentOwner({ ownerId: "o1", backupId: "o1" }, me)).ok).toBe(false);
    expect(queries.some((q) => /INSERT/.test(q.sql))).toBe(false);
    expect(recorded).toHaveLength(0);
  });

  it("clearing the owner saves 'no owner'", async () => {
    const { saveAgentOwner } = await import("./owner-store");
    expect(await saveAgentOwner({ ownerId: "" }, me)).toEqual({ ok: true, setting: NO_OWNER });
  });
});
