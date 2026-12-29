// WP-BA round: text kept out of pictures, and table heads kept whole.

import { describe, expect, it } from "vitest";
import { line, page, run as textRun } from "../../test/lines.ts";
import type { FloatRegion, Line, PathBox } from "../types.ts";
import { cutProseOff, outsideCrop } from "./s16-floats.ts";
import { tableGrid } from "./s16-tables.ts";

const hrule = (x: number, y: number, width: number, height = 0): PathBox => ({
  box: { x, y, width, height },
  stroke: true,
  fill: false,
});
const tline = (cells: Array<[string, number]>, baseline: number, bold = false): Line => ({
  ...line("", 0, baseline, {
    runs: cells.map(([t, x]) =>
      textRun(
        t,
        x,
        baseline,
        bold
          ? { style: { bold: true, italic: false, mono: false, smallCaps: false, math: false } }
          : {},
      ),
    ),
  }),
  float: "t",
});
const cellText = (g: ReturnType<typeof tableGrid>) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));
const rows = (from: number, n: number) =>
  Array.from({ length: n }, (_, k) =>
    tline(
      [
        [`Item ${k + 1}`, 60],
        [`${10 + k}`, 200],
        [`${20 + k}`, 280],
      ],
      from + 16 * k,
    ),
  );
const head = tline(
  [
    ["Name", 60],
    ["Before", 200],
    ["After", 280],
  ],
  100,
);

describe("W-1040 the frame's bottom rule a little under the last row", () => {
  // A head of two lines over two rows (too few for W-1041's open frame); the last row's box
  // ends at 148, the bottom rule at 150.5 or 160.
  const grid = (bottomRule: number) =>
    tableGrid(
      page(
        0,
        [
          tline(
            [
              ["Name", 60],
              ["Before", 200],
              ["After", 280],
            ],
            96,
          ),
          tline(
            [
              ["(n)", 200],
              ["(n)", 280],
            ],
            108,
          ),
          ...rows(130, 2),
        ],
        {
          paths: [hrule(55, 84, 260), hrule(55, 112, 260), hrule(55, bottomRule, 260, 1)],
        },
      ),
      "t",
      { x: 55, y: 86, width: 260, height: 62 },
      10,
    );
  it("keeps the body in the table (should fire)", () => {
    const g = grid(150.5);
    expect(g?.notes).toBeUndefined();
    expect(cellText(g)?.at(-1)).toEqual(["Item 2", "11", "21"]);
  });
  it("leaves a rule further down alone (should not fire)", () => {
    // the frame closes at the head's rule: the rows are no cells of it
    expect(cellText(grid(160))?.at(-1)).not.toEqual(["Item 2", "11", "21"]);
  });
});

describe("W-1041 a frame open at the bottom", () => {
  const box = { x: 55, y: 88, width: 260, height: 120 };
  const grid = (extra: Line[] = []) =>
    tableGrid(
      page(0, [head, ...rows(124, 4), ...extra], {
        paths: [hrule(55, 88, 260), hrule(55, 106, 260)],
      }),
      "t",
      box,
      10,
    );
  it("writes the rows under the header rule as the body (should fire)", () => {
    const g = grid();
    expect(g?.notes).toBeUndefined();
    expect(cellText(g)?.[1]).toEqual(["Item 1", "10", "20"]);
    expect(cellText(g)).toHaveLength(5);
  });
  it("stops at a note across the table (should not fire on the note)", () => {
    const note = {
      ...line("Note: all values are counts of the firms asked in the first wave", 60, 200, {}),
      float: "t",
    };
    const g = grid([note]);
    expect(cellText(g)).toHaveLength(5);
    expect(g?.notes?.map((l) => l.text).join(" ")).toContain("Note:");
  });
  // A long entry reaches the next column. The rule under the head still shows the boundary.
  const tight = (pieces: boolean, label = "Full length descriptive name") =>
    tableGrid(
      page(
        0,
        [
          head,
          ...rows(124, 3),
          tline(
            [
              [label, 60],
              ["13", 200],
              ["23", 280],
            ],
            172,
          ),
          tline([["Note: based on preliminary estimates only.", 60]], 188),
        ],
        {
          paths: [
            hrule(55, 88, 260),
            ...(pieces
              ? [hrule(55, 106, 145), hrule(200, 106, 70), hrule(270, 106, 45)]
              : [hrule(55, 106, 260)]),
          ],
        },
      ),
      "t",
      box,
      10,
    );
  it("keeps a full row that abuts a drawn divider, then stops at a note", () => {
    const g = tight(true);
    expect(cellText(g)?.at(-1)).toEqual(["Full length descriptive name", "13", "23"]);
    expect(g?.notes?.map((l) => l.text)).toEqual(["Note: based on preliminary estimates only."]);
  });
  it("needs a divided border and no entry crossing its division", () => {
    expect(cellText(tight(false))).toHaveLength(4);
    expect(cellText(tight(true, "Full length descriptive names"))).toHaveLength(4);
  });
  it("leaves a closed frame's notes as notes (should not fire)", () => {
    const g = tableGrid(
      page(0, [head, ...rows(124, 4), ...rows(200, 4).map((l) => ({ ...l }))], {
        paths: [hrule(55, 88, 260), hrule(55, 106, 260), hrule(55, 180, 260)],
      }),
      "t",
      { x: 55, y: 88, width: 260, height: 170 },
      10,
    );
    expect(g?.notes?.length).toBeGreaterThan(0);
  });
});

