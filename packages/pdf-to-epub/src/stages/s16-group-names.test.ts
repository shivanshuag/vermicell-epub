import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, TableGrid } from "../types.ts";
import { tableGrid } from "./s16-tables.ts";

type Piece = [x: number, text: string];
/** A line of a table from its pieces, five points a character. */
const at = (y: number, ...pieces: Piece[]): Line[] =>
  pieces.map(([x, text]) => ({ ...line(text, x, y), float: "t" }));
const rule = (x: number, end: number, y: number) => ({
  box: { x, y, width: end - x, height: 0 },
  stroke: true,
  fill: false,
});
/** Borders drawn one piece per cell, at each height. */
const borders = (edges: number[], ys: number[]) =>
  ys.flatMap((y) => edges.slice(1).map((x, i) => rule(edges[i] as number, x, y)));
const grid = (lines: Line[], paths: ReturnType<typeof rule>[], top = 88, width = 300) =>
  tableGrid(page(0, lines, { paths }), "t", { x: 50, y: top, width, height: 120 }, 10);
const cells = (g: TableGrid | undefined) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));
const heads = (g: TableGrid | undefined) =>
  g?.rows
    .slice(0, g.head)
    .map((r) => r.map((c) => [c.lines.map((l) => l.text).join(" "), c.span ?? 1]));

describe("W-2216 names over groups of columns", () => {
  const body = [
    ...at(133, [54, "North"], [160, "0.64"], [210, "0.11"], [262, "0.40"], [312, "0.13"]),
    ...at(148, [54, "South"], [160, "0.55"], [210, "0.10"], [262, "0.42"], [312, "0.12"]),
    ...at(163, [54, "East"], [160, "0.50"], [210, "0.18"], [262, "0.44"], [312, "0.15"]),
    ...at(178, [54, "West"], [160, "0.41"], [210, "0.17"], [262, "0.48"], [312, "0.19"]),
  ];
  const lines = [rule(50, 350, 88), rule(50, 350, 121), rule(50, 350, 183)];
  const names = at(117, [160, "Rate"], [210, "Cost"], [262, "Rate"], [312, "Cost"]);

  it("stand over the columns that the line under each reaches", () => {
    const groups = at(100, [178, "First"], [280, "Second"]);
    const g = grid(
      [...groups, ...names, ...body],
      [...lines, rule(155, 235, 104), rule(257, 337, 104)],
    );
    expect(heads(g)?.[0]?.filter(([t]) => t)).toEqual([
      ["First", 2],
      ["Second", 2],
    ]);
    expect(cells(g)?.at(-1)).toEqual(["West", "0.41", "0.17", "0.48", "0.19"]);
  });

  it("are cut apart where one run holds them all, over one column too", () => {
    const last = (y: number, text: string) => at(y, [330, text]);
    const four = body.filter((l) => l.box.x < 300);
    const g = grid(
      [
        ...at(100, [178, "First pair   Later in the year"]),
        ...at(117, [160, "Rate"], [210, "Cost"]),
        ...four,
        ...last(133, "0.13"),
        ...last(148, "0.12"),
        ...last(163, "0.15"),
        ...last(178, "0.19"),
      ],
      [...lines, rule(155, 235, 104), rule(240, 322, 104)],
    );
    expect(heads(g)?.[0]?.filter(([t]) => t)).toEqual([
      ["First pair", 2],
      ["Later in the year", 1],
    ]);
  });

  it("show columns that stand close together under them", () => {
    const close = (y: number, name: string, ...v: string[]) =>
      at(y, [54, name], ...v.map((t, i): Piece => [[160, 210, 241, 290][i] as number, t]));
    const lower = at(117, [160, "Rate"], [212, "Cost"], [241, "Rate"], [290, "Cost"]);
    const groups = at(100, [180, "First"], [262, "Second"]);
    const values = [
      ...close(133, "North", "0.64", "0.114", "0.40", "0.13"),
      ...close(148, "South", "0.55", "0.102", "0.42", "0.12"),
      ...close(163, "East", "0.50", "0.185", "0.44", "0.15"),
      ...close(178, "West", "0.41", "0.173", "0.48", "0.19"),
    ];
    const g = grid(
      [...groups, ...lower, ...values],
      [...lines, rule(158, 236, 104), rule(240, 312, 104)],
    );
    expect(cells(g)?.at(-1)).toEqual(["West", "0.41", "0.173", "0.48", "0.19"]);
    expect(heads(g)?.[0]?.map(([, n]) => n)).toEqual([1, 2, 2]);
  });
});

