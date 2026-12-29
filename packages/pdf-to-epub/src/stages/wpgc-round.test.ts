// WP-GC: cards, page feet, note marks, bands and header rows (W-1762 to W-1781).
import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { line, page, run } from "../../test/lines.ts";
import { candidate, para, show, stats, line as streamLine } from "../../test/stream.ts";
import type {
  Block,
  HeadingBlock,
  Line,
  PageLines,
  ParagraphBlock,
  PathBox,
  RawItem,
} from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { sideBoxes } from "./s6-boxes.ts";
import { columnGrid, orderPage, ownEdges } from "./s6-reading-order.ts";
import { joinPages } from "./s12-joins.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";
import { closedRows, inRuledCell } from "./s16-diagrams.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";
import { photoTable } from "./s16-photo-tables.ts";
import { tableGrid } from "./s16-tables.ts";

const PROSE = "and the words of this line run on across the whole of its column";
const path = (x: number, y: number, width: number, height: number, fill = true): PathBox => ({
  box: { x, y, width, height },
  fill,
  stroke: !fill,
});
const rule = (y: number, x = 50, width = 320) => path(x, y, width, 0.5);
const prose = (from: number, y: number, n: number, x = 50, width = 320): Line[] =>
  Array.from({ length: n }, (_, k) => line(`${from + k} ${PROSE}`, x, y + 12 * k, { width }));
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));
const bold = { bold: true, italic: false, mono: false, smallCaps: false, math: false };

describe("W-1762 a table set larger than the body", () => {
  // Rows in 13 pt under a 10 pt body; the rules part the header and each row.
  const large = (y: number, cells: string[]) =>
    cells.map((t, i) => line(t, 50 + 110 * i, y, { size: 13, width: 60 }));
  it("stays one table: its rows are no headings between two rules", () => {
    const rows = [
      ...large(62, ["Person", "Form", "Sense"]),
      ...large(86, ["first", "hablo", "speak"]),
      ...large(102, ["second"]),
      ...large(118, ["person", "hablas", "speak"]),
      ...large(142, ["third", "habla", "speaks"]),
      ...large(158, ["person"]),
      ...large(174, ["plural", "hablan", "speak"]),
    ];
    const p = page(0, [...rows, ...prose(0, 240, 20)], {
      paths: [rule(60), rule(82), rule(138), rule(194)],
    });
    const tables = floatsOf(p).filter((f) => f.kind === "table");
    expect(tables).toHaveLength(1);
    // The box is the whole frame's, not one of its halves' words.
    expect(tables[0]?.box.width).toBe(320);
    expect((tables[0]?.box.y ?? 0) + (tables[0]?.box.height ?? 0)).toBeGreaterThan(194);
  });
});