describe("W-1042 a rule drawn a cell at a time", () => {
  // A group heading over the two value columns, its rule in two pieces that meet; the rule
  // under the head row in three pieces that meet.
  const lines = [
    tline([["Share of firms", 222]], 96, true),
    tline(
      [
        ["Name", 60],
        ["Before", 200],
        ["After", 280],
      ],
      112,
      true,
    ),
    ...rows(134, 4),
  ];
  const pieces = (y: number, xs: number[]) =>
    xs.slice(1).map((x, k) => hrule(xs[k] as number, y, x - (xs[k] as number)));
  const grid = (join = false) =>
    tableGrid(
      page(0, lines, {
        paths: [
          ...pieces(84, [55, 190, 270, 315]),
          ...(join ? [hrule(190, 100, 74), hrule(270, 100, 45)] : pieces(100, [190, 270, 315])),
          ...pieces(117, [55, 190, 270, 315]),
          ...pieces(190, [55, 190, 270, 315]),
        ],
      }),
      "t",
      { x: 55, y: 86, width: 260, height: 100 },
      10,
    );
  it("spans the group heading over both columns and keeps both head rows (should fire)", () => {
    const g = grid();
    expect(g?.head).toBe(2);
    expect(g?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 2]);
  });
  it("leaves pieces that do not meet apart (should not fire)", () => {
    const g = grid(true);
    expect(g?.rows[0]?.map((c) => c.span ?? 1)).not.toEqual([1, 2]);
  });
});

describe("W-1043 head cells wrapped over two lines", () => {
  const grid = (second: string) =>
    tableGrid(
      page(0, [
        tline([["Groups (mean,", 200]], 96),
        tline(
          [
            ["Claim", 60],
            [second, 200],
            ["Test", 330],
          ],
          108,
        ),
        ...rows(130, 4).map((l) => ({
          ...l,
          runs: l.runs.map((r, k) => (k === 2 ? { ...r, x: 330 } : r)),
        })),
      ]),
      "t",
      { x: 55, y: 86, width: 300, height: 100 },
      10,
    );
  it("joins the top line to the row under it (should fire)", () => {
    expect(cellText(grid("lives)"))?.[0]).toEqual(["Claim", "Groups (mean, lives)", "Test"]);
  });
  it("leaves a top line over a cell that starts anew (should not fire)", () => {
    expect(cellText(grid("Lives"))?.[0]).toEqual(["", "Groups (mean,", ""]);
  });
});

