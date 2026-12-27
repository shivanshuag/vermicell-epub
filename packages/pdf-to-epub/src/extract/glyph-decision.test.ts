import { describe, expect, it } from "vitest";
import { codedSigns, lostSigns } from "./font-names.ts";
import { addTally, compareShape, GlyphShapes, noGlyphs, sameShape } from "./glyph-decision.ts";
import {
  distance,
  glyphPicture,
  packPicture,
  references,
  unpackPictures,
} from "./glyph-pictures.ts";

type Point = [number, number];
/** A closed outline of straight lines (em), as pdf.js draws one. */
const shape = (...contours: Point[][]) =>
  contours.flatMap((c) => c.flatMap(([x, y], i) => [i ? 1 : 0, x, y]).concat(4));
const bar = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const EQUALS = shape(bar(0.05, 0.18, 0.52, 0.25), bar(0.05, 0.36, 0.52, 0.43));
const T = shape([
  [0.24, 0],
  [0.34, 0],
  [0.34, 0.61],
  [0.56, 0.61],
  [0.56, 0.69],
  [0.02, 0.69],
  [0.02, 0.61],
  [0.24, 0.61],
]);
const HYPHEN = shape(bar(0.05, 0.21, 0.28, 0.29));
/** A small slanted hyphen, which fills its box as a full stop does. */
const SLANTED = shape([
  [0.03, 0],
  [0.12, 0.02],
  [0.13, 0.11],
  [0.04, 0.09],
]);
const says = (path: number[], text: string) => compareShape(() => glyphPicture(path), text);

describe("W-2295: a glyph's shape beside its text", () => {
  it("agrees with its own character, and with those drawn alike", () => {
    expect(says(EQUALS, "=").kind).toBe("agrees");
    expect(says(T, "T").kind).toBe("agrees");
    expect(says(T, "Τ").kind).toBe("agrees");
    expect(says(T, "𝑇").kind).toBe("agrees");
    expect(says(HYPHEN, "–").kind).toBe("agrees");
  });

  it("differs where the shape is another character's", () => {
    expect(says(EQUALS, "¼")).toEqual({ kind: "differs", shape: "=" });
    expect(says(T, "k")).toEqual({ kind: "differs", shape: "T" });
  });

  it("reads the shape where there is no text", () => {
    expect(says(EQUALS, "\u0003")).toEqual({ kind: "differs", shape: "=" });
    expect(says(T, "�")).toEqual({ kind: "differs", shape: "T" });
  });

  it("does not take a small slanted bar for a dot or a dash", () => {
    expect(says(SLANTED, "�").kind).toBe("unsure");
  });

  it("leaves scripts without pictures, spaces and joined letters alone", () => {
    expect(says(T, "中").kind).toBe("unchecked");
    expect(says(T, "ب").kind).toBe("unchecked");
    expect(says(T, " ").kind).toBe("unchecked");
    expect(says(T, "fi").kind).toBe("unchecked");
    expect(compareShape(() => undefined, "a").kind).toBe("unchecked");
  });

  it("knows letters alike", () => {
    expect(sameShape("−", "–")).toBe(true);
    expect(sameShape("O", "0")).toBe(true);
    expect(sameShape("s", "S")).toBe(true);
    expect(sameShape("=", "+")).toBe(false);
  });
});

