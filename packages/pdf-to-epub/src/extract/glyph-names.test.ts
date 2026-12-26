import { describe, expect, it } from "vitest";
import { type GlyphEvidence, GlyphShapes, isNearer } from "./glyph-decision.ts";
import { glyphPicture } from "./glyph-pictures.ts";

type Box = [x0: number, y0: number, x1: number, y1: number];
const shape = (...boxes: Box[]) =>
  boxes.flatMap(([a, b, c, d]) => [0, a, b, 1, c, b, 1, c, d, 1, a, d, 4]);
const outlines: Record<string, number[]> = {
  dash: shape([0, 0.22, 0.5, 0.27]),
  colon: shape([0.08, 0, 0.18, 0.1], [0.08, 0.36, 0.18, 0.46]),
  equals: shape([0.05, 0.18, 0.52, 0.25], [0.05, 0.36, 0.52, 0.43]),
  T: shape([0.24, 0, 0.34, 0.61], [0.02, 0.61, 0.56, 0.69]),
  one: shape([0.24, 0, 0.33, 0.69], [0.1, 0.55, 0.24, 0.62], [0.1, 0, 0.47, 0.06]),
  // a plain stem: "l" and "I" of a font without serifs
  stem: shape([0.08, 0, 0.17, 0.7]),
  // a block with a hole, like no character
  block: shape([0, -0.2, 0.9, 0.9], [0.3, 0.6, 0.6, 0.2]),
  // two stems joined by bars: a joined letter that has no reference
  joined: shape(
    [0.1, 0, 0.16, 0.7],
    [0.4, 0, 0.46, 0.6],
    [0, 0.4, 0.6, 0.45],
    [0.1, 0.66, 0.4, 0.7],
  ),
};
const names: Record<number, string> = {
  1: "endash",
  2: "colon",
  3: "equal",
  4: "T",
  5: "f_t",
  6: "one",
  7: "g17",
  8: "l",
};
const from = {
  outline: (_: string, drawn: string) => outlines[drawn],
  fontName: () => "ABCDEF+Text",
  glyphName: (_: string, code: number) => names[code],
};
const glyph = (drawn: string, code: number, text: string): GlyphEvidence => ({
  glyph: {},
  font: "text",
  drawn,
  code,
  given: text,
  text,
  uses: 1,
});
const read = (...glyphs: GlyphEvidence[]) => {
  const { settled } = new GlyphShapes().check(glyphs, from);
  return glyphs.map((g) => settled.get(g.glyph));
};

describe("W-2294: a glyph whose name and shape agree against its text", () => {
  it("takes the name where the shape bears it out", () => {
    expect(read(glyph("dash", 1, "3"), glyph("T", 4, "T"))).toEqual(["–", undefined]);
  });

  it("keeps the text where the shape is not the named one, or the name says nothing", () => {
    expect(read(glyph("T", 1, "3"), glyph("T", 4, "T"))).toEqual([undefined, undefined]);
    expect(read(glyph("dash", 7, "3"), glyph("T", 4, "T"))).toEqual([undefined, undefined]);
  });

  it("keeps the text where the shape is unclear, whatever the name says", () => {
    // like nothing known
    expect(read(glyph("block", 1, "3"), glyph("T", 4, "T"))).toEqual([undefined, undefined]);
    expect(read(glyph("block", 6, "x"), glyph("T", 4, "T"))).toEqual([undefined, undefined]);
    // like the name and like the text
    expect(read(glyph("stem", 8, "I"), glyph("T", 4, "T"))).toEqual([undefined, undefined]);
    // joined letters, with too few names proved
    const two = [glyph("dash", 1, "3"), glyph("colon", 2, "k")];
    expect(read(...two, glyph("joined", 5, "v"))).toEqual(["–", ":", undefined]);
  });

  it("never makes one digit another", () => {
    const one = () => glyphPicture(outlines.one) as Float32Array;
    expect(isNearer(one, "1", "8")).toBe(true);
    expect(read(glyph("one", 6, "8"), glyph("one", 6, "k"))).toEqual([undefined, "1"]);
  });

  it("leaves a sign and its mirror image, and signs drawn alike, to the context", () => {
    const dash = () => glyphPicture(outlines.dash) as Float32Array;
    expect(isNearer(dash, "–", "3")).toBe(true);
    expect(isNearer(dash, "–", "-")).toBe(false);
    expect(isNearer(dash, "(", ")")).toBe(false);
  });

  it("reads joined letters with no known shape once the file's names have proved right", () => {
    const joined = glyph("joined", 5, "v");
    expect(read(joined)).toEqual([undefined]);
    const proof = [glyph("dash", 1, "3"), glyph("colon", 2, "k"), glyph("equals", 3, "9")];
    expect(read(...proof, joined)).toEqual(["–", ":", "=", "ft"]);
  });
});
