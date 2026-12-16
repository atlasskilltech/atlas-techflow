import { describe, expect, it } from "vitest";
import { sign, verify } from "./sign";
import { assigneeNames, isProcurementItem, newWorkItem, toTicket, updateFromTicket } from "./map";
import type { LogRecord, Member, StatusFlow } from "@/lib/types";

const roster: Member[] = [
  { id: "m1", name: "Meraj Syed", title: "", roleGroup: "", email: "meraj@x.edu" },
  { id: "m2", name: "Dev One", title: "", roleGroup: "", email: "dev@x.edu" },
];
const flow: StatusFlow = {
  field: "status",
  initial: "To do",
  historyKey: "statusLog",
  startKey: "startedAt",
  startOn: ["In progress", "In review", "On hold"],
  doneKey: "doneAt",
  doneOn: ["Done"],
  completedDateKey: "completedDate",
};

describe("procurement webhook signature", () => {
  it("verifies the exact body and refuses tampering, wrong secret and stale requests", () => {
    const raw = JSON.stringify({ type: "ticket.upsert" });
    const ts = String(Date.now());
    const sig = sign(raw, ts, "s1");
    expect(verify(raw, ts, sig, "s1")).toBe(true);
    expect(verify(raw + " ", ts, sig, "s1")).toBe(false);
    expect(verify(raw, ts, sig, "s2")).toBe(false);
    expect(verify(raw, ts, null, "s1")).toBe(false);
    const old = String(Date.now() - 11 * 60_000);
    expect(verify(raw, old, sign(raw, old, "s1"), "s1")).toBe(false);
  });

  it("matches the Procurement side's signature format", () => {
    // HMAC-SHA256("1700000000000.{}", "k") — same algorithm as src/services/techtrackSync.js there
    expect(sign("{}", "1700000000000", "k")).toMatch(/^sha256=[0-9a-f]{64}$/);
  });
});

describe("work item ⇄ ticket mapping", () => {
  it("knows a Procurement work item by its platform, any case, among several", () => {
    expect(isProcurementItem({ platform: "CRM; procurement" })).toBe(true);
    expect(isProcurementItem({ platform: "CRM" })).toBe(false);
    expect(isProcurementItem(null)).toBe(false);
  });

  it("maps people by email to roster names, else keeps the name", () => {
    expect(assigneeNames([{ email: "DEV@x.edu", name: "D" }, { name: "Outside Person", email: "o@x.edu" }], roster)).toEqual([
      "Dev One",
      "Outside Person",
    ]);
  });

  it("creates a Work Item for an assigned ticket", () => {
    const now = new Date("2026-12-16T10:00:00Z");
    const rec = newWorkItem(
      {
        procurementId: 7,
        ref: "TKT-202612-0007",
        title: "PO print is blank",
        description: "Blank page",
        workType: "Bug fix",
        priority: "High",
        subCategory: "Purchase Orders",
        status: "To do",
        requester: { name: "Aaren Panikar", email: "Aaren@x.edu", department: "Admin" },
        assignees: [{ name: "Meraj", email: "meraj@x.edu" }],
        updatedAt: now.toISOString(),
        url: "https://p/support-tickets/7",
      },
      roster,
      flow,
      "workItems-1",
      "Procurement",
      now,
    );
    expect(rec.workItem).toBe("TKT-202612-0007 — PO print is blank");
    expect(rec.platform).toBe("Procurement");
    expect(rec.assignedTo).toBe("Meraj Syed");
    expect(rec.workType).toBe("Bug fix");
    expect(rec.procurementId).toBe("7");
    expect(rec.procurementRequesterEmail).toBe("aaren@x.edu");
    expect(String(rec.remarks)).toContain("Priority: High");
    expect(String(rec.statusLog)).toContain("To do");
  });

  it("applies a newer status / assignee change and ignores an older one", () => {
    const rec = {
      id: "w1",
      source: "manual",
      status: "To do",
      assignedTo: "Meraj Syed",
      procurementId: "7",
      syncChangedAt: "2026-12-16T10:00:00.000Z",
    } as LogRecord;
    const now = new Date("2026-12-16T11:00:00Z");
    const newer = updateFromTicket(
      rec,
      { procurementId: 7, status: "In progress", assignees: [{ email: "dev@x.edu" }], updatedAt: "2026-12-16T10:30:00.000Z" },
      roster,
      flow,
      now,
    );
    expect(newer?.patch.status).toBe("In progress");
    expect(newer?.patch.assignedTo).toBe("Dev One");
    expect(newer?.patch.startedAt).toBeTruthy();
    expect(newer?.changes).toHaveLength(2);
    const older = updateFromTicket(rec, { procurementId: 7, status: "Done", updatedAt: "2026-12-16T09:00:00.000Z" }, roster, flow, now);
    expect(older).toBeNull();
  });

  it("builds the ticket Procurement receives, with roster emails", () => {
    const t = toTicket(
      {
        id: "w1",
        source: "manual",
        workItem: "Fix GST column",
        workType: "Enhancement; Bug fix",
        status: "In review",
        assignedTo: "Dev One; Someone New",
        requestedBy: "Aaren Panikar",
        department: "Finance",
        remarks: "details",
        dateCreated: "2026-12-16",
        syncChangedAt: "2026-12-16T10:00:00.000Z",
      } as LogRecord,
      roster,
    );
    expect(t.techtrackId).toBe("w1");
    expect(t.procurementId).toBeNull();
    expect(t.workType).toEqual(["Enhancement", "Bug fix"]);
    expect(t.assignees).toEqual([
      { name: "Dev One", email: "dev@x.edu" },
      { name: "Someone New", email: null },
    ]);
    expect(t.requester).toEqual({ name: "Aaren Panikar", email: null, department: "Finance" });
    expect(t.updatedAt).toBe("2026-12-16T10:00:00.000Z");
  });
});
