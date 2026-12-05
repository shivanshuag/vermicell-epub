// Shared by the development CLIs: `--extractor pdfjs|liteparse|liteparse-alone|edgeparse`
// (removed from argv) picks the extractor; pdf.js gets its font and CMap data from the package.

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pdfjsExtractor } from "../src/extract/pdfjs.ts";
import type { Extractor } from "../src/types.ts";

export const EXTRACTORS = ["pdfjs", "liteparse", "liteparse-alone", "edgeparse"] as const;

const pdfjsRoot = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
export const pdfjsData = {
  standardFontDataUrl: `${join(pdfjsRoot, "standard_fonts")}/`,
  cMapUrl: `${join(pdfjsRoot, "cmaps")}/`,
};

export async function makeExtractor(which: string): Promise<Extractor> {
  switch (which) {
    case "pdfjs":
      return pdfjsExtractor(pdfjsData);
    case "liteparse":
    case "liteparse-alone": {
      const { liteparseExtractor } = await import("../src/extract/liteparse.ts");
      return liteparseExtractor({
        pdfjs: pdfjsData,
        document: which === "liteparse" ? "pdfjs" : "self",
      });
    }
    case "edgeparse": {
      const { edgeparseExtractor } = await import("../src/extract/edgeparse.ts");
      return edgeparseExtractor({ pdfjs: pdfjsData });
    }
    default:
      throw new Error(`unknown extractor ${which} (use ${EXTRACTORS.join(", ")})`);
  }
}

/** Takes `--extractor <name>` out of `argv` and builds that extractor. */
export function extractorFromArgs(argv: string[]): Promise<Extractor> {
  const at = argv.indexOf("--extractor");
  return makeExtractor(at >= 0 ? (argv.splice(at, 2)[1] ?? "pdfjs") : "pdfjs");
}
