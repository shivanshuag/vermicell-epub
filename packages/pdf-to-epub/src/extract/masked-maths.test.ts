import { describe, expect, it } from "vitest";
import { item } from "../../test/items.ts";
import { type GlyphEvidence, GlyphShapes, type GlyphSource } from "./glyph-decision.ts";
import { FEATURES, pictureBox, references, SIDE, sumSquares } from "./glyph-pictures.ts";
import {
  givenTwice,
  MaskedFont,
  type MaskedGlyph,
  readElsewhere,
  readMaskedMaths,
} from "./masked-maths.ts";
import { applyActualText, drawnText, equationWords, splitPaintedScripts } from "./pdfjs.ts";

const CELLS = SIDE * SIDE;
/** The picture of a character in one of the open fonts the shapes are compared with. */
function drawn(c: string, face = 0): Float32Array {
  const refs = references();
  const i = refs.of.get(c)?.[face] as number;
  const out = new Float32Array(FEATURES);
  out.set(refs.cells.subarray(i * CELLS, (i + 1) * CELLS));
  const rest = FEATURES - CELLS;
  out.set(refs.outlines.subarray(rest * i, rest * (i + 1)), CELLS);
  return out;
}
const glyph = (code: number, shape: string | undefined, given: string): MaskedGlyph => ({
  glyph: {},
  code,
  given,
  text: given,
  picture: shape === undefined ? undefined : drawn(shape),
});
/** What a font's glyphs are read as, in their order; "?" where the text is left alone. */
function readAll(glyphs: MaskedGlyph[], font = new MaskedFont()): string[] {
  const { read, open } = readMaskedMaths(font, glyphs);
  return glyphs.map((g) => (open.includes(g) ? "?" : (read.get(g) ?? g.text)));
}

describe("W-2400: missing small letters in a masked formula font", () => {
  const a = glyph(10, "a", "𝑎");
  const c = glyph(12, "c", "𝑐");
  const t = glyph(29, "t", "𝑡");
  function read(target: MaskedGlyph, row = [a, c, t]) {
    const font = new MaskedFont();
    font.learn([...row, target]);
    return font.readMissingLetter(target);
  }

  it("uses the alphabet to distinguish o from a zero and a letter after the row", () => {
    expect(read(glyph(24, "o", "\uFFFD"))).toBe("𝑜");
    expect(read(glyph(31, "v", "\uFFFD"))).toBe("𝑣");
  });

  it("needs three other letters, one order, an outline and a missing text", () => {
    const o = glyph(24, "o", "\uFFFD");
    expect(read(o, [a, t])).toBeUndefined();
    expect(read(o, [a, c, glyph(29, "t", "𝐭")])).toBeUndefined();
    expect(read(o, [a, c, t, glyph(40, "e", "𝑒")])).toBeUndefined();
    expect(read(glyph(24, "g", "\uFFFD"))).toBeUndefined();
    expect(read(glyph(24, undefined, "\uFFFD"))).toBeUndefined();
    expect(read(glyph(24, "o", "0"))).toBeUndefined();
    expect(read({ ...o, text: "x" })).toBeUndefined();
  });
});

