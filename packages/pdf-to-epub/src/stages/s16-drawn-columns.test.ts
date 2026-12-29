import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, TableGrid } from "../types.ts";
import { tableGrid } from "./s16-tables.ts";

type Piece = [x: number, text: string];
/** A line of a table from its pieces, five points a character. */
const at = (y: number, ...pieces: Piece[]): Line[] =>
  pieces.map(([x, text]) => ({ ...line(text, x, y), float: "t" }));

/** Borders drawn one piece per cell, at each height. */
const borders = (edges: number[], ys: number[]) =>
  ys.flatMap((y) =>
    edges.slice(1).map((x, i) => ({
      box: { x: edges[i] as number, y, width: x - (edges[i] as number), height: 0 },
      stroke: true,
      fill: false,
    })),
  );
const shape = (lines: Line[], paths: ReturnType<typeof borders>, top = 88, height = 120) =>
  tableGrid(page(0, lines, { paths }), "t", { x: 50, y: top, width: 300, height }, 10);
const cells = (g: TableGrid | undefined) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));

const EDGES = [50, 150, 200, 250, 300, 350];

describe("W-2210 columns that the borders of the cells show", () => {
  const rows = [
    ...at(120, [54, "Cost of a house"], [160, "0.64"], [210, "0.11"], [260, "0.40"], [310, "0.13"]),
    ...at(135, [54, "All the figures below are for homes sold before they were built"]),
    ...at(150, [54, "Rent"], [160, "0.55"], [210, "0.10"], [260, "0.42"], [310, "0.12"]),
    ...at(165, [54, "Wages"], [160, "0.50"], [210, "0.18"], [260, "0.44"], [310, "0.15"]),
  ];
  const head = at(100, [170, "First group"], [270, "Later group"]);

  it("keeps a figure in each, though a line across closes the gaps", () => {
    const g = shape([...head, ...rows], borders(EDGES, [88, 107, 170]));
    expect(cells(g)?.[1]).toEqual(["Cost of a house", "0.64", "0.11", "0.40", "0.13"]);
    expect(cells(g)?.at(-1)).toEqual(["Wages", "0.50", "0.18", "0.44", "0.15"]);
    // The line across is a row of its own, over the columns it covers.
    const across = g?.rows.find((r) => r[0]?.lines[0]?.text.startsWith("All the"));
    expect(across?.[0]?.span).toBeGreaterThan(3);
  });

  it("sets a heading over the columns it is centred on", () => {
    const g = shape([...head, ...rows], borders(EDGES, [88, 107, 170]));
    expect(g?.head).toBe(1);
    expect(g?.rows[0]?.filter((c) => c.lines.length).map((c) => c.span)).toEqual([2, 2]);
  });

  it("leaves the columns alone where a row's words run over an edge", () => {
    const wide = at(180, [54, "Interest"], [160, "from 0.31 to 0.95"], [310, "0.16"]);
    const g = shape([...head, ...rows, ...wide], borders(EDGES, [88, 107, 185]));
    expect(g?.rows.some((r) => r.length === 5)).toBeFalsy();
  });

  it("makes no heading of the first row under the borders when the names stand over them", () => {
    const names = at(
      84,
      [54, "Item"],
      [152, "Coefficient"],
      [210, "p"],
      [252, "Coefficient"],
      [310, "p"],
    );
    const body = rows.filter((l) => l.baseline !== 135);
    const g = shape([...names, ...body], borders(EDGES, [107, 125, 140, 155, 170]), 74);
    const first = cells(g)?.findIndex((r) => r[0] === "Cost of a house") ?? -1;
    expect(first).toBeGreaterThanOrEqual(g?.head ?? 9);
  });
});

describe("W-2211 two rows of headings over rows bordered one by one", () => {
  it("are both headings where the corner over the rows' names is empty", () => {
    const lines = [
      ...at(97, [160, "2023"], [230, "2024"], [310, "2025"]),
      ...at(112, [210, "Q3"], [260, "Q4"], [310, "Q1"]),
      ...at(127, [54, "Prices, change on the year"]),
      ...at(142, [54, "Rents"], [160, "3.4"], [210, "3.1"], [260, "3.0"], [310, "2.9"]),
      ...at(157, [54, "Wages"], [160, "1.8"], [210, "1.7"], [260, "1.6"], [310, "1.5"]),
      ...at(172, [54, "Loans"], [160, "2.8"], [210, "2.7"], [260, "2.6"], [310, "2.5"]),
    ];
    const g = shape(lines, borders(EDGES, [88, 117, 132, 147, 162, 177]));
    expect(g?.head).toBe(2);
    expect(cells(g)?.[3]).toEqual(["Rents", "3.4", "3.1", "3.0", "2.9"]);
  });
});

