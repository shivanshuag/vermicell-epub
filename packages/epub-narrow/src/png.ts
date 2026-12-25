// Image sizes from file headers, and a lossless quarter turn of a PNG (every pixel kept).

import { unzlibSync, zlibSync } from "fflate";

export interface ImageInfo {
  format: "png" | "jpeg" | "gif" | "webp" | "svg" | "other";
  width: number;
  height: number;
}

const u32 = (b: Uint8Array, i: number) =>
  ((b[i] as number) << 24) |
  ((b[i + 1] as number) << 16) |
  ((b[i + 2] as number) << 8) |
  (b[i + 3] as number);
const u16be = (b: Uint8Array, i: number) => ((b[i] as number) << 8) | (b[i + 1] as number);
const u16le = (b: Uint8Array, i: number) => (b[i] as number) | ((b[i + 1] as number) << 8);

export function imageInfo(b: Uint8Array): ImageInfo | undefined {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { format: "png", width: u32(b, 16) >>> 0, height: u32(b, 20) >>> 0 };
  if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)
    return { format: "gif", width: u16le(b, 6), height: u16le(b, 8) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return undefined;
      const marker = b[i + 1] as number;
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      const len = u16be(b, i + 2);
      // Start of frame (any kind but DHT, JPG and DAC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { format: "jpeg", width: u16be(b, i + 7), height: u16be(b, i + 5) };
      i += 2 + len;
    }
    return undefined;
  }
  if (
    b.length > 30 &&
    String.fromCharCode(...b.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...b.subarray(8, 12)) === "WEBP"
  ) {
    const kind = String.fromCharCode(...b.subarray(12, 16));
    if (kind === "VP8X")
      return {
        format: "webp",
        width: 1 + ((b[24] as number) | ((b[25] as number) << 8) | ((b[26] as number) << 16)),
        height: 1 + ((b[27] as number) | ((b[28] as number) << 8) | ((b[29] as number) << 16)),
      };
    if (kind === "VP8 ")
      return { format: "webp", width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (kind === "VP8L") {
      const v =
        (b[21] as number) |
        ((b[22] as number) << 8) |
        ((b[23] as number) << 16) |
        ((b[24] as number) << 24);
      return { format: "webp", width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 };
    }
  }
  const head = new TextDecoder().decode(b.subarray(0, 2048));
  if (/<svg[\s>]/.test(head)) {
    const tag = head.match(/<svg[^>]*>/)?.[0] ?? "";
    const num = (k: string) =>
      Number.parseFloat(tag.match(new RegExp(`\\s${k}="([0-9.]+)(px)?"`))?.[1] ?? "");
    const vb = tag.match(/viewBox="[-0-9.]+[\s,]+[-0-9.]+[\s,]+([0-9.]+)[\s,]+([0-9.]+)"/);
    const width = num("width") || Number(vb?.[1] ?? 0);
    const height = num("height") || Number(vb?.[2] ?? 0);
    if (width && height) return { format: "svg", width, height };
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// PNG

interface Chunk {
  type: string;
  data: Uint8Array;
}

function chunks(b: Uint8Array): Chunk[] {
  const out: Chunk[] = [];
  let i = 8;
  while (i + 8 <= b.length) {
    const len = u32(b, i) >>> 0;
    const type = String.fromCharCode(...b.subarray(i + 4, i + 8));
    out.push({ type, data: b.subarray(i + 8, i + 8 + len) });
    i += 12 + len;
    if (type === "IEND") break;
  }
  return out;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(type: Uint8Array, data: Uint8Array): number {
  // Indexed loops: `for…of` over the bytes ran several times slower.
  let c = -1;
  for (let i = 0; i < type.length; i++)
    c = (CRC[(c ^ (type[i] as number)) & 0xff] as number) ^ (c >>> 8);
  for (let i = 0; i < data.length; i++)
    c = (CRC[(c ^ (data[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function writeChunks(list: Chunk[]): Uint8Array {
  const size = 8 + list.reduce((s, c) => s + 12 + c.data.length, 0);
  const out = new Uint8Array(size);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(out.buffer);
  let i = 8;
  for (const c of list) {
    const type = new Uint8Array([...c.type].map((ch) => ch.charCodeAt(0)));
    view.setUint32(i, c.data.length);
    out.set(type, i + 4);
    out.set(c.data, i + 8);
    view.setUint32(i + 8 + c.data.length, crc32(type, c.data));
    i += 12 + c.data.length;
  }
  return out;
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Undoes the PNG row filters: one row of `stride` bytes after another. */
function unfilter(raw: Uint8Array, height: number, stride: number, bpp: number): Uint8Array {
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)] as number;
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    const up = dst - stride;
    // One loop per filter type (a test per byte made reading large pictures slow).
    if (type === 0 || (type === 2 && !y)) out.set(raw.subarray(src, src + stride), dst);
    else if (type === 1) {
      out.set(raw.subarray(src, src + bpp), dst);
      for (let x = bpp; x < stride; x++)
        out[dst + x] = (raw[src + x] as number) + (out[dst + x - bpp] as number);
    } else if (type === 2)
      for (let x = 0; x < stride; x++)
        out[dst + x] = (raw[src + x] as number) + (out[up + x] as number);
    else if (type === 3)
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? (out[dst + x - bpp] as number) : 0;
        const b = y ? (out[up + x] as number) : 0;
        out[dst + x] = (raw[src + x] as number) + ((a + b) >> 1);
      }
    else if (type === 4 && y) {
      for (let x = 0; x < bpp && x < stride; x++)
        out[dst + x] = (raw[src + x] as number) + (out[up + x] as number);
      for (let x = bpp; x < stride; x++)
        out[dst + x] =
          (raw[src + x] as number) +
          paeth(out[dst + x - bpp] as number, out[up + x] as number, out[up + x - bpp] as number);
    } else if (type === 4)
      for (let x = 0; x < stride; x++)
        out[dst + x] = (raw[src + x] as number) + (x >= bpp ? (out[dst + x - bpp] as number) : 0);
    else out.set(raw.subarray(src, src + stride), dst);
  }
  return out;
}

/** Filters each row with whichever filter gives the smallest sum (a common heuristic). */
function filter(px: Uint8Array, height: number, stride: number, bpp: number): Uint8Array {
  const out = new Uint8Array(height * (stride + 1));
  // The row and the one above it, each after bpp zeros: what is left of the picture reads as 0.
  const end = bpp + stride;
  let cur = new Uint8Array(end);
  let up = new Uint8Array(end);
  for (let y = 0; y < height; y++) {
    [cur, up] = [up, cur];
    cur.set(px.subarray(y * stride, (y + 1) * stride), bpp);
    let best = 0;
    let bestSum = Number.POSITIVE_INFINITY;
    for (let t = 0; t < 5; t++) {
      const sum = filterSum(t, cur, up, bpp, end, bestSum);
      if (sum < bestSum) {
        bestSum = sum;
        best = t;
      }
    }
    const at = y * (stride + 1) + 1 - bpp;
    out[at + bpp - 1] = best;
    for (let x = bpp; x < end; x++) {
      const a = cur[x - bpp] as number;
      const b = up[x] as number;
      out[at + x] =
        (cur[x] as number) -
        (best === 0
          ? 0
          : best === 1
            ? a
            : best === 2
              ? b
              : best === 3
                ? (a + b) >> 1
                : paeth(a, b, up[x - bpp] as number));
    }
  }
  return out;
}

/** The sum of a row's bytes (as distances from 0) under filter `t`; it stops once past `most`.
 * One loop per filter: a test per byte made writing large pictures slow. */
function filterSum(
  t: number,
  cur: Uint8Array,
  up: Uint8Array,
  bpp: number,
  end: number,
  most: number,
): number {
  let sum = 0;
  const add = (v: number) => (v < 128 ? v : 256 - v);
  if (t === 0) for (let x = bpp; x < end && sum < most; x++) sum += add(cur[x] as number);
  else if (t === 1)
    for (let x = bpp; x < end && sum < most; x++)
      sum += add(((cur[x] as number) - (cur[x - bpp] as number)) & 0xff);
  else if (t === 2)
    for (let x = bpp; x < end && sum < most; x++)
      sum += add(((cur[x] as number) - (up[x] as number)) & 0xff);
  else if (t === 3)
    for (let x = bpp; x < end && sum < most; x++)
      sum += add(
        ((cur[x] as number) - (((cur[x - bpp] as number) + (up[x] as number)) >> 1)) & 0xff,
      );
  else
    for (let x = bpp; x < end && sum < most; x++)
      sum += add(
        ((cur[x] as number) -
          paeth(cur[x - bpp] as number, up[x] as number, up[x - bpp] as number)) &
          0xff,
      );
  return sum;
}

export interface Pixels {
  width: number;
  height: number;
  /** Bytes per pixel (depth below 8 is widened to one byte per sample). */
  bpp: number;
  data: Uint8Array;
}

/**
 * Turns a PNG a quarter turn counter-clockwise (its top to the left, as a landscape page in a
 * printed book). Undefined for an interlaced or unreadable PNG.
 */
export function turnPng(b: Uint8Array): Uint8Array | undefined {
  const list = chunks(b);
  const ihdr = list.find((c) => c.type === "IHDR")?.data;
  if (!ihdr || ihdr.length < 13) return undefined;
  const width = u32(ihdr, 0) >>> 0;
  const height = u32(ihdr, 4) >>> 0;
  const depth = ihdr[8] as number;
  const colour = ihdr[9] as number;
  const interlace = ihdr[12] as number;
  const channels = CHANNELS[colour];
  if (!channels || interlace !== 0 || !width || !height) return undefined;
  const idat = list.filter((c) => c.type === "IDAT");
  const joined = new Uint8Array(idat.reduce((s, c) => s + c.data.length, 0));
  let o = 0;
  for (const c of idat) {
    joined.set(c.data, o);
    o += c.data.length;
  }
  let raw: Uint8Array;
  try {
    raw = unzlibSync(joined);
  } catch {
    return undefined;
  }
  const bitsPerPixel = channels * depth;
  const stride = Math.ceil((width * bitsPerPixel) / 8);
  if (raw.length < height * (stride + 1)) return undefined;
  const filterBpp = Math.max(1, bitsPerPixel >> 3);
  let px = unfilter(raw, height, stride, filterBpp);
  let outDepth = depth;
  const chunkList = list.map((c) => ({ type: c.type, data: c.data }));
  let bpp = bitsPerPixel >> 3;
  if (depth < 8) {
    // Widen to one byte per sample; a grey value is scaled to the 8-bit range.
    const wide = new Uint8Array(width * height);
    const max = (1 << depth) - 1;
    const scale = colour === 0 ? 255 / max : 1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const bit = x * depth;
        const byte = px[y * stride + (bit >> 3)] as number;
        const v = (byte >> (8 - depth - (bit & 7))) & max;
        wide[y * width + x] = Math.round(v * scale);
      }
    px = wide;
    outDepth = 8;
    bpp = 1;
    if (colour === 0) {
      const t = chunkList.find((c) => c.type === "tRNS");
      if (t && t.data.length >= 2) {
        const v = Math.round(u16be(t.data, 0) * scale);
        t.data = new Uint8Array([0, v]);
      }
    }
  }
  // Counter-clockwise: new (x, y) = (y, width - 1 - x) of the old.
  const nw = height;
  const nh = width;
  const out = new Uint8Array(nw * nh * bpp);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * bpp;
      const dst = ((width - 1 - x) * nw + y) * bpp;
      for (let k = 0; k < bpp; k++) out[dst + k] = px[src + k] as number;
    }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, nw);
  view.setUint32(4, nh);
  header[8] = outDepth;
  header[9] = colour;
  const data = zlibSync(filter(out, nh, nw * bpp, bpp), { level: 6 });
  const result: Chunk[] = [];
  let wroteData = false;
  for (const c of chunkList) {
    if (c.type === "IHDR") result.push({ type: "IHDR", data: header });
    else if (c.type === "IDAT") {
      if (!wroteData) result.push({ type: "IDAT", data });
      wroteData = true;
    } else if (c.type === "pHYs" && c.data.length >= 9) {
      // Pixel aspect: x and y swap.
      const p = new Uint8Array(c.data);
      p.set(c.data.subarray(4, 8), 0);
      p.set(c.data.subarray(0, 4), 4);
      result.push({ type: c.type, data: p });
    } else if (c.type !== "tIME" && c.type !== "sBIT") result.push(c);
    // tIME and sBIT are dropped: no longer true of the new file.
  }
  return writeChunks(result);
}

/** A PNG's pixels (for tests): one byte per sample after widening. */
export function readPng(b: Uint8Array): Pixels | undefined {
  const list = chunks(b);
  const ihdr = list.find((c) => c.type === "IHDR")?.data;
  if (!ihdr) return undefined;
  const width = u32(ihdr, 0) >>> 0;
  const height = u32(ihdr, 4) >>> 0;
  const depth = ihdr[8] as number;
  const channels = CHANNELS[ihdr[9] as number] ?? 1;
  const idat = list.filter((c) => c.type === "IDAT").map((c) => c.data);
  const joined = new Uint8Array(idat.reduce((s, c) => s + c.length, 0));
  let o = 0;
  for (const c of idat) {
    joined.set(c, o);
    o += c.length;
  }
  const stride = Math.ceil((width * channels * depth) / 8);
  const data = unfilter(unzlibSync(joined), height, stride, Math.max(1, (channels * depth) >> 3));
  return { width, height, bpp: Math.max(1, (channels * depth) >> 3), data };
}

/** Writes 8-bit pixels as a PNG (for tests and generated images). */
export function writePng(p: Pixels, colour: 0 | 2 | 3 | 4 | 6, palette?: Uint8Array): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, p.width);
  view.setUint32(4, p.height);
  header[8] = 8;
  header[9] = colour;
  const list: Chunk[] = [{ type: "IHDR", data: header }];
  if (palette) list.push({ type: "PLTE", data: palette });
  list.push({ type: "IDAT", data: zlibSync(filter(p.data, p.height, p.width * p.bpp, p.bpp)) });
  list.push({ type: "IEND", data: new Uint8Array(0) });
  return writeChunks(list);
}

/**
 * A PNG as one grey byte per pixel (palette applied, low depths unpacked, 16 bits cut to 8,
 * transparency over white). Undefined for an interlaced or unreadable PNG.
 */
export function readPngGrey(
  b: Uint8Array,
): { width: number; height: number; grey: Uint8Array } | undefined {
  try {
    const list = chunks(b);
    const ihdr = list.find((c) => c.type === "IHDR")?.data;
    if (!ihdr || ihdr.length < 13) return undefined;
    const width = u32(ihdr, 0) >>> 0;
    const height = u32(ihdr, 4) >>> 0;
    const depth = ihdr[8] as number;
    const colour = ihdr[9] as number;
    const channels = CHANNELS[colour];
    if (!channels || ihdr[12] !== 0 || !width || !height) return undefined;
    const plte = list.find((c) => c.type === "PLTE")?.data;
    const trns = list.find((c) => c.type === "tRNS")?.data;
    const idat = list.filter((c) => c.type === "IDAT").map((c) => c.data);
    const joined = new Uint8Array(idat.reduce((s, c) => s + c.length, 0));
    let o = 0;
    for (const c of idat) {
      joined.set(c, o);
      o += c.length;
    }
    const bitsPerPixel = channels * depth;
    const stride = Math.ceil((width * bitsPerPixel) / 8);
    const raw = unfilter(unzlibSync(joined), height, stride, Math.max(1, bitsPerPixel >> 3));
    const grey = new Uint8Array(width * height);
    if (depth === 8 && colour === 0 && !trns) {
      // The common case, row by row.
      for (let y = 0; y < height; y++)
        grey.set(raw.subarray(y * stride, y * stride + width), y * width);
      return { width, height, grey };
    }
    const bytesPerSample = depth === 16 ? 2 : 1;
    const lum = (r: number, g: number, bl: number) => (r * 77 + g * 150 + bl * 29) >> 8;
    const over = (v: number, a: number) => Math.round((v * a + 255 * (255 - a)) / 255);
    for (let y = 0; y < height; y++) {
      const row = y * stride;
      for (let x = 0; x < width; x++) {
        let v: number;
        if (depth < 8) {
          const bit = x * depth;
          const s =
            ((raw[row + (bit >> 3)] as number) >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
          if (colour === 3) {
            const p = plte ? s * 3 : 0;
            v = plte ? lum(plte[p] as number, plte[p + 1] as number, plte[p + 2] as number) : 0;
            if (trns && s < trns.length) v = over(v, trns[s] as number);
          } else v = Math.round((s * 255) / ((1 << depth) - 1));
        } else {
          const at = row + x * channels * bytesPerSample;
          const sample = (i: number) => raw[at + i * bytesPerSample] as number;
          if (colour === 0) v = sample(0);
          else if (colour === 4) v = over(sample(0), sample(1));
          else if (colour === 2) v = lum(sample(0), sample(1), sample(2));
          else if (colour === 6) v = over(lum(sample(0), sample(1), sample(2)), sample(3));
          else {
            const s = sample(0);
            const p = s * 3;
            v = plte ? lum(plte[p] as number, plte[p + 1] as number, plte[p + 2] as number) : 0;
            if (trns && s < trns.length) v = over(v, trns[s] as number);
          }
        }
        grey[y * width + x] = v;
      }
    }
    return { width, height, grey };
  } catch {
    return undefined;
  }
}

/**
 * A PNG as three bytes (red, green, blue) per pixel: palette applied, low depths unpacked, 16
 * bits cut to 8, transparency laid over white (a page's paper). Undefined for an interlaced or
 * unreadable PNG.
 */
export function readPngRgb(
  b: Uint8Array,
): { width: number; height: number; rgb: Uint8Array } | undefined {
  try {
    const list = chunks(b);
    const ihdr = list.find((c) => c.type === "IHDR")?.data;
    if (!ihdr || ihdr.length < 13) return undefined;
    const width = u32(ihdr, 0) >>> 0;
    const height = u32(ihdr, 4) >>> 0;
    const depth = ihdr[8] as number;
    const colour = ihdr[9] as number;
    const channels = CHANNELS[colour];
    if (!channels || ihdr[12] !== 0 || !width || !height) return undefined;
    const plte = list.find((c) => c.type === "PLTE")?.data;
    const trns = list.find((c) => c.type === "tRNS")?.data;
    const idat = list.filter((c) => c.type === "IDAT").map((c) => c.data);
    const joined = new Uint8Array(idat.reduce((s, c) => s + c.length, 0));
    let o = 0;
    for (const c of idat) {
      joined.set(c, o);
      o += c.length;
    }
    const bitsPerPixel = channels * depth;
    const stride = Math.ceil((width * bitsPerPixel) / 8);
    const raw = unfilter(unzlibSync(joined), height, stride, Math.max(1, bitsPerPixel >> 3));
    if (raw.length < height * stride) return undefined;
    const rgb = new Uint8Array(width * height * 3);
    const over = (v: number, a: number) => Math.round((v * a + 255 * (255 - a)) / 255);
    if (depth === 8 && (colour === 2 || colour === 6) && !trns) {
      // The common cases, without a call per sample.
      for (let y = 0; y < height; y++) {
        let at = y * stride;
        let i = y * width * 3;
        for (let x = 0; x < width; x++, i += 3) {
          const r = raw[at] as number;
          const g = raw[at + 1] as number;
          const bl = raw[at + 2] as number;
          const a = colour === 6 ? (raw[at + 3] as number) : 255;
          at += channels;
          if (a === 255) {
            rgb[i] = r;
            rgb[i + 1] = g;
            rgb[i + 2] = bl;
          } else {
            rgb[i] = over(r, a);
            rgb[i + 1] = over(g, a);
            rgb[i + 2] = over(bl, a);
          }
        }
      }
      return { width, height, rgb };
    }
    const bytesPerSample = depth === 16 ? 2 : 1;
    // A grey or truecolour image's single transparent colour (tRNS), as 8-bit samples.
    const key =
      trns && colour === 0 && trns.length >= 2
        ? [u16be(trns, 0)]
        : trns && colour === 2 && trns.length >= 6
          ? [u16be(trns, 0), u16be(trns, 2), u16be(trns, 4)]
          : undefined;
    for (let y = 0; y < height; y++) {
      const row = y * stride;
      for (let x = 0; x < width; x++) {
        let r: number;
        let g: number;
        let bl: number;
        let a = 255;
        if (depth < 8) {
          const bit = x * depth;
          const s =
            ((raw[row + (bit >> 3)] as number) >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
          if (colour === 3) {
            const p = s * 3;
            r = plte ? (plte[p] as number) : 0;
            g = plte ? (plte[p + 1] as number) : 0;
            bl = plte ? (plte[p + 2] as number) : 0;
            if (trns && s < trns.length) a = trns[s] as number;
          } else {
            r = g = bl = Math.round((s * 255) / ((1 << depth) - 1));
            if (key && s === key[0]) a = 0;
          }
        } else {
          const at = row + x * channels * bytesPerSample;
          const sample = (i: number) => raw[at + i * bytesPerSample] as number;
          const full = (i: number) =>
            depth === 16
              ? ((raw[at + i * 2] as number) << 8) | (raw[at + i * 2 + 1] as number)
              : (raw[at + i] as number);
          if (colour === 0 || colour === 4) {
            r = g = bl = sample(0);
            if (colour === 4) a = sample(1);
            else if (key && full(0) === key[0]) a = 0;
          } else if (colour === 2 || colour === 6) {
            r = sample(0);
            g = sample(1);
            bl = sample(2);
            if (colour === 6) a = sample(3);
            else if (key && full(0) === key[0] && full(1) === key[1] && full(2) === key[2]) a = 0;
          } else {
            const s = sample(0);
            const p = s * 3;
            r = plte ? (plte[p] as number) : 0;
            g = plte ? (plte[p + 1] as number) : 0;
            bl = plte ? (plte[p + 2] as number) : 0;
            if (trns && s < trns.length) a = trns[s] as number;
          }
        }
        const i = (y * width + x) * 3;
        rgb[i] = a === 255 ? r : over(r, a);
        rgb[i + 1] = a === 255 ? g : over(g, a);
        rgb[i + 2] = a === 255 ? bl : over(bl, a);
      }
    }
    return { width, height, rgb };
  } catch {
    return undefined;
  }
}
