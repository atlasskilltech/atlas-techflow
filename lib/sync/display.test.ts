import { describe, expect, it } from "vitest";
import { categoryOf, cleanTitle, portalLabel, titleMeta, typeLabel } from "./display";

const crm = {
  source: "crm", kind: "ticket", title: "Medium should be set for lead management", itemType: "new_feature",
  category: "Lead Management", priority: "medium", requester: "Parth Sanghvi",
};
const dash = {
  source: "dashboard", kind: "ticket", itemType: null, priority: null, requester: "Reshma Chaugule",
  category: "IT Services › Existing Feature Enhancement",
  title: "IT Services › Existing Feature Enhancement: Grade Conversion Table",
};
const commit = {
  source: "github", kind: "commit", title: "Merge pull request #1522", itemType: "commit",
  category: "uat-crm", priority: null, requester: null,
};

describe("Portal Activity display", () => {
  it("names where the item came from", () => {
    expect(portalLabel("dashboard")).toBe("ATLAS Dashboard");
    expect(portalLabel("crm")).toBe("CRM");
  });

  it("puts the category in its own column with a readable type under it", () => {
    expect(categoryOf(crm)).toEqual({ main: "Lead Management", sub: "New Feature" });
    expect(categoryOf(dash)).toEqual({ main: "IT Services › Existing Feature Enhancement", sub: "" });
    expect(categoryOf(commit)).toEqual({ main: "Commit", sub: "" });
    expect(typeLabel("pull request")).toBe("Pull Request");
  });

  it("drops the category the Dashboard glued onto the title", () => {
    expect(cleanTitle(dash)).toBe("Grade Conversion Table");
    expect(cleanTitle(crm)).toBe(crm.title);
  });

  it("keeps priority and requester under the title, and the repo for code", () => {
    expect(titleMeta(crm)).toBe("medium · by Parth Sanghvi");
    expect(titleMeta(dash)).toBe("by Reshma Chaugule");
    expect(titleMeta(commit)).toBe("uat-crm");
  });
});
