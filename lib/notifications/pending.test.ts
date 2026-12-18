import { describe, expect, it } from "vitest";
import { internalConfig } from "@/lib/config";
import type { LogRecord } from "@/lib/types";
import { pendingFromLogs, sortPending, type PendingItem } from "./pending";

const now = new Date("2026-12-18T10:00:00");
const records: Record<string, LogRecord[]> = {
  workItems: [
    { id: "w1", source: "manual", workItem: "Export fails", assignedTo: "Prasun Pakhira", status: "To do", dateCreated: "2026-12-10" },
    { id: "w2", source: "manual", workItem: "Template sync", assignedTo: "Sameer Khan; prasun pakhira", status: "In progress", dateCreated: "2026-12-11", committedDate: "2026-12-15" },
    { id: "w3", source: "manual", workItem: "Old fix", assignedTo: "Prasun Pakhira", status: "Done", dateCreated: "2026-12-01" },
    { id: "w4", source: "manual", workItem: "Someone else's", assignedTo: "Rizwan Hashmi", status: "To do", dateCreated: "2026-12-12" },
    { id: "w5", source: "manual", workItem: "No status yet", assignedTo: "Prasun Pakhira", dateCreated: "2026-12-12" },
  ],
  releases: [{ id: "r1", source: "manual", releasedBy: "Prasun Pakhira", releaseDate: "2026-12-12" }],
};

describe("pending tickets", () => {
  it("lists the person's not-done entries in logs with a status flow, by any of their names", () => {
    const out = pendingFromLogs(internalConfig, records, new Set(["Prasun Pakhira"]), now);
    expect(out.map((i) => i.recordId).sort()).toEqual(["w1", "w2", "w5"]);
    const w5 = out.find((i) => i.recordId === "w5")!;
    expect(w5.status).toBe("To do"); // blank status reads as the flow's first one
    expect(out.find((i) => i.recordId === "w2")).toMatchObject({ overdue: true, dueAt: "2026-12-15", href: "/internal/logs/workItems?open=w2", title: "Template sync" });
  });

  it("finds nothing without a name", () => {
    expect(pendingFromLogs(internalConfig, records, new Set(), now)).toEqual([]);
  });

  it("puts overdue first, then urgent priority, then not-started, then oldest", () => {
    const base = { source: "portal", where: "CRM", ref: null, title: "", dueAt: null, href: null, url: null } as const;
    const list: PendingItem[] = [
      { ...base, key: "a", status: "in_progress", priority: "High", createdAt: "2026-12-01", overdue: false },
      { ...base, key: "b", status: "open", priority: "Low", createdAt: "2026-12-02", overdue: true },
      { ...base, key: "c", status: "open", priority: "High", createdAt: "2026-12-03", overdue: false },
      { ...base, key: "d", status: "open", priority: "Critical", createdAt: "2026-12-04", overdue: false },
      { ...base, key: "e", status: "open", priority: "High", createdAt: "2026-11-30", overdue: false },
    ];
    expect(sortPending(list).map((i) => i.key)).toEqual(["b", "d", "e", "c", "a"]);
  });
});
