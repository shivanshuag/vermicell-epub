#!/usr/bin/env node
// The command line (Node only; the package's `bin`):
//
//   html-to-epub <url | page.html> [--out book.epub] [--url <page address, for a saved file>]
//                [--no-images] [--image-cache <dir>]
//
// A URL is fetched with the size and time caps of node.ts, and so are its images. With
// --image-cache, images are read from and written to that directory. Writes the EPUB and
// <out>.report.json. Exits 1 when the converter gives up, with the reason on stderr. It
// behaves as the repository's scripts/convert.mts.

import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { convertHtml } from "./index.ts";
import {
  cachedFetcher,
  fetchPage,
  nodeImageFetcher,
  nodePageFetcher,
  nodeSvgRenderer,
} from "./node.ts";

const USAGE =
  "usage: html-to-epub <url | page.html> [--out book.epub] [--url URL] [--no-images] [--image-cache DIR]";

async function main(args: string[]): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const input = args.find(
    (a, i) => !a.startsWith("--") && !args[i - 1]?.match(/^--(out|url|image-cache)$/),
  );
  if (!input) {
    console.error(USAGE);
    return 2;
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
    return 1;
  }
  writeFileSync(out, result.epub);
  const r = result.report;
  console.log(
    `${out}: ${r.epubBytes} bytes, ${r.wordCount} words (${r.readingMinutes} min), ${r.images.filter((i) => i.status === "kept").length} images, ${r.footnotes} notes, cover ${r.cover}, ${r.timings.total} ms`,
  );
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
