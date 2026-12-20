import { unzipSync } from "fflate";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { expect, it } from "vitest";
import { extractor, makePdf, type PageSpec } from "../../test/pdf.ts";
import { convertPdf } from "../index.ts";

it("W-1570 keeps zero-advance plot markers in figures, but pictures a page with even one outside", async () => {
  // Identical marker fonts on two plots. The second page has one extra marker in the body.
  const words = ["Carbon", "Silicon", "Nitrogen", "Phosphorus", "Lithium"];
  const pages = words.map(
    (w, i): PageSpec => ({
      texts: [
        ...(i === 1 ? [{ text: "X", font: "Courier" as const, x: 40, y: 304, size: 10 }] : []),
        { text: `${w} plotted in the following section ${i + 1}.`, x: 42, y: 41, size: 11 },
        ...Array.from({ length: 8 }, (_, k) => ({
          text:
            w +
            " samples were cooled slowly in trial " +
            (i + 1) +
            "." +
            (k + 1) +
            " before analysis.",
          x: 42,
          y: 330 + k * 16,
          size: 11,
        })),
        ...(i >= 2
          ? []
          : [
              {
                text: `Figure ${i + 1}. ${w} measurements during cooling.`,
                x: 65,
                y: 260,
                size: 10,
              },
              ...Array.from({ length: 28 }, (_, k) => ({
                text: k % 2 === 0 ? "X" : "Y",
                font: "Courier" as const,
                x: 76 + k * 9,
                y: 170 - 47 * Math.sin((k + i) * 0.14),
                size: 8,
              })),
            ]),
      ],
      images:
        i >= 2
          ? []
          : [
              {
                x: 56,
                y: 65,
                width: 300,
                height: 173,
                pixels: [200, 110],
                paint: (x, y) =>
                  (x + i) % 20 === 0 || y % 20 === 0 ? [120, 120, 150] : [234, 237, 240],
              },
            ],
    }),
  );
  const doc = await PDFDocument.load(await makePdf(pages));
  for (const [, d] of doc.context.enumerateIndirectObjects()) {
    if (!(d instanceof PDFDict) || d.get(PDFName.of("BaseFont"))?.toString() !== "/Courier")
      continue;
    d.set(PDFName.of("FirstChar"), doc.context.obj(88));
    d.set(PDFName.of("LastChar"), doc.context.obj(89));
    d.set(PDFName.of("Widths"), doc.context.obj([0, 0]));
  }
  for (const [i, page] of doc.getPages().slice(0, 2).entries()) {
    const pt = (k: number) => ({
      x: 79 + k * 9,
      y: 595 - (170 - 47 * Math.sin((k + i) * 0.14)) + 3,
    });
    for (let k = 0; k < 27; k++) page.drawLine({ start: pt(k), end: pt(k + 1), thickness: 1 });
    page.drawLine({ start: { x: 62, y: 366 }, end: { x: 355, y: 366 }, thickness: 1 });
    page.drawLine({ start: { x: 62, y: 366 }, end: { x: 62, y: 516 }, thickness: 1 });
  }

  const result = await convertPdf(await doc.save(), { extractor });
  const files = unzipSync(result.epub as Uint8Array);
  const pictures = Object.keys(files).filter((f) => f.includes("/images/"));
  expect(pictures.some((f) => f.includes("page-p2."))).toBe(true);
  expect(pictures.some((f) => f.includes("page-p1."))).toBe(false);
  expect(pictures.some((f) => f.includes("float-p1-"))).toBe(true);
  const body = Object.entries(files)
    .filter(([path]) => path.endsWith(".xhtml"))
    .map(([, bytes]) => new TextDecoder().decode(bytes))
    .join("");
  expect(body).toContain("Carbon samples were cooled");
  expect(body).not.toContain("Silicon samples were cooled");
  expect(body).not.toMatch(/[XY]{2}/);
  expect(pictures.some((f) => f.includes("float-p2-"))).toBe(false);
});
