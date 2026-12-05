// WP-K3 round: text a transparency group's box hides (W-280).

import {
  beginText,
  concatTransformationMatrix,
  drawObject,
  endText,
  moveText,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
  setFontAndSize,
  showText,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { makePdf, readPages } from "../../test/pdf.ts";
import { joinHyphenDrops } from "../extract/pdfjs.ts";

/** A page with body text, and a form drawn at (100, 300) (PDF space) whose box is 200 × 40:
 * one label inside the box, one far outside it. With `group`, the form is a transparency group. */
async function formPdf(group: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Body text that is always shown.", { x: 50, y: 700, size: 11, font });
  const line = (x: number, y: number, text: string) => [
    beginText(),
    setFontAndSize("F1", 6),
    moveText(x, y),
    showText(font.encodeText(text)),
    endText(),
  ];
  const form = doc.context.formXObject(
    [...line(10, 20, "Shown label"), ...line(300, 150, "Hidden label")],
    {
      BBox: [0, 0, 200, 40],
      Matrix: [1, 0, 0, 1, 0, 0],
      Resources: { Font: { F1: font.ref } },
      ...(group ? { Group: { Type: "Group", S: "Transparency" } } : {}),
    },
  );
  const ref = doc.context.register(form);
  page.node.setXObject(PDFName.of("Fm1"), ref);
  page.pushOperators(
    pushGraphicsState(),
    // A transform before the form, as producers place a pasted figure.
    concatTransformationMatrix(1, 0, 0, 1, 100, 300),
    drawObject("Fm1"),
    popGraphicsState(),
  );
  return new Uint8Array(await doc.save());
}

describe("W-280 a transparency group's box clips its text (WP-K3)", () => {
  it("drops text outside a group form's box, keeps the label inside (should fire)", async () => {
    const [page] = await readPages(await formPdf(true));
    const text = page?.items.map((i) => i.text).join(" ") ?? "";
    expect(text).toContain("Body text");
    expect(text).toContain("Shown label");
    expect(text).not.toContain("Hidden label");
    expect(page?.dropped?.map((d) => d.text).join(" ")).toContain("Hidden label");
  });

  it("treats a plain form the same way (should fire)", async () => {
    const [page] = await readPages(await formPdf(false));
    const text = page?.items.map((i) => i.text).join(" ") ?? "";
    expect(text).toContain("Shown label");
    expect(text).not.toContain("Hidden label");
  });
});

describe("W-281 hidden lines cut by a hyphen go to the ledger whole (WP-K3)", () => {
  it("joins a hyphen-ended drop with the next one (should fire)", () => {
    const out = joinHyphenDrops([{ text: "although the differ-" }, { text: "ence dropped below" }]);
    expect(out.map((d) => d.text)).toEqual(["although the difference", "dropped below"]);
  });

  it("moves only the cut word's end, so a chain of hidden lines stays one entry per line (WP-K4)", () => {
    const out = joinHyphenDrops([
      { text: "acids. In recent years, several methods were developed for its determi-" },
      { text: "nation and quantification, such as mass detection applied to the samples. How-" },
      { text: "ever, they require derivatization of the acids" },
      { text: "word-" },
      { text: "less" },
    ]);
    expect(out.map((d) => d.text)).toEqual([
      "acids. In recent years, several methods were developed for its determination",
      "and quantification, such as mass detection applied to the samples. However,",
      "they require derivatization of the acids",
      "wordless",
    ]);
  });

  it("keeps drops apart when no word is cut (should not fire)", () => {
    const out = joinHyphenDrops([{ text: "Section 4.1-" }, { text: "Results" }, { text: "plain" }]);
    expect(out).toHaveLength(3);
  });
});

describe("W-282 a hidden copy a point off the shown line is still hidden (WP-K3)", () => {
  const box = { x: 40, y: 500, width: 200, height: 60 };
  it("drops the hidden copy set 0.8 pt off the shown one (should fire)", async () => {
    const bytes = await makePdf([
      {
        texts: [
          { text: "Shown caption line", x: 40, y: 300 },
          { text: "Hidden pasted copy", x: 40.8, y: 300.9, clip: box },
        ],
      },
    ]);
    const [page] = await readPages(bytes);
    const text = page?.items.map((i) => i.text).join(" ") ?? "";
    expect(text).toContain("Shown caption line");
    expect(text).not.toContain("Hidden pasted copy");
  });

  it("keeps text drawn twice at the same point, once clipped (should not fire)", async () => {
    const bytes = await makePdf([
      {
        texts: [
          { text: "Drawn twice", x: 40, y: 300, clip: box },
          { text: "Drawn twice", x: 40, y: 300 },
        ],
      },
    ]);
    const [page] = await readPages(bytes);
    expect(page?.items.map((i) => i.text).join(" ")).toContain("Drawn twice");
  });
});
