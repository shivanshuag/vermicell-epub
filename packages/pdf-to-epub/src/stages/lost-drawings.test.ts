// Drawings that were dropped while their labels stayed as text (W-2080 to W-2084).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { readPaths } from "../extract/pdfjs.ts";
import type { Block, FigureBlock, Line, PageLines, ParagraphBlock, PathBox } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { orderPage } from "./s6-reading-order.ts";
import {
  detectFloats,
  detectPageFloats,
  earlyDrawings,
  floatMetrics,
  joinRoundDrawings,
} from "./s16-floats.ts";

const prose = (n: number, y: number, x = 50, width = 320): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, k, width / 5).padEnd(width / 5, "x"), x, y + 12 * k, { width }),
  );
const rect = (x: number, y: number, width: number, height: number, fill = true): PathBox => ({
  box: { x, y, width, height },
  fill,
  stroke: !fill,
});
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));

describe("W-2080 the paths past the cap", () => {
  const OPS = { constructPath: 1, fill: 2 };
  const paths = (boxes: number[][]) =>
    readPaths(
      { OPS } as never,
      {
        fnArray: boxes.map(() => OPS.constructPath),
        argsArray: boxes.map((b) => [OPS.fill, [null], b]),
      } as never,
      [1, 0, 0, 1, 0, 0],
      { width: 400, height: 600 },
    );
  // 6000 dots in the first plot, then a second plot of 3000 dots and a frame.
  const dots = (n: number, y: number) =>
    Array.from({ length: n }, (_, k) => {
      const x = 50 + (k % 100) * 2;
      const at = y + Math.floor(k / 100);
      return [x, at, x + 1, at + 1];
    });
  it("keep the place of the next plot, gathered in squares", () => {
    const got = paths([...dots(6000, 50), ...dots(3000, 300), [50, 300, 250, 340]]);
    const second = got.filter((p) => p.box.y >= 299);
    expect(second.length).toBeGreaterThan(20);
    expect(second.length).toBeLessThan(300);
    expect(Math.min(...second.map((p) => p.box.x))).toBe(50);
    expect(Math.max(...second.map((p) => p.box.y + p.box.height))).toBe(340);
    expect(second.some((p) => p.box.width === 200)).toBe(true);
    expect(second.filter((p) => !p.gathered).map((p) => p.box.width)).toEqual([200]);
  });
  it("leave a page under the cap as it was", () => {
    expect(paths(dots(5000, 50))).toHaveLength(5000);
  });
  it("are no end-of-proof square after a line of text", () => {
    const marks = (gathered: boolean, x = 200) =>
      cleanRuns({
        ...itemsPage([item("the end of a line.", 50, 100)]),
        paths: [{ ...rect(x, 93.5, 6.5, 6.5), gathered }],
      } as never).runs.filter((r) => /[□■]/u.test(r.text)).length;
    expect(marks(false)).toBe(1);
    expect(marks(true)).toBe(0);
    expect(marks(false, 5000)).toBe(0); // past the page's edge, not seen
  });
  it("keep a map that is found with the first paths only", () => {
    const map = Array.from({ length: 6000 }, (_, k) =>
      rect(100 + (k % 100) * 2, 200 + Math.floor(k / 100) * 2, 1, 1),
    );
    const rest = [rect(100, 330, 1, 1)];
    const names = ["Lima", "Quito", "La Paz"].map((t, k) =>
      line(t, 120 + 50 * k, 240 + 20 * k, { size: 8, width: 25 }),
    );
    const p = page(0, [...prose(10, 40), ...names, ...prose(14, 400)], {
      paths: [...map, ...rest],
    });
    const m = floatMetrics([p]);
    p.floats = []; // nothing found with all the paths
    const [f] = earlyDrawings(p, m, new Set());
    expect(f?.kind).toBe("figure");
    expect(p.floats).toEqual([f]);
    expect(earlyDrawings(p, m, new Set())).toEqual([]); // once
    expect(p.lines.filter((l) => l.float === f?.id).map((l) => l.text)).toEqual([
      "Lima",
      "Quito",
      "La Paz",
    ]);
  });
  it("keep such a map on a page whose text panel is judged both ways", () => {
    // A box of short lines shaded line by line: text (W-1890) when no paragraph parts by it.
    const box = Array.from({ length: 12 }, (_, k) =>
      line(bodyText(1, k, 32), 50, 211 + 15 * k, { width: 160 }),
    );
    const shades = Array.from({ length: 12 }, (_, k) => [
      rect(43, 200 + 15 * k, 334, 15),
      rect(40, 200 + 15 * k, 3, 15),
      rect(377, 200 + 15 * k, 3, 15),
    ]).flat();
    const map = Array.from({ length: 6000 }, (_, k) =>
      rect(100 + (k % 100) * 2, 420 + Math.floor(k / 100) * 2, 1, 1),
    );
    // Past the cap: dots from edge to edge, over which the map is lost.
    const over = Array.from({ length: 300 }, (_, k) =>
      rect(-5 + (k % 30) * 15, 405 + Math.floor(k / 30) * 17, 14, 16),
    );
    const p = page(0, [...prose(6, 60), ...box], {
      triage: { kind: "text" } as PageLines["triage"],
      paths: [...shades, ...map, ...over],
    });
    const { floats } = detectFloats([p], { render: true });
    expect(p.lines.filter((l) => l.panel)).toHaveLength(12); // read as text
    expect(floats.map((f) => f.box)).toEqual([{ x: 100, y: 420, width: 199, height: 119 }]);
    expect(p.floats).toEqual(floats);
  });
  it("make no table of the words the first look left as text", () => {
    const dots = Array.from({ length: 6001 }, (_, k) =>
      rect(60 + (k % 100), 40 + Math.floor(k / 100), 1, 1),
    );
    // A chart's ticks in columns, and the caption beside them.
    const cells = Array.from({ length: 8 }, (_, r) =>
      ["10", "20", "30", "fewer errors"].map((t, c) =>
        line(t, 60 + 80 * c, 250 + 13 * r, { size: 8, width: c < 3 ? 12 : 60 }),
      ),
    ).flat();
    const look = (floats: PageLines["floats"]) => {
      const p = page(0, [...cells, ...prose(14, 400)], { paths: dots });
      const m = floatMetrics([p]);
      if (!floats) return detectPageFloats(p, m);
      p.floats = floats;
      return earlyDrawings(p, m, new Set());
    };
    expect(look(undefined).some((f) => f.kind === "table")).toBe(true);
    expect(look([]).some((f) => f.kind === "table")).toBe(false);
  });
  it("take the frames of a field of colours for a plot, with its lettered title", () => {
    const field = (n: number) =>
      Array.from({ length: n }, (_, k) =>
        rect(100 + (k % 100) * 2, 200 + (Math.floor(k / 100) % 90) * 2, 2, 2),
      );
    const rules = [198, 260, 320, 382].map((y) => rect(99, y, 202, 0.5, false));
    const ticks = [0, 1, 2].flatMap((r) =>
      [0, 1, 2, 3].map((c) =>
        line(`${r + 1}${c}`, 105 + 50 * c, 215 + 60 * r, { size: 8, width: 10 }),
      ),
    );
    const title = line("a Change in relative humidity", 120, 184, { width: 140 });
    const of = (n: number) =>
      floatsOf(page(0, [title, ...ticks, ...prose(14, 420)], { paths: [...rules, ...field(n)] }));
    const [plot, ...more] = of(6500);
    expect(more).toHaveLength(0);
    expect(plot?.kind).toBe("figure");
    expect(plot?.text).toContain("a Change in relative humidity");
  });
});

