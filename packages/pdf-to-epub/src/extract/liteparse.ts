// Optional extractor: LiteParse (`@llamaindex/liteparse-wasm`, PDFium compiled to WebAssembly).
// Not a dependency of this package: install it yourself and import this entry point. See the
// README for its licence caveat (it links resvg 0.44, MPL-2.0).
//
// LiteParse hands over text items already merged into words or phrases, one font each, with
// tight ink boxes; we rebuild the baseline from the box and the font's descent. It gives page
// sizes, labels, web links and image bytes, but no outline, no title or author, and no targets
// for internal links, so by default pdf.js (with its text reading off) supplies those facts and
// LiteParse only the text. `document: "self"` uses LiteParse alone.

import type * as Liteparse from "@llamaindex/liteparse-wasm";
import type {
  DocumentInfo,
  Extractor,
  ExtractorSession,
  FontInfo,
  ImageBytes,
  ItemsPage,
  PdfLink,
  RawImage,
  RawItem,
} from "../types.ts";
import {
  type EngineText,
  fontFor,
  isNode,
  mergedSession,
  nodeWasm,
  type WasmSource,
} from "./engine.ts";
import { type PdfjsOptions, pdfjsExtractor } from "./pdfjs.ts";

export interface LiteparseOptions {
  /** The `.wasm` (bytes, module or URL). Node reads it from the package; browsers fetch it. */
  wasm?: WasmSource;
  /** Where outline, metadata, page sizes, links and images come from (default "pdfjs"). */
  document?: "pdfjs" | "self";
  /** Passed to the pdf.js companion. */
  pdfjs?: PdfjsOptions;
  /** Pages per LiteParse batch (bounds its wasm heap). */
  batchSize?: number;
}

const PACKAGE = "@llamaindex/liteparse-wasm";
let loading: Promise<typeof Liteparse> | undefined;

function load(wasm?: WasmSource): Promise<typeof Liteparse> {
  loading ??= (async () => {
    const lib = await import("@llamaindex/liteparse-wasm");
    const source =
      wasm ?? (isNode() ? await nodeWasm(PACKAGE, "liteparse_wasm_bg.wasm") : undefined);
    await lib.default(source ? { module_or_path: source as Liteparse.InitInput } : undefined);
    return lib;
  })();
  return loading;
}

export function liteparseExtractor(options: LiteparseOptions = {}): Extractor {
  const self = options.document === "self";
  return {
    name: self ? "liteparse-alone" : "liteparse",
    async open(bytes, signal) {
      const lib = await load(options.wasm);
      signal?.throwIfAborted();
      const parser = new lib.LiteParse({
        ocrEnabled: false,
        outputFormat: "json",
        quiet: true,
        // We find running heads ourselves (S5) and need every line to do it.
        keepHeadersFooters: true,
        preserveVerySmallText: true,
        extractTextMetadata: true,
        extractAnnotations: self,
        extractImages: self,
        imageMode: self ? "embed" : "off",
      });
      const batches = await parser.openBatchSession(bytes.slice(), options.batchSize ?? 25);
      const pending = new Map<number, Liteparse.ParsedPage>();
      const images = new Map<string, Liteparse.ExtractedImage>();
      let done = false;
      const release = () => {
        batches.free();
        parser.free();
      };
      const pull = async () => {
        const batch = await batches.nextBatch();
        if (!batch) {
          done = true;
          return;
        }
        for (const p of batch.result.pages) pending.set(p.pageNum - 1, p);
        for (const img of batch.result.images) images.set(`${img.page - 1}/${img.id}`, img);
      };
      const take = async (index: number) => {
        while (!pending.has(index) && !done) await pull();
        const page = pending.get(index);
        pending.delete(index);
        return page;
      };

      if (!self) {
        let companion: ExtractorSession;
        try {
          companion = await pdfjsExtractor({ ...options.pdfjs, text: false }).open(bytes, signal);
        } catch (err) {
          release();
          throw err;
        }
        return mergedSession(
          companion,
          async (page) => {
            const lp = await take(page.index);
            return lp ? readText(lp) : { items: [], fonts: {} };
          },
          release,
        );
      }
      return selfSession(batches.totalPages, take, pull, images, release);
    },
  };
}

function readText(page: Liteparse.ParsedPage): EngineText {
  const fonts: Record<string, FontInfo> = {};
  const items: RawItem[] = [];
  for (const t of page.textItems) {
    if (!t.text) continue;
    const size = t.fontSize ?? t.height;
    // The box is the ink's; its bottom sits at the descent below the baseline.
    const baseline =
      t.fontDescent !== undefined ? t.y + t.height + t.fontDescent : t.y + t.height * 0.8;
    const ascent = t.fontAscent ?? size * 0.8;
    const descent = t.fontDescent ?? -size * 0.2;
    const name = t.fontName ?? "";
    items.push({
      text: t.text,
      x: t.x,
      y: baseline - ascent,
      width: t.width,
      height: ascent - descent,
      baseline,
      size,
      // LiteParse's rotation is clockwise in viewport space; ours is counter-clockwise.
      angle: -(t.rotation ?? 0),
      font: fontFor(fonts, name, t.fontWeight, /italic|oblique/i.test(name) || undefined),
      dir: "ltr",
    });
  }
  return { items, fonts };
}

async function selfSession(
  pageCount: number,
  take: (index: number) => Promise<Liteparse.ParsedPage | undefined>,
  pull: () => Promise<void>,
  images: Map<string, Liteparse.ExtractedImage>,
  release: () => void,
): Promise<ExtractorSession> {
  // Labels are known per page as batches arrive; the first batch tells whether there are any.
  await pull();
  const first = await take(0);
  const labels: string[] = [];
  const info: DocumentInfo = { pageCount, metadata: { xmp: {} }, outline: [], marked: false };
  if (first?.pageLabel) info.pageLabels = labels;
  const toPage = (p: Liteparse.ParsedPage): ItemsPage => {
    const index = p.pageNum - 1;
    if (p.pageLabel) labels[index] = p.pageLabel;
    const text = readText(p);
    const links: PdfLink[] = [];
    for (const a of p.annotations ?? []) {
      if (a.subtype.toLowerCase() === "link" && a.uri && a.rect)
        links.push({ box: a.rect, url: a.uri });
    }
    const raw: RawImage[] = [];
    for (const [key, img] of images) {
      if (!key.startsWith(`${index}/`)) continue;
      raw.push({ id: img.id, box: img.bbox, pixelWidth: img.width, pixelHeight: img.height });
    }
    return {
      entry: "items",
      index,
      width: p.width,
      height: p.height,
      items: text.items,
      fonts: text.fonts,
      images: raw,
      links,
    };
  };
  return {
    info,
    async *pages(signal) {
      if (first) yield toPage(first);
      for (let i = 1; i < pageCount; i++) {
        signal?.throwIfAborted();
        const p = await take(i);
        if (p) yield toPage(p);
      }
    },
    async image(pageIndex, id): Promise<ImageBytes | undefined> {
      const img = images.get(`${pageIndex}/${id}`);
      if (!img) return undefined;
      const format = img.format.toLowerCase();
      const mediaType =
        format === "png"
          ? "image/png"
          : format === "jpg" || format === "jpeg"
            ? "image/jpeg"
            : undefined;
      if (!mediaType) return undefined;
      return { encoded: { bytes: new Uint8Array(img.bytes), mediaType } };
    },
    async close() {
      release();
    },
  };
}
