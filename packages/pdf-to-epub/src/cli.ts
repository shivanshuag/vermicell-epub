#!/usr/bin/env node
// The command line (Node only; the package's `bin`):
//
//   pdf-to-epub in.pdf out.epub [report.json] [--extractor pdfjs|liteparse|liteparse-alone|edgeparse]
//               [--mathml]
//
// --mathml writes display equations as MathML where they read surely from the PDF's glyphs
// (W-1611; pdf.js only), for readers that render MathML.
// Prints the conversion report as JSON (or writes it to report.json). Exits 2 when the
// converter gives up, with the reason on stderr, and writes no EPUB. It behaves as the
// repository's scripts/convert.mts.

import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pdfjsExtractor } from "./extract/pdfjs.ts";
import { convertPdf } from "./index.ts";
import type { Extractor } from "./types.ts";

const USAGE =
  "usage: pdf-to-epub in.pdf out.epub [report.json] [--extractor pdfjs|liteparse|liteparse-alone|edgeparse] [--mathml]";

async function extractorNamed(which: string, mathml: boolean): Promise<Extractor> {
  const root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const pdfjs = {
    standardFontDataUrl: `${join(root, "standard_fonts")}/`,
    cMapUrl: `${join(root, "cmaps")}/`,
  };
  switch (which) {
    case "pdfjs":
      return pdfjsExtractor(mathml ? { ...pdfjs, mathGlyphs: true } : pdfjs);
    case "liteparse":
    case "liteparse-alone": {
      const { liteparseExtractor } = await import("./extract/liteparse.ts");
      return liteparseExtractor({ pdfjs, document: which === "liteparse" ? "pdfjs" : "self" });
    }
    case "edgeparse": {
      const { edgeparseExtractor } = await import("./extract/edgeparse.ts");
      return edgeparseExtractor({ pdfjs });
    }
    default:
      throw new Error(`unknown extractor ${which}\n${USAGE}`);
  }
}

async function main(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const m = argv.indexOf("--mathml");
  const mathml = m >= 0;
  if (mathml) argv.splice(m, 1);
  const at = argv.indexOf("--extractor");
  const which = at >= 0 ? (argv.splice(at, 2)[1] ?? "pdfjs") : "pdfjs";
  const [input, output, reportPath] = argv;
  if (!input || !output) {
    console.error(USAGE);
    return 1;
  }
  const extractor = await extractorNamed(which, mathml);
  let peak = 0;
  const sample = () => {
    peak = Math.max(peak, process.memoryUsage().rss);
  };
  const timer = setInterval(sample, 50);
  const started = performance.now();
  // W-1256: on a desktop, more kept is faster (the default suits a phone).
  const result = await convertPdf(new Uint8Array(await readFile(input)), {
    extractor,
    cacheBytes: 256 * 1024 * 1024,
    ...(mathml ? { mathml: true } : {}),
  });
  const ms = Math.round(performance.now() - started);
  sample();
  clearInterval(timer);
  const report = JSON.stringify({ ...result.report, totalMs: ms, peakRssBytes: peak }, null, 2);
  if (reportPath) await writeFile(reportPath, report);
  else console.log(report);
  if (result.gaveUp) {
    console.error(`gave up: ${result.gaveUp.code} — ${result.gaveUp.message}`);
    return 2;
  }
  await writeFile(output, result.epub);
  console.error(
    `wrote ${output} (${result.epub.length} bytes) in ${ms} ms, peak RSS ${Math.round(peak / 1048576)} MB`,
  );
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
