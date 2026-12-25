// W-2039: tables that were drawn as pictures though their cells can be read: a group's label over
// every column, a photograph's frame, paragraphs between two rules.
import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";
import { tableGrid } from "./s16-tables.ts";

const rule = (y: number, x = 50, width = 320): PathBox => ({
  box: { x, y, width, height: 0.5 },
  fill: true,
  stroke: false,
});
const PROSE = "and the words of this line run on across the whole of its column";
const prose = (from: number, y: number, n: number): Line[] =>
  Array.from({ length: n }, (_, k) => line(`${from + k} ${PROSE}`, 50, y + 12 * k, { width: 320 }));
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));
const texts = (g: ReturnType<typeof tableGrid>) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));

describe("W-2039 a group's label that runs over the columns", () => {
  const cell = (text: string, x: number, y: number, width: number) => ({
    ...line(text, x, y, { width }),
    float: "t",
  });
  const box = { x: 50, y: 70, width: 320, height: 200 };
  const grid = (labels: string[], below: ReturnType<typeof cell>[] = []) => {
    const group = (y: number, label: string, names: string[]) => [
      cell(label, 52, y, 200),
      ...names.flatMap((n, i) => [
        cell(n, 52, y + 14 * (i + 1), 50),
        cell("Measured at one month", 130, y + 14 * (i + 1), 90),
        cell("No change was seen", 240, y + 14 * (i + 1), 100),
      ]),
    ];
    const lines = [
      cell("Study", 52, 80, 30),
      cell("Method", 130, 80, 40),
      cell("Findings", 240, 80, 40),
      ...group(98, labels[0] as string, ["Adams", "Baker"]),
      ...group(144, labels[1] as string, ["Clark", "Davis"]),
      ...below,
    ];
    const p = page(0, lines, { paths: [rule(72), rule(86), rule(190)] });
    return tableGrid(p, "t", box, 10);
  };

  it("is a row of its own across the columns", () => {
    const rows = texts(grid(["Section A. Signs of exposure in children", "Section B. Growth"]));
    expect(rows).toEqual([
      ["Study", "Method", "Findings"],
      ["Section A. Signs of exposure in children"],
      ["Adams", "Measured at one month", "No change was seen"],
      ["Baker", "Measured at one month", "No change was seen"],
      ["Section B. Growth"],
      ["Clark", "Measured at one month", "No change was seen"],
      ["Davis", "Measured at one month", "No change was seen"],
    ]);
  });

  it("is the first line of the name under it when that runs on in small letters", () => {
    const entry = (y: number, name: string, n: string, wide = 60) => [
      cell(name, 52, y, wide),
      ...(n ? [cell(n, 340, y, 10)] : []),
    ];
    const lines = (next: string) => [
      ...entry(80, "Mexico", "18"),
      ...entry(98, "Brazil", "19"),
      ...entry(116, "Argentina", "22"),
      ...entry(134, "Concluding remarks", "29"),
      ...entry(152, "Connecting the works and the people in the context of the town", "", 308),
      ...entry(166, next, "30"),
      ...entry(184, "Looking forward", "31"),
    ];
    const names = (next: string) =>
      texts(tableGrid(page(0, lines(next), {}), "t", box, 10))?.map((r) => r[0]);
    expect(names("renewal of its homes")).toContain(
      "Connecting the works and the people in the context of the town renewal of its homes",
    );
    expect(names("Renewal of its homes")).toContain("Renewal of its homes");
  });

  // Two headings may say the same: then only the columns' numbers tell them apart.
  const numbered = (heads: string[], numbers = ["(1)", "(2)", "(3)"]) => {
    const row = (y: number, name: string, ...v: string[]) => [
      cell(name, 52, y, 60),
      ...v.flatMap((t, i) => (t ? [cell(t, 170 + 70 * i, y, 26)] : [])),
    ];
    const lines = [
      ...row(80, "Elections", ...heads),
      ...numbers.map((t, i) => cell(t, 175 + 70 * i, 97, 14)),
      cell("Panel A. The shares of the first ten years", 52, 114, 260),
      ...row(131, "Exposure", "-1.399", "2.010", "-1.138"),
      ...row(148, "College", "", "-0.059", ""),
      cell("Panel B. The shares of the second ten years", 52, 165, 260),
      ...row(182, "Exposure", "0.988", "-2.330", "0.657"),
      ...row(199, "College", "", "0.0589", ""),
    ];
    return tableGrid(page(0, lines, { paths: [rule(72), rule(91), rule(210)] }), "t", box, 10);
  };

  it("leaves the columns' numbers among the heads when these say the same", () => {
    const g = numbered(["All", "All", "All"]);
    expect(texts(g)?.slice(0, 2)).toEqual([
      ["Elections", "All", "All", "All"],
      ["", "(1)", "(2)", "(3)"],
    ]);
    expect(g?.head).toBe(2);
    // Figures in brackets are no numbers of columns.
    expect(numbered(["All", "All", "All"], ["(3)", "(1)", "(2)"])?.head).toBe(1);
  });

  it("is one cell, though a wide space parts its words over the columns", () => {
    const row = (y: number, name: string) => [
      cell(name, 52, y, 50),
      cell("Measured at one month", 130, y, 90),
      cell("No change was seen", 240, y, 100),
    ];
    // One line of two pieces.
    const label = (y: number, name: string) => {
      const left = cell(`Section ${name}. Growth and`, 52, y, 90);
      const rest = cell("the signs of it", 148, y, 132);
      const runs = [...left.runs, ...rest.runs];
      return [{ ...left, runs, box: { ...left.box, width: 228 } }];
    };
    const lines = [
      cell("Study", 52, 80, 30),
      cell("Method", 130, 80, 40),
      cell("Findings", 240, 80, 40),
      ...label(98, "A"),
      ...row(112, "Adams"),
      ...row(126, "Baker"),
      ...label(144, "B"),
      ...row(158, "Clark"),
      ...row(172, "Davis"),
    ];
    const p = page(0, lines, { paths: [rule(72), rule(86), rule(190)] });
    const rows = texts(tableGrid(p, "t", box, 10));
    expect(rows?.[1]).toEqual(["Section A. Growth and the signs of it"]);
    expect(rows?.[2]).toEqual(["Adams", "Measured at one month", "No change was seen"]);
    expect(rows?.[4]).toEqual(["Section B. Growth and the signs of it"]);
  });

  it("is not a row whose short cells stand close together (should not fire)", () => {
    const row = (y: number, name: string, widths = [66, 101]) => [
      cell(name, 52, y, widths[0] as number),
      cell("Seen once", 130, y, widths[1] as number),
      cell("No change", 240, y, 100),
    ];
    const close = row(140, "Adams and others", [72, 104]);
    const joined = { ...(close[0] as Line), runs: close.flatMap((l) => l.runs) };
    joined.box = { ...joined.box, width: 288 };
    const lines = [
      cell("Study", 52, 80, 30),
      cell("Method", 130, 80, 40),
      cell("Findings", 240, 80, 40),
      cell("Section A. Signs of exposure in children", 52, 98, 200),
      ...row(112, "Baker"),
      ...row(126, "Bell"),
      { ...joined, float: "t" },
      ...row(154, "Clark"),
      ...row(168, "Cole"),
      cell("Section B. Growth", 52, 186, 200),
      ...row(200, "Davis"),
      ...row(214, "Evans"),
    ];
    const p = page(0, lines, { paths: [rule(72), rule(86), rule(222)] });
    const rows = texts(tableGrid(p, "t", box, 10));
    expect(rows?.[4]).toEqual(["Adams and others", "Seen once", "No change"]);
  });

  it("is not when rows stand under the last rule (should not fire)", () => {
    const labels = ["Section A. Signs of exposure in children", "Section B. Growth"];
    const under = (y: number) => [
      cell("Evans", 52, y, 50),
      cell("Measured at one month", 130, y, 90),
      cell("No change was seen", 240, y, 100),
    ];
    expect(grid(labels, [cell("Children seen once are left out.", 52, 200, 150)])).toBeDefined();
    expect(grid(labels, under(200))).toBeUndefined();
  });

  it("is no sentence that runs across the table (should not fire)", () => {
    const sentence = "The children were seen again at the end of the year.";
    expect(grid([sentence, sentence])).toBeUndefined();
  });

  it("is not the rest of a wrapped cell (should not fire)", () => {
    expect(grid(["tion of the signs in children", "(second and third year)"])).toBeUndefined();
  });

  it("is not the last line of a wrapped first cell (should not fire)", () => {
    const three = (y: number, name: string) => [
      cell(name, 52, y, 50),
      cell("Measured at one month", 130, y, 90),
      cell("No change was seen", 240, y, 100),
    ];
    // Adams and Clark: a second line that runs over the columns, `up` under the first.
    const table = (up: number) => {
      const lines = [
        cell("Study", 52, 80, 30),
        cell("Method", 130, 80, 40),
        cell("Findings", 240, 80, 40),
        ...three(98, "Adams"),
        cell("TPO in the serum of the first group", 52, 98 + up, 200),
        ...three(126, "Baker"),
        ...three(140, "Clark"),
        cell("TPO in the serum of the second group", 52, 140 + up, 200),
        ...three(168, "Davis"),
      ];
      return tableGrid(page(0, lines, { paths: [rule(72), rule(86), rule(190)] }), "t", box, 10);
    };
    // Nearer to the line above than to the next row, or not.
    expect(table(11)).toBeUndefined();
    expect(table(14)).toBeDefined();
  });

  it("is not a line over every single row (should not fire)", () => {
    const table = (rows: number) => {
      const lines = [
        cell("Study", 52, 80, 30),
        cell("Method", 130, 80, 40),
        cell("Findings", 240, 80, 40),
        ...["Adams", "Baker", "Clark"].flatMap((name, i) => [
          cell(`${name} and the signs in the first group`, 52, 94 + 14 * i * (rows + 1), 200),
          ...Array.from({ length: rows }, (_, k) => 108 + 14 * (i * (rows + 1) + k)).flatMap(
            (y) => [
              cell("Boys", 52, y, 50),
              cell("Measured at one month", 130, y, 90),
              cell("No change was seen", 240, y, 100),
            ],
          ),
        ]),
      ];
      return tableGrid(page(0, lines, { paths: [rule(72), rule(86), rule(230)] }), "t", box, 10);
    };
    expect(table(1)).toBeUndefined();
    expect(table(2)).toBeDefined();
  });

  it("makes no table whose figures would run together (should not fire)", () => {
    const group = (y: number, label: string, names: string[]) => [
      cell(label, 52, y, 200),
      ...names.flatMap((n, i) => [
        cell(n, 52, y + 14 * (i + 1), 50 + 20 * i),
        cell("2,407", 128 - 16 * i, y + 14 * (i + 1), 24),
        cell("51.2", 240, y + 14 * (i + 1), 20),
      ]),
    ];
    const lines = [
      cell("Study", 52, 80, 30),
      cell("n", 130, 80, 8),
      cell("Share", 240, 80, 30),
      ...group(98, "Section A. Signs of exposure in children", ["Adams", "Baker"]),
      ...group(144, "Section B. Growth", ["Clark", "Davis"]),
    ];
    const p = page(0, lines, { paths: [rule(72), rule(86), rule(190)] });
    expect(tableGrid(p, "t", box, 10)).toBeUndefined();
  });

  it("makes no table of a wrapped listing or of stars in a row alone (should not fire)", () => {
    const made = (extra: Line & { float: string }, first = "Adams") => {
      const group = (y: number, label: string, names: string[]) => [
        cell(label, 52, y, 200),
        ...names.flatMap((n, i) => [
          cell(n, 52, y + 14 * (i + 1), 50),
          cell("24", 130, y + 14 * (i + 1), 12),
          cell("51.2", 240, y + 14 * (i + 1), 20),
        ]),
      ];
      const lines = [
        cell("Study", 52, 80, 30),
        cell("n", 130, 80, 8),
        cell("Share", 240, 80, 30),
        ...group(98, "Section A. Signs of exposure in children", [first, "Baker"]),
        ...group(144, "Section B. Growth", ["Clark", "Davis"]),
        extra,
      ];
      const p = page(0, lines, { paths: [rule(72), rule(86), rule(222)] });
      return tableGrid(p, "t", box, 10);
    };
    expect(made(cell("Evans", 52, 186, 50))).toBeDefined();
    expect(made(cell("Evans", 52, 186, 50), "\u21aa Adams")).toBeUndefined();
    expect(made(cell("\u2217\u2217", 246, 186, 8))).toBeUndefined();
  });
});

