// W-132: an extracted picture is kept only as the page shows it.

import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { extractor, makePdf } from "../../test/pdf.ts";
import { CROP_INK_BESIDE_TEXT, FILL_MAX_OFF } from "../constants.ts";
import { convertPdf } from "../index.ts";
import type { ImageBytes } from "../types.ts";
import {
  type ImagePage,
  inkBesideText,
  isFill,
  offColour,
  placeFigures,
  shownAs,
} from "./s16-images.ts";

const words = "A line of body text so that the page reads as a text page with figures.";

describe("W-132 a picture is kept as the page shows it", () => {
  it("keeps a shown picture, renders a covered one, drops a hidden one", async () => {
    const pdf = await makePdf([
      {
        texts: [
          { text: words, x: 40, y: 40 },
          { text: words, x: 40, y: 180 },
          { text: words, x: 40, y: 320 },
          { text: words, x: 40, y: 460 },
        ],
        images: [
          { x: 60, y: 60, width: 200, height: 100, pixels: [400, 200] },
          // Painted over in white: the page shows nothing there.
          { x: 60, y: 200, width: 200, height: 100, pixels: [400, 200], cover: { grey: 1 } },
          // Its top half painted over in black: the page shows something else.
          {
            x: 60,
            y: 340,
            width: 200,
            height: 100,
            pixels: [400, 200],
            cover: { grey: 0, fraction: 0.5 },
          },
        ],
      },
    ]);
    const result = await convertPdf(pdf, { extractor });
    expect(result.epub).toBeDefined();
    const files = unzipSync(result.epub as Uint8Array);
    const pictures = Object.keys(files)
      .filter((f) => /\/img-p\d+-\d+\./.test(f))
      .sort();
    // The shown picture keeps its own pixels (PNG); the covered one is the page's drawing of its
    // box (JPEG); the hidden one is gone.
    expect(pictures).toEqual(["OEBPS/images/img-p1-1.png", "OEBPS/images/img-p1-2.jpg"]);
  });

  it("keeps a picture drawn upside down as its own pixels, turned", async () => {
    const pdf = await makePdf([
      {
        texts: [
          { text: words, x: 40, y: 40 },
          { text: words, x: 40, y: 180 },
          { text: words, x: 40, y: 320 },
          { text: words, x: 40, y: 460 },
        ],
        images: [
          { x: 60, y: 60, width: 200, height: 100, pixels: [400, 200] },
          { x: 60, y: 200, width: 200, height: 100, pixels: [400, 200], flip: true },
        ],
      },
    ]);
    const files = unzipSync((await convertPdf(pdf, { extractor })).epub as Uint8Array);
    const pictures = Object.keys(files)
      .filter((f) => /\/img-p\d+-\d+\./.test(f))
      .sort();
    // Turned to face the way the page draws it, it matches: both keep their own pixels (PNG).
    expect(pictures).toEqual(["OEBPS/images/img-p1-1.png", "OEBPS/images/img-p1-2.png"]);
  });

  it("compares on a grey grid; blank means the page's box shows bare paper", () => {
    type Px = [number, number, number, number];
    const paint = (w: number, h: number, at: (x: number, y: number) => Px) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(x, y), (y * w + x) * 4);
      return { data, width: w, height: h };
    };
    const solid = (w: number, h: number, v: number) => paint(w, h, () => [v, v, v, 255]);
    // Mid-grey, its left third darker.
    const picture = paint(20, 20, (x) => (x < 7 ? [64, 64, 64, 255] : [128, 128, 128, 255]));
    const page = { width: 100, height: 100 };
    const box = { x: 10, y: 10, width: 50, height: 50 };
    // The page with the picture drawn in the box.
    const shown = paint(100, 100, (x, y) =>
      x >= 10 && x < 60 && y >= 10 && y < 60
        ? x < 27
          ? [64, 64, 64, 255]
          : [128, 128, 128, 255]
        : [255, 255, 255, 255],
    );
    expect(shownAs(picture, box, page, shown)).toBe("same");
    expect(shownAs(picture, box, page, solid(100, 100, 255))).toBe("blank");
    // Drawn at an angle: never "same".
    expect(shownAs(undefined, box, page, shown)).toBe("differs");
    expect(shownAs(undefined, box, page, solid(100, 100, 255))).toBe("blank");
    // A flat box in the colour of the paper around it shows nothing, whatever that colour.
    expect(shownAs(undefined, box, page, solid(100, 100, 90))).toBe("blank");
    // A flat dark or coloured box on white paper is not bare paper.
    const inBox = (x: number, y: number) => x >= 10 && x < 60 && y >= 10 && y < 60;
    const dark = paint(100, 100, (x, y) =>
      inBox(x, y) ? [30, 30, 30, 255] : [255, 255, 255, 255],
    );
    expect(shownAs(undefined, box, page, dark)).toBe("differs");
    const blue = paint(100, 100, (x, y) =>
      inBox(x, y) ? [200, 220, 245, 255] : [255, 255, 255, 255],
    );
    expect(shownAs(undefined, box, page, blue)).toBe("differs");
    const half = solid(100, 100, 255);
    for (let y = 10; y < 35; y++) half.data.fill(0, (y * 100 + 10) * 4, (y * 100 + 60) * 4);
    for (let i = 3; i < half.data.length; i += 4) half.data[i] = 255;
    expect(shownAs(picture, box, page, half)).toBe("differs");
    // A white picture the page draws a shape over (a logo only the page's drawing shows) is
    // the page's drawing: its own pixels never drop it by themselves.
    expect(shownAs(solid(20, 20, 255), box, page, half)).toBe("differs");
    // A box of one flat colour, any colour, shows nothing, whatever the picture.
    expect(shownAs(solid(20, 20, 40), box, page, solid(100, 100, 40))).toBe("blank");
    // A flat dark picture the page shows otherwise (a mask gives it its shape) is not blank.
    expect(shownAs(solid(20, 20, 0), box, page, half)).toBe("differs");
    // A pale picture with visible shapes is not blank: a light-grey ring on white, a pastel
    // patch on pale yellow.
    const ring = paint(20, 20, (x, y) =>
      Math.abs(Math.hypot(x - 10, y - 10) - 6) < 1 ? [225, 225, 225, 255] : [255, 255, 255, 255],
    );
    // The page draws the picture in its box, scaled.
    const drawnWith = (pic: { data: Uint8ClampedArray }) =>
      paint(100, 100, (x, y) => {
        if (x < 10 || x >= 60 || y < 10 || y >= 60) return [255, 255, 255, 255];
        const s = (Math.floor(((y - 10) * 20) / 50) * 20 + Math.floor(((x - 10) * 20) / 50)) * 4;
        return [...pic.data.subarray(s, s + 4)] as Px;
      });
    expect(shownAs(ring, box, page, drawnWith(ring))).toBe("same");
    // Hidden (the page shows plain paper there), it is blank however pale.
    expect(shownAs(ring, box, page, solid(100, 100, 255))).toBe("blank");
    const patch = paint(20, 20, (x) => (x < 10 ? [255, 250, 210, 255] : [215, 235, 255, 255]));
    expect(shownAs(patch, box, page, drawnWith(patch))).toBe("same");
    // Faint grey blobs where the page draws strong lines elsewhere: same places, other shapes.
    const blobs = paint(20, 20, (_x, y) =>
      y >= 4 && y < 8 ? [215, 215, 215, 255] : [255, 255, 255, 255],
    );
    const lines = paint(100, 100, (x, y) => {
      if (x < 10 || x >= 60 || y < 10 || y >= 60) return [255, 255, 255, 255];
      if (y >= 20 && y < 30) return [250, 232, 200, 255]; // a pale box over the blobs
      return x >= 33 && x < 37 ? [200, 30, 30, 255] : [255, 255, 255, 255]; // a red line
    });
    expect(shownAs(blobs, box, page, lines)).toBe("differs");
    // The same faint picture drawn darker by the page is still the same picture.
    const darker = drawnWith(
      paint(20, 20, (_x, y) => (y >= 4 && y < 8 ? [120, 120, 120, 255] : [255, 255, 255, 255])),
    );
    expect(shownAs(blobs, box, page, darker)).toBe("same");
    // Grey shapes the page paints cream: the same places, not the same picture.
    const greyBox = paint(20, 20, (x, y) =>
      x >= 4 && x < 16 && y >= 4 && y < 16 ? [205, 207, 207, 255] : [255, 255, 255, 255],
    );
    const creamBox = paint(20, 20, (x, y) =>
      x >= 4 && x < 16 && y >= 4 && y < 16 ? [248, 238, 208, 255] : [255, 255, 255, 255],
    );
    expect(shownAs(greyBox, box, page, drawnWith(creamBox))).toBe("differs");
    expect(shownAs(creamBox, box, page, drawnWith(creamBox))).toBe("same");
    // Without a drawing to compare with, the picture is kept.
    expect(shownAs(picture, box, page, undefined)).toBe("same");
  });

  // Pale pictures (darkest pixels lighter than the old 0.8 grey cut) are pictures.
  const pale: Record<string, (x: number, y: number) => [number, number, number]> = {
    // A watercolour wash: a soft gradient with two soft blooms, nothing darker than 0.9 grey.
    watercolour: (x, y) => {
      const u = x / 400;
      const v = y / 200;
      const base = 248 - 12 * u;
      const blue = Math.exp(-((u - 0.3) ** 2 + (v - 0.4) ** 2) / 0.02);
      const pink = Math.exp(-((u - 0.7) ** 2 + (v - 0.6) ** 2) / 0.015);
      return [base - 26 * blue, base - 12 * blue - 22 * pink, base - 14 * pink];
    },
    // A pastel map: six regions in pastel fills, with pale borders.
    map: (x, y) => {
      const seeds = [
        [60, 50],
        [200, 40],
        [340, 70],
        [90, 160],
        [230, 150],
        [350, 170],
      ];
      const fills: Array<[number, number, number]> = [
        [255, 224, 224],
        [224, 240, 255],
        [224, 255, 224],
        [255, 248, 200],
        [240, 224, 255],
        [255, 235, 210],
      ];
      const d = seeds.map(([sx = 0, sy = 0]) => Math.hypot(x - sx, y - sy));
      const order = d.map((_, i) => i).sort((a, b) => (d[a] ?? 0) - (d[b] ?? 0));
      const [a = 0, b = 0] = order;
      if ((d[b] ?? 0) - (d[a] ?? 0) < 2) return [205, 205, 212];
      return fills[a] ?? [255, 255, 255];
    },
    // A light-grey line diagram: two boxes and a line between them, at 0.84 grey.
    diagram: (x, y) => {
      const frame = (x0: number, y0: number, x1: number, y1: number) =>
        x >= x0 &&
        x <= x1 &&
        y >= y0 &&
        y <= y1 &&
        (x - x0 < 3 || x1 - x < 3 || y - y0 < 3 || y1 - y < 3);
      const link = y >= 99 && y <= 101 && x > 150 && x < 250;
      return frame(30, 50, 150, 150) || frame(250, 50, 370, 150) || link
        ? [214, 214, 214]
        : [255, 255, 255];
    },
  };

  it("keeps pale pictures: a watercolour, a pastel map, a light-grey diagram", async () => {
    const pdf = await makePdf([
      {
        texts: [
          { text: words, x: 40, y: 40 },
          { text: words, x: 40, y: 180 },
          { text: words, x: 40, y: 320 },
          { text: words, x: 40, y: 460 },
        ],
        images: Object.values(pale).map((paint, i) => ({
          x: 60,
          y: 60 + 140 * i,
          width: 200,
          height: 100,
          pixels: [400, 200] as [number, number],
          paint,
        })),
      },
    ]);
    const files = unzipSync((await convertPdf(pdf, { extractor })).epub as Uint8Array);
    const pictures = Object.keys(files)
      .filter((f) => /\/img-p\d+-\d+\./.test(f))
      .sort();
    // All three keep their own pixels (PNG).
    expect(pictures).toEqual([
      "OEBPS/images/img-p1-1.png",
      "OEBPS/images/img-p1-2.png",
      "OEBPS/images/img-p1-3.png",
    ]);
  });

  it("drops a picture of one colour, a fill under the page's text; the words come out as text", async () => {
    const white = (): [number, number, number] => [255, 255, 255];
    const pdf = await makePdf([
      {
        texts: [
          { text: words, x: 40, y: 40 },
          // Real words on a white panel picture (a flowchart box).
          { text: "Allocation of deficiencies", x: 80, y: 100 },
          // Real words under a stencil only the page shows.
          { text: "Stencil label", x: 80, y: 335 },
          { text: words, x: 40, y: 380 },
          { text: words, x: 40, y: 440 },
        ],
        images: [
          { x: 60, y: 80, width: 200, height: 50, pixels: [400, 100], paint: white },
          {
            x: 60,
            y: 220,
            width: 200,
            height: 100,
            pixels: [400, 200],
            paint: () => [252, 252, 252],
            cover: { grey: 0.1, fraction: 0.3 },
          },
        ],
      },
    ]);
    const files = unzipSync((await convertPdf(pdf, { extractor })).epub as Uint8Array);
    const pictures = Object.keys(files).filter((f) => /\/img-p\d+-\d+\./.test(f));
    // The white panel and the near-white one the page draws a stencil over are fills: neither
    // is a picture, whatever the page draws on them.
    expect(pictures).toEqual([]);
    const text = Object.entries(files)
      .filter(([f]) => f.endsWith(".xhtml"))
      .map(([, b]) => new TextDecoder().decode(b))
      .join("");
    expect(text).toContain("Allocation of deficiencies");
    expect(text).toContain("Stencil label");
  });

  it("tells a one-colour fill from a dark panel with sparse dots", () => {
    const panel = (w: number, h: number, at: (x: number, y: number) => number[]) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) data.set([...at(x, y), 255], (y * w + x) * 4);
      return { data, width: w, height: h };
    };
    // A black fill with JPEG-like noise of a few levels is one colour.
    const fill = panel(200, 100, (x, y) => [(x * 7 + y * 3) % 6, (x + y) % 5, (x * y) % 4]);
    expect(offColour(fill).off).toBeLessThanOrEqual(FILL_MAX_OFF);
    // A fluorescence micrograph: black with a few tiny green cells (0.16 % of the area).
    const cells = panel(200, 100, (x, y) => (x % 50 < 2 && y % 50 < 2 ? [20, 180, 40] : [0, 0, 0]));
    expect(offColour(cells).off).toBeGreaterThan(FILL_MAX_OFF);
    // One colour is a fill only where the page shows that colour behind what it draws on it:
    // a black picture the page shows as a logo on white (its mask gives the shape) is not.
    const page = { width: 100, height: 100 };
    const box = { x: 10, y: 10, width: 50, height: 50 };
    const drawn = (inside: (x: number, y: number) => number[]) =>
      panel(100, 100, (x, y) =>
        x >= 10 && x < 60 && y >= 10 && y < 60 ? inside(x, y) : [255, 255, 255],
      );
    const black = panel(40, 40, () => [0, 0, 0]);
    const words = (x: number, y: number) => (y % 6 === 0 && x % 3 ? [255, 255, 255] : [0, 0, 0]);
    expect(isFill(black, box, page, drawn(words)).fill).toBe(true);
    const logo = (x: number, y: number) =>
      (x - 35) ** 2 + (y - 35) ** 2 < 100 ? [0, 0, 0] : [255, 255, 255];
    expect(isFill(black, box, page, drawn(logo)).fill).toBe(false);
  });

  it("checks pictures handed over as JPEG too, and keeps the original file", async () => {
    // A shown picture and one painted over in white; the extractor hands both over as the JPEG
    // of the shown picture.
    const pdf = await makePdf([
      {
        texts: [
          { text: words, x: 40, y: 40 },
          { text: words, x: 40, y: 180 },
          { text: words, x: 40, y: 320 },
        ],
        images: [
          { x: 60, y: 60, width: 200, height: 100, pixels: [400, 200], paint: pale.map },
          {
            x: 60,
            y: 200,
            width: 200,
            height: 100,
            pixels: [400, 200],
            paint: pale.map,
            cover: { grey: 1 },
          },
        ],
      },
    ]);
    const session = await extractor.open(pdf);
    try {
      const render = session.render;
      if (!render) throw new Error("no renderer");
      const box = (y: number) => ({ x: 60, y, width: 200, height: 100 });
      const jpeg = await render(0, { box: box(60), scale: 2, format: "jpeg" });
      const bytes = jpeg?.encoded?.bytes;
      expect(jpeg?.encoded?.mediaType).toBe("image/jpeg");
      if (!bytes) return;
      const page: ImagePage = {
        index: 0,
        width: 420,
        height: 595,
        kind: "text",
        images: ["a", "b"].map((id, i) => ({
          id,
          box: box(60 + 140 * i),
          pixelWidth: 400,
          pixelHeight: 200,
        })),
        lines: [],
      };
      const encoded: ImageBytes = { encoded: { bytes, mediaType: "image/jpeg" } };
      const result = await placeFigures({
        blocks: [],
        pages: [page],
        source: { image: async () => encoded, render },
      });
      expect(Object.values(result.images).map((i) => i.bytes)).toEqual([bytes]);
      expect(result.dropped).toEqual([{ pageIndex: 0, id: "b", reason: "not shown" }]);
    } finally {
      await session.close();
    }
  });
});

