// WP-DO round, second part: display maths left as loose text. A fraction's terms keep their own
// scripts and sit on a letter's line, not a big bracket's (changed W-1303), and display rows
// stacked in a column's middle make no column of their own (W-1306).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { floatMetrics, frames } from "./s16-floats.ts";

describe("W-1303 (changed) a fraction's terms with their own scripts", () => {
  const bar = { box: { x: 82, y: 105.8, width: 7, height: 0.4 }, stroke: true, fill: false };

  it("takes a term's subscript hanging under the denominator into the fraction (should fire)", () => {
    const p = itemsPage([
      item("We then have the bound", 50, 96),
      item("so x =", 50, 108, { width: 28 }),
      item("1", 85, 104, { size: 7, width: 3.5 }),
      item("w", 82, 113, { size: 7, width: 5 }),
      item("i", 87, 115.5, { size: 5, width: 2 }),
      item("and then more words.", 91, 108),
    ]);
    p.paths = [bar];
    const got = buildLines(cleanRuns(p), 0).map((l) => l.text);
    // The term's own subscript is written as one (W-1346).
    expect(got).toEqual(["We then have the bound", "so x = 1/wᵢ and then more words."]);
  });

  it("sits on the line of the letter beside it, not a big bracket's high baseline", () => {
    const p = itemsPage([
      item("We then have the bound", 50, 96),
      item("so x =", 50, 108, { width: 28 }),
      // A tall bracket whose glyph baseline lies high, across the bar.
      item("(", 79.5, 101, { size: 10, width: 2, height: 16, y: 97 }),
      item("1", 85, 104, { size: 7, width: 3.5 }),
      item("P", 84, 113, { size: 7, width: 5 }),
      item("W and then more words.", 93, 108),
    ]);
    p.paths = [bar];
    const lines = buildLines(cleanRuns(p), 0);
    expect(lines.at(-1)?.text).toContain("1/P W and then more words.");
    const frac = lines.flatMap((l) => l.runs).find((r) => r.text === "1/P");
    expect(frac?.baseline).toBe(108);
  });
});

describe("W-1306 display rows stacked in a column's middle are no column", () => {
  // A single column of prose 60–480, with short paragraph ends at its left and display rows of
  // body size, as wide as 12 em, centred, each on a row of its own.
  const build = () => {
    const lines: Line[] = [];
    let y = 100;
    const add = (text: string, x: number, step: number) => {
      y += step;
      lines.push(line(text, x, y));
    };
    for (let p = 0; p < 4; p++) {
      for (let k = 0; k < 6; k++) add(bodyText(p, k, 84), 60, 12);
      add("ends a short line here at last", 60, 12);
      add("|E[A(z)] − B(z)| ≤ c/P for all z in H", 240, 20);
      y += 8;
    }
    return lines;
  };

  it("measures the display rows against the full column (should fire)", () => {
    const lines = build();
    const fs = frames(lines, floatMetrics([page(0, lines)]));
    expect(fs.some((f) => f.x >= 230 && f.x <= 250)).toBe(false);
  });

  it("keeps two columns whose lines stand side by side (should not fire)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 30; k++) lines.push(line(bodyText(0, k, 84), 60, 100 + 12 * k));
    for (let k = 0; k < 8; k++) {
      lines.push(line(bodyText(1, k, 40), 60, 500 + 12 * k));
      lines.push(line(bodyText(2, k, 40), 300, 500 + 12 * k));
    }
    const fs = frames(lines, floatMetrics([page(0, lines)]));
    expect(fs.some((f) => f.x >= 290 && f.x <= 310)).toBe(true);
    expect(fs.some((f) => f.x <= 70 && f.width < 250)).toBe(true);
  });
});
