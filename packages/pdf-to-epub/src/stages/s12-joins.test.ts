import { describe, expect, it } from "vitest";
import { candidate, line, para, show, stats } from "../../test/stream.ts";
import type { Block, FigureBlock, Line, NoteBlock, ParagraphBlock } from "../types.ts";
import { joinPages } from "./s12-joins.ts";
import { resolveHyphens } from "./s13-hyphenation.ts";

const FULL = "a line of words that runs all the way across the measure of text"; // 300 pt wide
const full = (page: number, y: number, text = FULL) => line(text, 50, y, { page, width: 300 });

/** A page whose one paragraph fills the text block and ends with `last`. */
function endingPage(page: number, last: string, lastWidth = 300): ParagraphBlock {
  const lines: Line[] = [line(FULL, 65, 60, { page, width: 285 })];
  for (let y = 72; y < 528; y += 12) lines.push(full(page, y));
  lines.push(line(last, 50, 528, { page, width: lastWidth }));
  return para(lines, { indented: true });
}

/** A paragraph at the top of a page, starting with `first`. */
function startingPage(page: number, first: string, x = 50): ParagraphBlock {
  return para([line(first, x, 60, { page, width: 300 - (x - 50) }), full(page, 72)], {
    indented: x !== 50,
  });
}

const run = (pages: Block[][], targets = []) =>
  joinPages({
    pages: pages.map((blocks, index) => ({ index, label: String(index + 1), blocks })),
    stats: stats(),
    targets,
  });

