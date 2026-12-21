import { beforeEach, describe, expect, it, vi } from "vitest";
import { internalConfig } from "@/lib/config";
import type { LogRecord } from "@/lib/types";
import { db } from "@/tests/helpers/proposals-db";
import { assignOwnerFixes, platformOwners } from "./watcher-fixes";

// Goal missions (IntelligenceOS AGENT_API_SPEC §2d): the hourly watcher turns "open entries with
// nobody assigned" into one PROPOSAL per entry (assign the platform owner) — never a direct write.

vi.mock("@/lib/db/mysql", async () => {
  const { query } = await import("@/tests/helpers/proposals-db");
  return { ensureSchema: async () => undefined, getPool: () => ({ query: async (sql: string, args?: unknown[]) => query(sql, args) }) };
});
vi.mock("@/lib/db/users", () => ({
  findById: async (id: string) => (id === "o1" ? { id: "o1", email: "owner@x.edu", name: "Olivia Owner", role: "Admin" } : null),
  findByEmail: async (e: string) => (e === "owner@x.edu" ? { id: "o1", email: "owner@x.edu", name: "Olivia Owner", role: "Admin" } : null),
  listAll: async () => [],
}));
vi.mock("@/lib/agent/owner-store", () => ({
  getAgentOwner: async () => ({ owner: { userId: "o1", email: "owner@x.edu", name: "Olivia Owner" }, backup: null }),
  notifyOwnerWaiting: () => undefined,
}));
const emitted: { event: string; data: { action?: Record<string, unknown> } }[] = [];
vi.mock("@/lib/intos/events", () => ({ EVENTS: [], emit: async (event: string, data: never) => (emitted.push({ event, data }), true) }));
vi.mock("@/lib/intos/activity", () => ({ record: () => undefined }));
vi.mock("@/lib/db/team-types", () => ({ resolveConfig: async () => internalConfig, allConfigs: async () => [internalConfig], defaultTypeId: async () => "internal" }));
vi.mock("@/lib/db/workspace", () => ({ getRecord: async (_w: string, id: string) => ({ logKey: "workItems", record: state.records.workItems.find((r) => r.id === id) }), loadWorkspace: async () => state }));
vi.mock("@/lib/portalsync/sync", () => ({ shouldPushPortal: async () => false }));

const roster = [{ name: "Faizan Shaikh" }, { name: "Rizwan Hashmi" }];
const state: { records: Record<string, LogRecord[]>; roster: { name: string }[] } = {
  roster,
  records: {
    workItems: [
      { id: "w1", source: "manual", workItem: "CRM: export fails", platform: "CRM", status: "To do", assignedTo: "" },
      { id: "w2", source: "manual", workItem: "Two systems", platform: "CRM; WATI", status: "To do", assignedTo: "" },
      { id: "w3", source: "manual", workItem: "Already owned", platform: "CRM", status: "To do", assignedTo: "Rizwan Hashmi" },
      { id: "w4", source: "manual", workItem: "Finished", platform: "CRM", status: "Done", assignedTo: "" },
      { id: "w5", source: "manual", workItem: "No owner known", platform: "Canva", status: "In progress", assignedTo: "" },
    ],
    platformHealth: [
      { id: "h1", source: "manual", month: "2026-10-01", platform: "CRM", owner: "Rizwan Hashmi" },
      { id: "h2", source: "manual", month: "2026-12-01", platform: "CRM", owner: "Faizan Shaikh" },
      { id: "h3", source: "manual", month: "2026-12-01", platform: "Canva", owner: "Somebody Who Left" },
    ],
  },
};
const runner = { id: "o1", email: "owner@x.edu", name: "Olivia Owner", role: "Admin" as const };
const mission = { id: "mw", name: "TARA hourly watcher" };
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  db.rows.length = 0;
  emitted.length = 0;
  process.env.APP_URL = "https://techtrack.test";
});

describe("the watcher's fix: assign the platform owner", () => {
  it("finds the latest owner still on the roster, and only open, unassigned, single-platform entries", () => {
    expect(platformOwners(state.records.platformHealth, roster).get("crm")).toEqual({ owner: "Faizan Shaikh", month: "2026-12" });
    expect(platformOwners(state.records.platformHealth, roster).has("canva")).toBe(false);
    const fixes = assignOwnerFixes(internalConfig, state);
    expect(fixes).toHaveLength(1);
    expect(fixes[0].action).toEqual({ kind: "update", workspace: internalConfig.id, logKey: "workItems", id: "w1", values: { assignedTo: "Faizan Shaikh" } });
    expect(fixes[0].dedupeKey).toMatch(/^watcher_assign_platform_owner:internal:workItems:w1:/);
    expect(fixes[0].meta.evidence).toMatch(/3 open Work Item Log entries have nobody assigned; this one is on CRM, whose platform owner is Faizan Shaikh \(Platform Health Log, 2026-12\)/);
    expect(assignOwnerFixes(internalConfig, state, 0)).toEqual([]);
  });
});

describe("mission → proposal", () => {
  it("proposes each fix (agent-originated, honest labels, before → after) and never writes", async () => {
    const execute = vi.fn();
    vi.doMock("./execute", () => ({ executeAction: execute }));
    const { proposeWatcherFixes } = await import("./missions");
    const waiting: string[] = [];
    const out = await proposeWatcherFixes({ runner, mission, recipients: ["owner@x.edu"], workspace: "internal", max: 10 }, { notifyOwner: (i) => void waiting.push(i.title) });
    expect(out.proposed).toHaveLength(1);
    expect(waiting).toHaveLength(1);
    expect(execute).not.toHaveBeenCalled();
    expect(db.rows[0]).toMatchObject({ status: "pending", source: "watcher", kind: "update_entry" });
    await settle();
    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe("action.proposed");
    expect(emitted[0].data.action).toMatchObject({
      status: "proposed",
      category: "assign",
      audience: "internal",
      count: 1,
      reversible: true,
      agentOriginated: true,
      origin: "watcher",
      requestedBy: { email: "owner@x.edu" },
      preview: { changes: [{ record: "CRM: export fails", field: "Assigned to", from: "", to: "Faizan Shaikh" }] },
    });
    expect(String(emitted[0].data.action?.evidence)).toMatch(/nobody assigned/);
    vi.doUnmock("./execute");
  });

  it("no duplicate while one is pending; no repeat for 14 days after a person rejected it", async () => {
    const { proposeWatcherFixes } = await import("./missions");
    const run = () => proposeWatcherFixes({ runner, mission, recipients: [], workspace: "internal", max: 10 }, { notifyOwner: () => undefined });
    expect((await run()).proposed).toHaveLength(1);
    expect((await run()).proposed).toHaveLength(0);
    expect(db.rows).toHaveLength(1);
    // the owner rejects it, with a reason
    const { decideProposal } = await import("./proposals");
    const r = await decideProposal(new Request("https://techtrack.test/x"), runner as never, String(db.rows[0].id), "cancel", { note: "CRM work goes to the vendor" });
    expect(r).toMatchObject({ ok: true, status: "cancelled" });
    const after = await run();
    expect(after.proposed).toHaveLength(0);
    expect(after.skipped).toEqual([{ title: "Update work item: CRM: export fails", note: "rejected by a person lately: CRM work goes to the vendor" }]);
    expect(db.rows).toHaveLength(1);
    // the agent sees the note before it proposes again
    const { recentRejections } = await import("./proposals");
    expect((await recentRejections())[0].note).toBe("CRM work goes to the vendor");
  });
});
