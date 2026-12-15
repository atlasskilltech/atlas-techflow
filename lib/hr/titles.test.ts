import { describe, expect, it } from "vitest";
import type { Member } from "@/lib/types";
import { planTitleSync, targetRoleFor, titleMatches, titleUpdates } from "./titles";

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

describe("HRMS sync plan (e-mail only, targets follow the designation)", () => {
  const d = {
    departments: ["Tech"],
    people: {
      Tech: [
        { name: "Faizan Shaikh", designation: "web developer", email: "faizan@atlas.edu" },
        { name: "Imran Kapadia", designation: "Chief Technology Officer", email: "imran@atlas.edu" },
        { name: "Aamir Khan", designation: "Senior Associate - Backend Development", email: "aamir.k@atlas.edu" },
        { name: "Done Already", designation: "Web Developer", email: "done@atlas.edu" },
      ],
    },
  };
  const groups = ["Senior Associate - Backend Development", "Web Developer"];
  const roster = [
    m("Faizan Shaikh", "FAIZAN@atlas.edu", "Old", "Senior Associate - Backend Development"),
    m("Imran Kapadia", "imran@atlas.edu", "", "Web Developer"),
    m("Aamir Khan", "aamir@gmail.com", "", "Web Developer"),
    m("Done Already", "done@atlas.edu", "Web Developer", "Web Developer"),
  ];
  const rows = planTitleSync(roster, d, groups);
  const by = (n: string) => rows.find((r) => r.name === n)!;

  it("writes the designation by e-mail and moves targets to its column", () => {
    expect(by("Faizan Shaikh")).toMatchObject({ how: "email", newTitle: "web developer", newTargetRole: "Web Developer", change: true });
  });
  it("keeps the current targets when the designation has no column, and says so", () => {
    expect(by("Imran Kapadia")).toMatchObject({ newTitle: "Chief Technology Officer", newTargetRole: "Web Developer", noTargetColumn: true, change: true });
  });
  it("never writes a name-only match", () => {
    expect(by("Aamir Khan")).toMatchObject({ how: "name-only", newTitle: "", change: false });
  });
  it("reports an up-to-date member as no change", () => {
    expect(by("Done Already").change).toBe(false);
  });
  it("folds case and punctuation when finding the targets column", () => {
    expect(targetRoleFor("senior associate – backend development", groups)).toBe("Senior Associate - Backend Development");
    expect(targetRoleFor("CTO", groups)).toBeNull();
  });
});

describe("any e-mail HRMS holds counts, whatever the name", () => {
  it("matches a second e-mail, a differently written name, and HRMS whitespace", async () => {
    const { buildDirectory, parseApiDirectory } = await import("./directory");
    const built = buildDirectory(
      [{ id: 1, name: "Tech" }],
      [
        { name: "Aamir Khan Pathan", designation: "Senior Associate - Backend Development", departmentId: 1, email: "aamir.khan@atlasuniversity.edu.in", emails: ["Aamir.Khan@isdi.in "] },
        { name: "Sumaira Asgar Hussain Saifee", designation: "Cloud Server Architect", departmentId: 1, email: " sumaira.saifee@atlasuniversity.edu.in​" },
      ],
    );
    const plan = planTitleSync([m("Aamir Khan", "aamir.khan@isdi.in"), m("Sumaira Saifee", "sumaira.saifee@atlasuniversity.edu.in")], built, [
      "Senior Associate - Backend Development",
      "Cloud Server Architect",
    ]);
    expect(plan.map((r) => [r.how, r.newTitle])).toEqual([
      ["email", "Senior Associate - Backend Development"],
      ["email", "Cloud Server Architect"],
    ]);
    const api = parseApiDirectory({ departments: ["Tech"], people: { Tech: [{ name: "X Y", designation: "Dev", personal_email: "x@y.com", officialEmail: "x@atlas.edu" }] } });
    expect(api?.people.Tech[0].emails).toEqual(["x@atlas.edu", "x@y.com"]);
  });

  it("a name-only match says which e-mail HRMS has", () => {
    const plan = planTitleSync([m("Faizan Shaikh", "faizan.shaikh@other.in")], dir, ["Software Engineer"]);
    expect(plan[0].how).toBe("name-only");
    expect(plan[0].hrEmails).toEqual(["faizan@atlas.edu"]);
  });
});
