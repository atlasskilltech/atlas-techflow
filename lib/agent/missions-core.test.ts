import { describe, expect, it } from "vitest";
import { alertKey, missionHealth, nextRunAt, scheduleLabel, watcherDecision, DAILY_KEY } from "./missions-core";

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
    expect(watcherDecision(["4 portal tickets are still open."], null)).toEqual({ alert: false, alerts: [], key: null });
    expect(alertKey(["a"])).not.toBe(alertKey(["b"]));
  });
  it("mission health", () => {
    expect(missionHealth([{ key: DAILY_KEY, enabled: true, lastRunAt: "t", lastOk: true }, { key: "x", enabled: false, lastRunAt: null, lastOk: null }])).toEqual({
      lastDailyRunAt: "t",
      lastDailyOk: true,
      missionsEnabled: 1,
    });
  });
});
