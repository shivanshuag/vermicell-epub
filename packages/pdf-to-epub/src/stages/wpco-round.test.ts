// WP-CO: a cell's figures parted by a drawn space keep it.

import { describe, expect, it } from "vitest";
import { line, page, run } from "../../test/lines.ts";
import type { Line, LineRun } from "../types.ts";
import { cellInlines, tableGrid } from "./s16-tables.ts";
import { inlineText } from "./s18-inlines.ts";

const SIZE = 12;
const cell = (text: string, x: number, baseline: number, extra: Partial<LineRun> = {}) =>
  run(text, x, baseline, { size: SIZE, ...extra });
/** A row of three cells, each its own line piece after a tab gap, inside float "t". */
const row = (cells: LineRun[][], baseline: number): Line[] =>
  cells.map((runs, i) => ({
    ...line("", 0, baseline, { runs }),
    float: "t",
    tabBefore: i > 0,
  }));
const grid = (third: (baseline: number, r: number) => LineRun[]) => {
  const lines = [
    ...row([[cell("Weeks", 72, 100)], [cell("Who", 204, 100)], [cell("Plots", 336, 100)]], 100),
    ...[0, 1, 2, 3].flatMap((r) =>
      row(
        [
          [cell(`Week ${r + 1}`, 72, 118 + 18 * r)],
          [cell(`Name ${r + 1}`, 204, 118 + 18 * r)],
          third(118 + 18 * r, r),
        ],
        118 + 18 * r,
      ),
    ),
  ];
  return tableGrid(page(0, lines), "t", { x: 70, y: 88, width: 300, height: 100 }, SIZE);
};
const texts = (g: ReturnType<typeof tableGrid>) =>
  g?.rows.map((r) => r.map((c) => inlineText(cellInlines(c.lines))));

describe("W-1255 figures parted by a drawn space keep it in their cell", () => {
  it('keeps "4, 5" set as one run whose space is narrower than the guess', () => {
    // One text piece, its space a glyph inside it; the run is set tight (20 pt at 12 pt), so
    // the figures' guessed widths leave less than a word space between them.
    const g = grid((b, r) => [cell(`${r + 1}, ${r + 4}`, 336, b, { width: 20 })]);
    expect(texts(g)?.map((r) => r[2])).toEqual(["Plots", "1, 4", "2, 5", "3, 6", "4, 7"]);
  });

  it('keeps "4, 5" drawn as two runs split around the comma\'s space', () => {
    // Two runs, the space only a gap S3 read as a word space.
    const g = grid((b, r) => [
      cell(`${r + 1},`, 336, b, { width: 6.7 }),
      cell(`${r + 4}`, 346, b, { width: 6.7, gapBefore: "space" }),
    ]);
    expect(texts(g)?.map((r) => r[2])).toEqual(["Plots", "1, 4", "2, 5", "3, 6", "4, 7"]);
  });

  it('adds no space inside "1,000" or "3.5" (should not fire)', () => {
    const g = grid((b, r) => [cell(r % 2 ? `${r + 1},000` : `${r + 3}.5`, 336, b)]);
    expect(texts(g)?.map((r) => r[2])).toEqual(["Plots", "3.5", "2,000", "5.5", "4,000"]);
  });
});
