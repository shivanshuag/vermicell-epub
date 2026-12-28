// W-1290, W-1291: what pdf.js keeps on a page is let go without changing what comes out.

import { describe, expect, it } from "vitest";
import { extractor, makePdf } from "../../test/pdf.ts";
import {
  forgetOperatorLists,
  intentStates,
  keepNoPaths,
  keepWholeRecord,
  openDrawing,
  scheduleDrawing,
} from "./pdfjs.ts";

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

describe("W-2020 a page's pictures are read from the list pdf.js draws it from", () => {
  it("the page is read once for its pictures and its drawing", async () => {
    await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: await twoPages(), verbosity: 0 });
    const doc = await task.promise;
    try {
      const p = await doc.getPage(1);
      const drawing = await openDrawing(doc, p);
      const read = await p.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
      const painted = (ops: typeof read | typeof drawing) =>
        ops?.fnArray.flatMap((fn, i) =>
          fn === pdfjs.OPS.paintImageXObject ? [(ops.argsArray[i] as unknown[])[1]] : [],
        );
      expect(painted(drawing)).toHaveLength(1);
      expect(painted(drawing)).toEqual(painted(read));
      // The list stays on the page, so the drawing that follows reads nothing again.
      const drawn = [...(intentStates(p)?.values() ?? [])].map((state) => state.operatorList);
      expect(drawn).toContain(drawing);
    } finally {
      await task.destroy();
    }
  });
});

describe("W-1294 a part of a page drawn with the operators that reach it", () => {
  const spread = () =>
    makePdf([
      {
        texts: [
          { text: words, x: 40, y: 40 },
          { text: "A second line, far below, beside nothing.", x: 40, y: 520 },
        ],
        images: [
          {
            x: 40,
            y: 80,
            width: 150,
            height: 100,
            pixels: [60, 40],
            cover: { grey: 0.3, fraction: 0.5 },
          },
          {
            x: 230,
            y: 300,
            width: 150,
            height: 120,
            pixels: [50, 40],
            cover: { grey: 0.7, fraction: 0.4 },
          },
        ],
      },
    ]);

  it("pdf.js records operator boxes on a whole drawing and takes a filter", async () => {
    await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: await spread(), verbosity: 0 });
    const doc = await task.promise;
    try {
      const p = await doc.getPage(1);
      const viewport = p.getViewport({ scale: 1 });
      const factory = (
        doc as unknown as {
          canvasFactory: { create(w: number, h: number): { canvas: unknown; context: unknown } };
        }
      ).canvasFactory;
      const { canvas, context } = factory.create(viewport.width, viewport.height);
      type Params = Parameters<typeof p.render>[0];
      const seen: number[] = [];
      await p.render({
        canvas: canvas as Params["canvas"],
        canvasContext: context as Params["canvasContext"],
        viewport,
        annotationMode: 0,
        recordOperations: true,
        operationsFilter: (i: number) => {
          seen.push(i);
          return true;
        },
      } as Params).promise;
      const boxes = (
        p as unknown as { recordedBBoxes?: { length: number; isEmpty(i: number): boolean } }
      ).recordedBBoxes;
      expect(boxes?.length).toBeGreaterThan(0);
      expect(seen.length).toBeGreaterThan(0);
    } finally {
      await task.destroy();
    }
  });

  it("draws each part the same whether or not the whole page was drawn first", async () => {
    const bytes = await spread();
    const parts = [
      { x: 30, y: 70, width: 170, height: 120 },
      { x: 220, y: 290, width: 170, height: 140 },
      { x: 100, y: 150, width: 200, height: 200 },
    ];
    const draw = async (wholeFirst: boolean) => {
      const session = await extractor.open(bytes);
      for await (const _ of session.pages());
      const out: string[] = [];
      try {
        if (wholeFirst) await session.render?.(0, { scale: 1, raw: true });
        for (const box of parts) {
          const got = await session.render?.(0, { box, scale: 3, raw: true });
          out.push(got?.rgba ? Buffer.from(got.rgba.data).toString("base64") : "none");
        }
      } finally {
        await session.close();
      }
      return out;
    };
    const plain = await draw(false);
    expect(plain.includes("none")).toBe(false);
    expect(await draw(true)).toEqual(plain);
  });

  it("keeps a record only when it covers the page's whole finished operator list", () => {
    const page = (recorded: number, ops: number, lastChunk: boolean) =>
      ({
        recordedBBoxes: { length: recorded },
        _intentStates: new Map([
          ["display", { operatorList: { fnArray: new Array(ops), lastChunk } }],
        ]),
      }) as unknown as Parameters<typeof keepWholeRecord>[0] & { recordedBBoxes: unknown };
    const whole = page(5, 5, true);
    keepWholeRecord(whole);
    expect(whole.recordedBBoxes).not.toBeNull();
    for (const part of [page(3, 5, true), page(5, 5, false)]) {
      keepWholeRecord(part);
      expect(part.recordedBBoxes).toBeNull();
    }
  });
});

it("W-2455: Node yields beyond the current microtask before continuing a drawing", async () => {
  const task: Parameters<typeof scheduleDrawing>[0] = {};
  scheduleDrawing(task);
  const order: string[] = [];
  const resumed = new Promise<void>((resolve) =>
    task.onContinue?.(() => {
      order.push("resume");
      resolve();
    }),
  );
  await Promise.resolve();
  order.push("microtask");
  await resumed;
  expect(order).toEqual(["microtask", "resume"]);
});
