import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { corpusPath, hasCorpus, truth } from "../../test/corpus.ts";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { extractor } from "../../test/pdf.ts";
import type { Line, LineRun, PageLines } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { detectFurniture } from "./s5-furniture.ts";
import {
  columnGrid,
  groupRows,
  movedGutter,
  orderPage,
  overprintOrder,
  shortColumn,
} from "./s6-reading-order.ts";

const textOf = (layout: ReturnType<typeof orderPage>) =>
  layout.regions.flatMap((r) => r.lines.map((l) => l.text));

/** Two columns of `rows` lines (left x 50–250, right x 280–480), drawn row by row. */
function twoColumns(rows: number, top = 100, opts: { stagger?: number } = {}): Line[] {
  const lines: Line[] = [];
  for (let k = 0; k < rows; k++) {
    const y = top + 12 * k;
    lines.push(line(`L${k} ${bodyText(0, k, 36)}`, 50, y, { width: 200, row: k }));
    lines.push(
      line(`R${k} ${bodyText(1, k, 36)}`, 280, y + (opts.stagger ?? 0), { width: 200, row: k }),
    );
  }
  return lines;
}

describe("S6 reading order and columns", () => {
  it("reads two columns left then right, not row by row (W-23, W-25)", () => {
    const layout = orderPage(page(0, twoColumns(20)));
    expect(layout.columns).toBe(2);
    expect(layout.gutters[0]).toBeGreaterThan(250);
    expect(layout.gutters[0]).toBeLessThan(280);
    const t = textOf(layout);
    expect(t.slice(0, 20).every((s) => s.startsWith("L"))).toBe(true);
    expect(t.slice(20).every((s) => s.startsWith("R"))).toBe(true);
  });

  it("reads side-by-side author blocks under the title before the columns (W-1298)", () => {
    const authors = (x: number, k: number) => [
      line(`Author Name${k}`, x + 50, 100, { width: 80, size: 12 }),
      line("Some University", x + 40, 114, { width: 100, size: 12 }),
      line(`name${k}@example.org`, x + 45, 128, { width: 90 }),
    ];
    const lines = [
      line("A TITLE THAT SPANS THE WHOLE PAGE WIDTH FROM LEFT TO RIGHT", 50, 60, { width: 430 }),
      ...authors(50, 1),
      ...authors(280, 2),
      ...twoColumns(20, 180),
    ];
    const t = textOf(orderPage(page(0, lines)));
    expect(t.slice(1, 7).map((s) => s.slice(0, 8))).toEqual([
      "Author N",
      "Some Uni",
      "name1@ex",
      "Author N",
      "Some Uni",
      "name2@ex",
    ]);
    expect(t.slice(7, 27).every((s) => s.startsWith("L"))).toBe(true);
    expect(t.slice(27).every((s) => s.startsWith("R"))).toBe(true);
    // A column that opens with its own text keeps the other column's short lines.
    const prose = [
      line("A TITLE THAT SPANS THE WHOLE PAGE WIDTH FROM LEFT TO RIGHT", 50, 60, { width: 430 }),
      ...authors(280, 2),
      ...twoColumns(20, 100).filter((l) => l.text.startsWith("L") || l.box.y > 170),
    ];
    const u = textOf(orderPage(page(0, prose)));
    expect(u[1]?.startsWith("L")).toBe(true);
  });

  it("handles staggered baselines and full-width title and notes bands", () => {
    const lines = [
      line("A TITLE THAT SPANS THE WHOLE PAGE WIDTH FROM LEFT TO RIGHT", 50, 60, { width: 430 }),
      ...twoColumns(15, 100, { stagger: 5 }),
      line(`1 ${bodyText(3, 1, 90)}`, 50, 300, { width: 430, size: 8 }),
      line(`2 ${bodyText(3, 2, 90)}`, 50, 310, { width: 430, size: 8 }),
    ];
    const layout = orderPage(page(0, lines));
    expect(layout.regions.map((r) => [r.kind, r.band, r.column])).toEqual([
      ["band", 0, 0],
      ["column", 1, 0],
      ["column", 1, 1],
      ["band", 2, 0],
    ]);
    expect(layout.regions[1]?.lines.every((l) => l.text.startsWith("L"))).toBe(true);
  });

  it("keeps a single column with a tab gap as one column (W-24)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 20; k++)
      lines.push(line(bodyText(2, k, 70), 50, 100 + 12 * k, { width: 350 }));
    // A short table: label, gap, value. Too few rows and characters to be a column.
    for (let k = 0; k < 3; k++) {
      lines.push(line(`Item ${k}`, 50, 360 + 12 * k, { row: 100 + k }));
      lines.push({ ...line(`${k * 10}`, 330, 360 + 12 * k, { row: 100 + k }), tabBefore: true });
    }
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(1);
    const joined = layout.regions.flatMap((r) => r.lines).filter((l) => l.text.startsWith("Item"));
    expect(joined.map((l) => l.text)).toEqual(["Item 0 0", "Item 1 10", "Item 2 20"]);
    expect(joined[0]?.runs[1]?.gapBefore).toBe("tab");
  });

  it("splits a line that bridges the gutter with one drawn space", () => {
    const lines = twoColumns(12);
    // Row 3 arrives as one line: its two halves share it across the gutter.
    const left = lines[6] as Line;
    const right = lines[7] as Line;
    lines.splice(6, 2, {
      ...left,
      runs: [...left.runs, { ...(right.runs[0] as Line["runs"][0]), gapBefore: "space" }],
      text: `${left.text} ${right.text}`,
      box: { ...left.box, width: right.box.x + right.box.width - left.box.x },
    });
    const t = textOf(orderPage(page(0, lines)));
    expect(t.indexOf(left.text)).toBeLessThan(t.indexOf(right.text));
    expect(t.slice(0, 12).every((s) => s.startsWith("L"))).toBe(true);
  });

  it("finds columns below a full-width table that covers the gutter (W-23 by blocks)", () => {
    const table: Line[] = [];
    for (let k = 0; k < 8; k++) {
      table.push(
        line(`Row ${k} 1.00 2.00 3.00 4.00 5.00 6.00 7.00 8.00 9.00 10.0`, 50, 60 + 10 * k, {
          width: 430,
        }),
      );
    }
    const layout = orderPage(page(0, [...table, ...twoColumns(10, 180)]));
    const t = textOf(layout);
    expect(layout.columns).toBe(2);
    expect(t.slice(8, 18).every((s) => s.startsWith("L"))).toBe(true);
  });

  it("reads three justified columns with gutters under 1.5 em (W-23, changed in WP-C)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 30; k++)
      for (const [c, x] of [54, 227, 400].entries())
        lines.push(
          line(`C${c}-${k} ${bodyText(c, k, 34)}`, x, 120 + 10.5 * k, { width: 158, size: 9 }),
        );
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(3);
    const t = textOf(layout);
    expect(t.slice(0, 30).every((s) => s.startsWith("C0-"))).toBe(true);
    expect(t.slice(30, 60).every((s) => s.startsWith("C1-"))).toBe(true);
  });

  it("reads the left column whole beside captions over two of three columns (W-25, WP-C)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 30; k++)
      lines.push(
        line(`C0-${k} ${bodyText(0, k, 34)}`, 54, 120 + 10.5 * k, { width: 158, size: 9 }),
      );
    for (let k = 0; k < 12; k++)
      for (const [c, x] of [227, 400].entries())
        lines.push(
          line(`C${c + 1}-${k} ${bodyText(c + 1, k, 34)}`, x, 120 + 10.5 * k, {
            width: 158,
            size: 9,
          }),
        );
    for (let k = 0; k < 4; k++)
      lines.push(
        line(`CAP-${k} ${bodyText(3, k, 70)}`, 227, 300 + 10.5 * k, { width: 331, size: 9 }),
      );
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(3);
    const t = textOf(layout);
    expect(t.slice(0, 30).every((s) => s.startsWith("C0-"))).toBe(true);
  });

  it("reads three columns above two on one page block by block (W-23, WP-C)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 20; k++)
      for (const [c, x] of [54, 227, 400].entries())
        lines.push(
          line(`T${c}-${k} ${bodyText(c, k, 34)}`, x, 80 + 10.5 * k, { width: 158, size: 9 }),
        );
    for (let k = 0; k < 24; k++) {
      lines.push(line(`L-${k} ${bodyText(4, k, 34)}`, 54, 330 + 10.5 * k, { width: 158, size: 9 }));
      lines.push(
        line(`R-${k} ${bodyText(5, k, 70)}`, 227, 330 + 10.5 * k, { width: 331, size: 9 }),
      );
    }
    const t = textOf(orderPage(page(0, lines)));
    expect(t.slice(0, 20).every((s) => s.startsWith("T0-"))).toBe(true);
    expect(t.slice(20, 40).every((s) => s.startsWith("T1-"))).toBe(true);
    expect(t.slice(40, 60).every((s) => s.startsWith("T2-"))).toBe(true);
  });

  it("keeps a ragged narrow gap one column: justified measures only (W-23, WP-C)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 20; k++) {
      const w = k % 5 < 2 ? 150 : 80 + ((k * 37) % 50);
      lines.push(line(`L${k} ${bodyText(0, k, 20)}`, 50, 100 + 12 * k, { width: w }));
      lines.push(line(`R${k} ${bodyText(1, k, 36)}`, 210, 100 + 12 * k, { width: 200 }));
    }
    expect(orderPage(page(0, lines)).columns).toBe(1);
  });

  it("reads a narrow gap whose left side ends up to 2 em short as columns (W-23, WP-F2)", () => {
    // Run widths off by up to 2 em: the left column never ends flush; the right one starts flush.
    const lines: Line[] = [];
    for (let k = 0; k < 24; k++)
      for (const [c, x] of [48, 224, 400].entries())
        lines.push(
          line(`C${c}-${k} ${bodyText(c, k, 34)}`, x, 120 + 11.5 * k, {
            width: 145 + ((k * 7) % 20),
            size: 9.5,
          }),
        );
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(3);
    const t = textOf(layout);
    expect(t.slice(0, 24).every((s) => s.startsWith("C0-"))).toBe(true);
    expect(t.slice(24, 48).every((s) => s.startsWith("C1-"))).toBe(true);
  });

  it("reads on beside a float wider than its column (W-114 barrier, changed in WP-C)", () => {
    const rowOf = (l: Line) => Number(l.text.slice(1).split(" ")[0]);
    const lines = twoColumns(20)
      .filter((l) => !(l.text.startsWith("R") && rowOf(l) >= 5 && rowOf(l) < 12))
      .map((l) =>
        // Rows 5-11: the picture covers the right column and a third of the left one.
        l.text.startsWith("L") && rowOf(l) >= 5 && rowOf(l) < 12
          ? line(l.text, 50, l.baseline, { width: 120, row: l.row })
          : l,
      );
    const float = {
      id: "f1",
      kind: "figure",
      box: { x: 180, y: 155, width: 300, height: 84 },
      pageIndex: 0,
    } as unknown as NonNullable<PageLines["floats"]>[number];
    const layout = orderPage(page(0, lines, { floats: [float] }));
    expect(layout.columns).toBe(2);
    const t = textOf(layout);
    expect(t.slice(0, 20).every((s) => s.startsWith("L"))).toBe(true);
  });

  it("W-2042: a column's float that ends inside the gutter parts no bands", () => {
    const rowOf = (l: Line) => Number(l.text.slice(1).split(" ")[0]);
    // Rows 8-13 hold no text: a figure in each column, the left one a little over its edge.
    const lines = twoColumns(24).filter((l) => rowOf(l) < 8 || rowOf(l) >= 14);
    const float = (id: string, x: number, width: number, kind = "figure") =>
      ({ id, kind, box: { x, y: 194, width, height: 66 }, pageIndex: 0 }) as never;
    const over = (width: number, kind?: string) =>
      textOf(
        orderPage(
          page(0, lines, { floats: [float("f1", 50, width, kind), float("f2", 280, 200)] }),
        ),
      );
    const left = over(212).slice(0, 18);
    expect(left.every((s) => s.startsWith("L"))).toBe(true);
    // One that covers the middle of the gutter is across the columns.
    expect(
      over(260)
        .slice(8, 16)
        .every((s) => s.startsWith("R")),
    ).toBe(true);
    // A displayed equation still parts them.
    expect(
      over(212, "equation")
        .slice(8, 16)
        .every((s) => s.startsWith("R")),
    ).toBe(true);
  });

  it("W-2042: a float still parts the bands where a column does not run on past it", () => {
    const rowOf = (l: Line) => Number(l.text.slice(1).split(" ")[0]);
    const regions = (keep: (l: Line) => boolean) => {
      const lines = twoColumns(24).filter((l) => (rowOf(l) < 8 || rowOf(l) >= 14) && keep(l));
      const box = { x: 268, y: 194, width: 212, height: 66 };
      const float = { id: "f1", kind: "figure", box, pageIndex: 0 } as never;
      return orderPage(page(0, lines, { floats: [float] })).regions;
    };
    expect(regions(() => true)).toHaveLength(2);
    // The left column ends above the figure: what stands under it is not the upper text's.
    expect(regions((l) => l.text.startsWith("R") || rowOf(l) < 8)).toHaveLength(3);
    // The left column starts below the figure: what stands over it is a caption.
    expect(regions((l) => l.text.startsWith("R") || rowOf(l) >= 14)).toHaveLength(3);
  });

  it("W-2043: a quotation mark hung out into the gutter leaves its line in the column", () => {
    const lines = twoColumns(20).map((l) =>
      l.text.startsWith("R") ? line(l.text, 268, l.baseline, { width: 212, row: l.row }) : l,
    );
    const at = lines.findIndex((l) => l.text.startsWith("R7 "));
    const [l, r] = [lines[at - 1] as Line, lines[at] as Line];
    const build = (text: string) => {
      const right = { ...(r.runs[0] as LineRun), text, x: 261, width: 219 };
      const left = { ...(l.runs[0] as LineRun), width: 202 };
      const runs = [left, { ...right, gapBefore: "space" as const }];
      const all = lines.filter((_, i) => i !== at && i !== at - 1);
      all.push(line("", 50, l.baseline, { runs, row: l.row }));
      return orderPage(page(0, all)).regions;
    };
    expect(build("\u201eR7 so the text goes on here")).toHaveLength(2);
    expect(build("R7 so the text goes on here").length).toBeGreaterThan(2);
  });

  it("W-2044: a line set too long, running into the next column's line, stays in its column", () => {
    const lines = twoColumns(20);
    const at = lines.findIndex((l) => l.text.startsWith("R7 "));
    const [l, r] = [lines[at - 1] as Line, lines[at] as Line];
    const build = (x: number) => {
      const left = { ...(l.runs[0] as LineRun), width: 236 };
      const right = { ...(r.runs[0] as LineRun), x, width: 480 - x };
      const all = lines.filter((_, i) => i !== at && i !== at - 1);
      all.push(line("", 50, l.baseline, { runs: [left, right], row: l.row }));
      return orderPage(page(0, all)).regions;
    };
    expect(build(280)).toHaveLength(2);
    // The next run follows it, as on a line across the page.
    expect(build(287).length).toBeGreaterThan(2);
  });

  it("W-2251: a heading of page-wide text under the columns comes after them", () => {
    const build = (size: number, y: number, text = "Acknowledgments", above: Line[] = []) =>
      textOf(
        orderPage(
          page(0, [
            ...twoColumns(20),
            ...above,
            line(text, 50, y, { width: 80, size }),
            ...[0, 1, 2].map((k) =>
              line(`Wide ${k} ${bodyText(2, k, 80)}`, 50, y + 14 + 12 * k, { width: 430 }),
            ),
          ]),
        ),
      );
    const foot = Math.max(...twoColumns(20).map((l) => l.baseline));
    const below = build(11, foot + 40);
    expect(below.indexOf("Acknowledgments")).toBe(40);
    // A line in the text's own type is the first column's last.
    expect(build(10, foot + 40).indexOf("Acknowledgments")).toBe(20);
    // Nor is a figure's label, or the second line of a title.
    expect(build(11, foot + 40, "a").indexOf("a")).toBe(20);
    const number = [line("17", 50, foot + 22, { width: 40, size: 30 })];
    expect(build(11, foot + 40, "Acknowledgments", number).indexOf("Acknowledgments")).toBe(21);
    // A label alone over it goes with it.
    const label = [line("Table 3", 50, foot + 38, { width: 40, size: 9 })];
    const t = build(11, foot + 60, "Acknowledgments", label);
    expect([t.indexOf("Table 3"), t.indexOf("Acknowledgments")]).toEqual([40, 41]);
    // A larger line far above is another heading.
    const far = [line("Results", 50, foot + 22, { width: 60, size: 14 })];
    expect(build(11, foot + 80, "Acknowledgments", far).indexOf("Acknowledgments")).toBe(41);
  });

  it("W-2118: the numbers of notes, printed in a column of their own, go with their notes", () => {
    const build = (number: (k: number) => string, every = 3) => {
      const lines: Line[] = [];
      for (let i = 0; i < 24; i++) {
        const y = 100 + 12 * i;
        if (i % every === 0) lines.push(line(number(i / every), 50, y, { width: 12, row: i }));
        lines.push(
          line(`Note text ${i} of a source that is named here`, 80, y, { width: 400, row: i }),
        );
      }
      return orderPage(page(0, lines), {
        grid: { gutters: [{ left: 62, right: 80, mid: 71 }], pages: [3], eligible: 3 },
      }).regions;
    };
    const notes = build((k) => `${124 + k}`);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.lines[3]?.text).toMatch(/^125\s+Note text 3/);
    // The paragraph step starts a note at each.
    expect(notes[0]?.lines.filter((l) => l.entry)).toHaveLength(8);
    // A listing numbers its every line.
    expect(build((k) => `${97 + k}`, 1).length).toBeGreaterThan(1);
    // Numbers that do not count up are a column of a table.
    expect(build((k) => `${(k * 7) % 5}`).length).toBeGreaterThan(1);
  });

  it("W-2262: the number of an entry that stands apart from its text opens it", () => {
    const text = (words: string, y: number, row: number) =>
      line(words, 65, y, { width: 200, size: 7.5, row });
    const number = (n: string, y: number, extra = {}) =>
      run(n, 50, y, { width: 5, size: 7.5, ...extra });
    const build = (third = "3.") =>
      textOf(
        orderPage(
          page(0, [
            // The first number was read into the row of the title above it.
            line("", 50, 100, {
              runs: [
                number("1.", 109, { script: "sub" }),
                run("References", 50, 100, { size: 7.5 }),
              ],
            }),
            text("Ahn J: Validation of the arrays", 109, 11),
            text("in newborns. J Test 2010, 3:9.", 118, 12),
            line("2. Park S: Clinical arrays", 50, 127, { width: 215, size: 7.5, row: 13 }),
            text("in cases. J Test 2011, 4:12.", 136, 14),
            // The next one took the row of a line in the other column.
            line(third, 50, 145, { width: 5, size: 7.5, row: 15 }),
            text("Shaffer L: Experience with arrays", 145, 16),
            text("in cases. J Test 2012, 5:13.", 154, 17),
          ]),
        ),
      );
    const lines = build();
    expect(lines[0]).toBe("References");
    expect(lines[1]).toBe("1. Ahn J: Validation of the arrays");
    expect(lines[5]).toBe("3. Shaffer L: Experience with arrays");
    expect(lines).toHaveLength(7);
    // A number that does not count on from another entry is left alone.
    expect(build("7.")[5]).toBe("7.");
  });

  it("W-2263: two gutters of the book that meet in one gap of a page are one", () => {
    // Odd and even pages have their gutters 34 pt apart; this page's column runs through one.
    const gutters = [
      { mid: 231, left: 224, right: 238, fromText: 181 },
      { mid: 265, left: 258, right: 272, fromText: 181 },
    ];
    const grid = { gutters, pages: [0, 1, 2, 3], eligible: 5 };
    const beside = ["Address of the author", "Institute of Botany", "12 Garden Street, Town"];
    const lines: Line[] = [];
    for (let k = 0; k < 40; k++) {
      const y = 100 + 12 * k;
      const own = run(`L${k} ${bodyText(0, k, 40)}`, 50, y, { width: 207.5 });
      const text = beside[k];
      // The two columns share their rows, and S3 has one line for both.
      const other = text ? [run(text, 272.4, y, { width: 110, gapBefore: "tab" as const })] : [];
      lines.push(line("", 50, y, { runs: [own, ...other], row: k }));
    }
    // The foot, set flush right: its first line is short, but it is not the column's.
    lines.push(line("© by the authors.", 400, 640, { width: 80, row: 50 }));
    lines.push(line("This is an open article under a licence.", 200, 650, { width: 280, row: 51 }));
    const layout = orderPage(page(3, lines), { grid });
    expect(layout.columns).toBe(2);
    const t = textOf(layout);
    expect(t.slice(0, 40).every((s) => /^L\d/.test(s))).toBe(true);
    expect(t.slice(40, 43)).toEqual(beside);
    expect(layout.regions.at(-1)?.lines).toHaveLength(2);
  });

  it("W-2310: overlapping gutters of the book leave a page of text with an example whole", () => {
    // The gutters of the book's index and of its tables. This page is one column: a paragraph's
    // short last line stands over an example whose source is set at the right margin.
    const gutters = [
      { mid: 235, left: 218, right: 252, fromText: 177 },
      { mid: 246.6, left: 229.2, right: 264, fromText: 177.6 },
    ];
    const grid = { gutters, pages: [0, 1, 2, 3], eligible: 5 };
    const text = (from: number, y: number) =>
      [0, 1, 2, 3, 4, 5].map((k) =>
        line(`L${from + k} ${bodyText(0, from + k, 70)}`, 58, y + 12 * k, { width: 354 }),
      );
    const lines = [
      ...text(0, 52),
      line("the last words of it here:", 58, 124, { width: 128 }),
      line("(3) I hold them", 63, 143, { width: 70 }),
      line("tight.", 142, 143, { width: 24 }),
      line("(Source, 2;6)", 349, 143, { width: 64 }),
      line("I", 83, 155, { width: 3 }),
      line("hold them tight", 99, 155, { width: 64 }),
      line("Intended: a sentence.", 83, 170, { width: 116 }),
      ...text(6, 188),
    ].map((l, row) => ({ ...l, row }));
    const layout = orderPage(page(3, lines), { grid });
    expect(textOf(layout).map((t) => t.split(" ")[0])).toEqual(
      "L0 L1 L2 L3 L4 L5 the (3) tight. (Source, I hold Intended: L6 L7 L8 L9 L10 L11".split(" "),
    );
    expect(layout.regions).toHaveLength(1);
  });

  it("reads a full-width caption set close above two columns as a band (W-23, WP-C)", () => {
    const caption = [0, 1, 2, 3, 4, 5].map((k) =>
      line(`Cap${k} ${bodyText(4, k, 90)}`, 50, 60 + 10 * k, { width: 430, size: 8 }),
    );
    const layout = orderPage(page(0, [...caption, ...twoColumns(20, 125)]));
    expect(layout.regions.map((r) => [r.kind, r.band, r.column])).toEqual([
      ["band", 0, 0],
      ["column", 1, 0],
      ["column", 1, 1],
    ]);
  });

  it("reads glosses at their own pitch beside numbered verse after it (W-24, WP-C)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 30; k++) {
      const w = 180 + ((k * 41) % 60);
      lines.push(line(`V${k} ${bodyText(0, k, 40)}`, 135, 100 + 15 * k, { width: w, size: 12 }));
      if (k % 5 === 4) lines.push(line(`${k + 1}`, 93, 100 + 15 * k, { width: 10, size: 10.8 }));
    }
    for (let k = 0; k < 30; k++)
      lines.push(line(`G${k} gloss ${k}`, 417, 102 + 13 * k, { width: 75, size: 10.8 }));
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(2);
    const t = textOf(layout);
    const lastVerse = Math.max(...t.flatMap((x, i) => (x.includes("V") ? [i] : [])));
    const firstGloss = t.findIndex((x) => x.startsWith("G"));
    expect(firstGloss).toBeGreaterThan(lastVerse);
  });

  it("reads a table of rates row by row: its label gap fails with its figures' (W-24, WP-O)", () => {
    // Labels, some of them headings with no figures beside them, and two columns of figures on
    // the labels' rows. The label gap alone shares few baselines; the figures' gap shares all.
    const lines: Line[] = [];
    for (let k = 0; k < 30; k++) {
      const y = 100 + 11 * k;
      const heading = k % 2 === 0;
      lines.push(line(heading ? `HEAD${k} RATES` : `Label${k} rate`, 50, y, { width: 120 }));
      if (heading) continue;
      lines.push(line(`${100 + k}.50`, 330, y, { width: 30 }));
      lines.push(line(`${110 + k}.25`, 420, y, { width: 30 }));
    }
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(1);
    const t = textOf(layout);
    expect(t.indexOf("Label1 rate")).toBeLessThan(t.indexOf("HEAD2 RATES"));
  });

  it("reads a table's rows of figures under its caption as one block (W-23, WP-O)", () => {
    const lines: Line[] = [
      line(`Cap0 ${bodyText(4, 0, 90)}`, 68, 48, { width: 476, size: 11 }),
      line(`Cap1 ${bodyText(4, 1, 90)}`, 68, 60, { width: 476, size: 10 }),
      line("points.", 68, 72, { width: 30, size: 10 }),
    ];
    // Rows of figures narrower than the caption, each one line of cells apart at tab gaps.
    const cells = (y: number, xs: [string, number, number][]) =>
      line("", xs[0]?.[1] ?? 0, y, {
        runs: xs.map(([c, x, w]) => run(c, x, y, { width: w, size: 9 })),
      });
    lines.push(
      cells(94, [
        ["Year", 173, 17],
        ["Band", 201, 21],
        ["Dates", 235, 22],
        ["All (%)", 268, 28],
        ["Low (%)", 306, 34],
        ["High (%)", 350, 36],
        ["Score (bp)", 396, 41],
      ]),
    );
    for (let k = 0; k < 8; k++) {
      lines.push(
        cells(110 + 11 * k, [
          [`${2020 + k}`, 173, 18],
          k % 2 ? ["Range", 201, 25] : ["Raw", 201, 18],
          ["221", 244, 13],
          ["98.53", 276, 20],
          ["98.48", 320, 20],
          [`9${k}.74`, 366, 20],
          [`${300 + k}.43`, 412, 25],
        ]),
      );
    }
    for (let k = 0; k < 20; k++)
      lines.push(line(bodyText(5, k, 90), 68, 220 + 14 * k, { width: 475, size: 11 }));
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(1);
    const t = textOf(layout);
    expect(t.findIndex((x) => x.includes("2021 Range"))).toBe(
      t.findIndex((x) => x.includes("301.43")),
    );
  });

  it("groups pieces of a row by overlap, without chaining (W-11)", () => {
    // b is within BASELINE_TOL of a and of c, but c is not of a: c starts a new row.
    const rows = groupRows([line("a", 10, 100), line("b", 100, 107), line("c", 200, 114)]);
    expect(rows.map((r) => r.length)).toEqual([2, 1]);
  });

  it("keeps the next line of a paragraph a row of its own under a tall box", () => {
    // The first line's subscripts come from a font whose box reaches half over the next line.
    const first = line("where the norm is given by the sum in Theorem", 54, 100, { width: 400 });
    first.box = { ...first.box, height: first.box.height + 10 };
    const next = (x: number) => line("2.1.", x, 114, { width: 20 });
    expect(groupRows([first, next(53.9)]).map((r) => r.length)).toEqual([1, 1]);
    // The rows of a fraction set as text are one row still.
    const over = line("Duration", 54, 100, { width: 60 });
    over.box = { ...over.box, height: over.box.height + 10 };
    expect(groupRows([over, line("1 + y", 54, 114, { width: 30 })])).toHaveLength(1);
    // A piece beside the tall one, not under its start, is still in its row.
    expect(groupRows([first, next(470)]).map((r) => r.length)).toEqual([2]);
  });
});

