// Lossless WebP (the "VP8L" chunk) to RGBA, written from the format's specification (RFC 9649).
// The WebP package this converter uses for lossy pictures reads about half of real lossless ones
// wrongly (coloured noise), and says nothing (W-1920).

import type { Rgba } from "./codec.ts";

/** Order in which the lengths of the length code are stored. */
const LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
/** Literals and lengths of the first alphabet, before the colour cache's entries. */
const LITERALS = 256;
const LENGTHS = 24;
const DISTANCES = 40;
/** Bits that one table look-up reads; longer codes go on bit by bit. */
const ROOT = 8;
const MAX_CODE = 15;

/** The first 120 distance codes: pixels near the current one, as [columns back, rows up]. */
const NEAR = (
  "01 10 11 -11 02 20 12 -12 21 -21 22 -22 03 30 13 -13 31 -31 23 -23 32 -32 04 40 14 -14 41 -41 " +
  "33 -33 24 -24 42 -42 05 34 -34 43 -43 50 15 -15 51 -51 25 -25 52 -52 44 -44 35 -35 53 -53 06 " +
  "60 16 -16 61 -61 26 -26 62 -62 45 -45 54 -54 36 -36 63 -63 07 70 17 -17 55 -55 71 -71 46 -46 " +
  "64 -64 27 -27 72 -72 37 -37 73 -73 56 -56 65 -65 80 47 -47 74 -74 81 82 66 -66 83 57 -57 75 " +
  "-75 84 67 -67 76 -76 85 77 -77 86 87"
)
  .split(" ")
  .map((s) => [Number(s.slice(0, -1)), Number(s.slice(-1))] as const);

class Bits {
  private readonly data: Uint8Array;
  private at: number;
  private acc = 0;
  private n = 0;
  constructor(data: Uint8Array, start: number) {
    this.data = data;
    this.at = start;
  }
  /** At least 16 bits ready; zeros past the end, for a few bytes. */
  private fill(): void {
    while (this.n <= 16) {
      if (this.at > this.data.length + 8) throw new Error("WebP data ends early");
      this.acc |= (this.data[this.at++] ?? 0) << this.n;
      this.n += 8;
    }
  }
  read(count: number): number {
    if (count > 16) {
      const low = this.read(16);
      return low | (this.read(count - 16) << 16);
    }
    if (this.n < count) this.fill();
    const v = this.acc & ((1 << count) - 1);
    this.acc >>>= count;
    this.n -= count;
    return v;
  }
  /** Whether more was read than there is: the file is cut off. */
  get overrun(): boolean {
    return this.at * 8 - this.n > this.data.length * 8;
  }
  symbol(code: Code): number {
    if (code.only >= 0) return code.only;
    if (this.n < MAX_CODE) this.fill();
    const hit = code.table[this.acc & ((1 << ROOT) - 1)] as number;
    if (hit) {
      const len = hit & 15;
      this.acc >>>= len;
      this.n -= len;
      return hit >>> 4;
    }
    // A canonical code: the first code of each length, and how many there are.
    let value = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= MAX_CODE; len++) {
      value |= (this.acc >>> (len - 1)) & 1;
      const count = code.counts[len] as number;
      if (value - first < count) {
        this.acc >>>= len;
        this.n -= len;
        return code.sorted[index + value - first] as number;
      }
      index += count;
      first = (first + count) << 1;
      value <<= 1;
    }
    throw new Error("bad code in WebP data");
  }
}

interface Code {
  /** The symbol of a code with only one, which takes no bits; else -1. */
  only: number;
  /** By the next ROOT bits: symbol << 4 | length, or 0 for a longer code. */
  table: Uint16Array;
  counts: Uint16Array;
  sorted: Uint16Array;
}

