// Runs our converter (packages/pdf-to-epub, read-only) on the language corpus twice: with
// pdf.js's default options (no CMap or standard-font data, as a caller who passes nothing gets)
// and with cMapUrl/standardFontDataUrl pointed at pdfjs-dist's bundled cmaps/ and standard_fonts/.
//
//   node bench/pdf/langs/convert-langs.mts [default|cmaps|all] [id...]
//
// Writes bench/.work/pdf/langs/ours-<variant>/<id>.epub (BENCH_WORK; ../work.mts) (unless it gave up) and <id>.report.json
// (the conversion report + totalMs, peakRssBytes, gaveUp).

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pdfjsExtractor } from "../../../packages/pdf-to-epub/src/extract/pdfjs.ts";
import { convertPdf } from "../../../packages/pdf-to-epub/src/index.ts";
import { work } from "../work.mts";

const root = resolve(import.meta.dirname, "../../..");
const cache = join(work, "langs");
const corpus = JSON.parse(await readFile(join(root, "bench/pdf/langs/corpus.json"), "utf8")) as {
  books: { id: string; file: string }[];
};
const pdfjsRoot = dirname(
  createRequire(join(root, "packages/pdf-to-epub/package.json")).resolve("pdfjs-dist/package.json"),
);
const variants = {
  default: {},
  cmaps: {
    cMapUrl: `${join(pdfjsRoot, "cmaps")}/`,
    standardFontDataUrl: `${join(pdfjsRoot, "standard_fonts")}/`,
  },
};
const args = process.argv.slice(2);
const which =
  args[0] && args[0] in variants ? [args.shift() as keyof typeof variants] : Object.keys(variants);
if (args[0] === "all") args.shift();
const only = args;

for (const v of which as (keyof typeof variants)[]) {
  const out = join(cache, `ours-${v}`);
  await mkdir(out, { recursive: true });
  for (const book of corpus.books) {
    if (only.length && !only.includes(book.id)) continue;
    const epubPath = join(out, `${book.id}.epub`);
    await rm(epubPath, { force: true });
    const bytes = new Uint8Array(await readFile(join(root, book.file)));
    let peak = 0;
    const sample = () => {
      peak = Math.max(peak, process.memoryUsage().rss);
    };
    const timer = setInterval(sample, 50);
    const t0 = performance.now();
    let row: Record<string, unknown>;
    try {
      const result = await convertPdf(bytes, { extractor: pdfjsExtractor(variants[v]) });
      const ms = Math.round(performance.now() - t0);
      sample();
      if (!result.gaveUp) await writeFile(epubPath, result.epub);
      row = { ...result.report, totalMs: ms, peakRssBytes: peak, gaveUp: result.gaveUp ?? null };
    } catch (e) {
      row = {
        error: String((e as Error)?.stack ?? e),
        totalMs: Math.round(performance.now() - t0),
        gaveUp: null,
      };
    }
    clearInterval(timer);
    await writeFile(join(out, `${book.id}.report.json`), JSON.stringify(row, null, 2));
    const g = row.gaveUp as { code: string } | null;
    console.log(
      `${v} ${book.id}: ${row.error ? "ERROR" : g ? `gave up (${g.code})` : "epub"} ${row.totalMs} ms`,
    );
  }
}
