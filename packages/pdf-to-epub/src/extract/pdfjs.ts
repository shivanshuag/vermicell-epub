// The pdf.js extractor (Apache-2.0). It reads each page's text items, the images it draws,
// its links and tags, plus the document's outline, page labels and metadata, and hands them
// over in top-left-origin points (rules §1.1).
//
// pdf.js normally parses in its own Web Worker. We never start one: importing its worker
// module puts the parser on `globalThis.pdfjsWorker`, and pdf.js then runs it in the calling
// thread. That works the same in Node (tests, CLI) and inside our own Web Worker, where a
// nested worker would be slow or unsupported. Nothing here touches the DOM.

import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { CACHE_BYTES, MAX_PATHS_PER_PAGE, ROTATION_TOL } from "../constants.ts";
import { encodePng } from "../epub/png.ts";
import {
  type ItemPlace,
  type NamedGlyph,
  renameByGlyphs,
  reorderByGlyphs,
  unplacedNames,
} from "../script/glyph-units.ts";
import {
  drawsSigns,
  hasLegacyName,
  isVisarga,
  legacyReading,
  NO_WIDTH,
  NUKTA_FIRST,
  VISARGA_OR_COLON,
} from "../script/legacy-hindi.ts";
import {
  agreedNames,
  DRAWN,
  inDrawingOrder,
  nameByTables,
  SHAPED_SCRIPT,
  writingOrder,
} from "../script/shaped.ts";
import { closeUnjoined, unjoinedItems } from "../script/unjoined.ts";
import { isMathFont } from "../stages/fonts.ts";
import type { LateLetter } from "../stages/late-letters.ts";
import { mathAlphabet } from "../stages/s2-characters.ts";
import { glyphNameToUnicode } from "../stages/s2-glyphs.ts";
import { holdsSentence } from "../stages/s16-sideways.ts";
import type {
  BlankWidget,
  Box,
  Destination,
  DocumentInfo,
  Extractor,
  ExtractorSession,
  FontInfo,
  ImageBytes,
  ItemsPage,
  Orient,
  OutlineEntry,
  PathBox,
  PdfLink,
  PdfMetadata,
  RawImage,
  RawItem,
  RenderOptions,
} from "../types.ts";
import { type AccentFont, type AccentGlyph, accentReader } from "./accent-marks.ts";
import {
  accentsToLetters,
  accentsToNext,
  type BackAccent,
  backAccents,
  foreAccents,
} from "./accents.ts";
import { type ActualTextReader, actualTextReader, type ShapedFont } from "./actual-text.ts";
import { cellGlyphs, cellWidths, closeCells } from "./cells.ts";
import { belowClip, settled } from "./clip-edge.ts";
import { type Cover, paintedOver } from "./covered.ts";
import { codedSigns, glyphNames, greekCapitals, lostSigns, reassignedMath } from "./font-names.ts";
import { type GlyphEvidence, GlyphShapes, type GlyphTally } from "./glyph-decision.ts";
import { inkedSpace, isLoaded } from "./inked-spaces.ts";
import { closeLetterGaps, letterGapsWanted } from "./letter-gaps.ts";
import { givenTwice } from "./masked-maths.ts";
import {
  contours,
  fontLayout,
  layoutSign,
  MASK_MIN_CODES,
  readFontGlyphs,
  readLetterFont,
  readMasked,
  suspectText,
  unreadText,
  WORD_MIN_LETTERS,
} from "./math-fonts.ts";
import { glyphPageWanted, type MathFont, mathGlyphs } from "./math-glyphs.ts";
import { restoreMathSymbols } from "./math-symbols.ts";
import { closeMinusSigns, type MinusBar } from "./minus-signs.ts";
import {
  bodyPastWidth,
  closeNarrowLetters,
  isAccented,
  type NarrowLetter,
  narrowLetters,
} from "./narrow-letters.ts";
import { composeNegations, dropSizeVariants } from "./negation.ts";
import { evenScanLayer } from "./scan-layer.ts";
import { divideAtSigns } from "./signs-in-gaps.ts";
import {
  closeTracking,
  type Drawn,
  drawnOp,
  type GlyphOrMove,
  letterSpaced,
  movedApart,
  TRACKING_MIN_EM,
} from "./tracked.ts";
import { keepUnreadFractions, type UnreadInk } from "./unread-fractions.ts";
import { endWideBlanks } from "./wide-blanks.ts";
import {
  isSmall,
  learnWordFonts,
  readWordGlyphs,
  type WordFont,
  type WordGlyph,
  type WordMemory,
  wordMemory,
} from "./word-glyphs.ts";

export interface PdfjsOptions {
  /**
   * Directory URL (or path in Node) of pdf.js's `standard_fonts/`, for unembedded fonts. By
   * default the copies in the pdfjs-dist package are used (W-120).
   */
  standardFontDataUrl?: string;
  /**
   * Directory URL (or path in Node) of pdf.js's `cmaps/`, for CJK fonts without a ToUnicode map.
   * By default the copies in the pdfjs-dist package are used (W-120).
   */
  cMapUrl?: string;
  /**
   * Read each page's text (default true). Off, pages come with no items: another extractor
   * (LiteParse, EdgeParse) supplies the text and pdf.js only the document facts, page sizes,
   * images and links.
   */
  text?: boolean;
}

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type Matrix = [number, number, number, number, number, number];
type Viewport = ReturnType<PDFPageProxy["getViewport"]>;
type TextContent = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;

let loading: Promise<Pdfjs> | undefined;

/**
 * Loads pdf.js with its parser in this thread. The legacy build runs on older phone browsers
 * too. In a browser worker the parser module also attaches itself to `self` and posts a
 * "ready" message; our worker protocol tags its own messages, so that one is ignored.
 */
function loadPdfjs(): Promise<Pdfjs> {
  loading ??= (async () => {
    await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    return import("pdfjs-dist/legacy/build/pdf.mjs");
  })();
  return loading;
}

export function pdfjsExtractor(options: PdfjsOptions = {}): Extractor {
  return {
    name: "pdfjs",
    async open(bytes, signal) {
      const pdfjs = await loadPdfjs();
      signal?.throwIfAborted();
      const task = pdfjs.getDocument({
        // pdf.js takes ownership of the buffer it is given; copy so the caller keeps theirs.
        data: bytes.slice(),
        verbosity: 0,
        fontExtraProperties: true,
        disableFontFace: true,
        useSystemFonts: false,
        standardFontDataUrl: options.standardFontDataUrl,
        cMapUrl: options.cMapUrl,
        cMapPacked: true,
        // W-580: pdf.js imports the JavaScript fallback from this directory if WASM fails.
        wasmUrl: isNode()
          ? new URL("wasm/", import.meta.resolve("pdfjs-dist/package.json")).href
          : undefined,
        // W-120: CMaps and standard fonts load on demand, from the caller's URLs or ours.
        BinaryDataFactory: BundledDataFactory,
        useWorkerFetch: false,
        // S16: inside a browser Web Worker there is no document to make canvases with.
        CanvasFactory: workerCanvasFactory(),
        // W-1295: nor a document to hold SVG filters in.
        FilterFactory: workerFilterFactory(),
        // W-1296: JPEGs are decoded by pdf.js's own decoder, as in Node (its default there),
        // never by the browser's ImageDecoder, which gives other pixels.
        isImageDecoderSupported: false,
      });
      let doc: PDFDocumentProxy;
      try {
        doc = await task.promise;
      } catch (err) {
        await task.destroy();
        throw err;
      }
      try {
        return await openSession(pdfjs, task, doc, options.text !== false, bytes);
      } catch (err) {
        await task.destroy();
        throw err;
      }
    },
  };
}

const isNode = () => typeof process !== "undefined" && typeof process.versions?.node === "string";

async function readLocal(url: URL | string): Promise<Uint8Array> {
  const fs = "node:fs/promises";
  const { readFile } = (await import(/* @vite-ignore */ fs)) as typeof import("node:fs/promises");
  return new Uint8Array(await readFile(url));
}

async function load(url: URL | string): Promise<Uint8Array> {
  const href = String(url);
  if (isNode() && !/^(https?|data|blob):/i.test(href)) {
    return readLocal(href.startsWith("file:") ? new URL(href) : href);
  }
  const res = await fetch(href);
  if (!res.ok) throw new Error(`${res.status} ${href}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * W-120 (new in language round): pdf.js's packed CMaps (Adobe-GB1, -CNS1, -Japan1, -Korea1) and
 * its standard-font files, which a CJK font without a ToUnicode map or an unembedded standard
 * font needs, ship with pdfjs-dist. pdf.js asks for one file at a time and only when a font needs
 * it, so books that don't need them never load them. A caller's own URLs win. In Node the files
 * are read from the installed package; in a browser bundle they are assets next to this module
 * (bundlers such as Vite copy each file the `new URL(…, import.meta.url)` patterns below match).
 */
class BundledDataFactory {
  readonly urls: Record<string, string | null | undefined>;
  constructor(urls: {
    cMapUrl?: string | null;
    standardFontDataUrl?: string | null;
  }) {
    // pdf.js also passes wasmUrl. Keep WASM reads on the validated bundled path below.
    this.urls = { cMapUrl: urls.cMapUrl, standardFontDataUrl: urls.standardFontDataUrl };
  }
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const base = this.urls[kind];
    if (base) return load(`${base}${filename}`);
    if (!/^[\w.+-]+$/.test(filename)) throw new Error(`Bad ${kind} file name: ${filename}`);
    if (kind === "cMapUrl") {
      if (isNode())
        return load(new URL(`cmaps/${filename}`, import.meta.resolve("pdfjs-dist/package.json")));
      const name = filename.replace(/\.bcmap$/, "");
      return load(new URL(`../../assets/pdfjs/cmaps/${name}.bcmap`, import.meta.url));
    }
    if (kind === "standardFontDataUrl") {
      if (isNode())
        return load(
          new URL(`standard_fonts/${filename}`, import.meta.resolve("pdfjs-dist/package.json")),
        );
      // W-1297: pdf.js's Helvetica files (Liberation Sans 1.07, GPL with a font exception) are
      // not bundled; Liberation Sans 2.1.5 (SIL OFL 1.1), drawn to the same metrics, stands in.
      if (/^LiberationSans-\w+\.ttf$/.test(filename)) {
        const name = filename.replace(/\.ttf$/, "");
        return load(new URL(`../../assets/liberation/${name}.ttf`, import.meta.url));
      }
      // The Foxit Type 1 fonts (BSD-style licence) come from pdfjs-dist.
      if (!filename.endsWith(".pfb")) throw new Error(`Standard font not bundled: ${filename}`);
      const name = filename.replace(/\.pfb$/, "");
      return load(new URL(`../../assets/pdfjs/standard_fonts/${name}.pfb`, import.meta.url));
    }
    if (kind === "wasmUrl") {
      // W-580: pdf.js decodes JPEG 2000 (JPXDecode) and JBIG2 pictures with its WebAssembly
      // decoders, asked for here. Without them every such picture failed to decode, and its
      // render came out as the flat colour of the page behind it.
      if (!/\.wasm$/.test(filename)) throw new Error(`Not a decoder: ${filename}`);
      if (isNode())
        return load(new URL(`wasm/${filename}`, import.meta.resolve("pdfjs-dist/package.json")));
      const name = filename.replace(/\.wasm$/, "");
      return load(new URL(`../../assets/pdfjs/wasm/${name}.wasm`, import.meta.url));
    }
    throw new Error(`Ensure that the \`${kind}\` API parameter is provided.`);
  }
}

async function openSession(
  pdfjs: Pdfjs,
  task: PDFDocumentLoadingTask,
  doc: PDFDocumentProxy,
  withText: boolean,
  bytes: Uint8Array,
): Promise<ExtractorSession> {
  // W-119: built on the first page that needs it.
  let spans: ActualTextReader | undefined;
  const actualText = () => {
    spans ??= actualTextReader(bytes);
    return spans;
  };
  // W-04 (WP-G): pages read turned back (see pageTurn), by index.
  const turns = new Map<number, number>();
  const viewports = new Map<number, Viewport>();
  const viewport = async (index: number) => {
    let v = viewports.get(index);
    if (!v) {
      const page = await doc.getPage(index + 1);
      v = page.getViewport({ scale: 1, rotation: page.rotate + (turns.get(index) ?? 0) });
      viewports.set(index, v);
    }
    return v;
  };
  let spreadsRead: Promise<boolean> | undefined;
  const spreads = () => {
    spreadsRead ??= outlineSpreads(doc, viewport);
    return spreadsRead;
  };
  const resolve = (dest: unknown) => resolveDestination(doc, dest, viewport, spreads);

  const [metadata, outline, labels, markInfo] = await Promise.all([
    readMetadata(doc),
    readOutline(doc, resolve),
    doc.getPageLabels().catch(() => null),
    doc.getMarkInfo().catch(() => null),
  ]);
  const info: DocumentInfo = {
    pageCount: doc.numPages,
    metadata,
    outline,
    pageLabels: labels ?? undefined,
    marked: Boolean(markInfo?.Marked),
  };

  // Consecutive renders of one page (several floats, W-114) reuse its parsed drawing; the page
  // is cleaned up when a render asks for another.
  const held: { page?: PDFPageProxy } = {};
  // S16: each page's image ids in drawing order, as streamed. Reopening a page gives its images
  // new ids in the same order, so a picture is found again by its place in that order.
  const imageIds = new Map<number, string[]>();
  const images: ImageCache = {};
  async function* readPages(signal?: AbortSignal, ownText?: boolean) {
    // W-2201: what the pages before show of the fonts without a table
    const words = wordMemory();
    // W-2295: the shapes of the document's glyphs
    const shapes = new GlyphShapes();
    let ahead = 0;
    // reads on from page `i` while a font without a table has codes no page so far explains
    const lookAhead = async (i: number, page: PDFPageProxy, ops: DrawnOps) => {
      ahead = Math.max(ahead, i + 1);
      const onward = () =>
        ahead < Math.min(doc.numPages, words.read.size ? MAX_AHEAD : FIRST_AHEAD);
      if (!onward() || !drawsControls(pdfjs, ops)) return;
      const here = wordFonts(pdfjs, page, ops);
      let more = learnWordFonts(here, words);
      while (more && onward()) {
        signal?.throwIfAborted();
        const next = await doc.getPage(++ahead);
        try {
          const its = wordFonts(pdfjs, next, await next.getOperatorList());
          more = learnWordFonts([...here, ...its], words);
        } finally {
          next.cleanup();
        }
      }
    };
    // W-2202: what the pages before show of each font's letters
    const letters = accentReader();
    for (let i = 0; i < doc.numPages; i++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(i + 1);
      try {
        const read = await readPage(
          pdfjs,
          page,
          i,
          resolve,
          withText,
          actualText,
          turns,
          ownText,
          words,
          shapes,
          lookAhead,
          letters,
        );
        imageIds.set(
          i,
          read.images.map((image) => image.id),
        );
        yield read;
      } finally {
        page.cleanup();
      }
    }
    // W-2454: when the input alone fills the usual cache budget, drop the
    // document caches between passes. A session already drawing may need them.
    if (bytes.byteLength >= CACHE_BYTES && !held.page && !images.last) {
      await doc.cleanup().catch(() => {});
    }
  }
  return {
    info,
    // W-2147: a line past a page's clip is left out when the next page prints it.
    pages: (signal, ownText) => settled(readPages(signal, ownText)),
    image: (pageIndex, id) =>
      readImageBytes(pdfjs, doc, pageIndex, id, imageIds.get(pageIndex), images),
    render: (pageIndex, options) => renderPage(doc, pageIndex, options, held, turns.get(pageIndex)),
    jpeg: (rgba) => encodeJpeg(doc, rgba),
    async close() {
      await task.destroy();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// S16: image bytes and rendering. Pages are cleaned up after streaming, so both reopen the page;
// the last page's pictures are kept, since a page's images are asked for together.
//
// Which pictures come back must not depend on timing (machine load). pdf.js decodes a page's
// images after its operator list is done, so the objects from streaming are partly gone after
// the page's cleanup, by luck of timing. Reopening the page draws it again, with new ids in the
// same order; every one of those is sent, as pixels or as null on a failed decode. So each is
// waited for, and the picture asked for is taken by its place in the page's drawing order.

/** A safety cap only: decoding one page's images never takes near this. Hitting it gives no
 * picture (the caller renders the box instead), the same answer as a failed decode. */
const OBJECT_CAP_MS = 120_000;
/** Largest canvas we draw, in pixels, whatever the scale asked for. */
const MAX_CANVAS_PIXELS = 4096 * 4096;
/** W-1294: operators within this share of the page's width (height) of a part drawn are drawn
 * with it, past the record's own outward rounding (1/256): room for what pdf.js's boxes may
 * leave out (a sharp mitred corner of a thick line). */
const PARTIAL_DRAW_MARGIN = 0.02;

interface PixelObject {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
  bitmap?: { width: number; height: number; close?: () => void };
}

interface ImageCache {
  last?: { index: number; page: PDFPageProxy; ids: string[]; data: unknown[] };
}

async function readImageBytes(
  pdfjs: Pdfjs,
  doc: PDFDocumentProxy,
  pageIndex: number,
  id: string,
  streamedIds: string[] | undefined,
  cache: ImageCache,
): Promise<ImageBytes | undefined> {
  try {
    if (id.startsWith("mask-")) return undefined; // stencils in the fill colour, not pictures
    if (cache.last?.index !== pageIndex) {
      cache.last?.page.cleanup();
      cache.last = undefined;
      const page = await doc.getPage(pageIndex + 1);
      const inline = new Map<string, unknown>();
      const read = (ops: Drawing) =>
        readImages(pdfjs, ops, [1, 0, 0, 1, 0, 0], inline).map((image) => image.id);
      // W-2020: read for drawing first, which the check drawing of the page (W-132) then uses.
      const drawing = streamedIds && (await openDrawing(doc, page));
      let ids = drawing ? read(drawing) : [];
      const whole =
        ids.length === streamedIds?.length &&
        ids.every((one) => !one.startsWith("inline-") || inline.has(one));
      if (!whole) {
        inline.clear();
        ids = read(await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE }));
      }
      const data: unknown[] = [];
      for (const fresh of ids) {
        if (fresh.startsWith("mask-")) data.push(undefined);
        else if (fresh.startsWith("inline-")) data.push(inline.get(fresh));
        else
          data.push(await pageObject(fresh.startsWith("g_") ? page.commonObjs : page.objs, fresh));
      }
      cache.last = { index: pageIndex, page, ids, data };
      // W-1290: the operator list read for the ids is let go now; the pictures stay.
      forgetOperatorLists(page);
    }
    const { ids, data } = cache.last;
    // The same drawing gives the same number of images; if not, no picture rather than a guess.
    const place = streamedIds
      ? streamedIds.length === ids.length
        ? streamedIds.indexOf(id)
        : -1
      : ids.indexOf(id);
    return place < 0 ? undefined : toRgba(pdfjs, data[place] as PixelObject | undefined);
  } catch {
    return undefined;
  }
}

type Drawing = { fnArray: number[]; argsArray: unknown[] };

/**
 * W-2020: a page's operators as pdf.js draws them, on the page until it is cleaned up. A page
 * read with `getOperatorList` and then drawn has every picture decoded twice; a drawing that
 * leaves every operator out reads the page once for both. pdf.js joins some operators of a
 * drawing into one, so the caller checks that every picture is there with its pixels.
 */
export async function openDrawing(doc: PDFDocumentProxy, page: PDFPageProxy) {
  const target = createCanvas(doc, 1, 1);
  if (!target?.context) return undefined;
  type Params = Parameters<PDFPageProxy["render"]>[0];
  try {
    await page.render({
      canvas: target.canvas as unknown as Params["canvas"],
      canvasContext: target.context as unknown as Params["canvasContext"],
      viewport: page.getViewport({ scale: 1 }),
      annotationMode: 0,
      operationsFilter: () => false,
    } as Params).promise;
    for (const state of intentStates(page)?.values() ?? [])
      if (!state.opListReadCapability && state.operatorList?.lastChunk)
        return state.operatorList as Drawing;
  } catch {
    // Read without drawing, as a page that cannot be drawn is.
  } finally {
    release(target.canvas);
  }
  return undefined;
}

/** Waits for pdf.js to send an object of the page just drawn (pixels, or null on a failed
 * decode). The cap is a safety net only, see OBJECT_CAP_MS. */
function pageObject(
  objs: { get(id: string, callback: (value: unknown) => void): unknown },
  id: string,
): Promise<unknown> {
  return new Promise<unknown>((resolve) => {
    const timer = setTimeout(() => resolve(undefined), OBJECT_CAP_MS);
    objs.get(id, (value: unknown) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** pdf.js image objects → RGBA. Browsers may hand over an ImageBitmap instead of bytes. */
function toRgba(pdfjs: Pdfjs, img: PixelObject | undefined): ImageBytes | undefined {
  if (!img || !(img.width > 0) || !(img.height > 0)) return undefined;
  const { width, height } = img;
  if (img.bitmap) {
    if (typeof OffscreenCanvas === "undefined") return undefined;
    const canvas = new OffscreenCanvas(width, height);
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) return undefined;
      ctx.drawImage(img.bitmap as unknown as CanvasImageSource, 0, 0);
      return { rgba: { data: ctx.getImageData(0, 0, width, height).data, width, height } };
    } finally {
      release(canvas);
    }
  }
  const src = img.data;
  if (!src) return undefined;
  const out = new Uint8ClampedArray(width * height * 4);
  const K = pdfjs.ImageKind;
  if (img.kind === K.RGBA_32BPP) out.set(src.subarray(0, out.length));
  else if (img.kind === K.RGB_24BPP && LITTLE_ENDIAN && src.length >= width * height * 3) {
    // W-1293: one 32-bit write a pixel (alpha in the top byte on a little-endian machine).
    const words = new Uint32Array(out.buffer, out.byteOffset, width * height);
    for (let i = 0, j = 0; j < words.length; i += 3, j++)
      words[j] =
        (0xff000000 |
          ((src[i + 2] as number) << 16) |
          ((src[i + 1] as number) << 8) |
          (src[i] as number)) >>>
        0;
  } else if (img.kind === K.RGB_24BPP) {
    for (let i = 0, j = 0; j < out.length; i += 3, j += 4) {
      out[j] = src[i] ?? 0;
      out[j + 1] = src[i + 1] ?? 0;
      out[j + 2] = src[i + 2] ?? 0;
      out[j + 3] = 255;
    }
  } else if (img.kind === K.GRAYSCALE_1BPP) {
    // Packed rows, most significant bit first; a set bit is white.
    const rowBytes = (width + 7) >> 3;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = ((src[y * rowBytes + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
        const o = (y * width + x) * 4;
        out[o] = out[o + 1] = out[o + 2] = bit ? 255 : 0;
        out[o + 3] = 255;
      }
    }
  } else return undefined;
  return { rgba: { data: out, width, height } };
}

interface CanvasLike {
  width: number;
  height: number;
  getContext(type: "2d"): unknown;
  convertToBlob?: (o: { type: string; quality?: number }) => Promise<Blob>;
  encode?: (format: string, quality?: number) => Promise<Uint8Array>;
}

/** An OffscreenCanvas in browsers (and workers); pdf.js's own Node canvas (@napi-rs/canvas). */
function createCanvas(doc: PDFDocumentProxy, width: number, height: number) {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    return { canvas: canvas as unknown as CanvasLike, context: canvas.getContext("2d") };
  }
  const factory = (doc as unknown as { canvasFactory?: { create(w: number, h: number): unknown } })
    .canvasFactory;
  const made = factory?.create(width, height) as
    | { canvas: CanvasLike; context: unknown }
    | undefined;
  return made;
}

/** W-1293 (new in WP-DB): pixels as the canvas's ImageData without a copy where the platform
 * can wrap them (browsers: `new ImageData(data, w, h)` takes the buffer as it is); elsewhere
 * (Node's canvas) copied into one the canvas makes. The canvas gets the same pixels either way. */
function imageDataOf(
  ctx: { createImageData(w: number, h: number): { data: Uint8ClampedArray } },
  rgba: { data: Uint8ClampedArray; width: number; height: number },
): unknown {
  const { data, width, height } = rgba;
  const n = width * height * 4;
  if (typeof ImageData !== "undefined" && data.length === n) {
    try {
      return new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height);
    } catch {
      // a buffer ImageData cannot take (shared memory): copied below
    }
  }
  const image = ctx.createImageData(width, height);
  image.data.set(data.subarray(0, n));
  return image;
}

/** W-581: pixels as a JPEG, on the platform's canvas; undefined where it has no JPEG encoder. */
async function encodeJpeg(
  doc: PDFDocumentProxy,
  rgba: { data: Uint8ClampedArray; width: number; height: number },
): Promise<Uint8Array | undefined> {
  let target: ReturnType<typeof createCanvas>;
  try {
    const { width, height } = rgba;
    target = createCanvas(doc, width, height);
    const ctx = target?.context as
      | {
          createImageData(w: number, h: number): { data: Uint8ClampedArray };
          putImageData(image: unknown, x: number, y: number): void;
        }
      | undefined;
    if (!target || !ctx) return undefined;
    ctx.putImageData(imageDataOf(ctx, rgba), 0, 0);
    const { canvas } = target;
    let bytes: Uint8Array | undefined;
    if (canvas.convertToBlob)
      bytes = new Uint8Array(
        await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 })).arrayBuffer(),
      );
    else if (canvas.encode) bytes = new Uint8Array(await canvas.encode("jpeg", 85));
    return bytes?.length && bytes[0] === 0xff ? bytes : undefined;
  } catch {
    return undefined;
  } finally {
    release(target?.canvas);
  }
}

// W-2455: returning to the Node event loop lets the native canvas backend release
// finished surfaces. Continuing in another microtask can retain a whole page of them.
export function scheduleDrawing(
  task: Partial<Pick<ReturnType<PDFPageProxy["render"]>, "onContinue">>,
) {
  if (isNode() && typeof setImmediate === "function") {
    task.onContinue = (resume: () => void) => {
      setImmediate(resume);
    };
  }
}

async function renderPage(
  doc: PDFDocumentProxy,
  pageIndex: number,
  options: RenderOptions,
  held: { page?: PDFPageProxy } = {},
  turn = 0,
): Promise<ImageBytes | undefined> {
  let target: ReturnType<typeof createCanvas>;
  try {
    if (held.page && held.page.pageNumber !== pageIndex + 1) {
      held.page.cleanup();
      held.page = undefined;
    }
    const page = held.page ?? (await doc.getPage(pageIndex + 1));
    held.page = page;
    const rotation = page.rotate + turn + (options.turn ?? 0);
    const full = page.getViewport({ scale: 1, rotation });
    const box = options.box ?? { x: 0, y: 0, width: full.width, height: full.height };
    let scale = options.scale;
    const area = box.width * box.height * scale * scale;
    if (area > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / area);
    const width = Math.max(1, Math.round(box.width * scale));
    const height = Math.max(1, Math.round(box.height * scale));
    target = createCanvas(doc, width, height);
    if (!target?.context) return undefined;
    type Params = Parameters<PDFPageProxy["render"]>[0];
    const ctx = target.context as {
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
    // W-1850: the record holds places on the page as it is read, not on one turned further.
    const boxes = options.turn ? undefined : recordedBoxes(page);
    const recording = !options.box && !options.turn && !boxes;
    const task = page.render({
      canvas: target.canvas as unknown as Params["canvas"],
      canvasContext: ctx as unknown as Params["canvasContext"],
      viewport: page.getViewport({ scale, rotation }),
      transform: [1, 0, 0, 1, -box.x * scale, -box.y * scale],
      annotationMode: 0,
      // W-1294: the whole page drawn records where each operator draws; a part of it then
      // runs only the operators that reach it.
      ...(recording ? { recordOperations: true } : {}),
      ...(options.box && boxes
        ? { operationsFilter: reaching(boxes, box, full.width, full.height) }
        : {}),
    } as Params);
    keepNoPaths(page);
    scheduleDrawing(task);
    try {
      await task.promise;
    } catch (err) {
      if (recording) forgetRecord(page);
      throw err;
    }
    if (recording) keepWholeRecord(page);
    if (options.raw) {
      const data = ctx.getImageData(0, 0, width, height).data;
      return { rgba: { data, width, height } };
    }
    const type = options.format === "jpeg" ? "image/jpeg" : "image/png";
    const { canvas } = target;
    let bytes: Uint8Array | undefined;
    if (canvas.convertToBlob) {
      bytes = new Uint8Array(
        await (await canvas.convertToBlob({ type, quality: 0.85 })).arrayBuffer(),
      );
    } else if (canvas.encode) {
      bytes = new Uint8Array(await canvas.encode(type === "image/jpeg" ? "jpeg" : "png", 85));
    }
    if (bytes?.length)
      return { encoded: { bytes, mediaType: bytes[0] === 0xff ? "image/jpeg" : "image/png" } };
    const data = ctx.getImageData(0, 0, width, height).data;
    return { encoded: { bytes: encodePng(data, width, height), mediaType: "image/png" } };
  } catch {
    return undefined;
  } finally {
    release(target?.canvas);
  }
}

/** pdf.js's record of where each operator of a page draws (`recordOperations`): per operator,
 * an empty mark or a box in 256ths of the drawing it was recorded on, rounded outwards; the
 * box of a state operator (save, transform, clip, colour) covers every drawing that uses it. */
interface OperatorBoxes {
  length: number;
  isEmpty(i: number): boolean;
  minX(i: number): number;
  maxX(i: number): number;
  minY(i: number): number;
  maxY(i: number): number;
}
const recordedBoxes = (page: PDFPageProxy) =>
  (page as unknown as { recordedBBoxes?: OperatorBoxes | null }).recordedBBoxes ?? undefined;

/**
 * W-1294: a record is kept only from a drawing that finished, and only when it covers every
 * operator of the page. pdf.js keeps the record of a drawing that failed or was cancelled part
 * way, sized to the whole page with the operators it never reached marked as drawing nothing;
 * filtering by that would drop them.
 */
export function keepWholeRecord(page: PDFPageProxy): void {
  const boxes = recordedBoxes(page);
  if (!boxes) return;
  const drawn = [...(intentStates(page)?.values() ?? [])].some((state) => {
    const list = (state as { operatorList?: { fnArray: unknown[]; lastChunk?: boolean } })
      .operatorList;
    return !!list?.lastChunk && list.fnArray.length === boxes.length;
  });
  if (!drawn) forgetRecord(page);
}
const forgetRecord = (page: PDFPageProxy) => {
  (page as unknown as { recordedBBoxes: OperatorBoxes | null }).recordedBBoxes = null;
};

/**
 * W-1294 (new in WP-DB): a part of a page is drawn with only the operators whose recorded box
 * reaches it, padded by PARTIAL_DRAW_MARGIN of the page on each side. pdf.js draws every operator
 * of a page whatever the canvas shows, and its time is spent per operator (a page of dense
 * vector art takes 10-20 s a drawing whatever the crop's size); the record comes free with the
 * first drawing of the whole page (S16's check drawing, W-132), and a state operator is skipped
 * only with every drawing that uses it, so the operators kept draw exactly as before.
 */
function reaching(
  boxes: OperatorBoxes,
  box: { x: number; y: number; width: number; height: number },
  pageWidth: number,
  pageHeight: number,
): (i: number) => boolean {
  const x0 = box.x / pageWidth - PARTIAL_DRAW_MARGIN;
  const x1 = (box.x + box.width) / pageWidth + PARTIAL_DRAW_MARGIN;
  const y0 = box.y / pageHeight - PARTIAL_DRAW_MARGIN;
  const y1 = (box.y + box.height) / pageHeight + PARTIAL_DRAW_MARGIN;
  return (i) =>
    // An operator past the record (none should be) is drawn.
    i >= boxes.length ||
    (!boxes.isEmpty(i) &&
      boxes.minX(i) <= x1 &&
      boxes.maxX(i) >= x0 &&
      boxes.minY(i) <= y1 &&
      boxes.maxY(i) >= y0);
}

/** A page's per-intent state in pdf.js (internal; pinned version, see the engine test). */
interface IntentState {
  operatorList?: { lastChunk?: boolean; pathCache?: unknown };
  renderTasks?: Set<unknown>;
  opListReadCapability?: unknown;
}
export const intentStates = (page: PDFPageProxy) =>
  (page as unknown as { _intentStates?: Map<string, IntentState> })._intentStates;

/** W-1290 (new in WP-DA): pdf.js keeps the operator list a page was read with (for its image
 * ids) on the page until the page is cleaned up; it is let go once read, without the cleanup,
 * which would also close the page's pictures. */
export function forgetOperatorLists(page: PDFPageProxy): void {
  const states = intentStates(page);
  if (!states) return;
  for (const [key, state] of states) {
    if (state.opListReadCapability && state.operatorList?.lastChunk && !state.renderTasks?.size)
      states.delete(key);
  }
}

/** A path store that keeps nothing. */
const NO_PATHS = { get: () => undefined, set: () => undefined };

/** W-1291 (new in WP-DA): pdf.js keeps every path it draws (one native Path2D per path operator)
 * for as long as the page's operator list lives, to draw it again faster. Those are native
 * objects the small JavaScript heap does not count, so a page of dense vector art held a
 * gigabyte of them in a browser. Each render builds its paths afresh instead; the pixels are the
 * same. */
export function keepNoPaths(page: PDFPageProxy): void {
  for (const state of intentStates(page)?.values() ?? []) {
    if (state.operatorList && !state.operatorList.pathCache)
      state.operatorList.pathCache = NO_PATHS;
  }
}

/**
 * W-1282 (new in WP-CY): a canvas's pixels are let go as soon as what was drawn on it has been
 * read. A canvas's pixel store lives outside the JavaScript heap, so a heap that stays small
 * never makes the garbage collector free it: a browser converting a picture book held gigabytes
 * of finished drawings. A canvas of no size holds no pixels.
 */
function release(canvas: { width: number; height: number } | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // A canvas that cannot be resized is left to the garbage collector.
  }
}

