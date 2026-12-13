// Image type and size from the first bytes, without decoding.

export type ImageType = "jpeg" | "png" | "gif" | "webp" | "avif" | "svg" | "bmp" | "unknown";

export interface ImageInfo {
  type: ImageType;
  width?: number;
  height?: number;
  /** PNG only: Adam7 interlacing. */
  interlaced?: boolean;
  /** JPEG only: CMYK or YCCK (4 components). */
  cmyk?: boolean;
}

export function sniff(b: Uint8Array): ImageInfo {
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { type: "png", width: u32(b, 16), height: u32(b, 20), interlaced: b[28] === 1 };
  }
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    return {
      type: "gif",
      width: (b[6] ?? 0) | ((b[7] ?? 0) << 8),
      height: (b[8] ?? 0) | ((b[9] ?? 0) << 8),
    };
  }
  if (b.length >= 30 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return webp(b);
  if (b.length >= 12 && ascii(b, 4, 4) === "ftyp" && /avi[fs]|mif1|heic/.test(ascii(b, 8, 4)))
    return { type: "avif" };
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return { type: "bmp" };
  // An SVG may open with an XML declaration, comments and a doctype with its own entity list
  // (drawing programs write these) before the <svg> element.
  const head = ascii(b, 0, Math.min(b.length, 4096))
    .replace(/^﻿|^\xEF\xBB\xBF/, "")
    .trimStart();
  const prologue = head
    .replace(/^<\?xml[^>]*>\s*/i, "")
    .replace(/^(<!--[\s\S]*?-->\s*)*/, "")
    .replace(/^<!DOCTYPE\s+svg[^[>]*(\[[\s\S]*?\])?\s*>\s*/i, "")
    .replace(/^(<!--[\s\S]*?-->\s*)*/, "");
  if (/^<svg\b/i.test(prologue)) return { type: "svg" };
  return { type: "unknown" };
}

function u32(b: Uint8Array, o: number): number {
  return (
    (((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0)) >>> 0
  );
}

function ascii(b: Uint8Array, o: number, n: number): string {
  let s = "";
  for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i] ?? 0);
  return s;
}

function jpeg(b: Uint8Array): ImageInfo {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1] ?? 0;
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return {
        type: "jpeg",
        height: ((b[i + 5] ?? 0) << 8) | (b[i + 6] ?? 0),
        width: ((b[i + 7] ?? 0) << 8) | (b[i + 8] ?? 0),
        cmyk: b[i + 9] === 4,
      };
    }
    i += 2 + len;
  }
  return { type: "jpeg" };
}

function webp(b: Uint8Array): ImageInfo {
  const chunk = ascii(b, 12, 4);
  if (chunk === "VP8 ")
    return {
      type: "webp",
      width: ((b[26] ?? 0) | ((b[27] ?? 0) << 8)) & 0x3fff,
      height: ((b[28] ?? 0) | ((b[29] ?? 0) << 8)) & 0x3fff,
    };
  if (chunk === "VP8L") {
    const v = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
    return { type: "webp", width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") {
    return {
      type: "webp",
      width: 1 + ((b[24] ?? 0) | ((b[25] ?? 0) << 8) | ((b[26] ?? 0) << 16)),
      height: 1 + ((b[27] ?? 0) | ((b[28] ?? 0) << 8) | ((b[29] ?? 0) << 16)),
    };
  }
  return { type: "webp" };
}
