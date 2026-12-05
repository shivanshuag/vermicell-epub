// A quarter turn of a JPEG. The pixels are decoded (jpeg-js, browser-safe with typed arrays),
// turned counter-clockwise like a PNG, and written as a lossless PNG: no second JPEG generation,
// full resolution kept. A grey image is written as a grey PNG.

import { decode } from "jpeg-js";
import { writePng } from "./png.ts";

/** Larger images are left alone (memory on a phone or in a browser tab). */
const MAX_MEGAPIXELS = 24;

export function turnJpeg(b: Uint8Array): Uint8Array | undefined {
  let img: { width: number; height: number; data: Uint8Array };
  try {
    img = decode(b, {
      useTArray: true,
      formatAsRGBA: false,
      maxResolutionInMP: MAX_MEGAPIXELS,
      maxMemoryUsageInMB: 512,
    });
  } catch {
    return undefined;
  }
  const { width: w, height: h, data } = img;
  if (!w || !h || data.length < w * h * 3) return undefined;
  let grey = true;
  for (let i = 0; i < w * h * 3 && grey; i += 3)
    if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) grey = false;
  const bpp = grey ? 1 : 3;
  // Counter-clockwise: source (x, y) goes to (y, w - 1 - x) in an h-wide, w-tall image.
  const out = new Uint8Array(w * h * bpp);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 3;
      const d = ((w - 1 - x) * h + y) * bpp;
      if (grey) out[d] = data[s] as number;
      else {
        out[d] = data[s] as number;
        out[d + 1] = data[s + 1] as number;
        out[d + 2] = data[s + 2] as number;
      }
    }
  return writePng({ width: h, height: w, bpp, data: out }, grey ? 0 : 2);
}
