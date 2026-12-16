// W-1290, W-1291: what pdf.js keeps on a page is let go without changing what comes out.

import { describe, expect, it } from "vitest";
import { extractor, makePdf } from "../../test/pdf.ts";
import { forgetOperatorLists, intentStates, keepNoPaths } from "./pdfjs.ts";

const words = "A line of body text so that the page reads as a text page with figures.";
const page = (grey: number) => ({
  texts: [{ text: words, x: 40, y: 40 }],
  images: [{ x: 60, y: 80, width: 200, height: 100, pixels: [80, 40] as [number, number] }],
  // A filled box drawn over part of the picture: a path pdf.js builds a Path2D for.
  cover: grey,
});

async function twoPages() {
  return makePdf(
    [page(0.2), page(0.6)].map((p) => ({
      texts: p.texts,
      images: p.images.map((i) => ({ ...i, cover: { grey: p.cover, fraction: 0.5 } })),
    })),
  );
}

describe("W-1290/W-1291 pdf.js keeps no operator list or paths it no longer needs", () => {
  it("the page's internals this relies on are there", async () => {
    await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: await twoPages(), verbosity: 0 });
    const doc = await task.promise;
    try {
      const p = await doc.getPage(1);
      await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
      expect(intentStates(p)?.size).toBe(1);
      forgetOperatorLists(p);
      expect(intentStates(p)?.size).toBe(0);
      const viewport = p.getViewport({ scale: 1 });
      const factory = (
        doc as unknown as {
          canvasFactory: { create(w: number, h: number): { canvas: unknown; context: unknown } };
        }
      ).canvasFactory;
      const { canvas, context } = factory.create(viewport.width, viewport.height);
      type Params = Parameters<typeof p.render>[0];
      const drawing = p.render({
        canvas: canvas as Params["canvas"],
        canvasContext: context as Params["canvasContext"],
        viewport,
        annotationMode: 0,
      });
      keepNoPaths(p);
      await drawing.promise;
      const states = [...(intentStates(p)?.values() ?? [])];
      expect(states).toHaveLength(1);
      const cache = states[0]?.operatorList?.pathCache as { get(k: number): unknown } | undefined;
      expect(cache).toBeDefined();
      expect(cache?.get(0)).toBeUndefined();
    } finally {
      await task.destroy();
    }
  });

  it("renders and pictures are the same, in any order across pages", async () => {
    const bytes = await twoPages();
    const read = async (order: Array<["render" | "image", number]>) => {
      const session = await extractor.open(bytes);
      const ids = new Map<number, string>();
      for await (const p of session.pages())
        if (p.entry === "items") ids.set(p.index, p.images[0]?.id ?? "");
      const out: string[] = [];
      try {
        for (const [what, index] of order) {
          const got =
            what === "render"
              ? await session.render?.(index, { scale: 1.5, raw: true })
              : await session.image(index, ids.get(index) ?? "");
          const data = got?.rgba?.data;
          out.push(`${what} ${index} ${data ? Buffer.from(data).toString("base64") : "none"}`);
        }
      } finally {
        await session.close();
      }
      return out.sort();
    };
    const a = await read([
      ["image", 0],
      ["render", 0],
      ["render", 0],
      ["image", 0],
      ["render", 1],
      ["image", 1],
    ]);
    const b = await read([
      ["render", 0],
      ["image", 1],
      ["render", 1],
      ["image", 0],
      ["render", 0],
      ["image", 0],
    ]);
    expect(a.some((s) => s.endsWith("none"))).toBe(false);
    expect(b).toEqual(a);
  });
});
