// A PDF's text layer as lines per page, plus its outline, read with pdf.js (the copy that
// packages/pdf-to-epub depends on). Used by the truth scripts to see where lines break.
//
//   node bench/pdf/pdf-text.mjs in.pdf   ->  {"pages": [["line", ...], ...], "outline": [[page, "title"], ...]}
//
// A line ends where pdf.js marks an end of line (hasEOL) or the baseline moves.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../packages/pdf-to-epub/package.json"));
const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
const pkg = dirname(require.resolve("pdfjs-dist/package.json"));

const file = process.argv[2];
if (!file) {
  console.error("usage: node pdf-text.mjs in.pdf");
  process.exit(2);
}
const doc = await pdfjs.getDocument({
  data: new Uint8Array(readFileSync(file)),
  cMapUrl: `${join(pkg, "cmaps")}/`,
  cMapPacked: true,
  standardFontDataUrl: `${join(pkg, "standard_fonts")}/`,
  verbosity: 0,
}).promise;

const pages = [];
for (let n = 1; n <= doc.numPages; n++) {
  const page = await doc.getPage(n);
  const { items } = await page.getTextContent();
  const lines = [];
  let cur = "";
  let y = null;
  for (const it of items) {
    if (!("str" in it)) continue;
    const iy = it.transform[5];
    if (y !== null && it.str !== "" && Math.abs(iy - y) > 2 && cur.trim()) {
      lines.push(cur.trim());
      cur = "";
    }
    if (it.str !== "") y = iy;
    cur += it.str;
    if (it.hasEOL) {
      if (cur.trim()) lines.push(cur.trim());
      cur = "";
      y = null;
    }
  }
  if (cur.trim()) lines.push(cur.trim());
  pages.push(lines);
  page.cleanup();
}

const outline = [];
async function walk(items) {
  for (const it of items ?? []) {
    let dest = it.dest;
    if (typeof dest === "string") dest = await doc.getDestination(dest);
    if (Array.isArray(dest) && dest[0]) {
      const idx = typeof dest[0] === "number" ? dest[0] : await doc.getPageIndex(dest[0]);
      outline.push([idx + 1, it.title]);
    }
    await walk(it.items);
  }
}
await walk(await doc.getOutline());
process.stdout.write(`${JSON.stringify({ pages, outline })}\n`);
await doc.cleanup?.();
