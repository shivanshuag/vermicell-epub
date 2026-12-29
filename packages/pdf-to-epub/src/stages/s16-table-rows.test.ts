import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, TableGrid } from "../types.ts";
import { dividedTables, floatMetrics } from "./s16-floats.ts";
import { continuedTables, cutBelowHeadings, facingTables } from "./s16-table-continued.ts";
import { tableGrid } from "./s16-tables.ts";

type Piece = [x: number, text: string];
/** A line of a table from its pieces, five points a character. */
const at = (y: number, ...pieces: Piece[]): Line[] =>
  pieces.map(([x, text]) => ({ ...line(text, x, y), float: "t" }));

/** A rule drawn down the page. */
const down = (x: number, y: number, height: number) => ({
  box: { x, y, width: 0.5, height },
  stroke: true,
  fill: false,
});

const shape = (lines: Line[], rules: number[] = [], upright: ReturnType<typeof down>[] = []) => {
  const box = { x: 50, y: 90, width: 320, height: 400 };
  const across = rules.map((y) => ({
    box: { x: 50, y, width: 320, height: 0.5 },
    stroke: true,
    fill: false,
  }));
  const paths = [...across, ...upright];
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

  const groupRows = (bold: boolean, step = 18) => {
    const name = (text: string, y: number) => ({
      ...line(text, 50, y, {
        style: { bold, italic: false, mono: false, smallCaps: false, math: false },
      }),
      float: "t",
    });
    const rows = [
      ...at(100, [50, "Condition"], [260, "Sample"]),
      ...at(124, [50, "Average"], [260, "4"]),
      name("age", 124 + step),
      ...at(156, [50, "Minor"], [260, "19"]),
      ...at(170, [50, "Adult"], [260, "8"]),
      name("region", 188),
      ...at(202, [50, "North"], [260, "29"]),
      ...at(216, [50, "Southern region of the country"], [260, "35"]),
    ];
    return cells(shape(rows, [90, 109, 225]));
  };
  it("keeps a bold group label in lower case out of the preceding value row", () => {
    expect(groupRows(true)?.slice(1, 6)).toEqual([
      ["Average", "4"],
      ["age", ""],
      ["Minor", "19"],
      ["Adult", "8"],
      ["region", ""],
    ]);
  });
  it("keeps a plain or closely spaced continuation in the cell", () => {
    expect(groupRows(false)?.[1]).toEqual(["Average age", "4"]);
    expect(groupRows(true, 12)?.[1]).toEqual(["Average age", "4"]);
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

  it("takes a rule drawn down between the sides for most of the shared labels", () => {
    const lines = [
      ...left.flatMap((r, i) => side(50, 115 + 12 * i, r)),
      ...right.flatMap((r, i) => side(222, 121 + 12 * i, [i ? `S${i}` : "N3", ...r.slice(1)])),
    ];
    const last = (g: TableGrid | undefined) => cells(g)?.at(-1);
    expect(last(shape(lines, [], [down(206, 95, 200)]))).toEqual(["S3", "6.2", "806", "6.8"]);
    expect(last(shape(lines))).not.toEqual(["S3", "6.2", "806", "6.8"]);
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

describe("W-2105 names of columns that go on in the second row", () => {
  const X = [50, 130, 210, 290];
  const table = (steps: number[], ...rows: string[][]) => {
    let y = 100;
    const lines = rows.flatMap((r, i) => {
      y += steps[i] ?? 0;
      return at(y, ...r.flatMap((t, c): Piece[] => (t ? [[X[c] as number, t]] : [])));
    });
    return shape(lines, [88, y + 6]);
  };

  it("joins the two rows when a wider step parts them from the values", () => {
    const g = table(
      [0, 11, 18, 14, 14],
      ["Name of", "Class", "Number of", "Share"],
      ["the pair", "used", "Pairs", "kept"],
      ["Oak", "one", "5,531", "97%"],
      ["Elm", "two", "6,417", "92%"],
      ["Ash", "one", "4,120", "88%"],
    );
    expect(g?.head).toBe(1);
    expect(cells(g)?.[0]).toEqual([
      "Name of the pair",
      "Class used",
      "Number of Pairs",
      "Share kept",
    ]);
    expect(cells(g)?.[1]).toEqual(["Oak", "one", "5,531", "97%"]);
  });

  it("names no column by the first line of cells that go on at the same step", () => {
    const g = table(
      [0, 12, 12, 12],
      ["Europe and", "Rights", "Social", "Budget"],
      ["Central Asia", "Planning", "Protection", "Analysis"],
      ["Not at war", "Finance", "Education", "Briefs"],
      ["Low income", "Health", "Advice", "Reform"],
    );
    expect(g?.head).toBe(0);
    expect(cells(g)?.flat().join(" ")).toContain("Europe and");
  });

  it("keeps a first row whose names all end", () => {
    const g = table(
      [0, 12, 12, 12],
      ["Region", "Rights", "Social", "Budget"],
      ["Central Asia", "Planning", "Protection", "Analysis"],
      ["Europe", "Finance", "Education", "Briefs"],
      ["Africa", "Health", "Advice", "Reform"],
    );
    expect(g?.head).toBe(1);
  });
});

describe("W-2106 a row of values under the headings", () => {
  const X = [50, 130, 210, 290];
  const rows = (...r: string[][]) =>
    r.flatMap((t, i) =>
      at(100 + 16 * i, ...t.map((u, c): Piece => [X[c] as number, u]).filter(([, u]) => u)),
    );

  it("is no second row of headings, though the first rule stands under it", () => {
    const lines = rows(
      ["Place", "Score", "Rate", "Gap"],
      ["North", "92.6", "28.3", "64.3"],
      ["South", "81.5", "61.7", "19.8"],
      ["West", "70.4", "76.7", "4.8"],
    );
    const g = shape(lines, [88, 120, 136, 152]);
    expect(g?.head).toBe(1);
    expect(cells(g)?.[1]).toEqual(["North", "92.6", "28.3", "64.3"]);
  });

  it("stays a row of headings when it holds years", () => {
    const lines = rows(
      ["Place", "Score", "Score", "Score"],
      ["", "2002", "2003", "2004"],
      ["South", "81.5", "61.7", "19.8"],
      ["West", "70.4", "76.7", "4.8"],
    );
    expect(shape(lines, [88, 120, 152])?.head).toBe(2);
  });
});

describe("W-2107 the end of a line set off by a wide space", () => {
  const rows = (end: string): Line[] => [
    ...at(100, [50, "Book"], [130, "Place"]),
    ...at(116, [50, "First"], [130, "Berlin, 1990"]),
    ...at(132, [50, "Second"], [130, end], [250, "2000"]),
    ...at(148, [50, "Third"], [130, "Leiden, 2004"]),
    ...at(164, [50, "Fourth"], [130, "Oxford, 2011"]),
  ];

  it("stays with the text whose comma it follows", () => {
    expect(cells(shape(rows("New York,")))?.[2]).toEqual(["Second", "New York, 2000"]);
  });

  it("is a value of its own after text that had ended", () => {
    expect(cells(shape(rows("New York")))?.[2]).toEqual(["Second", "New York", "2000"]);
  });
});

describe("W-2108 one rule drawn down through the tables of a page", () => {
  const name = ["Powder", "Start", "Speed", "Most"];
  const block = (x: number, y: number, tag: string, n: number): Line[] =>
    [
      name,
      ...Array.from({ length: n }, (_, i) => [`${tag}${i}`, `${i}.1`, `90${i}`, `${i}.9`]),
    ].flatMap((r, i) => r.map((t, c) => line(t, x + 40 * c, y + 12 * i)));
  // Two blocks on the left, two on the right, out of step: the white bands cross the page.
  const lines = () => [
    ...block(60, 100, "A", 8),
    ...block(60, 280, "B", 8),
    ...block(250, 106, "C", 7),
    ...block(250, 286, "D", 7),
  ];
  // The page as it was cut: two tables, one above the other, each across both sides.
  const tables = (paths: ReturnType<typeof down>[], more: Line[] = []) => {
    const own = [...lines(), ...more];
    const p = page(0, own, { paths });
    const upper = { x: 60, y: 90, width: 330, height: 108 };
    const regions = [upper, { ...upper, y: 270 }].map((box, i) => {
      for (const l of own)
        if (l.box.y >= box.y && l.box.y < box.y + box.height && l.box.width < 100) {
          l.float = `t${i}`;
          l.furniture = "float";
        }
      return { id: `t${i}`, pageIndex: 0, kind: "table" as const, box, text: "" };
    });
    const whole = dividedTables(p, regions, floatMetrics([p]));
    return { regions, grid: whole && tableGrid(p, whole.id, whole.box, 10) };
  };

  it("reads the whole left side before the right one", () => {
    const { regions, grid } = tables([down(232, 90, 310)]);
    expect(regions).toHaveLength(1);
    expect(grid?.head).toBe(0);
    const first = cells(grid)?.map((r) => r[0]?.slice(0, 1));
    const [a, b, c, d] = ["A", "B", "C", "D"].map((t) => `P${t.repeat(t < "C" ? 8 : 7)}`);
    expect(first?.join("")).toBe(`${a}${b}${c}${d}`);
  });

  it("leaves the tables apart without that rule, or when a line crosses it", () => {
    expect(tables([]).regions).toHaveLength(2);
    const across = line("A sentence that runs over the rule from side to side", 100, 240);
    expect(tables([down(232, 90, 310)], [across]).regions).toHaveLength(2);
  });

  it("leaves the tables apart when more rules part their columns", () => {
    const rules = [down(232, 90, 310), down(290, 90, 310)];
    expect(tables(rules).regions).toHaveLength(2);
  });
});

describe("W-2155 a table that goes on from the page before", () => {
  const box = (y: number, height: number) => ({ x: 50, y, width: 320, height });
  const table = (index: number, y: number, rows: Array<[string, string, string]>, bold = false) => {
    const id = `t${index}`;
    const lines = rows
      .flatMap((r, i) => at(y + 14 * i, [50, r[0]], [180, r[1]], [280, r[2]]))
      .map((l, i) => ({
        ...l,
        float: id,
        furniture: "float" as const,
        runs: l.runs.map((r) =>
          bold && i < 3 ? { ...r, style: { ...r.style, bold: true } } : r,
        ) as Line["runs"],
      }));
    const where = page(index, lines);
    const area = box(y - 10, 14 * rows.length);
    const grid = tableGrid(where, id, area, 10) as TableGrid;
    return {
      where,
      float: { id, pageIndex: index, kind: "table" as const, box: area, text: "", grid },
    };
  };
  const first: Array<[string, string, string]> = [
    ["Place", "Kind", "Years"],
    ["Alder", "a mill by the river", "three"],
    ["Birch", "a farm on the hill", "eleven"],
    ["Cedar", "a house of stone", "six"],
  ];
  const more: Array<[string, string, string]> = [
    ["Damson", "a barn near the road", "two"],
    ["Elder", "a shop in the square", "nine"],
    ["Fir", "a school for all", "forty"],
  ];
  const head = (a: ReturnType<typeof table>, b: ReturnType<typeof table>) => {
    continuedTables([a.where, b.where], [a.float, b.float]);
    return b.float.grid.head;
  };

  it("has no headings when its first row is one more of the rows", () => {
    const [a, b] = [table(0, 500, first), table(1, 80, more)];
    expect(b.float.grid.head).toBe(1);
    expect(head(a, b)).toBe(0);
    expect(a.float.grid.head).toBe(1);
  });

  it("keeps headings that are printed again, or set apart", () => {
    const again: typeof more = [["Place", "Kind", "Age"], ...more];
    expect(head(table(0, 500, first), table(1, 80, again))).toBe(1);
    expect(head(table(0, 500, first), table(1, 80, more, true))).toBe(1);
  });

  it("is another table when text stands between them, or its columns do elsewhere", () => {
    const [a, b] = [table(0, 500, first), table(1, 80, more)];
    a.where.lines.push(line("The next table counts the trees of each place", 50, 700));
    expect(head(a, b)).toBe(1);
    const other = table(1, 80, more);
    for (const row of other.float.grid.rows)
      for (const l of row[1]?.lines ?? []) l.box = { ...l.box, x: l.box.x + 110, width: 20 };
    expect(head(table(0, 500, first), other)).toBe(1);
  });

  it("goes on past the footnotes of the page before", () => {
    const [a, b] = [table(0, 500, first), table(1, 80, more)];
    a.where.lines.push(line("4 Counted in the spring", 50, 700));
    expect(head(a, b)).toBe(0);
  });
});

describe("W-2156 figures right under a full row of names", () => {
  const rows = (second: [string, string, string]) => [
    ...at(100, [50, "Maker"], [180, "Sites"], [280, "Power"]),
    ...at(114, [50, second[0]], [180, second[1]], [280, second[2]]),
    ...at(134, [50, "Birch"], [180, "102"], [280, "351"]),
    ...at(148, [50, "Cedar"], [180, "92"], [280, "2072"]),
    ...at(162, [50, "Damson"], [180, "75"], [280, "200"]),
  ];

  it("are data, though a rule is drawn below them", () => {
    expect(shape(rows(["Alder", "300", "288"]), [90, 124, 172])?.head).toBe(1);
  });

  it("are not when they number the columns", () => {
    expect(shape(rows(["1", "2", "3"]), [90, 124, 172])?.head).toBe(2);
  });
});

describe("W-2344 a first row of measured figures", () => {
  const head = (first: string[], second: string[]) =>
    tableGrid(
      page(
        0,
        [first, second, ["(1.1)", "(2.2)", "(3.3)"]]
          .flatMap((r, i) =>
            at(200 + 14 * i, [50, r[0] ?? ""], [180, r[1] ?? ""], [280, r[2] ?? ""]),
          )
          .map((l) => ({ ...l, furniture: "float" as const })),
      ),
      "t",
      { x: 50, y: 190, width: 320, height: 42 },
      10,
    )?.head;

  it("names no column", () => {
    expect(head(["− 0.035", "0.456*", "0.024"], ["(0.039)", "(1.338)", "(0.071)"])).toBe(0);
  });
  it("is a heading when it holds years or a name", () => {
    expect(head(["2019", "2020", "2021"], ["0.1", "0.2", "0.3"])).toBe(1);
    expect(head(["Rate", "0.5", "0.6"], ["0.1", "0.2", "0.3"])).toBe(1);
  });
});

describe("W-2345 a heading cut at the columns' lines", () => {
  /** A table of five columns whose first row has the given headings, with their widths. */
  const headed = (...heads: Array<[x: number, width: number, text: string]>) => {
    const edges = [50, 116, 184, 251, 351, 397];
    const xs = [60, 138, 209, 294, 360];
    const row = (y: number, texts: string[]) =>
      at(y, ...texts.flatMap((t, c): Piece[] => (t ? [[xs[c] as number, t]] : [])));
    const lines = [
      ...heads.map(([x, width, text]) => ({ ...line(text, x, 99, { width }), float: "t" })),
      ...row(111, ["First", "Second", "Next", "Period", ""]),
      ...[123, 135, 147, 159].flatMap((y) => row(y, ["0.035", "0.456", "0.024", "0.042", "0.089"])),
    ];
    const paths = [90, 102, 114, 126, 138, 150, 162].flatMap((y) =>
      xs.map((_, c) => {
        const [x, end] = [edges[c] as number, edges[c + 1] as number];
        return { box: { x, y, width: end - x, height: 0 }, stroke: true, fill: false };
      }),
    );
    const g = tableGrid(
      page(0, lines, { paths }),
      "t",
      { x: 50, y: 88, width: 347, height: 76 },
      10,
    );
    return g?.rows[0]?.map((c) => [c.lines.map((l) => l.text).join(" "), c.span ?? 1]);
  };

  it("has one reach, and the row as many columns as the table", () => {
    expect(
      headed([117, 170, "Stage 2 (evaluation and reviewers feelings)"], [361, 25, "Third"]),
    ).toEqual([
      ["", 1],
      ["Stage 2 (evaluation and reviewers feelings)", 3],
      ["Third", 1],
    ]);
  });

  it("ends where another heading starts", () => {
    expect(headed([117, 80, "Stage 2"], [235, 60, "Periods"], [361, 25, "Third"])).toEqual([
      ["", 1],
      ["Stage 2", 1],
      ["Periods", 2],
      ["Third", 1],
    ]);
  });
});

describe("W-2158 a table cut below its headings", () => {
  const rows: Array<[string, string, string]> = [
    ["990", "WIN 209", "WAA20"],
    ["1021", "REM 209", "WAA12"],
    ["1030", "CCI 209", "WAA20"],
  ];
  const cut = (over: Line[]) => {
    const own = rows
      .flatMap((r, i) => at(200 + 14 * i, [50, r[0]], [180, r[1]], [280, r[2]]))
      .map((l) => ({ ...l, furniture: "float" as const }));
    const where = page(0, [...over, ...own]);
    const box = { x: 50, y: 190, width: 320, height: 42 };
    const grid = { ...(tableGrid(where, "t", box, 10) as TableGrid), head: 1 };
    cutBelowHeadings([where], [{ id: "t", pageIndex: 0, kind: "table", box, text: "", grid }]);
    return grid.head;
  };

  it("has no headings when a row of its columns stands over it", () => {
    expect(cut([line("1037", 50, 186), line("WIN 209", 180, 186), line("WAA20", 280, 186)])).toBe(
      0,
    );
  });

  it("keeps them under the last figures of another table", () => {
    expect(cut([line("All", 50, 186), line("924", 180, 186), line("1455", 280, 186)])).toBe(0);
    rows[0] = ["Place", "Height", "Width"];
    expect(cut([line("All", 50, 186), line("924", 180, 186), line("1455", 280, 186)])).toBe(1);
  });

  it("keeps them under a line of text, or a row further up", () => {
    expect(cut([line("The loads below were fired in a test barrel at the range", 50, 186)])).toBe(
      1,
    );
    expect(cut([line("1037", 50, 150), line("WIN 209", 180, 150), line("WAA20", 280, 150)])).toBe(
      1,
    );
  });
});

describe("W-2159 names under the first line of headings, over figures", () => {
  const rows = (first: string[], second: string[]) => {
    const cols = [50, 150, 220, 290];
    const row = (y: number, r: string[]) =>
      at(y, ...r.flatMap((t, i) => (t ? [[cols[i], t] as Piece] : [])));
    return [
      ...row(100, first),
      ...row(114, second),
      ...row(134, ["Alder", "4.1", "3.2", "7.3"]),
      ...row(148, ["Birch", "6.3", "2.7", "9.0"]),
      ...row(162, ["Cedar", "5.5", "1.4", "6.9"]),
    ];
  };

  it("are headings too", () => {
    const lines = rows(["", "Mean", "Mean", "Total"], ["Place", "height", "width", "size"]);
    expect(shape(lines, [90, 107, 172])?.head).toBe(2);
  });

  it("are not when values of the first row are run into them", () => {
    const lines = rows(["", "Mean", "Mean", "Total"], ["Place", "high 4.5", "wide 3.1", "size"]);
    expect(shape(lines, [90, 107, 172])?.head).toBe(1);
  });

  it("are not when a part further down names the columns anew", () => {
    const lines = [
      ...rows(["", "Mean", "Mean", "Total"], ["Place", "height", "width", "size"]),
      ...at(176, [50, "Place"], [150, "weight"], [220, "age"], [290, "girth"]),
      ...at(190, [50, "Alder"], [150, "21.1"], [220, "40.2"], [290, "1.3"]),
      ...at(204, [50, "Birch"], [150, "16.3"], [220, "52.7"], [290, "1.0"]),
    ];
    expect(shape(lines, [90, 107, 214])?.head).toBe(1);
  });

  it("are not when the row has a label and says there are no figures", () => {
    const lines = rows(["Place", "Height", "Width", "Total"], ["Oak", "n.a.", "n.a.", "n.a."]);
    expect(shape(lines, [90, 107, 172])?.head).toBe(1);
  });
});

describe("W-2157 a label wrapped over two lines", () => {
  const labels = (lines: Line[], rules = [90, 200]) =>
    cells(shape(lines, rules))?.map((r) => (r[0] as string).trim());

  it("is one label where its second line hangs as the text beside it does", () => {
    const rows = [
      ...at(100, [50, "Ruiter et al,"], [150, "Earlier work"], [250, "Time in the hall, quality"]),
      ...at(110, [56, "2017"], [150, "n = 90"], [256, "of life, cost"]),
      ...at(120, [256, "Follow-up after a year"]),
      ...at(130, [50, "Carl, 2017"], [150, "Later work"], [250, "Length of stay"]),
      ...at(140, [50, "Bonsrah"], [150, "Later work"], [250, "Number of rooms, length of"]),
      ...at(150, [56, "et al, 2018"], [150, "n = 159"], [256, "Stay in the ward"]),
      ...at(160, [56, "(review)"]),
    ];
    expect(labels(rows)).toEqual([
      "Ruiter et al, 2017",
      "Carl, 2017",
      "Bonsrah et al, 2018 (review)",
    ]);
  });

  it("is one label where the text of two columns beside it goes on", () => {
    const rows = [
      ...at(100, [50, "Product"], [130, "Delays often raise"], [240, "Delays can cause spoilage"]),
      ...at(110, [50, "Deterioration"], [130, "costs of assembly"], [240, "loss or safety risks"]),
      ...at(
        120,
        [50, "Standards and"],
        [130, "Standards focus on"],
        [240, "Certificates, controls on"],
      ),
      ...at(130, [50, "Tracing"], [130, "specifications too"], [240, "diseases and residues"]),
    ];
    expect(labels(rows)).toEqual(["Product Deterioration", "Standards and Tracing"]);
  });

  it("stays the label of its own row over figures, though it is set in", () => {
    const rows = [
      ...at(100, [50, "Sex"], [150, "All"], [250, "Share"]),
      ...at(110, [56, "Male"], [150, "45"], [250, "12.5"]),
      ...at(120, [56, "Female"], [150, "55"], [250, "11.0"]),
      ...at(130, [50, "Age"], [150, "38"], [250, "14.1"]),
    ];
    expect(labels(rows)).toEqual(["Sex", "Male", "Female", "Age"]);
  });

  it("names no column in a first row that nothing sets apart", () => {
    const rows = [
      ...at(100, [50, "Ruiter et al,"], [150, "Earlier work"], [250, "Time in the hall, quality"]),
      ...at(110, [56, "2017"], [150, "n = 90"], [256, "of life, cost"]),
      ...at(120, [50, "Carl, 2017"], [150, "Later work"], [250, "Length of stay"]),
      ...at(130, [50, "Bonsrah"], [150, "Later work"], [250, "Number of rooms, length of"]),
      ...at(140, [56, "et al, 2018"], [150, "n = 159"], [256, "stay in the ward"]),
      ...at(150, [256, "for a night"]),
    ];
    const g = shape(rows, [90, 200]);
    expect(g?.head).toBe(0);
    expect(cells(g)?.map((r) => r[0])).toEqual([
      "Ruiter et al, 2017",
      "Carl, 2017",
      "Bonsrah et al, 2018",
    ]);
  });

  it("keeps a cut row of names over rows of figures as the headings", () => {
    const rows = [
      ...at(100, [50, "Geographic"], [150, "Last 3"], [250, "Last 6"]),
      ...at(110, [56, "regions"], [156, "months"], [256, "months"]),
      ...at(120, [50, "North"], [150, "103"], [250, "562"]),
      ...at(130, [50, "South"], [150, "97"], [250, "1,336"]),
      ...at(140, [50, "East"], [150, "88"], [250, "283"]),
      ...at(150, [50, "West"], [150, "113"], [250, "226"]),
    ];
    const g = shape(rows, [90, 200]);
    expect(g?.head).toBe(1);
    expect(cells(g)?.[0]).toEqual(["Geographic regions", "Last 3 months", "Last 6 months"]);
    expect(cells(g)?.[1]).toEqual(["North", "103", "562"]);
  });

  it("is not told by lists of names side by side, each wrapped by itself", () => {
    const rows = [
      ...at(100, [50, "Adler Mills"], [150, "Nolan and Sons"], [250, "Thornbury Glass"]),
      ...at(110, [50, "Baker, Stone"], [150, "Norris"], [250, "Tiller Works"]),
      ...at(120, [60, "Builders"], [150, "Oakley Press"], [250, "Upton Rail"]),
      ...at(130, [50, "Highlight Films"], [150, "Porter Lines of"], [250, "Vickers"]),
      ...at(140, [60, "Studio"], [160, "Harbour"], [250, "Wendell"]),
      ...at(150, [50, "Carver"], [150, "Quill"], [250, "Yardley"]),
    ];
    expect(labels(rows)).toHaveLength(6);
  });

  it("is not told by rows of values, however they are centred", () => {
    const rows = [
      ...at(100, [50, "55140.0 55150.0"], [165, "E09B 10"], [250, "1.7 ± 0.1"]),
      ...at(110, [50, "55150.0 55152.0"], [165, "E09B 11"], [250, "1.9 ± 0.1"]),
      ...at(120, [56, "5154.2 5155.7"], [171, "E09C 2"], [250, "6.1 ± 0.6"]),
      ...at(130, [56, "5160.5 5164.0"], [171, "E09C 3"], [250, "7.8 ± 0.4"]),
      ...at(140, [56, "5166.0 5168.0"], [171, "E09C 4"], [250, "1.2 ± 0.1"]),
    ];
    expect(labels(rows)).toHaveLength(5);
  });

  it("is not told by names of one word beside cells that all start in lower case", () => {
    const rows = [
      ...at(100, [50, "Word"], [130, "In the first list"], [240, "In the second list"]),
      ...at(130, [50, "sound"], [130, "one full table"], [240, "two lines of a table"]),
      ...at(140, [50, "ajar"], [130, "one short line"], [240, "one line of a table"]),
      ...at(150, [50, "alike"], [130, "one full table"], [240, "one line of a table"]),
      ...at(160, [50, "able"], [130, "two short lines"], [240, "one full table of it"]),
    ];
    expect(labels(rows)?.slice(-3)).toEqual(["ajar", "alike", "able"]);
  });

  it("stays two rows where they are the whole table", () => {
    const rows = [
      ...at(100, [50, "Verb of state +"], [145, "The runner has"], [255, "The author has"]),
      ...at(110, [50, "“partly”"], [145, "partly run a race."], [255, "partly read a note."]),
    ];
    const g = shape(rows, [90, 200]);
    expect(g?.head).toBe(0);
    expect(cells(g)).toHaveLength(2);
  });

  it("starts a paragraph of its own where it is set in under a whole sentence", () => {
    const rows = [
      ...at(
        100,
        [50, "Come away from that window, she said,"],
        [240, "Saia dessa janela, ela disse,"],
      ),
      ...at(110, [50, "or are we out of soap once more."], [240, "ou acabou o sabão de novo."]),
      ...at(120, [60, "No, not at all."], [250, "Não, senhora, nada."]),
    ];
    expect(labels(rows)?.at(-1)).toBe("No, not at all.");
  });
});

describe("W-2350 a table over two facing pages", () => {
  const names = ["Share", "Parity", "Score", "Age", "Team"];
  const half = (index: number, rows: string[][], xs: number[], fold: "left" | "right") => {
    const id = `t${index}`;
    const lines = rows
      .flatMap((r, i) => at(100 + 14 * i, ...r.map((t, k): Piece => [xs[k] as number, t])))
      .filter((l) => l.text)
      .map((l) => ({ ...l, float: id, furniture: "float" as const }));
    const paths = rows.map((_, i) => ({
      box: { x: fold === "left" ? 0 : 50, y: 103 + 14 * i, width: 370, height: 0.5 },
      stroke: true,
      fill: false,
    }));
    const box = { x: fold === "left" ? 0 : 50, y: 90, width: 370, height: 14 * rows.length };
    let n = 0;
    const cells = rows.map((r) =>
      r.map((t) => ({ lines: t ? [lines[n++] as Line] : ([] as Line[]) })),
    );
    const grid: TableGrid = { rows: cells, head: 1 } as TableGrid;
    const float = { id, pageIndex: index, kind: "table" as const, box, text: "", grid };
    return { where: page(index, lines, { paths }), float };
  };
  const left = half(
    0,
    [["", "Stage 1"], ...names.map((n, i) => [n, `0.${i}2`])],
    [60, 200],
    "right",
  );
  const join = (rows: string[][], fold: "left" | "right" = "left") => {
    const b = half(1, rows, [80, 200], fold);
    const a = structuredClone(left);
    facingTables([a.where, b.where], [a.float, b.float]);
    return cells(b.float.grid);
  };
  const values = names.map((_, i) => [`1.${i}4`, `2.${i}6`]);

  it("gives the right half the names of its rows", () => {
    expect(join([["Tone", "Mood"], ...values])).toEqual([
      ["", "Tone", "Mood"],
      ...names.map((n, i) => [n, `1.${i}4`, `2.${i}6`]),
    ]);
  });
  it("leaves a table with names of its own, or that ends at the page's margin", () => {
    const own = names.map((n, i) => [`${n} two`, `2.${i}6`]);
    expect(join([["Tone", "Mood"], ...own])?.[1]).toEqual(["Share two", "2.06"]);
    expect(join([["Tone", "Mood"], ...values], "right")?.[1]).toEqual(["1.04", "2.06"]);
  });
});

describe("W-130 mixed weights in the vertical rules of a table", () => {
  function read(joints = true, blocked = false, height = 90) {
    const rows = [
      ["Region", "April", "May", "June"],
      ["West", "12", "31", "17"],
      ["East", "25", "26", "18"],
      ["North", "20", "40", "19"],
    ];
    const lines = rows.flatMap((row, i) =>
      at(105 + 20 * i, ...row.map((v, j): Piece => [60 + 80 * j, v])),
    );
    if (blocked) lines.push(...at(176, [205, "together"]));
    const paths = [90, 110, 130, 150, 180].flatMap((y) =>
      (joints ? [50, 130, 210, 290] : [50]).map((x) => ({
        box: { x, y, width: joints ? 80 : 320, height: 0.5 },
        stroke: true,
        fill: false,
      })),
    );
    for (const x of [130, 210, 290]) {
      const b = down(x, 90, 90);
      if (x === 210) {
        b.box.width = 2.2;
        b.box.height = height;
      }
      paths.push(b);
    }
    const grid = tableGrid(
      page(0, lines, { paths }),
      "t",
      { x: 50, y: 90, width: 320, height: 90 },
      10,
    );
    return cells(grid);
  }
  it("uses a thicker divider where the row borders meet on both sides", () => {
    expect(read()?.[1]).toEqual(["West", "12", "31", "17"]);
  });
  it("leaves a thick mark alone when it lacks cell joints or a word crosses it", () => {
    expect(read(true, false, 45)?.[1]).toEqual(["West", "12 31", "17"]);
    expect(read(false)?.[1]).toEqual(["West", "12 31", "17"]);
    expect(read(true, true)?.[1]).toEqual(["West", "12 31", "17"]);
  });
  it("keeps repeated words in their own ruled headings", () => {
    const cuts = [50, 170, 220, 270, 320, 370, 420];
    const columns = (y: number, text: string[]) =>
      at(y, ...text.map((s, i): Piece => [175 + 50 * i, s]));
    const top = columns(105, ["Landlord", "Landlord", "Landlord", "Average", "Change"]);
    const lines = [
      { ...line("", 175, 105, { runs: top.flatMap((l) => l.runs) }), float: "t" },
      ...columns(123, ["lower", "middle", "upper", "across", "since"]),
      ...columns(141, ["share", "share", "share", "sector", "2022"]),
      ...[0, 1, 2].flatMap((i) => [
        ...at(170 + 20 * i, [55, `Region ${i}`]),
        ...columns(170 + 20 * i, ["1", "2", "3", "4", "5"]),
      ]),
    ];
    const paths = [90, 155, 175, 195, 215].flatMap((y) =>
      cuts.slice(0, -1).map((x, i) => ({
        box: { x, y, width: (cuts[i + 1] as number) - x, height: 0.5 },
        stroke: true,
        fill: false,
      })),
    );
    for (const x of cuts) {
      const b = down(x, 90, 125);
      if (x === 320) b.box.width = 2.2;
      paths.push(b);
    }
    const grid = tableGrid(
      page(0, lines, { paths }),
      "t",
      { x: 50, y: 90, width: 370, height: 125 },
      10,
    );
    expect(cells(grid)?.[0]).toEqual([
      "",
      "Landlord lower share",
      "Landlord middle share",
      "Landlord upper share",
      "Average across sector",
      "Change since 2022",
    ]);
  });
});

describe("a centred label across the last row's undivided columns", () => {
  function totals(divided: boolean) {
    const rows = Array.from({ length: 10 }, (_, i) =>
      at(110 + i * 20, [60, "1"], [120, "2"], [180, "3"], [235, "4"], [310, "5"]),
    ).flat();
    return shape(
      [...rows, ...at(310, [155, "合"], [180, "計"], [310, "50"])],
      [94, 300, 318],
      [110, 170, 230, 290].map((x) => down(x, 94, divided || x === 290 ? 224 : 206)),
    );
  }
  it("reads the spaced label as one cell when the dividers stop above it", () => {
    const g = totals(false);
    expect(g?.rows.at(-1)?.[0]?.span).toBe(4);
    expect(
      cells(g)
        ?.at(-1)
        ?.map((s) => s.replaceAll(" ", "")),
    ).toEqual(["合計", "50"]);
  });
  it("respects borders drawn through the last row", () => {
    expect(cells(totals(true))?.at(-1)).toEqual(["", "合", "計", "", "50"]);
  });
});

describe("W-130 neighbouring cells with slightly different top lines", () => {
  const read = (text: string, shift = 3, offset = 0) => {
    const at = (y: number, ...values: string[]): Line[] =>
      values.flatMap((word, c) =>
        word ? [{ ...line(word, 50 + 110 * c, y, { size: 8 }), float: "t" }] : [],
      );
    const rows = [
      ...at(102, "Sample", "A", "B"),
      ...at(117, "Region", "North"),
      ...at(127, "Count", "Seven", "Five"),
      ...at(140, "Weight", "First value:"),
      ...at(140 - shift, "", "", text),
      ...at(150, "", "1.25 kg"),
      { ...line("1.5 kg", 270 + offset, 150 - shift, { size: 8 }), float: "t" },
      ...at(160, "", "or 2.75 lbs"),
      ...at(173, "Cost", "Free"),
    ];
    return cells(shape(rows, [90, 109, 190]));
  };
  it("keeps a label ending in a colon with its value when both start a little higher", () => {
    expect(read("Second value:")?.slice(2, 4)).toEqual([
      ["Count", "Seven", "Five"],
      ["Weight", "First value: 1.25 kg or 2.75 lbs", "Second value: 1.5 kg"],
    ]);
  });
  it("does not move an ordinary continuation, a line too far above, or an unaligned value", () => {
    expect(read("in total")?.[2]?.[2]).toBe("Five in total");
    expect(read("Second value:", 5)?.[2]?.[2]).toBe("Five Second value:");
    expect(read("Second value:", 3, 4)?.[2]?.[2]).toBe("Five Second value:");
  });
});
