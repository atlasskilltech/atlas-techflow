import { describe, expect, it } from "vitest";
import { colorFor, initials, PALETTE, priorityColor, sourceColor, statusColor, TONES, yesNoColor } from "./tag-colors";
import { statusLabel } from "@/lib/log/status-label";

describe("tag colours", () => {
  it("gives a value the same colour every time, ignoring case and spaces", () => {
    expect(colorFor("CRM")).toBe(colorFor(" crm "));
    expect(PALETTE).toContain(colorFor("Admissions portal"));
  });

  it("colours statuses by meaning", () => {
    expect(statusColor("Done", ["Done"])).toBe(TONES.green);
    expect(statusColor("In progress")).toBe(TONES.blue);
    expect(statusColor("In review")).toBe(TONES.violet);
    expect(statusColor("On hold")).toBe(TONES.amber);
    expect(statusColor("Cancelled")).toBe(TONES.red);
    expect(statusColor("To do")).toBe(TONES.slate);
  });

  it("colours sources", () => {
    expect(sourceColor("sync")).toBe(TONES.cyan);
    expect(sourceColor("claude")).toBe(TONES.orange);
    expect(sourceColor("manual")).toBe(TONES.slate);
  });

  it("makes initials", () => {
    expect(initials("Prasun Kanti Pakhira")).toBe("PP");
    expect(initials("Sameer")).toBe("SA");
    expect(initials("")).toBe("?");
  });

  it("shows Done as Completed", () => {
    expect(statusLabel("Done")).toBe("Completed");
    expect(statusLabel("In progress")).toBe("In progress");
  });

  it("colours priority, outcomes, asset status and yes/no", () => {
    expect(priorityColor("P1 - Critical")).toBe(TONES.red);
    expect(priorityColor("P2 - High")).toBe(TONES.orange);
    expect(priorityColor("P3 - Normal")).toBe(TONES.blue);
    expect(priorityColor("P4 - Low")).toBe(TONES.slate);
    expect(statusColor("Successful")).toBe(TONES.green);
    expect(statusColor("Rolled back")).toBe(TONES.red);
    expect(statusColor("Under repair")).toBe(TONES.amber);
    expect(yesNoColor("Yes")).toBe(TONES.green);
    expect(yesNoColor("Yes", true)).toBe(TONES.red);
    expect(yesNoColor("No", true)).toBe(TONES.green);
    expect(yesNoColor("Maybe")).toBeNull();
  });
});