describe("W-2216 names in a table with drawn borders", () => {
  const EDGES = [50, 150, 200, 250, 300, 350];
  const rows = (y: number) => [
    ...at(y, [54, "Rents"], [160, "3.4"], [210, "3.1"], [260, "3.0"], [310, "2.9"]),
    ...at(y + 15, [54, "Wages"], [160, "1.8"], [210, "1.7"], [260, "1.6"], [310, "1.5"]),
    ...at(y + 30, [54, "Loans"], [160, "2.8"], [210, "2.7"], [260, "2.6"], [310, "2.5"]),
  ];

  it("take the names over the first border, and no row of figures", () => {
    const names = at(84, [160, "2004"], [210, "2010"], [260, "2015"], [310, "2020"]);
    const across = at(145, [54, "All the figures below are for homes sold before they were built"]);
    const [first, ...rest] = [rows(100).slice(0, 5), rows(145).slice(5)];
    const g = grid(
      [...names, ...(first as Line[]), ...across, ...rest.flat()],
      borders(EDGES, [88, 107, 150, 165, 180]),
      74,
    );
    expect(g?.head ?? 0).toBeLessThanOrEqual(1);
    const row = cells(g)?.findIndex((r) => r[0]?.startsWith("Rents")) ?? -1;
    expect(cells(g)?.[row]).toEqual(["Rents", "3.4", "3.1", "3.0", "2.9"]);
    expect(row).toBeGreaterThanOrEqual(g?.head ?? 9);
    expect(cells(g)?.[0]).toEqual(["", "2004", "2010", "2015", "2020"]);
  });

  it("stay a picture where a column of values has no name", () => {
    const across = at(115, [54, "The figures are for homes sold before they were built."]);
    const table = (...names: Piece[]) =>
      grid(
        [...at(100, ...names), ...across, ...rows(130)],
        borders(EDGES, [88, 107, 122, 137, 152, 167]),
      );
    const names: Piece[] = [
      [160, "2004"],
      [210, "2010"],
      [260, "2015"],
    ];
    expect(
      cells(table(...names, [310, "2020"]))
        ?.at(-1)
        ?.at(-1),
    ).toBe("2.5");
    expect(table(...names)).toBeUndefined();
  });

  it("let one name alone over them all stand over every column", () => {
    const names = [
      ...at(97, [54, "Kind of"], [266, "Index"]),
      ...at(120, [160, "Sleep"], [210, "Onset"], [260, "Hours"], [310, "Total"]),
      ...at(135, [54, "All the figures below are for homes sold before they were built"]),
    ];
    const g = grid([...names, ...rows(150)], borders(EDGES, [88, 107, 127, 142, 157, 172, 185]));
    expect(heads(g)?.[0]).toEqual([
      ["Kind of", 1],
      ["Index", 4],
    ]);
  });
});

describe("W-2216 dashes between the two lines of a cell", () => {
  it("start no row", () => {
    const row = (y: number, name: string, up: string, down: string) => [
      ...at(y, [54, name], [160, up]),
      ...at(y + 6, [230, "–"], [270, "–"], [310, "–"]),
      ...at(y + 12, [54, "(all of them)"], [160, down]),
    ];
    const lines = [
      ...at(100, [54, "Item"], [160, "Rules"], [225, "2004"], [265, "2010"], [305, "2015"]),
      ...row(120, "Heating", "From April", "of the year"),
      ...row(150, "Lighting", "From June", "of the year"),
      ...at(180, [54, "Cooking"], [160, "None"], [225, "12"], [265, "14"], [305, "18"]),
    ];
    const g = grid(lines, [rule(50, 350, 88), rule(50, 350, 106), rule(50, 350, 186)]);
    const own = cells(g)?.find((r) => r.join("") === "–––");
    expect(own).toBeUndefined();
    expect(
      cells(g)
        ?.find((r) => r[0]?.startsWith("Heating"))
        ?.slice(2),
    ).toEqual(["–", "–", "–"]);
  });
});

