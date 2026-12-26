import { describe, expect, it } from "vitest";
import { closeTracking, drawnOp, drawnText, letterSpaced, movedApart } from "./tracked.ts";

const glyphs = (s: string) =>
  [...s].map((c) => (c === " " ? { unicode: " ", isSpace: true } : { unicode: c }));

describe("W-760 tracked-out letters", () => {
  it("reads word spaces from space glyphs and wide pen moves only", () => {
    expect(drawnText([...glyphs("CRAF"), -20, ...glyphs("TING OF")])).toBe("CRAFTING OF");
    expect(drawnText([...glyphs("A"), -250, ...glyphs("B")])).toBe("A B");
  });

  it("measures gaps as character spacing plus pen moves (changed in WP-AL)", () => {
    // Wide character spacing, letters pulled back by kerns: only the word gaps are wide.
    const kerned = (words: string[]) =>
      words.flatMap((w) => [
        ...[...w].flatMap((c, j) => (j + 1 < w.length ? [{ unicode: c }, 380] : [{ unicode: c }])),
      ]);
    const op = drawnOp(kerned(["the", "most", "common"]), 0.4254);
    expect(op).toEqual({ text: "the most common", tracked: false });
    // Display capitals tracked out, words split by a space glyph: tracked, no inner spaces.
    expect(drawnOp(glyphs("THE CRAFTING"), 0.2)).toEqual({ text: "THE CRAFTING", tracked: true });
  });

  it("tells letter-by-letter text from words", () => {
    expect(letterSpaced("B u i l d i n g t h e")).toBe(true);
    expect(letterSpaced("I n t ro d u c t i o n")).toBe(true);
    expect(letterSpaced("a b and the rest of it")).toBe(false);
  });

  it("closes a letter-spaced item up to the drawn words", () => {
    const items = [{ str: "B u i l d i n g t h e S o c i a l" }];
    const out = closeTracking(items, [{ text: "Building the Social", tracked: true }]);
    expect(out[0]?.str).toBe("Building the Social");
  });

  it("takes out a kerned gap of a tracked line, keeps word spaces", () => {
    const out = closeTracking(
      [{ str: "THE CRAF TING OF THE" }],
      [{ text: "THE CRAFTING OF THE", tracked: true }],
    );
    expect(out[0]?.str).toBe("THE CRAFTING OF THE");
    const de = closeTracking([{ str: "D E" }], [{ text: "DE EPÍLOGO:", tracked: true }]);
    expect(de[0]?.str).toBe("DE");
  });

  it("never merges words of an untracked line or words drawn apart", () => {
    const items = [{ str: "THE CRAF TING" }];
    expect(closeTracking(items, [{ text: "THECRAFTING", tracked: false }])).toBe(items);
    const apart = [{ str: "A B C" }];
    expect(
      closeTracking(apart, [
        { text: "A", tracked: true },
        { text: "B", tracked: true },
        { text: "C", tracked: true },
      ]),
    ).toBe(apart);
  });

  it("keeps a space when the same letters are drawn twice with different answers", () => {
    const items = [{ str: "the rapist" }];
    const out = closeTracking(items, [
      { text: "therapist", tracked: true },
      { text: "the rapist", tracked: true },
    ]);
    expect(out).toBe(items);
  });
});

