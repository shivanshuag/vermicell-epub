// WP-BP: glyphs pdf.js misreads (sent to U+FFFD, or passed on as their own code because their
// names are outside its glyph list) read from the names the font's /Differences give them
// (W-1181).

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFPageProxy } from "pdfjs-dist/types/src/display/api";
import { describe, expect, it } from "vitest";
import { formMarkLag, glyphNameText, pageGlyphs } from "../extract/pdfjs.ts";
import { type NamedGlyph, renameByGlyphs } from "../script/glyph-units.ts";

const { OPS } = pdfjs;
const FFFD = "�";

describe("W-1181 the text of a misread glyph's name", () => {
  it("reads a glyph sent to U+FFFD from its name (should fire)", () => {
    expect(glyphNameText("uni0628", 66, FFFD)).toBe("ب");
    expect(glyphNameText("bar", 124, FFFD)).toBe("|");
    // W-2075: a ligature a table gives as a sign or a control code
    expect(glyphNameText("ff", 33, "↵")).toBe(glyphNameText("ff", 33, FFFD));
    expect(glyphNameText("f_i", 34, "\u0000")).toBe("fi");
    expect(glyphNameText("ff", 33, "V")).toBeUndefined();
    expect(glyphNameText("minus", 33, "↵")).toBeUndefined();
  });

  it("WP-CH: reads a glyph pdf.js sent to private use from a name it could not read", () => {
    expect(glyphNameText("space_dotbelowcomb", 220, "")).toBe("̣");
    expect(glyphNameText("one.lin", 0x31, "")).toBe("1");
    expect(glyphNameText("uniF644", 149, "")).toBeUndefined();
    expect(glyphNameText("g123", 149, "")).toBeUndefined();
  });

  it("reads a code passed on as itself when its name is outside the list (should fire)", () => {
    expect(glyphNameText("two.oldstyle", 0x81, "\u0081")).toBe("2");
    expect(glyphNameText("uni0646.init", 0xcd, "Í")).toBe("ن");
    expect(glyphNameText("uni06440627", 0xa7, "§")).toBe("لا");
    expect(glyphNameText("zero.oldstyle", 9, "\t")).toBe("0");
    expect(glyphNameText("one.lin", 0xad, "­")).toBe("1");
  });

  it("leaves names pdf.js reads, case changes, white space and odd codes (should not fire)", () => {
    // pdf.js reads "Iacute" itself: what it gave is what the font says.
    expect(glyphNameText("Iacute", 0xcd, "Í")).toBeUndefined();
    expect(glyphNameText("a.alt", 97, "a")).toBeUndefined();
    expect(glyphNameText("A.swash", 97, "a")).toBeUndefined();
    expect(glyphNameText("space.alt", 0x81, "\u0081")).toBeUndefined();
    expect(glyphNameText("uni0009", 66, FFFD)).toBeUndefined();
    // pdf.js gave another character than the code: the font's ToUnicode said so.
    expect(glyphNameText("two.oldstyle", 0x81, "x")).toBeUndefined();
  });
});

const glyphs = (text: string, font = "f1", named: Record<number, string> = {}): NamedGlyph[] =>
  [...text].map((c, i) =>
    named[i] === undefined ? { text: c, font } : { text: c, font, named: named[i] as string },
  );
const item = (str: string, dir = "ltr", fontName = "f1") => ({ str, dir, fontName });

