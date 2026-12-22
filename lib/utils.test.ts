import { describe, expect, it } from "vitest";
import { fmtDate, fmtDateTime, fmtKnownTime, istClock, istDay, istStamp, toDateInput, toDateTimeInput } from "@/lib/utils";
import { stampStatus } from "@/lib/log/status";
import type { StatusFlow } from "@/lib/types";

// The deploy of 22 Dec 18:33 UTC happened on 23 Dec in India. Run with TZ=UTC / TZ=America/New_York too.
const DEPLOY = "2026-12-22T18:33:24.000Z";

describe("dates and times are IST", () => {
  it("reads a moment in IST, whatever the machine's zone", () => {
    expect(fmtDate(DEPLOY)).toBe("23 Dec 2026");
    expect(fmtDateTime(DEPLOY)).toBe("23 Dec 2026, 00:03");
    expect(fmtDateTime("2026-12-22T13:33:24-05:00")).toBe("23 Dec 2026, 00:03");
    expect(fmtDateTime(Date.parse(DEPLOY))).toBe("23 Dec 2026, 00:03");
    expect(istDay(DEPLOY)).toBe("2026-12-23");
    expect(istStamp(DEPLOY)).toBe("2026-12-23 00:03");
    expect(toDateInput(DEPLOY)).toBe("2026-12-23");
  });
  it("keeps stored wall-clock values and calendar dates as they are", () => {
    expect(fmtDate("2026-12-23")).toBe("23 Dec 2026");
    expect(fmtDateTime("2026-12-23T00:03")).toBe("23 Dec 2026, 00:03");
    expect(toDateTimeInput("2026-12-23T00:03")).toBe("2026-12-23T00:03");
    expect(fmtDate(new Date(2026, 11, 1))).toBe("01 Dec 2026");
    expect(fmtDate("")).toBe("");
    expect(fmtDateTime("nonsense")).toBe("");
  });
  it("shows no time when only the day is known", () => {
    expect(fmtKnownTime("2026-12-22T18:30:00.000Z")).toBe("");
    expect(fmtKnownTime(DEPLOY)).toBe("00:03");
    expect(fmtKnownTime(null)).toBe("");
  });
  it("stamps a status change with the IST clock", () => {
    const flow = { field: "status", historyKey: "h", startOn: [], startKey: "s", doneOn: ["Done"], doneKey: "doneAt", completedDateKey: "completedDate" } as unknown as StatusFlow;
    const out = stampStatus(flow, undefined, { status: "Done" }, istClock(new Date(DEPLOY)));
    expect(out).toMatchObject({ doneAt: "2026-12-23T00:03", completedDate: "2026-12-23" });
  });
});