describe("W-2295: the pictures", () => {
  it("come back from their packed form", () => {
    const picture = glyphPicture(T) as Float32Array;
    const back = unpackPictures(packPicture("T", picture));
    expect(back.text).toEqual(["T"]);
    const all = [...back.cells, ...back.outlines];
    expect(all).toHaveLength(picture.length);
    for (let k = 0; k < picture.length; k++) expect(all[k]).toBeCloseTo(picture[k] as number, 2);
  });

  it("are ruled out early only where the whole sum is past the limit", () => {
    const picture = glyphPicture(T) as Float32Array;
    const refs = references();
    for (let i = 0; i < refs.count; i++) {
      const whole = distance(picture, refs, i, Number.POSITIVE_INFINITY);
      const capped = distance(picture, refs, i, 40);
      if (whole <= 40) expect(capped).toBe(whole);
      else expect(capped).toBeGreaterThan(40);
    }
  });

  it("are none for no outline, an empty one or one that is not understood", () => {
    expect(glyphPicture(undefined)).toBeUndefined();
    expect(glyphPicture([])).toBeUndefined();
    expect(glyphPicture([0, 0, 0, 1, 1, 0, 4])).toBeUndefined();
    expect(glyphPicture([9, 1, 1])).toBeUndefined();
  });

  it("cover the letters, digits and signs", () => {
    const { of } = references();
    for (const c of "AZaz09+−×±≤≥=<>°µ·→√∑αΩ(){}[]©€") expect(of.has(c), c).toBe(true);
  });
});

describe("W-2295: the tally of a document", () => {
  const from = {
    outline: (_: string, drawn: string) => (drawn === "e" ? EQUALS : T),
    fontName: (font: string) => (font === "big" ? "ABCDEF+CMEX10" : "ABCDEF+Some"),
  };

  it("counts what is drawn and lists what differs once", () => {
    const shapes = new GlyphShapes();
    const { tally: page } = shapes.check(
      [
        { glyph: {}, font: "f", drawn: "e", given: "¼", text: "¼", uses: 3 },
        { glyph: {}, font: "f", drawn: "t", given: "T", text: "T", uses: 5 },
        { glyph: {}, font: "big", drawn: "e", given: "p", text: "p", uses: 2 },
      ],
      from,
    );
    const all = noGlyphs();
    addTally(all, page);
    addTally(all, page);
    expect(all).toEqual({
      agree: 10,
      unsure: 0,
      unchecked: 4,
      differ: [{ font: "ABCDEF+Some", text: "¼", shape: "=", uses: 6 }],
    });
  });

  it("draws an outline once", () => {
    let drawn = 0;
    const counted = {
      ...from,
      outline: () => {
        drawn++;
        return T;
      },
    };
    const shapes = new GlyphShapes();
    for (const text of ["T", "T", "k"])
      shapes.check([{ glyph: {}, font: "f", drawn: "t", given: text, text, uses: 1 }], counted);
    expect(drawn).toBe(1);
  });
});

describe("W-2295: one outline in several fonts of a file", () => {
  const glyph = (font: string, drawn: string, text: string) => ({
    ...{ glyph: {}, font, drawn, given: text, text, uses: 1 },
  });
  /** An outline that counts how often its points are looked at. */
  const counting = (path: number[]) => {
    const seen = { reads: 0 };
    const outline = new Proxy(path, {
      get(of, key) {
        seen.reads++;
        return Reflect.get(of, key);
      },
    });
    return { seen, outline };
  };

  it("is drawn and judged once, however often the file embeds the font", () => {
    const fonts = Array.from({ length: 3 }, () => counting([...T]));
    const from = {
      outline: (font: string) => (fonts[+font] as { outline: number[] }).outline,
      fontName: () => "ABCDEF+Some",
    };
    const shapes = new GlyphShapes();
    const kinds = ["0", "1", "2"].map((font) => shapes.verdict(glyph(font, "t", "T"), from).kind);
    expect(kinds).toEqual(["agrees", "agrees", "agrees"]);
    // the later two are only compared with the first; drawing one reads each point again
    const [first, second, third] = fonts.map(({ seen }) => seen.reads) as [number, number, number];
    expect(second).toBeLessThan(first);
    expect(third).toBe(second);
  });

  it("is judged for each text it is given, and for a font of brackets in pieces not at all", () => {
    const from = {
      outline: (_: string, drawn: string) => (drawn === "e" ? [...EQUALS] : [...T]),
      fontName: (font: string) => (font === "big" ? "ABCDEF+CMEX10" : "ABCDEF+Some"),
    };
    const shapes = new GlyphShapes();
    const kind = (font: string, drawn: string, text: string) =>
      shapes.verdict(glyph(font, drawn, text), from).kind;
    expect(kind("big", "t", "k")).toBe("unchecked");
    expect(kind("f", "t", "k")).toBe("differs");
    expect(kind("g", "t", "T")).toBe("agrees");
    expect(kind("g", "e", "T")).toBe("differs");
    expect(kind("big", "t", "k")).toBe("unchecked");
  });
});

