import { describe, expect, it } from "vitest";
import { DATE_PRESETS, monthLabel, presetOf, rangeLabel } from "./date-presets";

const today = new Date(2026, 11, 16); // 16 Dec 2026
const range = (id: string) => DATE_PRESETS.find((p) => p.id === id)!.range(today);

describe("date presets", () => {
  it("month, quarter, rolling and academic-year ranges", () => {
    expect(range("this-month")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(range("last-month")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(range("last-7")).toEqual({ start: "2026-12-10", end: "2026-12-16" });
    expect(range("this-quarter")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    expect(range("academic-year")).toEqual({ start: "2026-07-01", end: "2027-06-30" });
  });

  it("last month across a year boundary", () => {
    expect(DATE_PRESETS[1].range(new Date(2026, 0, 5))).toEqual({ start: "2025-12-01", end: "2025-12-31" });
  });

  it("recognises a preset range", () => {
    expect(presetOf({ start: "2026-11-01", end: "2026-11-30" }, today)?.label).toBe("Last month");
    expect(presetOf({ start: "2026-11-02", end: "2026-11-30" }, today)).toBeUndefined();
  });
});

describe("labels", () => {
  it("reads a range compactly", () => {
    expect(rangeLabel({ start: "2026-11-01", end: "2026-11-30" })).toBe("1 – 30 Nov 2026");
    expect(rangeLabel({ start: "2026-07-01", end: "2026-12-16" })).toBe("1 Jul – 16 Dec 2026");
    expect(rangeLabel({ start: "2025-12-01", end: "2026-01-31" })).toBe("1 Dec 2025 – 31 Jan 2026");
    expect(rangeLabel({ start: "2026-11-05", end: "2026-11-05" })).toBe("5 Nov 2026");
    expect(rangeLabel({ start: "", end: "" })).toBe("Any date");
  });
  it("month label", () => {
    expect(monthLabel("2026-07-01")).toBe("Jul 2026");
  });
});
