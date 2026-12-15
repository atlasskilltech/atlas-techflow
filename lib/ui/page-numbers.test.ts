import { describe, expect, it } from "vitest";
import { pageNumbers } from "./page-numbers";

describe("log pagination", () => {
  it("shows first, last and two either side, with gaps", () => {
    expect(pageNumbers(1, 7)).toEqual([0, 1, 2, 3, null, 6]);
    expect(pageNumbers(0, 3)).toEqual([0, 1, 2]);
    expect(pageNumbers(9, 20)).toEqual([0, null, 7, 8, 9, 10, 11, null, 19]);
    expect(pageNumbers(6, 7)).toEqual([0, null, 4, 5, 6]);
  });
});