describe("S12 cross-page joins (W-47…W-49)", () => {
  it("keeps a numbered Chinese section after a complete source line separate", () => {
    const result = run([
      [endingPage(0, "資料來源：年度統計。")],
      [startingPage(1, "（三）年度報告")],
    ]);
    expect(result.joins.crossPage).toBe(0);
  });
  it("keeps a mid-sentence parenthesis with the preceding Chinese text", () => {
    const result = run([[endingPage(0, "地方政府收到")], [startingPage(1, "（三）年度報告")]]);
    expect(result.joins.crossPage).toBe(1);
  });
  it.each([
    [true, 50, "Results for the second group", 0],
    [false, 50, "Results for the second group", 1],
    [true, 400, "Results for the second group", 1],
    [true, 50, "and continued along the road", 1],
  ] as const)("respects intervening table rows (%s, %i, %s)", (headerless, x, first, joins) => {
    const result = joinPages({
      pages: [
        {
          index: 0,
          blocks: [endingPage(0, "Values for the first group")],
          floats: [{ x, y: 540, width: 200, height: 40, headerless }],
        },
        { index: 1, blocks: [startingPage(1, first)] },
      ],
      stats: stats(),
    });
    expect(result.joins.crossPage).toBe(joins);
  });

  // Page 2 opens with an equation (y 60 to 90) and its text starts under it.
  it.each([
    ["in the column, right above the text", { x: 120, y: 60, width: 150, height: 30 }, 1],
    ["wider than the column", { x: 50, y: 60, width: 500, height: 30 }, 0],
    ["in the other column", { x: 380, y: 60, width: 150, height: 30 }, 0],
    ["below the text's first line", { x: 120, y: 200, width: 150, height: 30 }, 0],
  ])("an equation %s keeps its place at the top of a column, or not (W-2298)", (_, box, kept) => {
    const lines = [full(1, 100, "which is a function of the distance and of"), full(1, 112)];
    const result = joinPages({
      pages: [
        { index: 0, blocks: [endingPage(0, "and as was shown before we use")] },
        { index: 1, blocks: [para(lines)], equations: [box] },
      ],
      stats: stats(),
    });
    expect(result.rules["W-2298"] ?? 0).toBe(kept);
    if (kept) expect(result.joins.crossPage).toBe(0);
  });

  // The text block starts at y 60; page 2 goes on with the sentence there, or under a display.
  it.each([
    [
      "a display across both columns that came in two pieces",
      70,
      [
        { x: 60, y: 42, width: 140, height: 20 },
        { x: 203, y: 40, width: 300, height: 20 },
      ],
    ],
    ["an ornament in the page's head", 60, [{ x: 150, y: 8, width: 52, height: 18 }]],
  ])("a sentence runs on past %s (W-2298)", (_, y, equations) => {
    const lines = [0, 12, 24].map((down) =>
      line("given in the notes to this chapter, and so on", 50, y + down, { page: 1, width: 300 }),
    );
    const result = joinPages({
      pages: [
        { index: 0, blocks: [endingPage(0, "and the usual conventions for these are")] },
        { index: 1, blocks: [para(lines)], equations },
      ],
      stats: stats(),
    });
    expect(result.rules["W-2298"] ?? 0).toBe(0);
    expect(result.joins.crossPage).toBe(1);
  });

  it("joins a sentence that continues on the next page, with the page marker inside", () => {
    const r = run([
      [endingPage(0, "and so we walked on towards the")],
      [startingPage(1, "river, which was cold.")],
    ]);
    expect(r.blocks).toHaveLength(1);
    const text = show((r.blocks[0] as ParagraphBlock).content);
    expect(text).toMatch(/^\|0\|/);
    expect(text).toContain("towards the |1|river, which");
    expect(r.joins.crossPage).toBe(1);
  });

  it("joins after a full line ending a sentence when the next page starts lowercase", () => {
    const r = run([
      [endingPage(0, "it was all over, or so he said.")],
      [startingPage(1, "and then he left us there.")],
    ]);
    expect(r.blocks).toHaveLength(1);
  });

  it("does not join past a full stop into text of another size or width (W-2310)", () => {
    // A caption with a full last line at the page's foot, and the body text overleaf.
    const caption = (size: number) =>
      para(
        [full(0, 516), full(0, 528, "a caption that fills the line and ends.")].map((l) => ({
          ...l,
          size,
        })),
      );
    const next = startingPage(1, "improved consistency over the years.");
    expect(run([[caption(8)], [next]]).blocks).toHaveLength(2);
    expect(run([[caption(10)], [next]]).blocks).toHaveLength(1);
    // Text across the page under two columns, and the second column.
    const column = (x: number, y: number, width: number, first: string) =>
      para([
        line(first, x, y, { width }),
        line("words in a column", x, y + 12, { width }),
        line("that can be held to be responsible for them.", x, y + 24, { width }),
      ]);
    const first = column(50, 504, 300, "The programme funded this");
    const own = column(50, 504, 140, "The programme funded this");
    const second = column(210, 60, 140, "forecasts of rain, which are costly");
    expect(run([[first, second]]).joins.crossColumn).toBe(0);
    expect(run([[own, second]]).joins.crossColumn).toBe(1);
  });

  it("runs a sentence on past a list of abbreviations under a table, not from it (W-38)", () => {
    const p = endingPage(0, "and so we walked on towards the");
    p.lines = p.lines?.slice(0, -6);
    const small = (text: string, y: number) => line(text, 50, y, { page: 0, width: 300, size: 7 });
    const note = para([
      small("KO, knee osteoarthritis; GQ, global quality score; CS,", 516),
      small("content score; ES, engagement score; IR, interquartile range.", 528),
    ]);
    const label = para([small("Abbreviations", 500)]);
    const r = run([[p, label, note], [startingPage(1, "river, which was cold.")]]);
    const texts = r.blocks.map((b) => show((b as ParagraphBlock).content));
    expect(texts).toHaveLength(3);
    expect(texts[0]).toContain("river, which was cold.");
    expect(texts[2]).toMatch(/interquartile range\.$/);
  });

  it("keeps a sentence end before an indented paragraph apart", () => {
    const r = run([
      [endingPage(0, "It was over.", 60)],
      [startingPage(1, "The next day came.", 65)],
    ]);
    expect(r.blocks).toHaveLength(2);
  });

  it("does not join across a short page (W-49)", () => {
    const short = para([full(0, 60), line("and that was the end of the", 50, 72, { width: 140 })]);
    const r = run([[short], [startingPage(1, "chapter, or so it seemed.")]]);
    expect(r.blocks).toHaveLength(2);
    expect(r.rules["W-49"]).toBe(1);
  });

  it("does not join into a heading, or past an outline target at the page top (W-49)", () => {
    const h = candidate([line("CHAPTER TWO", 150, 60, { page: 1 })]);
    expect(run([[endingPage(0, "and so we walked to the")], [h]]).blocks).toHaveLength(2);
    const r = joinPages({
      pages: [
        { index: 0, blocks: [endingPage(0, "and so we walked to the")] },
        // W-920: a capital, so the target may start a new piece (a lower case run-on joins).
        // Changed in WP-AW: in a book that does not indent (W-960).
        { index: 1, blocks: [startingPage(1, "River, which was cold.")] },
      ],
      stats: stats({
        odd: { left: 50, right: 350, width: 300 },
        even: { left: 50, right: 350, width: 300 },
      }),
      targets: [{ pageIndex: 1, y: 50 }],
    });
    expect(r.blocks).toHaveLength(2);
  });

  it("runs on into a number past a link target, in a book with no indent (W-1898)", () => {
    const over = (last: string, first: string) =>
      joinPages({
        pages: [
          { index: 0, blocks: [endingPage(0, last)] },
          { index: 1, blocks: [startingPage(1, first)] },
        ],
        stats: stats({
          odd: { left: 50, right: 350, width: 300 },
          even: { left: 50, right: 350, width: 300 },
        }),
        targets: [{ pageIndex: 1, y: 50 }],
      }).blocks.length;
    expect(over("fell by a third between 2010/11 and", "2023/24, with the poorest hit")).toBe(1);
    expect(over("fell by a third between 2010/11 and", "2. the poorest were hit")).toBe(2);
    expect(over("fell by a third between 2010/11 and", "3 Results by region")).toBe(2);
    expect(over("fell by a third in those years.", "2023/24, with the poorest hit")).toBe(2);
  });

  it("does not run on past the mark that ends an article (W-1899)", () => {
    const ends = [endingPage(0, "and the team won the prize for it. ■")];
    const quote = startingPage(1, "“The new coat heals");
    quote.lines = quote.lines?.map((l) => ({ ...l, size: 1.4 * l.size }));
    expect(run([ends, [quote]]).blocks).toHaveLength(2);
    // An arrow to the next page can be mapped to the same character.
    expect(run([ends, [startingPage(1, "The coat heals")]]).blocks).toHaveLength(1);
    // In the next column of the same page it ends the article in any size.
    const columns = (last: string) => {
      const col = (x: number, to: number) => {
        const lines: Line[] = [];
        for (let y = 60; y <= to; y += 12)
          lines.push(line("Words in a column", x, y, { width: 140 }));
        return lines;
      };
      const left = para([...col(50, 516), line(last, 50, 528, { width: 140 })]);
      return run([[left, para(col(210, 300))]]).blocks.length;
    };
    expect(columns("they won for it. ■")).toBe(2);
    expect(columns("they won for the")).toBe(1);
  });

  it("joins over a full-page plate and over notes, placing them after the paragraph", () => {
    const note: NoteBlock = {
      kind: "note",
      id: "n1",
      pageIndex: 0,
      noteId: "n1",
      marker: "1",
      content: [{ kind: "text", text: "A note." }],
    };
    const plate: FigureBlock = {
      kind: "figure",
      id: "f1",
      pageIndex: 1,
      imageId: "i1",
      width: 1,
      alt: "",
      fullPage: true,
    };
    const r = run([
      [endingPage(0, "and so we walked to the"), note],
      [plate],
      [startingPage(2, "river, which was cold.")],
    ]);
    expect(r.blocks.map((b) => b.kind)).toEqual(["paragraph", "note", "figure"]);
    // The plate page has no text, so its marker goes just before the next page's.
    expect(show((r.blocks[0] as ParagraphBlock).content)).toContain("to the |1||2|river");
  });

  it("joins a lowercase accented continuation", () => {
    const r = run([
      [endingPage(0, "Il marchait vers la rivière et")],
      [startingPage(1, "écoutait le vent.")],
    ]);
    expect(r.blocks).toHaveLength(1);
  });

  it("does not join a dialogue boundary", () => {
    const r = run([
      [endingPage(0, "and they all cried “Stop”", 120)],
      [startingPage(1, "“Why?” she asked.")],
    ]);
    expect(r.blocks).toHaveLength(2);
  });

  it.each([
    ["the start of the", 240, "gases that", 1], // both end level over an empty foot: both are full
    ["the start of the", 240, "Gases that", 0], // no sentence is seen to go on
    ["the start of the", 360, "gases that", 1], // it runs over onto a longer column (W-1901)
    ["as it was in 1990", 240, "gases that", 1], // after a number only the level ends show it
    ["as it was in 1990", 360, "gases that", 0], // and here the first column is short
  ] as const)(
    "joins %s, columns ending at 240 and %i, before %s: %i (W-2084)",
    (last, end, first, joins) => {
      const column = (x: number, to: number, change: Record<number, string>) => {
        const lines: Line[] = [];
        for (let y = 60; y <= to; y += 12)
          lines.push(line(change[y] ?? "words in a column", x, y, { width: 140 }));
        return para(lines);
      };
      const r = run([[column(50, 240, { 240: last }), column(210, end, { 60: first })]]);
      expect(r.blocks).toHaveLength(2 - joins);
    },
  );

  it("joins the last column to the next column within a page", () => {
    const col = (x: number, from: number, to: number) => {
      const lines: Line[] = [];
      for (let y = from; y <= to; y += 12)
        lines.push(line("words in a column", x, y, { width: 140 }));
      return lines;
    };
    const leftLines = col(50, 60, 516);
    leftLines.push(line("continues into the", 50, 528, { width: 140 }));
    const left = para(leftLines);
    const right = para(col(210, 60, 300));
    const r = run([[left, right]]);
    expect(r.blocks).toHaveLength(1);
    expect(r.joins.crossColumn).toBe(1);
  });

  describe("entries of a list by author and year across columns (W-2320)", () => {
    const entry = (name: string, x: number, y: number, end = "doi:10.1/x", hang = 10) =>
      para([
        line(`${name}, A. B. (2011). A title`, x, y, { width: 140 }),
        line("that goes on to", x + hang, y + 12, { width: 100 }),
        line(end, x + hang, y + 24, { width: 60 }),
      ]);
    const list = (last: string, top: ParagraphBlock, hang = 10) => [
      entry("Adams", 50, 60, "doi:10.1/x", hang),
      entry("Banks", 50, 504, last, hang),
      top,
      entry("Evans", 210, 180, "doi:10.1/x", hang),
      entry("Floyd", 210, 216, "doi:10.1/x", hang),
    ];
    it("keeps the next entry apart after a web address (should fire)", () => {
      expect(run([list("doi:10.1/x", entry("Clark", 210, 60))]).joins.crossColumn).toBe(0);
    });
    it("joins the rest of an entry that opens with a capital after a stop (should fire)", () => {
      const rest = para([line("Hypertension 60, 163-171.", 220, 60, { width: 120 })]);
      const r = run([list("It ends here.", rest)]);
      expect(r.joins.crossColumn).toBe(1);
      expect(show((r.blocks[1] as ParagraphBlock).content)).toMatch(/ends here\. Hypertension/u);
    });
    it("joins an address that goes on after its dot with no space (should fire)", () => {
      const rest = para([line("en.pdf", 220, 60, { width: 40 })]);
      const r = run([list("https://example.org/a_report.", rest)]);
      expect(show((r.blocks[1] as ParagraphBlock).content)).toMatch(/a_report\.en\.pdf/u);
      expect(run([list("https://example.org/a-", rest)]).joins.crossColumn).toBe(0);
      const file = para([line("Annual_report_on_things", 220, 60, { width: 90 })]);
      const slash = run([list("https://example.org/other/", file)]);
      expect(show((slash.blocks[1] as ParagraphBlock).content)).toMatch(/other\/Annual_report/u);
    });
    it("leaves text at the edge, and a list with no hanging indent (should not fire)", () => {
      const text = para([line("Hypertension is common.", 210, 60, { width: 120 })]);
      expect(run([list("It ends here.", text)]).joins.crossColumn).toBe(0);
      const flush = para([line("Hypertension 60, 163-171.", 220, 60, { width: 120 })]);
      expect(run([list("It ends here.", flush, 0)]).joins.crossColumn).toBe(0);
    });
  });

  it("joins a list that stops at a comma above text across the page (W-2321)", () => {
    const build = (last: string, page = 0) => {
      const col = (x: number, first: string, end: string, page = 0) =>
        para([
          line(first, x, 48, { page, width: 140 }),
          line("words in a column", x, 60, { page, width: 140 }),
          line(end, x, 72, { page, width: 140 }),
        ]);
      const text = para([line(FULL, 50, 114, { width: 300 })]);
      const second = col(210, "Validation, Writing. BC: Resources,", "the end of it.", page);
      const first = col(50, "AB: Resources, Validation, Writing.", last);
      const r = page ? run([[first, text], [second]]) : run([[first, second, text]]);
      return r.joins.crossColumn + r.joins.crossPage;
    };
    expect(build("editing. SA: Investigation, Methodology,")).toBe(1);
    expect(build("editing. SA: Investigation, Methodology.")).toBe(0);
    expect(build("editing. SA: Investigation, Methodology,", 1)).toBe(0);
  });

  it("joins columns that end above text across the page (W-2252)", () => {
    const build = (
      second: string,
      wide: number,
      columns: number,
      rows = 3,
      end = "continues into the",
    ) => {
      const col = (x: number, first: string, last: string, rows = 3) =>
        para([
          ...(rows ? [line(first, x, 48, { width: 140 })] : []),
          ...[60, 72, 84]
            .slice(0, rows)
            .map((y) => line("words in a column", x, y, { width: 140 })),
          line(last, x, 96, { width: 140 }),
        ]);
      const cols = [
        col(50, "The first of them", end, rows),
        col(210, second, "the end of it."),
        col(370, "The last of them", "is here."),
      ].slice(0, columns);
      const head = para([line("Thanks", 50, wide, { width: 60 })]);
      const text = para([line(FULL, 50, wide + 14, { width: 300 })]);
      return run([[...cols, head, text]]).joins.crossColumn;
    };
    expect(build("next column of the band", 124, 2)).toBe(1);
    expect(build("next column of the band", 124, 3)).toBe(1);
    // Not when the column goes on with the text, when it stands far below, or when no sentence is
    // seen to run on.
    expect(build("next column of the band", 108, 2)).toBe(0);
    expect(build("next column of the band", 300, 2, 0)).toBe(0);
    // A paragraph's full line that stops in mid-sentence needs no text below it (W-1901).
    expect(build("next column of the band", 300, 2)).toBe(1);
    expect(build("Another column of the band", 124, 2)).toBe(0);
    // From a line alone only when it ends in a word, not from a chart's number.
    expect(build("next column of the band", 124, 2, 0)).toBe(1);
    expect(build("next column of the band", 124, 2, 0, "−10")).toBe(0);
    expect(build("next column of the band", 124, 2, 0, "Passive 8.00% = 4.32")).toBe(0);
  });

  it("puts the page marker before a word hyphenated across the page break (W-104)", () => {
    const blocks = run([
      [endingPage(0, "it was a beauti-")],
      [startingPage(1, "ful morning, and beautiful it stayed.")],
    ]).blocks;
    expect(show((blocks[0] as ParagraphBlock).content)).toContain("was a |1|beauti-^ful morning");
    resolveHyphens(blocks);
    expect(show((blocks[0] as ParagraphBlock).content)).toContain("was a |1|beautiful morning");
  });

  it("puts markers of pages with no text before the next page's marker, and keeps S9's", () => {
    const p2 = startingPage(2, "The next part begins.", 65);
    p2.content.unshift({ kind: "page", pageIndex: 2, label: "3" });
    const r = run([[endingPage(0, "The end.", 50)], [], [p2]]);
    expect(show((r.blocks[1] as ParagraphBlock).content)).toMatch(/^\|1\|\|2\|The next/);
  });
});

