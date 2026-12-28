import { expect, it } from "vitest";
import { ownerOptions, ownerPeople, rosterInHr } from "./owner-options";

const dir = {
  departments: ["IT", "HR"],
  people: {
    IT: [
      { name: "Meraj Ahmed Syed", designation: "Developer", email: "m@x.in" },
      { name: "Aamir Khan", designation: null, email: "a@x.in" },
    ],
    HR: [{ name: "Zoya", designation: "Manager", email: "z@x.in" }],
  },
};
it("shows the HRMS name, stores the roster name for the team, and keeps names already chosen", () => {
  const roster = [
    { id: "1", name: "Meraj Syed", title: "", roleGroup: "", email: "m@x.in" },
    { id: "2", name: "ATLAS Tech", title: "", roleGroup: "", email: "t@x.in" },
  ];
  const onTeam = rosterInHr(roster, dir);
  expect(onTeam).toEqual({ "Meraj Ahmed Syed": "Meraj Syed" });
  const opts = ownerOptions(ownerPeople(dir.people), onTeam, ["Old Owner"]);
  expect(opts.map((o) => [o.value, o.label])).toEqual([["Old Owner", "Old Owner"], ["Meraj Syed", "Meraj Ahmed Syed"], ["Aamir Khan", "Aamir Khan"], ["Zoya", "Zoya"]]);
  expect(opts[1].hint).toBe("Developer · IT");
  expect(opts[3].hint).toBe("Manager · HR · not on the team roster, so not scored");
});
