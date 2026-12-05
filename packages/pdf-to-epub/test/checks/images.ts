// (WP-AC) The blank-image check: a picture in the EPUB that is one flat colour where the PDF
// shows something in its box is lost content (a photo that failed to decode, a render that
// missed the picture layer).

import { unzlibSync } from "fflate";
import { imageSize } from "../../src/epub/png.ts";
import type { Finding } from "./checks.ts";

/** Pictures smaller than this (pixels) are not judged: rules, bullets, small marks. */
export const BLANK_MIN_PX = 20_000;
/** A picture is flat when its grey levels (0–255) spread less than this (standard deviation). */
export const BLANK_MAX_SPREAD = 1;
/** Speed only: a flat picture compresses to a few bytes a hundred pixels, so a file over this
 * many bytes a pixel is a picture with something in it and is not decoded. */
export const FLAT_MAX_BYTES_PER_PX = 0.05;
/** The PDF's drawing of the box shows something when its grey levels spread at least this. */
export const SHOWN_MIN_SPREAD = 8;
/** A picture is judged against its box only when their shapes (width over height) agree within
 * this factor: a picture cut from part of a float's box cannot be held to the whole box. */
export const BOX_SHAPE_RATIO = 1.5;

export interface Pixels {
  /** Grey levels 0–255, one per pixel. */
  grey: Uint8Array;
  width: number;
  height: number;
}

/** Standard deviation of grey levels, over at most about 40,000 pixels spread over the picture. */
export function spread(p: Pixels): number {
  const n = p.width * p.height;
  if (!n) return 0;
  const step = Math.max(1, Math.floor(n / 40_000));
  let s = 0;
  let s2 = 0;
  let k = 0;
  for (let i = 0; i < n; i += step) {
    const v = p.grey[i] ?? 0;
    s += v;
    s2 += v * v;
    k++;
  }
  const mean = s / k;
  return Math.sqrt(Math.max(0, s2 / k - mean * mean));
}

const luma = (r: number, g: number, b: number) => Math.round(0.299 * r + 0.587 * g + 0.114 * b);

/** A PNG (8-bit grey, grey+alpha, RGB, RGBA or palette; any filter, not interlaced) to grey. */
export function decodePng(bytes: Uint8Array): Pixels | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 8;
  let width = 0;
  let height = 0;
  let depth = 8;
  let type = 2;
  let interlace = 0;
  let palette: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  while (o + 8 <= bytes.length) {
    const len = view.getUint32(o);
    const name = String.fromCharCode(...bytes.subarray(o + 4, o + 8));
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (name === "IHDR") {
      width = view.getUint32(o + 8);
      height = view.getUint32(o + 12);
      depth = data[8] ?? 8;
      type = data[9] ?? 2;
      interlace = data[12] ?? 0;
    } else if (name === "PLTE") palette = data;
    else if (name === "IDAT") idat.push(data);
    else if (name === "IEND") break;
    o += 12 + len;
  }
  if (!width || !height || depth !== 8 || interlace) return undefined;
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!ch) return undefined;
  const all = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  let k = 0;
  for (const d of idat) {
    all.set(d, k);
    k += d.length;
  }
  const raw = unzlibSync(all);
  const stride = width * ch;
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const grey = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1);
    const filter = raw[at] ?? 0;
    for (let x = 0; x < stride; x++) {
      const v = raw[at + 1 + x] ?? 0;
      const a = x >= ch ? (cur[x - ch] ?? 0) : 0;
      const b = prev[x] ?? 0;
      const c = x >= ch ? (prev[x - ch] ?? 0) : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = (v + pred) & 255;
    }
    for (let x = 0; x < width; x++) {
      const i = x * ch;
      let g: number;
      if (type === 3) {
        const p = (cur[i] ?? 0) * 3;
        g = luma(palette?.[p] ?? 0, palette?.[p + 1] ?? 0, palette?.[p + 2] ?? 0);
      } else if (ch >= 3) g = luma(cur[i] ?? 0, cur[i + 1] ?? 0, cur[i + 2] ?? 0);
      else g = cur[i] ?? 0;
      grey[y * width + x] = g;
    }
    prev.set(cur);
  }
  return { grey, width, height };
}

/** A JPEG to grey, with pdf.js's decoder. */
export async function decodeJpeg(bytes: Uint8Array): Promise<Pixels | undefined> {
  try {
    const { JpegImage } = await import("pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs");
    const jpeg = new JpegImage();
    jpeg.parse(bytes);
    const { width, height } = jpeg;
    const data = jpeg.getData({ width, height, forceRGBA: true }) as Uint8ClampedArray;
    const grey = new Uint8Array(width * height);
    for (let i = 0; i < grey.length; i++)
      grey[i] = luma(data[4 * i] ?? 0, data[4 * i + 1] ?? 0, data[4 * i + 2] ?? 0);
    return { grey, width, height };
  } catch {
    return undefined;
  }
}

export async function decodeImage(bytes: Uint8Array): Promise<Pixels | undefined> {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    try {
      return decodePng(bytes);
    } catch {
      return undefined;
    }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return decodeJpeg(bytes);
  return undefined;
}

export interface PlacedPicture {
  /** The picture's path in the EPUB zip. */
  file: string;
  pageIndex: number;
  /** Its box on the PDF page, points, top-left origin. */
  box: { x: number; y: number; width: number; height: number };
}

/**
 * (WP-AC) Pictures of BLANK_MIN_PX pixels or more that are one flat colour (grey spread under
 * BLANK_MAX_SPREAD) in the EPUB while the PDF's own drawing of the box (`shown`, from a renderer
 * other than the converter's) spreads SHOWN_MIN_SPREAD or more. One finding per picture. When
 * `shown` cannot draw the box, the picture is not judged.
 */
export async function checkBlankImages(
  files: Record<string, Uint8Array>,
  pictures: PlacedPicture[],
  shown: (pageIndex: number, box: PlacedPicture["box"]) => Promise<Pixels | undefined>,
): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const p of pictures) {
    const bytes = files[p.file];
    if (!bytes) continue;
    const size = imageSize(bytes);
    if (!size || size.width * size.height < BLANK_MIN_PX) continue;
    if (bytes.length > FLAT_MAX_BYTES_PER_PX * size.width * size.height) continue;
    const shape = size.width / size.height / (p.box.width / p.box.height);
    if (!(shape <= BOX_SHAPE_RATIO && shape >= 1 / BOX_SHAPE_RATIO)) continue;
    const px = await decodeImage(bytes);
    if (!px || px.width * px.height < BLANK_MIN_PX) continue;
    const own = spread(px);
    if (own >= BLANK_MAX_SPREAD) continue;
    const page = await shown(p.pageIndex, p.box).catch(() => undefined);
    if (!page) continue;
    const there = spread(page);
    if (there < SHOWN_MIN_SPREAD) continue;
    out.push({
      where: p.file,
      detail: `a flat picture (spread ${own.toFixed(1)}) where PDF page ${p.pageIndex + 1} shows one (spread ${there.toFixed(0)})`,
      count: 1,
    });
  }
  return out;
}
