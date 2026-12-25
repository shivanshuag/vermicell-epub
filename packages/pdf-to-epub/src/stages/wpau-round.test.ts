// WP-AU: typeset books, round 6 (W-920 …): paragraphs cut at a page break (an outline target at
// the page top, optical margin alignment), a numbered head and its subtitle after a colon, and
// items pdf.js sets a space too far left after an invisible format mark.

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";

const { OPS } = pdfjs;

import { candidate, line, para, stats } from "../../test/stream.ts";
import { formMarkLag } from "../extract/pdfjs.ts";
import type { Block, HeadingBlock, Line, ParagraphBlock } from "../types.ts";
import { joinPages } from "./s12-joins.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";
import { mathWords } from "./s16-floats.ts";

const FULL = "a line of words that runs all the way across the measure of text";

/** A page whose one paragraph fills the text block and ends with `last`, full width. */
function endingPage(page: number, last: string): ParagraphBlock {
  const lines: Line[] = [line(FULL, 65, 60, { page, width: 285 })];
  for (let y = 72; y < 540; y += 12) lines.push(line(FULL, 50, y, { page, width: 300 }));
  lines.push(line(last, 50, 540, { page, width: 300 }));
  return para(lines, { indented: true });
}

/** A paragraph at the top of a page, its first line starting at `x`. */
function startingPage(page: number, first: string, x = 50): ParagraphBlock {
  return para(
    [line(first, x, 60, { page, width: 350 - x }), line(FULL, 50, 72, { page, width: 300 })],
    { indented: false },
  );
}

const join = (pages: Block[][], targets: Array<{ pageIndex: number; y?: number }> = []) =>
  joinPages({
    pages: pages.map((blocks, index) => ({ index, label: String(index + 1), blocks })),
    stats: stats(),
    targets,
  });

describe("W-920 a sentence that runs on past an outline target at the page top (WP-AU)", () => {
  const target = [{ pageIndex: 1, y: 0 }];

  it("joins when P stops mid-sentence and N opens in lower case (should fire)", () => {
    const r = join(
      [
        [endingPage(0, "and so we walked on towards the")],
        [startingPage(1, "river, which was cold.")],
      ],
      target,
    );
    expect(r.blocks).toHaveLength(1);
  });

  it("keeps a capital or a finished sentence apart at the target (should not fire)", () => {
    // Changed in WP-AW: in a book that does not indent (W-960 joins a capital set flush in one
    // that does).
    const flat = { left: 50, right: 350, width: 300 };
    const capital = joinPages({
      pages: [
        { index: 0, label: "1", blocks: [endingPage(0, "and so we walked on towards the")] },
        { index: 1, label: "2", blocks: [startingPage(1, "River, which was cold.")] },
      ],
      stats: stats({ odd: flat, even: flat }),
      targets: target,
    });
    expect(capital.blocks).toHaveLength(2);
    const ended = join(
      [[endingPage(0, "and so we walked on to the river.")], [startingPage(1, "and then home.")]],
      target,
    );
    expect(ended.blocks).toHaveLength(2);
  });
});

describe("W-921 a page's first line beside a hung-out margin still continues (WP-AU)", () => {
  it("joins when N starts up to twice SAME_LEFT_TOL right of the margin (should fire)", () => {
    const r = join([
      [endingPage(0, "and so we walked on towards the")],
      [startingPage(1, "river, which was cold.", 52.5)],
    ]);
    expect(r.blocks).toHaveLength(1);
  });

  it("keeps a line set further in apart (should not fire)", () => {
    const r = join([
      [endingPage(0, "and so we walked on towards the")],
      [startingPage(1, "river, which was cold.", 54)],
    ]);
    expect(r.blocks).toHaveLength(2);
  });

  it("keeps a capitalised line set a little in apart, a caption or a box title (should not fire)", () => {
    const r = join([
      [endingPage(0, "and so we walked on towards the")],
      [startingPage(1, "FIGURE 6 Rivers we walked to.", 52.5)],
    ]);
    expect(r.blocks).toHaveLength(2);
  });
});

