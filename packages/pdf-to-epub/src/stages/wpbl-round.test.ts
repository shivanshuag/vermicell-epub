// WP-BL: glyphs a subset font adds at free control codes, read from their /Differences names
// (W-1180).
import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { fontDifferences, namedGlyphs } from "../extract/pdfjs.ts";
import { glyphNameToUnicode } from "./s2-glyphs.ts";

const item = (text: string, font = "f1") => ({ text, font });

describe("W-1180 control codes read from the font's glyph names", () => {
  // A subset font with tabular figures, a ligature and a swash capital at free low codes.
  const diffs = new Map<number, string>([
    [31, "one.tf"],
    [30, "two.tf"],
    [29, "zero.tf"],
    [28, "f_f_i"],
    [27, "Q.swash"],
    [26, "quoteright.fr"],
    [65, "A"],
  ]);
  const table = (font: string) => (font === "f1" ? diffs : undefined);

  it("reads figures, ligatures and alternates at control codes (should fire)", () => {
    const out = namedGlyphs(
      [item("\u001e\u001d\u001e\u001f"), item("o\u001cce"), item("\u001euite l\u001aautre")],
      table,
    );
    expect(out.map((i) => i.text)).toEqual(["2021", "office", "2uite l’autre"]);
  });

  it("leaves a code whose name the glyph list cannot read (should not fire)", () => {
    const odd = new Map<number, string>([
      [1, "g123"],
      [2, "f02a"],
      [3, "aininitial"],
    ]);
    const items = [item("\u0001\u0002\u0003")];
    expect(namedGlyphs(items, () => odd)[0]).toBe(items[0]);
  });

  it("leaves fonts with no differences, and text with no control code (should not fire)", () => {
    const items = [item("\u001e", "f2"), item("plain text")];
    const out = namedGlyphs(items, table);
    expect(out[0]).toBe(items[0]);
    expect(out[1]).toBe(items[1]);
  });

  it("never reads a printable code from the names (should not fire)", () => {
    // Code 65 is printable: pdf.js has read it already, whatever its name.
    const out = namedGlyphs(
      [item("A\u001f")],
      () =>
        new Map([
          [65, "B.alt"],
          [31, "one"],
        ]),
    );
    expect(out[0]?.text).toBe("A1");
  });

  it("reads the C1 range too, and a name that gives a control code stays unread", () => {
    const c1 = new Map<number, string>([
      [0x81, "three.osf"],
      [0x82, "uni0007"],
    ]);
    expect(namedGlyphs([item("\u0081\u0082")], () => c1)[0]?.text).toBe("3\u0082");
  });

  it("reads a small capital of a lower-case letter as that letter, of a capital as a capital", () => {
    const sc = new Map<number, string>([
      [1, "Oacute.sc"],
      [2, "a.smcp"],
      [3, "B.c2sc"],
    ]);
    expect(namedGlyphs([item("\u0001\u0002\u0003")], () => sc)[0]?.text).toBe("óaB");
  });

  it("finds a simple font's differences on the page, not a composite font's", () => {
    const objs: Record<string, unknown> = {
      simple: { composite: false, differences: diffs },
      cid: { composite: true, differences: diffs },
      empty: { differences: new Map() },
    };
    const page = {
      commonObjs: { has: (id: string) => id in objs, get: (id: string) => objs[id] },
    } as unknown as PDFPageProxy;
    expect(fontDifferences(page, "simple")).toBe(diffs);
    expect(fontDifferences(page, "cid")).toBeUndefined();
    expect(fontDifferences(page, "empty")).toBeUndefined();
    expect(fontDifferences(page, "missing")).toBeUndefined();
  });

  it("reads suffixed Latin-1 names like their base", () => {
    expect(glyphNameToUnicode("sterling.tab")?.text).toBe("£");
    expect(glyphNameToUnicode("aacute.sc")).toEqual({ text: "á", smallCaps: true });
    expect(glyphNameToUnicode("multiply.lf")?.text).toBe("×");
    expect(glyphNameToUnicode("Lslash")?.text).toBe("Ł");
  });
});
