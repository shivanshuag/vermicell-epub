import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { renderInlines } from "../epub/xhtml.ts";
import type { Line, RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import {
  INLINE_PICTURES_PER_PAGE,
  markInlinePictures,
  PICTURE_MARK,
  pictureAlt,
  pictureMarksAsText,
} from "./s3-inline-pictures.ts";
import { buildLines } from "./s3-lines.ts";
import { mathChars } from "./s16-floats.ts";

const lines = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0);

describe("W-1782 inline formula pictures", () => {
  it("draws the formula holding an unread glyph, and keeps the prose beside it as text", () => {
    const got = lines([
      item("so that ", 50, 100),
      item("x", 90, 100, { width: 5 }),
      item("￼", 95, 100, { width: 6, font: "m" }),
      item("y", 101, 100, { width: 5 }),
      item(" holds", 106, 100),
    ]);
    const pictures = markInlinePictures(got, 0, 0);
    expect(pictures).toHaveLength(1);
    const p = pictures[0] as (typeof pictures)[number];
    expect(p.alt).toBe("x y");
    expect(pictureAlt("￼")).toBe("symbol");
    expect(pictureAlt("40\uFFFC")).toBe("40");
    expect(pictureAlt("↦ /(")).toBe("↦ /(");
    expect(pictureAlt("→")).toBe("→");
    expect(pictureAlt("||||")).toBe("symbol");
    expect(pictureAlt("(\uFFF1)")).toBe("symbol");
    expect(p.box.x).toBeLessThan(90);
    expect(p.box.x + p.box.width).toBeGreaterThan(106);
    const text = got[0]?.text ?? "";
    expect(text.startsWith("so that ")).toBe(true);
    expect(text.endsWith(" holds")).toBe(true);
    expect([...text.matchAll(PICTURE_MARK)].map((m) => m[1])).toEqual([p.id]);
    expect(pictureMarksAsText(text)).toBe("so that x y holds");
  });

  it("leaves a note's number after a word as text (W-2026)", () => {
    const got = (before: string, raised: string) => {
      const l = lines([
        item(before, 50, 100, { width: 60 }),
        item(raised, 110, 96, { width: 4, height: 6, fontSize: 6 } as Partial<RawItem>),
        item("\uFFFC", 114, 100, { width: 12, font: "m" }),
        item(" goes on", 126, 100, { width: 40 }),
      ])[0] as Line;
      // Whatever the line builder made of the sizes, the number is a raised run of its own.
      l.runs = l.runs.map((r) => (r.text === raised ? { ...r, script: "sup" as const } : r));
      markInlinePictures([l], 0, 0);
      return l.text.replace(PICTURE_MARK, "[$2]");
    };
    expect(got("a fine goal", "3")).toBe("a fine goal3[symbol] goes on");
    expect(got("a fine goal.", "12")).toBe("a fine goal.12[symbol] goes on");
    // A power, and a raised sign, are the formula's (should not fire).
    expect(got("so 10", "3")).not.toContain("3[symbol]");
    expect(got("a fine goal", "+")).not.toContain("+[symbol]");
  });

  it("a mark cut in two leaves its words and no sign or id (W-2028)", () => {
    const whole = "\uFFF9m90-1\uFFFA3 x\uFFFB";
    for (let k = 0; k <= whole.length; k++) {
      const text = [`goal ${whole.slice(0, k)}`, `${whole.slice(k)} then`]
        .map((t) => renderInlines([{ kind: "text", text: t }], { images: {} } as never))
        .join("");
      expect(text.replace(/^goal /, "").replace(/ then$/, "")).toMatch(/^(3 x)?$/);
      if (k <= 6 || k === whole.length) expect(text).toContain("3 x");
    }
  });

  it("leaves a page with no unread glyph alone", () => {
    const got = lines([item("plain text", 50, 100)]);
    expect(markInlinePictures(got, 0, 0)).toEqual([]);
    expect(got[0]?.text).toBe("plain text");
  });

  it("gives U+FFFD past the page's limit, never dropping the glyph", () => {
    const items: RawItem[] = [];
    for (let i = 0; i <= INLINE_PICTURES_PER_PAGE; i++)
      items.push(item(`a${i}`, 50, 100 + 14 * i), item("￼", 70, 100 + 14 * i, { width: 6 }));
    const got = lines(items);
    expect(markInlinePictures(got, 0, 0)).toHaveLength(INLINE_PICTURES_PER_PAGE);
    expect(got.at(-1)?.text).toContain("�");
  });

  it("keeps the font's own Latin-1 text for an unread glyph in a run of words", () => {
    // "¼" its outline denies, marked U+FFF0 (W-1793), inside a run holding a space
    const got = lines([item("rate \uFFF0 half", 50, 100, { width: 60 })]);
    expect(markInlinePictures(got, 0, 0)).toEqual([]);
    expect(got[0]?.text).toBe("rate ¼ half");
  });

  it("draws a formula set with spaces but no word whole (W-1861)", () => {
    const got = lines([
      item("adults (", 50, 100, { width: 40 }),
      item("\uFFFC ± \uFFFC\uFFFC = 63.4", 90, 100, { width: 60, font: "m" }),
      item(" y; 26 women)", 150, 100, { width: 60 }),
    ]);
    const pictures = markInlinePictures(got, 0, 0);
    expect(pictures).toHaveLength(1);
    expect(pictures[0]?.alt).toBe("± = 63.4");
    expect(pictureMarksAsText(got[0]?.text ?? "")).toBe("adults (± = 63.4 y; 26 women)");
  });

  it("takes letters of the maths alphabets for quantities, not for a word (W-2290)", () => {
    const got = lines([
      item("a tolerance of ", 50, 100, { width: 70 }),
      item("Δ𝐶/𝐶 = 5￼", 122, 100, { width: 40, font: "m" }),
      item(" or less", 164, 100, { width: 40 }),
    ]);
    expect(markInlinePictures(got, 0, 0)).toMatchObject([{ alt: "Δ𝐶/𝐶 = 5" }]);
    expect(got[0]?.text).not.toContain("\uFFFD");
  });

  it("draws a long stretch with no word, and keeps a long one with words as text (W-1861)", () => {
    const long = "(\uFFFC=0.01234,\uFFFC=0.00012\u00d710\u22122)";
    const got = lines([
      item("effects ", 50, 100, { width: 40 }),
      item(long, 90, 100, { width: 120, font: "m" }),
      item(" and", 210, 100, { width: 20 }),
      item("words\uFFFCthatrunonandonwithoutaspace", 50, 120, { width: 200 }),
    ]);
    const pictures = markInlinePictures(got, 0, 0);
    expect(long.length).toBeGreaterThan(24);
    expect(pictures).toHaveLength(1);
    expect(got[1]?.text).toContain("\uFFFD");
  });

  it("draws an unread sign of its own run alone when its stretch is too long to draw", () => {
    // a prime between a number and a long run of letters, each its own run
    const got = lines([
      item("primers 5", 50, 100, { width: 45 }),
      item("￼", 95, 100, { width: 3, font: "m" }),
      item("-cgcggatccaatgagtgacagggacgtgtg-3", 98, 100, { width: 150 }),
      item("￼", 248, 100, { width: 3, font: "m" }),
      item(" and", 251, 100, { width: 20 }),
    ]);
    const pictures = markInlinePictures(got, 0, 0);
    expect(pictures).toHaveLength(2);
    expect(pictures.every((p) => p.box.width < 10)).toBe(true);
    const text = got[0]?.text ?? "";
    expect(text).not.toContain("�");
    expect(text).toContain("-cgcggatccaatgagtgacagggacgtgtg-3");
  });

  it("draws an unread letter alone after a name in another run", () => {
    const got = lines([
      item("Receptor: ", 50, 100, { width: 50 }),
      item("IL-9R", 100, 100, { width: 23 }),
      item("\uFFFC", 123, 100, { width: 5, font: "m" }),
      item(" and", 128, 100, { width: 20 }),
    ]);
    const pictures = markInlinePictures(got, 0, 0);
    expect(pictures).toHaveLength(1);
    expect(pictures[0]?.box.x ?? 0).toBeGreaterThan(120);
    expect(pictureMarksAsText(got[0]?.text ?? "")).toBe("Receptor: IL-9Rsymbol and");
  });

  it("draws a Greek letter alone and keeps a word joined to it by a hyphen as text (W-1863)", () => {
    const got = lines([
      item("hydrogen bonds, ", 50, 100, { width: 80 }),
      item("\uFFFC", 130, 100, { width: 6, font: "m" }),
      item("-anion,", 136, 100, { width: 35 }),
      item(" and", 171, 100, { width: 20 }),
    ]);
    const pictures = markInlinePictures(got, 0, 0);
    expect(pictures).toHaveLength(1);
    expect(pictures[0]?.alt).toBe("symbol");
    expect(pictures[0]?.box.x ?? 0).toBeGreaterThan(125);
    expect(pictureMarksAsText(got[0]?.text ?? "")).toBe("hydrogen bonds, symbol-anion, and");
  });

  it("writes the picture on the line, and its alt text when it was not drawn", () => {
    const text = "so ￹m1-1￺x�y￻ holds";
    const img = {
      href: "images/m1-1.png",
      mediaType: "image/png" as const,
      bytes: new Uint8Array(),
    };
    const ctx = {
      images: { "m1-1": { ...img, inline: { widthEm: 1.5, depthEm: 0.25 } } },
    } as never;
    expect(renderInlines([{ kind: "text", text }], ctx)).toBe(
      'so <img class="math-inline" src="images/m1-1.png" alt="x�y" style="width:1.5em;vertical-align:-0.25em"/> holds',
    );
    expect(renderInlines([{ kind: "text", text }], { images: {} } as never)).toBe("so x�y holds");
  });
});

