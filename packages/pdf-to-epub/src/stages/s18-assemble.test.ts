import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sampleBook } from "../../test/book.ts";
import { epubcheck, hasEpubcheck } from "../../test/epubcheck.ts";
import { line } from "../../test/lines.ts";
import { epubEntries } from "../epub/writer.ts";
import type { Block, HeadingBlock, Line, ParagraphBlock } from "../types.ts";
import { checkLinks, joinHealth, qualityGate, retention } from "./s17-quality.ts";
import { assemble, cleanLabel, ensurePageMarkers, navFromHeadings } from "./s18-assemble.ts";
import { charWeight, placeLinks } from "./s18-links.ts";

const meta = sampleBook().metadata;

const h = (id: string, page: number, text: string, level = 1, start = true): HeadingBlock => ({
  kind: "heading",
  id,
  pageIndex: page,
  level,
  navLabel: text,
  chapterStart: start,
  source: "style",
  content: [{ kind: "text", text }],
  box: { x: 60, y: 100, width: 200, height: 20 },
});
const p = (
  id: string,
  page: number,
  text: string,
  extra: Partial<ParagraphBlock> = {},
): ParagraphBlock => ({
  kind: "paragraph",
  id,
  pageIndex: page,
  content: [{ kind: "text", text }],
  box: { x: 60, y: 140, width: 300, height: 40 },
  ...extra,
});

/** A small book: title page, a linked contents page, two chapters with a note and links. */
function stream(): Block[] {
  return [
    p("t1", 0, "A Book", { className: "title-page" }),
    {
      kind: "contents",
      id: "contents-2",
      pageIndex: 1,
      title: "Contents",
      entries: [
        { content: [{ kind: "text", text: "One" }], target: "h1", level: 1 },
        { content: [{ kind: "text", text: "Part of one" }], target: "h1b", level: 2 },
        { content: [{ kind: "text", text: "Two" }], target: "h2", level: 1 },
        { content: [{ kind: "text", text: "Lost" }], target: "gone", level: 1 },
      ],
    },
    h("h1", 3, "One"),
    {
      kind: "paragraph",
      id: "p1",
      pageIndex: 3,
      content: [
        { kind: "text", text: "Body with a note" },
        { kind: "noteref", noteId: "fn-1", marker: "1" },
        { kind: "text", text: " and a " },
        { kind: "text", text: "cross-reference", href: "#h2" },
        { kind: "text", text: " and a " },
        { kind: "text", text: "web link", href: "https://example.org/" },
        { kind: "text", text: " running onto " },
        { kind: "page", pageIndex: 4, label: "2" },
        { kind: "text", text: "the next page." },
      ],
    },
    {
      kind: "note",
      id: "fn-1",
      noteId: "fn-1",
      pageIndex: 3,
      marker: "1",
      content: [{ kind: "text", text: "The note." }],
      more: [[{ kind: "text", text: "Its second paragraph." }]],
    },
    h("h1b", 4, "A section", 2, false),
    p("p2", 4, "More text."),
    { kind: "scene-break", id: "sb", pageIndex: 6, symbol: "* * *" },
    h("h2", 7, "Two"),
    p("p3", 7, "The end, with a dead link.", {
      content: [{ kind: "text", text: "dead", href: "#nowhere" }],
    }),
  ];
}

