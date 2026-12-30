import { describe, expect, it } from "vitest";
import { candidate, line, para, stats } from "../../test/stream.ts";
import type { Block, HeadingBlock, OutlineEntry, ParagraphBlock } from "../types.ts";
import {
  cleanNavLabel,
  inlinesText,
  isChapterPattern,
  junkEntryTitle,
  type NavEntry,
  settleHeadings,
  titleSimilarity,
  unspace,
} from "./s14-headings.ts";

const body = (page: number, y = 200, text = "Some ordinary words of the body text run on.") =>
  para([line(text, 50, y, { page, width: 300 }), line("and more of them.", 50, y + 12, { page })]);
const head = (text: string, page: number, y = 100, size = 14, bold = false) =>
  candidate([line(text, 150, y, { page, size, bold })]);
const entry = (
  title: string,
  pageIndex: number,
  y?: number,
  children: OutlineEntry[] = [],
): OutlineEntry => ({
  title,
  target: { pageIndex, y },
  children,
});
const run = (blocks: Block[], outline: OutlineEntry[] = []) =>
  settleHeadings({ blocks, outline, outlineUsable: outline.length > 0, stats: stats() });
const headings = (blocks: Block[]) => blocks.filter((b): b is HeadingBlock => b.kind === "heading");
const navShape = (nav: NavEntry[]): unknown =>
  nav.map((e) => [e.label, ...(e.children.length ? [navShape(e.children)] : [])]);

describe("S14 text helpers", () => {
  it("recognises chapter patterns (W-43) and not prose", () => {
    expect(isChapterPattern("Chapter 3")).toBe(true);
    expect(isChapterPattern("CHAPTER XII.")).toBe(true);
    expect(isChapterPattern("Part One: The Return")).toBe(true);
    expect(isChapterPattern("Epilogue")).toBe(true);
    expect(isChapterPattern("C H A P T E R I V")).toBe(true);
    expect(isChapterPattern("Part of the problem was")).toBe(false);
    expect(isChapterPattern("IV.", false)).toBe(false);
    expect(isChapterPattern("IV.", true)).toBe(true);
  });

  it("undoes letter-spacing and matches titles loosely", () => {
    expect(unspace("S E C T I O N I V")).toBe("SECTION IV");
    expect(unspace("PA RT I I")).toBe("PART II");
    // WP-M: kerned pairs left together, and words that are not letter-spaced.
    expect(unspace("CH AP TE R XII")).toBe("CHAPTER XII");
    expect(unspace("P R E F A C E")).toBe("PREFACE");
    expect(unspace("I N T R O D U C T I O N")).toBe("INTRODUCTION");
    expect(unspace("A Tale of Two Cities")).toBe("A Tale of Two Cities");
    expect(unspace("IN A BOX")).toBe("IN A BOX");
    expect(titleSimilarity("I Down the Rabbit-Hole", "Down the Rabbit-Hole")).toBeGreaterThan(0.8);
    expect(titleSimilarity("Chapter 1", "Chapter 2")).toBeLessThan(0.8);
    expect(cleanNavLabel("The Storm . . . . . 47")).toBe("The Storm");
    expect(cleanNavLabel("Chapter 12")).toBe("Chapter 12");
  });
});