describe("W-134 a crop that is the page's text is not a picture", () => {
  // A 100 × 100 point page drawn at one pixel per point, white, with grey ink where asked.
  const drawing = (inked: Array<[number, number, number, number]>) => {
    const data = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    for (const [x0, y0, x1, y1] of inked)
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) data.set([40, 40, 40, 255], (y * 100 + x) * 4);
    return { data, width: 100, height: 100 };
  };
  const page = { width: 100, height: 100 };
  const box = { x: 10, y: 10, width: 80, height: 80 };
  const lines = [20, 40, 60].map((y) => ({ box: { x: 15, y, width: 70, height: 8 } }));
  const glyphs: Array<[number, number, number, number]> = [20, 40, 60].map((y) => [
    16,
    y + 1,
    84,
    y + 7,
  ]);

  it("measures a boxed panel's ink as under its text lines", () => {
    const share = inkBesideText(box, lines, page, drawing(glyphs));
    expect(share).toBeLessThanOrEqual(CROP_INK_BESIDE_TEXT);
  });

  it("measures a drawing with labels as mostly beside them", () => {
    const share = inkBesideText(
      box,
      lines,
      page,
      drawing([...glyphs, [15, 70, 85, 88], [15, 29, 85, 39]]),
    );
    expect(share).toBeGreaterThan(CROP_INK_BESIDE_TEXT);
  });

  it("says nothing without text lines inside", () => {
    expect(inkBesideText(box, [], page, drawing(glyphs))).toBeUndefined();
  });
});