describe("S18 page markers (W-104)", () => {
  it("gives every page one marker, in order, including pages with no content", () => {
    const out = ensurePageMarkers(stream(), 9, (i) => String(i + 1));
    const seen: number[] = [];
    for (const b of out) {
      for (const m of b.pageMarkers ?? []) seen.push(m.pageIndex);
      const lists = b.kind === "paragraph" || b.kind === "heading" ? [b.content] : [];
      for (const l of lists) for (const i of l) if (i.kind === "page") seen.push(i.pageIndex);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    // Page 3 (index 2) has no content, so its marker sits just before page 4's, and both go
    // before the heading, never inside its text.
    const heading = out.find((b) => b.id === "h1") as HeadingBlock;
    expect(heading.content.some((i) => i.kind === "page")).toBe(false);
    expect(heading.pageMarkers).toEqual([
      { pageIndex: 2, label: "3" },
      { pageIndex: 3, label: "4" },
    ]);
    expect(out.find((b) => b.kind === "scene-break")?.pageMarkers?.map((m) => m.pageIndex)).toEqual(
      [5, 6],
    );
  });
});

describe("S18 page markers in headings (W-104)", () => {
  it("moves a marker out of a heading joined across a page break", () => {
    const joined = h("hj", 0, "Frankenstein;", 1);
    joined.content = [
      { kind: "text", text: "Frankenstein; " },
      { kind: "page", pageIndex: 1, label: "2" },
      { kind: "text", text: "or, the Modern Prometheus" },
    ];
    const out = ensurePageMarkers([joined, p("after", 1, "Text.")], 2, (i) => String(i + 1));
    const heading = out[0] as HeadingBlock;
    expect(heading.content.map((i) => i.kind)).toEqual(["text", "text"]);
    expect(heading.pageMarkers?.map((m) => m.pageIndex)).toEqual([0, 1]);
  });
});

describe("S18 nav (W-87, W-101)", () => {
  it("nests h1–h3 without skipping levels and cleans labels", () => {
    const nav = navFromHeadings([
      h("a", 0, "A"),
      h("c", 0, "C", 3),
      h("b", 0, "B", 2),
      h("d", 0, "D", 4),
    ]);
    expect(nav).toEqual([
      {
        label: "A",
        target: "a",
        children: [
          { label: "C", target: "c", children: [] },
          { label: "B", target: "b", children: [] },
        ],
      },
    ]);
    expect(cleanLabel("Chapter­ One . . . . 12")).toBe("Chapter One");
  });
});

describe("S18 assemble", () => {
  it("builds files, nav, page list, landmarks; rewrites and repairs links (W-86, W-105, W-110)", async () => {
    const out = assemble({ blocks: stream(), metadata: meta, pageCount: 9 });
    expect(out.giveUp).toBeUndefined();
    const { book } = out;
    expect(book.chapters.map((c) => c.type)).toEqual([
      "frontmatter",
      "toc",
      "chapter",
      "chapter",
      "backmatter",
    ]);
    // W-101 (check round): the printed contents and the notes file have entries too.
    expect(book.toc.map((t) => t.href)).toEqual([
      "ch002.xhtml#contents-2",
      "ch003.xhtml#h1",
      "ch004.xhtml#h2",
      "ch005.xhtml#notes",
    ]);
    expect(book.toc[0]?.label).toBe("Contents");
    expect(book.toc.at(-1)?.label).toBe("Notes");
    expect(book.toc[1]?.children[0]?.href).toBe("ch003.xhtml#h1b");
    expect(book.pageList).toHaveLength(9);
    expect(book.landmarks).toEqual([
      { type: "toc", label: "Contents", href: "ch002.xhtml#contents-2" },
    ]);
    const ch3 = book.chapters[2]?.blocks ?? [];
    // W-75 (changed after KOReader review): the note moved to the non-linear notes file.
    expect(ch3.some((b) => b.kind === "note")).toBe(false);
    expect(book.chapters[4]?.linear).toBe(false);
    expect(book.chapters[4]?.blocks.at(-1)?.kind).toBe("note");
    const p1 = ch3.find((b) => b.id === "p1") as ParagraphBlock;
    expect(p1.content.find((i) => i.kind === "text" && i.href?.includes("h2"))).toMatchObject({
      href: "ch004.xhtml#h2",
    });
    // The dead body link is unwrapped; the dead contents entry retargeted.
    expect(out.warnings.join(" ")).toContain("link-unwrapped");
    expect(out.warnings.join(" ")).toContain("contents-entry-unlinked");
    const contents = book.chapters[1]?.blocks.find((b) => b.kind === "contents");
    expect(contents?.kind === "contents" && contents.entries[3]?.target).toBeUndefined();
    expect(out.links.dead).toEqual([]);
    expect(out.counts.contents).toBe("linked");

    const files = unzipSync(out.epub as Uint8Array);
    const ch2 = strFromU8(files["OEBPS/ch002.xhtml"] as Uint8Array);
    expect(ch2).toContain('<a href="ch003.xhtml#h1">One</a>');
    expect(ch2).not.toMatch(/\.\s\.\s\./);
    const c3 = strFromU8(files["OEBPS/ch003.xhtml"] as Uint8Array);
    expect(c3).toContain('epub:type="bodymatter chapter"');
    expect(c3).toContain('href="ch005.xhtml#fn-1"');
    const c5 = strFromU8(files["OEBPS/ch005.xhtml"] as Uint8Array);
    expect(c5).toContain('<aside epub:type="footnote" role="doc-footnote" id="fn-1">');
    expect(c5).toContain('href="ch003.xhtml#ref-fn-1"');
    expect(c5).toContain("<p>Its second paragraph.</p>");
    const opf = strFromU8(files["OEBPS/content.opf"] as Uint8Array);
    expect(opf).toContain('<reference type="toc" title="Contents" href="ch002.xhtml#contents-2"/>');
    expect(opf).not.toContain('<reference type="text"');
    expect(opf).toContain('<itemref idref="ch005" linear="no"/>');
    if (hasEpubcheck) expect(await epubcheck(out.epub as Uint8Array)).toEqual([]);
  }, 60_000);

  it("uses a single Start entry when there are fewer than two headings (W-87)", () => {
    const out = assemble({ blocks: [p("a", 0, "Just text.")], metadata: meta, pageCount: 1 });
    expect(out.book.toc).toEqual([{ label: "Start", href: "ch001.xhtml", children: [] }]);
  });

  it("keeps the only heading in the menu where it stands further on (W-2184)", () => {
    const text = Array.from({ length: 40 }, (_, i) => p(`t${i}`, 0, "Some words. ".repeat(60)));
    const only = { blocks: [...text, h("r", 1, "References"), p("e", 1, "Hill, A. 2001.")] };
    const out = assemble({ ...only, metadata: meta, pageCount: 2 });
    expect(out.book.toc.map((e) => e.label)).toEqual(["Start", "References"]);
  });

  it("splits a file over MAX_FILE_KB at a heading near the middle", () => {
    const big = "word ".repeat(2000);
    const blocks: Block[] = [h("h", 0, "Only")];
    for (let i = 0; i < 60; i++) {
      if (i === 31) blocks.push(h(`s${i}`, 0, "Section", 2, false));
      blocks.push(p(`b${i}`, 0, big));
    }
    const out = assemble({ blocks, metadata: meta, pageCount: 1 });
    expect(out.counts.sizeSplits).toBeGreaterThan(0);
    const sizes = out.book.chapters.map((c) => c.blocks.length);
    expect(sizes.length).toBeGreaterThan(1);
    expect(out.book.chapters.map((c) => c.blocks[0]?.id)).toContain("s31");
  });

  it("gives up on a dead link it cannot repair (W-110)", () => {
    const book = sampleBook();
    book.toc = [{ label: "Bad", href: "missing.xhtml#x", children: [] }];
    const check = checkLinks(epubEntries(book));
    expect(check.dead.map((d) => d.href)).toContain("missing.xhtml#x");
  });
});

/** The x span of `n` UTF-16 units of the line's one run from `at`, by charWeight. */
function boxOf(l: Line, at: number, n: number) {
  const r = l.runs[0] as Line["runs"][number];
  const units = [...r.text].flatMap((c) => Array.from(c, () => charWeight(c) / c.length));
  const total = units.reduce((a, b) => a + b, 0);
  const x = (k: number) => r.x + (r.width * units.slice(0, k).reduce((a, b) => a + b, 0)) / total;
  return { x: x(at), width: x(at + n) - x(at) };
}

describe("S18 PDF links (W-103)", () => {
  it("wraps the anchor text; internal links target the block at the destination", () => {
    const l = line("See chapter two here.", 60, 150, { pageIndex: 0 });
    const blocks: Block[] = [p("a", 0, "See chapter two here."), h("t", 1, "Two")];
    const out = placeLinks({
      blocks,
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            {
              box: { x: 60 + 4 * 5, y: 140, width: 11 * 5, height: 12 },
              target: { pageIndex: 1, y: 105 },
            },
            { box: { x: 60 + 16 * 5, y: 140, width: 20, height: 12 }, url: "javascript:alert(1)" },
          ],
        },
      ],
    });
    const para = out.blocks[0] as ParagraphBlock;
    expect(para.content).toEqual([
      { kind: "text", text: "See " },
      { kind: "text", text: "chapter two", href: "#t" },
      { kind: "text", text: " here." },
    ]);
    expect(out.internal).toBe(1);
    expect(out.dropped).toBe(1);
    expect((blocks[0] as ParagraphBlock).content).toHaveLength(1);
  });

  it("links text after astral characters without crashing (astral-character regression)", () => {
    // U+1D465 (maths italic x) is two UTF-16 units: matching once indexed past the end.
    const text = "Let \u{1D465} be in Section 2 of it.";
    const l = line(text, 60, 150, { pageIndex: 0 });
    const blocks: Block[] = [p("a", 0, text), h("t", 1, "Two")];
    const out = placeLinks({
      blocks,
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            // "Section 2", placed by the same character widths the anchor uses.
            {
              box: { ...boxOf(l, text.indexOf("Section"), 9), y: 140, height: 12 },
              target: { pageIndex: 1 },
            },
          ],
        },
      ],
    });
    const para = out.blocks[0] as ParagraphBlock;
    expect(para.content.find((i) => i.kind === "text" && i.href)).toEqual({
      kind: "text",
      text: "Section 2",
      href: "#t",
    });
  });
});

