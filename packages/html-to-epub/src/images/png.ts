// A small PNG decoder and encoder on fflate's zlib (pure JS, so Node and browsers give the
// same bytes). Decodes every colour type and bit depth, palettes, tRNS and Adam7.

import { unzlibSync, zlibSync } from "fflate";

export interface Rgba {
  width: number;
  height: number;
  /** RGBA, 8 bits per channel. */
  data: Uint8Array;
}

const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function decodePng(b: Uint8Array): Rgba {
  for (let i = 0; i < 8; i++) if (b[i] !== SIG[i]) throw new Error("not a PNG");
  let pos = 8;
  let width = 0;
  let height = 0;
  let depth = 8;
  let colour = 0;
  let interlace = 0;
  let palette: Uint8Array | undefined;
  let trns: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (pos + 8 <= b.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(
      b[pos + 4] ?? 0,
      b[pos + 5] ?? 0,
      b[pos + 6] ?? 0,
      b[pos + 7] ?? 0,
    );
    const data = b.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      depth = data[8] ?? 8;
      colour = data[9] ?? 0;
      interlace = data[12] ?? 0;
    } else if (type === "PLTE") palette = data;
    else if (type === "tRNS") trns = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (!width || !height || width * height > 80_000_000) throw new Error("bad PNG size");
  const total = idat.reduce((n, d) => n + d.length, 0);
  const z = new Uint8Array(total);
  let o = 0;
  for (const d of idat) {
    z.set(d, o);
    o += d.length;
  }
  const raw = unzlibSync(z);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour as 0 | 2 | 3 | 4 | 6];
  if (!channels) throw new Error("bad PNG colour type");
  const bpp = Math.max(1, (channels * depth) >> 3);
  const out = new Uint8Array(width * height * 4);

  const passes =
    interlace === 1
      ? [
          [0, 0, 8, 8],
          [4, 0, 8, 8],
          [0, 4, 4, 8],
          [2, 0, 4, 4],
          [0, 2, 2, 4],
          [1, 0, 2, 2],
          [0, 1, 1, 2],
        ]
      : [[0, 0, 1, 1]];
  let rp = 0;
  for (const [x0, y0, dx, dy] of passes as Array<[number, number, number, number]>) {
    const pw = Math.ceil((width - x0) / dx);
    const ph = Math.ceil((height - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * channels * depth) / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const filter = raw[rp++] ?? 0;
      const line = raw.slice(rp, rp + stride);
      rp += stride;
      unfilter(filter, line, prev, bpp);
      for (let x = 0; x < pw; x++)
        writePixel(out, (y0 + y * dy) * width + x0 + x * dx, line, x, colour, depth, palette, trns);
      prev = line;
    }
  }
  return { width, height, data: out };
}

function unfilter(f: number, line: Uint8Array, prev: Uint8Array, bpp: number): void {
  const n = line.length;
  switch (f) {
    case 1:
      for (let i = bpp; i < n; i++) line[i] = ((line[i] ?? 0) + (line[i - bpp] ?? 0)) & 255;
      break;
    case 2:
      for (let i = 0; i < n; i++) line[i] = ((line[i] ?? 0) + (prev[i] ?? 0)) & 255;
      break;
    case 3:
      for (let i = 0; i < n; i++)
        line[i] =
          ((line[i] ?? 0) + (((i >= bpp ? (line[i - bpp] ?? 0) : 0) + (prev[i] ?? 0)) >> 1)) & 255;
      break;
    case 4:
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? (line[i - bpp] ?? 0) : 0;
        const b = prev[i] ?? 0;
        const c = i >= bpp ? (prev[i - bpp] ?? 0) : 0;
        line[i] = ((line[i] ?? 0) + paeth(a, b, c)) & 255;
      }
      break;
  }
}

/**
 * One row through PNG filter `f` into `out`; returns the sum of absolute values, or a sum at
 * least `stop` as soon as it gets there (the rest of `out` is then unset).
 */