it("places trailing blank pages after all verse rows so a final licence stays on its page (W-104)", () => {
  const result = run([
    [
      {
        kind: "verse",
        id: "v",
        pageIndex: 0,
        rows: [[{ kind: "text", text: "Licence" }], [{ kind: "text", text: "Read terms" }]],
      },
    ],
    [],
  ]);
  const b = result.blocks[0];
  expect(b?.kind === "verse" && b.rows[1]?.at(-1)).toMatchObject({ kind: "page", pageIndex: 1 });
});

it("a paragraph that fills a column does not run on into a chart's title (W-1776)", () => {
  const right = (y: number, text: string) => line(text, 400, y, { page: 1, width: 300 });
  const lines: Line[] = [];
  for (let y = 60; y <= 528; y += 12) lines.push(right(y, y === 60 ? "and goes on here" : FULL));
  const r = run([
    [endingPage(0, "the lines of this paragraph run on")],
    [endingPage(1, "Another paragraph runs on without a stop"), para(lines)],
    [
      para([line("Rainfall by month", 50, 60, { page: 2, width: 200, size: 14 })]),
      startingPage(2, "Later text starts anew."),
    ],
  ]);
  const texts = r.blocks.map((b) => show((b as ParagraphBlock).content));
  expect(texts.some((t) => t.includes("and goes on here") && t.includes("without a stop"))).toBe(
    true,
  );
  expect(texts.some((t) => /^\|2\|Rainfall by month$/u.test(t))).toBe(true);
});

