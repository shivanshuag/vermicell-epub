// WP-H2 round: two tables' rules over two columns of text (W-114), dotted style suffixes in
// font names (W-59), numbered run-in heads (W-138), mirrored column grids (W-117), and outline
// entries placed by their destination's x (W-54).

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import { candidate, para, stats, line as streamLine } from "../../test/stream.ts";
import type { Block, HeadingBlock, Line, OutlineEntry, PathBox } from "../types.ts";
import { fontStyle } from "./fonts.ts";
import { columnGrid, orderPage } from "./s6-reading-order.ts";
import { settleHeadings } from "./s14-headings.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const rule = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0.5 },
  stroke: true,
  fill: false,
});

/** Two columns of body lines (left x 50–250, right x 270–470) from baseline y, 12pt apart. */
function columns(from: number, rows: number, y: number, left = 50, gap = 20): Line[] {
  const out: Line[] = [];
  for (let k = 0; k < rows; k++) {
    out.push(line(bodyText(0, from + k, 40).padEnd(40, "x"), left, y + 12 * k, { width: 200 }));
    out.push(
      line(bodyText(1, from + k, 40).padEnd(40, "x"), left + 200 + gap, y + 12 * k, {
        width: 200,
      }),
    );
  }
  return out;
}

function table(top: number, rows: number): Line[] {
  return Array.from({ length: rows }, (_, r) => [
    line(`Row ${r}`, 60, top + 12 * r),
    line(`${r}.25`, 200, top + 12 * r),
    line(`${r}.50`, 300, top + 12 * r),
    line(`${r}.75`, 400, top + 12 * r),
  ]).flat();
}

describe("W-114 two tables over two columns (WP-H2)", () => {
  it("splits the rule stack at two columns of prose, so the text between stays text (should fire)", () => {
    const cap1 = line("Table 1. The first results.", 50, 50);
    const cap2 = line("Table 2. The second results.", 50, 420);
    const body = columns(0, 20, 140);
    const p = page(0, [cap1, ...table(72, 4), ...body, cap2, ...table(442, 4)], {
      width: 520,
      paths: [
        rule(50, 60, 420),
        rule(50, 70, 420),
        rule(50, 120, 420),
        rule(50, 430, 420),
        rule(50, 440, 420),
        rule(50, 490, 420),
      ],
    });
    const floats = detectPageFloats(p, floatMetrics([p]));
    const tables = floats.filter((f) => f.kind === "table");
    expect(tables).toHaveLength(2);
    for (const t of tables) expect(t.box.height).toBeLessThan(100);
    const kept = p.lines.filter((l) => body.some((b) => b.text === l.text) && !l.furniture);
    expect(kept).toHaveLength(body.length);
  });

  it("keeps one table whose rules have only cells between them (should not fire)", () => {
    const cap = line("Table 1. The results.", 50, 50);
    const p = page(0, [cap, ...table(72, 8), ...columns(0, 10, 200)], {
      width: 520,
      paths: [rule(50, 60, 420), rule(50, 70, 420), rule(50, 120, 420), rule(50, 170, 420)],
    });
    const tables = detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "table");
    expect(tables).toHaveLength(1);
    expect(tables[0]?.box.height).toBeGreaterThan(90);
  });
});

describe("W-114 ruled rows of wrapped labels (WP-O)", () => {
  it("keeps a table whose rows hold a two-line label beside a figure whole (should not split)", () => {
    const cap = line("Table 1. The measures.", 50, 40);
    const lines: Line[] = [cap];
    const paths: PathBox[] = [rule(50, 50, 420)];
    for (let r = 0; r < 8; r++) {
      const y = 64 + 36 * r;
      lines.push(line(`M${r} ${bodyText(2, r, 52)}`.padEnd(54, "x"), 55, y, { width: 300 }));
      lines.push(line(bodyText(3, r, 44).padEnd(44, "x"), 55, y + 12, { width: 260 }));
      lines.push(line(`${90 + r}.5`, 400, y, { width: 25 }));
      paths.push(rule(50, y + 20, 420));
    }
    const p = page(0, lines, { width: 520, paths });
    const tables = detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "table");
    expect(tables).toHaveLength(1);
    expect(tables[0]?.box.height).toBeGreaterThan(250);
  });
});

