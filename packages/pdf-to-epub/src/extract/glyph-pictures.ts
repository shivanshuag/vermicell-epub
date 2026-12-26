// W-2295: what a drawn glyph looks like. A glyph's outline is drawn into a small picture, fitted
// to its box, with the box's own size and height over the baseline beside it, and compared with
// the pictures of letters and signs of open fonts (`glyph-references.ts`). Nothing here decides
// what a glyph is read as: `glyph-decision.ts` does.

import { inflateSync } from "fflate";
import { REFERENCE_DATA } from "./glyph-references.ts";

/** Cells of the picture each way. */
export const SIDE = 12;
const CELLS = SIDE * SIDE;
/** Cells each way of the squares that a picture is summed up in. */
const SQUARE = 3;
const ACROSS = SIDE / SQUARE;
/** The box (width, height, lower edge, upper edge), then the squares' sums. */
const OUTLINE = 4 + ACROSS * ACROSS;
/** The picture, then its box and squares. */
export const FEATURES = CELLS + OUTLINE;
/** What the sums can be off by, being rounded. */
const ROUNDING = 1e-3;
/** Lines drawn across the box for each row of cells. */
const LINES = 4;
/** Straight pieces a curve is drawn as. */
const PIECES = 6;
/** How much a box one em larger weighs beside a cell that goes from empty to full (2). */
const BOX_WEIGHT = 6;
/** The most numbers an outline may hold: a longer one is an ornament or a picture. */
const MAX_NUMBERS = 4096;
/** Bytes of one packed reference: its character, its box, its cells at 16 levels each. */
export const PACKED = 2 + 4 * 2 + CELLS / 2;
/** Units per em of a packed box. */
export const PACKED_EM = 1000;

/** The picture of an outline (em; pdf.js's DrawOPS), or undefined where it draws nothing. */
export function glyphPicture(path: ArrayLike<number> | undefined): Float32Array | undefined {
  if (!path?.length || path.length > MAX_NUMBERS) return undefined;
  const lines: number[] = [];
  let [x, y, sx, sy] = [0, 0, 0, 0];
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const to = (a: number, b: number) => {
    lines.push(x, y, a, b);
    if (a < x0) x0 = a;
    if (a > x1) x1 = a;
    if (b < y0) y0 = b;
    if (b > y1) y1 = b;
    x = a;
    y = b;
  };
  const close = () => {
    if (x !== sx || y !== sy) to(sx, sy);
  };
  const n = (i: number) => path[i] as number;
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === 0) {
      close();
      x = sx = n(i++);
      y = sy = n(i++);
    } else if (op === 1) {
      to(n(i), n(i + 1));
      i += 2;
    } else if (op === 2) {
      const [ax, ay] = [x, y];
      for (let k = 1; k <= PIECES; k++) {
        const t = k / PIECES;
        const u = 1 - t;
        const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
        to(
          a * ax + b * n(i) + c * n(i + 2) + d * n(i + 4),
          a * ay + b * n(i + 1) + c * n(i + 3) + d * n(i + 5),
        );
      }
      i += 6;
    } else if (op === 3) {
      const [ax, ay] = [x, y];
      for (let k = 1; k <= PIECES; k++) {
        const t = k / PIECES;
        const u = 1 - t;
        to(
          u * u * ax + 2 * u * t * n(i) + t * t * n(i + 2),
          u * u * ay + 2 * u * t * n(i + 1) + t * t * n(i + 3),
        );
      }
      i += 4;
    } else if (op === 4) close();
    else return undefined;
  }
  close();
  const [w, h] = [x1 - x0, y1 - y0];
  if (!(w > 0 && h > 0 && w < 10 && h < 10)) return undefined;
  const out = new Float32Array(FEATURES);
  const rows = SIDE * LINES;
  // the crossings of each line, by line: where, and which way
  const at: number[][] = Array.from({ length: rows }, () => []);
  for (let k = 0; k < lines.length; k += 4) {
    const [ax, ay, bx, by] = [lines[k], lines[k + 1], lines[k + 2], lines[k + 3]] as [
      number,
      number,
      number,
      number,
    ];
    if (ay === by) continue;
    const [low, high] = ay < by ? [ay, by] : [by, ay];
    const from = Math.max(0, Math.floor(((y1 - high) / h) * rows - 0.5));
    const last = Math.min(rows - 1, Math.ceil(((y1 - low) / h) * rows - 0.5));
    for (let r = from; r <= last; r++) {
      const line = y1 - ((r + 0.5) * h) / rows;
      if (ay <= line === by <= line) continue;
      const cross = ax + ((line - ay) / (by - ay)) * (bx - ax);
      insert(at[r] as number[], ((cross - x0) / w) * SIDE, by > ay ? 1 : -1);
    }
  }
  for (let r = 0; r < rows; r++) {
    const row = ((r / LINES) | 0) * SIDE;
    const list = at[r] as number[];
    let winding = 0;
    for (let k = 0; k + 2 < list.length; k += 2) {
      winding += list[k + 1] as number;
      if (!winding) continue;
      const [a, b] = [list[k] as number, list[k + 2] as number];
      for (let c = a | 0; c < SIDE && c < b; c++)
        out[row + c] =
          (out[row + c] as number) + Math.max(0, Math.min(b, c + 1) - Math.max(a, c)) / LINES;
    }
  }
  let ink = 0;
  for (let k = 0; k < CELLS; k++) {
    const cover = Math.round(Math.min(1, out[k] as number) * 15) / 15;
    ink += cover;
    out[k] = 2 * Math.sqrt(cover);
  }
  if (!ink) return undefined;
  out.set([w * BOX_WEIGHT, h * BOX_WEIGHT, y0 * BOX_WEIGHT, y1 * BOX_WEIGHT], CELLS);
  sumSquares(out);
  return out;
}

