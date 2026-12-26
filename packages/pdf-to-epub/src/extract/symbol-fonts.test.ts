import { describe, expect, it } from "vitest";
import { type GlyphEvidence, GlyphShapes, noGlyphs } from "./glyph-decision.ts";
import { glyphPicture } from "./glyph-pictures.ts";
import { signOf } from "./symbol-fonts.ts";

type Point = [number, number];
const shape = (...contours: Point[][]) =>
  contours.flatMap((c) => c.flatMap(([x, y], i) => [i ? 1 : 0, x, y]).concat(4));
const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const picture = (...contours: Point[][]) => glyphPicture(shape(...contours)) as Float32Array;
const EQUALS = shape(box(0.05, 0.18, 0.52, 0.25), box(0.05, 0.36, 0.52, 0.43));
const T = shape(box(0.24, 0, 0.34, 0.61), box(0.02, 0.61, 0.56, 0.69));
const less = (w: number, thick: number) =>
  shape([
    [0.05, 0.25],
    [0.05 + w, 0.5],
    [0.05 + w, 0.5 - thick],
    [0.05 + 2 * thick, 0.25],
    [0.05 + w, thick],
    [0.05 + w, 0],
  ]);
const outlines: Record<string, number[]> = {
  e: EQUALS,
  t: T,
  b: shape(box(0.12, 0.3, 0.71, 0.35)),
  l: less(0.6, 0.05),
  h: less(0.6, 0.1),
  i: shape(box(0.1, 0, 0.15, 0.47), box(0.1, 0, 0.24, 0.05)),
};
// a comb of four teeth, one longer than the others: like no character
for (const d of [1, 2, 3, 4])
  outlines[d] = shape(
    ...[1, 2, 3, 4].map((i) => box(i * 0.2, i === d ? 0 : 0.4, i * 0.2 + 0.05, 0.7)),
  );
const from = {
  outline: (_: string, drawn: string) => outlines[drawn],
  fontName: () => "ABCDEF+Signs",
};
const glyph = (font: string, drawn: string, text: string, width?: number): GlyphEvidence => ({
  glyph: {},
  font,
  drawn,
  given: text,
  text,
  uses: 1,
  ...(width === undefined ? {} : { width }),
});

describe("W-2292: the sign a shape is", () => {
  const bar = (length: number) => picture(box(0.05, 0.27, 0.05 + length, 0.32));

  it("tells a minus from the dashes by the room beside it", () => {
    expect(signOf(bar(0.59), "–", 833)).toBe("−");
    expect(signOf(bar(0.61), "–", 777)).toBe("−");
    expect(signOf(bar(0.5), "–", 500)).toBe("–");
    expect(signOf(bar(0.65), "–", 750)).toBe("–");
    expect(signOf(bar(0.9), "—", 1000)).toBe("—");
  });

  it("leaves a bar that could be either, and a hyphen", () => {
    expect(signOf(bar(0.5), "–", 549)).toBeUndefined();
    expect(signOf(bar(0.25), "-", 333)).toBeUndefined();
    expect(signOf(bar(0.6), "–", undefined)).toBeUndefined();
  });

  it("tells a full stop, a centred dot and a bullet apart", () => {
    const dot = (size: number, y: number) => picture(box(0.05, y, 0.05 + size, y + size));
    expect(signOf(dot(0.1, 0), ".", 270)).toBe(".");
    expect(signOf(dot(0.1, -0.02), ".", 270)).toBe(".");
    // set round the line, as the fonts of drawings and of music have it: a radical's dot, a note's
    expect(signOf(dot(0.2, -0.1), ".", 200)).toBeUndefined();
    expect(signOf(dot(0.1, -0.05), ".", 120)).toBeUndefined();
    expect(signOf(dot(0.1, 0.25), "·", 270)).toBe("·");
    expect(signOf(dot(0.4, 0.1), "·", 500)).toBe("•");
    // the ground of an icon, from side to side of its advance
    expect(signOf(dot(0.59, 0), "•", 600)).toBeUndefined();
  });

  it("gives no Latin letter, digit, accent or sign that others are drawn like", () => {
    const any = picture(box(0, 0, 0.5, 0.5));
    for (const c of ["T", "8", "´", "°", "⌉", "[", "≺", "”"])
      expect(signOf(any, c, 600), c).toBeUndefined();
    expect(signOf(any, "x", 780)).toBe("×");
    expect(signOf(any, "x", 520)).toBeUndefined();
    expect(signOf(any, "λ", 600)).toBe("λ");
    expect(signOf(any, "⩽", 600)).toBe("≤");
  });
});

