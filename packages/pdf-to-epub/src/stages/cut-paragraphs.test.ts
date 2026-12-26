// Paragraphs that came out in pieces (W-1900 to W-1908).
import { describe, expect, it } from "vitest";
import { line as noteLine } from "../../test/lines.ts";
import * as stream from "../../test/stream.ts";
import { full, type Item, region, short, stack, stats, words } from "../../test/synthetic-lines.ts";
import type { Block, Line, ListBlock, PageZones } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { inlineText, joinPages } from "./s12-joins.ts";
import { resolveHyphens } from "./s13-hyphenation.ts";
import { linkFootnotes } from "./s15-footnotes.ts";

const zonesOf = (...regions: Line[][]): PageZones => ({
  pageIndex: 0,
  regions: regions.map((lines) => region(lines)),
  notes: [],
  continuesNote: false,
});

/** The items stacked as one text, cut into two regions before item `at`. */
const cut = (items: Item[], at: number, lp = 12): PageZones => {
  const lines = stack(items, { lp });
  return zonesOf(lines.slice(0, at), lines.slice(at));
};
const texts = (zones: PageZones) =>
  buildParagraphs(zones, stats()).map((p) => p.lines.map((l) => l.text).join(" / "));

describe("W-1900 a paragraph cut between two regions", () => {
  const two = [full(words(60)), full(words(60))];

  it("joins the line below that goes on in lower case", () => {
    expect(texts(cut([...two, short("goes on here.")], 2))).toHaveLength(1);
  });

  it("joins a name or a script without case under two lines set to one edge", () => {
    expect(texts(cut([...two, short("Vienna in the spring.")], 2))).toHaveLength(1);
    expect(texts(cut([...two, short("हिन्दी में लिखा")], 2))).toHaveLength(1);
  });

  it("keeps a new start apart (should not fire)", () => {
    const apart = (items: Item[], at = 2, lp = 12) =>
      expect(texts(cut(items, at, lp)).length).toBeGreaterThan(1);
    // The sentence ended.
    apart([full(words(60)), full(`${words(56)} end.`), short("goes on here.")]);
    // The line had room for the next word.
    apart([full(words(60)), short("a short line"), short("goes on here.")]);
    // An item, a numbered head, another size.
    apart([...two, short("• goes on here")]);
    apart([...two, short("4.2 Results")]);
    apart([...two, short("goes on here.", { size: 14 })]);
    // One line over a capital: a head over its text.
    apart([full(words(60)), short("Vienna in the spring.")], 1);
  });

  it("leaves a gloss, a label and a table's rows apart (should not fire)", () => {
    const apart = (items: Item[], at: number) =>
      expect(texts(cut(items, at)).length).toBeGreaterThan(1);
    apart([...two, short("the.acc man sees")], 2);
    apart([{ c: "Max V NP", s: { x: 50, right: 350 } }, short("likes")], 1);
    apart([full(words(60)), full(`${words(56)} 1.0`), short("6 Vienna 2014")], 2);
  });

  it("leaves a title in display type to the headings, which count its pieces (should not fire)", () => {
    const title = [full(words(40), { size: 18 }), full(words(40), { size: 18 })];
    const zones = cut([...title, short("goes on here", { size: 18 })], 2, 20);
    expect(texts(zones).length).toBeGreaterThan(1);
  });

  it("keeps a paragraph's space (should not fire)", () => {
    const lines = stack([...two, short("goes on here.", { y: 150 })]);
    expect(texts(zonesOf(lines.slice(0, 2), lines.slice(2)))).toHaveLength(2);
  });
});

