import { describe, expect, it } from "vitest";
import type { Member } from "@/lib/types";
import { titleMatches, titleUpdates } from "./titles";

const dir = {
  departments: ["Tech", "Admin"],
  people: {
    Tech: [
      { name: "Faizan Shaikh", designation: "Software Engineer", email: "faizan@atlas.edu" },
      { name: "Ravi Kumar", designation: "Associate", email: null },
    ],
    Admin: [{ name: "Ravi Kumar", designation: "Clerk", email: null }],
  },
};
const m = (name: string, email: string | null, title = "", roleGroup = "Senior Associate - Backend Development") =>
  ({ id: name, name, email, title, roleGroup }) as Member;

describe("HRMS designations on the roster", () => {
  it("matches by e-mail first, else a name only one person has; leaves the role group alone", () => {
    const out = titleUpdates(
      [m("Faizan S.", "Faizan@atlas.edu"), m("Ravi Kumar", null), m("Asha", null), m("Faizan Shaikh", "faizan@atlas.edu", "Software Engineer")],
      dir,
    );
    expect(out.map((u) => [u.member.name, u.title])).toEqual([["Faizan S.", "Software Engineer"]]);
    expect(out[0].member.roleGroup).toBe("Senior Associate - Backend Development");
  });
});

describe("HRMS designation matching report", () => {
  it("falls back to first + last name, and explains every miss", () => {
    const d = {
      departments: ["Tech"],
      people: {
        Tech: [
          { name: "Sumaira Aslam Saifee", designation: "Software Developer", email: null },
          { name: "No Title", designation: null, email: null },
        ],
      },
    };
    const out = titleMatches([m("Sumaira Saifee", null), m("No Title", null), m("Nobody Here", null)], d);
    expect(out.map((r) => [r.how, r.designation])).toEqual([
      ["first-last", "Software Developer"],
      ["no-designation", null],
      ["not-found", null],
    ]);
  });
});
