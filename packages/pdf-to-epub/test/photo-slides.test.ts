import { expect, it } from "vitest";
import { convertPdf } from "../src/index.ts";
import { readBook } from "./checks/epub.ts";
import { extractor, makePdf } from "./pdf.ts";

it("keeps photo captions in page order while ordinary presentations stay PDFs", async () => {
  const sheets = Array.from({ length: 4 }, (_, i) => ({
    width: 720,
    height: 405,
    texts: [
      { text: `Stage ${i + 1}`, x: 100, y: 28, size: 26 },
      { text: "Winter field survey at the mountain pass", x: 100, y: 53, size: 16 },
    ],
    images: [{ x: 15, y: 62, width: 690, height: 320, pixels: [100, 80] as [number, number] }],
  }));
  const pdf = await makePdf(sheets);
  const result = await convertPdf(pdf, { extractor });
  expect(result.gaveUp).toBeUndefined();
  expect(result.report.rules["W-93"]).toBe(sheets.length);
  const book = readBook(result.epub as Uint8Array);
  expect(book.pageList).toHaveLength(4);
  expect(book.toc.map((t) => t.label)).toEqual(
    sheets.map((s) => s.texts.map((l) => l.text).join(" ")),
  );
  expect(result.report.images).toBe(4);
  const plain = await makePdf(sheets.map((s) => ({ ...s, images: [] })));
  expect((await convertPdf(plain, { extractor })).gaveUp?.code).toBe("slides");
});