// ---------------------------------------------------------------------------------------------
// Real books: sample paragraphs come out contiguous.

async function readPages(id: string, to: number) {
  const session = await extractor.open(new Uint8Array(readFileSync(corpusPath(id))));
  const pages: PageLines[] = [];
  try {
    for await (const p of session.pages()) {
      if (p.index > to) break;
      if (p.entry !== "items") continue;
      const clean = cleanRuns(p);
      pages.push({
        ...p,
        lines: buildLines(clean, p.index),
        rotated: clean.rotated,
        triage: {} as PageLines["triage"],
      } as PageLines);
    }
    return pages;
  } finally {
    await session.close();
  }
}

const norm = (s: string) =>
  s
    .replace(/(\p{L})\d+\b/gu, "$1") // footnote markers glued to words
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}' ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

async function contiguous(id: string, pagesTo: number, bodyMin: number) {
  const pages = detectFurniture(await readPages(id, pagesTo)).pages;
  const text = norm(
    pages
      .flatMap((p) => orderPage(p).regions.flatMap((r) => r.lines))
      .filter((l) => l.size >= bodyMin)
      .map((l) => l.text.replace(/-$/, "~~HY~~"))
      .join(" ")
      .replace(/~~HY~~ /g, ""),
  );
  const samples = (
    truth(id).paragraphs as Array<{ page: number; start: string; end: string; words: number }>
  ).filter((p) => p.page === undefined || p.page <= pagesTo + 1);
  const bad: string[] = [];
  for (const p of samples) {
    const i = text.indexOf(norm(p.start));
    const j = text.indexOf(norm(p.end), Math.max(0, i));
    const span =
      i >= 0 && j >= 0
        ? text.slice(i, j).split(" ").length + norm(p.end).split(" ").length - 1
        : -1;
    if (span < 0 || Math.abs(span - p.words) > Math.max(3, 0.12 * p.words))
      bad.push(`${p.start} (${span}/${p.words})`);
  }
  return { samples: samples.length, bad };
}

