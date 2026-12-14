// Development CLI: node packages/pdf-to-epub/scripts/convert.mts in.pdf out.epub [report.json]
//   [--extractor pdfjs|liteparse|liteparse-alone|edgeparse]
// Prints the conversion report as JSON (and writes it to report.json when given). Exits 2 when
// the converter gives up.

import { readFile, writeFile } from "node:fs/promises";
import { convertPdf } from "../src/index.ts";
import { extractorFromArgs } from "./extractor.mts";

const argv = process.argv.slice(2);
const extractor = await extractorFromArgs(argv);
const [input, output, reportPath] = argv;
if (!input || !output) {
  console.error("usage: node scripts/convert.mts in.pdf out.epub [report.json]");
  process.exit(1);
}

let peak = 0;
const sample = () => {
  const m = process.memoryUsage();
  peak = Math.max(peak, m.rss);
};
const timer = setInterval(sample, 50);
const started = performance.now();
// W-1256: on a desktop, more kept is faster (the default suits a phone).
const result = await convertPdf(new Uint8Array(await readFile(input)), {
  extractor,
  cacheBytes: 256 * 1024 * 1024,
});
const ms = Math.round(performance.now() - started);
sample();
clearInterval(timer);
const out = JSON.stringify({ ...result.report, totalMs: ms, peakRssBytes: peak }, null, 2);
if (reportPath) await writeFile(reportPath, out);
else console.log(out);
if (result.gaveUp) {
  console.error(`gave up: ${result.gaveUp.code} — ${result.gaveUp.message}`);
  process.exit(2);
}
await writeFile(output, result.epub);
console.error(
  `wrote ${output} (${result.epub.length} bytes) in ${ms} ms, peak RSS ${Math.round(peak / 1048576)} MB`,
);
