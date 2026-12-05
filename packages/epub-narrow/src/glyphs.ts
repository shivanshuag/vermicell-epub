// How much text an image carries, and how large, read from its pixels: the pieces of ink that are
// shaped like letters (small, about as wide as tall or narrower, partly filled) are counted, and
// their typical height gives the size of the text in image pixels. A photo or a drawing with a
// few labels has few such pieces; a diagram or chart full of labels has many.

import { decode } from "jpeg-js";
import { readPngGrey } from "./png.ts";

export interface GlyphEstimate {
  /** Letter-like pieces of ink. */
  glyphs: number;
  /** The text's size (one em) in image pixels. */
  emPx: number;
}

/** Ink differs from the background by at least this much (0-255). */
const INK_CONTRAST = 70;
/** A letter is at least this many pixels tall (smaller is noise or a dot). */
const MIN_GLYPH_PX = 5;
const MAX_GLYPH_PX = 90;
/** Letters cover part of their box: not a hairline, not a solid block (a bar, a filled box). */
const MIN_FILL = 0.12;
const MAX_FILL = 0.85;
/** The 75th-percentile letter height (capitals, ascenders) is about this much of an em. */
const GLYPH_EM = 0.7;
/** Images larger than this are not read (memory and time on a phone). */
const MAX_PIXELS = 16e6;

export function greyOf(
  bytes: Uint8Array,
  format: string,
): { width: number; height: number; grey: Uint8Array } | undefined {
  if (format === "png") return readPngGrey(bytes);
  if (format !== "jpeg") return undefined;
  try {
    const img = decode(bytes, {
      useTArray: true,
      formatAsRGBA: false,
      maxResolutionInMP: MAX_PIXELS / 1e6,
      maxMemoryUsageInMB: 512,
    });
    const n = img.width * img.height;
    const grey = new Uint8Array(n);
    for (let i = 0; i < n; i++)
      grey[i] =
        ((img.data[i * 3] as number) * 77 +
          (img.data[i * 3 + 1] as number) * 150 +
          (img.data[i * 3 + 2] as number) * 29) >>
        8;
    return { width: img.width, height: img.height, grey };
  } catch {
    return undefined;
  }
}

export function estimateGlyphs(
  width: number,
  height: number,
  grey: Uint8Array,
): GlyphEstimate | undefined {
  const n = width * height;
  if (!n || n > MAX_PIXELS || grey.length < n) return undefined;
  // The background: the most common grey level (in steps of 16).
  const hist = new Uint32Array(16);
  for (let i = 0; i < n; i++) {
    const b = (grey[i] as number) >> 4;
    hist[b] = (hist[b] as number) + 1;
  }
  let mode = 0;
  for (let i = 1; i < 16; i++) if ((hist[i] as number) > (hist[mode] as number)) mode = i;
  const bg = mode * 16 + 8;
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = Math.abs((grey[i] as number) - bg) >= INK_CONTRAST ? 1 : 0;

  const heights: number[] = [];
  const stack = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (ink[start] !== 1) continue;
    // Flood one piece (8-connected), marking it done.
    let top = 0;
    stack[top++] = start;
    ink[start] = 2;
    let count = 0;
    let x0 = width;
    let x1 = -1;
    let y0 = height;
    let y1 = -1;
    while (top) {
      const p = stack[--top] as number;
      const x = p % width;
      const y = (p - x) / width;
      count++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const q = yy * width + xx;
          if (ink[q] === 1) {
            ink[q] = 2;
            stack[top++] = q;
          }
        }
      }
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    // Letters stand upright or lie on their side (a rotated axis label): use the long side.
    const long = Math.max(w, h);
    const short = Math.min(w, h);
    if (long < MIN_GLYPH_PX || long > MAX_GLYPH_PX || long > 6 * short) continue;
    const fill = count / (w * h);
    if (fill < MIN_FILL || fill > MAX_FILL) continue;
    heights.push(long);
  }
  if (!heights.length) return { glyphs: 0, emPx: 0 };
  heights.sort((a, b) => a - b);
  const p75 = heights[Math.floor(heights.length * 0.75)] as number;
  return { glyphs: heights.length, emPx: p75 / GLYPH_EM };
}