describe("W-1763 what a header cell spans", () => {
  const cell = (text: string, x: number, y: number) => ({ ...line(text, x, y), float: "t" });
  const box = { x: 50, y: 70, width: 300, height: 100 };
  const row = (y: number, labels: string[], step = 60) =>
    labels.flatMap((t, i) => (t ? [cell(t, 55 + i * step, y)] : []));
  const spans = (g: ReturnType<typeof tableGrid>, r: number) => g?.rows[r]?.map((c) => c.span ?? 1);

  it("reads the reach of a group label from its drawn cell", () => {
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    const lines = [
      cell("Group", 185, 85),
      ...row(100, ["Name", "a", "b", "c", "d"]),
      ...row(118, ["one", "11", "12", "13", "14"]),
      ...row(136, ["two", "21", "22", "23", "24"]),
      ...row(154, ["three", "31", "32", "33", "34"]),
    ];
    // The verticals between the four columns stop under the group's cell.
    const paths = [
      ...[72, 90, 106, 124, 142, 160].map((y) => rule(y, 50, 300)),
      upright(110, 72, 88),
      ...[170, 230, 290].map((x) => upright(x, 90, 70)),
    ];
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    const at = g?.rows[0]?.find((c) => c.lines[0]?.text === "Group");
    expect(at?.span).toBe(4);
  });

  it("counts the columns a drawn head cell covers as empty in a chart (should not fire)", () => {
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    // Two groups of months over bars drawn in empty cells: no table, though its heads are merged.
    const chart = (value: string) => [
      cell("First", 200, 85),
      cell("Second", 440, 85),
      ...row(100, ["Work", ...Array.from({ length: 8 }, (_, i) => String(i + 1))]),
      ...row(118, ["Task", ...Array.from({ length: 8 }, () => value)]),
    ];
    const wide = { ...box, width: 540, height: 60 };
    const paths = [
      ...[72, 90, 106, 124].map((y) => rule(y, 50, 540)),
      ...[110, 350].map((x) => upright(x, 72, 52)),
      ...[170, 230, 290, 410, 470, 530].map((x) => upright(x, 90, 34)),
    ];
    const grid = (value: string) =>
      tableGrid(page(0, chart(value), { paths, width: 640 }), "t", wide, 10);
    expect(grid("5")?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 4, 4]);
    expect(grid("")).toBeUndefined();
  });

  it("still spans a label come in pieces across its columns, beside a group's drawn cell", () => {
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    const lines = [
      cell("Group", 157, 85),
      // Its words come as pieces of their own, the first across the columns' line.
      {
        ...line("", 0, 85, {
          runs: [run("25", 280, 85, { width: 14 }), run("- 34", 294.2, 85, { width: 18 })],
        }),
        float: "t",
      },
      ...row(100, ["Name", "a", "b", "c", "d"]),
      ...row(118, ["one", "11", "12", "13", "14"]),
      ...row(136, ["two", "21", "22", "23", "24"]),
      ...row(154, ["three", "31", "32", "33", "34"]),
    ];
    const paths = [
      ...[72, 90, 106, 124, 142, 160].map((y) => rule(y, 50, 300)),
      ...[110, 230].map((x) => upright(x, 72, 88)),
      ...[170, 290].map((x) => upright(x, 90, 70)),
    ];
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    expect(g?.rows[0]?.map((c) => [c.lines.map((l) => l.text).join(" "), c.span ?? 1])).toEqual([
      ["", 1],
      ["Group", 2],
      ["25 - 34", 2],
    ]);
  });

  it("keeps a wide group label whole in its drawn cell, its border a little off the columns'", () => {
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    const lines = [
      { ...line("Second group of", 145, 82, { width: 75 }), float: "t" },
      { ...line("names", 185, 92, { width: 30 }), float: "t" },
      { ...line("Third", 285, 87, { width: 30 }), float: "t" },
      ...row(108, ["Name", "A", "B", "C", "D"]),
      ...row(126, ["one", "11", "12", "13", "14"]),
      ...row(144, ["two", "21", "22", "23", "24"]),
      ...row(162, ["three", "31", "32", "33", "34"]),
    ];
    const paths = [
      ...[72, 98, 114, 132, 150, 168].map((y) => rule(y, 50, 300)),
      upright(110, 72, 96),
      upright(235, 72, 26),
      ...[170, 230, 290].map((x) => upright(x, 98, 70)),
    ];
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    expect(g?.rows[0]?.map((c) => c.lines.map((l) => l.text).join(" "))).toEqual([
      "",
      "Second group of names",
      "Third",
    ]);
    expect(spans(g, 0)).toEqual([1, 2, 2]);
  });

  it("does not let a drawn cell name a column of the group before it (should not fire)", () => {
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    // The names go round in twos; the second label's cell was drawn one column too wide.
    const lines = [
      cell("First", 125, 85),
      cell("Second", 245, 85),
      ...row(100, ["Name", "F", "M", "F", "M"]),
      ...row(118, ["one", "11", "12", "13", "14"]),
      ...row(136, ["two", "21", "22", "23", "24"]),
      ...row(154, ["three", "31", "32", "33", "34"]),
    ];
    const drawn = (border: number) => [
      ...[72, 90, 106, 124, 142, 160].map((y) => rule(y, 50, 300)),
      ...[110, border].map((x) => upright(x, 72, 88)),
      ...[170, 230, 290].map((x) => upright(x, 90, 70)),
    ];
    const at = (border: number) => {
      const g = tableGrid(page(0, lines, { paths: drawn(border) }), "t", box, 10);
      return g?.rows[0]?.find((c) => c.lines[0]?.text === "Second")?.span ?? 1;
    };
    expect(at(230)).toBe(2);
    expect(at(170)).toBe(1);
  });

  it("keeps a label over its own column where its left border was not drawn (should not fire)", () => {
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    const top = (x: number) => {
      const lines = [
        cell("Source", x, 85),
        ...row(100, ["Name", "a", "b", "c", "d"]),
        ...row(118, ["one", "11", "12", "13", "14"]),
        ...row(136, ["two", "21", "22", "23", "24"]),
        ...row(154, ["three", "31", "32", "33", "34"]),
      ];
      const paths = [
        ...[72, 90, 106, 124, 142, 160].map((y) => rule(y, 50, 300)),
        ...[110, 170, 230].map((v) => upright(v, 72, 88)),
        upright(290, 90, 70),
      ];
      const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
      return g?.rows[0]?.find((c) => c.lines[0]?.text === "Source")?.span ?? 1;
    };
    expect(top(292)).toBe(1);
    expect(top(262)).toBe(2);
  });

  it("does not label figures with a row's name that runs wide (should not fire)", () => {
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    const g = (second: string) => {
      const lines = [
        cell("Net tax", 60, 85),
        ...row(85, ["", "", "9,635", "(11)"]),
        ...row(100, ["Withheld", second, "", ""]),
        ...row(118, ["Half year", "12", "", ""]),
        ...row(136, ["Paid before", "10", "8", "(12)"]),
        ...row(154, ["Still due", "13", "7", "(13)"]),
      ];
      const paths = [
        ...[72, 90, 106, 124, 142, 160].map((y) => rule(y, 50, 240)),
        ...[170, 230].map((x) => upright(x, 72, 88)),
        upright(110, 90, 70),
      ];
      return tableGrid(page(0, lines, { paths }), "t", { ...box, width: 240 }, 10);
    };
    expect(spans(g("11"), 0)?.[0]).toBe(1);
    // With a name of its own under the label, the figures' column is one of its group.
    expect(spans(g("Amount"), 0)?.[0]).toBe(2);
  });

  it("makes names repeated under each group a second header row", () => {
    const lines = [
      ...[["Periods", 55] as const, ["Before", 155] as const, ["After", 275] as const].map(
        ([t, x]) => cell(t, x, 76),
      ),
      ...row(94, ["Models", "men", "women", "men", "women"]),
      ...row(112, ["one", "11", "12", "13", "14"]),
      ...row(130, ["two", "21", "22", "23", "24"]),
      ...row(148, ["three", "31", "32", "33", "34"]),
    ];
    const upright = (x: number, y: number) => path(x, y, 0.3, 160 - y);
    const paths = [
      ...[72, 90, 108, 160].map((y) => rule(y, 50, 300)),
      ...[50, 110, 230, 350].map((x) => upright(x, 72)),
      ...[170, 290].map((x) => upright(x, 90)),
    ];
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    expect(spans(g, 0)).toEqual([1, 2, 2]);
    expect(g?.head).toBe(2);
  });

  it("keeps a head wider than its short cells to its own column", () => {
    const lines = [
      ...[
        ["Gender", 55, 30] as const,
        ["Singular", 115, 40] as const,
        ["Plural", 165, 30] as const,
      ].map(([t, x, width]) => ({ ...line(t, x, 85, { width }), float: "t" })),
      ...[
        ["one", "el", "los"],
        ["two", "la", "las"],
        ["three", "un", "unos"],
      ].flatMap((r, i) => [
        cell(r[0] as string, 55, 103 + 18 * i),
        cell(r[1] as string, 115, 103 + 18 * i),
        cell(r[2] as string, 165, 103 + 18 * i),
      ]),
    ];
    const paths = [72, 90, 145].map((y) => rule(y, 50, 160));
    const g = tableGrid(page(0, lines, { paths }), "t", { ...box, width: 160, height: 75 }, 10);
    expect(g?.rows[0]?.map((c) => c.lines[0]?.text)).toEqual(["Gender", "Singular", "Plural"]);
  });

  it("keeps a head set in pieces whole over its own column", () => {
    const lines = [
      ...row(85, ["Kind", "", "", "HCl"], 50),
      // One line of text: "CO", a small "2", "+ CO" past the columns' midpoint, and the next head.
      {
        ...line("", 0, 85, {
          runs: [
            run("CO", 105, 85, { width: 9 }),
            run("2", 114, 86, { width: 3, size: 6, script: "sub" }),
            run("+ CO", 119, 85, { width: 21 }),
            run("O", 155, 85, { width: 8 }),
            run("2", 163, 86, { width: 3, size: 6, script: "sub" }),
          ],
        }),
        float: "t",
      },
      ...[0, 1, 2].flatMap((k) =>
        ["one", "0.2", "0.4", "0.1"].map((t, i) => ({
          ...line(t, 55 + 50 * i, 103 + 16 * k, { width: 14 }),
          float: "t",
        })),
      ),
    ];
    const paths = [72, 92, 145].map((y) => rule(y, 50, 180));
    const g = tableGrid(page(0, lines, { paths }), "t", { ...box, width: 180, height: 75 }, 10);
    expect(
      g?.rows[0]?.map((c) =>
        c.lines
          .map((l) => l.text)
          .join(" ")
          .replace(/ /g, ""),
      ),
    ).toEqual(["Kind", "CO2+CO", "O2", "HCl"]);
  });

  it("spreads a lone setting over every column", () => {
    const lines = [
      cell("k = 1.9", 55, 85),
      ...row(100, ["Name", "a", "b", "c", "d"]),
      ...row(118, ["one", "11", "12", "13", "14"]),
      ...row(136, ["two", "21", "22", "23", "24"]),
    ];
    const paths = [72, 90, 106, 142].map((y) => rule(y, 50, 300));
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    expect(g?.head).toBe(2);
    expect(g?.rows[0]?.[0]?.span).toBe(5);
  });
});