describe("W-923 a numbered head and its subtitle after a colon are one heading (WP-AU)", () => {
  const section = (text: string, pageIndex: number) =>
    candidate([line(text, 50, 100, { page: pageIndex, size: 12, bold: true })], {
      align: undefined,
    });
  /** A paragraph "<num> <head>: <rest>", the head bold, the rest bold too or roman. */
  const numbered = (num: string, head: string, rest: string, boldRest: boolean, y: number) => {
    const b = para([line(`${num} ${head}: ${rest}`, 50, y, { page: 1, width: 300 })]);
    b.content = [
      { kind: "text", text: `${num} ` },
      { kind: "text", text: `${head}:`, style: { bold: true } },
      { kind: "text", text: ` ${rest}`, ...(boldRest ? { style: { bold: true } } : {}) },
    ];
    return b;
  };
  const run = (blocks: Block[]) =>
    settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() });
  const heads = (blocks: Block[]) =>
    blocks
      .filter((b): b is HeadingBlock => b.kind === "heading")
      .map((h) => inlinesText(h.content));

  it("keeps a bold subtitle after the colon in its heading (should fire)", () => {
    const out = run([
      section("1. Introduction", 0),
      section("2. Findings", 1),
      numbered("2.1", "The state of monitoring", "where we stand", true, 200),
      numbered("2.2", "A strategy", "lessons from two countries", true, 300),
    ]);
    expect(heads(out.blocks)).toEqual([
      "1. Introduction",
      "2. Findings",
      "2.1 The state of monitoring: where we stand",
      "2.2 A strategy: lessons from two countries",
    ]);
    expect(out.blocks).toHaveLength(4);
  });

  it("still cuts a run-in head off its roman text (should not fire)", () => {
    const long =
      "the rats were kept in cages and fed the usual diet for two weeks before it began.";
    const out = run([
      section("1. Introduction", 0),
      section("2. Methods", 1),
      numbered("2.1", "Study protocol", long, false, 200),
      numbered("2.2", "Rat injury", long, false, 300),
    ]);
    expect(heads(out.blocks).slice(2)).toEqual(["2.1 Study protocol:", "2.2 Rat injury:"]);
    expect(out.blocks).toHaveLength(6);
  });
});

