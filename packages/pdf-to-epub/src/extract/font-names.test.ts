import { describe, expect, it } from "vitest";
import {
  codedSigns,
  glyphNames,
  greekCapitals,
  lostSigns,
  privateSigns,
  programNames,
  reassignedMath,
} from "./font-names.ts";

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** A CFF index of short entries. */
const index = (entries: number[][]) => {
  if (!entries.length) return [0, 0];
  const offsets = [1];
  for (const e of entries) offsets.push((offsets.at(-1) as number) + e.length);
  return [0, entries.length, 1, ...offsets, ...entries.flat()];
};
const cff = (...names: string[]) => [
  ...[1, 0, 4, 1],
  ...index([ascii("ABCDEF+Maths")]),
  ...index([[0x8b, 0x0f]]),
  ...index(names.map(ascii)),
];
/** The same in an OpenType font of two tables. */
const openType = (table: number[]) => {
  const entry = (tag: string, at: number, length: number) => [
    ...ascii(tag),
    ...[0, 0, 0, 0, 0, 0, 0, at, 0, 0, 0, length],
  ];
  const head = [...ascii("OTTO"), 0, 2, 0, 0, 0, 0, 0, 0];
  return [...head, ...entry("cmap", 44, 0), ...entry("CFF ", 44, table.length), ...table];
};

describe("W-2296: the names in a font program", () => {
  it("reads a CFF table's own names, bare and in an OpenType font", () => {
    const table = cff("Medium", "beta", "Delta1");
    expect(programNames(new Uint8Array(table))).toEqual(["Medium", "beta", "Delta1"]);
    expect(programNames(new Uint8Array(openType(table)))).toEqual(["Medium", "beta", "Delta1"]);
  });

  it("reads a font that starts later in its buffer", () => {
    const bytes = new Uint8Array([9, 9, 9, ...openType(cff("Phi1"))]);
    expect(programNames(bytes.subarray(3))).toEqual(["Phi1"]);
  });

  it("gives nothing for other fonts and for a table cut short", () => {
    expect(programNames(new Uint8Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]))).toEqual([]);
    expect(programNames(new Uint8Array(cff("Delta1").slice(0, 22)))).toEqual([]);
    expect(programNames(new Uint8Array())).toEqual([]);
  });

  it("knows the Greek capitals, in a font's other forms too", () => {
    expect(greekCapitals(["Medium", "beta", "Delta1", "Phi.alt", "Delta"])).toEqual(["Δ", "Φ"]);
    expect(greekCapitals(["Deltoid", "delta", "Pi12", "one", "constructor"])).toEqual([]);
  });

  it("knows the signs a value hangs on, by each way fonts name them (W-2291)", () => {
    const names = ["Medium", "uni2212.texminus", "minus", "C6", "lessorequalslant", "H11003"];
    expect(lostSigns(names)).toEqual(["−", "±", "⩽", "×"]);
    expect(lostSigns(["C0", "C2", "C20", "C21"])).toEqual(["−", "×", "≤", "κ", "≥"]);
  });

  it("knows Greek letters and more signs by such names (W-2309)", () => {
    expect(lostSigns(["H9262", "H11001", "H11005", "H11011", "H11032"])).toEqual([..."μ+=∼′"]);
    expect(lostSigns(["afii9825", "C12", "C22", "H9004"])).toEqual([..."αβμΔ"]);
    // the letters and digits of the same fonts are none
    expect(lostSigns(["C49", "C120", "H9999", "afii10017", "a23"])).toEqual([]);
  });

  it("knows the signs whose text is only their number in a font of signs (W-2390)", () => {
    expect(codedSigns(["a23"], "7")).toEqual(["✗"]);
    expect(codedSigns(["lessorequalslant"], "6")).toEqual(["⩽"]);
    // another text than the sign's number: a map said so
    expect(codedSigns(["a23"], "3")).toEqual([]);
    expect(codedSigns(["check"], "✓")).toEqual([]);
    // pieces of lines have such names too
    expect(codedSigns(["a45", "six", "seven", "constructor"], "6")).toEqual([]);
  });

  it("knows the private characters of a family of formula fonts (W-2392)", () => {
    expect(privateSigns("ABCDEF+EuclidExtra", "\uF03B")).toEqual(["≃"]);
    expect(privateSigns("Euclid Extra,Bold", "\uF06C")).toEqual(["ℓ"]);
    expect(privateSigns("EuclidMathTwo", "\uF088")).toEqual(["≲"]);
    expect(privateSigns("EuclidMathOne", "\uF043")).toEqual(["C"]);
    // a character it doesn't know, a real one, another font
    expect(privateSigns("EuclidExtra", "\uF03C")).toEqual([]);
    expect(privateSigns("EuclidExtra", ";")).toEqual([]);
    expect(privateSigns("Wingdings", "\uF06C")).toEqual([]);
  });

  it("takes no hyphen or dash for a minus (W-2291)", () => {
    const dashes = ["hyphen", "uni00AD", "endash", "emdash", "uni2013", "uni2011", "tatweel"];
    expect(lostSigns([...dashes, "uniE0D5", "C45", "C0123", "constructor"])).toEqual([]);
  });
});