describe("W-2081 an axis in type larger than the body's", () => {
  // A curve in pieces, with its two axes: the only text by it is the axes' labels.
  const plot = [
    rect(100, 200, 1, 160, false),
    rect(100, 360, 250, 1, false),
    rect(101, 250, 120, 60, false),
    rect(221, 210, 120, 40, false),
  ];
  const ticks = (unit: string) =>
    ["40", "30", "20", "10"].map((t, k) =>
      line(`£${t}${unit}`, 44, 215 + 45 * k, { size: 16, width: 44 }),
    );
  const title = line("Spending forecast", 180, 240, { size: 16, width: 130 });
  const chart = (lines: Line[]) =>
    floatsOf(page(0, [...lines, ...prose(12, 500)], { paths: plot, height: 842 }));
  it("keeps the chart, whose ticks carry a unit", () => {
    const f = chart([title, ...ticks("bn")])[0];
    expect(f?.kind).toBe("figure");
    expect(f?.box.x).toBeLessThanOrEqual(44);
  });
  it("still takes a title over a backdrop for text", () => {
    expect(chart([title])).toHaveLength(0);
  });
  it("takes the row of years under the axis", () => {
    const years = line("2015- 2016- 2017- 2018- 2019- 2020-", 95, 378, { size: 16, width: 260 });
    const f = chart([title, ...ticks("bn"), years])[0];
    expect((f?.box.y ?? 0) + (f?.box.height ?? 0)).toBeGreaterThan(375);
  });
  it("leaves a line of words there", () => {
    const words = line("The sums are those of the last budget", 95, 378, { size: 16, width: 260 });
    const f = chart([title, ...ticks("bn"), words])[0];
    expect((f?.box.y ?? 0) + (f?.box.height ?? 0)).toBeLessThan(370);
  });
});

