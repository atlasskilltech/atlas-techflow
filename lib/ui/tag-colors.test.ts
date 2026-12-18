import { describe, expect, it } from "vitest";
import { colorFor, initials, PALETTE, sourceColor, statusColor, TONES } from "./tag-colors";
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
});
