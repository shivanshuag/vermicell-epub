// W-1740: glyphs whose font tables read them as other than the PDF's map says.
import { describe, expect, it } from "vitest";
import { REPH_MARK } from "../extract/font-tables.ts";
import { pageTextBroken } from "../stages/s4-book-triage.ts";
import type { PageTriage } from "../types.ts";
import { type NamedGlyph, renameByGlyphs, unplacedNames } from "./glyph-units.ts";
import {
  agreedNames,
  compose,
  inDrawingOrder,
  nameByTables,
  tableReading,
  writingOrder,
} from "./shaped.ts";
import { plainThaiForms } from "./thai.ts";

/** Names `texts` (one glyph each, codes 0, 1, …) by `readings` and reads the result's names. */
function named(texts: string[], readings: Array<string[] | undefined>) {
  const glyphs: NamedGlyph[] = texts.map((text, code) => ({ text, code, font: "f" }));
  return nameByTables(glyphs, () => (code) => readings[code]).map((g) => g.named);
}
/** The readings of drawn glyphs as `nameByTables` joins them. */
const drawn = (...parts: string[]) => writingOrder(parts.map((p) => `\uffff${p}`).join(""));

describe("W-1740 a reading against the PDF's text", () => {
  it("replaces a wrong letter and leaves a right one", () => {
    expect(tableReading("ข", ["ก"])).toBe("ก");
    expect(tableReading("ก", ["ก"])).toBeUndefined();
    expect(tableReading("ع", ["ـ"])).toBe("ـ");
  });
  it("takes no reading that is one of several", () => {
    expect(tableReading("ข", ["ก", "ค"])).toBeUndefined();
  });
  it("leaves Bengali as the PDF has it", () => {
    expect(tableReading("খ", ["ক"])).toBeUndefined();
  });
  it("reads presentation forms as their letters, and joined forms alike as one", () => {
    expect(tableReading("ل", ["ﻼ"])).toBe("لا");
    expect(tableReading("ی", ["ﻲ"])).toBeUndefined();
  });
  it("keeps the PDF's digits ASCII, with the value the glyph has", () => {
    expect(tableReading("9", ["٢"])).toBe("2");
    expect(tableReading("2", ["٢"])).toBeUndefined();
    expect(tableReading(".", ["٫"])).toBeUndefined();
  });

  it("reads a digit mapped to another digit or to nothing", () => {
    expect(tableReading("7", ["2"])).toBe("2");
    expect(tableReading("\0", ["0"])).toBe("0");
    expect(tableReading("", ["1"])).toBe("1");
    expect(tableReading(" ", ["1"])).toBe("1");
    expect(tableReading("7", ["7"])).toBeUndefined();
    expect(tableReading("7", ["2", "3"])).toBeUndefined();
    expect(tableReading("a", ["2"])).toBeUndefined();
  });

  it("does not let a private code stand against the letter", () => {
    expect(tableReading("\0", ["נ", "\uf0e0"])).toBe("נ");
    expect(tableReading("\0", ["\uf0e0"])).toBeUndefined();
  });
  it("leaves dotless bodies and marks the word is written without", () => {
    expect(tableReading("ي", ["ٮ"])).toBeUndefined();
    expect(tableReading(" ", ["َ"])).toBeUndefined();
    // One of the two marks a glyph is mapped to, the other drawn beside it.
    expect(tableReading("\u0651\u0650", ["\u0650"])).toBeUndefined();
  });
});

describe("W-1740 a letter drawn in two glyphs", () => {
  it("puts the mark on the glyph that holds the letter", () => {
    // Drawn from the left: the hamza (mapped "أ"), then the lam-alef (mapped "ل").
    expect(named(["أ", "ل"], [["ٔ"], ["ﻻ"]])).toEqual(["", "لأ"]);
    // A hamza drawn in one glyph with its vowel, over the alef; the wrong "ل" has the font read.
    expect(named(["أ", "ا", "ل"], [["\u0654\u064e"], ["ا"], ["ﻻ"]])).toEqual([
      "",
      "أ\u064e".normalize("NFC"),
      "لا",
    ]);
    // With no alef beside it, the glyph stays the letter the PDF has.
    expect(named(["أ", "ب", "ل"], [["\u0654\u064e"], ["ب"], ["ﻻ"]])[0]).toBe("أ");
  });
  it("adds no letter for a blank part of one the tables don't know", () => {
    expect(named([" ", "ى", "9"], [["ﻰ"], undefined, ["٢"]])).toEqual([undefined, undefined, "2"]);
  });
});

describe("W-1740 Indic text in writing order", () => {
  it("puts a sign drawn first after its letters, conjuncts included", () => {
    expect(drawn("ि", "प", "छ")).toBe("पिछ");
    expect(drawn("ि", "स्", "थ", "त")).toBe("स्थित");
  });
  it("puts a reph before its syllable", () => {
    expect(drawn("व", `${REPH_MARK}र्`, "ष")).toBe("र्वष");
    expect(drawn("म", "ा", "ग", `${REPH_MARK}र्`)).toBe("मार्ग");
  });
  it("joins a sign drawn on both sides of a letter", () => {
    expect(drawn("ে", "ক", "া")).toBe("কো");
    expect(drawn("ெ", "க", "ா")).toBe("கொ");
  });
  it("keeps the marks a sign's form draws after the syllable's letters (W-1749)", () => {
    expect(drawn("िं", "स", "ह")).toBe("सिंह");
    expect(drawn("झ", "ु", `ि${REPH_MARK}र्`, "र", "य", "ों")).toBe("झुर्रियों");
  });
  it("ends a syllable at a point of another font", () => {
    expect(writingOrder("\uffffல.\uffffை\uffffக")).toBe("ல.கை");
    // A control code is a glyph of the PDF (W-721), not the marker.
    expect(inDrawingOrder("QXPEHU\u0003")).toBe(false);
  });
  it("composes a Thai vowel drawn in parts", () => {
    expect(compose("นํา")).toBe("นำ");
    expect(compose("นํ้า")).toBe("น้ำ");
  });
});

