import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { extractor, makePdf, readPages } from "../../test/pdf.ts";
import { convertPdf } from "../index.ts";
import { fontStyle } from "../stages/fonts.ts";
import { evenScanLayer } from "./scan-layer.ts";

// A reading program's layer: each word in Courier, its size taken from the height of its letters.
const words = (line: string, y: number) => {
  let x = 40;
  return line.split(" ").map((text) => {
    const size = /[bdfhklt]/.test(text) ? 8 : 6;
    const at = { text, x, y: y + (size - 6) / 2, size, font: "Courier" as const };
    x += (text.length + 1) * 0.6 * 8;
    return at;
  });
};
const LINES = [
  "he came to the ward on the third of may in a fever",
  "and said that he had been unwell for more than six",
  "days in a row but his work as a cook was so easy",
  "that no one had seen how ill he was at the time.",
];
const texts = LINES.flatMap((l, i) => words(l, 100 + 10 * i));

describe("W-2127 the text layer of a scan, painted under it", () => {
  it("says nothing of the print's face, size or baseline", async () => {
    const [page] = await readPages(await makePdf([{ texts, scan: true }]));
    const items = page?.items.filter((i) => i.text.trim()) ?? [];
    expect(new Set(items.map((i) => i.size)).size).toBe(1);
    expect(new Set(items.map((i) => i.baseline.toFixed(1))).size).toBe(LINES.length);
    for (const font of Object.values(page?.fonts ?? {})) expect(fontStyle(font).mono).toBe(false);
  });

  it("reads the words of a line as one text, up to a gap wider than a word space", () => {
    const item = (text: string, x: number, width: number, size: number) => ({
      ...{ text, x, width, size, baseline: 100, y: 100 - size, height: size },
      ...{ angle: 0, font: "f", dir: "ltr" as const },
    });
    const fonts = { f: { id: "f", name: "Courier", unseen: true } } as never;
    const row = [
      item("a", 20, 5, 6),
      item("full ", 28, 22, 8),
      item("line", 50, 18, 8),
      item("beside", 90, 30, 8),
    ];
    const read = evenScanLayer(row, fonts);
    expect(read.map((i) => [i.text, i.x, i.width])).toEqual([
      ["a full line", 20, 48],
      ["beside", 90, 30],
    ]);
  });

  it("leaves text that shows, with its own sizes", async () => {
    const [page] = await readPages(await makePdf([{ texts }]));
    expect(new Set(page?.items.map((i) => i.size)).size).toBeGreaterThan(1);
    for (const font of Object.values(page?.fonts ?? {})) expect(fontStyle(font).mono).toBe(true);
  });

  it("becomes prose, and the report warns", async () => {
    const result = await convertPdf(await makePdf([{ texts, scan: true }]), { extractor });
    const files = unzipSync(result.epub as Uint8Array);
    const book = Object.keys(files)
      .filter((n) => /ch\d+\.xhtml$/.test(n))
      .map((n) => strFromU8(files[n] as Uint8Array))
      .join("");
    expect(book).not.toContain("<pre");
    expect(book).toContain("in a fever and said that he had been unwell for more than six days");
    expect(result.report.rules["W-2127"]).toBe(1);
    expect(result.report.warnings.join()).toContain("scan-layer");
  });
});
