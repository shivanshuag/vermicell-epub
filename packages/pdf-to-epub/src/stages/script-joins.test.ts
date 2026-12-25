import { describe, expect, it } from "vitest";
import { item } from "../../test/items.ts";
import { seatDashes, splitScriptHeads } from "../extract/pdfjs.ts";

describe("W-1785 a script joined to the full-size words after it", () => {
  // "k" then "inc" lowered at 7, then ") consisting of" back at 10 on the line
  const script = { font: "f1", text: "inc", x: 20, y: 92, size: 7 };
  const words = { font: "f1", text: ") consisting of", x: 31, y: 90, size: 10 };
  const joined = item("inc) consisting of", 20, 92, { size: 7, width: 80 });
  it("keeps the script and sets the rest back on the line", () => {
    expect(splitScriptHeads([joined], [[script, words]])).toMatchObject([
      { text: "inc", x: 20, width: 11, size: 7, baseline: 92 },
      { text: ") consisting of", x: 31, width: 69, size: 10, baseline: 90 },
    ]);
  });
  it("splits a script word before a bracket as well as before words", () => {
    const max = item("max)", 20, 92, { size: 7, width: 14 });
    const close = { ...words, text: ")" };
    expect(
      splitScriptHeads([max], [[{ ...script, text: "max" }, close]]).map((r) => r.text),
    ).toEqual(["max", ")"]);
  });
  it("splits a script drawn with its trailing space", () => {
    const spaced = item("inc (restored", 20, 92, { size: 7, width: 80 });
    const pair: [typeof script, typeof words] = [
      { ...script, text: "inc " },
      { ...words, text: "(restored " },
    ];
    expect(splitScriptHeads([spaced], [pair]).map((r) => r.text.trim())).toEqual([
      "inc",
      "(restored",
    ]);
  });
  it("gives a sign drawn larger than its words, and them, the words' size (W-2181)", () => {
    const sign = { font: "f1", text: "®", x: 20, y: 93, size: 13 };
    const after = { font: "f1", text: "(name) approved", x: 27, y: 90, size: 7 };
    const both = item("® (name) approved", 20, 93, { size: 13, width: 60 });
    expect(splitScriptHeads([both], [[sign, after]])).toMatchObject([
      { text: "® (name) approved", x: 20, width: 60, size: 7, baseline: 90 },
    ]);
    // A large initial is no such sign.
    const initial = item("Bname) approved", 20, 93, { size: 13, width: 60 });
    expect(splitScriptHeads([initial], [[{ ...sign, text: "B" }, after]])).toEqual([initial]);
  });
  it("splits where the second draw's word spaces are moves, not glyphs", () => {
    const spaced = item("0 when the pressure is zero", 20, 92, { size: 7, width: 120 });
    const pair: [typeof script, typeof words] = [
      { ...script, text: "0" },
      { ...words, x: 26, text: "whenthepressureiszero" },
    ];
    expect(splitScriptHeads([spaced], [pair])).toMatchObject([
      { text: "0", size: 7 },
      { text: " when the pressure is zero", x: 26, size: 10, baseline: 90 },
    ]);
  });
  it("leaves a larger first draw, other fonts, a shared baseline and other text alone", () => {
    for (const [a, b] of [
      [{ ...script, size: 12 }, words],
      [script, { ...words, font: "f2" }],
      [script, { ...words, y: 92 }],
      [script, { ...words, text: "and more" }],
      [{ ...script, text: "inc words" }, words],
    ] as const)
      expect(splitScriptHeads([joined], [[a, b]])).toEqual([joined]);
  });
});

describe("W-1786 a dash belongs to what follows it", () => {
  it("keeps a squashed range dash on the line and a minus in its exponent", () => {
    const range = seatDashes([
      item("20", 10, 100, { width: 9 }),
      item("-", 19, 98.8, { size: 6, width: 7 }),
      item("26", 26, 100, { width: 9 }),
    ]);
    expect(range[1]).toMatchObject({ size: 10, baseline: 100 });
    const minus = seatDashes([
      item("s", 10, 100, { width: 4 }),
      item("-", 14, 95, { size: 5.4, width: 3 }),
      item("1", 17, 95.6, { size: 5.4, width: 3 }),
    ]);
    expect(minus[1]).toMatchObject({ size: 5.4, baseline: 95.6 });
  });
  it("leaves a body minus before an index and a dash far from what follows", () => {
    const index = [item("-", 10, 100, { width: 6 }), item("i", 16, 101.5, { size: 7, width: 2 })];
    expect(seatDashes(index)).toEqual(index);
    const far = [item("-", 10, 98, { size: 6, width: 6 }), item("26", 26, 100, { width: 9 })];
    expect(seatDashes(far)).toEqual(far);
  });
});