describe("W-2082 a small drawing whose parts are named", () => {
  // A ring and a side chain, 40 × 26 pt, beside a paragraph.
  const ring = [
    rect(80, 110, 1, 13),
    rect(80, 123, 10, 6),
    rect(90, 123, 10, 6),
    rect(100, 110, 1, 13),
    rect(90, 104, 10, 6),
    rect(80, 104, 10, 6),
    rect(100, 106, 12, 5),
  ];
  const beside = prose(6, 105, 160, 210);
  const small = { size: 7 };
  const atoms = [
    line("OH", 107, 104, small),
    line("CF3", 114, 114, small),
    line("Me", 69, 126, small),
  ];
  it("is a picture with its names", () => {
    const fs = floatsOf(page(0, [...atoms, ...beside, ...prose(12, 300)], { paths: ring }));
    expect(fs).toHaveLength(1);
    const b = fs[0]?.box;
    expect(b?.x).toBeLessThanOrEqual(69);
    expect((b?.x ?? 0) + (b?.width ?? 0)).toBeGreaterThanOrEqual(124);
    expect((b?.x ?? 0) + (b?.width ?? 0)).toBeLessThan(160);
  });
  it("is an ornament without them", () => {
    expect(floatsOf(page(0, [...beside, ...prose(12, 300)], { paths: ring }))).toHaveLength(0);
  });
  it("is not made of a legend's keys beside their words", () => {
    const keys = [0, 1, 2, 3, 4].map((k) => rect(100, 100 + 11 * k, 6, 6));
    const names = ["Peru", "Chile", "India", "Cuba", "Iran"].map((t, k) =>
      line(t, 109, 106 + 11 * k, small),
    );
    const p = page(0, [...names, ...beside, ...prose(12, 300)], { paths: keys });
    expect(floatsOf(p)).toHaveLength(0);
  });
  it("is not made of a form's cells or of a formula's term", () => {
    const cells = [0, 1].flatMap((k) => [
      rect(80, 104 + 12 * k, 0, 11.5, false),
      rect(104, 104 + 12 * k, 12, 0, false),
      rect(80, 104 + 12 * k, 24, 11),
    ]);
    const form = page(0, [...atoms, ...beside, ...prose(12, 300)], { paths: cells });
    expect(floatsOf(form)).toHaveLength(0);
    const sum = [...atoms, line("= OH", 200, 114), ...prose(12, 300)];
    const boxes = floatsOf(page(0, sum, { paths: ring })).filter((f) => f.kind === "figure");
    expect(boxes).toHaveLength(0);
  });
  it("is an ornament by one word, or by words of the text", () => {
    const one = [line("TM", 114, 114, small)];
    expect(floatsOf(page(0, [...one, ...beside, ...prose(12, 300)], { paths: ring }))).toHaveLength(
      0,
    );
    const text = [line("on", 107, 104), line("it", 114, 114)];
    expect(
      floatsOf(page(0, [...text, ...beside, ...prose(12, 300)], { paths: ring })),
    ).toHaveLength(0);
  });
});