const TRIANGLE: Point[] = [
  [0.05, 0],
  [0.75, 0],
  [0.44, 0.7],
  [0.36, 0.7],
];
const DELTA = shape(TRIANGLE, [
  [0.15, 0.06],
  [0.38, 0.58],
  [0.61, 0.06],
]);

describe("W-2296: a Greek capital read as its code", () => {
  const ONE = shape([
    [0.22, 0],
    [0.3, 0],
    [0.3, 0.68],
    [0.24, 0.68],
    [0.1, 0.56],
    [0.1, 0.49],
    [0.22, 0.58],
  ]);
  /** An "A" whose crossbar is a hair: drawn like "Λ" and like "A". */
  const BARRED = shape(
    [
      [0.02, 0],
      [0.14, 0],
      [0.36, 0.56],
      [0.58, 0],
      [0.72, 0],
      [0.43, 0.7],
      [0.31, 0.7],
    ],
    bar(0.2, 0.2, 0.52, 0.24),
  );
  const check = (path: number[], text: string, greek: string[]) => {
    const e = { glyph: {}, font: "f", drawn: "x", given: text, text, uses: 2 };
    // a true digit beside it: a font without one is a font of signs (W-2292)
    const one = { glyph: {}, font: "f", drawn: "1", given: "1", text: "1", uses: 1 };
    const outline = (_: string, drawn: string) => (drawn === "1" ? ONE : path);
    const from = { outline, fontName: () => "ABCDEF+Maths", greek: () => greek };
    const { settled, tally } = new GlyphShapes().check([one, e], from);
    return { text: settled.get(e.glyph), read: tally.read };
  };

  it("reads the letter its font names and its outline draws (should fire)", () => {
    const { text, read } = check(DELTA, "1", ["Δ", "Φ"]);
    expect(text).toBe("Δ");
    expect(read).toEqual([{ font: "ABCDEF+Maths", text: "1", shape: "Δ", uses: 2 }]);
    expect(check(DELTA, "A", ["Δ"]).text).toBe("Δ");
  });

  it("keeps a digit drawn as one in a font that names Greek capitals (should not fire)", () => {
    expect(check(ONE, "1", ["Δ", "Γ"]).text).toBeUndefined();
  });

  it("keeps the text where the font does not name the letter drawn (should not fire)", () => {
    expect(check(DELTA, "1", []).text).toBeUndefined();
    expect(check(DELTA, "1", ["Φ"]).text).toBeUndefined();
  });

  it("keeps the text where the outline could be either letter (should not fire)", () => {
    expect(check(BARRED, "A", ["Λ"]).text).toBeUndefined();
  });

  // W-2301
  const ring = (wide: number, thick: number): Point[][] => {
    const oval = (rx: number, ry: number, way: number) =>
      Array.from({ length: 24 }, (_, k): Point => {
        const turn = (way * k * Math.PI) / 12;
        return [0.4 + rx * Math.cos(turn), 0.35 + ry * Math.sin(turn)];
      });
    return [oval(wide / 2, 0.36, 1), oval(wide / 2 - thick, 0.36 - thick, -1)];
  };

  it("never reads a ring with nothing inside as Θ (should not fire)", () => {
    for (const wide of [0.36, 0.44, 0.5, 0.58, 0.66, 0.74, 0.8])
      for (const thick of [0.03, 0.06, 0.09, 0.12])
        for (const text of ["z", "3", "l"])
          expect(check(shape(...ring(wide, thick)), text, ["Θ"]).text).toBeUndefined();
  });

  it("reads a ring with a bar inside as Θ (should fire)", () => {
    const theta = shape(...ring(0.7, 0.08), bar(0.25, 0.31, 0.55, 0.39));
    expect(check(theta, "2", ["Θ"]).text).toBe("Θ");
  });

  it("keeps the text where another character is clearly nearer (should not fire)", () => {
    // the letter "u", in a glyph named as "Υ"
    const U = shape([
      [0.07, 0.52],
      [0.07, 0.14],
      [0.12, 0.02],
      [0.22, -0.01],
      [0.33, 0.02],
      [0.4, 0.08],
      [0.4, 0],
      [0.48, 0],
      [0.48, 0.52],
      [0.4, 0.52],
      [0.4, 0.18],
      [0.33, 0.09],
      [0.24, 0.06],
      [0.17, 0.09],
      [0.15, 0.16],
      [0.15, 0.52],
    ]);
    expect(check(U, "n", ["Υ"]).text).toBeUndefined();
  });

  it("asks for the name of the very glyph, not for the names in its font", () => {
    const asked: string[] = [];
    const e = { glyph: {}, font: "f", drawn: "x", given: "1", text: "1", uses: 1 };
    new GlyphShapes().check([e], {
      outline: () => DELTA,
      fontName: () => "",
      greek: (font, drawn) => {
        asked.push(font + drawn);
        return [];
      },
    });
    expect(asked).toEqual(["fx"]);
  });

  it("leaves other texts to the readers before it (should not fire)", () => {
    expect(check(DELTA, "∇", ["Δ"]).text).toBeUndefined();
  });
});

