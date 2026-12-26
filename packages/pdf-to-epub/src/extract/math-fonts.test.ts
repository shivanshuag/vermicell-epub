import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFPageProxy } from "pdfjs-dist/types/src/display/api";
import { describe, expect, it } from "vitest";
import type { ShapedFont } from "./actual-text.ts";
import {
  fontLayout,
  layoutSign,
  OML,
  OMS,
  outlineDenies,
  outlineSign,
  readFontGlyphs,
  readLetterFont,
  readMasked,
  signAtLetter,
  sumSign,
  TX_EXTENSION,
  TX_SYMBOLS_C,
  UNREAD_GLYPH,
} from "./math-fonts.ts";
import { pageGlyphs, readShapedGlyphs } from "./pdfjs.ts";

// pdf.js DrawOPS: 0 move, 1 line, 2 curve, 4 close
// a filled disc of radius r centred on the baseline, as sixteen sides
const disc = (r: number) =>
  Array.from({ length: 16 }, (_, i) => [
    i ? 1 : 0,
    r + r * Math.cos((i * Math.PI) / 8),
    r * Math.sin((i * Math.PI) / 8),
  ])
    .flat()
    .concat(4);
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
  it("reads a page's lone = or + at a fraction's or a thorn's text (W-2303)", () => {
    const read = readFontGlyphs([
      { code: 0xbc, text: "¼", path: equals },
      { code: 0x7a, text: "\uFFFD", path: bowl },
    ]);
    expect([...read]).toEqual([[0xbc, "="]]);
    expect([...readFontGlyphs([{ code: 0xfe, text: "þ", path: plus }])]).toEqual([[0xfe, "+"]]);
    // a bracket there may be an Indian face's own
    expect(readFontGlyphs([{ code: 0xbc, text: "¼", path: paren }]).size).toBe(0);
  });
  it("never reads a drawn quarter as = (1¼ inch, ¼ cup, 2¼), nor a thorn as + (W-2303)", () => {
    const one = rect(0.05, 0.4, 0.1, 0.7);
    const four = [...rect(0.35, 0, 0.5, 0.35), ...rect(0.4, 0.1, 0.45, 0.2)];
    // with a slash, with a level bar between the one and the four, and with the bar run into the
    // four; the last two hold level bars as "=" does
    const quarters = [
      [...one, ...prime.slice(0, 13), ...four],
      [...one, ...rect(0.05, 0.37, 0.5, 0.42), ...four],
      [...one, ...rect(0.05, 0.3, 0.5, 0.37)],
    ];
    for (const path of quarters) {
      expect(readFontGlyphs([{ code: 0xbc, text: "¼", path }]).size).toBe(0);
      // nor beside the other glyphs of a text font, whatever they say
      const beside = [
        { code: 0x31, text: "1", path: one },
        { code: 0x2d, text: "\t", path: minus },
        { code: 0xbc, text: "¼", path },
      ];
      expect(readFontGlyphs(beside).has(0xbc)).toBe(false);
    }
    const thorn = [...rect(0.05, -0.25, 0.12, 0.7), ...bowl];
    expect(readFontGlyphs([{ code: 0xfe, text: "þ", path: thorn }]).size).toBe(0);
    // a quarter whose outline is not known keeps its text
    expect(readFontGlyphs([{ code: 0xbc, text: "¼" }]).size).toBe(0);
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

// W-1862: shapes of a sign font (MathPi-like): "×" as a twelve-cornered diagonal cross, and "±"
// as a plus wider than tall over a bar of its width
const timesCross = [
  0, 0.14, 0.1, 1, 0.2, 0.03, 1, 0.42, 0.24, 1, 0.63, 0.03, 1, 0.69, 0.1, 1, 0.48, 0.31, 1, 0.69,
  0.52, 1, 0.63, 0.58, 1, 0.42, 0.37, 1, 0.2, 0.58, 1, 0.14, 0.52, 1, 0.35, 0.31, 4,
];
const widePlusMinus = [
  ...rect(0.12, 0.03, 0.71, 0.07),
  0,
  0.39,
  0.23,
  1,
  0.44,
  0.23,
  1,
  0.44,
  0.4,
  1,
  0.71,
  0.4,
  1,
  0.71,
  0.45,
  1,
  0.44,
  0.45,
  1,
  0.44,
  0.62,
  1,
  0.39,
  0.62,
  1,
  0.39,
  0.45,
  1,
  0.12,
  0.45,
  1,
  0.12,
  0.4,
  1,
  0.39,
  0.4,
  4,
];
// "<" as a sign font draws it: one stroke bent once, its point at mid-height; ">" its mirror;
// a straight "v" (its point at the bottom) and a straight "k" (a stem down its left side)
const shape = (pts: number[][]) =>
  pts.flatMap(([x, y], i) => [i ? 1 : 0, x as number, y as number]).concat(4);
const lessPts = [
  [0.75, 0.04],
  [0.75, 0.08],
  [0.14, 0.32],
  [0.75, 0.56],
  [0.75, 0.61],
  [0.08, 0.34],
  [0.08, 0.3],
];
const less = shape(lessPts);
const greater = shape(lessPts.map(([x, y]) => [0.83 - (x as number), y as number]));
const vee = shape([
  [0.02, 0.45],
  [0.1, 0.45],
  [0.25, 0.08],
  [0.4, 0.45],
  [0.48, 0.45],
  [0.29, 0],
  [0.21, 0],
]);
const kay = shape([
  [0.05, 0],
  [0.12, 0],
  [0.12, 0.2],
  [0.4, 0.45],
  [0.48, 0.45],
  [0.12, 0.12],
  [0.12, 0.7],
  [0.05, 0.7],
]);
// a sans "x" of straight strokes, as wide as tall: the same shape as "×"
const sansX = timesCross;
// a lower-case letter on the baseline, one reaching under it, and a tall one
const xLetter = rect(0.05, 0, 0.45, 0.45);
// a letter that reaches under the baseline, with a slanted edge (all lines, as some fonts draw)
const downLetter = [0, 0.05, -0.2, 1, 0.45, -0.2, 1, 0.5, 0.3, 1, 0.45, 0.45, 1, 0.05, 0.45, 4];
// a letter that reaches under the baseline and rises above the x-height, as "β" does
const downTall = [0, 0.05, -0.2, 1, 0.45, -0.2, 1, 0.5, 0.3, 1, 0.45, 0.7, 1, 0.05, 0.7, 4];
// "χ": two strokes crossing, so two feet under the baseline
const twoFeet = [
  0, 0.05, -0.2, 1, 0.12, -0.2, 1, 0.45, 0.45, 1, 0.38, 0.45, 4, 0, 0.38, -0.2, 1, 0.45, -0.2, 1,
  0.12, 0.45, 1, 0.05, 0.45, 4,
];
const floorSign = [...rect(0.05, -0.2, 0.12, 0.75), ...rect(0.05, -0.2, 0.4, -0.13)];
const tallLetter = [...rect(0.05, 0, 0.45, 0.7), ...rect(0.12, 0.08, 0.38, 0.4)];
const highPrime = raise(prime, -0.26); // a prime whose foot stands at 0.04 em

describe("W-1861 a font that masks its glyphs under one letter", () => {
  it("reads the masked glyphs from their outlines once one is a sign no letter draws", () => {
    const glyphs = [
      { code: 1199, text: "𝑀", path: widePlusMinus },
      { code: 1202, text: "𝑀", path: equals },
      { code: 1140, text: "𝑀", path: tallLetter },
      { code: 1052, text: "𝑀", path: bowl },
      { code: 3312, text: "𝑀𝑀", path: xLetter },
      { code: 97, text: "a", path: bowl },
    ];
    const read = readMasked(glyphs);
    expect(read.get(1199)).toBe("±");
    expect(read.get(1202)).toBe("=");
    expect(read.get(1140)).toBe(UNREAD_GLYPH);
    expect(read.get(3312)).toBe(UNREAD_GLYPH);
    expect(read.has(97)).toBe(false);
  });
  it("leaves alternates, small capitals, bold copies and positional forms their text", () => {
    // four designs of one letter (swash, small capital, copies), and Arabic's four forms
    const swash = ["a", "a", "a", "a"].map((text, i) => ({
      code: 100 + i,
      text,
      path: [bowl, tallLetter, downLetter, xLetter][i] as number[],
    }));
    expect(readMasked(swash).size).toBe(0);
    const forms = [0, 1, 2, 3].map((i) => ({ code: 200 + i, text: "ب", path: minus }));
    expect(readMasked(forms).size).toBe(0);
    // a ligature's two letters and a single sign under a letter prove nothing alone
    expect(readMasked([{ code: 1, text: "ff", path: equals }]).size).toBe(0);
    expect(readMasked([{ code: 2, text: "M", path: equals }]).size).toBe(0);
  });
});

describe("W-1862 signs at letter and digit codes", () => {
  it("reads signs no letter or digit draws, and a prime at a digit clear of the baseline", () => {
    expect(signAtLetter("3", timesCross)).toBe("×");
    expect(signAtLetter("6", widePlusMinus)).toBe("±");
    expect(signAtLetter("q", equals)).toBe("=");
    expect(signAtLetter("0", highPrime)).toBe("′");
    expect(signAtLetter("o", less)).toBe("<");
    expect(signAtLetter(",", less)).toBe("<");
    expect(signAtLetter(".", greater)).toBe(">");
  });
  it("never reads x as a times sign, a letter as a prime, or a letter's own shape", () => {
    expect(signAtLetter("x", sansX)).toBeUndefined();
    expect(signAtLetter("X", sansX)).toBeUndefined();
    expect(signAtLetter("r", highPrime)).toBeUndefined();
    expect(signAtLetter("1", raise(prime, -0.3))).toBeUndefined(); // standing on the baseline
    expect(signAtLetter("l", bar)).toBeUndefined();
    expect(signAtLetter("o", bowl)).toBeUndefined();
    expect(signAtLetter("v", vee)).toBeUndefined();
    expect(signAtLetter("k", kay)).toBeUndefined();
    expect(signAtLetter("-", less)).toBeUndefined(); // only letters, digits, commas, full stops
  });
});

describe("W-1863 Greek letters at Latin codes", () => {
  it("reads the letters whose descenders prove them, and draws the others", () => {
    // the Symbol font's layout: "m" is mu (descends), "b" beta (descends); "p" (pi there) stays
    // above the baseline, which says nothing of which letter it is: it is drawn
    const symbol = readLetterFont([
      { code: 98, text: "b", path: downTall },
      { code: 109, text: "m", path: downLetter },
      { code: 112, text: "p", path: xLetter },
    ]);
    expect([symbol.get(98), symbol.get(109), symbol.get(112)]).toEqual(["β", "μ", UNREAD_GLYPH]);
    // alphabet order: "l" is mu; "q" (rho there) descends as a Latin q does: no proof
    const alpha = readLetterFont([
      { code: 108, text: "l", path: downLetter },
      { code: 113, text: "q", path: downLetter },
    ]);
    expect([alpha.get(108), alpha.get(113)]).toEqual(["μ", UNREAD_GLYPH]);
  });
  it("leaves Latin letters whose outlines agree with Latin, and a font no layout fits", () => {
    const latin = readLetterFont([
      { code: 97, text: "a", path: bowl },
      { code: 112, text: "p", path: downLetter },
      { code: 102, text: "f", path: downLetter }, // an italic f descends
      { code: 120, text: "x", path: downLetter }, // so do some italic and script x and z
      { code: 122, text: "z", path: downLetter },
      { code: 81, text: "Q", path: downLetter },
    ]);
    expect(latin.size).toBe(0);
    // "m" and "n" both descend (a legacy face of another script): no layout fits
    const none = readLetterFont([
      { code: 109, text: "m", path: downLetter },
      { code: 110, text: "n", path: downLetter },
    ]);
    expect(none.size).toBe(0);
    // "b" (beta) is alike in both layouts; "u" too, but a font may draw omega there: it is drawn
    const both = readLetterFont([
      { code: 98, text: "b", path: downTall },
      { code: 117, text: "u", path: xLetter },
    ]);
    expect([both.get(98), both.get(117)]).toEqual(["β", UNREAD_GLYPH]);
    // "c" is chi in one (descends) and gamma in the other (descends): both fit and differ, and
    // the outline decides: one tail, no two feet, is gamma; "b", beta in both, is read
    const differ = readLetterFont([
      { code: 98, text: "b", path: downTall },
      { code: 99, text: "c", path: downLetter },
    ]);
    expect([differ.get(98), differ.get(99)]).toEqual(["β", "γ"]);
  });
  it("reads a letter only where its outline leaves one, whichever layout fits the font", () => {
    // a made-up font laid out as Symbol but for "γ" at "c": "r" descends and stays low, which
    // only Symbol's "ρ" does (alphabet order puts "σ" there), so Symbol alone fits; still "c"
    // is "χ" in Symbol and "γ" in alphabet order, both descending and low, and its one tail
    // (no two feet, as "χ" has) makes it "γ"
    const mixed = readLetterFont([
      { code: 98, text: "b", path: downTall },
      { code: 99, text: "c", path: downLetter },
      { code: 114, text: "r", path: downLetter },
      { code: 110, text: "n", path: xLetter },
      { code: 100, text: "d", path: tallLetter },
    ]);
    expect([98, 99, 114, 110, 100].map((c) => mixed.get(c))).toEqual([
      "β",
      "γ",
      "ρ",
      UNREAD_GLYPH,
      UNREAD_GLYPH,
    ]);
    // a "c" standing on two feet is "χ"; a "w" on two feet is no "ψ" (alphabet order's
    // letter there), though it descends and stays low as "ψ" may: it is drawn
    const chi = readLetterFont([
      { code: 98, text: "b", path: downTall },
      { code: 99, text: "c", path: twoFeet },
      { code: 119, text: "w", path: twoFeet },
    ]);
    expect([chi.get(98), chi.get(99), chi.get(119)]).toEqual(["β", "χ", UNREAD_GLYPH]);
    // a "b" that descends but stays under the x-height is no "β": it is drawn
    const low = readLetterFont([
      { code: 98, text: "b", path: downLetter },
      { code: 109, text: "m", path: downLetter },
    ]);
    expect([low.get(98), low.get(109)]).toEqual([UNREAD_GLYPH, "μ"]);
  });
  it("leaves a font whose witness rises no further than it sinks, a disc of a picture font", () => {
    // a picture font's filled dot at "r" and disc at "u", centred on the baseline, would read
    // "ρ" and "φ"
    for (const [code, text, path] of [
      [114, "r", disc(0.15)],
      [117, "u", disc(0.3)],
    ] as const) {
      const read = readLetterFont([
        { code, text, path: [...path] },
        { code: 98, text: "b", path: downTall },
      ]);
      expect(read.size).toBe(0);
    }
  });
  it("leaves a maths extension font, whose big radical at a letter code spans no letter's height", () => {
    // TeX's extension font puts big radicals at "p" to "t": an "r" that descends would read rho
    const radical = rect(0.05, -1.2, 0.9, 0.04);
    const ext = readLetterFont([
      { code: 114, text: "r", path: radical },
      { code: 98, text: "b", path: downLetter },
    ]);
    expect(ext.size).toBe(0);
  });
  it("leaves a font whose witness is drawn in level and upright strokes, a floor", () => {
    // TeX's maths symbol font puts "⌊" at "b": it reaches under the baseline, all right angles
    const floor = readLetterFont([
      { code: 98, text: "b", path: floorSign },
      { code: 109, text: "m", path: downLetter },
    ]);
    expect(floor.size).toBe(0);
  });
  it("leaves a font whose floor's strokes end rounded", () => {
    // a TeX maths symbol font's "⌊" at "b", its stroke ends rounded off in short slanted edges
    const roundFloor = [
      0, 0.386, -0.25, 1, 0.422, -0.23, 1, 0.386, -0.21, 1, 0.214, -0.21, 1, 0.214, 0.714, 1, 0.194,
      0.75, 1, 0.174, 0.714, 1, 0.174, -0.214, 1, 0.21, -0.25, 4,
    ];
    const floor = readLetterFont([
      { code: 98, text: "b", path: roundFloor },
      { code: 109, text: "m", path: downLetter },
    ]);
    expect(floor.size).toBe(0);
  });
  it("reads a letter whose curves are drawn in many short straight edges", () => {
    // a producer that flattens curves: a descending "m" of 40 short edges is no floor
    const corners: Array<[number, number]> = [
      [0.05, -0.2],
      [0.45, -0.2],
      [0.5, 0.3],
      [0.45, 0.45],
      [0.05, 0.45],
    ];
    const flat: number[] = [];
    corners.forEach(([x, y], i) => {
      const [nx, ny] = corners[(i + 1) % corners.length] as [number, number];
      for (let k = 0; k < 8; k++)
        flat.push(flat.length ? 1 : 0, x + ((nx - x) * k) / 8, y + ((ny - y) * k) / 8);
    });
    flat.push(4);
    const read = readLetterFont([{ code: 109, text: "m", path: flat }]);
    expect(read.get(109)).toBe("μ");
  });
  it("leaves a font whose witness is one straight stroke, a backslash", () => {
    // a grammar's "\\" at "n" reaches under the baseline as a slanted bar
    const slash = [0, 0.05, 0.7, 1, 0.15, 0.7, 1, 0.5, -0.2, 1, 0.4, -0.2, 4];
    const read = readLetterFont([
      { code: 110, text: "n", path: slash },
      { code: 108, text: "l", path: downLetter },
    ]);
    // alphabet order would fit (ξ at "n", μ at "l"), but a slash is no Greek letter: the font
    // keeps its text
    expect(read.size).toBe(0);
  });
});

describe("W-1869 a font that draws words in the text layer", () => {
  const { OPS } = pdfjs;
  // f2 draws "zoom" each letter placed by itself, its "z" and "m" descending (a swash face): "m"
  // would read "μ" were the font no word's
  const shapes: Record<string, number[]> = { z: downLetter, o: bowl, m: downLetter };
  const page = {
    commonObjs: {
      has: (id: string) => id === "f2" || id.startsWith("f2_path_"),
      get: (id: string) =>
        id === "f2" ? { name: "Text", type: "TrueType" } : { path: shapes[id.slice(8)] },
    },
  } as unknown as PDFPageProxy;
  const letters = "zoom";
  const ops = {
    fnArray: [
      OPS.beginText,
      OPS.setFont,
      ...[...letters].flatMap(() => [OPS.setTextMatrix, OPS.showText]),
    ],
    argsArray: [
      null,
      ["f2", 10],
      ...[...letters].flatMap((c, i) => [
        [1, 0, 0, 1, 100 + 5 * i, 700],
        [[{ unicode: c, originalCharCode: c.charCodeAt(0), fontChar: c, width: 500 }]],
      ]),
    ],
  };
  const item = (str: string, fontName: string, x: number, width: number) => ({
    str,
    fontName,
    transform: [10, 0, 0, 10, x, 700],
    width,
    height: 10,
    dir: "ltr",
    hasEOL: false,
  });
  const read = (items: ReturnType<typeof item>[]) =>
    pageGlyphs(pdfjs, page, ops, items as never).glyphs.map((g) => g.named ?? g.text);

  it("reads no Greek letter in a face whose letters make a word, drawn one by one (should not fire)", () => {
    expect(read([item("zoom", "f2", 100, 20)])).toEqual([..."zoom"]);
    // a word over two fonts: "bloo" "m" "ed"
    expect(
      read([item("bloo", "f3", 80, 20), item("m", "f2", 100, 5), item("ed", "f3", 105, 10)]),
    ).toEqual([..."zoom"]);
  });

  it("reads a sign font whose only letters in words are ligatures (should fire)", () => {
    // f2 also draws the "fi" of "signi" "fi" "cant": a ligature says nothing of its font
    const out = read([
      item("signi", "f3", 70, 25),
      item("fi", "f2", 95, 5),
      item("cant", "f3", 100, 20),
      item("m", "f2", 140, 5),
    ]);
    expect(out[3]).toBe("μ");
  });

  it("still reads a letter that a unit beside it makes no word of (should fire)", () => {
    // "m" alone before a letter of another font ("mg"): two letters are no word; "z" proves
    // nothing (italic and swash faces draw it descending) and is drawn
    expect(read([item("m", "f2", 100, 5), item("g", "f3", 105, 5)])).toEqual([
      UNREAD_GLYPH,
      UNREAD_GLYPH,
      UNREAD_GLYPH,
      "μ",
    ]);
  });
});

describe("W-2117: a TeX symbol font read by its published layout", () => {
  const { OPS } = pdfjs;
  const draw = (fontName: string, ...shown: Array<[string, number]>) => {
    const page = {
      commonObjs: {
        has: (id: string) => id === "f1",
        get: () => ({ name: fontName, composite: false, type: "Type1", differences: new Map() }),
      },
    } as unknown as PDFPageProxy;
    return pageGlyphs(pdfjs, page, {
      fnArray: [OPS.beginText, OPS.setFont, OPS.showText],
      argsArray: [
        null,
        ["f1", 10],
        [shown.map(([unicode, originalCharCode]) => ({ unicode, originalCharCode, width: 600 }))],
      ],
    }).glyphs.map((g) => g.named ?? g.text);
  };

  it("reads the third symbol font's codes as its signs, not as the characters of the codes", () => {
    expect(draw("ABCDEF+txsyc", [",", 44], ["<", 60], ["\u001b", 27])).toEqual(["≠", "∉", "≅"]);
    expect(draw("pxsyc", [",", 44])).toEqual(["≠"]);
  });

  it("reads the OMS symbol font's codes the same way, and leaves its capitals to W-1510", () => {
    expect(draw("ABCDEF+txsys", ["2", 50], ["N", 78])).toEqual(["∈", "N"]);
  });

  it("keeps what a Unicode map says, and leaves fonts of other families alone", () => {
    expect(draw("ABCDEF+txsyc", ["≠", 44], ["⟨", 60])).toEqual(["≠", "⟨"]);
    expect(draw("ABCDEF+txsys", ["⟨", 104])).toEqual(["⟨"]);
    expect(draw("ABCDEF+Times-Roman", [",", 44], ["<", 60], ["2", 50])).toEqual([",", "<", "2"]);
    expect(draw("ABCDEF+txsycx", [",", 44])).toEqual([","]);
  });

  it("has a sign or a mark for each code, and a picture for a code past the table", () => {
    expect(TX_SYMBOLS_C).toHaveLength(128);
    expect(fontLayout("XYZABC+txsy")).toBe(OMS);
    expect(fontLayout("XYZABC+cmsy10")).toBeUndefined();
    expect(layoutSign(TX_SYMBOLS_C, 200, String.fromCharCode(200))).toBe(UNREAD_GLYPH);
    expect(layoutSign(TX_SYMBOLS_C, 0, "\u0000")).toBeUndefined();
  });
});

describe("W-2136: newtx's maths symbol font above 127", () => {
  const { OPS } = pdfjs;
  const draw = (fontName: string, ...shown: Array<[string, number]>) => {
    const page = {
      commonObjs: {
        has: (id: string) => id === "f1",
        get: () => ({ name: fontName, composite: false, type: "Type1", differences: new Map() }),
      },
    } as unknown as PDFPageProxy;
    return pageGlyphs(pdfjs, page, {
      fnArray: [OPS.beginText, OPS.setFont, OPS.showText],
      argsArray: [
        null,
        ["f1", 10],
        [shown.map(([unicode, originalCharCode]) => ({ unicode, originalCharCode, width: 600 }))],
      ],
    }).glyphs.map((g) => g.named ?? g.text);
  };

  it("reads the vector arrow and the dots as accents, and other codes past 127 as unread", () => {
    expect(draw("ABCDEF+txsys", ["®", 174], ["¤", 164], ["¥", 165], ["¯", 175])).toEqual([
      "\u20d7",
      "˙",
      "¨",
      UNREAD_GLYPH,
    ]);
    // the file's own reading is kept, and txfonts' OMS font has nothing past 127
    expect(draw("ABCDEF+txsys", ["(", 185])).toEqual(["("]);
    expect(draw("ABCDEF+txsy", ["®", 174])).toEqual([UNREAD_GLYPH]);
    expect(draw("ABCDEF+txsys", ["2", 50])).toEqual(["∈"]);
  });
});

describe("W-2137: newtx's maths extension font", () => {
  const { OPS } = pdfjs;
  const draw = (fontName: string, ...shown: Array<[string, number]>) => {
    const page = {
      commonObjs: {
        has: (id: string) => id === "f1",
        get: () => ({ name: fontName, composite: false, type: "Type1", differences: new Map() }),
      },
    } as unknown as PDFPageProxy;
    return pageGlyphs(pdfjs, page, {
      fnArray: [OPS.beginText, OPS.setFont, OPS.showText],
      argsArray: [
        null,
        ["f1", 10],
        [shown.map(([unicode, originalCharCode]) => ({ unicode, originalCharCode, width: 600 }))],
      ],
    }).glyphs.map((g) => g.named ?? g.text);
  };

  it("reads its big operators and radicals at the codes of their glyphs, not as letters", () => {
    expect(draw("ABCDEF+txexs", ["Í", 205], ["P", 80], ["X", 88], ["Z", 90], ["¯", 175])).toEqual([
      "∑",
      "∑",
      "∑",
      "∫",
      "∫",
    ]);
    expect(draw("ABCDEF+txexs", ["r", 114])).toEqual(["√"]);
    // the display sizes newtxmath reaches from the declared ones are read
    expect(draw("ABCDEF+txexs", ["Õ", 213], ["Û", 219], ["¹", 185])).toEqual(["∑", "⋀", "∫"]);
    expect(TX_EXTENSION.some((s) => /\p{L}/u.test(s))).toBe(false);
  });

  it("keeps the file's own reading of its delimiters, pieces and every other code", () => {
    // a paren, a bracket's extension pieces (the sides of an attribute-value matrix), a brace's
    // top, a wide hat, a small paren newtxmath never sets, no glyph, a code newtxmath draws from
    // another font
    for (const code of [0, 54, 55, 56, 98, 128, 150, 142])
      expect(draw("ABCDEF+txexs", [String.fromCharCode(code), code])).toEqual([
        String.fromCharCode(code),
      ]);
    expect(draw("ABCDEF+txexs", ["∑", 205])).toEqual(["∑"]);
    // txfonts' extension font and newtx's second one are not this one
    expect(draw("ABCDEF+txex", ["P", 80])).toEqual(["P"]);
    expect(draw("ABCDEF+txexas", ["H", 72])).toEqual(["H"]);
  });
});

describe("W-2119 a summation sign at a letter's code", () => {
  // one closed outline through the given corners
  const poly = (...pts: Array<[number, number]>) =>
    pts.flatMap(([x, y], i) => [i ? 1 : 0, x, y]).concat(4);
  // a large-operator sum, as a symbol font draws it: bars, serifs, diagonals meeting in the middle
  const sum = poly(
    [0.02, 0.81],
    [0.02, 0.79],
    [0.39, 0.24],
    [0.03, -0.29],
    [0.03, -0.3],
    [0.77, -0.3],
    [0.81, -0.05],
    [0.79, -0.05],
    [0.73, -0.17],
    [0.62, -0.21],
    [0.13, -0.21],
    [0.48, 0.29],
    [0.16, 0.77],
    [0.58, 0.77],
    [0.75, 0.6],
    [0.76, 0.6],
    [0.75, 0.81],
  );
  const lower = (path: number[], by: number) =>
    path.map((v, i, a) => (a[i - 2] === 0 || a[i - 2] === 1 ? v - by : v));
  // the same outline standing on the baseline: a capital sigma
  const sigma = poly(
    [0.02, 0.7],
    [0.02, 0.68],
    [0.33, 0.35],
    [0.03, 0.01],
    [0.03, 0],
    [0.62, 0],
    [0.66, 0.2],
    [0.64, 0.2],
    [0.58, 0.09],
    [0.13, 0.09],
    [0.4, 0.38],
    [0.16, 0.62],
    [0.58, 0.62],
    [0.62, 0.7],
  );
  const zed = poly(
    [0.05, -0.2],
    [0.6, -0.2],
    [0.6, -0.12],
    [0.15, -0.12],
    [0.6, 0.62],
    [0.6, 0.7],
    [0.05, 0.7],
    [0.05, 0.62],
    [0.5, 0.62],
    [0.05, -0.12],
  );
  const eee = poly(
    [0.05, -0.2],
    [0.6, -0.2],
    [0.6, -0.12],
    [0.15, -0.12],
    [0.15, 0.22],
    [0.5, 0.22],
    [0.5, 0.3],
    [0.15, 0.3],
    [0.15, 0.62],
    [0.6, 0.62],
    [0.6, 0.7],
    [0.05, 0.7],
  );

  it("reads the sum sign a symbol font draws at a letter's code", () => {
    expect(sumSign(sum)).toBe(true);
    expect(signAtLetter("g", sum)).toBe("∑");
    expect(signAtLetter("S", sum)).toBe("∑");
  });
  it("leaves a capital sigma, a Z and an E alone, and two contours", () => {
    expect(sumSign(sigma)).toBe(false);
    expect(sumSign(lower(sigma, 0.05))).toBe(false); // an overshoot is no foot
    expect(sumSign(zed)).toBe(false);
    expect(sumSign(eee)).toBe(false);
    expect(sumSign([...sum, ...rect(0.3, 0.3, 0.4, 0.4)])).toBe(false);
    expect(signAtLetter("g", sigma)).toBeUndefined();
  });
});
