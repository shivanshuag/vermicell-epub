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

  // W-1297: the browser's Helvetica stand-ins, Liberation Sans 2.1.5 under the SIL OFL.
  it("include the four Liberation Sans faces pdf.js asks for, with their licence", () => {
    const src = readFileSync(new URL("../src/extract/pdfjs.ts", import.meta.url), "utf8");
    expect(src).toContain("new URL(`../../assets/liberation/");
    const dir = new URL("../assets/liberation/", import.meta.url);
    for (const face of ["Regular", "Bold", "Italic", "BoldItalic"])
      expect(existsSync(new URL(`LiberationSans-${face}.ttf`, dir))).toBe(true);
    expect(readFileSync(new URL("LICENSE", dir), "utf8")).toContain(
      "SIL OPEN FONT LICENSE Version 1.1",
    );
  });
});
