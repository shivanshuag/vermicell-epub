// WP-H3 round: contents entries off their headings and papers' heading recall. Figure and
// table bookmarks (W-54), a section head over its first subsection head read as a nested list
// (W-118), bookmarks without a heading's maths, a head alone on a paragraph's first line, and
// bold or italic run-in heads (W-141).

import { describe, expect, it } from "vitest";
import { candidate, para, stats, line as streamLine } from "../../test/stream.ts";
import type { Block, HeadingBlock, ListBlock, OutlineEntry } from "../types.ts";
import { settleHeadings } from "./s14-headings.ts";

const body = (text: string, pageIndex: number, y: number) =>
  para([
    streamLine(text, 50, y, { page: pageIndex, width: 300 }),
    streamLine("and the text runs on over a second line of the paragraph.", 50, y + 12, {
      page: pageIndex,
      width: 300,
    }),
  ]);
const long = "Thirty-five rats were kept in cages and fed the usual diet for two weeks.";
const heads = (blocks: Block[]) =>
  blocks.filter((b): b is HeadingBlock => b.kind === "heading").map((h) => [h.level, h.navLabel]);
const section = (text: string, pageIndex: number) =>
  candidate([streamLine(text, 50, 100, { page: pageIndex, size: 12, bold: true })], {
    align: undefined,
  });
const style = (blocks: Block[]) =>
  settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() });
const entry = (title: string, pageIndex: number, y: number): OutlineEntry => ({
  title,
  target: { pageIndex, y },
  children: [],
});
const outlined = (blocks: Block[], outline: OutlineEntry[]) =>
  settleHeadings({ blocks, outline, outlineUsable: true, stats: stats() });

describe("W-54 figure and table bookmarks (WP-H3)", () => {
  it("gives a 'Figure 1 …' or 'Tab1' entry no contents entry (should fire)", () => {
    const blocks: Block[] = [
      section("Introduction", 0),
      body(long, 0, 140),
      section("Methods", 1),
      body(long, 1, 140),
      section("Results", 2),
      body(long, 2, 140),
    ];
    const out = outlined(blocks, [
      entry("Introduction", 0, 100),
      entry("Figure 1 Cumulative losses over the season", 0, 150),
      entry("Methods", 1, 100),
      entry("Tab1", 1, 150),
      entry("Results", 2, 100),
    ]);
    expect(out.nav.map((n) => n.label)).toEqual(["Introduction", "Methods", "Results"]);
  });

  it("keeps a section entry that merely mentions a figure (should not fire)", () => {
    const blocks: Block[] = [
      section("Introduction", 0),
      body(long, 0, 140),
      section("Figures and their uses", 1),
      body(long, 1, 140),
      section("Results", 2),
    ];
    const out = outlined(blocks, [
      entry("Introduction", 0, 100),
      entry("Figures and their uses", 1, 100),
      entry("Results", 2, 100),
    ]);
    expect(out.nav.map((n) => n.label)).toContain("Figures and their uses");
  });
});

/** "III. DIRAC …" with "A. Setup" nested under it, as S10 reads a head over a subhead. */
function chained(bold: boolean, caps = true, pageIndex = 5): ListBlock {
  const size = bold ? 12 : 10;
  const l1 = streamLine("III. DIRAC LEPTOGENESIS IN A FROGGATT-NIELSEN", 120, 100, {
    bold,
    page: pageIndex,
    size,
  });
  const l2 = streamLine("CONSTRUCTION", 200, 112, { bold, page: pageIndex, size });
  const l3 = streamLine("A. Setup", 220, 130, { bold, page: pageIndex, size });
  const title = caps ? "DIRAC LEPTOGENESIS IN A FROGGATT-NIELSEN CONSTRUCTION" : "the one";
  return {
    kind: "list",
    id: "p6-b2",
    pageIndex,
    ordered: true,
    lines: [l1, l2, l3],
    box: { x: 120, y: 100, width: 300, height: 40 },
    items: [
      {
        marker: "III.",
        content: [{ kind: "text", text: title }],
        children: {
          kind: "list",
          id: "p6-b3",
          pageIndex,
          ordered: true,
          items: [{ marker: "A.", content: [{ kind: "text", text: "Setup" }] }],
        },
      },
    ],
  };
}