describe("W-1902 a list item whose text returns to the margin", () => {
  it("keeps the item's second line with it", () => {
    const lines = stack([
      full(words(60)),
      short("ends here."),
      { c: `- ${words(50)}`, s: { x: 70, right: 350 } },
      short("goes on at the margin."),
    ]);
    expect(texts(zonesOf(lines)).at(-1)).toMatch(/^- .*margin\.$/);
  });

  it("is no verse, however short its second line is", () => {
    const lines = stack([
      full(words(60)),
      short("ends here."),
      { c: `1. ${words(50)}`, s: { x: 70, right: 350 } },
      short("goes on here;"),
      { c: `2. ${words(48)}`, s: { x: 70, right: 350 } },
      short("goes on there;"),
    ]);
    const made = buildParagraphs(zonesOf(lines), stats());
    expect(made.map((p) => [p.kind, p.lines.length])).toEqual([
      ["prose", 2],
      ["prose", 2],
      ["prose", 2],
    ]);
  });

  it("keeps the short lines after a word broken at the end of its first line", () => {
    const lines = stack([
      { c: `[12] ${words(48)} condi-`, s: { x: 50, right: 350 } },
      { c: "tion and the regularity of it,", s: { x: 64, right: 235 } },
      { c: "Preprint.", s: { x: 64, right: 104 } },
      { c: `[13] ${words(50)}`, s: { x: 50, right: 350 } },
      { c: "di Laurea in the year 2022.", s: { x: 64, right: 220 } },
    ]);
    expect(texts(zonesOf(lines))[0]).toMatch(/condi- \/ tion .* \/ Preprint\.$/);
  });

  it("leaves the lines of a numbered example and of an index apart (should not fire)", () => {
    const two = (text: string) => {
      const item = { c: text, s: { x: 50, right: 350 } };
      const lines = stack([item, { c: "me gone to the office", s: { x: 110, right: 345 } }]);
      return texts(zonesOf([...lines, ...stack([full(words(60)), short("end.")], { y: 124 })]));
    };
    expect(two("(13) moi allé au bureau")[0]).not.toContain("office");
    expect(two("- health and care, 55, 64")[0]).not.toContain("office");
  });

  it("leaves an item of the level below, marked with a letter o (should not fire)", () => {
    const item = { c: `- ${words(50)}`, s: { x: 70, right: 350 } };
    const after = (text: string) =>
      texts(zonesOf(stack([full(words(60)), short("ends here."), item, short(text)]))).at(-1);
    expect(after("o Improve the service.")).not.toMatch(/^- /);
    expect(after("o caminho de volta.")).toMatch(/^- .*volta\.$/);
  });

  it("leaves a numbered head over its text (should not fire)", () => {
    const lines = stack([
      { c: "III. RESULTS", s: { x: 140 } },
      full(words(60)),
      full(words(60)),
      short("ends here."),
    ]);
    expect(texts(zonesOf(lines))[0]).toBe("III. RESULTS");
  });
});

describe("W-1903 loosely set lines in a script without case", () => {
  const lines = (step: number, last: string) => {
    const heb = "אבגדה וזחטי כלמנס עפצקר שתאבג דהוזח טיכלמ נסעפצ קרשתא בגדהו";
    return stack([full(heb), full(heb), full(heb), full(heb), short(last)], { lp: step });
  };

  it("keeps a paragraph whole at the region's own wider step", () => {
    expect(texts(zonesOf(lines(18, "בגדהו זחטיכ.")))).toHaveLength(1);
  });

  it("keeps a heading over the text apart (should not fire)", () => {
    const heb = "אבגדה וזחטי כלמנס עפצקר שתאבג דהוזח טיכלמ נסעפצ קרשתא בגדהו";
    const items = [short("כלמנס עפצקר"), full(heb), full(heb), full(heb), short("בגדהו.")];
    expect(texts(zonesOf(stack(items, { lp: 18 })))[0]).toBe("כלמנס עפצקר");
  });

  it("still parts an entry of a list (should not fire)", () => {
    expect(texts(zonesOf(lines(18, "• בגדהו זחטיכ."))).length).toBeGreaterThan(1);
  });

  it("parts an entry lettered in the script, and a line that starts far from the one above", () => {
    expect(texts(zonesOf(lines(18, "ב. בגדהו זחטיכ."))).length).toBeGreaterThan(1);
    const heb = "אבגדה וזחטי כלמנס עפצקר שתאבג דהוזח טיכלמ נסעפצ קרשתא בגדהו";
    const far = short("בגדהו זחטיכ.", { x: 200 });
    const all = texts(
      zonesOf(stack([full(heb), full(heb), full(heb), full(heb), far], { lp: 18 })),
    );
    expect(all.at(-1)).toBe("בגדהו זחטיכ.");
  });

  it("parts a name and an office set to the far side under a letter (should not fire)", () => {
    const heb = "אבגדה וזחטי כלמנס עפצקר שתאבג דהוזח טיכלמ נסעפצ קרשתא בגדהו";
    const far = (c: string, x: number): Item => ({ c, s: { x, right: 350 } });
    const letter = [full(heb), full(heb), full(heb), full(heb), short("בגדהו זחטיכ.")];
    const all = texts(
      zonesOf(stack([...letter, far("אבגדה וזחטי", 280), far("כלמנס עפצקר שתא", 255)], { lp: 18 })),
    );
    expect(all.slice(-2)).toEqual(["אבגדה וזחטי", "כלמנס עפצקר שתא"]);
  });
});