/** pdf.js makes canvases with `document` by default, which a browser Web Worker lacks. */
function workerCanvasFactory(): object | undefined {
  if ("document" in globalThis || typeof OffscreenCanvas === "undefined") return undefined;
  return class OffscreenCanvasFactory {
    create(width: number, height: number) {
      const canvas = new OffscreenCanvas(width, height);
      return { canvas, context: canvas.getContext("2d", { willReadFrequently: true }) };
    }
    reset(target: { canvas: OffscreenCanvas }, width: number, height: number) {
      target.canvas.width = width;
      target.canvas.height = height;
    }
    destroy(target: { canvas: OffscreenCanvas | null; context: unknown }) {
      if (target.canvas) target.canvas.width = target.canvas.height = 0;
      target.canvas = null;
      target.context = null;
    }
    // pdf.js 6 asks the factory for an opaque context when it draws a page; without this
    // every render in a worker threw and books lost their cover and images.
    getNoAlphaContext(canvas: OffscreenCanvas) {
      return canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    }
  };
}

/**
 * W-1295 (new in WP-DH): pdf.js draws a page's transfer functions (`TR`), its luminosity soft
 * masks, alpha soft masks with a transfer function and knockout groups seen through less than
 * full opacity with SVG filters it adds to the document, by default. A browser Web Worker has no
 * document, so each such drawing failed ("Cannot read properties of undefined (reading 'URL')",
 * then "…'createElementNS'"), and the page lost its cover, its check drawing and every crop. A
 * factory that makes no filter ("none", as pdf.js's own in Node) sends pdf.js down the path it
 * takes in Node: the same tables applied to the pixels by hand.
 */
export function workerFilterFactory(): object | undefined {
  if ("document" in globalThis) return undefined;
  const none = () => "none";
  return class NoFilterFactory {
    addFilter = none;
    addHCMFilter = none;
    addAlphaFilter = none;
    addLuminosityFilter = none;
    addKnockoutFilter = none;
    addHighlightHCMFilter = none;
    addSelectionHCMFilter = none;
    addSelectionFilter = none;
    createSelectionStyle() {
      return null;
    }
    destroy() {}
  };
}

async function readPage(
  pdfjs: Pdfjs,
  page: PDFPageProxy,
  index: number,
  resolve: (dest: unknown) => Promise<Destination | undefined>,
  withText = true,
  actualText?: () => ActualTextReader,
  turns?: Map<number, number>,
  ownText = false,
  words?: WordMemory,
  shapes?: GlyphShapes,
  lookAhead?: (index: number, page: PDFPageProxy, ops: DrawnOps) => Promise<void>,
  letters?: ReturnType<typeof accentReader>,
): Promise<ItemsPage> {
  const text: TextContent = withText
    ? await page.getTextContent({ includeMarkedContent: true })
    : { items: [], styles: {}, lang: null };
  // W-04 (changed in WP-G): a page whose text is mostly drawn a quarter or half turn from
  // upright (a landscape table set sideways on a portrait page, a whole book drawn turned) is
  // read turned back, so its text is upright like any other page's.
  const turn = pageTurn(text, page.getViewport({ scale: 1 }).transform as Matrix);
  if (turn) turns?.set(index, turn);
  // W-2036: before U+FFFC is given to glyphs of our own (W-1793).
  for (const e of text.items) if (!isMarker(e)) e.str = withoutObjectMarks(e.str);
  const viewport = page.getViewport({ scale: 1, rotation: page.rotate + turn });
  const vt = viewport.transform as Matrix;
  // The operator list gives image positions, and loads each font's real name into commonObjs
  // (getTextContent alone only gives pdf.js's own font ids).
  const ops = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });

  // W-142 (WP-L2): right-to-left items with multi-letter glyphs, reordered glyph by glyph.
  // W-1181 (WP-BP): glyphs pdf.js misread, read from their names.
  // W-1740: and glyphs their fonts' own tables read as other than their ToUnicode maps say.
  if (withText) await lookAhead?.(index, page, ops);
  const shown = withText ? shapes : undefined;
  // W-2306: unread glyphs labelled as spaces may be the entire content of
  // an inline fraction. Preserve their bounds, never a partial reading.
  const unreadInk: UnreadInk[] = [];
  const drawn = pageGlyphs(
    pdfjs,
    page,
    ops,
    text.items,
    words,
    letters,
    shown,
    (font, char, spot) => {
      if (!page.commonObjs.has(font) || !isMathFont(page.commonObjs.get(font)?.name ?? "")) return;
      const [a, b, c, d, x, y] = multiply(vt, spot.transform);
      if (b || c || a <= 0 || d >= 0 || spot.width <= 0) return;
      const cs = contours(glyphPath(page, font, char));
      if (!cs?.length) return;
      const top = y + d * Math.max(...cs.map((s) => s.y1));
      const bottom = y + d * Math.min(...cs.map((s) => s.y0));
      unreadInk.push({
        font,
        marks: spot.marks,
        x,
        y: top,
        width: spot.width,
        height: bottom - top,
      });
    },
  );
  // The spans' own text (W-119) is asked for by the items pdf.js gave, whatever the tables read.
  const given = text.items;
  const reread =
    withText &&
    !ownText &&
    actualText !== undefined &&
    readShapedGlyphs(page, drawn, () => actualText().shaped(index));
  // W-1910 to W-1912: Hindi drawn at the codes of Latin letters.
  const legacy = withText ? readLegacyFonts(pdfjs, page, ops, drawn) : NO_LEGACY;
  text.items = keepUnjoined(
    joinReadMarks(shapedItems(reorderGlyphItems(drawn, text.items)), drawn.marks),
    given,
    drawn,
  );

  // W-2077: accents drawn after their letter, back over it.
  if (drawn.accents?.length)
    text.items = overWords(text.items, (words) => accentsToLetters(words, drawn.accents ?? []));
  // W-2203: accents drawn before their letter, which goes back under them.
  if (drawn.fore?.length)
    text.items = overWords(text.items, (words) => accentsToNext(words, drawn.fore ?? []));
  // W-2200: accented letters wider than their font says, with a space read after them.
  if (drawn.narrow?.length)
    text.items = overWords(text.items, (words) => closeNarrowLetters(words, drawn.narrow ?? []));
  // W-2291: minus signs wider than their font says, with a space read after them.
  if (drawn.bars)
    text.items = overWords(text.items, (words) => closeMinusSigns(words, drawn.bars ?? new Map()));
  // W-119: spans whose glyphs have no Unicode of their own take the span's ActualText.
  const spans = needsActualText(text.items) || (reread && needsActualText(given));
  // W-2132: where only non-joiners may be missing, the other spans stay as they are drawn.
  if (actualText && (spans || text.items.some((_, i) => emptySpanInWord(text.items, i)))) {
    const list = actualText().page(index);
    if (list) text.items = (spans ? applyActualText : lostNonJoiners)(text.items, list);
  }
  // W-760 (WP-AL): tracked-out letters keep only the word spaces their glyphs draw.
  text.items = trackedItems(pdfjs, ops, text.items, drawn.names);
  // W-2145: code set on a grid wider than its glyphs has a space only where a column is empty.
  if (withText) text.items = codeCells(pdfjs, page, ops, text.items, drawn.names);
  // W-2125: letters of a title drawn one by one lose the spaces that are only letter spacing.
  text.items = letterGapItems(pdfjs, page, ops, vt, text.items, drawn.names);
  // W-924 (WP-AU): items after an invisible format mark that advances the pen go back in place.
  if (withText) text.items = formMarkLag(pdfjs, ops, text.items, drawn.names);
  // W-881 (WP-AR): letters that start left of the page but show on it go back on their item.
  if (withText) text.items = edgeLetters(pdfjs, ops, text.items, page.view, drawn.names);
  const textOrigins: TextOrigin[] = [];
  const draws: ScriptPair[] = [];
  const lowered: LoweredDigits[] = [];
  const { width, height } = viewport;
  const painting: Painting = { page: { width, height }, covers: [], shapes: [], pictures: [] };
  const images = readImages(
    pdfjs,
    ops,
    vt,
    undefined,
    textOrigins,
    draws,
    painting,
    drawn.names,
    lowered,
    page.commonObjs,
  );
  const clipped: NonNullable<ItemsPage["dropped"]> = dropClippedText(text, vt, textOrigins);
  // W-2062: text under an opaque shape shows nothing.
  clipped.push(...dropCoveredText(text, vt, textOrigins, painting));
  const ground: Box[] = textOrigins.some((o) => o.paper)
    ? await annotationGround(page, viewport)
    : [];
  const paths = readPaths(pdfjs, ops, vt, viewport, ground);
  // W-1784: white text on white paper shows nothing.
  clipped.push(
    ...dropPaperText(text, vt, textOrigins, [
      ...ground,
      ...paths.map((p) => p.box),
      ...images.map((i) => i.box),
    ]),
  );
  // W-2394: a space wider than the page ends where its line goes on.
  endWideBlanks(text.items, width);
  // W-2308: a run drawn over the place of another font's sign is divided there.
  text.items = divideAtSigns(
    text.items,
    () => mathGlyphs(pdfjs.OPS, ops, vt, (id) => mathFont(page, id), drawn.names),
    vt,
    paths.map((p) => p.box),
  );
  const readText = seatDashes(
    splitLoweredDigits(
      splitScriptHeads(
        splitPaintedScripts(splitTrailingScripts(dropClusterCopies(readItems(text, vt))), draws),
        draws,
      ),
      lowered,
      paths,
    ),
  );
  const fonts: Record<string, FontInfo> = {};
  for (const id of new Set(readText.map((item) => item.font))) {
    fonts[id] = readFont(page, id, text.styles[id]);
    const words = drawn.equationWords?.get(id);
    if (words?.size) (fonts[id] as FontInfo).equationWords = words;
    if (drawn.hyphens?.has(id)) (fonts[id] as FontInfo).readHyphens = true;
    // W-2127: a scan's text layer painted under the scan is in the reading program's own font.
    if (underScan(id, textOrigins, painting.scan)) (fonts[id] as FontInfo).unseen = true;
  }
  const read = evenScanLayer(readText, fonts);
  for (const font of Object.values(fonts)) {
    if (/^(?:[A-Z]{6}\+)?CMEX10$/.test(font.name)) {
      font.delimiterCodes = delimiterCodes(drawn.glyphs, font.id, fontDifferences(page, font.id));
    }
  }
  const symbols = Object.values(fonts).filter((f) =>
    /(?:^|\+)MnSymbol(?:-Bold)?\d+$/i.test(f.name),
  );
  for (const name of new Set(symbols.map((f) => f.name))) {
    const letters = namedCapitals(drawn.glyphs, (id) => {
      if ((fonts[id] ?? readFont(page, id, undefined)).name === name)
        return fontDifferences(page, id) ?? new Map();
      return undefined;
    });
    for (const font of symbols) if (font.name === name) font.namedCapitals = letters;
  }
  const spaced = spaceGlyphs(
    namedGlyphs(read, (id) => fontDifferences(page, id)),
    (id) => trueTypeFont(page, id),
  );

  restoreMathSymbols(spaced, (id, ch) => symbolPath(page, drawn.glyphs, id, ch));
  // W-1791 and W-1790: a wide accent's size selector goes; a negation slash drawn over its
  // sign becomes the negated sign.
  const items = composeNegations(dropSizeVariants(spaced));
  if (unreadInk.length) keepUnreadFractions(items, paths, unreadInk);

  // The structure tree is not read: no stage uses it, and pdf.js's getStructTree cost up to a
  // fifth of a tagged book's conversion (speed round).
  const { links, widgets } = await readAnnotations(page, viewport, resolve);
  // W-1730: each glyph's own box, for formulas read from their glyphs; only on a page with
  // maths (W-03's fonts or signs) that draws a thin level rule (a fraction bar or a root's
  // top), the formulas the text runs can't place. Prose pages do no extra work.
  // (The walk reuses the operator list already read for the page: no second pdf.js pass.)
  const glyphs =
    withText && glyphPageWanted(items, fonts, paths, isMathFont)
      ? mathGlyphs(pdfjs.OPS, ops, vt, (id) => mathFont(page, id), drawn.names)
      : undefined;
  const pastClip = itemsPastClip(items, textOrigins);
  return {
    entry: "items",
    index,
    width: viewport.width,
    height: viewport.height,
    items,
    ...(clipped.length ? { dropped: clipped } : {}),
    ...(pastClip.length ? { pastClip } : {}),
    ...(reread || legacy.read ? { reread: true } : {}),
    ...(legacy.unread.length ? { legacyFonts: legacy.unread } : {}),
    ...(drawn.unread?.length ? { unread: drawn.unread } : {}),
    ...(drawn.shapes ? { shapes: drawn.shapes } : {}),
    ...(drawn.late ? { late: drawn.late } : {}),
    fonts,
    images,
    paths,
    glyphPaint: readGlyphPaint(pdfjs, ops),
    ...(widgets.length ? { widgets } : {}),
    links,
    ...(glyphs?.length ? { mathGlyphs: glyphs } : {}),
  };
}

/** W-1730: what the glyph walk needs of a font (`mathGlyphs`). */
function mathFont(page: PDFPageProxy, id: string): MathFont {
  const loaded = page.commonObjs.has(id)
    ? (page.commonObjs.get(id) as {
        name?: string;
        isType3Font?: boolean;
        vertical?: boolean;
      } | null)
    : null;
  const differences = fontDifferences(page, id);
  return {
    name: loaded?.name ?? "",
    ...(loaded?.isType3Font || loaded?.vertical ? { unplaced: true } : {}),
    ...(differences ? { differences } : {}),
  };
}

/**
 * W-04 (new in WP-G): the quarter turn (90, 180 or 270, clockwise, as pdf.js rotations go) that
 * makes most of the page's text upright, or 0. "Most" is more characters at that one turn than
 * at all others together, so a sideways margin stamp or a rotated axis label never turns a page.
 */
function pageTurn(text: TextContent, vt: Matrix): number {
  const at = new Map<number, number>();
  let all = 0;
  for (const e of text.items) {
    if ("type" in e || !e.str.trim()) continue;
    const [a, b] = multiply(vt, e.transform as Matrix);
    const n = e.str.replace(/\s/g, "").length;
    all += n;
    const angle = (Math.atan2(-b, a) * 180) / Math.PI;
    const q = Math.round(angle / 90) * 90;
    if (Math.abs(angle - q) > ROTATION_TOL) continue;
    const turn = (((q % 360) + 360) % 360) as number;
    at.set(turn, (at.get(turn) ?? 0) + n);
  }
  let best = 0;
  for (const [turn, n] of at) if (turn !== 0 && 2 * n > all) best = turn;
  return best;
}

type TextEntry = TextContent["items"][number];
type GlyphEntry = Extract<TextEntry, { str: string }>;
/**
 * W-2036: the object replacement character in the document's own text: where a word processor
 * or a layout program keeps an embedded object (a picture, a comment's anchor), written into the
 * text or a bookmark's title when the file was made. It says nothing and is no glyph to read.
 */
const OBJECT_MARK = "\uFFFC";
export const withoutObjectMarks = (text: string): string => text.replaceAll(OBJECT_MARK, "");
const isMarker = (e: TextEntry): e is Exclude<TextEntry, GlyphEntry> => "type" in e;

/**
 * W-119: a glyph with no usable Unicode of its own (pdf.js gives a control character, U+FFFD or
 * a private-use code), an Arabic presentation form, a CJK radical (a glyph shared by a radical
 * and an ideograph, mapped to the radical), or a zero-width letter (a dot or mark drawn
 * as its own glyph and mapped to a whole letter), inside a marked-content span. Only then is the
 * PDF read for ActualText, so books that don't need it don't pay for it.
 */
const SYMPTOM =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are the symptom.
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u2E80-\u2FDF\uFFFD\uE000-\uF8FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;
// W-119: pdf.js can attach a discretionary hyphen's blank placeholder to
// the following word, leaving an empty marked span. Require a visible hyphen,
// a touching continuation on the same baseline, and the span's own mapping.
function softBreakContinuation(entries: TextEntry[], i: number): GlyphEntry | undefined {
  const left = entries[i - 1],
    end = entries[i + 1],
    right = entries[i + 2];
  if (
    !left ||
    isMarker(left) ||
    left.hasEOL ||
    !/\p{L}[-‐]$/u.test(left.str) ||
    !end ||
    !isMarker(end) ||
    end.type !== "endMarkedContent" ||
    !right ||
    isMarker(right) ||
    !/^ \p{L}/u.test(right.str) ||
    left.fontName !== right.fontName ||
    left.dir !== "ltr" ||
    right.dir !== "ltr"
  )
    return;
  const [a, b, c, d, x, y] = left.transform;
  const [e, f, g, h, u, v] = right.transform;
  if (
    a === e &&
    a > 0 &&
    !b &&
    !c &&
    !f &&
    !g &&
    d === h &&
    y === v &&
    Math.abs(x + left.width - u) < 0.01 * a
  )
    return right;
}

function needsActualText(entries: TextEntry[]): boolean {
  let depth = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i] as TextEntry;
    if (isMarker(e)) {
      if (e.type === "beginMarkedContentProps") {
        if (softBreakContinuation(entries, i)) return true;
        depth++;
      } else if (e.type === "endMarkedContent") depth = Math.max(0, depth - 1);
    } else if (depth > 0 && (SYMPTOM.test(e.str) || (e.width === 0 && /^\p{L}+$/u.test(e.str)))) {
      return true;
    }
  }
  return false;
}

/** W-2132: a span that draws no text, between two items of joined letters that touch. */
function emptySpanInWord(entries: TextEntry[], i: number): boolean {
  const span = entries[i] as TextEntry;
  if (!isMarker(span) || span.type !== "beginMarkedContentProps") return false;
  const next = entries[i + 1];
  if (!next || !isMarker(next) || next.type !== "endMarkedContent") return false;
  return letterBefore(entries, i, i + 1) !== undefined;
}

/**
 * W-2132: which of the items drawn around entries `from` to `to` holds the letter that a non-joiner
 * there follows: the right one of two touching items of joined letters, in either drawing order.
 */
function letterBefore(entries: TextEntry[], from: number, to: number): number | undefined {
  let a = from - 1;
  while (a >= 0 && isMarker(entries[a] as TextEntry)) a--;
  let b = to + 1;
  while (b < entries.length && isMarker(entries[b] as TextEntry)) b++;
  const before = entries[a] as GlyphEntry | undefined;
  const after = entries[b] as GlyphEntry | undefined;
  if (!before || !after || !JOINED_ITEM.test(before.str) || !JOINED_ITEM.test(after.str)) return;
  const [size = 0, , , , x1 = 0, y1 = 0] = before.transform as number[];
  const [, , , , x2 = 0, y2 = 0] = after.transform as number[];
  const tol = NON_JOINER_TOUCH_EM * Math.abs(size);
  if (Math.abs(y1 - y2) > tol) return;
  if (Math.abs(x1 + before.width - x2) <= tol) return b;
  if (Math.abs(x2 + after.width - x1) <= tol) return a;
}
/** Letters of a joined right-to-left script, with their marks. */
const JOINED_ITEM = /^\p{M}*(?=\p{L})\p{Script=Arabic}[\p{L}\p{M}\u200C]*$/u;
/** W-2132: how far apart (in em) the two items around a non-joiner may stand. */
const NON_JOINER_TOUCH_EM = 0.1;

/**
 * W-2132: a non-joiner drawn as a blank glyph has no item; its span's ActualText alone says it is
 * there. It is written after the letter it follows.
 */
function writeNonJoiners(entries: TextEntry[], at: number[]): TextEntry[] {
  if (!at.length) return entries;
  const out = [...entries];
  for (const i of at) {
    const letter = letterBefore(entries, i, i);
    const e = letter === undefined ? undefined : (out[letter] as GlyphEntry);
    if (letter !== undefined && e && !e.str.endsWith("\u200C"))
      out[letter] = { ...e, str: closeUnjoined(e.str) };
  }
  return out;
}

/** W-2132: writes the non-joiners of the empty spans alone. */
export function lostNonJoiners(entries: TextEntry[], list: Array<string | undefined>): TextEntry[] {
  const spans = entries.flatMap((e, i) =>
    isMarker(e) && e.type === "beginMarkedContentProps" ? [i] : [],
  );
  if (spans.length !== list.length) return entries;
  const at = spans.filter((i, k) => list[k] === "\u200C" && emptySpanInWord(entries, i));
  return writeNonJoiners(entries, at);
}

const RTL_TEXT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;

/**
 * W-119: replaces the glyphs of each span that carries ActualText with one item holding that
 * text, placed over the span's glyphs. `list` holds the page's BDC operators in drawing order;
 * pdf.js reports each as a `beginMarkedContentProps` entry, so the two are matched by position,
 * and only when their counts agree. White-space items (pdf.js's own word spaces) are kept.
 */
/** W-119: how far past a cluster (in em) a zero-width copy of its text still counts as one. */
const MARK_REACH = 0.25;

/** W-2307: how far off its cluster's baseline a copy of its text may be drawn, × its size. */
const COPY_RISE_EM = 0.6;

export function applyActualText(
  entries: TextEntry[],
  list: Array<string | undefined>,
): TextEntry[] {
  const props = entries.filter((e) => isMarker(e) && e.type === "beginMarkedContentProps");
  if (props.length !== list.length) return entries;
  const out: TextEntry[] = [];
  const nonJoiners: number[] = [];
  let k = 0;
  // The last span written: a glyph of the same cluster carrying the same text is a repeat.
  let last: { text: string; left: number; right: number; y: number; at: number } | undefined;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i] as TextEntry;
    out.push(e);
    if (!isMarker(e) || e.type !== "beginMarkedContentProps") continue;
    const actual = list[k++];
    if (actual === undefined) continue;
    if (actual === "\u00ad") {
      const next = softBreakContinuation(entries, i);
      if (next) {
        out.push(entries[i + 1] as TextEntry, { ...next, str: next.str.slice(1) });
        i += 2;
        continue;
      }
    }
    // The span's own entries, up to its matching end; spans inside it are covered by it.
    let depth = 1;
    let nested = 0;
    let j = i + 1;
    const inside: GlyphEntry[] = [];
    for (; j < entries.length && depth > 0; j++) {
      const x = entries[j] as TextEntry;
      if (!isMarker(x)) inside.push(x);
      else if (x.type === "endMarkedContent") depth--;
      else {
        depth++;
        if (x.type === "beginMarkedContentProps") nested++;
      }
    }
    const glyphs = inside.filter((x) => x.str.trim() !== "");
    const level = (m: number[]) => Math.abs(m[1] ?? 0) < 1e-6 && Math.abs(m[2] ?? 0) < 1e-6;
    if (!inside.length && actual === "\u200C") nonJoiners.push(out.length - 1);
    if (!glyphs.length || !glyphs.every((g) => level(g.transform as number[]))) continue;
    // W-2290: nor does a span say what its glyphs are where it repeats a formula's first letter.
    if (givenTwice(actual) && glyphs.every((g) => !/[\uFFFC\uFFFD\p{Co}\p{Cc}]/u.test(g.str)))
      continue;
    // Nothing drawn, or rotated text: the span stays as pdf.js read it (nested spans included).
    k += nested;
    // biome-ignore lint/suspicious/noControlCharactersInRegex: ActualText may carry them.
    const text = actual.replace(/[\u0000-\u001F]/g, "");
    const lead = inside.slice(0, inside.indexOf(glyphs[0] as GlyphEntry));
    const tail = inside.slice(inside.indexOf(glyphs.at(-1) as GlyphEntry) + 1);
    const left = Math.min(...glyphs.map((g) => (g.transform as number[])[4] ?? 0));
    const right = Math.max(...glyphs.map((g) => ((g.transform as number[])[4] ?? 0) + g.width));
    // Marks sit above or below the line; the widest glyph carries the baseline.
    const base = glyphs.reduce((a, b) => (b.width > a.width ? b : a));
    const t = [...(base.transform as number[])];
    t[4] = left;
    const merged: GlyphEntry = {
      ...base,
      str: text,
      transform: t,
      width: Math.max(0, right - left),
      dir: RTL_TEXT.test(text)
        ? "rtl"
        : base.dir === "rtl" && !/\p{L}/u.test(text)
          ? "ltr"
          : base.dir,
      hasEOL: glyphs.some((g) => g.hasEOL),
    };
    // Some writers (Typst) give every glyph of a cluster (a letter and its dots, say) the whole
    // cluster's ActualText; the copies overlap the first glyph and are dropped.
    const tol = 0.05 * Math.abs((base.transform as number[])[0] ?? 1);
    const overlap = last ? Math.min(right, last.right) - Math.max(left, last.left) : 0;
    // W-119 (changed in X4 round): a zero-width span inside the cluster before it, whose text
    // ends that cluster's text ("ड़े" after "बड़े"), is a copy of the cluster's tail.
    // A zero-width copy may sit a little past the cluster, where its last mark (a nukta after
    // the vowel sign, "ढे़") is drawn: up to MARK_REACH em.
    const reach = MARK_REACH * Math.abs((base.transform as number[])[0] ?? 1);
    const tailCopy =
      last !== undefined &&
      text !== "" &&
      last.text.length > text.length &&
      last.text.endsWith(text) &&
      right - left <= tol &&
      left >= last.left - tol &&
      right <= last.right + reach;
    // W-2307: a copy is drawn with its cluster, not on the line above or below it.
    const y = t[5] ?? 0;
    const repeat =
      last !== undefined &&
      Math.abs(y - last.y) <= COPY_RISE_EM * Math.abs((base.transform as number[])[0] ?? 1) &&
      (tailCopy ||
        (last.text === text &&
          (right - left <= tol || last.right - last.left <= tol
            ? left <= last.right + reach && right >= last.left - tol
            : overlap > 0.5 * Math.min(right - left, last.right - last.left))));
    const keep = (x: GlyphEntry) => !repeat || x.width > tol;
    out.push(...lead.filter(keep));
    if (repeat && last) {
      // One item for the cluster, over both glyphs, on the wider glyph's baseline.
      const prev = out[last.at] as GlyphEntry;
      const l = Math.min(left, last.left);
      const r = Math.max(right, last.right);
      const wider = merged.width > prev.width ? merged : prev;
      const t2 = [...(wider.transform as number[])];
      t2[4] = l;
      out[last.at] = { ...wider, transform: t2, width: r - l };
      last = { ...last, left: l, right: r };
    } else if (text.trim() !== "") {
      last = { text, left, right, y, at: out.length };
      out.push(merged);
    } else {
      // W-720 (WP-AJ): a span whose ActualText is blank writes no item, so it is no cluster a
      // later span can repeat: its slot holds the next entry (a marker, another glyph).
      last = undefined;
    }
    out.push(...tail.filter(keep));
    // Skip the span's entries (its closing marker included).
    out.push({ type: "endMarkedContent" } as TextEntry);
    i = j - 1;
  }
  return writeNonJoiners(out, nonJoiners);
}

/**
 * W-119 (changed in X4 round): Typst also writes the copies without ActualText, its ToUnicode
 * giving every glyph of a cluster the cluster's text. A zero-width item in the same font on the
 * same baseline (or moved up to MARK_SHIFT em), at the item before it or up to MARK_REACH em past it, whose text is that item's
 * text or a proper ending of it, and holds a combining mark, is the same cluster: dropped.
 * A cluster repeated at the start of the next item, drawn from inside it, is cut from that item.
 */
export function dropClusterCopies(items: RawItem[]): RawItem[] {
  const out: RawItem[] = [];
  let changed = false;
  for (const it of items) {
    const prev = out.at(-1);
    const tol = 0.05 * it.size;
    const copy =
      prev !== undefined &&
      it.width <= tol &&
      COMBINING.test(it.text) &&
      prev.font === it.font &&
      // A mark glyph is often moved up or down onto its base (the "ू" under "ड़").
      Math.abs(prev.baseline - it.baseline) <= MARK_SHIFT * it.size &&
      prev.text.endsWith(it.text) &&
      it.x >= prev.x - tol &&
      it.x <= prev.x + prev.width + MARK_REACH * it.size;
    if (copy) continue;
    // The copy can also lead the next item ("ईं" then "ईं। हल्"): an item drawn from inside the
    // one before, in its font and on its baseline, that starts with all of its text again.
    const lead =
      prev !== undefined &&
      COMBINING.test(prev.text) &&
      [...prev.text].length <= 4 &&
      it.text.length > prev.text.length &&
      it.text.startsWith(prev.text) &&
      prev.font === it.font &&
      Math.abs(prev.baseline - it.baseline) <= tol &&
      it.x >= prev.x - tol &&
      it.x < prev.x + prev.width - tol;
    if (lead) {
      const x = Math.max(it.x, prev.x + prev.width);
      out.push({
        ...it,
        text: it.text.slice(prev.text.length),
        x,
        width: Math.max(0, it.x + it.width - x),
      });
      changed = true;
    } else out.push(it);
  }
  return out.length === items.length && !changed ? items : out;
}

interface ScriptDraw {
  text: string;
  font: string;
  // A draw following another without a positioning operator has known
  // baseline and size but no absolute x until pdf.js measures the item.
  x?: number;
  y: number;
  size: number;
}

type ScriptPair = [ScriptDraw, ScriptDraw & { x: number }];

interface DigitDraw extends ScriptDraw {
  x: number;
  end: number;
  inkEnd: number;
  order?: number;
}

interface LoweredDigits {
  left: DigitDraw;
  leftLength?: number;
  digit: DigitDraw;
  right?: DigitDraw & { fullText?: string; trackedText?: string };
}

const LOWERED_CONTEXT = 16;
const LOWERED_MAX_DIGITS = 8;
const LOWERED_JOIN = 0.12;
const LOWERED_SAME = 0.01;
const LOWERED_SPACE = 1;
// Match pdf.js's in-flow word space range, in em, for advances within a TJ draw.
const LOWERED_WORD_GAP = [0.102, 0.6] as const;
const LOWERED_RATIO = [0.4, 0.85] as const;
const LOWERED_SHIFT = [0.08, 0.6] as const;

interface PositionedDigitDraw {
  m: Matrix;
  font: string;
  order: number;
  clip: Clip | undefined;
  glyphs: GlyphOrMove[];
  metrics: { size: number; tc: number; tw: number; th: number; rise: number; advanceScale: number };
}

// W-2610: recover the origin of a show following a measurable horizontal show.
function digitDrawAdvance(draw: PositionedDigitDraw, fonts?: PDFPageProxy["commonObjs"]) {
  if (!fonts?.has(draw.font)) return;
  const font = fonts.get(draw.font) as {
    vertical?: boolean;
    isType3Font?: boolean;
    isInvalidPDFjsFont?: boolean;
    fontMatrix?: number[];
  };
  if (
    font.vertical ||
    font.isType3Font ||
    font.isInvalidPDFjsFont ||
    (font.fontMatrix?.[0] ?? 0.001) !== 0.001
  )
    return;
  const { size, tc, tw, advanceScale } = draw.metrics;
  if (!(size > 0 && advanceScale > 0)) return;
  let advance = 0;
  for (const glyph of draw.glyphs) {
    if (typeof glyph === "number") advance -= (glyph / 1000) * size;
    else {
      if (!glyph || !("width" in glyph) || typeof glyph.width !== "number") return;
      advance += glyphAdvance({ width: glyph.width, isSpace: glyph.isSpace }, size, tc, tw);
    }
  }
  const distance = draw.m[0] * advanceScale * advance;
  if (Number.isFinite(distance)) return distance;
}

function glyphsAreLowered(left: PositionedDigitDraw, draw: PositionedDigitDraw): boolean {
  if (left.font !== draw.font || draw.glyphs.length > LOWERED_CONTEXT) return false;
  const em = -left.m[3] * left.metrics.size;
  const ratio = (-draw.m[3] * draw.metrics.size) / em;
  const shift =
    (draw.m[5] + draw.m[3] * draw.metrics.rise - left.m[5] - left.m[3] * left.metrics.rise) / em;
  return (
    ratio > LOWERED_RATIO[0] &&
    ratio < LOWERED_RATIO[1] &&
    shift > LOWERED_SHIFT[0] &&
    shift < LOWERED_SHIFT[1]
  );
}

function measureDigitDraw(draw: PositionedDigitDraw, names?: ReadonlyMap<object, string>) {
  const {
    m,
    font,
    order,
    clip,
    glyphs,
    metrics: { size, tc, tw, th, rise },
  } = draw;
  let advance = 0;
  let start: number | undefined;
  let trailing = 0;
  let inkEnd = 0;
  let text = "";
  for (const glyph of glyphs) {
    if (typeof glyph === "number") {
      advance -= (glyph / 1000) * size;
      continue;
    }
    if (!glyph) {
      text += " ";
      continue;
    }
    const decoded = names?.get(glyph) ?? glyph.unicode ?? " ";
    // The extractor measures from the previous glyph's width, before character spacing.
    const gap = ((advance - trailing + tc) * th) / size;
    if (
      text &&
      !/\s$/u.test(text) &&
      /^\S/u.test(decoded) &&
      gap > LOWERED_WORD_GAP[0] &&
      gap <= LOWERED_WORD_GAP[1]
    )
      text += " ";
    text += decoded;
    start ??= advance;
    advance += glyphAdvance(glyph, size, tc, tw);
    trailing = advance;
    if (!("isSpace" in glyph && glyph.isSpace) && !/^\s*$/u.test(glyph.unicode ?? ""))
      inkEnd = advance;
  }
  if (start === undefined || trailing <= start || !Number.isFinite(advance)) return;
  const horizontal = m[0] * th;
  const x = m[4] + start * horizontal;
  const y = m[5] + m[3] * rise;
  const em = -m[3] * size;
  const end = m[4] + trailing * horizontal;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(end) ||
    !Number.isFinite(y) ||
    end <= x ||
    (clip && (x < clip.x0 || end > clip.x1 || outsideClip(clip, x, y, y - em)))
  )
    return;
  return {
    x,
    y,
    size: em,
    end,
    inkEnd: m[4] + inkEnd * horizontal,
    font,
    order,
    text,
  };
}