describe("S6 on real books", () => {
  it.skipIf(!hasCorpus("pp-two-column"))("pp-two-column: paragraphs read in order", async () => {
    const r = await contiguous("pp-two-column", 9, 9.5);
    expect(r.samples).toBeGreaterThanOrEqual(8);
    expect(r.bad.length).toBeLessThanOrEqual(1);
  });

  it.skipIf(!hasCorpus("arxiv-bambidrop"))(
    "a two-column paper: paragraphs read in order",
    async () => {
      const r = await contiguous("arxiv-bambidrop", 4, 8.5);
      expect(r.samples).toBe(8);
      expect(r.bad.length).toBeLessThanOrEqual(1);
    },
  );

  it("finds narrow gutters on a book-wide grid, three columns (W-117, paper round)", () => {
    // Three 130 pt columns with 8 pt (0.8 em) gutters: too narrow for W-23 alone.
    const xs = [50, 188, 326];
    const pages = [0, 1, 2, 3].map((p) => {
      const ls: Line[] = [];
      for (let k = 0; k < 40; k++) {
        xs.forEach((x, c) => {
          ls.push(line(`C${c}-${k} ${bodyText(c, k, 26)}`, x, 80 + 12 * k, { width: 130, row: k }));
        });
      }
      return page(p, ls, { width: 506 });
    });
    const grid = columnGrid(pages);
    expect(grid.gutters.length).toBe(2);
    const layout = orderPage(pages[0] as PageLines, { grid });
    expect(layout.columns).toBe(3);
    const t = textOf(layout);
    expect(t.slice(0, 40).every((s) => s.startsWith("C0-"))).toBe(true);
    expect(t.slice(40, 80).every((s) => s.startsWith("C1-"))).toBe(true);
  });
});