function codeOf(lengths: Uint8Array): Code {
  const counts = new Uint16Array(MAX_CODE + 1);
  for (const l of lengths) if (l) counts[l] = (counts[l] as number) + 1;
  const start = new Uint16Array(MAX_CODE + 2);
  let left = 1;
  for (let l = 1; l <= MAX_CODE; l++) {
    left = left * 2 - (counts[l] as number);
    if (left < 0) throw new Error("bad code lengths in WebP data");
    start[l + 1] = (start[l] as number) + (counts[l] as number);
  }
  const used = start[MAX_CODE + 1] as number;
  const sorted = new Uint16Array(used);
  for (let s = 0; s < lengths.length; s++) {
    const l = lengths[s] as number;
    if (l) {
      sorted[start[l] as number] = s;
      start[l] = (start[l] as number) + 1;
    }
  }
  if (used <= 1)
    return { only: sorted[0] ?? 0, table: new Uint16Array(0), counts, sorted: new Uint16Array(0) };
  if (left) throw new Error("incomplete code in WebP data");
  const table = new Uint16Array(1 << ROOT);
  let value = 0;
  let index = 0;
  for (let l = 1; l <= ROOT; l++) {
    for (let i = counts[l] as number; i > 0; i--, value++) {
      let reversed = 0;
      for (let b = 0; b < l; b++) reversed |= ((value >> b) & 1) << (l - 1 - b);
      const entry = ((sorted[index++] as number) << 4) | l;
      for (let k = reversed; k < table.length; k += 1 << l) table[k] = entry;
    }
    value <<= 1;
  }
  return { only: -1, table, counts, sorted };
}

function readCode(bits: Bits, size: number): Code {
  const lengths = new Uint8Array(size);
  if (bits.read(1)) {
    const two = bits.read(1);
    const symbols = [bits.read(bits.read(1) ? 8 : 1)];
    if (two) symbols.push(bits.read(8));
    for (const s of symbols) {
      if (s >= size) throw new Error("bad symbol in WebP data");
      lengths[s] = 1;
    }
    return codeOf(lengths);
  }
  const forLengths = new Uint8Array(LENGTH_ORDER.length);
  const stored = 4 + bits.read(4);
  for (let i = 0; i < stored; i++) forLengths[LENGTH_ORDER[i] as number] = bits.read(3);
  const lengthCode = codeOf(forLengths);
  let left = bits.read(1) ? 2 + bits.read(2 + 2 * bits.read(3)) : size;
  let previous = 8;
  for (let i = 0; i < size && left-- > 0; ) {
    const l = bits.symbol(lengthCode);
    if (l < 16) {
      lengths[i++] = l;
      if (l) previous = l;
      continue;
    }
    const run = l === 16 ? 3 + bits.read(2) : l === 17 ? 3 + bits.read(3) : 11 + bits.read(7);
    if (i + run > size) throw new Error("bad code lengths in WebP data");
    if (l === 16) lengths.fill(previous, i, i + run);
    i += run;
  }
  return codeOf(lengths);
}

/** A length or distance: a prefix symbol and the extra bits after it. */
function lengthAt(bits: Bits, symbol: number): number {
  if (symbol < 4) return symbol + 1;
  const extra = (symbol - 2) >> 1;
  return ((2 + (symbol & 1)) << extra) + bits.read(extra) + 1;
}

const blocks = (size: number, bits: number) => (size + (1 << bits) - 1) >> bits;