function isLoweredDigitDraw(left: DigitDraw, digit: DigitDraw): boolean {
  const digits = digit.text.trimEnd();
  const ratio = digit.size / left.size;
  const shift = (digit.y - left.y) / left.size;
  return (
    left.font === digit.font &&
    /\p{L}$/u.test(left.text) &&
    /^\d+$/u.test(digits) &&
    digits.length <= LOWERED_MAX_DIGITS &&
    ratio > LOWERED_RATIO[0] &&
    ratio < LOWERED_RATIO[1] &&
    shift > LOWERED_SHIFT[0] &&
    shift < LOWERED_SHIFT[1] &&
    Math.abs(left.end - digit.x) < LOWERED_JOIN * left.size
  );
}

function matchingDigits(it: RawItem, { left, leftLength, digit, right }: LoweredDigits) {
  const end = it.x + it.width;
  const tolerance = LOWERED_JOIN * it.size;
  const same = LOWERED_SAME * it.size;
  if (
    Math.abs(left.y - it.baseline) >= same ||
    Math.abs(left.size - it.size) >= same ||
    left.x >= digit.x ||
    digit.x <= it.x ||
    digit.x >= end ||
    digit.inkEnd <= digit.x ||
    digit.inkEnd > digit.end ||
    digit.end > end + tolerance
  )
    return;

  const digits = digit.text.trimEnd();
  const trailing = digit.text.slice(digits.length);
  let match: { start: number; stop: number; resume: number } | undefined;
  for (
    let start = it.text.indexOf(digits, 1);
    start !== -1;
    start = it.text.indexOf(digits, start + 1)
  ) {
    const before = it.text.slice(0, start);
    const count = Math.min(before.length, left.text.length, LOWERED_CONTEXT);
    if (before.slice(-count) !== left.text.slice(-count)) continue;
    if (Math.abs(left.x - it.x) < same && before.length !== (leftLength ?? left.text.length))
      continue;
    const stop = start + digits.length;
    const after = it.text.slice(stop);
    let resume = digit.inkEnd;
    if (after) {
      if (
        !right ||
        right.font !== left.font ||
        Math.abs(left.y - right.y) >= same ||
        Math.abs(left.size - right.size) >= same ||
        right.x <= digit.x ||
        right.x >= end ||
        right.x < digit.end - tolerance
      )
        continue;
      const gap = right.x - digit.end;
      const paintedAfter = trailing + right.text;
      let continuation = after;
      if (!/^\s/u.test(paintedAfter) && /^\s/u.test(after) && gap > tolerance)
        continuation = after.trimStart();
      const chars = Math.min(continuation.length, paintedAfter.length, LOWERED_CONTEXT);
      const maxGap = /^\s/u.test(after) ? LOWERED_SPACE * it.size : tolerance;
      if (!chars || gap > maxGap) continue;
      if (right.fullText !== undefined && Math.abs(right.inkEnd - end) < tolerance) {
        const suffix = continuation.trimEnd();
        if (
          suffix !== (trailing + right.fullText).trimEnd() &&
          (right.trackedText === undefined || suffix !== (trailing + right.trackedText).trimEnd())
        )
          continue;
      } else if (continuation.slice(0, chars) !== paintedAfter.slice(0, chars)) {
        // W-2610: the right draw can end before the item and still have tracking removed.
        if (right.trackedText === undefined) continue;
        const trackedAfter = trailing + right.trackedText.slice(0, LOWERED_CONTEXT);
        const trackedChars = Math.min(continuation.length, trackedAfter.length, LOWERED_CONTEXT);
        if (
          !trackedChars ||
          continuation.slice(0, trackedChars) !== trackedAfter.slice(0, trackedChars)
        )
          continue;
      }
      // Retain an advance gap for an unpainted word space so the next stage can read it.
      resume = /^\s/u.test(after) ? digit.inkEnd : right.x;
    } else if (Math.abs(digit.end - end) >= tolerance || digit.inkEnd > end + same) continue;

    if (match) return;
    match = { start, stop, resume };
  }
  return match;
}

/** A stacked fraction can share the candidate's row even when it is elsewhere on that row. */
function onStackedRow(it: RawItem, items: RawItem[], paths: PathBox[]): boolean {
  return paths.some(({ box, furniture, gathered, shading }) => {
    const end = box.x + box.width;
    const middle = box.y + box.height / 2;
    if (
      furniture ||
      gathered ||
      shading ||
      box.height * 3 > box.width ||
      middle <= it.y ||
      middle >= it.baseline
    )
      return false;
    let above = false;
    let below = false;
    for (const term of items) {
      const centre = term.x + term.width / 2;
      if (
        term === it ||
        term.angle !== 0 ||
        term.artifact ||
        centre <= box.x ||
        centre >= end ||
        term.width > box.width ||
        Math.abs(term.baseline - it.baseline) >= it.size ||
        !term.text.trim()
      )
        continue;
      if (term.baseline < middle) above = true;
      if (term.baseline > it.baseline && term.y >= middle) below = true;
      if (above && below) return true;
    }
    return false;
  });
}

/** W-2610: recover lowered digits from measured paint, keeping the decoded item text. */
export function splitLoweredDigits(
  items: RawItem[],
  draws: LoweredDigits[],
  paths: PathBox[] = [],
): RawItem[] {
  const byLine = new Map<string, LoweredDigits[]>();
  const key = (font: string, y: number) => `${font}:${y}`;
  for (const draw of draws) {
    const { left, digit } = draw;
    if (!isLoweredDigitDraw(left, digit)) continue;
    const line = key(left.font, Math.floor(left.y));
    const list = byLine.get(line);
    if (list) list.push(draw);
    else byLine.set(line, [draw]);
  }
  if (!byLine.size) return items;
  for (const list of byLine.values()) list.sort((a, b) => a.digit.x - b.digit.x);
  const claimed = new Map<LoweredDigits, RawItem>();
  const ambiguous = new Set<RawItem>();
  const cuts = new Map<
    RawItem,
    Array<{ draw: LoweredDigits; start: number; stop: number; resume: number }>
  >();
  for (const it of items) {
    if (it.angle !== 0 || it.dir !== "ltr" || it.artifact) continue;
    const line = Math.floor(it.baseline);
    if (
      !Number.isSafeInteger(line) ||
      !Number.isFinite(it.size) ||
      it.size <= 0 ||
      !Number.isFinite(it.x + it.width) ||
      it.width <= 0
    )
      continue;
    // Adjacent buckets cover a baseline falling on a bucket boundary.
    for (const offset of [-1, 0, 1]) {
      const list = byLine.get(key(it.font, line + offset));
      if (!list) continue;
      let from = 0;
      let to = list.length;
      while (from < to) {
        const mid = Math.floor((from + to) / 2);
        if ((list[mid]?.digit.x ?? Infinity) <= it.x) from = mid + 1;
        else to = mid;
      }
      for (let i = from; i < list.length; i++) {
        const draw = list[i];
        if (!draw || draw.digit.x >= it.x + it.width) break;
        const match = matchingDigits(it, draw);
        if (!match) continue;
        const earlier = claimed.get(draw);
        if (earlier) {
          ambiguous.add(earlier);
          ambiguous.add(it);
          continue;
        }
        claimed.set(draw, it);
        const cut = { draw, ...match };
        const existing = cuts.get(it);
        if (existing) existing.push(cut);
        else cuts.set(it, [cut]);
      }
    }
  }
  return items.flatMap((it) => {
    const list = cuts.get(it);
    if (!list || ambiguous.has(it) || onStackedRow(it, items, paths)) return it;
    list.sort((a, b) => a.start - b.start);
    const out: RawItem[] = [];
    let offset = 0;
    let x = it.x;
    for (const {
      draw: { digit },
      start,
      stop,
      resume,
    } of list) {
      if (start <= offset || digit.x <= x) return it;
      const scale = digit.size / it.size;
      const boundary = stop === it.text.length ? it.x + it.width : Math.min(resume, digit.inkEnd);
      const width = boundary - digit.x;
      const y = digit.y - (it.baseline - it.y) * scale;
      const height = it.height * scale;
      if (
        !Number.isFinite(width) ||
        width <= 0 ||
        !Number.isFinite(y) ||
        !Number.isFinite(height) ||
        height <= 0
      )
        return it;
      out.push(
        {
          ...it,
          text: it.text.slice(offset, start),
          x,
          width: digit.x - x,
        },
        {
          ...it,
          text: it.text.slice(start, stop),
          x: digit.x,
          y,
          baseline: digit.y,
          width,
          size: digit.size,
          height,
        },
      );
      x = resume;
      offset = stop;
    }
    if (offset < it.text.length) {
      const width = it.x + it.width - x;
      if (width <= 0) return it;
      out.push({ ...it, text: it.text.slice(offset), x, width });
    }
    return out;
  });
}

/** W-1710: pdf.js can return one item at the first matrix's size when adjacent
 * text draws change size and baseline without changing font. Keep both measured
 * origins only when the glyphs account for the whole item, in drawing order. */
export function splitPaintedScripts(items: RawItem[], draws: ScriptPair[]): RawItem[] {
  const pairs = new Map<string, ScriptPair[]>();
  for (const [a, b] of draws) {
    if (!a.text || !b.text || !a.font || a.font !== b.font || (a.x !== undefined && b.x <= a.x))
      continue;
    const first = a.size,
      second = b.size,
      em = Math.max(first, second);
    const ratio = Math.min(first, second) / em,
      shift = Math.abs(a.y - b.y) / em;
    if (ratio <= 0.4 || ratio >= 0.85 || shift <= 0.08 || shift >= 0.6) continue;
    const text = a.text + b.text;
    if (
      text.length > 8 ||
      !(first > second
        ? // a comma after the script's letters is of the script ("L," of "R_{L,opt}", W-2290)
          /^[\p{L}\p{N}]+$/u.test(a.text) && /^[\p{L}\p{N}]+,?$/u.test(b.text)
        : /^\d+$/.test(a.text) && /^[+−–=-]$/u.test(b.text))
    )
      continue;
    const list = pairs.get(text) ?? [];
    list.push([a, b]);
    pairs.set(text, list);
  }
  if (!pairs.size) return items;
  return items.flatMap((it) => {
    if (it.angle !== 0 || it.dir !== "ltr" || it.artifact) return it;
    const pair = pairs
      .get(it.text)
      ?.find(
        ([a, b]) =>
          it.font === a.font &&
          b.x > it.x &&
          b.x < it.x + it.width &&
          (a.x === undefined || Math.abs(it.x - a.x) < 0.01) &&
          Math.abs(it.baseline - a.y) < 0.01 &&
          Math.abs(it.size - a.size) < 0.01,
      );
    if (!pair) return it;
    const [a, b] = pair;
    const width = b.x - it.x,
      size = b.size,
      scale = size / it.size;
    if (
      width < 0.1 * it.size ||
      width > 1.3 * it.size * a.text.length ||
      it.width - width < 0.1 * size ||
      it.width - width > 1.3 * size * b.text.length
    )
      return it;
    return [
      { ...it, text: a.text, width },
      {
        ...it,
        text: b.text,
        x: b.x,
        y: b.y - (it.baseline - it.y) * scale,
        width: it.width - width,
        baseline: b.y,
        size,
        height: it.height * scale,
      },
    ];
  });
}

/** W-2181: signs a font may draw small in their square, so that a page sets them larger. */
const LARGE_SIGN = /^[®™©℠]$/u;
/** W-2181: how much larger than its words such a sign may be drawn. */
const LARGE_SIGN_RATIO = 3;

/**
 * W-1785: pdf.js can also join a script to the full-size words drawn after it in the same font,
 * as one item at the script's size and baseline ("inc) consisting of a weak" after "k"). Where
 * two consecutive horizontal draws show it (a short smaller one, then a larger one set back on
 * another baseline) and the item spells the first draw followed by the second, the first draw
 * stays the script and the rest takes the second draw's size, baseline and position, up to the
 * item's own right edge.
 * W-2181: a sign whose font draws it small ("®" over words at 7 pt, itself at 13) may be the first
 * of the two. The whole item then takes the words' size and baseline.
 */
export function splitScriptHeads(items: RawItem[], draws: ScriptPair[]): RawItem[] {
  const heads = new Map<string, ScriptPair[]>();
  for (const pair of draws) {
    const [a, b] = pair;
    // a draw may end with its space ("inc " then "(restored ")
    const head = a.text.trimEnd();
    if (!head || /\s/u.test(head) || [...head].length > 8 || !b.text.trim() || a.font !== b.font)
      continue;
    if (a.x !== undefined && b.x <= a.x) continue;
    const ratio = a.size / b.size,
      shift = Math.abs(a.y - b.y) / b.size;
    const sign = LARGE_SIGN.test(head) && ratio > 1 && ratio <= LARGE_SIGN_RATIO;
    if (!sign && (ratio <= 0.4 || ratio >= 0.85 || shift <= 0.08)) continue;
    if (shift >= 0.6) continue;
    const list = heads.get(head) ?? [];
    list.push(pair);
    heads.set(head, list);
  }
  if (!heads.size) return items;
  let out: RawItem[] | undefined;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as RawItem;
    const pair =
      it.angle === 0 && it.dir === "ltr" && !it.artifact
        ? [...heads.entries()]
            .filter(([head]) => it.text.length > head.length && it.text.startsWith(head))
            .flatMap(([, list]) => list)
            .find(([a, b]) => {
              // W-1785 (changed in WP-GN): a draw's word spaces may be moves, not glyphs
              // ("whenthetransmural" for "when the transmural"), so spaces are not compared.
              const rest = it.text.slice(a.text.trimEnd().length).replace(/\s+/gu, "");
              const next = b.text.replace(/\s+/gu, "");
              return (
                it.font === a.font &&
                rest !== "" &&
                (rest.startsWith(next) || next.startsWith(rest)) &&
                (a.x === undefined || Math.abs(it.x - a.x) < 0.01) &&
                Math.abs(it.baseline - a.y) < 0.01 &&
                Math.abs(it.size - a.size) < 0.01 &&
                b.x > it.x + 0.1 * a.size &&
                b.x - it.x < 1.3 * a.size * [...a.text].length &&
                it.x + it.width - b.x > 0.1 * b.size
              );
            })
        : undefined;
    if (!pair) {
      out?.push(it);
      continue;
    }
    const [a, b] = pair;
    const head = a.text.trimEnd();
    const width = b.x - it.x,
      scale = b.size / it.size;
    out ??= items.slice(0, i);
    if (a.size > b.size) {
      const y = b.y - (it.baseline - it.y) * scale;
      out.push({ ...it, y, baseline: b.y, size: b.size, height: it.height * scale });
      continue;
    }
    out.push(
      { ...it, text: head, width },
      {
        ...it,
        text: it.text.slice(head.length),
        x: b.x,
        y: b.y - (it.baseline - it.y) * scale,
        width: it.x + it.width - b.x,
        baseline: b.y,
        size: b.size,
        height: it.height * scale,
      },
    );
  }
  return out ?? items;
}

/** W-1786: how near a dash sits to what follows it, in that item's size. */
const DASH_REACH = 0.3;
/** W-1786: a dash no larger than what follows, within rounding (a share of its size). */
const DASH_SAME = 0.05;

/**
 * W-1786: a lone dash or minus, no larger than the item right after it and a little off its
 * line (a dash drawn squashed or stretched has no letter's size or baseline), belongs to that item: it takes that item's size and
 * baseline, so a range dash stays on the line ("20–26") and an exponent's minus stays in its
 * exponent ("s⁻¹", not a raised minus with a lowered one).
 */
export function seatDashes(items: RawItem[]): RawItem[] {
  let out: RawItem[] | undefined;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as RawItem;
    const nx = items[i + 1];
    const seat =
      nx !== undefined &&
      /^[-‐‑–—−]$/u.test(it.text) &&
      /^[\p{L}\p{N}]/u.test(nx.text) &&
      it.angle === 0 &&
      nx.angle === 0 &&
      it.dir === "ltr" &&
      (it.size !== nx.size || it.baseline !== nx.baseline) &&
      it.size <= nx.size * (1 + DASH_SAME) &&
      Math.abs(it.baseline - nx.baseline) <= DASH_REACH * nx.size &&
      nx.x - (it.x + it.width) <= DASH_REACH * nx.size &&
      nx.x - (it.x + it.width) >= -DASH_REACH * nx.size;
    if (seat && nx) {
      const scale = nx.size / it.size;
      out ??= items.slice(0, i);
      out.push({
        ...it,
        size: nx.size,
        baseline: nx.baseline,
        y: nx.baseline - (it.baseline - it.y) * scale,
        height: it.height * scale,
      });
    } else out?.push(it);
  }
  return out ?? items;
}

/** W-127: a script's size and drop (em of the base) when the PDF does not say. */
const SCRIPT_RATIO = 0.7;
const SCRIPT_DROP = 0.15;

/**
 * W-127: letters of a word, not a variable and its index: the first letter and a later one both
 * carry an accent ("alimenta", "çã", "o", where a font of its own draws the accented letters).
 * One accent is not enough: a variable can have one ("ân"), and so can an index ("vẋ").
 */
const isWordPiece = (text: string) => /^\p{L}\p{M}.*\p{L}\p{M}/u.test(text.normalize("NFD"));

/**
 * W-127: an item whose last glyphs were drawn smaller and lowered (or raised) as a script,
 * while the item reports one size for all of them ("In" for I with subscript n). The sign: the
 * next item is a space already in the script's size and baseline, starting inside the item's
 * reported extent (the reported width counts the script at full size). The real end is where
 * that space starts, which gives the base's width: base + rest = width and
 * base + k·rest = space.x − x, with k the size ratio. The first character is the base.
 */
export function splitTrailingScripts(items: RawItem[]): RawItem[] {
  let out: RawItem[] | undefined;
  const splits = new Map<string, RawItem[]>();
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as RawItem;
    const sp = items[i + 1];
    const chars = [...it.text];
    const split =
      sp !== undefined &&
      sp.text.trim() === "" &&
      !it.setApart &&
      chars.length <= 8 &&
      /^\p{L}$/u.test(chars[0] as string) &&
      /^[\p{L}\p{N}]+$/u.test(it.text) &&
      it.dir === "ltr" &&
      sp.font === it.font &&
      sp.size < 0.85 * it.size &&
      sp.size > 0.4 * it.size &&
      Math.abs(sp.baseline - it.baseline) > 0.08 * it.size &&
      Math.abs(sp.baseline - it.baseline) < 0.6 * it.size &&
      sp.x > it.x + 0.3 * it.width &&
      sp.x < it.x + it.width - 0.05 * it.size;
    let parts: RawItem[] | undefined;
    if (split) {
      const k = sp.size / it.size;
      const rest = (it.width - (sp.x - it.x)) / (1 - k);
      const base = it.width - rest;
      const n = chars.length - 1;
      // Only widths a font could have (em per character at the item's size).
      if (
        base > 0.2 * it.size &&
        base < 1.2 * it.size &&
        rest > 0.1 * n * it.size &&
        rest < 0.8 * n * it.size
      ) {
        const shift = sp.baseline - it.baseline;
        parts = [
          { ...it, text: chars[0] as string, width: base },
          {
            ...it,
            text: chars.slice(1).join(""),
            x: it.x + base,
            width: k * rest,
            size: sp.size,
            baseline: sp.baseline,
            y: it.y + shift + (1 - k) * (it.baseline - it.y),
            height: k * it.height,
          },
        ];
      }
    }
    // The same with nothing after it in the script's size: the next item, in another font on
    // the same baseline, starts inside the reported extent. The script's size is then unknown;
    // take SCRIPT_RATIO and a subscript's usual drop.
    const nx = items[i + 1];
    const tucked =
      !parts &&
      nx !== undefined &&
      !it.setApart &&
      !isWordPiece(it.text) &&
      chars.length <= 5 &&
      /^\p{L}[\p{L}\p{N}]+$/u.test(it.text) &&
      it.dir === "ltr" &&
      nx.font !== it.font &&
      Math.abs(nx.baseline - it.baseline) < 0.05 * it.size &&
      it.x + it.width - nx.x > 0.04 * it.size &&
      it.x + it.width - nx.x < 0.6 * it.size;
    if (tucked) {
      const k = SCRIPT_RATIO;
      const rest = (it.x + it.width - nx.x) / (1 - k);
      const base = it.width - rest;
      const n = chars.length - 1;
      if (
        base > 0.2 * it.size &&
        base < 1.2 * it.size &&
        rest > 0.1 * n * it.size &&
        rest < 0.8 * n * it.size
      ) {
        const shift = SCRIPT_DROP * it.size;
        parts = [
          { ...it, text: chars[0] as string, width: base },
          {
            ...it,
            text: chars.slice(1).join(""),
            x: it.x + base,
            width: k * rest,
            size: k * it.size,
            baseline: it.baseline + shift,
            y: it.y + shift + (1 - k) * (it.baseline - it.y),
            height: k * it.height,
          },
        ];
      }
    }
    // And the other way round: an item reported in the script's size whose later words went
    // back to the full size ("dc and" after "I"): the space after it is full size, on the
    // line's baseline. The first word stays the script; the rest moves to that size and line.
    const words = it.text.match(/^(\S+)(\s+\S.*)$/su);
    const back =
      !parts &&
      sp !== undefined &&
      words !== null &&
      sp.text.trim() === "" &&
      sp.font === it.font &&
      it.size < 0.85 * sp.size &&
      Math.abs(sp.baseline - it.baseline) > 0.08 * sp.size &&
      Math.abs(sp.baseline - it.baseline) < 0.6 * sp.size &&
      sp.x > it.x + it.width;
    if (back && words) {
      const first = words[1] as string;
      const w1 = (it.width * [...first].length) / [...it.text].length;
      const k = sp.size / it.size;
      parts = [
        { ...it, text: first, width: w1 },
        {
          ...it,
          text: (words[2] as string).trimStart(),
          x: it.x + w1 + 0.25 * sp.size,
          width: Math.max(0, sp.x - (it.x + w1 + 0.25 * sp.size)),
          size: sp.size,
          baseline: sp.baseline,
          y: sp.baseline - k * (it.baseline - it.y),
          height: k * it.height,
        },
      ];
    }
    if (parts) {
      if (!back) splits.set(`${it.font}\u0000${it.text}`, parts);
      out ??= items.slice(0, i);
      out.push(...parts);
    } else out?.push(it);
  }
  return out ? sameVariables(out, splits) : items;
}

/**
 * W-127: the same variable elsewhere on the page, where nothing after it shows the change (at
 * a line's end), is split the same way: same font, same text.
 */
function sameVariables(items: RawItem[], splits: Map<string, RawItem[]>): RawItem[] {
  const out: RawItem[] = [];
  for (const it of items) {
    const like = splits.get(`${it.font}\u0000${it.text}`);
    if (!like || it.setApart) {
      out.push(it);
      continue;
    }
    const [a, b] = like as [RawItem, RawItem];
    const k = b.size / a.size;
    const base = (it.width * a.width) / (a.width + b.width / k);
    out.push(
      { ...it, text: a.text, width: base },
      {
        ...it,
        text: b.text,
        x: it.x + base,
        width: it.width - base,
        size: k * it.size,
        baseline: it.baseline + (b.baseline - a.baseline),
        y: it.y + (b.y - a.y),
        height: k * it.height,
      },
    );
  }
  return out;
}

const COMBINING = /\p{M}/u;
/** W-119: how far (em) a cluster copy's baseline may sit from its base's. */
const MARK_SHIFT = 0.3;

function readItems(text: TextContent, vt: Matrix): RawItem[] {
  const items: RawItem[] = [];
  // Marked content nests; an item is an artifact when any enclosing sequence is one (W-05).
  const stack: Array<{ artifact: boolean; id?: string }> = [];
  for (const entry of text.items) {
    if ("type" in entry) {
      const marked = entry as { type: string; id?: string; tag?: string };
      if (marked.type === "endMarkedContent") stack.pop();
      else stack.push({ artifact: marked.tag === "Artifact", id: marked.id ?? undefined });
      continue;
    }
    if (entry.str === "") continue;
    const [a, b, c, d, e, f] = multiply(vt, entry.transform as Matrix);
    const size = Math.hypot(c, d);
    if (size === 0) continue;
    const style = text.styles[entry.fontName];
    const ascent = style?.ascent || 0.8;
    const descent = style?.descent || -0.2;
    const vertical = entry.dir === "ttb" || style?.vertical;
    const angle = (Math.atan2(-b, a) * 180) / Math.PI;
    const top = f - ascent * size;
    let mcid: string | undefined;
    for (let i = stack.length - 1; i >= 0 && mcid === undefined; i--) mcid = stack[i]?.id;
    items.push({
      text: entry.str,
      x: e,
      y: top,
      width: vertical ? size : entry.width,
      height: vertical ? entry.height : (ascent - descent) * size,
      baseline: f,
      size,
      angle,
      font: entry.fontName,
      dir: vertical ? "ttb" : entry.dir === "rtl" ? "rtl" : "ltr",
      artifact: stack.some((m) => m.artifact) || undefined,
      mcid,
      ...((entry as { setApart?: boolean }).setApart ? { setApart: true } : {}),
    });
  }
  return items;
}

/** W-1180: a simple font's /Differences (code to glyph name), as pdf.js read them. */
export function fontDifferences(page: PDFPageProxy, id: string): Map<number, string> | undefined {
  if (!page.commonObjs.has(id)) return undefined;
  const loaded = page.commonObjs.get(id) as {
    composite?: boolean;
    differences?: unknown;
  } | null;
  if (!loaded || loaded.composite || !(loaded.differences instanceof Map)) return undefined;
  return loaded.differences.size ? (loaded.differences as Map<number, string>) : undefined;
}

/** W-2294: the glyph name a simple font gives a code, in its /Differences or its base encoding. */
function encodedName(page: PDFPageProxy, id: string, code: number): string | undefined {
  if (!page.commonObjs.has(id)) return undefined;
  const loaded = page.commonObjs.get(id) as {
    composite?: boolean;
    defaultEncoding?: unknown;
  } | null;
  if (!loaded || loaded.composite) return undefined;
  const named = fontDifferences(page, id)?.get(code);
  if (named) return named;
  const base = loaded.defaultEncoding;
  return (Array.isArray(base) && (base[code] as string | undefined)) || undefined;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: unmapped codes come as control codes.
const CONTROL_CODE = /[\u0000-\u001f\u007f-\u009f]/gu;
// biome-ignore lint/suspicious/noControlCharactersInRegex: as above.
const HAS_CONTROL_CODE = /[\u0000-\u001f\u007f-\u009f]/u;
const SMALL_CAP_OF_LOWER = /\.(sc|smcp)(\.|$)/u;

/**
 * W-1180 (new in WP-BL): a simple font's code that pdf.js gives as a control code (C0 or C1)
 * is read from the glyph name its /Differences give that code, the Adobe glyph list's way: the
 * part before the first "." ("three.taboldstyle", "one.lin", "quoteright.fr", "Q.swash"), and
 * a ligature's parts joined at "_" ("f_i", "f_f_l"). pdf.js reads only names in its list, so
 * such a code comes through as itself: layout programs give the glyphs they add to a
 * subset (tabular and old-style figures, ligatures, alternates) the free codes from 31 down,
 * and a book's years, page numbers and "fi"s show as control codes, read as nothing.
 * A name the glyph list cannot read ("g123", "f02a", "aininitial") leaves the code as it was.
 */
export function namedGlyphs<T extends { text: string; font: string }>(
  items: T[],
  differences: (font: string) => Map<number, string> | undefined,
): T[] {
  const cache = new Map<string, Map<number, string> | null>();
  const table = (font: string) => {
    let t = cache.get(font);
    if (t === undefined) {
      t = null;
      for (const [code, name] of differences(font) ?? []) {
        if (code > 0x9f || (code >= 0x20 && code < 0x7f)) continue;
        const glyph = glyphNameToUnicode(name);
        // A small capital drawn for a lower-case letter ("Oacute.sc", "a.smcp") reads as
        // that letter; one drawn for a capital ("A.c2sc") stays a capital.
        const ch = SMALL_CAP_OF_LOWER.test(name) ? glyph?.text.toLowerCase() : glyph?.text;
        if (!ch || HAS_CONTROL_CODE.test(ch)) continue;
        t ??= new Map();
        t.set(code, ch);
      }
      cache.set(font, t);
    }
    return t;
  };
  return items.map((it) => {
    if (!HAS_CONTROL_CODE.test(it.text)) return it;
    const t = table(it.font);
    if (!t) return it;
    const text = it.text.replace(CONTROL_CODE, (c) => t.get(c.charCodeAt(0)) ?? c);
    return text === it.text ? it : { ...it, text };
  });
}

// W-1720: only sparse simple Type 1 subsets with an unambiguous code on
// this page. PDF.js generates paths for the glyphs the page actually uses.
function symbolPath(
  page: PDFPageProxy,
  glyphs: NamedGlyph[],
  id: string,
  ch: string,
): Float32Array | undefined {
  if (!page.commonObjs.has(id)) return;
  const font = page.commonObjs.get(id) as {
    type?: string;
    composite?: boolean;
    widths?: number[];
    toFontChar?: Map<number, number>;
  } | null;
  const code = ch.charCodeAt(0);
  if (
    font?.type !== "Type1" ||
    font.composite ||
    !Array.isArray(font.widths) ||
    !font.widths[code] ||
    font.widths.filter((w) => w > 0).length > 12 ||
    fontDifferences(page, id)?.has(code)
  )
    return;
  if (!(font.toFontChar instanceof Map)) return;
  const slot = font.toFontChar.get(code);
  if (slot === undefined || !Number.isInteger(slot) || slot < 0 || slot > 0x10ffff) return;
  const key = `${id}_path_${String.fromCodePoint(slot)}`;
  if (!page.commonObjs.has(key)) return;
  const seen = glyphs.filter((g) => g.font === id && g.text === ch);
  if (!seen.length || seen.some((g) => g.originalCharCode !== code)) return;
  const path = (page.commonObjs.get(key) as { path?: ArrayLike<number> } | null)?.path;
  if (path && ArrayBuffer.isView(path) && path.length <= 1024) return Float32Array.from(path);
}

/** W-721: whether pdf.js loaded the font as a TrueType font (simple or CID-keyed). */
function trueTypeFont(page: PDFPageProxy, id: string): boolean {
  if (!page.commonObjs.has(id)) return false;
  const type = (page.commonObjs.get(id) as { type?: string } | null)?.type;
  return type === "TrueType" || type === "CIDFontType2";
}

/**
 * W-721 (new in WP-AJ): a TrueType font's glyph 3 is its space, by the format's convention. A
 * font whose map leaves that one glyph out (it draws no letter, so writers skip it) gives
 * code 3, which pdf.js passes on as U+0003, where the page shows a space: between words, as a
 * CJK book's indent. In such a font U+0003 is read as a space, unless the font also gives
 * U+0001 or U+0002: a font numbered from 1 in the order of first use has no space at 3, and
 * every code it gives is a stand-in for some letter.
 *
 * W-722 (new in WP-AJ): the glyphs after the space follow the standard order too (glyph 4 is
 * "!", glyph 19 is "0", glyph 36 is "A", glyph 97 is "~": the character's code less 29). In a
 * W-721 font the other control codes up to U+001F are read in that order (digits come as
 * U+0013–U+001C). Its printable codes up to U+0061 are too ("EDFN" is "back"), when all the
 * font gives on the page is codes up to U+0061 and white space, with a letter from "A" to "Z"
 * or "a" among them: a map that leaves out the space and nothing else still gives its other
 * letters (Hebrew, kana, lowercase Latin from "b" on), while a font with no map for the ASCII
 * run gives nothing past U+0061 below glyph 98, and its lowercase Latin comes as "D" to "]".
 * A font that gives only figures and symbols keeps them: figures are what a mapped font of
 * note numbers gives, and capitals "M" to "V" in glyph order too.
 * A font that gives codes past U+007F and more capitals A–Z than letters past the run is in
 * glyph order only in part (its accented glyphs follow no fixed order): it is left as it is, so
 * its control codes still show W-92 a text layer that cannot be read (W-724).
 */
export function spaceGlyphs(items: RawItem[], trueType: (font: string) => boolean): RawItem[] {
  if (!items.some((it) => it.text.includes(SPACE_GLYPH))) return items;
  const lowCodes = new Set<string>();
  const beyond = new Set<string>();
  const letters = new Set<string>();
  const spaced = new Set<string>();
  // Per font: capitals A–Z less the letters past the ASCII run, and fonts giving codes past
  // U+007F (W-724).
  const capitals = new Map<string, number>();
  const wide = new Set<string>();
  for (const it of items) {
    if (/[^\p{ASCII}]/u.test(it.text)) wide.add(it.font);
    const caps = it.text.match(/[A-Z]/gu)?.length ?? 0;
    const past = it.text.match(/(?![A-Za])\p{L}/gu)?.length ?? 0;
    capitals.set(it.font, (capitals.get(it.font) ?? 0) + caps - past);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: U+0001 and U+0002 are the signal.
    if (/[\u0001\u0002]/u.test(it.text)) lowCodes.add(it.font);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: glyph numbers 3–97 read as codes.
    if (/[^\u0003-\u0061\s]/u.test(it.text)) beyond.add(it.font);
    if (/[A-Za]/u.test(it.text)) letters.add(it.font);
    if (it.text.includes(SPACE_GLYPH)) spaced.add(it.font);
  }
  const shift = new Map<string, RegExp | null>();
  const pattern = (font: string) => {
    let s = shift.get(font);
    if (s === undefined) {
      s =
        !spaced.has(font) || lowCodes.has(font) || !trueType(font)
          ? null
          : wide.has(font) && (capitals.get(font) ?? 0) > 0
            ? null
            : beyond.has(font) || !letters.has(font)
              ? CONTROL_GLYPHS
              : ORDER_GLYPHS;
      shift.set(font, s);
    }
    return s;
  };
  return items.map((it) => {
    const re = pattern(it.font);
    if (!re) return it;
    const text = it.text.replace(re, (c) =>
      String.fromCharCode((c.codePointAt(0) as number) + GLYPH_ORDER_OFFSET),
    );
    return text === it.text ? it : { ...it, text };
  });
}
const SPACE_GLYPH = "\u0003";
/** Glyph n of the standard order draws the character n + 29 (glyph 3 the space, 97 the "~"). */
const GLYPH_ORDER_OFFSET = 29;
// biome-ignore lint/suspicious/noControlCharactersInRegex: glyph numbers 3–31 read as codes.
const CONTROL_GLYPHS = /[\u0003-\u001f]/gu;
// biome-ignore lint/suspicious/noControlCharactersInRegex: glyph numbers 3–97, the space kept.
const ORDER_GLYPHS = /[\u0003-\u001f\u0021-\u0061]/gu;

/**
 * W-1510: pdf.js may put "= F" in one text item under the equals sign's
 * font id. For a given MnSymbol subset, check the actual glyphs on this
 * page. A code that also drew a delimiter is ambiguous, so leave it alone.
 */
export function namedCapitals(
  glyphs: NamedGlyph[],
  encoding: (id: string) => Map<number, string> | undefined,
): string {
  const tables = new Map<string, Map<number, string> | undefined>();
  const letters = new Set<string>();
  const other = new Set<string>();
  for (const { font, text, originalCharCode } of glyphs) {
    if (!/^[A-Z]$/.test(text)) continue;
    if (!tables.has(font)) tables.set(font, encoding(font));
    const table = tables.get(font);
    if (!table) continue;
    if (originalCharCode === text.charCodeAt(0) && table.get(originalCharCode) === text)
      letters.add(text);
    else other.add(text);
  }
  return [...letters].filter((c) => !other.has(c)).join("");
}

/** W-1540: a custom slot or conflicting Unicode mapping is not evidence for CMEX. */
export function delimiterCodes(
  glyphs: NamedGlyph[],
  id: string,
  custom?: Map<number, string>,
): string {
  const codes = new Set<string>();
  const ambiguous = new Set<string>();
  for (const { font, text, originalCharCode } of glyphs) {
    if (font !== id || text.length !== 1) continue;
    if (originalCharCode === text.charCodeAt(0) && !custom?.has(originalCharCode)) codes.add(text);
    else ambiguous.add(text);
  }
  return [...codes].filter((c) => !ambiguous.has(c)).join("");
}

function readFont(page: PDFPageProxy, id: string, style: { fontFamily?: string } | undefined) {
  const font: FontInfo = { id, name: "", family: style?.fontFamily };
  if (!page.commonObjs.has(id)) return font;
  const loaded = page.commonObjs.get(id) as {
    name?: string;
    bold?: boolean;
    black?: boolean;
    italic?: boolean;
    isMonospace?: boolean;
    isSerifFont?: boolean;
    vertical?: boolean;
    widths?: Record<string, number> | number[];
  } | null;
  if (!loaded) return font;
  font.name = loaded.name ?? "";
  if (loaded.bold) font.bold = true;
  if (loaded.black) font.black = true;
  if (loaded.italic) font.italic = true;
  if (loaded.isMonospace) {
    font.mono = true;
    font.pitchGlyphs = equalWidthGlyphs(loaded.widths);
  }
  if (loaded.isSerifFont) font.serif = true;
  if (loaded.vertical) font.vertical = true;
  return font;
}

/**
 * W-59 (changed in WP-F): how many glyphs of a font flagged fixed-pitch share one advance width,
 * or 0 when they don't (a tenth of them differ). A fixed-pitch flag on a small side font of
 * ligatures and symbols, or on a one-glyph heading font, is set by its two or three equal
 * widths; a real monospaced font shows many.
 */
function equalWidthGlyphs(widths: Record<string, number> | number[] | undefined): number {
  const ws = Object.values(widths ?? {}).filter((w) => typeof w === "number" && w > 0);
  if (!ws.length) return 0;
  const counts = new Map<number, number>();
  for (const w of ws) counts.set(Math.round(w), (counts.get(Math.round(w)) ?? 0) + 1);
  const top = Math.max(...counts.values());
  return top >= 0.9 * ws.length ? top : 0;
}

/**
 * W-01 (round A): count the glyphs drawn visibly and invisibly. Render modes 3 (neither fill
 * nor stroke) and 7 (clip only) draw nothing: an OCR layer over a scan is set that way, while a
 * born-digital page over a large picture (a slide, a magazine page) draws its text.
 */
function readGlyphPaint(
  pdfjs: Pdfjs,
  ops: { fnArray: number[]; argsArray: unknown[] },
): { visible: number; invisible: number } {
  const OPS = pdfjs.OPS;
  let mode = 0;
  const stack: number[] = [];
  const out = { visible: 0, invisible: 0 };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = (ops.argsArray[i] ?? []) as unknown[];
    if (fn === OPS.save) stack.push(mode);
    else if (fn === OPS.restore) mode = stack.pop() ?? 0;
    else if (fn === OPS.setTextRenderingMode) mode = Number(args[0]) || 0;
    else if (fn === OPS.showText) {
      const glyphs = Array.isArray(args[0])
        ? (args[0] as unknown[]).filter((g) => g !== null && typeof g === "object").length
        : 0;
      if (mode === 3 || mode === 7) out.invisible += glyphs;
      else out.visible += glyphs;
    }
  }
  return out;
}