describe("W-220 overprinted labels", () => {
  it("reads a note label drawn over the note's first word before the note", () => {
    const note = line("A small village not far from the town where the country", 100, 333, {
      width: 300,
      size: 11,
    });
    const label = line("[3]", 110, 332.2, { width: 11, size: 9.8 });
    const next = line("seat of the bishop, who was a friend of the author", 100, 346, {
      width: 300,
      size: 11,
    });
    const layout = orderPage(page(0, [note, label, next]));
    expect(textOf(layout)).toEqual([label.text, note.text, next.text]);
  });

  it("keeps left-edge order for pieces side by side and for pieces of one formula", () => {
    const a = line("x", 100, 300, { width: 6 });
    const b = line("´", 101, 300.5, { width: 4 });
    expect(overprintOrder(a, b)).toBe(0);
    const left = line("left words here", 50, 300, { width: 80 });
    const right = line("[4]", 140, 300, { width: 12 });
    expect(overprintOrder(left, right)).toBe(0);
    // A maths letter drawn over a line of a formula with words is no note label.
    const formula = line("where the sum runs over every vertex of the graph", 100, 300, {
      width: 250,
    });
    const letter = line("λ", 110, 300, { width: 6 });
    expect(overprintOrder(formula, letter)).toBe(0);
    expect(overprintOrder(line("[3]", 110, 300, { width: 11 }), formula)).toBeLessThan(0);
    // A script's digits over a formula line that starts with a sign, or far into a line.
    const arrow = line("→ χ , with dim(Θ) − dim(Θ0) = the rank", 100, 300, { width: 200 });
    expect(overprintOrder(line("22", 112, 300, { width: 8 }), arrow)).toBe(0);
    expect(overprintOrder(line("[3]", 200, 300, { width: 11 }), formula)).toBe(0);
  });

  it("reads a column's own columns beside a full-height side column (W-320)", () => {
    const lines: Line[] = [];
    // A side column of key points, full height, at its own pitch.
    for (let k = 0; k < 50; k++)
      lines.push(line(`S${k} ${bodyText(4, k, 24)}`, 40, 100 + 11 * k, { width: 100 }));
    // A title and deck across the two inner columns.
    for (let k = 0; k < 12; k++)
      lines.push(line(`D${k} ${bodyText(5, k, 80)}`, 160, 100 + 14 * k, { width: 400 }));
    // Two inner columns on shared baselines; on some rows S3 built the pair as one wide line.
    for (let k = 0; k < 20; k++) {
      const y = 290 + 12 * k;
      const lt = `L${k} ${bodyText(0, k, 36)}`;
      const rt = `R${k} ${bodyText(1, k, 36)}`;
      if (Math.floor(k / 5) % 2 === 0)
        lines.push(
          line("", 160, y, {
            runs: [run(lt, 160, y, { width: 190 }), run(rt, 370, y, { width: 190 })],
          }),
        );
      else {
        lines.push(line(lt, 160, y, { width: 190 }));
        lines.push(line(rt, 370, y, { width: 190 }));
      }
    }
    const t = textOf(orderPage(page(0, lines, { width: 600, height: 800 })));
    const firsts = t.map((s) => s[0]).join("");
    expect(firsts).toBe(`${"S".repeat(50)}${"D".repeat(12)}${"L".repeat(20)}${"R".repeat(20)}`);
  });

  it("measures a narrow gutter by its own width, not its whole 1 pt cells (W-321)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 20; k++) {
      const y = 100 + 9 * k;
      const lt = `L${k} ${bodyText(0, k, 56)}`;
      const rt = `R${k} ${bodyText(1, k, 30)}`;
      // Justified measures 8 pt apart in 9.5 pt type (0.84 em), S3 built each row as one line.
      lines.push(
        line("", 74.99, y, {
          runs: [
            run(lt, 74.99, y, { width: 275.87, size: 9.5 }),
            run(rt, 358.85, y, { width: 155.77, size: 9.5 }),
          ],
        }),
      );
    }
    const layout = orderPage(page(0, lines, { width: 600, height: 800 }));
    expect(layout.columns).toBe(2);
    const t = textOf(layout);
    expect(t.slice(0, 20).every((s) => s.startsWith("L"))).toBe(true);
  });
});