describe("W-2291: a sign that came through with no text", () => {
  const MINUS = shape(bar(0.06, 0.24, 0.66, 0.3));
  const BOX = shape(bar(0.05, 0, 0.45, 0.65), bar(0.1, 0.05, 0.4, 0.6));
  const stroke = (x0: number, y0: number, x1: number, y1: number): Point[] => {
    const [dx, dy] = [x1 - x0, y1 - y0];
    const [nx, ny] = [-dy, dx].map((d) => (0.03 * d) / Math.hypot(dx, dy)) as Point;
    return [
      [x0 - nx, y0 - ny],
      [x1 - nx, y1 - ny],
      [x1 + nx, y1 + ny],
      [x0 + nx, y0 + ny],
    ];
  };
  const TIMES = shape(stroke(0.13, 0.05, 0.53, 0.45), stroke(0.13, 0.45, 0.53, 0.05));
  const PLUS_MINUS = shape(
    bar(0.06, 0.33, 0.7, 0.39),
    bar(0.35, 0.06, 0.41, 0.66),
    bar(0.06, 0, 0.7, 0.06),
  );
  const PLUS = [bar(0.06, 0.29, 0.6, 0.35), bar(0.3, 0.05, 0.36, 0.59)];
  const check = (path: number[], text: string, names: string[], fontName = "ABCDEF+Maths") => {
    const e = { glyph: {}, font: "f", drawn: "x", given: text, text, uses: 2 };
    const from = { outline: () => path, fontName: () => fontName, signs: () => lostSigns(names) };
    const { settled, tally } = new GlyphShapes().check([e], from);
    return { text: settled.get(e.glyph), read: tally.read };
  };

  it("reads the sign its font names and its outline draws (should fire)", () => {
    const { text, read } = check(MINUS, "\0", ["uni2212.texminus"]);
    expect(text).toBe("−");
    expect(read).toEqual([{ font: "ABCDEF+Maths", text: "\0", shape: "−", uses: 2 }]);
    expect(check(MINUS, "\u0003", ["C0"]).text).toBe("−");
    expect(check(TIMES, "\u0001", ["C2"]).text).toBe("×");
    expect(check(MINUS, "\uFFFC", ["minus"]).text).toBe("−");
    expect(check(PLUS_MINUS, "\u0001", ["C6"]).text).toBe("±");
    // of all the names no other glyph has, the one it is drawn as
    expect(check(MINUS, "\0", ["Maths Medium", "lessequal", "minus"]).text).toBe("−");
  });

  it("reads other signs and letters whose names it knows, by their drawing (W-2309)", () => {
    const equals = shape(bar(0.05, 0.12, 0.6, 0.17), bar(0.05, 0.3, 0.6, 0.35));
    expect(check(shape(...PLUS), "\u0003", ["H11001"]).text).toBe("+");
    expect(check(equals, "\b", ["H11005"]).text).toBe("=");
    // TeX's twentieth place is "≤" in one font and "κ" in another
    expect(check(shape(...PLUS), "\u0014", ["C20"]).text).toBeUndefined();
    // a name for a letter, and a drawing of something else
    expect(check(equals, "\u0002", ["H9262"]).text).toBeUndefined();
    expect(check(shape(...PLUS), "\u0001", ["H11003"]).text).toBeUndefined();
  });

  it("reads a private character of a known formula font drawn as its sign (W-2392)", () => {
    const [script, extra] = ["ABCDEF+EuclidMathOne", "ABCDEF+EuclidExtra"];
    expect(check(T, "\uF054", [], script).text).toBe("T");
    // a sign in a hand of its own: like no character that has a reference
    const wave = shape([
      [0.05, 0.3],
      [0.3, 0.42],
      [0.7, 0.3],
      [0.95, 0.42],
      [0.95, 0.36],
      [0.7, 0.24],
      [0.3, 0.36],
      [0.05, 0.24],
    ]);
    const bar = shape([
      [0.05, 0.1],
      [0.05, 0.15],
      [0.95, 0.15],
      [0.95, 0.1],
    ]);
    expect(check([...wave, ...bar], "\uF03B", [], extra).text).toBe("≃");
    // drawn as something else, another font, another character (should not fire)
    expect(check(shape(...PLUS), "\uF054", [], script).text).toBeUndefined();
    expect(check(T, "\uF03B", [], extra).text).toBeUndefined();
    expect(check(T, "\uF054", [], "ABCDEF+Other").text).toBeUndefined();
  });

  it("still reads the other signs of a font whose Greek letter it named (W-2309)", () => {
    const paths: Record<string, number[]> = { d: DELTA, m: MINUS };
    const glyph = (drawn: string, given: string) => {
      return { glyph: {}, font: "f", drawn, given, text: given, uses: 1, width: 833 };
    };
    const [delta, minus] = [glyph("d", "\u0001"), glyph("m", "2")];
    const { settled } = new GlyphShapes().check([delta, minus], {
      outline: (_font, drawn) => paths[drawn],
      fontName: () => "ABCDEF+Maths",
      signs: (_font, drawn) => lostSigns(drawn === "d" ? ["H9004"] : []),
    });
    expect(settled.get(delta.glyph)).toBe("Δ");
    expect(settled.get(minus.glyph)).toBe("−");
  });

  it("keeps a bar no name calls a minus: a hyphen, a dash, a rule (should not fire)", () => {
    for (const names of [[], ["hyphen", "endash"], ["uniE0D5"], ["C2"], ["C20"]])
      expect(check(MINUS, "\0", names).text).toBeUndefined();
  });

  it("keeps a glyph drawn as something else than its name says (should not fire)", () => {
    expect(check(shape(...PLUS), "\0", ["plusminus"]).text).toBeUndefined();
    expect(check(PLUS_MINUS, "\0", ["C0"]).text).toBeUndefined();
    expect(check(shape(...PLUS), "\0", ["minus"]).text).toBeUndefined();
    expect(check(T, "\0", ["C2"]).text).toBeUndefined();
    expect(check(SLANTED, "\0", ["minus"]).text).toBeUndefined();
  });

  it("keeps a space, whatever its glyph's outline, and any text (should not fire)", () => {
    for (const path of [MINUS, BOX])
      for (const text of [" ", "\u00A0", "-", "–", "x", "0"])
        expect(check(path, text, ["minus"]).text).toBeUndefined();
  });

  it("leaves the fonts of brackets in pieces alone (should not fire)", () => {
    expect(check(MINUS, "\0", ["minus"], "ABCDEF+CMEX10").text).toBeUndefined();
  });
});