/** One picture of the stream (the pixels, or the data of a transform) as ARGB. */
function readPixels(bits: Bits, w: number, h: number, main: boolean): Uint32Array {
  const cacheBits = bits.read(1) ? bits.read(4) : 0;
  if (cacheBits > 11) throw new Error("bad colour cache in WebP data");
  const cache = new Uint32Array(cacheBits ? 1 << cacheBits : 0);
  let groupBits = 0;
  let groupOf: Uint32Array | undefined;
  let groupCount = 1;
  if (main && bits.read(1)) {
    groupBits = 2 + bits.read(3);
    groupOf = readPixels(bits, blocks(w, groupBits), blocks(h, groupBits), false);
    for (let i = 0; i < groupOf.length; i++) {
      const g = ((groupOf[i] as number) >>> 8) & 0xffff;
      groupOf[i] = g;
      if (g >= groupCount) groupCount = g + 1;
    }
  }
  const groups: Code[][] = [];
  for (let g = 0; g < groupCount; g++)
    groups.push(
      [LITERALS + LENGTHS + cache.length, LITERALS, LITERALS, LITERALS, DISTANCES].map((n) =>
        readCode(bits, n),
      ),
    );

  const out = new Uint32Array(w * h);
  const across = blocks(w, groupBits);
  const mask = (1 << groupBits) - 1;
  let group = groups[0] as Code[];
  let cached = 0;
  /** Puts the pixels written since the last call in the colour cache. */
  const remember = (to: number) => {
    if (cache.length)
      for (; cached < to; cached++) {
        const p = out[cached] as number;
        cache[Math.imul(p, 0x1e35a7bd) >>> (32 - cacheBits)] = p;
      }
  };
  for (let at = 0, x = 0, y = 0; at < out.length; ) {
    if (groupOf && (x & mask) === 0)
      group = groups[groupOf[(y >> groupBits) * across + (x >> groupBits)] as number] as Code[];
    const s = bits.symbol(group[0] as Code);
    if (s >= LITERALS && s < LITERALS + LENGTHS) {
      const length = lengthAt(bits, s - LITERALS);
      const d = lengthAt(bits, bits.symbol(group[4] as Code));
      const near = NEAR[d - 1];
      const back = near ? Math.max(1, near[0] + near[1] * w) : d - NEAR.length;
      if (back > at || at + length > out.length) throw new Error("bad copy in WebP data");
      for (let i = 0; i < length; i++) out[at + i] = out[at + i - back] as number;
      at += length;
      x += length;
      while (x >= w) {
        x -= w;
        y++;
      }
      if (groupOf && at < out.length)
        group = groups[groupOf[(y >> groupBits) * across + (x >> groupBits)] as number] as Code[];
      continue;
    }
    if (s < LITERALS) {
      const red = bits.symbol(group[1] as Code);
      const blue = bits.symbol(group[2] as Code);
      const alpha = bits.symbol(group[3] as Code);
      out[at] = (alpha << 24) | (red << 16) | (s << 8) | blue;
    } else {
      remember(at);
      out[at] = cache[s - LITERALS - LENGTHS] as number;
    }
    at++;
    if (++x === w) {
      x = 0;
      y++;
    }
  }
  return out;
}

