// WP-AX round: pictures. A caption label set alone over the chart's title left the title loose.

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run as textRun } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";
import { tableGrid } from "./s16-tables.ts";

const rect = (x: number, y: number, width: number, height: number, fill = true): PathBox => ({
  box: { x, y, width, height },
  fill,
  stroke: !fill,
});
/** Six bars standing on y = 360, 25 pt apart, from x = 100. */
const bars = (): PathBox[] =>
  Array.from({ length: 6 }, (_, k) => rect(100 + 25 * k, 290 + 5 * k, 20, 70 - 5 * k));
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));
const body = (y: number, n: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, k, 60).padEnd(60, "x"), 50, y + 13 * k, { size: 10.5, width: 330 }),
  );

describe("W-980 a caption label alone over the title", () => {
  // "Chart 3.8" in 8 pt, then the title in 11 pt two lines, 20 pt under it; the chart below.
  const head = (title: Line[]) => [line("Chart 3.8", 100, 245, { size: 8, width: 40 }), ...title];
  const title = (size = 11) => [
    line("capacity use in the", 100, 265, { size, width: 120 }),
    line("manufacturing industry", 100, 275, { size, width: 130 }),
  ];
  const run = (lines: Line[], paths = bars()) => {
    const p = page(0, [...lines, ...body(420, 20)], { height: 842, paths });
    floatsOf(p);
    return p.lines.filter((l) => l.caption).map((l) => l.text);
  };
  it("takes the title set in another size under the label (should fire)", () => {
    expect(run(head(title()))).toEqual([
      "Chart 3.8",
      "capacity use in the",
      "manufacturing industry",
    ]);
  });
  it("leaves a label whose next line is a table's head row of cells (should not fire)", () => {
    const cells = [
      line("Chart 3.8", 100, 262, { size: 8, width: 40 }),
      line("Country", 100, 278, { size: 9, width: 40 }),
      line("Rate", 160, 278, { size: 9, width: 20 }),
      line("Change", 200, 278, { size: 9, width: 30 }),
    ];
    expect(run(cells)).toEqual(["Chart 3.8"]);
  });
  it("leaves a line in the label's own size and weight to the run-on (should not fire)", () => {
    // 8 pt "title" 20 pt below the label is further than the run-on's 1.6 em
    expect(run(head(title(8)))).toEqual(["Chart 3.8"]);
  });
  it("leaves a body paragraph under a label whose title shares its line (should not fire)", () => {
    const lines = [
      line("Chart 3.8", 100, 245, { size: 8, width: 40 }),
      line("Costs", 150, 245, { size: 8, width: 30 }),
      line("The costs of the plant were spread over ten years at", 100, 262, {
        size: 10.5,
        width: 300,
      }),
    ];
    expect(run(lines)).not.toContain("The costs of the plant were spread over ten years at");
  });
});

describe("W-981 a chart's legend comes whole", () => {
  // Bars over y 290–360; a legend under them: 6 pt keys at x 100, 28 pt apart, words beside.
  const legend = (ys: number[]) => ({
    keys: ys.map((y) => rect(100, y, 6, 6)),
    lines: ys.map((y, k) =>
      line(`Series ${["alpha", "bravo", "charlie", "delta"][k]} of the survey`, 110, y + 6, {
        size: 8,
        width: 100,
      }),
    ),
  });
  const run = (ys: number[], extra: Line[] = []) => {
    const l = legend(ys);
    const p = page(0, [...l.lines, ...extra, ...body(520, 20)], {
      height: 842,
      paths: [...bars(), ...l.keys],
    });
    floatsOf(p);
    return p.lines.filter((x) => x.float).map((x) => x.text);
  };
  it("takes every key of the column and its words (should fire)", () => {
    expect(run([372, 400, 428])).toEqual([
      "Series alpha of the survey",
      "Series bravo of the survey",
      "Series charlie of the survey",
    ]);
  });
  it("stops at a key too far down the column (should not fire)", () => {
    expect(run([372, 400, 470])).not.toContain("Series charlie of the survey");
  });
  it("leaves the keys when prose would come inside (should not fire)", () => {
    const prose = line(
      "The survey asked every firm the same questions about their plans for the year.",
      100,
      391,
      { size: 10.5, width: 140 },
    );
    expect(run([372, 400, 428], [prose])).toEqual(["Series alpha of the survey"]);
  });
});

describe("W-981 (changed) a column rule is no legend key", () => {
  it("leaves words beside thin upright rules (should not fire)", () => {
    const ys = [372, 400, 428];
    const p = page(
      0,
      [
        ...ys.map((y, k) =>
          line(`Series ${["alpha", "bravo", "charlie"][k]} of the survey`, 110, y + 6, {
            size: 8,
            width: 100,
          }),
        ),
        ...body(520, 20),
      ],
      { height: 842, paths: [...bars(), ...ys.map((y) => rect(100, y - 3, 0.5, 12))] },
    );
    floatsOf(p);
    expect(p.lines.filter((x) => x.float).map((x) => x.text)).not.toContain(
      "Series charlie of the survey",
    );
  });
});

