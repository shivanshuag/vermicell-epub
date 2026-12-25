import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, TableGrid } from "../types.ts";
import { tableGrid } from "./s16-tables.ts";

type Piece = [x: number, text: string];
/** A line of a table from its pieces, five points a character. */
const at = (y: number, ...pieces: Piece[]): Line[] =>
  pieces.map(([x, text]) => ({ ...line(text, x, y), float: "t" }));

const shape = (lines: Line[], rules: number[] = []) => {
  const box = { x: 50, y: 90, width: 320, height: 400 };
  const paths = rules.map((y) => ({
    box: { x: 50, y, width: 320, height: 0.5 },
    stroke: true,
    fill: false,
  }));
  return tableGrid(page(0, lines, { paths }), "t", box, 10);
};
const cells = (g: TableGrid | undefined) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));

describe("W-2100 rows that a table's lines show beyond doubt", () => {
  it("parts rows by their leading, where a cell's lines stand closer", () => {
    const rows = [
      ...at(100, [50, "Kind of work"], [180, "Model"], [230, "Open"], [280, "Loop"]),
      ...at(120, [50, "Agents for boats"], [180, "yes"], [230, "no"], [280, "no"]),
      ...at(129, [50, "[1], [3]–[7]"]),
      ...at(141, [50, "Agents for other"], [180, "yes"], [230, "no"], [280, "some"]),
      ...at(150, [50, "tools and"]),
      ...at(159, [50, "[8]–[15]"]),
      ...at(171, [50, "Energy of models"], [180, "no"], [230, "yes"], [280, "by"]),
      ...at(180, [50, "at work"], [280, "guess"]),
      ...at(189, [50, "[2], [16]"], [280, "[20]"]),
    ];
    expect(cells(shape(rows, [90, 108, 195]))?.slice(1)).toEqual([
      ["Agents for boats [1], [3]–[7]", "yes", "no", "no"],
      ["Agents for other tools and [8]–[15]", "yes", "no", "some"],
      ["Energy of models at work [2], [16]", "no", "yes", "by guess [20]"],
    ]);
  });

  it("parts rows by the numbers their labels count up", () => {
    const rows = [
      ...at(100, [50, "Level"], [150, "What it adds"]),
      ...at(120, [50, "L0 plain"], [150, "the loop alone, with no other help"]),
      ...at(130, [50, "loop"], [150, "of any kind"]),
      ...at(140, [50, "L1 tools"], [150, "a shell and an editor for its files"]),
      ...at(150, [50, "L2 plans"], [150, "a list of the steps, written before"]),
      ...at(160, [150, "the work begins"]),
      ...at(170, [50, "L3 tests"], [150, "it runs the tests, and reads them"]),
    ];
    expect(cells(shape(rows, [90, 108, 175]))?.slice(1)).toEqual([
      ["L0 plain loop", "the loop alone, with no other help of any kind"],
      ["L1 tools", "a shell and an editor for its files"],
      ["L2 plans", "a list of the steps, written before the work begins"],
      ["L3 tests", "it runs the tests, and reads them"],
    ]);
  });

  it("parts rows whose every line is full of short values in lower case", () => {
    const forms = [
      ["nom", "tag", "tage", "wort"],
      ["acc", "tag", "tage", "wort"],
      ["dat", "tage", "tagen", "worte"],
      ["gen", "tages", "tage", "wortes"],
    ];
    const rows = [
      ...at(100, [50, "case"], [130, "one"], [210, "many"], [290, "word"]),
      ...forms.flatMap((r, i) => at(120 + 12 * i, ...r.map((t, c): Piece => [50 + 80 * c, t]))),
    ];
    expect(cells(shape(rows, [90, 108, 165]))?.slice(1)).toEqual(forms);
  });

  it("leaves a few full lines of text that wraps as one row", () => {
    const rows = [
      ...at(100, [50, "Goal"], [150, "How"]),
      ...at(120, [50, "Services by"], [150, "Boards that watch every office and"]),
      ...at(132, [50, "standards of"], [150, "make the results open to all, so"]),
      ...at(144, [50, "quality"], [150, "that each can be told by its work"]),
    ];
    expect(cells(shape(rows, [90, 108, 150]))).toHaveLength(2);
  });
});