describe("W-1181 items read again with their glyphs' names", () => {
  it("puts a named glyph's text in its item (should fire)", () => {
    const g = glyphs("Friedl®nder", "f1", { 6: "ä" });
    const out = renameByGlyphs([item("Friedl®nder")], g);
    expect(out[0]?.str).toBe("Friedländer");
  });

  it("tells a comma from a hyphen the font calls a comma, item by item (W-2076)", () => {
    // "a, b" and a cell that is a hyphen: the comma's item is not the cell
    const g = glyphs("a,b,c", "f1", { 3: "-" });
    const out = renameByGlyphs([item("a"), item(","), item("b"), item(","), item("c")], g);
    expect(out.map((i) => i.str)).toEqual(["a", ",", "b", "-", "c"]);
  });

  it("reads several items in drawing order, each from its own glyphs (should fire)", () => {
    const g = [
      ...glyphs("in §¨", "f1", { 3: "1", 4: "9" }),
      ...glyphs("§¨", "f1", { 0: "1", 1: "9" }),
    ];
    const done = new Set<number>();
    const out = renameByGlyphs([item("in §¨"), item("§¨")], g, done);
    expect(out.map((e) => e.str)).toEqual(["in 19", "19"]);
    expect([...done]).toEqual([0, 1]);
  });

  it("gives a right-to-left word its letters in reading order (should fire)", () => {
    // "على" drawn left to right as one glyph for "لى" passed on as its code, then "ع"; pdf.js
    // reads the drawn order as logical and gives it back reordered.
    const g = [
      { text: "§", font: "f1", named: "لى" },
      { text: "ع", font: "f1" },
    ];
    const out = renameByGlyphs([item("ع§", "rtl")], g);
    expect(out[0]?.str).toBe("على");
    expect(out[0]?.dir).toBe("rtl");
  });

  it("puts a named glyph pdf.js read as white space where its space was (should fire)", () => {
    const g = glyphs("19\t2", "f1", { 2: "3" });
    expect(renameByGlyphs([item("19 2")], g)[0]?.str).toBe("1932");
  });

  it("puts back a named glyph pdf.js left out as an invisible mark (should fire)", () => {
    // between two glyphs, and before the item's first one
    expect(renameByGlyphs([item("20")], glyphs("2­0", "f1", { 1: "2" }))[0]?.str).toBe("220");
    expect(renameByGlyphs([item("9")], glyphs("­9", "f1", { 0: "1" }))[0]?.str).toBe("19");
  });

  it("gives an invisible named glyph to one item only (should not fire twice)", () => {
    const g = glyphs("ab­cd", "f1", { 2: "x" });
    const out = renameByGlyphs([item("ab"), item("cd")], g);
    expect(out.map((e) => e.str)).toEqual(["abx", "cd"]);
  });

  it("keeps a named mark with the run it is drawn in, not the next line's (should fire)", () => {
    // "in 193" then "2" drawn as a soft hyphen at the line's end; the next line starts "and"
    const g = [
      ...glyphs("in 193­", "f1", { 6: "2" }),
      { ...(glyphs("a")[0] as NamedGlyph), moved: true },
      ...glyphs("nd"),
    ];
    const out = renameByGlyphs([{ ...item("in 193"), hasEOL: true }, item("and")], g);
    expect(out.map((e) => e.str)).toEqual(["in 1932", "and"]);
  });

  it("leaves a named mark drawn after a move to the item drawn there (should not fire)", () => {
    // "22" starts a line, both drawn as soft hyphens after the move; the line before ends "on"
    const g = [
      ...glyphs("on"),
      { text: "­", font: "f1", named: "2", moved: true },
      ...glyphs("­ 000", "f1", { 0: "2" }),
    ];
    const out = renameByGlyphs([{ ...item("on"), hasEOL: true }, item(" 000")], g);
    expect(out.map((e) => e.str)).toEqual(["on", "22 000"]);
  });

  it("takes away the space item pdf.js made of a white glyph the item before took (should fire)", () => {
    // "Educatio" + "n": the "o" passed on as a carriage return, which pdf.js gave an item " "
    const g = glyphs("Educati\rn", "f1", { 7: "o" });
    const out = renameByGlyphs([item("Educati"), item(" "), item("n")], g);
    expect(out.map((e) => e.str).join("")).toBe("Education");
  });

  it("leaves items of another font and items it cannot match (should not fire)", () => {
    const g = glyphs("Friedl®nder", "f1", { 6: "ä" });
    const items = [item("Friedl®nder", "ltr", "f2"), item("Erl®uterung")];
    expect(renameByGlyphs(items, g)).toBe(items);
  });

  it("changes nothing without a named glyph (should not fire)", () => {
    const items = [item("plain")];
    expect(renameByGlyphs(items, glyphs("plain"))).toBe(items);
  });
});