describe("W-1861 an inline picture in prose is one sign to the display test", () => {
  it("counts a picture as one sign beside prose words, and by its alt in a row of maths", () => {
    const masked = () => item("\uFFFC\u00b1\uFFFC=63.4", 75, 100, { width: 30, font: "m" });
    const prose = lines([item("aged ", 50, 100), masked(), item(" years, women", 105, 100)]);
    const row = lines([masked()]);
    markInlinePictures(prose, 0, 0);
    markInlinePictures(row, 0, 0);
    expect(prose).toHaveLength(1);
    expect(mathChars(prose[0] as Line, {})).toBe(1);
    expect(mathChars(row[0] as Line, {})).toBeGreaterThan(1);
  });
});

describe("W-1861 a picture stops at the lines over and under it", () => {
  it("stops a tall font box at the baselines over and under it, its next line painted out", () => {
    const got = lines([
      item("the line of the paragraph over it", 50, 88),
      item("so that ", 50, 100),
      item("\uFFFC=4", 90, 100, { width: 20, font: "m" }),
      item(" holds", 110, 100),
      item("the next line of the paragraph", 50, 112),
    ]);
    expect(got).toHaveLength(3);
    const tall = got[1]?.runs.find((r) => r.text.includes("\uFFFC"));
    expect(tall).toBeDefined();
    Object.assign(tall ?? {}, { y: 80, height: 40 });
    const [p] = markInlinePictures(got, 0, 0);
    const box = p?.box ?? { x: 0, y: 0, width: 0, height: 0 };
    expect(box.y).toBeGreaterThanOrEqual(88 - 1e-6);
    expect(box.y + box.height).toBeLessThanOrEqual(112 + 1e-6);
    // the lines' text inside it is painted out, down to their descenders and up to capitals
    const over = p?.mask.find((m) => m.y < 90);
    const under = p?.mask.find((m) => m.y > 100);
    expect((over?.y ?? 0) + (over?.height ?? 0)).toBeGreaterThanOrEqual(88 + 2);
    expect(under?.y ?? 200).toBeLessThanOrEqual(112 - 7);
  });
  it("holds a tall font box with no line over it to its signs' reach", () => {
    const got = lines([
      item("so that ", 50, 100),
      item("\uFFFC=4", 90, 100, { width: 20, font: "m" }),
      item(" holds", 110, 100),
    ]);
    const tall = got[0]?.runs.find((r) => r.text.includes("\uFFFC"));
    expect(tall).toBeDefined();
    Object.assign(tall ?? {}, { y: 70, height: 40 });
    const [p] = markInlinePictures(got, 0, 0);
    const box = p?.box ?? { x: 0, y: 0, width: 0, height: 0 };
    expect(box.y).toBeGreaterThanOrEqual(100 - 12 - 1e-6);
    expect(box.y + box.height).toBeLessThanOrEqual(100 + 5 + 1e-6);
  });
  it("paints out another line's tall run over its text only", () => {
    const got = lines([
      item("so that ", 50, 100),
      item("\uFFFC=4", 90, 100, { width: 20, font: "m" }),
      item(" holds", 110, 100),
      item("the next line", 50, 112, { width: 38 }),
      item("48", 92, 112, { width: 10, font: "m" }),
    ]);
    const tall = got[1]?.runs.find((r) => r.text === "48");
    expect(tall).toBeDefined();
    Object.assign(tall ?? {}, { y: 96, height: 40 });
    const [p] = markInlinePictures(got, 0, 0);
    expect(p?.mask.length).toBeGreaterThan(0);
    for (const m of p?.mask ?? []) expect(m.height).toBeLessThan(15);
  });
});

describe("W-2136 an accent is no sign of its own to the display test", () => {
  const fonts = { m: { id: "m", name: "ABCDEF+CMMI10" } };
  const row = (words: string, v: string) =>
    lines([
      ...(words ? [item(words, 50, 100, { width: 50 })] : []),
      item(v, 100, 100, { width: 6, font: "m" }),
    ])[0] as Line;

  it("counts the letter under a vector arrow once beside prose words, and the arrow not at all", () => {
    const arrow = row("here we write ", "x\u20d7");
    expect(arrow.text).toBe("here we write x\u20d7");
    expect(mathChars(arrow, fonts)).toBe(mathChars(row("here we write ", "x"), fonts));
  });

  it("still counts an accent on a row of maths alone", () => {
    expect(mathChars(row("", "x\u20d7"), fonts)).toBe(2);
  });
});

describe("W-2290 a letter nobody can read among maths letters", () => {
  const math = (text: string) =>
    mathChars(lines([item(text, 50, 100, { width: 40 })])[0] as Line, {});

  it("counts as one of theirs to the display test", () => {
    expect(math("𝑄��")).toBe(3);
  });

  it("counts for nothing among plain letters", () => {
    expect(math("Q��")).toBe(0);
  });
});