describe("W-2291: the name of one glyph", () => {
  const u16 = (n: number) => [n >> 8, n & 255];
  const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
  const long = (n: number) => [29, ...u32(n)];
  /** A font as pdf.js writes it, its glyphs at U+E000 on; `ids` are the numbers of their names. */
  const font = (ids: number[], names: string[], drawnBy: "ranges" | "groups" = "ranges") => {
    const front = (charset: number, outlines: number) => [
      ...[1, 0, 4, 1],
      ...index([ascii("ABCDEF+Maths")]),
      ...index([[...long(charset), 15, ...long(outlines), 17]]),
      ...index(names.map(ascii)),
    ];
    const count = ids.length;
    const at = front(0, 0).length;
    const list = [0, ...[0, ...ids].slice(0, count).flatMap(u16)];
    const outlines = index(Array.from({ length: count + 1 }, () => [14]));
    const table = [...front(at, at + list.length), ...list, ...outlines];
    const last = 0xe000 + count - 1;
    const ranges = [4, 32, 0, 4, 0, 0, 0].flatMap(u16);
    ranges.push(...[last, 0xffff, 0, 0xe000, 0xffff, 1 - 0xe000 + 0x10000, 1, 0, 0].flatMap(u16));
    const groups = [...u16(12), 0, 0, ...[28, 0, 1, 0xe000, last, 1].flatMap(u32)];
    const cmap = [0, 0, 0, 1, 0, 3, 0, 1, ...u32(12), ...(drawnBy === "ranges" ? ranges : groups)];
    const entry = (tag: string, from: number, length: number) => [
      ...ascii(tag),
      ...[0, 0, 0, 0],
      ...u32(from),
      ...u32(length),
    ];
    const head = [...ascii("OTTO"), 0, 2, 0, 0, 0, 0, 0, 0];
    const tables = [entry("cmap", 44, cmap.length), entry("CFF ", 44 + cmap.length, table.length)];
    return new Uint8Array([...head, ...tables.flat(), ...cmap, ...table]);
  };

  it("finds the name through the font's own list", () => {
    for (const by of ["ranges", "groups"] as const) {
      const maths = font([392, 391, 166, 393], ["C20", "C0", "C6"], by);
      expect(glyphNames(maths, "\uE000")).toEqual(["C0"]);
      expect(glyphNames(maths, "\uE001")).toEqual(["C20"]);
      expect(glyphNames(maths, "\uE002")).toEqual(["minus"]);
    }
  });

  it("gives the last glyph, which has no place in the list, the names left over", () => {
    expect(glyphNames(font([392, 393], ["Medium", "C0", "C6"]), "\uE001")).toEqual([
      "Medium",
      "C6",
    ]);
  });

  it("names nothing for a letter, a character not drawn, or no such font", () => {
    const maths = font([34, 391, 392], ["C20", "C0"]);
    expect(glyphNames(maths, "\uE000")).toEqual([]);
    expect(glyphNames(maths, "a")).toEqual([]);
    expect(glyphNames(maths.subarray(0, 90), "\uE001")).toEqual([]);
    expect(glyphNames(new Uint8Array(cff("C0")), "\uE000")).toEqual([]);
    expect(glyphNames(new Uint8Array(), "\uE000")).toEqual([]);
  });
});

describe("W-2615 re-encoded simple TeX maths fonts", () => {
  it("reads per-subset names even for the same code and the same wrong Unicode", () => {
    expect(reassignedMath("ABCDEF+CMMI10", 37, "alpha", "↵")).toBe("α");
    expect(reassignedMath("UVWXYZ+CMMI7", 37, "gamma", "\0")).toBe("γ");
    expect(reassignedMath("CMMI7", 40, "pi", "⇡")).toBe("π");
    expect(reassignedMath("CMSY7", 40, "approxequal", "⇡")).toBe("≈");
    expect(reassignedMath("CMSY10", 44, "element", "2")).toBe("∈");
    expect(reassignedMath("CMMI10", 44, "epsilon", '"')).toBe("ε");
    expect(reassignedMath("CMMI10", 41, "lambda", "\0")).toBe("λ");
    expect(reassignedMath("CMSY10", 33, "asteriskmath", "⇤")).toBe("∗");
  });
  it("leaves display delimiters to layout and recovers markers and Greek capitals", () => {
    expect(reassignedMath("MSAM10", 48, "square", "⇤")).toBe("□");
    expect(reassignedMath("CMEX10", 48, "bracketrightbig", "⇤")).toBeUndefined();
    expect(reassignedMath("CMEX10", 48, "braceleftBigg", "⇢")).toBeUndefined();
    expect(reassignedMath("CMEX10", 48, "bracelefttp", "⇢")).toBeUndefined();
    expect(reassignedMath("CMR10", 48, "Pi", "⇧")).toBe("Π");
  });
  it("preserves other families, true operators, valid mappings and composite marks", () => {
    expect(reassignedMath("CMR10", 33, "alpha", "↵")).toBeUndefined();
    expect(reassignedMath("CMMI10", 33, "a", "↵")).toBeUndefined();
    expect(reassignedMath("CMMI10", 33, "phi", "ϕ")).toBeUndefined();
    expect(reassignedMath("CMMI10", 33, "alpha", "alpha")).toBeUndefined();
    expect(reassignedMath("CMSY10", 33, "negationslash", "6")).toBeUndefined();
    expect(reassignedMath("CMSY10", 33, "element", "∉")).toBeUndefined();
    expect(reassignedMath("CMSY10", 50, "element", "2")).toBeUndefined();
  });
});
