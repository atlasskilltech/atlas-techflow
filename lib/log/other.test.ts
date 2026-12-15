import { describe, expect, it } from "vitest";
import { OTHER_VALUE, cleanOther, matchExisting, mergeChoices } from "./other";
import { internalConfig } from "@/lib/config/internal";

describe("Other in a dropdown", () => {
  it("tidies what is typed", () => {
    expect(cleanOther("  AWS   Console ")).toBe("AWS Console");
    expect(cleanOther("a;b")).toBe("a,b");
    expect(cleanOther("   ")).toBe("");
    expect(cleanOther(OTHER_VALUE)).toBe("");
    expect(cleanOther("x".repeat(200))).toHaveLength(80);
  });

  it("picks the list value when only the case differs", () => {
    expect(matchExisting("canva", ["Canva", "Figma"])).toBe("Canva");
    expect(matchExisting("Jira", ["Canva"])).toBe("Jira");
  });

  it("merges shared, mine and the entry's own values once", () => {
    expect(mergeChoices(["A", "B"], ["b", "C"], ["D", "a"])).toEqual(["A", "B", "C", "D"]);
  });

  it("is offered on Platform, Work type and Reported by department/portal", () => {
    const fields = internalConfig.logs.flatMap((l) => l.fields).filter((f) => f.allowOther);
    expect(new Set(fields.map((f) => f.key))).toEqual(new Set(["platform", "workType", "reportedBy"]));
  });
});
