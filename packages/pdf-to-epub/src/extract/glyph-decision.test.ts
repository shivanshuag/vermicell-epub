import { describe, expect, it } from "vitest";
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