describe("W-2290: glyphs named after their formula's first letter", () => {
  it("knows a letter given twice from a ligature", () => {
    expect(givenTwice("𝐿𝐿")).toBe(true);
    expect(givenTwice("ββ")).toBe(true);
    expect(givenTwice("ff")).toBe(false);
    expect(givenTwice("𝐿")).toBe(false);
    expect(givenTwice("fi")).toBe(false);
  });

  it("reads letters, signs and digits by their shapes", () => {
    const given = "𝑅𝑅";
    const glyphs = [glyph(900, "R", given), glyph(20, "=", given), glyph(905, "W", given)];
    expect(readAll([...glyphs, glyph(400, "5", given)])).toEqual(["𝑅", "=", "𝑊", "5"]);
  });

  it("keeps the style of the letter the file names", () => {
    expect(readAll([glyph(7, "R", "𝐑𝐑"), glyph(90, "S", "𝐑𝐑")])).toEqual(["𝐑", "𝐒"]);
  });

  it("leaves a letter alone that has the shape of others", () => {
    // one, small l and capital I; nought and the two o's
    expect(readAll([glyph(40, "l", "𝑅𝑅")])).toEqual(["?"]);
    expect(readAll([glyph(40, "I", "𝑅𝑅")])).toEqual(["?"]);
    expect(readAll([glyph(40, "O", "𝑅𝑅")])).toEqual(["?"]);
  });

  it("counts such a letter from certain ones on both sides of it", () => {
    const given = "𝑅𝑅";
    const glyphs = [glyph(50, "k", given), glyph(51, "l", given), glyph(52, "m", given)];
    expect(readAll(glyphs)).toEqual(["𝑘", "𝑙", "𝑚"]);
    const digits = [glyph(19, "2", given), glyph(18, "l", given), glyph(20, "3", given)];
    expect(readAll(digits)).toEqual(["2", "1", "3"]);
  });

  it("reads the digit 1 by its place just before the 2 or just after the 0", () => {
    const given = "𝑗";
    expect(readAll([glyph(18, "1", given), glyph(19, "2", given)])).toEqual(["1", "2"]);
    expect(readAll([glyph(18, "1", given), glyph(17, "0", given)])).toEqual(["1", "0"]);
    expect(readAll([glyph(18, "1", given), glyph(25, "2", given)])).toEqual(["?", "2"]);
    expect(readAll([glyph(18, "m", given), glyph(19, "2", given)])).toEqual(["𝑚", "2"]);
  });

  it("counts on past the last certain digit where the shape agrees", () => {
    const given = "𝟏𝟏";
    // a "9" some way off the pictures of nines, yet nearest to them
    const nine = drawn("9");
    for (let i = 0; i < CELLS; i += 5) nine[i] = (nine[i] as number) * 0.55;
    sumSquares(nine);
    const glyphs = [glyph(24, "6", given), glyph(25, "7", given)];
    const last = { ...glyph(27, "9", given), picture: nine };
    expect(readAll([...glyphs, last])).toEqual(["𝟔", "𝟕", "𝟗"]);
    expect(readAll([...glyphs, glyph(27, "4", given)])[2]).not.toBe("9");
  });

  it("counts from a letter that shape and count agree on as from a certain one (W-2304)", () => {
    // half a "u" and half a "W": like no letter, so only the letters around it say what it is
    const [u, w] = [drawn("u"), drawn("W")];
    const smudge = {
      ...glyph(73, "u", "𝑌𝑌"),
      picture: u.map((v, i) => (v + (w[i] as number)) / 2),
    };
    const before = [glyph(71, "s", "𝑌𝑌"), glyph(72, "t", "𝑌𝑌")];
    expect(readAll([...before, smudge])).toEqual(["𝑠", "𝑡", "?"]);
    // "x" is drawn like the "χ" its text names: neither alone, but it stands four after the "t"
    expect(readAll([...before, smudge, glyph(76, "x", "𝜒𝜒")])).toEqual(["𝑠", "𝑡", "𝑢", "𝑥"]);
    // at another number the count does not agree, and nothing is taken from it
    expect(readAll([...before, smudge, glyph(75, "x", "𝜒𝜒")])).toEqual(["𝑠", "𝑡", "?", "?"]);
  });

  it("takes a comma under the line for one, however much an apostrophe is drawn like it", () => {
    const semicolon = drawn(";");
    const faint = drawn(",").map((v, i) => (i < CELLS ? 0.6 * v + 0.4 * (semicolon[i] ?? 0) : v));
    sumSquares(faint);
    const comma = { ...glyph(30, ",", "𝑘"), picture: Float32Array.from(faint) };
    expect(readAll([glyph(900, "R", "𝑅𝑅"), comma])).toEqual(["𝑅", ","]);
    expect(readAll([glyph(900, "R", "𝑅𝑅"), glyph(30, "’", "𝑘")])).not.toContain(",");
  });

  it("counts nothing where the numbers do not run with the alphabet", () => {
    const given = "𝑅𝑅";
    const glyphs = [glyph(50, "k", given), glyph(51, "l", given), glyph(52, "R", given)];
    expect(readAll(glyphs)).toEqual(["𝑘", "?", "𝑅"]);
  });

  it("does not take a letter for the one its size or tail rules out", () => {
    expect(pictureBox(drawn("p")).low).toBeLessThan(-0.1);
    expect(readAll([glyph(60, "p", "𝑃𝑃")])).toEqual(["𝑝"]);
  });

  it("leaves a letter alone that is drawn like the one of another alphabet the file names", () => {
    // a round "v" has the shape other faces give their upsilon
    expect(readAll([glyph(70, "υ", "𝑣𝑣")])).toEqual(["?"]);
  });

  it("leaves accents and glyphs without an outline alone", () => {
    expect(readAll([glyph(80, "ˆ", "𝑅𝑅"), glyph(81, undefined, "𝑅𝑅")])).toEqual(["?", "?"]);
  });

  it("does not touch texts that are not a first letter", () => {
    expect(readAll([glyph(20, "=", "+"), glyph(21, "R", "ab")])).toEqual(["+", "ab"]);
  });
});

