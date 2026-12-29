import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

/** Prose lines of 64 characters (320pt wide at 10pt) from baseline y, 12pt apart. */
const prose = (pageIndex: number, from: number, n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(pageIndex, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
  );

const rule = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0.5 },
  stroke: true,
  fill: false,
});

const floatOf = (p: PageLines, l: Line) =>
  p.lines.find((x) => x.text === l.text && x.baseline === l.baseline)?.float;

describe("W-1590 compact unruled tables", () => {
  const compact = (cells: string[][]) =>
    cells.map((row, i) => {
      const y = 250 + 13 * i;
      const runs = row.map((text, k) => run(text, 82 + 34 * k, y, { width: 23 }));
      return line("", 82, y, { runs });
    });

  it.each(
    [
      [
        ["Name", "Low", "Mid", "High", "Peak"],
        ["Oak", "3", "8", "1", "5"],
        ["Elm", "2", "6", "7", "9"],
      ],
      [
        ["Name", "Count", "Rate"],
        ["Oak", "3", "0.8"],
        ["Elm", "2", "0.6"],
        ["Ash", "8", "0.7"],
        ["Fir", "4", "0.9"],
      ],
    ].map((cells) => ({ cells })),
  )("keeps each original cell in a compact rectangle", ({ cells }) => {
    const p = page(0, [...prose(0, 0, 14, 46), ...compact(cells), ...prose(0, 22, 10, 341)]);
    const floats = detectPageFloats(p, floatMetrics([p]));
    const table = floats.find((f) => f.kind === "table");
    expect(table?.grid?.head).toBe(1);
    expect(
      table?.grid?.rows.map((row) => row.map((cell) => cell.lines.map((l) => l.text).join(" "))),
    ).toEqual(cells);
    expect(p.lines.filter((l) => !l.furniture)).toHaveLength(24);
  });

  it("keeps measurements in the first row as data when only row labels are present", () => {
    const cells = [
      ["Oak", "3", "0.8"],
      ["Elm", "2", "0.6"],
      ["Ash", "8", "0.7"],
    ];
    const p = page(0, [...prose(0, 0, 14, 46), ...compact(cells), ...prose(0, 22, 10, 341)]);
    const table = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "table");
    expect(table?.grid?.head).toBe(0);
    expect(table?.grid?.rows).toHaveLength(3);
  });

  it("reads already split cells with short symbolic values under word labels", () => {
    const cells = [
      ["Label", "Group", "Class", "Power", "Charge"],
      ["α", "SU(3)", "X", "λ²", "(1, 2)"],
      ["β", "SU(2)", "Y", "μ²", "(2, 1)"],
    ];
    const starts = [102, 143, 184, 226, 266];
    const split = cells.flatMap((row, y) =>
      row.map((text, x) =>
        line(text, starts[x] as number, 250 + 13 * y, { width: 6 * text.length }),
      ),
    );
    const p = page(0, [...prose(0, 0, 14, 46), ...split, ...prose(0, 22, 10, 341)]);
    const floats = detectPageFloats(p, floatMetrics([p]));
    expect(
      floats
        .find((f) => f.kind === "table")
        ?.grid?.rows.map((row) => row.map((cell) => cell.lines.map((l) => l.text).join(" "))),
    ).toEqual(cells);
  });

  it("leaves aligned prose and equations to their existing layout", () => {
    for (const cells of [
      [
        ["Now", "we see", "the gap"],
        ["And", "all stay", "at home"],
        ["Then", "they go", "away"],
      ],
      [
        ["α + 2", "=", "7"],
        ["β + 3", "=", "8"],
        ["γ + 4", "=", "9"],
      ],
    ]) {
      const p = page(0, [...prose(0, 0, 14, 46), ...compact(cells), ...prose(0, 22, 10, 335)]);
      expect(detectPageFloats(p, floatMetrics([p])).some((f) => f.kind === "table")).toBe(false);
    }
  });
});