describe("W-2292: the fonts it is done in", () => {
  it("reads the signs of a font without letters, and reports them", () => {
    const equals = glyph("signs", "e", "¼");
    const minus = glyph("signs", "b", "2", 833);
    const { settled, tally } = new GlyphShapes().check([equals, minus], from);
    expect(settled.get(equals.glyph)).toBe("=");
    expect(settled.get(minus.glyph)).toBe("−");
    expect(tally.read?.map((r) => `${r.text}>${r.shape}`)).toEqual(["¼>=", "2>−"]);
    expect(tally.differ).toEqual(noGlyphs().differ);
  });

  it("leaves a font that has a letter where the file says so, on later pages too", () => {
    const shapes = new GlyphShapes();
    const page = [glyph("text", "t", "T"), glyph("text", "e", "¼")];
    expect(shapes.check(page, from).settled.size).toBe(0);
    expect(shapes.check([glyph("text", "e", "¼")], from).settled.size).toBe(0);
  });

  it("leaves a face whose letters are named as others: 56−9 would read as a value (W-2305)", () => {
    // an "H" at "9", as fonts have it that number their glyphs in order of use
    outlines.H = shape(
      box(0.08, 0, 0.17, 0.7),
      box(0.55, 0, 0.64, 0.7),
      box(0.17, 0.33, 0.55, 0.41),
    );
    const shapes = new GlyphShapes();
    const minus = glyph("signs", "b", "@", 833);
    expect(shapes.check([minus, glyph("signs", "H", "9")], from).settled.size).toBe(0);
    expect(shapes.check([minus], from).settled.size).toBe(0);
    expect(new GlyphShapes().check([minus], from).settled.size).toBe(1);
  });

  it("reads a sign drawn wider than text faces draw it, but not one that could be another", () => {
    const wide = glyph("signs", "l", "5");
    const heavy = glyph("signs", "h", "5");
    const { settled } = new GlyphShapes().check([wide, heavy], from);
    expect(settled.get(wide.glyph)).toBe("<");
    expect(settled.has(heavy.glyph)).toBe(false);
  });

  it("takes a sign that faces draw alike only from a close picture", () => {
    // a square with an open side
    outlines.o = shape(box(0.1, 0, 0.7, 0.05), box(0.1, 0.55, 0.7, 0.6), box(0.1, 0, 0.15, 0.6));
    const open = glyph("signs", "o", "@", 778);
    const equals = glyph("signs", "e", "¼");
    const { settled } = new GlyphShapes().check([equals, open], from);
    expect(settled.get(equals.glyph)).toBe("=");
    expect(settled.has(open.glyph)).toBe(false);
  });

  it("leaves a mark drawn on the letter beside it, and the fonts of Indian layouts", () => {
    const wide = glyph("signs", "e", "$", 600);
    const mark = glyph("marks", "e", "$", 10);
    const { settled } = new GlyphShapes().check([wide, mark], from);
    expect(settled.get(wide.glyph)).toBe("=");
    expect(settled.has(mark.glyph)).toBe(false);
    const layout = { ...from, fontName: () => "ABCDEF+Chanakya" };
    expect(new GlyphShapes().check([glyph("signs", "e", "$", 600)], layout).settled.size).toBe(0);
  });

  it("makes no letter of a stem that is drawn only somewhat like one", () => {
    const stem = glyph("signs", "i", "s");
    const shapes = new GlyphShapes();
    expect(shapes.verdict(stem, from, true)).toEqual({ kind: "differs", shape: "ι" });
    const equals = glyph("signs", "e", "¼");
    const { settled } = shapes.check([equals, stem], from);
    expect(settled.get(equals.glyph)).toBe("=");
    expect(settled.has(stem.glyph)).toBe(false);
  });

  it("leaves a font most of whose glyphs are like nothing known: another script", () => {
    const strange = ["1", "2", "3", "4"].map((d) => glyph("script", d, d));
    const equals = glyph("script", "e", "a");
    expect(new GlyphShapes().check([...strange, equals], from).settled.size).toBe(0);
    expect(new GlyphShapes().check([equals], from).settled.size).toBe(1);
  });

  it("does not make a letter of a letter", () => {
    expect(new GlyphShapes().check([glyph("signs", "t", "k")], from).settled.size).toBe(0);
  });
});