describe("W-2390: a sign whose text is only its number in a font of signs", () => {
  const check = (path: number[], text: string, names: string[]) => {
    const e = { glyph: {}, font: "f", drawn: "x", given: text, text, uses: 2 };
    const from = {
      outline: () => path,
      fontName: () => "ABCDEF+Signs",
      coded: (_font: string, _drawn: string, t: string) => codedSigns(names, t),
    };
    return new GlyphShapes().check([e], from).settled.get(e.glyph);
  };
  const ARROW = shape([
    [0.05, 0.22],
    [0.7, 0.22],
    [0.55, 0.08],
    [0.6, 0.04],
    [0.95, 0.25],
    [0.6, 0.46],
    [0.55, 0.42],
    [0.7, 0.28],
    [0.05, 0.28],
  ]);

  it("reads the sign by its name when it is drawn as it (should fire)", () => {
    expect(check(ARROW, "!", ["arrowright"])).toBe("→");
    // a check mark, in any hand: the name, and a drawing that is not the text's
    expect(check(ARROW, "4", ["a20"])).toBe("✔");
    // written in the form that reading fonts have
    const slanted = shape([
      [0.8, 0.72],
      [0.8, 0.66],
      [0.2, 0.42],
      [0.8, 0.18],
      [0.8, 0.12],
      [0.1, 0.4],
      [0.1, 0.44],
    ]);
    const under = shape([
      [0.1, 0.26],
      [0.1, 0.32],
      [0.8, 0.04],
      [0.8, -0.02],
    ]);
    expect(check([...slanted, ...under], "6", ["lessorequalslant"])).toBe("≤");
  });

  it("keeps a glyph drawn as its text, or as neither (should not fire)", () => {
    expect(check(T, "T", ["arrowright"])).toBeUndefined();
    expect(check(T, "!", ["arrowright"])).toBeUndefined();
    expect(check(ARROW, "!", ["exclam"])).toBeUndefined();
  });
});

