// W-1256: drawings and pictures asked for twice are made once; each ask for a raw drawing gets
// its own copy (W-1292).

import { describe, expect, it } from "vitest";
import type { ExtractorSession, ImageBytes, PageInput, RenderOptions } from "../types.ts";
import { SourceCache } from "./cache.ts";

/** A clock that moves only when a drawing is made: `cost` ms per scale step. */
let clock = 0;
const now = () => clock;

function session(cost = 0) {
  const calls: string[] = [];
  const s: ExtractorSession = {
    info: { pageCount: 1 } as ExtractorSession["info"],
    async *pages() {
      yield { index: 0, images: [{ id: "img1" }, { id: "x" }] } as unknown as PageInput;
    },
    async image(pageIndex, id) {
      calls.push(`image ${pageIndex} ${id}`);
      return { rgba: { data: new Uint8ClampedArray([1, 2, 3, 4]), width: 1, height: 1 } };
    },
    async render(pageIndex: number, options: RenderOptions): Promise<ImageBytes | undefined> {
      calls.push(`render ${pageIndex} ${options.scale} ${options.raw ? "raw" : options.format}`);
      clock += cost * options.scale;
      return options.raw
        ? { rgba: { data: new Uint8ClampedArray(8).fill(9), width: 2, height: 1 } }
        : { encoded: { bytes: new Uint8Array([7, 7]), mediaType: "image/png" } };
    },
    async close() {},
  };
  return { s, calls };
}

describe("W-1256 drawings and pictures kept for a second ask", () => {
  it("draws a region once, across sessions, and hands out copies", async () => {
    const cache = new SourceCache(1 << 20);
    const one = session();
    const a = cache.wrap(one.s);
    for await (const _ of a.pages());
    const box = { x: 1, y: 2, width: 3, height: 4 };
    const first = await a.render?.(0, { box, scale: 2, raw: true });
    first?.rgba?.data.fill(0); // a caller masks the pixels it got
    const two = session();
    const b = cache.wrap(two.s);
    for await (const _ of b.pages());
    const again = await b.render?.(0, { box, scale: 2, raw: true });
    expect([...(again?.rgba?.data ?? [])]).toEqual(new Array(8).fill(9));
    await b.render?.(0, { box, scale: 3, raw: true });
    await b.render?.(0, { box, scale: 2, format: "png" });
    await b.image(0, "img1");
    await a.image(0, "img1");
    expect(one.calls).toEqual(["render 0 2 raw"]);
    expect(two.calls).toEqual(["render 0 3 raw", "render 0 2 png", "image 0 img1"]);
  });

  it("keeps nothing past its byte cap", async () => {
    const cache = new SourceCache(12, now); // 9 bytes for drawings and pictures
    const { s, calls } = session();
    const a = cache.wrap(s);
    for await (const _ of a.pages());
    await a.render?.(0, { scale: 1, raw: true }); // 8 bytes: kept
    await a.render?.(0, { scale: 2, raw: true }); // 8 more: past the cap
    await a.render?.(0, { scale: 2, raw: true });
    await a.render?.(0, { scale: 1, raw: true });
    await a.image(0, "x");
    await a.image(0, "x");
    expect(calls).toEqual([
      "render 0 1 raw",
      "render 0 2 raw",
      "render 0 2 raw",
      "image 0 x",
      "image 0 x",
    ]);
  });

  it("keeps, when full, the drawings that took longest for their bytes", async () => {
    const cache = new SourceCache(12, now); // 9 bytes: one raw drawing
    const { s, calls } = session(10);
    const a = cache.wrap(s);
    for await (const _ of a.pages());
    await a.render?.(0, { scale: 1, raw: true }); // 10 ms: kept
    await a.render?.(0, { scale: 3, raw: true }); // 30 ms: takes its place
    await a.render?.(0, { scale: 2, raw: true }); // 20 ms: not worth more than the kept one
    await a.render?.(0, { scale: 3, raw: true });
    await a.render?.(0, { scale: 1, raw: true });
    expect(calls).toEqual(["render 0 1 raw", "render 0 3 raw", "render 0 2 raw", "render 0 1 raw"]);
  });

  it("W-1292: hands out pictures and encoded drawings as kept, raw drawings as copies", async () => {
    const cache = new SourceCache(1 << 20);
    const { s } = session();
    const a = cache.wrap(s);
    for await (const _ of a.pages());
    const picture = await a.image(0, "img1");
    expect(await a.image(0, "img1")).toBe(picture);
    const png = await a.render?.(0, { scale: 2, format: "png" });
    expect(await a.render?.(0, { scale: 2, format: "png" })).toBe(png);
    const raw = await a.render?.(0, { scale: 2, raw: true });
    const again = await a.render?.(0, { scale: 2, raw: true });
    expect(again?.rgba?.data).not.toBe(raw?.rgba?.data);
    expect([...(again?.rgba?.data ?? [])]).toEqual([...(raw?.rgba?.data ?? [])]);
  });

  it("keeps nothing at 0 bytes", async () => {
    const { s, calls } = session();
    const a = new SourceCache(0).wrap(s);
    for await (const _ of a.pages());
    await a.render?.(0, { scale: 2, format: "png" });
    await a.render?.(0, { scale: 2, format: "png" });
    expect(calls).toEqual(["render 0 2 png", "render 0 2 png"]);
  });
});