describe("WP-R2 pull quotes and big labels", () => {
  it("W-381: a pull quote in display type with the text wrapped round it is read whole", () => {
    // One column 50–450; rows 8–12 are set narrower (from x 230) beside an 18 pt quote.
    const lines: Line[] = [];
    for (let k = 0; k < 24; k++) {
      const narrow = k >= 8 && k <= 12;
      lines.push(
        line(`B${k} ${bodyText(0, k, narrow ? 40 : 80)}`, narrow ? 230 : 50, 100 + 12 * k, {
          width: narrow ? 220 : 400,
          order: k,
        }),
      );
    }
    const quote = ["“The quote runs", "over three lines", "of display type.”"];
    quote.forEach((t, i) => {
      lines.push(line(t, 50, 202 + 18 * i, { size: 18, width: 160, order: 100 + i }));
    });
    const t = textOf(orderPage(page(0, lines)));
    const body = t.filter((s) => s.startsWith("B"));
    expect(body.map((s) => Number(s.split(" ")[0]?.slice(1)))).toEqual(
      Array.from({ length: 24 }, (_, k) => k),
    );
    const at = t.indexOf(quote[0] as string);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(t.slice(at, at + 3)).toEqual(quote);
  });

  it("W-1244: a pull quote over the gutter of two columns leaves both columns whole", () => {
    // Two columns (50–250, 280–480) of 30 rows; rows 5–24 are set short on either side of
    // an 18 pt quote standing over the gutter (x 195–355).
    const lines: Line[] = [];
    for (let k = 0; k < 30; k++) {
      const y = 100 + 12 * k;
      const short = k >= 5 && k <= 24;
      lines.push(
        line(`L${k} ${bodyText(0, k, short ? 22 : 36)}`, 50, y, {
          width: short ? 120 : 200,
          order: 2 * k,
        }),
      );
      lines.push(
        line(`R${k} ${bodyText(1, k, short ? 18 : 36)}`, short ? 380 : 280, y, {
          width: short ? 100 : 200,
          order: 2 * k + 1,
        }),
      );
    }
    const quote = [
      "“The quote runs",
      "over six lines",
      "of display type",
      "set in the middle",
      "of the page, over",
      "the gutter.”",
    ];
    quote.forEach((t, i) => {
      lines.push(line(t, 195, 190 + 30 * i, { size: 18, width: 160, order: 100 + i }));
    });
    // The book's three-column pages make a grid whose gutters fall in the blanks either side
    // of the quote: ordered with the quote, the page reads as three columns.
    const grid = {
      gutters: [
        { mid: 181, left: 174, right: 188, fromText: 131 },
        { mid: 368, left: 360, right: 376, fromText: 318 },
      ],
      pages: [0, 1, 2],
      eligible: 3,
    };
    const t = textOf(orderPage(page(0, lines, { width: 530 }), { grid }));
    const num = (p: string) =>
      t.filter((s) => s.startsWith(p)).map((s) => Number(s.split(" ")[0]?.slice(1)));
    const all = Array.from({ length: 30 }, (_, k) => k);
    expect(num("L")).toEqual(all);
    expect(num("R")).toEqual(all);
    // Each column reads whole: the left column's lines all come before the right's.
    const lastL = t.findIndex((s) => s.startsWith("L29 "));
    const firstR = t.findIndex((s) => s.startsWith("R0 "));
    expect(lastL).toBeLessThan(firstR);
    const at = t.indexOf(quote[0] as string);
    expect(t.slice(at, at + 6)).toEqual(quote);
  });

  it("W-1244: a tinted column of three is no box set into its neighbours", () => {
    // Three columns (57, 228, 399; 140–150 wide) of 60 rows under a page-wide title; the
    // middle one is tinted and starts low, under a figure, and a figure stands over the right
    // column's top. The left column never reaches its gutter off the tint's rows, so the blank
    // beside the tint is a gutter of the page, not the tint's margin.
    const lines: Line[] = [line("A Title Across The Page", 57, 60, { size: 20, width: 436 })];
    for (let k = 0; k < 60; k++) {
      const y = 100 + 11 * k;
      const width = 140 + (k % 3) * 5;
      lines.push(line(`L${k} ${bodyText(0, k, 30)}`, 57, y, { width }));
      if (k >= 30) lines.push(line(`M${k} ${bodyText(1, k, 30)}`, 228, y, { size: 8.5, width }));
      if (k <= 2 || k >= 25) lines.push(line(`R${k} ${bodyText(2, k, 30)}`, 399, y, { width }));
    }
    const tint = { box: { x: 222, y: 418, width: 162, height: 342 }, fill: true, stroke: false };
    const t = textOf(orderPage(page(0, lines, { width: 595, height: 842, paths: [tint] })));
    const first = (p: string) => t.findIndex((s) => s.startsWith(p));
    const last = (p: string) => t.length - 1 - [...t].reverse().findIndex((s) => s.startsWith(p));
    // Left, middle, right: each column whole, in its place.
    expect(last("L")).toBeLessThan(first("M"));
    expect(last("M")).toBeLessThan(first("R"));
  });

  it("W-381: a heading in one column of two stays in place", () => {
    const lines = twoColumns(20).filter((l) => !/^R(8|9|10) /.test(l.text));
    lines.push(line("A Heading Set", 280, 196, { size: 18, width: 150 }));
    lines.push(line("Over Two Lines", 280, 218, { size: 18, width: 150 }));
    const t = textOf(orderPage(page(0, lines)));
    const h = t.indexOf("A Heading Set");
    expect(h).toBeGreaterThan(t.findIndex((s) => s.startsWith("R7 ")));
    expect(h).toBeLessThan(t.findIndex((s) => s.startsWith("R11 ")));
  });

  it("W-382: a big label over a line of words reads before it", () => {
    const lines = [
      line("2015", 108, 258, { size: 40, width: 62 }),
      line("A big year for the", 92, 271, { size: 8.5, width: 78 }),
      line("society after decades", 68, 283, { size: 8.5, width: 102 }),
    ];
    const t = textOf(orderPage(page(0, lines)));
    expect(t.slice(0, 2)).toEqual(["2015", "A big year for the"]);
  });
});

