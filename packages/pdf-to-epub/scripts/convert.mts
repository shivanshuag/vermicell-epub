// Development CLI: node packages/pdf-to-epub/scripts/convert.mts in.pdf out.epub [report.json]
//   [--extractor pdfjs|liteparse|liteparse-alone|edgeparse]
// Prints the conversion report as JSON (and writes it to report.json when given). Exits 2 when
// the converter gives up. It refuses to write over a PDF: a shell pattern that matches two files
// makes the second one the output.

import { open, readFile, writeFile } from "node:fs/promises";
import { convertPdf } from "../src/index.ts";
import { extractorFromArgs } from "./extractor.mts";

const argv = process.argv.slice(2);
const extractor = await extractorFromArgs(argv);
const [input, output, reportPath] = argv;
if (!input || !output || argv.length > 3) {
  console.error("usage: node scripts/convert.mts in.pdf out.epub [report.json]");
  process.exit(1);
}
for (const path of [output, reportPath]) {
  if (path && (/\.pdf$/i.test(path) || (await holdsPdf(path)))) {
    console.error(`will not write over a PDF: ${path}`);
    process.exit(1);
  }
}

/** Whether the file is there and is a PDF: its header stands in the first 1024 bytes. */
async function holdsPdf(path: string): Promise<boolean> {
  const file = await open(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return undefined;
    throw err;
  });
  if (!file) return false;
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(1024), 0, 1024, 0);
    return buffer.subarray(0, bytesRead).includes("%PDF-");
  } finally {
    await file.close();
  }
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
