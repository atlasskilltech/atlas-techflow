import { describe, expect, it } from "vitest";
import { statusLabel } from "./status-label";

describe("status labels", () => {
  it("shows To do as Open and Done as Completed; other statuses as they are", () => {
    expect(statusLabel("To do")).toBe("Open");
    expect(statusLabel("Done")).toBe("Completed");
    expect(statusLabel("In progress")).toBe("In progress");
  });
});
