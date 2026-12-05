// WP-M round: a line holding tall inline maths keeps its paragraph together (W-36 a).
import { describe, expect, it } from "vitest";
import { full, region, short, stack, stats, words } from "../../test/synthetic-lines.ts";
import type { PageZones } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";

const zonesOf = (lines: ReturnType<typeof stack>): PageZones => ({
  pageIndex: 0,
  regions: [region(lines)],
  notes: [],
  continuesNote: false,
});

describe("W-36 (a) the step around tall inline maths (WP-M)", () => {
  // TeX opens the step above a line holding an integral with limits ("λ ∫₀ᵈ cosh(ϕ)dx"): its
  // ink reaches 7 pt higher than the line above's, and the step is 7 pt wider than LP.
  const lines = (raise: number) => {
    const ls = stack([full(words(60)), full(words(60)), full(words(60)), short("the end.")]);
    for (const [k, l] of ls.entries()) {
      if (k < 2) continue;
      l.baseline += 7;
      l.box.y += 7;
      for (const r of l.runs) {
        r.baseline += 7;
        r.y += 7;
      }
    }
    const tall = ls[2];
    if (tall) {
      tall.box.y -= raise;
      tall.box.height += raise;
    }
    return ls;
  };

  it("keeps the paragraph when the wider step is the tall line's own ink", () => {
    expect(buildParagraphs(zonesOf(lines(7)), stats())).toHaveLength(1);
  });

  it("still splits at the same step between lines of plain text (should fire)", () => {
    expect(buildParagraphs(zonesOf(lines(0)), stats())).toHaveLength(2);
  });
});

describe("W-36 (h) guard: a denominator on a line of its own (WP-M)", () => {
  // "… the probability is 6 . Now why is the" with "21" set 8 pt under it, inside its width,
  // and the paragraph going on a line pitch under that row. LP is 12.
  const lines = (step: number) => {
    const next = step < 12 ? 136 : 124 + step + 12;
    return stack([
      full(words(60)),
      full(words(60)),
      full(words(60)),
      { c: "21", s: { x: 250, y: 124 + step } },
      { c: words(60), s: { right: 350, y: next } },
      { c: "the end.", s: { y: next + 12 } },
    ]);
  };

  it("keeps the piece and the line after it in the paragraph", () => {
    expect(buildParagraphs(zonesOf(lines(8)), stats())).toHaveLength(1);
  });

  it("still splits at a short piece a full line pitch under (should fire)", () => {
    expect(buildParagraphs(zonesOf(lines(12)), stats()).length).toBeGreaterThan(1);
  });
});