describe("W-118 a section head over its first subsection head (WP-H3)", () => {
  it("makes the nested one-item lists two headings (should fire)", () => {
    const out = style([
      section("I. INTRODUCTION", 4),
      body(long, 4, 160),
      chained(true),
      body(long, 5, 160),
      section("IV. RESULTS", 6),
      body(long, 6, 160),
    ]);
    const labels = heads(out.blocks).map((h) => h[1]);
    expect(labels).toContain("III. DIRAC LEPTOGENESIS IN A FROGGATT-NIELSEN CONSTRUCTION");
    // The subsection head is a block of its own (a heading, or heading-like when alone in its
    // style), no longer inside a list.
    expect(out.blocks.some((b) => b.id === "p6-b2-h1")).toBe(true);
    expect(out.blocks.some((b) => b.kind === "list")).toBe(false);
  });

  it("leaves a nested list of plain items a list (should not fire)", () => {
    const out = style([section("I. INTRODUCTION", 4), body(long, 4, 60), chained(false, false)]);
    expect(out.blocks.some((b) => b.kind === "list")).toBe(true);
  });
});

describe("W-118 a head after a square ornament (WP-H3)", () => {
  it("makes '■ RESULTS AND DISCUSSION' a heading without the ornament (should fire)", () => {
    const square = (text: string, pageIndex: number): ListBlock => ({
      kind: "list",
      id: `p${pageIndex + 1}-b1`,
      pageIndex,
      ordered: false,
      lines: [streamLine(`■ ${text}`, 50, 100, { page: pageIndex, size: 12 })],
      box: { x: 50, y: 100, width: 200, height: 12 },
      items: [{ marker: "■", content: [{ kind: "text", text }] }],
    });
    const out = style([
      square("INTRODUCTION", 4),
      body(long, 4, 160),
      square("RESULTS AND DISCUSSION", 5),
      body(long, 5, 160),
    ]);
    expect(heads(out.blocks).map((h) => h[1])).toEqual(["INTRODUCTION", "RESULTS AND DISCUSSION"]);
  });
});

describe("W-118 a head after a pointer ornament (WP-CH)", () => {
  const pointer = (text: string, pageIndex: number, size: number): ListBlock => ({
    kind: "list",
    id: `p${pageIndex + 1}-b1`,
    pageIndex,
    ordered: false,
    lines: [streamLine(`► ${text}`, 50, 100, { page: pageIndex, size, bold: true })],
    box: { x: 50, y: 100, width: 200, height: size },
    items: [{ marker: "►", content: [{ kind: "text", text, style: { bold: true } }] }],
  });

  it("makes '► Introduction' set larger than the body a heading without the pointer (should fire)", () => {
    const out = style([
      pointer("Introduction", 4, 16),
      body(long, 4, 160),
      pointer("Next steps", 5, 16),
    ]);
    expect(heads(out.blocks).map((h) => h[1])).toEqual(["Introduction", "Next steps"]);
  });

  it("leaves a bold one-item bullet at body size a list (should not fire)", () => {
    const out = style([pointer("Key point", 4, 10), body(long, 4, 160)]);
    expect(out.blocks.some((b) => b.kind === "list")).toBe(true);
  });
});

