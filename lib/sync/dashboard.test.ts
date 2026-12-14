import { describe, expect, it } from "vitest";
import { dashboardPeople } from "./sources/dashboard";

const at = new Date("2026-12-12T12:36:00Z");
const base = { requester: "Mujtaba Khan", history: [], resolvedAt: at, updatedBy: "", updatedAt: null };

describe("dashboardPeople", () => {
  it("credits a developer who raised and resolved their own ticket", () => {
    const people = dashboardPeople({
      ...base,
      history: [{ name: "Mujtaba Khan", role: "resolved", at, status: 3 }],
      resolvedBy: "Mujtaba Khan",
    });
    expect(people.some((p) => p.name === "Mujtaba Khan" && p.role === "resolved")).toBe(true);
  });

  it("does not count the requester re-opening their ticket or their own edit stamp", () => {
    const people = dashboardPeople({
      ...base,
      history: [{ name: "Mujtaba Khan", role: "replied", at, status: 4 }],
      resolvedBy: "",
      updatedBy: "Mujtaba Khan",
      updatedAt: at,
    });
    expect(people).toEqual([]);
  });

  it("still credits other people who worked the ticket", () => {
    const people = dashboardPeople({
      ...base,
      history: [{ name: "Asha Rao", role: "replied", at, status: 2 }],
      resolvedBy: "Asha Rao",
      updatedBy: "Asha Rao",
      updatedAt: at,
    });
    expect(people.map((p) => p.role).sort()).toEqual(["replied", "replied", "resolved"]);
  });
});
