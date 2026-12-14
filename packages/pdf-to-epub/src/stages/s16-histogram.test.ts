// W-1257: the shared histogram reads the same colours as a fresh one scanned bin by bin.

import { describe, expect, it } from "vitest";
import { BLANK_SPREAD } from "../constants.ts";
import { offColour } from "./s16-images.ts";

const LEVELS = 64;
const SHIFT = 2;

/** offColour as it was: a new histogram per call, every bin scanned. */
function reference(img: { data: Uint8ClampedArray; width: number; height: number }) {
  const hist = new Uint32Array(LEVELS ** 3);
  const d = img.data;
  const n = img.width * img.height;
  for (let s = 0; s < n * 4; s += 4) {
    const a = (d[s + 3] ?? 255) / 255;
    const r = (d[s] ?? 0) * a + 255 * (1 - a);
    const g = (d[s + 1] ?? 0) * a + 255 * (1 - a);
    const b = (d[s + 2] ?? 0) * a + 255 * (1 - a);
    const k = ((((r >> SHIFT) << 6) | (g >> SHIFT)) << 6) | (b >> SHIFT);
    hist[k] = (hist[k] ?? 0) + 1;
  }
  let top = 0;
  for (let i = 1; i < hist.length; i++) if ((hist[i] ?? 0) > (hist[top] ?? 0)) top = i;
  const mode = [top >> 12, (top >> 6) & 63, top & 63];
  let marked = 0;
  for (let i = 0; i < hist.length; i++) {
    const c = hist[i] ?? 0;
    const col = [i >> 12, (i >> 6) & 63, i & 63];
    const far = Math.max(...col.map((v, j) => Math.abs(v - (mode[j] ?? 0))));
    if (c && far > BLANK_SPREAD * LEVELS) marked += c;
  }
  return { off: n ? marked / n : 0, mode };
}

function image(seed: number, colours: number, alpha: boolean) {
  let x = seed;
  const rnd = () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
  const palette = Array.from({ length: colours }, () =>
    [0, 0, 0, 0].map(() => Math.floor(rnd() * 256)),
  );
  const width = 1 + Math.floor(rnd() * 40);
  const height = 1 + Math.floor(rnd() * 40);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    const c = palette[Math.floor(rnd() * colours)] ?? [0, 0, 0, 0];
    data.set([c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, alpha ? (c[3] ?? 0) : 255], p * 4);
  }
  return { data, width, height };
}

describe("W-1257 one histogram for every count", () => {
  it("finds the same colour and share as a fresh histogram, ties included", () => {
    for (let seed = 1; seed < 300; seed++) {
      const img = image(seed, 1 + (seed % 7), seed % 3 === 0);
      expect(offColour(img)).toEqual(reference(img));
    }
  });

  it("gives a tie to the lower bin, whichever colour came first", () => {
    const two = (first: number, second: number) => ({
      data: new Uint8ClampedArray([
        ...[first, first, first, 255, second, second, second, 255],
        ...[first, first, first, 255, second, second, second, 255],
      ]),
      width: 4,
      height: 1,
    });
    expect(offColour(two(255, 0)).mode).toEqual([0, 0, 0]);
    expect(offColour(two(0, 255)).mode).toEqual([0, 0, 0]);
    expect(offColour({ data: new Uint8ClampedArray(0), width: 0, height: 0 })).toEqual({
      off: 0,
      mode: [0, 0, 0],
    });
  });
});
