import { describe, expect, it } from "vitest";
import { employeeAssignees } from "./owners";

const roster = ["Faizan Shaikh", "Asha Rao", "Ravi Kumar"];

describe("employee assignees", () => {
  it("always keeps the employee first", () => {
    expect(employeeAssignees("", "Faizan Shaikh", roster, true)).toBe("Faizan Shaikh");
    expect(employeeAssignees("Asha Rao", "Faizan Shaikh", roster, true)).toBe("Faizan Shaikh; Asha Rao");
  });
  it("adds teammates from the roster only, once", () => {
    expect(employeeAssignees("asha rao; Stranger; Asha Rao; Faizan Shaikh", "Faizan Shaikh", roster, true)).toBe(
      "Faizan Shaikh; Asha Rao",
    );
  });
  it("a single-owner field is just the employee", () => {
    expect(employeeAssignees("Asha Rao", "Faizan Shaikh", roster, false)).toBe("Faizan Shaikh");
  });
});
