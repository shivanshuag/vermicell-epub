// Regression tests for the defects found reading converted books in KOReader (a fix round).
// Each names the rule that changed "after KOReader review".

import { describe, expect, it } from "vitest";
import { line, stats } from "../../test/stream.ts";
import { markDropcap, renderBlocks } from "../epub/xhtml.ts";
import type { Block, HeadingBlock, LineRun, ParagraphBlock, VerseBlock } from "../types.ts";
import { cleanText, closeSpacedNumerals } from "./s2-characters.ts";
import { verseIndents } from "./s10-block-types.ts";
import { joinPages } from "./s12-joins.ts";
import { linkContents } from "./s16-contents.ts";
import { planFiles } from "./s18-assemble.ts";

const heading = (id: string, text: string, level = 1): HeadingBlock => ({
  kind: "heading",
  id,
  pageIndex: 0,
  level,
  navLabel: text,
  chapterStart: true,
  source: "style",
  content: [{ kind: "text", text }],
});
const para = (id: string, text: string): ParagraphBlock => ({
  kind: "paragraph",
  id,
  pageIndex: 0,
  content: [{ kind: "text", text }],
});
const verse = (id: string, page: number, ys: number[], xs?: number[]): VerseBlock => {
  const lines = ys.map((y, i) => line(`line ${page}.${i}`, xs?.[i] ?? 80, y, { page, width: 150 }));
  return {
    kind: "verse",
    id,
    pageIndex: page,
    rows: lines.map((l) => [{ kind: "text", text: l.text }]),
    lines,
  };
};

describe("KOReader review regressions", () => {
  it("closes a letter-spaced Roman numeral after a chapter word (W-09)", () => {
    // pdf.js gives "C H A P T E R" (closed by W-07) and "I I" as separate items.
    const word = line("CHAPTER", 50, 100).runs[0] as LineRun;
    const num: LineRun = { ...word, text: "I I", x: 110, gapBefore: "space" };
    expect(closeSpacedNumerals([word, num]).map((r) => r.text)).toEqual(["CHAPTER", "II"]);
    expect(closeSpacedNumerals(line("A I I", 50, 100).runs)[0]?.text).toBe("A I I");
  });

  it("splits a letter-spaced chapter word from its glued numeral (W-07)", () => {
    expect(cleanText("S E C T I O N I I I")).toBe("SECTION III");
  });

  it("maps Adobe expert private-use figures and small caps to ASCII (W-108)", () => {
    expect(cleanText("")).toBe("1905");
    expect(cleanText("")).toBe("abc");
  });

  it("keeps verse indents as steps from the stanza's left (W-38)", () => {
    const lines = [80, 95, 80, 95].map((x, i) => line("a verse line", x, 100 + 12 * i));
    expect(verseIndents(lines, stats())).toEqual([0, 1, 0, 1]);
    expect(verseIndents(lines.slice(0, 1), stats())).toBeUndefined();
  });

  it("renders a stanza as left-aligned lines with indent classes (W-38, W-106)", () => {
    const v = verse("v", 0, [100, 112]);
    v.indents = [0, 1];
    const html = renderBlocks([v], { images: {} });
    expect(html).toContain('<div id="v" class="verse">');
    expect(html).toContain('<p class="i1">line 0.1</p>');
  });

  it("continues a stanza across a page break (W-47)", () => {
    const r = joinPages({
      pages: [
        { index: 0, blocks: [verse("a", 0, [492, 504, 516, 528], [80, 95, 80, 95])] },
        { index: 1, blocks: [verse("b", 1, [60, 72])] },
      ],
      stats: stats(),
      targets: [],
    });
    expect(r.blocks).toHaveLength(1);
    expect((r.blocks[0] as VerseBlock).rows).toHaveLength(6);
  });

  it("keeps a part heading and the chapter heading after it in one file (W-57)", () => {
    const blocks: Block[] = [
      heading("part", "PART I"),
      heading("ch", "CHAPTER I", 2),
      para("x", "Text."),
      heading("ch2", "CHAPTER II", 2),
    ];
    const files = planFiles(blocks, new Set(["part", "ch", "ch2"]), 0);
    expect(files.map((f) => f.blocks.map((b) => b.id))).toEqual([["part", "ch", "x"], ["ch2"]]);
  });

  it("gives a printed contents a file of its own, after the title matter (W-105)", () => {
    const blocks: Block[] = [
      para("t", "A Title"),
      { kind: "contents", id: "c", pageIndex: 0, entries: [] },
      para("imprint", "Printed in 1905."),
      heading("ch", "CHAPTER I"),
    ];
    const files = planFiles(blocks, new Set(["ch"]), 3);
    expect(files.map((f) => f.type)).toEqual(["frontmatter", "toc", "frontmatter", "chapter"]);
  });

  it("links a contents entry to the chapter heading, not the part above it (W-102a)", () => {
    const box = { x: 50, y: 100, width: 200, height: 10 };
    const r = linkContents(
      {
        pages: [3],
        rows: [
          {
            pageIndex: 3,
            text: "On the Nature of Reasoning",
            number: "1",
            entry: true,
            box,
            lines: [],
            links: [{ box, target: { pageIndex: 9, y: 100 } }],
          },
        ],
      },
      [
        { id: "part", pageIndex: 9, text: "PART I. NUMBER AND MAGNITUDE", box },
        {
          id: "ch",
          pageIndex: 9,
          text: "CHAPTER I. ON THE NATURE OF REASONING",
          box: { ...box, y: 125 },
        },
      ],
      { linePitch: 12 },
    );
    expect(r.block?.entries[0]?.target).toBe("ch");
  });

  it("marks the rejoined drop-cap letter, outside an opening quote (W-107)", () => {
    expect(markDropcap("Alice was")).toBe('<span class="dropcap">A</span>lice was');
    expect(markDropcap('<span id="page-3"/>“Curiouser')).toBe(
      '<span id="page-3"/>“<span class="dropcap">C</span>uriouser',
    );
  });
});
