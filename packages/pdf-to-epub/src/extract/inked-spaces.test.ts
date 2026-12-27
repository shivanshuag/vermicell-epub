import { describe, expect, it } from "vitest";
import { type NamedGlyph, renameByGlyphs } from "../script/glyph-units.ts";
import { references } from "./glyph-pictures.ts";
import { InkedSpaces, inkedSpace } from "./inked-spaces.ts";
import { closeUnread } from "./pdfjs.ts";

/** A character's own reference as a glyph's picture. */
function drawing(c: string): Float32Array {
  const refs = references();
  const i = refs.of.get(c)?.[0] as number;
  const cells = refs.cells.length / refs.count;
  const outline = refs.outlines.length / refs.count;
  const picture = new Float32Array(cells + outline);
  picture.set(refs.cells.subarray(i * cells, (i + 1) * cells));
  picture.set(refs.outlines.subarray(i * outline, (i + 1) * outline), cells);
  return picture;
}
/** Reads the drawings of `text`, numbered as `code` says. */
const read = (text: string, code: (c: string) => number, foreign = false) => {
  const font = new InkedSpaces();
  const out = font.read(
    [...text].map((c) => ({ code: code(c), picture: drawing(c) })),
    [],
    foreign,
  );
  return [...text].map((c) => out.get(code(c)) ?? "?").join("");
};
const ascii = (c: string) => c.charCodeAt(0) - 29;

describe("glyphs called spaces that draw something (W-2306)", () => {
  it("tells them from true spaces, which the loaded font does not have", () => {
    expect(inkedSpace(" ", "")).toBe(true);
    expect(inkedSpace(" ", "\u{100013}")).toBe(true);
    // a true space keeps its bare code, whatever glyph the font has under it
    expect(inkedSpace(" ", " ")).toBe(false);
    expect(inkedSpace(" ", "!")).toBe(false);
    expect(inkedSpace(" ", "\u0003")).toBe(false);
    expect(inkedSpace(" ", undefined)).toBe(false);
    expect(inkedSpace("a", "")).toBe(false);
  });

  it("reads what is drawn like one character only", () => {
    expect(read("a", () => 7)).toBe("a");
    expect(read("4", () => 7)).toBe("4");
  });

  it("does not guess between characters drawn alike", () => {
    for (const c of "0Oo1lIxXsS") expect(read(c, () => 7)).toBe("?");
  });

  it("tells them apart by the order of the font's glyphs", () => {
    expect(read("abdegOo0Il1xXsS", ascii)).toBe("abdegOo0Il1xXsS");
    // digits that follow each other from any number
    expect(read("0123456789", (c) => 1004 + Number(c))).toBe("0123456789");
    // letters that stand in the order of the alphabet, with others between them
    expect(read("abdegort", (c) => 3 * c.charCodeAt(0))).toBe("abdegort");
  });

  it("does not trust an order the certain glyphs do not keep", () => {
    const order = "b0ad4g7e";
    expect(read(order, (c) => 5 + order.indexOf(c))).toBe("b?ad4g7e");
  });

  it("leaves the box of a missing character, and a letter with its accent", () => {
    const font = new InkedSpaces();
    expect(font.read([{ code: 3, picture: drawing("□") }]).size).toBe(0);
    expect(font.blank(3)).toBe(true);
    expect(read("é", () => 7)).toBe("?");
  });

  it("does not take a Greek or Cyrillic letter for the Latin one drawn like it", () => {
    expect(read("a", () => 7, true)).toBe("?");
  });
});

describe("a gap beside a loaded space that nothing reads (W-2306)", () => {
  // a word in pieces: its second letter and its last are called spaces, the font's tables name the
  // second, nothing reads the last, and the pen moved before it
  const word = (): NamedGlyph[] => [
    { text: "क", font: "f", code: 1 },
    { text: " ", font: "f", code: 2, named: "्ष" },
    { text: " ", font: "f", code: 3, apart: true },
    { text: "ण", font: "f", code: 4, apart: true },
  ];
  const plain = () => word().map(({ apart: _, ...g }) => g);
  const text = (glyphs: NamedGlyph[]) =>
    renameByGlyphs([{ str: "क ण", dir: "ltr", fontName: "f" }], glyphs).map((i) => i.str);

  it("leaves the text as it is without the rule", () => {
    const glyphs = word();
    closeUnread(glyphs, new Set());
    expect(glyphs).toEqual(plain());
    expect(text(glyphs)).toEqual(text(plain()));
    expect(text(word())).not.toEqual(text(plain()));
  });

  it("still parts words before and after a glyph that was read", () => {
    const glyphs = word();
    closeUnread(glyphs, new Set([2]));
    expect(glyphs).toEqual(word());
  });
});