describe("WP-R2 gutters a page's own columns set", () => {
  it("moves a grid gutter that a column runs through to the column's gap (W-384)", () => {
    const left = [0, 1, 2, 3].map((k) =>
      line(bodyText(0, k, 40), 51, 640 + 12 * k, { width: 195 }),
    );
    const right = [0, 1, 2, 3].map((k) =>
      line(bodyText(1, k, 40), 261, 640 + 12 * k, { width: 195 }),
    );
    const g = { mid: 222, left: 213, right: 229 };
    const moved = movedGutter([...left, ...right], left, g, 9, 330);
    expect(moved?.left).toBeCloseTo(246);
    expect(moved?.right).toBeCloseTo(261);
    // Without the next column beside them the lines are a column the grid gutter is not in.
    expect(movedGutter(left, left, g, 9, 330)).toBeUndefined();
  });

  it("splits a gap a short column stands in into two gutters (W-385)", () => {
    const inner = [0, 1, 2, 3].map((k) =>
      line(bodyText(2, k, 40), 221, 100 + 12 * k, { width: 171 }),
    );
    const g = { mid: 305, left: 207, right: 404, width: 197 };
    const parts = shortColumn(g, inner, 9.5);
    expect(parts.map((p) => [p.left, p.right])).toEqual([
      [207, 221],
      [392, 404],
    ]);
    // Two lines are not a column: the gap stays whole.
    expect(shortColumn(g, inner.slice(0, 2), 9.5)).toEqual([g]);
  });
});

