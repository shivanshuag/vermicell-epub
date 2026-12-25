import { describe, expect, it } from "vitest";
import { closeLetterGaps, letterGapsWanted, trackedGaps } from "./letter-gaps.ts";
import type { EqGlyph } from "./math-glyphs.ts";

const VT: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];

/**
 * A line drawn glyph by glyph: "|" is a word gap without a space glyph, " " a space glyph. Every
 * letter is half an em wide and `gap` em from the next.
 */
function drawn(text: string, gap: number, { y = 100, size = 20, word = 0.3 } = {}) {
  const glyphs: EqGlyph[] = [];
  const spaces = new Set<number>();
  let x = 50;
  for (const c of text) {
    if (c === "|" || c === " ") {
      if (c === " ") spaces.add(glyphs.length);
      x += word * size;
      continue;
    }
    glyphs.push({ text: c, x0: x, x1: x + size / 2, baseline: y, size, font: "Title" });
    x += (0.5 + gap) * size;
  }
  return { glyphs, spaces };
}
const at = (str: string, g: EqGlyph | undefined) => ({
  str,
  transform: [20, 0, 0, 20, g?.x0 ?? 0, g?.baseline ?? 0],
});

describe("W-2125 letters set apart, each drawn alone", () => {
  it("closes the letters of each word and keeps the words apart", () => {
    const { glyphs, spaces } = drawn("The Art of War", 0.1);
    const items = [at("The A r t", glyphs[0]), at("o f Wa r", glyphs[6])];
    expect(letterGapsWanted(items)).toBe(true);
    expect(closeLetterGaps(items, glyphs, spaces, VT).map((e) => e.str)).toEqual([
      "The Art",
      "of War",
    ]);
  });

  it("keeps a word gap on a line that draws no space glyph", () => {
    const { glyphs, spaces } = drawn("public|data", 0.12, { word: 0.2 });
    const items = [at("p u b l i c d a t a", glyphs[0])];
    expect(closeLetterGaps(items, glyphs, spaces, VT)[0]?.str).toBe("public data");
  });

  it("takes the signs of a word along, and leaves a space drawn before one", () => {
    const { glyphs, spaces } = drawn("Alice’s :", 0.1);
    const items = [at("A l i c e ’ s :", glyphs[0])];
    expect(closeLetterGaps(items, glyphs, spaces, VT)[0]?.str).toBe("Alice’s :");
  });

  it("sets a dash as close to its names as the letters are", () => {
    const { glyphs, spaces } = drawn("THEOREM OF GID–NI", 0.12);
    const items = [at("T H E O R E M O F G I D – N I", glyphs[0])];
    expect(closeLetterGaps(items, glyphs, spaces, VT)[0]?.str).toBe("THEOREM OF GID–NI");
    const wide = drawn("PEACE|–|WAR", 0.12);
    const apart = [at("P E A C E – W A R", wide.glyphs[0])];
    expect(closeLetterGaps(apart, wide.glyphs, new Set(), VT)[0]?.str).toBe("PEACE – WAR");
  });

  it("drops an item that is only the gap between two letters of a word", () => {
    const { glyphs, spaces } = drawn("wonder", 0.12);
    const items = [at("w o n", glyphs[0]), at(" ", undefined), at("d e r", glyphs[3])];
    expect(closeLetterGaps(items, glyphs, spaces, VT).map((e) => e.str)).toEqual(["won", "der"]);
  });

  it("leaves lists of single letters: in text not set apart, or in columns", () => {
    const text = drawn("voiced|velar", 0, { word: 0.25 });
    const list = drawn("f|z|x|k|g|q", 0, { y: 130, word: 0.25 });
    const glyphs = [...text.glyphs, ...list.glyphs];
    const items = [at("voiced velar", glyphs[0]), at("f z x k g q", list.glyphs[0])];
    expect(closeLetterGaps(items, glyphs, new Set(), VT)).toBe(items);
    const columns = drawn("SMTWTFS", 1);
    const days = [at("S M T W T F S", columns.glyphs[0])];
    expect(closeLetterGaps(days, columns.glyphs, columns.spaces, VT)).toBe(days);
  });

  it("keeps the signs of a changed item as the PDF gives them", () => {
    const { glyphs, spaces } = drawn("wonder：", 0.12);
    const items = [at("w o n d e r ：", glyphs[0])];
    expect(closeLetterGaps(items, glyphs, spaces, VT)[0]?.str).toBe("wonder ：");
  });

  it("leaves a line of program code, and letters of the maths alphabets", () => {
    const { glyphs, spaces } = drawn("include", 0.12);
    const sign: EqGlyph = { ...(glyphs[0] as EqGlyph), text: "#", x0: 0, x1: 5, font: "Sign" };
    const items = [at("i n c l u d e", glyphs[0])];
    expect(closeLetterGaps(items, glyphs, spaces, VT)[0]?.str).toBe("include");
    expect(closeLetterGaps(items, [sign, ...glyphs], new Set(), VT)).toBe(items);
    const greek = [...glyphs].map((g, k) => ({ ...g, text: String.fromCodePoint(0x1d6fc + k) }));
    const maths = [at(greek.map((g) => g.text).join(" "), greek[0])];
    expect(closeLetterGaps(maths, greek, new Set(), VT)).toBe(maths);
  });

  it("leaves a statement of program code that has no other sign, and a dotted name", () => {
    const words = drawn("int limit;", 0.12);
    const items = [at("i n t l i m i t ;", words.glyphs[0])];
    expect(closeLetterGaps(items, words.glyphs, words.spaces, VT)).toBe(items);
    const name = drawn("page.lines", 0.12);
    const dotted = [at("p a g e . l i n e s", name.glyphs[0])];
    expect(closeLetterGaps(dotted, name.glyphs, name.spaces, VT)).toBe(dotted);
    // Inside a title the sign says nothing.
    const title = drawn("Peace; War", 0.12);
    const named = [at("P e a c e ; W a r", title.glyphs[0])];
    expect(closeLetterGaps(named, title.glyphs, title.spaces, VT)[0]?.str).toBe("Peace; War");
  });

  it("leaves variables: in maths italic, on a line with a maths sign, in an index", () => {
    const word = drawn("wonder", 0.12, { y: 60 });
    const pair = drawn("MT", 0.12);
    const mt = [at("M T", pair.glyphs[0])];
    const alone = [...word.glyphs, ...pair.glyphs];
    // The page's letters are set apart, so two letters of a word would be joined.
    expect(closeLetterGaps(mt, alone, new Set(), VT)[0]?.str).toBe("MT");
    const italic = alone.map((g) => ({ ...g, font: "CMMI10" }));
    expect(closeLetterGaps(mt, italic, new Set(), VT)).toBe(mt);
    const root: EqGlyph = { ...(pair.glyphs[0] as EqGlyph), text: "√", x0: 38, x1: 49 };
    expect(closeLetterGaps(mt, [...word.glyphs, root, ...pair.glyphs], new Set(), VT)).toBe(mt);
    const n: EqGlyph = { ...root, text: "n", size: 30, baseline: 94 };
    expect(closeLetterGaps(mt, [...word.glyphs, n, ...pair.glyphs], new Set(), VT)).toBe(mt);
    // A formula that draws its large letters first.
    expect(closeLetterGaps(mt, [n, ...alone], new Set(), VT)).toBe(mt);
  });

  it("joins a capital to the small capitals of its word", () => {
    const rest = drawn("INDINGS", 0.12, { size: 16 });
    const first: EqGlyph = { text: "F", x0: 38, x1: 48, baseline: 100, size: 20, font: "Title" };
    const glyphs = [first, ...rest.glyphs];
    const items = [at("F I N D I N G S", first)];
    expect(closeLetterGaps(items, glyphs, new Set(), VT)[0]?.str).toBe("FINDINGS");
  });

  it("leaves letters that are words of their own, or too few to tell", () => {
    // A row of variables: the gaps are wide, but a space glyph is drawn in each.
    const row = drawn("a b c d e f", 0);
    const items = [at("a b c d e f", row.glyphs[0])];
    expect(closeLetterGaps(items, row.glyphs, row.spaces, VT)).toBe(items);
    // Tightly set type: a wide gap is a word's.
    const tight = drawn("on|top|of|it", 0);
    expect(trackedGaps(tight.glyphs, tight.spaces)).not.toContain(true);
    const two = drawn("ab", 0.2);
    expect(trackedGaps(two.glyphs, two.spaces)).not.toContain(true);
  });
});
