import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { itConfig } from "@/lib/config/it";
import { internalConfig } from "@/lib/config/internal";
import { buildSeedState } from "@/lib/seed/seed";
import { scoreAllMembers, teamScore } from "@/lib/kpi/engine";
import { toDate } from "@/lib/utils";
import type { LogRecord } from "@/lib/types";

function loadSeed(ws: string) {
  const p = fileURLToPath(new URL(`../public/seed/${ws}.json`, import.meta.url));
  return JSON.parse(readFileSync(p, "utf8"));
}

const NOV = { start: new Date("2026-11-01"), end: new Date("2026-11-30") };
const NOW = new Date("2026-12-09T12:00:00");

function inNov(value: unknown): boolean {
  const d = toDate(value);
  if (!d) return false;
  return d >= NOV.start && d < new Date("2026-12-01");
}

describe("IT seed pipeline", () => {
  const state = buildSeedState(itConfig, loadSeed("it"));

  it("has the expected example volumes", () => {
    expect(state.roster.length).toBe(3);
    expect(state.records.tickets.length).toBeGreaterThan(2000);
  });

  it("whole-team 'tickets resolved' matches an independent count", () => {
    const kpi = itConfig.kpis.find((k) => k.id === "it_tickets_resolved")!;
    const engineValue = kpi.actual({
      records: state.records,
      member: null,
      start: NOV.start,
      end: NOV.end,
      today: new Date("2026-12-09"),
      now: NOW,
      slaHours: state.config.slaHours,
    });
    const independent = (state.records.tickets as LogRecord[]).filter((t) => inNov(t.resolvedAt)).length;
    expect(engineValue).toBe(independent);
    expect(independent).toBeGreaterThan(0);
  });

  it("produces a team score and per-member matrix for November", () => {
    const team = teamScore(itConfig, state, NOV, NOW);
    expect(team.score).not.toBeNull();
    expect(team.score!).toBeGreaterThan(0);
    const members = scoreAllMembers(itConfig, state, NOV, NOW);
    expect(members.length).toBe(3);
    for (const m of members) expect(m.score).not.toBeNull();
  });
});

describe("Internal seed pipeline", () => {
  const state = buildSeedState(internalConfig, loadSeed("internal"));

  it("has 10 placeholder members and example rows", () => {
    expect(state.roster.length).toBe(10);
    expect(state.records.workItems.length).toBeGreaterThan(200);
  });

  it("whole-team 'story points delivered' matches an independent sum", () => {
    const kpi = internalConfig.kpis.find((k) => k.id === "in_story_points")!;
    const engineValue = kpi.actual({
      records: state.records,
      member: null,
      start: NOV.start,
      end: NOV.end,
      today: new Date("2026-12-09"),
      now: NOW,
      slaHours: state.config.slaHours,
    });
    const independent = (state.records.workItems as LogRecord[])
      .filter((w) => inNov(w.completedDate))
      .reduce((s, w) => s + (typeof w.storyPoints === "number" ? w.storyPoints : 0), 0);
    expect(engineValue).toBe(independent);
    expect(independent).toBeGreaterThan(0);
  });

  it("marks about a third of work items as Claude-managed", () => {
    const claude = state.records.workItems.filter((w) => w.source === "claude").length;
    expect(claude).toBeGreaterThan(0);
    expect(claude).toBeLessThan(state.records.workItems.length);
  });
});
