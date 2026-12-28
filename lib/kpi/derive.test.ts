import { describe, expect, it } from "vitest";
import {
  bugWithinSla,
  onboardingOnTime,
  platformAllOk,
  releaseSuccess,
  ticketResolutionHours,
  ticketWithinSla,
  workItemOnTime,
} from "./derive";
import type { LogRecord } from "@/lib/types";

const SLA = { "P1 - Critical": 4, "P2 - High": 8, "P3 - Normal": 24, "P4 - Low": 72 };
const BUG_SLA = { "P1 - Critical": 4, "P2 - High": 24, "P3 - Medium": 72, "P4 - Low": 168 };
const now = new Date("2026-12-09T00:00:00");
const today = new Date("2026-12-09T00:00:00");

function rec(fields: Record<string, string | number | null>): LogRecord {
  return { id: "x", source: "manual", ...fields };
}

describe("ticket SLA + resolution", () => {
  it("resolution hours rounds to 1 dp", () => {
    expect(ticketResolutionHours(rec({ loggedAt: "2026-11-05T09:00", resolvedAt: "2026-11-05T11:30" }))).toBe(2.5);
    expect(ticketResolutionHours(rec({ loggedAt: "2026-11-05T09:00", resolvedAt: "" }))).toBeNull();
  });

  it("resolved within SLA = 1, late = 0", () => {
    expect(ticketWithinSla(rec({ loggedAt: "2026-11-05T09:00", resolvedAt: "2026-11-05T12:00", priority: "P3 - Normal" }), SLA, now)).toBe(1);
    expect(ticketWithinSla(rec({ loggedAt: "2026-11-05T09:00", resolvedAt: "2026-11-07T12:00", priority: "P3 - Normal" }), SLA, now)).toBe(0);
  });

  it("open ticket: breached = 0, still inside SLA = null", () => {
    expect(ticketWithinSla(rec({ loggedAt: "2026-12-01T09:00", resolvedAt: "", priority: "P3 - Normal" }), SLA, now)).toBe(0);
    expect(ticketWithinSla(rec({ loggedAt: "2026-12-08T22:00", resolvedAt: "", priority: "P3 - Normal" }), SLA, now)).toBeNull();
  });
});

describe("onboarding on time", () => {
  it("completed on or before required = 1", () => {
    expect(
      onboardingOnTime(
        rec({ requiredBy: "2026-11-10", accountOn: "2026-11-08", deviceOn: "2026-11-09", checklistComplete: "Yes" }),
        today,
      ),
    ).toBe(1);
  });
  it("incomplete and past required = 0; future required = null", () => {
    expect(onboardingOnTime(rec({ requiredBy: "2026-11-01", checklistComplete: "No" }), today)).toBe(0);
    expect(onboardingOnTime(rec({ requiredBy: "2027-01-01", checklistComplete: "No" }), today)).toBeNull();
  });
});

describe("work item / release / platform / bug flags", () => {
  it("work item on time", () => {
    expect(workItemOnTime(rec({ committedDate: "2026-11-10", completedDate: "2026-11-09" }), today)).toBe(1);
    expect(workItemOnTime(rec({ committedDate: "2026-11-10", completedDate: "2026-11-12" }), today)).toBe(0);
    expect(workItemOnTime(rec({ committedDate: "2026-11-01", completedDate: "" }), today)).toBe(0);
  });
  it("release success", () => {
    expect(releaseSuccess(rec({ releaseDate: "2026-11-01", outcome: "Successful", criticalDefect7d: "No" }))).toBe(1);
    expect(releaseSuccess(rec({ releaseDate: "2026-11-01", outcome: "Successful", criticalDefect7d: "Yes" }))).toBe(0);
    expect(releaseSuccess(rec({ releaseDate: "2026-11-01", outcome: "Rolled back", criticalDefect7d: "No" }))).toBe(0);
  });
  it("platform all checks", () => {
    expect(platformAllOk(rec({ month: "2026-11-01", backupsVerified: "Yes", patchesOnTime: "Yes", cloudCost: 100, budget: 120 }))).toBe(1);
    expect(platformAllOk(rec({ month: "2026-11-01", backupsVerified: "Yes", patchesOnTime: "Yes", cloudCost: 200, budget: 120 }))).toBe(0);
    expect(platformAllOk(rec({ month: "2026-11-01", backupsVerified: "No", patchesOnTime: "Yes", cloudCost: 100, budget: 120 }))).toBe(0);
    // a check not answered yet is no data; a failed one fails at once
    expect(platformAllOk(rec({ month: "2026-11-01", patchesOnTime: "Yes", cloudCost: 100 }))).toBeNull();
    expect(platformAllOk(rec({ month: "2026-11-01", patchesOnTime: "No" }))).toBe(0);
  });
  it("bug within SLA by severity", () => {
    expect(bugWithinSla(rec({ reportedAt: "2026-11-01T10:00", resolvedAt: "2026-11-01T12:00", severity: "P1 - Critical" }), BUG_SLA, now)).toBe(1);
    expect(bugWithinSla(rec({ reportedAt: "2026-11-01T10:00", resolvedAt: "2026-11-01T16:00", severity: "P1 - Critical" }), BUG_SLA, now)).toBe(0);
  });
});