describe("S17 quality gate (W-83…W-85)", () => {
  it("measures retention, broken joins and paragraph length", () => {
    const blocks = [
      p("a", 0, "this ends without a stop"),
      p("b", 0, "and this continues."),
      p("c", 0, "Fine."),
    ];
    expect(retention(blocks, 100).retention).toBeLessThan(1);
    const joins = joinHealth(blocks);
    expect(joins.broken).toBe(1);
    expect(
      qualityGate({ blocks, extractedChars: 1000, pages: 10, hasStructure: true }).giveUp?.code,
    ).toBe("quality-retention");
    const ok = qualityGate({
      blocks: [p("a", 0, "Fine.")],
      extractedChars: 5,
      pages: 100,
      hasStructure: false,
    });
    expect(ok.giveUp).toBeUndefined();
    expect(ok.lowStructure).toBe(true);
  });
});

describe("W-111 report", () => {
  it("parses, orders and caps warnings", async () => {
    const { reportWarnings } = await import("./s19-report.ts");
    const out = reportWarnings([
      "link-dropped: 2 PDF links were not kept",
      'isbn-bad-checksum: "1" on page 9',
      "x: on page 3",
    ]);
    expect(out.warnings.map((w) => [w.code, w.page])).toEqual([
      ["x", 3],
      ["isbn-bad-checksum", 9],
      ["link-dropped", undefined],
    ]);
    expect(out.omitted).toBe(0);
  });
});

