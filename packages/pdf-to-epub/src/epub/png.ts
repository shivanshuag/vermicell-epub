// A small PNG encoder and RGBA helpers, so images can be re-encoded (W-80) and regions rendered
// to pixels (W-65, W-82) can be written without any platform encoder.

import { zlibSync } from "fflate";
import { crc32 } from "./zip.ts";

/**
 * W-1257 (new in WP-CM): the same pixels are compressed once. A conversion's second pass (W-450)
 * writes most of its pictures again, in the first pass's order, so the first PNGs made are kept
 * with the pixels they came from while the two stay under the cap; pixels equal, byte for byte,
 * to kept ones get a copy of that PNG. Compression is deterministic, so the bytes are the same
 * either way. The memory is one pool for the process: each running conversion asks for its
 * share of `cacheBytes` (`keepPngs`), the pool's cap is the largest share asked for, so two
 * conversions at once never hold more than one share, and it is emptied when the last one ends.
 */
const memo = new Map<string, { data: Uint8Array; png: Uint8Array }[]>();
let memoBytes = 0;
const asked: number[] = [];
let memoCap = 0;

/** Bytes of pixels and PNGs the memory holds now (for tests). */
export function keptPngBytes(): number {
  return memoBytes;
}

/** A conversion starts: its share of the PNG memory. Call `done` when it ends. */
export function keepPngs(bytes: number): { done: () => void } {
  asked.push(bytes);
  memoCap = Math.max(...asked);
  let ended = false;
  return {
    done() {
      if (ended) return;
      ended = true;
      asked.splice(asked.indexOf(bytes), 1);
      memoCap = asked.length ? Math.max(...asked) : 0;
      if (!asked.length || memoBytes > memoCap) {
        memo.clear();
        memoBytes = 0;
      }
    },
  };
}

function hashPixels(data: Uint8ClampedArray | Uint8Array): number {
  let h = 2166136261;
  // A pixel at a time where the memory allows it: a hash only finds pixels to compare.
  const whole = data.byteOffset % 4 === 0 && data.length % 4 === 0;
  const parts = whole ? new Uint32Array(data.buffer, data.byteOffset, data.length / 4) : data;
  const n = parts.length;
  for (let i = 0; i < n; i++) h = Math.imul(h ^ (parts[i] as number), 16777619);
  return h >>> 0;
}

function samePixels(a: Uint8Array, b: Uint8ClampedArray | Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Encodes 8-bit RGBA pixels as a PNG. Fully opaque images are written as RGB (smaller). */
export function encodePng(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  if (memoCap <= 0) return compressPng(data, width, height);
  const key = `${width}x${height}:${data.length}:${hashPixels(data)}`;
  const hit = memo.get(key)?.find((m) => samePixels(m.data, data));
  if (hit) return hit.png.slice();
  const png = compressPng(data, width, height);
  const bytes = data.length + png.length;
  if (memoBytes + bytes <= memoCap) {
    const kept = memo.get(key) ?? [];
    kept.push({ data: new Uint8Array(data), png: png.slice() });
    memo.set(key, kept);
    memoBytes += bytes;
  }
  return png;
}

function compressPng(data: Uint8ClampedArray | Uint8Array, width: number, height: number) {
  let opaque = true;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) {
      opaque = false;
      break;
    }
  }
  const channels = opaque ? 3 : 4;
  const stride = width * channels + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    let o = y * stride;
    raw[o++] = 0; // filter: none
    let s = y * width * 4;
    for (let x = 0; x < width; x++, s += 4) {
      raw[o++] = data[s] ?? 0;
      raw[o++] = data[s + 1] ?? 0;
      raw[o++] = data[s + 2] ?? 0;
      if (!opaque) raw[o++] = data[s + 3] ?? 0;
    }
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, opaque ? 2 : 6, 0, 0, 0], 8);
  const chunks = [
    chunk("IHDR", ihdr),
    chunk("IDAT", zlibSync(raw, { level: 6 })),
    chunk("IEND", new Uint8Array()),
  ];
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  const out = new Uint8Array(sig.length + chunks.reduce((n, c) => n + c.length, 0));
  out.set(sig);
  let offset = sig.length;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Pixel size of a PNG or JPEG, read from its header; undefined for anything else. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return undefined;
      const marker = bytes[at + 1] ?? 0;
      const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
      // SOF0…SOF15, except DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return {
          height: ((bytes[at + 5] ?? 0) << 8) | (bytes[at + 6] ?? 0),
          width: ((bytes[at + 7] ?? 0) << 8) | (bytes[at + 8] ?? 0),
        };
      }
      at += 2 + length;
    }
  }
  return undefined;
}

/** Box-filter downscale of RGBA pixels so the long side is at most `maxSide` (W-80). */
export function downscaleRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  maxSide: number,
): { data: Uint8ClampedArray; width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxSide) return { data, width, height };
  const f = long / maxSide;
  const w = Math.max(1, Math.round(width / f));
  const h = Math.max(1, Math.round(height / f));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const s = (yy * width + xx) * 4;
          r += data[s] ?? 0;
          g += data[s + 1] ?? 0;
          b += data[s + 2] ?? 0;
          a += data[s + 3] ?? 0;
          n++;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = a / n;
    }
  }
  return { data: out, width: w, height: h };
}