describe("W-1764 a bold head over plain cells", () => {
  const words = (heavy: boolean, y: number, cells: string[], names = false) =>
    cells.map((t, i) => ({
      ...line(t, 60 + 130 * i, y, heavy || (names && i === 0) ? { style: bold } : {}),
      float: "t",
    }));
  const grid = (heavy: boolean, names = false) =>
    tableGrid(
      page(
        0,
        [
          ...words(heavy, 90, ["SPANISH", "ENGLISH"]),
          ...words(false, 103, ["contento", "happy"], names),
          ...words(false, 116, ["cansado", "tired"], names),
          ...words(false, 129, ["triste", "sad"], names),
        ],
        { paths: [path(180, 78, 0.5, 58), rule(78, 50, 260), rule(136, 50, 260)] },
      ),
      "t",
      { x: 50, y: 78, width: 260, height: 58 },
      10,
    );
  it("is one over the rows' bold names too", () => {
    expect(grid(true, true)?.rows).toHaveLength(4);
  });
  it("is a row of its own, though the entries open in lower case", () => {
    const g = grid(true);
    expect(g?.rows).toHaveLength(4);
    expect(g?.rows[0]?.map((c) => c.lines.map((l) => l.text).join(" "))).toEqual([
      "SPANISH",
      "ENGLISH",
    ]);
  });
});

describe("W-1765 a caption in the table's own band", () => {
  const TITLE = "Table 7 Test results by method";
  const table = (caption: Line[], bands: PathBox[]) => {
    const row = (y: number, cells: string[]) => cells.map((t, i) => line(t, 60 + 110 * i, y));
    return page(
      0,
      [
        ...caption,
        ...row(118, ["Method", "Fitness", "Time"]),
        ...row(136, ["one", "0.25", "14"]),
        ...row(150, ["two", "0.50", "15"]),
        ...row(164, ["three", "0.75", "16"]),
        ...prose(0, 200, 20),
      ],
      { paths: [...bands, rule(80), rule(124), rule(170)] },
    );
  };
  const captions = (p: PageLines) =>
    floatsOf(p).map((f) => (f.caption ?? []).map((l) => l.text).join(" "));
  const title = (y = 92) => line(TITLE, 60, y, { style: bold });

  it("is the table's caption, and the header row stays a header", () => {
    const p = table([title()], [path(50, 80, 320, 22)]);
    const [f] = floatsOf(p);
    expect((f?.caption ?? []).map((l) => l.text)).toEqual([TITLE]);
    const g = tableGrid(p, f?.id ?? "", f?.box ?? { x: 0, y: 0, width: 0, height: 0 }, 10);
    expect(g?.rows[0]?.map((c) => c.lines[0]?.text)).toEqual(["Method", "Fitness", "Time"]);
  });
  it("takes the band's second line, the band drawn as two fills", () => {
    const p = table(
      [title(), line("over ten runs of each", 60, 103)],
      [path(50, 80, 320, 14), path(50, 94, 320, 13)],
    );
    expect(captions(p)).toEqual([`${TITLE} over ten runs of each`]);
  });
  it("leaves a band that holds other cells, or a plain line, alone (should not fire)", () => {
    const beside = table(
      [title(), line("Unit", 320, 92, { style: bold })],
      [path(50, 80, 320, 22)],
    );
    expect(captions(beside).join()).not.toContain(TITLE);
    const plain = table([line(TITLE, 60, 92)], [path(50, 80, 320, 22)]);
    expect(captions(plain).join()).not.toContain(TITLE);
  });
});

/** Two columns of text, x 50–200 and 220–370. */
const column = (i: number, x: number, from: number, n: number, width = 150) =>
  Array.from({ length: n }, (_, k) =>
    line(`${i}${k} the quick brown fox jumped`, x, from + 12 * k, { width }),
  );
const texts = (p: PageLines, grid?: ReturnType<typeof columnGrid>) =>
  orderPage(p, grid ? { grid } : {}).regions.flatMap((r) => r.lines.map((l) => l.text));

describe("W-1762 the rules under a list's web addresses", () => {
  it("frame no table: each underlines its own line", () => {
    const entry = (k: number, y: number) => [
      // A justified line over a long address: its words stand far apart, as cells do.
      line(`Portal${k}`, 50, y, { width: 40 }),
      line("of the", 180, y, { width: 40 }),
      line("town", 330, y, { width: 40 }),
      line(`https://example.org/a/long/address/that/fills/the/whole/line/${k}`, 50, y + 14, {
        width: 320,
      }),
      line(`Office ${k}. Town: Council, 2022.`, 50, y + 28, { width: 200 }),
    ];
    const large = (l: Line): Line => ({ ...l, size: 13 });
    const lines = [...entry(1, 60), ...entry(2, 102), ...entry(3, 144)].map(large);
    // Body text in smaller type elsewhere sets the body size.
    const p = page(0, [...lines, ...prose(0, 240, 20)], {
      paths: [rule(75), rule(117), rule(159)],
    });
    expect(floatsOf(p)).toHaveLength(0);
  });
});

describe("W-1766 a page's own column edges inside the book's gutter", () => {
  it("reads a last page's few lines column by column", () => {
    // On the other pages the right column is indented text, so the gutter is 200 to 236.
    const pages = Array.from({ length: 6 }, (_, i) =>
      page(i, [...column(i, 50, 60, 36), ...column(i + 10, 236, 60, 36, 134)]),
    );
    // The last page's entry hangs: its first line starts at the right column's true edge, inside
    // that gutter, and its few lines stand between the left column's.
    const right = [
      line("9 Moles, Lee. The method of work", 212, 88, { width: 158 }),
      ...column(9, 236, 100, 2, 134),
    ];
    const last = page(6, [...column(8, 50, 60, 20), ...right]);
    const got = texts(last, columnGrid([...pages, last]));
    expect(got.map((t) => t[0]).join("")).toBe(`${"8".repeat(20)}999`);
  });
  it("needs the two columns side by side", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      page(i, [...column(i, 50, 60, 36), ...column(i + 10, 236, 60, 36, 134)]),
    );
    const grid = columnGrid(pages) as NonNullable<ReturnType<typeof columnGrid>>;
    const right = [...column(9, 212, 160, 20, 158), ...column(9, 236, 400, 2, 134)];
    // Eight lines beside the text; then eight over it (a list, and the text beside its picture).
    expect(ownEdges([...column(8, 50, 160, 8), ...right], 10, grid, [], 30)).toHaveLength(1);
    expect(ownEdges([...column(8, 50, 60, 8), ...right], 10, grid, [], 30)).toHaveLength(0);
  });
  it("does not part a list of names from the words beside each (should not fire)", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      page(i, [...column(i, 50, 60, 36), ...column(i + 10, 236, 60, 36, 134)]),
    );
    const grid = columnGrid(pages) as NonNullable<ReturnType<typeof columnGrid>>;
    const names = (name: (i: number) => string) =>
      [0, 1, 2].flatMap((i) => [
        line(name(i), 50, 60 + 36 * i, { width: 120 }),
        ...column(i, 212, 60 + 36 * i, 3, 158),
      ]);
    expect(
      ownEdges(
        names((i) => `some words of part ${i}`),
        10,
        grid,
        [],
        12,
      ),
    ).toHaveLength(1);
    expect(
      ownEdges(
        names((i) => `branch-lengths-part-${i}.tsv`),
        10,
        grid,
        [],
        12,
      ),
    ).toHaveLength(0);
  });
  it("needs most of the page's lines to stay out of the gap", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      page(i, [...column(i, 50, 60, 36), ...column(i + 10, 236, 60, 36, 134)]),
    );
    const grid = columnGrid(pages) as NonNullable<ReturnType<typeof columnGrid>>;
    // Full-width text, then six examples whose two halves happen to meet at the gap.
    const examples = [...column(8, 50, 360, 6), ...column(9, 212, 360, 6, 158)];
    const text = (n: number) => column(7, 50, 60, n, 320);
    expect(ownEdges([...text(4), ...examples], 10, grid, [], 16)).toHaveLength(1);
    expect(ownEdges([...text(7), ...examples], 10, grid, [], 19)).toHaveLength(0);
    expect(ownEdges([...text(20), ...examples], 10, grid, [], 32)).toHaveLength(0);
    // Nor are the examples read by themselves, a block of a page that holds more.
    expect(ownEdges(examples, 10, grid, [], 12)).toHaveLength(1);
    expect(ownEdges(examples, 10, grid, [], 32)).toHaveLength(0);
    // A full-width table's labels stand in the first column, beside cells that cross the gap.
    const cells = column(5, 130, 40, 3, 320);
    expect(ownEdges([...examples, ...cells], 10, grid, [], 15)).toHaveLength(1);
    const labels = column(4, 50, 40, 3, 60);
    expect(ownEdges([...examples, ...cells, ...labels], 10, grid, [], 18)).toHaveLength(0);
  });
});

