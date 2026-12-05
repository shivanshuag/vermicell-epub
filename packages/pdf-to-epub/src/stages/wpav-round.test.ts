// WP-AV round: regressions of WP-AQ. A small caption set on the body's line grid lost its
// later lines to the text beside it; a table drawn as shaded cell blocks became a picture; an
// axis title under a row of tick labels was taken for a chart title's last line.

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Block, FigureBlock, Line, PageLines, PathBox } from "../types.ts";
import { inlineText } from "./s11-inline-styles.ts";
import { detectPageFloats, floatMetrics, placeFloats, tiledCells } from "./s16-floats.ts";

const rect = (x: number, y: number, width: number, height: number, fill = true): PathBox => ({
  box: { x, y, width, height },
  fill,
  stroke: !fill,
});
/** Six bars standing on y = 360, 25 pt apart, from x = 100. */
const bars = (): PathBox[] =>
  Array.from({ length: 6 }, (_, k) => rect(100 + 25 * k, 290 + 5 * k, 20, 70 - 5 * k));
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));

describe("W-940 a small caption on the body's line grid", () => {
  // 12 pt body text 15 pt apart; a 9 pt caption whose lines are 15 pt apart too.
  const body = (y: number, n: number): Line[] =>
    Array.from({ length: n }, (_, k) =>
      line(bodyText(0, k, 60).padEnd(60, "x"), 50, y + 15 * k, { size: 12, width: 330 }),
    );
  const caption = (step: number) => [
    line("Figure 2. Growth of the plants in the first", 100, 380, { size: 9, width: 160 }),
    line("season, measured every week from sowing", 100, 380 + step, { size: 9, width: 160 }),
    line("to the harvest of the last plot.", 100, 380 + 2 * step, { size: 9, width: 120 }),
  ];
  const run = (step: number) => {
    const p = page(0, [...caption(step), ...body(460, 20)], { height: 842, paths: bars() });
    floatsOf(p);
    return p.lines.filter((l) => l.caption).length;
  };
  it("keeps all its lines when they are one body line pitch apart (should fire)", () => {
    expect(run(15)).toBe(3);
  });
  it("does not run a caption in body type on through double-spaced text (should not fire)", () => {
    // 10 pt text 22 pt apart; a paragraph that starts "Table 2.3 lists" reads as a caption
    const lines = [
      line("Table 2.3 lists the risks in each case, with the standard", 50, 380, { width: 330 }),
      line("errors in brackets, and the parameters that reach them in", 50, 402, { width: 330 }),
      line("the same manner as in the first table of this section.", 50, 424, { width: 300 }),
      ...Array.from({ length: 12 }, (_, k) =>
        line(bodyText(0, k, 60).padEnd(60, "x"), 50, 460 + 22 * k, { width: 330 }),
      ),
    ];
    const p = page(0, lines, { height: 842, paths: bars() });
    floatsOf(p);
    expect(p.lines.filter((l) => l.caption).length).toBeLessThanOrEqual(1);
  });
  it("still ends it at a gap wider than both its own and the body's pitch (should not fire)", () => {
    expect(run(24)).toBe(1);
  });
});

describe("W-941 a table drawn as shaded cell blocks", () => {
  const thin = 0.5;
  const grid = (cols: number[], rows: number[]) =>
    rows
      .slice(0, -1)
      .flatMap((y, r) =>
        cols
          .slice(0, -1)
          .map((x, c) => rect(x, y, (cols[c + 1] as number) - x, (rows[r + 1] as number) - y)),
      );
  it("knows fills that tile three columns and four rows (should fire)", () => {
    expect(tiledCells(grid([60, 380, 456, 545], [80, 120, 320, 480, 720]), thin)).toBe(true);
  });
  it("leaves boxes of a diagram that stand apart (should not fire)", () => {
    const apart = Array.from({ length: 9 }, (_, k) =>
      rect(60 + 100 * (k % 3), 200 + 40 * Math.floor(k / 3), 90, 30),
    );
    expect(tiledCells(apart, thin)).toBe(false);
  });
  it("leaves a diagram's boxes in a grid with a 2 pt gap between them (should not fire)", () => {
    const gapped = Array.from({ length: 9 }, (_, k) =>
      rect(60 + 100 * (k % 3), 200 + 40 * Math.floor(k / 3), 98, 38),
    );
    expect(tiledCells(gapped, thin)).toBe(false);
  });
  it("leaves one row of abutting shapes (should not fire)", () => {
    expect(tiledCells(grid([60, 160, 260, 360], [200, 240]), thin)).toBe(false);
  });
  it("reads an uncaptioned table of shaded cells as text, not a picture (should fire)", () => {
    const cols = [60, 380, 456, 545];
    const rows = [80, 120, 320, 480, 720];
    const cells: Line[] = [];
    for (let r = 0; r + 1 < rows.length; r++)
      for (let k = 0; k < 6; k++) {
        const y = (rows[r] as number) + 14 + 12 * k;
        cells.push(
          line(`${bodyText(r, k, 40)}`, 64, y, { size: 8, width: 300 }),
          line(`${r}.${k} mg`, 384, y, { size: 8, width: 30 }),
          line(`${k}${r} %`, 460, y, { size: 8, width: 24 }),
        );
      }
    const p = page(0, cells, { width: 595, height: 842, paths: grid(cols, rows) });
    const fs = floatsOf(p);
    expect(fs.some((f) => f.kind === "figure")).toBe(false);
  });
});