describe("W-1901 a sentence that visibly runs over a page", () => {
  const { line, para } = stream;
  const FULL = "a line of words that runs all the way across the measure of text";
  const page = (n: number, y: number, last: string, width = 300, x = 50) =>
    para([line(FULL, x, y, { page: n, width: 300 }), line(last, x, y + 12, { page: n, width })]);
  const run = (a: Block, b: Block) =>
    joinPages({
      pages: [a, b].map((block, index) => ({ index, label: `${index + 1}`, blocks: [block] })),
      stats: stream.stats(),
      targets: [],
    }).blocks;
  const next = (first: string, y = 60) =>
    para([
      line(first, 50, y, { page: 1, width: 300 }),
      line(FULL, 50, y + 12, { page: 1, width: 300 }),
    ]);

  it("joins though the page ends early", () => {
    expect(
      run(page(0, 100, "and so we walked on towards the"), next("river, which was cold")),
    ).toHaveLength(1);
  });

  it("keeps apart a line with room, a sentence's end, a capital and an item (should not fire)", () => {
    const the = "and so we walked on towards the";
    expect(run(page(0, 100, the, 140), next("river, which was cold"))).toHaveLength(2);
    expect(run(page(0, 100, "and so we walked on."), next("River, which was cold"))).toHaveLength(
      2,
    );
    expect(run(page(0, 100, the), next("River, which was cold"))).toHaveLength(2);
    expect(run(page(0, 100, the), next("b) river, which was cold"))).toHaveLength(2);
  });
});

describe("W-1901 beside another half", () => {
  it("does not join past text below that also goes on in lower case (should not fire)", () => {
    const { line, para } = stream;
    const two = (a: string, b: string, x: number, y: number) =>
      para([line(a, x, y, { width: 200 }), line(b, x, y + 12, { width: 200 })]);
    const p = two("a line of words across the column", "and so we walked on towards the", 50, 100);
    const n = two("river, which was cold and deep", "and wide, as it is in spring.", 300, 60);
    const other = two("bridge that the old men built", "when they were still young.", 50, 400);
    const run = (blocks: Block[]) =>
      joinPages({ pages: [{ index: 0, blocks }], stats: stream.stats(), targets: [] }).blocks;
    expect(run([p, n])).toHaveLength(1);
    const again = two(
      "a line of words across the column",
      "and so we walked on towards the",
      50,
      100,
    );
    const next = two("river, which was cold and deep", "and wide, as it is in spring.", 300, 60);
    expect(run([again, next, other])).toHaveLength(3);
  });
});