describe("W-1044 a float's line outside its crop", () => {
  const mk = (y: number): Line => ({ ...line("Rows of the table above", 60, y), float: "f" });
  const f = {
    id: "f",
    kind: "figure",
    box: { x: 50, y: 80, width: 300, height: 300 },
    crop: { x: 50, y: 200, width: 300, height: 180 },
  } as FloatRegion;
  it("gives a line above the crop back (should fire)", () => {
    expect(outsideCrop(f, page(0, [mk(100)])).map((l) => l.text)).toEqual([
      "Rows of the table above",
    ]);
  });
  it("leaves a line inside the crop, and a lone mark (should not fire)", () => {
    const mark = { ...line("•", 60, 100), float: "f" };
    expect(outsideCrop(f, page(0, [mk(300), mark]))).toEqual([]);
  });
  it("leaves an equation's lines alone: its crop is cut to its ink later (should not fire)", () => {
    const brace = { ...line(" 1/n otherwise", 60, 100), float: "f" };
    expect(outsideCrop({ ...f, kind: "equation" }, page(0, [brace]))).toEqual([]);
  });
  it("leaves a line whose letters the crop cuts into (should not fire)", () => {
    // its box's centre a point over the crop's top edge, its letters across it
    const badge = { ...line("Official event of the year", 60, 202), float: "f" };
    expect(outsideCrop(f, page(0, [badge]))).toEqual([]);
  });
  it("leaves a symbol set apart from its caption line alone (should not fire)", () => {
    const phi = { ...line("ϕ", 60, 100), float: "f" };
    expect(outsideCrop(f, page(0, [phi]))).toEqual([]);
  });
});

describe("W-1042 guard: a border under every row ends no header by itself", () => {
  // A table carried over from the page before: its first data row wraps over two baselines,
  // every row border drawn a cell at a time, nothing set apart in bold.
  const lines = [
    tline(
      [
        ["Wing", 60],
        ["Solvay", 200],
        ["[70]", 280],
      ],
      96,
    ),
    tline(
      [
        ["panel", 60],
        ["APC", 200],
        ["[71]", 280],
      ],
      108,
    ),
    ...rows(134, 4),
  ];
  const pieces = (y: number) => [hrule(55, y, 135), hrule(190, y, 80), hrule(270, y, 45)];
  it("keeps one head row (should not fire)", () => {
    const g = tableGrid(
      page(0, lines, { paths: [...pieces(84), ...pieces(117), ...pieces(190)] }),
      "t",
      { x: 55, y: 86, width: 260, height: 100 },
      10,
    );
    expect(g?.head).toBeLessThanOrEqual(1);
  });
});

describe("W-1045 rows over a frame that starts under them", () => {
  // Column rules down the whole table; the rules across it only from the third row down (the
  // upper borders too thick to count as rules).
  const grid = (caption: boolean) =>
    tableGrid(
      page(
        0,
        [
          ...(caption ? [tline([["Table 1 shows the values of all items", 60]], 84)] : []),
          head,
          ...rows(116, 5),
        ],
        {
          paths: [
            hrule(190, 76, 0, 112),
            hrule(270, 76, 0, 112),
            hrule(55, 140, 260),
            hrule(55, 186, 260),
          ],
        },
      ),
      "t",
      { x: 55, y: 76, width: 260, height: 112 },
      10,
    );
  it("takes the rows over the frame into the table (should fire)", () => {
    const g = grid(false);
    expect(cellText(g)?.[0]).toEqual(["Name", "Before", "After"]);
    expect(g?.notes).toBeUndefined();
  });
  it("leaves a caption across the columns a note (should not fire)", () => {
    const g = grid(true);
    expect(cellText(g)?.[0]).toEqual(["Name", "Before", "After"]);
    // W-1266 (WP-CR): a line over the frame is written above the table.
    expect(g?.lead?.map((l) => l.text).join(" ")).toContain("Table 1");
  });
});

describe("W-1047 the frame alone when the rows over it leave no grid", () => {
  // Column gaps, no column rules; a row in the columns over the frame, then the frame's
  // first row a heading across the columns: taken, the heading is no longer the first row,
  // so it crosses the columns under the header and the grid fails.
  const grid = () =>
    tableGrid(
      page(
        0,
        [
          tline(
            [
              ["Part", 60],
              ["Code", 200],
              ["Rate", 280],
            ],
            84,
          ),
          tline([["Expenses of the whole home and the business part", 60]], 104),
          ...rows(124, 5),
        ],
        {
          paths: [
            hrule(190, 92, 0, 104),
            hrule(270, 92, 0, 104),
            hrule(55, 92, 260),
            hrule(55, 110, 260),
            hrule(55, 196, 260),
          ],
        },
      ),
      "t",
      { x: 55, y: 76, width: 260, height: 122 },
      10,
    );
  it("keeps the framed table, the row over it a note (should fire)", () => {
    const g = grid();
    expect(g).toBeDefined();
    // W-1266 (WP-CR): a line over the frame is written above the table.
    expect(g?.lead?.map((l) => l.text).join(" ")).toContain("Part");
  });
});

