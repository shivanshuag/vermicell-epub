// End to end on the PDF test corpus (`pnpm bench:corpus` builds it). Skipped where the files
// have not been built.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { convertPdf, convertPdfParts } from "../src/index.ts";
import { epubcheck, hasEpubcheck, repoRoot } from "./epubcheck.ts";
import { extractor, makePdf } from "./pdf.ts";

const corpus = (name: string) => join(repoRoot, "bench/.cache/pdf/corpus", name);
const books = ["frankenstein-typst.pdf", "pp-two-column.pdf"];
const scans = ["scanned.pdf"];

describe("convertPdf", () => {
  it("builds a book from a synthetic PDF and keeps caller metadata", async () => {
    const pdf = await makePdf(
      [
        { texts: [{ text: "The first page has a line of words on it.", x: 50, y: 100 }] },
        { texts: [{ text: "So does the second page of the book.", x: 50, y: 100 }] },
      ],
      { title: "From The PDF", author: "Pdf Author" },
    );
    const result = await convertPdf(pdf, {
      extractor,
      metadata: { title: "Given Title", series: { name: "S", index: 3 } },
    });
    expect(result.gaveUp).toBeUndefined();
    const opf = strFromU8(unzipSync(result.epub as Uint8Array)["OEBPS/content.opf"] as Uint8Array);
    expect(opf).toContain("Given Title");
    expect(opf).toContain("Pdf Author");
    expect(result.report.pages.total).toBe(2);
    expect(result.report.metadata.title).toEqual({ value: "Given Title", source: "caller" });
    expect(result.report.metadata.authors).toEqual({
      value: [{ name: "Pdf Author" }],
      source: "pdf",
    });
  });

  it("is deterministic", async () => {
    const pdf = await makePdf([{ texts: [{ text: "Same input, same bytes.", x: 50, y: 100 }] }]);
    const a = await convertPdf(pdf, { extractor });
    const b = await convertPdf(pdf, { extractor });
    expect(a.epub).toEqual(b.epub);
    const result = await convertPdfParts(pdf, { extractor });
    if (!result.epub) throw new Error("Missing archive");
    expect(result.epub.length).toBeGreaterThan(1);
    expect(Buffer.concat(result.epub).equals(a.epub as Uint8Array)).toBe(true);
  });

  it("gives up on bytes that are not a PDF", async () => {
    const result = await convertPdf(new TextEncoder().encode("not a pdf at all"), { extractor });
    expect(result.gaveUp?.code).toBe("damaged");
  });

  it("rejects when aborted", async () => {
    const pdf = await makePdf([{ texts: [{ text: "Words.", x: 50, y: 100 }] }]);
    const controller = new AbortController();
    controller.abort();
    await expect(convertPdf(pdf, { extractor, signal: controller.signal })).rejects.toThrow();
  });

  for (const path of books) {
    it.skipIf(!existsSync(corpus(path)))(`converts ${path}`, async () => {
      const result = await convertPdf(new Uint8Array(readFileSync(corpus(path))), { extractor });
      expect(result.gaveUp).toBeUndefined();
      if (hasEpubcheck) expect(await epubcheck(result.epub as Uint8Array)).toEqual([]);
    });
  }

  for (const path of scans) {
    it.skipIf(!existsSync(corpus(path)))(`gives up on the scan ${path}`, async () => {
      const result = await convertPdf(new Uint8Array(readFileSync(corpus(path))), { extractor });
      expect(result.gaveUp?.code).toBe("scanned");
    });
  }
});
