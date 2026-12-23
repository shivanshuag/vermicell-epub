import { describe, expect, it } from "vitest";
import type { RenderOptions } from "../types.ts";
import type { InlinePicture } from "./s3-inline-pictures.ts";
import { drawInlinePictures } from "./s16-inline-pictures.ts";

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