describe("W-139 tables found by their geometry (new in WP-T)", () => {
  it("takes a borderless table with no caption as one table, cells and labels", () => {
    const head = [line("Item", 50, 250), line("Count", 200, 250), line("Share", 300, 250)];
    const label = line("Group A", 50, 263, { size: 9 });
    const cells = [0, 1, 2, 3].map((r) => [
      line(`Row ${r}`, 50, 276 + 12 * r),
      line(`${10 + r}`, 210, 276 + 12 * r),
      line(`${r}.5%`, 300, 276 + 12 * r),
    ]);
    const all = [...head, label, ...cells.flat()];
    const p = page(0, [...prose(0, 0, 14, 60), ...all, ...prose(0, 20, 10, 340)]);
    const floats = detectPageFloats(p, floatMetrics([p]));
    const tables = floats.filter((f) => f.kind === "table");
    expect(tables).toHaveLength(1);
    const id = tables[0]?.id;
    for (const l of all) expect(floatOf(p, l)).toBe(id);
    // The prose around it stays text.
    expect(p.lines.filter((l) => !l.furniture)).toHaveLength(24);
  });

  it("leaves three columns of justified prose alone (should not fire)", () => {
    const cols = [40, 175, 310];
    const lines = Array.from({ length: 30 }, (_, k) =>
      cols.map((x, c) => line(bodyText(0, k * 3 + c, 22).padEnd(22, "x"), x, 60 + 12 * k)),
    ).flat();
    const p = page(0, lines);
    expect(detectPageFloats(p, floatMetrics([p]))).toHaveLength(0);
  });

  it("leaves a justified line cut at its word spaces alone (should not fire)", () => {
    // S3 cuts a loose justified line into pieces about one em apart: no tab gaps, no cells.
    const loose = Array.from({ length: 5 }, (_, k) => [
      line("the", 50, 250 + 12 * k),
      line("intensity", 75, 250 + 12 * k),
      line("and", 130, 250 + 12 * k),
      line("apparent", 155, 250 + 12 * k),
    ]).flat();
    const p = page(0, [...prose(0, 0, 14, 60), ...loose, ...prose(0, 20, 10, 320)]);
    expect(detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "table")).toHaveLength(
      0,
    );
  });

  it("leaves a printed contents page alone (page numbers that go up; should not fire)", () => {
    const entries = Array.from({ length: 8 }, (_, k) => [
      line(`${k + 1}`, 50, 100 + 14 * k),
      line(`Chapter title ${k + 1}`, 80, 100 + 14 * k),
      line(`${5 + 12 * k}`, 340, 100 + 14 * k),
    ]).flat();
    const p = page(0, [...prose(0, 0, 10, 300), ...entries]);
    expect(detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "table")).toHaveLength(
      0,
    );
  });
});

describe("W-140 a table takes in the rest of its rows (new in WP-T)", () => {
  it("keeps the rows of a ruled table that go on under its last rule", () => {
    const row = (r: number, y: number) => [
      line(`Row ${r}`, 80, y),
      line(`${r}.25`, 200, y),
      line(`${r}.50`, 300, y),
    ];
    const caption = line("Table 1: Results on the test set.", 50, 230);
    const top = [0, 1, 2].map((r) => row(r, 262 + 12 * r));
    const more = [3, 4, 5].map((r) => row(r, 262 + 12 * r));
    const p = page(
      0,
      [...prose(0, 0, 14, 60), caption, ...top.flat(), ...more.flat(), ...prose(0, 20, 8, 350)],
      { paths: [rule(70, 240, 280), rule(70, 252, 280), rule(70, 290, 280)] },
    );
    const floats = detectPageFloats(p, floatMetrics([p]));
    const table = floats.find((f) => f.kind === "table");
    expect(table).toBeDefined();
    for (const l of [...top.flat(), ...more.flat()]) expect(floatOf(p, l)).toBe(table?.id);
    expect(p.lines.filter((l) => !l.furniture)).toHaveLength(23);
  });
});

