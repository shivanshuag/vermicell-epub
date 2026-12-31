// WP-AC round: JPEG 2000 pictures decode (W-580); photos handed over as pixels are written as
// JPEGs (W-581).

import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
} from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { extractor } from "../../test/pdf.ts";
import { encodePicture } from "./s16-images.ts";

// A 24 × 16 px JPEG 2000 file (red at the top shading to blue at the bottom), written by an
// image tool for this test.
const JP2 =
  "AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABgAAw8HAAAAAAAPY29scgEAAAAAABAAAAEpanAyY/9P/1EALwAAAAAAGAAAABAAAAAAAAAAAAAAABgAAAAQAAAAAAAAAAAAAw8BAQ8BAQ8BAf9SAAwAAAABAQQEBAAB/1wAEECAiIiQiIiQiIiQiIiQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS4w/5AACgAAAAAApQAB/5PP/DAMCT9Pz/wwEAJn5Qff+JAgAktFT4Cn/iQIAmflB6f+JAgJH4cHgKP/BgOACzt4OUwFSKP/BgOADBbAHKYCjICh/0GDQAOCX3Y+64MB62cCxAuh/0GDQADSV3Y+64MB62cCxAuAoP9gAmBSKkwLp80AMpnnqxb/TgSEyv9/oP9gAmBS5q6F0+aAGUzz1Yt/zgSEyv9//9k=";

/** A page with a line of text and the JPEG 2000 picture drawn at 40, 60 (240 × 160 pt). */
async function jpxPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 595]);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  page.drawText("A line of body text so that the page reads as a text page.", {
    x: 40,
    y: 560,
    size: 11,
    font,
  });
  const bytes = Uint8Array.from(atob(JP2), (c) => c.charCodeAt(0));
  // The image data is the JPEG 2000 file as it is.
  const raw = doc.context.stream(bytes, {
    Type: "XObject",
    Subtype: "Image",
    Width: 24,
    Height: 16,
    ColorSpace: "DeviceRGB",
    BitsPerComponent: 8,
    Filter: "JPXDecode",
  });
  const name = page.node.newXObject("Im", doc.context.register(raw));
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(240, 0, 0, 160, 40, 375),
    drawObject(name),
    popGraphicsState(),
  );
  return new Uint8Array(await doc.save({ useObjectStreams: false }));
}

describe("W-580 JPEG 2000 pictures", () => {
  it("renders with the bundled JavaScript decoder when WASM initialization fails", async () => {
    const pdf = await jpxPdf();
    const instantiate = vi
      .spyOn(WebAssembly, "instantiate")
      .mockRejectedValueOnce(new Error("Injected decoder initialization failure"));
    try {
      const session = await extractor.open(pdf);
      try {
        const out = await session.render?.(0, { scale: 1, raw: true });
        expect(instantiate).toHaveBeenCalledTimes(1);
        const pixels = out?.rgba?.data ?? new Uint8ClampedArray();
        // Sample inside the picture. A missing picture leaves this pixel white.
        const offset = (65 * 420 + 160) * 4;
        expect(pixels[offset]).toBeGreaterThan(200);
        expect(pixels[offset + 1]).toBeLessThan(80);
      } finally {
        await session.close();
      }
    } finally {
      instantiate.mockRestore();
    }
  });

  it("decodes the picture's pixels (should fire)", async () => {
    const session = await extractor.open(await jpxPdf());
    try {
      let shown: { id: string } | undefined;
      for await (const page of session.pages()) shown ??= page.images[0];
      expect(shown).toBeDefined();
      const bytes = await session.image(0, shown?.id ?? "");
      const rgba = bytes?.rgba;
      expect(rgba?.width).toBe(24);
      expect(rgba?.height).toBe(16);
      const d = rgba?.data ?? new Uint8ClampedArray();
      // Top row red, bottom row blue.
      expect(d[0]).toBeGreaterThan(200);
      expect(d[2]).toBeLessThan(60);
      const last = 24 * 15 * 4;
      expect(d[last]).toBeLessThan(60);
      expect(d[last + 2]).toBeGreaterThan(200);
    } finally {
      await session.close();
    }
  });

  it("draws the picture in a render of the page (should fire)", async () => {
    const session = await extractor.open(await jpxPdf());
    try {
      for await (const _ of session.pages()) void _;
      const out = await session.render?.(0, {
        scale: 1,
        raw: true,
        box: { x: 40, y: 60, width: 240, height: 160 },
      });
      const d = out?.rgba?.data ?? new Uint8ClampedArray();
      expect(out?.rgba?.width).toBe(240);
      // The middle of the top rows is red, not the white page.
      const o = (5 * 240 + 120) * 4;
      expect(d[o]).toBeGreaterThan(200);
      expect(d[o + 1]).toBeLessThan(80);
    } finally {
      await session.close();
    }
  });
});

describe("W-581 photos handed over as pixels", () => {
  const size = 64;
  const picture = (paint: (x: number, y: number) => number[]) => {
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) data.set(paint(x, y), (y * size + x) * 4);
    return { rgba: { data, width: size, height: size } };
  };
  // Noise compresses badly as PNG, as a photo does.
  let seed = 7;
  const noise = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return (seed >> 16) & 255;
  };
  const photo = picture(() => [noise(), noise(), noise(), 255]);
  const jpeg = async () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  it("writes a photo as a JPEG (should fire)", async () => {
    const out = await encodePicture(photo, jpeg);
    expect(out?.mediaType).toBe("image/jpeg");
    expect(out?.width).toBe(size);
  });

  it("keeps a flat drawing, a see-through picture, or no encoder as PNG (should not fire)", async () => {
    const chart = picture((x) => (x < 20 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    expect((await encodePicture(chart, jpeg))?.mediaType).toBe("image/png");
    const seeThrough = picture(() => [noise(), noise(), noise(), 128]);
    expect((await encodePicture(seeThrough, jpeg))?.mediaType).toBe("image/png");
    expect((await encodePicture(photo))?.mediaType).toBe("image/png");
  });
});
