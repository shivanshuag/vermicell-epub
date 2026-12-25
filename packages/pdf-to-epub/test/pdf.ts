// Test helpers: synthetic PDFs drawn with pdf-lib, and pages read back through the pdf.js
// extractor. Coordinates here are top-left origin (y is the baseline), like the pipeline's.

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { zlibSync } from "fflate";
import {
  appendBezierCurve,
  beginText,
  clip,
  closePath,
  degrees,
  endPath,
  endText,
  grayscale,
  moveTo,
  PDFDocument,
  type PDFFont,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  StandardFonts,
  setFillingGrayscaleColor,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
} from "pdf-lib";
import { crc32 } from "../src/epub/zip.ts";
import { pdfjsExtractor } from "../src/extract/pdfjs.ts";
import type { ItemsPage } from "../src/types.ts";

export interface TextSpec {
  text: string;
  x: number;
  /** Baseline, from the top of the page. */
  y: number;
  size?: number;
  font?: keyof typeof StandardFonts;
  /** Degrees counter-clockwise. */
  rotate?: number;
  /** Drawn invisibly (text render mode 3), the way an OCR layer sits over a scan. */
  invisible?: boolean;
  /** Drawn inside a rectangle clip (top-left origin, points). */
  clip?: { x: number; y: number; width: number; height: number };
  /** Filled in this grey (0 black … 1 white); black without. */
  grey?: number;
  /** A white rectangle painted once the text is drawn (top-left origin, points). */
  cover?: { x: number; y: number; width: number; height: number; opacity?: number };
  /** More runs in the same text object, each placed from this run's start by `dx`, `dy` (y
   * down) and filled in its own grey: pdf.js may read them as one item with it. */
  runs?: Array<{ text: string; dx: number; dy: number; grey?: number; size?: number }>;
}

export interface ImageSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Pixel size of the generated PNG. */
  pixels?: [number, number];
  /** A filled rectangle drawn over the top `fraction` (default all) of the image, in grey 0…1. */
  cover?: { grey: number; fraction?: number };
  /** Drawn upside down (a negative height in the placement matrix). */
  flip?: boolean;
  /** The picture's colour at each pixel (0…255 RGB); the mid-grey picture of grayPng without. */
  paint?: (x: number, y: number) => [number, number, number];
  /** Drawn inside a clip (top-left origin, points): a rectangle, or the ellipse inside it. */
  clip?: { x: number; y: number; width: number; height: number; ellipse?: boolean };
}

export interface PageSpec {
  width?: number;
  height?: number;
  texts?: TextSpec[];
  images?: ImageSpec[];
  /** A picture of the whole page painted over everything else: a scan over its text layer. */
  scan?: boolean;
  /** Thin lines, end to end (top-left origin, points). */
  rules?: Array<{ from: [number, number]; to: [number, number] }>;
}

