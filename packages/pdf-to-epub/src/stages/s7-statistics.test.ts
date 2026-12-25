import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLayout } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";
import { computeBookStats } from "./s7-statistics.ts";

/**
 * A page of paragraphs of `para` lines: the first line indented by `indent`, the last short,
 * lines `lp` apart and paragraphs `pp` apart.
 */
function prosePage(
  index: number,
  o: {
    left?: number;
    indent?: number;
    lp?: number;
    pp?: number;
    para?: number;
    paras?: number;
    width?: number;
  } = {},
): PageLayout {
  const { left = 60, indent = 15, lp = 14, pp = lp, para = 5, paras = 5, width = 300 } = o;
  const lines: Line[] = [];
  let y = 80;
  for (let p = 0; p < paras; p++) {
    for (let k = 0; k < para; k++) {
      const x = k === 0 ? left + indent : left;
      const w = k === para - 1 ? width * 0.4 : width - (x - left);
      lines.push(line(bodyText(index, p * para + k), x, y, { width: w }));
      y += k === para - 1 ? pp : lp;
    }
  }
  return orderPage(page(index, lines));
}

describe("S7 book statistics", () => {
  it("finds B, LP, the margin and the indent on odd and even pages (W-28…W-31)", () => {
    const layouts = Array.from({ length: 6 }, (_, i) => prosePage(i, { left: i % 2 ? 50 : 70 }));
    const s = computeBookStats(layouts);
    expect(s.bodySize).toBe(10);
    expect(s.linePitch).toBe(14);
    expect(s.spaced).toBe(false);
    expect(s.odd.left).toBe(70);
    expect(s.even.left).toBe(50);
    expect(s.odd.indent).toBe(85);
    expect(s.even.indent).toBe(65);
    expect(s.odd.right).toBeCloseTo(370);
    expect(s.odd.width).toBeCloseTo(300);
  });

  it("flags blank space between paragraphs as spaced (W-29 step 5)", () => {
    const layouts = Array.from({ length: 4 }, (_, i) => prosePage(i, { indent: 0, pp: 24 }));
    const s = computeBookStats(layouts);
    expect(s.linePitch).toBe(14);
    expect(s.paraPitch).toBe(24);
    expect(s.spaced).toBe(true);
    expect(s.odd.indent).toBeUndefined();
  });

  it("caps PP at PARA_FACTOR × LP, and swaps when most paragraphs are one line (step 4)", () => {
    const wide = computeBookStats([prosePage(0, { pp: 28, para: 3, paras: 10 })]);
    expect(wide.paraPitch).toBeCloseTo(1.8 * 14);
    // Dialogue: one-line paragraphs 20 apart, a few two-line ones at 14.
    const lines: Line[] = [];
    let y = 60;
    for (let k = 0; k < 30; k++) {
      lines.push(line(bodyText(0, k, 30), 60, y));
      y += k % 3 === 0 ? 14 : 20;
    }
    const s = computeBookStats([orderPage(page(0, lines))]);
    expect(s.linePitch).toBe(14);
    expect(s.paraPitch).toBe(20);
  });

  it("is not indented when the indent is wider than INDENT_MAX_EM (W-30 step 3)", () => {
    const s = computeBookStats([prosePage(0, { indent: 60 }), prosePage(1, { indent: 60 })]);
    expect(s.odd.indent).toBeUndefined();
  });

  it("gives a page with its own margin an override (W-32)", () => {
    const layouts = [
      ...Array.from({ length: 6 }, (_, i) => prosePage(i)),
      prosePage(6, { left: 120, width: 200 }),
    ];
    const s = computeBookStats(layouts);
    expect(Object.keys(s.pages)).toEqual(["6"]);
    expect(s.pages[6]?.left).toBe(120);
    expect(s.pages[6]?.indent).toBe(135);
  });

  it("keeps the book margin on a page set mostly as indented verse (W-32, KOReader review)", () => {
    const lines: Line[] = [];
    let y = 80;
    for (let k = 0; k < 3; k++, y += 14)
      lines.push(line(bodyText(9, k), k === 0 ? 75 : 60, y, { width: k === 0 ? 285 : 300 }));
    for (let k = 0; k < 16; k++, y += 14)
      lines.push(line(bodyText(9, 10 + k), k % 2 ? 105 : 90, y, { width: 180 }));
    const layouts = [
      ...Array.from({ length: 6 }, (_, i) => prosePage(i)),
      orderPage(page(6, lines)),
    ];
    expect(computeBookStats(layouts).pages[6]).toBeUndefined();
  });

  it("takes no first-line indent from notes set with a hanging indent (W-800, WP-AN)", () => {
    // An unindented book (paragraphs spaced) with pages of endnotes: each note's full first
    // line at the margin, a full turnover line 12 pt in, then the next note at the margin; and
    // a short one-line note after every second one.
    const notes = (index: number): PageLayout => {
      const lines: Line[] = [];
      let y = 80;
      for (let n = 0; n < 8; n++, y += 28) {
        lines.push(line(bodyText(index, n * 3), 60, y, { width: 300 }));
        lines.push(line(bodyText(index, n * 3 + 1), 72, y + 14, { width: 288 }));
        if (n % 2) {
          y += 14;
          lines.push(line(bodyText(index, n * 3 + 2, 30), 60, y + 14, { width: 150 }));
        }
      }
      return orderPage(page(index, lines));
    };
    const layouts = [
      ...Array.from({ length: 4 }, (_, i) => prosePage(i, { indent: 0, pp: 24 })),
      ...Array.from({ length: 4 }, (_, i) => notes(4 + i)),
    ];
    expect(computeBookStats(layouts).odd.indent).toBeUndefined();
  });

  it("leaves drop caps and the lines beside them out (W-107 effects)", () => {
    const layouts = Array.from({ length: 3 }, (_, i) => prosePage(i));
    const first = layouts[0]?.regions[0]?.lines[0] as Line;
    first.dropcap = true;
    first.runs = [{ ...(first.runs[0] as Line["runs"][0]), text: "T", size: 40 }, ...first.runs];
    expect(computeBookStats(layouts).bodySize).toBe(10);
  });
});

describe("W-1890, W-1892 the text of panels", () => {
  const layout = (body: number, aside: number): PageLayout => {
    const own = Array.from({ length: body }, (_, i) =>
      line(bodyText(0, i, 80), 50, 100 + 12 * i, { width: 400 }),
    );
    const panel = Array.from({ length: aside }, (_, i) => ({
      ...line(bodyText(1, i, 16), 480, 100 + 12 * i, { width: 80 }),
      row: 100 + i,
      panel: true as const,
    }));
    return orderPage(page(0, [...own, ...panel]));
  };

  it("does not move the book's margins", () => {
    const { odd, bodySize, linePitch } = computeBookStats([layout(30, 0)]);
    expect(computeBookStats([layout(30, 14)])).toMatchObject({ odd, bodySize, linePitch });
  });

  it("counts in a book that is mostly panels", () => {
    expect(computeBookStats([layout(4, 20)])).not.toEqual(computeBookStats([layout(4, 0)]));
  });
});
