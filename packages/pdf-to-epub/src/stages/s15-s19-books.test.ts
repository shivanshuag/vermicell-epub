// Real-book checks for S15–S19, against bench/pdf/truth. The footnote and contents checks run the
// whole pipeline (test/corpus.ts); the cover, language and give-up checks call their stage on
// S1–S3 output directly.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { corpusPath, hasCorpus, readLines, realBook, truth } from "../../test/corpus.ts";
import { epubcheck, hasEpubcheck } from "../../test/epubcheck.ts";
import { extractor } from "../../test/pdf.ts";
import type { NoteBlock, PageTriage } from "../types.ts";
import { triagePage } from "./s1-page-triage.ts";
import { triageBook } from "./s4-book-triage.ts";
import { noteText } from "./s15-footnotes.ts";
import { chooseCover, type ImagePage } from "./s16-images.ts";
import { discoverIsbn, isbnScanPages } from "./s16-isbn.ts";
import { detectLanguage } from "./s16-language.ts";

describe.skipIf(!hasCorpus("hume"))("hume footnotes (W-71…W-76, real book)", () => {
  it("links all 8 notes as pop-ups, including the one that crosses a page", async () => {
    const { result, inspected } = await realBook("hume");
    const want = truth("hume").footnotes;
    const notes = (inspected.blocks ?? []).filter((b): b is NoteBlock => b.kind === "note");
    expect(result.report.footnotes.linked).toBe(want.count);
    expect(notes).toHaveLength(want.count);
    const first = notes[0] as NoteBlock;
    expect(noteText(first)).toContain(want.notes[0].start);
    expect(noteText(first).replace(/\s+/g, " ").trim()).toMatch(
      /on this as well as most other subjects\.$/,
    );
    expect(1 + (first.more?.length ?? 0)).toBe(want.notes[0].paragraphs);
    expect(result.epub).toBeDefined();
    if (hasEpubcheck) expect(await epubcheck(result.epub as Uint8Array)).toEqual([]);
  }, 120_000);
});

async function firstPage(
  id: string,
): Promise<{ page: ImagePage; session: Awaited<ReturnType<typeof extractor.open>> }> {
  const session = await extractor.open(new Uint8Array(readFileSync(corpusPath(id))));
  for await (const p of session.pages()) {
    if (p.entry !== "items") break;
    const [read] = await readLines(id, 0, 0);
    const triage = triagePage(p);
    return {
      page: {
        index: 0,
        width: p.width,
        height: p.height,
        kind: triage.kind,
        images: p.images,
        lines: read?.lines ?? [],
      },
      session,
    };
  }
  throw new Error("no first page");
}

describe("covers (W-82, real books)", () => {
  it.skipIf(!hasCorpus("frankenstein"))(
    "frankenstein: the full-page image is the cover",
    async () => {
      const { page, session } = await firstPage("frankenstein");
      try {
        const out = await chooseCover({ page, source: session });
        expect(truth("frankenstein").cover).toBe(true);
        expect(out.how).toBe("image");
        expect(out.removePage).toBe(true);
        expect(out.cover?.bytes.length).toBeGreaterThan(10_000);
      } finally {
        await session.close();
      }
    },
    60_000,
  );

  it.skipIf(!hasCorpus("alice"))(
    "alice (W-151): the typographic page is rendered and stays in the flow",
    async () => {
      const { page, session } = await firstPage("alice");
      try {
        const out = await chooseCover({ page, source: session });
        expect(out.how).toBe("render");
        expect(out.removePage).toBe(false);
        expect(out.cover?.mediaType).toBe("image/jpeg");
      } finally {
        await session.close();
      }
    },
    60_000,
  );
});

describe.skipIf(!hasCorpus("poincare"))("poincare printed contents (W-102, real book)", () => {
  it("turns the contents pages into links and passes EPUBCheck", async () => {
    const { result, inspected } = await realBook("poincare");
    const contents = (inspected.blocks ?? []).filter((b) => b.kind === "contents");
    expect(contents).toHaveLength(1);
    // The rows with a printed page number are the entries (W-66); the rest are part labels.
    const entries = contents
      .flatMap((b) => (b.kind === "contents" ? b.entries : []))
      .filter((e) => e.pageNumber);
    const linked = entries.filter((e) => e.target).length;
    expect(linked / entries.length).toBeGreaterThanOrEqual(0.9);
    // The linked block replaces the contents pages; none is dropped (W-102).
    expect(JSON.stringify(result.report.details ?? {})).not.toContain("contents-dropped");
    expect(result.epub).toBeDefined();
    if (hasEpubcheck) expect(await epubcheck(result.epub as Uint8Array)).toEqual([]);
  }, 180_000);
});

const english = [
  "frankenstein",
  "pp-two-column",
  "poincare",
  "arxiv-bambidrop",
  "alice",
  "dickinson",
  "hume",
];

describe("language and ISBN on the corpus (W-99, W-100)", () => {
  for (const id of english) {
    it.skipIf(!hasCorpus(id))(
      `${id}: detects en and reports ISBN candidates`,
      async () => {
        const pages = await readLines(id, 0, 80);
        const text = pages
          .slice(Math.min(5, Math.floor(pages.length / 4)))
          .flatMap((p) => p.lines.map((l) => l.text))
          .join(" ");
        const lang = detectLanguage(text);
        expect(lang.language).toBe("en");
        const scan = isbnScanPages(pages.filter((p) => p.lines.length > 0));
        const isbn = discoverIsbn(
          scan.map((p) => ({ index: p.index, lines: p.lines.map((l) => l.text) })),
        );
        // No corpus book prints an ISBN; the synthetic copyright pages cover discovery.
        expect(isbn.identifier).toBeUndefined();
      },
      60_000,
    );
  }
});

describe.skipIf(!hasCorpus("scanned"))("scanned (W-91)", () => {
  it("gives up", async () => {
    const session = await extractor.open(new Uint8Array(readFileSync(corpusPath("scanned"))));
    const triage: PageTriage[] = [];
    try {
      for await (const p of session.pages()) triage.push(triagePage(p));
    } finally {
      await session.close();
    }
    expect(truth("scanned").giveUp).toBe(true);
    expect(triageBook({ pages: triage, outline: [] }).giveUp?.code).toBe("scanned");
  }, 60_000);
});