describe("WP-AM gutters beside small blocks and rival grid gutters", () => {
  /** True when the texts `want` come out in order with nothing else between them. */
  const together = (out: string[], want: string[]) => {
    const at = want.map((t) => out.indexOf(t));
    return at.every((i, k) => i >= 0 && (k === 0 || i === (at[k - 1] as number) + 1));
  };

  it("takes the grid rival a body column does not run through (W-780)", () => {
    const body = Array.from({ length: 45 }, (_, k) =>
      line(bodyText(0, k, 50), 51, 40 + 12.5 * k, { width: 249, size: 10.5 }),
    );
    const chart = [
      line("Chart 2.2", 315, 40, { width: 52, size: 8 }),
      line("long-term interest rates, world", 315, 60, { width: 198, size: 11 }),
      line("Chart 2.3", 315, 298, { width: 52, size: 8 }),
      line("long-term interest rates, europe", 315, 320, { width: 200, size: 11 }),
      line("Implied volatility (right-hand scale)", 342, 552, { width: 146, size: 8 }),
      line("Source: a data service.", 315, 566, { width: 78, size: 6.5 }),
    ];
    const grid = {
      gutters: [
        { mid: 287, left: 280, right: 294, fromText: 236 },
        { mid: 307, left: 300, right: 314, fromText: 256 },
      ],
      pages: [0, 1, 2],
      eligible: 3,
    };
    const layout = orderPage(page(0, [...body, ...chart]), { grid });
    expect(
      together(
        textOf(layout),
        body.map((l) => l.text),
      ),
    ).toBe(true);
  });

  it("finds the gutter of a pull quote that stands on the page's thin side (W-781)", () => {
    const body = Array.from({ length: 40 }, (_, k) =>
      line(bodyText(1, k, 46), 50, 100 + 12 * k, { width: 230 }),
    );
    const quote = [
      "»Compared with plants",
      "on land our algae",
      "have a content ten",
      "times higher in",
      "valuable substances.«",
    ].map((t, k) => line(t, 300, 205 + 20 * k, { width: 150, size: 16 }));
    const layout = orderPage(page(0, [...body, ...quote]));
    const out = textOf(layout);
    expect(
      together(
        out,
        body.map((l) => l.text),
      ),
    ).toBe(true);
    expect(
      together(
        out,
        quote.map((l) => l.text),
      ),
    ).toBe(true);
  });

  it("measures a side block's gutter by its real width, not its whole cells (W-782)", () => {
    const body = Array.from({ length: 30 }, (_, k) =>
      line(bodyText(2, k, 80), 60, 100 + 11 * k, { width: 355.1, size: 9 }),
    );
    const quote = [
      "“the trading system was",
      "never built for an economy",
      "of this size and the rules",
      "that bind its members are",
      "now tested as never before",
      "in all the years since",
    ].map((t, k) => line(t, 428.9, 199 + 11 * k, { width: 110, size: 9 }));
    const layout = orderPage(page(0, [...body, ...quote], { width: 600 }));
    const out = textOf(layout);
    expect(
      together(
        out,
        body.map((l) => l.text),
      ),
    ).toBe(true);
    expect(
      together(
        out,
        quote.map((l) => l.text),
      ),
    ).toBe(true);
  });

  it("finds no gutter beside a byline that ends above the column (W-781)", () => {
    // [text, x, right, baseline, size]: a review's first page. The byline ends above the
    // column, and the column's paragraph runs on into the page-wide text under it.
    const spec: Array<[string, number, number, number, number]> = [
      ["Journal of Arts", 62, 189, 99, 9.8],
      ["REVIEWS", 491, 534, 98.5, 8],
      ["ISSN: 1234-5678", 62, 182, 109, 7],
      ["A Title on Space, between Art", 91, 504, 150.5, 17],
      ["and Architecture. An Author (2025).", 98, 497, 168.5, 17],
      ["A Publisher. 244 pages. ISBN: 978-1-00000-000-0", 75, 520, 186.5, 17],
      ["A. Reviewer", 65, 182, 215, 8],
      ["A University", 65, 158, 224.5, 8],
      ["https://doi.example/10.0000/123", 57, 176, 247, 7],
      ...Array.from({ length: 19 }, (_, k): [string, number, number, number, number] => [
        bodyText(3, k, 60),
        k === 16 ? 277 : 263,
        k === 15 ? 431 : 539,
        269 + 11 * k,
        9.8,
      ]),
      ...Array.from({ length: 14 }, (_, k): [string, number, number, number, number] => [
        bodyText(4, k, 100),
        k === 7 ? 71 : 57,
        k === 6 ? 371 : k === 13 ? 459 : 539,
        478 + 11 * k,
        9.8,
      ]),
      ["Journal of Arts 1 (2026): 1-2", 57, 175, 809, 7],
    ];
    const lines = spec.map(([t, x, r, y, size]) => line(t, x, y, { width: r - x, size }));
    const layout = orderPage(page(0, lines, { width: 595 }));
    expect(layout.gutters).toEqual([]);
  });
});

