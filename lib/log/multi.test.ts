import { describe, expect, it } from "vitest";
import { hasValue, joinMulti, splitMulti } from "./multi";
import { isOneOf, ownedBy } from "@/lib/kpi/calc";
import type { LogRecord } from "@/lib/types";

const rec = (r: Record<string, string>) => ({ source: "manual", ...r }) as LogRecord;

describe("multi-value fields", () => {
  it("store several values as one string and read them back", () => {
    expect(joinMulti(["Ravi", " Asha ", "Ravi", ""])).toBe("Ravi; Asha");
    expect(splitMulti("Ravi; Asha")).toEqual(["Ravi", "Asha"]);
    expect(splitMulti("Ravi")).toEqual(["Ravi"]);
    expect(splitMulti(null)).toEqual([]);
    expect(hasValue("Ravi; Asha", "Asha")).toBe(true);
    expect(hasValue("Ravi; Asha", "Ash")).toBe(false);
  });

  it("credit a work item to each person it is assigned to", () => {
    const r = rec({ id: "1", assignedTo: "Ravi; Asha" });
    expect(ownedBy(r, "assignedTo", "Ravi")).toBe(true);
    expect(ownedBy(r, "assignedTo", "Asha")).toBe(true);
    expect(ownedBy(r, "assignedTo", "Kiran")).toBe(false);
    expect(ownedBy(rec({ id: "2", assignedTo: "Ravi" }), "assignedTo", "Ravi")).toBe(true);
    expect(isOneOf(rec({ id: "3", workType: "Feature; Bug fix" }), "workType", ["Bug fix"])).toBe(true);
  });
});
