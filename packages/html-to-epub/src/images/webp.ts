// WebP to RGBA with a pure TypeScript decoder (lossy VP8, alpha; an animation gives its first
// frame). MIT licensed, no native code or WebAssembly, so it runs the same in the browser and in
// Node. Lossless pictures have a decoder of our own (webp-lossless.ts, W-1920).

import { decode } from "@stacksjs/ts-webp";
import type { Rgba } from "./codec.ts";
import { decodeLossless } from "./webp-lossless.ts";

/** Larger pictures are not decoded (memory): 40 megapixels. */
const MAX_PIXELS = 40_000_000;

interface Lossless {
  data: Uint8Array;
  /** The first frame of an animation: the picture's size, and the frame's place in it. */
  frame?: { width: number; height: number; x: number; y: number };
}

/** The lossless data of the picture, or of an animation's first frame, if that is what it is. */
function losslessData(bytes: Uint8Array): Lossless | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const three = (at: number) => view.getUint16(at, true) | ((bytes[at + 2] as number) << 16);
  let canvas = { width: 0, height: 0 };
  let frame: Lossless["frame"];
  for (let at = 12; at + 8 <= bytes.length; ) {
    const name = String.fromCharCode(...bytes.subarray(at, at + 4));
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (name === "VP8L") {
      if (body + size > bytes.length) throw new Error("WebP data ends early");
      return { data: bytes.subarray(body, body + size), frame };
    }
    if (name === "VP8 ") return undefined;
    if (name === "VP8X" && body + 10 <= bytes.length)
      canvas = { width: three(body + 4) + 1, height: three(body + 7) + 1 };
    if (name === "ANMF" && body + 16 <= bytes.length) {
      frame = { ...canvas, x: three(body) * 2, y: three(body + 3) * 2 };
      at = body + 16; // the frame's own chunks
    } else at = body + size + (size & 1);
  }
  return undefined;
}

/** A frame at its place in the animation's picture, the rest of it clear. */
function placed(img: Rgba, at: NonNullable<Lossless["frame"]>): Rgba {
  if (img.width === at.width && img.height === at.height) return img;
  if (at.width * at.height > MAX_PIXELS) throw new Error(`WebP ${at.width}x${at.height}`);
  if (at.x + img.width > at.width || at.y + img.height > at.height)
    throw new Error("WebP frame outside its picture");
  const data = new Uint8Array(at.width * at.height * 4);
  for (let y = 0; y < img.height; y++)
    data.set(
      img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4),
      ((at.y + y) * at.width + at.x) * 4,
    );
  return { width: at.width, height: at.height, data };
}

export function decodeWebp(bytes: Uint8Array): Rgba {
  const lossless = losslessData(bytes);
  if (lossless) {
    const img = decodeLossless(lossless.data, MAX_PIXELS);
    return lossless.frame ? placed(img, lossless.frame) : img;
  }
  const img = decode(bytes);
  if (!img.width || !img.height || img.width * img.height > MAX_PIXELS)
    throw new Error(`WebP ${img.width}x${img.height}`);
  if (img.data.length < img.width * img.height * 4) throw new Error("short WebP data");
  return { width: img.width, height: img.height, data: img.data };
}