describe("W-59 dotted style suffixes (WP-H2)", () => {
  it("reads '.B', '.I' and '.BI' after a dot as bold and italic (should fire)", () => {
    expect(fontStyle({ id: "f", name: "NPLJGB+AdvOTf32ed098.B" })).toMatchObject({
      bold: true,
      italic: false,
    });
    expect(fontStyle({ id: "f", name: "AdvOT5e4d79fc.I" })).toMatchObject({ italic: true });
    expect(fontStyle({ id: "f", name: "AdvOT5e4d79fc.BI" })).toMatchObject({
      bold: true,
      italic: true,
    });
  });

  it("leaves a roman with no suffix, or a dotted word, alone (should not fire)", () => {
    expect(fontStyle({ id: "f", name: "NPLJCM+AdvOT144a03c1" })).toMatchObject({
      bold: false,
      italic: false,
    });
    expect(fontStyle({ id: "f", name: "Font.Book" })).toMatchObject({ bold: false });
  });
});

const longText = (head: string) =>
  `${head} Thirty-five rats were kept in cages and fed the usual diet for two weeks before the study began in earnest.`;
const runIn = (head: string, words: string, pageIndex: number, y: number, italic = true): Block => {
  const b = para([
    streamLine(longText(`${head} ${words}`), 50, y, { page: pageIndex, width: 300 }),
  ]);
  b.content = [
    { kind: "text", text: `${head} ` },
    { kind: "text", text: words, ...(italic ? { style: { italic: true } } : {}) },
    { kind: "text", text: longText("").trimEnd() },
  ];
  return b;
};
const section = (text: string, pageIndex: number) =>
  candidate([streamLine(text, 50, 100, { page: pageIndex, size: 12, bold: true })], {
    align: undefined,
  });
const run = (blocks: Block[]) =>
  settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() });
const heads = (blocks: Block[]) =>
  blocks.filter((b): b is HeadingBlock => b.kind === "heading").map((h) => [h.level, h.navLabel]);

describe("W-138 numbered run-in heads (WP-H2)", () => {
  it("cuts '2.1. Study Protocol.' off its paragraph under '2. Methods' (should fire)", () => {
    const blocks: Block[] = [
      section("1. Introduction", 0),
      // A numbered paragraph in roman type is a list item, not a head.
      runIn("1.1", "Not a run-in.", 0, 200, false),
      section("2. Methods", 1),
      runIn("2.1.", "Study Protocol.", 1, 200),
      runIn("2.2.", "Rat Injury.", 1, 300),
      section("3. Results", 2),
    ];
    const out = run(blocks);
    expect(heads(out.blocks)).toEqual([
      [1, "1. Introduction"],
      [1, "2. Methods"],
      [2, "2.1. Study Protocol"],
      [2, "2.2. Rat Injury"],
      [1, "3. Results"],
    ]);
    const i = out.blocks.findIndex((b) => b.kind === "heading" && b.navLabel.startsWith("2.1"));
    const rest = out.blocks[i + 1];
    expect(rest?.kind).toBe("paragraph");
  });

  it("leaves numbered paragraphs with no parent heading, or one alone, as text (should not fire)", () => {
    const none = run([
      section("Introduction", 0),
      section("Methods", 1),
      runIn("2.1.", "Study Protocol.", 1, 200),
      runIn("2.2.", "Rat Injury.", 1, 300),
    ]);
    expect(heads(none.blocks).map((h) => h[1])).toEqual(["Introduction", "Methods"]);
    const one = run([
      section("1. Introduction", 0),
      section("2. Methods", 1),
      runIn("2.1.", "Study Protocol.", 1, 200),
    ]);
    expect(heads(one.blocks)).toHaveLength(2);
  });
});

describe("W-117 mirrored column grids (WP-H2)", () => {
  // Odd pages: text from x 50, gutter 250–262; even pages: text from x 62, gutter 262–274.
  const odd = (i: number) => page(i, columns(i * 30, 25, 80, 50, 12), { width: 520 });
  const even = (i: number) => page(i, columns(i * 30, 25, 80, 62, 12), { width: 520 });

  it("finds a narrow gutter at the grid's distance from the text edge (should fire)", () => {
    const pages = [odd(0), odd(2), odd(4), odd(6), even(1)];
    const grid = columnGrid(pages);
    expect(grid.gutters).toHaveLength(1);
    const layout = orderPage(pages[4] as (typeof pages)[number], { grid });
    expect(layout.columns).toBe(2);
    expect(layout.gutters[0]).toBeGreaterThan(262);
  });

  it("keeps a page whose text has no gap there a single column (should not fire)", () => {
    const pages = [odd(0), odd(2), odd(4), odd(6)];
    const grid = columnGrid(pages);
    const wide = page(
      9,
      Array.from({ length: 25 }, (_, k) =>
        line(bodyText(3, k, 84).padEnd(84, "x"), 62, 80 + 12 * k, { width: 420 }),
      ),
      { width: 520 },
    );
    expect(orderPage(wide, { grid }).columns).toBe(1);
  });
});

