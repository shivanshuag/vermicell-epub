import { describe, expect, it } from "vitest";
import { hasCorpus, realPages, truth } from "../../test/corpus.ts";
import {
  first,
  full,
  type Item,
  region,
  short,
  stack,
  stats,
  words,
} from "../../test/synthetic-lines.ts";
import type { PageBlocks, RawImage } from "../types.ts";
import { findNoteZone, noteOpen } from "./s8-footnote-zones.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { type BlockContext, classifyBlocks, headingPattern } from "./s10-block-types.ts";
import { inlineText } from "./s11-inline-styles.ts";

const ctx = (over: Partial<BlockContext> = {}): BlockContext => ({
  pageCount: 100,
  width: 400,
  height: 800,
  ...over,
});

function page(
  items: Item[],
  opts: { pageIndex?: number; lp?: number; y?: number } = {},
  c = ctx(),
): PageBlocks {
  const pageIndex = opts.pageIndex ?? 0;
  const lines = stack(items, { ...opts, pageIndex });
  const r = { ...region(lines, pageIndex), box: { x: 50, y: 90, width: 300, height: 610 } };
  const zones = { pageIndex, regions: [r], notes: [], continuesNote: false };
  const s = stats();
  return classifyBlocks(zones, buildParagraphs(zones, s), s, c);
}

describe("W-43 heading patterns", () => {
  it("reads chapter words, front matter and bare numbers", () => {
    expect(headingPattern("Chapter 3")).toBe("chapter");
    expect(headingPattern("CHAPTER XII. The Trial")).toBe("chapter");
    expect(headingPattern("S E C T I O N I")).toBe("chapter");
    expect(headingPattern("Preface")).toBe("front-back");
    expect(headingPattern("IV.")).toBe("number");
    expect(headingPattern("The chapter ended")).toBeUndefined();
  });
});

