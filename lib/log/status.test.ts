import { describe, expect, it } from "vitest";
import { parseStatusLog, stampStatus } from "./status";
import { workItemHours } from "@/lib/kpi/derive";
import type { LogRecord, StatusFlow } from "@/lib/types";

const flow: StatusFlow = {
  field: "status",
  initial: "To do",
  historyKey: "statusLog",
  startKey: "startedAt",
  startOn: ["In progress"],
  doneKey: "doneAt",
  doneOn: ["Done"],
  completedDateKey: "completedDate",
};

const rec = (fields: Record<string, string | null>): LogRecord => ({ id: "r1", source: "manual", ...fields });

describe("stampStatus", () => {
  it("stamps a new entry's first status", () => {
    const out = stampStatus(flow, undefined, { status: "To do" }, new Date(2026, 11, 11, 9, 5), "Faizan");
    expect(parseStatusLog(out.statusLog)).toEqual([{ status: "To do", at: "2026-12-11T09:05", by: "Faizan" }]);
    expect(out.startedAt).toBeUndefined();
  });

  it("fills Started at when work starts and Resolved at + completed date when done", () => {
    const started = stampStatus(flow, rec({ status: "To do", statusLog: null }), { status: "In progress", startedAt: null }, new Date(2026, 11, 11, 10, 0));
    expect(started.startedAt).toBe("2026-12-11T10:00");

    const prev = rec({ status: "In progress", statusLog: String(started.statusLog), startedAt: "2026-12-11T10:00" });
    const done = stampStatus(flow, prev, { status: "Done", doneAt: null, completedDate: null }, new Date(2026, 11, 12, 16, 30));
    expect(done.doneAt).toBe("2026-12-12T16:30");
    expect(done.completedDate).toBe("2026-12-12");
    expect(parseStatusLog(done.statusLog).map((h) => h.status)).toEqual(["In progress", "Done"]);
  });

  it("keeps times the user typed and does nothing when status is unchanged", () => {
    const out = stampStatus(flow, rec({ status: "In progress" }), { status: "Done", doneAt: "2026-12-10T12:00" }, new Date());
    expect(out.doneAt).toBeUndefined();
    expect(stampStatus(flow, rec({ status: "Done" }), { status: "Done" }, new Date())).toEqual({});
  });

  it("ignores bad history data", () => {
    expect(parseStatusLog("not json")).toEqual([]);
    expect(parseStatusLog(null)).toEqual([]);
  });
});

describe("workItemHours", () => {
  it("measures Started at → Resolved at", () => {
    expect(workItemHours(rec({ startedAt: "2026-12-11T10:00", doneAt: "2026-12-11T13:30" }))).toBe(3.5);
    expect(workItemHours(rec({ startedAt: "2026-12-11T10:00", doneAt: null }))).toBeNull();
  });
});

describe("resolved / completed are one date", () => {
  it("sets the completed date from the resolved time, and the form doesn't show them", async () => {
    const { stampStatus } = await import("./status");
    const { internalConfig } = await import("@/lib/config/internal");
    const log = internalConfig.logs.find((l) => l.key === "workItems")!;
    const out = stampStatus(log.statusFlow!, undefined, { status: "Done", doneAt: "2026-12-10T18:30" }, new Date("2026-12-14T10:00:00"));
    expect(out.completedDate).toBe("2026-12-10");
    const auto = log.fields.filter((f) => f.auto).map((f) => f.key);
    expect(auto).toEqual(["startedAt", "doneAt", "createdTime", "completedDate"]);
  });
});
