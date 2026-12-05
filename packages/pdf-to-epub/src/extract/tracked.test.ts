import { describe, expect, it } from "vitest";
import { closeTracking, drawnOp, drawnText, letterSpaced } from "./tracked.ts";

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