it("keeps a paragraph's last line with it over a blank and two names in columns (W-1766)", () => {
  const wide = prose(1, 60, 9);
  const names = [50, 230].flatMap((x) =>
    ["Ann Hill of the river office", "Director of water and the land", "The Office for Rivers"].map(
      (t, i) => line(t, x, 220 + 12 * i, { width: 140 - 10 * i }),
    ),
  );
  const last = line("the end of it all.", 50, 168, { width: 200 });
  const regions = orderPage(page(0, [...wide, last, ...names])).regions;
  expect(regions[0]?.lines.at(-1)?.text).toBe(last.text);
  expect(regions).toHaveLength(3);
});

describe("W-1767 a card with a title tab", () => {
  const card = (y: number, name: string) => ({
    lines: [
      line(name, 70, y + 12, { width: 60 }),
      line(`${name} text that is set in the card and runs on`, 70, y + 34, { width: 250 }),
      line(`${name} more text that is set in the card`, 70, y + 46, { width: 250 }),
      line(`${name} and still more text in the card`, 70, y + 58, { width: 250 }),
    ],
    paths: [path(60, y, 90, 18), path(60, y + 18, 290, 50, false)],
  });
  it("reads each card whole, title first", () => {
    const a = card(100, "Alpha");
    const b = card(180, "Bravo");
    const left = [line("Side note words here", 5, 140, { width: 40 })];
    const p = page(0, [...prose(0, 40, 4), ...left, ...a.lines, ...b.lines, ...prose(5, 280, 8)], {
      paths: [...a.paths, ...b.paths],
    });
    const got = texts(p);
    const at = got.indexOf("Alpha");
    expect(got.slice(at, at + 4).every((t) => t.startsWith("Alpha"))).toBe(true);
    const next = got.indexOf("Bravo");
    expect(got.slice(next, next + 4).every((t) => t.startsWith("Bravo"))).toBe(true);
  });
  it("holds with nothing on its own rows, when text stands to its side elsewhere", () => {
    const a = card(100, "Alpha");
    const boxes = (side: Line[]) =>
      sideBoxes(page(0, [...side, ...a.lines, ...prose(5, 210, 8)], { paths: a.paths }), 10);
    expect(boxes([line("Side note words", 5, 260, { width: 40 })])[0]?.beside).toBe(true);
    expect(boxes([])[0]?.beside).toBe(false);
  });
  it("reads a framed abstract over the text where it stands (should not fire)", () => {
    const a = card(100, "Alpha");
    const head = line("1 Opening", 60, 190, { width: 50 });
    const p = page(0, [...prose(0, 40, 4), ...a.lines, head, ...prose(5, 210, 8)], {
      paths: a.paths,
    });
    const got = texts(p);
    expect(got.indexOf("Alpha")).toBeGreaterThan(0);
    expect(got.indexOf("1 Opening")).toBeGreaterThan(got.indexOf("Alpha"));
  });
  it("takes no two labels stacked over a picture for one (should not fire)", () => {
    const labels = [
      line("Alpha of the first example", 60, 112, { width: 80 }),
      line("A town of the second example", 60, 130, { width: 150 }),
    ];
    const paths = [path(55, 100, 90, 18), path(55, 118, 160, 18)];
    const p = page(0, [...labels, ...prose(0, 160, 12)], { paths });
    expect(sideBoxes(p, 10).filter((b) => b.card)).toEqual([]);
  });
});

describe("W-1768 a page's foot line under one column", () => {
  const foot = (extra: Partial<Line>) => ({
    ...line("Publisher of the journal, Town", 50, 560, { size: 8, width: 120 }),
    ...extra,
  });
  const two = (f: Line) =>
    page(0, [...column(1, 50, 60, 36), ...column(2, 220, 60, 36), f] as Line[]);
  it("is read after the last column", () => {
    const got = texts(two(foot({ artifactSentence: true })));
    expect(got.at(-1)).toContain("Publisher");
  });
  it("leaves a column's own last line in its column (should not fire)", () => {
    const got = texts(two(foot({})));
    expect(got.at(-1)).not.toContain("Publisher");
  });
  it("does not stop a paragraph from running on over the page", () => {
    const FULL = "a line of words that runs all the way across the measure of text";
    const full = (p: number, y: number, t = FULL) => streamLine(t, 50, y, { page: p, width: 300 });
    const joined = (pageFoot: boolean) => {
      const ending = para([
        ...Array.from({ length: 39 }, (_, k) => full(0, 60 + 12 * k)),
        full(0, 528, "and so we walked on towards the"),
      ]);
      const next = para([full(1, 60, "river, which was cold."), full(1, 72)]);
      const blocks = joinPages({
        pages: [
          [
            ending,
            para([
              {
                ...full(0, 560, "Publisher of the journal, Town."),
                pageFoot,
              },
            ]),
          ],
          [next],
        ].map((blocks, index) => ({ index, label: String(index + 1), blocks })),
        stats: stats(),
        targets: [],
      }).blocks;
      return show((blocks[0] as ParagraphBlock).content);
    };
    expect(joined(true)).toContain("towards the |1|river, which");
    expect(joined(false)).not.toContain("river");
  });
});