describe("W-2082 a paragraph cut by the drawing at its side", () => {
  const para = (id: string, text: string, lines: Line[]): ParagraphBlock => ({
    kind: "paragraph",
    id,
    pageIndex: 0,
    lines,
    content: [{ kind: "text", text }],
  });
  const fig: FigureBlock = {
    kind: "figure",
    id: "f",
    pageIndex: 0,
    box: { x: 50, y: 100, width: 80, height: 30 },
    imageId: "i",
    width: 0.2,
    alt: "",
    float: "figure",
  };
  const beside = [100, 112, 124].map((y) => line("words beside it", 140, y));
  const under = [line("goes on under it", 50, 136), line("to its end.", 50, 148)];
  const ids = (b: Block[]) => joinRoundDrawings(b).map((x) => x.id);
  it("is one again, after its drawing", () => {
    const out = joinRoundDrawings([
      para("p", "the sentence", beside),
      fig,
      para("n", "goes on under it.", under),
    ]);
    expect(out.map((b) => b.id)).toEqual(["f", "p"]);
    expect(
      (out[1] as ParagraphBlock).content.map((c) => ("text" in c ? c.text : "")).join(""),
    ).toBe("the sentence goes on under it.");
    const early = [line("the start", 50, 88), ...beside];
    expect(ids([para("p", "the sentence", early), fig, para("n", "goes on.", under)])).toEqual([
      "p",
      "f",
    ]);
  });
  it("stays when its sentence ends, or the text under it stands apart", () => {
    const n = para("n", "goes on.", under);
    expect(ids([para("p", "It ends.", beside), fig, n])).toEqual(["p", "f", "n"]);
    const apart = para("n", "goes on.", [line("goes on", 50, 160)]);
    expect(ids([para("p", "the sentence", beside), fig, apart])).toEqual(["p", "f", "n"]);
  });
});

describe("W-2083 a cell that points to another table", () => {
  const cells = [
    ["Parameter", "Range", "Value"],
    ["alpha", "1 to 2", "0.1"],
    ["beta", "3 to 4", "Table I"],
    ["gamma", "5 to 6", "0.3"],
  ];
  const table = cells.flatMap((r, i) =>
    r.map((t, k) => line(t, [55, 105, 155][k] ?? 0, 62 + 12 * i, { row: 62 + 12 * i })),
  );
  const rules = [52, 65, 102].map((y) => rect(50, y, 150, 0.5, false));
  const title = line("Table II. Inputs of the scan.", 50, 120, { width: 145 });
  // The chart of the next column, with tick labels on the table's rows.
  const bars = Array.from({ length: 6 }, (_, k) => rect(250 + 20 * k, 60 + 8 * k, 14, 100 - 8 * k));
  const ticks = [4, 3, 2, 1].map((t, k) =>
    line(String(t), 238, 62 + 12 * k, { size: 8, row: 62 + 12 * k }),
  );
  it("leaves the table its own caption and the chart its place", () => {
    const fs = floatsOf(
      page(0, [...table, title, ...ticks, ...prose(20, 200)], { paths: [...rules, ...bars] }),
    );
    const t = fs.find((f) => f.kind === "table");
    expect(t?.caption?.[0]?.text).toContain("Inputs of the scan");
    expect((t?.box.x ?? 0) + (t?.box.width ?? 0)).toBeLessThan(220);
    expect(fs.some((f) => f.kind === "figure" && f.box.x >= 220)).toBe(true);
  });
});

describe("W-2039 a note under a table drawn past the cap", () => {
  const cells = [
    ["Molecule", "First", "Second"],
    ["alpha", "1.20", "0.10"],
    ["beta", "3.40", "0.20"],
    ["gamma", "5.60", "0.30"],
  ];
  const table = cells.flatMap((r, i) =>
    r.map((t, k) => line(t, [55, 145, 235][k] ?? 0, 62 + 12 * i, { row: 62 + 12 * i })),
  );
  const rules = [52, 65, 102].map((y) => rect(50, y, 240, 0.5, false));
  const title = line("Table 1. Energies of the molecules.", 50, 42, { width: 160 });
  const under = (n: number) =>
    Array.from({ length: n }, (_, k) =>
      line("Shown is the energy of each state of the molecule", 50, 112 + 9 * k, {
        size: 7,
        width: 235,
        row: 112 + 9 * k,
      }),
    );
  const dots = Array.from({ length: 6100 }, (_, k) =>
    rect(400 + (k % 100), 60 + Math.floor(k / 100), 1, 1),
  );
  const foot = (n: number, more: PathBox[] = []) => {
    const fs = floatsOf(
      page(0, [title, ...table, ...under(n), ...prose(20, 200)], { paths: [...rules, ...more] }),
    );
    const t = fs.find((f) => f.kind === "table");
    return (t?.box.y ?? 0) + (t?.box.height ?? 0);
  };
  it("is whole, outside the table when it has two lines", () => {
    expect(foot(1, dots)).toBeGreaterThan(110);
    expect(foot(2, dots)).toBeLessThan(105);
    expect(foot(2)).toBeLessThan(105);
  });
});

