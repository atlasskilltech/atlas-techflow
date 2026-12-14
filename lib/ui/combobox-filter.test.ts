import { describe, expect, it } from "vitest";
import { filterOptions } from "./combobox-filter";

const opts = [
  "Academic - Law",
  "Academic Administration - Law",
  "Academic Administration- Management - Examinations",
  "Academic Administration-Student Experience",
  "ACE",
  "Library",
].map((l) => ({ value: l, label: l }));

describe("dropdown search", () => {
  it("matches every word in any order, ignoring case and punctuation", () => {
    expect(filterOptions(opts, "acad admin law").map((o) => o.label)).toEqual(["Academic Administration - Law"]);
    expect(filterOptions(opts, "student exp").map((o) => o.label)).toEqual(["Academic Administration-Student Experience"]);
    expect(filterOptions(opts, "EXAMINATIONS").map((o) => o.label)).toEqual(["Academic Administration- Management - Examinations"]);
  });

  it("puts options that start with the text first", () => {
    expect(filterOptions(opts, "li")[0].label).toBe("Library");
  });

  it("searches the second line too", () => {
    const people = [{ value: "Asha Rao", label: "Asha Rao", hint: "Accountant" }, { value: "Ravi", label: "Ravi", hint: "Developer" }];
    expect(filterOptions(people, "account").map((o) => o.value)).toEqual(["Asha Rao"]);
  });

  it("returns everything for an empty search and nothing for a miss", () => {
    expect(filterOptions(opts, "  ")).toHaveLength(opts.length);
    expect(filterOptions(opts, "zzz")).toEqual([]);
  });
});
