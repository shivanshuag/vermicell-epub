import { describe, expect, it } from "vitest";
import { accentsToLetters, backAccents } from "./accents.ts";

/** Follows glyphs given as [text, width, along, across]. */
const follow = (glyphs: Array<[string, number, number?, number?]>) => {
  const a = backAccents();
  for (const [text, width, along = 0, across = 0] of glyphs)
    a.show(text, width, () => [along, across]);
  a.end();
  return a.found;
};
const item = (str: string, x: number, end: number, y = 100) => ({
  str,
  transform: [10, 0, 0, 10, x, y],
  width: end - x,
});
const strs = (items: Array<{ str: string }>) => items.map((i) => i.str);

describe("accents drawn back over their letter (W-2077)", () => {
  it("finds an accent that starts before its letter's end", () => {
    // "ö" and "n": the way on from the accent is a small gap, not a word's
    expect(
      follow([
        ["o", 500],
        ["¨", 333, -0.42],
        ["n", 500, 0.09],
      ]),
    ).toEqual([{ accent: "¨", letter: "o", spaced: false }]);
    expect(
      follow([
        ["e", 444],
        ["´", 333, -0.39],
        [" ", 250, 0.06],
      ])[0]?.spaced,
    ).toBe(true);
    expect(
      follow([
        ["e", 444],
        ["´", 333, -0.39],
        ["S", 250, 0.32],
      ])[0]?.spaced,
    ).toBe(true);
  });

  it("leaves an accent that stands beside a letter, or on another line", () => {
    expect(
      follow([
        ["o", 500],
        ["´", 333],
        ["n", 500],
      ]),
    ).toEqual([]);
    expect(
      follow([
        ["o", 500],
        ["´", 333, -0.4, -1.2],
        ["n", 500],
      ]),
    ).toEqual([]);
    expect(
      follow([
        ["r", 500],
        ["¸", 333, -0.4],
        ["§", 500],
      ]),
    ).toHaveLength(1);
    expect(
      follow([
        ["x", 500],
        ["¸", 333, -0.4],
        ["y", 500],
      ]),
    ).toEqual([]);
  });

  it("gives the accent to the last letter of the item before", () => {
    const items = [item("Scho", 0, 20), item("¨ n O", 16, 40, 102)];
    const out = accentsToLetters(items, [{ accent: "¨", letter: "o", spaced: false }]);
    expect(strs(out)).toEqual(["Schö", "n O"]);
    expect(out[1]?.transform.slice(4)).toEqual([20, 100]);
    expect(out[1]?.width).toBe(20);
  });

  it("keeps the space where the word ends", () => {
    const items = [item("Andre", 0, 20), item("´ Smith", 16, 60)];
    const out = accentsToLetters(items, [{ accent: "´", letter: "e", spaced: true }]);
    expect(strs(out)).toEqual(["André", " Smith"]);
  });

  it("takes a dotless i, and leaves items the page's glyphs do not speak of", () => {
    const items = [item("naı", 0, 20), item("¨ve", 16, 40)];
    expect(strs(accentsToLetters(items, [{ accent: "¨", letter: "ı", spaced: false }]))).toEqual([
      "naï",
      "ve",
    ]);
    expect(accentsToLetters(items, [])).toBe(items);
    expect(strs(accentsToLetters(items, [{ accent: "¨", letter: "o", spaced: false }]))).toEqual([
      "naı",
      "¨ve",
    ]);
  });
});