describe("S18 one printed contents (W-102, check round)", () => {
  it("joins a contents page run on and takes the Contents heading before it", () => {
    const blocks: Block[] = [
      h("ch1-title", 0, "A Book"),
      h("cont", 1, "CONTENTS", 1, false),
      {
        kind: "contents",
        id: "contents-1",
        pageIndex: 1,
        entries: [{ content: [{ kind: "text", text: "One" }], target: "h1", level: 1 }],
      },
      {
        kind: "contents",
        id: "contents-2",
        pageIndex: 2,
        entries: [{ content: [{ kind: "text", text: "Two" }], target: "h2", level: 1 }],
      },
      h("h1", 3, "One"),
      p("a", 3, "Text of one."),
      h("h2", 4, "Two"),
      p("b", 4, "Text of two."),
    ];
    const out = assemble({ blocks, metadata: meta, pageCount: 5 });
    const files = out.book.chapters.map((c) => c.blocks.filter((b) => b.kind === "contents"));
    const lists = files.flat();
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ id: "cont", title: "CONTENTS" });
    expect(lists[0]?.kind === "contents" && lists[0].entries).toHaveLength(2);
    expect(out.book.chapters.flatMap((c) => c.blocks).some((b) => b.id === "contents-2")).toBe(
      false,
    );
  });
});