describe("W-924 items after a format-mark glyph are put back in place (WP-AU)", () => {
  // pdf.js skips a glyph mapped to U+200B without moving its pen: the item after it starts
  // where the word before ends. The operator list keeps the glyph and its width.
  const g = (unicode: string, width: number) => ({ unicode, width, isSpace: false });
  const word = (w: string) => [...w].map((c) => g(c, 500));
  const ops = (mark: string) => ({
    fnArray: [
      OPS.beginText,
      OPS.setFont,
      OPS.setTextMatrix,
      OPS.showText,
      OPS.showText,
      OPS.showText,
    ],
    argsArray: [
      null,
      ["f1", 20],
      [[1, 0, 0, 1, 50, 500]],
      [word("Serious")],
      [[g(mark, 278)]],
      [word("Illness")],
    ],
  });
  // As pdf.js gives them: "Serious" 7 × 10 pt from 50; "Illness" at 120 once the mark is lost.
  const items = (illnessX: number) =>
    [
      { str: "Serious", transform: [20, 0, 0, 20, 50, 500], width: 70 },
      { str: "Illness", transform: [20, 0, 0, 20, illnessX, 500], width: 70 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
  const xOf = (list: Parameters<typeof formMarkLag>[2], i: number) =>
    ((list[i] as { transform: number[] }).transform[4] as number).toFixed(2);

  it("moves the item after a zero width space glyph by the glyph's advance (should fire)", () => {
    const out = formMarkLag(pdfjs, ops("\u200b"), items(120));
    expect(xOf(out, 0)).toBe("50.00");
    expect(xOf(out, 1)).toBe("125.56");
  });

  it("moves the space pdf.js added at a moved item's end along with it", () => {
    const list = [
      ...items(120).slice(0, 1),
      { str: "Illness", transform: [20, 0, 0, 20, 120, 500], width: 70 },
      { str: " ", transform: [20, 0, 0, 20, 190, 500], width: 2 },
      { str: "With", transform: [20, 0, 0, 20, 200, 500], width: 40 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    const out = formMarkLag(pdfjs, ops("​"), list);
    expect(xOf(out, 2)).toBe("195.56");
    expect(xOf(out, 3)).toBe("200.00");
  });

  it("puts back a soft hyphen drawn with a width as a hyphen starting the item after it", () => {
    const out = formMarkLag(pdfjs, ops("­"), items(120));
    const e = out[1] as { str: string; width: number };
    expect(e.str).toBe("-Illness");
    expect(xOf(out, 1)).toBe("120.00");
    expect(e.width.toFixed(2)).toBe("75.56");
  });

  it("adds no hyphen when the soft hyphen does not join two letters or digits", () => {
    const o = ops("­");
    o.argsArray[3] = [word("Serious/")];
    const list = [
      { str: "Serious/", transform: [20, 0, 0, 20, 50, 500], width: 80 },
      { str: "Illness", transform: [20, 0, 0, 20, 130, 500], width: 70 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    const out = formMarkLag(pdfjs, o, list);
    expect((out[1] as { str: string }).str).toBe("Illness");
    expect(xOf(out, 1)).toBe("135.56");
  });

  it("leaves items alone when the glyph is a plain space pdf.js advanced over (should not fire)", () => {
    const list = items(125.56);
    expect(formMarkLag(pdfjs, ops(" "), list)).toBe(list);
  });
});

describe("W-2139 items after a combining mark with a width are put back in place (WP-HC)", () => {
  // TeX's vector arrow (U+20D7, half an em wide) is drawn before its letter, then the pen steps
  // back: "point" {gap} arrow {back} "x". pdf.js gives the arrow no advance, so the "x" lands on
  // the end of "point" and the word space between them is lost.
  const g = (unicode: string, width: number) => ({ unicode, width, isSpace: false });
  const ops = (mark: string, width: number) => ({
    fnArray: [OPS.beginText, OPS.setFont, OPS.setTextMatrix, OPS.showText, OPS.showText],
    argsArray: [
      null,
      ["f1", 10],
      [[1, 0, 0, 1, 50, 500]],
      [[...[..."point"].map((c) => g(c, 500))]],
      // 4 pt of word space, the arrow (4.9 pt), 4.7 pt back, then the letter
      [[-400, g(mark, width), 470, g("x", 560)]],
    ],
  });
  // As pdf.js gives them: "point" 25 pt from 50, the arrow at 79, the "x" at 79 − 4.7.
  const items = () =>
    [
      { str: "point", transform: [10, 0, 0, 10, 50, 500], width: 25 },
      { str: "⃗", transform: [10, 0, 0, 10, 79, 500], width: 0 },
      { str: "x", transform: [10, 0, 0, 10, 74.3, 500], width: 5.6 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
  const xOf = (list: Parameters<typeof formMarkLag>[2], i: number) =>
    ((list[i] as { transform: number[] }).transform[4] as number).toFixed(2);
  const strs = (list: Parameters<typeof formMarkLag>[2]) =>
    list.map((e) => (e as { str: string }).str);
  const line = (glyphs: unknown[]) => ({
    fnArray: [OPS.beginText, OPS.setFont, OPS.setTextMatrix, OPS.showText],
    argsArray: [null, ["f1", 10], [[1, 0, 0, 1, 50, 500]], [glyphs]],
  });

  it("moves the letter after a vector arrow by the arrow's advance: the word space is back", () => {
    const out = formMarkLag(pdfjs, ops("⃗", 490), items());
    expect(xOf(out, 0)).toBe("50.00");
    expect(xOf(out, 1)).toBe("79.00");
    // the letter starts just after the arrow's start, 4 pt after "point" ends
    expect(xOf(out, 2)).toBe("79.20");
    // and the arrow goes on the letter it is drawn over
    expect(strs(out)).toEqual(["point", "", "x⃗"]);
  });

  it("puts an arrow pdf.js kept at the end of a comma on the letter drawn under it", () => {
    const list = (
      [
        { str: "s,⃗", transform: [10, 0, 0, 10, 50, 500], width: 7.8 },
        { str: "x", transform: [10, 0, 0, 10, 57.1, 500], width: 5.6 },
      ] as unknown as Parameters<typeof formMarkLag>[2]
    ).slice();
    const out = formMarkLag(
      pdfjs,
      line([g("s", 500), g(",", 280), -400, g("⃗", 490), 470, g("x", 560)]),
      list,
    );
    expect(strs(out)).toEqual(["s,", "x⃗"]);
    expect(xOf(out, 1)).toBe("62.00");
  });

  it("leaves an arrow drawn after its letter on that letter, and the word after it alone", () => {
    const list = [
      { str: "x⃗", transform: [10, 0, 0, 10, 50, 500], width: 5.6 },
      { str: " ", transform: [10, 0, 0, 10, 55.6, 500], width: 3 },
      { str: "with", transform: [10, 0, 0, 10, 58.6, 500], width: 20 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    const out = formMarkLag(
      pdfjs,
      line([g("x", 560), g("⃗", 490), -300, ...[..."with"].map((c) => g(c, 500))]),
      list,
    );
    expect(strs(out)).toEqual(["x⃗", " ", "with"]);
    expect(xOf(out, 2)).toBe("63.50");
  });

  it("leaves a mark on a letter of a right-to-left script, and what follows it, as they are", () => {
    const list = [
      { str: "بً", transform: [10, 0, 0, 10, 50, 500], width: 5 },
      { str: "ت", transform: [10, 0, 0, 10, 55, 500], width: 5, dir: "rtl" },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    const out = formMarkLag(pdfjs, line([g("ب", 500), g("ً", 300), g("ت", 500)]), list);
    expect(strs(out)).toEqual(["بً", "ت"]);
    expect(xOf(out, 1)).toBe("55.00");
  });

  it("leaves a mark drawn over the letter before it there, with a subscript under its end", () => {
    // "f", a tilde raised over the middle of the f, then a smaller "t" moved down, its start
    // under the tilde: the tilde is the f's, as drawn.
    const o = {
      fnArray: [
        OPS.beginText,
        OPS.setFont,
        OPS.setTextMatrix,
        OPS.showText,
        OPS.setTextMatrix,
        OPS.showText,
        OPS.setFont,
        OPS.setTextMatrix,
        OPS.showText,
      ],
      argsArray: [
        null,
        ["f1", 10],
        [[1, 0, 0, 1, 50, 500]],
        [[g("f", 550)]],
        [[1, 0, 0, 1, 52.5, 502.4]],
        [[g("̃", 323)]],
        ["f1", 7],
        [[1, 0, 0, 1, 53.9, 497.8]],
        [[g("t", 440)]],
      ],
    };
    const list = [
      { str: "f", transform: [10, 0, 0, 10, 50, 500], width: 5.5 },
      { str: "̃", transform: [10, 0, 0, 10, 52.5, 502.4], width: 0 },
      { str: "t", transform: [7, 0, 0, 7, 53.9, 497.8], width: 3.1 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    const out = formMarkLag(pdfjs, o, list);
    expect(strs(out)).toEqual(["f", "̃", "t"]);
    expect(xOf(out, 2)).toBe("53.90");
  });

  it("puts a mark drawn after a word space on the letter under it, past the word before", () => {
    // "and", a word space drawn as a glyph of its own, then a tilde raised over the next letter.
    // The word's glyph widths say its "d" reaches past the space: the space, drawn between,
    // says the mark is not the d's.
    const o = {
      fnArray: [
        OPS.beginText,
        OPS.setFont,
        OPS.setTextMatrix,
        OPS.showText,
        OPS.setTextMatrix,
        OPS.showText,
        OPS.setTextMatrix,
        OPS.showText,
        OPS.setTextMatrix,
        OPS.showText,
      ],
      argsArray: [
        null,
        ["f1", 10],
        [[1, 0, 0, 1, 500, 300]],
        [[g("a", 1100), g("n", 1100), g("d", 1100)]],
        [[1, 0, 0, 1, 520.5, 300]],
        [[g(" ", 333)]],
        [[1, 0, 0, 1, 525.3, 301.7]],
        [[g("̃", 330)]],
        [[1, 0, 0, 1, 524.7, 300]],
        [[g("k", 542)]],
      ],
    };
    const list = [
      { str: "and", transform: [10, 0, 0, 10, 500, 300], width: 20.5 },
      { str: " ", transform: [10, 0, 0, 10, 520.5, 300], width: 3.3 },
      { str: "̃", transform: [10, 0, 0, 10, 525.3, 301.7], width: 0 },
      { str: "k", transform: [10, 0, 0, 10, 524.7, 300], width: 5.4 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    const out = formMarkLag(pdfjs, o, list);
    expect(strs(out).join("|")).toBe("and| ||k̃");
  });

  it("moves nothing after a mark with no width, or a spacing accent", () => {
    expect(formMarkLag(pdfjs, ops("⃗", 0), items())).toEqual(items());
    expect(formMarkLag(pdfjs, ops("ˆ", 490), items())).toEqual(items());
  });
});

describe("W-92 counts a marked symbol with the word before it in a maths row (WP-HC, W-2139)", () => {
  it("counts the row as it read before the mark's word got its space back", () => {
    expect(mathWords("ρ̂(t, μ e⃗) = f̂(tμ, μ e⃗, μτ e⃗)R(t − τ,")).toBe(
      mathWords("ρ̂(t, μe⃗) = f̂(tμ, μe⃗, μτe⃗)R(t − τ,"),
    );
    expect(mathWords("x\u0303 + y\u0303 = z")).toBe(4);
    expect(mathWords("a + b = c")).toBe(5);
  });
});