describe("W-1181 the page's glyphs", () => {
  const page = (differences: Map<number, string>, composite = false) =>
    ({
      commonObjs: {
        has: (id: string) => id === "f1",
        get: () => ({ composite, differences }),
      },
    }) as unknown as PDFPageProxy;
  const ops = (shown: Array<{ unicode: string; originalCharCode: number }>) => ({
    fnArray: [OPS.beginText, OPS.setFont, OPS.showText],
    argsArray: [null, ["f1", 10], [shown.map((g) => ({ ...g, width: 500 }))]],
  });

  it("keeps a reassigned code local to its Type 1 subset (W-2615)", () => {
    const face = (name: string, glyph: string, type = "Type1") => ({
      type,
      name,
      differences: new Map([[46, glyph]]),
    });
    const p = {
      commonObjs: new Map([
        ["a", face("ABCDEF+CMMI10", "pi")],
        ["b", face("FEDCBA+CMSY7", "approxequal")],
        ["c", face("GHIJKL+CMMI10", "pi", "TrueType")],
      ]),
    } as unknown as PDFPageProxy;
    const glyph = () => ({ unicode: "⇡", originalCharCode: 46, width: 500 });
    const result = pageGlyphs(pdfjs, p, {
      fnArray: [
        OPS.beginText,
        OPS.setFont,
        OPS.showText,
        OPS.setFont,
        OPS.showText,
        OPS.setFont,
        OPS.showText,
      ],
      argsArray: [null, ["a", 10], [[glyph()]], ["b", 7], [[glyph()]], ["c", 10], [[glyph()]]],
    });
    expect(result.glyphs.map((g) => g.named)).toEqual(["π", "≈", undefined]);
  });

  it("reads a printed sign before digits without renaming the same soft break in words", () => {
    const p = {
      commonObjs: new Map<string, object>([
        ["f1", {}],
        ["f1_path_X", { path: [0, 0.04, 0.2, 1, 0.3, 0.2, 1, 0.3, 0.26, 1, 0.04, 0.26, 4] }],
      ]),
    } as unknown as PDFPageProxy;
    const read = (width: number) => {
      const bar = { unicode: "\u00ad", originalCharCode: 45, width, fontChar: "X" };
      const list = [..."gentle\u00admen in \u00ad8 xy\u00ad4"].map((unicode) =>
        unicode === bar.unicode
          ? bar
          : { unicode, originalCharCode: unicode.charCodeAt(0), width: 500 },
      );
      const result = pageGlyphs(pdfjs, p, {
        fnArray: [OPS.beginText, OPS.setFont, OPS.showText],
        argsArray: [null, ["f1", 10], [list]],
      });
      expect(result.names.has(bar)).toBe(false);
      return renameByGlyphs([item("gentlemen in 8 xy4")], result.glyphs)[0]?.str;
    };
    expect(read(300)).toBe("gentlemen in -8 xy4");
    expect(read(0)).toBe("gentlemen in 8 xy4");
  });

  it("names a simple font's misread glyphs (should fire)", () => {
    const d = new Map([[1, "uni0628"]]);
    const out = pageGlyphs(pdfjs, page(d), ops([{ unicode: FFFD, originalCharCode: 1 }]));
    expect(out.glyphs).toEqual([{ text: FFFD, font: "f1", named: "ب", moved: true }]);
    expect(out.names.size).toBe(1);
  });

  it("tells a glyph moved to where the last one ended from one moved elsewhere (W-1740)", () => {
    const shown = (unicode: string) => [[{ unicode, originalCharCode: 1, width: 500 }]];
    const M = OPS.setLeadingMoveText;
    const out = pageGlyphs(pdfjs, page(new Map()), {
      fnArray: [OPS.beginText, OPS.setFont, ...[0, 1, 2, 3, 4].flatMap(() => [M, OPS.showText])],
      argsArray: [
        null,
        ["f1", 10],
        ...[
          [[50, 700], shown("a")],
          [[5, 0], shown(" ")],
          [[8, 0], shown("b")],
        ].flat(),
        ...[
          [[8, 0], shown("c")],
          [[5, -12], shown("d")],
        ].flat(),
      ],
    });
    expect(out.glyphs.map((g) => g.near === true)).toEqual([false, true, true, false, false]);
  });

  it("leaves a composite font's glyphs (should not fire)", () => {
    const d = new Map([[1, "uni0628"]]);
    const out = pageGlyphs(pdfjs, page(d, true), ops([{ unicode: FFFD, originalCharCode: 1 }]));
    expect(out.glyphs[0]?.named).toBeUndefined();
  });

  it("leaves a glyph sent to U+FFFD whose character the font's other glyphs have (should not fire)", () => {
    // the second half of a Thai sara am, and a tone mark drawn again higher up
    const d = new Map([
      [1, "uni0E32"],
      [2, "uni0E48.small"],
    ]);
    const out = pageGlyphs(
      pdfjs,
      page(d),
      ops([
        { unicode: "ำ", originalCharCode: 0xd3 },
        { unicode: FFFD, originalCharCode: 1 },
        { unicode: "่", originalCharCode: 0xe8 },
        { unicode: FFFD, originalCharCode: 2 },
      ]),
    );
    expect(out.glyphs.every((g) => g.named === undefined)).toBe(true);
  });
});