describe("W-2039 the frame of a table", () => {
  const rows = (y: number, n: number, x = 350) =>
    Array.from({ length: n }, (_, i) => [
      line(`Cause number ${i}`, 52, y + 12 * i, { width: 90 }),
      line(`${i + 20}`, x, y + 12 * i, { width: 14 }),
    ]).flat();

  it("leaves a note of several lines whole under the table", () => {
    const small = (text: string, y: number) => line(text, 50, y, { size: 8, width: 300 });
    const p = page(
      0,
      [
        line("Table 1. Causes.", 50, 60, { width: 90 }),
        line("Cause", 52, 84, { width: 30 }),
        line("n", 350, 84, { width: 6 }),
        ...rows(100, 5),
        small("Note. The causes were counted once for each of the children", 170),
        small("who were seen at the clinic in the first year of the study.", 180),
        ...prose(0, 210, 16),
      ],
      { paths: [rule(72), rule(90), rule(160)] },
    );
    const t = floatsOf(p).find((f) => f.kind === "table");
    expect(t && t.box.y + t.box.height).toBeLessThan(162);
  });

  it("leaves a note whose first line is set in whole under the table", () => {
    const small = (text: string, x: number, y: number) =>
      line(text, x, y, { size: 8, width: 350 - x });
    const p = page(
      0,
      [
        line("Table 1. Causes.", 50, 60, { width: 90 }),
        line("Cause", 52, 84, { width: 30 }),
        line("n", 350, 84, { width: 6 }),
        ...rows(100, 5),
        small("Note. The causes were counted once for each of the children", 60, 170),
        small("who were seen at the clinic in the first year of the study and", 50, 180),
        small("whose parents gave their consent to the use of the answers.", 50, 190),
        ...prose(0, 216, 16),
      ],
      { paths: [rule(72), rule(90), rule(160)] },
    );
    const t = floatsOf(p).find((f) => f.kind === "table");
    expect(t && t.box.y + t.box.height).toBeLessThan(162);
  });

  it("does not take the page's footnote for the rest of a source line (should not fire)", () => {
    const small = (text: string, y: number, width: number) => line(text, 50, y, { size: 8, width });
    const boxOver = (second: string) => {
      const p = page(
        0,
        [
          line("Table 1. Causes.", 50, 60, { width: 90 }),
          line("Cause", 52, 84, { width: 30 }),
          line("n", 350, 84, { width: 6 }),
          ...rows(100, 5),
          small("Source: The yearly book of causes, second part", 170, 300),
          small(second, 180, 300),
          ...prose(0, 210, 16),
        ],
        { paths: [rule(72), rule(90), rule(160)] },
      );
      const t = floatsOf(p).find((f) => f.kind === "table");
      return t && t.box.y + t.box.height;
    };
    expect(boxOver("and the letters of the clinic to the ministry")).toBeLessThan(162);
    expect(boxOver("4 See the talk with the head of the clinic")).toBeGreaterThan(168);
    expect(boxOver("* The causes that were counted twice are left out")).toBeGreaterThan(168);
  });

  it("lets a note as wide as the table draw in a column the box left out", () => {
    const small = (text: string, y: number) => line(text, 50, y, { size: 8, width: 262 });
    const p = page(
      0,
      [
        line("Table 1. Causes.", 50, 60, { width: 90 }),
        line("Cause", 52, 84, { width: 30 }),
        line("n", 280, 84, { width: 6 }),
        ...rows(100, 5, 280),
        ...Array.from({ length: 5 }, (_, i) => line(`0.${i + 1}`, 302, 100 + 12 * i, { width: 9 })),
        small("Note. The causes were counted once for each of the children", 170),
        small("who were seen at the clinic in the first year of the study.", 180),
        ...prose(0, 210, 16),
      ],
      { paths: [rule(72, 50, 250), rule(90, 50, 250), rule(160, 50, 250)] },
    );
    const t = floatsOf(p).find((f) => f.kind === "table");
    expect(t && t.box.x + t.box.width).toBeGreaterThan(310);
  });

  it("gives the table under a framed photograph its own caption", () => {
    const p = page(
      0,
      [
        line("Figure 1. The site as it was in the spring.", 50, 190, { width: 220 }),
        line("Table 1. Causes.", 50, 216, { width: 90 }),
        line("Cause", 52, 238, { width: 30 }),
        line("n", 180, 238, { width: 6 }),
        ...rows(254, 5, 180),
        ...prose(0, 340, 16),
      ],
      {
        images: [
          { id: "a", box: { x: 60, y: 60, width: 300, height: 115 } },
        ] as PageLines["images"],
        paths: [rule(50), rule(200)],
      },
    );
    const heads = floatsOf(p).map((f) => [f.kind, f.box.y > 205, f.caption?.[0]?.text.slice(0, 7)]);
    expect(heads).toContainEqual(["figure", false, "Figure "]);
    expect(heads).toContainEqual(["table", true, "Table 1"]);
  });

  it("takes no paragraphs between two rules for rows", () => {
    const large = (text: string, x: number, y: number, width: number) =>
      line(text, x, y, { size: 13, width });
    const p = page(
      0,
      [
        large("The answers below help us to plan", 50, 80, 230),
        large("the next issue, and are kept private.", 50, 96, 240),
        large("Thank you.", 50, 112, 60),
        large("How do you heat your home now?", 50, 140, 220),
        large("Wood", 70, 158, 40),
        large("Gas", 230, 158, 30),
        large("Oil", 70, 176, 30),
        large("Sun", 230, 176, 30),
        ...prose(0, 220, 20),
      ],
      { paths: [rule(66), rule(122), rule(186)] },
    );
    const held = floatsOf(p).filter((f) => f.box.y < 110);
    expect(held).toEqual([]);
  });
});