const hrule = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0 },
  stroke: true,
  fill: false,
});
const vrule = (x: number, y: number, height: number): PathBox => ({
  box: { x, y, width: 0, height },
  stroke: true,
  fill: false,
});
const tline = (cells: Array<[string, number]>, baseline: number): Line => ({
  ...line("", 0, baseline, { runs: cells.map(([t, x]) => textRun(t, x, baseline)) }),
  float: "t",
});
const cellText = (g: ReturnType<typeof tableGrid>) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));

describe("W-983 the frame's top rule a little above the first row", () => {
  // Header text from y 92; the frame's top rule at 88, 4 pt above it (a shaded head cell).
  // (Changed in WP-BA) the far rule's case has a title across the columns over the frame:
  // W-1045 takes a head row that stands in the columns into the table on its own.
  const grid = (top: number) => {
    const lines = [
      tline(
        top < 80
          ? [["Names and their limits in full", 60]]
          : [
              ["Name", 60],
              ["Limit", 200],
            ],
        100,
      ),
      tline(
        [
          ["Pensions", 60],
          ["Thirty", 200],
        ],
        120,
      ),
      tline(
        [
          ["Wages", 60],
          ["None", 200],
        ],
        140,
      ),
    ];
    const paths = [
      hrule(55, top, 290),
      hrule(55, 106, 290),
      hrule(55, 126, 290),
      hrule(55, 146, 290),
      vrule(55, top, 146 - top),
      vrule(190, top, 146 - top),
      vrule(345, top, 146 - top),
    ];
    return tableGrid(page(0, lines, { paths }), "t", { x: 55, y: 92, width: 290, height: 54 }, 10);
  };
  it("keeps the head row in the table (should fire)", () => {
    const g = grid(88);
    expect(g?.notes).toBeUndefined();
    expect(cellText(g)?.[0]).toEqual(["Name", "Limit"]);
    expect(g?.head).toBe(1);
  });
  it("leaves a rule further up alone (should not fire)", () => {
    // W-1266 (WP-CR): the row over the frame is written above the table.
    expect(grid(70)?.lead?.length).toBeGreaterThan(0);
  });
});

describe("W-984 a framed table of one column", () => {
  const grid = (ruled: boolean, extra: PathBox[] = []) => {
    const rows = ["Conditions", "Bleeding", "Spinal injury", "Burns"];
    const lines = rows.map((t, k) => tline([[t, 60 + 10 * k]], 100 + 20 * k));
    const paths = [
      hrule(55, 90, 290),
      hrule(55, 166, 290),
      vrule(55, 90, 76),
      vrule(345, 90, 76),
      ...(ruled ? [106, 126, 146].map((y) => hrule(55, y, 290)) : []),
      ...extra,
    ];
    return tableGrid(page(0, lines, { paths }), "t", { x: 55, y: 92, width: 290, height: 74 }, 10);
  };
  it("writes its ruled rows as a table (should fire)", () => {
    expect(cellText(grid(true))).toEqual([
      ["Conditions"],
      ["Bleeding"],
      ["Spinal injury"],
      ["Burns"],
    ]);
  });
  it("leaves a frame with no rules between its lines (should not fire)", () => {
    expect(grid(false)).toBeUndefined();
  });
  it("leaves a frame whose rows hold drawings beside their names (should not fire)", () => {
    // Small symbols drawn in each row (a circuit symbol beside its name): a text table would
    // drop them; the shaded head row's fill across the table is no drawing.
    const fill = (x: number, y: number, width: number, height: number): PathBox => ({
      box: { x, y, width, height },
      stroke: false,
      fill: true,
    });
    expect(grid(true, [fill(55, 90, 290, 16)])).toBeDefined();
    expect(
      grid(
        true,
        [110, 130, 150].map((y) => fill(250, y, 12, 5)),
      ),
    ).toBeUndefined();
  });
  it("leaves a table whose lines hold pieces a column apart (should not fire)", () => {
    // Columns whose cells overlap from row to row: no gap runs down the table, but each row
    // has its pieces well apart; one column would run them together.
    const lines = [
      tline(
        [
          ["Case", 60],
          ["Age", 120],
        ],
        100,
      ),
      tline(
        [
          ["One", 60],
          ["Eighty", 135],
        ],
        120,
      ),
      tline(
        [
          ["Two long name", 60],
          ["Seventy", 160],
        ],
        140,
      ),
      tline(
        [
          ["Three hundred ok", 60],
          ["Sixty", 150],
        ],
        160,
      ),
    ];
    const paths = [90, 106, 126, 146, 166].map((y) => hrule(55, y, 290));
    const g = tableGrid(
      page(0, lines, { paths: [...paths, vrule(55, 90, 76), vrule(345, 90, 76)] }),
      "t",
      { x: 55, y: 92, width: 290, height: 74 },
      10,
    );
    expect(g?.rows.every((r) => r.length > 1) ?? true).toBe(true);
  });
});