describe("W-2290: fonts of one name", () => {
  /** A bar over a bar, and two that cross (em). */
  const box = (x0: number, y0: number, x1: number, y1: number) => [
    ...[0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1],
    4,
  ];
  const EQUALS = [...box(0.05, 0.18, 0.52, 0.25), ...box(0.05, 0.36, 0.52, 0.43)];
  const PLUS = [
    ...[0, 0.26, 0.05, 1, 0.31, 0.05, 1, 0.31, 0.28, 1, 0.54, 0.28, 1, 0.54, 0.33, 1, 0.31, 0.33],
    ...[1, 0.31, 0.56, 1, 0.26, 0.56, 1, 0.26, 0.33, 1, 0.03, 0.33, 1, 0.03, 0.28, 1, 0.26, 0.28],
    4,
  ];
  const from: GlyphSource = {
    fontName: (id) => `${id === "f1" ? "ABCDEF" : "GHIJKL"}+Maths`,
    outline: (id) => (id === "f1" ? EQUALS : PLUS),
  };
  const evidence = (font: string): GlyphEvidence => ({
    ...{ glyph: {}, font, drawn: "a", code: 69, given: "𝑅𝑅", text: "𝑅𝑅", uses: 1 },
  });

  it("reads each font's glyphs by its own outlines, whatever their numbers", () => {
    const [one, other] = [evidence("f1"), evidence("f2")];
    const { settled, tally } = new GlyphShapes().check([one, other], from);
    expect(settled.get(one.glyph)).toBe("=");
    expect(settled.get(other.glyph)).toBe("+");
    expect(tally.read?.map((r) => r.shape)).toEqual(["=", "+"]);
  });

  it("reads a drawing as another font of the file does, on this page or one before", () => {
    // a heavy "L": sure only where the text names it too
    const heavy = [0, 0.05, 0, 1, 0.7, 0, 1, 0.7, 0.18, 1, 0.23, 0.18, 1, 0.23, 0.66];
    const source = { ...from, outline: () => [...heavy, 1, 0.05, 0.66, 4] };
    const given = (font: string, text: string) => ({ ...evidence(font), given: text, text });
    const [named, other] = [given("f1", "𝐿𝐿"), given("f2", "𝐹𝐹")];
    expect(new GlyphShapes().check([other], source).settled.size).toBe(0);
    const shapes = new GlyphShapes();
    expect(shapes.check([{ ...other }, named], source).settled.get(other.glyph)).toBe("𝐿");
    expect(shapes.check([{ ...other }], source).settled.get(other.glyph)).toBe("𝐿");
  });

  it("takes a shape several characters share only as a number's digit or the letter named", () => {
    expect(readElsewhere("0", "𝟐𝟐")).toBe("𝟎");
    expect(readElsewhere("0", "𝐶𝐶")).toBeUndefined();
    expect(readElsewhere("1", "𝟏𝟏")).toBe("𝟏");
    expect(readElsewhere("𝑙", "𝐶𝐶")).toBeUndefined();
    expect(readElsewhere("𝑃", "𝐶𝐶")).toBe("𝑃");
  });

  it("lists what it leaves broken", () => {
    const none = { ...from, outline: () => undefined };
    const { settled, tally } = new GlyphShapes().check([evidence("f1")], none);
    expect(settled.size).toBe(0);
    expect(tally.open).toEqual([{ font: "ABCDEF+Maths", text: "𝑅𝑅", uses: 1 }]);
  });

  it("marks a digit given twice that nothing reads, so it adds no digits to its number", () => {
    const none = { ...from, outline: () => undefined };
    const digit = { ...evidence("f1"), given: "𝟐𝟐", text: "𝟐𝟐" };
    const { settled, tally } = new GlyphShapes().check([digit], none);
    expect(settled.get(digit.glyph)).toBe("\uFFFD");
    expect(tally.open).toEqual([{ font: "ABCDEF+Maths", text: "𝟐𝟐", uses: 1 }]);
  });
});