/**
 * W-142: the page's text items, right-to-left ones reordered by the glyphs they were drawn with.
 * W-1181: first, items with glyphs pdf.js misread are read again with those glyphs' names.
 */
function reorderGlyphItems(drawn: PageGlyphs, items: TextEntry[]): TextEntry[] {
  const words = items.filter((e): e is GlyphEntry => !isMarker(e));
  const done = new Set<number>();
  const used = new Set<number>();
  const places = new Map<number, ItemPlace>();
  const named = renameByGlyphs(words, drawn.glyphs, done, used, places);
  if (drawn.altLetters)
    drawn.equationWords = equationWords(named, places, drawn.glyphs, drawn.altLetters);
  const inked = (list: TextEntry[]) => placeInked(drawn, list, places, used);
  const unplaced = new Set([...used, ...(drawn.inked?.keys() ?? [])]);
  // W-1750: a letter read for a glyph the PDF has as a space, but not placed in the text.
  const lost = unplacedNames(drawn.glyphs, unplaced).map(writingOrder);
  if (lost.length) drawn.unread = [...(drawn.unread ?? []), ...lost];
  const rest = done.size ? words.filter((_, i) => !done.has(i)) : words;
  const reordered = reorderByGlyphs(
    rest,
    drawn.glyphs.map((g) => g.text),
  );
  if (named === words && reordered === rest) return inked(items);
  const fixed = [...named];
  let r = 0;
  for (let i = 0; i < fixed.length; i++) if (!done.has(i)) fixed[i] = reordered[r++] as GlyphEntry;
  let k = 0;
  return inked(items.map((e) => (isMarker(e) ? e : (fixed[k++] as GlyphEntry))));
}

/** W-2400: match one complete term to its original glyphs. A second occurrence with
 * different or missing evidence cancels the hint. Never rewrite the page's items. */
export function equationWords(
  items: readonly { str: string; fontName: string }[],
  places: Map<number, ItemPlace>,
  glyphs: NamedGlyph[],
  letters: Map<number, string>,
): Map<string, Map<string, string | null>> {
  const out = new Map<string, Map<string, string | null>>();
  for (const [index, item] of items.entries()) {
    if (!item.str.includes("\uFFFD")) continue;
    const source = item.str
      .normalize("NFKC")
      .trim()
      .replace(/[=,\s]+$/u, "");
    const names = out.get(item.fontName) ?? new Map<string, string | null>();
    if (!/^[a-zA-Z][a-zA-Z\uFFFD]*$/u.test(source)) {
      // An occurrence embedded in a longer item has no independently verified reading.
      for (const term of source.match(/[\p{L}\p{N}\uFFFD]+/gu) ?? [])
        if (term.includes("\uFFFD") && /^[a-zA-Z]/u.test(term)) names.set(term, null);
      if (names.size) out.set(item.fontName, names);
      continue;
    }
    const place = places.get(index);
    let before = "";
    let after = "";
    if (place)
      for (let i = place.first; i <= place.last; i++) {
        const g = glyphs[i];
        if (!g || g.font !== item.fontName) break;
        const c = (g.named ?? g.text).normalize("NFKC");
        before += c;
        after += c === "\uFFFD" ? (letters.get(i) ?? c).normalize("NFKC") : c;
      }
    const proposed = after.trim().replace(/[=,\s]+$/u, "");
    const valid =
      before.trim().replace(/[=,\s]+$/u, "") === source &&
      !proposed.includes("\uFFFD") &&
      proposed.length === source.length;
    const known = names.get(source);
    names.set(source, valid && (known === undefined || known === proposed) ? proposed : null);
    out.set(item.fontName, names);
  }
  return out;
}

/** The page's text items changed one for one, whatever marks stand between them. */
function overWords(
  items: TextEntry[],
  change: (words: GlyphEntry[]) => readonly GlyphEntry[],
): TextEntry[] {
  const fixed = change(items.filter((e): e is GlyphEntry => !isMarker(e)));
  let k = 0;
  return items.map((e) => (isMarker(e) ? e : (fixed[k++] as GlyphEntry)));
}

// W-1711: legacy Type 1 symbol encodings. An unrelated subset can
// reuse a slot. Require its face, fallback character and advance together.
export function legacyMathSlot(font: string, code: number, text: string, width: number) {
  if (/(?:^|\+)TeX_CM_Maths_Symbols$/.test(font) && text === "�") {
    if (code === 1 && width === 270) return "·";
    if (code === 20 && width === 770) return "≤";
  }
  if (/(?:^|\+)PI_chars_2$/.test(font)) {
    if (code === 97 && text === "a" && width === 500) return "α";
    if (code === 98 && text === "b" && width === 552) return "β";
  }
  return undefined;
}

/** W-1181: the page's glyphs, and the operator list's glyph objects pdf.js misread. */
export interface PageGlyphs {
  /** W-2400: possible readings of missing letters, indexed by glyph position. */
  altLetters?: Map<number, string>;
  equationWords?: Map<string, Map<string, string | null>>;
  glyphs: NamedGlyph[];
  /** Each misread glyph object of the operator list, with its name's text. */
  names: Map<object, string>;
  /** W-1740: the glyph objects of composite TrueType fonts, by their place in `glyphs`. */
  objects?: Map<number, object>;
  /** W-1743: the Arabic marks read from outlines. */
  marks?: Set<string>;
  /** W-1750: the text of each joined sign drawn that is read only in part. */
  unread?: string[];
  /** W-1793: the glyphs read as maths signs, by their fonts. */
  maths?: Map<string, MathRead[]>;
  /** W-2291: the fonts whose minus has a bar longer than its advance. */
  bars?: Map<string, MinusBar>;
  /** W-2306: where the letters stand that the file calls spaces, by their place in `glyphs`. */
  inked?: Map<number, GlyphSpot>;
  /** W-1910, W-1911: a font that may draw Hindi at the codes of Latin letters is on the page. */
  maybeLegacy?: boolean;
  /** W-2077: the accents drawn back over the letter before them. */
  accents?: BackAccent[];
  /** W-2203: the accents drawn before the letter under them. */
  fore?: BackAccent[];
  /** W-2200: the accented letters whose font gives them too small a width. */
  narrow?: NarrowLetter[];
  /** W-2076: the fonts with a hyphen read from its outline. */
  hyphens?: ReadonlySet<string>;
  /** W-2295: how the glyphs' shapes agree with their text. */
  shapes?: GlyphTally;
  /** W-2397: letters of the pages before that this page's glyphs explain. */
  late?: LateLetter[];
}

/** What a glyph is by itself, wherever it is drawn: pdf.js gives a font's glyph as one object. */
interface GlyphFacts {
  letter: boolean;
  /** The text of its name, where pdf.js misread it. */
  text?: string;
  /** Its code is kept with it. */
  coded: boolean;
  /** W-2200: where an accented letter drawn wider than its advance ends (em). */
  bodyEnd?: number;
  /** W-1793, W-1861: its text may stand for a sign, or is one letter or digit. */
  list?: "suspects" | "letters";
  /** W-2295: how often the page draws it. */
  uses: number;
  /** W-2306: drawn at least once where it is seen. */
  seen?: boolean;
}

/** W-1793: a glyph read as a maths sign: its place in `PageGlyphs.glyphs`, and its object. */
interface MathRead {
  index: number;
  glyph: object;
}

/**
 * W-1181: the page's glyphs in drawing order (those pdf.js gives a string), each with the font
 * it was drawn in and, where pdf.js misread it, the text of its glyph name (`glyphNameText`).
 * A glyph sent to U+FFFD is left as it is when its name's text is a character the font's other
 * glyphs on the page are read as (alone or as part of theirs, "ำ" holding "า"): the producer had
 * that character, so the glyph is a piece or a second form it chose to read as nothing (the
 * second half of a Thai sara am, a tone mark drawn again higher up).
 */
export function pageGlyphs(
  pdfjs: Pdfjs,
  page: PDFPageProxy,
  ops: { fnArray: number[]; argsArray: unknown[] },
  items: readonly TextEntry[] = [],
  words?: WordMemory,
  accented?: ReturnType<typeof accentReader>,
  shapes?: GlyphShapes,
  missing?: (font: string, char: string | undefined, spot: GlyphSpot) => void,
): PageGlyphs {
  const OPS = pdfjs.OPS;
  const glyphs: NamedGlyph[] = [];
  const drawnAs: object[] = [];
  const names = new Map<object, string>();
  // The characters each font's other glyphs are read as, and the named glyphs' objects.
  const read = new Map<string, Set<string>>();
  const objects = new Map<number, object>();
  const legacyFonts = new Map<string, string>();
  // W-2117: the fonts on the page with a published layout, by font id
  const layouts = new Map<string, readonly string[]>();
  const tables = new Map<string, Map<number, string> | undefined>();
  const mathFaces = new Map<string, string>();
  // W-1793: per font, the glyphs whose text may be wrong (no text, or a letter for a sign)
  const suspects = new Map<
    string,
    Array<{ index: number; glyph: object; code: number; text: string }>
  >();
  // W-1861, W-1862: per font, the glyphs whose text is one letter or digit, and the fonts that
  // draw words (a run of WORD_MIN_LETTERS letters in one text operation)
  const letters = new Map<
    string,
    Array<{ index: number; glyph: object; code: number; text: string }>
  >();
  const wordy = textWordFonts(items);
  let font = "";
  const coded = new Map<number, object>();
  const composite = new Map<string, boolean>();
  const stack: string[] = [];
  let moved = true;
  let maybeLegacy = false;
  const factsOf = new Map<string, Map<object, GlyphFacts>>();
  const pen = textPen(OPS);
  const accents = backAccents();
  const fore = foreAccents();
  const narrow = narrowLetters();
  const inked = new Map<number, GlyphSpot>();
  // W-2202: each font's glyphs seen on the page
  const looked = new Map<string, AccentGlyph[]>();
  const MOVES = new Set([
    OPS.beginText,
    OPS.moveText,
    OPS.setLeadingMoveText,
    OPS.setTextMatrix,
    OPS.nextLine,
    OPS.nextLineShowText,
    OPS.nextLineSetSpacingShowText,
  ]);
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i] as number;
    const args = (ops.argsArray[i] ?? []) as unknown[];
    if (MOVES.has(fn)) moved = true;
    pen.follow(fn, args);
    if (fn === OPS.save) stack.push(font);
    else if (fn === OPS.restore) font = stack.pop() ?? font;
    else if (fn === OPS.setFont) font = String(args[0]);
    else if (fn === OPS.showText && Array.isArray(args[0])) {
      if (!tables.has(font)) {
        tables.set(font, fontDifferences(page, font));
        const face = page.commonObjs.has(font)
          ? (page.commonObjs.get(font) as {
              type?: string;
              name?: string;
              composite?: boolean;
            } | null)
          : undefined;
        if (
          face?.type === "Type1" &&
          !face.composite &&
          face.name &&
          /(?:^|\+)(?:PI_chars_2|TeX_CM_Maths_Symbols)$/.test(face.name)
        )
          legacyFonts.set(font, face.name);
        if (face?.type === "Type1" && !face.composite && face.name && tables.get(font))
          mathFaces.set(font, face.name);
        const layout = face && !face.composite ? fontLayout(face.name ?? "") : undefined;
        if (layout) layouts.set(font, layout);
        if (hasLegacyName(face?.name ?? "")) maybeLegacy = true;
        factsOf.set(font, new Map());
      }
      const known = factsOf.get(font) as Map<object, GlyphFacts>;
      const table = tables.get(font);
      const legacy = legacyFonts.get(font);
      const layout = layouts.get(font);
      if (!composite.has(font)) composite.set(font, compositeTrueType(page, font) !== undefined);
      const twoByte = composite.get(font);
      let run = 0;
      for (const g of args[0] as unknown[]) {
        const near = pen.show(g);
        if (!g || typeof g !== "object") continue;
        const { unicode, originalCharCode } = g as { unicode?: string; originalCharCode?: number };
        if (!unicode || unicode === OBJECT_MARK) continue; // W-2036: as in the items
        accents.show(unicode, (g as { width?: number }).width ?? 0, pen.offset);
        fore.show(unicode, (g as { width?: number }).width ?? 0, pen.offset);
        let facts = known.get(g);
        if (!facts) {
          const { width } = g as { width?: number };
          const name =
            table && originalCharCode !== undefined ? table.get(originalCharCode) : undefined;
          const text = name
            ? (glyphNameText(name, originalCharCode as number, unicode) ??
              reassignedMath(mathFaces.get(font) ?? "", originalCharCode as number, name, unicode))
            : legacy &&
                originalCharCode !== undefined &&
                (unicode === "�" || unicode === "a" || unicode === "b")
              ? legacyMathSlot(legacy, originalCharCode, unicode, width as number)
              : layout && originalCharCode !== undefined
                ? layoutSign(layout, originalCharCode, unicode)
                : undefined;
          if (unicode !== "\uFFFD") {
            let set = read.get(font);
            if (!set) {
              set = new Set();
              read.set(font, set);
            }
            for (const c of `${unicode}${unicode.normalize("NFKD")}`) set.add(c);
          }
          const plain = text === undefined && originalCharCode !== undefined;
          facts = {
            uses: 0,
            letter: LETTER.test(unicode),
            text,
            coded:
              originalCharCode !== undefined &&
              (/^[A-Zhid:]$/.test(unicode) || unicode.charCodeAt(0) < 0x20),
            // W-1793: a glyph no name reads whose text says nothing or may stand for a sign
            list:
              plain && suspectText(unicode)
                ? "suspects"
                : plain && MASKABLE.test(unicode)
                  ? "letters"
                  : undefined,
          };
          // W-2200: only the page's accented letters have their outlines looked at
          if (width !== undefined && facts.letter && isAccented(unicode))
            facts.bodyEnd = bodyPastWidth(
              glyphPath(page, font, (g as { fontChar?: string }).fontChar),
              width,
              unicode,
            );
          known.set(g, facts);
          // W-2202: invisible text draws nothing to read
          if (accented && originalCharCode !== undefined && !pen.hidden()) {
            let list = looked.get(font);
            if (!list) {
              list = [];
              looked.set(font, list);
            }
            // pdf.js gives a glyph the font lacks its bare code, which may stand for another's
            // outline; those it loaded are in the private use areas
            const { fontChar = "" } = g as { fontChar?: string };
            const id = font;
            const loaded = isLoaded(fontChar);
            list.push({
              code: originalCharCode,
              text: text ?? unicode,
              path: () => (loaded ? glyphPath(page, id, fontChar) : undefined),
            });
          }
          if (width !== undefined && width <= NO_WIDTH) maybeLegacy = true;
        }
        facts.uses++;
        facts.seen ||= !pen.hidden();
        narrow.show(font, unicode, pen.hidden() ? undefined : facts.bodyEnd, pen.step);
        const { text } = facts;
        run = facts.letter ? run + 1 : 0;
        if (run >= WORD_MIN_LETTERS) wordy.add(font);
        const at: Pick<NamedGlyph, "moved" | "near" | "originalCharCode" | "code" | "apart"> = moved
          ? { moved }
          : {};
        if (at.moved && glyphs.length && near(glyphs.at(-1)?.text ?? "")) at.near = true;
        if (twoByte && originalCharCode !== undefined) {
          at.code = originalCharCode;
          coded.set(glyphs.length, g);
        }
        if (facts.coded) at.originalCharCode = originalCharCode;
        moved = false;
        if (facts.list) {
          const lists = facts.list === "suspects" ? suspects : letters;
          let list = lists.get(font);
          if (!list) {
            list = [];
            lists.set(font, list);
          }
          list.push({
            index: glyphs.length,
            glyph: g,
            code: originalCharCode as number,
            text: unicode,
          });
        }
        // W-2306: glyphs the file calls spaces that draw something
        const space = !pen.hidden() && inkedSpace(unicode, (g as { fontChar?: string }).fontChar);
        if (space) inked.set(glyphs.length, pen.at());
        if (space || inked.has(glyphs.length - 1)) {
          const from = pen.offset();
          if (from && Math.abs(from[1]) <= PIECE_GAP && from[0] > WORD_GAP) at.apart = true;
        }
        drawnAs.push(g);
        if (text === undefined) glyphs.push({ text: unicode, font, ...at });
        else {
          glyphs.push({ text: unicode, font, named: text, ...at });
          names.set(g, text);
          objects.set(glyphs.length - 1, g);
        }
      }
    }
  }
  for (const [i, g] of objects) {
    const glyph = glyphs[i] as NamedGlyph;
    if (glyph.text !== "\uFFFD" || !read.get(glyph.font)?.has(glyph.named as string)) continue;
    const { named: _, ...rest } = glyph;
    glyphs[i] = rest;
    names.delete(g);
  }
  const renamed = accented && nameAccentedLetters(page, accented, looked, glyphs, drawnAs, names);
  const hyphens = nameWordGlyphs(page, wordy, glyphs, drawnAs, names, words);
  const maths = readMathGlyphs(page, suspects, glyphs, names);
  readLetterGlyphs(page, suspects, letters, wordy, glyphs, names);
  accents.end();
  const programOf = (font: string): Uint8Array => {
    const { data } = (page.commonObjs.has(font) && page.commonObjs.get(font)) || {};
    return data instanceof Uint8Array ? data : new Uint8Array();
  };
  const seen = shapes?.check(shapeEvidence(factsOf, names), {
    outline: (font, drawn) => glyphPath(page, font, drawn),
    fontName: (font) =>
      (page.commonObjs.has(font) && (page.commonObjs.get(font) as { name?: string })?.name) || "",
    greek: (font, drawn) => greekCapitals(glyphNames(programOf(font), drawn)),
    signs: (font, drawn) => lostSigns(glyphNames(programOf(font), drawn)),
    coded: (font, drawn, text) => codedSigns(glyphNames(programOf(font), drawn), text),
    glyphName: (font, code) => encodedName(page, font, code),
  });
  // W-2290, W-2291, W-2296: a shape settled what some glyphs are
  if (seen?.settled.size)
    glyphs.forEach((g, i) => {
      const text = seen.settled.get(drawnAs[i] as object);
      if (text === undefined) return;
      const spot = inked.get(i);
      glyphs[i] = { ...g, named: text, ...(spot ? { inked: true } : {}) };
      names.set(drawnAs[i] as object, text);
    });
  keepWholeRuns(
    glyphs,
    inked,
    (i) => seen?.unread.has(drawnAs[i] as object) === true,
    (i, spot) =>
      missing?.(
        (glyphs[i] as NamedGlyph).font,
        (drawnAs[i] as { fontChar?: string }).fontChar,
        spot,
      ),
  );
  if (inked.size) dropDrawnTwice(pdfjs, ops, glyphs, inked);
  closeUnread(glyphs, inked);
  const bars = seen?.settled.size ? minusBars(page, factsOf, seen.settled) : undefined;
  const altLetters = seen?.alt && new Map<number, string>();
  if (altLetters && seen?.alt)
    for (const [index, obj] of drawnAs.entries()) {
      const letter = seen.alt.get(obj);
      if (letter) altLetters.set(index, letter);
    }
  return {
    glyphs,
    ...(seen ? { shapes: seen.tally } : {}),
    ...(altLetters ? { altLetters } : {}),
    ...(seen?.late.length ? { late: seen.late } : {}),
    ...(bars?.size ? { bars } : {}),
    ...(inked.size ? { inked } : {}),
    names,
    objects: coded,
    ...(maths.size ? { maths } : {}),
    maybeLegacy,
    accents: accents.found,
    fore: fore.found,
    narrow: renamed?.size ? narrowNamed(page, OPS, ops, renamed, factsOf, names) : narrow.found,
    hyphens,
  };
}

/** W-2306: glyphs called spaces that stand this near each other (em), with nothing else drawn
 * between them, are one word, phrase or formula. */
const ONE_PHRASE = 2;

/** W-2306: these are read whole or not at all: with a glyph of it unread, "600" would become "6"
 * and a fraction the one digit of it that is known. */
function keepWholeRuns(
  glyphs: NamedGlyph[],
  inked: Map<number, GlyphSpot>,
  unread: (i: number) => boolean,
  missing: (i: number, spot: GlyphSpot) => void,
) {
  let run: number[] = [];
  const close = () => {
    const whole = !run.some(unread);
    for (const i of run) {
      const { named, inked: read, ...rest } = glyphs[i] as NamedGlyph;
      if (whole && read) continue;
      if (!whole) missing(i, inked.get(i) as GlyphSpot);
      if (read) glyphs[i] = rest;
      inked.delete(i);
    }
    run = [];
  };
  const end = ({ transform: [a, b, , , e, f], width }: GlyphSpot) => {
    const long = Math.hypot(a, b) || 1;
    return [e + (a / long) * width, f + (b / long) * width] as const;
  };
  const follows = (last: number, i: number) => {
    for (let k = last + 1; k < i; k++) if (glyphs[k]?.text.trim()) return false;
    const [from, to] = [inked.get(last) as GlyphSpot, inked.get(i) as GlyphSpot];
    const [x, y] = end(from);
    const em = Math.max(...[from, to].map((s) => Math.hypot(s.transform[2], s.transform[3])));
    return Math.hypot(to.transform[4] - x, to.transform[5] - y) <= ONE_PHRASE * em;
  };
  for (const i of [...inked.keys()]) {
    const last = run.at(-1);
    if (last !== undefined && !(inked.has(last) && follows(last, i))) close();
    run.push(i);
  }
  close();
}

/** W-2306: a gap parts words only beside a glyph that was read: elsewhere the text stays as it is
 * without this rule. */
export function closeUnread(glyphs: NamedGlyph[], inked: { has(i: number): boolean }) {
  glyphs.forEach((g, i) => {
    if (!g.apart || inked.has(i) || inked.has(i - 1)) return;
    const { apart: _, ...rest } = g;
    glyphs[i] = rest;
  });
}

/** W-2306: a letter that the page also draws as itself in the same place is not read again. */
const SAME_PLACE = 0.25;
function dropDrawnTwice(
  pdfjs: Pdfjs,
  ops: { fnArray: number[]; argsArray: unknown[] },
  glyphs: NamedGlyph[],
  inked: Map<number, GlyphSpot>,
) {
  const texts = new Set([...inked.keys()].map((i) => glyphs[i]?.named));
  const spots = new Map<string, Matrix[]>();
  const pen = textPen(pdfjs.OPS);
  ops.fnArray.forEach((fn, i) => {
    const args = (ops.argsArray[i] ?? []) as unknown[];
    pen.follow(fn, args);
    if (fn !== pdfjs.OPS.showText || !Array.isArray(args[0])) return;
    for (const g of args[0]) {
      pen.show(g);
      const text = (g as DrawnGlyph | null)?.unicode;
      if (!text || !texts.has(text)) continue;
      const list = spots.get(text) ?? [];
      spots.set(text, list);
      list.push(pen.at().transform);
    }
  });
  for (const [i, { transform }] of [...inked]) {
    const { named, ...rest } = glyphs[i] as NamedGlyph;
    const [, , c, d, e, f] = transform;
    const near = SAME_PLACE * Math.hypot(c, d);
    if (!spots.get(named as string)?.some((m) => Math.hypot(m[4] - e, m[5] - f) <= near)) continue;
    glyphs[i] = rest;
    inked.delete(i);
  }
}

/**
 * W-2306: puts the letters the file calls spaces in the text. Those read into an item's ends give
 * it their width; a run that is in no item (pdf.js makes none of white space alone) becomes one,
 * after the last item drawn before it in the same marked content.
 */
function placeInked(
  drawn: PageGlyphs,
  items: TextEntry[],
  places: ReadonlyMap<number, ItemPlace>,
  used: Set<number>,
): TextEntry[] {
  const { inked, glyphs } = drawn;
  if (!inked) return items;
  const end = ({ transform: [a, b, , , e, f], width }: GlyphSpot): [number, number] => {
    const long = Math.hypot(a, b) || 1;
    return [e + (a / long) * width, f + (b / long) * width];
  };
  const out: TextEntry[] = [];
  /** Per item kept: the last glyph drawn for it, and the marks before it. */
  const order: Array<{ glyph?: number; marks: number }> = [];
  let marks = 0;
  let k = 0;
  for (const item of items) {
    if (isMarker(item)) {
      marks++;
      out.push(item);
      order.push({ marks });
      continue;
    }
    const place = places.get(k++);
    let entry = item;
    const lead = place && used.has(place.lead) ? inked.get(place.lead) : undefined;
    const tail = place && used.has(place.tail) ? inked.get(place.tail) : undefined;
    if (place && lead && place.lead < place.first) {
      const { transform, width } = entry;
      const back = Math.hypot(transform[4] - lead.transform[4], transform[5] - lead.transform[5]);
      const moved = [...transform.slice(0, 4), lead.transform[4], lead.transform[5]];
      entry = { ...entry, transform: moved, width: width + back };
    }
    if (place && tail && place.tail > place.last && !place.closed) {
      const [x, y] = end(tail);
      const width = Math.hypot(x - entry.transform[4], y - entry.transform[5]);
      entry = { ...entry, width: Math.max(entry.width, width) };
    }
    out.push(entry);
    order.push({ marks, ...(place ? { glyph: place.last } : {}) });
  }
  const runs: Array<{ from: number; to: number; text: string }> = [];
  for (const i of inked.keys()) {
    if (used.has(i)) continue;
    used.add(i);
    const text = glyphs[i]?.named as string;
    const run = runs.at(-1);
    const next = glyphs[i];
    const joined =
      run?.to === i - 1 &&
      glyphs[run.to]?.font === next?.font &&
      !next?.apart &&
      (!next?.moved || next.near) &&
      inked.get(run.to)?.marks === inked.get(i)?.marks;
    if (run && joined) Object.assign(run, { to: i, text: run.text + text });
    else runs.push({ from: i, to: i, text });
  }
  for (const { from, to, text } of runs.reverse()) {
    const first = inked.get(from) as GlyphSpot;
    const [x, y] = end(inked.get(to) as GlyphSpot);
    const { transform } = first;
    let at = 0;
    order.forEach((o, i) => {
      const before = o.marks < first.marks || (o.marks === first.marks && (o.glyph ?? -1) < from);
      if (before && (o.glyph !== undefined || isMarker(out[i] as TextEntry))) at = i + 1;
    });
    out.splice(at, 0, {
      str: text,
      dir: "ltr",
      transform,
      width: Math.hypot(x - transform[4], y - transform[5]),
      height: Math.hypot(transform[2], transform[3]),
      fontName: glyphs[from]?.font as string,
      hasEOL: false,
    });
    order.splice(at, 0, { marks: first.marks, glyph: to });
  }
  return out;
}

/** W-2291: the minuses read by their shape whose bar is longer than their advance, by font. */
function minusBars(
  page: PDFPageProxy,
  factsOf: ReadonlyMap<string, ReadonlyMap<object, GlyphFacts>>,
  settled: ReadonlyMap<object, string>,
): Map<string, MinusBar> {
  const bars = new Map<string, MinusBar>();
  for (const [font, known] of factsOf)
    for (const g of known.keys()) {
      if (settled.get(g) !== "−") continue;
      const { width = 0, fontChar } = g as { width?: number; fontChar?: string };
      const end = Math.max(...(contours(glyphPath(page, font, fontChar)) ?? []).map((c) => c.x1));
      if (end > width / 1000) bars.set(font, { width: width / 1000, end });
    }
  return bars;
}

/** W-2295: a page's distinct glyphs, each with what the readers so far made of it. */
function* shapeEvidence(
  fonts: Map<string, Map<object, GlyphFacts>>,
  names: Map<object, string>,
): Generator<GlyphEvidence> {
  for (const [font, glyphs] of fonts)
    for (const [glyph, { uses, seen }] of glyphs) {
      const {
        unicode: given = "",
        fontChar: drawn,
        originalCharCode: code,
        width,
      } = glyph as DrawnGlyph;
      if (!drawn) continue;
      const text = names.get(glyph) ?? given;
      yield {
        glyph,
        font,
        drawn,
        given,
        text,
        uses,
        ...(seen ? {} : { unseen: true }),
        ...(code === undefined ? {} : { code }),
        ...(width === undefined ? {} : { width }),
      };
    }
}

/** The outline pdf.js loaded for a font's glyph, or undefined. */
function glyphPath(
  page: PDFPageProxy,
  font: string,
  fontChar: string | undefined,
): ArrayLike<number> | undefined {
  const key = `${font}_path_${fontChar ?? ""}`;
  if (!fontChar || !page.commonObjs.has(key)) return undefined;
  return (page.commonObjs.get(key) as { path?: ArrayLike<number> } | null)?.path;
}

/** A text matrix moved along its line, as each glyph drawn moves it. */
const movedAlong = (m: Matrix, by: number): Matrix => [
  m[0],
  m[1],
  m[2],
  m[3],
  m[0] * by + m[4],
  m[1] * by + m[5],
];

/** W-2306: where a glyph stands on the page: a text item's transform and width, and how many
 * marks of marked content come before it. */
export interface GlyphSpot {
  transform: Matrix;
  width: number;
  marks: number;
}

/** W-2306: a gap wider than this next to a letter called a space parts two words (em). */
const WORD_GAP = 0.18;

/** W-1740: how far (em) a letter may stand after a word space, justified lines included. */
const SPACE_GAP = 1;

