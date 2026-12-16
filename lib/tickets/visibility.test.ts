import { describe, expect, it } from "vitest";
import { foldName, scopeFor, visibleTickets, type PortalTicket } from "./visibility";

function t(id: string, over: Partial<PortalTicket> = {}): PortalTicket {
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
    createdAt: null,
    updatedAt: null,
    resolvedAt: null,
    dueAt: null,
    ...over,
  };
}

const asha = { email: "asha@atlas.edu", name: "Asha Rao" };
const ravi = { email: "ravi@atlas.edu", name: "Ravi Kumar" };
const mgr = { email: "meera@atlas.edu", name: "Meera Shah" };

const tickets = [
  t("A", { assigneeEmail: "ASHA@atlas.edu", assigneeName: "Asha Rao" }), // assigned to Asha (email, any case)
  t("B", { requester: "Asha Rao" }), // raised by Asha (name only)
  t("C", { people: [{ name: "Ravi Kumar", email: null, role: "replied", at: null }], requester: "Outsider Person" }), // outsider → Ravi
  t("D", { assigneeName: "Someone Else", requester: "Another Outsider" }), // nobody's
  t("E", { requesterEmail: "meera@atlas.edu" }), // raised by the manager
  t("F", { resolverName: "Ravi Kumar" }), // resolved by Ravi
];

const ids = (r: { tickets: { id: string }[] }) => r.tickets.map((x) => x.id).sort();

describe("ticket visibility", () => {
  it("gives Super Admin and Admin every ticket", () => {
    expect(scopeFor("Super Admin")).toBe("all");
    expect(scopeFor("Admin")).toBe("all");
    expect(ids(visibleTickets(tickets, { role: "Super Admin", me: [mgr], team: [] }))).toEqual(["A", "B", "C", "D", "E", "F"]);
  });

  it("gives a Standard User the tickets assigned to them and the ones they raised", () => {
    const r = visibleTickets(tickets, { role: "Member", me: [asha], team: [ravi] });
    expect(r.scope).toBe("mine");
    expect(ids(r)).toEqual(["A", "B"]);
    expect(r.tickets.find((x) => x.id === "A")!.relation).toEqual({ mine: true, raisedByMe: false, team: false });
    expect(r.tickets.find((x) => x.id === "B")!.relation.raisedByMe).toBe(true);
  });

  it("gives a Manager their team's tickets (even ones an outsider assigned) and their own", () => {
    const r = visibleTickets(tickets, { role: "Manager", me: [mgr], team: [asha, ravi] });
    expect(r.scope).toBe("team");
    expect(ids(r)).toEqual(["A", "B", "C", "E", "F"]);
    expect(r.tickets.find((x) => x.id === "E")!.relation.raisedByMe).toBe(true);
    expect(r.tickets.find((x) => x.id === "C")!.relation.team).toBe(true);
  });

  it("shows nothing to someone with no e-mail or name", () => {
    expect(ids(visibleTickets(tickets, { role: "Member", me: [{ email: null, name: null }], team: [] }))).toEqual([]);
  });

  it("never matches on a very short name", () => {
    const r = visibleTickets([t("X", { assigneeName: "Al" })], { role: "Member", me: [{ email: null, name: "Al" }], team: [] });
    expect(r.tickets).toEqual([]);
  });

  it("folds names", () => {
    expect(foldName(" Asha  RAO ")).toBe(foldName("asha.rao"));
  });
});
