import { describe, expect, it } from "vitest";
import { normalizeRemarks, remarksInput, remarksPrompt } from "./remarks-ai";

describe("AI remarks", () => {
  it("sends only the known fields, never people", () => {
    const i = remarksInput({ workItem: " CRM-12: lead export fails ", status: "Done", assignedTo: "Asha", platform: 5 });
    expect(i).toEqual({ workItem: "CRM-12: lead export fails", remarks: "", platform: "", workType: "", status: "Done" });
    expect(JSON.parse(remarksPrompt(i).user)).toEqual({ title: "CRM-12: lead export fails", status: "Completed" });
    expect(remarksInput(null).workItem).toBe("");
  });
  it("drops lines with numbers or links the entry doesn't have", () => {
    const i = remarksInput({ workItem: "CRM-12: lead export fails", remarks: "See https://x.in/a. 40 leads missing" });
    const raw = { lines: ["- Fixed the export in CRM-12.", "Tested on 500 leads.", "Details: https://x.in/a.", "More: https://evil.test", 7, "40 leads were missing."] };
    expect(normalizeRemarks(raw, i)).toBe("Fixed the export in CRM-12.\nDetails: https://x.in/a.\n40 leads were missing.");
    expect(normalizeRemarks({ text: "x" }, i)).toBe("");
    expect(normalizeRemarks(null, i)).toBe("");
  });
});