/**
 * W-1740: follows where the page's glyphs are drawn. `show` takes the next piece of a shown text
 * (a glyph or a gap) and says whether that glyph goes on, along the same baseline, where the
 * last one ended, or a word space after a white one.
 */
function textPen(OPS: Pdfjs["OPS"]) {
  type State = {
    ctm: Matrix;
    size: number;
    tc: number;
    tw: number;
    th: number;
    advanceScale: number;
    mode: number;
    rise: number;
  };
  const start: Matrix = [1, 0, 0, 1, 0, 0];
  let st: State = { ctm: start, size: 0, tc: 0, tw: 0, th: 1, advanceScale: 1, mode: 0, rise: 0 };
  const stack: State[] = [];
  let marks = 0;
  let tm = start;
  let line = start;
  let leading = 0;
  let end: { ctm: Matrix; tm: Matrix } | undefined;
  const move = (x: number, y: number) => {
    tm = line = multiply(line, [1, 0, 0, 1, x, y]);
  };
  const advance = (x: number) => {
    tm = movedAlong(tm, x * st.th);
  };
  let step: { from: typeof end; to: { ctm: Matrix; tm: Matrix } } | undefined;
  // the origins of the last two glyphs
  let origin: typeof end;
  let before: typeof end;
  // where a glyph starts from the end of the one before it, along and across the line (em)
  const offset = (from: typeof end, to: { ctm: Matrix; tm: Matrix }) => {
    const [a, b, c, d, e, f] = multiply(to.ctm, to.tm);
    const em = Math.hypot(a, b) * Math.abs(st.size);
    const det = a * d - b * c;
    if (!from || !em || !det) return undefined;
    const last = multiply(from.ctm, from.tm);
    const [x, y] = [e - last[4], f - last[5]];
    const along = (x * a + y * b) / Math.hypot(a, b) / em;
    const across = (y * a - x * b) / Math.hypot(a, b) / em;
    return [along, across] as const;
  };
  const near = (from: typeof end, to: { ctm: Matrix; tm: Matrix }, before: string) => {
    const at = offset(from, to);
    if (!at) return false;
    const [along, across] = at;
    const gap = /^\s*$/u.test(before) ? SPACE_GAP : PIECE_GAP;
    return Math.abs(across) <= PIECE_GAP && along >= -PIECE_GAP && along <= gap;
  };
  return {
    follow(fn: number, args: unknown[]) {
      const n = (i: number) => Number(args[i]) || 0;
      if (fn === OPS.save) stack.push({ ...st });
      else if (fn === OPS.restore) st = stack.pop() ?? st;
      else if (fn === OPS.transform)
        st.ctm = multiply(st.ctm, Array.from(args as number[]) as Matrix);
      else if (fn === OPS.paintFormXObjectBegin || fn === OPS.beginGroup) {
        stack.push({ ...st });
        const m =
          fn === OPS.beginGroup ? (args[0] as { matrix?: unknown } | null)?.matrix : args[0];
        if (m) st.ctm = multiply(st.ctm, Array.from(m as ArrayLike<number>) as Matrix);
      } else if (fn === OPS.paintFormXObjectEnd || fn === OPS.endGroup) st = stack.pop() ?? st;
      else if (fn === OPS.beginText) tm = line = start;
      else if (fn === OPS.setTextMatrix) {
        const m = (args[0] && typeof args[0] === "object" ? args[0] : args) as ArrayLike<number>;
        tm = line = Array.from(m).slice(0, 6) as Matrix;
      } else if (fn === OPS.moveText) move(n(0), n(1));
      else if (fn === OPS.setLeadingMoveText) {
        leading = -n(1);
        move(n(0), n(1));
      } else if (fn === OPS.setLeading) leading = n(0);
      else if (fn === OPS.nextLine) move(0, -leading);
      else if (fn === OPS.setFont) st.size = n(1);
      else if (fn === OPS.setCharSpacing) st.tc = n(0);
      else if (fn === OPS.setWordSpacing) st.tw = n(0);
      else if (fn === OPS.setHScale) {
        st.advanceScale = Number(args[0]) / 100;
        st.th = (n(0) || 100) / 100;
      } else if (fn === OPS.setTextRenderingMode) st.mode = n(0);
      else if (fn === OPS.setTextRise) st.rise = n(0);
      else if (
        fn === OPS.beginMarkedContent ||
        fn === OPS.beginMarkedContentProps ||
        fn === OPS.endMarkedContent
      )
        marks++;
    },
    show(piece: unknown): (before: string) => boolean {
      if (typeof piece === "number") advance((-piece / 1000) * st.size);
      if (!piece || typeof piece !== "object") return () => false;
      const from = end;
      const at = { ctm: st.ctm, tm };
      advance(glyphAdvance(piece as { width?: number; isSpace?: boolean }, st.size, st.tc, st.tw));
      end = { ctm: st.ctm, tm };
      step = { from, to: at };
      before = origin;
      origin = at;
      return (before) => near(from, at, before);
    },
    // W-2610: use the same rise, spacing and glyph advances for a positioned draw.
    metrics: () => ({
      size: st.size,
      tc: st.tc,
      tw: st.tw,
      th: st.th,
      rise: st.rise,
      advanceScale: st.advanceScale,
    }),
    /** W-2077: how the last glyph shown stands from the end of the one before it. */
    offset: () => (step ? offset(step.from, step.to) : undefined),
    /** W-2306: where the last glyph shown stands, as a text item says it. */
    at: (): GlyphSpot => {
      const from = origin ?? { ctm: st.ctm, tm };
      const to = end ?? from;
      const em: Matrix = [st.size * st.th, 0, 0, st.size, 0, st.rise];
      const at = multiply(multiply(from.ctm, from.tm), em);
      const [, , , , x, y] = multiply(multiply(to.ctm, to.tm), em);
      return { transform: at, width: Math.hypot(x - at[4], y - at[5]), marks };
    },
    /** Whether text is drawn unseen, as the text under a scan is. */
    hidden: () => st.mode === 3 || st.mode === 7,
    /** W-2200: where the last glyph's origin lies from that of the one before it. */
    step: () => {
      const at = origin && offset(before, origin);
      return at && ([at[0] / (st.th || 1), at[1]] as const);
    },
  };
}

function glyphAdvance(
  glyph: { width?: number; isSpace?: boolean },
  size: number,
  tc: number,
  tw: number,
): number {
  return ((glyph.width ?? 0) / 1000) * size + tc + (glyph.isSpace ? tw : 0);
}

/** W-1740: the name of a composite (two-byte) TrueType font, or undefined for any other. */
function compositeTrueType(page: PDFPageProxy, id: string): string | undefined {
  if (!page.commonObjs.has(id)) return undefined;
  const font = page.commonObjs.get(id) as {
    name?: string;
    type?: string;
    composite?: boolean;
  } | null;
  return font?.composite && font.type === "CIDFontType2" ? (font.name ?? "") : undefined;
}

/**
 * W-1740: names the glyphs of the page's composite TrueType fonts by what the fonts' own tables
 * read them as, where pdf.js's text differs. Only a page with letters of a shaped script (Indic,
 * Thai, Arabic, Hebrew) or unreadable characters in such a font has its fonts read. True when a
 * glyph was named.
 */
export function readShapedGlyphs(
  page: PDFPageProxy,
  drawn: PageGlyphs,
  shaped: () => ShapedFont[],
): boolean {
  const wanted = new Set<string>();
  const drawnAs = new Map<string, Map<number, string>>();
  for (const g of drawn.glyphs) {
    if (g.code === undefined) continue;
    const codes = drawnAs.get(g.font) ?? new Map<number, string>();
    if (codes.get(g.code) === g.text) continue;
    drawnAs.set(g.font, codes.set(g.code, g.text));
    if (SHAPED_SCRIPT.test(g.text) || SYMPTOM.test(g.text)) wanted.add(g.font);
  }
  if (!wanted.size) return false;
  const fonts = shaped();
  if (!fonts.length) return false;
  const programs = new Map<string, ShapedFont[]>();
  const programsOf = (id: string): ShapedFont[] => {
    let found = programs.get(id);
    if (!found) {
      const name = compositeTrueType(page, id)?.replace(/\s/g, "");
      const named = fonts.filter((f) => name && f.names.includes(name));
      // Subsets of one font under one name: the one whose map gives the text pdf.js gave. More
      // than one can: their tables are read together, and a glyph they differ on stays unread.
      const codes = [...(drawnAs.get(id) ?? [])];
      const same = named.filter((f) =>
        codes.every(([code, text]) => (f.mapped(code) ?? text) === text),
      );
      found = [...new Map((same.length ? same : named).map((f) => [f.program, f])).values()];
      programs.set(id, found);
    }
    return found;
  };
  const readingsOf = (id: string) => {
    if (!wanted.has(id)) return undefined;
    const tables = programsOf(id)
      .map((f) => f.readings())
      .filter((r) => r !== undefined);
    if (!tables.length) return undefined;
    return (code: number) => [...new Set(tables.flatMap((read) => read(code) ?? []))];
  };
  // W-1793: a font read as a maths font stays one, unless its own tables read a letter of a shaped
  // script in it: then it is a text font that draws no readable letter on this page.
  for (const [id, reads] of drawn.maths ?? []) {
    if (!wanted.has(id)) continue;
    const readings = readingsOf(id);
    const codes = [...(drawnAs.get(id)?.keys() ?? [])];
    if (!codes.some((code) => readings?.(code).some((text) => SHAPED_SCRIPT.test(text)))) {
      wanted.delete(id);
      continue;
    }
    for (const { index, glyph } of reads) {
      const { named: _, ...given } = drawn.glyphs[index] as NamedGlyph;
      drawn.glyphs[index] = given;
      drawn.names.delete(glyph);
    }
  }
  if (!wanted.size) return false;
  const named = nameByTables(drawn.glyphs, readingsOf);
  // W-1743: a glyph without a text, in a font without tables, by its outline.
  const outlineOf = (id: string, code: number): string | undefined => {
    const [font, other] = programsOf(id);
    if (!font || other || /[^\0\ufffd]/u.test(font.mapped(code) ?? "") || font.readings())
      return undefined;
    return font.outlined(code);
  };
  const marks = new Set<string>();
  const outlined = named.map((g, i) => {
    if (g !== drawn.glyphs[i] || g.code === undefined || !wanted.has(g.font)) return g;
    const text = outlineOf(g.font, g.code);
    if (text === undefined) return g;
    if (!ARABIC_MARKS.test(text)) return { ...g, named: text };
    marks.add(text);
    return { ...g, named: text, mark: true };
  });
  // W-1750: one subset can read in full what another of the same name reads in part.
  const inPart = (id: string, code: number) => {
    const programs = programsOf(id);
    if (!programs.some((f) => f.unread(code))) return false;
    const full = programs.some((f) => !f.unread(code) && f.readings()?.(code)?.length);
    return !full || readingsOf(id)?.(code).length !== 1;
  };
  drawn.unread = outlined.flatMap(({ code, font, named, text }) =>
    code !== undefined && wanted.has(font) && inPart(font, code)
      ? [writingOrder(named ?? text)]
      : [],
  );
  if (outlined.every((g, i) => g === drawn.glyphs[i])) return false;
  for (const [object, text] of agreedNames(drawn.glyphs, outlined, drawn.objects))
    drawn.names.set(object, writingOrder(text));
  drawn.glyphs = outlined;
  if (marks.size) drawn.marks = marks;
  return true;
}

/** W-1910, W-1911: whether a font of the page was read, and the ids of those that can't be. */
interface LegacyFonts {
  read: boolean;
  unread: string[];
}
const NO_LEGACY: LegacyFonts = { read: false, unread: [] };

/**
 * W-1910: names the glyphs of the page's Hindi typewriter fonts by what their layout reads as.
 */
export function readLegacyFonts(
  pdfjs: Pdfjs,
  page: PDFPageProxy,
  ops: { fnArray: number[]; argsArray: unknown[] },
  drawn: PageGlyphs,
): LegacyFonts {
  // Such a font has the name of a known one, or signs that take no width.
  if (!drawn.maybeLegacy) return NO_LEGACY;
  const fonts = new Map<string, { widths: Map<string, number>; counts: Map<string, number> }>();
  const objects: object[] = [];
  // The same walk as `pageGlyphs`, so the n-th glyph here is the n-th there.
  eachGlyph(pdfjs, ops, (g, id) => {
    objects.push(g);
    let font = fonts.get(id);
    if (!font) {
      font = { widths: new Map(), counts: new Map() };
      fonts.set(id, font);
    }
    font.counts.set(g.unicode, (font.counts.get(g.unicode) ?? 0) + 1);
    if (typeof g.width === "number") font.widths.set(g.unicode, g.width);
  });
  const readings = new Map<string, Record<string, string>>();
  const unread: string[] = [];
  for (const [id, { widths, counts }] of fonts) {
    const loaded = page.commonObjs.has(id)
      ? (page.commonObjs.get(id) as { name?: string } | null)
      : undefined;
    const reading = legacyReading(loaded?.name ?? "", widths);
    if (reading) readings.set(id, reading);
    else if (drawsSigns(counts, widths)) unread.push(id);
  }
  if (!readings.size || objects.length !== drawn.glyphs.length) return { read: false, unread };
  const read = drawn.glyphs.map((g) => {
    const reading = readings.get(g.font);
    return reading && Object.hasOwn(reading, g.text) ? reading[g.text] : undefined;
  });
  // W-1912: the word before a colon's key, and the glyph after it, tell a visarga.
  const wordBefore = (i: number) => {
    let k = i;
    while (k > 0 && i - k < 12 && !drawn.glyphs[k]?.moved && read[k - 1] !== undefined) k--;
    return writingOrder(DRAWN + read.slice(k, i).join(DRAWN));
  };
  drawn.glyphs.forEach((g, i) => {
    let text = read[i];
    if (text === undefined) return;
    // A dot drawn before its letter goes after it.
    if (text === NUKTA_FIRST) text = "";
    else if (i && read[i - 1] === NUKTA_FIRST) text += "\u093c";
    const next = drawn.glyphs[i + 1];
    const after = next && !next.moved ? (read[i + 1] ?? "") : "";
    if (text === ":" && isVisarga(wordBefore(i), after)) text = "\u0903";
    // W-2052: a key of both is a visarga right after a letter, and a colon elsewhere.
    if (text === VISARGA_OR_COLON)
      text = !g.moved && /[\p{L}\p{M}\ufdd0]$/u.test(read[i - 1] ?? "") ? "\u0903" : ":";
    // A digit, a point: nothing to put in order.
    const named = /[\p{L}\p{M}\ufdd0]/u.test(text) ? DRAWN + text : text;
    if (named === g.text) return;
    drawn.glyphs[i] = { ...g, named };
    drawn.names.set(objects[i] as object, writingOrder(DRAWN + text));
  });
  return { read: true, unread };
}

/** The glyph objects of the page's shown text that have a character, each with its font's id. */
function eachGlyph(
  pdfjs: Pdfjs,
  ops: { fnArray: number[]; argsArray: unknown[] },
  see: (
    glyph: { unicode: string; width?: number; originalCharCode?: number },
    font: string,
  ) => void,
): void {
  const OPS = pdfjs.OPS;
  const stack: string[] = [];
  let font = "";
  ops.fnArray.forEach((fn, i) => {
    const args = (ops.argsArray[i] ?? []) as unknown[];
    if (fn === OPS.save) stack.push(font);
    else if (fn === OPS.restore) font = stack.pop() ?? font;
    else if (fn === OPS.setFont) font = String(args[0]);
    else if (fn === OPS.showText && Array.isArray(args[0]))
      for (const g of args[0] as unknown[]) {
        const glyph = g as { unicode?: string } | null;
        if (glyph && typeof glyph === "object" && glyph.unicode)
          see(glyph as { unicode: string }, font);
      }
  });
}

/** W-1740: how far apart (in em) two pieces of a word may stand and still touch. */
const PIECE_GAP = 0.1;

/** W-1912: a half letter, a sign written after the letter it is drawn before, with an accent. */
const ENDS_OPEN = /[्ि][॒॑\ufdd0]*$/u;
const STARTS_ACCENT = new RegExp(`^${DRAWN}[॒॑]`, "u");

const ARABIC_MARKS = /^[\u064b-\u0655]+$/u;

/**
 * W-1743: an Arabic mark read from its outline had no character, so pdf.js gives it as an item
 * of its own, not with the letter drawn before it as it does other marks. It goes to that letter,
 * in front of it, where pdf.js puts the marks of a right-to-left item.
 */
function joinReadMarks(entries: TextEntry[], marks: Set<string> | undefined): TextEntry[] {
  if (!marks) return entries;
  const out: TextEntry[] = [];
  for (const e of entries) {
    const before = out.at(-1);
    if (
      !isMarker(e) &&
      before &&
      !isMarker(before) &&
      e.width === 0 &&
      marks.has(e.str) &&
      before.fontName === e.fontName &&
      before.dir === "rtl" &&
      /^\p{M}*\p{Lo}/u.test(before.str)
    ) {
      const [size = 0, , , , x = 0, y = 0] = before.transform as number[];
      const [, , , , x2 = 0, y2 = 0] = e.transform as number[];
      if (x2 >= x && x2 <= x + before.width && Math.abs(y2 - y) < Math.abs(size) / 2) {
        out[out.length - 1] = {
          ...before,
          str: e.str + before.str,
          hasEOL: before.hasEOL || e.hasEOL,
        };
        continue;
      }
    }
    out.push(e);
  }
  return out;
}

/** W-1745: letters printed apart from the one they touch keep a non-joiner (`unjoinedItems`). */
function keepUnjoined(entries: TextEntry[], given: TextEntry[], drawn: PageGlyphs): TextEntry[] {
  if (!given.some((e) => !isMarker(e) && e.dir === "rtl")) return entries;
  // Read from the items as pdf.js gave them, which follow the glyphs; one changed since is left.
  const words = given.filter((e): e is GlyphEntry => !isMarker(e));
  const found = unjoinedItems(
    words.map((e) => {
      const [size = 0, , , , x = 0, y = 0] = e.transform as number[];
      return {
        str: e.str,
        dir: e.dir,
        x,
        y,
        width: e.width,
        size: Math.abs(size),
        font: e.fontName,
      };
    }),
    drawn.glyphs.map((g) => g.text),
  );
  if (!found.length) return entries;
  const apart = new Set<TextEntry>(found.map((i) => words[i] as GlyphEntry));
  return entries.map((e) =>
    !isMarker(e) && apart.has(e) ? { ...e, str: closeUnjoined(e.str) } : e,
  );
}

/** W-1740: items read from their fonts' tables, put in writing order, a syllable's pieces joined. */
function shapedItems(entries: TextEntry[]): TextEntry[] {
  if (!entries.some((e) => !isMarker(e) && inDrawingOrder(e.str))) return entries;
  const out: TextEntry[] = [];
  let last: { at: number; drawn: string } | undefined;
  for (const e of entries) {
    if (isMarker(e)) {
      out.push(e);
      continue;
    }
    if (!inDrawingOrder(e.str)) {
      if (e.str !== "" || e.hasEOL) last = undefined;
      out.push(e);
      continue;
    }
    const before = last ? (out[last.at] as GlyphEntry) : undefined;
    // W-1912: a letter's half and its stem, a sign and its letter, a letter and its accent can
    // come from two fonts.
    const accent = STARTS_ACCENT.test(e.str);
    const halves = accent || (last && ENDS_OPEN.test(last.drawn) && e.str.startsWith(DRAWN));
    if (last && before && (before.fontName === e.fontName || halves)) {
      const [size = 0, , , , x = 0, y = 0] = before.transform as number[];
      const [, , , , x2 = 0, y2 = 0] = e.transform as number[];
      const joined = last.drawn + e.str;
      const text = writingOrder(joined);
      if (
        !before.hasEOL &&
        y === y2 &&
        x2 >= x &&
        x2 - x - before.width <= PIECE_GAP * Math.abs(size) &&
        (accent || text !== `${writingOrder(last.drawn)}${writingOrder(e.str)}`)
      ) {
        const width = Math.max(before.width, x2 + e.width - x);
        out[last.at] = { ...before, str: text, width, hasEOL: e.hasEOL };
        last = { at: last.at, drawn: joined };
        continue;
      }
    }
    last = { at: out.length, drawn: e.str };
    out.push({ ...e, str: writingOrder(e.str) });
  }
  return out;
}

/** W-1862: one letter, in any script. */
const LETTER = /^\p{L}$/u;
/**
 * W-1869: letters in a row in the text layer, across fonts, that make a word: each font with a
 * letter in it draws words. Units a sign font writes ("µg", "µmol") stay under it.
 */
const WORD_RUN_LETTERS = 5;
/** W-1869: the most room (em) between two items on one baseline that join them in a word. */
const WORD_JOIN_EM = 0.15;
/** W-1869: the text of a ligature glyph drawn as an item by itself. */
const LIGATURE = /^(?:ff|fi|fl|ffi|ffl|ft|st|[\uFB00-\uFB06])$/u;

/**
 * W-1869: the fonts that draw words in the page's text layer: an item of WORD_MIN_LETTERS
 * letters in a row in its own font, or a run of WORD_RUN_LETTERS letters over items that touch
 * on one baseline ("organi", "z", "ations" in two fonts), whatever operations drew them (a
 * producer that places every letter by itself draws no word in any one operation).
 */
function textWordFonts(items: readonly TextEntry[]): Set<string> {
  const out = new Set<string>();
  // a ligature's letters join the word, but say nothing of their font: producers put "fi" and
  // "fl" in an extra font beside the signs ("µ", "β")
  let run: Array<string | undefined> = [];
  let prev: GlyphEntry | undefined;
  const end = () => {
    if (run.length >= WORD_RUN_LETTERS) for (const f of run) if (f) out.add(f);
    run = [];
  };
  for (const e of items) {
    if (isMarker(e)) continue;
    const [a, b, , , x, y] = e.transform as number[];
    const size = Math.hypot(a as number, b as number) || 1;
    if (prev) {
      const [pa, pb, , , px, py] = prev.transform as number[];
      const touches =
        Math.abs((py as number) - (y as number)) < 0.1 * size &&
        Math.abs((px as number) + prev.width - (x as number)) <= WORD_JOIN_EM * size &&
        Math.abs(Math.hypot(pa as number, pb as number) - size) < 0.2 * size;
      if (!touches) end();
    }
    let own = 0;
    const font = LIGATURE.test(e.str) ? undefined : e.fontName;
    for (const ch of e.str) {
      if (LETTER.test(ch)) {
        run.push(font);
        if (++own >= WORD_MIN_LETTERS) out.add(e.fontName);
      } else {
        own = 0;
        end();
      }
    }
    prev = e;
  }
  end();
  return out;
}
/** W-1861, W-1862: a glyph's text that a masked font or a sign font may give: an ASCII letter,
 * digit, comma or full stop, or one Latin, Greek or mathematical letter, once or repeated. */
const MASKABLE =
  /^(?:[A-Za-z0-9,.]|(\p{Script=Latin}|\p{Script=Greek}|[\u{1D400}-\u{1D7FF}])\1*)$/u;

/**
 * W-1861, W-1862, W-1863: the letter and digit glyphs of each font whose text its outlines
 * prove false: a font that masks many glyphs under one letter (`readMasked`), and a font that
 * draws no word and whose letter codes are signs or Greek letters (`readLetterFont`). A glyph
 * another rule already read keeps that reading. Outlines are looked up only for fonts that pass
 * the cheap tests: a letter shared by `MASK_MIN_CODES` codes or repeated in one glyph, or no word.
 */
function readLetterGlyphs(
  page: PDFPageProxy,
  suspects: Map<string, Array<{ index: number; glyph: object; code: number; text: string }>>,
  letters: Map<string, Array<{ index: number; glyph: object; code: number; text: string }>>,
  wordy: Set<string>,
  glyphs: NamedGlyph[],
  names: Map<object, string>,
): void {
  for (const font of new Set([...letters.keys(), ...suspects.keys()])) {
    const list = letters.get(font) ?? [];
    const codes = new Map<string, Set<number>>();
    for (const s of list) codes.set(s.text, (codes.get(s.text) ?? new Set()).add(s.code));
    const masked = [...codes].some(
      ([text, cs]) =>
        cs.size >= MASK_MIN_CODES || ([...text].length > 1 && !/^[A-Za-z]+$/u.test(text)),
    );
    const signFont =
      !wordy.has(font) &&
      [...list, ...(suspects.get(font) ?? [])].some((s) => /^[A-Za-z0-9,.]$/u.test(s.text));
    if (!masked && !signFont) continue;
    const face = page.commonObjs.has(font)
      ? (page.commonObjs.get(font) as {
          isType3Font?: boolean;
          vertical?: boolean;
          name?: string;
        } | null)
      : null;
    if (!face || face.isType3Font || face.vertical) continue;
    // a letter a maths alphabet font draws in its own shape (W-1424: EUFM's fraktur, CMSY's
    // script capitals) is that letter, not a Greek one
    const faceName = face.name ?? "";
    const all = [...list, ...(suspects.get(font) ?? [])].filter(
      (s) => mathAlphabet(s.text, faceName) === s.text,
    );
    const byCode = new Map<number, { code: number; text: string; path?: ArrayLike<number> }>();
    for (const s of all) {
      if (byCode.has(s.code)) continue;
      const fontChar = (s.glyph as { fontChar?: string }).fontChar;
      const key = `${font}_path_${fontChar ?? ""}`;
      const path =
        fontChar && page.commonObjs.has(key)
          ? (page.commonObjs.get(key) as { path?: ArrayLike<number> } | null)?.path
          : undefined;
      byCode.set(s.code, { code: s.code, text: s.text, ...(path ? { path } : {}) });
    }
    const read = masked ? readMasked([...byCode.values()]) : new Map<number, string>();
    if (signFont)
      for (const [code, text] of readLetterFont(
        [...byCode.values()].filter((g) => !read.has(g.code)),
      ))
        read.set(code, text);
    if (!read.size) continue;
    for (const s of all) {
      const text = read.get(s.code);
      const g = glyphs[s.index] as NamedGlyph;
      if (text === undefined || g.named !== undefined) continue;
      glyphs[s.index] = { ...g, named: text };
      names.set(s.glyph, text);
    }
  }
}

/** A glyph as pdf.js gives it to its painter. */
interface DrawnGlyph {
  unicode?: string;
  width?: number;
  originalCharCode?: number;
  fontChar?: string;
  isInFont?: boolean;
}
interface DrawnOps {
  fnArray: number[];
  argsArray: unknown[];
}

/** W-2201: pages looked at before their turn, where a font without a table is read in part. */
const MAX_AHEAD = 400;
/** W-2201: and where none is read yet: few such fonts have a sister font at all. */
const FIRST_AHEAD = 40;

/** W-2201: whether the page draws a glyph whose text is a control code. */
function drawsControls(pdfjs: Pdfjs, ops: DrawnOps): boolean {
  return ops.fnArray.some((fn, i) => {
    const run = fn === pdfjs.OPS.showText ? (ops.argsArray[i] as unknown[] | null)?.[0] : undefined;
    return (
      Array.isArray(run) &&
      run.some((g: DrawnGlyph | number | null) => {
        const text = typeof g === "object" ? g?.unicode : undefined;
        return text !== undefined && text.charCodeAt(0) < 0x20;
      })
    );
  });
}

/** W-2201: the fonts a page draws with, for `learnWordFonts`: their codes, texts and outlines. */
function wordFonts(pdfjs: Pdfjs, page: PDFPageProxy, ops: DrawnOps): WordFont[] {
  const { OPS } = pdfjs;
  const fonts = new Map<string, Map<number, WordGlyph>>();
  const stack: string[] = [];
  let font = "";
  for (const [i, fn] of ops.fnArray.entries()) {
    const args = (ops.argsArray[i] ?? []) as unknown[];
    if (fn === OPS.save) stack.push(font);
    else if (fn === OPS.restore) font = stack.pop() ?? font;
    else if (fn === OPS.setFont) font = String(args[0]);
    else if (fn === OPS.showText && Array.isArray(args[0])) {
      const codes = fonts.get(font) ?? new Map<number, WordGlyph>();
      fonts.set(font, codes);
      const id = font;
      for (const g of args[0] as Array<DrawnGlyph | number | null>) {
        if (!g || typeof g !== "object" || !g.unicode || g.originalCharCode === undefined) continue;
        const { originalCharCode: code, unicode: text, fontChar } = g;
        if (codes.has(code)) continue;
        const path = () => (g.isInFont === false ? undefined : glyphPath(page, id, fontChar));
        codes.set(code, { code, text, path, uses: 0, after: 0, beside: 0 });
      }
    }
  }
  const out: WordFont[] = [];
  for (const [id, codes] of fonts) {
    const face = page.commonObjs.has(id)
      ? (page.commonObjs.get(id) as { isType3Font?: boolean; vertical?: boolean; name?: string })
      : undefined;
    if (face && !face.isType3Font && !face.vertical)
      out.push({ id, name: face.name ?? "", words: false, glyphs: [...codes.values()] });
  }
  return out;
}

/**
 * W-2202: accented letters that the font's table names as another letter, as a sign or as nothing
 * a reader can use, read from their outlines and the bare letters of the font (`accentReader`).
 */
function nameAccentedLetters(
  page: PDFPageProxy,
  reader: ReturnType<typeof accentReader>,
  looked: ReadonlyMap<string, AccentGlyph[]>,
  glyphs: NamedGlyph[],
  drawnAs: readonly object[],
  names: Map<object, string>,
): Set<object> {
  const renamed = new Set<object>();
  const fonts: AccentFont[] = [];
  for (const [id, list] of looked) {
    const face = page.commonObjs.has(id)
      ? (page.commonObjs.get(id) as {
          isType3Font?: boolean;
          vertical?: boolean;
          name?: string;
        } | null)
      : null;
    if (face && !face.isType3Font && !face.vertical)
      fonts.push({ id, name: face.name ?? "", glyphs: list });
  }
  const read = reader.read(fonts);
  if (!read.size) return renamed;
  for (const [i, g] of glyphs.entries()) {
    const glyph = drawnAs[i] as { originalCharCode?: number };
    const text = read.get(g.font)?.get(glyph.originalCharCode ?? -1);
    if (text === undefined) continue;
    glyphs[i] = { ...g, named: text, outline: true };
    names.set(glyph, text);
    renamed.add(glyph);
  }
  return renamed;
}

/** W-2200: the page's narrow letters once more, with those `nameAccentedLetters` has named. */
function narrowNamed(
  page: PDFPageProxy,
  OPS: Pdfjs["OPS"],
  ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> },
  renamed: ReadonlySet<object>,
  factsOf: ReadonlyMap<string, ReadonlyMap<object, GlyphFacts>>,
  names: ReadonlyMap<object, string>,
): NarrowLetter[] {
  for (const [font, known] of factsOf)
    for (const [g, facts] of known) {
      const { width, fontChar } = g as { width?: number; fontChar?: string };
      if (renamed.has(g) && width !== undefined)
        facts.bodyEnd = bodyPastWidth(
          glyphPath(page, font, fontChar),
          width,
          names.get(g) as string,
        );
    }
  const narrow = narrowLetters();
  const pen = textPen(OPS);
  let font = "";
  const stack: string[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i] as number;
    const args = (ops.argsArray[i] ?? []) as unknown[];
    pen.follow(fn, args);
    if (fn === OPS.save) stack.push(font);
    else if (fn === OPS.restore) font = stack.pop() ?? font;
    else if (fn === OPS.setFont) font = String(args[0]);
    else if (fn === OPS.showText && Array.isArray(args[0]))
      for (const g of args[0] as unknown[]) {
        pen.show(g);
        if (!g || typeof g !== "object") continue;
        const { unicode } = g as { unicode?: string };
        if (!unicode || unicode === OBJECT_MARK) continue;
        const end = pen.hidden() ? undefined : factsOf.get(font)?.get(g)?.bodyEnd;
        narrow.show(font, names.get(g) ?? unicode, end, pen.step);
      }
  }
  return narrow.found;
}

/**
 * W-2075, W-2076: ligatures and hyphens that the font's table gives as a capital, a digit or a
 * sign, read from their outlines (`readWordGlyphs`). Fonts that write no word on the page are
 * left alone, but for those of a few glyphs that stand between the letters of others.
 */
function nameWordGlyphs(
  page: PDFPageProxy,
  wordy: ReadonlySet<string>,
  glyphs: NamedGlyph[],
  drawnAs: readonly object[],
  names: Map<object, string>,
  memory?: WordMemory,
): Set<string> {
  const hyphens = new Set<string>();
  const fonts = new Map<string, Map<number, WordGlyph>>();
  let small = false;
  let last: WordGlyph | undefined;
  for (const [i, { text, named, font }] of glyphs.entries()) {
    const glyph = drawnAs[i] as DrawnGlyph;
    const code = glyph.originalCharCode;
    const now = isSmall(named ?? text);
    // a small letter after a glyph no small letter stood before
    if (now && last) last.beside++;
    last = undefined;
    if (code !== undefined && named === undefined) {
      let codes = fonts.get(font);
      if (!codes) {
        codes = new Map();
        fonts.set(font, codes);
      }
      let g = codes.get(code);
      if (!g) {
        // pdf.js draws nothing for a code whose glyph is not in the font
        const path = () =>
          glyph.isInFont === false ? undefined : glyphPath(page, font, glyph.fontChar);
        g = { code, text, path, uses: 0, after: 0, beside: 0 };
        codes.set(code, g);
      }
      g.uses++;
      if (small) {
        g.after++;
        g.beside++;
      } else last = g;
    }
    small = now;
  }
  const list: Array<{ id: string } & WordFont> = [];
  for (const [id, codes] of fonts) {
    const face = page.commonObjs.has(id)
      ? (page.commonObjs.get(id) as {
          isType3Font?: boolean;
          vertical?: boolean;
          name?: string;
        } | null)
      : null;
    if (!face || face.isType3Font || face.vertical) continue;
    list.push({ id, name: face.name ?? "", words: wordy.has(id), glyphs: [...codes.values()] });
  }
  const read = new Map<string, Map<number, string>>();
  for (const [i, codes] of readWordGlyphs(list, memory).entries())
    if (codes.size) read.set((list[i] as { id: string }).id, codes);
  for (const [i, g] of read.size ? glyphs.entries() : []) {
    const glyph = drawnAs[i] as DrawnGlyph;
    const text = read.get(g.font)?.get(glyph.originalCharCode ?? -1);
    if (text === undefined || g.named !== undefined) continue;
    if (g.text === "\u00ad" && text === "-") {
      // W-2076: only this occurrence is a printed sign. pdf.js may reuse this very
      // glyph at the end of split words, so leave the shared name to W-1102.
      const before = glyphs[i - 1];
      const next = glyphs[i + 1];
      if (
        (glyph.width ?? 0) > 0 &&
        !g.moved &&
        before?.font === g.font &&
        /^\s$/u.test(before.text) &&
        next?.font === g.font &&
        !next.moved &&
        /^[0-9]$/.test(next.text)
      )
        glyphs[i] = { ...g, named: text };
      continue;
    }
    glyphs[i] = { ...g, named: text };
    names.set(glyph, text);
    if (text === "-") hyphens.add(g.font);
  }
  return hyphens;
}