describe("W-2396: a sign of TeX's formula fonts whose text is only its number", () => {
  const UNDER = shape(bar(0.08, -0.14, 0.7, -0.1), [
    [0.08, 0.63],
    [0.08, 0.59],
    [0.64, 0.33],
    [0.08, 0.07],
    [0.08, 0.03],
    [0.7, 0.31],
    [0.7, 0.35],
  ]);
  const MINUS = shape(bar(0.08, 0.23, 0.7, 0.27));
  const check = (name: string, glyphs: Array<[string, number[], number?]>) => {
    const all = glyphs.map(([text, path, code = text.charCodeAt(0)], i) => ({
      ...{ glyph: { i }, font: "f", drawn: `${i}`, given: text, text, uses: 1, path, code },
    }));
    const from = {
      outline: (_font: string, drawn: string) => all[Number(drawn)]?.path,
      fontName: () => name,
    };
    const { settled } = new GlyphShapes().check(all, from);
    return all.map((e) => settled.get(e.glyph));
  };

  it("reads the sign the layout has at the number, if it is drawn so (should fire)", () => {
    expect(check("ABCDEF+Cmsy10", [["¸", UNDER]])).toEqual(["≥"]);
    expect(check("TeX_CM_Maths_Symbols", [["¡", MINUS]])).toEqual(["−"]);
  });

  it("keeps a glyph drawn otherwise, another font and a code that is not the text's (should not fire)", () => {
    expect(check("ABCDEF+Cmsy10", [["¸", T]])).toEqual([undefined]);
    expect(check("ABCDEF+Cmr10", [["¸", UNDER]])).toEqual([undefined]);
    expect(check("ABCDEF+Cmsy10", [["¸", UNDER, 7]])).toEqual([undefined]);
  });
});

