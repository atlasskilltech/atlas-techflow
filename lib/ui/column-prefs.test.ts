import { describe, expect, it } from "vitest";
import { isDefaultLayout, moveColumn, orderColumns, parseColumnPrefs, visibleColumns } from "./column-prefs";

const D = ["status", "source", "date", "title", "platform"];

describe("column prefs", () => {
  it("uses the default order when nothing is saved", () => {
    expect(orderColumns(D, { order: [], hidden: [] })).toEqual(D);
    expect(isDefaultLayout(D, { order: [], hidden: [] })).toBe(true);
  });

  it("keeps the saved order, drops unknown ids, and slots new columns after their default neighbour", () => {
    const prefs = { order: ["title", "gone", "status", "date"], hidden: [] };
    // source follows status, platform follows title (its default predecessor)
    expect(orderColumns(D, prefs)).toEqual(["title", "platform", "status", "source", "date"]);
  });

  it("hides columns but never all of them", () => {
    expect(visibleColumns(D, { order: [], hidden: ["source", "platform"] })).toEqual(["status", "date", "title"]);
    expect(visibleColumns(D, { order: [], hidden: D })).toEqual(D);
    expect(isDefaultLayout(D, { order: [], hidden: ["source"] })).toBe(false);
  });

  it("moves a column", () => {
    expect(moveColumn(D, "title", 0)).toEqual(["title", "status", "source", "date", "platform"]);
    expect(moveColumn(D, "status", 9)).toEqual(["source", "date", "title", "platform", "status"]);
    expect(moveColumn(D, "nope", 0)).toBe(D);
  });

  it("tolerates bad saved data", () => {
    expect(parseColumnPrefs("{bad")).toEqual({ order: [], hidden: [] });
    expect(parseColumnPrefs('{"order":["a",3],"hidden":"x"}')).toEqual({ order: ["a"], hidden: [] });
  });
});
