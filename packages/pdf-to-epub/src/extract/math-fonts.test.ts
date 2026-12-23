import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFPageProxy } from "pdfjs-dist/types/src/display/api";
import { describe, expect, it } from "vitest";
import type { ShapedFont } from "./actual-text.ts";
import {
  OML,
  OMS,
  outlineDenies,
  outlineSign,
  readFontGlyphs,
  UNREAD_GLYPH,
} from "./math-fonts.ts";
import { pageGlyphs, readShapedGlyphs } from "./pdfjs.ts";

// pdf.js DrawOPS: 0 move, 1 line, 2 curve, 4 close
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  0,
  x0,
  y0,
  1,
  x1,
  y0,
  1,
  x1,
  y1,
  1,
  x0,
  y1,
  4,
];
const equals = [...rect(0.05, 0.14, 0.54, 0.19), ...rect(0.05, 0.32, 0.54, 0.37)];
const minus = rect(0.05, 0.23, 0.6, 0.27);
const bar = rect(0.1, -0.25, 0.15, 0.75);
// a plus drawn as one twelve-cornered contour
const plus = [
  0, 0.27, 0.08, 1, 0.31, 0.08, 1, 0.31, 0.23, 1, 0.5, 0.23, 1, 0.5, 0.27, 1, 0.31, 0.27, 1, 0.31,
  0.46, 1, 0.27, 0.46, 1, 0.27, 0.27, 1, 0.08, 0.27, 1, 0.08, 0.23, 1, 0.27, 0.23, 4,
];
// a round bracket: one curved stroke bowing left at mid-height
const paren = [
  0, 0.3, 0.75, 2, 0.1, 0.6, 0.05, 0.4, 0.05, 0.25, 2, 0.05, 0.1, 0.1, -0.1, 0.3, -0.25, 1, 0.32,
  -0.23, 2, 0.15, -0.1, 0.11, 0.1, 0.11, 0.25, 2, 0.11, 0.4, 0.15, 0.6, 0.32, 0.73, 4,
];
// a prime: one slanted wedge high up
const prime = [0, 0.1, 0.3, 1, 0.16, 0.3, 1, 0.3, 0.7, 1, 0.2, 0.7, 4];
// a letter with a counter: outer bowl and inner hole
const bowl = [...rect(0.05, 0, 0.5, 0.45), ...rect(0.12, 0.08, 0.43, 0.37)];

// W-1788: "±" as one contour (a cmsy-like design: round bar ends, the stem standing on the
// foot bar), as a plus over a bar, and a ring operator; and shapes that must not read so
const plusMinusOne = [
  0, 0.367, 0.042, 1, 0.085, 0.042, 2, 0.06, 0.042, 0.057, 0.03, 0.057, 0.02, 2, 0.057, 0.01, 0.07,
  0, 0.085, 0, 1, 0.69, 0, 2, 0.71, 0, 0.719, 0.01, 0.719, 0.022, 2, 0.719, 0.035, 0.71, 0.042,
  0.69, 0.042, 1, 0.408, 0.042, 1, 0.408, 0.313, 1, 0.69, 0.313, 2, 0.71, 0.313, 0.719, 0.32, 0.719,
  0.334, 2, 0.719, 0.345, 0.71, 0.354, 0.69, 0.354, 1, 0.408, 0.354, 1, 0.408, 0.638, 2, 0.408,
  0.655, 0.4, 0.666, 0.387, 0.666, 2, 0.375, 0.666, 0.367, 0.655, 0.367, 0.638, 1, 0.367, 0.354, 1,
  0.085, 0.354, 2, 0.07, 0.354, 0.057, 0.345, 0.057, 0.333, 2, 0.057, 0.32, 0.07, 0.313, 0.085,
  0.313, 1, 0.367, 0.313, 4,
];
// the path moved up by dy em
const raise = (path: number[], dy: number) => {
  const out: number[] = [];
  for (let i = 0; i < path.length; ) {
    const op = path[i++] as number;
    out.push(op);
    const n = op === 0 || op === 1 ? 1 : op === 2 ? 3 : 0;
    for (let k = 0; k < n; k++) out.push(path[i++] as number, (path[i++] as number) + dy);
  }
  return out;
};
const plusOverBar = [...raise(plus, 0.12), ...rect(0.08, 0, 0.5, 0.04)];
const circle = (cx: number, cy: number, r: number) => {
  const k = 0.5523 * r;
  return [
    0,
    cx + r,
    cy,
    2,
    cx + r,
    cy + k,
    cx + k,
    cy + r,
    cx,
    cy + r,
    2,
    cx - k,
    cy + r,
    cx - r,
    cy + k,
    cx - r,
    cy,
    2,
    cx - r,
    cy - k,
    cx - k,
    cy - r,
    cx,
    cy - r,
    2,
    cx + k,
    cy - r,
    cx + r,
    cy - k,
    cx + r,
    cy,
    4,
  ];
};
const ringOp = [...circle(0.25, 0.25, 0.194), ...circle(0.25, 0.25, 0.152)];
const letterO = [...circle(0.25, 0.22, 0.235), ...circle(0.25, 0.22, 0.17)];
const degree = [...circle(0.25, 0.55, 0.15), ...circle(0.25, 0.55, 0.1)];
// "⊥": a stem on a foot bar, no middle bar
const upTack = [
  0, 0.05, 0, 1, 0.6, 0, 1, 0.6, 0.04, 1, 0.345, 0.04, 1, 0.345, 0.6, 1, 0.305, 0.6, 1, 0.305, 0.04,
  1, 0.05, 0.04, 4,
];

