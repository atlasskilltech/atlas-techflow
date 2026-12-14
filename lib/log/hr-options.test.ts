import { describe, expect, it } from "vitest";
import { buildDirectory, parseApiDirectory } from "@/lib/hr/directory";
import type { LogField } from "@/lib/types";
import { hrOptions, keepDependent } from "./hr-options";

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

  it("clears the person when the department changes to one they are not in", () => {
    expect(keepDependent(person, dir, { department: "Finance", requestedBy: "Asha Rao" })).toBe(true);
    expect(keepDependent(person, dir, { department: "Examinations", requestedBy: "Asha Rao" })).toBe(false);
    expect(keepDependent(person, dir, { department: "Examinations", requestedBy: "" })).toBe(true);
  });

  it("reads the HRMS API body defensively", () => {
    expect(
      parseApiDirectory({ departments: ["Student Experience", " "], people: { "Student Experience": [{ name: "Priya Nair", designation: "Executive" }, { name: "" }] } }),
    ).toEqual({ departments: ["Student Experience"], people: { "Student Experience": [{ name: "Priya Nair", designation: "Executive" }] } });
    expect(parseApiDirectory({ items: [] })).toBeNull();
    expect(parseApiDirectory(null)).toBeNull();
  });
});
