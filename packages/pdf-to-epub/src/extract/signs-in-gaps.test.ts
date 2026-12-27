import { describe, expect, it } from "vitest";
import type { EqGlyph } from "./math-glyphs.ts";
import { divideAtSigns } from "./signs-in-gaps.ts";

const flip: [number, number, number, number, number, number] = [1, 0, 0, -1, 0, 800];
const item = (str: string, x: number, width: number, fontName: string, y = 500, size = 10) => ({
  ...{ str, fontName, width, height: size, dir: "ltr", hasEOL: false },
  transform: [size, 0, 0, size, x, y],
});
/** Glyphs 5 wide from `x`; a number is a move. */
const run = (x: number, parts: Array<string | number>, font: string): EqGlyph[] => {
  const out: EqGlyph[] = [];
  let at = x;
  for (const p of parts) {
    if (typeof p === "number") at += p;
    else
      for (const text of p) {
        if (text !== " ") out.push({ text, x0: at, x1: at + 5, baseline: 300, size: 10, font });
        at += 5;
      }
  }
  return out;
};
const texts = (items: ReturnType<typeof item>[], glyphs: EqGlyph[]) =>
  divideAtSigns(items, () => glyphs, flip).map((e) => `${e.str}@${e.transform[4]}+${e.width}`);

describe("a run drawn over the place of another font's sign (W-2308)", () => {
  const number = run(100, ["0", 3, "012 is"], "Text");

  it("is divided where the sign stands", () => {
    const items = [item(".", 105, 3, "Sym"), item("0 012 is", 100, 38, "Text")];
    expect(texts(items, number)).toEqual([".@105+3", "0@100+5", "012 is@108+30"]);
    // pdf.js reads no space in a narrow gap
    const close = [item(".", 105, 3, "Sym"), item("0012 is", 100, 38, "Text")];
    expect(texts(close, number)).toEqual([".@105+3", "0@100+5", "012 is@108+30"]);
  });

  it("is divided where a close-set letter reaches a little over the sign", () => {
    // ")" and a move over the stop, which starts 0.06 em before the bracket ends
    const glyphs = run(100, ["c)", 2.5, "In"], "Text");
    const items = [item(".", 109.45, 3, "Sym"), item("c) In", 100, 22.5, "Text")];
    expect(texts(items, glyphs)).toEqual([".@109.45+3", "c)@100+10", "In@112.5+10"]);
    const over = [item(".", 108.4, 3, "Sym"), item("c) In", 100, 22.5, "Text")];
    expect(texts(over, glyphs)).toEqual([".@108.4+3", "c) In@100+22.5"]);
  });

  it("is divided at each of its signs", () => {
    const glyphs = run(100, ["a", 7, "b", 7, "c"], "Text");
    const items = [
      item("a b c", 100, 29, "Text"),
      item("+", 106, 5, "Sym"),
      item("=", 118, 5, "Sym"),
    ];
    expect(texts(items, glyphs)).toEqual(["a@100+5", "b@112+5", "c@124+5", "+@106+5", "=@118+5"]);
  });

  it("is divided from a run of signs drawn around its first letter", () => {
    // "−", a move over the "0", "." and then "0", a move over the ".", "604"
    const signs = run(100, ["−", 5, "."], "Sym");
    const digits = run(105, ["0", 5, "604"], "Text");
    const items = [item("− .", 100, 15, "Sym"), item("0 604", 105, 25, "Text")];
    expect(texts(items, [...signs, ...digits])).toEqual([
      "−@100+5",
      ".@110+5",
      "0@105+5",
      "604@115+15",
    ]);
  });

  it("stays whole without a gap, on another line, or under a letter or a small mark", () => {
    const whole = (sign: ReturnType<typeof item>, glyphs = number) => {
      const items = [sign, item("0 012 is", 100, 38, "Text")];
      expect(divideAtSigns(items, () => glyphs, flip)).toBe(items);
    };
    whole(item(".", 110, 3, "Sym")); // over a digit
    whole(item(".", 105, 3, "Sym", 503)); // raised
    whole(item(".", 105, 3, "Text")); // of the run's own font
    whole(item("x", 105, 3, "Sym"));
    whole(item("´", 105, 3, "Sym")); // an accent
    whole(item("⌘", 105, 3, "Sym")); // a key
    whole(item(".", 105, 3, "Sym", 500, 6)); // of a script's size
    whole(item(".", 105, 3, "Sym"), run(100, ["0", 3, "O12 is"], "Text")); // other letters
  });

  it("stays whole in a formula with a fraction, over its bar or beside it", () => {
    const items = [item(".", 105, 3, "Sym"), item("0 012 is", 100, 38, "Text")];
    const divided = (box: { x: number; y: number; width: number; height: number }) =>
      divideAtSigns(items, () => number, flip, [box]) !== items;
    expect(divided({ x: 95, y: 304, width: 60, height: 0.5 })).toBe(false); // under it
    expect(divided({ x: 60, y: 297, width: 30, height: 0.5 })).toBe(false); // level with it
    expect(divided({ x: 60, y: 304, width: 30, height: 0.5 })).toBe(true); // of another line
    expect(divided({ x: 95, y: 325, width: 60, height: 0.5 })).toBe(true); // far under it
    expect(divided({ x: 95, y: 290, width: 60, height: 20 })).toBe(true); // a ground, no bar
  });
});
