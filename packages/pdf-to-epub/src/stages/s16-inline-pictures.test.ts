import { describe, expect, it } from "vitest";
import type { RenderOptions } from "../types.ts";
import type { InlinePicture } from "./s3-inline-pictures.ts";
import {
  drawInlinePictures,
  INLINE_STROKE_PX,
  paintRules,
  thickenStrokes,
} from "./s16-inline-pictures.ts";

const picture = (id: string, x: number, y: number): InlinePicture => ({
  id,
  pageIndex: 0,
  box: { x, y, width: 20, height: 12 },
  baseline: y + 9,
  size: 10,
  mask: [],
  alt: "x",
});

describe("W-1782 drawing inline pictures", () => {
  it("cuts a page's pictures from one render and sizes them in em", async () => {
    const calls: RenderOptions[] = [];
    const render = async (_page: number, o: RenderOptions) => {
      calls.push(o);
      const width = Math.round((o.box?.width ?? 0) * o.scale),
        height = Math.round((o.box?.height ?? 0) * o.scale);
      return { rgba: { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height } };
    };
    const a = picture("m1-1", 100, 100),
      b = picture("m1-2", 200, 130);
    const blocks = [{ kind: "text", text: "￹m1-1￺x￻ and ￹m1-2￺x￻" }];
    const images = {};
    const n = await drawInlinePictures(
      blocks,
      new Map([
        [a.id, a],
        [b.id, b],
      ]),
      render,
      images,
    );
    expect(n).toBe(2);
    expect(calls).toHaveLength(1);
    expect(images).toMatchObject({
      "m1-1": { inline: { widthEm: 2, depthEm: 0.3 } },
      "m1-2": { href: "images/m1-2.png" },
    });
  });
});

describe("W-1861 an inline picture's ink", () => {
  /** A white picture `width` by `height` with black rows `dark` and grey (191) rows `grey`. */
  const sheet = (width: number, height: number, dark: number[], grey: number[] = []) => {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (const [rows, v] of [
      [dark, 0],
      [grey, 191],
    ] as const)
      for (const y of rows)
        for (let x = 2; x < width - 2; x++)
          data.fill(v, (y * width + x) * 4, (y * width + x) * 4 + 3);
    return { data, width, height };
  };
  const darkRow = (px: { data: Uint8ClampedArray; width: number }, y: number) =>
    (px.data[(y * px.width + 5) * 4] as number) < 128;

  it("draws a one-pixel bar with a grey edge under it three pixels thick (should fire)", () => {
    const px = sheet(12, 12, [3], [4]);
    expect(thickenStrokes(px, INLINE_STROKE_PX)).toBeGreaterThan(0);
    expect([3, 4, 5].every((y) => darkRow(px, y))).toBe(true);
    expect(darkRow(px, 6)).toBe(false);
  });

  it("paints out a thin rule that runs past both sides, not a bar that ends inside or a tint", () => {
    // a page 40 by 12 pixels, the picture its columns 10 to 30: a rule on row 2 across the page,
    // a bar on row 6 from column 12 to 28 (an "=" or a fraction bar), a tint on rows 8 to 11
    const page = { data: new Uint8ClampedArray(40 * 12 * 4).fill(255), width: 40, height: 12 };
    const ink = (y: number, x0: number, x1: number, v = 0) => {
      for (let x = x0; x < x1; x++) page.data.fill(v, (y * 40 + x) * 4, (y * 40 + x) * 4 + 3);
    };
    ink(2, 0, 40);
    ink(6, 12, 28);
    for (const y of [8, 9, 10, 11]) ink(y, 0, 40, 200);
    const pic = { data: new Uint8ClampedArray(20 * 12 * 4), width: 20, height: 12 };
    for (let y = 0; y < 12; y++)
      pic.data.set(page.data.subarray((y * 40 + 10) * 4, (y * 40 + 30) * 4), y * 20 * 4);
    const box = { x: 10, y: 0, width: 20, height: 12 };
    const whole = { x: 0, y: 0, width: 40, height: 12 };
    expect(paintRules(page, whole, box, pic, 5, 2)).toBe(1);
    const at = (y: number, x: number) => pic.data[(y * 20 + x) * 4] as number;
    expect([at(2, 0), at(2, 19), at(6, 5), at(9, 5)]).toEqual([255, 255, 0, 200]);
  });

  it("leaves a stroke three pixels thick alone (should not fire)", () => {
    const px = sheet(12, 12, [3, 4, 5]);
    expect(thickenStrokes(px, INLINE_STROKE_PX)).toBe(0);
  });

  it("cuts a tall box to the rows its ink covers and keeps its depth under the baseline", async () => {
    const p: InlinePicture = {
      id: "m1-1",
      pageIndex: 0,
      box: { x: 100, y: 80, width: 20, height: 40 },
      baseline: 100,
      size: 10,
      mask: [],
      alt: "x",
    };
    // ink from 93 to 102 points: 7 over the baseline, 2 under it
    const render = async (_page: number, o: RenderOptions) => {
      const width = Math.round(20 * o.scale),
        height = Math.round(40 * o.scale);
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      data.fill(0, Math.round(13 * o.scale) * width * 4, Math.round(22 * o.scale) * width * 4);
      for (let i = 3; i < data.length; i += 4) data[i] = 255;
      return { rgba: { data, width, height } };
    };
    const images: Record<string, { inline?: { widthEm: number; depthEm: number } }> = {};
    await drawInlinePictures(
      [{ kind: "text", text: "￹m1-1￺x￻" }],
      new Map([[p.id, p]]),
      render,
      images as never,
    );
    const inline = images["m1-1"]?.inline;
    expect(inline?.widthEm).toBeCloseTo(2);
    expect(inline?.depthEm).toBeGreaterThan(0.2 - 1e-6);
    expect(inline?.depthEm).toBeLessThan(0.3);
  });
});
