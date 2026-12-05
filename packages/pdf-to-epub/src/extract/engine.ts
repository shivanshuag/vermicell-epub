// Shared plumbing for the optional WebAssembly extractors (LiteParse, EdgeParse). They read
// the text layer; pdf.js, with its own text reading switched off, can supply the document facts
// they lack (outline, metadata, page labels, page sizes, internal links, images, rendering).
// Both enter the pipeline as raw items (rules §1.3 "items" entry), so every extractor goes
// through the same stages from S1 on and the comparison measures the text layer alone.

import type { DocumentInfo, ExtractorSession, FontInfo, ItemsPage, RawItem } from "../types.ts";

/** Text for one page from an engine, already in top-left-origin points. */
export interface EngineText {
  items: RawItem[];
  fonts: Record<string, FontInfo>;
}

/** wasm-bindgen's init input: bytes, a compiled module, or a URL to fetch. */
export type WasmSource = BufferSource | WebAssembly.Module | URL | string | Response;

export const isNode = () =>
  typeof process !== "undefined" && typeof process.versions?.node === "string";

/**
 * In Node the glue cannot fetch its own `.wasm`, so read it from disk beside the module.
 * In a browser the glue fetches it relative to its own URL (bundlers rewrite that).
 */
export async function nodeWasm(specifier: string, file: string): Promise<Uint8Array> {
  const fs = "node:fs/promises";
  const { readFile } = (await import(/* @vite-ignore */ fs)) as typeof import("node:fs/promises");
  return new Uint8Array(await readFile(new URL(file, import.meta.resolve(specifier))));
}

/**
 * Pages in order: geometry, images and links from the companion (pdf.js without text), text
 * from the engine. `textFor` may be async (LiteParse parses in batches).
 */
export function mergedSession(
  companion: ExtractorSession,
  textFor: (page: ItemsPage) => EngineText | Promise<EngineText>,
  close: () => void | Promise<void>,
  info: DocumentInfo = companion.info,
): ExtractorSession {
  return {
    info,
    async *pages(signal) {
      for await (const page of companion.pages(signal)) {
        if (page.entry !== "items") throw new Error("companion must hand over items pages");
        const text = await textFor(page);
        // Tags are not carried over: the engines' content ids don't match pdf.js's.
        yield { ...page, items: text.items, fonts: text.fonts, structTree: undefined };
      }
    },
    image: (pageIndex, id) => companion.image(pageIndex, id),
    render: companion.render,
    jpeg: companion.jpeg,
    async close() {
      await close();
      await companion.close();
    },
  };
}

/** Fonts keyed by name, flagged from the engine's weight and slant where it gives them. */
export function fontFor(
  fonts: Record<string, FontInfo>,
  name: string,
  weight?: number,
  italic?: boolean,
): string {
  const id = `${name}|${weight ?? ""}|${italic ? "i" : ""}`;
  if (!fonts[id]) {
    const font: FontInfo = { id, name };
    if (weight !== undefined && weight >= 600) font.bold = true;
    if (weight !== undefined && weight >= 850) font.black = true;
    if (italic) font.italic = true;
    fonts[id] = font;
  }
  return id;
}