describe("W-640 captions and marked notes across a page turn", () => {
  function result({
    marked = true,
    table = true,
    offset = 2,
    indent = false,
    knownCaption = true,
    stop = false,
  } = {}) {
    const intro = para(
      [full(0, 250), full(0, 262, stop ? "The last series ended." : "The last series ran until")],
      { id: "intro" },
    );
    const label = line("A view of the harbour.", 50, 353);
    const cap = para([label], { id: "picture" });
    const title = line("Daily observations", 50, 380);
    const heading = para([title], { id: "table" });
    function note(letter: string, y: number) {
      const l = line(`${letter} One reading per station.`, 55, y);
      const mark = line(letter, 55, y - 2, { size: 6 }).runs[0] as Line["runs"][number];
      if (marked) mark.script = "sup";
      l.runs = [mark, ...line(" One reading per station.", 59, y).runs];
      return para([l], { id: letter });
    }
    const top = line("Second series", 50, 60, { page: 1 });
    const start = para(
      [line("1997 and resumed later.", indent ? 65 : 50, 175, { page: 1 }), full(1, 187)],
      { indented: indent },
    );
    return joinPages({
      stats: stats(),
      pages: [
        {
          index: 0,
          blocks: [intro, cap, heading, note("a", 460 + offset), note("b", 472 + offset)],
          floats: [
            { x: 50, y: 280, width: 300, height: 70, caption: knownCaption ? [label] : undefined },
            { x: 50, y: 380, width: 300, height: 80, table, caption: [title] },
          ],
        },
        {
          index: 1,
          blocks: [para([top], { id: "second" }), start],
          floats: [{ x: 50, y: 60, width: 300, height: 100, table: true, caption: [top] }],
        },
      ],
    });
  }
  it("keeps a caption below the picture and its neighbouring table notes after the joined paragraph", () => {
    const r = result();
    expect(r.rules["W-640"]).toBe(1);
    expect(r.blocks.map((b) => b.id)).toEqual(["intro", "picture", "table", "a", "b", "second"]);
    expect(show((r.blocks[0] as ParagraphBlock).content)).toContain(
      "ran until 1997 and resumed later.",
    );
    expect(show((r.blocks.at(-1) as ParagraphBlock).content)).toContain("|1|");
  });
  it.each([
    { marked: false },
    { offset: 18 },
    { knownCaption: false },
    { table: false },
    { indent: true },
    { stop: true },
  ])("keeps prose and paragraph boundaries intact for %o", (opts) => {
    const r = result(opts);
    expect(show((r.blocks[0] as ParagraphBlock).content)).not.toContain("1997");
  });
});

