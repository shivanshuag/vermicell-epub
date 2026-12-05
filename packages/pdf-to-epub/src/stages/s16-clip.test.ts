// W-133: a picture placed larger than its clip shows only the clipped part.

import { unzipSync, unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { extractor, makePdf, readPages } from "../../test/pdf.ts";
import { imageSize } from "../epub/png.ts";
import { convertPdf } from "../index.ts";
import { cropScale, orientRgba } from "./s16-images.ts";

const words = "A line of body text so that the page reads as a text page with figures.";

/** RGB(A) pixels of a PNG written with filter 0 rows (as the package's encoder writes them). */
function pngPixels(png: Uint8Array): { px: Uint8Array; width: number; height: number; ch: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let o = 8;
  let width = 0;
  let height = 0;
  let ch = 3;
  const idat: Uint8Array[] = [];
  while (o < png.length) {
    const len = view.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const data = png.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") {
      width = view.getUint32(o + 8);
      height = view.getUint32(o + 12);
      ch = data[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(data);
    o += 12 + len;
  }
  const all = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  let k = 0;
  for (const d of idat) {
    all.set(d, k);
    k += d.length;
  }
  const raw = unzlibSync(all);
  const px = new Uint8Array(width * height * ch);
  for (let y = 0; y < height; y++)
    px.set(raw.subarray(y * (width * ch + 1) + 1, (y + 1) * (width * ch + 1)), y * width * ch);
  return { px, width, height, ch };
}

// A 400 × 200 px photo placed at (40, 60), 340 × 170 pt; the clip shows 60…200 × 80…180 pt of
// it, which is pixels 23.5…188 × 23.5…141. Green and blue stripes there (with a little margin), red outside.
const photo = (x: number, y: number): [number, number, number] =>
  x >= 20 && x < 192 && y >= 20 && y < 145
    ? (x + y) % 40 < 20
      ? [40, 160, 60]
      : [20, 90, 140]
    : [200, 30, 30];
const page = (clip: { ellipse?: boolean }) => ({
  texts: [
    { text: words, x: 40, y: 40 },
    // Beside the clipped picture, over the part of the photo the clip cuts away.
    { text: "Text beside the photo", x: 220, y: 110 },
    { text: "More text beside it", x: 220, y: 150 },
    { text: words, x: 40, y: 300 },
    { text: words, x: 40, y: 360 },
    { text: words, x: 40, y: 420 },
    { text: words, x: 40, y: 480 },
  ],
  images: [
    {
      x: 40,
      y: 60,
      width: 340,
      height: 170,
      pixels: [400, 200] as [number, number],
      paint: photo,
      clip: { x: 60, y: 80, width: 140, height: 100, ...clip },
    },
  ],
});

describe("W-133 clipped pictures", () => {
  it("gives the image the clipped box", async () => {
    const [p] = await readPages(await makePdf([page({})]));
    const img = p?.images[0];
    expect(img?.box.x).toBeCloseTo(60, 1);
    expect(img?.box.y).toBeCloseTo(80, 1);
    expect(img?.box.width).toBeCloseTo(140, 1);
    expect(img?.box.height).toBeCloseTo(100, 1);
    expect(img?.crop?.map((v) => +v.toFixed(3))).toEqual([0.059, 0.118, 0.471, 0.706]);
  });

  it("keeps only the clipped part of the pixels, no neighbouring text", async () => {
    const files = unzipSync(
      (await convertPdf(await makePdf([page({})]), { extractor })).epub as Uint8Array,
    );
    const names = Object.keys(files).filter((f) => /\/img-p\d+-\d+\./.test(f));
    expect(names).toEqual(["OEBPS/images/img-p1-1.png"]);
    const { px, width, height, ch } = pngPixels(files[names[0] as string] as Uint8Array);
    // About 165 × 118 px of the photo's own pixels.
    expect(Math.abs(width - 165)).toBeLessThanOrEqual(2);
    expect(Math.abs(height - 118)).toBeLessThanOrEqual(2);
    let red = 0;
    let light = 0;
    for (let i = 0; i < px.length; i += ch) {
      if ((px[i] ?? 0) > 150 && (px[i + 1] ?? 0) < 80) red++;
      if ((px[i] ?? 0) > 230 && (px[i + 1] ?? 0) > 230) light++;
    }
    expect(red).toBe(0); // nothing the clip cut away
    expect(light).toBe(0); // no paper, no text beside it
  });

  it("renders a picture clipped to a shape, inside the shape's box", async () => {
    const files = unzipSync(
      (await convertPdf(await makePdf([page({ ellipse: true })]), { extractor }))
        .epub as Uint8Array,
    );
    const names = Object.keys(files).filter((f) => /\/img-p\d+-\d+\./.test(f));
    expect(names).toEqual(["OEBPS/images/img-p1-1.jpg"]);
    const size = imageSize(files[names[0] as string] as Uint8Array);
    // The ellipse's box, 140 × 100 pt, drawn at the image's resolution.
    expect((size?.width ?? 0) / (size?.height ?? 1)).toBeCloseTo(1.4, 1);
  });
});

describe("crop scale (W-132/W-133)", () => {
  const box = { x: 0, y: 0, width: 200, height: 100 };
  it("draws a crop at the image's own resolution", () => {
    expect(cropScale({ box, pixelWidth: 400, pixelHeight: 200 })).toBeCloseTo(2);
    // A quarter turn: long side over long side.
    const orient: [number, number, number, number] = [0, 1, 1, 0];
    expect(cropScale({ box, pixelWidth: 200, pixelHeight: 400, orient })).toBeCloseTo(2);
    // A shape clip: its pixels span the box the image was placed at.
    const placed = { x: 0, y: 0, width: 400, height: 200 };
    expect(
      cropScale({ box, pixelWidth: 400, pixelHeight: 200, clipShape: true, placed }),
    ).toBeCloseTo(1);
  });
  it("draws no more than a float may be drawn at", () => {
    // 10 000 px across 200 pt: the W-114 zoom (FLOAT_ZOOM_PX across, FLOAT_ZOOM_MAX_AREA px²).
    const s = cropScale({ box, pixelWidth: 10_000, pixelHeight: 5000 });
    expect(200 * s * 100 * s).toBeLessThanOrEqual(1_000_000 * 1.0001);
    expect(200 * s).toBeLessThanOrEqual(2400);
  });
});

describe("W-132 a picture is turned to face the way the page draws it", () => {
  it("keeps an upside-down table as its own pixels, the right way up", async () => {
    // Dark rows in the top quarter of the image; drawn upside down they show at the bottom.
    const table = (_x: number, y: number): [number, number, number] =>
      y < 50 ? [30, 30, 30] : y % 20 < 2 ? [120, 120, 120] : [250, 250, 250];
    const pdf = await makePdf([
      {
        texts: [
          { text: words, x: 40, y: 40 },
          { text: words, x: 40, y: 180 },
          { text: words, x: 40, y: 320 },
          { text: words, x: 40, y: 460 },
        ],
        images: [
          { x: 60, y: 60, width: 200, height: 100, pixels: [400, 200], paint: table, flip: true },
        ],
      },
    ]);
    const files = unzipSync((await convertPdf(pdf, { extractor })).epub as Uint8Array);
    const names = Object.keys(files).filter((f) => /\/img-p\d+-\d+\./.test(f));
    expect(names).toEqual(["OEBPS/images/img-p1-1.png"]);
    const { px, width, height, ch } = pngPixels(files[names[0] as string] as Uint8Array);
    const grey = (y: number) => px[(y * width + Math.floor(width / 2)) * ch] ?? 0;
    expect(grey(height - 5)).toBeLessThan(60);
    expect(grey(5)).toBeGreaterThan(200);
  });

  it("turns pixels by the placement's axes", () => {
    // 3 × 2 px, each pixel's red its index.
    const img = { data: new Uint8ClampedArray(24), width: 3, height: 2 };
    for (let i = 0; i < 6; i++) img.data[i * 4] = i;
    const red = (o: [number, number, number, number]) => {
      const r = orientRgba(img, o);
      return [r.width, r.height, ...Array.from({ length: 6 }, (_, i) => r.data[i * 4])];
    };
    expect(red([1, 0, 0, -1])).toEqual([3, 2, 0, 1, 2, 3, 4, 5]); // upright
    expect(red([-1, 0, 0, -1])).toEqual([3, 2, 2, 1, 0, 5, 4, 3]); // mirrored
    expect(red([1, 0, 0, 1])).toEqual([3, 2, 3, 4, 5, 0, 1, 2]); // upside down
    // A quarter turn: the image's first column lands along the top.
    const q = orientRgba(img, [0, 1, 1, 0]);
    expect([q.width, q.height]).toEqual([2, 3]);
  });
});