describe("W-1181 with W-924: an item starting with a named glyph", () => {
  const g = (unicode: string, width: number) => ({ unicode, width, isSpace: false });
  // "ab", a zero width space drawn 500 wide, then a glyph passed on as U+0081 named "0".
  const named = g("\u0081", 500);
  const ops = {
    fnArray: [OPS.beginText, OPS.setFont, OPS.setTextMatrix, OPS.showText],
    argsArray: [
      null,
      ["f1", 20],
      [[1, 0, 0, 1, 50, 500]],
      [[g("a", 500), g("b", 500), g("​", 500), named]],
    ],
  };
  // As pdf.js gives them (the mark's advance lost), the second read from its name.
  const items = () =>
    [
      { str: "ab", transform: [20, 0, 0, 20, 50, 500], width: 20 },
      { str: "0", transform: [20, 0, 0, 20, 70, 500], width: 10 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
  const xOf = (list: Parameters<typeof formMarkLag>[2]) =>
    (list[1] as { transform: number[] }).transform[4];

  it("moves it by the lost advance when its name's text starts it (should fire)", () => {
    expect(xOf(formMarkLag(pdfjs, ops, items(), new Map([[named, "0"]])))).toBe(80);
  });

  it("does not move it without the name (should not fire)", () => {
    expect(xOf(formMarkLag(pdfjs, ops, items()))).toBe(70);
  });
});

describe("W-1181 with W-924: a named glyph pdf.js left out as a soft hyphen", () => {
  const g = (unicode: string, width: number) => ({ unicode, width, isSpace: false });
  const shy = g("­", 500);
  const ops = (shown: unknown[]) => ({
    fnArray: [OPS.beginText, OPS.setFont, OPS.setTextMatrix, OPS.showText],
    argsArray: [null, ["f1", 20], [[1, 0, 0, 1, 50, 500]], [shown]],
  });
  const one = (str: string, width: number) =>
    [{ str, transform: [20, 0, 0, 20, 50, 500], width }] as unknown as Parameters<
      typeof formMarkLag
    >[2];
  const at = (list: Parameters<typeof formMarkLag>[2]) => {
    const e = list[0] as { transform: number[]; width: number };
    return [e.transform[4], e.width];
  };

  it("keeps an item that starts with it where it is drawn, as wide as all its glyphs (should fire)", () => {
    // "200": the "2" drawn at a soft hyphen's code; pdf.js gave "00" at the line's start
    const out = formMarkLag(
      pdfjs,
      ops([shy, g("0", 500), g("0", 500)]),
      one("200", 20),
      new Map([[shy, "2"]]),
    );
    expect(at(out)).toEqual([50, 30]);
  });

  it("widens an item that holds it after a letter (should fire)", () => {
    const out = formMarkLag(
      pdfjs,
      ops([g("a", 500), shy, g("c", 500)]),
      one("abc", 20),
      new Map([[shy, "b"]]),
    );
    expect(at(out)).toEqual([50, 30]);
  });

  it("moves the item as W-924 does without the name (should not fire)", () => {
    expect(at(formMarkLag(pdfjs, ops([shy, g("0", 500), g("0", 500)]), one("00", 20)))).toEqual([
      60, 20,
    ]);
  });
});

describe("W-1743 renameByGlyphs: Arabic marks", () => {
  const g = (text: string, more = {}) => ({ text, font: "f", moved: true, ...more });
  const mark = (text: string) => g(text, { named: "َٔ", mark: true, code: 2 });
  const item = (str: string, dir = "rtl") => ({ str, dir, fontName: "f" });
  const strs = (items: Array<{ str: string }>) => items.map((i) => i.str);
  it("gives a mark pdf.js dropped to the letter drawn before it, and to no other alef", () => {
    // pdf.js drops white space, and its bidi step drops ">".
    for (const code of ["\n", ">"]) {
      const glyphs = [g("ا"), g("ب"), g("ا"), mark(code), g("ن"), g("ا")];
      const out = renameByGlyphs([item("ا"), item("ب"), item("ا"), item("ن"), item("ا")], glyphs);
      expect(strs(out)).toEqual(["ا", "ب", "َٔا", "ن", "ا"]);
    }
  });
  it("reads a mark that is an item of its own there", () => {
    const glyphs = [g("ا"), mark(">"), g("ن")];
    const out = renameByGlyphs([item("ا"), item(">", "ltr"), item("ن")], glyphs);
    expect(strs(out)).toEqual(["ا", "َٔ", "ن"]);
  });
});