describe("W-54 outline entries placed by x (WP-H2)", () => {
  it("anchors an unprinted entry in the right column, not on the left column's paragraph", () => {
    const left = para([
      streamLine("A long left column paragraph that runs down the page.", 50, 100, {
        page: 1,
        width: 200,
      }),
      streamLine("and keeps on going well past the middle of the page.", 50, 400, {
        page: 1,
        width: 200,
      }),
    ]);
    // The paragraph's box spans all its lines, beside the right column's block.
    left.box = { x: 50, y: 90, width: 200, height: 320 };
    const right = para([
      streamLine("We thank the funders for their support of this work.", 300, 250, {
        page: 1,
        width: 200,
      }),
    ]);
    const entry: OutlineEntry = {
      title: "Acknowledgments",
      target: { pageIndex: 1, y: 240, x: 300 },
      children: [],
    };
    const out = settleHeadings({
      blocks: [para([streamLine("Body.", 50, 100, { page: 0 })]), left, right],
      outline: [entry],
      outlineUsable: true,
      stats: stats(),
    });
    expect(JSON.stringify(out.nav)).toContain(`"${right.id}"`);
  });

  it("keeps a centred head first on a one-column page (should not fire)", () => {
    const title = para([streamLine("PART ONE", 250, 100, { page: 1, width: 80 })]);
    const body = para([
      streamLine("The first chapter's text begins here and runs on.", 50, 160, {
        page: 1,
        width: 400,
      }),
    ]);
    const entry: OutlineEntry = {
      title: "Main Matter",
      target: { pageIndex: 1, y: 80, x: 50 },
      children: [],
    };
    const out = settleHeadings({
      blocks: [para([streamLine("Body.", 50, 100, { page: 0 })]), title, body],
      outline: [entry],
      outlineUsable: true,
      stats: stats(),
    });
    expect(JSON.stringify(out.nav)).toContain(`"${title.id}"`);
  });
});

describe("W-56 keys that nest nothing take no level of their own (WP-H2)", () => {
  const sized = (size: number) => (text: string, page: number) =>
    candidate([streamLine(text, 50, 100, { page, size, bold: true })], { align: undefined });
  const big = sized(16);
  const mid = sized(14);
  const sub = sized(12);
  const small = sized(11);

  it("keeps sections and subsections when back matter is set larger (should fire)", () => {
    const blocks: Block[] = [
      mid("Introduction", 1),
      sub("Background", 2),
      sub("Aims", 3),
      mid("Methods", 4),
      sub("Patients", 5),
      small("Sequencing runs", 6),
      small("Read mapping", 7),
      mid("Results", 8),
      big("Acknowledgments", 10),
      big("References", 11),
    ];
    expect(heads(run(blocks).blocks)).toEqual([
      [1, "Introduction"],
      [2, "Background"],
      [2, "Aims"],
      [1, "Methods"],
      [2, "Patients"],
      [3, "Sequencing runs"],
      [3, "Read mapping"],
      [1, "Results"],
      [1, "Acknowledgments"],
      [1, "References"],
    ]);
  });

  it("keeps the top key's level when it nests the others (should not fire)", () => {
    const out = run([big("Part One", 1), mid("Alpha", 2), mid("Beta", 3), big("Part Two", 4)]);
    expect(heads(out.blocks)).toEqual([
      [1, "Part One"],
      [2, "Alpha"],
      [2, "Beta"],
      [1, "Part Two"],
    ]);
  });
});