describe("W-2080 the title of a plot past the cap", () => {
  const dots = Array.from({ length: 6100 }, (_, k) =>
    rect(200 + (k % 100), 160 + Math.floor(k / 100), 1, 1),
  );
  const names = [170, 185, 200].map((y) => line("1.0", 185, y, { size: 7, width: 10 }));
  const of = (x: number, size = 7) =>
    floatsOf(
      page(
        0,
        [
          line("A field seen from the side", x, 135, { size, width: 80 }),
          ...names,
          ...prose(20, 300),
        ],
        { paths: dots },
      ),
    )[0];
  it("goes with the plot, further off than a label", () => {
    expect(of(202)?.text).toContain("A field seen from the side");
  });
  it("stays text when it is not over the middle, or in the text's type", () => {
    expect(of(230)?.text).not.toContain("A field");
    expect(of(202, 10)?.text).not.toContain("A field");
  });
});

describe("W-2080 a caption under the plots of two columns", () => {
  it("is not cut where a word space falls on the gutter", () => {
    const small = { size: 8 };
    const rows = (gap: number) => {
      const parts = [run("errors in the first, (c)", 50, 420, { ...small, width: 212 })];
      parts.push(run("those in the second", 262 + gap, 420, { ...small, width: 210 }));
      return [
        ...Array.from({ length: 20 }, (_, k) => [
          line(`L${k} ${bodyText(0, k, 36)}`, 50, 100 + 12 * k, { width: 200, row: k }),
          line(`R${k} ${bodyText(1, k, 36)}`, 265, 100 + 12 * k, { width: 215, row: k }),
        ]).flat(),
        line("Figure 2 Mean changes of the errors of the two", 50, 410, { ...small, width: 430 }),
        line("", 50, 420, { runs: parts }),
        line("in the last years.", 50, 430, small),
      ];
    };
    const lines = orderPage(page(0, rows(3))).regions.flatMap((r) => r.lines);
    expect(lines.slice(-2).map((l) => l.text)).toEqual([
      "errors in the first, (c) those in the second",
      "in the last years.",
    ]);
  });
});

describe("W-2084 the foot of a page in columns", () => {
  const pages = () =>
    Array.from({ length: 8 }, (_, i) =>
      page(
        i,
        [
          ...Array.from({ length: 20 }, (_, k) => [
            line(bodyText(i, 2 * k, 36), 50, 100 + 12 * k, { width: 200, row: k }),
            line(bodyText(i, 2 * k + 1, 36), 280, 100 + 12 * k, { width: 200, row: k }),
          ]).flat(),
          line("An address printed once", 50, 380, { size: 7, width: 90, row: 50 }),
          line("Journal 12", 300, 380, { size: 8, width: 50, row: 50 }),
          line("•", 358, 380, { size: 8, width: 3, row: 50 }),
          line("Spring 2025", 369, 380, { size: 8, width: 50, row: 50 }),
        ].filter((l) => i === 3 || l.box.x !== 50 || l.size !== 7),
      ),
    );
  it("takes the sign between two parts of the running foot with them", () => {
    const { pages: got } = detectFurniture(pages());
    for (const p of got)
      expect(p.lines.find((l) => l.text === "•")?.furniture).toBe("running-head");
  });
  it("is read after the columns", () => {
    const { pages: got } = detectFurniture(pages());
    const layout = orderPage(got[3] as PageLines);
    expect(layout.columns).toBe(2);
    expect(layout.regions.at(-1)?.lines.map((l) => l.text)).toEqual(["An address printed once"]);
  });
});
