import { describe, expect, it } from "vitest";
import { endWideBlanks } from "./wide-blanks.ts";

const item = (str: string, x: number, width: number, y = 500) => ({
  ...{ str, width, transform: [10, 0, 0, 10, x, y] },
});
const widths = (items: ReturnType<typeof item>[]) => {
  endWideBlanks(items, 600);
  return items.map((e) => e.width);
};

describe("W-2394: spaces wider than the page", () => {
  it("end where the next word of the line starts (should fire)", () => {
    expect(widths([item("de", 50, 10), item(" ", 60, 21854), item("la", 64, 9)])).toEqual([
      10, 4, 9,
    ]);
  });

  it("are a plain space at the end of a line (should fire)", () => {
    expect(widths([item(" ", 60, 21854), item("la", 50, 9, 488)])).toEqual([2.5, 9]);
    expect(widths([item(" ", 60, 21854)])).toEqual([2.5]);
  });

  it("leaves words, and spaces the page has room for (should not fire)", () => {
    expect(widths([item(" ", 60, 300), item("la", 64, 9)])).toEqual([300, 9]);
    expect(widths([item("wide", 60, 900), item("la", 64, 9)])).toEqual([900, 9]);
  });
});
