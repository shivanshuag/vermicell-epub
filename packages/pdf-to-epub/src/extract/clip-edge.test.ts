import {
  beginText,
  clip,
  endPath,
  endText,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  StandardFonts,
  setFontAndSize,
  setTextMatrix,
  showText,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { readPages } from "../../test/pdf.ts";

/** Pages whose lines (12 pt; text, baseline over the page's foot) are clipped to y 50 to 380. */
async function clipped(pages: Array<Array<[string, number]>>) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([300, 400]);
    page.node.setFontDictionary(PDFName.of("F1"), font.ref);
    page.pushOperators(
      pushGraphicsState(),
      rectangle(20, 50, 260, 330),
      clip(),
      endPath(),
      ...lines.flatMap(([text, y]) => [
        beginText(),
        setFontAndSize("F1", 12),
        setTextMatrix(1, 0, 0, 1, 20, y),
        showText(font.encodeText(text)),
        endText(),
      ]),
      popGraphicsState(),
    );
  }
  const read = await readPages(new Uint8Array(await doc.save({ useObjectStreams: false })));
  return read.map((p) => ({
    text: p.items.map((i) => i.text).join(" "),
    dropped: p.dropped?.map((d) => `${d.rule} ${d.text}`),
  }));
}

describe("W-2147 a line past the clip that the next page prints", () => {
  // Its em box reaches 2 pt into the clip, its letters end below it.
  const past = 40;

  it("is read on the next page only", async () => {
    const [first, second] = await clipped([
      [
        ["the last line shown", 60],
        ["comes on the next page", past],
      ],
      [
        ["comes on the next page", 360],
        ["and goes on there", 340],
      ],
    ]);
    expect(first).toEqual({
      text: "the last line shown",
      dropped: ["W-2147 comes on the next page"],
    });
    expect(second?.text).toBe("comes on the next page and goes on there");
  });

  it("stays when the next page does not have the whole line", async () => {
    const [first] = await clipped([
      [["comes on the next page", past]],
      [["comes on the next page but one", 360]],
    ]);
    expect(first?.text).toBe("comes on the next page");
  });

  it("stays when there is no next page, or its line does not show there either", async () => {
    const line: [string, number] = ["comes on the next page", past];
    const read = await clipped([[line], [line]]);
    expect(read.map((p) => p.text)).toEqual([line[0], line[0]]);
  });

  it("stays when the tops of its letters show", async () => {
    const [first] = await clipped([
      [["a heading of each page", 43]],
      [["a heading of each page", 360]],
    ]);
    expect(first?.text).toBe("a heading of each page");
  });
});
