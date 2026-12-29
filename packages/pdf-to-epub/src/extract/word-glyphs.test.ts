import { describe, expect, it } from "vitest";
import { inkOf } from "./ink.ts";
import {
  learnWordFonts,
  readJoined,
  readWordGlyphs,
  type WordFont,
  type WordGlyph,
  wordMemory,
} from "./word-glyphs.ts";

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

  it("reads a soft hyphen only when its outline shows a short bar", () => {
    const list = [...own(), glyph("\u00ad", HYPHEN), glyph("\u00ad", []), glyph("\u00ad", DASH)];
    expect(texts([font("Text", list)])).toEqual(["f i l t - \u00ad \u00ad"]);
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

  it("keeps what earlier pages told of such a font, and reads its ligatures (W-2201)", () => {
    const shapes: Record<string, number[]> = {
      ...LETTERS,
      n: boxes([0.05, 0, 0.3, 0.5]),
      o: boxes([0.05, 0, 0.35, 0.5]),
      p: boxes([0.05, -0.2, 0.4, 0.5]),
      ﬀ: FF,
      H,
    };
    const sister = {
      ...font(
        "BCDEFG+Face",
        [..."filtnop"].map((ch) => glyph(ch, shapes[ch] as number[])),
      ),
      id: "sister",
    };
    // codes with no order to them, two of them control codes
    const coded = (text: string): WordFont => ({
      id: "coded",
      name: "ABCDEF+Face",
      words: true,
      glyphs: [...text].map((ch) => {
        const at = { ﬀ: 3, f: 5, i: 60, l: 48, t: 39, n: 91, o: 35, p: 77, H: 66 }[ch] as number;
        const path = shapes[ch] as number[];
        const own = String.fromCharCode(at);
        return { code: at, text: own, path: () => path, uses: 9, after: 9, beside: 9 };
      }),
    });
    const memory = wordMemory();
    const said = (fonts: WordFont[], at: number) => {
      const read = readWordGlyphs(fonts, memory)[at];
      return fonts[at]?.glyphs.map((g) => read?.get(g.code) ?? "?").join(" ");
    };
    // a page with both fonts, then one with no sister and no control code
    expect(said([coded("filtnoﬀH"), sister], 0)).toBe("f i l t n o ff ?");
    expect(said([coded("niltp")], 0)).toBe("n i l t p");
    // which on its own tells nothing
    expect(readWordGlyphs([coded("nilt")])[0]?.size).toBe(0);
  });

  describe("glyphs no sister font draws (W-2201)", () => {
    const LETTER: Record<string, number[]> = Object.fromEntries(
      [..."aenosu"].map((ch, i) => [ch, boxes([0.05, 0, 0.2 + 0.03 * i, 0.5])]),
    );
    // a dot over a hook that opens to the left, and the same turned half round
    const ASKED = boxes([0.2, 0.6, 0.3, 0.7], [0.2, 0.1, 0.3, 0.5], [0.05, 0, 0.3, 0.1]);
    const ASKS = boxes([0.05, 0, 0.15, 0.1], [0.05, 0.2, 0.15, 0.6], [0.05, 0.6, 0.3, 0.7]);
    const face = (id: string, name: string, codes: Array<[number, number[] | undefined]>) => ({
      id,
      name,
      words: true,
      glyphs: codes.map(([code, path]) => ({
        code,
        text: String.fromCodePoint(code),
        path: () => path,
        uses: 9,
        after: 9,
        beside: 9,
      })),
    });
    const sister = (id: string, name: string, shapes: Record<string, number[]>) => ({
      ...font(
        name,
        Object.entries(shapes).map(([ch, path]) => glyph(ch, path)),
      ),
      id,
    });
    const words = [..."aenosu"].map((ch, i): [number, number[]] => [
      400 + i,
      LETTER[ch] as number[],
    ]);

    it("reads a sign that is a known one turned, and a code that draws nothing as a space", () => {
      const coded = face("c", "ABCDEF+Face", [
        ...words,
        [3, undefined],
        [455, undefined],
        [417, ASKS],
        [418, ASKED],
      ]);
      const read = readWordGlyphs([
        coded,
        sister("s", "BCDEFG+Face", { ...LETTER, "¿": ASKED }),
      ])[0];
      expect([3, 455, 417, 418].map((c) => read?.get(c))).toEqual([" ", " ", "?", "¿"]);
      const half = readWordGlyphs([coded, sister("s", "BCDEFG+Face", LETTER)])[0];
      expect(half?.has(417)).toBe(false);
    });

    it("reads a code by another style of the family only where their codes agree", () => {
      const text = "aenosubcdghkm";
      const drawn = (lean: number) =>
        Object.fromEntries(
          [...text, "p"].map((ch, i) => [
            ch,
            boxes([0.05, 0, 0.12 + i * 0.03, 0.5], [0.05 + lean, 0.5, 0.2 + lean, 0.55]),
          ]),
        );
      const R = boxes([0.05, 0, 0.5, 0.7], [0.05, 0.75, 0.2, 0.8]);
      const style = (id: string, name: string, lean: number, r: number[], letters = text) =>
        face(id, name, [
          ...[...letters].map((ch, i): [number, number[]] => [
            i < 6 ? 400 + i : 401 + i,
            drawn(lean)[ch] as number[],
          ]),
          [3, undefined],
          [406, r],
        ]);
      const roman = style("c", "ABCDEF+Text-Regular", 0, R);
      const slanted = boxes([0.1, 0, 0.6, 0.7]);
      const read = (font: WordFont) =>
        readWordGlyphs([
          roman,
          font,
          sister("s", "BCDEFG+Text-Regular", { ...drawn(0), R }),
          sister("t", "BCDEFG+Text-Italic", drawn(0.02)),
        ])[1];
      expect(read(style("i", "ABCDEF+Text-Italic", 0.02, slanted))?.get(406)).toBe("R");
      // one letter far from it has another number, then the one next to it
      const far = style("i", "ABCDEF+Text-Italic", 0.02, slanted, "penosubcdghkm");
      expect(read(far)?.get(406)).toBe("R");
      const near = style("i", "ABCDEF+Text-Italic", 0.02, slanted, "aenospbcdghkm");
      expect(read(near)?.get(405)).toBe("p");
      expect(read(near)?.has(406)).toBe(false);
      // two letters stand the other way round
      const moved = style("i", "ABCDEF+Text-Italic", 0.02, slanted, "aenosubcdghmk");
      expect(read(moved)?.get(400)).toBe("a");
      expect(read(moved)?.has(406)).toBe(false);
      // too few of them to tell
      const few = style("i", "ABCDEF+Text-Italic", 0.02, slanted, "aenosubc");
      expect(read(few)?.get(400)).toBe("a");
      expect(read(few)?.has(406)).toBe(false);
      // another subset of the same face has numbers of its own
      const subset = style("i", "GHIJKL+Text-Regular", 0, slanted);
      expect(read(subset)?.get(400)).toBe("a");
      expect(read(subset)?.has(406)).toBe(false);
    });

    it("reads an accented letter by the font's own bare letters (W-2202)", () => {
      const A = boxes([0.05, 0, 0.15, 0.65], [0.45, 0, 0.55, 0.65], [0.05, 0.6, 0.55, 0.7]);
      // a stroke over it that climbs to the right, and a sign over it that is no accent
      const stroke = [0, 0.26, 0.75, 1, 0.32, 0.75, 1, 0.42, 0.9, 1, 0.34, 0.9, 4];
      const box = boxes([0.2, 0.75, 0.42, 0.9]);
      const read = (over: number[], more: Record<string, number[]> = {}) => {
        const coded = face("c", "ABCDEF+Face", [
          ...words,
          [4, A],
          [5, [...A, ...over]],
          ...Object.values(more).map((path, i): [number, number[]] => [600 + i, path]),
        ]);
        return readWordGlyphs([
          coded,
          sister("s", "BCDEFG+Face", { ...LETTER, A, ...more }),
        ])[0]?.get(5);
      };
      expect(read(stroke)).toBe("Á");
      expect(read(box)).toBeUndefined();
      // another of its glyphs is that letter already
      expect(read(stroke, { Á: boxes([0.05, 0, 0.5, 0.95]) })).toBeUndefined();
    });

    it("reads a face of right-to-left letters by its own page alone", () => {
      const letters = Object.fromEntries([..."אבגדהו"].map((ch, i) => [ch, words[i]?.[1]]));
      const memory = wordMemory();
      const coded = face("c", "ABCDEF+Face", [...words, [3, undefined], [455, undefined]]);
      const other = sister("s", "BCDEFG+Face", letters as Record<string, number[]>);
      expect(learnWordFonts([coded, other], memory)).toBe(false);
      const read = readWordGlyphs([coded, other], memory)[0];
      expect([400, 3, 455].map((c) => read?.get(c))).toEqual(["א", " ", undefined]);
      expect(readWordGlyphs([coded], memory)[0]?.size).toBe(0);
    });

    it("tells whether later pages may read more, and takes in what they show", () => {
      const memory = wordMemory();
      const coded = face("c", "ABCDEF+Face", [...words, [3, undefined], [418, ASKED]]);
      expect(learnWordFonts([coded, sister("s", "BCDEFG+Face", LETTER)], memory)).toBe(true);
      expect(learnWordFonts([coded, sister("t", "CDEFGH+Face", { "¿": ASKED })], memory)).toBe(
        false,
      );
      expect(readWordGlyphs([coded], memory)[0]?.get(418)).toBe("¿");
    });
  });
});