describe("W-2101 rows as far apart as the table's rows are", () => {
  it("parts a group's name from the row above it", () => {
    // A font whose boxes fill the line: no white between two rows.
    const tall = (y: number, ...pieces: [x: number, width: number, text: string][]) =>
      pieces.map(([x, width, text]) => ({
        ...line(text, x, y, { size: 9, y: y - 8.9, height: 12.1, width }),
        float: "t",
      }));
    const rows = [
      ...tall(375.4, [481.4, 12.7, "(%)"]),
      ...tall(603.5, [320.3, 33.6, "Widowed"]),
      ...tall(617.1, [311.8, 97.9, "Work status (N=248)"]),
      ...tall(692.1, [442.7, 10.3, "2.3"], [480.5, 14.5, "16.8"]),
      ...tall(704.6, [320.3, 23.9, "Others"], [442.7, 10.3, "2.3"], [484.8, 10.3, "2.2"]),
    ];
    const paths = [424.6, 466.7, 508.7].map((x) => ({
      box: { x, y: 379.3, width: 42, height: 0 },
      stroke: true,
      fill: false,
    }));
    const box = { x: 311.8, y: 353.3, width: 239, height: 368 };
    expect(cells(tableGrid(page(0, rows, { paths }), "t", box, 10))?.slice(1)).toEqual([
      ["Widowed", "", ""],
      ["Work status (N=248)", "", ""],
      ["", "2.3", "16.8"],
      ["Others", "2.3", "2.2"],
    ]);
  });
});

describe("W-2102 a line under text that had ended", () => {
  it("starts a row in lower case when its label stands under an empty cell", () => {
    const rows = [
      ...at(100, [50, "Order"], [150, "Reason"]),
      ...at(120, [50, "sounds"], [150, "the meaning of the word, its use and"]),
      ...at(130, [150, "its age"]),
      ...at(140, [50, "senses"], [150, "how often the word was used, and by"]),
      ...at(150, [150, "whom"]),
    ];
    expect(cells(shape(rows, [90, 108, 156]))?.slice(1)).toEqual([
      ["sounds", "the meaning of the word, its use and its age"],
      ["senses", "how often the word was used, and by whom"],
    ]);
  });
});

describe("W-2103 two tables side by side", () => {
  const head = ["Powder", "Start", "Speed", "Most"];
  const side = (x: number, y: number, r: string[]) =>
    at(y, ...r.map((t, c): Piece => [x + 38 * c, t]));
  const left = ["1", "2", "3", "4", "5"].map((n) => [`N${n}`, `${n}.1`, `90${n}`, `${n}.9`]);
  const right = ["3", "4", "5", "6"].map((n) => [`N${n}`, `${n}.2`, `80${n}`, `${n}.8`]);

  it("never puts the right table's values under the left one's labels", () => {
    const lines = [
      ...side(50, 100, head),
      ...side(222, 100, head),
      ...left.flatMap((r, i) => side(50, 115 + 12 * i, r)),
      ...right.flatMap((r, i) => side(222, 121 + 12 * i, r)),
    ];
    const g = shape(lines);
    expect(g?.head).toBe(0);
    expect(cells(g)).toEqual([head, ...left, head, ...right]);
  });

  it("keeps one table whose groups of columns carry the same headings", () => {
    const lines = [
      ...at(100, [120, "Low"], [170, "High"], [220, "Mean"], [270, "Low"], [320, "High"]),
      ...["Oak", "Elm", "Ash", "Fir", "Yew"].flatMap((n, i) =>
        at(
          115 + 12 * i,
          [50, n],
          [120, `1${i}`],
          [170, `2${i}`],
          [220, `3${i}`],
          [270, `4${i}`],
          [320, `5${i}`],
        ),
      ),
    ];
    const g = shape(lines);
    expect(g?.rows).toHaveLength(6);
    expect(cells(g)?.[1]).toEqual(["Oak", "10", "20", "30", "40", "50"]);
  });
});

describe("W-2104 a first row of values", () => {
  const COLUMNS = [50, 130, 210, 290];
  const table = (...rows: string[][]) =>
    shape(
      rows.flatMap((r, i) =>
        at(100 + 14 * i, ...r.map((t, c): Piece => [COLUMNS[c] as number, t])),
      ),
      [90, 100 + 14 * rows.length],
    );

  it("names no column when it goes up and down like the rows under it", () => {
    const g = table(
      ["Nitrogen", "24.31", "7.02", "11.0"],
      ["Oxygen", "22.80", "6.65", "12.0"],
      ["Argon", "21.17", "6.50", "11.5"],
    );
    expect(g?.head).toBe(0);
    expect(cells(g)?.[0]).toEqual(["Nitrogen", "24.31", "7.02", "11.0"]);
  });

  it("names the columns when it holds years", () => {
    const g = table(
      ["Place", "2002", "2003", "2004"],
      ["North", "106", "107", "100"],
      ["South", "103", "110", "102"],
    );
    expect(g?.head).toBe(1);
  });

  it("names the columns when it holds the steps of a scale", () => {
    const g = table(
      ["Model", "0.1", "0.5", "0.9"],
      ["Small", "0.31", "0.42", "0.77"],
      ["Large", "0.28", "0.51", "0.80"],
    );
    expect(g?.head).toBe(1);
  });

  it("names the columns when a word stands over figures", () => {
    const g = table(
      ["Model", "12.31", "Mean", "Error"],
      ["Small", "14.12", "0.42", "0.77"],
      ["Large", "13.55", "0.51", "0.80"],
    );
    expect(g?.head).toBe(1);
  });
});