describe("W-1793 outline signs", () => {
  it("reads a plus-minus and a ring operator, and no letter or degree sign as one (W-1788)", () => {
    expect(outlineSign(plusMinusOne)).toBe("±");
    expect(outlineSign(plusOverBar)).toBe("±");
    expect(outlineSign(ringOp)).toBe("∘");
    expect(outlineSign(letterO)).toBeUndefined();
    expect(outlineSign(degree)).toBeUndefined();
    expect(outlineSign(upTack)).toBeUndefined();
  });
  it("reads signs no letter shares", () => {
    expect(outlineSign(equals)).toBe("=");
    expect(outlineSign(minus)).toBe("−");
    expect(outlineSign(bar)).toBe("|");
    expect(outlineSign(plus)).toBe("+");
    expect(outlineSign(paren)).toBe("(");
  });
  it("reads no bar from a comma's short upright tail", () => {
    expect(outlineSign(rect(0.1, -0.19, 0.16, 0.11))).toBeUndefined();
  });
  it("reads no sign from a letter's outline", () => {
    expect(outlineSign(bowl)).toBeUndefined();
    expect(outlineSign(prime)).toBe("′");
    // an underscore sits on the baseline: not a minus
    expect(outlineSign(rect(0, -0.1, 0.5, -0.06))).toBeUndefined();
  });
  it("denies a character its outline cannot draw", () => {
    expect(outlineDenies("¼", equals)).toBe(true);
    expect(outlineDenies("þ", plus)).toBe(true);
    expect(outlineDenies("j", bar)).toBe(true);
    // a true thorn or quarter has its counter or its parts
    expect(outlineDenies("þ", bowl)).toBe(false);
    expect(outlineDenies("¼", [...bowl, ...minus])).toBe(false);
  });
});

describe("W-1793, W-1794 a font's misread glyphs", () => {
  it("reads signs by outline and leaves true letters", () => {
    const read = readFontGlyphs([
      { code: 0x88, text: "¼", path: equals },
      { code: 0x87, text: "þ", path: plus },
      { code: 0x85, text: "ð", path: paren },
      { code: 0xfe, text: "þ", path: bowl },
    ]);
    expect(read.get(0x88)).toBe("=");
    expect(read.get(0x87)).toBe("+");
    expect(read.get(0x85)).toBe("(");
    expect(read.has(0xfe)).toBe(false);
  });
  it("keeps an unread inked glyph as the replacement object, never dropping it", () => {
    const signs = [
      { code: 1, text: "\u0001", path: minus },
      { code: 2, text: "\u0002", path: plus },
    ];
    const read = readFontGlyphs([...signs, { code: 5, text: "�", path: bowl }]);
    expect(read.get(5)).toBe(UNREAD_GLYPH);
    // no ink, no glyph to show
    expect(readFontGlyphs([{ code: 6, text: "�" }]).size).toBe(0);
  });
  it("reads a font through OMS only when its signs sit at OMS's codes", () => {
    const glyphs = [
      { code: 0, text: "\u0000", path: minus },
      { code: 0x6a, text: "j", path: bar },
      { code: 0x30, text: "0", path: prime },
    ];
    const read = readFontGlyphs(glyphs);
    expect(read.get(0)).toBe("−");
    expect(read.get(0x6a)).toBe("|");
    expect(OMS[0x30]).toBe("′");
    expect(read.get(0x30)).toBe("′");
    // a letter its outline denies keeps its text unless the font's layout reads it
    const hook = [
      0, 0.1, 0.3, 2, 0.1, 0.5, 0.3, 0.7, 0.5, 0.7, 1, 0.5, 0.65, 2, 0.3, 0.65, 0.15, 0.5, 0.15,
      0.3, 4,
    ];
    const layout = readFontGlyphs([...glyphs, { code: 0x21, text: "!", path: hook }]);
    expect(layout.get(0x21)).toBe("→");
    const other = readFontGlyphs([
      { code: 0x7c, text: "\uFFFD", path: bar },
      { code: 0x2d, text: "\u0001", path: minus },
      { code: 0x2b, text: "\u0002", path: plus },
      { code: 0x21, text: "!", path: hook },
    ]);
    expect(other.get(0x7c)).toBe("|");
    expect(other.has(0x21)).toBe(false);
  });
  it("reads nothing in a font that shows no maths (a hyphen, a danda, Indic parentheses)", () => {
    const text = readFontGlyphs([
      { code: 0x2d, text: "\t", path: minus },
      { code: 0x41, text: "A", path: bar },
      { code: 0xbc, text: "¼", path: paren },
      { code: 0x7a, text: "\uFFFD", path: bowl },
    ]);
    expect(text.size).toBe(0);
  });
  it("reads TeX's maths italic through OML by the font's name", () => {
    const glyphs = [
      { code: 0x0f, text: "\uFFFD", path: bowl },
      { code: 0x3b, text: ";", path: rect(0.1, -0.19, 0.16, 0.11) },
    ];
    const read = readFontGlyphs(glyphs, "ABCDEF+CMMI10");
    expect(read.get(0x0f)).toBe("ϵ");
    expect(read.get(0x3b)).toBe(",");
    expect(OML[0x3c]).toBe("<");
    expect(readFontGlyphs(glyphs, "Body-Italic").size).toBe(0);
  });
  it("keeps a real fraction and a real thorn (recipes, Icelandic)", () => {
    // "¼" drawn as a one, a slash and a four; "þ" as a stem with a bowl and its counter
    const quarter = [
      ...rect(0.05, 0.3, 0.1, 0.7),
      ...prime.slice(0, 13),
      ...rect(0.35, 0, 0.5, 0.35),
    ];
    const thorn = [...rect(0.05, -0.25, 0.12, 0.7), ...bowl];
    const read = readFontGlyphs([
      { code: 0xbc, text: "¼", path: quarter },
      { code: 0xfe, text: "þ", path: thorn },
      { code: 0xf0, text: "ð", path: bowl },
    ]);
    expect(read.size).toBe(0);
  });
  it("has the 128 codes of OMS", () => {
    expect(OMS.length).toBe(128);
    expect(OMS[0x14]).toBe("≤");
    expect(OMS[0x66]).toBe("{");
    expect(OMS[0x7f]).toBe("♠");
  });
});

