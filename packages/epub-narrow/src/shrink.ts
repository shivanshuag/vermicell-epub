// Line-art pictures wider than the text column, shrunk to its width so that thin strokes survive
// (W-1400 to W-1403). A reader shrinks a picture wider than its text column by dropping rows and
// columns of pixels (KOReader's default "fast" scaling): a one- or two-pixel stroke falls
// between the pixels kept, so a minus sign goes and a plus loses its upright. Shrunk here first,
// with each new pixel the average of the pixels it covers, darkened towards the darkest of them,
// and every stroke at least two pixels thick, a picture loses no stroke on this screen, nor on a
// screen down to about half as wide (one narrow copy serves several screens).

import { decode, encode } from "jpeg-js";
import { readPngGrey, readPngRgb, writePng } from "./png.ts";

export interface Rgb {
  width: number;
  height: number;
  /** Three bytes (red, green, blue) per pixel, over white; or one (grey) when `grey`. */
  rgb: Uint8Array;
  grey?: boolean;
}

/** W-1401: a new pixel is at least this share of the darkness of the darkest pixel it covers. */
export const STROKE_KEEP = 0.85;
/**
 * W-1402: a pixel is at least this share of the darkness of its neighbour to the left, above, and
 * above-left: every stroke is two pixels thick (a share, so a stroke is not drawn twice as heavy).
 */
export const STROKE_FLOOR = 0.75;
/** W-1403: paper is lighter than this (0-255 grey); ink darker than INK_LUM. */
export const PAPER_LUM = 224;
export const INK_LUM = 96;
/** W-1403: a picture without a converter's hint is line art when at least this share of it is paper… */
export const LINE_ART_PAPER = 0.5;
/** …and at most this share is neither paper nor ink (a photo's mid tones). */
export const LINE_ART_MID = 0.15;
/** Larger pictures are left alone (memory on a phone or in a browser tab). */
const MAX_PIXELS = 24e6;

const lum = (r: number, g: number, b: number) => (r * 77 + g * 150 + b * 29) / 256;
/** Channels per pixel. */
const ch = (p: Rgb) => (p.grey ? 1 : 3);
/** The grey of pixel i. */
const lumAt = (p: Rgb, i: number) =>
  p.grey
    ? (p.rgb[i] as number)
    : lum(p.rgb[i * 3] as number, p.rgb[i * 3 + 1] as number, p.rgb[i * 3 + 2] as number);
/** The grey of every pixel of a colour picture. */
function lumOf(p: Rgb): Float64Array {
  const n = p.width * p.height;
  const { rgb } = p;
  const out = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 3)
    out[i] = lum(rgb[j] as number, rgb[j + 1] as number, rgb[j + 2] as number);
  return out;
}

/** A PNG's or a JPEG's pixels over white; undefined for another format or an unreadable file. */
export function decodeRgb(bytes: Uint8Array, format: string): Rgb | undefined {
  if (format === "png") {
    // A grey PNG (colour type 0 or 4) is read as one channel: a third of the work.
    const colour = bytes.length > 25 ? bytes[25] : undefined;
    if (colour === 0 || colour === 4) {
      const g = readPngGrey(bytes);
      return g && g.width * g.height <= MAX_PIXELS
        ? { width: g.width, height: g.height, rgb: g.grey, grey: true }
        : undefined;
    }
    const p = readPngRgb(bytes);
    return p && p.width * p.height <= MAX_PIXELS ? greyIfGrey(p) : undefined;
  }
  if (format !== "jpeg") return undefined;
  try {
    const img = decode(bytes, {
      useTArray: true,
      formatAsRGBA: false,
      maxResolutionInMP: MAX_PIXELS / 1e6,
      maxMemoryUsageInMB: 512,
    });
    if (!img.width || !img.height || img.data.length < img.width * img.height * 3) return undefined;
    return greyIfGrey({ width: img.width, height: img.height, rgb: img.data });
  } catch {
    return undefined;
  }
}

/** A colour picture whose every pixel is grey, as one channel (a third of the work after). */
function greyIfGrey(p: Rgb): Rgb {
  const n = p.width * p.height;
  const { rgb } = p;
  for (let i = 0; i < n * 3; i += 3) if (rgb[i] !== rgb[i + 1] || rgb[i] !== rgb[i + 2]) return p;
  const grey = new Uint8Array(n);
  for (let i = 0; i < n; i++) grey[i] = rgb[i * 3] as number;
  return { width: p.width, height: p.height, rgb: grey, grey: true };
}