describe("S10 block types", () => {
  it("goes on with a roman item right below the one before it (W-1906)", () => {
    const items = (last: string) =>
      page([
        full(words(60)),
        short("ends here."),
        { c: "c. the first thing", s: { x: 70 } },
        { c: "ii) the second thing", s: { x: 90 } },
        { c: `${last} the third thing`, s: { x: 90 } },
      ]).blocks.map((b) => b.kind);
    expect(items("iii)").at(-1)).toBe("list");
    expect(items("vi)").at(-1)).toBe("paragraph");
  });

  it("gives a line under a wrapped item no title for its place on the page (W-1909)", () => {
    const heading = (item: Item[], text = "The forecast for the portfolio is:") =>
      page(
        [
          ...item,
          { c: text, s: { x: 70, y: 200 } },
          { c: words(56), s: { x: 65, y: 230, right: 350 } },
          full(words(60)),
          short(`${words(30)}.`),
        ],
        {},
        ctx({ previousShort: true }),
      ).blocks.find((b) => b.kind === "paragraph")?.flow?.heading;
    const wrapped = [
      { c: `18. ${words(52)}`, s: { x: 50, y: 100 } },
      { c: "and the rest of it:", s: { x: 70 } },
    ];
    expect(heading(wrapped)).toBeUndefined();
    expect(heading(wrapped, "Real Rates")).toBeDefined();
    expect(heading([{ c: "18. A short item", s: { x: 50, y: 100 } }])).toBeDefined();
    expect(heading([])).toBeDefined();
  });

  it("keeps a complete inset caption available for attachment to its figure", () => {
    const fonts = { F1: { id: "F1", name: "Body" }, F2: { id: "F2", name: "Other" } };
    const lines = stack([
      { c: [{ text: `${words(40)}.` }], s: { x: 80, right: 320 } },
      { c: [{ text: "Measurements of the local", font: "F2" }], s: { x: 80, y: 300, right: 320 } },
      { c: [{ text: "wind direction.", font: "F2" }], s: { x: 80, y: 312 } },
    ]);
    const zones = {
      pageIndex: 0,
      regions: [{ ...region(lines, 0), box: { x: 50, y: 90, width: 300, height: 610 } }],
      notes: [],
      continuesNote: false,
    };
    const kinds = () =>
      classifyBlocks(zones, buildParagraphs(zones, stats()), stats(), ctx({ fonts })).blocks.map(
        (b) => b.kind,
      );
    expect(kinds()).toContain("aside");
    for (const l of lines.slice(1)) l.caption = "plot";
    expect(kinds()).not.toContain("aside");
  });

  it("takes a large bold title in another font for no aside (W-2333)", () => {
    const fonts = { F1: { id: "F1", name: "Body" }, F2: { id: "F2", name: "Other" } };
    const kinds = (size: number, bold: boolean) =>
      page(
        [
          { c: [{ text: `${words(40)}.` }], s: { x: 80, right: 320 } },
          ...[words(20), "and the rest of it."].map((text, i) => ({
            c: [{ text, font: "F2", size, bold }],
            s: { x: 80, y: 300 + 1.2 * size * i, size, ...(i ? {} : { right: 320 }) },
          })),
        ],
        {},
        ctx({ fonts }),
      ).blocks.map((b) => b.kind);
    expect(kinds(16, true)).not.toContain("aside");
    expect(kinds(12, true)).toContain("aside");
    expect(kinds(16, false)).toContain("aside");
  });

  it("measures a page opening against the text after a hanging paragraph number (W-1776)", () => {
    const fonts = { F1: { id: "F1", name: "Body" }, F2: { id: "F2", name: "Other" } };
    const opening = (x: number, label: string, font: string, start = "and", extra: Item[] = []) =>
      page(
        [
          { c: [{ text: `${start} ${words(36)}`, font: "F2" }], s: { x, right: 320 } },
          { c: [{ text: "the rest of the group.", font: "F2" }], s: { x } },
          { c: [{ text: label }, { text: words(49), font }], s: { x: 50, y: 144 } },
          { c: [{ text: "the following day.", font }], s: { x: 77.5 } },
          ...extra,
        ],
        {},
        ctx({ fonts }),
      ).blocks[0];
    const continuation = opening(77.5, "10.22", "F2");
    expect(continuation?.kind).toBe("paragraph");
    expect(continuation?.kind === "paragraph" && continuation.blockquote).toBeFalsy();
    expect(opening(90, "10.22", "F2")?.kind).toBe("aside");
    expect(opening(77.5, "Notes", "F2")?.kind).toBe("aside");
    expect(opening(77.5, "10.22", "F1")?.kind).toBe("aside");
    expect(opening(77.5, "10.22", "F2", "And")?.kind).toBe("aside");
    expect(opening(77.5, "10.22", "F2", "“and")?.kind).toBe("aside");
    const wide = full(`${words(56)}.`, { y: 205 });
    expect(opening(77.5, "10.22", "F2", "and", [wide])?.kind).toBe("aside");
  });

  it("takes inset text the page's edge cuts in mid-sentence for running text, no aside (W-1776)", () => {
    const fonts = { F1: { id: "F1", name: "Body" }, F2: { id: "F2", name: "Other" } };
    const inset = (last: string): Item[] => [
      { c: [{ text: words(38), font: "F2" }], s: { x: 80, y: 300, right: 320 } },
      { c: [{ text: last, font: "F2" }], s: { x: 80 } },
    ];
    const column = { c: [{ text: `${words(40)}.` }], s: { x: 80, right: 320 } };
    const kinds = (items: Item[], body: Item[] = [column]) =>
      page([...body, ...items], {}, ctx({ fonts })).blocks.map((b) => b.kind);
    expect(kinds(inset("and the rest of it."))).toContain("aside");
    expect(kinds(inset("and the rest of the"))).not.toContain("aside");
    // Set in from the page's paragraphs, it is an example that runs over the page.
    const wide = [first(words(56)), short("the end.")];
    expect(kinds(inset("and the rest of the"), wide)).toContain("aside");
    // A caption at the page's foot stays apart from the text after.
    const caption = inset("and the rest of the");
    caption[0] = { c: [{ text: `Table 1: ${words(30)}`, font: "F2" }], s: { x: 80, y: 300 } };
    expect(kinds(caption)).toContain("aside");
    const opens = (text: string) =>
      page(
        [
          { c: [{ text, font: "F2" }], s: { x: 80, right: 320 } },
          { c: [{ text: "and the rest of it.", font: "F2" }], s: { x: 80 } },
          { ...column, s: { ...column.s, y: 300 } },
        ],
        {},
        ctx({ fonts }),
      ).blocks[0]?.kind;
    expect(opens(`One ${words(34)}`)).toBe("aside");
    expect(opens(words(38).toLowerCase())).toBe("paragraph");
  });

  it("marks a large centred chapter title as a heading candidate (W-42)", () => {
    const pb = page(
      [
        { c: "Chapter 3", s: { x: 155, size: 18 } },
        { c: "", s: { y: 140 } },
        first(words(56), { y: 160 }),
        short("the end."),
      ].filter((i) => typeof i !== "object" || Array.isArray(i) || i.c !== ""),
    );
    const h = pb.blocks[0];
    expect(h?.kind).toBe("paragraph");
    expect(h?.flow?.heading?.cues).toEqual(expect.arrayContaining(["size", "centred", "pattern"]));
    expect(h?.flow?.heading?.pattern).toBe("chapter");
    expect(pb.blocks[1]?.flow?.heading).toBeUndefined();
  });

  it("lets a head keep its rank with the first line that comes back from a picture (W-2112)", () => {
    const cues = (rows: number, freed: boolean) => {
      const lines = stack(
        Array.from({ length: rows }, (_, i) => ({
          c: [{ text: words(4), bold: true }],
          s: i < rows - 1 ? { x: 50, right: 350 } : { x: 50 },
        })),
      );
      if (freed) (lines[0] as (typeof lines)[number]).figureEdge = true;
      const r = { ...region(lines, 0), box: { x: 50, y: 90, width: 300, height: 610 } };
      const zones = { pageIndex: 0, regions: [r], notes: [], continuesNote: false };
      const s = stats();
      return classifyBlocks(zones, buildParagraphs(zones, s), s, ctx()).blocks[0]?.flow?.heading;
    };
    expect(cues(3, false)).toBeDefined();
    expect(cues(4, false)).toBeUndefined();
    expect(cues(4, true)).toBeDefined();
  });

  it("pairs a label with its title (W-44)", () => {
    const pb = page([
      {
        c: [
          { text: "CHAPTER", bold: true },
          { text: "I", bold: true },
        ],
        s: { x: 170 },
      },
      {
        c: [{ text: "Down the Rabbit-Hole", italic: true, bold: true }],
        s: { x: 120, size: 17, y: 130 },
      },
      first(words(56), { y: 170 }),
      short("the end."),
    ]);
    const h = pb.blocks[0];
    expect(h?.flow?.heading?.label && inlineText(h.flow.heading.label)).toBe("CHAPTER I");
    expect(h?.kind === "paragraph" && inlineText(h.content)).toBe("Down the Rabbit-Hole");
  });

  it("pairs a small label with a much larger title set far below it (W-44, KOReader review)", () => {
    const pb = page([
      { c: "C H A P T E R I", s: { x: 170 } },
      { c: [{ text: "Down the Rabbit-Hole", bold: true }], s: { x: 110, size: 24, y: 145 } },
      first(words(56), { y: 180 }),
      short("the end."),
    ]);
    const h = pb.blocks[0];
    expect(h?.flow?.heading?.label).toBeDefined();
    expect(h?.kind === "paragraph" && inlineText(h.content)).toBe("Down the Rabbit-Hole");
  });

  it("reaches a display title by its own pitch (W-44, changed in WP-F3)", () => {
    const pb = page([
      { c: "CHAPTER 2", s: { size: 15 } },
      { c: [{ text: "International Perspective on", bold: true }], s: { size: 28, y: 190 } },
      { c: [{ text: "Heat Sector Decarbonization", bold: true }], s: { size: 28, y: 223 } },
      first(words(56), { y: 280 }),
      short("the end."),
    ]);
    const h = pb.blocks[0];
    expect(h?.flow?.heading?.label).toBeDefined();
  });

  it("vetoes weak cues on a page that continues a sentence", () => {
    const items: Item[] = [
      { c: "and so on", s: { x: 178 } },
      { c: words(50), s: { y: 130 } },
    ];
    expect(
      page(items, {}, ctx({ previousMidSentence: true })).blocks[0]?.flow?.heading,
    ).toBeUndefined();
  });

  it("groups list items (W-62, W-63)", () => {
    const pb = page(["1. apples", "2. pears", { c: "a) green", s: { x: 65 } }, "3. plums"]);
    expect(pb.blocks).toHaveLength(1);
    const list = pb.blocks[0];
    expect(list?.kind).toBe("list");
    if (list?.kind !== "list") return;
    expect(list.ordered).toBe(true);
    expect(list.items.map((i) => i.marker)).toEqual(["1.", "2.", "3."]);
    expect(list.items[1]?.children?.items[0]?.marker).toBe("a)");
  });

  it("takes no short item that ends in a semicolon for a heading (W-1896)", () => {
    const kinds = (end: string) =>
      page(
        [full(words(60)), short("in steps:"), `1. Assess${end}`, `2. Plan${end}`, "3. Sustain."],
        {
          lp: 30,
        },
      ).blocks.filter((b) => b.kind === "list").length;
    expect(kinds(";")).toBe(1);
    expect(kinds("")).toBe(0);
  });

  it("keeps every item nested at two depths under one (W-2116)", () => {
    const pb = page([
      "(a) apples",
      { c: "(b) pears", s: { x: 90 } },
      { c: "(c) plums", s: { x: 70 } },
    ]);
    const list = pb.blocks[0];
    expect(list?.kind).toBe("list");
    if (list?.kind !== "list") return;
    expect(list.items[0]?.children?.items.map((i) => i.marker)).toEqual(["(b)", "(c)"]);
  });

  it("ends a list at an item set in a larger size (W-64, check round)", () => {
    const pb = page([
      "1. apples",
      "2. pears",
      { c: "3. Experiments and Results", s: { size: 12 } },
    ]);
    const list = pb.blocks[0];
    expect(list?.kind).toBe("list");
    if (list?.kind !== "list") return;
    expect(list.items.map((i) => i.marker)).toEqual(["1.", "2."]);
  });

  it("ends a flush list at a centred numbered head (W-290)", () => {
    const pb = page([
      "• apples and pears from the market",
      "• bread from the baker",
      { c: "III. RESULTS AND METHODS", s: { x: 140, y: 160 } },
      full(words(40)),
      short("ended."),
    ]);
    const list = pb.blocks[0];
    expect(list?.kind).toBe("list");
    if (list?.kind !== "list") return;
    expect(list.items.map((i) => i.marker)).toEqual(["•", "•"]);
    expect(list.items[1]?.children).toBeUndefined();
    const head = pb.blocks[1];
    expect(head?.kind).toBe("paragraph");
    expect(head?.kind === "paragraph" && head.flow?.heading).toBeTruthy();
  });

  it("finds scene breaks: symbols and wide gaps (W-68, W-70)", () => {
    const pb = page([
      full(words(60)),
      short("ended."),
      { c: "* * *", s: { x: 185 } },
      first(words(56)),
      short("ended."),
      // W-1448 (WP-DW): a scene opens with a capital, not in lower case.
      first(`It ${words(53)}`, { y: 100 + 5 * 12 + 50 }),
      short("again."),
    ]);
    const kinds = pb.blocks.map((b) => b.kind);
    expect(kinds).toEqual(["paragraph", "scene-break", "paragraph", "scene-gap", "paragraph"]);
  });

  it("the space a float took is not a gap scene break (W-70, changed in X4 round)", () => {
    const items: Item[] = [
      full(words(60)),
      // W-1448 (WP-DW): a sentence's end before the gap, a capital after it.
      short("formally given."),
      first(`It ${words(53)}`, { y: 100 + 2 * 12 + 50 }),
      short("again."),
    ];
    const kinds = (floats?: Array<{ x: number; y: number; width: number; height: number }>) =>
      page(items, {}, ctx(floats ? { floats } : {})).blocks.map((b) => b.kind);
    expect(kinds()).toEqual(["paragraph", "scene-gap", "paragraph"]);
    expect(kinds([{ x: 120, y: 130, width: 150, height: 30 }])).toEqual(["paragraph", "paragraph"]);
    // A float in the other column leaves the gap alone.
    expect(kinds([{ x: 400, y: 130, width: 150, height: 30 }])).toEqual([
      "paragraph",
      "scene-gap",
      "paragraph",
    ]);
  });

  it("leaves touching tiles of rules and masks out of scene breaks (W-69)", () => {
    const tile = (x: number, y: number, mask = false): RawImage => ({
      id: `mark-${x}-${y}`,
      box: { x, y, width: 3, height: 1 },
      pixelWidth: 5,
      pixelHeight: 2,
      mask,
    });
    const breaks = (images: RawImage[], floats?: BlockContext["floats"]) =>
      page(
        [short("An opening sentence."), full("The following sentence.", { y: 165 })],
        {},
        ctx({ images, floats }),
      ).blocks.filter((b) => b.kind === "scene-break");
    expect(breaks([tile(200, 130)])).toHaveLength(1);
    const chart = { x: 150, y: 120, width: 100, height: 35 };
    expect(breaks([tile(200, 130)], [chart])).toHaveLength(0);
    expect(breaks([tile(200, 130)], [{ ...chart, x: 300 }])).toHaveLength(1);
    expect(breaks([tile(200, 130), tile(203, 130), tile(197, 130)])).toHaveLength(0);
    expect(breaks([tile(202.999, 130, true), tile(200, 130, true)])).toHaveLength(0);
    expect(breaks([tile(200, 130, true), tile(200, 130, true), tile(203, 130, true)])).toHaveLength(
      0,
    );
    expect(breaks([tile(200, 130), tile(203, 140)])).toHaveLength(2);
  });

  it("keeps a linked translation credit badge for S16 while retaining ornaments (W-69)", () => {
    const box = { x: 175, y: 127, width: 50, height: 18 };
    const image = { id: "symbol", box, pixelWidth: 200, pixelHeight: 72 };
    const url = "https://example.org/terms";
    const hasBreak = (target: string, credit = "Translated by A. Writer") => {
      const links = [
        { box: { ...box, y: 139, height: 8 }, url },
        { box: { x: 100, y: 155, width: 110, height: 10 }, url: target },
      ];
      const result = page(
        [
          credit,
          short("This book is published by the library."),
          full("Distributed under the terms of the following licence.", { y: 160 }),
        ],
        { pageIndex: 9 },
        ctx({ images: [image], pageCount: 10, width: 600, height: 400, links }),
      );
      return result.blocks.some((b) => b.kind === "scene-break" && b.imageId === image.id);
    };
    expect(hasBreak(url)).toBe(false);
    expect(hasBreak("https://example.org/other")).toBe(true);
    expect(hasBreak(url, "The final chapter")).toBe(true);
  });

  it("detects a printed contents page (W-66, W-77)", () => {
    const pb = page([
      { c: "CONTENTS", s: { x: 170, size: 16 } },
      { c: "Down the Rabbit-Hole . . . . . . . . 1", s: { y: 130 } },
      "The Pool of Tears . . . . . . . . . . 9",
      "A Caucus-Race . . . . . . . . . . . 17",
    ]);
    expect(pb.contentsPage).toBe(true);
    const toc = pb.blocks.find((b) => b.kind === "contents");
    expect(toc?.kind === "contents" && toc.entries.map((e) => e.pageNumber)).toEqual([
      "1",
      "9",
      "17",
    ]);
    // W-1882: the dots printed between title and number.
    expect(toc?.kind === "contents" && toc.entries.map((e) => e.leaders)).toEqual([8, 10, 11]);
  });

  it("makes tab-aligned rows a table (W-65)", () => {
    const row = (a: string, b: string, c: string): Item => [
      { text: a },
      { text: b, gap: "tab" },
      { text: c, gap: "tab" },
    ];
    const lines = stack([
      row("Name", "Age", "Town"),
      row("Ann", "31", "Leeds"),
      row("Bob", "42", "York"),
    ]);
    // Align the cells as a printed table does.
    for (const l of lines) {
      const [a, b, c] = l.runs;
      if (a && b && c) {
        b.x = 150;
        c.x = 250;
      }
    }
    const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 610 } };
    const zones = { pageIndex: 0, regions: [r], notes: [], continuesNote: false };
    const pb = classifyBlocks(zones, buildParagraphs(zones, stats()), stats(), ctx());
    const t = pb.blocks[0];
    expect(t?.kind).toBe("table");
    expect(t?.kind === "table" && t.rows[1]).toEqual(["Ann", "31", "Leeds"]);
  });

  it("keeps a table whole over a merged header and group labels (W-65, round A)", () => {
    const at = (xs: number[]) => (l: { runs: { x: number }[] }) =>
      l.runs.forEach((r, j) => {
        if (j > 0) r.x = xs[j - 1] as number;
      });
    const row = (...c: string[]): Item => c.map((text, j) => (j ? { text, gap: "tab" } : { text }));
    const build = (label: string, after: Item) => {
      const items: Item[] = [
        row("Trait", "Height", "Cover"),
        row("Row", "1.2", "3.4", "5.6", "7.8"),
        row("Surface", "2.2", "4.4", "6.6", "8.8"),
        [{ text: label }],
        after,
        row("Brazil", "1.5", "3.5", "5.5", "7.5"),
      ];
      const lines = stack(items);
      lines.forEach((l, j) => {
        if (j === 0) at([200, 300])(l);
        else if (l.runs.length > 1) at([150, 200, 250, 300])(l);
      });
      const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 610 } };
      const zones = { pageIndex: 0, regions: [r], notes: [], continuesNote: false };
      return classifyBlocks(zones, buildParagraphs(zones, stats()), stats(), ctx()).blocks;
    };
    // Should fire: the label heads more rows, so the table runs on through it.
    const whole = build("Country", row("USA", "1.1", "3.1", "5.1", "7.1"));
    expect(whole.map((b) => b.kind)).toEqual(["table"]);
    expect(whole[0]?.kind === "table" && whole[0].rows.length).toBe(6);
    // Should not fire: a short line followed by prose ends the table.
    const cut = build("Results", [{ text: "The plots were sown in rows across the whole field." }]);
    const tables = cut.filter((b) => b.kind === "table");
    expect(tables.flatMap((t) => (t.kind === "table" ? t.rows.flat() : []))).not.toContain(
      "Results",
    );
    expect(cut.some((b) => b.kind !== "table")).toBe(true);
  });

  it("takes a smaller line under an image as its caption (W-81)", () => {
    const image: RawImage = {
      id: "im1",
      box: { x: 100, y: 100, width: 200, height: 150 },
      pixelWidth: 800,
      pixelHeight: 600,
    } as RawImage;
    const pb = page(
      [
        { c: "Figure 1. The garden.", s: { x: 150, size: 8, y: 266 } },
        first(words(56), { y: 300 }),
        short("end."),
      ],
      {},
      ctx({ images: [image] }),
    );
    expect(pb.blocks[0]?.flow?.captionOf).toBe("im1");
  });

  it("flags a short page and a mid-sentence end (W-45, W-46)", () => {
    const pb = page([first(words(56)), full(words(60))]);
    expect(pb.short).toBe(true);
    expect(pb.endsMidSentence).toBe(true);
  });
});