export async function makePdf(pages: PageSpec[], info: { title?: string; author?: string } = {}) {
  const doc = await PDFDocument.create();
  if (info.title) doc.setTitle(info.title);
  if (info.author) doc.setAuthor(info.author);
  const fonts = new Map<string, PDFFont>();
  const font = async (name: keyof typeof StandardFonts) => {
    let f = fonts.get(name);
    if (!f) {
      f = await doc.embedFont(StandardFonts[name]);
      fonts.set(name, f);
    }
    return f;
  };
  for (const spec of pages) {
    const width = spec.width ?? 420;
    const height = spec.height ?? 595;
    const page = doc.addPage([width, height]);
    for (const img of spec.images ?? []) {
      const [pw, ph] = img.pixels ?? [600, 800];
      const png = await doc.embedPng(img.paint ? rgbPng(pw, ph, img.paint) : grayPng(pw, ph));
      if (img.clip) {
        const c = img.clip;
        const y0 = height - c.y - c.height;
        page.pushOperators(pushGraphicsState());
        if (c.ellipse) {
          // Four Bézier quarters.
          const k = 0.5523;
          const [cx, cy, rx, ry] = [
            c.x + c.width / 2,
            y0 + c.height / 2,
            c.width / 2,
            c.height / 2,
          ];
          page.pushOperators(
            moveTo(cx + rx, cy),
            appendBezierCurve(cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry),
            appendBezierCurve(cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy),
            appendBezierCurve(cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry),
            appendBezierCurve(cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy),
            closePath(),
          );
        } else page.pushOperators(rectangle(c.x, y0, c.width, c.height));
        page.pushOperators(clip(), endPath());
      }
      page.drawImage(png, {
        x: img.x,
        y: img.flip ? height - img.y : height - img.y - img.height,
        width: img.width,
        height: img.flip ? -img.height : img.height,
      });
      if (img.clip) page.pushOperators(popGraphicsState());
      if (img.cover) {
        const h = img.height * (img.cover.fraction ?? 1);
        page.drawRectangle({
          x: img.x,
          y: height - img.y - h,
          width: img.width,
          height: h,
          color: grayscale(img.cover.grey),
        });
      }
    }
    for (const { from, to } of spec.rules ?? [])
      page.drawLine({
        start: { x: from[0], y: height - from[1] },
        end: { x: to[0], y: height - to[1] },
        thickness: 0.5,
      });
    for (const t of spec.texts ?? []) {
      if (t.runs) {
        const f = await font(t.font ?? "TimesRoman");
        const key = page.node.newFontDictionary(f.name, f.ref);
        page.pushOperators(beginText(), setFontAndSize(key, 1));
        for (const r of [{ text: t.text, dx: 0, dy: 0, grey: t.grey, size: t.size }, ...t.runs]) {
          const size = r.size ?? t.size ?? 11;
          page.pushOperators(
            setTextMatrix(size, 0, 0, size, t.x + r.dx, height - t.y - r.dy),
            setFillingGrayscaleColor(r.grey ?? 0),
            showText(f.encodeText(r.text)),
          );
        }
        page.pushOperators(endText());
        continue;
      }
      if (t.invisible) page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
      if (t.clip) {
        const c = t.clip;
        page.pushOperators(
          pushGraphicsState(),
          rectangle(c.x, height - c.y - c.height, c.width, c.height),
          clip(),
          endPath(),
        );
      }
      page.drawText(t.text, {
        x: t.x,
        y: height - t.y,
        size: t.size ?? 11,
        font: await font(t.font ?? "TimesRoman"),
        rotate: t.rotate ? degrees(t.rotate) : undefined,
        ...(t.grey !== undefined ? { color: grayscale(t.grey) } : {}),
      });
      if (t.clip) page.pushOperators(popGraphicsState());
      if (t.cover) {
        const { x, y, width: w, height: h, opacity } = t.cover;
        const box = { x, y: height - y - h, width: w, height: h };
        page.drawRectangle({ ...box, color: grayscale(1), opacity });
      }
      if (t.invisible) page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
    }
    if (spec.scan)
      page.drawImage(await doc.embedPng(grayPng(600, 800)), { x: 0, y: 0, width, height });
  }
  return new Uint8Array(await doc.save());
}

/** Width of `text` in a standard font, to place words next to each other. */
export async function textWidth(
  text: string,
  size: number,
  name: keyof typeof StandardFonts = "TimesRoman",
) {
  const doc = await PDFDocument.create();
  return (await doc.embedFont(StandardFonts[name])).widthOfTextAtSize(text, size);
}

const pdfjsRoot = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
export const extractor = pdfjsExtractor({
  standardFontDataUrl: `${join(pdfjsRoot, "standard_fonts")}/`,
});

export async function readPages(bytes: Uint8Array): Promise<ItemsPage[]> {
  const session = await extractor.open(bytes);
  const pages: ItemsPage[] = [];
  try {
    for await (const page of session.pages()) if (page.entry === "items") pages.push(page);
  } finally {
    await session.close();
  }
  return pages;
}

/** A mid-grey PNG of the given size, its left third darker (so it is a picture, not a flat
 * panel, W-132), encoded by hand (filter 0 rows, zlib). */
export function grayPng(width: number, height: number): Uint8Array {
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw.fill(128, y * (width + 1) + 1, (y + 1) * (width + 1));
    raw.fill(64, y * (width + 1) + 1, y * (width + 1) + 1 + Math.floor(width / 3));
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 0, 0, 0, 0], 8); // 8-bit greyscale
  const chunks = [
    chunk("IHDR", ihdr),
    chunk("IDAT", zlibSync(raw)),
    chunk("IEND", new Uint8Array()),
  ];
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  const out = new Uint8Array(sig.length + chunks.reduce((n, c) => n + c.length, 0));
  out.set(sig);
  let offset = sig.length;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** An RGB PNG painted pixel by pixel. */
export function rgbPng(
  width: number,
  height: number,
  paint: (x: number, y: number) => [number, number, number],
): Uint8Array {
  const row = width * 3 + 1;
  const raw = new Uint8Array(row * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) raw.set(paint(x, y), y * row + 1 + x * 3);
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return png([chunk("IHDR", ihdr), chunk("IDAT", zlibSync(raw)), chunk("IEND", new Uint8Array())]);
}

function png(chunks: Uint8Array[]): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  const out = new Uint8Array(sig.length + chunks.reduce((n, c) => n + c.length, 0));
  out.set(sig);
  let offset = sig.length;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
