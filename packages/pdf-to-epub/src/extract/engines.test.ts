// The optional WebAssembly extractors, end to end on a short corpus book, plus the shared
// font mapping. Skipped when the engine or the corpus is missing.

import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { corpusPath, hasCorpus } from "../../test/corpus.ts";
import { epubcheck, hasEpubcheck } from "../../test/epubcheck.ts";
import { convertPdf } from "../index.ts";
import type { Extractor } from "../types.ts";
import { edgeparseExtractor } from "./edgeparse.ts";
import { fontFor } from "./engine.ts";
import { liteparseExtractor } from "./liteparse.ts";

const installed = (name: string) => {
  try {
    return existsSync(new URL(import.meta.resolve(name)));
  } catch {
    return false;
  }
};

describe("fontFor", () => {
  it("keys fonts by name, weight and slant and flags bold and italic", () => {
    const fonts = {};
    const a = fontFor(fonts, "Minion", 700, true);
    const b = fontFor(fonts, "Minion", 400);
    expect(a).not.toBe(b);
    expect(fontFor(fonts, "Minion", 700, true)).toBe(a);
    expect(Object.values(fonts)).toEqual([
      { id: a, name: "Minion", bold: true, italic: true },
      { id: b, name: "Minion" },
    ]);
  });
});

// Smoke tests, not quality bars (bench/pdf/compare.mts measures quality). EdgeParse gets the
// two-column paper: it misplaces words in fonts without width tables (the two-column book) and
// doesn't apply ToUnicode maps to Typst's fonts.
const cases: Array<[string, string, () => Extractor, string, number, number]> = [
  ["liteparse", "@llamaindex/liteparse-wasm", () => liteparseExtractor(), "pp-two-column", 10, 6],
  [
    "liteparse-alone",
    "@llamaindex/liteparse-wasm",
    () => liteparseExtractor({ document: "self" }),
    "pp-two-column",
    10,
    6,
  ],
  ["edgeparse", "edgeparse-wasm", () => edgeparseExtractor(), "arxiv-bambidrop", 5, 10],
];

describe.each(cases)("%s extractor", (name, pkg, make, book, pages, chapters) => {
  it.skipIf(!installed(pkg) || !hasCorpus(book))(
    `converts ${book} with the same stages`,
    async () => {
      const bytes = new Uint8Array(readFileSync(corpusPath(book)));
      const result = await convertPdf(bytes, { extractor: make() });
      expect(result.report.extractor).toBe(name);
      expect(result.gaveUp).toBeUndefined();
      expect(result.report.pages.total).toBe(pages);
      expect(result.report.chapters).toBeGreaterThanOrEqual(chapters);
      if (hasEpubcheck) {
        const errors = (await epubcheck(result.epub as Uint8Array, false)).filter(
          (m) => m.severity === "ERROR" || m.severity === "FATAL",
        );
        expect(errors).toEqual([]);
      }
    },
  );
});