describe("W-1550 words drawn in pairs", () => {
  const pair = (s: string, em: number) => drawnOp(glyphs(s), em);
  const nearby = [pair("ab", 0), pair("cd", 0.18), pair("ef", 0)];
  it("keeps a word break drawn by the spacing of a single pair", () => {
    const ops = [...nearby, pair("gr", -0.02), pair("ee", 0), pair("nt", 0.13), pair("ea", 0)];
    expect(closeTracking([{ str: "green tea" }], ops)[0]?.str).toBe("green tea");
  });
  it("keeps both gaps around an isolated digit or dash", () => {
    for (const mark of ["2", "–"]) {
      const ops = [...nearby, pair("pa", 0), pair(`y${mark}n`, 0.17), pair("ow", 0)];
      expect(closeTracking([{ str: `pay ${mark} now` }], ops)[0]?.str).toBe(`pay ${mark} now`);
    }
  });
  it("closes an isolated tracked word or number on an ordinary page", () => {
    const ops = [
      pair("it", 0),
      pair("is", 0.2),
      pair("known", 0),
      pair("C=", 0),
      pair("95", 0.2),
      pair("then", 0),
    ];
    expect(
      closeTracking([{ str: "it i s known" }, { str: "C= 9 5 then" }], ops).map((e) => e.str),
    ).toEqual(["it is known", "C= 95 then"]);
    const rare = [pair("it", 0), pair("is", 0.2), pair("so", 0)];
    expect(closeTracking([{ str: "it i s so" }], rare)[0]?.str).toBe("it is so");
  });
  it("does not take tight pairs in a different font for evidence", () => {
    const ops = [...nearby, pair("it", 0), { ...pair("is", 0.2), font: "b" }, pair("so", 0)];
    expect(closeTracking([{ str: "it i s so" }], ops)[0]?.str).toBe("it is so");
  });
  it("still closes even tracking, a small kern and letter-by-letter text", () => {
    for (const [s, a, b] of [
      ["AB CD", 0.2, 0.2],
      ["AB CD", 0, 0.06],
      ["A B C D", 0, 0.2],
    ] as const) {
      expect(closeTracking([{ str: s }], [pair("A", a), pair("BC", b), pair("D", a)])[0]?.str).toBe(
        s === "A B C D" ? "A BC D" : "ABCD",
      );
    }
  });
});

describe("W-2332 letters set apart by pen moves alone", () => {
  /** Letters with a move after each: `base`, or what `odd` says for the pair. */
  const moved = (word: string, base: number, odd: Record<string, number> = {}) =>
    [...word].flatMap((c, i, all) => {
      const next = all[i + 1];
      if (c === " " || next === undefined) return [{ unicode: c, isSpace: c === " " }];
      return [{ unicode: c }, next === " " ? 0 : (odd[c + next] ?? base)];
    });

  it("keeps a word whole over a kerned pair's wider move", () => {
    const op = moved("IDENTITY AND THEORY", -90, { TY: -190 });
    expect(movedApart(op)).toBe(true);
    expect(drawnOp(op)).toEqual({ text: "IDENTITY AND THEORY", tracked: true });
  });

  it("still parts words by a clearly wider move", () => {
    const op = moved("LOCATIONOFWORK", -90, { NO: -450, FW: -450 });
    expect(drawnOp(op).text).toBe("LOCATION OF WORK");
  });

  it("leaves words set with word moves alone", () => {
    const op = moved("thework", 0, { ew: -250 });
    expect(movedApart(op)).toBe(false);
    expect(drawnOp(op)).toEqual({ text: "the work", tracked: false });
  });

  it("takes no thin space after a comma in maths for tracking", () => {
    const op = moved("(V,E,F)", 0, { "V,": -222, ",E": -167, "E,": -58, ",F": -167, "F)": -139 });
    expect(movedApart(op)).toBe(false);
    expect(drawnOp(op).tracked).toBe(false);
    // Products between the commas: still mostly not letters beside letters.
    expect(drawnOp(moved("{VE,EF,VF,VEF}", -100)).tracked).toBe(false);
    expect(drawnOp(moved("TWO:", -90, { TW: -190 })).text).toBe("TWO:");
  });

  it("keeps a character that folds to another as the page has it", () => {
    const op = drawnOp(moved("血管再通，好ℓ", -90));
    expect(op.tracked).toBe(true);
    expect(closeTracking([{ str: "血管再通， 好ℓ" }], [op])[0]?.str).toBe("血管再通，好ℓ");
  });

  it("leaves letters each as far apart as words", () => {
    expect(movedApart(moved("A B", -300))).toBe(false);
    expect(drawnOp(moved("ABCDE", -300)).text).toBe("A B C D E");
  });
});
