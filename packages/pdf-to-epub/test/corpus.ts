// The real-book corpus (bench/.cache/pdf/corpus) and its truth files (bench/pdf/truth). Tests that
// use it skip when the corpus is missing. `realBook` runs the whole pipeline once per test file
// and keeps what each stage handed on, through the internal inspect hook of `convertPdf`.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ConvertResult, convertPdf, type Inspected } from "../src/index.ts";
import { cleanRuns } from "../src/stages/s2-characters.ts";
import { buildLines } from "../src/stages/s3-lines.ts";
import type { Line, PageLines, Region } from "../src/types.ts";
import { repoRoot } from "./epubcheck.ts";
import { extractor } from "./pdf.ts";

export const corpusPath = (id: string) => join(repoRoot, "bench/.cache/pdf/corpus", `${id}.pdf`);
export const hasCorpus = (id: string) => existsSync(corpusPath(id));
export const truth = (id: string) =>
  JSON.parse(readFileSync(join(repoRoot, "bench/pdf/truth", `${id}.json`), "utf8"));

/** Lines of the pages `from`…`to` (0-based, inclusive), through S1–S3 only. */
export async function readLines(id: string, from = 0, to = Number.POSITIVE_INFINITY) {
  const session = await extractor.open(new Uint8Array(readFileSync(corpusPath(id))));
  const pages: Array<
    Pick<PageLines, "index" | "width" | "height" | "images" | "fonts" | "links"> & {
      lines: Line[];
    }
  > = [];
  try {
    for await (const page of session.pages()) {
      if (page.index > to) break;
      if (page.index < from || page.entry !== "items") continue;
      const lines = buildLines(cleanRuns(page), page.index);
      pages.push({ ...page, lines });
    }
  } finally {
    await session.close();
  }
  return pages;
}

export interface RealBook {
  result: ConvertResult;
  inspected: Partial<Inspected>;
}

const books = new Map<string, Promise<RealBook>>();

/** The whole pipeline on a corpus book, cached for the test file. */
export function realBook(id: string): Promise<RealBook> {
  let book = books.get(id);
  if (!book) {
    book = (async () => {
      const inspected: Partial<Inspected> = {};
      const result = await convertPdf(new Uint8Array(readFileSync(corpusPath(id))), {
        inspect: (name: keyof Inspected, value: unknown) => {
          (inspected as Record<string, unknown>)[name] = value;
        },
      } as Parameters<typeof convertPdf>[1]);
      return { result, inspected };
    })();
    books.set(id, book);
  }
  return book;
}

/** The real S5–S7 output for pages `from`…`to`: each page with its regions, and the stats. */
export async function realPages(id: string, from: number, to: number) {
  const { inspected } = await realBook(id);
  const pages = inspected.pages ?? [];
  const layouts = inspected.layouts ?? [];
  const stats = inspected.stats;
  if (!stats) throw new Error(`${id}: the pipeline stopped before S7`);
  const out: Array<{ page: PageLines; regions: Region[] }> = [];
  const byIndex = new Map(pages.map((p) => [p.index, p]));
  layouts.forEach((layout) => {
    const page = byIndex.get(layout.pageIndex);
    if (page && layout.pageIndex >= from && layout.pageIndex <= to)
      out.push({ page, regions: layout.regions });
  });
  return { pages: out, stats };
}
