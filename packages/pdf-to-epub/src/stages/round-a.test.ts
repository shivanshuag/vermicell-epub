// Round A (open dev set): wrong give-ups and contents links. Each test names its rule.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import { region, stats, line as synthLine } from "../../test/synthetic-lines.ts";
import { timeBudgetSpent } from "../index.ts";
import type { Block, Box, FloatRegion, Line, PageLines, PageZones } from "../types.ts";
import { columnGrid, orderPage } from "./s6-reading-order.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { equationBelow } from "./s12-joins.ts";
import { insertAt } from "./s16-floats.ts";
import { joinHealth } from "./s17-quality.ts";

const textOf = (layout: ReturnType<typeof orderPage>) =>
  layout.regions.flatMap((r) => r.lines.map((l) => l.text));

/** Two columns of `rows` lines from `top`, the gutter after `left + 200`. */
function columns(p: number, left: number, rows: number, top: number): Line[] {
  const ls: Line[] = [];
  for (let k = 0; k < rows; k++) {
    const y = top + 12 * k;
    ls.push(line(`L${k} ${bodyText(p, k, 36)}`, left, y, { width: 200, row: k }));
    ls.push(line(`R${k} ${bodyText(p + 50, k, 36)}`, left + 230, y, { width: 200, row: k }));
  }
  return ls;
}

describe("W-117 grid gutters on mirrored pages (round A)", () => {
  // Odd and even pages with mirrored margins: the gutter sits at 250–280 or at 300–330.
  const book = [0, 1, 2, 3, 4, 5].map((p) =>
    page(p, columns(p, p % 2 ? 100 : 50, 40, 80), { width: 580 }),
  );
  const grid = columnGrid(book);

  it("still reads a plain page of its own parity in two columns (should not fire)", () => {
    const t = textOf(orderPage(book[1] as PageLines, { grid }));
    expect(t.slice(0, 40).every((s) => s.startsWith("L"))).toBe(true);
  });
});

const zones = (lines: Line[]): PageZones => ({
  pageIndex: 0,
  regions: [region(lines)],
  notes: [],
  continuesNote: false,
});

describe("W-34 text wrapped around a float (round A)", () => {
  // Justified lines to 480; beside a float at x 300–480 they run to 290. Each line beside it
  // starts with a capital, so a line that had room ends its paragraph (W-741 runs on a lower-case one).
  const wrapped = () => [
    synthLine("a".repeat(80), { x: 50, y: 100, right: 480 }),
    synthLine("Beside the box one", { x: 50, y: 112, right: 290 }),
    synthLine("Beside the box two", { x: 50, y: 124, right: 290 }),
    synthLine("Beside the box three", { x: 50, y: 136, right: 290 }),
    synthLine("b".repeat(80), { x: 50, y: 148, right: 480 }),
    synthLine("c".repeat(80), { x: 50, y: 160, right: 480 }),
  ];
  const box = { x: 300, y: 104, width: 180, height: 36 };

  it("measures lines beside the float against the narrower measure (should fire)", () => {
    const ps = buildParagraphs(zones(wrapped()), stats(), [box]);
    const without = buildParagraphs(zones(wrapped()), stats(), []);
    expect(without.length).toBeGreaterThan(ps.length);
    expect(ps[0]?.lines.length).toBe(6);
  });

  it("leaves short lines with no float beside them as paragraph ends (should not fire)", () => {
    const lines = [
      synthLine("a".repeat(80), { x: 50, y: 100, right: 480 }),
      synthLine("a short last line.", { x: 50, y: 112 }),
      synthLine("b".repeat(80), { x: 50, y: 124, right: 480 }),
      synthLine("another short end.", { x: 50, y: 136 }),
      synthLine("c".repeat(80), { x: 50, y: 148, right: 480 }),
    ];
    const ps = buildParagraphs(zones(lines), stats(), []);
    expect(ps.length).toBeGreaterThanOrEqual(2);
  });
});

const para = (text: string): Block =>
  ({ kind: "paragraph", id: text.slice(0, 8), content: [{ kind: "text", text }] }) as Block;

describe("W-84 joins split inside a web address (round A)", () => {
  it("does not count a reference split inside a URL as a broken paragraph (should not fire)", () => {
    const h = joinHealth([
      para("Archived from the original (https://web.archive.org/web/2023/http"),
      para("s://www.example.com/story) on 9 May 2023."),
    ]);
    expect(h.broken).toBe(0);
  });

  it("still counts a split in the middle of prose (should fire)", () => {
    const h = joinHealth([
      para("The rain fell in torrents, except at"),
      para("occasional intervals."),
    ]);
    expect(h.broken).toBe(1);
  });
});

describe("W-94 time budget (round A)", () => {
  it("does not give up on a slow wall clock when little CPU was spent (should not fire)", () => {
    expect(timeBudgetSpent(9000, 2000, 0, 5000)).toBe(false);
  });

  it("gives up on CPU spent, and past the wall-clock hard cap (should fire)", () => {
    expect(timeBudgetSpent(6000, 5500, 0, 5000)).toBe(true);
    expect(timeBudgetSpent(21000, 100, 0, 5000)).toBe(true);
    expect(timeBudgetSpent(6000, undefined, undefined, 5000)).toBe(true);
  });
});

