import { describe, expect, it } from "vitest";
import { makePdf, readPages } from "../../test/pdf.ts";
import type { ItemsPage, RawItem } from "../types.ts";
import { triagePage } from "./s1-page-triage.ts";

const prose = "It was a dark and stormy night; the rain fell in torrents.";

function page(items: Partial<RawItem>[], fonts: ItemsPage["fonts"] = {}): ItemsPage {
  return {
    entry: "items",
    index: 0,
    width: 420,
    height: 595,
    images: [],
    links: [],
    fonts,
    items: items.map((i) => ({
      text: "x",
      x: 50,
      y: 100,
      width: 100,
      height: 12,
      baseline: 110,
      size: 11,
      angle: 0,
      font: "f1",
      dir: "ltr",
      ...i,
    })),
  };
}

describe("S1 page triage", () => {
  it("tells text, image-only, scanned-with-OCR and blank pages apart (W-01)", async () => {
    const pdf = await makePdf([
      { texts: [{ text: prose, x: 50, y: 100 }] },
      { images: [{ x: 0, y: 0, width: 420, height: 595 }] },
      {
        images: [{ x: 0, y: 0, width: 420, height: 595 }],
        texts: [
          { text: prose, x: 40, y: 60, invisible: true },
          { text: prose, x: 40, y: 540, invisible: true },
        ],
      },
      {},
      // A plate with a short caption is image-only, not text.
      {
        images: [{ x: 10, y: 10, width: 400, height: 575 }],
        texts: [{ text: "Plate 3", x: 180, y: 590 }],
      },
    ]);
    const kinds = (await readPages(pdf)).map((p) => triagePage(p).kind);
    expect(kinds).toEqual(["text", "image-only", "scanned-ocr", "blank", "image-only"]);
  });

  it("takes text drawn over a page-size picture for born digital, not OCR (W-01, round A)", async () => {
    const pdf = await makePdf([
      // A slide: a full-page photo with its text drawn on top (should not fire).
      {
        images: [{ x: 0, y: 0, width: 420, height: 595 }],
        texts: [
          { text: prose, x: 40, y: 60 },
          { text: prose, x: 40, y: 540 },
        ],
      },
      // The same page with the text invisible, as an OCR layer is (should fire).
      {
        images: [{ x: 0, y: 0, width: 420, height: 595 }],
        texts: [
          { text: prose, x: 40, y: 60, invisible: true },
          { text: prose, x: 40, y: 540, invisible: true },
        ],
      },
    ]);
    const pages = await readPages(pdf);
    expect(pages[0]?.glyphPaint?.invisible).toBe(0);
    expect(pages[1]?.glyphPaint?.visible).toBe(0);
    expect(pages.map((p) => triagePage(p).kind)).toEqual(["text", "scanned-ocr"]);
  });

  it("does not take a tinted background box for a scan", async () => {
    const pdf = await makePdf([
      {
        images: [{ x: 0, y: 0, width: 420, height: 595, pixels: [4, 4] }],
        texts: [{ text: prose, x: 50, y: 100 }],
      },
    ]);
    const [p] = await readPages(pdf);
    expect(triagePage(p as ItemsPage).kind).toBe("text");
  });

  it("counts garble signals (W-02)", () => {
    const t = triagePage(page([{ text: "ab�c" }, { text: "de\u0001", unmapped: 2 }]));
    expect(t.garble).toEqual({ replacement: 1, privateUse: 1, control: 1, unmapped: 2 });
    expect(t.letters).toBe(5);
    expect(t.chars).toBe(8);
  });

  it("counts maths and vertical text (W-03)", () => {
    const t = triagePage(
      page(
        [
          { text: "xyz", font: "math" },
          { text: "∑∫", font: "f1" },
          { text: "abc", font: "f1" },
          { text: "縦書き", dir: "ttb" },
          { text: "spine", angle: 90 },
        ],
        { math: { id: "math", name: "ABCDEF+CMMI10" }, f1: { id: "f1", name: "Times-Roman" } },
      ),
    );
    expect(t.mathChars).toBe(5);
    expect(t.verticalRuns).toBe(2);
    expect(t.verticalChars).toBe(8);
  });
});