describe("S14 headings from the outline (W-54, W-55, W-101)", () => {
  const numberedTitle = () => {
    const number = head("7", 3, 100, 24);
    const title = head("CROSSING RIVERS:", 3, 130, 12);
    return {
      ...title,
      label: number.content,
      lines: [...(number.lines ?? []), ...(title.lines ?? [])],
    };
  };

  it("keeps a numbered chapter and its subtitle together when the outline names both (W-706)", () => {
    const title = numberedTitle();
    const out = run(
      [head("Part One", 1), body(1), title, head("Bridges in the North", 3, 146, 12), body(3)],
      [entry("Part One", 1, 80, [entry("CROSSING RIVERS:Bridges in theNorth", 3, 90)])],
    );
    expect(out.rules["W-706"]).toBe(1);
    expect(out.blocks.find((b) => b.id === title.id)).toMatchObject({ kind: "heading" });
    expect(out.nav[0]?.children[0]?.target).toBe(title.id);
    expect(headings(out.blocks).map((b) => inlinesText(b.content))).toContain(
      "CROSSING RIVERS: Bridges in the North",
    );
  });

  it.each([
    ["CROSSING RIVERS:", 3, 146],
    ["CROSSING RIVERS: Bridges in the North", 4, 146],
    ["CROSSING RIVERS: Bridges in the North", 3, 200],
    ["CROSSING RIVERS: Bridges in the South", 3, 146],
  ] as const)(
    "does not attach a heading on title words alone (W-706, %s p%i y%i)",
    (name, page, y) => {
      const out = run(
        [numberedTitle(), head("Bridges in the North", 3, y, 12), body(3, 280)],
        [entry(name, page, 90)],
      );
      expect(out.rules["W-706"]).toBeUndefined();
    },
  );

  it("leaves a subtitle with its own bookmark as a separate heading (W-706)", () => {
    const out = run(
      [numberedTitle(), head("Bridges in the North", 3, 146, 12), body(3)],
      [
        entry("CROSSING RIVERS: Bridges in the North", 3, 90),
        entry("Bridges in the North", 3, 146),
      ],
    );
    expect(out.rules["W-706"]).toBeUndefined();
  });

  it("points the nav at a heading in the middle of a page, not the page top", () => {
    const first = body(3, 60);
    const h = head("The Storm", 3, 300);
    const r = run(
      [body(2), first, h, body(3, 330)],
      [entry("Prologue", 2, 50), entry("The Storm", 3, 0)],
    );
    expect(r.nav.map((e) => e.target)).toContain(h.id);
    expect(r.blocks.find((b) => b.id === h.id)).toMatchObject({
      kind: "heading",
      level: 1,
      source: "outline",
    });
  });

  it("leaves a caption an entry names by its title alone a caption (W-1267, WP-CR)", () => {
    const cap = (caption?: string) =>
      para([
        { ...line("Mean values of the samples taken", 50, 100, { page: 6 }), caption },
        { ...line("in the dry season.", 50, 112, { page: 6 }), caption },
      ]);
    const asCaption = cap("t1");
    const r = run(
      [body(5), asCaption, body(6, 300)],
      [entry("2. Mean values of the samples taken in the dry season", 6, 90)],
    );
    expect(headings(r.blocks)).toHaveLength(0);
    const plain = cap();
    const r2 = run(
      [body(5), plain, body(6, 300)],
      [entry("2. Mean values of the samples taken in the dry season", 6, 90)],
    );
    expect(headings(r2.blocks).map((h) => h.id)).toEqual([plain.id]);
  });

  it("anchors an entry with no matching heading at its target y", () => {
    const a = body(4, 60);
    const b = body(4, 300);
    const r = run(
      [a, b],
      [entry("Something else", 4, 305), entry("More", 4, undefined), entry("Again", 4, 61)],
    );
    expect(r.nav.map((e) => e.target)).toEqual([a.id, a.id, b.id]);
    expect(headings(r.blocks)).toHaveLength(0);
  });

  it("promotes a short paragraph that matches, and merges a label with its title (W-44)", () => {
    const label = head("CHAPTER III.", 10, 100, 14);
    const title = head("NON-EUCLIDEAN GEOMETRIES.", 10, 120, 11);
    const short = para([line("Introduction", 150, 100, { page: 5 })]);
    const r = run(
      [short, body(5), label, title, body(10)],
      [entry("Introduction.", 5, 90), entry("Chapter III: Non-Euclidean Geometries.", 10, 90)],
    );
    const hs = headings(r.blocks);
    expect(hs.map((h) => h.id)).toEqual([short.id, label.id]);
    expect(hs[1]?.label).toBeDefined();
    expect(r.nav.map((e) => e.label)).toEqual([
      "Introduction.",
      "Chapter III: Non-Euclidean Geometries.",
    ]);
  });

  it("lists a title the outline gives in two parts once (W-101, changed in X4 round)", () => {
    const t1 = head("Frankenstein;", 0, 100, 20);
    const t2 = head("or, the Modern Prometheus", 1, 100, 16);
    const ch = head("Letter 1", 3, 100);
    const blocks = [t1, t2, body(2), ch, body(3, 200)];
    const r = settleHeadings({
      blocks,
      outline: [
        entry("Frankenstein;", 0, 90),
        entry("or, the Modern Prometheus", 1, 90),
        entry("Letter 1", 3, 90),
      ],
      outlineUsable: true,
      stats: stats(),
      title: "Frankenstein; or, the Modern Prometheus",
    });
    expect(r.nav.map((e) => [e.label, e.target])).toEqual([
      ["Frankenstein; or, the Modern Prometheus", t1.id],
      ["Letter 1", ch.id],
    ]);
  });

  it("ranks levels below wrapper entries that match no heading", () => {
    const part = head("PART I.", 24, 100, 14);
    const chapter = head("CHAPTER I.", 24, 140, 12);
    const r = run(
      [body(23), part, chapter, body(24)],
      [entry("Main Matter.", 24, 40, [entry("Part I.", 24, 95, [entry("Chapter I.", 24, 135)])])],
    );
    expect(headings(r.blocks).map((h) => h.level)).toEqual([1, 2]);
    expect(navShape(r.nav)).toEqual([["Main Matter.", [["Part I.", [["Chapter I."]]]]]]);
    expect(r.chapterStarts).toEqual([part.id, chapter.id]);
  });

  it("keeps sibling subheads in mixed case beneath matching capitals (W-1580)", () => {
    const intro = head("1 OVERVIEW", 1, 100, 12, true);
    const first = head("Field observations", 1, 250, 12, true);
    const second = head("Measuring the samples", 2, 100, 12, true);
    const close = head("2 CONCLUSIONS", 2, 300, 12, true);
    const blocks = [
      intro,
      body(1),
      first,
      body(1, 280),
      second,
      body(2),
      close,
      body(2, 330),
      head("REFERENCES", 3, 100, 12, true),
      body(3),
    ];
    const outline = [
      entry("1 Overview", 1, 100),
      entry("2 Conclusions", 2, 300),
      entry("References", 3, 100),
    ];
    const result = run(blocks, outline);
    expect(
      headings(result.blocks)
        .slice(0, 4)
        .map((h) => [h.id, h.level]),
    ).toEqual([
      [intro.id, 1],
      [first.id, 2],
      [second.id, 2],
      [close.id, 1],
    ]);
    expect(result.nav[0]?.children.map((c) => c.target)).toEqual([first.id, second.id]);
    for (const other of [
      head("Figure 3 Results", 2, 100, 12, true),
      head("Measurements.", 2, 100, 12, true),
      head("Field observations", 2, 100, 12, true),
      head("Body size", 2, 100, 10, true),
    ]) {
      const control = run(
        blocks.map((b) => (b === second ? other : b)),
        outline,
      );
      expect(headings(control.blocks)).toHaveLength(3);
    }
  });

  it("finds chapters a partial outline missed through their style (W-55)", () => {
    const blocks: Block[] = [];
    const outline: OutlineEntry[] = [];
    const ids: string[] = [];
    for (let c = 0; c < 6; c++) {
      const h = head(`Chapter ${c + 1}`, 10 + 3 * c, 100, 16);
      ids.push(h.id);
      blocks.push(h, body(10 + 3 * c), body(11 + 3 * c, 60));
      if (c % 2 === 0) outline.push(entry(`Chapter ${c + 1}`, 10 + 3 * c, 90));
    }
    const oddOne = head("A Note on the Text", 30, 100, 12, true);
    blocks.push(oddOne, body(30));
    const r = run(blocks, outline);
    expect(r.nav.map((e) => e.target)).toEqual(ids);
    expect(r.rules["W-55"]).toBe(3);
    expect(r.blocks.find((b) => b.id === oddOne.id)).toMatchObject({
      kind: "paragraph",
      className: "heading-like",
    });
  });

  it("recovers a chapter when the outline names only a subsection on its page (W-55)", () => {
    const first = head("Chapter 1: The coast", 10, 100, 16, true);
    const chart = head("Annual and cumulated number of launches", 13, 75, 16, true);
    const second = head("Chapter 2: The harbour", 13, 100, 16, true);
    const subsection = head("The quay", 13, 300, 12, true);
    const afterSubsection = head("Chapter 4: After the subsection", 13, 500, 16, true);
    const third = head("Chapter 3: The river", 16, 100, 16, true);
    const duplicate = head("Chapter 3: The river", 16, 310, 16, true);
    const r = run(
      [
        first,
        body(10),
        chart,
        second,
        body(13),
        subsection,
        body(13, 400),
        afterSubsection,
        third,
        body(16),
        duplicate,
      ],
      [
        entry("Chapter 1: The coast", 10, 90, [entry("The quay", 13, 290)]),
        entry("Chapter 3: The river", 16, 90),
      ],
    );
    expect(navShape(r.nav)).toEqual([
      ["Chapter 1: The coast"],
      ["Chapter 2: The harbour", [["The quay"]]],
      ["Chapter 3: The river"],
    ]);
    expect(r.blocks.find((b) => b.id === chart.id)).toMatchObject({ kind: "paragraph" });
    expect(r.blocks.find((b) => b.id === second.id)).toMatchObject({ kind: "heading", level: 1 });
    expect(r.blocks.find((b) => b.id === afterSubsection.id)).toMatchObject({ kind: "paragraph" });
    expect(r.blocks.find((b) => b.id === duplicate.id)).toMatchObject({ kind: "paragraph" });
  });

  it("moves an entry that points backwards, with a warning", () => {
    const a = head("Alpha", 5);
    const b = head("Beta", 9);
    const r = run(
      [a, body(5), b, body(9), body(12)],
      [entry("Beta", 9, 90), entry("Alpha", 5, 90), entry("Gamma", 12)],
    );
    expect(r.nav.map((e) => e.label)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(r.warnings.join()).toContain("nav-reordered");
  });
});

describe("S14 headings by style (W-56, W-57)", () => {
  it("keeps a standalone mailbox in the text and a title mentioning it in the contents", () => {
    const mailbox = head("team+desk@example.org", 3, 130, 10, true);
    const title = head("Contact team@example.org", 4, 130, 10, true);
    const r = run([head("Features", 2, 100, 10, true), body(2), mailbox, body(3), title, body(4)]);
    expect(navShape(r.nav)).toEqual([["Features"], ["Contact team@example.org"]]);
    expect(r.blocks.find((b) => b.id === mailbox.id)).toMatchObject({
      kind: "paragraph",
      content: mailbox.content,
    });
    const tagged = settleHeadings({
      blocks: [{ ...mailbox, source: "tags" }, body(3)],
      tagged: true,
      outline: [],
      outlineUsable: false,
      stats: stats(),
    });
    expect(navShape(tagged.nav)).toEqual([["team+desk@example.org"]]);
  });

  it("keeps the numbered label when a matching bold description looks like another heading", () => {
    const section = (page: number) =>
      candidate([line(`Example ${page}`, 50, 90, { page, bold: true })], { align: undefined });
    const prose = (page: number, width: number) => [
      line("The team distributes the samples to everyone in the room", 50, 102, {
        page,
        bold: true,
        width,
      }),
      line("including the visitors", 50, 114, { page, bold: true }),
    ];
    const description = candidate(prose(4, 300), { align: undefined });
    const check = (width: number) =>
      run([
        section(3),
        para(prose(3, width)),
        body(3),
        section(4),
        description,
        body(4),
        section(5),
        body(5),
      ]);
    const r = check(300);
    expect(navShape(r.nav)).toEqual([["Example 3"], ["Example 4"], ["Example 5"]]);
    expect(r.blocks.find((b) => b.id === description.id)).toMatchObject({
      kind: "paragraph",
      content: description.content,
    });
    // A multi-line title in a different measure has no parallel paragraph.
    expect(check(150).nav.some((e) => e.target === description.id)).toBe(true);
  });

  it("makes 20 centred chapter headings h1 and the book title title-page text", () => {
    const blocks: Block[] = [head("A Long Book Title", 0, 200, 24), body(1)];
    for (let c = 0; c < 20; c++)
      blocks.push(head(`CHAPTER ${c + 1}`, 2 + 2 * c, 100, 14), body(2 + 2 * c));
    const r = run(blocks);
    const hs = headings(r.blocks);
    expect(hs).toHaveLength(20);
    expect(hs.every((h) => h.level === 1 && h.chapterStart)).toBe(true);
    expect(r.blocks[0]).toMatchObject({ kind: "paragraph", className: "title-page" });
    expect(r.chapterStarts).toHaveLength(20);
    expect(r.nav).toHaveLength(20);
  });

  it("makes parts h1 and chapters h2", () => {
    const blocks: Block[] = [];
    let page = 10;
    for (let p = 0; p < 3; p++) {
      blocks.push(head(`PART ${p + 1}`, page++, 100, 18));
      for (let c = 0; c < 10; c++)
        blocks.push(head(`The Title of Chapter ${p * 10 + c}`, page, 100, 14), body(page++));
    }
    const r = run(blocks);
    expect(new Set(headings(r.blocks).map((h) => `${h.level}`))).toEqual(new Set(["1", "2"]));
    expect(r.nav).toHaveLength(3);
    expect(r.nav[0]?.children).toHaveLength(10);
  });

  it("starts chapters at h2 under a rare part level (W-56 step 5)", () => {
    const blocks: Block[] = [];
    let page = 10;
    for (let p = 0; p < 2; p++) {
      blocks.push(head(`L I F E ${p}`, page++, 100, 18));
      for (let c = 0; c < 5; c++)
        blocks.push(head(`${["I", "II", "III", "IV", "V"][c]}.`, page, 100, 9), body(page++));
    }
    const r = run(blocks);
    expect(r.rules["W-56.5"]).toBe(1);
    expect(r.chapterStarts).toHaveLength(12);
  });

  it("keeps a one-off chapter pattern, and drops other one-off styles", () => {
    const blocks: Block[] = [
      head("Prologue", 8, 100, 20),
      body(8),
      head("Some Display Words", 12, 100, 17),
      body(12),
      head("Chapter 1", 14, 100, 14),
      body(14),
      head("Chapter 2", 16, 100, 14),
      body(16),
    ];
    const r = run(blocks);
    // (Changed in WP-AG, W-667) a prologue is the chapters' peer, not their parent.
    expect(headings(r.blocks).map((h) => [inlineFirst(h), h.level])).toEqual([
      ["Prologue", 1],
      ["Chapter 1", 1],
      ["Chapter 2", 1],
    ]);
    expect((r.blocks[2] as ParagraphBlock).className).toBe("heading-like");
  });

  it("merges a label and title into one heading labelled 'Chapter 3: The Storm'", () => {
    const blocks: Block[] = [];
    for (let c = 1; c <= 3; c++) {
      blocks.push(
        head(`Chapter ${c}`, c * 3, 100, 12),
        head(["The Calm", "The Wind", "The Storm"][c - 1] as string, c * 3, 116, 16),
        body(c * 3),
      );
    }
    const r = run(blocks);
    const hs = headings(r.blocks);
    expect(hs).toHaveLength(3);
    expect(hs[2]?.navLabel).toBe("Chapter 3: The Storm");
    expect(r.nav.map((e) => e.label).at(-1)).toBe("Chapter 3: The Storm");
  });

  it("falls back to short-page breaks before candidates when nothing ranks (W-57)", () => {
    const blocks: Block[] = [body(1), head("Only Once", 2), body(2)];
    const r = settleHeadings({
      blocks,
      outline: [],
      outlineUsable: false,
      stats: stats(),
      shortPages: new Set([1]),
    });
    expect(r.chapterStarts).toEqual([blocks[1]?.id]);
  });
});

describe("S14 nav nesting (W-101)", () => {
  it("never skips a level", () => {
    const blocks: Block[] = [head("Top", 3), body(3), head("Deep", 4), body(4)];
    const r = run(blocks, [entry("Top", 3, 90, [entry("Hidden", 3, undefined, [])])]);
    // "Deep" is not in the outline and has no outline style, so it is not in the nav.
    expect(navShape(r.nav)).toEqual([["Top", [["Hidden"]]]]);
    const r2 = settleHeadings({
      blocks: [
        { ...head("One", 1), level: 1, source: "tags" },
        { ...head("Three", 2), level: 3, source: "tags" },
      ],
      outline: [],
      outlineUsable: false,
      tagged: true,
      stats: stats(),
    });
    expect(navShape(r2.nav)).toEqual([["One", [["Three"]]]]);
    expect(r2.nav[0]?.children[0]?.level).toBe(2);
  });
});

function inlineFirst(h: HeadingBlock): string {
  const t = h.content[0];
  return t?.kind === "text" ? t.text : "";
}
describe("S14 numbered headings set as lists (W-118, paper round)", () => {
  it("matches a bookmark spelt another way to its heading (W-502)", () => {
    expect(titleSimilarity("Declaration d'interets", "Déclaration d’intérêts")).toBe(1);
    expect(titleSimilarity("Geld- und Kreditagrgregate", "GELD- UND KREDITAGGREGATE")).toBe(1);
    expect(titleSimilarity("Methods", "Method")).toBe(1);
    // Short words keep their letters; two slips are two words.
    expect(titleSimilarity("Part 1", "Part 2")).toBeLessThan(0.8);
    expect(titleSimilarity("Notes", "Notas")).toBeLessThan(0.8);
    expect(titleSimilarity("Conclusion", "Confusions")).toBeLessThan(0.8);
    const out = run(
      [head("Acknowledgments", 0), body(0), head("Déclaration d’intérêts", 1), body(1)],
      [entry("Acknowledgements", 0, 100), entry("Declaration d'interets", 1, 100)],
    );
    // Both heads are found; the contents keeps the bookmarks' own titles.
    expect(headings(out.blocks).map((b) => inlinesText(b.content))).toEqual([
      "Acknowledgments",
      "Déclaration d’intérêts",
    ]);
    expect(out.nav.map((e) => e.label)).toEqual(["Acknowledgements", "Declaration d'interets"]);
  });

  it("makes a bold one-item list with a section number a heading the outline can match", () => {
    const l = line("Local Differential Privacy", 50, 300, { page: 1, bold: true });
    const list: Block = {
      kind: "list",
      id: "l1",
      pageIndex: 1,
      box: l.box,
      lines: [l],
      ordered: true,
      items: [
        {
          marker: "A.",
          content: [{ kind: "text", text: "Local Differential Privacy", style: l.runs[0]?.style }],
        },
      ],
    } as Block;
    const out = run(
      [body(0), list, body(1, 320)],
      [entry("A. Local Differential Privacy", 1, 300)],
    );
    const h = headings(out.blocks);
    expect(h.map((b) => b.navLabel)).toEqual(["A. Local Differential Privacy"]);
  });

  it("leaves a numbered list item of plain sentences alone", () => {
    const l = line("Run the tests first.", 50, 300, { page: 1 });
    const list: Block = {
      kind: "list",
      id: "l2",
      pageIndex: 1,
      box: l.box,
      lines: [l],
      ordered: true,
      items: [{ marker: "1.", content: [{ kind: "text", text: "Run the tests first." }] }],
    } as Block;
    expect(headings(run([body(0), list]).blocks)).toHaveLength(0);
  });
});

const textOf = (b: { content: Array<{ kind: string; text?: string }> }) =>
  b.content.map((x) => (x.kind === "text" ? x.text : "")).join("");
const longPara = (first: string, page: number, y: number) =>
  para([
    line(first, 50, y, { page, width: 300 }),
    line("and more of them.", 50, y + 12, { page }),
    line("and more of them.", 50, y + 24, { page }),
    line("and more of them.", 50, y + 36, { page }),
  ]);

describe("S14 outline entries that land off a heading (WP-F round)", () => {
  it("takes a plain one-item numbered list the outline names as its heading", () => {
    const l = line("Materials and Methods", 50, 300, { page: 1 });
    const list: Block = {
      kind: "list",
      id: "l3",
      pageIndex: 1,
      box: l.box,
      lines: [l],
      ordered: true,
      items: [{ marker: "4.", content: [{ kind: "text", text: "Materials and Methods" }] }],
    } as Block;
    const out = run([body(0), list, body(1, 320)], [entry("Materials and Methods", 1, 300)]);
    expect(headings(out.blocks).map(textOf)).toEqual(["4. Materials and Methods"]);
  });

  it("takes a one-item list with a bracketed number the outline names (W-291)", () => {
    const l = line("(1) Strength of weak ties", 50, 300, { page: 1 });
    const list: Block = {
      kind: "list",
      id: "l4",
      pageIndex: 1,
      box: l.box,
      lines: [l],
      ordered: true,
      items: [{ marker: "(1)", content: [{ kind: "text", text: "Strength of weak ties" }] }],
    } as Block;
    const out = run([body(0), list, body(1, 320)], [entry("(1) Strength of weak ties", 1, 300)]);
    expect(headings(out.blocks).map(textOf)).toEqual(["(1) Strength of weak ties"]);
  });

  it("leaves a bracketed one-item list alone when no outline entry names it (W-291)", () => {
    const l = line("(1) Strength of weak ties", 50, 300, { page: 1 });
    const list: Block = {
      kind: "list",
      id: "l5",
      pageIndex: 1,
      box: l.box,
      lines: [l],
      ordered: true,
      items: [{ marker: "(1)", content: [{ kind: "text", text: "Strength of weak ties" }] }],
    } as Block;
    const out = run([body(0), list, body(1, 320)], [entry("Methods", 1, 600)]);
    expect(headings(out.blocks).map(textOf)).not.toContain("(1) Strength of weak ties");
  });

  it("cuts an unnumbered run-in head the outline names off its paragraph", () => {
    const p = longPara("Results: We have analysed the presence of the gene in all of it.", 1, 300);
    const out = run([body(0), p], [entry("Results", 1, 300)]);
    const h = headings(out.blocks);
    expect(h.map(textOf)).toEqual(["Results"]);
    const rest = out.blocks[out.blocks.indexOf(h[0] as Block) + 1] as ParagraphBlock;
    expect(textOf(rest).startsWith("We have analysed")).toBe(true);
  });

  it("does not cut a paragraph that only starts with the title's word", () => {
    const p = longPara("Results show that the gene is present in all of the samples.", 1, 300);
    expect(headings(run([body(0), p], [entry("Results", 1, 300)]).blocks)).toHaveLength(0);
  });

  it("anchors past a rule to the text after it", () => {
    const gap = {
      kind: "scene-gap",
      id: "g1",
      pageIndex: 1,
      box: { x: 50, y: 295, width: 300, height: 1 },
    } as Block;
    const after = body(1, 310);
    const out = run([body(0), gap, after], [entry("Nothing matches this at all", 1, 295)]);
    expect(JSON.stringify(out.nav)).toContain(`"${after.id}"`);
    expect(JSON.stringify(out.nav)).not.toContain('"g1"');
  });
});

const verse = (rows: string[], page: number, y: number): Block =>
  ({
    kind: "verse",
    id: `v${page}-${y}`,
    pageIndex: page,
    box: { x: 50, y, width: 300, height: 12 * rows.length },
    lines: rows.map((r, i) => line(r, 50, y + 12 * i, { page })),
    rows: rows.map((r) => [{ kind: "text", text: r }]),
  }) as Block;
const long = (page: number, y: number) =>
  para([
    line(
      "This paragraph runs on for long enough to be body text and not any kind of heading at all, with more than forty words in it so that the page it sits on is a page of text and never a title page, whatever else is on it.",
      50,
      y,
      { page, width: 300 },
    ),
  ]);

describe("S14 papers' outlines and styles (WP-S)", () => {
  it("ranks styles when the outline is the title and a list of figures", () => {
    const hs = [0, 1, 2].map((p) => head(`Section heading ${p + 1}`, p, 100));
    const out = run(
      hs.flatMap((h, p) => [h, body(p)]),
      [
        entry("Title", 0, 0),
        entry("Figure 1 The set-up of the experiment", 0, 300),
        entry("Figure 2 The results of the experiment", 1, 300),
        entry("TABLE_1", 2, 300),
      ],
    );
    expect(out.source).toBe("style");
    expect(out.rules["W-54.unnamed"]).toBe(1);
  });

  it("ranks styles when the outline names no sections", () => {
    const hs = [0, 1, 2].map((p) => head(`Section heading ${p + 1}`, p, 100));
    const out = run(
      hs.flatMap((h, p) => [h, body(p)]),
      [entry("Section_1", 0, 100), entry("Section_2", 1, 100), entry("Section_3", 2, 100)],
    );
    expect(out.source).toBe("style");
    // (Changed in WP-J) W-159 now leaves such ids out before W-54 judges the outline.
    expect(out.rules["W-159"]).toBe(3);
    expect(out.nav.map((e) => e.label)).toEqual(hs.map((h) => h.navLabel));
  });

  it("uses an outline that names its sections among many repeated entries", () => {
    const hs = [0, 1, 2].map((p) => head(`Section heading ${p + 1}`, p, 100));
    const bullets = [0, 1, 2].flatMap((p) => [entry("•", p, 300), entry("•", p, 320)]);
    const out = run(
      hs.flatMap((h, p) => [h, body(p)]),
      [...hs.map((h, p) => entry(h.navLabel ?? "", p, 100)), ...bullets],
    );
    expect(out.source).toBe("outline");
  });

  it("cuts a section and its first subsection out of one verse block", () => {
    const v = verse(["Methods", "Study design"], 1, 300);
    const out = run(
      [body(0), v, body(1, 340)],
      [entry("Methods", 1, 300, [entry("Study design", 1, 312)])],
    );
    expect(headings(out.blocks).map(textOf)).toEqual(["Methods", "Study design"]);
    expect(out.rules["W-54.cut"]).toBe(2);
  });

  it("cuts a heading row off the verse text below it", () => {
    const v = verse(
      ["Competing interest", "The authors declare", "no competing interests."],
      1,
      300,
    );
    const out = run([body(0), v], [entry("Competing interest", 1, 300)]);
    expect(headings(out.blocks).map(textOf)).toEqual(["Competing interest"]);
    expect((out.blocks.at(-1) as Block).kind).toBe("verse");
  });

  it("joins a heading set in two pieces", () => {
    const a = para([
      line("OBJECTIVE CHANGE AND SUBJECTIVE CHANGE", 50, 300, { page: 1, size: 12 }),
    ]);
    const b = para([line("FROM THE PERSPECTIVE OF STAFF", 50, 314, { page: 1, size: 12 })]);
    const out = run(
      [body(0), a, b, body(1, 340)],
      [entry("Objective Change and Subjective Change From the Perspective of Staff", 1, 300)],
    );
    expect(headings(out.blocks).map(textOf)).toEqual([
      "OBJECTIVE CHANGE AND SUBJECTIVE CHANGE FROM THE PERSPECTIVE OF STAFF",
    ]);
  });

  it("makes a paper's title above body text its heading, not title-page text", () => {
    const out = settleHeadings({
      blocks: [
        head("A Study of Things", 0, 60, 20),
        long(0, 200),
        head("Methods", 1, 100),
        body(1),
      ],
      outline: [entry("A Study of Things", 0, 60), entry("Methods", 1, 100)],
      outlineUsable: true,
      stats: stats(),
      title: "A Study of Things",
    });
    expect(headings(out.blocks).map(textOf)).toContain("A Study of Things");
  });

  it("does not spend heading levels on figure lettering or the opening page's display text", () => {
    const blocks: Block[] = [
      head("A Study of Things", 0, 40, 24),
      head("in Two Lines", 0, 66, 24),
      head("Ann Author, Bob Author", 0, 90, 16),
      head("Cy Author", 0, 106, 16),
      long(0, 200),
      head("A", 1, 60, 18, true),
      head("B", 1, 160, 18, true),
    ];
    for (const p of [1, 2, 3]) blocks.push(head(`Section ${p} title`, p, 300, 13), body(p, 320));
    for (const p of [1, 2, 3]) blocks.push(head(`Sub ${p} title`, p, 400, 11, true), body(p, 420));
    for (const p of [1, 2, 3])
      blocks.push(head(`Minor ${p} title`, p, 500, 10, true), body(p, 520));
    const out = run(blocks);
    const levels = Object.fromEntries(headings(out.blocks).map((h) => [textOf(h), h.level]));
    expect(levels).toEqual({
      "Section 1 title": 1,
      "Section 2 title": 1,
      "Section 3 title": 1,
      "Sub 1 title": 2,
      "Sub 2 title": 2,
      "Sub 3 title": 2,
      "Minor 1 title": 3,
      "Minor 2 title": 3,
      "Minor 3 title": 3,
    });
    expect(out.rules["W-56.lettering"]).toBe(2);
    // (Changed in WP-AL) W-766 joins "A Study of Things" and "in Two Lines": one title block
    // that still counts as its two pieces, so it stays W-56.front with the two author lines.
    expect(out.rules["W-766"]).toBe(1);
    expect(out.rules["W-56.front"]).toBe(3);
  });

  it("keeps a stack of small bold names as text, not headings (W-201)", () => {
    const blocks: Block[] = [
      long(0, 100),
      head("Ann Author", 0, 300, 8, true),
      head("Bob Author", 0, 312, 8, true),
      head("Cy Author", 0, 324, 8, true),
      body(0, 340),
    ];
    // The same small bold style heading text on three pages is a level.
    for (const p of [1, 2, 3]) blocks.push(head(`Note ${p} title`, p, 300, 8, true), body(p, 320));
    const out = run(blocks.slice(0, 5));
    expect(headings(out.blocks)).toEqual([]);
    const spread = run(blocks.slice(4));
    expect(headings(spread.blocks).map(textOf)).toEqual([
      "Note 1 title",
      "Note 2 title",
      "Note 3 title",
    ]);
  });

  it("promotes headings in the sections' style under one matched paper title (W-55)", () => {
    const sec = (text: string, p: number) => head(text, p, 100, 12, true);
    const late = sec("Author Contributions", 9);
    const out = settleHeadings({
      blocks: [
        head("A Study of Things", 0, 60, 20),
        long(0, 200),
        ...[6, 7, 8].flatMap((p) => [sec(`Section ${p}`, p), body(p)]),
        late,
        body(9),
      ],
      outline: [
        entry("A Study of Things", 0, 60, [
          entry("Section 6", 6, 100),
          entry("Section 7", 7, 100),
          entry("Section 8", 8, 100),
        ]),
      ],
      outlineUsable: true,
      stats: stats(),
      title: "A Study of Things",
    });
    expect(out.blocks.find((b) => b.id === late.id)).toMatchObject({ kind: "heading", level: 2 });
  });
});

describe("S14 outline entries that are not sections (WP-H round)", () => {
  it("leaves page and link-back entries out, and keeps their children", () => {
    const hs = [0, 1, 2].map((p) => head(`Section heading ${p + 1}`, p, 100));
    const out = run(
      hs.flatMap((h, p) => [h, body(p)]),
      [
        entry("Page 1", 0, 0, [entry("Section heading 1", 0, 100)]),
        entry("Go back to TOC", 0, 300),
        entry("_GoBack to pg. 1", 1, 300),
        entry("_Hlk225932304", 1, 320),
        entry("_heading=h.zddk2sof71xz", 1, 340),
        entry("Section heading 2", 1, 100),
        entry("Section heading 3", 2, 100),
      ],
    );
    expect(out.source).toBe("outline");
    expect(out.nav.map((e) => e.label)).toEqual(hs.map((h) => h.navLabel));
    expect(out.rules["W-54.link"]).toBe(5);
  });

  it("leaves out files, codes, placeholders and repeats; strips glued numbers (W-159)", () => {
    const hs = [0, 1, 2, 3].map((p) => head(`Section heading ${p + 1}`, p, 100));
    const out = run(
      hs.flatMap((h, p) => [h, body(p)]),
      [
        entry("Binder1.pdf", 0, 0, [
          entry("1Section heading 1", 0, 100),
          entry("2Section heading 2", 1, 100),
          entry("3Section heading 3", 2, 100),
          entry("4Section heading 4", 3, 100),
        ]),
        entry("HBA0841R001", 1, 300),
        entry("Section heading 3", 2, 100),
      ],
    );
    expect(out.source).toBe("outline");
    expect(out.nav.map((e) => e.label)).toEqual(hs.map((h) => h.navLabel));
    expect(out.nav.every((e) => e.level === 1)).toBe(true);
    expect(out.rules["W-159"]).toBe(3);
  });

  it("tells codes, files and placeholders from real titles (W-159)", () => {
    for (const t of [
      "Blank Page",
      "CIR8329-001",
      "OLE_LINK2",
      "190DC01A.JPG",
      "Bookmark 4",
      "Untitled",
      "Document",
      "Article",
      "Story",
    ])
      expect(junkEntryTitle(t)).toBe(true);
    for (const t of [
      "Covid-19",
      "Recommendations12",
      "Chapter 3",
      "1 Introduction",
      "第1章 序論",
      "Index",
      "Figures",
    ])
      expect(junkEntryTitle(t)).toBe(false);
  });

  it("leaves out address entries and cuts glued note references (W-440, W-442, WP-U)", () => {
    for (const t of ["https://www.example.org/plan", "www.example.gov/guide", "info@example.org"])
      expect(junkEntryTitle(t)).toBe(true);
    expect(junkEntryTitle("Web Resources")).toBe(false);
    expect(cleanNavLabel("Community Lifelines4F")).toBe("Community Lifelines");
    expect(cleanNavLabel("Access and Re-entry9F")).toBe("Access and Re-entry");
    expect(cleanNavLabel("Form 4F")).toBe("Form 4F");
  });

  it("drops an outline made of the PDF's links whole (W-440, WP-U)", () => {
    const hs = [0, 1, 2].map((p) => head(`Section heading ${p + 1}`, p, 100));
    const out = run(
      hs.flatMap((h, p) => [h, body(p)]),
      [
        entry("Section 2", 0),
        entry("https://www.example.org/a", 0),
        entry("1", 1),
        entry("https://www.example.org/b", 1),
        entry("www.example.org/c", 2),
        entry("Figure 3", 2),
      ],
    );
    expect(out.source).not.toBe("outline");
  });

  it("matches a head by its part before a colon, and either side of a bilingual entry (W-445, W-446, WP-U)", () => {
    const a = para([
      line("2.3 Empirical example: shifting frames in the context", 50, 100, { page: 1, size: 13 }),
    ]);
    const b = para([line("Editions", 50, 100, { page: 2, size: 13 })]);
    const out = run(
      [body(0), a, body(1, 200), b, body(2, 200)],
      [entry("Empirical example", 1, 95), entry("Editions / Ausgaben", 2, 95)],
    );
    expect(out.nav.map((e) => e.target)).toEqual([a.id, b.id]);
    expect(headings(out.blocks).map((h) => h.id)).toEqual([a.id, b.id]);
  });

  it("cuts a run-in head off a paragraph that opens with a quotation (W-447, WP-U)", () => {
    const p = para([
      line("SHARED PROCESS «The new building grew out of the research itself,» she", 50, 100, {
        page: 1,
      }),
      line("says, and the rest of the paragraph runs on.", 50, 112, { page: 1 }),
    ]);
    const out = run([body(0), body(1, 60), p, body(2)], [entry("SHARED PROCESS", 1, 95)]);
    const h = headings(out.blocks)[0];
    expect(h && inlinesText(h.content).trim()).toBe("SHARED PROCESS");
  });

  it("falls back to style headings when the whole outline is junk (W-159)", () => {
    const hs = [0, 1, 2].map((p) => head(`Section heading ${p + 1}`, p, 100));
    const out = run(
      hs.flatMap((h, p) => [h, body(p)]),
      [0, 1, 2].map((p) => entry(`rainbow_Page_00${p + 1}_Image_0001`, p, 0)),
    );
    expect(out.source).not.toBe("outline");
  });

  it("finds a heading up to two pages after a whole-page target (W-54, WP-F2)", () => {
    const a = head("1.1. Related Literature", 3, 300);
    const b = head("2. Model", 6, 100);
    const out = run(
      [0, 1, 2, 3, 4, 5, 6].flatMap((p) =>
        p === 3 ? [body(p, 100), a, body(p, 330)] : p === 6 ? [b, body(p)] : [body(p)],
      ),
      [entry("Related Literature", 1), entry("Model", 5)],
    );
    expect(out.nav.map((e) => e.target)).toEqual([a.id, b.id]);
  });

  it("gives no contents entry to a bookmark on a body paragraph", () => {
    const h = head("Summary", 0, 100);
    const p = longPara(
      "Dr Smith led the work on the new plant and the long survey that went with it.",
      1,
      300,
    );
    const out = run(
      [h, body(0), body(1), p],
      [entry("Summary", 0, 100), entry("Dr Smith led the work", 1, 300)],
    );
    expect(out.nav.map((e) => e.label)).toEqual(["Summary"]);
    expect(out.rules["W-54.body"]).toBe(1);
  });

  it("matches a title with a label the heading leaves out, and a letter-spaced heading", () => {
    const a = head("Training details", 1, 100);
    const b = head("CON CERNING HEREDI TARY PRINCI PALITIES", 2, 100);
    const out = run(
      [body(0), a, body(1, 130), b, body(2, 130)],
      [
        entry("Appendix A: Training details", 1, 100),
        entry("CONCERNING HEREDITARY PRINCIPALITIES", 2, 100),
      ],
    );
    expect(out.nav.map((e) => e.target)).toEqual([a.id, b.id]);
  });
});

describe("S14 outline entries that point short of their heading (W-230, WP-F3)", () => {
  it("leaves a later page's heading to the entry that points at that page", () => {
    // An abstract's "Methods" sub-entry points at page 0, where only a run-in "Methods:" is;
    // the section "Methods" on page 1 is its own entry's.
    const abs = longPara("Methods: We studied forty patients over two years in a trial.", 0, 300);
    const methods = head("Methods", 1, 100);
    const out = run(
      [abs, body(0, 400), methods, body(1, 120)],
      [entry("Abstract", 0, 0, [entry("Methods", 0, 0)]), entry("Methods", 1, 0)],
    );
    const top = out.nav.find((e) => e.label === "Methods");
    expect(top?.target).toBe(methods.id);
  });

  it("keeps two entries of one title and page at different heights (W-159 changed)", () => {
    const abs = longPara("Background: Some therapies have been found to be associated.", 0, 200);
    const back = head("Background", 0, 500);
    const out = run(
      [abs, back, body(0, 520)],
      [entry("Abstract", 0, 0, [entry("Background", 0, 0)]), entry("Background", 0, 495)],
    );
    // The section heading goes to the entry pointing at it, not the one at the page top.
    const top = out.nav.find((e) => e.label === "Background");
    expect(top?.target).toBe(back.id);
    expect(JSON.stringify(out.nav).match(/"Background"/g)).toHaveLength(2);
  });

  it("joins a heading in pieces with a superscript piece beside a row", () => {
    const a = head("Decrease in Pattern of", 1, 300, 12);
    const b = head("Dystroglycan in the Cortex of GAD67", 1, 313, 12);
    const sup = head("+/GFP", 1, 311, 8);
    const c = head("Offspring With Stress", 1, 328, 12);
    const title =
      "Decrease in Pattern of Dystroglycan in the Cortex of GAD67+/GFP Offspring With Stress";
    const out = run([body(0), a, b, sup, c, body(1, 360)], [entry(title, 1, 298)]);
    const h = headings(out.blocks);
    expect(h).toHaveLength(1);
    expect(textOf(h[0] as HeadingBlock)).toContain("Offspring With Stress");
  });

  it("joins a heading whose first rows were read as verse with the line below", () => {
    const rows = [
      line("Change in Basic Properties of", 50, 300, { page: 1 }),
      line("Spontaneous Inhibitory Signaling in", 50, 312, { page: 1 }),
    ];
    const verse = {
      kind: "verse",
      id: "v1",
      pageIndex: 1,
      box: rows[0]?.box,
      lines: rows,
      rows: rows.map((l) => [{ kind: "text", text: l.text }]),
    } as Block;
    const last = head("GAD67+/GFP Mice With Stress", 1, 324, 10);
    const title =
      "Change in Basic Properties of Spontaneous Inhibitory Signaling in GAD67+/GFP Mice With Stress";
    const out = run([body(0), verse, last, body(1, 360)], [entry(title, 1, 298)]);
    const h = headings(out.blocks);
    expect(h).toHaveLength(1);
    expect(textOf(h[0] as HeadingBlock)).toContain("Mice With Stress");
    expect(out.blocks.some((x) => x.kind === "verse")).toBe(false);
  });
});

describe("S14 a label heading takes its title from the block below (W-341, WP-P)", () => {
  const chapters = (title: (n: number) => Block) =>
    [0, 1, 2].flatMap((p) => [head(String(p + 1), p, 100, 20), title(p), long(p, 300)]);
  const names = ["one", "two", "three"];
  const outline = [0, 1, 2].map((p) =>
    entry(`${p + 1} · Introduction to the part ${names[p]}`, p, 100),
  );

  it("joins a verse block that is the rest of the entry's title", () => {
    const out = run(
      // The title in two lines, one word split ("INFRA STRUCTURES"), as S9 set it.
      chapters((p) => verse(["INTRO DUCTION TO", `THE PART ${names[p]?.toUpperCase()}`], p, 130)),
      outline,
    );
    const hs = headings(out.blocks);
    expect(hs.map((h) => textOf(h))).toEqual([
      "INTRO DUCTION TO THE PART ONE",
      "INTRO DUCTION TO THE PART TWO",
      "INTRO DUCTION TO THE PART THREE",
    ]);
    expect(out.blocks.some((b) => b.kind === "verse")).toBe(false);
    expect(out.rules["W-341"]).toBe(3);
  });

  it("joins the label above when the entry matched its title (W-502)", () => {
    const out = run(
      // The title too far below its label for W-44 to pair them.
      chapters((p) => head(`INTRODUCTION TO THE PART ${names[p]?.toUpperCase()}`, p, 200)),
      outline,
    );
    const hs = headings(out.blocks);
    expect(hs.map((h) => [inlinesText(h.label ?? []), textOf(h)])).toEqual([
      ["1", "INTRODUCTION TO THE PART ONE"],
      ["2", "INTRODUCTION TO THE PART TWO"],
      ["3", "INTRODUCTION TO THE PART THREE"],
    ]);
    expect(out.nav.map((e) => e.target)).toEqual(hs.map((h) => h.id));
  });

  it("leaves a block below that is not the entry's title", () => {
    const out = run(
      chapters((p) => verse(["Some other words", `here ${p}`], p, 130)),
      outline,
    );
    expect(out.rules["W-341"]).toBeUndefined();
    expect(out.blocks.filter((b) => b.kind === "verse")).toHaveLength(3);
  });
});

describe("S14 a head candidate that opens with the entry's title (W-540, WP-AA)", () => {
  const names = ["The Study", "Findings in brief", "Looking back"];
  it("takes a label-and-title head for the label's entry, which stands for its title's entry too", () => {
    const blocks = [0, 1, 2].flatMap((p) => [
      candidate([
        line(`Chapter ${p + 1}`, 50, 90, { page: p, size: 18 }),
        line(names[p] as string, 50, 115, { page: p, size: 18 }),
      ]),
      long(p, 300),
    ]);
    const out = run(
      blocks,
      [0, 1, 2].map((p) => entry(`Chapter ${p + 1}`, p, 80, [entry(names[p] as string, p, 110)])),
    );
    const hs = headings(out.blocks);
    expect(hs.map((h) => textOf(h))).toEqual(names.map((n, p) => `Chapter ${p + 1} ${n}`));
    expect(hs.every((h) => h.source === "outline")).toBe(true);
    expect(out.nav.map((e) => e.label)).toEqual(names.map((n, p) => `Chapter ${p + 1} ${n}`));
    expect(out.nav.every((e) => e.children.length === 0)).toBe(true);
    expect(out.nav.map((e) => e.target)).toEqual(hs.map((h) => h.id));
    expect(out.rules["W-2192"]).toBe(3);
  });

  it("takes a numbered head with an aside on its line, keeping the entry's words", () => {
    const blocks = [0, 1, 2].flatMap((p) => [
      candidate([line(`3.${p + 1} ${names[p]} version 1.${p}`, 50, 90, { page: p, size: 14 })]),
      long(p, 300),
    ]);
    const out = run(
      blocks,
      [0, 1, 2].map((p) => entry(names[p] as string, p, 80)),
    );
    const hs = headings(out.blocks);
    expect(hs).toHaveLength(3);
    expect(out.nav.map((e) => e.label)).toEqual(names);
    expect(out.nav.map((e) => e.target)).toEqual(hs.map((h) => h.id));
    expect(out.rules["W-540"]).toBe(3);
  });

  it("leaves a display paragraph whose first line is the title to the run-in cut", () => {
    const kinds = ["FEATURE", "REPORTAGE", "INTERVIEW"];
    const blocks = [0, 1, 2].flatMap((p) => [
      para([
        line(kinds[p] as string, 50, 90, { page: p, size: 22 }),
        line(`${names[p]} under the hills.`, 50, 118, { page: p, size: 22 }),
      ]),
      long(p, 300),
    ]);
    const out = run(
      blocks,
      [0, 1, 2].map((p) => entry(kinds[p] as string, p, 80)),
    );
    expect(headings(out.blocks).map((h) => textOf(h))).toEqual(kinds);
    expect(out.rules["W-540"]).toBeUndefined();
  });

  it("cuts a chapter head off the numbered section head S9 ran into it", () => {
    const blocks = [0, 1, 2].flatMap((p) => [
      candidate([
        line(`Chapter ${p + 1}`, 50, 90, { page: p, size: 18 }),
        line(`${p + 1}.1 ${names[p]}`, 50, 120, { page: p, size: 14 }),
      ]),
      long(p, 300),
    ]);
    const out = run(
      blocks,
      [0, 1, 2].map((p) =>
        entry(`Chapter ${p + 1}`, p, 80, [entry(`${p + 1}.1 ${names[p]}`, p, 110)]),
      ),
    );
    const hs = headings(out.blocks);
    expect(hs.map((h) => textOf(h))).toEqual(
      names.flatMap((n, p) => [`Chapter ${p + 1}`, `${p + 1}.1 ${n}`]),
    );
    expect(navShape(out.nav)).toEqual(
      names.map((n, p) => [`Chapter ${p + 1}`, [[`${p + 1}.1 ${n}`]]]),
    );
    expect(out.rules["W-540.cut"]).toBe(3);
  });

  it("matches a head printed without the label an entry gives before a space (W-541)", () => {
    const titles = ["人材の育成等", "教育及び研究の拠点", "専門的な機関の整備"];
    const blocks = [0, 1, 2].flatMap((p) => [head(titles[p] as string, p, 100, 24), long(p, 300)]);
    const out = run(
      blocks,
      [0, 1, 2].map((p) => entry(`第${p + 1}章 ${titles[p]}`, p, 90)),
    );
    const hs = headings(out.blocks);
    expect(hs.map((h) => textOf(h))).toEqual(titles);
    expect(out.nav.map((e) => e.target)).toEqual(hs.map((h) => h.id));
  });

  it("reads a magazine outline's page numbers off its entries (W-542)", () => {
    const titles = ["Weather station", "Doll house lights", "Desktop update"];
    const pages = [11, 23, 35];
    const blocks = pages.flatMap((p, k) => [head(titles[k] as string, p, 100, 24), long(p, 300)]);
    const outline = pages.map((p, k) => entry(`0${p + 1} ${titles[k]}`, p, 90));
    const out = run(blocks, outline);
    expect(out.nav.map((e) => e.label)).toEqual(titles);
    expect(out.nav.map((e) => e.target)).toEqual(headings(out.blocks).map((h) => h.id));
    // A section number on its own page, in a paper, is no page number: too few entries.
    const paper = run(blocks, outline.slice(0, 2));
    expect(paper.rules["W-542"]).toBeUndefined();
  });

  it("never takes a head that only shares a word or a letter with the entry", () => {
    const blocks = [0, 1, 2].flatMap((p) => [
      candidate([line(`${names[p]} again`, 50, 90, { page: p, size: 14 })]),
      long(p, 300),
    ]);
    const out = run(blocks, [
      entry("Study", 0, 80),
      entry("F", 1, 80),
      entry("Looking forward", 2, 80),
    ]);
    expect(out.rules["W-540"]).toBeUndefined();
  });
});

describe("W-1063 authors the outline names (new in WP-BB)", () => {
  const name = (text: string, page: number, y: number) =>
    para([line(text, 300, y, { page, italic: true })]);

  it("makes an outline entry of a chapter's authors a byline, out of the contents", () => {
    const title = head("Vagus nerve stimulation in pelvic pain", 10, 100, 16, true);
    const author = head("Ana Luiza das Chagas Nogueira", 10, 140, 10);
    const second = name("Lays Anorina Barbosa de Carvalho", 10, 155);
    const r = run(
      [body(9), title, author, second, body(10, 300)],
      [
        entry("Vagus nerve stimulation in pelvic pain", 10, 90, [
          entry("Ana Luiza das Chagas Nogueira", 10, 135),
          entry("Lays Anorina Barbosa de Carvalho", 10, 150),
        ]),
      ],
    );
    expect(headings(r.blocks).map((h) => h.id)).toEqual([title.id]);
    expect(navShape(r.nav)).toEqual([["Vagus nerve stimulation in pelvic pain"]]);
    expect(r.blocks.find((b) => b.id === author.id)).toMatchObject({
      kind: "paragraph",
      role: "byline",
    });
  });

  it("gives the entry to the printed title just above an author the outline names", () => {
    const title = para([line("Basters", 150, 100, { page: 30, size: 14 })]);
    const author = head("Mercia Kandukira", 30, 140, 10);
    const r = run([body(29), title, author, body(30, 300)], [entry("Mercia Kandukira", 30, 135)]);
    expect(headings(r.blocks).map((h) => inlinesText(h.content))).toEqual(["Basters"]);
    expect(r.nav.map((e) => [e.label, e.target])).toEqual([["Basters", title.id]]);
  });

  it("keeps a large section head that reads like a name as a heading", () => {
    const title = head("Editor Files and Formats", 21, 100, 16, true);
    const section = head("Shared Files", 21, 140, 14.7, true);
    const r = run(
      [body(20), title, section, head("Output Files", 22, 100, 14.7, true), body(22, 300)],
      [
        entry("Editor Files and Formats", 21, 90, [
          entry("Shared Files", 21, 135),
          entry("Output Files", 22, 95),
        ]),
      ],
    );
    expect(headings(r.blocks).map((h) => inlinesText(h.content))).toContain("Shared Files");
  });

  it("keeps a subtitle of common words as a heading", () => {
    const title = head("Emergency help and its history", 20, 100, 16, true);
    const sub = head("Ein Bericht", 20, 140, 10);
    const text = para([
      line("Es war ein langer Weg, und der bericht kam spät.", 50, 300, { page: 20 }),
    ]);
    const r = run(
      [body(19), title, sub, text],
      [entry("Emergency help and its history", 20, 90, [entry("Ein Bericht", 20, 135)])],
    );
    expect(headings(r.blocks).map((h) => h.id)).toEqual([title.id, sub.id]);
  });

  it("keeps a section heading in title case after the text", () => {
    const section = head("Historical Background", 12, 300, 10);
    const r = run(
      [body(11), body(12, 200), section, body(12, 400)],
      [entry("Historical Background", 12, 295)],
    );
    expect(headings(r.blocks).map((h) => h.id)).toEqual([section.id]);
  });
});

describe("W-1630 heading structure", () => {
  it("keeps numbered children under the active parent with identical typography", () => {
    const out = run(
      ["1 First", "1.1 One", "1.1.1 Detail", "1.2 Two", "2 Next", "1.3 Stale"].flatMap((t, i) => [
        head(t, i + 1),
        body(i + 1),
      ]),
    );
    expect(headings(out.blocks).map((h) => h.level)).toEqual([1, 2, 3, 2, 1, 1]);
    expect(out.nav[0]?.children.map((c) => c.label)).toEqual(["1.1 One", "1.2 Two"]);
  });

  it("takes the heads under a lowered section down with it (W-2038)", () => {
    // The sections are set larger than the chapter, whose type their own subheads share.
    const out = run(
      ["5. Boxes", "5.1. Funds", "Background", "5.2. Banks", "Findings", "6. End"].flatMap(
        (t, i) => [head(t, i + 1, 100, /^5\.\d/.test(t) ? 16 : 13, true), body(i + 1)],
      ),
    );
    const levels = headings(out.blocks).map((h) => h.level);
    const [chapter, funds, background, banks, findings] = levels as [
      number,
      number,
      number,
      number,
      number,
    ];
    expect([funds, banks]).toEqual([chapter + 1, chapter + 1]);
    expect([background, findings]).toEqual([chapter + 2, chapter + 2]);
  });

  it("leaves the next chapter where it was when a section goes down (W-2038, should not fire)", () => {
    const out = run(
      ["6. Results", "6.1. Beets", "6.2. Lettuce", "7. Findings", "7.1. Beets", "8. End"].flatMap(
        (t, i) => [head(t, i + 1, 100, /^6\.\d/.test(t) ? 16 : 13, true), body(i + 1)],
      ),
    );
    const [results, ...rest] = headings(out.blocks).map((h) => h.level) as [number, ...number[]];
    expect(rest).toEqual([results + 1, results + 1, results, results + 1, results]);
  });

  it("keeps centred equation fragments as text", () => {
    const fragments = ["1 0 0 0 t", "2 0 0 1 x"].map((t, i) => ({
      ...head(t, i + 1, 100, 10),
      align: "center" as const,
    }));
    const out = run([body(0), ...fragments, body(3)]);
    expect(headings(out.blocks)).toHaveLength(0);
    expect(out.blocks).toHaveLength(4);
  });
});

it("distinguishes repeated children in their own face from matching peers", () => {
  const blocks = ["Start", "Examples", "Test A", "Test B", "End"].flatMap((text, i) => {
    const h = head(text, i + 1, 100, 14, true);
    if (text.startsWith("Test")) for (const r of h.lines?.[0]?.runs ?? []) r.font = "f2";
    return [h, body(i + 1)];
  });
  expect(headings(run(blocks).blocks).map((h) => h.level)).toEqual([1, 1, 2, 2, 1]);
});

it("recovers two short verse rows only with a following sibling heading", () => {
  const pair: Block = {
    kind: "verse",
    id: "v",
    pageIndex: 1,
    rows: ["1 Main", "1.1 Child"].map((text) => [{ kind: "text", text }]),
    lines: [line("1 Main", 50, 100), line("1.1 Child", 50, 112)],
  };
  expect(
    headings(
      run([pair, body(1), head("1.2 Other", 2), body(2), head("2 Next", 3), body(3)]).blocks,
    ).map((h) => h.level),
  ).toEqual([1, 2, 2, 1]);
  expect(headings(run([pair, body(1)]).blocks)).toHaveLength(0);
});

it("closes the numbered parent at an unnumbered peer", () => {
  const out = run(
    ["1 First", "Appendix", "1.1 Different series"].flatMap((t, i) => [
      head(t, i + 1),
      body(i + 1),
    ]),
  );
  expect(headings(out.blocks).map((h) => h.level)).toEqual([1, 1, 1]);
});

describe("S14 a display's number is no heading (W-2135)", () => {
  // A column from x 50 to 290: prose lines of 240pt, the number's line ending at 290.
  const prose = (page: number, y: number) =>
    para([
      line("The next lemma states why the centring matrix is the right one.", 50, y, {
        page,
        width: 240,
      }),
      line("It keeps the rows apart.", 50, y + 12, { page, width: 120 }),
    ]);
  const number = (text: string, x: number, size = 10) =>
    candidate([line(text, x, 230, { page: 5, size, width: 3 * size * 0.5 + 5 })]);

  it("makes a number flush with the column's right end a paragraph", () => {
    for (const text of ["(12)", "(2.3)", "(A.1)", "(4b)"]) {
      const n = number(text, 290 - (3 * 10 * 0.5 + 5));
      const r = run([prose(5, 200), n, prose(5, 250)]);
      expect(r.blocks.find((b) => b.id === n.id)?.kind).toBe("paragraph");
      expect(r.nav.map((e) => e.label)).not.toContain(text);
      expect(r.rules["W-2135"]).toBe(1);
    }
  });

  it("keeps a number set larger than the body, or in the column's middle", () => {
    const big = number("(4)", 290 - (3 * 30 * 0.5 + 5), 30);
    const middle = number("(1)", 160);
    for (const n of [big, middle]) {
      const r = run([prose(5, 200), n, prose(5, 250)]);
      expect(r.rules["W-2135"]).toBeUndefined();
    }
  });

  it("leaves a line with words after the number alone", () => {
    const n = number("(12) Results", 290 - 60);
    const r = run([prose(5, 200), n, prose(5, 250)]);
    expect(r.rules["W-2135"]).toBeUndefined();
  });
});
