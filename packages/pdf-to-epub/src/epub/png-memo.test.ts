// W-1257: the same pixels are compressed once, and a kept PNG is never handed out for others.

import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { encodePng, keepPngs, keptPngBytes } from "./png.ts";

const pixels = (seed: number) => {
  const data = new Uint8ClampedArray(16 * 8 * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i * seed) % 251;
  return data;
};

/** The IDAT payload, inflated: the filtered rows the PNG holds. */
function rows(png: Uint8Array): Uint8Array {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let at = 8;
  while (at < png.length) {
    const length = v.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === "IDAT") return unzlibSync(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  return new Uint8Array();
}

describe("W-1257 one compression per picture", () => {
  it("gives equal pixels the same bytes, and changed pixels their own", () => {
    const run = keepPngs(1 << 20);
    const a = pixels(7);
    const first = encodePng(a, 16, 8);
    first.fill(0); // a caller writing into what it got changes nothing kept
    const again = encodePng(new Uint8ClampedArray(a), 16, 8);
    expect(rows(again)).toHaveLength(8 * (16 * 4 + 1));
    a[5] = (a[5] ?? 0) ^ 1;
    const changed = encodePng(a, 16, 8);
    expect(changed).not.toEqual(again);
    expect(rows(changed)[6]).toBe(a[5]);
    expect(encodePng(pixels(7), 16, 8)).toEqual(again);
    run.done();
    expect(keptPngBytes()).toBe(0);
  });

  it("holds one share for conversions running at once, and nothing after them", () => {
    const share = 16 * 8 * 4 * 3; // room for two pictures and their PNGs, not three
    const one = keepPngs(share);
    const two = keepPngs(share);
    for (const seed of [3, 5, 7, 11]) encodePng(pixels(seed), 16, 8);
    expect(keptPngBytes()).toBeGreaterThan(0);
    expect(keptPngBytes()).toBeLessThanOrEqual(share);
    one.done();
    expect(keptPngBytes()).toBeGreaterThan(0);
    two.done();
    expect(keptPngBytes()).toBe(0);
    encodePng(pixels(13), 16, 8); // no conversion running: nothing kept
    expect(keptPngBytes()).toBe(0);
  });
});
