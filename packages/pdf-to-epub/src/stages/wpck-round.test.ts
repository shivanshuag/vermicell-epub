// WP-CK round: words drawn twice (shadows, part copies), and statistics tables with no rules
// between their rows.

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { line, page, run as textRun } from "../../test/lines.ts";
import type { Line, PathBox } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { tableGrid } from "./s16-tables.ts";

describe("W-1253 a drop shadow's copy of the words", () => {
  it("drops a copy set a fifth of an em to the side, not marked bold", () => {
    const { runs, overprints } = cleanRuns(
      itemsPage([
        item("Typesetting and graphics", 50, 100),
        item("Typesetting and graphics", 52, 100),
      ]),
    );
    expect(runs.map((r) => r.text)).toEqual(["Typesetting and graphics"]);
    expect(runs[0]?.fakeBold).toBeFalsy();
    expect(overprints?.map((r) => r.text)).toEqual(["Typesetting and graphics"]);
  });

  it("keeps the same figure in the next column (should not fire)", () => {
    const { runs } = cleanRuns(itemsPage([item("10", 50, 100), item("10", 64, 100)]));
    expect(runs.map((r) => r.text)).toEqual(["10", "10"]);
  });

  it("keeps the same words on the next line (should not fire)", () => {
    const { runs } = cleanRuns(itemsPage([item("the same", 50, 100), item("the same", 50, 112)]));
    expect(runs).toHaveLength(2);
  });
});

describe("W-1254 part of a run drawn again over it", () => {
  it("drops a copy of a run's start from the same left edge", () => {
    const { runs, overprints } = cleanRuns(
      itemsPage([
        item("Basic details of these re", 50, 100),
        item("Basic details of these research studies", 50, 100),
      ]),
    );
    expect(runs.map((r) => r.text)).toEqual(["Basic details of these research studies"]);
    expect(overprints?.map((r) => r.text)).toEqual(["Basic details of these re"]);
  });

  it("drops a copy of a run's end up to the same right edge", () => {
    const { runs } = cleanRuns(itemsPage([item("coverage", 50, 100), item("erage", 65, 100)]));
    expect(runs.map((r) => r.text)).toEqual(["coverage"]);
  });

  it("cuts the repeated words off a run that starts inside the run before it", () => {
    // "application and development stages" is 35 characters, 5 pt each: ends at 225; its
    // last 31 ("lication …") start at 70.
    const { runs } = cleanRuns(
      itemsPage([
        item("application and development stages", 50, 100),
        item("lication and development stages [20] and more", 70, 100),
      ]),
    );
    expect(runs.map((r) => r.text).join(" ")).toBe(
      "application and development stages [20] and more",
    );
  });

  it("keeps a run beside another that starts with different words (should not fire)", () => {
    const { runs } = cleanRuns(itemsPage([item("first part", 50, 100), item("second", 110, 100)]));
    expect(runs.map((r) => r.text)).toEqual(["first part", "second"]);
  });
});

const hrule = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0 },
  stroke: true,
  fill: false,
});
const tline = (cells: Array<[string, number]>, baseline: number, size = 10): Line => ({
  ...line("", 0, baseline, { runs: cells.map(([t, x]) => textRun(t, x, baseline, { size })) }),
  float: "t",
});
const cellText = (g: ReturnType<typeof tableGrid>) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));

describe("W-1248 estimates with their standard errors under them", () => {
  // booktabs: a rule over the heads, one under them, one under the table.
  const grid = () =>
    tableGrid(
      page(
        0,
        [
          tline(
            [
              ["Mean", 200],
              ["Variance", 280],
            ],
            96,
          ),
          tline(
            [
              ["Unemployment", 60],
              ["-0.536*", 200],
              ["-2.037", 280],
            ],
            120,
          ),
          tline(
            [
              ["(0.313)", 200],
              ["(17.37)", 280],
            ],
            132,
          ),
          tline(
            [
              ["Trend", 60],
              ["-0.157***", 200],
              ["-19.67***", 280],
            ],
            144,
          ),
          tline(
            [
              ["(0.0188)", 200],
              ["(1.578)", 280],
            ],
            156,
          ),
          tline(
            [
              ["Constant", 60],
              ["318.8***", 200],
              ["40,290***", 280],
            ],
            168,
          ),
          tline(
            [
              ["(37.65)", 200],
              ["(3,165)", 280],
            ],
            180,
          ),
        ],
        { paths: [hrule(55, 84, 280), hrule(55, 104, 280), hrule(55, 186, 280)] },
      ),
      "t",
      { x: 55, y: 86, width: 280, height: 98 },
      10,
    );

  it("gives each estimate's standard error to its row", () => {
    expect(cellText(grid())).toEqual([
      ["", "Mean", "Variance"],
      ["Unemployment", "-0.536* (0.313)", "-2.037 (17.37)"],
      ["Trend", "-0.157*** (0.0188)", "-19.67*** (1.578)"],
      ["Constant", "318.8*** (37.65)", "40,290*** (3,165)"],
    ]);
  });
});