describe("W-1769 note marks in type as large as the page's text", () => {
  const body = Array.from({ length: 30 }, (_, k) =>
    item(`${k} ${PROSE}`, 50, 200 + 9 * k, { size: 7 }),
  );
  const temperature = (value = "12.3", unit = "C, as measured", mark = "◦", x = 86, y = 100) =>
    buildLines(
      cleanRuns(
        itemsPage([
          item("A reading of", 0, 100, { width: 46, size: 12 }),
          item(value, 50, 100, { width: 30, size: 12 }),
          item(mark, 82, 95.5, { width: 4, size: 8 }),
          item(unit, x, y, { size: 12 }),
          ...body,
        ]),
      ),
      0,
    );
  it("keeps a raised degree ring with its number and unit over small print", () => {
    const row = temperature()[0];
    expect(row?.text.replace(/\s/gu, "")).toBe("Areadingof12.3◦C,asmeasured");
    expect(row?.runs.find((r) => r.text === "◦")?.script).toBe("sup");
    expect(temperature("38", "F.", "°")[0]?.text.replace(/\s/gu, "")).toBe("Areadingof38°F.");
  });
  it("does not take a bullet, a circle between variables or a distant label", () => {
    for (const lines of [
      temperature("x"),
      temperature("28", "Chart"),
      temperature("28", "C", "•"),
      temperature("28", "C", "◦", 98),
      temperature("28", "C", "◦", 86, 114),
    ]) {
      expect(lines[0]?.text).toMatch(/^[◦•]$/u);
    }
  });
  const names = (marks: string[], name = "Ann Smith"): RawItem[] => {
    let x = 50;
    const next = (t: string, y: number, size: number) => {
      const i = item(t, x, y, { size });
      x += i.width;
      return i;
    };
    return marks.flatMap((m) => [next(name, 100, 11), next(m, 95, 6.03), next(", ", 100, 11)]);
  };
  const top = (marks: string[], name?: string) =>
    buildLines(cleanRuns(itemsPage([...names(marks, name), ...body])), 0)[0]?.text.replace(
      /\s/gu,
      "",
    );
  it("stay on the names' line", () => {
    expect(top(["1", "1,2", "3*"])).toBe("AnnSmith1,AnnSmith1,2,AnnSmith3*,");
  });
  it("only as digits and note signs (should not fire)", () => {
    expect(top(["see", "see", "see"])).toBe("see");
  });
  it("only after a word, not after a formula's letter (should not fire)", () => {
    expect(top(["2", "3", "2"], "+ x")).toBe("2");
  });
  it("all of a row or none: one off its word would leave a hole (should not fire)", () => {
    const off = names(["1", "2", "3"]);
    // The last mark and the comma after it, half an em on.
    const moved = off.map((it, i) => (i < 7 ? it : { ...it, x: it.x + 5 }));
    const lines = buildLines(cleanRuns(itemsPage([...moved, ...body])), 0);
    expect(lines[0]?.text.replace(/\s/gu, "")).toBe("1");
  });
  it("only after a word read left to right (should not fire)", () => {
    expect(top(["11", "12", "11"], "\u05e7\u05e8\u05d9\u05e4\u05d8\u05d5")).toBe("11");
  });
});

const head = (text: string, p: number, y = 100, size = 14, heavy = false) =>
  candidate([streamLine(text, 150, y, { page: p, size, bold: heavy })], {});
const long = (p: number, y = 300) =>
  para([
    streamLine(
      "This paragraph runs on for long enough to be body text and not any kind of heading at all, with more than forty words in it so that the page it sits on is a page of text and never a title page, whatever else is on it.",
      50,
      y,
      { page: p, width: 300 },
    ),
    streamLine("and more words.", 50, y + 12, { page: p }),
  ]);
const settled = (blocks: Block[]) =>
  settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() })
    .blocks.filter((b): b is HeadingBlock => b.kind === "heading")
    .map((h) => `${inlinesText(h.label ?? [])} ${inlinesText(h.content)}`.trim());

describe("W-1770 addresses are no headings", () => {
  const paper = (extra: Block[]) => [
    ...extra,
    long(1),
    head("Methods", 2),
    long(2),
    head("Results", 3),
    long(3),
  ];
  it("nor are the lines stacked with one", () => {
    const got = settled(
      paper([
        head("Received in spring, printed in autumn", 1, 100),
        head("Under an open licence", 1, 118),
        head("(https://licences.example.org/by/4.0)", 1, 136),
      ]),
    );
    expect(got).toEqual(["Methods", "Results"]);
  });
  it("a title that names a mailbox stays, and so does a head apart from one (should not fire)", () => {
    const got = settled(
      paper([head("Contact team@example.org", 1, 100), head("Welcome to the desk", 1, 200)]),
    );
    expect(got).toContain("Contact team@example.org");
    expect(got).toContain("Welcome to the desk");
  });
});

describe("W-1777 names with note marks", () => {
  const sup = (text: string) => ({ kind: "text" as const, text, style: { sup: true } });
  const names = (...content: HeadingBlock["content"]) => {
    const h = head("x", 1, 100) as HeadingBlock;
    return settled([
      { ...h, content },
      long(1),
      head("Methods", 2),
      long(2),
      head("Results", 3),
      long(3),
    ]);
  };
  const text = (t: string) => ({ kind: "text" as const, text: t });
  it("are the authors, no section", () => {
    expect(names(text("Anna Hill"), sup("1,2"), text(", Boris Lake"), sup("1"))).toEqual([
      "Methods",
      "Results",
    ]);
  });
  it("a title with one note mark stays (should not fire)", () => {
    expect(names(text("Hill Farms and Lake Farms"), sup("1"))).toHaveLength(3);
    expect(
      names(text("Effects of CO"), sup("2"), text(" on growth of wheat"), sup("1")),
    ).toHaveLength(3);
  });
});

describe("W-1771 numbered heads that ask, or fill a narrow column", () => {
  const listed = (marker: string, title: string, p: number, size: number): Block =>
    ({
      kind: "list",
      id: `l${p}`,
      pageIndex: p,
      box: { x: 50, y: 90, width: 200, height: 14 },
      ordered: true,
      lines: [streamLine(`${marker} ${title}`, 50, 100, { page: p, size })],
      items: [{ marker, content: [{ kind: "text", text: title }] }],
    }) as unknown as Block;
  const doc = (size: number) =>
    settled([
      listed("1.", "The terms of a licence", 1, 14),
      long(1),
      listed("2.", "Which licence to choose?", 2, size),
      long(2),
      listed("3.", "What to do next", 3, 14),
      long(3),
    ]);
  it("a head larger than the body may end in a question mark", () => {
    expect(doc(14).join("|")).toContain("Which licence to choose?");
  });
  it("a question in body type stays a list's (should not fire)", () => {
    expect(doc(10).join("|")).not.toContain("Which licence to choose?");
  });
  it("a numbered title on five short lines is a heading, set flush", () => {
    const rows = ["2. A TITLE", "THAT FILLS", "FIVE SHORT", "LINES OF A", "NARROW COLUMN"];
    const verse = (rs: string[]): Block =>
      ({
        kind: "verse",
        id: "v2",
        pageIndex: 2,
        box: { x: 150, y: 100, width: 90, height: 80 },
        lines: rs.map((r, i) => streamLine(r, 150, 100 + 17 * i, { page: 2, size: 14 })),
        rows: rs.map((r) => [{ kind: "text", text: r }]),
      }) as unknown as Block;
    const book = (rs: string[]) =>
      settled([head("1. OPENING", 1), long(1), verse(rs), long(2), head("3. CLOSING", 3), long(3)]);
    expect(book(rows).join("|")).toContain("NARROW COLUMN");
    expect(book(["A POEM", ...rows.slice(1)]).join("|")).not.toContain("NARROW COLUMN");
  });
});