describe("W-2219 the first row of data over the first border", () => {
  // The names stand over every column but the rows' own, and the first row runs over two lines.
  const names: Piece[] = [
    [160, "Date"],
    [210, "Place"],
    [260, "Heard"],
    [310, "Result"],
  ];
  const table = (first: Piece[], bold: boolean, name = "D") => {
    const heads = at(97, ...names).map((l) => ({
      ...l,
      runs: l.runs.map((r) => ({ ...r, style: { ...r.style, bold } })),
    }));
    const lines = [
      ...heads,
      ...at(112, [54, name], ...first),
      ...at(122, [160, "2020"], [260, "2022"]),
      ...at(137, [54, "E"], [160, "3 May"], [210, "Street"], [260, "4 June"], [310, "Dropped"]),
      ...at(152, [54, "F"], [160, "5 May"], [210, "Shop"], [260, "6 June"], [310, "Heard"]),
      ...at(167, [54, "G"], [160, "7 May"], [210, "Park"], [260, "8 June"], [310, "Heard"]),
      ...at(182, [54, "H"], [160, "9 May"], [210, "Road"], [260, "9 June"], [310, "Heard"]),
    ];
    return shape(lines, borders(EDGES, [88, 127, 142, 157, 172, 187]));
  };
  const dates: Piece[] = [
    [160, "13 May"],
    [210, "Wood"],
    [260, "23 June"],
    [310, "Fined"],
  ];
  const words: Piece[] = [
    [160, "Spring"],
    [210, "Wood"],
    [260, "Summer"],
    [310, "Fined"],
  ];

  it("names no column when it holds dates as the rows below do", () => {
    const g = table(dates, false);
    expect(g?.head).toBe(1);
    expect(cells(g)?.[1]?.slice(0, 2)).toEqual(["D", "13 May 2020"]);
  });

  it("names no column when only the names over it are bold", () => {
    expect(table(words, true)?.head).toBe(1);
  });

  it("is left a row of headings when nothing sets it apart from them", () => {
    expect(table(words, false)?.head).toBeGreaterThan(1);
  });

  it("is a row of headings under bold ones that stand over two columns each", () => {
    const bold = (l: Line): Line => ({
      ...l,
      runs: l.runs.map((r) => ({ ...r, style: { ...r.style, bold: true } })),
    });
    const lines = [
      ...at(97, [190, "Yes"], [290, "No"]).map(bold),
      ...at(112, [54, "Status"], [170, "n"], [220, "share"], [270, "n"], [320, "share"]),
      ...["Single", "Married", "Other"].flatMap((name, i) =>
        at(127 + 15 * i, [54, name], [160, "13"], [210, "22.1"], [260, "9"], [310, "18.3"]),
      ),
    ];
    const g = shape(lines, borders(EDGES, [88, 117, 132, 147, 162]));
    expect(g?.head).toBe(2);
  });
});

