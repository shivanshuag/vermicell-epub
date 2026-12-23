// W-1743: glyphs with no text of their own, read from the outlines they share with others.
import { describe, expect, it } from "vitest";
import { outlineReadings } from "./font-outlines.ts";

type Points = Array<[number, number]>;
const move = (points: Points, dx: number, dy: number): Points =>
  points.map(([x, y]) => [x + dx, y + dy]);

/** A font of simple glyphs (straight lines), each given by its contours; glyph 0 is empty. */
function font(glyphs: Points[][]): Uint8Array {
  const u16 = (n: number) => [(n >> 8) & 255, n & 255];
  const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
  const glyf: number[] = [];
  const loca = [0, 0];
  for (const contours of glyphs) {
    const all = contours.flat();
    glyf.push(...u16(contours.length), 0, 0, 0, 0, 0, 0, 0, 0);
    let end = -1;
    for (const c of contours) {
      end += c.length;
      glyf.push(...u16(end));
    }
    glyf.push(0, 0, ...all.map(() => 1));
    for (const axis of [0, 1]) {
      let last = 0;
      for (const p of all) {
        glyf.push(...u16((p[axis] as number) - last));
        last = p[axis] as number;
      }
    }
    loca.push(glyf.length);
  }
  const head = new Array(54).fill(0);
  head[51] = 1;
  const tables: Array<[string, number[]]> = [
    ["glyf", glyf],
    ["head", head],
    ["loca", loca.flatMap(u32)],
  ];
  let at = 12 + 16 * tables.length;
  const out = [0, 1, 0, 0, ...u16(tables.length), 0, 0, 0, 0, 0, 0];
  for (const [tag, data] of tables) {
    out.push(...[...tag].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...u32(at), ...u32(data.length));
    at += data.length;
  }
  return Uint8Array.from([...out, ...tables.flatMap(([, data]) => data)]);
}

const read = (glyphs: Array<[string | undefined, Points[]]>) => {
  const out = outlineReadings(font(glyphs.map(([, c]) => c)), (g) => glyphs[g - 1]?.[0]);
  return glyphs.map((_, i) => out.get(i + 1));
};

const LETTER: Points = [
  [0, 0],
  [900, 0],
  [900, 700],
  [500, 300],
  [0, 700],
];
const SIGN: Points = [
  [0, 1000],
  [600, 1000],
  [300, 1400],
];
const DOT: Points = [
  [0, 1000],
  [100, 1000],
  [100, 1100],
  [0, 1100],
];
const HOOK: Points = [
  [0, -300],
  [700, -300],
  [700, -200],
  [350, -120],
];

describe("W-1743 Indic", () => {
  it("reads signs drawn in one glyph from the glyphs that draw them alone", () => {
    const [both] = read([
      [undefined, [move(DOT, 500, 300), SIGN]],
      ["ੇ", [SIGN]],
      ["ਂ", [DOT]],
    ]);
    expect(both).toBe("ੇਂ");
  });
  it("reads a letter with its signs, two strokes of one as the sign they make", () => {
    const [whole] = read([
      [undefined, [LETTER, SIGN, HOOK, move(HOOK, 3, -200)]],
      ["ਨ", [LETTER]],
      ["ੰ", [SIGN]],
      ["ੁ", [HOOK]],
    ]);
    expect(whole).toBe("ਨੂੰ");
  });
  it("leaves a glyph with a contour no other glyph has", () => {
    expect(
      read([
        [undefined, [LETTER, SIGN]],
        ["ਨ", [LETTER]],
      ])[0],
    ).toBeUndefined();
  });
  it("leaves a shape that two characters have", () => {
    expect(
      read([
        [undefined, [LETTER, SIGN]],
        ["ਨ", [LETTER]],
        ["ੰ", [SIGN]],
        ["ੱ", [SIGN]],
      ])[0],
    ).toBeUndefined();
  });
  it("reads a sign of two contours drawn smaller", () => {
    const ring = [SIGN, move(DOT, 250, 100)];
    const [both] = read([
      [undefined, [...ring.map((c) => c.map(([x, y]) => [x / 1.5, y / 1.5]) as Points), HOOK]],
      ["ੋ", ring],
      ["ੱ", [HOOK]],
      ["ਂ", [DOT]],
    ]);
    expect(both).toBe("ੋੱ");
  });
  it("leaves two letters in one glyph", () => {
    expect(
      read([
        [undefined, [LETTER, SIGN]],
        ["ਨ", [LETTER]],
        ["ਤ", [SIGN]],
      ])[0],
    ).toBeUndefined();
  });
});

describe("W-1743 Arabic", () => {
  const ALEF: Points = [
    [0, 0],
    [120, 0],
    [120, 1300],
    [0, 1200],
  ];
  const HAMZA = move(LETTER.map(([x, y]) => [x / 3, y / 2]) as Points, 0, 1400);
  const STROKE: Points = [
    [0, 0],
    [250, 90],
    [250, 140],
    [0, 50],
  ];
  const DAMMA = SIGN.map(([x, y]) => [x / 2, y - 1000]) as Points;
  const OTHER = HOOK.map(([x, y]) => [x / 2, y + 1500]) as Points;
  const known: Array<[string, Points[]]> = [
    ["ا", [ALEF]],
    ["أ", [ALEF, HAMZA]],
    ["َ", [move(STROKE, 0, 1200)]],
    ["ِ", [move(STROKE, 0, -300)]],
    ["ُ", [move(DAMMA, 0, 1200)]],
  ];
  it("reads a hamza with its vowel, from the alef that has one", () => {
    const [above, below] = read([
      [undefined, [HAMZA, move(STROKE, 0, 1800)]],
      [undefined, [move(HAMZA, 0, -1900), move(STROKE, 0, -800)]],
      ...known,
    ]);
    expect(above).toBe("َٔ");
    expect(below).toBe("ِٕ");
  });
  it("reads the shadda as the other mark that two vowels are drawn with", () => {
    const over: [undefined, Points[]] = [undefined, [OTHER, move(STROKE, 0, 1800)]];
    const under: [undefined, Points[]] = [undefined, [OTHER, move(STROKE, 0, 1000)]];
    expect(read([over, under, ...known]).slice(0, 2)).toEqual(["َّ", "ِّ"]);
    // One vowel only, or no hamza to tell it from: nothing says which mark it is.
    expect(read([over, ...known])[0]).toBeUndefined();
    expect(read([over, under, ...known.filter(([t]) => t !== "أ")])[0]).toBeUndefined();
  });
  it("reads a hamza as the mark under the line, and tells a doubled vowel", () => {
    const [low, one, two] = read([
      [undefined, [move(HAMZA, 0, -1900), move(STROKE, 0, -800)]],
      [undefined, [OTHER, move(STROKE, 0, 1800)]],
      [undefined, [OTHER, move(STROKE, 0, 1800), move(STROKE, 0, 1950)]],
      ...known.filter(([t]) => t !== "أ"),
    ]);
    expect([low, one, two]).toEqual(["\u0655\u0650", "\u0651\u064e", "\u0651\u064b"]);
  });
  it("leaves letters: one body can stand for several", () => {
    const [letter] = read([
      [undefined, [LETTER]],
      ["ب", [LETTER]],
    ]);
    expect(letter).toBeUndefined();
  });
});