describe("W-768 a section's title over its first subsection's", () => {
  it.each([
    ["by its number", ["2 Results", "2.1 Methods used"], "Results 2.1"],
    ["by its length", ["Short label", "Next label"], "label Next"],
    ["by the room left", ["Materials used", "Learning the weights of networks"], "used Learning"],
    [
      "by the address it links to",
      ["The title of a linked page, as long as its line", "https://example.org/"],
      "line https",
    ],
  ])("is two heads, not one title of two lines, %s (should not fire)", (_, rows, joined) => {
    const verse = {
      kind: "verse",
      id: "v2",
      pageIndex: 2,
      box: { x: 50, y: 100, width: 200, height: 40 },
      lines: rows.map((r, i) => streamLine(r, 50, 100 + 17 * i, { page: 2, size: 14 })),
      rows: rows.map((r) => [{ kind: "text", text: r }]),
    } as unknown as Block;
    const flush = (text: string, p: number) => ({ ...head(text, p), align: undefined });
    const book = [flush("1 Opening", 1), long(1), verse, long(2), flush("3 End", 3), long(3)];
    const got = settled(book as Block[]);
    expect(got.join("|")).not.toContain(joined);
  });
});

describe("W-1795 a head repeated in the same words", () => {
  const book = (again: string) => {
    const at = (text: string, p: number, size: number, y = 100, centred = false) => {
      const h = head(text, p, y, size) as HeadingBlock;
      return { ...h, align: centred ? "center" : undefined } as Block;
    };
    const pages = [1, 2, 3, 4, 5, 6].flatMap((p) => [
      ...(p % 2 ? [at(`Part of ${"ABCDEF"[p]}`, p, 24)] : []),
      at(p >= 5 ? again : "Further reading", p, 18, 130, p >= 5),
      at(`Topic ${"ABCDEF"[p - 1]}`, p, 14, 160),
      long(p),
    ]);
    return settled(pages);
  };
  it("is one style, centred or not, and the level under it stays", () => {
    expect(book("Further reading")).toContain("Topic D");
  });
  it("only in the same words (should not fire)", () => {
    const heads = book("Closing notes");
    expect(heads).toContain("Closing notes");
    expect(heads).not.toContain("Topic D");
  });
  it("not two lines alone, which make no style between them (should not fire)", () => {
    const at = (text: string, p: number, size: number, centred = false) =>
      ({ ...head(text, p, 100, size), align: centred ? "center" : undefined }) as Block;
    const heads = settled([
      ...[1, 2, 3].flatMap((p) => [at(`Topic ${"ABC"[p - 1]}`, p, 14), long(p)]),
      at("15% 29% 38.6%", 4, 24),
      long(4),
      at("15% 29% 38.6%", 5, 24, true),
      long(5),
    ]);
    expect(heads).toEqual(["Topic A", "Topic B", "Topic C"]);
  });
  it("not where the centred style has heads of its own, chapters over sections (should not fire)", () => {
    const at = (text: string, p: number, y: number, centred: boolean) =>
      ({ ...head(text, p, y, 18), align: centred ? "center" : undefined }) as Block;
    const levels = settleHeadings({
      blocks: [1, 2, 3, 4, 5, 6].flatMap((p) => [
        ...(p % 2 ? [at(p === 5 ? "References" : `Chapter of ${"ABCDEF"[p]}`, p, 100, true)] : []),
        at(p % 2 ? `Topic ${"ABCDEF"[p]}` : "References", p, 160, false),
        long(p),
      ]),
      outline: [],
      outlineUsable: false,
      stats: stats(),
    }).blocks.flatMap((b) =>
      b.kind === "heading" && inlinesText(b.content) === "References" ? [b.level] : [],
    );
    expect(levels).toEqual([2, 2, 1, 2]);
  });
});

describe("W-1796 a table's numbered caption in a head's style", () => {
  const book = (caption: string, claimed: boolean) => {
    const at = (text: string) => {
      const h = head(text, 3, 200, 14) as HeadingBlock;
      const lines = h.lines?.map((l) => ({ ...l, ...(claimed ? { caption: "t1" } : {}) }));
      return { ...h, lines } as Block;
    };
    return settled([
      ...[1, 2, 3].flatMap((p) => [head(`Topic ${"ABC"[p - 1]}`, p, 100, 14), long(p)]),
      at(caption),
    ]);
  };
  it("stays out of the headings", () => {
    expect(book("Table 2 – Languages of the works", true)).toEqual([
      "Topic A",
      "Topic B",
      "Topic C",
    ]);
  });
  it("stays out in the other languages of captions", () => {
    expect(book("Graphique 2 – Les langues des œuvres", true)).toHaveLength(3);
    expect(book("Schaubild 2: Sprachen der Werke", true)).toHaveLength(3);
  });
  it("needs the number (should not fire)", () => {
    expect(book("Languages of the works", true)).toContain("Languages of the works");
    expect(book("Plate 2 – Languages of the works", false)).toHaveLength(4);
  });
  it("stays out though no float claims it", () => {
    expect(book("Table 2 – Languages of the works", false)).toHaveLength(3);
  });
  it("stays whole where a float claims a part of it", () => {
    const h = head("Table 2 – Languages of the works", 4, 200, 14) as HeadingBlock;
    const lines = [...(h.lines ?? []), ...(h.lines ?? []).map((l) => ({ ...l, caption: "t1" }))];
    const topics = [1, 2, 3].flatMap((p) => [head(`Topic ${"ABC"[p - 1]}`, p, 100, 14), long(p)]);
    expect(settled([...topics, { ...h, lines } as Block])).toHaveLength(4);
  });
  it("is a head in a book of tables", () => {
    const heads = [1, 2, 3, 4].map((p) => `Table ${p} – Works by ${"ABCD"[p - 1]}`);
    expect(settled(heads.flatMap((t, i) => [head(t, i + 1, 100, 14), long(i + 1)]))).toEqual(heads);
  });
});

describe("W-1773 a level printed under a cover's credits", () => {
  const book = (word: string, y: number) =>
    Array.from({ length: 8 }, (_, i) =>
      page(i, [
        ...prose(40 * i, 80, 6, 60),
        i === 0 ? line(word, 60, y) : line(String(i + 1), 300, 560),
      ]),
    );
  const first = (word: string, y: number) =>
    detectFurniture(book(word, y)).pages[0]?.lines.at(-1)?.furniture;
  it("is text, though its number is the page's", () => {
    expect(first("Level 1", 300)).toBeUndefined();
  });
  it("is a folio where the others stand (should not fire)", () => {
    expect(first("Page 1", 560)).toBe("page-number");
  });
});

