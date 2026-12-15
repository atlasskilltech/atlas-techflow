import { describe, expect, it } from "vitest";
import { toggleWeight } from "./weights";

const sum = (w: Record<string, number>) => Math.round(Object.values(w).reduce((s, v) => s + v, 0) * 100);

describe("toggleWeight", () => {
  const w = { a: 0.25, b: 0.15, c: 0.15, d: 0.05, e: 0.4 };

  it("off: the KPI becomes 0 and the rest still total 100%", () => {
    const next = toggleWeight(w, "e", false);
    expect(next.e).toBe(0);
    expect(sum(next)).toBe(100);
    expect(next.a).toBeGreaterThan(next.b); // proportions kept
  });

  it("on: restores the earlier weight and the others make room", () => {
    const off = toggleWeight(w, "e", false);
    const back = toggleWeight(off, "e", true, 0.4);
    expect(back.e).toBe(0.4);
    expect(sum(back)).toBe(100);
  });

  it("on with nothing to restore: an equal share", () => {
    const next = toggleWeight({ a: 0.5, b: 0.5, c: 0 }, "c", true);
    expect(next.c).toBeCloseTo(0.33, 6);
    expect(sum(next)).toBe(100);
  });

  it("the only KPI on gets 100%", () => {
    expect(toggleWeight({ a: 0, b: 0 }, "a", true)).toEqual({ a: 1, b: 0 });
  });
});
