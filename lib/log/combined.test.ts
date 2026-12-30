import { describe, expect, it } from "vitest";
import type { LogRecord } from "@/lib/types";
import { combinedTickets, countCombined, filterCombined } from "./combined";

const work = [
  { id: "w1", source: "manual", workItem: "Scholarship form", status: "Done", dateCreated: "2026-12-28", createdTime: "2026-12-28T16:10", doneAt: "2026-12-30T10:26", assignedTo: "Meraj Syed; Aamir Khan", platform: "University website", workType: "Feature" },
  { id: "sync:dashboard:1", source: "sync", workItem: "STK1 — IT Services", status: "In progress", dateCreated: "2026-12-20", assignedTo: "Aamir Khan", syncRef: "STK1" },
] as unknown as LogRecord[];
const bugs = [
  { id: "b1", reportedAt: "2026-12-29T11:40", resolvedAt: "2026-12-29T12:00", assignedTo: "Faizan Shaikh", severity: "P2 - High", remarks: "Form broken\nmore", platform: "Alpha website" },
  { id: "sync:dashboard:2", reportedAt: "2026-11-02T09:00", assignedTo: "Aamir Khan", remarks: "" },
] as unknown as LogRecord[];

describe("All tickets (Work Item Log + Bug & Incident Log)", () => {
  const rows = combinedTickets(work, bugs);

  it("lists both logs, newest first, with one count", () => {
    expect(rows.map((r) => r.key)).toEqual(["bugs:b1", "workItems:w1", "workItems:sync:dashboard:1", "bugs:sync:dashboard:2"]);
    expect(countCombined(rows)).toEqual({ total: 4, work: 2, bugs: 2, open: 2, done: 2 });
  });

  it("maps each log's fields", () => {
    expect(rows[0]).toMatchObject({ type: "bug", title: "Form broken", done: true, status: "Done", kind: ["P2 - High"], source: "manual" });
    expect(rows[1]).toMatchObject({ type: "work", raisedAt: "2026-12-28T16:10", doneAt: "2026-12-30T10:26", assignedTo: ["Meraj Syed", "Aamir Khan"] });
    expect(rows[3]).toMatchObject({ title: "Bug / incident", done: false, source: "sync" });
  });

  it("filters by type, status, person, date and text", () => {
    expect(filterCombined(rows, { assignee: "Aamir Khan" })).toHaveLength(3);
    expect(filterCombined(rows, { assignee: "Aamir Khan", type: "bug" })).toHaveLength(1);
    expect(filterCombined(rows, { status: "open" })).toHaveLength(2);
    expect(filterCombined(rows, { from: "2026-12-01", to: "2026-12-28" }).map((r) => r.id)).toEqual(["w1", "sync:dashboard:1"]);
    expect(filterCombined(rows, { q: "stk1" }).map((r) => r.id)).toEqual(["sync:dashboard:1"]);
  });
});