describe("W-1793 and W-1740: a font has one reader", () => {
  const { OPS } = pdfjs;
  const FFFD = "\ufffd";
  const paths = new Map([
    ["e", equals],
    ["p", plus],
    ["b", bowl],
  ]);
  const page = {
    commonObjs: {
      has: (id: string) => id === "f1" || paths.has(id.replace("f1_path_", "")),
      get: (id: string) =>
        id === "f1"
          ? { name: "Some", composite: true, type: "CIDFontType2" }
          : { path: paths.get(id.replace("f1_path_", "")) },
    },
  } as unknown as PDFPageProxy;
  const draw = (...shown: Array<[string, number, string]>) =>
    pageGlyphs(pdfjs, page, {
      fnArray: [OPS.beginText, OPS.setFont, OPS.showText],
      argsArray: [
        null,
        ["f1", 10],
        [
          shown.map(([unicode, originalCharCode, fontChar]) => ({
            unicode,
            originalCharCode,
            fontChar,
            width: 500,
          })),
        ],
      ],
    });
  const unread: Array<[string, number, string]> = [
    [FFFD, 1, "e"],
    [FFFD, 2, "p"],
    [FFFD, 3, "b"],
  ];
  const tables = (read: Record<number, string>): ShapedFont[] => [
    {
      names: ["Some"],
      program: 1,
      mapped: () => undefined,
      readings: () => (code) => (read[code] ? [read[code]] : undefined),
      unread: () => false,
      outlined: () => undefined,
    },
  ];
  const named = (glyphs: ReturnType<typeof draw>) => glyphs.glyphs.map((g) => g.named ?? g.text);

  it("leaves a font that writes Arabic or an Indic script to its tables", () => {
    for (const letter of ["ب", "क"]) {
      const drawn = draw([letter, 9, "x"], ...unread);
      expect(named(drawn)).toEqual([letter, FFFD, FFFD, FFFD]);
      expect(drawn.names.size).toBe(0);
    }
  });

  it("keeps a maths font's signs whatever else its tables say", () => {
    const drawn = draw(...unread);
    expect(named(drawn)).toEqual(["=", "+", UNREAD_GLYPH]);
    expect(readShapedGlyphs(page, drawn, () => tables({ 1: "x", 3: "α" }))).toBe(false);
    expect(named(drawn)).toEqual(["=", "+", UNREAD_GLYPH]);
  });

  it("gives a font back to its tables when they read a letter of a shaped script", () => {
    const drawn = draw(...unread);
    expect(readShapedGlyphs(page, drawn, () => tables({ 2: "ت", 3: "ب" }))).toBe(true);
    expect(named(drawn)).toEqual([FFFD, "ت", "ب"]);
    expect([...drawn.names.values()].sort()).toEqual(["ب", "ت"].sort());
  });
});
