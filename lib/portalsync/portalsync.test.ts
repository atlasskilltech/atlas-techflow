import { describe, expect, it } from "vitest";
import type { LogRecord, Member, StatusFlow } from "@/lib/types";
import {
  displayFields,
  fromCanonical,
  inboundComments,
  linksOf,
  originOf,
  patchFromTicket,
  portalForPlatform,
  portalsOfRecord,
  targetsOf,
  toCanonical,
  toTicketIn,
} from "./map";
import { ticketOutOf } from "@/lib/sync/store";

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
const roster: Member[] = [
  { id: "m1", name: "Faizan Shaikh", title: "", roleGroup: "", email: "faizan@x.in" },
  { id: "m2", name: "Prasun", title: "", roleGroup: "", email: "prasun@x.in" },
];
const rec = (over: Partial<LogRecord> = {}): LogRecord =>
  ({ id: "workItems-1", source: "manual", workItem: "Fix login", platform: "CRM; Student mobile app; HRMS", status: "To do", assignedTo: "Faizan Shaikh", ...over }) as LogRecord;

describe("platforms → portals", () => {
  it("maps every seeded label, any case, and ignores unconnected platforms", () => {
    expect(portalForPlatform("crm")).toBe("crm");
    expect(portalForPlatform("ATLAS International")).toBe("international");
    expect(portalForPlatform("Career Service")).toBe("career");
    expect(portalForPlatform("ATLAS Dashboard")).toBe("dashboard");
    expect(portalForPlatform("Student mobile app")).toBeNull();
    expect(portalsOfRecord(rec())).toEqual(["crm", "hr"]);
  });

  it("targets only connected portals; a portal-born record only its own", () => {
    expect(targetsOf(rec(), new Set(["crm"]))).toEqual(["crm"]);
    expect(targetsOf(rec(), new Set())).toEqual([]);
    const synced = rec({ id: "sync:hr:42", source: "sync", platform: "HRMS; CRM" });
    expect(originOf(synced)).toBe("portal");
    expect(targetsOf(synced, new Set(["crm", "hr"]))).toEqual(["hr"]);
    expect(linksOf(synced).hr?.id).toBe("42");
  });
});

describe("common status", () => {
  it("round-trips TechTrack ⇄ canonical", () => {
    expect(toCanonical("To do")).toBe("open");
    expect(toCanonical("To do", "Yes")).toBe("reopened");
    expect(toCanonical("In review")).toBe("in_progress");
    expect(toCanonical("On hold")).toBe("on_hold");
    expect(toCanonical("Done")).toBe("resolved");
    expect(fromCanonical("closed")?.status).toBe("Done");
    expect(fromCanonical("reopened")).toEqual({ status: "To do", reopened: true });
    expect(fromCanonical("in_progress")?.status).toBe("In progress");
    expect(fromCanonical("invalid")).toBeNull();
  });
});

describe("TechTrack → portal", () => {
  it("builds the ticket with creator, assignee emails and every TechTrack field", () => {
    const t = toTicketIn(rec({ status: "In progress", remarks: "Steps…", storyPoints: 3 }), "crm", {
      roster,
      raisedBy: { name: "Faizan Shaikh", email: "faizan@x.in" },
      actor: { name: "Faizan Shaikh", email: "faizan@x.in" },
      techtrackUrl: "https://tt/internal/logs/workItems?open=workItems-1",
    });
    expect(t.origin).toBe("techtrack");
    expect(t.status).toBe("in_progress");
    expect(t.portalTicketId).toBeNull();
    expect(t.assignees).toEqual([{ name: "Faizan Shaikh", email: "faizan@x.in" }]);
    expect(t.techtrackFields.find((f) => f.label === "Story points")?.value).toBe("3");
    expect(t.description).toBe("Steps…");
  });
});

describe("portal → TechTrack", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  it("applies status, assignee, link and the portal's fields", () => {
    const r = rec({ syncChangedAt: "2026-12-17T09:00:00Z" });
    const out = patchFromTicket(
      r,
      "crm",
      { id: "665f", ref: "TKT-1", url: "https://crm/t?id=665f", status: "resolved", assignee: { email: "prasun@x.in" }, updatedAt: "2026-12-17T09:30:00Z", fields: [{ label: "Category", value: "Leads" }] },
      roster,
      flow,
      now,
    );
    expect(out?.patch.status).toBe("Done");
    expect(out?.patch.doneAt).toBeTruthy();
    expect(String(out?.patch.assignedTo)).toContain("Prasun");
    expect(JSON.parse(String(out?.patch.portalLinks)).crm).toMatchObject({ id: "665f", ref: "TKT-1", sync: "synced" });
    expect(JSON.parse(String(out?.patch.portalFields)).crm).toContainEqual({ label: "Category", value: "Leads" });
  });

  it("ignores a change older than ours (newest wins) but still records the link", () => {
    const r = rec({ syncChangedAt: "2026-12-17T09:45:00Z" });
    const out = patchFromTicket(r, "crm", { id: "665f", status: "resolved", updatedAt: "2026-12-17T09:30:00Z" }, roster, flow, now);
    expect(out?.patch.status).toBeUndefined();
    expect(out?.patch.portalLinks).toBeTruthy();
  });

  it("the feed's short ticket never replaces fields a webhook stored", () => {
    const r = rec({ portalFields: JSON.stringify({ crm: [{ label: "Category", value: "Leads" }] }) });
    const out = patchFromTicket(r, "crm", { id: "665f", status: "open" }, roster, flow, now);
    expect(out?.patch.portalFields).toBeUndefined();
  });

  it("skips comments that came from TechTrack and blank ones", () => {
    const c = inboundComments({
      comments: [
        { key: "techtrack:comment:1", body: "mine" },
        { key: "portal:9", body: "  " },
        { key: "portal:10", body: "Done on CRM", author: { name: "Asha" }, internal: true },
      ],
    });
    expect(c).toEqual([{ key: "portal:10", author: { name: "Asha", email: null }, body: "Done on CRM", createdAt: null, internal: true }]);
  });

  it("feed items become the same ticket shape", () => {
    const t = ticketOutOf({
      source: "crm",
      kind: "ticket",
      externalId: "665f",
      ref: "TKT-1",
      title: "x",
      status: "in_progress",
      createdAt: null,
      updatedAt: new Date("2026-12-17T09:00:00Z"),
      people: [{ role: "assignee", email: "prasun@x.in", name: "Prasun" }],
      techtrackId: "workItems-1",
    });
    expect(t.assignee?.email).toBe("prasun@x.in");
    expect(t.techtrackId).toBe("workItems-1");
    expect(displayFields(t).find((f) => f.label === "Ticket")?.value).toBe("TKT-1");
  });
});
