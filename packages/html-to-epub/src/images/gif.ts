// Decodes the first frame of a GIF to RGBA, for GIFs too big to keep as they are (animations
// mostly): the frame is then downscaled and stored as PNG or JPEG like any other image.

import type { Rgba } from "./png.ts";

export function decodeGifFirstFrame(b: Uint8Array): Rgba {
  if (b.length < 13 || String.fromCharCode(b[0] ?? 0, b[1] ?? 0, b[2] ?? 0) !== "GIF")
    throw new Error("not a GIF");
  const u16 = (o: number) => (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
  const width = u16(6);
  const height = u16(8);
  if (!width || !height || width * height > 40_000_000) throw new Error("bad GIF size");
  const flags = b[10] ?? 0;
  let p = 13;
  let global: Uint8Array | undefined;
  if (flags & 0x80) {
    const n = 3 * (1 << ((flags & 7) + 1));
    global = b.subarray(p, p + n);
    p += n;
  }
  let transparent = -1;
  while (p < b.length) {
    const block = b[p++];
    if (block === 0x21) {
      const label = b[p++];
      if (label === 0xf9 && (b[p] ?? 0) >= 4) {
        if ((b[p + 1] ?? 0) & 1) transparent = b[p + 4] ?? -1;
      }
      // Skip the extension's sub-blocks.
      while (p < b.length && b[p]) p += (b[p] ?? 0) + 1;
      p++;
    } else if (block === 0x2c) {
      const left = u16(p);
      const top = u16(p + 2);
      const fw = u16(p + 4);
      const fh = u16(p + 6);
      const f = b[p + 8] ?? 0;
      p += 9;
      let palette = global;
      if (f & 0x80) {
        const n = 3 * (1 << ((f & 7) + 1));
        palette = b.subarray(p, p + n);
        p += n;
      }
      if (!palette) throw new Error("GIF without palette");
      const minCode = b[p++] ?? 2;
      const chunks: Uint8Array[] = [];
      let len = 0;
      while (p < b.length && b[p]) {
        const n = b[p] ?? 0;
        chunks.push(b.subarray(p + 1, p + 1 + n));
        len += n;
        p += n + 1;
      }
      const data = new Uint8Array(len);
      let o = 0;
      for (const c of chunks) {
        data.set(c, o);
        o += c.length;
      }
      const indices = lzw(data, minCode, fw * fh);
      const rows = f & 0x40 ? interlacedRows(fh) : null;
      const out = new Uint8Array(width * height * 4);
      for (let y = 0; y < fh; y++) {
        const dy = top + (rows ? (rows[y] ?? y) : y);
        if (dy >= height) continue;
        for (let x = 0; x < fw; x++) {
          const dx = left + x;
          if (dx >= width) continue;
          const ci = indices[y * fw + x] ?? 0;
          if (ci === transparent) continue;
          const d = (dy * width + dx) * 4;
          out[d] = palette[ci * 3] ?? 0;
          out[d + 1] = palette[ci * 3 + 1] ?? 0;
          out[d + 2] = palette[ci * 3 + 2] ?? 0;
          out[d + 3] = 255;
        }
      }
      return { width, height, data: out };
    } else break;
  }
  throw new Error("GIF without a frame");
}

/** Row order of an interlaced frame: the i-th stored row lands on rows[i]. */
function interlacedRows(h: number): number[] {
  const rows: number[] = [];
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ] as const)
    for (let y = start; y < h; y += step) rows.push(y);
  return rows;
}

function lzw(data: Uint8Array, minCode: number, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) {
    suffix[i] = i;
    first[i] = i;
    prefix[i] = -1;
  }
  let codeSize = minCode + 1;
  let next = eoi + 1;
  let prev = -1;
  let bits = 0;
  let acc = 0;
  let o = 0;
  for (let i = 0; i < data.length && o < size; ) {
    while (bits < codeSize && i < data.length) {
      acc |= (data[i++] ?? 0) << bits;
      bits += 8;
    }
    if (bits < codeSize) break;
    const code = acc & ((1 << codeSize) - 1);
    acc >>>= codeSize;
    bits -= codeSize;
    if (code === clear) {
      codeSize = minCode + 1;
      next = eoi + 1;
      prev = -1;
      continue;
    }
    if (code === eoi) break;
    let c = code;
    let sp = 0;
    if (prev === -1) {
      if (code >= next) break;
      out[o++] = suffix[code] ?? 0;
      prev = code;
      continue;
    }
    if (code >= next) {
      // The KwKwK case: the code being defined now.
      stack[sp++] = first[prev] ?? 0;
      c = prev;
    }
    while (c >= clear) {
      stack[sp++] = suffix[c] ?? 0;
      c = prefix[c] ?? 0;
    }
    stack[sp++] = c;
    if (next < 4096) {
      prefix[next] = prev;
      suffix[next] = c;
      first[next] = first[prev] ?? 0;
      next++;
      if (next === 1 << codeSize && codeSize < 12) codeSize++;
    }
    while (sp > 0 && o < size) out[o++] = stack[--sp] ?? 0;
    prev = code;
  }
  return out;
}
