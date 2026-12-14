// Converts every test page with html-to-epub. Images come from the page's recorded visit
// (visit.har.zip) when the browser already fetched that exact URL, else from a per-page cache
// filled by at most one request per image. Output: bench/.cache/articles/ours/<id>.epub and
// <id>.report.json, plus a summary in bench/.cache/articles/ours/summary.json.
//
//   node bench/articles/run.mts [id ...] [--offline]

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convertHtml } from "../../packages/html-to-epub/src/index.ts";
import {
  cachedFetcher,
  IMAGE_CAPS,
  nodeImageFetcher,
  nodeSvgRenderer,
} from "../../packages/html-to-epub/src/node.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const { unzipSync } = createRequire(join(repo, "packages/html-to-epub/package.json"))(
  "fflate",
) as typeof import("fflate");
const pagesDir = join(repo, "bench/.cache/articles/pages");
const outDir = join(repo, "bench/.cache/articles/ours");
mkdirSync(outDir, { recursive: true });
export interface PageEntry {
  id: string;
  url: string;
  kind: string;
  licence: string;
  commit: boolean;
  rendered?: boolean;
  /** The later pages of a multi-page article (cached as page-<n>.html). */
  more?: string[];
  /** "news": the harder pages, converted twice (server HTML and the DOM after scripts). */
  set?: string;
}

export type Variant = "raw" | "rendered";
export const { pages } = JSON.parse(
  readFileSync(join(repo, "bench/articles/pages.json"), "utf8"),
) as {
  pages: PageEntry[];
};

/** The page's HTML as the converter gets it, and its address. */
export function pageInput(
  p: PageEntry,
  variant?: Variant,
): { html: string; url: string; pages?: Array<{ html: string; url: string }> } {
  const dir = join(pagesDir, p.id);
  // Without the local cache, openly licensed pages are read from their committed copy.
  const committed = join(repo, "bench/articles/pages", `${p.id}.html`);
  if (!existsSync(join(dir, "meta.json")) && existsSync(committed))
    return { html: readFileSync(committed, "utf8"), url: p.url };
  const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as { finalUrl?: string };
  const v = variant ?? (p.rendered ? "rendered" : "raw");
  const html = readFileSync(join(dir, `${v}.html`), "utf8");
  // The later pages that were fetched, in order (up to the first missing one).
  const pages: Array<{ html: string; url: string }> = [];
  for (const [i, url] of (p.more ?? []).entries()) {
    const file = join(dir, `page-${i + 2}.html`);
    if (!existsSync(file)) break;
    pages.push({ html: readFileSync(file, "utf8"), url });
  }
  return { html, url: meta.finalUrl ?? p.url, ...(pages.length ? { pages } : {}) };
}

/** url → bytes for every image response recorded in the visit. */
export function harImages(id: string): Map<string, Uint8Array> {
  const file = join(pagesDir, id, "visit.har.zip");
  const map = new Map<string, Uint8Array>();
  if (!existsSync(file)) return map;
  const zip = unzipSync(new Uint8Array(readFileSync(file)));
  const har = JSON.parse(new TextDecoder().decode(zip["har.har"])) as {
    log: {
      entries: Array<{
        request: { url: string };
        response: { status: number; content: { mimeType?: string; _file?: string } };
      }>;
    };
  };
  for (const e of har.log.entries) {
    const c = e.response.content;
    if (e.response.status !== 200 || !c._file || !/^image\//.test(c.mimeType ?? "")) continue;
    const bytes = zip[c._file];
    if (bytes) map.set(e.request.url, bytes);
  }
  return map;
}

export function imageFetcher(id: string, offline = false) {
  const har = harImages(id);
  const net = offline ? async () => null : nodeImageFetcher(IMAGE_CAPS);
  const cached = cachedFetcher(join(pagesDir, id, "images"), net);
  // The browser was sent AVIF by content-negotiating CDNs; a Node fetcher asks for JPEG.
  // (WebP is decoded by the converter.)
  const browserOnly = (b: Uint8Array) =>
    /ftypavi[fs]/.test(new TextDecoder("latin1").decode(b.subarray(0, 12)));
  return async (url: string) => {
    const h = har.get(url);
    return h && !browserOnly(h) ? h : await cached(url);
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const only = args.filter((a) => !a.startsWith("--"));
  const offline = args.includes("--offline");
  const summary: Record<string, unknown>[] = [];
  for (const p of pages) {
    if (only.length && !only.includes(p.id)) continue;
    if (
      !existsSync(join(pagesDir, p.id, "meta.json")) &&
      !existsSync(join(repo, "bench/articles/pages", `${p.id}.html`))
    ) {
      console.log(`${p.id}: not fetched`);
      continue;
    }
    // News pages: both the server's HTML and the DOM after scripts (what a bookmarklet sends);
    // <id>.epub is then the rendered one. Other pages: one conversion.
    const variants: Array<Variant | undefined> =
      p.set === "news" ? ["raw", "rendered"] : [undefined];
    if (p.set === "news") rmSync(join(outDir, `${p.id}.epub`), { force: true });
    for (const variant of variants) {
      const name = variant ? `${p.id}@${variant}` : p.id;
      rmSync(join(outDir, `${name}.epub`), { force: true });
      const input = pageInput(p, variant);
      const result = await convertHtml({
        ...input,
        fetchImage: imageFetcher(p.id, offline),
        renderSvg: nodeSvgRenderer(),
        now: new Date("2026-11-19T00:00:00Z"),
      });
      writeFileSync(
        join(outDir, `${name}.report.json`),
        `${JSON.stringify(result.report, null, 2)}\n`,
      );
      const r = result.report;
      if (result.gaveUp) {
        console.log(`${name}: GAVE UP ${result.gaveUp.code}: ${result.gaveUp.message}`);
        summary.push({ id: name, gaveUp: result.gaveUp });
        continue;
      }
      writeFileSync(join(outDir, `${name}.epub`), result.epub);
      const kept = r.images.filter((i) => i.status === "kept").length;
      const dropped = r.images.filter((i) => i.status === "dropped").map((i) => i.reason);
      console.log(
        `${name}: ${r.epubBytes} B, ${r.wordCount} words, h${r.headings} p${r.paragraphs} code${r.codeBlocks} tbl${r.tables} fn${r.footnotes}${r.pages > 1 ? ` pages ${r.pages}` : ""}${r.nextPages.length ? ` next ${r.nextPages.length}` : ""} img ${kept} kept / ${dropped.length} dropped [${[...new Set(dropped)].join(", ")}], cover ${r.cover}, ${r.timings.total} ms | "${r.metadata?.title}" by ${r.metadata?.authors.map((a) => a.name).join(", ") || "-"}, ${r.metadata?.published ?? "-"}, ${r.metadata?.site}`,
      );
      summary.push({
        id: name,
        bytes: r.epubBytes,
        words: r.wordCount,
        images: kept,
        ms: r.timings.total,
        timings: r.timings,
        cover: r.cover,
      });
      if (variant === "rendered")
        for (const ext of ["epub", "report.json"]) {
          const from = join(outDir, `${name}.${ext}`);
          const to = join(outDir, `${p.id}.${ext}`);
          if (existsSync(from)) copyFileSync(from, to);
          else rmSync(to, { force: true });
        }
    }
  }
  writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
}