/** Shares of paper and of mid tones (neither paper nor ink) in a picture. */
export function tones(p: Rgb): { paper: number; mid: number } {
  const n = p.width * p.height;
  let paper = 0;
  let mid = 0;
  for (let i = 0; i < n; i++) {
    const l = lumAt(p, i);
    if (l >= PAPER_LUM) paper++;
    else if (l >= INK_LUM) mid++;
  }
  return { paper: paper / n, mid: mid / n };
}

/** W-1403: mostly paper, with ink and little in between: a drawing, not a photo. */
export function looksLineArt(p: Rgb): boolean {
  const t = tones(p);
  return t.paper >= LINE_ART_PAPER && t.mid <= LINE_ART_MID;
}

/** Which source pixels (start, count) and how much of each (weights) every new pixel covers. */
function areaWeights(from: number, to: number) {
  const r = from / to;
  const start = new Int32Array(to);
  const count = new Int32Array(to);
  const weights: number[] = [];
  const offset = new Int32Array(to);
  for (let x = 0; x < to; x++) {
    const a = x * r;
    const b = (x + 1) * r;
    const i0 = Math.floor(a);
    const i1 = Math.min(from, Math.ceil(b));
    start[x] = i0;
    count[x] = i1 - i0;
    offset[x] = weights.length;
    for (let i = i0; i < i1; i++) weights.push((Math.min(b, i + 1) - Math.max(a, i)) / r);
  }
  return { start, count, offset, weights: Float64Array.from(weights) };
}

/** The source pixels whose centres fall in each new pixel (every source pixel in exactly one). */
function centreSpans(from: number, to: number) {
  const r = from / to;
  const start = new Int32Array(to);
  const end = new Int32Array(to);
  for (let x = 0; x < to; x++) {
    start[x] = Math.min(from - 1, Math.max(0, Math.ceil(x * r - 0.5)));
    end[x] = Math.max(start[x] as number, Math.min(from - 1, Math.ceil((x + 1) * r - 0.5) - 1));
  }
  return { start, end };
}

/**
 * W-1400 to W-1402: the picture shrunk to `width` pixels (its height in proportion). Each new
 * pixel is the average of the pixels it covers (W-1400), darkened, when a stroke crosses it, to
 * STROKE_KEEP of the darkest of them, in that pixel's colour (W-1401); then each pixel is at
 * least STROKE_FLOOR as dark as its neighbours to the left and above (W-1402). Flat areas, of any
 * shade, keep their shade.
 */
