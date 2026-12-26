// W-2075, W-2202: outlines laid on a grid, to be held against each other.

import { contours } from "./math-fonts.ts";

type Path = ArrayLike<number>;

/** W-2075: the side of a square of the grid that outlines are compared on (em). */
export const CELL_EM = 0.02;
/** The grid's lowest row, and how many rows it has: from under the descenders to over accents. */
export const FOOT = -15;
export const ROWS = 70;
/** W-2075: three letters joined are no wider than this (cells). */
const MAX_COLUMNS = 70;

/** The cells an outline fills, column by column from `left`, and its box in cells. */
export interface Ink {
  left: number;
  columns: number;
  low: number;
  high: number;
  cells: Uint8Array;
  count: number;
  /** Rows of the grid: more than `ROWS` when its cells are finer. */
  rows: number;
}

/** Where the ink ends on the right (em) in the rows from `low` to `high` (em), or undefined. */
export function inkEnd(ink: Ink, low: number, high: number): number | undefined {
  const [from, to] = [low, high].map((y) => Math.round(y / CELL_EM) - FOOT) as [number, number];
  for (let c = ink.columns - 1; c >= 0; c--)
    for (let r = from; r < to; r++)
      if (ink.cells[c * ROWS + r]) return (ink.left + c + 1) * CELL_EM;
  return undefined;
}

/**
 * W-2075: the cells whose middle the outline's fill covers (non-zero winding). With `finer` the
 * grid's squares are so many times smaller.
 */
export function inkOf(path: Path | undefined, finer = 1): Ink | undefined {
  const cs = contours(path);
  const [cell, rows, foot] = [CELL_EM / finer, ROWS * finer, FOOT * finer];
  if (!cs?.length) return undefined;
  const left = Math.floor(Math.min(...cs.map((c) => c.x0)) / cell);
  const right = Math.ceil(Math.max(...cs.map((c) => c.x1)) / cell);
  const columns = right - left;
  if (columns < 1 || columns > MAX_COLUMNS * finer) return undefined;
  const cells = new Uint8Array(columns * rows);
  let low = rows;
  let high = -1;
  let count = 0;
  // where each edge crosses the middle of the rows
  const crossings: Array<Array<[number, number]> | undefined> = new Array(rows);
  for (const { trace } of cs)
    for (let i = 0; i < trace.length; i++) {
      const [x0, y0] = trace[i] as [number, number];
      const [x1, y1] = trace[(i + 1) % trace.length] as [number, number];
      const from = Math.max(0, Math.floor(Math.min(y0, y1) / cell - foot - 1));
      const to = Math.min(rows - 1, Math.ceil(Math.max(y0, y1) / cell - foot));
      for (let row = from; row <= to; row++) {
        const y = (foot + row + 0.5) * cell;
        if (y0 <= y === y1 <= y) continue;
        let at = crossings[row];
        if (!at) {
          at = [];
          crossings[row] = at;
        }
        at.push([x0 + ((y - y0) * (x1 - x0)) / (y1 - y0), y1 > y0 ? 1 : -1]);
      }
    }
  for (let row = 0; row < rows; row++) {
    const at = crossings[row];
    if (!at) continue;
    at.sort((a, b) => a[0] - b[0]);
    let winding = 0;
    for (let i = 0; i + 1 < at.length; i++) {
      winding += (at[i] as [number, number])[1];
      if (!winding) continue;
      const from = Math.ceil((at[i] as [number, number])[0] / cell - 0.5) - left;
      const to = Math.ceil((at[i + 1] as [number, number])[0] / cell - 0.5) - left;
      for (let c = Math.max(0, from); c < Math.min(columns, to); c++) {
        if (cells[c * rows + row]) continue;
        cells[c * rows + row] = 1;
        count++;
        low = Math.min(low, row);
        high = Math.max(high, row);
      }
    }
  }
  return count ? { left, columns, low, high, cells, count, rows } : undefined;
}

/** The ink one cell fatter every way, over the same columns. */
export function fatter(ink: Ink): Uint8Array {
  const { rows } = ink;
  const out = new Uint8Array(ink.cells.length);
  for (let c = 0; c < ink.columns; c++)
    for (let r = 0; r < rows; r++) {
      if (!ink.cells[c * rows + r]) continue;
      for (let k = Math.max(0, c - 1); k <= Math.min(ink.columns - 1, c + 1); k++)
        for (let q = Math.max(0, r - 1); q <= Math.min(rows - 1, r + 1); q++) out[k * rows + q] = 1;
    }
  return out;
}
