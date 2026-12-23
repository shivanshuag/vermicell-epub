import { describe, expect, it } from "vitest";
import { type ShapedLetter, unjoinedItems, unjoinedShape } from "./unjoined.ts";

const item = (str: string, x: number, width = 10, more: Partial<ShapedLetter> = {}) => ({
  str,
  dir: "rtl",
  x,
  y: 0,
  width,
  size: 16,
  font: "f",
  ...more,
});

describe("W-1745 letters printed apart", () => {
  // The verb's stem is drawn before its prefix; pdf.js gives the final yeh as its base letter.
  const glyphs = ["ﺳ", "ا", "ﻣ", "ﯽ"];
  const items = [item("ﺳ", 90), item("ا", 80), item("ﻣ", 110), item("ی", 100)];

  it("finds a final shape that touches the next letter", () => {
    expect(unjoinedItems(items, glyphs)).toEqual([3]);
  });

  it("leaves a joined shape, a gap, another font and a word's last letter alone", () => {
    expect(unjoinedItems(items, [...glyphs.slice(0, 3), "ﯿ"])).toEqual([]);
    const other = (change: Partial<ShapedLetter>) => [
      ...items.slice(0, 3),
      { ...(items[3] as ShapedLetter), ...change },
    ];
    expect(unjoinedItems(other({ x: 101 }), glyphs)).toEqual([]);
    expect(unjoinedItems(other({ font: "g" }), glyphs)).toEqual([]);
    expect(unjoinedItems(items.slice(2), glyphs.slice(2))).toEqual([]);
  });

  it("stops where the items no longer follow the glyphs", () => {
    expect(unjoinedItems(items, ["ﺳ", "ب", "ﻣ", "ﯽ"])).toEqual([]);
  });

  it("knows the shapes of letters that join on both sides only", () => {
    expect(["ﯼ", "ﯽ", "ﻪ", "ﻲ"].every(unjoinedShape)).toBe(true);
    // Medial and initial shapes; a dal and an alef, which never join the letter after them.
    expect(["ﯾ", "ﯿ", "ﺪ", "ﺎ", "ی"].some(unjoinedShape)).toBe(false);
  });
});