/**
 * W-1793, W-1794: the suspect glyphs of each font read from the font's own evidence
 * (`readFontGlyphs`): only a font with a glyph whose text says nothing, or a Latin-1 letter
 * broken maths fonts give for signs, is looked at; its outlines are what pdf.js already loaded.
 */
function readMathGlyphs(
  page: PDFPageProxy,
  suspects: Map<string, Array<{ index: number; glyph: object; code: number; text: string }>>,
  glyphs: NamedGlyph[],
  names: Map<object, string>,
): Map<string, MathRead[]> {
  const maths = new Map<string, MathRead[]>();
  if (!suspects.size) return maths;
  // A font that writes a shaped script on the page is a text font (W-1740), whatever a few of
  // its glyphs look like: an alef is an upright bar, a stretched joint a level one.
  const scripts = new Set<string>();
  for (const g of glyphs) if (SHAPED_SCRIPT.test(g.named ?? g.text)) scripts.add(g.font);
  for (const [font, list] of suspects) {
    if (scripts.has(font)) continue;
    if (!list.some((s) => unreadText(s.text) || /^[¼½¾ðÐÞþ]$/u.test(s.text))) continue;
    const face = page.commonObjs.has(font)
      ? (page.commonObjs.get(font) as {
          isType3Font?: boolean;
          vertical?: boolean;
          name?: string;
        } | null)
      : null;
    if (!face || face.isType3Font || face.vertical) continue;
    const byCode = new Map<number, { code: number; text: string; path?: ArrayLike<number> }>();
    for (const s of list) {
      if (byCode.has(s.code)) continue;
      const fontChar = (s.glyph as { fontChar?: string }).fontChar;
      const key = `${font}_path_${fontChar ?? ""}`;
      const path =
        fontChar && page.commonObjs.has(key)
          ? (page.commonObjs.get(key) as { path?: ArrayLike<number> } | null)?.path
          : undefined;
      byCode.set(s.code, { code: s.code, text: s.text, ...(path ? { path } : {}) });
    }
    const read = readFontGlyphs([...byCode.values()], face.name ?? "");
    if (!read.size) continue;
    const reads: MathRead[] = [];
    maths.set(font, reads);
    for (const s of list) {
      const text = read.get(s.code);
      if (text === undefined) continue;
      const g = glyphs[s.index] as NamedGlyph;
      if (g.named !== undefined) continue;
      glyphs[s.index] = { ...g, named: text };
      names.set(s.glyph, text);
      reads.push({ index: s.index, glyph: s.glyph });
    }
  }
  return maths;
}

// A name pdf.js's glyph list cannot read: a suffix after a dot, parts joined by "_", or a
// "uni" name of two or more characters.
const UNREAD_NAME = /^.+\.|_|^uni(?:[0-9A-F]{4}){2,}/u;
/** W-2075: the glyph names of the ligatures of "f", as type 1 fonts and font makers write them. */
const LIGATURE_NAME = /^f_?[fijlt](_?[ijlt])?$/u;
const NO_LETTER = /^[^\p{L}\p{N}]+$/u;
const WHITE = /\s/u;
const PRIVATE_USE_TEXT = /^[\uE000-\uF8FF]+$/u;

/**
 * W-1181 (new in WP-BP): the text a simple font's glyph is read as from the name its
 * /Differences give `code`, when pdf.js gave `unicode` wrongly, or undefined. pdf.js is wrong
 * when the font's ToUnicode sends the glyph to U+FFFD (the producer said it had no character for
 * it, though the glyph's name says which), or when it gave the code itself as the character
 * (U+0081, a tab, "Í", a soft hyphen) because it cannot read the name ("uni06440645",
 * "uni0627.fina", "two.oldstyle", "quotedblleft.titling"), and the name reads as something
 * else. A name that reads as white space or a control code, or only as another case of the
 * same letter, changes nothing.
 */
export function glyphNameText(name: string, code: number, unicode: string): string | undefined {
  const glyph = glyphNameToUnicode(name);
  // As W-1180: a small capital drawn for a lower-case letter reads as that letter.
  let text = SMALL_CAP_OF_LOWER.test(name) ? glyph?.text.toLowerCase() : glyph?.text;
  // W-1181 (changed in WP-CH): a mark set on a space ("space_dotbelowcomb", an editor's dot
  // under a doubtful letter) is drawn after the letter it marks: the mark alone.
  if (text && /^ \p{M}+$/u.test(text) && PRIVATE_USE_TEXT.test(unicode)) text = text.slice(1);
  if (!text || WHITE.test(text) || HAS_CONTROL_CODE.test(text) || text === "\uFFFD")
    return undefined;
  // W-1181 (changed in WP-CH): pdf.js gives a glyph whose name it cannot read a private-use
  // code, which readers show as a box; a name we can read says the character.
  if (unicode === "\uFFFD" || (PRIVATE_USE_TEXT.test(unicode) && !PRIVATE_USE_TEXT.test(text)))
    return text;
  // W-2075: a table that gives a ligature's glyph as a sign or a control code ("ff" as "↵").
  if (LIGATURE_NAME.test(name) && NO_LETTER.test(unicode)) return text;
  if (unicode !== String.fromCharCode(code)) return undefined;
  if (!UNREAD_NAME.test(name) || text.toLowerCase() === unicode.toLowerCase()) return undefined;
  return text;
}

/**
 * W-760: letter-spaced and tracked items take the spaces of the operation that drew them. The
 * character spacing and font size follow the graphics state (saved and restored with it).
 */
function trackedItems(
  pdfjs: Pdfjs,
  ops: { fnArray: number[]; argsArray: unknown[] },
  items: TextEntry[],
  names?: Map<object, string>,
): TextEntry[] {
  const OPS = pdfjs.OPS;
  const words = items.filter((e): e is GlyphEntry => !isMarker(e));
  let state = { size: 0, spacing: 0, font: "" };
  const stack: (typeof state)[] = [];
  const shown: Array<{ glyphs: GlyphOrMove[]; spacing: number; font: string }> = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = (ops.argsArray[i] ?? []) as unknown[];
    if (fn === OPS.save) stack.push({ ...state });
    else if (fn === OPS.restore) state = stack.pop() ?? state;
    else if (fn === OPS.setFont) {
      state.size = Math.abs(Number(args[1]) || 0);
      state.font = String(args[0]);
    } else if (fn === OPS.setCharSpacing) state.spacing = Number(args[0]) || 0;
    else if (fn === OPS.showText && Array.isArray(args[0])) {
      const spacing = state.size > 0 ? state.spacing / state.size : 0;
      shown.push({ glyphs: args[0], spacing, font: state.font });
    }
  }
  // Most pages set no character spacing wide enough to be tracked, and need no more.
  const spaced = words.some((e) => letterSpaced(e.str));
  const set = shown.some((s) => s.spacing >= TRACKING_MIN_EM || movedApart(s.glyphs));
  if (!spaced && !set) return items;
  const drawn = shown.map(({ glyphs, spacing, font }) =>
    Object.assign(trackingDraw(glyphs, spacing, names), { font }),
  );
  if (!spaced && !drawn.some((d) => d.tracked)) return items;
  const fixed = closeTracking(words, drawn);
  if (fixed === words) return items;
  let k = 0;
  return items.map((e) => (isMarker(e) ? e : (fixed[k++] as GlyphEntry)));
}

/** W-1181: glyphs read from their names count as the items have them. */
function trackingDraw(
  glyphs: readonly GlyphOrMove[],
  spacing: number,
  names?: ReadonlyMap<object, string>,
): Drawn {
  const list = glyphs.map((g) => {
    const name = g && typeof g === "object" ? names?.get(g) : undefined;
    return name === undefined ? g : { ...(g as object), unicode: name };
  });
  return drawnOp(list, spacing);
}

/** W-2145: glyphs of one advance width that make a font one of a single width without its flag. */
const ONE_WIDTH_MIN_GLYPHS = 12;

/** W-2145: closes the spaces pdf.js reads inside the columns of a listing (see `closeCells`). */
function codeCells(
  pdfjs: Pdfjs,
  page: PDFPageProxy,
  ops: { fnArray: number[]; argsArray: unknown[] },
  items: TextEntry[],
  names?: Map<object, string>,
): TextEntry[] {
  const known = new Map<string, boolean>();
  const fixed = (id: string) => {
    let is = known.get(id);
    if (is === undefined) {
      const font = page.commonObjs.has(id)
        ? (page.commonObjs.get(id) as { isMonospace?: boolean; widths?: number[] } | null)
        : null;
      is = !!font?.isMonospace || equalWidthGlyphs(font?.widths) >= ONE_WIDTH_MIN_GLYPHS;
      known.set(id, is);
    }
    return is;
  };
  const words = items.filter((e): e is GlyphEntry => !isMarker(e));
  if (!words.some((e) => fixed(e.fontName))) return items;
  const glyphs = cellGlyphs(pdfjs.OPS, ops, names);
  const closed = closeCells(words, glyphs, cellWidths(glyphs, fixed));
  if (closed === words) return items;
  let k = 0;
  return items.map((e) => (isMarker(e) ? e : (closed[k++] as GlyphEntry)));
}

/** W-2125: the page's items without the spaces that are only letter spacing (`letter-gaps.ts`). */
function letterGapItems(
  pdfjs: Pdfjs,
  page: PDFPageProxy,
  ops: { fnArray: number[]; argsArray: unknown[] },
  vt: Matrix,
  items: TextEntry[],
  names?: Map<object, string>,
): TextEntry[] {
  const words = items.filter((e): e is GlyphEntry => !isMarker(e));
  if (!letterGapsWanted(words)) return items;
  const spaces = new Set<number>();
  const glyphs = mathGlyphs(pdfjs.OPS, ops, vt, (id) => mathFont(page, id), names, spaces);
  const fixed = closeLetterGaps(words, glyphs, spaces, vt);
  if (fixed === words) return items;
  // Items that are left out are spaces of their own; the rest keep their order.
  let k = 0;
  const out: TextEntry[] = [];
  for (const e of items) {
    const now = fixed[k];
    if (isMarker(e)) out.push(e);
    else if (now?.transform === e.transform) {
      out.push(now);
      k++;
    }
  }
  return out;
}

/**
 * W-881 (WP-AR): pdf.js leaves a glyph out of the text when it starts left of the page and its
 * advance, in text space, does not reach the page. With the font set at size 1 and scaled by the
 * text matrix (a display title bled off the page's edge, "s" of "sumário"), that advance is a
 * fraction of a point, so a big letter that shows on the page is lost. The operator list still
 * has it: each such glyph whose right edge, on the page, lies inside the page goes back at the
 * start of the item that begins with the operation's first kept glyph.
 */
function edgeLetters(
  pdfjs: Pdfjs,
  ops: { fnArray: number[]; argsArray: unknown[] },
  items: TextEntry[],
  view: number[],
  names?: Map<object, string>,
): TextEntry[] {
  const OPS = pdfjs.OPS;
  const [vx0 = 0, vy0 = 0, vx1 = 0, vy1 = 0] = view;
  type State = { ctm: Matrix; size: number; tc: number; tw: number; th: number; rise: number };
  let st: State = { ctm: [1, 0, 0, 1, 0, 0], size: 0, tc: 0, tw: 0, th: 1, rise: 0 };
  const stack: State[] = [];
  let tm: Matrix = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix = [1, 0, 0, 1, 0, 0];
  let leading = 0;
  const fixes: Array<{ x: number; y: number; text: string; from: number }> = [];
  const move = (tx: number, ty: number) => {
    tlm = multiply(tlm, [1, 0, 0, 1, tx, ty]);
    tm = tlm;
  };
  // Letters lost so far, carried to the next operation when it starts where they end (a
  // letter shown by an operation of its own, then the rest of its word).
  let lost: { text: string; from: number; end: number; y: number } | undefined;
  const show = (glyphs: unknown[]) => {
    // Glyphs are looked at until the first one pdf.js keeps.
    let settled = false;
    for (const g of glyphs) {
      if (typeof g === "number") {
        tm = movedAlong(tm, (-g / 1000) * st.size * st.th);
        continue;
      }
      const glyph = g as { width?: number; unicode?: string; isSpace?: boolean } | null;
      if (!glyph) continue;
      const w = ((glyph.width ?? 0) / 1000) * st.size;
      // W-1181: a glyph read from its name is lost as that text.
      const letter = names?.get(glyph) ?? glyph.unicode;
      if (!settled) {
        const m = multiply(st.ctm, tm);
        const [x, y] = apply(m, 0, st.rise);
        const right = apply(m, w, st.rise)[0];
        const upright = Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 && m[0] > 0;
        const reach = Math.abs(m[0]) * 0.25;
        const follows = lost && Math.abs(lost.y - y) < 0.5 && Math.abs(lost.end - x) <= reach;
        // pdf.js's own test (its advance in text space against the page, in user space).
        const dropped = x + w < vx0 || x > vx1 || y < vy0 || y > vy1;
        if (!dropped) {
          // A word space kept on the page after the lost letters stays between them and the
          // next word ("n" + " dioxide", not "ndioxide").
          const space = glyph.isSpace || /^\s$/u.test(glyph.unicode ?? "");
          if (lost && follows)
            fixes.push({ x, y, text: space ? `${lost.text} ` : lost.text, from: lost.from });
          lost = undefined;
          settled = true;
        } else if (upright && right > vx0 && x < vx0 && y >= vy0 && y <= vy1 && letter) {
          if (lost && follows) {
            lost.text += letter;
            lost.end = right;
          } else lost = { text: letter, from: x, end: right, y };
        } else {
          lost = undefined;
        }
      }
      const advance = w + st.tc + (glyph.isSpace ? st.tw : 0);
      tm = movedAlong(tm, advance * st.th);
    }
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = (ops.argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...st });
        break;
      case OPS.restore:
        st = stack.pop() ?? st;
        break;
      case OPS.transform:
        st.ctm = multiply(st.ctm, Array.from(args as number[]) as Matrix);
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...st });
        const matrix = args[0] as ArrayLike<number> | null;
        if (matrix) st.ctm = multiply(st.ctm, Array.from(matrix) as Matrix);
        break;
      }
      case OPS.beginGroup: {
        stack.push({ ...st });
        const group = args[0] as { matrix?: ArrayLike<number> | null } | undefined;
        if (group?.matrix) st.ctm = multiply(st.ctm, Array.from(group.matrix) as Matrix);
        break;
      }
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd:
        st = stack.pop() ?? st;
        break;
      case OPS.beginText:
        tm = tlm = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setTextMatrix: {
        const m = (args[0] && typeof args[0] === "object" ? args[0] : args) as ArrayLike<number>;
        tm = tlm = Array.from(m).slice(0, 6) as Matrix;
        break;
      }
      case OPS.moveText:
        move(Number(args[0]) || 0, Number(args[1]) || 0);
        break;
      case OPS.setLeadingMoveText:
        leading = -(Number(args[1]) || 0);
        move(Number(args[0]) || 0, Number(args[1]) || 0);
        break;
      case OPS.setLeading:
        leading = Number(args[0]) || 0;
        break;
      case OPS.nextLine:
        move(0, -leading);
        break;
      case OPS.setFont:
        st.size = Number(args[1]) || 0;
        break;
      case OPS.setCharSpacing:
        st.tc = Number(args[0]) || 0;
        break;
      case OPS.setWordSpacing:
        st.tw = Number(args[0]) || 0;
        break;
      case OPS.setHScale:
        st.th = (Number(args[0]) || 100) / 100;
        break;
      case OPS.setTextRise:
        st.rise = Number(args[0]) || 0;
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        if (Array.isArray(args[0])) show(args[0]);
        break;
      case OPS.nextLineShowText:
        move(0, -leading);
        if (Array.isArray(args[0])) show(args[0]);
        break;
      case OPS.nextLineSetSpacingShowText:
        st.tw = Number(args[0]) || 0;
        st.tc = Number(args[1]) || 0;
        move(0, -leading);
        if (Array.isArray(args[2])) show(args[2]);
        break;
    }
  }
  if (!fixes.length) return items;
  let changed = false;
  const out = items.map((e) => {
    if (isMarker(e)) return e;
    const [, , , , ex = 0, ey = 0] = e.transform as number[];
    const fix = fixes.find((f) => Math.abs(f.x - ex) < 0.5 && Math.abs(f.y - ey) < 0.5);
    if (!fix || !e.str.trim()) return e;
    changed = true;
    // The item keeps its start (the first glyph on the page), so the clip test (W-133) reads
    // it as before, and its width, so its end stays where its last glyph ends (a wider item
    // runs into the next one, and the word space between them is lost); only its text grows.
    return { ...e, str: /^\s/u.test(e.str) ? fix.text.trimEnd() + e.str : fix.text + e.str };
  });
  return changed ? out : items;
}

/** W-924: a glyph whose Unicode is an invisible format mark (zero width space, soft hyphen). */
const FORMAT_MARK = /^\p{Cf}+$/u;
/**
 * W-2139: a glyph whose Unicode is a combining mark of no script of its own (the Latin and
 * maths accents, the vector arrow): pdf.js gives it no advance in its text, whatever its width.
 */
const ZERO_ADVANCE_MARK = /^(?=\p{Mn}+$)\p{Script=Inherited}+$/u;
/**
 * W-2139: how far (share of a mark's advance) before the mark its own glyph may start (a letter
 * wider than the arrow centred under it starts before it).
 */
const MARK_OVER_BEFORE = 1;
/** W-2139: a letter of a script written right to left. */
const RTL_LETTER =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
/** W-2139: how far (share of a mark's advance) into the mark its own glyph must start. */
const MARK_OVER_FROM = 0.5;
/** W-1102: how far (pt) an item's end may sit from where a line-end soft hyphen starts. */
const SOFT_END_TOL = 0.5;
/** W-1102: text starting within this many ems after the hyphen means its line goes on. */
const SOFT_NEXT_EM = 0.5;
const WORD_CHAR = /^[\p{L}\p{N}]/u;

/**
 * W-924 (WP-AU): pdf.js skips a glyph whose Unicode is an invisible format mark without moving
 * its pen, though the glyph has a width. Fonts that map their space glyph to U+200B (a zero
 * width space, often in an empty marked-content span) then set every later item of the text
 * line a space too far left, onto the end of the word before ("SeriousIllness"). The operator
 * list still has the true positions: following the text state as pdf.js does, the lost advance
 * is carried until the next line move (Td, Tm, T*, BT), and each item that starts at a glyph
 * after such a mark is moved by it. Only items whose start and first letter match are moved.
 */
export function formMarkLag(
  pdfjs: Pdfjs,
  ops: { fnArray: number[]; argsArray: unknown[] },
  items: TextEntry[],
  names?: Map<object, string>,
): TextEntry[] {
  const OPS = pdfjs.OPS;
  type G = { width?: number; unicode?: string; isSpace?: boolean } | null;
  const shows = [OPS.showText, OPS.showSpacedText, OPS.nextLineShowText];
  let any = false;
  for (let i = 0; i < ops.fnArray.length && !any; i++) {
    const fn = ops.fnArray[i] as number;
    const args = (ops.argsArray[i] ?? []) as unknown[];
    const list = fn === OPS.nextLineSetSpacingShowText ? args[2] : shows.includes(fn) && args[0];
    if (Array.isArray(list))
      any = list.some((g: G | number) => {
        if (!g || typeof g === "number") return false;
        return (
          !!g.width &&
          (FORMAT_MARK.test(g.unicode ?? "") || ZERO_ADVANCE_MARK.test(g.unicode ?? ""))
        );
      });
  }
  if (!any) return items;
  type State = { ctm: Matrix; size: number; tc: number; tw: number; th: number; rise: number };
  let st: State = { ctm: [1, 0, 0, 1, 0, 0], size: 0, tc: 0, tw: 0, th: 1, rise: 0 };
  const stack: State[] = [];
  let tm: Matrix = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix = [1, 0, 0, 1, 0, 0];
  let leading = 0;
  // The advance pdf.js lost on this line so far, in text space.
  let lag = 0;
  // A soft hyphen drawn with a width just before this glyph: its advance (a visible hyphen).
  let soft = 0;
  // The last visible glyph before it: a hyphen joins a letter or digit to a letter or digit.
  let before = "";
  const moves: Array<{
    x: number;
    y: number;
    dx: number;
    dy: number;
    ch: string;
    hyphen?: [number, number];
    /** W-1181: the item also takes the advances of the named glyphs it now starts with. */
    widen?: number;
  }> = [];
  // W-2139: the last mark with a width, where it is drawn (from, to, its baseline, the font
  // size), until the next visible glyph, on this line or after a move (TeX raises an accent over
  // a tall letter, and starts a symbol in another font, with a move).
  // W-2139: the last letter drawn (across line moves) is of a right-to-left script.
  let rtl = false;
  let over: { x0: number; x1: number; y: number; size: number; mark: string } | undefined;
  // W-2139: where the last visible glyph is drawn (from, to, its baseline), across moves.
  let drawn: { x0: number; x1: number; y: number } | undefined;
  // W-2139: the glyphs marks are drawn over: where pdf.js has them, their text, the mark.
  const overs: Array<{ x: number; y: number; ch: string; mark: string }> = [];
  // W-1102 (WP-BD): a soft hyphen drawn with a width after a letter, with nothing drawn after it
  // yet: where pdf.js has the word before it end (x, y, after its lag), its advance, that letter.
  let pending: { x: number; y: number; w: number; ch: string } | undefined;
  const ends: Array<{ x: number; y: number; w: number; ch: string }> = [];
  // W-1181: a named glyph pdf.js left out as a mark after a letter: where pdf.js has it, its
  // advance, its text. One that starts a word (`head`): where it is drawn, its text.
  const grows: Array<{ x: number; y: number; w: number; text: string; done?: boolean }> = [];
  let head: { x: number; y: number; text: string } | undefined;
  // The glyph before was white space, or the line starts.
  let white = true;
  const endLine = () => {
    if (pending) ends.push(pending);
    pending = undefined;
  };
  const move = (tx: number, ty: number) => {
    endLine();
    tlm = multiply(tlm, [1, 0, 0, 1, tx, ty]);
    tm = tlm;
    lag = 0;
    head = undefined;
    white = true;
    before = "";
  };
  const show = (glyphs: unknown[]) => {
    for (const g of glyphs) {
      if (typeof g === "number") {
        tm = movedAlong(tm, (-g / 1000) * st.size * st.th);
        continue;
      }
      const glyph = g as G;
      if (!glyph) continue;
      const w = ((glyph.width ?? 0) / 1000) * st.size;
      const advance = w + st.tc + (glyph.isSpace ? st.tw : 0);
      const unicode = glyph.unicode ?? "";
      // W-1181: a glyph read from its name is that text in the items (pdf.js still left it out
      // without moving its pen, so its advance is lost all the same).
      const name = names?.get(glyph);
      const text = name ?? unicode;
      if (FORMAT_MARK.test(unicode) && name !== undefined) {
        const m = multiply(st.ctm, tm);
        if (white) {
          // It starts a word: the item that starts at the word's first glyph pdf.js kept starts
          // here, with it.
          if (!head) {
            const [hx, hy] = apply(m, 0, st.rise);
            head = { x: hx, y: hy, text: name };
          }
        } else {
          const [px, py] = apply(m, -lag, st.rise);
          const [qx, qy] = apply(m, advance * st.th - lag, st.rise);
          grows.push({ x: px, y: py, w: Math.hypot(qx - px, qy - py), text: name });
        }
        lag += advance * st.th;
        soft = 0;
      } else if (FORMAT_MARK.test(unicode)) {
        if (unicode === "\u00ad" && advance > 0 && WORD_CHAR.test(before)) {
          const m = multiply(st.ctm, tm);
          const [px, py] = apply(m, -lag, st.rise);
          const [qx, qy] = apply(m, advance * st.th - lag, st.rise);
          pending = { x: px, y: py, w: Math.hypot(qx - px, qy - py), ch: before };
        } else pending = undefined;
        lag += advance * st.th;
        soft = unicode === "\u00ad" && advance > 0 && WORD_CHAR.test(before) ? advance * st.th : 0;
      } else if (head && text.trim()) {
        const m = multiply(st.ctm, tm);
        const [lx, ly] = apply(m, -lag, st.rise);
        const dx = head.x - lx;
        const dy = head.y - ly;
        moves.push({
          x: lx,
          y: ly,
          dx,
          dy,
          ch: head.text.charAt(0),
          widen: lag - dx,
        });
        soft = 0;
      } else if (lag && text.trim()) {
        const m = multiply(st.ctm, tm);
        const [x, y] = apply(m, 0, st.rise);
        const [lx, ly] = apply(m, -lag, st.rise);
        const ch = text.trim().charAt(0);
        if (soft && WORD_CHAR.test(ch)) {
          const [hx, hy] = apply(m, -soft, st.rise);
          moves.push({ x: lx, y: ly, dx: x - lx, dy: y - ly, ch, hyphen: [x - hx, y - hy] });
        } else moves.push({ x: lx, y: ly, dx: x - lx, dy: y - ly, ch });
        soft = 0;
      } else soft = 0;
      if (over && text.trim() && !ZERO_ADVANCE_MARK.test(unicode)) {
        // W-2139: a glyph that starts under the first part of the mark before it is the mark's
        // own (TeX draws an accent such as the vector arrow just before the symbol it stands
        // over); a mark drawn after its letter has its letter before it, and what follows starts
        // past it.
        const m = multiply(st.ctm, tm);
        const [x, y] = apply(m, 0, st.rise);
        const reach = over.x1 - over.x0;
        if (
          Math.abs(m[1]) < 1e-6 &&
          Math.abs(m[2]) < 1e-6 &&
          x >= over.x0 - MARK_OVER_BEFORE * reach &&
          x < over.x0 + MARK_OVER_FROM * reach &&
          y <= over.y + 0.01 &&
          y >= over.y - over.size
        ) {
          const [lx, ly] = apply(m, -lag, st.rise);
          overs.push({ x: lx, y: ly, ch: text.trim().charAt(0), mark: over.mark });
        }
        over = undefined;
      }
      // W-2139: the mark itself stands where pdf.js has it (moved as any glyph by an earlier
      // lag); what comes after it on the line lags by its advance.
      // A mark on a letter of a right-to-left script is left as pdf.js has it: such lines are
      // drawn from their right end, and their marks already follow their letters.
      if (name === undefined && ZERO_ADVANCE_MARK.test(unicode) && advance > 0 && !rtl) {
        const m = multiply(st.ctm, tm);
        const [x0, y0] = apply(m, 0, st.rise);
        const [x1] = apply(m, advance * st.th, st.rise);
        const size = Math.abs(m[3]) * st.size;
        // A mark drawn over the middle of the glyph drawn just before it is already on its
        // letter (drawn after it, as most word processors do): nothing is moved.
        const mid = (x0 + x1) / 2;
        const onLast =
          drawn &&
          mid >= drawn.x0 &&
          mid <= drawn.x1 &&
          y0 >= drawn.y - 0.01 &&
          y0 - drawn.y < size;
        over = x1 > x0 && size > 0 && !onLast ? { x0, x1, y: y0, size, mark: unicode } : undefined;
        lag += advance * st.th;
      }
      if (text.trim() && !FORMAT_MARK.test(unicode) && !ZERO_ADVANCE_MARK.test(unicode)) {
        const m = multiply(st.ctm, tm);
        const [x0, y0] = apply(m, 0, st.rise);
        const [x1] = apply(m, advance * st.th, st.rise);
        drawn = Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 ? { x0, x1, y: y0 } : undefined;
      } else if (!text.trim()) {
        // A word space drawn as a glyph comes between: the mark after it is not on the glyph
        // before the space, whatever that glyph's width says.
        drawn = undefined;
      }
      if (text.trim() && !(FORMAT_MARK.test(unicode) && name !== undefined)) head = undefined;
      white = !!head || !text.trim();
      if (!FORMAT_MARK.test(text)) pending = undefined;
      if (!FORMAT_MARK.test(text) && text.trim()) before = [...text.trim()].at(-1) ?? "";
      // (a stop or digit between letters keeps the script of the letter before)
      if (/\p{L}/u.test(text)) rtl = RTL_LETTER.test(text);
      tm = movedAlong(tm, advance * st.th);
    }
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = (ops.argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...st });
        break;
      case OPS.restore:
        st = stack.pop() ?? st;
        break;
      case OPS.transform:
        st.ctm = multiply(st.ctm, Array.from(args as number[]) as Matrix);
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...st });
        const matrix = args[0] as ArrayLike<number> | null;
        if (matrix) st.ctm = multiply(st.ctm, Array.from(matrix) as Matrix);
        break;
      }
      case OPS.beginGroup: {
        stack.push({ ...st });
        const group = args[0] as { matrix?: ArrayLike<number> | null } | undefined;
        if (group?.matrix) st.ctm = multiply(st.ctm, Array.from(group.matrix) as Matrix);
        break;
      }
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd:
        st = stack.pop() ?? st;
        break;
      case OPS.beginText:
        endLine();
        tm = tlm = [1, 0, 0, 1, 0, 0];
        lag = 0;
        head = undefined;
        white = true;
        before = "";
        break;
      case OPS.setTextMatrix: {
        const m = (args[0] && typeof args[0] === "object" ? args[0] : args) as ArrayLike<number>;
        endLine();
        tm = tlm = Array.from(m).slice(0, 6) as Matrix;
        lag = 0;
        head = undefined;
        white = true;
        break;
      }
      case OPS.moveText:
        move(Number(args[0]) || 0, Number(args[1]) || 0);
        break;
      case OPS.setLeadingMoveText:
        leading = -(Number(args[1]) || 0);
        move(Number(args[0]) || 0, Number(args[1]) || 0);
        break;
      case OPS.setLeading:
        leading = Number(args[0]) || 0;
        break;
      case OPS.nextLine:
        move(0, -leading);
        break;
      case OPS.setFont:
        st.size = Number(args[1]) || 0;
        break;
      case OPS.setCharSpacing:
        st.tc = Number(args[0]) || 0;
        break;
      case OPS.setWordSpacing:
        st.tw = Number(args[0]) || 0;
        break;
      case OPS.setHScale:
        st.th = (Number(args[0]) || 100) / 100;
        break;
      case OPS.setTextRise:
        st.rise = Number(args[0]) || 0;
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        if (Array.isArray(args[0])) show(args[0]);
        break;
      case OPS.nextLineShowText:
        move(0, -leading);
        if (Array.isArray(args[0])) show(args[0]);
        break;
      case OPS.nextLineSetSpacingShowText:
        st.tw = Number(args[0]) || 0;
        st.tc = Number(args[1]) || 0;
        move(0, -leading);
        if (Array.isArray(args[2])) show(args[2]);
        break;
    }
  }
  endLine();
  if (!moves.length && !ends.length && !grows.length && !overs.length) return items;
  let changed = false;
  // The space pdf.js adds after an item starts at that item's (lagged) end: it moves with it.
  let last: { x: number; y: number; dx: number; dy: number } | undefined;
  /**
   * W-1102 (WP-BD): a soft hyphen drawn with a width at the end of a line is a visible hyphen
   * that pdf.js leaves out of the item before it ("Verord" for "Verord-" over "nung"), so the
   * two halves were joined with a word space ("Verord nung"). The item that ends where the
   * hyphen starts, in the letter before it, ends with a hyphen again, and the line-end hyphen
   * join rejoins the word. Upright text only.
   */
  const lineEndHyphen = (e: TextEntry, original: TextEntry): TextEntry => {
    if (!ends.length || isMarker(e) || isMarker(original) || !e.str) return e;
    const t = original.transform as number[];
    if (Math.abs(t[1] ?? 0) > 1e-6 || Math.abs(t[2] ?? 0) > 1e-6) return e;
    const [, , , , ex = 0, ey = 0] = t;
    const right = ex + (Number(original.width) || 0);
    const end = ends.find(
      (f) =>
        Math.abs(f.y - ey) < 0.01 && Math.abs(f.x - right) < SOFT_END_TOL && e.str.endsWith(f.ch),
    );
    if (!end) return e;
    // A line ends there: no text starts on its baseline within half an em after the hyphen. A
    // soft hyphen drawn as the word space between words set one by one is no line end.
    const size = Math.abs(t[3] ?? 0) || Math.abs(t[0] ?? 0);
    const after = right + end.w;
    const next = items.some((o) => {
      if (o === original || isMarker(o) || !o.str.trim()) return false;
      const [, , , , ox = 0, oy = 0] = o.transform as number[];
      return (
        Math.abs(oy - ey) < 0.01 && ox >= right - SOFT_END_TOL && ox <= after + SOFT_NEXT_EM * size
      );
    });
    if (next) return e;
    changed = true;
    return { ...e, str: `${e.str}-`, width: (Number(e.width) || 0) + end.w };
  };
  const out = items.map((e) => {
    if (isMarker(e)) return e;
    return lineEndHyphen(placeItem(e), e);
  });
  // W-2139: the mark goes from the end of the text before (where pdf.js put it) onto the first
  // letter of its own glyph's item; one the item before does not end with stays where it is.
  for (let i = 0; i < out.length && overs.length; i++) {
    const e = items[i] as TextEntry;
    if (isMarker(e) || e.dir === "rtl" || !e.str.trim()) continue;
    const [, , , , ex = 0, ey = 0] = e.transform as number[];
    const ch = e.str.trim().charAt(0);
    const mark = overs.find(
      (o) => Math.abs(o.x - ex) < 0.01 && Math.abs(o.y - ey) < 0.01 && o.ch === ch,
    )?.mark;
    if (!mark) continue;
    let j = i - 1;
    for (; j >= 0; j--) {
      const o = out[j] as TextEntry;
      if (!isMarker(o) && o.str.trim()) break;
    }
    const prev = out[j] as TextEntry | undefined;
    const cur = out[i] as TextEntry;
    if (!prev || isMarker(prev) || isMarker(cur)) continue;
    const kept = prev.str.trimEnd();
    if (!kept.endsWith(mark)) continue;
    const [first = "", ...rest] = [...cur.str];
    if (!first.trim()) continue;
    out[j] = { ...prev, str: kept.slice(0, -mark.length) + prev.str.slice(kept.length) };
    out[i] = { ...cur, str: first + mark + rest.join("") };
    changed = true;
  }
  /**
   * W-1181: an item that now holds a named glyph pdf.js left out after a letter (inside it, or
   * at its end, which ends with the name's text) is as wide as with that glyph's advance.
   */
  function grow(e: TextEntry): TextEntry {
    if (!grows.length || isMarker(e) || !e.str.trim()) return e;
    const t = e.transform as number[];
    if (Math.abs(t[1] ?? 0) > 1e-6 || Math.abs(t[2] ?? 0) > 1e-6) return e;
    const [, , , , ex = 0, ey = 0] = t;
    const right = ex + (Number(e.width) || 0);
    let w = 0;
    for (const g of grows) {
      if (g.done || Math.abs(g.y - ey) >= 0.01) continue;
      const atEnd = Math.abs(g.x - right) < 0.01 && e.str.endsWith(g.text);
      if (!atEnd && !(g.x > ex + 0.01 && g.x < right - 0.01)) continue;
      g.done = true;
      w += g.w;
    }
    if (!w) return e;
    changed = true;
    return { ...e, width: (Number(e.width) || 0) + w };
  }
  function placeItem(e: TextEntry): TextEntry {
    if (isMarker(e)) return e;
    const t = e.transform as number[];
    const [, , , , ex = 0, ey = 0] = t;
    let fix: { dx: number; dy: number; hyphen?: [number, number]; widen?: number } | undefined;
    if (!e.str.trim()) {
      if (last && Math.abs(last.x - ex) < 0.01 && Math.abs(last.y - ey) < 0.01) fix = last;
    } else {
      const ch = e.str.trim().charAt(0);
      // W-1915: a right-to-left item is drawn from its end, often in letter forms the text no
      // longer has, so its place alone tells it.
      const rtl = e.dir === "rtl";
      fix = moves.find(
        (f) => Math.abs(f.x - ex) < 0.01 && Math.abs(f.y - ey) < 0.01 && (rtl || f.ch === ch),
      );
    }
    // (an item that starts earlier, with named glyphs, ends where it ended plus the lost advance)
    const shift = fix ? fix.dx + (fix.widen ?? 0) : 0;
    last = fix ? { x: ex + (Number(e.width) || 0), y: ey, dx: shift, dy: fix.dy } : undefined;
    const grown = grow(e);
    if (!fix) return grown;
    changed = true;
    const transform = [...t];
    transform[4] = ex + fix.dx;
    transform[5] = ey + fix.dy;
    const wide = Number((grown as { width?: number }).width) || 0;
    if (fix.widen) return { ...grown, transform, width: wide + fix.widen } as TextEntry;
    if (!fix.hyphen) return { ...grown, transform };
    // A soft hyphen drawn with a width is a visible hyphen: the item starts with it.
    transform[4] -= fix.hyphen[0];
    transform[5] -= fix.hyphen[1];
    const width = (Number(e.width) || 0) + Math.hypot(fix.hyphen[0], fix.hyphen[1]);
    return { ...e, str: `-${e.str}`, transform, width };
  }
  if (!changed) return items;
  // A space pdf.js put in the gap a lost hyphen left is no space: the moved item after it now
  // starts inside it.
  for (let i = 0; i < out.length; i++) {
    const s = out[i] as TextEntry;
    if (isMarker(s) || s.str.trim() || s === items[i]) continue;
    let j = i + 1;
    while (j < out.length && isMarker(out[j] as TextEntry)) j++;
    const n = out[j] as TextEntry | undefined;
    if (!n || isMarker(n) || n === items[j] || !n.str.startsWith("-")) continue;
    const [, , , , sx = 0, sy = 0] = s.transform as number[];
    const [, , , , nx = 0, ny = 0] = n.transform as number[];
    if (Math.abs(sy - ny) < 0.01 && nx < sx + (Number(s.width) || 0)) out[i] = { ...s, str: "" };
  }
  return out;
}