describe("W-1778 a ruled table's cell of running text", () => {
  // A table whose first cell spans two rows and whose third splits in two above, drawn as a picture;
  // one cell holds a block of lines as long as running text.
  const cellText = [
    "c. The forces between the particles are",
    "carried by the exchange of other ones:",
    "the photon for the electric force, the",
    "pion inside the nucleus, and the gluon",
    "between the quarks of each proton.",
  ];
  const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
  const build = (whole: boolean) => {
    const block = cellText.map((t, k) => line(t, 235, 190 + 9 * k, { size: 7, width: 125 }));
    const others = [
      line("Spanning", 60, 150, { size: 7, width: 40 }),
      line("force", 150, 200, { size: 7, width: 30 }),
      line("mass", 150, 130, { size: 7, width: 30 }),
      line("none at all", 235, 130, { size: 7, width: 40 }),
      line("very little", 305, 130, { size: 7, width: 40 }),
    ];
    // Without the rest of the grid, the same text is a framed panel beside a drawing.
    const paths = whole
      ? [
          ...[105, 240].map((y) => rule(y, 50, 320)),
          rule(175, 140, 230),
          ...[50, 140, 230, 370].map((x) => upright(x, 105, 135)),
          upright(300, 105, 70),
        ]
      : [
          ...[175, 240].map((y) => rule(y, 230, 140)),
          ...[230, 370].map((x) => upright(x, 175, 65)),
        ];
    return { block, others, paths };
  };
  const inCell = ({ others, paths }: ReturnType<typeof build>, tint: Line["box"][] = []) => {
    const boxes = paths.map((p) => p.box);
    return inRuledCell(
      { x: 235, y: 183, width: 125, height: 45 },
      others.map((o) => o.box),
      boxes.filter((b) => b.height > b.width),
      boxes.filter((b) => b.width > b.height),
      tint,
    );
  };

  it("is not a note on a chart, its box clear of the lines round it (should not fire)", () => {
    const note = { x: 234, y: 181, width: 129, height: 50 };
    expect(inCell(build(true), [note])).toBe(false);
    // A tinted cell's box reaches its rules; one round a line of it holds only that line.
    expect(inCell(build(true), [{ x: 230, y: 175, width: 140, height: 65 }])).toBe(true);
    expect(inCell(build(true), [{ ...note, height: 10 }])).toBe(true);
  });
  it("is the table's: rules on its four sides run on over the row's other cells", () => {
    expect(inCell(build(true))).toBe(true);
  });
  it("is not a framed panel, its frame ending at its own sides (should not fire)", () => {
    expect(inCell(build(false))).toBe(false);
  });
  it("stays in the picture of the table", () => {
    const { block, others, paths } = build(true);
    const p = page(0, [...others, ...block, ...prose(0, 280, 20)], { paths });
    const f = floatsOf(p).find((x) => x.box.y < 200);
    expect(f?.kind).toBe("figure");
    const of = (l: Line) => p.lines.find((x) => x.text === l.text)?.float;
    expect(block.map(of)).toEqual(block.map(() => f?.id));
  });
});

describe("small ruled tables one above the other (W-601, changed in WP-HF)", () => {
  // Each has a row of heads and one row of cells; the first one's second cell is empty. The
  // second runs down the page, so the rules are no single table's.
  const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
  // The book's body is larger than the cells' type.
  const floats = (p: PageLines) =>
    detectPageFloats(p, floatMetrics([p, page(1, prose(0, 20, 60))]));
  const cell = { size: 8.5 };
  const grid = (y: number, height: number) => [
    // each rule drawn a cell at a time
    ...[y, y + 15, y + 15 + height].flatMap((v) => [rule(v, 50, 200), rule(v, 250, 120)]),
    ...[50, 250, 370].map((x) => upright(x, y, 15 + height)),
  ];
  const heads = (y: number) => [
    line("Work to do", 55, y + 11, { ...cell, width: 60 }),
    line("Reasons for it", 255, y + 11, { ...cell, width: 70 }),
  ];
  const upper = [
    line("The player learns to run and to shoot in a game", 55, 126, { ...cell, width: 190 }),
    line("and to choose among the shots he knows, whatever", 55, 136, { ...cell, width: 190 }),
    line("the others on the floor do.", 55, 146, { ...cell, width: 120 }),
  ];
  const lower = [
    line("1. Run and shoot", 55, 191, { ...cell, width: 80 }),
    line("Every one of them has a ball of any kind, and the", 55, 201, { ...cell, width: 190 }),
    line("hall has two baskets at its short ends, or more.", 55, 211, { ...cell, width: 190 }),
    line("They run from one basket to the other and shoot.", 55, 221, { ...cell, width: 190 }),
    line("After a shot each of them takes his own ball again.", 55, 231, { ...cell, width: 185 }),
    line("At first nothing is", 255, 191, { ...cell, width: 85 }),
    line("known of the way to", 255, 201, { ...cell, width: 90 }),
    line("play.", 255, 211, { ...cell, width: 25 }),
  ];
  const build = () =>
    page(0, [...heads(100), ...upper, ...heads(165), ...lower, ...prose(0, 20, 7)], {
      paths: [...grid(100, 35), ...grid(165, 380)],
    });
  it("the first is a table, closed by its own rules", () => {
    const first = floats(build())[0];
    expect(first?.kind).toBe("table");
    expect((first?.box.y ?? 0) + (first?.box.height ?? 0)).toBeLessThan(155);
  });
  it("a closed table runs on over the rows closed by the same side rules, and no further", () => {
    const paths = [...grid(100, 35), upright(50, 150, 14), upright(370, 150, 14), ...grid(164, 40)];
    const box = { x: 50, y: 100, width: 320, height: 35 };
    expect(closedRows(paths, box, 2).height).toBeCloseTo(119.5, 0);
    expect(closedRows(grid(100, 35).concat(grid(170, 40)), box, 2).height).toBeCloseTo(50.5, 0);
  });
});