describe("W-942 an axis title under the tick labels", () => {
  // tick labels a little larger than the body, one run each, under the plot
  const ticks = line("", 100, 370, {
    runs: "0 0.2 0.4 0.6 0.8 1 1.2 1.4 1.6"
      .split(" ")
      .map((t, k) => run(t, 100 + 17 * k, 370, { width: 8, size: 12 })),
  });
  const prose = Array.from({ length: 12 }, (_, k) =>
    line(bodyText(1, k, 64).padEnd(64, "x"), 50, 600 + 12 * k, { width: 320 }),
  );
  it("takes the axis title under a row of numbers into the chart (should fire)", () => {
    const title = line("pa / I", 165, 384, { width: 22, size: 12 });
    const p = page(0, [ticks, title, ...prose], { height: 842, paths: bars() });
    floatsOf(p);
    expect(p.lines.find((l) => l.text === title.text)?.float).toBeDefined();
  });
  it("still leaves a title's last line under a line of words (should not fire)", () => {
    const first = line("Evolution of the quality of democracy by the liberal", 100, 272, {
      width: 250,
    });
    const second = line("index, 2010-2025", 150, 284, { width: 80 });
    const p = page(0, [first, second, ...prose], { height: 842, paths: bars() });
    floatsOf(p);
    expect(p.lines.find((l) => l.text === second.text)?.float).toBeUndefined();
  });
});

describe("W-943 a caption S9 set as centred verse", () => {
  const cap = [
    line("Figure 4 – Pictures of the school activities", 100, 220, { size: 8.5, width: 215 }),
    line("Source: the authors.", 176, 234, { size: 8.5, width: 62 }),
  ];
  const rgba = { data: new Uint8ClampedArray(4 * 4 * 4).fill(255), width: 4, height: 4 };
  const place = (blocks: Block[], caption: Line[]) =>
    placeFloats({
      blocks,
      floats: [
        {
          id: "float-p1-1",
          pageIndex: 0,
          kind: "figure",
          box: { x: 66, y: 57, width: 143, height: 158 },
          text: "",
          caption,
        },
      ],
      render: async () => ({ rgba }),
      bodySize: 11,
      columnWidth: () => 300,
    });
  const verse = (): Block =>
    ({
      kind: "verse",
      id: "p1-b1",
      pageIndex: 0,
      lines: cap,
      rows: cap.map((l) => [{ kind: "text", text: l.text }]),
      align: "center",
    }) as Block;
  const prose = (): Block =>
    ({
      kind: "paragraph",
      id: "p1-b2",
      pageIndex: 0,
      lines: [line("The children took part in every activity.", 51, 265)],
      content: [{ kind: "text", text: "The children took part in every activity." }],
    }) as Block;
  it("becomes the figure's caption (should fire)", async () => {
    const r = await place([verse(), prose()], cap);
    const fig = r.blocks.find((b) => b.kind === "figure") as FigureBlock;
    expect(inlineText(fig.caption ?? [])).toBe(
      "Figure 4 – Pictures of the school activities Source: the authors.",
    );
    expect(r.blocks.map((b) => b.kind)).toEqual(["figure", "paragraph"]);
  });
  it("leaves verse with lines that are not the caption's (should not fire)", async () => {
    const r = await place([verse(), prose()], cap.slice(0, 1).concat(line("x", 0, 600)));
    expect(r.blocks.some((b) => b.kind === "verse")).toBe(true);
  });
});