/**
 * W-1710, W-1785: the text of one drawing operation, a missing glyph as a space. W-2290: a glyph read as
 * another text counts as that text, as in the page's items, or its script is not found in them.
 */
export function drawnText(
  glyphs: ReadonlyArray<object | number | null | undefined>,
  names?: ReadonlyMap<object, string>,
): string {
  let text = "";
  for (const g of glyphs)
    if (typeof g !== "number")
      text += (g && names?.get(g)) ?? (g as { unicode?: string } | null)?.unicode ?? " ";
  return text;
}

/** Follows the graphics state through the operator list to place every image drawn. */
function readImages(
  pdfjs: Pdfjs,
  ops: { fnArray: number[]; argsArray: unknown[] },
  vt: Matrix,
  /** S16: collects the pixel data of inline images, which have no object id. */
  inlineData?: Map<string, unknown>,
  /** W-133 (text): collects where each run of text starts and whether the clip hides it. */
  textOrigins?: TextOrigin[],
  draws?: ScriptPair[],
  /** W-2062: collects the opaque shapes painted over text, and what is drawn after them. */
  painting?: Painting,
  /** W-2290: the glyphs read as another text, which the text items now hold. */
  names?: Map<object, string>,
  lowered?: LoweredDigits[],
  fonts?: PDFPageProxy["commonObjs"],
): RawImage[] {
  const OPS = pdfjs.OPS;
  const images: RawImage[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  // W-133 (text): the text matrix and line matrix, enough to place where a run starts.
  let tm: Matrix = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix = [1, 0, 0, 1, 0, 0];
  let leading = 0;
  // W-133 (changed in WP-D): the font size, so a run is tested by the height of its glyphs.
  let fontSize = 0;
  // Track explicit placement separately from a left anchor recovered after a previous show.
  let placed = false;
  const moveTo = (tx: number, ty: number) => {
    tlm = multiply(tlm, [1, 0, 0, 1, tx, ty]);
    tm = tlm;
    placed = true;
  };
  let font = "";
  // W-1784: the fill colour and text render mode in force.
  let fill = "#000000";
  let mode = 0;
  // W-1784: a blend mode, soft mask or transfer function in force: white may not show as white.
  let blend = { mode: false, mask: false, transfer: false };
  const blended = () => blend.mode || blend.mask || blend.transfer;
  // W-2062: the fill's opacity, whether a group around the drawing is seen through, and the
  // marked content open (a layer, "OC", may be switched off).
  let alpha = 1;
  let veiled = false;
  const marked: boolean[] = [];
  let order = 0;
  let previousDraw: ScriptDraw | undefined;
  const pen = lowered && textPen(OPS);
  let priorPaint: PositionedDigitDraw | undefined;
  let pendingDigit: LoweredDigits | undefined;
  let priorPaintCtm: Matrix | undefined;
  let priorPaintDerived = false;
  let advanceFontKnown = true;
  let advancePositionKnown = true;
  let digitFormDepth = 0;
  let digitScopeSafe = true;
  let digitLeadingKnown = true;
  let digitPositionKnown = true;
  const digitState = () => ({ font, fontSize, fill, mode, alpha, veiled, blend, leading, tm, tlm });
  const enterDigitScope = () => {
    if (!lowered) return;
    digitFormDepth++;
    priorPaint = undefined;
    pendingDigit = undefined;
    return digitState();
  };
  const recordDigits = (glyphs: unknown, m: Matrix, eligible: boolean) => {
    if (!lowered || !pen || digitFormDepth || !digitScopeSafe) return;
    const advance =
      !placed &&
      advancePositionKnown &&
      advanceFontKnown &&
      priorPaint?.font === font &&
      priorPaintCtm === ctm
        ? digitDrawAdvance(priorPaint, fonts)
        : undefined;
    const x = placed ? m[4] : (priorPaint?.m[4] ?? NaN) + (advance ?? NaN);
    const draw =
      eligible &&
      Number.isFinite(x) &&
      (placed || pen.metrics().advanceScale > 0) &&
      digitPositionKnown &&
      mode === 0 &&
      opaque() &&
      Array.isArray(glyphs) &&
      m[1] === 0 &&
      m[2] === 0 &&
      m[0] > 0 &&
      m[3] < 0
        ? {
            m: placed ? m : ([m[0], m[1], m[2], m[3], x, m[5]] as Matrix),
            font,
            order,
            clip,
            glyphs,
            metrics: pen.metrics(),
          }
        : undefined;
    if (pendingDigit) {
      const right = placed && draw ? measureDigitDraw(draw, names) : undefined;
      // W-760 cleanup can remove inferred spaces within this draw. Its word gaps
      // account for both character spacing and TJ moves.
      const tracking =
        right && draw
          ? trackingDraw(draw.glyphs, draw.metrics.tc / draw.metrics.size, names)
          : undefined;
      const trackedText =
        right && tracking ? closeTracking([{ str: right.text }], [tracking])[0]?.str : undefined;
      lowered.push({
        ...pendingDigit,
        right: right &&
          draw && {
            ...right,
            // pdf.js stops at the last glyph width, before its character spacing.
            inkEnd: right.inkEnd - draw.metrics.tc * draw.metrics.th * draw.m[0],
            text: right.text.slice(0, LOWERED_CONTEXT),
            fullText: right.text,
            trackedText,
          },
      });
      pendingDigit = undefined;
    }
    if (placed && priorPaint && draw && glyphsAreLowered(priorPaint, draw)) {
      const digit = measureDigitDraw(draw, names);
      if (digit && /^\d+\s*$/u.test(digit.text)) {
        const left = measureDigitDraw(priorPaint, names);
        if (left && isLoweredDigitDraw(left, digit)) {
          const leftLength = left.text.length;
          left.text = left.text.slice(-LOWERED_CONTEXT);
          digit.text = digit.text.slice(0, LOWERED_CONTEXT);
          pendingDigit = { left, leftLength, digit };
        }
      }
    }
    priorPaint = draw;
    priorPaintCtm = ctm;
    priorPaintDerived = !placed;
  };

  const spellRun = (glyphs: unknown) => {
    let text = "";
    if (Array.isArray(glyphs))
      for (const g of glyphs as GlyphOrMove[]) if (typeof g !== "number") text += g?.unicode ?? "";
    return text;
  };
  const shown = (glyphs?: unknown) => {
    // W-1784: a run that follows on from a white one without a move: more white text, or ink.
    const last = textOrigins?.at(-1);
    if (!placed && last?.paper) {
      if (mode === 0 && !blended() && PAPER_FILL.test(fill))
        last.paperText = `${last.paperText ?? ""}${spellRun(glyphs)}`;
      else last.inked = true;
    }
    if (textOrigins && (placed || draws)) {
      const m = multiply(vt, multiply(ctm, tm));
      const [x, y] = apply(m, 0, 0);
      const top = apply(m, 0, fontSize)[1];
      const out = clip !== undefined && outsideClip(clip, x, y, top);
      const paper = mode === 0 && !blended() && PAPER_FILL.test(fill);
      recordDigits(glyphs, m, !out && !paper);
      if (placed)
        textOrigins.push({
          x,
          y,
          top,
          out,
          order,
          ...(mode === 3 || mode === 7 ? { unseen: true } : {}),
          ...(out ? { clip } : {}),
          ...(!out && clip && m[1] === 0 && m[2] === 0 && belowClip(clip.y1, y, y - top)
            ? { past: true }
            : {}),
          ...(!out && clip && m[1] === 0 && m[2] === 0 && lowBand(clip, y, y - top)
            ? { band: clip }
            : {}),
          ...(paper ? { paper, paperText: spellRun(glyphs) } : {}),
          ...(font ? { font } : {}),
        });
      if (draws) {
        const level =
          (!placed || !out) &&
          font &&
          Array.isArray(glyphs) &&
          m[1] === 0 &&
          m[2] === 0 &&
          m[0] > 0 &&
          top < y;
        const short = level && (glyphs as unknown[]).length <= 15;
        const spell = () => drawnText(glyphs as GlyphOrMove[], names);
        // Only retain adjacent draws across a change in size and baseline.
        // An ineligible draw still breaks adjacency. W-1785: the second draw of a pair may be
        // long (a script, then the line's words at full size); only a short one starts a pair.
        const pairs =
          level &&
          placed &&
          previousDraw?.font === font &&
          previousDraw.size !== y - top &&
          previousDraw.y !== y;
        if (pairs && previousDraw)
          draws.push([previousDraw, { text: spell(), font, y, size: y - top, x }]);
        if (short) {
          const next = { text: spell(), font, y, size: y - top };
          previousDraw = placed ? { ...next, x } : next;
        } else previousDraw = undefined;
      }
    }
    placed = false;
  };
  // W-133: the clip's bounding box on the page (y down), and whether it is exactly that box.
  let clip: Clip | undefined;
  let clipNext = false;
  const stack: Array<{
    ctm: Matrix;
    clip: Clip | undefined;
    fill?: string;
    mode?: number;
    blend?: typeof blend;
    font?: string;
    fontSize?: number;
    alpha?: number;
    veiled?: boolean;
    digitScopeSafe?: boolean;
    digitLeadingKnown?: boolean;
    digitLeading?: number;
    digitState?: ReturnType<typeof digitState>;
  }> = [];
  let inline = 0;
  // W-2062: whether what is painted now hides what lies under it.
  const opaque = () => alpha === 1 && !veiled && !blended() && !marked.includes(true);
  const add = (id: string, m: Matrix, pixelWidth: number, pixelHeight: number, mask?: boolean) => {
    const d = multiply(vt, m);
    const full = unitSquareBox(d);
    const image: RawImage = {
      id,
      box: full,
      pixelWidth,
      pixelHeight,
      mask: mask || undefined,
    };
    // W-1674: a white stencil underneath a coloured one can be a complete drawing.
    if (mask && opaque() && fill.startsWith("#")) image.maskFill = fill;
    const axes = axesOnPage(d);
    if (axes === "slanted") image.slanted = true;
    else if (axes) image.orient = axes;
    if (clip) clipImage(image, d, clip);
    images.push(image);
    if (painting?.covers.length) painting.pictures.push({ box: image.box, order });
    if (painting && !mask && opaque() && spansPage(image.box, painting.page)) painting.scan = order;
  };
  const clipBy = (next: Clip) => {
    clip = clip ? meetClips(clip, next) : next;
  };
  const clipToBox = (bbox: ArrayLike<number> | null | undefined, m: Matrix) => {
    if (!bbox || bbox.length < 4) return;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(bbox);
    const c = rectClip(multiply(vt, m), [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]);
    if (c) clipBy(c);
  };
  // W-2062: a filled shape: a cover when it is an opaque rectangle over the page and its text.
  const FILLS = new Set<number>([
    OPS.fill,
    OPS.eoFill,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ]);
  const paint = (args: unknown[] | null, to: Painting, origins: TextOrigin[]) => {
    if (!FILLS.has(Number(args?.[0]))) return;
    const pattern = fill === PATTERN_COLOUR;
    const shows = opaque() && (!clip || clip.rect);
    const solid = shows && !pattern;
    if (!shows && !to.covers.length) return;
    const m = multiply(vt, ctm);
    const bounds = boundsClip(args?.[2] as ArrayLike<number> | null, m);
    const c = bounds && (clip ? meetClips(bounds, clip) : bounds);
    if (!c || c.x1 <= c.x0 || c.y1 <= c.y0) return;
    const box = { x: c.x0, y: c.y0, width: c.x1 - c.x0, height: c.y1 - c.y0 };
    if (shows && pattern && spansPage(box, to.page)) to.scan = order;
    if (
      solid &&
      spansPage(box, to.page) &&
      pathClip(args, m)?.rect &&
      origins.some((o) => o.x >= c.x0 - 1 && o.x <= c.x1 && o.y >= c.y0 && o.y <= c.y1 + 1)
    )
      to.covers.push({ box, order });
    else if (to.covers.some((o) => boxesMeet(o.box, box))) to.shapes.push({ box, order });
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as unknown[] | null;
    order = i;
    pen?.follow(fn as number, args ?? []);
    switch (fn) {
      case OPS.beginMarkedContent:
      case OPS.beginMarkedContentProps:
        marked.push(args?.[0] === "OC");
        break;
      case OPS.endMarkedContent:
        marked.pop();
        break;
      case OPS.save:
        stack.push({
          ctm,
          clip,
          fill,
          mode,
          blend,
          font,
          fontSize,
          alpha,
          veiled,
          digitScopeSafe,
          digitLeadingKnown,
          digitLeading: leading,
        });
        break;
      case OPS.restore: {
        // Graphics restore can rewind the text pen. Wait for a new absolute origin.
        advancePositionKnown = false;
        if (priorPaintDerived) priorPaint = undefined;
        const top = stack.pop();
        if (top) ({ ctm, clip } = top);
        if (top?.fill !== undefined) fill = top.fill;
        if (top?.mode !== undefined) mode = top.mode;
        if (top?.blend !== undefined) blend = top.blend;
        // The font is graphics state too: a form that sets its own leaves the page's in force.
        if (top?.font !== undefined) font = top.font;
        if (top?.fontSize !== undefined) fontSize = top.fontSize;
        if (top?.alpha !== undefined) alpha = top.alpha;
        if (top?.digitScopeSafe !== undefined) digitScopeSafe = top.digitScopeSafe;
        if (top?.digitLeadingKnown !== undefined)
          digitLeadingKnown = top.digitLeadingKnown && leading === top.digitLeading;
        clipNext = false;
        break;
      }
      case OPS.setFillRGBColor:
        if (typeof args?.[0] === "string") fill = args[0];
        break;
      case OPS.setFillColorN:
        fill = PATTERN_COLOUR;
        break;
      case OPS.setTextRenderingMode:
        mode = Number(args?.[0]) || 0;
        break;
      case OPS.setGState:
        // W-1784: a blend mode other than normal, a soft mask or a transfer function.
        for (const [key, value] of (args?.[0] ?? []) as Array<[string, unknown]>) {
          if (key === "BM") blend = { ...blend, mode: value !== "source-over" };
          else if (key === "SMask") blend = { ...blend, mask: value !== false };
          else if (key === "TR") blend = { ...blend, transfer: value != null };
          else if (key === "ca") alpha = Number(value);
          // The text pen does not track fonts set through graphics state.
          else if (key === "Font" && lowered) {
            advanceFontKnown = false;
            if (priorPaintDerived) priorPaint = undefined;
          }
        }
        break;
      case OPS.transform:
        ctm = multiply(ctm, Array.from(args as number[]) as Matrix);
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipNext = true;
        break;
      case OPS.constructPath: {
        // A clip (W n) comes as clip, then the path it applies to.
        if (painting && textOrigins?.length) paint(args, painting, textOrigins);
        if (!clipNext) break;
        clipNext = false;
        const path = pathClip(args, multiply(vt, ctm));
        if (path) clipBy(path);
        break;
      }
      case OPS.paintFormXObjectBegin: {
        stack.push({ ctm, clip, digitState: enterDigitScope() });
        const matrix = args?.[0] as ArrayLike<number> | null;
        if (matrix) ctm = multiply(ctm, Array.from(matrix) as Matrix);
        // The form's bounding box clips what it draws.
        clipToBox(args?.[1] as ArrayLike<number> | null | undefined, ctm);
        break;
      }
      case OPS.beginGroup: {
        // W-280: a form that is a transparency group comes as beginGroup, which carries the
        // form's bounding box (its paintFormXObjectBegin then has none). The box clips the
        // group as it does any form.
        stack.push({ ctm, clip, alpha, veiled, digitState: enterDigitScope() });
        // W-2062: what is drawn in the group is seen through as the group is.
        veiled ||= alpha !== 1 || blended();
        alpha = 1;
        const group = args?.[0] as
          | { matrix?: ArrayLike<number> | null; bbox?: ArrayLike<number> | null }
          | undefined;
        const m = group?.matrix ? multiply(ctm, Array.from(group.matrix) as Matrix) : ctm;
        clipToBox(group?.bbox, m);
        break;
      }
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd: {
        const top = stack.pop();
        if (top) ({ ctm, clip } = top);
        if (top?.alpha !== undefined) alpha = top.alpha;
        if (top?.veiled !== undefined) veiled = top.veiled;
        // The image pass does not restore all text and fill state at a form boundary.
        if (top?.digitState) {
          const saved = top.digitState;
          digitFormDepth--;
          digitLeadingKnown &&= leading === saved.leading;
          digitPositionKnown &&= tm === saved.tm && tlm === saved.tlm;
          digitScopeSafe &&=
            font === saved.font &&
            fontSize === saved.fontSize &&
            fill === saved.fill &&
            mode === saved.mode &&
            alpha === saved.alpha &&
            veiled === saved.veiled &&
            blend === saved.blend;
        }
        break;
      }
      case OPS.endText:
        priorPaintCtm = undefined;
        break;
      case OPS.beginText:
        advancePositionKnown = true;
        if (!digitFormDepth) digitPositionKnown = true;
        tm = tlm = [1, 0, 0, 1, 0, 0];
        placed = true;
        break;
      case OPS.setTextMatrix: {
        advancePositionKnown = true;
        if (!digitFormDepth) digitPositionKnown = true;
        const m = (args?.[0] && typeof args[0] === "object" ? args[0] : args) as ArrayLike<number>;
        tm = tlm = Array.from(m).slice(0, 6) as Matrix;
        placed = true;
        break;
      }
      case OPS.moveText:
        moveTo(Number(args?.[0]) || 0, Number(args?.[1]) || 0);
        break;
      case OPS.setLeadingMoveText:
        if (!digitFormDepth) digitLeadingKnown = true;
        leading = -(Number(args?.[1]) || 0);
        moveTo(Number(args?.[0]) || 0, Number(args?.[1]) || 0);
        break;
      case OPS.setLeading:
        if (!digitFormDepth) digitLeadingKnown = true;
        leading = Number(args?.[0]) || 0;
        break;
      case OPS.setFont:
        font = String(args?.[0] ?? "");
        fontSize = Number(args?.[1]) || 0;
        break;
      case OPS.nextLine:
        digitPositionKnown &&= digitLeadingKnown;
        moveTo(0, -leading);
        break;
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:
        digitPositionKnown &&= digitLeadingKnown;
        moveTo(0, -leading);
        shown();
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        shown(args?.[0]);
        break;
      case OPS.paintImageXObject:
        add(String(args?.[0]), ctm, Number(args?.[1]), Number(args?.[2]));
        break;
      case OPS.paintInlineImageXObject: {
        const img = args?.[0] as { width: number; height: number };
        inlineData?.set(`inline-${inline}`, img);
        add(`inline-${inline++}`, ctm, img.width, img.height);
        break;
      }
      case OPS.paintImageMaskXObject: {
        const img = args?.[0] as { width: number; height: number; data?: string };
        add(img.data ?? `mask-${inline++}`, ctm, img.width, img.height, true);
        break;
      }
      case OPS.paintImageMaskXObjectGroup:
        for (const img of (args?.[0] ?? []) as Array<{
          width: number;
          height: number;
          transform: Matrix;
        }>) {
          add(`mask-${inline++}`, multiply(ctm, img.transform), img.width, img.height, true);
        }
        break;
      case OPS.paintInlineImageXObjectGroup: {
        const img = args?.[0] as { width: number; height: number };
        for (const part of (args?.[1] ?? []) as Array<{ transform: Matrix }>) {
          add(`inline-${inline++}`, multiply(ctm, part.transform), img.width, img.height);
        }
        break;
      }
      case OPS.paintImageXObjectRepeat: {
        const [id, sx, sy, positions] = args as [string, number, number, number[]];
        for (let p = 0; p + 1 < positions.length; p += 2) {
          const m: Matrix = [sx, 0, 0, sy, positions[p] ?? 0, positions[p + 1] ?? 0];
          add(String(id), multiply(ctm, m), 0, 0);
        }
        break;
      }
    }
  }
  if (pendingDigit) lowered?.push(pendingDigit);
  if (lowered && painting?.covers.length) {
    for (let i = lowered.length - 1; i >= 0; i--) {
      const digit = lowered[i]?.digit;
      if (!digit || digit.order === undefined) continue;
      const order = digit.order;
      const box = {
        x: digit.x,
        y: digit.y - digit.size,
        width: digit.inkEnd - digit.x,
        height: digit.size,
      };
      if (painting.covers.some((cover) => cover.order > order && boxesMeet(cover.box, box)))
        lowered.splice(i, 1);
    }
  }
  return images;
}

/** W-133 (text): where a run of text starts on the page (y down), and whether that point lies
 * outside the clip, so the page does not show it. */
interface TextOrigin {
  x: number;
  y: number;
  /** Where the top of its em box lies (y down): the glyphs stand between it and `y`. */
  top: number;
  out: boolean;
  /** W-2062: its place in the page's drawing, and whether it is drawn unseen (an OCR layer). */
  order: number;
  unseen?: boolean;
  /** The clip that hides it. */
  clip?: Clip;
  /** W-2147: near enough to its clip to be kept, but none of its letters show. */
  past?: boolean;
  /** W-2368: its clip, a band lower than the type, over all but the tops of its letters. */
  band?: Clip;
  /** W-1784: filled in white, with no stroke (render mode 0): ink only on a painted ground. */
  paper?: boolean;
  /** W-1784: the white run's text, and whether a run in ink follows it without a move. */
  paperText?: string;
  inked?: boolean;
  /** The font it is drawn in (pdf.js's name, as its text items carry). */
  font?: string;
}

/**
 * W-2062: the share of the page that a shape covers to begin the page anew. A band or a box may
 * hide text by accident (a web page's fixed bar, printed over the article), and that text stays.
 */
const COVER_PAGE_SHARE = 0.9;
const spansPage = (b: Box, page: { width: number; height: number }) =>
  Math.max(0, Math.min(b.x + b.width, page.width) - Math.max(b.x, 0)) *
    Math.max(0, Math.min(b.y + b.height, page.height) - Math.max(b.y, 0)) >=
  COVER_PAGE_SHARE * page.width * page.height;

const boxesMeet = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** W-2062: the opaque shapes painted over text, and the shapes and pictures drawn after one. */
interface Painting {
  page: { width: number; height: number };
  covers: Cover[];
  shapes: Cover[];
  pictures: Cover[];
  /** W-2127: the last picture or pattern painted over the whole page: its place in the drawing. */
  scan?: number;
}

/** W-2127: whether everything drawn in a font lies under a picture or pattern of the whole page. */
function underScan(font: string, origins: TextOrigin[], scan: number | undefined): boolean {
  if (scan === undefined) return false;
  const own = origins.filter((o) => o.font === font);
  return own.length > 0 && own.every((o) => o.order < scan);
}

/**
 * W-2062: drops the text an opaque shape hides: a designer's old title under a coloured area. An
 * OCR layer is unseen anyway and stays, and so does text whose words the page shows by other means.
 */
function dropCoveredText(
  text: TextContent,
  vt: Matrix,
  origins: TextOrigin[],
  painting: Painting,
): Array<{ rule: string; kind: string; text: string; size?: number }> {
  const dropped: Array<{ rule: string; kind: string; text: string; size?: number }> = [];
  const { covers, shapes, pictures } = painting;
  if (!covers.length) return dropped;
  const starts = text.items.flatMap((e) => {
    if ("type" in e || !e.str.trim()) return [];
    const [, , , , x, y] = multiply(vt, e.transform as Matrix);
    return [{ x, y }];
  });
  const hidden = new Set<unknown>();
  let next = 0;
  for (const e of text.items) {
    if ("type" in e || !e.str) continue;
    const start = e.str.trim() ? next++ : -1;
    const m = multiply(vt, e.transform as Matrix);
    if (m[0] <= 0 || Math.abs(m[1]) + Math.abs(m[2]) > 1e-6 * m[0]) continue;
    const size = Math.hypot(m[2], m[3]);
    const at = { x: m[4], y: m[5], width: e.width * Math.abs(vt[0]), size };
    if (!paintedOver(at, origins, covers, shapes, pictures, starts, start)) continue;
    hidden.add(e);
    if (e.str.trim()) dropped.push({ rule: "W-2062", kind: "painted-over", text: e.str, size });
  }
  // A passage under a page's artwork is a slip of the layout, and the text is wanted.
  if (holdsSentence(dropped.map((d) => d.text).join(" "))) return [];
  text.items = text.items.filter((e) => !hidden.has(e));
  return dropped;
}

/** W-133 (changed in WP-D): a run is outside the clip when its start lies left or right of it,
 * or when its glyphs, from the baseline `y` up to the em box's `top`, miss it. A clip set to the
 * line box (a browser's print clips each line) may end above the baseline: the baseline alone
 * then lies outside, but the glyphs show. */
export const outsideClip = (c: Clip, x: number, y: number, top = y) =>
  x < c.x0 - 1 || x > c.x1 + 1 || Math.max(y, top) < c.y0 - 1 || Math.min(y, top) > c.y1 + 1;

/** W-2060: the share of a line's width inside its clip that makes it a line the page shows. */
const SHOWN_LINE_SHARE = 0.5;

/**
 * W-2060: a level entry that starts left of its clip and runs into it: most of its width shows,
 * so it is on the page (a list's marker hanging just past the edge, with its line after it).
 */
export const runsIntoClip = (c: Clip, x: number, y: number, top: number, width: number) =>
  width > 0 &&
  x < c.x0 &&
  !outsideClip(c, c.x0, y, top) &&
  // No more than its first letters hang out: a cell's text cut in print starts further off.
  c.x0 - x <= y - top &&
  Math.min(x + width, c.x1) - c.x0 >= SHOWN_LINE_SHARE * width;

/**
 * W-2368: which of the runs beside an entry it may be a part of. Where one in its own font starts
 * before it on its very baseline, a run in another font and off that baseline (a formula's hidden
 * sign, just beside the line) is none of them.
 */
function ownRuns(runs: TextOrigin[], font: string, x: number, y: number): TextOrigin[] {
  const level = (o: TextOrigin) => Math.abs(o.y - y) <= SAME_LINE;
  if (!runs.some((o) => level(o) && o.font === font && o.x <= x + 1)) return runs;
  return runs.filter((o) => level(o) || o.font === font);
}

/** W-2368: how far over the baseline (ems) a band of clip ends that shows only letters' tops. */
const BAND_FOOT_EM = 0.6;

/** W-2368: whether a clip is lower than the type and ends near the tops of its letters or above. */
const lowBand = (c: Clip, y: number, size: number): boolean =>
  size > 0 && c.y1 - c.y0 < size && belowClip(c.y1, y, size, BAND_FOOT_EM);

/**
 * W-2368: a formula pasted under a clip shaped for another one shows none of its signs, though
 * the empty top of a sign's em box may reach into the clip. Such a sign is out when the same band
 * hides another in its font.
 */
function hideByBand(origins: TextOrigin[]): TextOrigin[] {
  if (!origins.some((o) => o.band)) return origins;
  const same = (a: Clip, b: Clip) =>
    Math.abs(a.y0 - b.y0) <= SAME_LINE && Math.abs(a.y1 - b.y1) <= SAME_LINE;
  return origins.map((o) => {
    const { band } = o;
    if (!band || !origins.some((p) => p.out && p.font === o.font && p.clip && same(p.clip, band)))
      return o;
    return { ...o, out: true, clip: band };
  });
}

/**
 * W-133 (text, changed in WP-G): drops the text the clip hides. A form XObject's bounding box
 * clips what the form draws: a figure pasted from another PDF (a whole manuscript page cut down
 * to its picture) carries that page's text, which the reader never sees. An entry is dropped when
 * it starts where a hidden run starts and no shown run starts there too.
 */
function dropClippedText(
  text: TextContent,
  vt: Matrix,
  drawn: TextOrigin[],
): Array<{ rule: string; text: string; size?: number }> {
  // W-150: what is left out goes in the drop ledger.
  const dropped: Array<{ rule: string; text: string; size?: number }> = [];
  if (!drawn.some((o) => o.out)) return dropped;
  const origins = hideByBand(drawn);
  // W-282: an entry is matched to the runs starting nearest its own start (within a point);
  // a shown run there wins, so only text hidden every time it is drawn is dropped. A hidden
  // copy of a line set a point or so off the shown one (a pasted page's caption over the page's
  // own) is matched to itself, not to the shown line.
  const key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`;
  const cells = new Map<string, TextOrigin[]>();
  for (const o of origins) {
    const k = key(o.x, o.y);
    const list = cells.get(k);
    if (list) list.push(o);
    else cells.set(k, [o]);
  }
  const near = (x: number, y: number): TextOrigin[] | undefined => {
    const found: Array<{ o: TextOrigin; d: number }> = [];
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1])
        for (const o of cells.get(key(x + dx, y + dy)) ?? []) {
          const d = Math.max(Math.abs(o.x - x), Math.abs(o.y - y));
          if (d <= 1) found.push({ o, d });
        }
    if (!found.length) return undefined;
    const best = Math.min(...found.map((f) => f.d));
    return found.filter((f) => f.d <= best + SAME_POINT).map((f) => f.o);
  };
  const keep = (e: TextContent["items"][number]): boolean => {
    if ("type" in e) return true;
    const m = multiply(vt, e.transform as Matrix);
    const [, , , , x, y] = m;
    // W-2060: a line that starts left of the clip but shows most of its width stays.
    const level = m[0] > 0 && Math.abs(m[1]) + Math.abs(m[2]) < 1e-6 * m[0];
    const width = level ? e.width * Math.abs(vt[0]) : 0;
    const shows = (o: TextOrigin) =>
      !o.out || (!!o.clip && runsIntoClip(o.clip, x, y, y + o.top - o.y, width));
    const shown = (runs: TextOrigin[]) => {
      const at = near(x, y)?.filter((o) => runs.includes(o));
      if (at?.length) return at.some(shows);
      // An entry pdf.js split off further along a run (after a wide space) belongs to the
      // nearest run starting before it on its baseline: hidden when that run is, and when it also
      // lies outside that run's clip.
      let run: TextOrigin | undefined;
      for (const o of runs) if (o.x <= x + 1 && (!run || o.x > run.x)) run = o;
      if (!run?.clip || !outsideClip(run.clip, x, y, y + run.top - run.y)) return true;
      return runsIntoClip(run.clip, x, y, y + run.top - run.y, width);
    };
    const runs = origins.filter((o) => Math.abs(o.y - y) <= 1);
    return shown(runs) || shown(ownRuns(runs, e.fontName, x, y));
  };
  text.items = text.items.filter((e) => {
    if (keep(e)) return true;
    const it = e as { str?: string; transform?: number[] };
    if (it.str?.trim())
      dropped.push({ rule: "W-133", text: it.str, size: Math.abs(it.transform?.[3] ?? 0) });
    return false;
  });
  return joinHyphenDrops(dropped);
}

/**
 * W-2147: the items whose letters all stand past the lower edge of their clip. An item belongs to
 * the runs that start where it does, or, split off a run by pdf.js, to the nearest one before it on
 * its baseline. One of those that shows keeps the item.
 */
function itemsPastClip(items: RawItem[], origins: TextOrigin[]): RawItem[] {
  if (!origins.some((o) => o.past)) return [];
  return items.filter((it) => {
    if (it.dir === "ttb" || it.angle !== 0) return false;
    const before = origins.filter((o) => Math.abs(o.y - it.baseline) <= 1 && o.x <= it.x + 1);
    const start = Math.max(...before.map((o) => o.x));
    const own = before.filter((o) => start - o.x <= 1);
    return own.length > 0 && own.every((o) => o.past);
  });
}

/** W-1784: how far (× the item's size) an inked run of the same item may sit above or below. */
const PAPER_SHIFT_EM = 0.5;

/** W-1784: white punctuation that may lead an item whose other runs are inked. */
const PAPER_LEAD = /^[\p{P}\p{Zs}]+$/u;

/** W-1784: a fill colour a reader cannot tell from white paper. */
const PAPER_FILL = /^#f[a-f0-9]f[a-f0-9]f[a-f0-9]$/i;

/**
 * W-1784: drops the text filled in white (render mode 0) where nothing is painted under it: a
 * vector shape or a picture. Such text shows nothing on the page (typesetters leave white
 * full stops and spacers in formulas), yet would read as characters. An entry goes when every
 * run starting at its start (within a point) is filled in white, and its box meets no painted
 * path or picture. Text in render mode 3 or 7 (an OCR layer over a scan) is never touched;
 * white text on a dark panel or picture stays. Each drop goes in the drop ledger.
 */
function dropPaperText(
  text: TextContent,
  vt: Matrix,
  origins: TextOrigin[],
  painted: Box[],
): Array<{ rule: string; text: string; size?: number }> {
  const dropped: Array<{ rule: string; text: string; size?: number }> = [];
  if (!origins.some((o) => o.paper)) return dropped;
  // A white mark can start where the next formula does: only runs in the item's font count.
  // An inked run of the same item may sit above or below it by a script's offset.
  const byFont = new Map<string, TextOrigin[]>();
  const of = (font: string) => {
    let on = byFont.get(font);
    if (!on) {
      on = origins.filter((o) => o.font === undefined || o.font === font);
      byFont.set(font, on);
    }
    return on;
  };
  const startsAt = (x: number, y: number, font: string) =>
    of(font).filter((o) => Math.abs(o.x - x) <= 1 && Math.abs(o.y - y) <= 1);
  const firstInked = (x: number, y: number, width: number, size: number, font: string) => {
    const shift = Math.max(1, size * PAPER_SHIFT_EM);
    return of(font)
      .filter(
        (o) =>
          !o.paper &&
          o.x >= x - 1 &&
          o.x < x + Math.max(width - 1, 1) &&
          Math.abs(o.y - y) <= shift,
      )
      .sort((a, b) => a.x - b.x)[0];
  };
  // Text in ink is ground too: a dark glyph (a filled circle or box from a symbol font) with
  // white digits on it. It counts when it is at least as big as the white text and covers its
  // middle.
  const glyphs: Array<Box & { size: number }> = [];
  for (const e of text.items) {
    if ("type" in e || !e.str.trim()) continue;
    const m = multiply(vt, e.transform as Matrix);
    const size = Math.hypot(m[2], m[3]);
    const at = startsAt(m[4], m[5], e.fontName);
    if (at.length > 0 && at.every((o) => o.paper)) continue;
    glyphs.push({ x: m[4], y: m[5] - size, width: e.width, height: size * 1.2, size });
  }
  text.items = text.items.filter((e) => {
    if ("type" in e || !e.str) return true;
    const m = multiply(vt, e.transform as Matrix);
    const [, , , , x, y] = m;
    const size = Math.hypot(m[2], m[3]);
    const at = startsAt(x, y, e.fontName);
    if (at.length === 0 || !at.every((o) => o.paper)) return true;
    const inked = firstInked(x, y, e.width, size, e.fontName);
    const box = { x, y: y - size, width: Math.max(e.width, 0.1), height: size * 1.2 };
    const [cx, cy] = [x + box.width / 2, y - size / 2];
    const onGlyph = glyphs.some(
      (g) =>
        g.size >= size && g.x <= cx && cx <= g.x + g.width && g.y <= cy && cy <= g.y + g.height,
    );
    if (onGlyph) return true;
    const under = painted.some(
      (b) =>
        b.x < box.x + box.width &&
        box.x < b.x + b.width &&
        b.y < box.y + box.height &&
        box.y < b.y + b.height,
    );
    if (under) return true;
    // Ink in the same item (a white full stop, then its digits): only a white lead of
    // punctuation goes, and the item stays.
    if (inked || at.some((o) => o.inked)) {
      const lead = at.length === 1 ? at[0]?.paperText : undefined;
      if (lead && PAPER_LEAD.test(lead) && e.str.startsWith(lead) && e.str.length > lead.length) {
        e.str = e.str.slice(lead.length);
        if (lead.trim()) dropped.push({ rule: "W-1784", text: lead, size });
        // The item now starts where its ink does, at the ink's size (a subscript's baseline).
        const t = e.transform as Matrix;
        const upright = !t[1] && !t[2] && !vt[1] && !vt[2] && vt[0] && vt[3];
        if (inked && upright && inked.y > inked.top) {
          const scale = (inked.y - inked.top) / size;
          t[4] += (inked.x - x) / vt[0];
          t[5] += (inked.y - y) / vt[3];
          t[0] *= scale;
          t[3] *= scale;
          if (e.height) e.height *= scale;
        }
      }
      return true;
    }
    if (e.str.trim()) dropped.push({ rule: "W-1784", text: e.str, size });
    return false;
  });
  return dropped;
}

/** W-282: runs starting this close (pt) are drawn at the same point: a fake-bold overprint, or
 * the same text drawn twice, once clipped. */
const SAME_POINT = 0.25;
/** W-2368: how far (points) a run's baseline may be from that of a part of it: rounding only. */
const SAME_LINE = 0.05;

/** W-281: hidden lines that follow on, the first ending in a word cut by a hyphen ("differ-",
 * "ence was …"), go to the ledger as one entry with the word whole, as a reader would read it;
 * the ledger then names the word the page's text layer holds.
 * (Changed in WP-K4.) Only the cut word's end moves up to the first entry; the rest of the
 * next line stays an entry of its own. Joining whole lines made one ledger entry of two or
 * three lines of a pasted page, which the audit reads as a paragraph lost at once. */
export function joinHyphenDrops<T extends { text: string }>(drops: T[]): T[] {
  const out: T[] = [];
  for (const d of drops) {
    const last = out[out.length - 1];
    if (last && /\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(d.text)) {
      const [, end = "", rest = ""] = /^(\S+)\s*([\s\S]*)$/u.exec(d.text) ?? [];
      out[out.length - 1] = { ...last, text: last.text.slice(0, -1) + end };
      if (rest.trim()) out.push({ ...d, text: rest });
    } else out.push(d);
  }
  return out;
}

/** W-133: a clip region on the page (y down): its bounding box, and whether it is exactly
 * that axis-aligned box. */
export interface Clip {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  rect: boolean;
}

function meetClips(a: Clip, b: Clip): Clip {
  return {
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
    rect: a.rect && b.rect,
  };
}

/** A polygon's clip on the page under `m`: its bounding box, a rectangle when its corners are
 * the box's. */
function rectClip(m: Matrix, points: Array<[number, number]>): Clip | undefined {
  const pts = points.map(([x, y]) => apply(m, x, y));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  if (!xs.concat(ys).every(Number.isFinite) || pts.length === 0) return undefined;
  const c = {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
    rect: false,
  };
  const eps = 0.01;
  const near = (a: number, b: number) => Math.abs(a - b) <= eps;
  const corner = (p: [number, number]) =>
    (near(p[0], c.x0) || near(p[0], c.x1)) && (near(p[1], c.y0) || near(p[1], c.y1));
  const corners = new Set(pts.map((p) => `${near(p[0], c.x0) ? 0 : 1}${near(p[1], c.y0) ? 0 : 1}`));
  c.rect = pts.every(corner) && corners.size === 4;
  return c;
}

/** The clip of a constructPath op's path (pdf.js path data: 0 moveTo x y, 1 lineTo x y,
 * 2 curveTo 6 numbers, 3 quadraticCurveTo 4 numbers, 4 closePath), else of its bounds. */
function pathClip(args: unknown[] | null, m: Matrix): Clip | undefined {
  const paths = args?.[1] as ArrayLike<ArrayLike<number>> | ArrayLike<number> | null | undefined;
  const mm = args?.[2] as ArrayLike<number> | null | undefined;
  const data =
    paths && paths.length > 0 && typeof paths[0] !== "number"
      ? (paths as ArrayLike<ArrayLike<number>>)
      : paths
        ? [paths as ArrayLike<number>]
        : [];
  const points: Array<[number, number]> = [];
  let moves = 0;
  let curved = false;
  for (const path of Array.from(data)) {
    const d = Array.from(path);
    for (let k = 0; k < d.length; ) {
      const op = d[k++];
      if (op === 0 || op === 1) {
        if (op === 0) moves++;
        points.push([d[k] ?? 0, d[k + 1] ?? 0]);
        k += 2;
      } else if (op === 2) {
        curved = true;
        k += 6;
      } else if (op === 3) {
        curved = true;
        k += 4;
      } else if (op === 4) {
      } else return boundsClip(mm, m);
    }
  }
  if (curved || moves !== 1 || points.length < 4 || points.length > 5) return boundsClip(mm, m);
  return rectClip(m, points);
}

function boundsClip(mm: ArrayLike<number> | null | undefined, m: Matrix): Clip | undefined {
  if (!mm || mm.length < 4) return undefined;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(mm);
  const c = rectClip(m, [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);
  return c && { ...c, rect: false };
}

/** W-133: an image's box is what the clip leaves of it; where the clip trims it, say how its
 * pixels are cut to match (`crop`), or that they cannot be (`clipShape`). */
function clipImage(image: RawImage, d: Matrix, clip: Clip): void {
  const b = image.box;
  const x0 = Math.max(b.x, clip.x0);
  const y0 = Math.max(b.y, clip.y0);
  const x1 = Math.min(b.x + b.width, clip.x1);
  const y1 = Math.min(b.y + b.height, clip.y1);
  if (x1 <= x0 || y1 <= y0) {
    image.placed = { ...b };
    image.box = { x: b.x, y: b.y, width: 0, height: 0 };
    return;
  }
  // Trimmed by less than a hundredth of a point all round: not clipped.
  const tol = 0.01;
  const trimmed =
    x0 > b.x + tol || y0 > b.y + tol || x1 < b.x + b.width - tol || y1 < b.y + b.height - tol;
  // A shape around the whole image (rounded corners at most) leaves its pixels as they are.
  if (!trimmed) return;
  image.placed = { ...b };
  image.box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  const square = Math.abs(d[1]) + Math.abs(d[2]) <= 1e-6 * (Math.abs(d[0]) + Math.abs(d[3]));
  if (!clip.rect || !square || image.orient || image.slanted) {
    // A shape clip (or an image not drawn upright): the box is its bounds; only the drawing shows it.
    image.clipShape = true;
    return;
  }
  // Unit square (u, v) → page (d0·u + d4, d3·v + d5); pixel rows run from v = 1 down.
  const us = [(x0 - d[4]) / d[0], (x1 - d[4]) / d[0]].sort((p, q) => p - q);
  const vs = [(y0 - d[5]) / d[3], (y1 - d[5]) / d[3]].sort((p, q) => p - q);
  const f = (v: number) => Math.min(1, Math.max(0, v));
  image.crop = [f(us[0] ?? 0), f(1 - (vs[1] ?? 1)), f(us[1] ?? 1), f(1 - (vs[0] ?? 0))];
  image.pixelWidth = Math.max(1, Math.round(image.pixelWidth * (image.crop[2] - image.crop[0])));
  image.pixelHeight = Math.max(1, Math.round(image.pixelHeight * (image.crop[3] - image.crop[1])));
}

/** W-680: a clip edge within this of the page's edge (or past it) is the page's, pt. */
const PAGE_EDGE_TOL = 1;

/** W-860: the colour a pattern or shading paints with (never taken for white). */
const PATTERN_COLOUR = "pattern";

/** W-2080: small paths past the cap are gathered in squares of this side, pt. */
const GATHER_SQUARE_PT = 8;
/** W-2080: most paths a page may hold, the gathered squares and the large paths included. */
const MAX_PATHS_GATHERED = 2 * MAX_PATHS_PER_PAGE;

/**
 * W-114: the bounding box of every painted vector path. Clipping-only paths (endPath) are
 * skipped, and so are fills in white, which are usually backgrounds or masks, not drawing.
 */
export function readPaths(
  pdfjs: Pick<Pdfjs, "OPS">,
  ops: { fnArray: number[]; argsArray: unknown[] },
  vt: Matrix,
  size?: { width: number; height: number },
  /** W-1784: where paint is known to lie but is no path of its own: a shading with no clip
   * paints the page, and past the cap the rest of the drawing is unknown. */
  ground?: Box[],
): PathBox[] {
  const OPS = pdfjs.OPS;
  const page = () => ({
    x: 0,
    y: 0,
    width: size?.width ?? Number.MAX_SAFE_INTEGER,
    height: size?.height ?? Number.MAX_SAFE_INTEGER,
  });
  const paths: PathBox[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let fill = "#000000";
  let stroke = "#000000";
  // W-680: the clip the drawing sets (followed as readImages follows it, W-133). A path is boxed
  // by what the clip leaves of it; one the clip hides whole is not painted. The page's own edge
  // is not a clip here: a drawing that bleeds off the page stays seen as bleeding (W-114).
  let clip: Clip | undefined;
  let clipNext = false;
  const clipBy = (next: Clip) => {
    clip = clip ? meetClips(clip, next) : next;
  };
  const clipToBox = (bbox: ArrayLike<number> | null | undefined, m: Matrix) => {
    if (!bbox || bbox.length < 4) return;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(bbox);
    const c = rectClip(multiply(vt, m), [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]);
    if (c) clipBy(c);
  };
  // W-1784: the stroke's width, for the ground a wide stroke paints (a table's header band
  // drawn as one thick line).
  let lineWidth = 1;
  const stack: Array<{
    ctm: Matrix;
    fill: string;
    stroke: string;
    clip: Clip | undefined;
    lineWidth: number;
  }> = [];
  const STROKES = new Set<number>([OPS.stroke, OPS.closeStroke]);
  const FILLS = new Set<number>([OPS.fill, OPS.eoFill]);
  const BOTH = new Set<number>([
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ]);
  const white = (c: string) => /^#f[a-f0-9]f[a-f0-9]f[a-f0-9]$/i.test(c);
  const paintedBox = (op: number, mm: ArrayLike<number> | null | undefined) => {
    if (!mm || mm.length < 4) return undefined;
    const isStroke = (STROKES.has(op) || BOTH.has(op)) && !white(stroke);
    const isFill = (FILLS.has(op) || BOTH.has(op)) && !white(fill);
    if (!isStroke && !isFill) return undefined;
    const m = multiply(vt, ctm);
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(mm);
    if (![x0, y0, x1, y1].every(Number.isFinite)) return undefined;
    const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    let left = Math.min(...xs);
    let top = Math.min(...ys);
    let right = Math.max(...xs);
    let bottom = Math.max(...ys);
    if (clip) {
      // W-680: what the clip leaves of it (a hairline on the clip's edge still shows). (Changed
      // in WP-AH.) A clip edge on or past the page's edge does not cut: many producers clip
      // the whole page (or a form) to the page box, and that clip must not hide a bleed.
      const W = size?.width ?? Number.POSITIVE_INFINITY;
      const H = size?.height ?? Number.POSITIVE_INFINITY;
      if (clip.x1 < clip.x0 || clip.y1 < clip.y0) return undefined;
      // A path drawn over the whole page is the page's frame or backdrop (W-114 leaves it
      // out), whatever part of it a clip shows: a spread clipped to each half keeps it whole.
      const wholePage =
        left <= PAGE_EDGE_TOL &&
        top <= PAGE_EDGE_TOL &&
        right >= W - PAGE_EDGE_TOL &&
        bottom >= H - PAGE_EDGE_TOL;
      if (wholePage)
        return {
          box: { x: left, y: top, width: right - left, height: bottom - top },
          stroke: isStroke,
          fill: isFill,
        };
      if (clip.x0 > PAGE_EDGE_TOL) left = Math.max(left, clip.x0);
      if (clip.y0 > PAGE_EDGE_TOL) top = Math.max(top, clip.y0);
      if (clip.x1 < W - PAGE_EDGE_TOL) right = Math.min(right, clip.x1);
      if (clip.y1 < H - PAGE_EDGE_TOL) bottom = Math.min(bottom, clip.y1);
      if (right < left || bottom < top) return undefined;
    }
    const box = { x: left, y: top, width: right - left, height: bottom - top };
    const strokeWidth = lineWidth * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    return { box, stroke: isStroke, fill: isFill, ...(isStroke ? { strokeWidth } : {}) };
  };
  // W-860 (new in WP-AQ): the box a shading paints: the clip's, cut to the page.
  const shadedBox = (): PathBox | undefined => {
    if (!clip || clip.x1 <= clip.x0 || clip.y1 <= clip.y0) return undefined;
    const left = Math.max(0, clip.x0);
    const top = Math.max(0, clip.y0);
    const right = Math.min(size?.width ?? Number.POSITIVE_INFINITY, clip.x1);
    const bottom = Math.min(size?.height ?? Number.POSITIVE_INFINITY, clip.y1);
    if (right <= left || bottom <= top) return undefined;
    return {
      box: { x: left, y: top, width: right - left, height: bottom - top },
      stroke: false,
      fill: true,
      shading: true,
    };
  };
  // W-2080: a page of dense plots passes the cap inside its first plot, and the plots after it
  // were never seen: their labels stood as loose text and the drawings were lost. Past the cap
  // a small path widens the box of its square of the page; a larger one is still kept alone.
  const squares = new Map<string, PathBox>();
  const keep = (p: PathBox) => {
    const { x, y, width, height } = p.box;
    if (
      paths.length < MAX_PATHS_PER_PAGE ||
      p.shading ||
      Math.max(width, height) > GATHER_SQUARE_PT
    ) {
      paths.push(p);
      return;
    }
    const at = (v: number) => Math.floor(v / GATHER_SQUARE_PT);
    const key = `${at(x + width / 2)} ${at(y + height / 2)} ${p.fill} ${p.stroke}`;
    const held = squares.get(key);
    if (!held) {
      const box = { x, y, width, height };
      const square = { ...p, box, gathered: true };
      squares.set(key, square);
      paths.push(square);
      return;
    }
    const b = held.box;
    const right = Math.max(b.x + b.width, x + width);
    const bottom = Math.max(b.y + b.height, y + height);
    b.x = Math.min(b.x, x);
    b.y = Math.min(b.y, y);
    b.width = right - b.x;
    b.height = bottom - b.y;
  };
  for (let i = 0; i < ops.fnArray.length && paths.length < MAX_PATHS_GATHERED; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as unknown[] | null;
    switch (fn) {
      case OPS.save:
        stack.push({ ctm, fill, stroke, clip, lineWidth });
        break;
      case OPS.restore: {
        const top = stack.pop();
        if (top) ({ ctm, fill, stroke, clip, lineWidth } = top);
        clipNext = false;
        break;
      }
      case OPS.transform:
        ctm = multiply(ctm, Array.from(args as number[]) as Matrix);
        break;
      case OPS.setLineWidth:
        lineWidth = Number(args?.[0]) || 0;
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipNext = true;
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ctm, fill, stroke, clip, lineWidth });
        const matrix = args?.[0] as ArrayLike<number> | null;
        if (matrix) ctm = multiply(ctm, Array.from(matrix) as Matrix);
        // W-680: the form's bounding box clips what it draws.
        clipToBox(args?.[1] as ArrayLike<number> | null | undefined, ctm);
        break;
      }
      case OPS.beginGroup: {
        // W-680: a transparency group's box clips it, as in readImages (W-280).
        stack.push({ ctm, fill, stroke, clip, lineWidth });
        const group = args?.[0] as
          | { matrix?: ArrayLike<number> | null; bbox?: ArrayLike<number> | null }
          | undefined;
        const m = group?.matrix ? multiply(ctm, Array.from(group.matrix) as Matrix) : ctm;
        clipToBox(group?.bbox, m);
        break;
      }
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd: {
        const top = stack.pop();
        if (top) ({ ctm, fill, stroke, clip, lineWidth } = top);
        break;
      }
      case OPS.setFillRGBColor:
        if (typeof args?.[0] === "string") fill = args[0];
        break;
      case OPS.setStrokeRGBColor:
        if (typeof args?.[0] === "string") stroke = args[0];
        break;
      // W-860 (new in WP-AQ): a pattern colour (a gradient, a tiling) paints; it is not white.
      case OPS.setFillColorN:
        fill = PATTERN_COLOUR;
        break;
      case OPS.setStrokeColorN:
        stroke = PATTERN_COLOUR;
        break;
      case OPS.shadingFill: {
        // W-860: a shading (sh) paints the whole of the clip in force (a chart's bars clipped
        // to their shapes and filled with one gradient). With no clip it paints the page,
        // which is no drawing of its own.
        const box = shadedBox();
        if (box) keep(box);
        else if (!clip) ground?.push(page());
        break;
      }
      case OPS.constructPath: {
        // W-680: a clip (W n) comes as clip, then the path. The path is painted (when it is)
        // under the old clip; the new one holds from then on.
        const clipping = clipNext;
        clipNext = false;
        const box = paintedBox(Number(args?.[0]), args?.[2] as ArrayLike<number> | null);
        if (clipping) {
          const path = pathClip(args, multiply(vt, ctm));
          if (path) clipBy(path);
        }
        if (box) keep(box);
        // W-1784: a stroke paints half its width on each side of its path: a white word on
        // a wide dark line is on ground.
        if (box?.stroke && ground) {
          const m = multiply(vt, ctm);
          const half = (lineWidth * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))) / 2;
          if (half > 0) {
            const b = box.box;
            ground.push({
              x: b.x - half,
              y: b.y - half,
              width: b.width + 2 * half,
              height: b.height + 2 * half,
            });
          }
        }
        break;
      }
    }
  }
  if (paths.length >= MAX_PATHS_GATHERED) ground?.push(page());
  return paths;
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** W-1784: where annotations paint (all but links and popups): their ground is not read, so
 * white text under one stays. */
async function annotationGround(page: PDFPageProxy, viewport: Viewport): Promise<Box[]> {
  const annotations = (await page.getAnnotations({ intent: "display" }).catch(() => [])) as Array<{
    subtype?: string;
    hidden?: boolean;
    rect?: number[];
  }>;
  return annotations
    .filter((a) => a.rect && !a.hidden && a.subtype !== "Link" && a.subtype !== "Popup")
    .map((a) => {
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = a.rect ?? [];
      return rectBox([
        ...viewport.convertToViewportPoint(x1, y1),
        ...viewport.convertToViewportPoint(x2, y2),
      ]);
    });
}

async function readAnnotations(
  page: PDFPageProxy,
  viewport: Viewport,
  resolve: (dest: unknown) => Promise<Destination | undefined>,
): Promise<{ links: PdfLink[]; widgets: BlankWidget[] }> {
  const annotations = (await page.getAnnotations({ intent: "display" }).catch(() => [])) as Array<{
    subtype?: string;
    fieldType?: string;
    checkBox?: boolean;
    radioButton?: boolean;
    fieldValue?: unknown;
    hidden?: boolean;
    rect?: number[];
    url?: string;
    unsafeUrl?: string;
    dest?: unknown;
  }>;
  const links: PdfLink[] = [];
  const widgets: BlankWidget[] = [];
  let blank = true;
  for (const a of annotations) {
    if (!a.rect || a.hidden || (a.subtype !== "Link" && a.subtype !== "Widget")) continue;
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = a.rect;
    const box = rectBox([
      ...viewport.convertToViewportPoint(x1, y1),
      ...viewport.convertToViewportPoint(x2, y2),
    ]);
    if (a.subtype === "Widget") {
      // W-1690: neither export private values nor describe filled controls as blank.
      const kind = a.checkBox
        ? "checkbox"
        : a.radioButton
          ? "radio"
          : a.fieldType === "Tx"
            ? "text"
            : a.fieldType === "Sig"
              ? "signature"
              : undefined;
      if (
        !kind ||
        (a.fieldValue != null &&
          a.fieldValue !== "" &&
          !(a.fieldType === "Btn" && a.fieldValue === "Off"))
      )
        blank = false;
      else if (box.width > 0 && box.height > 0) widgets.push({ kind, box });
      continue;
    }
    const url = a.url ?? a.unsafeUrl;
    if (url) links.push({ box, url });
    else if (a.dest) {
      const target = await resolve(a.dest);
      if (target) links.push({ box, target });
    }
  }
  return { links, widgets: blank ? widgets : [] };
}

async function readMetadata(doc: PDFDocumentProxy): Promise<PdfMetadata> {
  const result: PdfMetadata = { xmp: {} };
  const meta = await doc.getMetadata().catch(() => null);
  if (!meta) return result;
  const info = (meta.info ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  result.title = str(info.Title);
  result.author = str(info.Author);
  result.subject = str(info.Subject);
  result.keywords = str(info.Keywords);
  result.creator = str(info.Creator);
  result.producer = str(info.Producer);
  result.language = str(info.Language);
  result.creationDate = str(info.CreationDate);
  result.modDate = str(info.ModDate);
  if (meta.metadata) {
    for (const [key, value] of meta.metadata as unknown as Iterable<[string, unknown]>) {
      const text = Array.isArray(value) ? value.join("; ") : str(value);
      if (text) result.xmp[key] = text;
    }
  }
  return result;
}

async function readOutline(
  doc: PDFDocumentProxy,
  resolve: (dest: unknown) => Promise<Destination | undefined>,
): Promise<OutlineEntry[]> {
  const outline = await doc.getOutline().catch(() => null);
  if (!outline) return [];
  type Node = (typeof outline)[number];
  const convert = async (node: Node): Promise<OutlineEntry> => ({
    // W-2036: a bookmark made from a heading keeps the marks of the pictures in it.
    title: withoutObjectMarks(node.title)
      .replace(/ +(?=[,;])/gu, "")
      .trim(),
    target: node.dest ? await resolve(node.dest) : undefined,
    url: node.url ?? undefined,
    bold: node.bold || undefined,
    italic: node.italic || undefined,
    children: await Promise.all(node.items.map(convert)),
  });
  return Promise.all(outline.map(convert));
}

/**
 * W-663: a destination point more than half a page width off its page's side names the facing
 * page of a two-page spread (a layout program set the book in spreads: x = −381 on a 381-wide
 * page is the left page's left edge). It moves to that page, at the same height. Returns the
 * page index and the left x on it.
 */
export function facingPage(
  pageIndex: number,
  left: number,
  x0: number,
  x1: number,
  pages: number,
): [number, number] {
  const width = x1 - x0;
  if (!(width > 0)) return [pageIndex, left];
  if (left < x0 - width / 2 && pageIndex > 0) return [pageIndex - 1, left + width];
  if (left > x1 + width / 2 && pageIndex + 1 < pages) return [pageIndex + 1, left - width];
  return [pageIndex, left];
}

/**
 * W-663: a book is set in spreads when its bookmarks point both on their pages and more than half
 * a width off them (right pages and left pages of the spreads). A producer that puts every
 * bookmark at one x off the page (x = −272 on a 453-wide page) points at the page itself.
 * Each point is [left, x0, x1] of an XYZ bookmark.
 */
export function spreadPoints(points: readonly (readonly [number, number, number])[]): boolean {
  const on: number[] = [];
  const off: [number, number][] = [];
  for (const [left, x0, x1] of points) {
    const width = x1 - x0;
    if (!(width > 0)) continue;
    if (left < x0 - width / 2) off.push([left + width - x0, width]);
    else if (left > x1 + width / 2) off.push([left - width - x0, width]);
    else on.push(left - x0);
  }
  // Each point moved to its facing page lands at a margin the on-page bookmarks use (a spread's
  // chapters open at the text's left edge on either page); a stray anchor lands mid-line.
  return (
    on.length > 0 &&
    off.length > 0 &&
    off.every(([x, width]) => on.some((o) => Math.abs(o - x) <= SPREAD_MARGIN * width))
  );
}

/** W-663: how near a moved bookmark lands to an on-page one, as a share of the page width. */
const SPREAD_MARGIN = 0.1;

/** W-663: the outline's XYZ bookmark points, for `spreadPoints`. */
async function outlineSpreads(
  doc: PDFDocumentProxy,
  viewport: (index: number) => Promise<Viewport>,
): Promise<boolean> {
  try {
    const outline = (await doc.getOutline().catch(() => null)) ?? [];
    const points: [number, number, number][] = [];
    const walk = async (nodes: typeof outline) => {
      for (const node of nodes) {
        const explicit =
          typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
        if (
          Array.isArray(explicit) &&
          (explicit[1] as { name?: string } | undefined)?.name === "XYZ" &&
          typeof explicit[2] === "number"
        ) {
          const ref = explicit[0];
          const index =
            typeof ref === "number"
              ? ref
              : await doc.getPageIndex(ref as { num: number; gen: number });
          const [x0 = 0, , x1 = 0] = (await viewport(index)).viewBox;
          points.push([explicit[2], x0, x1]);
        }
        await walk(node.items);
      }
    };
    await walk(outline);
    return spreadPoints(points);
  } catch {
    return false;
  }
}

/** Named or explicit destination → page index and top-left y (W-14). */
async function resolveDestination(
  doc: PDFDocumentProxy,
  dest: unknown,
  viewport: (index: number) => Promise<Viewport>,
  spreads: () => Promise<boolean> = async () => false,
): Promise<Destination | undefined> {
  try {
    const explicit = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(explicit) || explicit.length === 0) return undefined;
    const ref = explicit[0];
    let pageIndex =
      typeof ref === "number" ? ref : await doc.getPageIndex(ref as { num: number; gen: number });
    const kind = (explicit[1] as { name?: string } | undefined)?.name;
    // W-1330: the name is kept, so links naming one destination are told apart from another's.
    const named = typeof dest === "string" && dest ? { name: dest } : {};
    const top =
      kind === "XYZ"
        ? explicit[3]
        : kind === "FitH" || kind === "FitBH"
          ? explicit[2]
          : kind === "FitR"
            ? explicit[5]
            : undefined;
    if (typeof top !== "number") return { pageIndex, ...named };
    let left = kind === "XYZ" && typeof explicit[2] === "number" ? explicit[2] : undefined;
    if (left !== undefined && (await spreads())) {
      const [x0 = 0, , x1 = 0] = (await viewport(pageIndex)).viewBox;
      [pageIndex, left] = facingPage(pageIndex, left, x0, x1, doc.numPages);
    }
    const [x = 0, y = 0] = (await viewport(pageIndex)).convertToViewportPoint(left ?? 0, top);
    return {
      pageIndex,
      y: Math.max(0, y),
      ...(left !== undefined && x > 0 ? { x } : {}),
      ...named,
    };
  } catch {
    return undefined;
  }
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * W-132: how an image drawn under device matrix `m` (y down) faces on the page. Upright, its
 * first row lands on top: x grows with its columns, y with its rows (m = [+, 0, 0, −]); that
 * gives undefined. Mirrored or turned by quarter turns gives the axes as signs; any other angle
 * or a shear gives "slanted".
 */
function axesOnPage(m: Matrix): Orient | "slanted" | undefined {
  const big = Math.max(Math.abs(m[0]), Math.abs(m[1]), Math.abs(m[2]), Math.abs(m[3]));
  if (!(big > 0)) return undefined;
  const sign = (v: number) => (Math.abs(v) <= 1e-6 * big ? 0 : Math.sign(v));
  const o: Orient = [sign(m[0]), sign(m[1]), sign(m[2]), sign(m[3])];
  const square = o[1] === 0 && o[2] === 0 && o[0] !== 0 && o[3] !== 0;
  const quarter = o[0] === 0 && o[3] === 0 && o[1] !== 0 && o[2] !== 0;
  if (!square && !quarter) return "slanted";
  if (square && o[0] > 0 && o[3] < 0) return undefined;
  return o;
}

/** Images are drawn onto the unit square; return its bounding box under `m`. */
function unitSquareBox(m: Matrix): Box {
  const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]];
  const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function rectBox(r: number[]): Box {
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = r;
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}