describe("W-2037 text set apart that runs on itself", () => {
  const small = (page: number, y: number, text = FULL) =>
    line(text, 50, y, { page, width: 300, size: 8 });
  /** A page filled by a box's text in small type, its last line `last`. */
  const box = (page: number, last: string) => {
    const lines: Line[] = [];
    for (let y = 60; y < 528; y += 12) lines.push(small(page, y));
    return para([...lines, small(page, 528, last)], { id: `box${page}` });
  };
  const texts = (r: ReturnType<typeof run>) =>
    r.blocks.map((b) => show((b as ParagraphBlock).content));

  it("joins the box's sentence, and then the text's own past the whole box", () => {
    const r = run([
      [endingPage(0, "and so we walked on towards the")],
      [box(1, "nobody had asked who the keeper of")],
      [
        para([small(2, 60, "the lamp had been."), small(2, 72, "It was put out.")], { id: "end" }),
        para([line("river, which was cold.", 50, 96, { page: 2, width: 300 }), full(2, 108)]),
      ],
    ]);
    const [text, aside, ...rest] = texts(r);
    expect(rest).toEqual([]);
    expect(text).toMatch(/towards the (\|2\|)?river, which/);
    expect(aside).toMatch(/the keeper of (\|2\|)?the lamp had been/);
  });

  it("goes on holding the text over a box that ends whole", () => {
    const r = run([
      [endingPage(0, "and so we walked on towards the")],
      [box(1, "nobody had asked who the keeper was.")],
      [startingPage(2, "river, which was cold.")],
    ]);
    expect(texts(r)).toHaveLength(2);
    expect(texts(r)[0]).toMatch(/towards the (\|2\|)?river, which/);
  });

  it("keeps two references apart at a page end though the first ends in no stop", () => {
    const r = run([
      [endingPage(0, "and so we walked on towards the")],
      [box(1, "Baker, A. (2016). Of lamps. Journal of Lamps, 94(5), 396–397. doi.org/10.24/BLT")],
      [
        para([small(2, 60, "Carter, B. (2013). Of keepers."), small(2, 72, "Lamp Press")], {
          id: "end",
        }),
        para([line("river, which was cold.", 50, 96, { page: 2, width: 300 }), full(2, 108)]),
      ],
    ]);
    const [text, first, second] = texts(r);
    expect(text).toMatch(/towards the (\|2\|)?river, which/);
    expect(first).toMatch(/BLT$/);
    expect(second).toMatch(/^(\|2\|)?Carter/);
  });

  it("takes a small letter that stands before each entry of a list for its bullet", () => {
    const r = run([
      [endingPage(0, "and so we walked on towards the")],
      [box(1, "that covers the plates and the pots on the table in the house")],
      [
        para([small(2, 60, "y Your own house"), small(2, 72, "y Some dry clay")], { id: "end" }),
        para([line("river, which was cold.", 50, 96, { page: 2, width: 300 }), full(2, 108)]),
      ],
    ]);
    expect(texts(r)[1]).toMatch(/in the house$/);
  });
});