describe("W-1740 a mark mapped with one its letter draws", () => {
  const TAV = "\u05ea";
  const DAGESH = "\u05bc";
  const QAMATS = "\u05b8";
  it("is not read twice", () => {
    const pair = named([QAMATS + DAGESH, TAV], [[QAMATS], [TAV + DAGESH]]);
    expect(pair).toEqual([QAMATS, TAV + DAGESH]);
  });
  it("is kept when the letter does not hold it", () => {
    const [mark] = named([QAMATS + DAGESH, TAV, "\u05d0"], [[QAMATS], [TAV], ["\u05d1"]]);
    expect(mark ?? QAMATS + DAGESH).toBe(QAMATS + DAGESH);
  });
});

describe("W-1740 items of two fonts", () => {
  it("keeps a printed sign inside a run with a degree sign in another font (W-2076)", () => {
    const prefix = [
      { text: "x", font: "f" },
      { text: " ", font: "f" },
    ];
    const sign = { text: "\u00ad", font: "f", named: "-" };
    const value = [
      { text: "8", font: "f" },
      { text: "°", font: "g" },
    ];
    const items = [{ str: "x 8°", dir: "ltr", fontName: "f" }];
    expect(renameByGlyphs(items, [...prefix, sign, ...value])[0]?.str).toBe("x -8°");
    expect(renameByGlyphs(items, [...prefix, ...value, sign])).toBe(items);
    expect(renameByGlyphs(items, [...prefix, { ...sign, font: "g" }, ...value])).toBe(items);
  });

  it("names the glyphs of one that ends in another font's point", () => {
    const glyphs: NamedGlyph[] = [
      { text: "ข", code: 1, font: "f", named: "ก" },
      { text: ".", font: "g" },
    ];
    const items = [{ str: "ข.", dir: "ltr", fontName: "f" }];
    expect(renameByGlyphs(items, glyphs)[0]?.str).toBe("ก.");
  });
});

describe("W-1740 a letter the PDF has as a space", () => {
  // "दिखा", every glyph placed by a move of its own; the "ख" is mapped to a space
  const glyphs = (near: boolean): NamedGlyph[] =>
    [
      { text: "द", code: 1 },
      { text: "ि", code: 2 },
      { text: " ", code: 3, named: "ख" },
      { text: "ा", code: 4 },
    ].map((g) => ({ ...g, font: "f", moved: true, ...(near ? { near } : {}) }));
  const items = ["दि", " ", "ा"].map((str) => ({ str, dir: "ltr", fontName: "f" }));

  it("goes into its word when it stands where the last glyph ended (should fire)", () => {
    const used = new Set<number>();
    const out = renameByGlyphs(items, glyphs(true), undefined, used);
    expect(out.map((i) => i.str).join("")).toBe("दिखा");
    expect(unplacedNames(glyphs(true), used)).toEqual([]);
  });

  it("is reported when it stands elsewhere (should not fire)", () => {
    const used = new Set<number>();
    expect(renameByGlyphs(items, glyphs(false), undefined, used)).toBe(items);
    expect(unplacedNames(glyphs(false), used)).toEqual(["ख"]);
  });
});

describe("W-1740 a legacy font beside repaired text", () => {
  const page = (reread: boolean): PageTriage =>
    ({
      index: 0,
      kind: "text",
      chars: 400,
      letters: 350,
      garble: { replacement: 0, privateUse: 0, control: 0, unmapped: 0 },
      script: {
        devanagari: 50,
        badMatras: 0,
        latinLetters: 300,
        latinWords: 60,
        oddLatinWords: 20,
      },
      ...(reread ? { reread } : {}),
    }) as unknown as PageTriage;
  it("still counts against the page when the book declares no language", () => {
    expect(pageTextBroken(page(true))).toBe(true);
    expect(pageTextBroken(page(false))).toBe(false);
  });
  it("is not taken from the addresses in an English reference list", () => {
    const english = page(true);
    if (english.script) english.script.oddLatinWords = 5;
    expect(pageTextBroken(english)).toBe(false);
  });
});

describe("W-1740 names of glyph objects pdf.js shares", () => {
  const [alef, lam] = [{}, {}];
  const objects = new Map([alef, lam, alef].map((o, i) => [i, o]));
  const before: NamedGlyph[] = ["ا", "ل", "ا"].map((text, code) => ({ text, code, font: "f" }));
  const after = (...names: Array<string | undefined>) =>
    before.map((g, i) => (names[i] === undefined ? g : { ...g, named: names[i] }));
  it("takes a name every place of the object agrees on", () => {
    expect([...agreedNames(before, after("أ", undefined, "أ"), objects)]).toEqual([[alef, "أ"]]);
  });
  it("leaves an object only one of its places renames", () => {
    expect(agreedNames(before, after("أ"), objects).size).toBe(0);
    expect(agreedNames(before, after(undefined, "لا", "أ"), objects).get(alef)).toBeUndefined();
  });
});

describe("W-1742 Thai letters with private codes", () => {
  it("gives the plain letter or mark", () => {
    expect(plainThaiForms("ศาสตร ปที่ ผูชวย")).toBe("ศาสตร์ ปีที่ ผู้ช่วย");
    expect(plainThaiForms("")).toBe("ฐญั็ฺ");
    expect(plainThaiForms("")).toBe("");
  });
});
