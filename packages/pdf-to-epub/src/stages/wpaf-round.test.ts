// WP-AF round: a block set apart from the text (a pull quote, a caption, a box, a credit line)
// no longer splits the sentence it was printed beside. The sentence runs on past it (W-640),
// and a page that holds only pictures does not end the paragraph before it (W-641). A note
// running over from the last page is set smaller than the text above it (W-642).

import { describe, expect, it } from "vitest";
import { candidate, line, para, show, stats } from "../../test/stream.ts";
import { region, stack, stats as synthStats, words } from "../../test/synthetic-lines.ts";
import type { Block, Box, Line, ParagraphBlock } from "../types.ts";
import { findNoteZone } from "./s8-footnote-zones.ts";
import { joinPages } from "./s12-joins.ts";

const FULL = "a line of words that runs all the way across the measure of text";

/** Lines of a column from `from` to `to` (inclusive), 12 pt apart. */
function col(page: number, x: number, from: number, to: number, size = 10): Line[] {
  const lines: Line[] = [];
  for (let y = from; y <= to; y += 12)
    lines.push(line("words in a column of text", x, y, { page, width: 140, size }));
  return lines;
}

/** A paragraph that fills a page and ends with `last`. */
function endingPage(page: number, last: string): ParagraphBlock {
  const lines: Line[] = [];
  for (let y = 60; y < 528; y += 12) lines.push(line(FULL, 50, y, { page, width: 300 }));
  lines.push(line(last, 50, 528, { page, width: 300 }));
  return para(lines);
}

const quote = (page: number, x: number, y: number, text: string) =>
  para(
    [
      line("“A sentence set large”", x, y, { page, width: 140, size: 16 }),
      line(text, x, y + 20, { page, width: 140, size: 16 }),
    ],
    { align: "center" },
  );

const run = (pages: Block[][], extra: Array<{ floats?: Box[]; pictured?: boolean }> = []) =>
  joinPages({
    pages: pages.map((blocks, index) => ({
      index,
      label: String(index + 1),
      blocks,
      ...extra[index],
    })),
    stats: stats(),
  });

const texts = (blocks: Block[]) =>
  blocks.map((b) => (b.kind === "paragraph" ? show(b.content) : b.kind));

describe("W-640 a sentence runs on past a block set apart from it (WP-AF)", () => {
  it("joins over a pull quote at the top of the next column (should fire)", () => {
    const left = para([
      ...col(0, 50, 60, 516),
      line("and the work of the organi-", 50, 528, { width: 140 }),
    ]);
    const pq = quote(0, 210, 60, "beside the column.”");
    const right = para([line("zation went on as before.", 210, 120, { width: 140 })]);
    const r = run([[left, pq, right]]);
    expect(r.rules["W-640"]).toBe(1);
    expect(r.blocks).toHaveLength(2);
    expect(show((r.blocks[0] as ParagraphBlock).content)).toContain("organi-^zation went on");
    // The pull quote follows the whole paragraph.
    expect(r.blocks[1]).toBe(pq);
  });

  it("joins over two small lines at the foot of the page (W-2324)", () => {
    const small = (y: number, text: string) =>
      para([line(text, 50, y, { page: 0, width: 200, size: 7 })]);
    const rights = [small(545, "© 2024 A. Person."), small(555, "Licence: see the site.")];
    const next = para([line("as the problem that follows:", 50, 60, { page: 1, width: 150 })]);
    const r = run([[endingPage(0, "and so the question can be framed"), ...rights], [next]]);
    expect(r.rules["W-640"]).toBe(1);
    expect(r.blocks).toHaveLength(3);
    // Not where the text above them is whole.
    const whole = [endingPage(0, "and so the question is framed."), ...rights];
    expect(run([whole, [next]]).rules["W-640"]).toBeUndefined();
  });

  it("joins over a pull quote and its credit line at the top of the next page", () => {
    const credit = para([line("A. Person, Institute", 50, 104, { page: 1, width: 100, size: 7 })]);
    const r = run([
      [endingPage(0, "and so the work of the team went on with")],
      [quote(1, 50, 60, "across the page top.”"), credit, para(col(1, 50, 130, 200))],
    ]);
    // The continuation is "words in a column…" (lower-case), under the quote and the credit.
    expect(r.rules["W-640"]).toBe(1);
    expect(r.blocks.map((b) => b.kind)).toEqual(["paragraph", "paragraph", "paragraph"]);
    expect(show((r.blocks[0] as ParagraphBlock).content)).toContain("went on with words");
  });

  it("joins over a page that holds only a figure and its caption", () => {
    const caption = para([line("Fig. 4: A detail of the panel.", 60, 500, { page: 1, size: 8 })], {
      small: true,
    });
    const r = run(
      [
        [endingPage(0, "the book was to look very much like the one he had made, ressem-")],
        [caption],
        [para([line("bler de très près au premier.", 50, 60, { page: 2, width: 300 })])],
      ],
      [{}, { floats: [{ x: 60, y: 60, width: 280, height: 452 }] }],
    );
    expect(r.rules["W-640"]).toBe(1);
    expect(texts(r.blocks)).toHaveLength(2);
    expect(r.blocks[1]).toBe(caption);
  });

  it("joins over a figure at the top of the next page", () => {
    const r = run(
      [
        [endingPage(0, "and so we walked on towards the")],
        [para([line("river, which was cold.", 50, 300, { page: 1, width: 300 })])],
      ],
      [{}, { floats: [{ x: 50, y: 60, width: 300, height: 220 }] }],
    );
    expect(r.blocks).toHaveLength(1);
  });

  it("keeps a capital after a pull quote apart (should not fire)", () => {
    const left = para([
      ...col(0, 50, 60, 516),
      line("and the work went on as", 50, 528, { width: 140 }),
    ]);
    const pq = quote(0, 210, 60, "beside the column.”");
    // Changed in WP-AW: set in by the book's indent (W-960 joins a capital set flush).
    const right = para([line("The next part begins here.", 225, 120, { width: 125 })]);
    const r = run([[left, pq, right]]);
    expect(r.rules["W-640"]).toBeUndefined();
    expect(r.blocks).toHaveLength(3);
  });

  it("does not cross a heading in the text's own type (should not fire)", () => {
    const left = para([
      ...col(0, 50, 60, 516),
      line("and the work went on as", 50, 528, { width: 140 }),
    ]);
    const h = candidate([line("A section", 210, 60, { width: 60 })], { align: undefined });
    const right = para([line("words of the new section.", 210, 84, { width: 140 })]);
    const r = run([[left, h, right]]);
    expect(r.blocks).toHaveLength(3);
  });

  it("does not run a pull quote on into the body text after it (should not fire)", () => {
    const left = para([...col(0, 50, 60, 516), line("It ended there.", 50, 528, { width: 60 })]);
    const pq = para([
      line("“A sentence set large”", 50, 540, { width: 140, size: 16 }),
      line("set at the foot and running", 50, 560, { width: 140, size: 16 }),
    ]);
    const right = para([line("on and on in the body.", 210, 60, { width: 140 })]);
    const r = run([[left, pq, right]]);
    expect(r.blocks).toHaveLength(3);
  });

  it("does not run a one-line title over a chart on into the next page (should not fire)", () => {
    const title = para([line("Figure 24 A topic of the survey", 50, 60, { page: 0, width: 200 })]);
    const labels = para(col(0, 50, 90, 528, 7), { small: true });
    const r = run([
      [title, labels],
      [para([line("on the rest of the text.", 50, 60, { page: 1, width: 300 })])],
    ]);
    expect(r.rules["W-640"]).toBeUndefined();
    expect(r.blocks).toHaveLength(3);
  });

  it("does not join past a pull quote after a full stop (should not fire)", () => {
    const left = para([
      ...col(0, 50, 60, 516),
      line("and so it ended there.", 50, 528, { width: 140 }),
    ]);
    const pq = quote(0, 210, 60, "beside the column.”");
    const right = para([line("ze piece of a word.", 210, 120, { width: 140 })]);
    const r = run([[left, pq, right]]);
    expect(r.rules["W-640"]).toBeUndefined();
    expect(r.blocks).toHaveLength(3);
  });

  it("joins past a box in small type below the paragraph, in its column", () => {
    const left = para([
      ...col(0, 50, 60, 396),
      line("and the work of the team went", 50, 408, { width: 140 }),
    ]);
    const box = para(col(0, 50, 430, 528, 8), { small: true });
    const right = para([line("on with no pause at all.", 210, 60, { width: 140 })]);
    const r = run([[left, box, right]]);
    expect(r.rules["W-640"]).toBe(1);
    expect(r.blocks).toEqual([left, box]);
  });
});

