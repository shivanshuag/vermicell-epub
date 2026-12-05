// WebP to RGBA with a pure TypeScript decoder (lossy VP8, lossless VP8L, alpha; an animation
// gives its first frame). MIT licensed, no native code or WebAssembly, so it runs the same in
// the browser and in Node.

import { decode } from "@stacksjs/ts-webp";
import type { Rgba } from "./codec.ts";

/** Larger pictures are not decoded (memory): 40 megapixels. */
const MAX_PIXELS = 40_000_000;

export function decodeWebp(bytes: Uint8Array): Rgba {
  const img = decode(bytes);
  if (!img.width || !img.height || img.width * img.height > MAX_PIXELS)
    throw new Error(`WebP ${img.width}x${img.height}`);
  if (img.data.length < img.width * img.height * 4) throw new Error("short WebP data");
  return { width: img.width, height: img.height, data: img.data };
}
