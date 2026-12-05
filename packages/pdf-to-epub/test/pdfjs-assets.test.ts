// The browser copies of pdf.js's data files (assets/pdfjs, made by scripts/pdfjs-assets.mts)
// must match the installed pdfjs-dist, and the paths src/extract/pdfjs.ts builds for a browser
// bundle must point at them.

import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assetDiff } from "../scripts/pdfjs-assets.mts";

describe("pdf.js assets", () => {
  it("match the installed pdfjs-dist", () => {
    expect(assetDiff()).toEqual([]);
  });

  it("are where the extractor's browser paths point", () => {
    const src = readFileSync(new URL("../src/extract/pdfjs.ts", import.meta.url), "utf8");
    const paths = [...src.matchAll(/new URL\(`(\.\.\/\.\.\/assets\/pdfjs\/[^`$]+)\$\{name\}/g)].map(
      (m) => m[1] as string,
    );
    expect(paths).toEqual([
      "../../assets/pdfjs/cmaps/",
      "../../assets/pdfjs/standard_fonts/",
      "../../assets/pdfjs/wasm/",
    ]);
    const base = new URL("../src/extract/pdfjs.ts", import.meta.url);
    expect(existsSync(new URL(`${paths[0]}UniGB-UCS2-H.bcmap`, base))).toBe(true);
    expect(existsSync(new URL(`${paths[1]}FoxitSerif.pfb`, base))).toBe(true);
    expect(existsSync(new URL(`${paths[2]}openjpeg.wasm`, base))).toBe(true);
  });
});
