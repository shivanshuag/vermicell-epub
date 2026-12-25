import { describe, expect, it } from "vitest";
import { inkOf, readJoined, readWordGlyphs, type WordFont, type WordGlyph } from "./word-glyphs.ts";

/** An outline of upright boxes, each turning the same way. */
const boxes = (...bs: Array<[number, number, number, number]>) =>
  bs.flatMap(([x0, y0, x1, y1]) => [0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4]);

type Box = [number, number, number, number];
const at = (dx: number, bs: Box[]): Box[] => bs.map(([a, b, c, d]) => [a + dx, b, c + dx, d]);
const F: Box[] = [
  [0.1, 0, 0.18, 0.72],
  [0.02, 0.42, 0.28, 0.48],
  [0.1, 0.66, 0.3, 0.72],
];
const I: Box[] = [
  [0.06, 0, 0.14, 0.46],
  [0.06, 0.6, 0.14, 0.7],
];
const L: Box[] = [[0.06, 0, 0.14, 0.72]];
const T: Box[] = [
  [0.1, 0, 0.18, 0.62],
  [0.02, 0.42, 0.28, 0.48],
  [0.1, 0, 0.28, 0.06],
];
const LETTERS = { f: boxes(...F), i: boxes(...I), l: boxes(...L), t: boxes(...T) };
const FI = boxes(...F, ...at(0.28, I.slice(0, 1)));
const FL = boxes(...F, ...at(0.28, L));
const FF = boxes(...F, ...at(0.28, F));
const FFI = boxes(...F, ...at(0.28, F), ...at(0.56, I.slice(0, 1)));
const TI = boxes(...T, ...at(0.28, I));
const H = boxes([0.06, 0, 0.14, 0.7], [0.4, 0, 0.48, 0.7], [0.06, 0.32, 0.48, 0.38]);
const HYPHEN = boxes([0.04, 0.24, 0.3, 0.31]);
const DASH = boxes([0, 0.24, 0.5, 0.3]);
const COMMA = [0, 0.05, 0, 1, 0.14, 0, 1, 0.14, 0.12, 1, 0.05, 0.12, 1, 0.02, -0.12, 4];

const refs = new Map(
  Object.entries(LETTERS).map(([ch, p]) => [ch, inkOf(p) as NonNullable<ReturnType<typeof inkOf>>]),
);
const read = (p: number[]) => readJoined(inkOf(p) as NonNullable<ReturnType<typeof inkOf>>, refs);

let code = 1;
const glyph = (text: string, path: number[], uses = 9, after = 9, beside = 9): WordGlyph => ({
  code: code++,
  text,
  path: () => path,
  uses,
  after,
  beside,
});
const own = () => Object.entries(LETTERS).map(([ch, p]) => glyph(ch, p));
const font = (name: string, glyphs: WordGlyph[], words = true): WordFont => ({
  name,
  words,
  glyphs,
});
const texts = (fonts: WordFont[]) => {
  const out = readWordGlyphs(fonts);
  return fonts.map((f, i) => f.glyphs.map((g) => out[i]?.get(g.code) ?? g.text).join(" "));
};

describe("readJoined (W-2075)", () => {
  it("reads a ligature by the outlines of its letters", () => {
    expect(read(FI)?.text).toBe("fi");
    expect(read(FL)?.text).toBe("fl");
    expect(read(FF)?.text).toBe("ff");
    expect(read(FFI)?.text).toBe("ffi");
    expect(read(TI)?.text).toBe("ti");
    expect(read(FI)?.score).toBeGreaterThan(0.87);
  });

  it("reads no single letter as a ligature", () => {
    expect(read(LETTERS.f)).toBeUndefined();
    expect(read(LETTERS.l)).toBeUndefined();
  });
});

describe("readWordGlyphs (W-2075, W-2076)", () => {
  it("reads a second code of one text as the ligature it draws", () => {
    expect(texts([font("Text", [...own(), glyph("-", HYPHEN), glyph("-", TI)])])).toEqual([
      "f i l t - ti",
    ]);
  });

  it("leaves a capital that starts words, and one that is the only code of its text", () => {
    const starts = [...own(), glyph("F", H, 5, 0, 5), glyph("F", FF, 5, 0, 5)];
    expect(texts([font("Text", starts)])).toEqual(["f i l t F F"]);
    expect(texts([font("Text", [...own(), glyph("V", FF)])])).toEqual(["f i l t V"]);
  });

  it("reads a font of ligatures alone by the letters of its sister font", () => {
    const text = font("ABCDEF+Face-Roman", own());
    const extra = (name: string) =>
      font(name, [glyph("V", FF, 4, 4, 4), glyph("W", FI), glyph("X", FL, 4, 0, 4)], false);
    expect(texts([text, extra("BCDEFG+FaceRomanExpert")])[1]).toBe("ff fi fl");
    expect(texts([text, extra("BCDEFG+Other")])[1]).toBe("V W X");
  });

  it("leaves a font of extra glyphs with one that is no ligature", () => {
    const text = font("ABCDEF+Face-Roman", own());
    const extra = font("BCDEFG+FaceRomanExpert", [glyph("V", FF), glyph("H", HYPHEN)], false);
    expect(texts([text, extra])[1]).toBe("V H");
  });

  it("reads a comma or a letter drawn as a short level bar as a hyphen", () => {
    const list = [...own(), glyph(",", COMMA), glyph(",", HYPHEN), glyph("A", DASH)];
    expect(texts([font("Text", list)])).toEqual(["f i l t , - A"]);
    expect(texts([font("Signs", list, false)])).toEqual(["f i l t , , A"]);
  });

  it("reads a font without a table by the glyphs it shares with its sister font (W-2078)", () => {
    // each letter a shape of its own
    const shape = (ch: string) => boxes([0.05, 0, 0.1 + ch.charCodeAt(0) / 500, 0.5]);
    const sister = (letters: string) =>
      font(
        "BCDEFG+Face",
        [...letters].map((ch) => glyph(ch, shape(ch))),
      );
    const coded = (text: string, name = "ABCDEF+Face"): WordFont => ({
      name,
      words: true,
      glyphs: [...text].map((ch) => {
        const at = ch.charCodeAt(0) - 32;
        const path = ch === " " ? [] : shape(ch);
        const text = String.fromCharCode(at);
        return { code: at, text, path: () => path, uses: 9, after: 0, beside: 0 };
      }),
    });
    const said = (f: WordFont, other: WordFont) => {
      const read = readWordGlyphs([f, other])[0];
      return f.glyphs.map((g) => read?.get(g.code) ?? "?").join("");
    };
    expect(said(coded("Do nt9.repai"), sister("Dontrepai"))).toBe("Do nt9.repai");
    expect(said(coded("Do nt9.repai", "ABCDEF+Other"), sister("Dontrepai"))).toBe("????????????");
    expect(said(coded("Do nt9.repai"), sister("Don"))).toBe("????????????");
  });
});
