// WP-AR: typeset books, round 5 (W-880 …): lost first letters (drop caps whose em box is taller
// than the letter, a capital set apart from its word, a letter bled off the page's edge).

import {
  beginText,
  endText,
  PDFDocument,
  StandardFonts,
  setFontAndSize,
  setTextMatrix,
  showText,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line as tline, page as tpage } from "../../test/lines.ts";
import { readPages } from "../../test/pdf.ts";
import { candidate, line, para, stats as streamStats } from "../../test/stream.ts";
import { region, line as sline, stats as sstats } from "../../test/synthetic-lines.ts";
import type {
  Block,
  HeadingBlock,
  ItemsPage,
  Line,
  PageLines,
  PageZones,
  ParagraphBlock,
  RawItem,
} from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { inlinesText, keepBoldLook, respaceHeadings, settleHeadings } from "./s14-headings.ts";

const lines = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0);
/** A big letter whose box is its whole em, as pdf.js gives it. */
const cap = (text: string, x: number, baseline: number, size: number, width: number) =>
  item(text, x, baseline, { size, y: baseline - size, height: size, width });

describe("W-880 a capital set apart from its word goes back on it (WP-AR)", () => {
  it("glues a drop cap whose em box reaches above the first line beside it (should fire)", () => {
    const got = lines([
      cap("T", 60.9, 216, 63.5, 37),
      item("ransformation, at its core, targets human develop-", 100.5, 180, { size: 9 }),
      item("ment. South African policy thinkers are striving", 100.5, 192, { size: 9 }),
      item("to reconcile the strategic demands of the inter-", 100.5, 204, { size: 9 }),
      item("ventionist developmental state, and of black eco-", 100.5, 216, { size: 9 }),
      item("nomic empowerment, with those of broad-based human", 60.9, 228, { size: 9 }),
    ]);
    expect(got.map((l) => l.text)).toContain("Transformation, at its core, targets human develop-");
    expect(got.some((l) => l.text === "T")).toBe(false);
  });

  it("glues a big capital to the lower-case rest of its word beside it (should fire)", () => {
    const got = lines([
      cap("C", 43.2, 166, 150, 103.4),
      item("hapter 1", 148.3, 125, { size: 30, width: 90 }),
      item("CHOOSING A CAREER", 251.6, 124.5, { size: 30 }),
      item("The body text of the page, set in its own size.", 56.7, 286),
      item("A second line of the body text on the page.", 56.7, 299),
    ]);
    expect(got.some((l) => l.text.startsWith("Chapter 1"))).toBe(true);
    expect(got.some((l) => l.text === "C")).toBe(false);
  });

  it("leaves an index letter beside an entry that starts with its own letter (should not fire)", () => {
    const got = lines([
      cap("A", 40, 200, 60, 40),
      item("abandonment, 23, 45", 82, 170),
      item("The body text of the page, set in its own size.", 40, 300),
    ]);
    expect(got.map((l) => l.text)).toContain("abandonment, 23, 45");
    expect(got.some((l) => /^Aab/.test(l.text))).toBe(false);
  });
});

describe("W-881 a letter bled off the page's left edge stays (WP-AR)", () => {
  // A title set at font size 1 and scaled by the text matrix, its first letter starting left
  // of the page: pdf.js measures that letter's advance in text space (a fraction of a point).
  async function bled(x: number): Promise<string[]> {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([420, 595]);
    const key = page.node.newFontDictionary(font.name, font.ref);
    page.pushOperators(
      beginText(),
      setFontAndSize(key, 1),
      setTextMatrix(60, 0, 0, 60, x, 520),
      showText(font.encodeText("Summary")),
      endText(),
      beginText(),
      setFontAndSize(key, 10),
      setTextMatrix(1, 0, 0, 1, 50, 400),
      showText(font.encodeText("The body text of the page.")),
      endText(),
    );
    const [p] = await readPages(await doc.save());
    return (p as ItemsPage).items.map((i) => i.text);
  }

  it("keeps a first letter that starts left of the page but shows on it (should fire)", async () => {
    const got = await bled(-5);
    expect(got.join(" ")).toContain("Summary");
  });

  it("leaves out a letter wholly left of the page (should not fire)", async () => {
    // "S" is 0.667 em: at 60 pt it ends 40 pt after its start, still left of the page.
    const got = await bled(-45);
    expect(got.join(" ")).not.toContain("Summary");
    expect(got.join(" ")).toContain("ummary");
  });
});