describe("W-2393: Greek letters that have only their number in the Symbol font", () => {
  const PI = shape([
    [0.02, 0],
    [0.02, 0.66],
    [0.74, 0.66],
    [0.74, 0],
    [0.63, 0],
    [0.63, 0.6],
    [0.13, 0.6],
    [0.13, 0],
  ]);
  const GAMMA = shape([
    [0.02, 0],
    [0.02, 0.66],
    [0.56, 0.66],
    [0.56, 0.5],
    [0.53, 0.5],
    [0.5, 0.62],
    [0.18, 0.62],
    [0.18, 0],
  ]);
  const L = shape([
    [0.02, 0],
    [0.02, 0.69],
    [0.12, 0.69],
    [0.12, 0.08],
    [0.52, 0.08],
    [0.52, 0],
  ]);
  const read = (glyphs: Array<[string, number[], string?]>, name = "ABCDEF+P3") => {
    const all = glyphs.map(([text, path, given = text], i) => ({
      ...{ glyph: { i }, font: "f", drawn: `${i}`, given, text, uses: 2, path },
    }));
    const from = {
      outline: (_font: string, drawn: string) => all[Number(drawn)]?.path,
      fontName: () => name,
    };
    const { settled } = new GlyphShapes().check(all, from);
    return all.map((e) => settled.get(e.glyph));
  };

  it("reads the letter by its number and its drawing (should fire)", () => {
    expect(read([["P", PI]])).toEqual(["Π"]);
  });

  it("keeps the letters of a font that has Latin ones, and of an Indian layout (should not fire)", () => {
    expect(
      read([
        ["P", PI],
        ["L", L],
      ]),
    ).toEqual([undefined, undefined]);
    expect(read([["P", PI]], "ABCDEF+KrutiDev010")).toEqual([undefined]);
  });

  it("takes a doubtful letter only where another one has proved the numbering", () => {
    const XI = shape(
      bar(0.05, 0, 0.6, 0.08),
      bar(0.12, 0.3, 0.53, 0.38),
      bar(0.05, 0.58, 0.6, 0.66),
    );
    const doubtful: [string, number[]] = ["X", XI];
    expect(read([["P", PI], doubtful])).toEqual(["Π", "Ξ"]);
    // the first one read by another rule
    expect(read([["Π", PI, "P"], doubtful])).toEqual([undefined, "Ξ"]);
    // a Greek letter with its own text is no proof: such a font's Latin letters are its own
    expect(read([["Π", PI], doubtful])).toEqual([undefined, undefined]);
  });

  it("W-2397: gives the letters of earlier pages when the proof comes", () => {
    // too heavy to prove anything by itself
    const XI = shape(
      bar(0.05, 0, 0.6, 0.12),
      bar(0.125, 0.27, 0.525, 0.39),
      bar(0.05, 0.54, 0.6, 0.66),
    );
    const pages = (...all: Array<[string, number[], string?]>) => {
      const shapes = new GlyphShapes();
      return all.map(([text, path, font = "f"], i) => {
        const e = { glyph: {}, font, drawn: `${i}`, given: text, text, uses: 2 };
        return shapes.check([e], { outline: () => path, fontName: () => "ABCDEF+P3" }).late;
      });
    };
    const xi = [{ font: "f", given: "X", text: "Ξ" }];
    expect(pages(["X", XI], ["P", PI], ["P", PI])).toEqual([[], xi, []]);
    // another font's proof, no proof, or a Latin letter in the font
    expect(pages(["X", XI], ["P", PI, "g"])).toEqual([[], []]);
    expect(pages(["X", XI], ["X", XI])).toEqual([[], []]);
    expect(pages(["X", XI], ["L", L], ["P", PI])).toEqual([[], [], []]);
    // one glyph of that letter is something else
    expect(pages(["X", XI], ["X", GAMMA], ["P", PI])).toEqual([[], [], []]);
  });

  it("keeps a letter drawn as another sign than its number says (should not fire)", () => {
    // the first shows a font of this kind, and "R" is still not drawn as "Ρ" is
    expect(
      read([
        ["P", PI],
        ["R", GAMMA],
      ]),
    ).toEqual(["Π", undefined]);
    expect(read([["D", PI]])).not.toEqual(["Δ"]);
    expect(read([["T", T]])).toEqual([undefined]);
  });
});