describe("W-2299 body text over several blocks of small print", () => {
  const small = (y: number, text: string, page = 0) =>
    para([line(text, 50, y, { page, width: 300, size: 8 })], { id: `small${y}` });
  const body = (page: number, from: number, last: string) => {
    const lines: Line[] = [];
    for (let y = from; y < 500; y += 12) lines.push(full(page, y));
    return para([...lines, full(page, 504, last)], { id: "body" });
  };
  const foot = (page = 0) => [
    small(520, "The writer may be reached at the harbour office", page),
    small(528, "Printed by the harbour press, all copies numbered.", page),
  ];
  const go = (last: string, first: string) =>
    run([
      [body(0, 60, last), ...foot()],
      [para([full(1, 60, first), full(1, 72)], { id: "next" })],
    ]);
  const ids = (r: ReturnType<typeof run>) => r.blocks.map((b) => b.id);

  it("runs on past them, not they", () => {
    const r = go("and so we walked on towards the", "river, which was cold.");
    expect(ids(r)).toEqual(["body", "small520", "small528"]);
    expect(show((r.blocks[0] as ParagraphBlock).content)).toMatch(/towards the (\|\d\|)?river/);
  });

  it("runs on when it was itself joined to the page before", () => {
    const r = run([
      [endingPage(0, "and so we walked on towards the")],
      [body(1, 60, "river, which ran down to the"), ...foot(1)],
      [para([full(2, 60, "harbour, where the boats lay."), full(2, 72)], { id: "next" })],
    ]);
    expect(r.blocks).toHaveLength(3);
    expect(show((r.blocks[0] as ParagraphBlock).content)).toMatch(/down to the (\|\d\|)?harbour/);
  });

  it("does not run on into a capital: the small print may be a quotation that ends it", () => {
    const r = go("and so the writer says that the river is", "Moreover, it was cold.");
    expect(ids(r)).toEqual(["body", "small520", "small528", "next"]);
  });

  it("W-2371: runs on into a capital over a chart's short label", () => {
    const label = (text: string, width: number) =>
      para([line(text, 50, 520, { page: 0, width, size: 8 })], { id: "label" });
    const over = (l: Block) =>
      ids(
        run([
          [body(0, 60, "and so we asked for the view of the"), l, small(540, "Harbours 41 %")],
          [para([full(1, 60, "English, who had come first."), full(1, 72)], { id: "next" })],
        ]),
      );
    expect(over(label("agree in full", 60))).toEqual(["body", "label", "small540"]);
    // a quotation fills its line, or ends in a stop
    expect(over(label("The harbour was the first that any of us had seen", 300))).toContain("next");
    expect(over(label("They were cold.", 60))).toContain("next");
  });

  it("does not where it ends in a full stop", () => {
    expect(ids(go("and so we came to the river.", "It was cold."))).toContain("next");
  });
});