export function shrinkLineArt(src: Rgb, width: number): Rgb {
  const { width: w, height: h, rgb } = src;
  const C = ch(src);
  const W = Math.max(1, Math.min(w, Math.round(width)));
  const H = Math.max(1, Math.round((h * W) / w));
  // Average: across, then down (row by row, so that the memory is read in order).
  const ax = areaWeights(w, W);
  const ay = areaWeights(h, H);
  const across = new Float64Array(h * W * C);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < W; x++) {
      const o = ax.offset[x] as number;
      const n = ax.count[x] as number;
      let i = (y * w + (ax.start[x] as number)) * C;
      const j = (y * W + x) * C;
      if (C === 1) {
        let v = 0;
        for (let k = o; k < o + n; k++) v += (ax.weights[k] as number) * (rgb[i++] as number);
        across[j] = v;
        continue;
      }
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = o; k < o + n; k++, i += 3) {
        const t = ax.weights[k] as number;
        r += t * (rgb[i] as number);
        g += t * (rgb[i + 1] as number);
        b += t * (rgb[i + 2] as number);
      }
      across[j] = r;
      across[j + 1] = g;
      across[j + 2] = b;
    }
  const mean = new Float64Array(H * W * C);
  for (let y = 0; y < H; y++) {
    const s0 = ay.start[y] as number;
    const to = y * W * C;
    for (let k = 0; k < (ay.count[y] as number); k++) {
      const t = ay.weights[(ay.offset[y] as number) + k] as number;
      const from = (s0 + k) * W * C;
      for (let j = 0; j < W * C; j++)
        mean[to + j] = (mean[to + j] as number) + t * (across[from + j] as number);
    }
  }
  const meanLum = (j: number) =>
    C === 1
      ? (mean[j] as number)
      : lum(mean[j] as number, mean[j + 1] as number, mean[j + 2] as number);
  // The darkest pixel each new pixel covers: across, then down.
  const L = src.grey ? rgb : lumOf(src);
  const cx = centreSpans(w, W);
  const cy = centreSpans(h, H);
  const darkest = new Int32Array(H * W).fill(-1);
  const darkestLum = new Float64Array(H * W).fill(256);
  for (let y = 0; y < H; y++)
    for (let i = cy.start[y] as number; i <= (cy.end[y] as number); i++)
      for (let x = 0, j = y * W; x < W; x++, j++) {
        const to = i * w + (cx.end[x] as number);
        for (let p = i * w + (cx.start[x] as number); p <= to; p++)
          if ((L[p] as number) < (darkestLum[j] as number)) {
            darkestLum[j] = L[p] as number;
            darkest[j] = p;
          }
      }
  const out = new Float64Array(H * W * C);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const best = darkest[y * W + x] as number;
      const bestLum = darkestLum[y * W + x] as number;
      const j = (y * W + x) * C;
      const dMean = 1 - meanLum(j) / 255;
      const dMax = 1 - bestLum / 255;
      const want = STROKE_KEEP * dMax;
      let t = 0;
      if (best >= 0 && want > dMean && dMax > dMean) t = (want - dMean) / (dMax - dMean);
      for (let c = 0; c < C; c++) {
        const m = mean[j + c] as number;
        out[j + c] = t > 0 ? m + t * ((rgb[best * C + c] as number) - m) : m;
      }
    }
  // Two pixels thick: each pixel at least STROKE_FLOOR as dark as its darkest neighbour to the
  // left, above or above-left (taken before this step, so nothing spreads further).
  const result = new Uint8Array(H * W * C);
  const D = new Float64Array(H * W);
  for (let i = 0; i < H * W; i++)
    D[i] =
      1 -
      (C === 1
        ? (out[i] as number)
        : lum(out[i * 3] as number, out[i * 3 + 1] as number, out[i * 3 + 2] as number)) /
        255;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const d = D[i] as number;
      let n = -1;
      let dn = d;
      if (x > 0 && (D[i - 1] as number) > dn) {
        dn = D[i - 1] as number;
        n = i - 1;
      }
      if (y > 0 && (D[i - W] as number) > dn) {
        dn = D[i - W] as number;
        n = i - W;
      }
      if (x > 0 && y > 0 && (D[i - W - 1] as number) > dn) {
        dn = D[i - W - 1] as number;
        n = i - W - 1;
      }
      const want = STROKE_FLOOR * dn;
      const t = n >= 0 && want > d ? (want - d) / (dn - d) : 0;
      for (let c = 0; c < C; c++) {
        const own = out[i * C + c] as number;
        const v = t > 0 ? own + t * ((out[n * C + c] as number) - own) : own;
        result[i * C + c] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
      }
    }
  return { width: W, height: H, rgb: result, grey: src.grey };
}

/** A picture as a PNG: grey (sixteen levels) when every pixel is grey, else truecolour. */
export function encodeRgb(p: Rgb): Uint8Array {
  const n = p.width * p.height;
  const { rgb } = p;
  let grey = true;
  if (!p.grey)
    for (let i = 0; i < n && grey; i++)
      if (rgb[i * 3] !== rgb[i * 3 + 1] || rgb[i * 3] !== rgb[i * 3 + 2]) grey = false;
  if (!grey) return writePng({ width: p.width, height: p.height, bpp: 3, data: rgb }, 2);
  // W-1400: sixteen greys, as many as an e-ink screen shows; the file stays small.
  const data = new Uint8Array(n);
  const C = ch(p);
  for (let i = 0; i < n; i++) data[i] = Math.round((rgb[i * C] as number) / 17) * 17;
  return writePng({ width: p.width, height: p.height, bpp: 1, data }, 0);
}

/** W-1400: JPEG quality for a shrunk JPEG (high: thin strokes ring less). */
export const JPEG_QUALITY = 90;

/** A picture as a JPEG (for a picture that was one). */
export function encodeJpegRgb(p: Rgb): Uint8Array {
  const n = p.width * p.height;
  const C = ch(p);
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    data[i * 4] = p.rgb[i * C] as number;
    data[i * 4 + 1] = p.rgb[i * C + (C === 3 ? 1 : 0)] as number;
    data[i * 4 + 2] = p.rgb[i * C + (C === 3 ? 2 : 0)] as number;
    data[i * 4 + 3] = 255;
  }
  return new Uint8Array(encode({ width: p.width, height: p.height, data }, JPEG_QUALITY).data);
}
