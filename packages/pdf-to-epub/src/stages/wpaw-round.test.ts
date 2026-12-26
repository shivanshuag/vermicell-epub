// WP-AW: paragraphs a reader sees broken. A sentence that runs on over a page, a column or a
// figure into a capital (a name, "I", a year) when the book indents its paragraphs and the next
// line is set flush (W-960), and ragged prose read as verse (W-961, W-962).

import { describe, expect, it } from "vitest";
import { line, para, show, stats } from "../../test/stream.ts";
import { type LineSpec, line as sline, stats as synthStats } from "../../test/synthetic-lines.ts";
import type { Block, BookStats, Box, Line, PageZones, ParagraphBlock } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { joinPages } from "./s12-joins.ts";

// ---------------------------------------------------------------------------------------------
// W-960 (S12)

const FULL = "a line of words that runs all the way across the measure of text";

/** A page whose one paragraph fills the text block and ends with `last`. */
function endingPage(page: number, last: string): ParagraphBlock {
  const lines: Line[] = [line(FULL, 65, 60, { page, width: 285 })];
  for (let y = 72; y < 540; y += 12) lines.push(line(FULL, 50, y, { page, width: 300 }));
  lines.push(line(last, 50, 540, { page, width: 300 }));
  return para(lines, { indented: true });
}

/** A paragraph at `y` on a page, its first line starting at `x`. */
function opening(
  page: number,
  first: string,
  opts: { x?: number; y?: number; size?: number } = {},
) {
  const { x = 50, y = 60, size = 10 } = opts;
  return para([
    line(first, x, y, { page, width: 350 - x, size }),
    line(FULL, 50, y + 12, { page, width: 300, size }),
  ]);
}

const join = (
  pages: Block[][],
  over: Partial<BookStats> = {},
  extra: Array<{ floats?: Box[] }> = [],
  targets: Array<{ pageIndex: number; y?: number }> = [],
) =>
  joinPages({
    pages: pages.map((blocks, index) => ({
      index,
      label: String(index + 1),
      blocks,
      ...extra[index],
    })),
    stats: stats(over),
    targets,
  });

const flat = { left: 50, right: 350, width: 300 };

