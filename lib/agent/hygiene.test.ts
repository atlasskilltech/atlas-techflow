import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { agentProposalTtlMs, expireCards, isLive, PERSON_CARD_TTL_MS, waitingSummary } from "./hygiene";
import { logOnce } from "@/lib/intos/activity";

const NOW = Date.parse("2026-12-18T12:00:00Z");

describe("TARA hygiene: expiry", () => {
  it("agent proposals live 7 days by default, configurable", () => {
    expect(agentProposalTtlMs({})).toBe(168 * 3600_000);
    expect(agentProposalTtlMs({ AGENT_PROPOSAL_TTL_HOURS: "24" })).toBe(24 * 3600_000);
    expect(agentProposalTtlMs({ AGENT_PROPOSAL_TTL_HOURS: "junk" })).toBe(168 * 3600_000);
  });

  it("only pending, unexpired items are live", () => {
    expect(isLive({ status: "pending", expiresAt: new Date(NOW + 1) }, NOW)).toBe(true);
    expect(isLive({ status: "pending", expiresAt: new Date(NOW - 1) }, NOW)).toBe(false);
    expect(isLive({ status: "done", expiresAt: new Date(NOW + 1) }, NOW)).toBe(false);
  });

  it("an undecided chat card past its TTL becomes expired; a decided one is left alone", () => {
    const old = new Date(NOW - PERSON_CARD_TTL_MS - 1);
    const out = expireCards([{ state: undefined }, { state: "done" }, { state: "cancelled" }], old, NOW);
    expect(out.changed).toBe(1);
    expect(out.cards.map((c) => c.state)).toEqual(["expired", "done", "cancelled"]);
    expect(expireCards([{ state: undefined }], new Date(NOW - 60_000), NOW).changed).toBe(0);
  });

  it("counts LIVE items only, and reports the owner's share and the oldest", () => {
    const w = waitingSummary(
      [{ createdAt: new Date(NOW - 60_000) }, { createdAt: new Date(NOW - PERSON_CARD_TTL_MS - 5) }],
      [
        { status: "pending", expiresAt: new Date(NOW + 1000), createdAt: new Date(NOW - 3 * 3600_000) },
        { status: "pending", expiresAt: new Date(NOW - 1000), createdAt: new Date(NOW - 9 * 86400_000) },
        { status: "done", expiresAt: new Date(NOW + 1000), createdAt: new Date(NOW) },
      ],
      NOW,
    );
    expect(w).toEqual({ waitingConfirmations: 2, waitingForOwner: 1, oldestWaitingAt: new Date(NOW - 3 * 3600_000).toISOString() });
    expect(waitingSummary([], [], NOW)).toEqual({ waitingConfirmations: 0, waitingForOwner: 0, oldestWaitingAt: null });
  });
});

describe("TARA hygiene: activity", () => {
  it("a repeated identical system event is logged once", () => {
    const m = new Map<string, string>();
    expect(logOnce(m, "mission:w", "true|")).toBe(true);
    expect(logOnce(m, "mission:w", "true|")).toBe(false);
    expect(logOnce(m, "mission:w", "true|3:abc")).toBe(true);
    expect(logOnce(m, "mission:x", "true|")).toBe(true);
  });

  it("plain IntelligenceOS reads (brain, memory, activity, manifest, health) log no work", () => {
    for (const r of ["brain", "memory", "activity", "manifest", "health"]) {
      const src = readFileSync(path.join(process.cwd(), "app", "agent-api", r, "route.ts"), "utf8");
      expect(src, r).not.toMatch(/\brecord(Turn)?\(/);
    }
  });
});

describe("TARA hygiene: the sweep", () => {
  const updates: unknown[][] = [];
  let settings: Record<string, string> = {};
  const messages = [
    { id: 1, cards: JSON.stringify([{ token: "a", title: "x" }, { token: "b", title: "y", state: "done" }]), created_at: new Date(NOW - 3600_000) },
    { id: 2, cards: null, created_at: new Date(NOW - 3600_000) },
    { id: 3, cards: JSON.stringify([{ token: "c", title: "z", state: "cancelled" }]), created_at: new Date(NOW - 3600_000) },
  ];
  beforeEach(() => {
    updates.length = 0;
    settings = {};
    vi.resetModules();
    vi.doMock("@/lib/db/mysql", () => ({
      ensureSchema: async () => undefined,
      getPool: () => ({
        query: async (sql: string, args: unknown[]) => {
          if (/^SELECT value FROM agent_settings/.test(sql)) return [settings[String(args[0])] ? [{ value: settings[String(args[0])] }] : []];
          if (/^INSERT INTO agent_settings/.test(sql)) return ((settings[String(args[0])] = String(args[1])), [{}]);
          if (/^SELECT id, cards/.test(sql)) return [messages.filter((m) => m.id > Number(args[0]))];
          if (/^SELECT id FROM agent_proposals_techtrack WHERE status = 'pending'/.test(sql)) return [[{ id: "p1" }, { id: "p2" }]];
          if (/^UPDATE agent_proposals_techtrack SET status = 'expired'/.test(sql)) return [{ affectedRows: 2 }];
          if (/^UPDATE agent_messages_techtrack/.test(sql)) return (updates.push(args), [{}]);
          return [[]];
        },
      }),
    }));
    vi.doMock("@/lib/intos/activity", () => ({ record: () => undefined }));
  });

  it("expires agent proposals and the backlog of undecided chat cards, never deleting, and remembers where it got to", async () => {
    const { runExpirySweep } = await import("./expiry");
    const out = await runExpirySweep(new Date(NOW));
    expect(out).toEqual({ proposals: 2, cards: 1 });
    expect(updates).toHaveLength(1);
    expect(JSON.parse(String(updates[0][0]))[0].state).toBe("expired");
    expect(settings.card_expiry_cursor).toBe("3");
    // a second run starts after the cursor: nothing more to do
    const again = await runExpirySweep(new Date(NOW));
    expect(again.cards).toBe(0);
  });
});