describe("W-1779 the names of the columns under a group's label", () => {
  const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
  const head = (names: boolean, values: boolean) => {
    const row = (y: number, cells: string[], heavy: boolean) =>
      cells.flatMap((t, i) =>
        t ? [{ ...line(t, 55 + i * 60, y, heavy ? { style: bold } : {}), float: "t" }] : [],
      );
    const lines = [
      ...row(82, ["Staff", "", "Year"], true),
      ...row(100, ["Race", "2004", "2005", "2006", "2007"], names),
      ...row(118, ["one", "11", "12", "13", "14"], values),
      ...row(136, ["two", "21", "22", "23", "24"], values),
      ...row(154, ["Total", "32", "34", "36", "38"], true),
    ];
    const paths = [
      ...[72, 90, 106, 124, 142, 160].map((y) => rule(y, 50, 300)),
      ...[50, 110, 350].map((x) => upright(x, 72, 88)),
      ...[170, 230, 290].map((x) => upright(x, 90, 70)),
    ];
    const box = { x: 50, y: 70, width: 300, height: 92 };
    return tableGrid(page(0, lines, { paths }), "t", box, 10);
  };
  it("are header rows too, numbers though they are", () => {
    const g = head(true, false);
    expect(g?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 4]);
    expect(g?.head).toBe(2);
  });
  const lined = (names: [string, number][], values = [170, 230, 290], label = "Year") => {
    const at = (cells: [string, number][], y: number, heavy = false) =>
      cells.map(([t, x]) => ({
        ...line(t, x, y, { width: 5 * t.length, ...(heavy ? { style: bold } : {}) }),
        float: "t",
      }));
    const row = (y: number, name: string, n: number) =>
      at([[name, 55], ...[115, 175, 235, 295].map((x, i): [string, number] => [`${n + i}`, x])], y);
    const lines = [
      ...at(
        [
          ["Staff", 55],
          [label, 185],
        ],
        82,
        true,
      ),
      ...at([["Race", 55], ...names], 100, true),
      ...row(118, "one", 11),
      ...row(136, "two", 21),
      ...row(154, "three", 31),
    ];
    const paths = [
      ...[72, 90, 106, 124, 142, 160].map((y) => rule(y, 50, 300)),
      ...[50, 110, 350].map((x) => upright(x, 72, 88)),
      ...values.map((x) => upright(x, 90, 70)),
    ];
    const box = { x: 50, y: 70, width: 300, height: 92 };
    return tableGrid(page(0, lines, { paths }), "t", box, 10);
  };
  it("stand each over one column of values", () => {
    const names: [string, number][] = [
      ["2004", 115],
      ["2005", 175],
      ["2006", 235],
      ["2007", 295],
    ];
    expect(lined(names)?.head).toBe(2);
  });
  it("leave the row as data when a name is missing (should not fire)", () => {
    expect(
      lined([
        ["2004", 115],
        ["2005", 175],
        ["2007", 295],
      ])?.head,
    ).toBe(1);
  });
  it("leave it when a name stands over two columns of values (should not fire)", () => {
    // Centred between them: it is over neither column's values, and one has no name.
    const g = lined([
      ["2004", 115],
      ["2005", 208],
      ["2007", 295],
    ]);
    expect(g?.rows[1]?.map((c) => c.lines[0]?.text ?? "")).toEqual([
      "Race",
      "2004",
      "2005",
      "",
      "2007",
    ]);
    expect(g?.head).toBe(1);
  });
  it("leave it when one column holds two values under one name (should not fire)", () => {
    // No border between the last two columns of values: three names, four values a row.
    const g = lined(
      [
        ["2004", 115],
        ["2005", 175],
        ["2006", 235],
      ],
      [170, 230],
    );
    expect(g?.rows.at(-1)).toHaveLength(4);
    expect(g?.head).toBe(1);
  });
  it("are not a row set as the values are (should not fire)", () => {
    expect(head(false, false)?.head).toBe(1);
    expect(head(true, true)?.head).toBe(1);
  });
});

describe("W-1780 a two-column table's tinted header row", () => {
  // Each row's frame is drawn in pieces of its own, as word processors draw it.
  const build = (columnRuleOn: boolean) => {
    const xs = [50, 150, 370];
    const ys = [100, 120, 170, 220];
    const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
    const paths = [
      path(50, 100, 320, 20),
      ...ys.flatMap((y) => [rule(y, 50, 100), rule(y, 150, 220)]),
      ...ys
        .slice(1)
        .flatMap((y, i) =>
          (columnRuleOn || i === 0 ? xs : [50, 370]).map((x) =>
            upright(x, ys[i] as number, y - (ys[i] as number)),
          ),
        ),
    ];
    const lines = [
      line("Feature", 60, 114, { width: 40 }),
      line("Meaning", 220, 114, { width: 40 }),
      line("Safety", 60, 134, { width: 40 }),
      ...[134, 146, 158].map((y, k) =>
        line(`${k} so that a person who buys feels`, 155, y, { width: 205 }),
      ),
      line("Clarity", 60, 184, { width: 40 }),
      ...[184, 196, 208].map((y, k) =>
        line(`${k} so that a person who asks knows`, 155, y, { width: 205 }),
      ),
    ];
    return page(0, [...lines, ...prose(0, 260, 20)], { paths });
  };
  it("stays the table's, with the rules around it", () => {
    const [table] = floatsOf(build(true)).filter((f) => f.kind === "table");
    expect(table?.grid?.head).toBe(1);
    expect(table?.grid?.rows.map((r) => r.map((c) => c.lines[0]?.text))).toEqual([
      ["Feature", "Meaning"],
      ["Safety", "0 so that a person who buys feels"],
      ["Clarity", "0 so that a person who asks knows"],
    ]);
  });
  it("needs the column rule to carry on under the tint (should not fire)", () => {
    expect(floatsOf(build(false)).some((f) => f.grid)).toBe(false);
  });
});

describe("W-1781 a framed table with a photo in each row", () => {
  const photo = (x: number, y: number, width = 80, height = 60) => ({
    id: `i${x}-${y}`,
    box: { x, y, width, height },
    pixelWidth: 400,
    pixelHeight: 300,
    mask: false,
  });
  const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
  const ys = [100, 120, 200, 280];
  const frame = [
    ...ys.map((y) => rule(y)),
    ...[50, 130, 260, 370].map((x) => upright(x, 100, 180)),
  ];
  const words = [
    line("Place", 60, 114, { width: 30 }),
    line("What is there", 135, 114, { width: 60 }),
    line("Photo", 270, 114, { width: 30 }),
    ...[134, 214].flatMap((y, k) => [
      line(`Stop ${k + 1}`, 60, y, { width: 30 }),
      line("homes on pillars with trees", 135, y, { width: 120 }),
      line("of a fair size all round", 135, y + 12, { width: 110 }),
    ]),
  ];
  const photos = [photo(275, 130), photo(275, 210)];
  const read = (images: ReturnType<typeof photo>[], paths = frame, lines = words) =>
    floatsOf(page(0, [...lines, ...prose(0, 320, 20)], { images, paths })).find((f) => f.grid);

  it("keeps its words as cells and each photo in its own", () => {
    const grid = read(photos)?.grid;
    expect(grid?.head).toBe(1);
    expect(grid?.rows.map((r) => r.map((c) => c.lines.length))).toEqual([
      [1, 1, 1],
      [1, 2, 0],
      [1, 2, 0],
    ]);
    expect(grid?.rows.map((r) => r[2]?.photos?.length ?? 0)).toEqual([0, 1, 1]);
  });
  it("is none with words on a photo, a photo over a rule, or a cell not framed (should not fire)", () => {
    // Such a table can still show its pictures by W-1831.
    const box = { x: 50, y: 100, width: 320, height: 180 };
    const framed = (images = photos, paths = frame, lines = words) =>
      photoTable(page(0, lines, { images, paths }), paths, lines, box, 1, 10);
    expect(framed()?.rows).toHaveLength(3);
    const north = line("North", 290, 160, { width: 30 });
    expect(framed(photos, frame, [...words, north])).toBeUndefined();
    expect(framed([photo(275, 130), photo(230, 210)])).toBeUndefined();
    const open = frame.filter((p) => p.box.x !== 130);
    expect(framed(photos, open)).toBeUndefined();
  });
});
