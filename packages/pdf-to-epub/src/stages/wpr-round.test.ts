// WP-R round: a folio line on a page of its own (W-18), the next column's text on a table's
// rows (W-139), captions side by side (W-114), flush gutters in CJK text and body-size tables
// (W-23).

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { orderPage } from "./s6-reading-order.ts";
import { columnTextBeside, detectPageFloats, floatMetrics, frames } from "./s16-floats.ts";

describe("W-18 a folio line on a page with nothing to repeat against (WP-R)", () => {
  const body = (n: number) =>
    Array.from({ length: n }, (_, k) => line(bodyText(0, k, 64), 50, 80 + 12 * k));

  it("takes a small title and a bare number on the bottom row as furniture (should fire)", () => {
    const title = line("Tech Notes, November 2013", 50, 560, { size: 8 });
    const folio = line("15", 360, 560, { size: 8, row: Math.round(560) });
    const r = detectFurniture([page(0, [...body(30), title, folio])]);
    const kinds = r.pages[0]?.lines.filter((l) => l.baseline === 560).map((l) => l.furniture);
    expect(kinds).toEqual(["running-head", "page-number"]);
  });

  it("keeps a bottom row in the body's size, and a row of more words (should not fire)", () => {
    const same = [line("Tech Notes, November 2013", 50, 560), line("15", 360, 560)];
    const r = detectFurniture([page(0, [...body(30), ...same])]);
    expect(r.pages[0]?.lines.find((l) => l.text.startsWith("Tech"))?.furniture).toBeUndefined();
    const long = line(
      "The last sentence of the page has far more words than a title does",
      50,
      560,
      {
        size: 8,
      },
    );
    const r2 = detectFurniture([page(0, [...body(30), long, line("15", 380, 560, { size: 8 })])]);
    expect(r2.pages[0]?.lines.find((l) => l === long || l.text === long.text)?.furniture).toBe(
      undefined,
    );
  });
});

describe("W-139 the next column's text on a table's rows (changed in WP-R)", () => {
  it("finds a heading and a paragraph end on a small-print table's rows (should fire)", () => {
    const lines: Line[] = [];
    // Left column: body prose at 10 pt, 12 pt apart; its last line and a heading share rows
    // with a 7.8 pt table set in the right column.
    for (let k = 0; k < 8; k++) lines.push(line(bodyText(0, k, 44), 40, 100 + 12 * k));
    const end = line("the end of the paragraph.", 40, 196);
    const head = line("METHODS", 40, 214, { size: 11 });
    lines.push(end, head);
    for (let k = 0; k < 10; k++) lines.push(line(bodyText(0, 20 + k, 44), 40, 232 + 12 * k));
    const cells: Line[] = [];
    for (const y of [196, 214])
      for (const [i, x] of [300, 400, 460, 520].entries())
        cells.push(line(i ? `${i}.${i}%` : "Row", x, y, { size: 7.8 }));
    lines.push(...cells);
    for (let k = 0; k < 20; k++) lines.push(line(bodyText(1, k, 44), 300, 300 + 12 * k));
    const m = floatMetrics([page(0, lines)]);
    const got = columnTextBeside(lines, frames(lines, m), m).lines;
    expect(got.has(end)).toBe(true);
    expect(got.has(head)).toBe(true);
    for (const c of cells) expect(got.has(c)).toBe(false);
  });

  it("leaves a table set across both columns in one size alone (should not fire)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 8; k++) lines.push(line(bodyText(0, k, 44), 40, 100 + 12 * k));
    for (let k = 0; k < 20; k++) lines.push(line(bodyText(1, k, 44), 300, 100 + 12 * k));
    const cells: Line[] = [];
    for (const y of [400, 412, 424])
      for (const [i, x] of [40, 200, 300, 460].entries())
        cells.push(line(i ? `${i}.${i}%` : "Row label", x, y));
    lines.push(...cells);
    const m = floatMetrics([page(0, lines)]);
    expect(columnTextBeside(lines, frames(lines, m), m).lines.size).toBe(0);
  });
});

describe("W-114 captions set side by side (changed in WP-R)", () => {
  it("never takes the next column's caption into this one's", () => {
    const capL = line("Table 3. Groups compared.", 40, 60);
    const capR = line("Table 4. Survival by trial.", 40 + 150 + 12, 60);
    const lines = [capL, capR];
    for (let k = 0; k < 5; k++)
      for (const x of [40, 100, 160])
        lines.push(line(`${k}${x}`, x, 80 + 12 * k, { size: 10, row: 80 + 12 * k }));
    for (let k = 0; k < 20; k++) lines.push(line(bodyText(0, k, 60), 40, 200 + 12 * k));
    const p = page(0, lines, { width: 600, height: 800 });
    const floats = detectPageFloats(p, floatMetrics([p]));
    const t = floats.find((f) => f.kind === "table");
    expect(t).toBeDefined();
    expect((t?.box.x ?? 0) + (t?.box.width ?? 0)).toBeLessThan(capR.box.x);
  });
});

describe("W-23 flush gutters: measures of text only (changed in WP-R)", () => {
  it("reads CJK lines with a clause break at the same x as one column (should not fire)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 20; k++) {
      const y = 100 + 15 * k;
      // Two clauses: twelve 12 pt cells, a full-width comma, then a gap and twelve more.
      const a = run("天生我材必有用天生我材必有，", 80, y, { size: 12, width: 168 });
      const b = run("千金散尽还复来千金散尽还复来。", 80 + 168 + 14, y, { size: 12, width: 180 });
      lines.push(line("", 80, y, { runs: [a, b] }));
    }
    const layout = orderPage(page(0, lines, { width: 600, height: 800 }));
    expect(layout.columns).toBe(1);
  });

  it("reads a body-size table of right-aligned numbers row by row (should not fire)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 12; k++) {
      const y = 100 + 14 * k;
      lines.push(line(`Label of row ${k}`, 80, y, { size: 12, width: 175 }));
      for (const x of [270, 320, 370, 420])
        lines.push(line("$100.0", x, y, { size: 12, width: 33, row: y }));
    }
    const layout = orderPage(page(0, lines, { width: 600, height: 800 }));
    expect(layout.columns).toBe(1);
  });
});
