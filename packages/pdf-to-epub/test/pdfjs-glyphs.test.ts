import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { pdfjsExtractor } from "../src/extract/pdfjs.ts";
import { namedPdf, trueType } from "./latin-font.ts";

it("W-2452: a composite glyph keeps its accent on first and repeated drawing", async () => {
  const path = createRequire(import.meta.url)
    .resolve("pdfjs-dist/package.json")
    .replace("package.json", "standard_fonts/LiberationSans-Regular.ttf");
  const font = trueType(readFileSync(path));
  async function ink(letter: string) {
    const session = await pdfjsExtractor().open(namedPdf({ font, lines: [letter], size: 28 }));
    try {
      const draw = async () => {
        const result = await session.render?.(0, { scale: 1, raw: true });
        if (!result?.rgba) throw new Error("Missing glyph drawing");
        return result.rgba.data.reduce(
          (total, channel, i) => total + (i % 4 === 0 ? 255 - channel : 0),
          0,
        );
      };
      const first = await draw();
      expect(await draw()).toBe(first);
      return first;
    } finally {
      await session.close();
    }
  }
  const base = await ink("e");
  expect(base).toBeGreaterThan(0);
  expect(await ink("é")).toBeGreaterThan(base);
});
