import { describe, expect, it } from "vitest";
import { EQUATION_LAYOUTS } from "../../test/equation-layouts.ts";
import type { FloatRegion, PageLines } from "../types.ts";
import { equationsAsMathml } from "./equations.ts";

function page(): PageLines {
  const fraction = EQUATION_LAYOUTS.fraction?.layout ?? { glyphs: [], rules: [] };
  return {
    index: 0,
    width: 600,
    height: 800,
    lines: [],
    rotated: [],
    images: [],
    links: [],
    triage: {} as PageLines["triage"],
    fonts: {},
    paths: fraction.rules.map((r) => ({
      box: { x: r.x0, y: r.y - r.thickness / 2, width: r.x1 - r.x0, height: r.thickness },
      stroke: false,
      fill: true,
    })),
    mathGlyphs: structuredClone(fraction.glyphs),
  };
}

const float = (kind: FloatRegion["kind"], box: FloatRegion["box"]): FloatRegion => ({
  id: `float-p1-${kind}`,
  pageIndex: 0,
  kind,
  box,
  text: "",
});

describe("W-1611 equation floats read as MathML", () => {
  it("sets MathML on an equation float, counts it, and drops the glyph boxes", () => {
    const pages = [page()];
    const eq = float("equation", { x: 5, y: 10, width: 35, height: 30 });
    expect(equationsAsMathml(pages, [eq])).toEqual({ "W-1611": 1 });
    expect(eq.mathml).toContain("<mfrac>");
    expect(pages[0]?.mathGlyphs).toBeUndefined();
  });

  it("leaves figures, and equations with nothing read inside, as pictures", () => {
    const fig = float("figure", { x: 5, y: 10, width: 35, height: 30 });
    const empty = float("equation", { x: 300, y: 300, width: 50, height: 20 });
    expect(equationsAsMathml([page()], [fig, empty])).toEqual({});
    expect(fig.mathml).toBeUndefined();
    expect(empty.mathml).toBeUndefined();
  });

  it("reads only the glyphs and rules inside the region", () => {
    // the bar and numerator, not the denominator: the reading has no fraction to write
    const cut = float("equation", { x: 5, y: 10, width: 35, height: 15 });
    equationsAsMathml([page()], [cut]);
    expect(cut.mathml ?? "").not.toContain("<mfrac>");
  });
});
