import { describe, expect, it } from "vitest";
import {
  bodyPastWidth,
  closeNarrowLetters,
  isAccented,
  type NarrowLetter,
  narrowLetters,
} from "./narrow-letters.ts";

/** A rectangle's outline (em), as pdf.js gives it. */
const box = (x0: number, y0: number, x1: number, y1: number) => [
  ...[0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4],
];
/** A letter half an em wide with an accent over it, which leans on to `lean`. */
const letter = (lean = 0.4) => [...box(0.05, 0, 0.5, 0.45), ...box(0.2, 0.55, lean, 0.7)];

/** Follows glyphs given as [text, end, way from the glyph before]. */
const follow = (glyphs: Array<[string, number?, number?, number?]>) => {
  const n = narrowLetters();
  for (const [text, end, along = 0.5, across = 0] of glyphs)
    n.show("f", text, end, () => [along, across]);
  return n.found.map((l) => l.joined);
};
const item = (str: string, x: number, end: number, fontName = "f") => ({
  str,
  transform: [10, 0, 0, 10, x, 100],
  width: end - x,
  fontName,
});
const found = (text: string, joined: boolean): NarrowLetter => ({ font: "f", text, joined });
const text = (items: Array<{ str: string }>) => items.map((i) => i.str).join("");

describe("accented letters of a too small width (W-2200)", () => {
  it("tells them by the letter's body, not by a leaning accent", () => {
    expect(["á", "ç", "õ"].map(isAccented)).toEqual([true, true, true]);
    expect(["a", "´", "ﬁ", "fi", "я", "º"].map(isAccented)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(bodyPastWidth(letter(), 280, "á")).toBeCloseTo(0.5);
    expect(bodyPastWidth(letter(), 520, "á")).toBeUndefined();
    expect(bodyPastWidth(letter(0.8), 520, "á")).toBeUndefined();
    // a capital's serifs, over the middle of its stem
    const capital = [...box(0.05, 0, 0.6, 0.6), ...box(0, 0.6, 0.7, 0.68)];
    expect(bodyPastWidth(capital, 400, "Í")).toBeCloseTo(0.7);
    // a caron right of the stem
    const caron = [...box(0.05, 0, 0.5, 0.7), ...box(0.55, 0.5, 0.62, 0.7)];
    expect(bodyPastWidth(caron, 280, "ď")).toBeCloseTo(0.62);
    expect(bodyPastWidth(undefined, 280, "á")).toBeUndefined();
  });

  it("joins the next letter where it starts at the drawn letter's end", () => {
    expect(
      follow([
        ["é", 0.5],
        ["c", undefined, 0.52],
      ]),
    ).toEqual([true]);
    // a word gap, a space drawn, another line
    expect(
      follow([
        ["é", 0.5],
        ["c", undefined, 0.75],
      ]),
    ).toEqual([false]);
    expect(
      follow([
        ["é", 0.5],
        [" ", undefined, 0.52],
      ]),
    ).toEqual([false]);
    expect(
      follow([
        ["é", 0.5],
        ["c", undefined, 0.52, -1.2],
      ]),
    ).toEqual([false]);
    expect(follow([["é", 0.5]])).toEqual([false]);
  });

  it("closes the space after the letter, in its item and between two", () => {
    const items = [
      item("esp", 0, 15, "g"),
      item("é", 15, 18),
      item(" ", 18, 20),
      item("cies é o", 20, 60, "g"),
    ];
    const out = closeNarrowLetters(items, [found("é", true)]);
    expect(text(out)).toBe("espécies é o");
    expect(out[1]?.width).toBe(5);
    expect(text(closeNarrowLetters(items, [found("é", false)]))).toBe("espé cies é o");
    expect(
      text(closeNarrowLetters([item("aç ão é a", 0, 50)], [found("ç", true), found("é", false)])),
    ).toBe("ação é a");
  });

  it("leaves a font whose letters are not those of its items", () => {
    const items = [item("é c", 0, 10)];
    expect(closeNarrowLetters(items, [found("é", true), found("é", true)])).toBe(items);
  });
});