describe("W-2220 a bordered row whose cells all run on from its top", () => {
  const names: Piece[] = [
    [54, "Office"],
    [152, "Address"],
    [202, "Hours"],
    [252, "Note"],
    [302, "Phone"],
  ];
  const bold = (l: Line): Line => ({
    ...l,
    runs: l.runs.map((r) => ({ ...r, style: { ...r.style, bold: true } })),
  });
  const row = (y: number, town: string) => [
    ...at(
      y,
      [54, "Office of"],
      [152, "Old mall"],
      [202, "Weekdays"],
      [252, "By bus"],
      [302, "Call"],
    ),
    ...at(y + 12, [54, town], [152, "floor 3"], [202, "9 to 17"], [302, "ahead"]),
    ...at(y + 24, [152, "Mill road"]),
    ...at(y + 36, [152, town]),
  ];
  const table = (rows: Line[], heads = at(97, ...names).map(bold)) =>
    shape([...heads, ...rows], borders(EDGES, [88, 102, 155, 208, 261]), 88, 174);

  it("is one row", () => {
    const g = table([...row(113, "Leeds"), ...row(166, "York"), ...row(219, "Hull")]);
    expect(g?.head).toBe(1);
    expect(
      cells(g)
        ?.slice(1)
        .map((r) => r[0]),
    ).toEqual(["Office of Leeds", "Office of York", "Office of Hull"]);
    expect(cells(g)?.[1]?.[1]).toBe("Old mall floor 3 Mill road Leeds");
  });

  const centred = (numeric: boolean) => {
    const row = (y: number, town: string) => [
      ...at(y, [152, "Sales in"], [202, "Store"], [252, "Normal"], [302, "Office"]),
      ...at(y + 12, [54, town], [152, "the north"], [252, "Report"], [302, "Center"]),
      ...at(y + 24, [152, "of town"], [252, numeric ? "14" : "Base"]),
    ];
    return cells(table([...row(113, "Leeds"), ...row(166, "York"), ...row(219, "Hull")]));
  };
  it("counts a single centred name beside a wrapped description as a short cell", () => {
    expect(centred(false)?.[1]).toEqual([
      "Leeds",
      "Sales in the north of town",
      "Store",
      "Normal Report Base",
      "Office Center",
    ]);
  });
  it("keeps separate rows when counts run to the bottom of a band", () => {
    expect(centred(true)?.length).toBeGreaterThan(4);
  });

  it("is still several rows where figures go on to its end", () => {
    const group = (y: number) =>
      ["One", "Two", "Three", "Four"].flatMap((n, i) =>
        at(
          y + 12 * i,
          [54, n],
          [160, `${i}.5`],
          ...(i < 2
            ? ([
                [210, "yes"],
                [260, "no"],
              ] as Piece[])
            : []),
        ),
      );
    const g = table([...group(113), ...group(166), ...group(219)]);
    expect(cells(g)?.some((r) => r[0] === "Four")).toBe(true);
  });

  it("keeps the names of the columns over the first one, with no border between them", () => {
    const g = shape(
      [
        ...at(97, ...names).map(bold),
        ...row(113, "Leeds"),
        ...row(166, "York"),
        ...row(219, "Hull"),
      ],
      borders(EDGES, [88, 155, 208, 261]),
      88,
      174,
    );
    expect(
      cells(g)
        ?.slice(0, 2)
        .map((r) => r[0]),
    ).toEqual(["Office", "Office of Leeds"]);
  });

  it("W-2221: names no column when the rows below start with its words", () => {
    const lines = [
      ...row(97, "Leeds"),
      ...row(150, "York"),
      ...row(203, "Hull"),
      ...row(256, "Ripon"),
    ];
    const g = tableGrid(
      page(0, lines, { paths: borders(EDGES, [86, 139, 192, 245, 298]) }),
      "t",
      { x: 50, y: 86, width: 300, height: 214 },
      10,
    );
    expect(g?.head).toBe(0);
    expect(g?.rows).toHaveLength(4);
  });
});

describe("W-2221 a sentence over the frame", () => {
  it("is no row of the table, though it is set apart to fill the measure", () => {
    const lines = [
      ...at(70, [50, "Besides"], [110, "a few"], [165, "of the usual"], [250, "tools (pliers,"]),
      ...at(82, [50, "a set of files)"], [135, "you will need:"]),
      ...at(97, [54, "Special tools"], [210, "Spare parts"]),
      ...at(112, [54, "Feeler gauge"], [210, "Head gasket"]),
      ...at(127, [54, "Sealing paste"], [210, "Valve shims"]),
      ...at(142, [54, "Torque key"], [210, "Oil filter"]),
    ];
    const g = tableGrid(
      page(0, lines, { paths: borders([50, 200, 350], [88, 102, 117, 132, 147]) }),
      "t",
      { x: 50, y: 60, width: 300, height: 90 },
      10,
    );
    expect(cells(g)?.[0]).toEqual(["Special tools", "Spare parts"]);
    expect(g?.lead?.map((l) => l.text).join(" ")).toContain("Besides");
  });
});
