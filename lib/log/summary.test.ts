import { describe, expect, it } from "vitest";
import { internalConfig } from "@/lib/config/internal";
import { itConfig } from "@/lib/config/it";
import type { LogRecord } from "@/lib/types";
import { emptyLogFilters } from "./filter";
import { breakup, fmtDuration, groupCounts, groupFieldOf, insights, rowFieldOf, sinceShort } from "./summary";

const log = internalConfig.logs.find((l) => l.key === "workItems")!;
const now = new Date("2026-12-16T10:00:00");
const env = { now, isRed: (r: LogRecord) => r.id === "w3", isMine: () => true };
const recs: LogRecord[] = [
  { id: "w1", source: "manual", dateCreated: "2026-12-15", workItem: "A", platform: "CRM", assignedTo: "Asha Rao", status: "Done", stakeholderRating: 5 },
  { id: "w2", source: "sync", dateCreated: "2026-12-01", workItem: "B", platform: "HRMS; CRM", assignedTo: "Ravi Kumar", status: "In progress" },
  { id: "w3", source: "manual", dateCreated: "2026-08-01", workItem: "C", platform: "CRM", assignedTo: "Asha Rao; Ravi Kumar", status: "To do", stakeholderRating: 3 },
];
const STATUSES = ["To do", "In progress", "On hold", "In review", "Done"];

describe("log summary", () => {
  it("splits by the status workflow, else a meaningful dropdown", () => {
    expect(groupFieldOf(log)?.key).toBe("status");
    expect(groupFieldOf(internalConfig.logs.find((l) => l.key === "releases")!)?.key).toBe("outcome");
    expect(groupFieldOf(internalConfig.logs.find((l) => l.key === "bugs")!)?.key).toBe("severity");
    expect(groupFieldOf(itConfig.logs.find((l) => l.key === "assets")!)?.key).toBe("status");
    expect(groupFieldOf(internalConfig.logs.find((l) => l.key === "platformHealth")!)).toBeNull();
    expect(rowFieldOf(log, "assignedTo", "status")?.key).toBe("assignedTo");
  });

  it("counts each status in list order, ignoring its own filter but keeping the others", () => {
    const f = { ...emptyLogFilters(log), fields: { status: ["Done"], platform: ["CRM"] } };
    const c = groupCounts(recs, log, "status", f, env, STATUSES);
    expect(c.map((x) => x.value)).toEqual(STATUSES);
    expect(Object.fromEntries(c.map((x) => [x.value, x.count]))).toMatchObject({ "To do": 1, "In progress": 1, Done: 1, "On hold": 0 });
  });

  it("breaks up people × status; two people count in each row, the total once", () => {
    const b = breakup(recs, log, "assignedTo", "status", STATUSES, { ...emptyLogFilters(log), fields: { assignedTo: ["Asha Rao"] }, redOnly: true }, env);
    expect(b.totals.total).toBe(3);
    expect(b.totals.red).toBe(1);
    const asha = b.rows.find((r) => r.value === "Asha Rao")!;
    expect(asha.total).toBe(2);
    expect(asha.cells).toMatchObject({ Done: 1, "To do": 1 });
    expect(b.rows.map((r) => r.value)).toEqual(["Asha Rao", "Ravi Kumar"]);
  });

  it("works out timing and quality for the rows listed", () => {
    const derived: Record<string, Record<string, unknown>> = { w1: { timeTaken: 2, onTime: 1 }, w2: { timeTaken: 4, onTime: 0 }, w3: { timeTaken: null, onTime: null } };
    const ins = insights(recs, log, (r) => derived[r.id], env.isRed, log.fields.find((x) => x.key === "platform")!);
    const by = Object.fromEntries(ins.map((i) => [i.key, i]));
    expect(by.timeTaken.value).toBe("3h");
    expect(by.timeTaken.sub).toContain("2 entries");
    expect(by.onTime.value).toBe("50%");
    expect(by.stakeholderRating.value).toBe("4 / 5");
    expect(by.red.value).toBe("33%");
    expect(by["top:platform"].value).toBe("CRM");
    expect(by["top:platform"].sub).toBe("3 entries (100%)");
  });

  it("formats durations", () => {
    expect(fmtDuration(0.25)).toBe("15m");
    expect(fmtDuration(2.25)).toBe("2h 15m");
    expect(fmtDuration(50)).toBe("2d 2h");
    expect(sinceShort("2026-12-16T08:00", now)).toBe("2h");
    expect(sinceShort("2026-12-10T10:00", now)).toBe("6d");
    expect(sinceShort(null, now)).toBeNull();
  });
});