describe("W-140 a table ruled round its header only (changed in WP-T3)", () => {
  const caption = line("Table 2: Models and their targets.", 50, 228);
  // S3 kept the short cells of a row as one line (their gaps are about an em).
  const cellLine = (texts: string[], xs: number[], y: number) =>
    line(texts.join(" "), xs[0] as number, y, {
      runs: texts.map((t, k) => run(t, xs[k] as number, y)),
    });
  const head = [
    line("Model", 60, 250),
    cellLine(["Victim", "Target", "Acc"], [250, 290, 330], 250),
  ];
  // The first cell is a description as wide as a line of prose in its column.
  const rows = [0, 1, 2, 3, 4, 5].map((r) => [
    line(`M${r} a model with a long text`, 60, 268 + 12 * r),
    cellLine([`Car${r}`, `Dog${r}`, `0.${r}5`], [250, 290, 330], 268 + 12 * r),
  ]);
  const after = prose(0, 30, 8, 370);
  const p = page(0, [...prose(0, 0, 12, 60), caption, ...head, ...rows.flat(), ...after], {
    paths: [rule(55, 238, 300), rule(55, 256, 300)],
  });
  const floats = detectPageFloats(p, floatMetrics([p]));
  const table = floats.find((f) => f.kind === "table");

  it("takes in the rows under the header's rules (should fire)", () => {
    expect(table).toBeDefined();
    for (const l of rows.flat()) expect(floatOf(p, l)).toBe(table?.id);
  });

  it("leaves the prose after the table as text (should not fire)", () => {
    for (const l of after) expect(floatOf(p, l)).toBeUndefined();
  });
});

describe("W-139 rows of a page's running columns (changed in WP-T3)", () => {
  it("leaves three columns alone where a few rows hold only short pieces (should not fire)", () => {
    const cols = [40, 175, 310];
    // Rows 12 to 14: each column's piece is three short words (a pull quote cut them short).
    const lines = Array.from({ length: 30 }, (_, k) =>
      cols.map((x, c) =>
        k >= 12 && k <= 14
          ? line(`go on ${k}${c}`, x, 60 + 12 * k)
          : line(bodyText(0, k * 3 + c, 22).padEnd(22, "x"), x, 60 + 12 * k),
      ),
    ).flat();
    const p = page(0, lines);
    expect(detectPageFloats(p, floatMetrics([p]))).toHaveLength(0);
  });
});

describe("W-140 columns of unspaced text above a table", () => {
  function example(rows: number) {
    const columns = Array.from({ length: rows }, (_, i) => [
      line("窗外的樹木隨著季節慢慢改變了顏色", 50, 209 - 17 * (rows - i - 1), { width: 150 }),
      line("河邊聚集了許多新來的小鳥正在覓食", 220, 209 - 17 * (rows - i - 1), { width: 150 }),
    ]).flat();
    const title = line("各季觀察結果", 180, 228, { width: 60 });
    const cells = [0, 1, 2, 3].flatMap((r) =>
      [0, 1, 2, 3].map((c) => line(`${r}.${c}0`, 65 + 80 * c, 250 + 12 * r)),
    );
    const p = page(0, [...columns, title, ...cells], {
      paths: [rule(50, 238, 320), rule(50, 254, 320), rule(50, 292, 320)],
    });
    const table = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "table");
    return { table, p, columns, title, cells };
  }

  it("keeps a two-cell heading when there are no columns above it", () => {
    const { table, columns, title } = example(1);
    expect(table?.grid?.lead?.map((l) => l.text)).toEqual([...columns, title].map((l) => l.text));
  });

  it("keeps both columns outside the table and the centred title with it", () => {
    const { table, p, columns, title, cells } = example(8);
    expect(table).toBeDefined();
    expect(table?.grid?.lead?.map((l) => l.text)).toEqual([title.text]);
    for (const l of columns) expect(floatOf(p, l)).toBeUndefined();
    for (const l of cells) expect(floatOf(p, l)).toBe(table?.id);
  });
});
