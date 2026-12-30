import { describe, expect, it } from "vitest";
import type { LogRecord, Member } from "@/lib/types";
import { activityStatus, techtrackActivity, techtrackBugActivity } from "./techtrack-activity";

const roster = [
  { id: "1", name: "Sushant Amin", title: "", roleGroup: "", email: "Sushant@atlas.edu" },
  { id: "2", name: "Asha Rao", title: "", roleGroup: "", email: null },
] as Member[];
const from = new Date("2026-12-01T00:00:00+05:30");
const to = new Date("2026-12-14T23:59:59+05:30");

describe("TechTrack tickets on Portal Activity", () => {
  it("gives a row to each assignee on the roster with an e-mail; skips synced entries and other dates", () => {
    const recs = [
      { id: "w1", source: "manual", workItem: "Fix login", status: "Done", assignedTo: "Sushant Amin; Asha Rao", dateCreated: "2026-12-14", doneAt: "2026-12-14T15:00", platform: "CRM", workType: "Bug fix", requestedBy: "Priya" },
      { id: "w2", source: "sync", workItem: "Portal ticket", assignedTo: "Sushant Amin", dateCreated: "2026-12-14" },
      { id: "w3", source: "manual", workItem: "Old", assignedTo: "Sushant Amin", dateCreated: "2026-10-01" },
    ] as LogRecord[];
    const rows = techtrackActivity(recs, roster, from, to, null, "/internal/logs/workItems");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "techtrack",
      kind: "ticket",
      title: "Fix login",
      status: "resolved",
      memberEmail: "sushant@atlas.edu",
      memberName: "Sushant Amin",
      category: "CRM",
      itemType: "Bug fix",
      requester: "Priya",
      url: "/internal/logs/workItems",
    });
    expect(techtrackActivity(recs, roster, from, to, "someone@else.edu")).toHaveLength(0);
  });

  it("maps statuses", () => {
    expect(activityStatus("To do")).toBe("open");
    expect(activityStatus("In progress")).toBe("in_progress");
    expect(activityStatus("Done")).toBe("resolved");
  });

  it("adds hand-entered Bug & Incident Log rows; skips synced bugs and other dates", () => {
    const recs = [
      { id: "b1", reportedAt: "2026-12-10T11:00", resolvedAt: "2026-12-10T12:00", assignedTo: "Sushant Amin", platform: "atlas university website", severity: "P2 - High", requestedBy: "Rashmi", remarks: "Form not submitting\nmore" },
      { id: "b2", reportedAt: "2026-12-11T09:00", assignedTo: "Sushant Amin" },
      { id: "sync:dashboard:9", source: "sync", reportedAt: "2026-12-10T11:00", assignedTo: "Sushant Amin" },
      { id: "b3", reportedAt: "2026-10-01T10:00", resolvedAt: "2026-10-02T10:00", assignedTo: "Sushant Amin" },
    ] as LogRecord[];
    const rows = techtrackBugActivity(recs, roster, from, to, null, "/internal/logs/bugs");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      source: "techtrack",
      kind: "ticket",
      itemKey: "techtrack-bug:b1",
      title: "Form not submitting",
      status: "resolved",
      priority: "P2 - High",
      memberEmail: "sushant@atlas.edu",
      url: "/internal/logs/bugs",
    });
    expect(rows[1]).toMatchObject({ status: "open", title: "Bug / incident" });
  });
});
