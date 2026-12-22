import { describe, expect, it } from "vitest";
import { EQUATION_LAYOUTS } from "../../test/equation-layouts.ts";
import type { EquationLayout } from "./equation-layout.ts";
import { equationMathml } from "./equation-mathml.ts";
import { mathmlCanonical } from "./mathml-reading.ts";

const layout = (name: string): EquationLayout => {
  const found = EQUATION_LAYOUTS[name];
  if (!found) throw new Error(`no layout ${name}`);
  return structuredClone(found.layout);
};
/** The MathML inside <math>, or null when the equation keeps its picture. */
const body = (l: EquationLayout) =>
  equationMathml(l)
    .mathml?.replace(/^<math [^>]*>/, "")
    .replace(/<\/math>$/, "") ?? null;

describe("W-1611 display equations as MathML, read from the PDF's glyphs", () => {
  it("writes each typeset equation, and every one reads back as its reading", () => {
    for (const [name, { layout: l }] of Object.entries(EQUATION_LAYOUTS)) {
      const out = equationMathml(structuredClone(l));
      expect(out.doubts, name).toEqual([]);
      expect(out.mathml, name).toMatch(
        /^<math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML" display="block">.*<\/math>$/,
      );
      expect(mathmlCanonical(out.mathml ?? ""), name).toBe(out.canonical);
    }
  });

  it("finds a fraction from its bar", () => {
    expect(body(layout("fraction"))).toBe(
      "<mfrac><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mi>c</mi></mfrac>",
    );
  });

  it("finds sub- and superscripts from size and height", () => {
    expect(body(layout("scripts"))).toBe(
      "<mrow><msubsup><mi>x</mi><mi>i</mi><mn>2</mn></msubsup><mo>+</mo><msub><mi>y</mi><mi>j</mi></msub></mrow>",
    );
  });

  it("finds roots, with an index", () => {
    expect(body(layout("root"))).toBe(
      "<mrow><msqrt><mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow></msqrt><mo>=</mo><mroot><mi>y</mi><mn>3</mn></mroot></mrow>",
    );
  });

  it("puts accents over what they sit on", () => {
    expect(body(layout("accent"))).toBe(
      '<mrow><mover accent="true"><mi>x</mi><mo>^</mo></mover><mo>+</mo><mover accent="true"><mi>y</mi><mo>¯</mo></mover></mrow>',
    );
  });

  it("reads a big operator's limits, from cmex's glyph name", () => {
    expect(body(layout("sum"))).toBe(
      '<mrow><munderover><mo movablelimits="false">∑</mo><mrow><mi>k</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><mi>k</mi></mrow>',
    );
  });

  it("splits aligned lines at the relation set at the same place", () => {
    const ml = body(layout("aligned")) ?? "";
    expect(ml).toMatch(/^<mtable [^>]*columnalign="right left"/);
    expect(ml.match(/<mtr>/g)).toHaveLength(2);
    expect(ml).toContain("<mo>=</mo><msup><mi>x</mi><mn>2</mn></msup>");
    expect(ml).toContain("<mo>=</mo><mi>x</mi><mo>⋅</mo><mi>x</mi>");
  });

  it("writes a matrix and cases as tables between their brackets", () => {
    const matrix = body(layout("matrix")) ?? "";
    expect(matrix).toMatch(/stretchy="true"[^>]*>\(<\/mo><mtable /);
    expect(matrix.match(/<mtd /g)).toHaveLength(4);
    const cases = body(layout("cases")) ?? "";
    expect(cases).toMatch(/stretchy="true"[^>]*>\{<\/mo><mtable /);
    expect(cases).toContain("<mi>x</mi><mo>≥</mo><mn>0</mn>");
    expect(cases).toContain("<mo>−</mo><mi>x</mi>");
  });

  it("tells TeX's two phis apart by their widths", () => {
    expect(body(layout("greek"))).toBe("<mrow><mi>ϕ</mi><mo>+</mo><mi>φ</mi></mrow>");
  });

  it("joins a negation slash with the relation under it", () => {
    const ml = body(layout("negation")) ?? "";
    expect(ml).toContain("<mo>≠</mo>");
    expect(ml).toContain("<mo>∉</mo>");
  });

  it("joins a long arrow drawn in two pieces", () => {
    expect(body(layout("arrow"))).toBe("<mrow><mi>x</mi><mo>⟶</mo><mi>y</mi></mrow>");
  });

  it("writes a font's letter style as its own characters", () => {
    expect(body(layout("blackboard"))).toBe("<mrow><mi>x</mi><mo>∈</mo><mi>ℝ</mi></mrow>");
  });

  it("keeps the picture when a glyph has no character", () => {
    const l = layout("fraction");
    const first = l.glyphs[0];
    if (first) first.text = "";
    const out = equationMathml(l);
    expect(out.mathml).toBeNull();
    expect(out.doubts).toContain("glyph-without-character");
  });

  it("keeps the picture of an unknown cmex glyph", () => {
    const l = layout("sum");
    const op = l.glyphs.find((g) => g.name === "summationdisplay");
    if (op) op.name = "notacmexglyph";
    expect(equationMathml(l).mathml).toBeNull();
  });

  it("keeps the picture of an empty region", () => {
    const out = equationMathml({ glyphs: [], rules: [] });
    expect(out.mathml).toBeNull();
    expect(out.doubts).toContain("empty");
  });

  it("reads the same at any print size", () => {
    const l = layout("root");
    const scaled: EquationLayout = {
      glyphs: l.glyphs.map((g) => ({
        ...g,
        x0: g.x0 * 1.5,
        x1: g.x1 * 1.5,
        baseline: g.baseline * 1.5,
        size: g.size * 1.5,
      })),
      rules: l.rules.map((r) => ({
        x0: r.x0 * 1.5,
        x1: r.x1 * 1.5,
        y: r.y * 1.5,
        thickness: r.thickness * 1.5,
      })),
    };
    expect(body(scaled)).toBe(body(layout("root")));
  });

  it("gives the same MathML every time", () => {
    expect(equationMathml(layout("matrix"))).toEqual(equationMathml(layout("matrix")));
  });
});
