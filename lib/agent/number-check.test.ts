import { describe, expect, it } from "vitest";
import { checkNumbers, extractFigures, unsupportedNote } from "./number-check";

const figs = (t: string) => extractFigures(t).map((f) => f.text);

describe("number check: which figures are checked", () => {
  it("ignores years, dates, times, list ordinals and small numbers without %", () => {
    expect(figs("In 2026 on 2026-12-18 at 10:30 am, 18 Dec 2026, Dec 18, 7 am: 3 items and 1. first")).toEqual([]);
    expect(figs("1. Open: 42\n2. Done: 7")).toEqual(["42"]);
    expect(figs("5% of 3 items")).toEqual(["5%"]);
    expect(figs("on 18/12/2026 there were 1,23,456 rows and 12,345 more")).toEqual(["1,23,456", "12,345"]);
    expect(figs("ticket W123 and 21st and 24h")).toEqual([]);
  });
});

describe("number check: supported figures", () => {
  const tools = [JSON.stringify({ open: 42, done: 58, total: 100, rows: 123456, rate: 12.34 })];
  it("accepts values, grouped forms, rounded forms and computed percentages", () => {
    expect(checkNumbers("42 open, 1,23,456 rows, rate 12.3, 42% open, 72.4% done-to-open", tools)).toEqual({ checked: 5, unsupported: [] });
  });
  it("flags invented figures", () => {
    expect(checkNumbers("There are 57 open items and 33.3% are late.", tools)).toEqual({ checked: 2, unsupported: ["57", "33.3%"] });
  });
  it("note wording", () => {
    expect(unsupportedNote(2)).toBe("Note: 2 figure(s) above could not be traced to the data and may be inaccurate.");
  });
});