describe("W-36 (a) a region set wider than the book's line pitch (round A)", () => {
  // A web print: the book's pitch is 12, this region's lines step 16 inside its sentences.
  const at = (step: number) =>
    ["one line of the text", "and the next line of", "it, then one more line", "and the last."].map(
      (t, k) => synthLine(`${t} ${"x".repeat(50)}`, { x: 50, y: 100 + step * k, right: 350 }),
    );

  it("reads 16 pt steps inside sentences as lines, not paragraph gaps (should fire)", () => {
    const ps = buildParagraphs(zones(at(16)), stats({ paraPitch: 15 }));
    expect(ps.length).toBe(1);
  });

  it("keeps a real paragraph gap at the book's own pitch (should not fire)", () => {
    const lines = at(12);
    const gap = synthLine(`Then a new paragraph ${"y".repeat(50)}`, { x: 50, y: 160, right: 350 });
    const ps = buildParagraphs(zones([...lines, gap]), stats({ paraPitch: 15 }));
    expect(ps.length).toBe(2);
  });
});

describe("W-80 an equation under a short line left of it (round A)", () => {
  const at = (x: number, y: number, width: number, text: string): Block =>
    ({
      kind: "paragraph",
      id: text.slice(0, 8),
      pageIndex: 0,
      box: { x, y, width, height: 10 },
      content: [{ kind: "text", text }],
    }) as Block;
  // Two columns: the left one's prose, an introducing line, then "and" at the margin; the
  // right column's prose. A centred equation sits between "terms are" and "and".
  const blocks = [
    at(54, 590, 245, "where the finite-cutoff terms are"),
    at(54, 667, 16, "and"),
    at(317, 62, 245, "This form incurs the truncation error"),
  ];
  const eq = (x: number): FloatRegion =>
    ({
      id: "eq",
      pageIndex: 0,
      kind: "equation",
      box: { x, y: 616, width: 150, height: 30 },
      text: "",
    }) as FloatRegion;

  it("places it before the short line in its column (should fire)", () => {
    expect(insertAt(blocks, eq(104))).toBe(1);
  });

  it("does not take a line of the other column as its own (should not fire)", () => {
    // In the right column, under its only block: after that block, not before "and".
    expect(insertAt(blocks, eq(360))).toBe(3);
  });

  // A two-column paper: an equation at the foot of the left column, under "and".
  const foot = (x: number): FloatRegion =>
    ({ ...eq(x), box: { x, y: 686, width: 150, height: 30 } }) as FloatRegion;

  it("puts an equation at a column's foot before the next column (should fire)", () => {
    expect(insertAt(blocks, foot(93))).toBe(2);
  });

  it("puts one at the foot of the last column at the page's end (should not fire)", () => {
    expect(insertAt(blocks, foot(340))).toBe(3);
  });

  it("keeps a display between two lines of one sentence (changed in WP-Q, should fire)", () => {
    // A maths paper: "Let ν be … such that [28] Then for all α > 0, [29]": the line
    // after the display ends left of it and is wider than its gap to it.
    const page = [
      at(107, 106, 232, "Let ν be a Borel probability measure on Rd such that"),
      at(90, 154, 84, "Then for all α > 0,"),
      at(90, 211, 401, "is a well-defined Borel probability measure, and for every"),
    ];
    const d28 = { ...eq(216), box: { x: 216, y: 128, width: 180, height: 14 } } as FloatRegion;
    expect(insertAt(page, d28)).toBe(1);
    // Prose beside a figure (overlapping it in height) is still not in its column.
    const beside = [at(54, 100, 200, "text beside"), at(54, 300, 245, "after")];
    const fig = { ...eq(300), box: { x: 300, y: 90, width: 200, height: 100 } } as FloatRegion;
    expect(insertAt(beside, fig)).toBe(1);
  });

  // S12: "and" at the left column's foot is not joined to the right column's top.
  const ln = (x: number, y: number, width: number): Line =>
    ({ pageIndex: 0, box: { x, y, width, height: 10 } }) as Line;
  const seg = (equations: Box[]) => ({
    blocks: [{ kind: "paragraph", lines: [ln(54, 590, 245), ln(54, 667, 16)] } as Block],
    equations,
  });

  it("an equation under the column's last line stops the join (should fire)", () => {
    expect(equationBelow(ln(54, 667, 16), seg([{ x: 93, y: 686, width: 150, height: 30 }]))).toBe(
      true,
    );
  });

  it("an equation above it, or in the other column, does not (should not fire)", () => {
    expect(equationBelow(ln(54, 667, 16), seg([{ x: 93, y: 616, width: 150, height: 30 }]))).toBe(
      false,
    );
    expect(equationBelow(ln(54, 667, 16), seg([{ x: 340, y: 686, width: 150, height: 30 }]))).toBe(
      false,
    );
  });
});
