// WP-AY round: a legend W-981 took into a chart still shows where the book's columns run.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { columnGrid } from "./s6-reading-order.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const rect = (x: number, y: number, width: number, height: number): PathBox => ({
  box: { x, y, width, height },
  fill: true,
  stroke: false,
});

describe("W-1000 a legend taken into a chart is marked as one", () => {
  it("marks the entries W-981 brought in, not the one the label reach took (should fire)", () => {
    // Bars over y 290–360; a legend under them: 6 pt keys at x 100, 28 pt apart, words beside.
    const bars = Array.from({ length: 6 }, (_, k) =>
      rect(100 + 25 * k, 290 + 5 * k, 20, 70 - 5 * k),
    );
    const ys = [372, 400, 428];
    const entries = ys.map((y, k) =>
      line(`Series ${["alpha", "bravo", "charlie"][k]} of the survey`, 110, y + 6, {
        size: 8,
        width: 100,
      }),
    );
    const body = Array.from({ length: 20 }, (_, k) =>
      line(bodyText(0, k, 60).padEnd(60, "x"), 50, 520 + 13 * k, { size: 10.5, width: 330 }),
    );
    const p = page(0, [...entries, ...body], {
      height: 842,
      paths: [...bars, ...ys.map((y) => rect(100, y, 6, 6))],
    });
    detectPageFloats(p, floatMetrics([p]));
    expect(p.lines.filter((l) => l.legend).map((l) => l.text)).toEqual([
      "Series bravo of the survey",
      "Series charlie of the survey",
    ]);
    expect(p.lines.filter((l) => l.legend).every((l) => l.furniture === "float")).toBe(true);
  });
});

describe("W-1000 legend lines count for the column grid", () => {
  // Six pages of two columns 12 pt apart (a narrow gutter): the right column is running text;
  // the left holds two lines of text and, under them, a chart's legend of six entries.
  const book = (legend: boolean): PageLines[] =>
    Array.from({ length: 6 }, (_, i) => {
      const left: Line[] = Array.from({ length: 8 }, (_, k) => {
        const l = line(bodyText(i, k, 40).padEnd(40, "x"), 50, 100 + 13 * k, {
          size: 10,
          width: 200,
        });
        if (k >= 2) {
          l.furniture = "float";
          l.float = `float-p${i + 1}-1`;
          if (legend) l.legend = true;
        }
        return l;
      });
      const right = Array.from({ length: 20 }, (_, k) =>
        line(bodyText(i, k + 10, 40).padEnd(40, "y"), 262, 100 + 13 * k, {
          size: 10,
          width: 200,
        }),
      );
      return page(i, [...left, ...right], { width: 520, height: 842 });
    });
  it("finds the gutter beside a column whose legend went into its chart (should fire)", () => {
    const grid = columnGrid(book(true));
    expect(grid.gutters.map((g) => Math.round(g.mid))).toEqual([256]);
  });
  it("leaves out a chart's other lines, as before (should not fire)", () => {
    expect(columnGrid(book(false)).gutters).toEqual([]);
  });
});
