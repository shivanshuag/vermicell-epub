// Decoding, downscaling and encoding, all in plain JavaScript (jpeg-js and our PNG codec), so
// the same image gives the same bytes in Node and in a browser.

import jpeg from "jpeg-js";
import { decodePng, encodePng, type Rgba } from "./png.ts";

export type { Rgba };

export function decodeJpeg(b: Uint8Array): Rgba {
  const img = jpeg.decode(b, {
    useTArray: true,
    formatAsRGBA: true,
    maxResolutionInMP: 80,
    maxMemoryUsageInMB: 1024,
  });
  return { width: img.width, height: img.height, data: img.data as Uint8Array };
}

export function encodeJpeg(img: Rgba, quality = 82): Uint8Array {
  // jpeg-js returns a Node Buffer when it sees a CommonJS `module`, which bundlers provide in
  // browsers too: lend it a minimal Buffer.from for the call when there is none.
  const g = globalThis as { Buffer?: unknown };
  const lent = g.Buffer === undefined;
  if (lent) g.Buffer = { from: (a: ArrayLike<number>) => Uint8Array.from(a) };
  try {
    const out = jpeg.encode({ data: img.data, width: img.width, height: img.height }, quality).data;
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength).slice();
  } finally {
    if (lent) delete g.Buffer;
  }
}

export { decodePng, encodePng };

/** Area-averaging downscale (alpha-weighted), separable. */
export function resize(img: Rgba, width: number, height: number): Rgba {
  const h = pass(img.data, img.width, img.height, width, true);
  const v = pass(h, width, img.height, height, false);
  return { width, height, data: v };
}

function weights(src: number, dst: number): Array<{ start: number; w: Float64Array }> {
  const scale = src / dst;
  const out: Array<{ start: number; w: Float64Array }> = [];
  for (let i = 0; i < dst; i++) {
    const a = i * scale;
    const b = Math.min(src, (i + 1) * scale);
    const start = Math.floor(a);
    const end = Math.min(src, Math.ceil(b));
    const w = new Float64Array(end - start);
    for (let s = start; s < end; s++) w[s - start] = Math.min(b, s + 1) - Math.max(a, s);
    const sum = w.reduce((x, y) => x + y, 0) || 1;
    for (let k = 0; k < w.length; k++) w[k] = (w[k] ?? 0) / sum;
    out.push({ start, w });
  }
  return out;
}

function pass(
  data: Uint8Array,
  w: number,
  h: number,
  size: number,
  horizontal: boolean,
): Uint8Array {
  const outW = horizontal ? size : w;
  const outH = horizontal ? h : size;
  const out = new Uint8Array(outW * outH * 4);
  const ws = weights(horizontal ? w : h, size);
  for (let line = 0; line < (horizontal ? h : w); line++) {
    for (let i = 0; i < size; i++) {
      const { start, w: wt } = ws[i] ?? { start: 0, w: new Float64Array(0) };
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < wt.length; k++) {
        const s = horizontal ? (line * w + start + k) * 4 : ((start + k) * w + line) * 4;
        const alpha = (data[s + 3] ?? 0) * (wt[k] ?? 0);
        r += (data[s] ?? 0) * alpha;
        g += (data[s + 1] ?? 0) * alpha;
        b += (data[s + 2] ?? 0) * alpha;
        a += alpha;
      }
      const o = horizontal ? (line * outW + i) * 4 : (i * outW + line) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round(a);
    }
  }
  return out;
}

export function isOpaque(img: Rgba): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 255) return false;
  return true;
}