describe("W-2451 a style past the last level beside one that has nothing under it", () => {
  const set = (extra: object, align?: "center") => (text: string, page: number) =>
    candidate([streamLine(text, 50, 100, { page, size: 11, ...extra })], { align });
  const top = set({ size: 16, bold: true });
  const bold = set({ size: 14, bold: true });
  const minor = set({ size: 12, bold: true });
  const centred = set({ size: 11 }, "center");

  const text = (page: number) =>
    para([
      streamLine("The people who answered had been asked before, some of them", 50, 130, { page }),
      streamLine("more than once, and most said much the same as they had then.", 50, 142, {
        page,
      }),
    ]);
  const book = (under: (page: number) => Block[], names: [string, string]): Block[] => [
    top("Findings", 1),
    bold("The survey", 2),
    minor("Who answered", 3),
    bold("The answers", 4),
    centred(names[0], 5),
    ...under(5),
    centred(names[1], 6),
    ...under(6),
    top("Appendix", 7),
    minor("The questions", 8),
  ];

  it("shares the last level with a style that has no heading under it (should fire)", () => {
    const names: [string, string] = ["Older rules do not bend", "Learning comes first"];
    const got = heads(run(book((p) => [text(p)], names)).blocks);
    expect(got).toContainEqual([3, "Who answered"]);
    for (const n of names) expect(got).toContainEqual([3, n]);
  });

  it("leaves names over no text, and formulas, as paragraphs (should not fire)", () => {
    const people = book(() => [], ["Older Adams", "Learner Brown"]);
    expect(heads(run(people).blocks)).toHaveLength(6);
    const maths = book((p) => [text(p)], ["x = 1, 2, …, N", "f(x) = cgi−p"]);
    expect(heads(run(maths).blocks)).toHaveLength(6);
    // One name in the same type as lines that do stand over text.
    const named = [
      ...book((p) => [text(p)], ["The answers in full", "The people in full"]),
      top("Conclusion", 8),
      ...[3, 4, 5].flatMap((k) => [centred(`Older rules, part ${k}`, 8), text(8)]),
      centred("Older Adams", 9),
      top("Data", 10),
    ];
    expect(heads(run(named).blocks).map(([, t]) => t)).not.toContain("Older Adams");
  });

  it("leaves a style under the last level's headings as text (should not fire)", () => {
    const blocks: Block[] = [
      top("Findings", 1),
      bold("The survey", 2),
      minor("Who answered", 3),
      centred("Older rules do not bend", 4),
      text(4),
      centred("Learning comes first", 5),
      text(5),
      minor("Who did not", 6),
    ];
    expect(heads(run(blocks).blocks)).toHaveLength(4);
  });
});

describe("W-23 a narrow side column at its own pitch (WP-H2)", () => {
  // Main text x 160–540 (10pt, 12.5pt pitch); a 10pt gap; a side column x 40–150.
  const main = Array.from({ length: 24 }, (_, k) =>
    line(bodyText(0, k, 76).padEnd(76, "x"), 160, 100 + 12.5 * k, { width: 380 }),
  );

  it("reads small type at its own line pitch as a column of its own (should fire)", () => {
    const side = Array.from({ length: 12 }, (_, k) =>
      line(bodyText(1, k, 22).padEnd(22, "x"), 40, 106 + 10 * k, { width: 110, size: 8 }),
    );
    const layout = orderPage(page(0, [...main, ...side], { width: 580 }));
    expect(layout.columns).toBe(2);
    const region = layout.regions.find((r) => r.lines.some((l) => l.box.x === 40));
    expect(region?.lines.every((l) => l.box.x === 40)).toBe(true);
  });

  it("keeps labels on the main text's baselines in the same rows (should not fire)", () => {
    const labels = Array.from({ length: 12 }, (_, k) =>
      line(`Label ${k} here`.padEnd(22, "x"), 40, 100 + 12.5 * k, { width: 110 }),
    );
    const layout = orderPage(page(0, [...main, ...labels], { width: 580 }));
    expect(layout.columns).toBe(1);
  });
});

describe("W-2346 list marks beside their items", () => {
  const grid = columnGrid([0, 1, 2, 3].map((p) => page(p, columns(p, 30, 60))));
  const rows = (mark: string) => {
    const lines: Line[] = [];
    for (let k = 0; k < 24; k++) {
      const y = 60 + 12 * k;
      if (k % 2 === 0) lines.push(line(bodyText(0, k, 30).padEnd(30, "x"), 50, y, { width: 185 }));
      if (mark) lines.push(line(mark, 246, y, { width: 4 }));
      lines.push(line(bodyText(1, k, 40).padEnd(40, "y"), 270, y, { width: 200 }));
    }
    return orderPage(page(4, lines), { grid });
  };

  it("are not parted from them by a gutter of the book's grid: it stands before the marks", () => {
    const { regions, gutters } = rows("•");
    const order = regions.flatMap((r) => r.lines.map((l) => l.text)).join("\n");
    expect(order).not.toMatch(/•\n•/);
    expect(gutters).toHaveLength(1);
    expect(gutters[0]).toBeGreaterThan(235);
    expect(gutters[0]).toBeLessThan(246);
  });

  it("leaves the grid's gutter between two columns of text", () => {
    expect(rows("").columns).toBe(2);
  });

  it("leaves the gutter where the hyphens that end the lines before it are runs of their own", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 24; k++) {
      const y = 60 + 12 * k;
      lines.push(line(bodyText(0, k, 40).padEnd(40, "x"), 50, y, { width: 196 }));
      if (k > 1) continue;
      lines.push(line("-", 246, y, { width: 4 }));
      lines.push(line(`right ${k}`, 270, y, { width: 200 }));
    }
    const { regions } = orderPage(page(4, lines), { grid });
    const order = regions.flatMap((r) => r.lines.map((l) => l.text));
    expect(order.slice(-2)).toEqual(["right 0", "right 1"]);
  });
});
