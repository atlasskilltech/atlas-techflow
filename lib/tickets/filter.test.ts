import { describe, expect, it } from "vitest";
import { activeCount, applyFilters, EMPTY_FILTERS, isOverdue, priorityLabel, sortTickets, statusGroup, summarize, typeName } from "./filter";
import type { VisibleTicket } from "./visibility";

const now = new Date("2026-12-16T10:00:00Z");

function t(id: string, over: Partial<VisibleTicket> = {}): VisibleTicket {
  return {
    id,
    source: "crm",
    ref: id,
    title: `Ticket ${id}`,
    type: null,
    category: null,
    priority: null,
    status: "open",
    requester: null,
    requesterEmail: null,
    requesterDept: null,
    assigneeName: null,
    assigneeEmail: null,
    resolverName: null,
    people: [],
    url: null,
    reopenCount: 0,
    csat: null,
    createdAt: "2026-12-10T10:00:00Z",
    updatedAt: "2026-12-10T10:00:00Z",
    resolvedAt: null,
    dueAt: null,
    relation: { mine: false, raisedByMe: false, team: false },
    ...over,
  };
}

const list = [
  t("A", { status: "open", priority: "urgent", assigneeName: "Asha Rao", relation: { mine: true, raisedByMe: false, team: false }, dueAt: "2026-12-15T00:00:00Z" }),
  t("B", { status: "in_progress", source: "hr", type: "bug_fix", requester: "Ravi", relation: { mine: false, raisedByMe: true, team: false } }),
  t("C", { status: "closed", priority: "Low", assigneeName: "Asha Rao", createdAt: "2026-09-01T00:00:00Z", relation: { mine: false, raisedByMe: false, team: true } }),
  t("D", { status: "waiting_on_user", title: "Payment gateway down" }),
];

const ids = (l: VisibleTicket[]) => l.map((x) => x.id);

describe("portal ticket filters", () => {
  it("groups statuses", () => {
    expect(statusGroup("closed")).toBe("resolved");
    expect(statusGroup("in_progress")).toBe("in_progress");
    expect(statusGroup("waiting_on_user")).toBe("open");
  });

  it("labels priorities and types", () => {
    expect(priorityLabel("urgent")).toBe("Critical");
    expect(priorityLabel("P2 - High")).toBe("High");
    expect(priorityLabel("normal")).toBe("Medium");
    expect(priorityLabel(null)).toBe("Not set");
    expect(typeName("new_feature")).toBe("New Feature");
  });

  it("filters by view", () => {
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, view: "mine" }, now))).toEqual(["A"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, view: "raised" }, now))).toEqual(["B"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, view: "team" }, now))).toEqual(["C"]);
  });

  it("filters by status, portal, priority, assignee and search", () => {
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, statuses: ["resolved"] }, now))).toEqual(["C"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, portals: ["hr"] }, now))).toEqual(["B"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, priorities: ["Critical"] }, now))).toEqual(["A"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, assignees: ["Unassigned"] }, now))).toEqual(["B", "D"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, q: "payment down" }, now))).toEqual(["D"]);
  });

  it("filters by date and overdue", () => {
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, datePreset: "30" }, now))).toEqual(["A", "B", "D"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, datePreset: "custom", from: "2026-09-01", to: "2026-09-01" }, now))).toEqual(["C"]);
    expect(ids(applyFilters(list, { ...EMPTY_FILTERS, overdue: true }, now))).toEqual(["A"]);
    expect(isOverdue({ dueAt: "2026-12-01T00:00:00Z", status: "closed" }, now)).toBe(false);
  });

  it("counts active filters and sums the list", () => {
    expect(activeCount({ ...EMPTY_FILTERS, statuses: ["open", "resolved"], overdue: true })).toBe(3);
    expect(summarize(list, now)).toEqual({ total: 4, open: 2, inProgress: 1, done: 1, overdue: 1 });
  });

  it("sorts by priority", () => {
    expect(ids(sortTickets(list, "priority", "asc"))[0]).toBe("A");
  });
});