function filterRow(
  f: number,
  line: Uint8Array,
  prev: Uint8Array,
  bpp: number,
  out: Uint8Array,
  stop: number,
): number {
  let sum = 0;
  const n = line.length;
  for (let i = 0; i < n; i++) {
    const x = line[i] as number;
    let v: number;
    if (f === 0) v = x;
    else if (f === 2) v = (x - (prev[i] as number)) & 255;
    else {
      const a = i >= bpp ? (line[i - bpp] as number) : 0;
      if (f === 1) v = (x - a) & 255;
      else if (f === 3) v = (x - ((a + (prev[i] as number)) >> 1)) & 255;
      else v = (x - paeth(a, prev[i] as number, i >= bpp ? (prev[i - bpp] as number) : 0)) & 255;
    }
    out[i] = v;
    sum += v < 128 ? v : 256 - v;
    if (sum >= stop) return sum;
  }
  return sum;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function sample(line: Uint8Array, index: number, depth: number): number {
  if (depth === 8) return line[index] ?? 0;
  if (depth === 16) return line[index * 2] ?? 0; // high byte
  const perByte = 8 / depth;
  const byte = line[Math.floor(index / perByte)] ?? 0;
  const shift = 8 - depth * ((index % perByte) + 1);
  return (byte >> shift) & ((1 << depth) - 1);
}

function writePixel(
  out: Uint8Array,
  p: number,
  line: Uint8Array,
  x: number,
  colour: number,
  depth: number,
  palette?: Uint8Array,
  trns?: Uint8Array,
): void {
  const o = p * 4;
  const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
  const raw16 = (i: number) =>
    depth === 16 ? ((line[i * 2] ?? 0) << 8) | (line[i * 2 + 1] ?? 0) : sample(line, i, depth);
  switch (colour) {
    case 0: {
      const v = sample(line, x, depth);
      const g = Math.round(v * scale);
      out[o] = out[o + 1] = out[o + 2] = g;
      const t = trns && trns.length >= 2 ? ((trns[0] ?? 0) << 8) | (trns[1] ?? 0) : -1;
      out[o + 3] = t >= 0 && raw16(x) === t ? 0 : 255;
      break;
    }
    case 2: {
      for (let c = 0; c < 3; c++) out[o + c] = sample(line, x * 3 + c, depth);
      let a = 255;
      if (trns && trns.length >= 6) {
        const r = raw16(x * 3);
        const g = raw16(x * 3 + 1);
        const b = raw16(x * 3 + 2);
        if (
          r === (((trns[0] ?? 0) << 8) | (trns[1] ?? 0)) &&
          g === (((trns[2] ?? 0) << 8) | (trns[3] ?? 0)) &&
          b === (((trns[4] ?? 0) << 8) | (trns[5] ?? 0))
        )
          a = 0;
      }
      out[o + 3] = a;
      break;
    }
    case 3: {
      const i = sample(line, x, depth);
      out[o] = palette?.[i * 3] ?? 0;
      out[o + 1] = palette?.[i * 3 + 1] ?? 0;
      out[o + 2] = palette?.[i * 3 + 2] ?? 0;
      out[o + 3] = trns && i < trns.length ? (trns[i] ?? 255) : 255;
      break;
    }
    case 4: {
      const g = sample(line, x * 2, depth);
      out[o] = out[o + 1] = out[o + 2] = g;
      out[o + 3] = sample(line, x * 2 + 1, depth);
      break;
    }
    case 6:
      for (let c = 0; c < 4; c++) out[o + c] = sample(line, x * 4 + c, depth);
      break;
  }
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

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = (CRC[(c ^ (bytes[i] ?? 0)) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Encodes RGBA as an 8-bit PNG: RGB when fully opaque, greyscale when also grey. `level` is
 * the deflate effort: 9 (smallest) by default; 6 is about three times faster for a few per cent
 * more bytes, which pays on large drawn pictures.
 */
export function encodePng(img: Rgba, level: 6 | 9 = 9): Uint8Array {
  const { width, height, data } = img;
  let opaque = true;
  let grey = true;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) opaque = false;
    if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) grey = false;
    if (!opaque && !grey) break;
  }
  const channels = grey ? (opaque ? 1 : 2) : opaque ? 3 : 4;
  const colour = grey ? (opaque ? 0 : 4) : opaque ? 2 : 6;
  const stride = width * channels;
  const raw = new Uint8Array((stride + 1) * height);
  const line = new Uint8Array(stride);
  let prev = new Uint8Array(stride);
  const cand = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const d = x * channels;
      if (grey) {
        line[d] = data[s] ?? 0;
        if (!opaque) line[d + 1] = data[s + 3] ?? 0;
      } else {
        line[d] = data[s] ?? 0;
        line[d + 1] = data[s + 1] ?? 0;
        line[d + 2] = data[s + 2] ?? 0;
        if (!opaque) line[d + 3] = data[s + 3] ?? 0;
      }
    }
    // Pick the filter with the smallest sum of absolute values (the usual heuristic; the first
    // on a tie). A filter stops once its sum reaches the best so far: it cannot win.
    let bestSum = Number.POSITIVE_INFINITY;
    const row = y * (stride + 1);
    for (let f = 0; f < 5; f++) {
      const sum = filterRow(f, line, prev, channels, cand, bestSum);
      if (sum < bestSum) {
        bestSum = sum;
        raw[row] = f;
        raw.set(cand, row + 1);
      }
    }
    prev = line.slice();
  }
  const idat = zlibSync(raw, { level });
  const chunks: Array<[string, Uint8Array]> = [];
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = colour;
  chunks.push(["IHDR", ihdr], ["IDAT", idat], ["IEND", new Uint8Array(0)]);
  const size = 8 + chunks.reduce((n, [, d]) => n + 12 + d.length, 0);
  const out = new Uint8Array(size);
  out.set(SIG, 0);
  let o = 8;
  const ov = new DataView(out.buffer);
  for (const [type, d] of chunks) {
    ov.setUint32(o, d.length);
    for (let i = 0; i < 4; i++) out[o + 4 + i] = type.charCodeAt(i);
    out.set(d, o + 8);
    ov.setUint32(o + 8 + d.length, crc32(out, o + 4, o + 8 + d.length));
    o += 12 + d.length;
  }
  return out;
}