describe("W-807 a credit set between the columns (WP-AN)", () => {
  const together = (out: string[], want: string[]) => {
    const at = want.map((t) => out.indexOf(t));
    return at.every((i, k) => i >= 0 && (k === 0 || i === (at[k - 1] as number) + 1));
  };
  // Two columns; rows 12–16 are set short round a picture across the gutter, with its credit
  // under it, between the columns' short lines.
  const page2 = (creditX: number, creditW: number) => {
    const left: Line[] = [];
    const right: Line[] = [];
    for (let k = 0; k < 30; k++) {
      const short = k >= 12 && k <= 16;
      left.push(line(`L${k} ${bodyText(0, k, 36)}`, 50, 100 + 12 * k, { width: short ? 90 : 200 }));
      right.push(
        line(`R${k} ${bodyText(1, k, 36)}`, short ? 390 : 280, 100 + 12 * k, {
          width: short ? 90 : 200,
        }),
      );
    }
    const credit = line("Photo: A. Photographer", creditX, 100 + 12 * 15 + 4, {
      width: creditW,
      size: 7,
    });
    return { left, right, credit, lines: [...left, ...right, credit] };
  };

  it("reads each column whole and the credit after them (should fire)", () => {
    const p = page2(170, 180);
    const out = textOf(orderPage(page(0, p.lines, { width: 530 })));
    expect(
      together(
        out,
        p.left.map((l) => l.text),
      ),
    ).toBe(true);
    expect(
      together(
        out,
        p.right.map((l) => l.text),
      ),
    ).toBe(true);
    expect(out).toContain(p.credit.text);
  });

  it("still lets a line across the gutter with no column text beside it part the bands (should not fire)", () => {
    const p = page2(60, 400);
    const out = textOf(orderPage(page(0, p.lines, { width: 530 })));
    expect(
      together(
        out,
        p.left.map((l) => l.text),
      ),
    ).toBe(false);
  });
});

// Opposing intrusions on separate rows keep the gutter at x 250–280.
// A lone intrusion would just narrow the measured gutter.
function withOutdent(title: string): Line[] {
  const lines = twoColumns(20);
  lines[1] = line(title, 261, 100, { width: 160, row: 0 });
  lines[20] = line("Another item", 50, 220, { width: 222, size: 14, row: 10 });
  return lines;
}

it("keeps an outdented numbered title beside the end of the other column", () => {
  const lines = withOutdent("5. CONCLUSIONS");
  const text = textOf(orderPage(page(0, lines)));
  expect(text.indexOf("5. CONCLUSIONS")).toBe(10);
});

it("does not promote a hanging bibliography entry to an outdented title", () => {
  const lines = withOutdent("7. Morgan, Ruth (July");
  const text = textOf(orderPage(page(0, lines)));
  expect(text.indexOf("7. Morgan, Ruth (July")).toBe(1);
});

it("keeps a display line ending inside a single gutter as a band boundary", () => {
  const lines = twoColumns(20);
  lines[10] = line("New section", 50, 160, { width: 211, size: 14, row: 5 });
  lines[21] = line("Another item", 259, 220, { width: 180, size: 14, row: 10 });
  const text = textOf(orderPage(page(0, lines)));
  expect(text.indexOf("New section")).toBe(10);
});

describe("W-170 a column continuing past a picture beside a framed box", () => {
  function fixture() {
    const lines: Line[] = [];
    for (let i = 0; i < 5; i++) {
      lines.push(
        line(i === 4 ? "The new approach reduces" : bodyText(0, i, 40), 50, 60 + 12 * i, {
          width: 220,
          order: i,
        }),
      );
      lines.push(line(bodyText(1, i, 40), 300, 60 + 12 * i, { width: 220, order: 35 + i }));
    }
    for (let i = 0; i < 30; i++)
      lines.push(
        line(
          i === 0 ? "the total cost of the project." : `${bodyText(2, i, 40)}.`,
          50,
          280 + 12 * i,
          { width: i === 0 ? 170 : 220, order: 5 + i },
        ),
      );
    for (let i = 0; i < 6; i++)
      lines.push(
        line("details of the side story", 300, 288 + 12 * i, { width: 190, order: 40 + i }),
      );
    const box = { x: 50, y: 130, width: 470, height: 120 };
    return page(8, lines, {
      width: 560,
      height: 720,
      paths: [{ box: { x: 290, y: 260, width: 238, height: 380 }, stroke: true, fill: false }],
      floats: [{ kind: "figure", id: "chart", pageIndex: 8, box, crop: box, text: "" }],
    });
  }
  const ordered = (p: PageLines) =>
    orderPage(p).regions.flatMap((r) => r.lines.map((l) => l.runs[0]?.order));
  it("keeps both parts of the sentence together, then the side box and the second column", () => {
    const p = fixture();
    expect(ordered(p)).toEqual([
      ...Array.from({ length: 35 }, (_, i) => i),
      40,
      41,
      42,
      43,
      44,
      45,
      35,
      36,
      37,
      38,
      39,
    ]);
  });
  it("retains the upper band with a complete sentence, conflicting source order or a table", () => {
    for (const change of [
      "sentence",
      "order",
      "table",
      "narrow",
      "caption",
      "size",
      "shortBox",
      "unfinished",
    ]) {
      const p = fixture();
      if (change === "sentence" && p.lines[8]) p.lines[8].text += ".";
      if (change === "order" && p.lines[10]?.runs[0]) p.lines[10].runs[0].order = 60;
      if (change === "table" && p.floats?.[0]) p.floats[0].kind = "table";
      if (change === "narrow" && p.floats?.[0]) p.floats[0].box.width = 270;
      if (change === "caption" && p.lines[10]) p.lines[10].caption = "chart";
      if (change === "size" && p.lines[10]) p.lines[10].size = 16;
      if (change === "shortBox" && p.paths?.[0]) p.paths[0].box.height = 180;
      if (change === "unfinished" && p.lines[39]) p.lines[39].text = "a sentence that runs on";
      expect(ordered(p)[5], change).toBe(35);
    }
  });
});
