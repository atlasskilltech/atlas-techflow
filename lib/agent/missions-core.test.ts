import { describe, expect, it } from "vitest";
import { isNothingNew, lastReport, QUIET_PREFIX } from "./missions-core";
import { isAgentPagePath, isAgentSection } from "./page/sections";
import { alertKey, missionHealth, parseAlertStamp, nextRunAt, scheduleLabel, watcherDecision, DAILY_KEY } from "./missions-core";

describe("TARA missions: schedules", () => {
  it("daily runs at the IST minute, strictly after now", () => {
    // 2026-12-18 00:00 UTC = 05:30 IST → next 07:00 IST is 01:30 UTC the same day
    expect(nextRunAt("daily", 420, new Date("2026-12-18T00:00:00Z")).toISOString()).toBe("2026-12-18T01:30:00.000Z");
    // exactly at 07:00 IST → tomorrow
    expect(nextRunAt("daily", 420, new Date("2026-12-18T01:30:00Z")).toISOString()).toBe("2026-12-19T01:30:00.000Z");
  });
  it("hourly runs at the minute past the hour", () => {
    expect(nextRunAt("hourly", 5, new Date("2026-12-18T10:04:00Z")).toISOString()).toBe("2026-12-18T10:05:00.000Z");
    expect(nextRunAt("hourly", 5, new Date("2026-12-18T10:05:00Z")).toISOString()).toBe("2026-12-18T11:05:00.000Z");
  });
  it("labels", () => {
    expect(scheduleLabel("daily", 420)).toBe("Every day at 07:00 IST");
    expect(scheduleLabel("hourly", 5)).toBe("Every hour at :05");
  });
});

describe("TARA missions: the watcher alerts only on a new set of problems", () => {
  const obs = ["IT: 3 open Work Item Log entries are past the committed date.", "4 portal tickets are still open across the connected portals."];
  it("alerts on attention-worthy observations, not on plain state", () => {
    const d = watcherDecision(obs, null);
    expect(d.alert).toBe(true);
    expect(d.alerts).toHaveLength(1);
    // same problems with a different count: not sent again
    expect(watcherDecision(["IT: 5 open Work Item Log entries are past the committed date."], d.key).alert).toBe(false);
    expect(watcherDecision(["4 portal tickets are still open."], null)).toEqual({ alert: false, alerts: [], key: null, stamp: null });
    expect(alertKey(["a"])).not.toBe(alertKey(["b"]));
  });
  it("does not re-send the same alert within 24 h, even after a quiet hour; re-sends after 24 h", () => {
    const t0 = Date.UTC(2026, 11, 19, 8, 0);
    const first = watcherDecision(obs, null, t0);
    expect(first.stamp).toBe(`${first.key}@${t0}`);
    // an hour later, same problems: quiet, and the stamp is left as it is
    const again = watcherDecision(obs, first.stamp, t0 + 3600_000);
    expect(again).toMatchObject({ alert: false, stamp: null });
    // 25 h later: sent again as a reminder
    expect(watcherDecision(obs, first.stamp, t0 + 25 * 3600_000).alert).toBe(true);
    // a different problem: sent at once
    expect(watcherDecision(["IT: 2 entries have nobody assigned."], first.stamp, t0 + 60_000).alert).toBe(true);
    expect(parseAlertStamp("4:abc")).toEqual({ key: "4:abc", sentAt: null });
  });
  it("mission health", () => {
    expect(missionHealth([{ key: DAILY_KEY, enabled: true, lastRunAt: "t", lastOk: true }, { key: "x", enabled: false, lastRunAt: null, lastOk: null }])).toEqual({
      lastDailyRunAt: "t",
      lastDailyOk: true,
      missionsEnabled: 1,
    });
  });
});

describe("agent page schedules", () => {
  it("reads the page's schedules TARA can run, and refuses the rest", async () => {
    const { parseSchedule, scheduleCode } = await import("./missions-core");
    expect(parseSchedule("hourly")).toEqual({ schedule: "hourly", atMinute: 5 });
    expect(parseSchedule("daily 07:00")).toEqual({ schedule: "daily", atMinute: 420 });
    expect(parseSchedule("weekdays 09:30")).toEqual({ schedule: "weekdays", atMinute: 570 });
    expect(parseSchedule("weekly mon 09:00")).toBeNull();
    expect(parseSchedule("daily 25:00")).toBeNull();
    expect(scheduleCode("weekdays", 540)).toBe("weekdays 09:00");
  });

  it("weekdays = Monday to Friday in India time", async () => {
    const { nextRunAt, scheduleLabel } = await import("./missions-core");
    // Fri 18 Dec 2026, 10:00 IST → the next 09:00 IST weekday is Mon 21 Dec
    expect(nextRunAt("weekdays", 540, new Date("2026-12-18T04:30:00Z")).toISOString()).toBe("2026-12-21T03:30:00.000Z");
    expect(nextRunAt("weekdays", 540, new Date("2026-12-21T03:00:00Z")).toISOString()).toBe("2026-12-21T03:30:00.000Z");
    expect(scheduleLabel("weekdays", 540)).toBe("Weekdays (Mon–Fri) at 09:00 IST");
  });
});

describe("only act when something new is found (agent page 1.6)", () => {
  it("reads the agent's NOTHING_NEW answer", () => {
    expect(isNothingNew("NOTHING_NEW")).toBe(true);
    expect(isNothingNew("  nothing new\n")).toBe(true);
    expect(isNothingNew("**NOTHING_NEW**")).toBe(true);
    expect(isNothingNew("3 new P1 issues: …")).toBe(false);
    expect(isNothingNew("")).toBe(false);
  });
  it("a quiet run keeps the previous report for the next run", () => {
    expect(lastReport("Report A")).toBe("Report A");
    expect(lastReport(`${QUIET_PREFIX}\n---\nReport A`)).toBe("Report A");
    expect(lastReport(QUIET_PREFIX)).toBe("");
    expect(lastReport(null)).toBe("");
  });
  it("section addresses: only the kit's slugs", () => {
    ["waiting", "inbox", "missions", "workflows", "automations", "activity", "history", "memory", "noticed", "capabilities"].forEach((s) => expect(isAgentSection(s)).toBe(true));
    expect(isAgentSection("ui")).toBe(false);
    expect(isAgentPagePath("/internal/agent")).toBe(true);
    expect(isAgentPagePath("/internal/agent/workflows")).toBe(true);
    expect(isAgentPagePath("/internal/agent/ui/boot")).toBe(false);
    expect(isAgentPagePath("/internal/agent/nope")).toBe(false);
  });
});