describe("W-960 a sentence runs on into a capital over a page break (WP-AW)", () => {
  // An outline target at the next page's top: W-920 lets only a visible run-on past it. (With
  // no target and nothing between, a capital at the page top already joins under W-47.)
  const target = [{ pageIndex: 1, y: 0 }];
  const p = "and so the book was written with the help of";
  const atTarget = (last: string, n: ParagraphBlock, over: Partial<BookStats> = {}) =>
    join([[endingPage(0, last)], [n]], over, [], target).blocks.length;

  it("joins a name set flush past an outline target in an indented book (should fire)", () => {
    const r = join(
      [[endingPage(0, p)], [opening(1, "Mary Smith, who read every page.")]],
      {},
      [],
      target,
    );
    expect(r.blocks).toHaveLength(1);
    expect(show((r.blocks[0] as ParagraphBlock).content)).toMatch(/help of \|1\|Mary Smith/);
  });

  it("joins past a figure at the next page top (should fire)", () => {
    const r = join(
      [
        [endingPage(0, "and so we walked on towards the")],
        [opening(1, "River Avon, which was cold.", { y: 300 })],
      ],
      {},
      [{}, { floats: [{ x: 50, y: 60, width: 300, height: 220 }] }],
    );
    expect(r.blocks).toHaveLength(1);
  });

  it("keeps a capital apart in a book that does not indent (should not fire)", () => {
    expect(atTarget(p, opening(1, "Mary Smith, who read it."), { odd: flat, even: flat })).toBe(2);
  });

  it("keeps an indented capital, a finished line, a label or smaller type apart (should not fire)", () => {
    expect(atTarget(p, opening(1, "Mary Smith, who read it.", { x: 65 }))).toBe(2);
    expect(atTarget("and so the book was written:", opening(1, "Mary Smith read it."))).toBe(2);
    expect(atTarget(p, opening(1, "Figure 3 The pages that were read."))).toBe(2);
    expect(atTarget(p, opening(1, "2.1 Methods of reading"))).toBe(2);
    expect(atTarget(p, opening(1, "Mary Smith, who read it.", { size: 8 }))).toBe(2);
  });

  it("keeps a capital past a figure apart when it is indented (should not fire)", () => {
    const r = join(
      [
        [endingPage(0, "and so we walked on towards the")],
        [opening(1, "River Avon was cold.", { x: 65, y: 300 })],
      ],
      {},
      [{}, { floats: [{ x: 50, y: 60, width: 300, height: 220 }] }],
    );
    expect(r.blocks).toHaveLength(2);
  });

  // A column that ends mid-sentence, and a box set apart at the next column's top.
  const col: Line[] = [];
  for (let y = 60; y <= 516; y += 12)
    col.push(line("words in a column of text", 50, y, { width: 140 }));
  const left = () => para([...col, line("and the work was done with", 50, 528, { width: 140 })]);
  const box = (size: number) =>
    para([
      line("A box of text set apart", 210, 60, { width: 140, size }),
      line("beside the column", 210, 60 + 1.5 * size, { width: 140, size }),
    ]);
  const right = (x: number, attrs: Partial<ParagraphBlock> = {}) =>
    para([line("Mary Smith as before.", x, 120, { width: 140 })], attrs);

  it("joins a name past a box in small type at the next column's top (should fire)", () => {
    const r = join([[left(), box(8), right(210)]]);
    expect(r.rules["W-640"]).toBe(1);
    expect(r.blocks).toHaveLength(2);
    // Set in by the book's indent, it is a new paragraph (should not fire).
    expect(join([[left(), box(8), right(225)]]).rules["W-640"]).toBeUndefined();
  });

  it("joins past a caption when the page ends in a paragraph of one full line (W-2176)", () => {
    const caption = para([line("Figure 4: The groups.", 50, 60, { size: 8, page: 1 })], {
      flow: { captionOf: "f4" },
    } as Partial<ParagraphBlock>);
    const go = (
      last: string,
      width: number,
      start = "Mary Smith, who read it.",
      over: Partial<BookStats> = {},
    ) => {
      const p = para([line(last, 50, 536, { width })]);
      return join([[p], [caption, opening(1, start, { y: 84 })]], over).rules["W-640"];
    };
    const open = "and so the book was written with the help of";
    expect(go(open, 300)).toBe(1);
    expect(go(open, 300, "all who read it.")).toBe(1);
    // Not a short line, a title's words or a full sentence, nor before a label.
    expect(go(open, 200)).toBeUndefined();
    expect(go("The Book of Mary and Anna", 300)).toBeUndefined();
    expect(go("and so the book was written.", 300)).toBeUndefined();
    expect(go(open, 300, "Figure 5 The rest.")).toBeUndefined();
    // The full line is evidence enough in a book that does not indent its paragraphs.
    const plain = { odd: flat, even: flat };
    expect(go(open, 300, undefined, plain)).toBe(1);
    expect(go(open, 200, undefined, plain)).toBeUndefined();
    expect(go(open, 300, "Figure 5 The rest.", plain)).toBeUndefined();
  });

  it("keeps a capital apart past running text in another size (W-2176, should not fire)", () => {
    // The sentence goes on in the text between, not in the paragraph under it.
    const between = para([
      line("the people who were there. And", 50, 60, { size: 8, page: 1 }),
      line("others came as well.", 50, 72, { size: 8, page: 1 }),
    ]);
    const p = para([line("and so the book was written with the help of", 50, 536, { width: 300 })]);
    const n = opening(1, "Mary Smith, who read it.", { y: 96 });
    const r = join([[p], [between, n]], { odd: flat, even: flat });
    expect(r.rules["W-640"]).toBeUndefined();
    expect(show((r.blocks.at(-1) as ParagraphBlock).content)).toMatch(/^Mary Smith/);
    // Nor past the sentence's own end under a picture, taken for the caption (W-2310).
    const rest = (first: string) => {
      const under = para(
        [
          line(first, 50, 60, { size: 8, page: 1 }),
          line("others came as well.", 50, 72, { size: 8, page: 1 }),
        ],
        { flow: { captionOf: "f4" } } as Partial<ParagraphBlock>,
      );
      const open = line("and so the book was written with the help of", 50, 536, { width: 300 });
      const next = opening(1, "Mary Smith, who read it.", { y: 84 });
      return join([[para([open])], [under, next]], { odd: flat, even: flat }).rules["W-640"];
    };
    expect(rest("the people who were there. And")).toBeUndefined();
    expect(rest("Figure 4: The people there. And")).toBe(1);
  });

  it("keeps a capital apart past display type or at a drop cap (should not fire)", () => {
    // A title or pull quote in large type may open a new article; so does a drop cap.
    expect(join([[left(), box(16), right(210)]]).rules["W-640"]).toBeUndefined();
    expect(join([[left(), box(8), right(210, { dropcap: true })]]).rules["W-640"]).toBeUndefined();
  });

  it("widens W-921's hung margin for a capital set flush in an indented book (should fire)", () => {
    const r = join([
      [endingPage(0, p)],
      [opening(1, "Mary Smith, who read every page.", { x: 52.5 })],
    ]);
    expect(r.blocks).toHaveLength(1);
  });

  it("keeps W-921's narrow margin for a capital in a book that does not indent (should not fire)", () => {
    const n = opening(1, "Mary Smith, who read every page.", { x: 52.5 });
    expect(join([[endingPage(0, p)], [n]], { odd: flat, even: flat }).blocks).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------------------------
// W-961, W-962 (S9)

const regionOf = (lines: Line[]) => {
  const x = Math.min(...lines.map((l) => l.box.x));
  const y = Math.min(...lines.map((l) => l.box.y));
  const r = Math.max(...lines.map((l) => l.box.x + l.box.width));
  const b = Math.max(...lines.map((l) => l.box.y + l.box.height));
  return {
    pageIndex: 0,
    kind: "column" as const,
    band: 0,
    column: 0,
    box: { x, y, width: r - x, height: b - y },
    lines,
  };
};
type Row = [string, LineSpec];
const kinds = (items: Row[]) =>
  kindsOf(items.map(([c, s], i) => sline(c, { y: 100 + 12 * i, ...s })));
const kindsOf = (lines: Line[]) => {
  const zones: PageZones = {
    pageIndex: 0,
    regions: [regionOf(lines)],
    notes: [],
    continuesNote: false,
  };
  return buildParagraphs(zones, synthStats()).map((p) => p.kind);
};

describe("W-961 ragged prose broken a word early is no verse (WP-AW)", () => {
  // Each line that runs on stops short, with room for the next line's first word but not for
  // its first two: a ragged-right composer evening its rag. The box is set narrower than the
  // region (its widest line at 300, the region's edge at 350).
  const ragged: Row[] = [
    ["The council met in the spring to look again at the way", { right: 280 }],
    ["it had spent the money on the schools of the north and", { right: 282 }],
    ["so found that a great deal of it had gone on the roads in", { right: 300 }],
    ["the end, and not on the books the children needed.", { right: 260 }],
  ];

  it("reads the lines as one paragraph of prose (should fire)", () => {
    expect(kinds(ragged)).toEqual(["prose"]);
  });

  it("keeps a glossary set in tab columns line by line (should not fire)", () => {
    // Each term, then its meaning at a tab stop: the tab's gap is no part of a word's width.
    const entries = [
      ["IL", "Interleukin"],
      ["J", "Joule"],
      ["kcal", "Kilocalorie"],
      ["kg", "Kilogram"],
      ["NDNS", "National Diet and Nutrition Survey"],
    ];
    const lines = entries.map(([term, meaning], i) => {
      const l = sline([{ text: term as string }, { text: meaning as string, gap: "tab" }], {
        y: 100 + 12 * i,
      });
      const run = l.runs[1] as Line["runs"][number];
      run.x = 160;
      l.box.width = run.x + run.width - l.box.x;
      return l;
    });
    expect(kindsOf(lines)).toEqual(["verse"]);
  });

  it("keeps lines broken with room for two words and more as verse (should not fire)", () => {
    const verse: Row[] = [
      ["The river runs beside the town and the hills behind it", { right: 320 }],
      ["and in the evening", { right: 140 }],
      ["it goes to the sea", { right: 140 }],
      ["where all the rivers end.", { right: 175 }],
    ];
    expect(kinds(verse)).toEqual(["verse"]);
  });
});

describe("W-964 a poem over its romanised reading stays verse (WP-AW)", () => {
  it("keeps lines that alternate an unspaced script and its reading as verse (should not fire)", () => {
    // Each line of the poem, then its reading; the text layer gives each pair one width.
    const poem: Row[] = [
      ["金山西见烟尘飞，汉家大将西出师。", { right: 320 }],
      ["jiāng jūn jīn jiǎ yè bù tuō ， bàn yè jūn xíng gē xiāng bō ，", { right: 312 }],
      ["将军金甲夜不脱，半夜军行戈相拨，", { right: 312 }],
      ["fēng tou rú dāo miàn rú gē 。 mǎ máo dài xuě hàn qì zhēng ，", { right: 308 }],
      ["风头如刀面如割。马毛带雪汗气蒸，", { right: 308 }],
      ["wǔ huā lián qián xuán zuò bīng ， mù zhōng cǎo xí yàn shuǐ níng 。", { right: 333 }],
      ["五花连钱旋作冰，幕中草檄砚水凝。", { right: 333 }],
      ["lǔ qí wén zhī yīng dǎn shè ， liào zhī duǎn bīng bù gǎn jiē ，", { right: 316 }],
      ["虏骑闻之应胆慑，料知短兵不敢接，", { right: 316 }],
      ["chē shī xī mén zhù xiàn jié 。", { right: 175 }],
      ["车师西门伫献捷。", { right: 175 }],
    ];
    expect(kinds(poem)).toEqual(["verse"]);
  });
});

describe("W-965, W-966 items and glosses keep their lines (WP-AW)", () => {
  it("keeps items set under their parent, each with its label, line by line (should not fire)", () => {
    const items: Row[] = [
      ["a. Find a steady stance, feet facing the basket,", { right: 283 }],
      ["v1. jump on the spot with the feet together, keeping the stance,", { x: 61, right: 326 }],
      [
        "v2. jump turning a full circle in the air, landing to face the basket or",
        { x: 61, right: 350 },
      ],
      ["the start,", { x: 72 }],
      ["v3. feel the knees give a little without leaning forwards,", { x: 61, right: 311 }],
      [
        "v4. keep the trunk upright and still while in the air and while turning",
        { x: 61, right: 350 },
      ],
      ["round,", { x: 72 }],
      ["v5. keep the head turned towards the basket.", { x: 61, right: 287 }],
    ];
    expect(kinds(items)).toEqual(["verse"]);
  });

  it("keeps a line of an example over its word-by-word gloss (should not fire)", () => {
    // Each word of the gloss starts in the column of the word it glosses.
    const columns = [50, 69, 87, 98, 114, 138, 165, 177, 211];
    const gloss = (words: string[], y: number) => {
      const l = sline(
        words.map((text, i) => ({ text, gap: i ? ("space" as const) : undefined })),
        { y },
      );
      l.runs.forEach((r, i) => {
        r.x = columns[i] as number;
        r.width = Math.min(r.width, (columns[i + 1] ?? r.x + r.width + 2) - r.x - 2);
      });
      const last = l.runs[l.runs.length - 1] as Line["runs"][number];
      l.box.width = last.x + last.width - l.box.x;
      return l;
    };
    const lines = [
      gloss(["The", "dog", "in", "the", "yard", "(ran", "he", "into", "house"], 100),
      gloss(["the", "dog", "in", "the", "yard", "ran", "he", "into.the", "house"], 112),
      sline("‘(He ran into the house) the dog in the yard.’", { y: 124 }),
    ];
    expect(kindsOf(lines)).toEqual(["verse"]);
  });
});

describe("W-962 a capital after a line that stops in a word, in prose that runs on (WP-AW)", () => {
  const ragged: Row[] = [
    ["The council met in the spring and asked for the help of", { right: 268 }],
    ["Mary Smith, who had looked at the schools in the north and", { right: 300 }],
    ["found that a great deal of the money had gone to John", { right: 280 }],
    ["Brown and to the roads, not to the books they needed.", { right: 250 }],
  ];

  it("reads the lines as prose, not verse (should fire)", () => {
    // (W-34's room test, against the region's edge, may still break before a capital.)
    expect(kinds(ragged)).not.toContain("verse");
  });

  it("keeps a stanza of short lines in a wide column as verse (should not fire)", () => {
    // Its widest line spans half the column: no measure the lines were wrapped to.
    const stanza: Row[] = [
      ["Remove from us all the barriers", { right: 205 }],
      ["that separate us from You,", { right: 180 }],
      ["Our father in heaven.", { right: 155 }],
      ["Save us from stumbling in our path,", { right: 210 }],
      ["Keep us from going astray.", { right: 180 }],
    ];
    expect(kinds(stanza)).toEqual(["verse"]);
    // Set large enough to span the column, its lines still carry a phrase each, not a prose
    // line's words.
    const wide = stanza.map(
      ([t, s]): Row => [t, { right: 50 + ((s.right as number) - 50) * 1.65 }],
    );
    expect(kinds(wide)).toEqual(["verse"]);
  });

  it("keeps a capitalised poem with no lower-case run-on as verse (should not fire)", () => {
    const verse: Row[] = [
      ["The river runs beside the town,", { right: 230 }],
      ["And in the evening light it", { right: 210 }],
      ["Goes slowly to the sea", { right: 170 }],
      ["Where all the rivers end.", { right: 190 }],
    ];
    expect(kinds(verse)).toEqual(["verse"]);
  });
});

describe("W-963 prose that breaks with room only at a sentence end is no verse (WP-AW)", () => {
  const rowsWith = (second: string, third: string): Row[] => [
    ["This licence does not cover the material of others in this book. If the", { right: 300 }],
    [second, { right: 260 }],
    [third, { right: 250 }],
  ];

  it("reads a wrap at the left and a break after a full stop as prose (should fire)", () => {
    const got = kinds(
      rowsWith(
        "material is from another source, ask its owner for leave.",
        "The publisher is not liable for any claims that arise.",
      ),
    );
    expect(got).not.toContain("verse");
  });

  it("keeps lines broken with room in mid-sentence as verse (should not fire)", () => {
    const got = kinds(
      rowsWith(
        "material is from another source, ask its owner for leave",
        "so it is that the publisher is not liable for claims.",
      ),
    );
    expect(got).toEqual(["verse"]);
  });
});