describe("W-2216 a border drawn in pieces, their joints as dots", () => {
  // Each cell's border is a short piece and a long one, with a dot at every joint; the boxes are
  // [left, width] as the page gives them.
  const HEAD: [number, number][] = [
    [325.4, 122.9],
    [448.3, 0.5],
    [448.8, 1.7],
    [450.5, 0.5],
    [451, 66],
    [517, 0.5],
    [517.4, 2.9],
    [520.3, 0.5],
    [520.8, 53.5],
    [574.3, 0.5],
    [574.8, 3.1],
    [577.9, 0.5],
    [578.4, 107.8],
    [686.2, 0.5],
    [686.6, 3.8],
    [690.5, 0.5],
    [691, 62.9],
  ];
  const BODY: [number, number][] = [
    [72, 89.3],
    [233.3, 89.3],
    [322.6, 0.5],
    [323, 125.3],
    [448.3, 0.5],
    [448.8, 68.2],
    [517, 0.5],
    [517.4, 56.9],
    [574.3, 0.5],
    [574.8, 111.4],
    [686.2, 0.5],
    [686.6, 70.8],
  ];
  const drawn = (pieces: [number, number][], y: number) =>
    pieces.map(([x, width]) => ({
      box: { x, y, width, height: 0.48 },
      stroke: false,
      fill: true,
    }));
  const word = (text: string, x: number, width: number, baseline: number): Line => ({
    ...line(text, x, baseline, { width, size: 9 }),
    float: "t",
  });

  it("is the line under all the headings, not one line per group of them", () => {
    const lines = [
      word("Way it is made", 328.1, 99.6, 115),
      word("Size", 453.6, 18.1, 115),
      word("Introduced", 522.2, 46.6, 115),
      word("Notes", 579.6, 25.1, 115),
      word("Reference", 691.4, 43.6, 115),
      word("Glass, in layers", 239.5, 73.1, 134),
      word("Pressed by a machine", 330.2, 103.1, 134),
      word("9 ft to 13.1", 456, 55.1, 134),
      word("Since 2007", 525.6, 45.1, 134),
      word("800 ribs in each one", 583.2, 93.9, 134),
      word("[54, 67]", 696, 30.1, 134),
      word("welding of the rest", 238.1, 77.6, 446.5),
      word("Reported", 522.2, 46.6, 482),
      word("[54]", 691.4, 15.1, 482),
    ];
    const paths = [...drawn(HEAD, 123.1), ...drawn(BODY, 404.4), ...drawn(BODY, 471.1)];
    const box = { x: 77.3, y: 106.9, width: 657.7, height: 387.2 };
    const g = tableGrid(page(0, lines, { paths, width: 842 }), "t", box, 11);
    expect(heads(g)?.[0]).toEqual([
      ["", 1],
      ["Way it is made", 1],
      ["Size", 1],
      ["Introduced", 1],
      ["Notes", 1],
      ["Reference", 1],
    ]);
  });
});

describe("W-2354 a name for each column of values", () => {
  // Names wider than the values under them, set flush right with them.
  const body = ["North", "South", "East", "West"].flatMap((n, k) =>
    at(118 + 15 * k, [54, n], [126, "0.021"], [176, "0.439"], [222, "0.124"], [286, "0.658"]),
  );
  const lines = [rule(50, 350, 88), rule(50, 350, 108), rule(50, 350, 173)];
  const read = (...names: Piece[]) => grid([...at(103, ...names), ...body], lines);

  it("shares out names that ran together", () => {
    const g = read(
      [54, "Model"],
      [104, "Herbicide"],
      [158, "Atrazines"],
      [217, "Diuron"],
      [256, "Hexazinones"],
    );
    expect(heads(g)?.[0]).toEqual([
      ["Model", 1],
      ["Herbicide", 1],
      ["Atrazines", 1],
      ["Diuron", 1],
      ["Hexazinones", 1],
    ]);
    expect(cells(g)?.[1]).toEqual(["North", "0.021", "0.439", "0.124", "0.658"]);
  });
  it("joins a name cut between two cells", () => {
    const rows = ["North", "South", "East", "West"].flatMap((n, k) =>
      at(118 + 15 * k, [54, n], [126, "0.021"], [176, "0.439"], [250, "0.124"], [300, "0.658"]),
    );
    const names = at(
      103,
      [54, "Model"],
      [116, "Elysium"],
      [168, "Others"],
      [205, "Mean"],
      [230, "reduction"],
      [300, "Share"],
    );
    expect(heads(grid([...names, ...rows], lines))?.[0]).toEqual([
      ["Model", 1],
      ["Elysium", 1],
      ["Others", 1],
      ["Mean reduction", 1],
      ["Share", 1],
    ]);
  });
  it("gives no table when a column of values has none", () => {
    const names: Piece[] = [
      [54, "Model"],
      [104, "Herbicide"],
      [158, "Atrazines"],
      [256, "Hexazinones"],
    ];
    expect(read(...names)).toBeUndefined();
  });
  // W-2357: the second column repeats the numbers that the lines begin with, and a name in the
  // first cell reaches over it.
  const form = (numbers: string[]) => {
    const rows = ["Wages that were paid", "Tax withheld this year", "Tips reported", "Total due"];
    const side = (x: number) => ({ ...rule(x, x, 88), box: { x, y: 88, width: 0, height: 80 } });
    return grid(
      [
        ...at(103, [54, "Name of the owner"], [176, "Amount"]),
        ...rows.flatMap((n, k) =>
          at(119 + 15 * k, [54, `${k + 1} ${n}`], [202, numbers[k] ?? ""], [290, "0.00"]),
        ),
      ],
      [
        rule(50, 350, 88),
        ...borders([50, 200, 220, 350], [108, 123, 138, 153, 168]),
        ...[50, 200, 220, 350].map(side),
      ],
    );
  };
  it("asks no name for a form's column of line numbers", () => {
    expect(cells(form(["1", "2", "3", "4"]))?.[1]).toEqual(["1 Wages that were paid", "1", "0.00"]);
  });
  it("asks one for other numbers", () => {
    expect(form(["7", "9", "8", "6"])).toBeUndefined();
  });
  it("leaves a name over two columns as it is", () => {
    const g = read([54, "Model"], [135, "Two herbicides"], [226, "Rate"], [286, "Share"]);
    expect(heads(g)?.[0]?.map(([t]) => t)).toContain("Two herbicides");
  });
});