describe("W-2143 a unit in brackets on the line under its label", () => {
  const cell = (text: string, x: number, y: number, width: number) => ({
    ...line(text, x, y, { width }),
    float: "t",
  });
  const box = { x: 50, y: 70, width: 320, height: 110 };
  const years = (from: number, y: number) =>
    [0, 1, 2].map((i) => cell(`${from + i}`, 150 + 70 * i, y, 24));
  const grid = (unit: string, second: ReturnType<typeof cell>[] = []) =>
    texts(
      tableGrid(
        page(
          0,
          [
            cell("Year", 52, 82, 24),
            ...years(2006, 82),
            cell("Uplift", 52, 100, 34),
            ...["13.0", "15.6", "18.3"].map((v, i) => cell(v, 150 + 70 * i, 100, 24)),
            cell(unit, 52, 113, 20),
            ...second,
            cell("Year", 52, 134, 24),
            ...years(2015, 134),
            cell("Uplift", 52, 152, 34),
            ...["41.5", "38.0", "31.5"].map((v, i) => cell(v, 150 + 70 * i, 152, 24)),
            cell(unit, 52, 165, 20),
            ...second.map((c) => cell(c.text, c.box.x, 165, 24)),
          ],
          { paths: [rule(72), rule(89), rule(121), rule(141), rule(172)] },
        ),
        "t",
        box,
        10,
      ),
    )?.map((r) => r[0]);

  it("ends the label where the values stand on the label's line", () => {
    expect(grid("(%)")).toEqual(["Year", "Uplift (%)", "Year", "Uplift (%)"]);
  });

  it("is a row of its own where it has a value, or is the number of an item", () => {
    expect(grid("(%)", [cell("4.1", 150, 113, 24)])).toContain("(%)");
    expect(grid("(b)")).toContain("(b)");
  });
});