describe("S18 heading levels follow the contents (W-500, W-501)", () => {
  const levels = (out: ReturnType<typeof assemble>) =>
    out.book.chapters
      .flatMap((c) => c.blocks)
      .flatMap((b) =>
        b.kind === "heading" || b.kind === "contents" ? [`${b.id}:${b.level ?? 1}`] : [],
      );
  it("puts the printed contents' title at its place under a single top entry", () => {
    const blocks: Block[] = [
      h("title", 0, "The Book"),
      {
        kind: "contents",
        id: "contents-1",
        pageIndex: 1,
        title: "Inhalt",
        entries: [{ content: [{ kind: "text", text: "One" }], target: "a", level: 1 }],
      },
      h("a", 2, "One", 2),
      p("pa", 2, "Text."),
      h("b", 3, "Two", 2),
      p("pb", 3, "Text."),
    ];
    const nav = [
      {
        label: "The Book",
        target: "title",
        children: [
          { label: "One", target: "a", children: [] },
          { label: "Two", target: "b", children: [] },
        ],
      },
    ];
    const out = assemble({ blocks, metadata: meta, pageCount: 4, nav });
    expect(out.book.toc[0]?.children.map((e) => e.label)).toEqual(["Inhalt", "One", "Two"]);
    expect(levels(out)).toEqual(["title:1", "contents-1:2", "a:2", "b:2"]);
    const files = unzipSync(out.epub as Uint8Array);
    const toc = Object.values(files).find((v) => strFromU8(v).includes('class="contents"'));
    expect(strFromU8(toc as Uint8Array)).toContain("<h2>Inhalt</h2>");
  });

  it("gives entries at one depth one level and skips no level", () => {
    const blocks: Block[] = [
      h("x", 0, "Front", 2),
      p("px", 0, "Text."),
      h("y", 1, "Part", 1),
      h("y1", 1, "Section", 3, false),
      p("py", 1, "Text."),
      h("y2", 2, "Detail", 4, false),
      p("py2", 2, "Text."),
    ];
    const out = assemble({ blocks, metadata: meta, pageCount: 3, nav: navFromHeadings(blocks) });
    expect(levels(out)).toEqual(["x:1", "y:1", "y1:2", "y2:3"]);
  });

  it("makes a contents heading a leaf: what it gathered follows it", () => {
    const blocks: Block[] = [
      h("c", 0, "CONTENTS", 1),
      p("pc", 0, "News 4"),
      h("a", 1, "News", 3),
      p("pa", 1, "Text."),
      h("b", 2, "Features", 2),
      p("pb", 2, "Text."),
    ];
    const out = assemble({ blocks, metadata: meta, pageCount: 3, nav: navFromHeadings(blocks) });
    expect(out.book.toc.map((e) => e.label)).toEqual(["CONTENTS", "News", "Features"]);
    expect(levels(out)).toEqual(["c:1", "a:1", "b:1"]);
  });
});

describe("W-2097: the spaces inside words go when the book is put together", () => {
  it("leaves none in the text, the headings or the nav", () => {
    const split = "ขั\u1680บ";
    const nav = [{ label: split, target: "h1", level: 1, children: [] }];
    const out = assemble({
      blocks: [h("h1", 0, split), p("p1", 0, `${split} ที่ ๑`)],
      metadata: meta,
      pageCount: 1,
      nav,
    });
    const files = Object.values(unzipSync(out.epub as Uint8Array)).map((b) => strFromU8(b));
    expect(files.some((t) => t.includes("\u1680"))).toBe(false);
    expect(files.some((t) => t.includes("ขับ ที่ ๑"))).toBe(true);
  });
});