// Real books through the real S1–S7 (test/corpus.ts).
async function run(id: string, from: number, to: number) {
  const { pages, stats: st } = await realPages(id, from, to);
  let prev: PageBlocks | undefined;
  let open = false;
  return pages.map((p) => {
    const zones = findNoteZone(p.page.index, p.regions, st, {
      previousNoteOpen: open,
      images: p.page.images,
    });
    open = noteOpen(zones);
    const pb = classifyBlocks(zones, buildParagraphs(zones, st), st, {
      pageCount: 200,
      width: p.page.width,
      height: p.page.height,
      images: p.page.images,
      fonts: p.page.fonts,
      previousShort: prev?.short,
      previousMidSentence: prev?.endsMidSentence,
      previousContentsPage: prev?.contentsPage,
    });
    prev = pb;
    return pb;
  });
}

describe.skipIf(!hasCorpus("frankenstein"))("S10 on frankenstein", () => {
  it("detects the two-page printed contents", async () => {
    const pbs = await run("frankenstein", 4, 7);
    expect(pbs.filter((p) => p.contentsPage).map((p) => p.pageIndex)).toEqual([5, 6]);
    const entries = pbs.flatMap((p) =>
      p.blocks.flatMap((b) => (b.kind === "contents" ? b.entries : [])),
    );
    expect(entries.map((e) => inlineText(e.content))).toContain("Chapter 24");
    expect(entries.length).toBe(truth("frankenstein").chapters.length);
  });
});

describe.skipIf(!hasCorpus("alice"))("S10 on alice", () => {
  it("keeps the crocodile verse as rows and marks italics", async () => {
    const pbs = await run("alice", 6, 14);
    const rows = pbs.flatMap((p) =>
      p.blocks.flatMap((b) => (b.kind === "verse" ? b.rows.map(inlineText) : [])),
    );
    for (const l of truth("alice").verse[0].lines) expect(rows).toContain(l);
    const italic = pbs.flatMap((p) =>
      p.blocks.flatMap((b) =>
        b.kind === "paragraph" ? b.content.filter((c) => c.kind === "text" && c.style?.italic) : [],
      ),
    );
    expect(italic.map((c) => (c.kind === "text" ? c.text : ""))).toContain("very");
  });
});