/** Two pixels added, each channel on its own. */
const add = (a: number, b: number) =>
  (((a & 0xff00ff00) + (b & 0xff00ff00)) & 0xff00ff00) |
  (((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff);
const average = (a: number, b: number) => (((a ^ b) & 0xfefefefe) >>> 1) + (a & b);
const clamp = (v: number) => Math.max(0, Math.min(255, v));

/** `one` worked out for each channel of three pixels. */
function channels(
  a: number,
  b: number,
  c: number,
  one: (a: number, b: number, c: number) => number,
): number {
  let out = 0;
  for (let s = 0; s < 32; s += 8)
    out |= clamp(one((a >>> s) & 255, (b >>> s) & 255, (c >>> s) & 255)) << s;
  return out;
}

/** The left or the upper pixel: the one nearer to left + upper - upper left. */
function select(left: number, up: number, corner: number): number {
  let toLeft = 0;
  let toUp = 0;
  for (let s = 0; s < 32; s += 8) {
    const c = (corner >>> s) & 255;
    toLeft += Math.abs(((up >>> s) & 255) - c);
    toUp += Math.abs(((left >>> s) & 255) - c);
  }
  return toLeft < toUp ? left : up;
}

function predict(mode: number, l: number, t: number, tr: number, tl: number): number {
  switch (mode) {
    case 1:
      return l;
    case 2:
      return t;
    case 3:
      return tr;
    case 4:
      return tl;
    case 5:
      return average(average(l, tr), t);
    case 6:
      return average(l, tl);
    case 7:
      return average(l, t);
    case 8:
      return average(tl, t);
    case 9:
      return average(t, tr);
    case 10:
      return average(average(l, tl), average(t, tr));
    case 11:
      return select(l, t, tl);
    case 12:
      return channels(l, t, tl, (a, b, c) => a + b - c);
    case 13:
      return channels(average(l, t), tl, 0, (a, b) => a + Math.trunc((a - b) / 2));
    default:
      return 0xff000000;
  }
}

function undoPredictor(px: Uint32Array, w: number, size: number, modes: Uint32Array): void {
  const across = blocks(w, size);
  for (let i = 0; i < px.length; i++) {
    const x = i % w;
    const y = (i - x) / w;
    let p: number;
    if (!y) p = x ? (px[i - 1] as number) : 0xff000000;
    else if (!x) p = px[i - w] as number;
    else {
      const mode = ((modes[(y >> size) * across + (x >> size)] as number) >>> 8) & 15;
      p = predict(
        mode,
        px[i - 1] as number,
        px[i - w] as number,
        px[i - w + 1] as number,
        px[i - w - 1] as number,
      );
    }
    px[i] = add(px[i] as number, p);
  }
}

function undoColour(px: Uint32Array, w: number, size: number, factors: Uint32Array): void {
  const across = blocks(w, size);
  const delta = (factor: number, c: number) => (((factor << 24) >> 24) * ((c << 24) >> 24)) >> 5;
  for (let i = 0; i < px.length; i++) {
    const x = i % w;
    const f = factors[(((i - x) / w) >> size) * across + (x >> size)] as number;
    const p = px[i] as number;
    const green = p >>> 8;
    const red = ((p >>> 16) + delta(f, green)) & 255;
    const blue = (p + delta(f >>> 8, green) + delta(f >>> 16, red)) & 255;
    px[i] = (p & 0xff00ff00) | (red << 16) | blue;
  }
}

function undoGreen(px: Uint32Array): void {
  for (let i = 0; i < px.length; i++) {
    const p = px[i] as number;
    const g = (p >>> 8) & 255;
    px[i] = (p & 0xff00ff00) | (((p & 0x00ff00ff) + ((g << 16) | g)) & 0x00ff00ff);
  }
}

/** Pixels that are places in a palette, several to a pixel when the palette is small. */
function undoPalette(px: Uint32Array, w: number, h: number, pack: number, palette: Uint32Array) {
  if (!pack) {
    for (let i = 0; i < px.length; i++) px[i] = palette[((px[i] as number) >>> 8) & 255] ?? 0;
    return px;
  }
  const out = new Uint32Array(w * h);
  const across = blocks(w, pack);
  const each = 8 >> pack;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (px[y * across + (x >> pack)] as number) >>> 8;
      const place = (p >>> ((x & ((1 << pack) - 1)) * each)) & ((1 << each) - 1);
      out[y * w + x] = palette[place] ?? 0;
    }
  return out;
}

type Undo = (px: Uint32Array) => Uint32Array;

/** The pixels of a "VP8L" chunk's data; throws when it is damaged. */
export function decodeLossless(data: Uint8Array, maxPixels: number): Rgba {
  if (data[0] !== 0x2f) throw new Error("not lossless WebP data");
  const bits = new Bits(data, 1);
  const w = bits.read(14) + 1;
  const h = bits.read(14) + 1;
  if (w * h > maxPixels) throw new Error(`WebP ${w}x${h}`);
  // Whether alpha is used (only a hint), and the version.
  bits.read(1);
  if (bits.read(3)) throw new Error("unknown version of WebP data");

  const undo: Undo[] = [];
  const seen = new Set<number>();
  let stored = w;
  while (bits.read(1)) {
    const kind = bits.read(2);
    if (seen.has(kind)) throw new Error("repeated transform in WebP data");
    seen.add(kind);
    const width = stored;
    if (kind === 2) {
      undo.push((px) => {
        undoGreen(px);
        return px;
      });
    } else if (kind === 3) {
      const size = bits.read(8) + 1;
      const palette = readPixels(bits, size, 1, false);
      for (let i = 1; i < size; i++)
        palette[i] = add(palette[i] as number, palette[i - 1] as number);
      const pack = size <= 2 ? 3 : size <= 4 ? 2 : size <= 16 ? 1 : 0;
      stored = blocks(width, pack);
      undo.push((px) => undoPalette(px, width, h, pack, palette));
    } else {
      const size = bits.read(3) + 2;
      const table = readPixels(bits, blocks(width, size), blocks(h, size), false);
      undo.push((px) => {
        (kind === 0 ? undoPredictor : undoColour)(px, width, size, table);
        return px;
      });
    }
  }
  let px = readPixels(bits, stored, h, true);
  if (bits.overrun) throw new Error("WebP data ends early");
  for (const step of undo.reverse()) px = step(px);

  // ARGB numbers to RGBA bytes, in the same memory.
  const out = new Uint8Array(px.buffer);
  for (let i = 0; i < px.length; i++) {
    const p = px[i] as number;
    const o = i * 4;
    out[o] = p >>> 16;
    out[o + 1] = p >>> 8;
    out[o + 2] = p;
    out[o + 3] = p >>> 24;
  }
  return { width: w, height: h, data: out };
}