describe("W-641 a page of pictures only does not end the paragraph (WP-AF)", () => {
  it("joins over a page with a picture and no text (should fire)", () => {
    const r = run(
      [
        [endingPage(0, "and so we walked on towards the")],
        [],
        [para([line("river, which was cold.", 50, 60, { page: 2, width: 300 })])],
      ],
      [{}, { pictured: true }],
    );
    expect(r.blocks).toHaveLength(1);
  });

  it("keeps a blank page as a break (should not fire)", () => {
    const r = run([
      [endingPage(0, "and so we walked on towards the")],
      [],
      [para([line("river, which was cold.", 50, 60, { page: 2, width: 300 })])],
    ]);
    expect(r.blocks).toHaveLength(2);
  });
});

describe("W-642 a running-over note is smaller than the text above it (WP-AF)", () => {
  const s = synthStats();
  const small = (t: string) => ({ c: t, s: { size: 8, right: 350 } });
  it("keeps a column in the page's own small type as body (should fire)", () => {
    // An article set a little under the book's body size: every line is small type. The
    // first column's top is not the rest of a note from the last page.
    const title = stack([{ c: "A title across the page", s: { size: 12, right: 350 } }], {
      y: 100,
    });
    const colA = stack([small(words(25)), small(words(25)), small("and the column goes on")], {
      y: 140,
      lp: 10,
    });
    const colB = stack([small("with the text of the"), small(words(25)), small("article")], {
      y: 140,
      lp: 10,
    });
    const regions = [
      { ...region(title), kind: "band" as const },
      { ...region(colA), band: 1 },
      { ...region(colB), band: 1, column: 1 },
    ];
    const z = findNoteZone(0, regions, s, { previousNoteOpen: true });
    expect(z.notes).toHaveLength(0);
  });

  it("still continues a note in smaller type under body text (should not fire)", () => {
    const body = stack([
      { c: words(60), s: { right: 350 } },
      { c: words(60), s: { right: 350 } },
      { c: "ends here.", s: {} },
    ]);
    const notes = stack([small("well as thoughts. Now in this sense")], { y: 160, lp: 10 });
    const z = findNoteZone(0, [region([...body, ...notes])], s, { previousNoteOpen: true });
    expect(z.notes).toHaveLength(1);
  });
});