describe("W-1901 beside a table's cells", () => {
  it("does not join past a line right below or above (should not fire)", () => {
    const { line, para } = stream;
    const two = (a: string, b: string, x: number, y: number) =>
      para([line(a, x, y, { width: 200 }), line(b, x, y + 12, { width: 200 })]);
    const run = (...blocks: Block[]) =>
      joinPages({ pages: [{ index: 0, blocks }], stats: stream.stats(), targets: [] }).blocks;
    const p = () =>
      two("a line of words across the column", "and so we walked on towards the", 50, 100);
    const n = () => two("river, which was cold and deep", "and wide, as it is in spring.", 300, 72);
    expect(run(p(), n())).toHaveLength(1);
    const below = para([line("Danube before the rain came down", 50, 124, { width: 200 })]);
    expect(run(p(), below, n())).toHaveLength(3);
    const above = para([line("They all swam across the", 300, 60, { width: 200 })]);
    expect(run(p(), above, n())).toHaveLength(3);
  });

  it("does not run over into an address (should not fire)", () => {
    const { line, para } = stream;
    const two = (a: string, b: string, x: number, y: number) =>
      para([line(a, x, y, { width: 200 }), line(b, x, y + 12, { width: 200 })]);
    const run = (next: string) =>
      joinPages({
        pages: [
          {
            index: 0,
            blocks: [
              two("a line of words across the column", "and so we walked on towards the", 50, 100),
              two(next, "and wide, as it is in spring.", 300, 72),
            ],
          },
        ],
        stats: stream.stats(),
        targets: [],
      }).blocks;
    expect(run("river, which was cold and deep")).toHaveLength(1);
    expect(run("www.example.org/letters")).toHaveLength(2);
    expect(run("https://example.org/letters")).toHaveLength(2);
  });
});

