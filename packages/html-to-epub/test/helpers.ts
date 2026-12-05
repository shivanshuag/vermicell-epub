import { strFromU8, unzipSync } from "fflate";
import { encodeJpeg, encodePng } from "../src/images/codec.ts";

export function unzip(epub: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(epub);
}

export function article(epub: Uint8Array): string {
  const f = unzip(epub)["OEBPS/article.xhtml"];
  if (!f) throw new Error("no article.xhtml");
  return strFromU8(f);
}

export function opf(epub: Uint8Array): string {
  return strFromU8(unzip(epub)["OEBPS/content.opf"] ?? new Uint8Array());
}

/** A width × height test picture (a gradient, so it is not "blank"). */
export function picture(width: number, height: number, kind: "jpeg" | "png" = "jpeg"): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = (x * 255) / width;
      data[i + 1] = (y * 255) / height;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  const img = { width, height, data };
  return kind === "png" ? encodePng(img) : encodeJpeg(img);
}

/** A tiny WebP file header (enough for sniffing: VP8X canvas 800x600). */
export function webp(): Uint8Array {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([22, 0, 0, 0], 4);
  b.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8);
  b.set([10, 0, 0, 0, 0, 0, 0, 0], 16);
  const w = 799;
  const h = 599;
  b.set([w & 255, (w >> 8) & 255, w >> 16, h & 255, (h >> 8) & 255, h >> 16], 24);
  return b;
}

/** A GIF of stripes (red/blue every 10 px), LZW-coded with a clear code every two pixels. */
export function gif(width: number, height: number): Uint8Array {
  const codes: number[] = [];
  const n = width * height;
  for (let i = 0; i < n; i++) {
    if (i % 2 === 0) codes.push(4);
    codes.push(Math.floor((i % width) / 10) % 2);
  }
  codes.push(5);
  const data: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const c of codes) {
    acc |= c << bits;
    bits += 3;
    while (bits >= 8) {
      data.push(acc & 255);
      acc >>= 8;
      bits -= 8;
    }
  }
  if (bits) data.push(acc & 255);
  const sub: number[] = [];
  for (let i = 0; i < data.length; i += 255) {
    const chunk = data.slice(i, i + 255);
    sub.push(chunk.length, ...chunk);
  }
  const le = (v: number) => [v & 255, v >> 8];
  return Uint8Array.from([
    ...[0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
    ...le(width),
    ...le(height),
    0x81, // global table of 4 colours
    0,
    0,
    ...[255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0],
    0x2c,
    ...le(0),
    ...le(0),
    ...le(width),
    ...le(height),
    0,
    2,
    ...sub,
    0,
    0x3b,
  ]);
}