describe("W-1249 columns found under a head over several of them", () => {
  // No rules. A head over the four figure columns, their numbers, then rows; the
  // figures of each row set as one text piece with spaces between them.
  const lines = [
    tline([["Projection horizon", 207]], 100),
    tline(
      [
        ["0", 160],
        ["1", 220],
        ["2", 280],
        ["3", 340],
      ],
      112,
    ),
    tline(
      [
        ["Shock", 60],
        ["-0.214*** -0.903*** 0.123*** -1.442***", 139.5],
      ],
      130,
    ),
    tline([["(0.0705) (0.109) (0.184) (0.173)", 142]], 142),
    tline(
      [
        ["Lagged", 60],
        ["-1.118*** -0.242* -0.994*** -2.276***", 139.5],
      ],
      154,
    ),
    tline([["(0.107) (0.146) (0.181) (0.187)", 142]], 166),
    tline(
      [
        ["Observations", 60],
        ["600", 155],
        ["560", 215],
        ["520", 275],
        ["470", 335],
      ],
      178,
    ),
  ];
  // The pieces span the four columns (centred 60 pt apart), with wide gaps between figures.
  for (const l of lines)
    for (const r of l.runs)
      if (r.text.includes(" ")) r.width = r.text.startsWith("(") ? 217.5 : 225;
  const grid = () => tableGrid(page(0, lines), "t", { x: 55, y: 70, width: 320, height: 112 }, 10);

  it("finds the four columns and gives the head the columns it spans", () => {
    const g = grid();
    // One cell from the column it starts over to the last.
    expect(cellText(g)?.[0]).toEqual(["", "", "Projection horizon"]);
    expect(g?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 1, 3]);
    expect(g?.rows.slice(1).map((r) => r.length)).toEqual([5, 5, 5, 5]);
    expect(g?.head).toBe(2);
    expect(cellText(g)?.[3]?.[0]).toBe("Lagged");
    expect(cellText(g)?.[4]).toEqual(["Observations", "600", "560", "520", "470"]);
  });
});

describe("W-1250 a row label of two lines around its figures", () => {
  const lines = [
    tline(
      [
        ["Name", 60],
        ["A", 200],
        ["B", 260],
      ],
      90,
    ),
    tline(
      [
        ["Plain", 60],
        ["1.0", 200],
        ["2.0", 260],
      ],
      110,
    ),
    tline([["Income now − income before", 60]], 126, 6),
    tline(
      [
        ["-0.164", 200],
        ["-0.167", 260],
      ],
      130,
    ),
    tline([["|Income before|", 80]], 134, 6),
    tline(
      [
        ["Constant", 60],
        ["9.2", 200],
        ["11.0", 260],
      ],
      150,
    ),
  ];
  it("keeps both lines with the row's figures", () => {
    const g = tableGrid(page(0, lines), "t", { x: 55, y: 80, width: 240, height: 75 }, 10);
    expect(cellText(g)).toEqual([
      ["Name", "A", "B"],
      ["Plain", "1.0", "2.0"],
      ["Income now − income before |Income before|", "-0.164", "-0.167"],
      ["Constant", "9.2", "11.0"],
    ]);
  });
});

describe("W-1251 a head over two columns above their own heads", () => {
  const lines = [
    tline(
      [
        ["Wealth in dollars", 190],
        ["Log of wealth", 320],
      ],
      90,
    ),
    tline(
      [
        ["(1)", 200],
        ["(2)", 250],
        ["(3)", 320],
        ["(4)", 370],
      ],
      102,
    ),
    tline(
      [
        ["Owner", 60],
        ["423.1", 200],
        ["398.2", 250],
        ["1.20", 320],
        ["1.13", 370],
      ],
      124,
    ),
    tline(
      [
        ["(56.06)", 200],
        ["(51.52)", 250],
        ["(0.10)", 320],
        ["(0.10)", 370],
      ],
      136,
    ),
    tline(
      [
        ["Gender", 60],
        ["-31.3", 250],
        ["-0.04", 370],
      ],
      148,
    ),
    tline(
      [
        ["(57.24)", 250],
        ["(0.11)", 370],
      ],
      160,
    ),
  ];
  it("makes two header rows, the upper one spanning", () => {
    const g = tableGrid(
      page(0, lines, { paths: [hrule(55, 80, 350), hrule(55, 110, 350), hrule(55, 166, 350)] }),
      "t",
      { x: 55, y: 82, width: 350, height: 82 },
      10,
    );
    expect(g?.head).toBe(2);
    expect(g?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 2, 2]);
    expect(cellText(g)?.[1]).toEqual(["", "(1)", "(2)", "(3)", "(4)"]);
    expect(cellText(g)?.[3]).toEqual(["Gender", "", "-31.3 (57.24)", "", "-0.04 (0.11)"]);
  });
});