describe("W-1904 notes set in columns", () => {
  const entry = (x: number, y: number, text: string) => noteLine(text, x, y, { pageIndex: 0 });
  const zone = {
    pageIndex: 0,
    lines: [
      entry(50, 500, "1. Adams B, Clarke D. On the"),
      entry(50, 510, "breeding of finches. Birds."),
      entry(300, 500, "2. Evans F, Green H. On the"),
      entry(300, 510, "feeding of finches. Birds."),
      entry(300, 520, "2019;12:4."),
    ],
  };
  const out = () =>
    linkFootnotes({
      blocks: [
        { kind: "paragraph", id: "p", pageIndex: 0, content: [{ kind: "text", text: "A." }] },
      ],
      zones: [zone],
    }).blocks.slice(1);

  it("keeps each entry of the second column in one piece, with its printed number", () => {
    expect(out().map((b) => (b.kind === "paragraph" ? b.lines?.length : 0))).toEqual([2, 3]);
    expect(JSON.stringify(out())).toContain('"2. "');
  });

  it("takes a gap between columns that each count one by one", () => {
    const column = (x: number, first: number) =>
      [0, 1, 2].flatMap((i) => [
        entry(x, 500 + 20 * i, `${first + i}. Adams B. On`),
        entry(x, 510 + 20 * i, "breeding of finches. Birds."),
      ]);
    const sizes = (first: number) =>
      linkFootnotes({
        blocks: [],
        zones: [{ pageIndex: 0, lines: [...column(50, 1), ...column(300, first)] }],
      }).blocks.map((b) => (b.kind === "paragraph" ? b.lines?.length : 0));
    expect(sizes(29)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(sizes(1)).not.toEqual([2, 2, 2, 2, 2, 2]);
  });

  it('opens no note at a wrapped "p. 305" in a column, unless a sentence ended before it', () => {
    const sizes = (end: string) =>
      linkFootnotes({
        blocks: [],
        zones: [
          {
            pageIndex: 0,
            lines: [
              entry(50, 500, "1. Adams B, Clarke D. On the"),
              entry(50, 510, "breeding of finches. Birds."),
              entry(300, 500, `2. Described in Evans 2009${end}`),
              entry(300, 510, "p. 305, plate 5; Green 1989."),
            ],
          },
        ],
      }).blocks.map((b) => (b.kind === "paragraph" ? b.lines?.length : 0));
    expect(sizes(",")).toEqual([2, 2]);
    expect(sizes(".")).toEqual([2, 1, 1]);
  });

  it("measures centred and right-to-left lines in each column by itself", () => {
    const sizes = (lines: Line[]) =>
      linkFootnotes({ blocks: [], zones: [{ pageIndex: 0, lines }] }).blocks.map((b) =>
        b.kind === "paragraph" ? b.lines?.length : 0,
      );
    // W-2177: lines centred on the middle of their own column.
    const mid = (middle: number, y: number, text: string) => {
      const l = entry(0, y, text);
      return entry(middle - l.box.width / 2, y, text);
    };
    const names = (middle: number, first: number) =>
      ["A Department of Skin, in Town", "An Institute", "A Hospital on the Hill"].map((t, i) =>
        mid(middle, 500 + 11 * i, `${first + i}. ${t}`),
      );
    expect(sizes([...names(150, 1), ...names(450, 4)])).toEqual([1, 1, 1, 1, 1, 1]);
    // W-2179: lines that open at the right edge of their own column.
    const right = (edge: number, y: number, text: string): Line => {
      const l = entry(0, y, text);
      return { ...entry(edge - l.box.width, y, text), dir: "rtl" };
    };
    const hebrew = (edge: number, first: number) => [
      right(edge, 500, `${first}. שם המחבר ושם הספר שיצא`),
      right(edge, 510, "לאור בעיר"),
      right(edge, 520, `${first + 1}. שם המחבר ושם הספר שיצא`),
      right(edge, 530, "לאור"),
    ];
    expect(sizes([...hebrew(250, 1), ...hebrew(500, 3)])).toEqual([2, 2, 2, 2]);
  });

  it("leaves columns whose numbers do not count on (should not fire)", () => {
    const far = zone.lines.map((l) =>
      l.text.startsWith("2.") ? entry(300, 500, "64. Evans F, Green H. On the") : l,
    );
    const blocks = linkFootnotes({ blocks: [], zones: [{ ...zone, lines: far }] }).blocks;
    expect(blocks.map((b) => (b.kind === "paragraph" ? b.lines?.length : 0))).not.toEqual([2, 3]);
  });
});

describe("W-1901 the notes of a page that a paragraph runs over to past a figure", () => {
  it("links the reference on that page, not the same mark on the page before", () => {
    const { line } = stream;
    const text = (t: string, sup = false) => ({
      kind: "text" as const,
      text: t,
      ...(sup ? { style: { sup } } : {}),
    });
    const p = {
      kind: "paragraph" as const,
      id: "p",
      pageIndex: 0,
      content: [
        text("They walked on"),
        text("1", true),
        text(" along the river and all of them went on towards the old bridge"),
        text("1", true),
        text(" of the town."),
      ],
      lines: [
        line("They walked on1 along the river and all of them went on towards", 50, 500, {
          page: 0,
          width: 300,
        }),
        line("the old bridge1 of the town.", 50, 300, { page: 1, width: 300 }),
      ],
    };
    const zone = { pageIndex: 1, lines: [noteLine("1 A stone one.", 50, 700, { pageIndex: 1 })] };
    const blocks = linkFootnotes({ blocks: [p], zones: [zone] }).blocks;
    expect(blocks.map((b) => b.kind)).toContain("note");
    const content = blocks[0]?.kind === "paragraph" ? blocks[0].content : [];
    expect(content[1]).toEqual(text("1", true));
    expect(content[3]).not.toEqual(text("1", true));
  });
});

describe("W-1901 beside a line that a picture took in", () => {
  it("does not join past it (should not fire)", () => {
    const { line, para } = stream;
    const two = (a: string, b: string, x: number, y: number) =>
      para([line(a, x, y, { width: 200 }), line(b, x, y + 12, { width: 200 })]);
    const run = (drawn: Line[]) =>
      joinPages({
        pages: [
          {
            index: 0,
            blocks: [
              two("a line of words across the column", "and so we walked on towards the", 50, 100),
              two("river, which was cold and deep", "and wide, as it is in spring.", 300, 72),
            ],
            drawn,
          },
        ],
        stats: stream.stats(),
        targets: [],
      }).blocks;
    expect(run([line("a label in the picture", 300, 20, { width: 200 })])).toHaveLength(1);
    expect(run([line("bridge, and from there down to the", 300, 60, { width: 200 })])).toHaveLength(
      2,
    );
  });
});

describe("W-1901 a list's last item that runs over a page", () => {
  const { line, para } = stream;
  const run = (last: string, first: string, x = 50, column = 300) => {
    const lines = [
      line("— Who doubts that in the times to come, when the", 62, 88, { width: 288 }),
      line(last, 50, 100, { width: 300 }),
    ];
    const list: Block = {
      kind: "list",
      id: "p1-b1",
      pageIndex: 0,
      box: { x: 50, y: 88, width: column, height: 22 },
      lines,
      items: [{ marker: "—", content: para(lines).content, lines }],
    } as Block;
    const n = para([
      line(first, x, 60, { page: 1, width: 300 }),
      line("of my deeds comes to light, he who writes it", 50, 72, { page: 1, width: 300 }),
    ]);
    return joinPages({
      pages: [list, n].map((block, index) => ({ index, label: `${index + 1}`, blocks: [block] })),
      stats: stream.stats(),
      targets: [],
    }).blocks;
  };

  it("goes on with the item, its line-end hyphen taken out", () => {
    const blocks = run("true and faith-", "ful history of my famous adventures");
    expect(blocks).toHaveLength(1);
    resolveHyphens(blocks);
    const item = (blocks[0] as ListBlock).items[0];
    expect(inlineText(item?.content ?? [])).toContain("true and faithful history");
  });

  it("goes on over a page that it fills", () => {
    const lines = [
      line("— Who doubts that in the times to come, when the", 62, 88, { width: 288 }),
      line("true and faith-", 50, 100, { width: 300 }),
    ];
    const box = { x: 50, y: 60, width: 300, height: 22 };
    const items = [{ marker: "—", content: para(lines).content, lines }];
    const list = { kind: "list", id: "p1-b1", pageIndex: 0, box, lines, items } as Block;
    const page = (n: number, a: string, b: string) => ({
      ...para([line(a, 50, 60, { page: n, width: 300 }), line(b, 50, 72, { page: n, width: 300 })]),
      box,
    });
    const { blocks } = joinPages({
      pages: [
        list,
        page(1, "ful history of my deeds", "comes to light, he who writes"),
        page(2, "it will not", "fail to say"),
      ].map((block, index) => ({ index, label: `${index + 1}`, blocks: [block] })),
      stats: stream.stats(),
      targets: [],
    });
    expect(blocks).toHaveLength(1);
  });

  it("goes on in a word closed by a dash or a quote", () => {
    expect(run("said the se-", "cond— that there are rare")).toHaveLength(1);
    expect(run("said the se-", "cond” and went away")).toHaveLength(1);
  });

  it("links a note of an item that comes after the page's marker in the item before", () => {
    const text = (t: string, sup = false) => ({
      kind: "text" as const,
      text: t,
      ...(sup ? { style: { sup } } : {}),
    });
    const page = { kind: "page" as const, pageIndex: 1, label: "2" };
    const list = {
      kind: "list",
      id: "p1-b1",
      pageIndex: 0,
      lines: [line("5. One goes", 50, 100, { page: 0 }), line("on.", 50, 60, { page: 1 })],
      items: [
        { marker: "5.", content: [text("One goes "), page, text("on.")] },
        { marker: "6.", content: [text("Two stands"), text("20", true)] },
      ],
    } as unknown as Block;
    const zone = { pageIndex: 1, lines: [noteLine("20 A source.", 50, 700, { pageIndex: 1 })] };
    const { blocks } = linkFootnotes({ blocks: [list], zones: [zone] });
    expect(blocks.map((b) => b.kind)).toContain("note");
  });

  it("does not after a sentence's end, or into a capital (should not fire)", () => {
    expect(run("true history.", "ful history of my famous adventures")).toHaveLength(2);
    // In a wider column the line is not full, so W-2086 does not join a capital either.
    const wider = (first: string) => run("true and faith-", first, 50, 340);
    expect(wider("ful history of my famous adventures")).toHaveLength(1);
    expect(wider("Ful history of my famous adventures")).toHaveLength(2);
  });
});

describe("W-1901 after a quotation in smaller type that ran over", () => {
  it("joins the text of the book past the next page's head", () => {
    const { line, para } = stream;
    const two = (a: string, b: string, y: number, page: number, size = 12) =>
      para([
        line(a, 50, y, { page, width: 300, size }),
        line(b, 50, y + 12, { page, width: 300, size }),
      ]);
    const run = (end: string) => {
      const pages = [
        [
          two(
            "she told us that they had all gone",
            "down to the river and then to the",
            588,
            0,
            10,
          ),
        ],
        [
          two("PART TWO: THE FIELD WORK AND ITS", "RESULTS IN THE TOWN", 36, 1, 7),
          two("old bridge, where the others were", end, 60, 1, 10),
          two("They spoke of it for a long time,", "and then it was late.", 300, 1),
          two("All of this shows how the families", "of the town were bound to the", 588, 1),
        ],
        [
          two("PART TWO: THE FIELD WORK AND ITS", "RESULTS IN THE TOWN", 36, 2, 7),
          two("land around it, as we have seen in", "the chapter before this one.", 60, 2),
        ],
      ];
      return joinPages({
        pages: pages.map((blocks, index) => ({ index, label: `${index + 1}`, blocks })),
        stats: stream.stats(),
        targets: [],
      }).blocks.map((b) => (b.kind === "paragraph" ? inlineText(b.content) : ""));
    };
    for (const end of ["waiting for them.", "waiting for them [laughs]"])
      expect(run(end).some((t) => t.includes("bound to the land around it"))).toBe(true);
  });
});

describe("W-1901 a quotation closed by a bracket at a page's end", () => {
  it("does not run on into the next page's own text (should not fire)", () => {
    const { line, para } = stream;
    const two = (a: string, b: string, y: number, page: number, size = 12) =>
      para([
        line(a, 50, y, { page, width: 300, size }),
        line(b, 50, y + 12, { page, width: 300, size }),
      ]);
    const pages = [
      [
        two(
          "The wheel was hung from a thread and",
          "given to the goddess by a woman of the",
          588,
          0,
        ),
      ],
      [
        two("Fig. 2 A wheel of clay found in the", "north of the town in the old wall", 36, 1, 10),
        two("town, who had used it for many years,", "as the poem on its foot tells us.", 60, 1),
        two(
          "a wheel of purple stone, inlaid with",
          "gold, is given to you [my emphasis]",
          588,
          1,
          10,
        ),
      ],
      [two("It is hard to say what the wheel was", "and what it was used for in the town.", 60, 2)],
    ];
    const texts = joinPages({
      pages: pages.map((blocks, index) => ({ index, label: `${index + 1}`, blocks })),
      stats: stream.stats({ bodySize: 12 }),
      targets: [],
    }).blocks.map((b) => (b.kind === "paragraph" ? inlineText(b.content) : ""));
    expect(texts).toHaveLength(4);
    expect(texts[3]).toMatch(/^It is hard/);
  });
});

describe("W-1901 a joined paragraph that still stops in mid-sentence", () => {
  const { line, para } = stream;
  const two = (a: string, b: string, y: number, page: number, size = 12) =>
    para([
      line(a, 50, y, { page, width: 300, size }),
      line(b, 50, y + 12, { page, width: 300, size }),
    ]);
  const opens = (end: string) => {
    const note = two(
      "The library of the institute holds",
      "books on the law of all states.",
      612,
      0,
      9,
    );
    const pages: Block[][] = [
      [two("The treaty meant a turn for the old", "rule, for with it the state had", 588, 0)],
      [
        two("not only turned down the claim of the", end, 60, 1),
        para([
          line("“even below the step of a full treaty.”", 50, 100, {
            page: 1,
            width: 300,
            size: 12,
          }),
        ]),
      ],
    ];
    pages[0]?.push(note);
    return joinPages({
      pages: pages.map((blocks, index) => ({ index, label: `${index + 1}`, blocks })),
      stats: stream.stats({ bodySize: 12 }),
      targets: [],
    }).blocks.map((b) => (b.kind === "paragraph" ? inlineText(b.content).slice(0, 11) : ""));
  };

  it("stands next to the text that may be its rest, after the blocks it was joined over", () => {
    expect(opens("others but said that a state might")).toEqual([
      "The library",
      "The treaty ",
      "“even below",
    ]);
  });

  it("stands after a box that fills a column of its own between its two parts", () => {
    const at = (x: number, y: number, size: number, ...texts: string[]) =>
      para(texts.map((t, i) => line(t, x, y + 12 * i, { width: 140, size })));
    const blocks: Block[] = [
      at(50, 588, 12, "Iron from the red mud", "pays off when the power"),
      at(210, 60, 9, "Common in the trade: the", "arc melts scrap for new use."),
      at(370, 60, 12, "comes from the wind, and", "this could be for the"),
      at(370, 100, 12, "“steel trade” of more use."),
    ];
    const joined = joinPages({
      pages: [{ index: 0, label: "1", blocks }],
      stats: stream.stats({ bodySize: 12 }),
      targets: [],
    }).blocks.map((b) => (b.kind === "paragraph" ? inlineText(b.content).slice(0, 9) : ""));
    expect(joined).toEqual(["Common in", "Iron from", "“steel tr"]);
  });

  it("stays before them when its sentence is whole (should not fire)", () => {
    // A note's number after the stop hides it.
    for (const end of ["others but said that it was wrong.", "others (which was all wrong.)12"])
      expect(opens(end)).toEqual(["The treaty ", "The library", "“even below"]);
  });
});

describe("W-1901 where the lines are no halves of one sentence (should not fire)", () => {
  const { line, para } = stream;
  const at = (x: number, y: number, page: number, ...texts: string[]) =>
    para(texts.map((t, i) => line(t, x, y + 12 * i, { page, width: 200 })));
  const joins = (pages: Block[][]) => {
    const out = joinPages({
      pages: pages.map((blocks, index) => ({ index, label: `${index + 1}`, blocks })),
      stats: stream.stats(),
      targets: [],
    });
    return out.joins.crossPage + out.joins.crossColumn;
  };

  it("does not go up past a head set over both columns", () => {
    const run = (width: number) =>
      joins([
        [
          para([line("Grids That Last", 50, 300, { width, size: 16 })]),
          at(
            50,
            330,
            0,
            "The project looks for ways to run",
            "a grid well, and its goal is to ensure",
          ),
          at(300, 60, 0, "will give the ships more freedom", "to choose where the power is from."),
        ],
      ]);
    expect(run(150)).toBe(1);
    expect(run(300)).toBe(0);
  });

  it("does not go on in a right column when the left one opens in mid-sentence", () => {
    const run = (left: string) =>
      joins([
        [
          at(
            50,
            300,
            0,
            "To measure the effect of the loss of",
            "the gene, a trace of the mass is",
          ),
        ],
        [
          at(300, 60, 1, "parable loss was seen in the other", "strain, as the figure shows."),
          at(50, 400, 1, left, "gene, as was said in the first part."),
        ],
      ]);
    expect(run("Highly selective loss was seen for the")).toBe(1);
    expect(run("highly selective for the product of the")).toBe(0);
  });

  it("does not take a chart's number and label for running text", () => {
    const run = (width: number) =>
      joins([
        [
          para([
            line("0 and", 50, 300, { width }),
            line("d Analysis of the echoes of the radar", 50, 312, { width: 200 }),
          ]),
        ],
        [at(50, 60, 1, "a wind over the sea and the land", "in the year of the test.")],
      ]);
    expect(run(200)).toBe(1);
    expect(run(20)).toBe(0);
  });

  it("does not go on over text below from a sentence that a note's number ends", () => {
    const run = (stop: string) => {
      const col = (x: number, ...texts: string[]) =>
        para(texts.map((t, i) => line(t, x, 60 + 12 * i, { width: 140 })));
      const p = col(50, "help those who cannot", "buy it, so that it grows");
      p.content = [
        { kind: "text", text: `help those who cannot buy it, so that it grows${stop}` },
        { kind: "text", text: "81", style: { sup: true } },
      ];
      const next = col(210, "relief and justice, as", "they had asked for.");
      const head = para([line("Thanks", 50, 124, { width: 60 })]);
      const wide = para([line("a line of words across the page", 50, 138, { width: 300 })]);
      return joins([[p, next, head, wide]]);
    };
    expect(run("")).toBe(1);
    expect(run(".")).toBe(0);
  });
});
