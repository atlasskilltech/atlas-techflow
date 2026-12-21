import { describe, expect, it, vi } from "vitest";
import { BULK_LIMIT, DEFAULT_AUTONOMY, defaultAutoRun, describeChange, isHighRisk, kindOf, parseAutonomy, routeFor } from "./autonomy";
import { signAction } from "./action-token";
import type { AgentCard } from "./types";

describe("TARA autonomy: what runs by itself", () => {
  it("defaults to every kind except the high-risk set (deletes)", () => {
    expect(defaultAutoRun()).toEqual(["add_entry", "update_entry"]);
    expect(isHighRisk("delete_entry")).toBe(true);
    expect(isHighRisk("update_entry")).toBe(false);
    expect(isHighRisk("update_entry", { recordCount: BULK_LIMIT + 1 })).toBe(true);
  });

  it("routes a kind to auto-run or to the owner", () => {
    expect(routeFor("add_entry", DEFAULT_AUTONOMY)).toBe("auto");
    expect(routeFor("delete_entry", DEFAULT_AUTONOMY)).toBe("owner");
    // the owner ticked delete into auto-run
    expect(routeFor("delete_entry", { ...DEFAULT_AUTONOMY, autoRunKinds: ["delete_entry"] })).toBe("auto");
    // unticked kinds wait
    expect(routeFor("add_entry", { ...DEFAULT_AUTONOMY, autoRunKinds: [] })).toBe("owner");
    // a bulk change always waits
    expect(routeFor("update_entry", DEFAULT_AUTONOMY, { recordCount: 26 })).toBe("owner");
  });

  it("maps an action to its kind", () => {
    expect(kindOf({ kind: "add" })).toBe("add_entry");
    expect(kindOf({ kind: "update" })).toBe("update_entry");
    expect(kindOf({ kind: "delete" })).toBe("delete_entry");
  });

  it("reads a stored setting safely and describes a change", () => {
    expect(parseAutonomy(null)).toEqual(DEFAULT_AUTONOMY);
    expect(parseAutonomy("junk")).toEqual(DEFAULT_AUTONOMY);
    expect(parseAutonomy({ autoRunKinds: ["delete_entry", "bogus"], maxProposalsPerRun: 99 })).toEqual({ autoRunKinds: ["delete_entry"], maxProposalsPerRun: 25 });
    expect(parseAutonomy({ autoRunKinds: [], maxProposalsPerRun: 0 })).toEqual({ autoRunKinds: [], maxProposalsPerRun: 0 });
    const ch = describeChange(DEFAULT_AUTONOMY, { autoRunKinds: ["add_entry", "update_entry", "delete_entry"], maxProposalsPerRun: 5 });
    expect(ch[0]).toMatch(/Delete an entry: runs by itself \(high-risk\)/);
    expect(ch[1]).toMatch(/10 → 5/);
  });
});

describe("TARA missions: each card is auto-run or sent to the owner", () => {
  const runner = { id: "o1", email: "owner@x.edu", name: "Olivia", role: "Manager" as const };
  const card = (kind: "add" | "update" | "delete", id = "w1"): AgentCard => ({
    token: signAction(runner.id, kind === "add" ? { kind, workspace: "internal", logKey: "workItems", values: {} } : kind === "update" ? { kind, workspace: "internal", logKey: "workItems", id, values: { status: "Done" } } : { kind, workspace: "internal", logKey: "workItems", id }),
    kind,
    title: `${kind} ${id}`,
    workspace: "internal",
    workspaceName: "Internal",
    logLabel: "Work Item Log",
    fields: [],
    origin: "agent",
  });

  it("saves the default kinds, sends a delete to the owner, records everything, and one failure never stops the rest", async () => {
    vi.resetModules();
    const recorded: { state: string; source?: string; mission?: string }[] = [];
    vi.doMock("@/lib/intos/activity", () => ({ record: (a: { state: string; source?: string; mission?: string }) => recorded.push(a) }));
    const { applyMissionCards } = await import("./missions");
    const inserted: { status: string; note?: string | null }[] = [];
    const waiting: string[] = [];
    let n = 0;
    const out = await applyMissionCards(
      [card("update", "w1"), card("update", "w2"), card("delete", "w3"), { ...card("add"), token: "forged.token" }],
      { runner, mission: { id: "m1", name: "TARA daily analysis" }, autonomy: DEFAULT_AUTONOMY, recipients: ["owner@x.edu"], workspace: "internal" },
      {
        execute: async () => {
          n++;
          if (n === 1) throw new Error("boom");
          return { ok: true, id: "w2", workspace: "internal", logKey: "workItems", logLabel: "Work Item Log" };
        },
        insert: async (p) => (inserted.push(p), `p${inserted.length}`),
        propose: async (p) => (inserted.push({ ...p, status: "pending" }), { id: `p${inserted.length}` }),
        block: async () => null,
        notifyOwner: (item) => void waiting.push(item.id),
      },
    );
    expect(out.map((o) => o.outcome)).toEqual(["failed", "saved", "waiting", "failed"]);
    expect(inserted.map((i) => i.status)).toEqual(["failed", "done", "pending"]);
    expect(waiting).toEqual(["p3"]);
    expect(recorded.filter((r) => r.source === "mission").every((r) => r.mission === "TARA daily analysis")).toBe(true);
    expect(recorded.some((r) => r.state === "failed")).toBe(true);
    vi.doUnmock("@/lib/intos/activity");
  });

  it("caps the cards handled per run at maxProposalsPerRun", async () => {
    vi.resetModules();
    const { applyMissionCards } = await import("./missions");
    const out = await applyMissionCards([card("update", "a"), card("update", "b"), card("update", "c")], {
      runner,
      mission: { id: "m", name: "M" },
      autonomy: { ...DEFAULT_AUTONOMY, maxProposalsPerRun: 2 },
      recipients: [],
      workspace: "internal",
    }, {
      execute: async () => ({ ok: true, id: "x", workspace: "internal", logKey: "workItems", logLabel: "Work Item Log" }),
      insert: async () => "p",
      block: async () => null,
      notifyOwner: () => undefined,
    });
    expect(out).toHaveLength(2);
  });
});