/** The sum of each square of cells, over the root of their number: the squared difference of two
 * such sums is never more than the squared differences of the cells together. */
export function sumSquares(
  cells: Float32Array,
  from = 0,
  out: Float32Array = cells,
  to = CELLS + 4,
) {
  out.fill(0, to, to + ACROSS * ACROSS);
  for (let k = 0; k < CELLS; k++) {
    const cell = cells[from + k] as number;
    if (!cell) continue;
    const at = to + (SQUARE_OF[k] as number);
    out[at] = (out[at] as number) + cell / SQUARE;
  }
}
/** The square that each cell is in. */
const SQUARE_OF = Uint8Array.from(
  { length: CELLS },
  (_, k) => ((((k / SIDE) | 0) / SQUARE) | 0) * ACROSS + (((k % SIDE) / SQUARE) | 0),
);

/** Puts a crossing in its place among a line's, left to right. */
function insert(list: number[], at: number, way: number) {
  let k = list.length;
  list.push(0, 0);
  for (; k > 0 && (list[k - 2] as number) > at; k -= 2) {
    list[k] = list[k - 2] as number;
    list[k + 1] = list[k - 1] as number;
  }
  list[k] = at;
  list[k + 1] = way;
}

/** The box of a picture, em. */
export const pictureBox = (p: Float32Array) => ({
  width: (p[CELLS] as number) / BOX_WEIGHT,
  height: (p[CELLS + 1] as number) / BOX_WEIGHT,
  low: (p[CELLS + 2] as number) / BOX_WEIGHT,
  high: (p[CELLS + 3] as number) / BOX_WEIGHT,
});

/** One reference, packed (`scripts/glyph-references.mts`). */
export function packPicture(text: string, p: Float32Array): Uint8Array {
  const out = new Uint8Array(PACKED);
  const v = new DataView(out.buffer);
  v.setUint16(0, text.charCodeAt(0));
  for (let k = 0; k < 4; k++)
    v.setInt16(2 + 2 * k, Math.round(((p[CELLS + k] as number) / BOX_WEIGHT) * PACKED_EM));
  for (let k = 0; k < CELLS; k++) {
    const level = Math.round(((p[k] as number) / 2) ** 2 * 15);
    const i = 10 + (k >> 1);
    out[i] = (out[i] as number) | (k & 1 ? level : level << 4);
  }
  return out;
}

export interface References {
  count: number;
  /** The character of each reference. */
  text: string[];
  /** The cells of each picture, then the boxes and squares of them all: these rule most out. */
  cells: Float32Array;
  outlines: Float32Array;
  /** The references of each character. */
  of: Map<string, number[]>;
}

export function unpackPictures(bytes: Uint8Array): References {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = bytes.length / PACKED;
  const cells = new Float32Array(count * CELLS);
  const outlines = new Float32Array(count * OUTLINE);
  const levels = Float32Array.from({ length: 16 }, (_, i) => 2 * Math.sqrt(i / 15));
  const text: string[] = [];
  const of = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const [from, to] = [i * PACKED, i * CELLS];
    const c = String.fromCharCode(v.getUint16(from));
    text.push(c);
    const list = of.get(c);
    if (list) list.push(i);
    else of.set(c, [i]);
    for (let k = 0; k < CELLS; k += 2) {
      const b = bytes[from + 10 + (k >> 1)] as number;
      cells[to + k] = levels[b >> 4] as number;
      cells[to + k + 1] = levels[b & 15] as number;
    }
    for (let k = 0; k < 4; k++)
      outlines[OUTLINE * i + k] = (v.getInt16(from + 2 + 2 * k) / PACKED_EM) * BOX_WEIGHT;
    sumSquares(cells, to, outlines, OUTLINE * i + 4);
  }
  return { count, text, cells, outlines, of };
}

let loaded: References | undefined;
/** The references, unpacked when the first glyph is compared. */
export function references(): References {
  if (!loaded) {
    const packed = atob(REFERENCE_DATA);
    const bytes = new Uint8Array(packed.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = packed.charCodeAt(i);
    loaded = unpackPictures(inflateSync(bytes));
  }
  return loaded;
}

/** How far a picture is from a reference; past `cap` the sum is not finished. */
export function distance(p: Float32Array, refs: References, index: number, cap: number): number {
  const { outlines, cells } = refs;
  const from = OUTLINE * index;
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const d = (p[CELLS + k] as number) - (outlines[from + k] as number);
    sum += d * d;
  }
  if (sum > cap) return sum;
  let least = sum - ROUNDING;
  for (let k = 4; k < OUTLINE; k++) {
    const d = (p[CELLS + k] as number) - (outlines[from + k] as number);
    least += d * d;
  }
  if (least > cap) return least;
  const at = index * CELLS;
  for (let k = 0; k < CELLS && sum <= cap; ) {
    for (const end = k + SIDE; k < end; k++) {
      const d = (p[k] as number) - (cells[at + k] as number);
      sum += d * d;
    }
  }
  return sum;
}