describe("W-885 a line that ends short of a one-letter word is no verse line (WP-AR)", () => {
  const paras = (second: string) => {
    const lines = [
      sline("The paragraph above runs on to the right edge of the column here,", {
        x: 65,
        y: 100,
        right: 350,
      }),
      sline("and it ends on this line, short of the edge as a last line does.", { y: 112 }),
      sline("These principles align with modern goals, providing", { x: 65, y: 124 }),
      sline(second, { y: 136 }),
    ];
    const zones: PageZones = {
      pageIndex: 0,
      regions: [{ ...region(lines), box: { x: 50, y: 90, width: 300, height: 610 } }],
      notes: [],
      continuesNote: false,
    };
    return buildParagraphs(zones, sstats()).map((p) => p.kind);
  };

  it("keeps two lines of prose as prose when L2 opens with a one-letter word (should fire)", () => {
    expect(paras("a coherent cultural and operational framework for delivery.")).toEqual([
      "prose",
      "prose",
    ]);
  });

  it("still reads room for a short word of two letters (should not fire)", () => {
    // Changed in WP-AW: a capital, so that W-961's two-word room for a lower-case run-on does
    // not apply.
    expect(paras("An honest, cultural and operational framework for delivery.")).toEqual([
      "prose",
      "verse",
    ]);
  });
});

const face = (l: Line, font: string): Line => ({ ...l, runs: l.runs.map((r) => ({ ...r, font })) });
const prose = (page: number, y = 300) =>
  para([
    line(
      "This paragraph runs on for long enough to be body text and not any kind of heading at all, with more than forty words in it so that the page it sits on is a page of text.",
      50,
      y,
      { page, width: 300 },
    ),
    line("and more words.", 50, y + 12, { page }),
  ]);
const settle = (blocks: Block[]) =>
  settleHeadings({ blocks, outline: [], outlineUsable: false, stats: streamStats() });
const headTexts = (blocks: Block[]) =>
  blocks.filter((b): b is HeadingBlock => b.kind === "heading").map((h) => inlinesText(h.content));

describe("W-887 a chapter's long or two-line running head (WP-AR)", () => {
  const LONG =
    "No reino de Gaza: Gungunhana, romance histórico moçambicano de Ungulani Ba Ka Khosa";
  const book = (oddHead: (i: number) => Line[]) =>
    Array.from({ length: 16 }, (_, i) => {
      const heads =
        i % 2 ? oddHead(i) : [tline("Literaturas de resistência e tradução", 60, 40, { size: 8 })];
      const body = Array.from({ length: 20 }, (_, k) => tline(bodyText(i, k), 60, 80 + 14 * k));
      return tpage(i, [...heads, ...body]);
    });
  const furniture = (pages: PageLines[], text: string) =>
    detectFurniture(pages)
      .pages.flatMap((p) => p.lines)
      .filter((l) => l.text === text)
      .map((l) => l.furniture);

  it("takes a head of more than RUNNING_HEAD_MAX_WORDS words that repeats (should fire)", () => {
    const got = furniture(
      book(() => [tline(LONG, 100, 40, { size: 8 })]),
      LONG,
    );
    expect(got).toEqual(Array(8).fill("running-head"));
  });

  it("takes the first line of a head set over two lines (should fire)", () => {
    const top = "Pedagopoesia como resistência em Sociedade é construção,";
    const got = furniture(
      book(() => [
        tline(top, 200, 31, { size: 8 }),
        tline("de Luciene Nascimento: uma proposta de tradução", 200, 40, { size: 8 }),
      ]),
      top,
    );
    expect(got).toEqual(Array(8).fill("running-head"));
  });

  it("keeps a long line at the top of one page only (should not fire)", () => {
    const pages = book((i) => (i === 3 ? [tline(LONG, 100, 40, { size: 8 })] : []));
    expect(furniture(pages, LONG)).toEqual([undefined]);
  });
});

describe("W-886 a display line with its word spaces lost is read back into words (WP-AR)", () => {
  const book = (title: string) => [
    candidate([line(title, 50, 80, { size: 12, page: 2 })], { align: undefined }),
    para([line("Il problema di Serrin sovradeterminato, e il teorema di Gidas.", 50, 120)], {
      pageIndex: 2,
    }),
  ];
  const run = (blocks: Block[]) => {
    const fired: string[] = [];
    respaceHeadings(blocks, (r) => fired.push(r));
    return { text: inlinesText((blocks[0] as HeadingBlock).content), fired };
  };

  it("cuts a tracked heading into the book's words (should fire)", () => {
    const got = run(book("I L P R O B L E M A S O V R A D E T E R M I N ATO D I S E R R I N"));
    expect(got.text).toBe("IL PROBLEMA SOVRADETERMINATO DI SERRIN");
  });

  it("cuts a heading closed up into one long word (should fire)", () => {
    expect(run(book("ILPROBLEMASOVRADETERMINATODISERRIN")).text).toBe(
      "IL PROBLEMA SOVRADETERMINATO DI SERRIN",
    );
  });

  it("leaves a tracked heading the book's words do not cover (should not fire)", () => {
    const got = run(book("Q U A R T Z W O R K S"));
    expect(got.fired).toEqual([]);
    expect(got.text).toBe("Q U A R T Z W O R K S");
  });
});