describe("W-1048 a banner over the columns is a line above the table", () => {
  const grid = (banner: Line) =>
    tableGrid(
      page(
        0,
        [
          banner,
          tline(
            [
              ["Name", 60],
              ["Before", 200],
              ["After", 280],
            ],
            112,
          ),
          ...rows(136, 4),
        ],
        { paths: [hrule(55, 84, 260), hrule(55, 118, 260), hrule(55, 196, 260)] },
      ),
      "t",
      { x: 55, y: 86, width: 260, height: 110 },
      10,
    );
  it("takes a label and its value out of the head (should fire)", () => {
    const g = grid(
      tline(
        [
          ["Dependent variable:", 60],
          ["Income growth", 200],
        ],
        96,
      ),
    );
    expect(g?.lead?.map((l) => l.text).join(" ")).toContain("Dependent variable:");
    expect(g?.head).toBe(1);
    expect(cellText(g)?.[0]).toEqual(["Name", "Before", "After"]);
  });
  it("keeps a head row of column heads (should not fire)", () => {
    const g = grid(
      tline(
        [
          ["Group:", 60],
          ["Old", 200],
          ["New", 280],
        ],
        96,
      ),
    );
    expect(g?.lead).toBeUndefined();
    expect(cellText(g)?.[0]).toEqual(["Group:", "Old", "New"]);
  });
});

describe("W-1047 the frame alone when the body under an open one leaves no grid", () => {
  // A head of two lines in an open frame; a body row under it holds a mark set a little
  // under its line, over its value: taken as the body, that cell is stacked and the grid fails.
  const odd: Line = {
    ...line("", 0, 140, {
      runs: [textRun("Item 2", 60, 140), textRun("11", 200, 140), textRun("13", 202, 144)],
    }),
    float: "t",
  };
  const grid = () =>
    tableGrid(
      page(
        0,
        [
          tline(
            [
              ["Name", 60],
              ["Before", 200],
              ["After", 280],
            ],
            96,
          ),
          tline(
            [
              ["count", 60],
              ["(n)", 200],
              ["(n)", 280],
            ],
            108,
          ),
          ...rows(124, 1),
          odd,
          ...rows(156, 2),
        ],
        { paths: [hrule(55, 84, 260), hrule(55, 112, 260)] },
      ),
      "t",
      { x: 55, y: 86, width: 260, height: 80 },
      10,
    );
  it("keeps the header as the table, the rows under it notes (should fire)", () => {
    const g = grid();
    expect(g).toBeDefined();
    expect(g?.notes?.map((l) => l.text).join(" ")).toContain("Item 1");
  });
});

describe("W-1046 prose under a picture's drawing", () => {
  // A chart drawn from y 90 to 200; under it its axis title, then a note of two lines.
  const f = {
    id: "f",
    kind: "figure",
    box: { x: 50, y: 90, width: 300, height: 150 },
  } as FloatRegion;
  const crop = { x: 48, y: 88, width: 304, height: 154 };
  const chart: PathBox = {
    box: { x: 60, y: 90, width: 280, height: 110 },
    stroke: true,
    fill: false,
  };
  const at = (text: string, y: number): Line => ({ ...line(text, 60, y), float: "f" });
  const lines = (note: string) => [
    at("Year", 212),
    at(note, 226),
    at("Source: national accounts.", 238),
  ];
  it("cuts the note and what follows off the crop, keeps the axis title (should fire)", () => {
    const p = page(0, lines("Notes: values are in constant prices of the base year"), {
      paths: [chart],
    });
    const c = cutProseOff(f, crop, p);
    const out = outsideCrop({ ...f, crop: c }, p).map((l) => l.text);
    expect(out).toEqual([
      "Notes: values are in constant prices of the base year",
      "Source: national accounts.",
    ]);
  });
  it("leaves short labels under the drawing in the picture (should not fire)", () => {
    const p = page(0, lines("Real values"), { paths: [chart] });
    expect(cutProseOff(f, crop, p)).toEqual(crop);
  });
  it("leaves a picture of words alone, nothing drawn (should not fire)", () => {
    const p = page(0, lines("Notes: values are in constant prices of the base year"));
    expect(cutProseOff(f, crop, p)).toEqual(crop);
  });
});
