// Converts a web article to EPUB from the command line.
//
//   node packages/html-to-epub/scripts/convert.mts <url | page.html> [--out book.epub]
//        [--url <page address, for a saved file>] [--no-images] [--image-cache <dir>]
//
// A URL is fetched (10 s, 5 MB); images are fetched one by one (10 s, 3 MB each, at most 30).
// With --image-cache, images are read from / written to that directory, so a page's images
// are only ever downloaded once. Writes the EPUB and <out>.report.json.

import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { convertHtml } from "../src/index.ts";
import {
  cachedFetcher,
  fetchPage,
  nodeImageDecoder,
  nodeImageFetcher,
  nodePageFetcher,
  nodeSvgRenderer,
} from "../src/node.ts";

const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const input = args.find(
  (a, i) => !a.startsWith("--") && !args[i - 1]?.match(/^--(out|url|image-cache)$/),
);
if (!input) {
  console.error(
    "usage: convert.mts <url | page.html> [--out book.epub] [--url URL] [--no-images] [--image-cache DIR]",
  );
  process.exit(2);
}

let html: string;
let url: string;
if (/^https?:\/\//.test(input)) {
  const page = await fetchPage(input);
  html = page.html;
  url = page.url;
} else {
  html = readFileSync(input, "utf8");
  url = opt("--url") ?? `file://${input}`;
  if (!opt("--url")) {
    const canonical = /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)/i.exec(html)?.[1];
    if (canonical) url = canonical;
  }
}

const fetcher = nodeImageFetcher();
const cacheDir = opt("--image-cache");
const fetchImage = args.includes("--no-images")
  ? undefined
  : cacheDir
    ? cachedFetcher(cacheDir, fetcher)
    : fetcher;
const result = await convertHtml({
  html,
  url,
  fetchImage,
  fetchPage: fetchImage ? nodePageFetcher() : undefined,
  renderSvg: nodeSvgRenderer(),
  decodeImage: nodeImageDecoder(),
});
const out =
  opt("--out") ??
  `${
    (result.report.metadata?.title ?? basename(input))
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80) || "article"
  }.epub`;
writeFileSync(
  `${out.replace(/\.epub$/, "")}.report.json`,
  `${JSON.stringify(result.report, null, 2)}\n`,
);
if (result.gaveUp) {
  console.error(`gave up (${result.gaveUp.code}): ${result.gaveUp.message}`);
  process.exit(1);
}
writeFileSync(out, result.epub);
const r = result.report;
console.log(
  `${out}: ${r.epubBytes} bytes, ${r.wordCount} words (${r.readingMinutes} min), ${r.images.filter((i) => i.status === "kept").length} images, ${r.footnotes} notes, cover ${r.cover}, ${r.timings.total} ms`,
);
