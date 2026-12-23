import { describe, expect, it } from "vitest";
import type { PathBox } from "../types.ts";
import { glyphPageWanted, layoutIn, type MathOps, mathGlyphs, mathRules } from "./math-glyphs.ts";

// Operator codes as a stand-in for pdf.js's OPS: the walk only compares them.
const OPS: MathOps = {
  save: 1,
  restore: 2,
  transform: 3,
  paintFormXObjectBegin: 4,
  paintFormXObjectEnd: 5,
  beginGroup: 6,
  endGroup: 7,
  beginText: 8,
  setTextMatrix: 9,
  moveText: 10,
  setLeadingMoveText: 11,
  setLeading: 12,
  nextLine: 13,
  setFont: 14,
  setCharSpacing: 15,
  setWordSpacing: 16,
  setHScale: 17,
  setTextRise: 18,
  showText: 19,
  showSpacedText: 20,
  nextLineShowText: 21,
  nextLineSetSpacingShowText: 22,
};

/** A page 800pt high, drawn y up as PDFs are: the viewport turns it y down. */
const VT: [number, number, number, number, number, number] = [1, 0, 0, -1, 0, 800];

const glyph = (unicode: string, width: number, code?: number, isSpace = false) => ({
  unicode,
  width,
  isSpace,
  ...(code === undefined ? {} : { originalCharCode: code }),
});

const round = (v: number) => Math.round(v * 1000) / 1000;

/** The glyphs the walk reads, positions to a thousandth of a point. */
function walk(ops: Array<[number, unknown[]]>, fonts: Record<string, string>) {
  return mathGlyphs(
    OPS,
    { fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1]) },
    VT,
    (id) => ({ name: fonts[id] ?? "" }),
  ).map((g) => ({
    ...g,
    x0: round(g.x0),
    x1: round(g.x1),
    baseline: round(g.baseline),
    size: round(g.size),
  }));
}

describe("W-1730 each glyph's own box from the operator list", () => {
  it("places glyphs by the text matrix, advance by advance", () => {
    const gs = walk(
      [
        [OPS.beginText, []],
        [OPS.setFont, ["f1", 10]],
        [OPS.setTextMatrix, [1, 0, 0, 1, 100, 700]],
        [OPS.showText, [[glyph("x", 572), -500, glyph("y", 490)]]],
      ],
      { f1: "ABCDEF+CMMI10" },
    );
    expect(gs).toEqual([
      { x0: 100, x1: 105.72, baseline: 100, size: 10, font: "CMMI10", text: "x" },
      { x0: 110.72, x1: 115.62, baseline: 100, size: 10, font: "CMMI10", text: "y" },
    ]);
  });

  it("scales size and position by the drawing's transform and the text rise", () => {
    const [g] = walk(
      [
        [OPS.save, []],
        [OPS.transform, [2, 0, 0, 2, 0, 0]],
        [OPS.beginText, []],
        [OPS.setFont, ["f1", 5]],
        [OPS.setTextRise, [3]],
        [OPS.moveText, [10, 300]],
        [OPS.showText, [[glyph("a", 500)]]],
        [OPS.restore, []],
      ],
      { f1: "CMR10" },
    );
    expect(g).toEqual({ x0: 20, x1: 25, baseline: 194, size: 10, font: "CMR10", text: "a" });
  });

  it("names cmex glyphs by their codes, with no text", () => {
    const gs = walk(
      [
        [OPS.beginText, []],
        [OPS.setFont, ["ex", 10]],
        [OPS.showText, [[glyph("X", 1444, 88), glyph("(", 458, 0)]]],
      ],
      { ex: "ABCDEF+CMEX10" },
    );
    expect(gs.map((g) => [g.text, g.name])).toEqual([
      ["", "summationdisplay"],
      ["", "parenleftbig"],
    ]);
  });

  it("names cmsy's negation slash and \\mapsto's bar", () => {
    const gs = walk(
      [
        [OPS.beginText, []],
        [OPS.setFont, ["sy", 10]],
        [OPS.showText, [[glyph("6", 0, 0x36), glyph("7", 0, 0x37), glyph("∈", 667, 0x32)]]],
      ],
      { sy: "CMSY10" },
    );
    expect(gs.map((g) => g.name ?? g.text)).toEqual(["negationslash", "mapstochar", "∈"]);
  });

  it("keeps a letter drawn at the space's code, and leaves real spaces out", () => {
    const gs = walk(
      [
        [OPS.beginText, []],
        [OPS.setFont, ["mi", 10]],
        [OPS.showText, [[glyph("ψ", 651, 32, true), glyph(" ", 333, 32, true), glyph("x", 572)]]],
      ],
      { mi: "CMMI10" },
    );
    expect(gs.map((g) => g.text)).toEqual(["ψ", "x"]);
  });

  it("splits a ligature into its letters", () => {
    const gs = walk(
      [
        [OPS.beginText, []],
        [OPS.setFont, ["r", 10]],
        [OPS.showText, [[glyph("ff", 600)]]],
      ],
      { r: "CMR10" },
    );
    expect(gs.map((g) => [g.text, g.x0, g.x1])).toEqual([
      ["f", 0, 3],
      ["f", 3, 6],
    ]);
  });

  it("keeps a turned glyph as one with no character, so its equation keeps its picture", () => {
    const [g] = walk(
      [
        [OPS.beginText, []],
        [OPS.setFont, ["r", 10]],
        [OPS.setTextMatrix, [0, 1, -1, 0, 100, 100]],
        [OPS.showText, [[glyph("a", 500)]]],
      ],
      { r: "CMR10" },
    );
    expect(g?.text).toBe("");
    expect(g?.name).toBeUndefined();
  });
});

