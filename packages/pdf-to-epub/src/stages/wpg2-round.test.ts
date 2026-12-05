import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

/** A column of `n` wrapped lines of prose, `w` characters each, from baseline y, 12pt apart. */
const cell = (pageIndex: number, k: number, x: number, y: number, n: number, w = 30): Line[] =>
  Array.from({ length: n }, (_, i) =>
    line(bodyText(pageIndex, k + i, w).padEnd(w, "x"), x, y + 12 * i),
  );

describe("W-240 tables of wrapped cells (new in WP-G2)", () => {
  it("takes a ruleless table whose cells wrap to different depths as one table", () => {
    // Four columns; each table row starts all its cells on one baseline after a blank, and the
    // cells end at different depths (a narrow label column, wider text columns).
    const rows: Line[] = [];
    let y = 60;
    let k = 0;
    for (const depths of [
      [2, 5, 9, 11],
      [6, 5, 9, 6],
      [5, 6, 4, 7],
      [3, 8, 5, 2],
    ]) {
      const [a, b, c, d] = depths as [number, number, number, number];
      rows.push(...cell(0, k, 40, y, a, 16), ...cell(0, k + 20, 175, y, b));
      rows.push(...cell(0, k + 40, 390, y, c), ...cell(0, k + 60, 600, y, d));
      k += 3;
      y += 12 * Math.max(a, b, c, d) + 8;
    }
    const p = page(0, rows);
    const floats = detectPageFloats(p, floatMetrics([p]));
    const tables = floats.filter((f) => f.kind === "table");
    expect(tables).toHaveLength(1);
    const id = tables[0]?.id;
    expect(p.lines.every((l) => l.float === id)).toBe(true);
  });

  it("leaves three columns of running text alone, paragraph breaks and all", () => {
    // Three columns on one baseline grid; each has a paragraph break (a blank line) at its own
    // place, so three columns start on one row only at the top.
    const cols: Line[] = [];
    for (const [c, x, gap] of [
      [0, 40, 7],
      [1, 290, 13],
      [2, 540, 19],
    ] as const) {
      for (let i = 0; i < 40; i++) {
        if (i === gap) continue;
        cols.push(line(bodyText(0, c * 50 + i, 40).padEnd(40, "x"), x, 60 + 12 * i));
      }
    }
    const p = page(0, cols);
    const floats = detectPageFloats(p, floatMetrics([p]));
    expect(floats.filter((f) => f.kind === "table")).toHaveLength(0);
    expect(p.lines.every((l) => !l.float)).toBe(true);
  });
});
