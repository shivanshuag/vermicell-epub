// W-1611: display equations written as MathML, read from the glyphs and rules the PDF draws
// inside each equation float (`ConvertOptions.mathml`). An equation whose reading is unsure keeps
// its picture.

import { layoutIn, mathRules } from "../extract/math-glyphs.ts";
import type { FloatRegion, PageLines } from "../types.ts";
import { equationMathml } from "./equation-mathml.ts";

/**
 * Sets `mathml` on each equation float whose glyphs read surely, then drops the pages' glyph
 * boxes (they are needed nowhere else). Returns the rules counted: W-1611, the equations written
 * as MathML.
 */
export function equationsAsMathml(
  pages: PageLines[],
  floats: FloatRegion[],
): Record<string, number> {
  const byIndex = new Map(pages.map((p) => [p.index, p]));
  const rules = new Map<number, ReturnType<typeof mathRules>>();
  let made = 0;
  for (const f of floats) {
    if (f.kind !== "equation") continue;
    const page = byIndex.get(f.pageIndex);
    if (!page?.mathGlyphs) continue;
    let pageRules = rules.get(page.index);
    if (!pageRules) {
      pageRules = mathRules(page.paths);
      rules.set(page.index, pageRules);
    }
    const layout = layoutIn(page.mathGlyphs, pageRules, f.box);
    if (!layout.glyphs.length) continue;
    const { mathml } = equationMathml(layout);
    if (!mathml) continue;
    f.mathml = mathml;
    made++;
  }
  for (const page of pages) delete page.mathGlyphs;
  return made ? { "W-1611": made } : {};
}
