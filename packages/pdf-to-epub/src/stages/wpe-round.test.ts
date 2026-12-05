// WP-E round: an inset block is not right-aligned (W-39), a caption's row pieces after a tab
// gap belong to the caption (W-114), a bold label starts a caption (W-114), a rule drawn in
// pieces is one rule (W-114), a table's rows start where the tops line up (W-130), an inline
// formula left as text keeps its scripts (W-92).

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { region, stack, stats, words } from "../../test/synthetic-lines.ts";
import type { Line, PathBox } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { attachScripts, detectPageFloats, floatMetrics } from "./s16-floats.ts";
import { tableGrid } from "./s16-tables.ts";

const build = (items: Parameters<typeof stack>[0]) => {
  const lines = stack(items, { lp: 12 });
  // A full-width region: its frame is the page's margins (50 to 350).
  const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 60 } };
  return buildParagraphs({ pageIndex: 0, regions: [r], notes: [], continuesNote: false }, stats());
};

describe("W-39 an inset block is not right-aligned (WP-E)", () => {
  it("leaves a block set in from the margin, its lines at one left, unaligned (should not fire)", () => {
    // A BMC abstract: every line starts at x 120, the page's text at 50; justified to 350.
    const ps = build([
      { c: words(46), s: { x: 120, right: 350 } },
      { c: words(46, "the private sector supplies most malaria drugs"), s: { x: 120, right: 350 } },
      { c: words(46, "vendors were trained by their wholesalers here"), s: { x: 120, right: 350 } },
      { c: words(46, "and mystery shoppers posed as caretakers later"), s: { x: 120, right: 350 } },
    ]);
    expect(ps).toHaveLength(1);
    expect(ps[0]?.attrs.align).toBeUndefined();
  });

  it("still marks lines ragged on the left, flush on the right (should fire)", () => {
    const ps = build([
      { c: "Signed in the city", s: { x: 260, right: 350 } },
      { c: "on the first of May, by the", s: { x: 215, right: 350 } },
      { c: "undersigned", s: { x: 295, right: 350 } },
    ]);
    expect(ps.at(-1)?.attrs.align).toBe("right");
  });
});

const prose = (from: number, n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
  );
const rule = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0.5 },
  stroke: true,
  fill: false,
});
const cells = [0, 1, 2, 3].flatMap((r) => [
  line(`Row ${r}`, 80, 262 + 12 * r),
  line(`${r}.25`, 200, 262 + 12 * r),
  line(`${r}.50`, 300, 262 + 12 * r),
]);
const tableFloat = (caption: Line[]) => {
  const p = page(0, [...prose(0, 14, 60), ...caption, ...cells, ...prose(20, 10, 330)], {
    paths: [rule(70, 240, 280), rule(70, 252, 280), rule(70, 302, 280)],
  });
  return detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "table");
};

describe("W-114 a caption's row goes on after a tab gap (WP-E)", () => {
  it("takes the pieces right of the label into the caption (should fire)", () => {
    // "TABLE 4 | Univariate ...": three pieces on one row, a small gap between each.
    const t = tableFloat([
      line("TABLE 1", 50, 230),
      line("|", 88, 230),
      line("Results on the test set.", 96, 230),
    ]);
    expect(t?.caption?.map((l) => l.text)).toEqual(["TABLE 1", "|", "Results on the test set."]);
  });

  it("leaves a piece far along the row out (should not fire)", () => {
    const t = tableFloat([line("Table 1: Results.", 50, 230), line("p < 0.05", 300, 230)]);
    expect(t?.caption?.map((l) => l.text)).toEqual(["Table 1: Results."]);
  });
});

describe("W-92 an equation's pieces and its neighbours (WP-E)", () => {
  it("takes a piece whose ink touches the display into it (should fire)", () => {
    const eq = line("E = m c", 180, 250, { row: 250 });
    const no = line("(3)", 350, 250, { row: 250 });
    // The exponent, set as a line of its own on a row of its own, overlapping the display.
    const sup = line("2", 216, 246, { row: 246, size: 7 });
    const p = page(0, [...prose(0, 14, 60), eq, sup, no, ...prose(20, 14, 270)]);
    const e = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(e).toBeDefined();
    expect(p.lines.find((l) => l.text === "2")?.furniture).toBe("float");
    expect((e?.box.x ?? 0) + (e?.box.width ?? 0)).toBeGreaterThanOrEqual(219);
  });
});

