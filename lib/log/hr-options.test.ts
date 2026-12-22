import { describe, expect, it } from "vitest";
import { buildDirectory, emailsOf, parseApiDirectory, publicDirectory } from "@/lib/hr/directory";
import type { LogField } from "@/lib/types";
import { dependentValue, hrOptions } from "./hr-options";

const dir = buildDirectory(
  [
    { id: 1, name: "Examinations" },
    { id: 2, name: "Finance" },
    { id: 3, name: "  " },
  ],
  [
    { name: "Reshma Chaugule", designation: "Exam Coordinator", departmentId: 1 },
    { name: "Nikhil  Farakate", designation: null, departmentId: 1 },
    { name: "Reshma Chaugule", designation: "Exam Coordinator", departmentId: 1 },
    { name: "Asha Rao", designation: "Accountant", departmentId: 2 },
    { name: "Ghost", designation: null, departmentId: 99 },
  ],
);
const dept: LogField = { key: "department", label: "Requesting department", type: "select", listKey: "department", hrSource: "departments" };
const person: LogField = { key: "requestedBy", label: "Requested by", type: "select", hrSource: "people", dependsOn: "department" };

describe("HR directory for the Work Item Log", () => {
  it("lists HRMS departments and the people in each, without duplicates or orphans", () => {
    expect(dir.departments).toEqual(["Examinations", "Finance"]);
    expect(dir.people.Examinations.map((p) => p.name)).toEqual(["Nikhil Farakate", "Reshma Chaugule"]);
    expect(dir.people.Finance.map((p) => p.name)).toEqual(["Asha Rao"]);
  });

  it("offers HR departments, and only the chosen department's people", () => {
    expect(hrOptions(dept, dir, {})?.map((o) => o.value)).toEqual(["Examinations", "Finance"]);
    expect(hrOptions(person, dir, {})).toEqual([]);
    expect(hrOptions(person, dir, { department: "Finance" })).toEqual([{ value: "Asha Rao", label: "Asha Rao", hint: "Accountant" }]);
  });

  it("falls back to the built-in department list when HRMS can't be read", () => {
    expect(hrOptions(dept, null, {})).toBeNull();
  });

  it("keeps a value an old entry already holds", () => {
    expect(hrOptions(dept, dir, { department: "Marketing" })?.[0]).toEqual({ value: "Marketing", label: "Marketing" });
    expect(hrOptions(person, dir, { department: "Finance", requestedBy: "Old Name" })?.[0].value).toBe("Old Name");
  });

  it("keeps only people in the chosen department(s) when the department changes", () => {
    expect(dependentValue(person, dir, { department: "Finance", requestedBy: "Asha Rao" })).toBe("Asha Rao");
    expect(dependentValue(person, dir, { department: "Examinations", requestedBy: "Asha Rao" })).toBe("");
    expect(dependentValue(person, dir, { department: "Examinations; Finance", requestedBy: "Asha Rao; Nikhil Farakate" })).toBe(
      "Asha Rao; Nikhil Farakate",
    );
    expect(dependentValue(person, dir, { department: "Finance", requestedBy: "Asha Rao; Nikhil Farakate" })).toBe("Asha Rao");
  });

  it("offers people from every chosen department, naming the department", () => {
    const opts = hrOptions(person, dir, { department: "Examinations; Finance" })!;
    expect(opts.map((o) => o.value)).toEqual(["Asha Rao", "Nikhil Farakate", "Reshma Chaugule"]);
    expect(opts[0].hint).toBe("Accountant · Finance");
  });

  it("reads the HRMS API body defensively", () => {
    expect(
      parseApiDirectory({
        departments: ["Student Experience", " "],
        people: { "Student Experience": [{ name: "Priya Nair", designation: "Executive", email: " Priya@Atlas.edu " }, { name: "" }] },
      }),
    ).toEqual({
      departments: ["Student Experience"],
      people: { "Student Experience": [{ name: "Priya Nair", designation: "Executive", email: "priya@atlas.edu" }] },
    });
    expect(parseApiDirectory({ items: [] })).toBeNull();
    const dir = parseApiDirectory({
      departments: ["A", "B"],
      people: { A: [{ name: "Ravi", email: "ravi.a@x.edu" }], B: [{ name: "Ravi", email: "ravi.b@x.edu" }, { name: "Nobody", email: "bad" }] },
    })!;
    // the browser never gets e-mails
    expect(JSON.stringify(publicDirectory(dir))).not.toContain("@");
    // a shared name resolves in the chosen department; no e-mail → skipped
    expect(emailsOf(dir, ["Ravi", "Nobody", "Ghost"], ["B"])).toEqual([{ name: "Ravi", email: "ravi.b@x.edu" }]);
    expect(parseApiDirectory(null)).toBeNull();
  });
});

describe("Requested by fills the department", () => {
  const person: LogField = {
    key: "requestedBy",
    label: "Requested by",
    type: "select",
    hrSource: "people",
    dependsOn: "department",
    departmentFromPeople: true,
    multiple: true,
  };

  it("offers everyone in HRMS, with the department beside each name, before any department is chosen", () => {
    const opts = hrOptions(person, dir, {})!;
    expect(opts.map((o) => o.value)).toEqual(expect.arrayContaining(["Reshma Chaugule", "Asha Rao"]));
    expect(opts.find((o) => o.value === "Asha Rao")?.hint).toContain("Finance");
  });

  it("finds the department from the people picked, and names each when they differ", async () => {
    const { departmentFromPeople, departmentLine } = await import("./hr-options");
    expect(departmentFromPeople(dir, "Asha Rao")).toBe("Finance");
    expect(departmentLine(dir, "Asha Rao")).toBe("Department: Finance");
    expect(departmentFromPeople(dir, "Asha Rao; Reshma Chaugule")).toBe("Finance; Examinations");
    expect(departmentLine(dir, "Asha Rao; Reshma Chaugule")).toBe("Asha Rao — Finance · Reshma Chaugule — Examinations");
    // two people in one department: one line, one department
    const both = departmentLine(dir, "Reshma Chaugule; " + hrOptions(person, dir, {})!.find((o) => o.value.startsWith("Nikhil"))!.value);
    expect(both).toBe("Department: Examinations");
    expect(departmentFromPeople(dir, "")).toBe("");
    expect(departmentFromPeople(dir, "Nobody Known")).toBe("");
    expect(departmentFromPeople(null, "Asha Rao")).toBe("");
  });

  it("keeps the people picked when the department changes", () => {
    expect(dependentValue(person, dir, { department: "Finance", requestedBy: "Reshma Chaugule" })).toBe("Reshma Chaugule");
  });
});

describe("Bug & Incident Log asks for the requester, not the department", () => {
  it("requestedBy fills reportedBy, which is not shown", async () => {
    const { internalConfig } = await import("@/lib/config/internal");
    const bugs = internalConfig.logs.find((l) => l.key === "bugs")!;
    const req = bugs.fields.find((f) => f.key === "requestedBy")!;
    expect(req).toMatchObject({ hrSource: "people", dependsOn: "reportedBy", departmentFromPeople: true, requiredOnAdd: true });
    expect(bugs.fields.some((f) => f.key === "reportedBy")).toBe(true);
  });
});
