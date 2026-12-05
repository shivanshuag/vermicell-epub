// Optional extractor: EdgeParse (`edgeparse-wasm`, a Rust PDF parser compiled to WebAssembly).
// Not a dependency of this package: install it yourself and import this entry point.
//
// EdgeParse parses the whole document in one synchronous call and hands back classified
// elements (paragraphs, headings, headers and footers…) whose text lines hold word-level chunks
// with font name, size, slant and baseline. It gives no page sizes, so its bottom-left-origin
// coordinates can't be turned into ours on its own, and no outline, page labels, links or image
// bytes either. pdf.js (with its text reading off) supplies all of those; EdgeParse supplies the
// text. Its own grouping and reading order are not used: the chunks enter at S1 like pdf.js
// items, so every extractor goes through the same stages.

import type * as Edgeparse from "edgeparse-wasm";
import type { Extractor, FontInfo, RawItem } from "../types.ts";
import {
  type EngineText,
  fontFor,
  isNode,
  mergedSession,
  nodeWasm,
  type WasmSource,
} from "./engine.ts";
import { type PdfjsOptions, pdfjsExtractor } from "./pdfjs.ts";

export interface EdgeparseOptions {
  /** The `.wasm` (bytes, module or URL). Node reads it from the package; browsers fetch it. */
  wasm?: WasmSource;
  /** Passed to the pdf.js companion. */
  pdfjs?: PdfjsOptions;
}

const PACKAGE = "edgeparse-wasm";
let loading: Promise<typeof Edgeparse> | undefined;

function load(wasm?: WasmSource): Promise<typeof Edgeparse> {
  loading ??= (async () => {
    const lib = await import("edgeparse-wasm");
    const source =
      wasm ?? (isNode() ? await nodeWasm(PACKAGE, "edgeparse_wasm_bg.wasm") : undefined);
    await lib.default(source ? { module_or_path: source as Edgeparse.InitInput } : undefined);
    return lib;
  })();
  return loading;
}

interface EpBox {
  page_number: number;
  left_x: number;
  bottom_y: number;
  right_x: number;
  top_y: number;
}
interface EpChunk {
  value: string;
  bbox: EpBox;
  font_name: string;
  font_size: number;
  font_weight?: number;
  italic_angle?: number;
  index?: number;
  page_number: number;
}
interface EpLine {
  base_line: number;
  is_hidden_text?: boolean;
  text_chunks: EpChunk[];
}

/** Every text line in the element tree, grouped by 0-based page. */
function collectLines(doc: unknown): Map<number, EpLine[]> {
  const byPage = new Map<number, EpLine[]>();
  const seen = new Set<unknown>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    if (!v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.text_chunks)) {
      const line = o as unknown as EpLine;
      if (line.is_hidden_text) return;
      const first = line.text_chunks[0];
      if (!first) return;
      const index = (first.page_number ?? first.bbox.page_number) - 1;
      const list = byPage.get(index) ?? [];
      list.push(line);
      byPage.set(index, list);
      return;
    }
    for (const x of Object.values(o)) walk(x);
  };
  walk(doc);
  return byPage;
}

function readText(lines: EpLine[] | undefined, pageHeight: number): EngineText {
  const fonts: Record<string, FontInfo> = {};
  const items: Array<RawItem & { order: number }> = [];
  const seen = new Set<string>();
  for (const line of lines ?? []) {
    for (const c of line.text_chunks) {
      if (!c.value) continue;
      const key = `${c.index}|${c.bbox.left_x}|${c.bbox.bottom_y}|${c.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const size = c.font_size;
      // The chunk's box runs from its own baseline (raised for a superscript) up to the
      // ascent; ours includes the descent.
      const baseline = pageHeight - (c.bbox.bottom_y ?? line.base_line);
      const top = pageHeight - c.bbox.top_y;
      items.push({
        text: c.value,
        x: c.bbox.left_x,
        y: top,
        width: c.bbox.right_x - c.bbox.left_x,
        height: Math.max(baseline - top, 0) + size * 0.2,
        baseline,
        size,
        angle: 0,
        font: fontFor(fonts, c.font_name ?? "", c.font_weight, Math.abs(c.italic_angle ?? 0) > 1),
        dir: "ltr",
        order: c.index ?? items.length,
      });
    }
  }
  items.sort((a, b) => a.order - b.order);
  return { items: items.map(({ order: _, ...item }) => item), fonts };
}

export function edgeparseExtractor(options: EdgeparseOptions = {}): Extractor {
  return {
    name: "edgeparse",
    async open(bytes, signal) {
      const lib = await load(options.wasm);
      signal?.throwIfAborted();
      const doc = lib.convert(bytes, "json", "all", "auto", "default") as unknown;
      let byPage: Map<number, EpLine[]> | undefined = collectLines(doc);
      signal?.throwIfAborted();
      const companion = await pdfjsExtractor({ ...options.pdfjs, text: false }).open(bytes, signal);
      return mergedSession(
        companion,
        (page) => {
          const text = readText(byPage?.get(page.index), page.height);
          byPage?.delete(page.index);
          return text;
        },
        () => {
          byPage = undefined;
        },
      );
    },
  };
}