describe("W-1730 rules and an equation's region", () => {
  const path = (x: number, y: number, width: number, height: number): PathBox => ({
    box: { x, y, width, height },
    stroke: false,
    fill: true,
  });

  it("keeps thin horizontal paths as rules", () => {
    expect(
      mathRules([path(10, 50, 40, 0.4), path(10, 60, 40, 12), path(10, 70, 0.5, 0.4)]),
    ).toEqual([{ x0: 10, x1: 50, y: 50.2, thickness: 0.4 }]);
  });

  it("takes the glyphs and rules whose middle is inside the region", () => {
    const inside = { text: "a", x0: 12, x1: 17, baseline: 30, size: 10, font: "CMMI10" };
    const outside = { ...inside, x0: 80, x1: 85 };
    const rule = { x0: 10, x1: 40, y: 25, thickness: 0.4 };
    const far = { ...rule, y: 90 };
    expect(
      layoutIn([inside, outside], [rule, far], { x: 10, y: 15, width: 40, height: 20 }),
    ).toEqual({ glyphs: [inside], rules: [rule] });
  });

  it("takes a radical sign hanging below its baseline, but not a rule reaching outside", () => {
    const root = { text: "√", x0: 12, x1: 17, baseline: 12, size: 10, font: "CMSY10" };
    const long = { x0: 0, x1: 40, y: 25, thickness: 0.4 };
    expect(layoutIn([root], [long], { x: 10, y: 15, width: 40, height: 20 })).toEqual({
      glyphs: [root],
      rules: [],
    });
  });

  it("walks a page's glyphs only for maths with a thin level rule", () => {
    const item = (text: string, font: string) =>
      ({ text, font, x: 0, y: 0, width: 5, height: 10, baseline: 8, size: 10 }) as never;
    const fonts = { f: { name: "ABCDEF+CMMI10" }, g: { name: "Times-Roman" } } as never;
    const bar = [path(10, 50, 40, 0.4)];
    const isMath = (n: string) => /CMMI/.test(n);
    expect(glyphPageWanted([item("x", "f")], fonts, bar, isMath)).toBe(true);
    expect(glyphPageWanted([item("x", "f")], fonts, [], isMath)).toBe(false);
    expect(glyphPageWanted([item("words", "g")], fonts, bar, isMath)).toBe(false);
    expect(glyphPageWanted([item("a ≤ b", "g")], fonts, bar, isMath)).toBe(true);
  });
});