describe("W-54 bookmark matching (WP-H3)", () => {
  it("matches a bookmark that leaves out the heading's maths (should fire)", () => {
    const head = para([streamLine("2. Without Φ6 term", 50, 300, { page: 1 })]);
    const blocks: Block[] = [
      section("Introduction", 0),
      body(long, 0, 140),
      section("Methods", 1),
      body(long, 1, 140),
      head,
      body(long, 1, 330),
    ];
    const out = outlined(blocks, [
      entry("Introduction", 0, 100),
      entry("Methods", 1, 100),
      entry("Without 6 term", 1, 295),
    ]);
    const target = out.nav.flatMap((n) => [n, ...n.children]).find((n) => n.label.includes("6"));
    const block = out.blocks.find((b) => b.id === target?.target);
    expect(block?.kind).toBe("heading");
  });

  it("labels a bookmark that gives only the heading's start with the heading (should fire)", () => {
    // S10 paired the label with its title (W-44).
    const chapter = section("JONATHAN HARKER’S JOURNAL", 2);
    chapter.label = [{ kind: "text", text: "CHAPTER I" }];
    const blocks: Block[] = [
      chapter,
      body(long, 2, 140),
      section("CHAPTER II THE CASTLE", 3),
      body(long, 3, 140),
    ];
    const out = outlined(blocks, [entry("CHAPTER I", 2, 100), entry("Chapter II: castle", 3, 100)]);
    expect(out.nav.map((n) => n.label)).toEqual([
      "CHAPTER I JONATHAN HARKER’S JOURNAL",
      // Not a start of the heading: the bookmark's own words stand.
      "Chapter II: castle",
    ]);
  });

  it("cuts a head alone on a paragraph's first line off it (should fire)", () => {
    const p = para([
      streamLine("“辛亥观”的演变", 50, 300, { page: 1 }),
      streamLine("因此后人的“辛亥观”便成为一个有趣的现象。", 50, 312, { page: 1 }),
    ]);
    p.content = [{ kind: "text", text: "“辛亥观”的演变因此后人的“辛亥观”便成为一个有趣的现象。" }];
    const blocks: Block[] = [section("导言", 0), body(long, 0, 140), section("正文", 1), p];
    const out = outlined(blocks, [
      entry("导言", 0, 100),
      entry("正文", 1, 100),
      entry("“辛亥观”的演变", 1, 298),
    ]);
    const h = out.blocks.find(
      (b): b is HeadingBlock => b.kind === "heading" && b.navLabel === "“辛亥观”的演变",
    );
    expect(h).toBeDefined();
    const rest = out.blocks[out.blocks.indexOf(h as Block) + 1];
    expect(rest?.kind).toBe("paragraph");
  });
});

const runIn = (head: string, pageIndex: number, y: number, k: "bold" | "italic" = "bold") => {
  const b = body(`${head} ${long}`, pageIndex, y);
  b.content = [
    { kind: "text", text: head, style: { [k]: true } },
    { kind: "text", text: ` ${long} and the text runs on over a second line.` },
  ];
  return b;
};

