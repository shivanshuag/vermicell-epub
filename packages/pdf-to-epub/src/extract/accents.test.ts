import { describe, expect, it } from "vitest";
import { accentsToLetters, accentsToNext, backAccents, foreAccents } from "./accents.ts";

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

  it("starts the space after a narrow accent at the letter's end (W-2205)", () => {
    const words = [item("ve", 10, 21), item("ˆ", 16.5, 20.5), item(" ", 20.5, 24)];
    const found = [{ accent: "ˆ", letter: "e", spaced: true }];
    const got = accentsToLetters([...words, item("por", 24, 40)], found);
    expect(strs(got)).toEqual(["vê", "", " ", "por"]);
    expect(got[2]?.transform[4]).toBe(21);
    expect(got[2]?.width).toBe(3);
    // the same words written up the page
    const up = words.map((w) => ({
      ...w,
      transform: [0, 10, -10, 0, 5, w.transform[4] as number],
    }));
    expect(accentsToLetters(up, found)[2]?.transform.slice(4)).toEqual([5, 21]);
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

describe("accents drawn before the letter under them (W-2203)", () => {
  const follow = (glyphs: Array<[string, number, number?, number?]>) => {
    const f = foreAccents();
    for (const [text, width, along = 0, across = 0] of glyphs)
      f.show(text, width, () => [along, across]);
    return f.found;
  };

  it("finds the letter that goes back under the accent, and whether it starts a word", () => {
    // "NI", the tilde raised over the next "N", and that "N"
    expect(
      follow([
        ["I", 333],
        ["˜", 333, 0.19, 0.15],
        ["N", 722, -0.52, -0.15],
      ]),
    ).toEqual([{ accent: "˜", letter: "N", spaced: false }]);
    expect(
      follow([
        ["I", 333],
        ["˜", 333, 0.49],
        ["N", 722, -0.52],
      ])[0]?.spaced,
    ).toBe(true);
    expect(
      follow([
        [" ", 250],
        ["´", 333, 0.05],
        ["e", 444, -0.38],
      ])[0]?.spaced,
    ).toBe(true);
  });

  it("leaves an accent beside the letter, or over the one before", () => {
    expect(
      follow([
        ["o", 500],
        ["´", 333],
        ["e", 444],
      ]),
    ).toEqual([]);
    expect(
      follow([
        ["o", 500],
        ["¨", 333, -0.42],
        ["n", 500, 0.09],
      ]),
    ).toEqual([]);
  });

  it("gives the accent at an item's end to the next item's letter", () => {
    const found = [{ accent: "˜", letter: "N", spaced: false }];
    const items = accentsToNext([item("NI ˜", 50, 64), item("NO", 60.5, 75)], found);
    expect(strs(items)).toEqual(["NI", "ÑO"]);
    expect(items[0]?.width).toBeCloseTo(10.5);
    const word = [{ accent: "¸", letter: "c", spaced: true }];
    expect(strs(accentsToNext([item("la ¸", 50, 64), item("ca", 62, 70)], word))).toEqual([
      "la ",
      "ça",
    ]);
  });

  it("leaves a letter alone under its accent, as a formula sets it", () => {
    const found = [{ accent: "ˆ", letter: "S", spaced: true }];
    const items = [item("= ˆ", 50, 64), item("S", 61, 67)];
    expect(strs(accentsToNext(items, found))).toEqual(["= ˆ", "S"]);
  });

  it("leaves a letter of another font, which may be a script one", () => {
    const found = [{ accent: "ˆ", letter: "S", spaced: false }];
    const items = [
      { ...item("[ˆ", 50, 58), fontName: "roman" },
      { ...item("S]", 53, 62), fontName: "symbols" },
    ];
    expect(strs(accentsToNext(items, found))).toEqual(["[ˆ", "S]"]);
  });

  it("measures a line set sideways along itself (W-2077, W-2203)", () => {
    const up = (str: string, y: number, end: number) => ({
      str,
      transform: [0, 10, -10, 0, 200, y],
      width: end - y,
    });
    const back = accentsToLetters(
      [up("Lavric", 50, 80), up("ˇ, B", 76, 95)],
      [{ accent: "ˇ", letter: "c", spaced: false }],
    );
    expect(strs(back)).toEqual(["Lavrič", ", B"]);
    expect(back[1]?.transform.slice(4)).toEqual([200, 80]);
    expect(back[1]?.width).toBeCloseTo(15);
    const fore = accentsToNext(
      [up("Lavri ˇ", 50, 80), up("c", 76, 80)],
      [{ accent: "ˇ", letter: "c", spaced: false }],
    );
    expect(strs(fore)).toEqual(["Lavri", "č"]);
    expect(fore[0]?.width).toBeCloseTo(26);
  });

  it("leaves items that don't meet", () => {
    const found = [{ accent: "´", letter: "e", spaced: false }];
    const items = [item("a´", 50, 60), item("e", 60, 65)];
    expect(strs(accentsToNext(items, found))).toEqual(["a´", "e"]);
  });
});