const bold = { bold: true, italic: false, mono: false, smallCaps: false, math: false };

describe("W-114 a caption labelled by its face alone (WP-E)", () => {
  it("takes a bold 'Table 1' and plain text after it as a caption (should fire)", () => {
    const cap = line("", 50, 230, {
      runs: [
        run("Table", 50, 230, { style: bold }),
        run("1", 80, 230, { style: bold, gapBefore: "space" }),
        run("Results on the test set.", 90, 230, { gapBefore: "space" }),
      ],
    });
    expect(tableFloat([cap])?.caption?.map((l) => l.text)).toEqual([
      "Table 1 Results on the test set.",
    ]);
  });

  it("leaves 'Table 1 shows' in plain type to the text (should not fire)", () => {
    expect(tableFloat([line("Table 1 shows the results.", 50, 230)])?.caption).toBeUndefined();
  });
});

describe("W-114 a rule drawn in pieces under each column (WP-E)", () => {
  it("joins the pieces end to end into one rule across the table (should fire)", () => {
    const pieces = (y: number) => [rule(70, y, 110), rule(180, y, 100), rule(280, y, 70)];
    const p = page(
      0,
      [...prose(0, 14, 60), line("Table 1: Results.", 50, 230), ...cells, ...prose(20, 10, 330)],
      { paths: [...pieces(240), ...pieces(252), ...pieces(302)] },
    );
    const t = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "table");
    expect(t?.box.x).toBeLessThanOrEqual(71);
    expect((t?.box.x ?? 0) + (t?.box.width ?? 0)).toBeGreaterThanOrEqual(349);
  });
});

describe("W-130 a row starts where the tops line up across the columns (WP-E)", () => {
  // A first column that only groups rows ("Conventional"), wrapped cells in the others.
  const cell = (text: string, x: number, y: number) => line(text, x, y, { row: y });
  const lines = [
    cell("Group", 60, 100),
    cell("Kind", 130, 100),
    cell("Use", 200, 100),
    cell("Rate", 270, 100),
    cell("Conventional", 60, 115),
    cell("X-ray", 130, 115),
    cell("Screening", 200, 115),
    cell("12%", 270, 115),
    cell("waves", 130, 127),
    cell("Ultrasound", 130, 139),
    cell("Diagnostic", 200, 139),
    cell("40%", 270, 139),
    cell("and more", 200, 151),
  ];
  const box = { x: 55, y: 88, width: 260, height: 70 };

  it("starts a row at a line whose columns mostly start a cell (should fire)", () => {
    const g = tableGrid(
      page(
        0,
        lines.map((l) => ({ ...l, float: "t" })),
      ),
      "t",
      box,
      10,
    );
    expect(g?.rows).toHaveLength(3);
    expect(g?.rows[2]?.map((c) => c.lines.map((l) => l.text).join(" "))).toEqual([
      "",
      "Ultrasound",
      "Diagnostic and more",
      "40%",
    ]);
  });

  it("keeps a wrapped cell's lower-case lines in its row (should not fire)", () => {
    const g = tableGrid(
      page(
        0,
        lines.map((l) => ({ ...l, float: "t" })),
      ),
      "t",
      box,
      10,
    );
    expect(g?.rows[1]?.[1]?.lines.map((l) => l.text)).toEqual(["X-ray", "waves"]);
  });
});

describe("W-92 an inline formula left as text keeps its scripts (WP-E)", () => {
  const setUp = (top: Line) => {
    const p = page(0, [...prose(0, 14, 60), line("Di", 200, 250, { row: 250 }), top]);
    const [di, over] = p.lines.slice(-2) as [Line, Line];
    attachScripts(p, [di, over], { ...floatMetrics([p]), smallSize: 8 });
    return { p, di, over };
  };

  it("puts a lone exponent back on the piece it rides on (should fire)", () => {
    // "N(D) <- sqrt(sum Di^2)" in an algorithm's step: the "2" was a line of its own over "Di".
    const { p, di, over } = setUp(line("2", 211, 246, { row: 246, size: 7 }));
    expect(p.lines.includes(over)).toBe(false);
    expect(di.text).toBe("Di2");
    expect(di.runs.at(-1)?.script).toBe("sup");
  });

  it("leaves a full-size piece where it is (should not fire)", () => {
    const { p, over } = setUp(line("x", 211, 246, { row: 246 }));
    expect(p.lines.includes(over)).toBe(true);
  });
});