describe("W-2290: scripts beside a letter read by its shape", () => {
  it("finds the script in the item that holds the letter's new text", () => {
    const [beta, nought] = [{ unicode: "ββ" }, { unicode: "0" }];
    const names = new Map<object, string>([[beta, "β"]]);
    const first = { font: "f1", text: drawnText([beta], names), x: 20, y: 90, size: 12 };
    const text = drawnText([nought], names);
    const second = { ...first, text, x: 26, y: 92.4, size: 8.5 };
    const joined = item("β0", 20, 90, { width: 11, size: 12 });
    expect(splitPaintedScripts([joined], [[first, second]])).toMatchObject([
      { text: "β", size: 12, baseline: 90 },
      { text: "0", size: 8.5, baseline: 92.4 },
    ]);
  });

  it("lowers a script's letter with the comma after it", () => {
    const first = { font: "f1", text: "𝑅", x: 20, y: 90, size: 12 };
    const second = { ...first, text: "𝐿,", x: 28, y: 92.4, size: 8 };
    const joined = item("𝑅𝐿,", 20, 90, { width: 16, size: 12 });
    expect(splitPaintedScripts([joined], [[first, second]])).toMatchObject([
      { text: "𝑅", size: 12, baseline: 90 },
      { text: "𝐿,", size: 8, baseline: 92.4 },
    ]);
    const list = { ...first, text: "𝑅," };
    const pair = item("𝑅,𝐿", 20, 90, { width: 16, size: 12 });
    expect(splitPaintedScripts([pair], [[list, { ...second, text: "𝐿" }]])).toEqual([pair]);
  });

  it("spells a move as nothing and a missing glyph as a space", () => {
    expect(drawnText([{ unicode: "a" }, -120, null, { unicode: "b" }])).toBe("a b");
  });
});

describe("W-2290: a span's own text that repeats a formula's first letter", () => {
  type Entries = Parameters<typeof applyActualText>[0];
  const span = (str: string, x: number) => [
    { type: "beginMarkedContentProps", tag: "Span", id: null },
    {
      ...{ str, dir: "ltr", transform: [10, 0, 0, 10, x, 200], width: 12, height: 10 },
      ...{ fontName: "f", hasEOL: false },
    },
    { type: "endMarkedContent" },
  ];
  const texts = (entries: unknown[], list: string[]) =>
    applyActualText(entries as Entries, list).flatMap((e) => ("str" in e ? [e.str] : []));

  it("does not go over the letters read by their shapes", () => {
    expect(texts([...span("𝑅𝐿", 100), ...span("\uFFFD", 120)], ["𝐹𝐹𝐹𝐹", "𝑎𝑏"])).toEqual([
      "𝑅𝐿",
      "𝑎𝑏",
    ]);
  });

  it("is taken where the glyphs say nothing", () => {
    expect(texts(span("\uFFFD", 100), ["𝐹𝐹"])).toEqual(["𝐹𝐹"]);
  });
});

describe("W-2400: evidence for equation descriptions", () => {
  const place = { first: 0, last: 3, lead: 0, tail: 3 };
  const fontName = "f";
  const item = { str: "Xa�� = ", fontName };
  const glyphs = Array.from("Xa��", (text) => ({ text, font: fontName }));
  const full = new Map([
    [2, "𝑣"],
    [3, "𝑔"],
  ]);
  it("spells a whole term while leaving the original items and glyphs alone", () => {
    const result = equationWords([item], new Map([[0, place]]), glyphs, full);
    expect(result.get(fontName)?.get("Xa��")).toBe("Xavg");
    expect(item.str).toBe("Xa�� = ");
    expect(glyphs.map((g) => g.text).join("")).toBe("Xa��");
  });
  it("rejects unidentified letters, partial readings and mismatched glyphs", () => {
    expect(
      equationWords([{ str: "����", fontName }], new Map([[0, place]]), glyphs, full).size,
    ).toBe(0);
    expect(
      equationWords([item], new Map([[0, place]]), glyphs, new Map([[2, "v"]]))
        .get(fontName)
        ?.get("Xa��"),
    ).toBeNull();
    expect(
      equationWords([{ str: "Ya��", fontName }], new Map([[0, place]]), glyphs, full)
        .get(fontName)
        ?.get("Ya��"),
    ).toBeNull();
  });
  it("cancels a spelling if another occurrence is ambiguous or unplaced", () => {
    const extra = { str: "Xa�� + 2", fontName };
    expect(
      equationWords([item, extra], new Map([[0, place]]), glyphs, full)
        .get(fontName)
        ?.get("Xa��"),
    ).toBeNull();
    const items = [item, item];
    const places = new Map([
      [0, place],
      [1, { first: 4, last: 7, lead: 4, tail: 7 }],
    ]);
    const letters = new Map(full).set(6, "s").set(7, "t");
    expect(
      equationWords(items, places, [...glyphs, ...glyphs], letters)
        .get(fontName)
        ?.get("Xa��"),
    ).toBeNull();
    expect(
      equationWords(items, new Map([[0, place]]), glyphs, full)
        .get(fontName)
        ?.get("Xa��"),
    ).toBeNull();
  });
});