describe("W-141 run-in heads (WP-H3)", () => {
  it("cuts bold and italic run-in heads off their paragraphs under a heading (should fire)", () => {
    const out = style([
      section("Introduction", 0),
      body(long, 0, 140),
      section("Methods", 1),
      runIn("Study selection.", 1, 140),
      body(long, 1, 200),
      runIn("Charting the data:", 1, 260),
      runIn("Drugs and chemicals.", 2, 100, "italic"),
      body(long, 2, 200),
      body(long, 2, 260),
      body(long, 2, 320),
      section("Results", 3),
    ]);
    const labels = heads(out.blocks);
    expect(labels).toContainEqual([2, "Study selection"]);
    expect(labels).toContainEqual([2, "Charting the data"]);
    expect(labels).toContainEqual([2, "Drugs and chemicals"]);
    // W-1305 (WP-DO): each is shown run into its paragraph.
    const cut = out.blocks.filter((b): b is HeadingBlock => b.kind === "heading" && b.level === 2);
    expect(cut.map((h) => h.className)).toEqual(["run-in", "run-in", "run-in"]);
  });

  it("leaves a picture's caption alone in small print (should not fire)", () => {
    const cut = (small: boolean, next: Block[]) => {
      const caption = (head: string, page: number): Block => ({ ...runIn(head, page, 200), small });
      const out = style([
        section("Introduction", 0),
        body(long, 0, 140),
        body(long, 0, 200),
        body(long, 1, 140),
        caption("The gallery.", 1),
        ...next,
        body(long, 1, 300),
        body(long, 2, 140),
        caption("The structure.", 2),
        ...next,
        section("Results", 3),
      ]);
      return out.blocks.filter((b) => b.kind === "heading" && b.className === "run-in").length;
    };
    expect(cut(true, [])).toBe(0);
    expect(cut(false, [])).toBe(2);
    // Small sections follow one another.
    expect(cut(true, [{ ...body(long, 1, 260), small: true } as Block])).toBe(2);
  });

  it("begins no section at the title of the contents (should not fire)", () => {
    const cut = (first: string) => {
      const out = style([
        section(first, 0),
        body(long, 0, 140),
        runIn("Study selection.", 1, 140),
        body(long, 1, 200),
        runIn("Charting the data:", 1, 260),
        body(long, 2, 200),
        section("Results", 3),
      ]);
      return out.blocks.filter((b) => b.kind === "heading" && b.className === "run-in").length;
    };
    expect(cut("Contents")).toBe(0);
    expect(cut("Introduction")).toBe(2);
  });

  it("leaves the keywords' label as text in other languages (should not fire)", () => {
    for (const [a, b, n] of [
      ["Mots clés :", "الكلمات المفاتيح:", 0],
      ["Palabras clave:", "Schlüsselwörter:", 0],
      ["Mots croisés :", "الكلمات الجديدة:", 2],
    ] as const) {
      const out = style([
        section("Introduction", 0),
        body(long, 0, 140),
        runIn(a, 1, 140),
        body(long, 1, 200),
        runIn(b, 1, 260),
        body(long, 2, 200),
        section("Results", 3),
      ]);
      const cut = out.blocks.filter((x) => x.kind === "heading" && x.className === "run-in");
      expect(cut.length, a).toBe(n);
    }
  });

  it("cuts heads in capitals up to a colon (should fire)", () => {
    const caps = (head: string, y: number) => {
      const b = body(`${head} ${long}`, 1, y);
      b.content = [{ kind: "text", text: `${head} to identify the factors that ${long} ${long}` }];
      return b;
    };
    const out = style([
      section("Introduction", 0),
      body(long, 0, 140),
      section("Posters", 1),
      caps("OBJECTIVES:", 140),
      caps("MATERIALS AND METHODS:", 200),
      body(long, 1, 260),
      body(long, 1, 320),
      body(long, 1, 380),
      section("Results", 2),
    ]);
    const labels = heads(out.blocks).map((h) => h[1]);
    expect(labels).toContain("OBJECTIVES");
    expect(labels).toContain("MATERIALS AND METHODS");
  });

  it("leaves labelled fields with short values as text (should not fire)", () => {
    const field = (head: string, value: string, y: number) => {
      const b = body(`${head} ${value}`, 1, y);
      b.content = [
        { kind: "text", text: head, style: { bold: true } },
        { kind: "text", text: ` ${value}` },
      ];
      return b;
    };
    const out = style([
      section("Introduction", 0),
      body(long, 0, 140),
      section("Author contributions", 1),
      field("Conceptualization:", "Maria Rossi.", 140),
      field("Data curation:", "Maria Rossi, Jan Novak.", 200),
      body(long, 1, 260),
      body(long, 1, 320),
      body(long, 1, 380),
    ]);
    expect(heads(out.blocks)).toHaveLength(2);
  });

  it("leaves statement labels, one italic word, a lone head and a glossary as text (should not fire)", () => {
    const statements = style([
      section("Introduction", 0),
      runIn("Theorem.", 0, 140),
      runIn("Proof.", 0, 200),
      runIn("Drosophila.", 0, 260, "italic"),
      body(long, 0, 320),
    ]);
    expect(heads(statements.blocks)).toHaveLength(1);
    const lone = style([section("Introduction", 0), runIn("Study selection.", 0, 140)]);
    expect(heads(lone.blocks)).toHaveLength(1);
    const glossary = style([
      section("Glossary", 0),
      runIn("Aperture.", 0, 140),
      runIn("Baseline.", 0, 200),
      runIn("Caption.", 0, 260),
      body(long, 0, 320),
    ]);
    expect(heads(glossary.blocks)).toHaveLength(1);
  });
});
