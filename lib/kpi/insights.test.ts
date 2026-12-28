import { describe, expect, it } from "vitest";
import { internalConfig } from "@/lib/config/internal";
import { emptyState } from "@/lib/seed/seed";
import type { LogRecord, WorkspaceState } from "@/lib/types";
import { periodFromState, scoreAllMembers } from "./engine";
import { briefPrompt, buildFacts, dataConfidence, nextStep, normalizeBrief } from "./insights";

const key = { start: "2026-12-01", end: "2026-12-31" };
const period = periodFromState(key.start, key.end);
const now = new Date("2026-12-28T10:00:00");

function state(): WorkspaceState {
  const s = emptyState(internalConfig);
  s.roster = [
    { id: "a", name: "Asha Rao", title: "", roleGroup: "Web Developer" },
    { id: "b", name: "Bilal Khan", title: "", roleGroup: "Web Developer" },
  ];
  s.records.workItems = Array.from({ length: 10 }, (_, i) => ({
    id: `w${i}`, source: "manual", platform: "CRM", workType: "Feature", assignedTo: "Asha Rao",
    dateCreated: "2026-12-01", committedDate: "2026-12-20", completedDate: "2026-12-10", reworked: "No",
  })) as LogRecord[];
  s.records.bugs = [{ id: "b1", source: "manual", severity: "P3 - Medium", assignedTo: "Asha Rao", reportedAt: "2026-12-02T10:00", resolvedAt: "2026-12-02T12:00" }] as LogRecord[];
  s.records.releases = Array.from({ length: 3 }, (_, i) => ({ id: `r${i}`, source: "manual", platform: "CRM", releasedBy: "Asha Rao", releaseDate: "2026-12-10", outcome: "Successful" })) as LogRecord[];
  return s;
}
const rowOf = (s: WorkspaceState, id: string) => scoreAllMembers(internalConfig, s, period, now).find((r) => r.member.id === id)!;

describe("the rule-based next step", () => {
  it("asks for a target review when bugs resolved is low but none are open", () => {
    const s = state();
    expect(nextStep(internalConfig, s, rowOf(s, "a"))).toMatchObject({ kind: "review-target", kpiId: "in_bugs_resolved" });
    s.records.bugs.push({ id: "b2", source: "manual", severity: "P4 - Low", assignedTo: "Asha Rao", reportedAt: "2026-12-27T10:00" } as LogRecord);
    const step = nextStep(internalConfig, s, rowOf(s, "a"));
    expect(step.kind).toBe("improve");
    expect(step.text).toMatch(/Meeting it adds \d+ points/);
  });
  it("does not judge a score that rests on little data", () => {
    const s = state();
    const row = rowOf(s, "b");
    expect(row.score).toBe(0);
    expect(dataConfidence(row.cells)!).toBeLessThan(0.5);
    expect(nextStep(internalConfig, s, row).kind).toBe("thin");
  });
});

describe("facts and prompt", () => {
  it("carry no names, and one member's request carries only their numbers", () => {
    const all = buildFacts(internalConfig, state(), period, key, now);
    const { system, user } = briefPrompt(all.facts);
    expect(system + user).not.toMatch(/Asha|Bilal/);
    expect(all.facts.members).toHaveLength(2);
    const one = buildFacts(internalConfig, state(), period, key, now, "b");
    expect(one.facts.team).toBeNull();
    expect([...one.people.values()]).toEqual([{ id: "b", name: "Bilal Khan" }]);
  });
});

describe("the AI's answer", () => {
  const built = buildFacts(internalConfig, state(), period, key, now);
  it("gets names back, and loses untraceable figures and mentions of others", () => {
    const b = normalizeBrief(
      {
        team: { headline: "M1 leads.", strengths: ["Delivery is up 37.5% on last year."], risks: ["M2 has little data."], actions: ["Review the target for M1."] },
        members: [
          { id: "M1", summary: "M1, delivery is on target.", nextStep: "Do better than M2.", actions: ["Close 48213 bugs.", "Review the bug target."] },
          { id: "M9", summary: "Nobody." },
        ],
      },
      built,
    );
    expect(b.team).toEqual({ headline: "Asha Rao leads.", strengths: [], risks: ["Bilal Khan has little data."], actions: ["Review the target for Asha Rao."] });
    expect(b.members).toEqual({ a: { summary: "you, delivery is on target.", nextStep: "", actions: ["Review the bug target."] } });
  });
  it("survives rubbish", () => {
    expect(normalizeBrief("x", built)).toEqual({ team: null, members: {} });
    expect(normalizeBrief({ team: [], members: [null, 3] }, built)).toEqual({ team: null, members: {} });
  });
});