describe("W-882 a wholly bold paragraph keeps its bold look (WP-AR)", () => {
  it("writes an index letter set in a bold face as bold text (should fire)", () => {
    const letter = para([face(line("N", 50, 100, { bold: true }), "f2")]);
    const out = keepBoldLook([letter, para([line("Ndebele, 117, 122", 50, 112)])], {
      bodyFont: "f1",
    });
    expect(out.count).toBe(1);
    expect((out.blocks[0] as ParagraphBlock).className).toBe("bold");
  });

  it("leaves a long paragraph set wholly bold in plain type (W-901, WP-AS)", () => {
    const words = "Announcing a serious illness to a family poses a complex challenge for carers";
    const long = para(
      Array.from({ length: 5 }, (_, k) =>
        face(line(`${words} ${k}`, 50, 100 + 12 * k, { bold: true }), "f2"),
      ),
    );
    const out = keepBoldLook([long], { bodyFont: "f1" });
    expect(out.count).toBe(0);
    expect((out.blocks[0] as ParagraphBlock).className).toBeUndefined();
  });

  it("leaves a paragraph with only some bold lines alone (should not fire)", () => {
    const mixed = para([
      face(line("A bold first line", 50, 100, { bold: true }), "f2"),
      line("and a plain one after it.", 50, 112),
    ]);
    expect(keepBoldLook([mixed], { bodyFont: "f1" }).count).toBe(0);
  });
});

// Two chapters, on pages 3 and 5 (a chapter on page 1 reads as a title page).
const chapters = (open: (page: number, n: number) => Block[]) => [
  prose(0),
  ...open(2, 7),
  prose(3),
  ...open(4, 8),
  prose(5),
];

describe("W-883 a bare number heading takes the title beside it (WP-AR)", () => {
  it("makes the display text on the number's baseline its title (should fire)", () => {
    const got = settle(
      chapters((page, n) => [
        candidate([line(String(n), 50, 80, { size: 21, page })], { align: undefined }),
        prose(page, 200),
        para([
          line(`The power of chapter ${n}`, 84, 80, { size: 21, page }),
          line("in land reform", 84, 103, { size: 21, page }),
        ]),
      ]),
    );
    const h = got.blocks.filter((b): b is HeadingBlock => b.kind === "heading");
    expect(h.map((b) => inlinesText(b.label ?? []))).toEqual(["7", "8"]);
    expect(headTexts(got.blocks)).toEqual([
      "The power of chapter 7 in land reform",
      "The power of chapter 8 in land reform",
    ]);
  });

  it("leaves a number with no title on its baseline (should not fire)", () => {
    const got = settle(
      chapters((page, n) => [
        candidate([line(String(n), 50, 80, { size: 21, page })], { align: undefined }),
        prose(page, 200),
        para([line(`The power of chapter ${n}`, 84, 400, { size: 21, page })]),
      ]),
    );
    expect(got.blocks.some((b) => b.kind === "heading" && b.label)).toBe(false);
  });
});

describe("W-884 a kicker word over a title is its label (WP-AR)", () => {
  const kicked = (title: (n: number) => string, size: number) =>
    chapters((page, n) => [
      candidate([line("review", 50, 60, { size: 70, page })], { align: undefined }),
      para([line(title(n), 50, 140, { size, bold: true, page })]),
      prose(page, 200),
    ]);

  it("takes the bold capitals below a lower-case kicker as its title (should fire)", () => {
    const got = settle(
      kicked((n) => `ECONOMIC POLICY ${"AB"[n - 7]}: GROWTH GENERATES FLASHPOINTS`, 11),
    );
    expect(headTexts(got.blocks)).toEqual([
      "ECONOMIC POLICY A: GROWTH GENERATES FLASHPOINTS",
      "ECONOMIC POLICY B: GROWTH GENERATES FLASHPOINTS",
    ]);
  });

  it("leaves a kicker over a numbered head alone (should not fire)", () => {
    const got = settle(kicked((n) => `${n - 6}.1 BACKGROUND OF THE STUDY`, 11));
    expect(got.blocks.some((b) => b.kind === "heading" && b.label)).toBe(false);
  });
});
