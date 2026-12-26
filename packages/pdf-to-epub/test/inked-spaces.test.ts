import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { pdfjsExtractor } from "../src/extract/pdfjs.ts";
import { namedPdf, trueType } from "./latin-font.ts";

// PDFs whose table of characters calls letters and digits spaces: the page shows them, the text
// has nothing.

const fonts = createRequire(import.meta.url)
  .resolve("pdfjs-dist/package.json")
  .replace("package.json", "standard_fonts/");
const font = trueType(readFileSync(`${fonts}LiberationSans-Regular.ttf`));

/** The lines as they are read, with "|" between items that stand apart. */
async function read(lines: string[], spaces: string) {
  const session = await pdfjsExtractor().open(
    namedPdf({ font, lines, named: (c) => (spaces.includes(c) ? " " : c) }),
  );
  const out = new Map<number, string>();
  for await (const page of session.pages()) {
    let last: { x: number; width: number } | undefined;
    const items = "items" in page ? [...page.items] : [];
    items.sort((a, b) => a.baseline - b.baseline || a.x - b.x);
    for (const item of items) {
      const line = out.get(item.baseline) ?? "";
      const gap = line && last && item.x - last.x - last.width > 1 ? "|" : "";
      out.set(item.baseline, `${line}${gap}${item.text}`);
      last = item;
    }
  }
  await session.close?.();
  return [...out.values()].map((l) => l.replace(/[\s|]+/g, " ").trim());
}

describe("letters and digits the file calls spaces (W-2306)", () => {
  it("puts them back in their words and numbers", async () => {
    const lines = ["The share was 39% in 2024, and 48% later.", "(35%) or 1024.5 of them", "0.12"];
    expect(await read(lines, "0123456789")).toEqual(lines);
    expect(await read(lines, "Tstrh")).toEqual(lines);
  });

  it("makes an item of a run that is all called spaces", async () => {
    const lines = ["Year", "2016", "2018 2020", "end 48 end"];
    expect(await read(lines, "0123456789")).toEqual(lines);
  });

  it("keeps true spaces as they are", async () => {
    const lines = ["two words  and more", "a b c"];
    expect(await read(lines, "")).toEqual(["two words and more", "a b c"]);
  });

  it("reads a number whole or not at all", async () => {
    // with no other letters "4" is certain and "0" may be "O": "400" does not become "4"
    expect(await read(["(?!)", "400", "(!?)"], "04")).toEqual(["(?!)", "(!?)"]);
    expect(await read(["(?!)", "44", "(!?)"], "4")).toEqual(["(?!)", "44", "(!?)"]);
    // the letters beside it show the order of the font's glyphs
    expect(await read(["abc", "400", "def"], "04")).toEqual(["abc", "400", "def"]);
  });
});
