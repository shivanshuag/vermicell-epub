// WP-AL: typeset books, round 3 (W-761 … W-771).
import { describe, expect, it } from "vitest";
import { candidate, line, para, stats } from "../../test/stream.ts";
import type { Block, HeadingBlock, OutlineEntry } from "../types.ts";
import { inlinesText, isByline, keepBoldLook, settleHeadings } from "./s14-headings.ts";
import { contentsTitleOnce } from "./s18-assemble.ts";

const head = (text: string, page: number, y = 100, size = 14, bold = false, centred = false) =>
  candidate([line(text, 150, y, { page, size, bold })], centred ? { align: "center" } : {});
const long = (page: number, y = 300) =>
  para([
    line(
      "This paragraph runs on for long enough to be body text and not any kind of heading at all, with more than forty words in it so that the page it sits on is a page of text and never a title page, whatever else is on it.",
      50,
      y,
      { page, width: 300 },
    ),
    line("and more words.", 50, y + 12, { page }),
  ]);
const verse = (rows: string[], page: number, y: number, size = 10): Block =>
  ({
    kind: "verse",
    id: `v${page}-${y}`,
    pageIndex: page,
    box: { x: 50, y, width: 300, height: 12 * rows.length },
    lines: rows.map((r, i) => line(r, 150, y + size * 1.2 * i, { page, size })),
    rows: rows.map((r) => [{ kind: "text", text: r }]),
  }) as Block;
const entry = (title: string, pageIndex: number, children: OutlineEntry[] = []): OutlineEntry => ({
  title,
  target: { pageIndex },
  children,
});
const run = (blocks: Block[], outline: OutlineEntry[] = []) =>
  settleHeadings({ blocks, outline, outlineUsable: outline.length > 0, stats: stats() });
const headings = (blocks: Block[]) => blocks.filter((b): b is HeadingBlock => b.kind === "heading");
const text = (h: HeadingBlock) => `${inlinesText(h.label ?? [])} ${inlinesText(h.content)}`.trim();
const levels = (blocks: Block[]) =>
  Object.fromEntries(headings(blocks).map((h) => [text(h), h.level]));

/** Three chapters "Capítulo n" at size 20, each with a section head at 14 and body text. */
const chapters = (from: number, size = 20, bold = false) =>
  [0, 1, 2].flatMap((i) => [
    head(`Capítulo ${i + 1}`, from + i, 100, size, bold),
    long(from + i, 200),
    head(`Sección ${i + 1}`, from + i, 400, 14, true),
    long(from + i, 450),
  ]);

describe("W-761 front and back matter set larger than the chapters", () => {
  it("shares the chapters' level when it stands outside the chapter run", () => {
    const blocks = [
      head("Acerca del presente libro", 1, 100, 24),
      long(1),
      ...chapters(2),
      head("Acerca de los autores", 5, 100, 24),
      long(5),
    ];
    const out = run(blocks);
    expect(out.rules["W-761"]).toBe(1);
    const l = levels(out.blocks);
    expect(l["Capítulo 1"]).toBe(1);
    expect(l["Acerca de los autores"]).toBe(1);
    expect(l["Sección 1"]).toBe(2);
  });

  it("leaves a larger key with headings inside the chapter run alone", () => {
    const blocks = [...chapters(2)];
    blocks.splice(4, 0, head("A long display line between chapters", 2, 600, 24), long(2, 650));
    blocks.push(head("Another long display line here", 6, 100, 24), long(6));
    expect(run(blocks).rules["W-761"]).toBeUndefined();
  });
});

describe("W-762 part labels", () => {
  it("ranks a part key above the chapter key at one size", () => {
    const blocks = [
      head("Primera Parte", 1, 100, 20),
      long(1),
      ...chapters(2, 20, true),
      head("Segunda Parte", 5, 100, 20),
      long(5),
      ...chapters(6, 20, true),
    ];
    const l = levels(run(blocks).blocks);
    expect(l["Primera Parte"]).toBe(1);
    expect(l["Capítulo 1"]).toBe(2);
  });
});

describe("W-763 a chapter label in a style of its own", () => {
  it("takes the chapter key when set no smaller", () => {
    const blocks = [...chapters(1), head("Capítulo 4", 4, 100, 26), long(4)];
    const out = run(blocks);
    expect(out.rules["W-763"]).toBe(1);
    expect(levels(out.blocks)["Capítulo 4"]).toBe(levels(out.blocks)["Capítulo 1"]);
  });
});

describe("W-764 a title far below its chapter label", () => {
  it("joins the next heading on the page whatever the white space", () => {
    const blocks = [0, 1, 2].flatMap((p) => [
      head(`CAPÍTULO ${["I", "II", "III"][p]}`, p, 100, 20),
      head(`Title of part ${p + 1}`, p, 400, 16),
      long(p, 500),
    ]);
    const hs = headings(run(blocks).blocks);
    expect(hs.map(text)).toEqual([
      "CAPÍTULO I Title of part 1",
      "CAPÍTULO II Title of part 2",
      "CAPÍTULO III Title of part 3",
    ]);
  });
});

describe("W-765 title pages before the contents page", () => {
  it("makes their display lines title-page text", () => {
    const blocks = [
      head("A Series Name", 1, 100, 16),
      head("The Book Title", 2, 100, 24),
      head("Contents", 3, 100, 18),
      ...chapters(4),
    ];
    const out = run(blocks);
    expect(out.rules["W-765"]).toBe(2);
    const titles = headings(out.blocks).map(text);
    expect(titles).not.toContain("A Series Name");
    expect(titles).not.toContain("The Book Title");
    expect(titles).toContain("Contents");
  });

  it("makes the chapter labels on a second contents page contents lines", () => {
    const leader = (t: string, page: number, y: number) =>
      para([line(`${t} .................... ${y}`, 50, y, { page, width: 300 })]);
    const blocks = [
      head("Contents", 3, 100, 18),
      leader("Introduction", 3, 140),
      head("Capítulo 4", 4, 100, 14, true),
      leader("Ann Author", 4, 120),
      head("Capítulo 5", 4, 160, 14, true),
      leader("Bob Author", 4, 180),
      ...chapters(5),
    ];
    const out = run(blocks);
    const ids = headings(out.blocks).map((h) => h.pageIndex);
    expect(ids).not.toContain(4);
    expect(headings(out.blocks).map(text)).toContain("Capítulo 1");
  });

  it("keeps a heading on a page of running text before the contents", () => {
    // Two of them, so the key is no one-off (W-56.6).
    const blocks = [head("Prefacio", 1, 100, 24), long(1), head("Introducción", 2, 100, 24)];
    blocks.push(long(2), head("Contents", 3, 100, 18), ...chapters(4));
    const out = run(blocks);
    expect(out.rules["W-765"]).toBeUndefined();
    expect(headings(out.blocks).map(text)).toContain("Prefacio");
  });
});

describe("W-766 a title set in two heading blocks", () => {
  it("joins a heading that runs on in lower case", () => {
    const blocks = [0, 1].flatMap((p) => [
      head(`Un trilemma nel teatro ${p}:`, p, 100, 16),
      head("deridere, punire o mortificare?", p, 120, 16),
      long(p, 200),
    ]);
    const out = run(blocks);
    expect(out.rules["W-766"]).toBe(2);
    expect(headings(out.blocks).map(text)[0]).toBe(
      "Un trilemma nel teatro 0: deridere, punire o mortificare?",
    );
    expect(out.nav[0]?.label).toBe("Un trilemma nel teatro 0: deridere, punire o mortificare?");
  });

  it("keeps a description out of the bold term over it, where a page lists terms (W-2111)", () => {
    const term = (t: string, d: string, y: number) => [
      head(t, 0, y, 12, true),
      head(d, 0, y + 14, 12),
    ];
    const list = [
      ...term("Url: Uniform Resource Locator", "the text that is typed to reach a page", 100),
      ...term("Ftp: File Transfer Protocol", "a way to send files", 140),
    ];
    const out = run([...list, long(0, 200), long(1)]);
    expect(out.rules["W-2111"]).toBe(2);
    expect(headings(out.blocks).map(text)).not.toContain("a way to send files");
    expect(out.blocks.filter((b) => b.kind === "paragraph")).toHaveLength(4);
    // One title in two weights is a title.
    expect(run([...list.slice(0, 2), long(0, 200), long(1)]).rules["W-2111"]).toBeUndefined();
  });

  it("leaves two headings that each stand alone", () => {
    const blocks = [0, 1].flatMap((p) => [
      head(`Results ${p}`, p, 100, 16),
      head("Discussion", p, 120, 16),
      long(p, 200),
    ]);
    expect(run(blocks).rules["W-766"]).toBeUndefined();
  });

  it("keeps a joined title a heading where its two pieces were a style of their own", () => {
    // One article title in a size used nowhere else, set over two lines as two blocks.
    const blocks = [
      long(0, 400),
      head("Section one", 1, 100, 14, true),
      long(1, 200),
      head("Section two", 2, 100, 14, true),
      long(2, 200),
      head("3D printing", 3, 100, 30),
      head("and DIY", 3, 140, 30),
      long(3, 300),
    ];
    const out = run(blocks);
    expect(out.rules["W-766"]).toBe(1);
    expect(headings(out.blocks).map(text)).toContain("3D printing and DIY");
  });

  it("leaves a column of terms, each ending with a colon", () => {
    const blocks = [0, 1].flatMap((p) => [
      head(`ANC${p}:`, p, 100, 16),
      head("CODESA:", p, 120, 16),
      head("HEQC:", p, 140, 16),
      long(p, 200),
    ]);
    expect(run(blocks).rules["W-766"]).toBeUndefined();
  });
});

describe("W-2141 a lone bold line in the text of an early page", () => {
  const lone = (above: Block[], over: Partial<HeadingBlock> = {}) => {
    const out = run([
      ...chapters(1),
      ...above,
      {
        ...head("Payments are held back if:", 4, 380, 10, true),
        align: undefined,
        ...over,
      } as Block,
      para([line("1. You give no number;", 50, 400, { page: 4 })]),
    ]);
    return out.blocks.at(-2);
  };

  it("keeps its weight and its place under a heading and body text", () => {
    expect(lone([long(4)])).toMatchObject({ kind: "paragraph", className: "heading-like" });
  });

  it("is still title-page text where no body text stands above it", () => {
    expect(lone([])).toMatchObject({ kind: "paragraph", className: "title-page" });
  });

  it("is still title-page text where it is centred", () => {
    expect(lone([long(4)], { align: "center" })).toMatchObject({ className: "title-page" });
  });
});

describe("W-767 bylines", () => {
  it("reads person names", () => {
    expect(isByline("Carmela Covato e Chiara Meta")).toBe(true);
    expect(isByline("Paola De Vivo*")).toBe(true);
    expect(isByline("Ann O’Neil and J. Smith")).toBe(true);
    expect(isByline("INTRODUCTION TO THE PART ONE")).toBe(false);
    expect(isByline("Storia e museologia della scuola")).toBe(false);
    expect(isByline("Methods 2")).toBe(false);
    expect(isByline("Carmela Covato, Chiara Meta1")).toBe(true);
    expect(isByline("Results2")).toBe(false);
  });

  it("makes a key of bylines under the chapter titles plain text", () => {
    const names = ["Daniele Manacorda", "Carmela Covato", "Gregorio Sorgonà"];
    const blocks = [0, 1, 2].flatMap((p) => [
      head(`The chapter title number ${p + 1}`, p + 1, 100, 18),
      head(names[p] as string, p + 1, 140, 11, false, true),
      long(p + 1, 200),
    ]);
    const out = run(blocks);
    expect(out.rules["W-767"]).toBe(3);
    expect(headings(out.blocks).map(text)).not.toContain("Carmela Covato");
  });
});

describe("W-768 a chapter title that S9 set as verse", () => {
  it("is a heading in the key of the titles that are one", () => {
    const blocks = [
      head("A title on one line", 1, 100, 16, false, true),
      long(1, 200),
      verse(["A title that breaks", "over two lines"], 2, 100, 16),
      long(2, 200),
      head("Another title on one line", 3, 100, 16, false, true),
      long(3, 200),
    ];
    const out = run(blocks);
    expect(out.rules["W-768"]).toBe(1);
    expect(headings(out.blocks).map(text)).toContain("A title that breaks over two lines");
  });
});

describe("W-769 an outline that nests the chapters under the first", () => {
  it("lifts the children that continue the parent's number series", () => {
    const blocks = [1, 2, 3].flatMap((p) => [
      head(`${["I", "II", "III"][p - 1]}. Chapter ${p}`, p, 100, 18),
      long(p),
    ]);
    blocks.splice(2, 0, head("1.1 A section", 1, 500, 14), long(1, 550));
    const outline = [
      entry("I. Chapter 1", 1, [
        entry("1.1 A section", 1),
        entry("II. Chapter 2", 2),
        entry("III. Chapter 3", 3),
      ]),
    ];
    const out = run(blocks, outline);
    expect(out.rules["W-769"]).toBe(1);
    expect(out.nav.map((e) => e.label)).toEqual([
      "I. Chapter 1",
      "II. Chapter 2",
      "III. Chapter 3",
    ]);
    expect(out.nav[0]?.children.map((e) => e.label)).toEqual(["1.1 A section"]);
  });
});

describe("W-770 a chapter label, its byline, then its title", () => {
  it("skips the byline and takes the title over two blocks", () => {
    const blocks = [1, 2].flatMap((p) => [
      head(String(p), p, 100, 60),
      head("Tania Mikaela Garcia Roberto", p, 200, 14),
      head("NA SUPERFÍCIE DO TEXTO,", p, 260, 28, true),
      head("MARCAS DE EXCLUSÃO NUMERO", p, 300, 18),
      long(p, 400),
    ]);
    const outline = [1, 2].map((p) =>
      entry(`${p}. Na superfície do texto, marcas de exclusão numero`, p),
    );
    const out = run(blocks, outline);
    const hs = headings(out.blocks);
    expect(hs.map(text)).toEqual([
      "1 NA SUPERFÍCIE DO TEXTO, MARCAS DE EXCLUSÃO NUMERO",
      "2 NA SUPERFÍCIE DO TEXTO, MARCAS DE EXCLUSÃO NUMERO",
    ]);
    // The byline stays, as text after the heading.
    const after = out.blocks[out.blocks.indexOf(hs[0] as Block) + 1];
    expect(after?.kind).toBe("paragraph");
  });
});

describe("W-771 the printed contents has one entry", () => {
  const h = (id: string, text: string, pageIndex: number) => ({ ...head(text, pageIndex), id });
  const c = { kind: "contents", id: "contents-9", pageIndex: 9, title: "Indice" };
  it("drops the entry of a contents title heading on the contents pages", () => {
    const at = new Map<string, unknown>([
      ["ch2.xhtml#contents-9", c],
      ["ch3.xhtml#p10", h("p10", "Indice", 10)],
      ["ch3.xhtml#p12", h("p12", "Prefazione", 12)],
      ["ch9.xhtml#p152", h("p152", "Indice", 152)],
    ]);
    const nav = [
      { label: "Indice", href: "ch2.xhtml#contents-9", children: [] },
      { label: "Indice", href: "ch3.xhtml#p10", children: [] },
      { label: "Prefazione", href: "ch3.xhtml#p12", children: [] },
      { label: "Indice", href: "ch9.xhtml#p152", children: [] },
    ];
    contentsTitleOnce(nav, at as never, "ch2.xhtml#contents-9");
    expect(nav.map((e) => e.href)).toEqual([
      "ch2.xhtml#contents-9",
      "ch3.xhtml#p12",
      "ch9.xhtml#p152",
    ]);
  });
});

describe("W-56.6 a lone abstract label", () => {
  const label = (text: string, x = 50, size = 9, centred = false, nextPage = 0) => {
    const row = line(text, x, 180, { size, bold: true });
    for (const r of row.runs) r.font = "bold";
    const b = candidate([row], { align: centred ? "center" : undefined });
    const out = run([b, long(nextPage, 195), ...chapters(2)]);
    return keepBoldLook(out.blocks, stats()).blocks[0];
  };

  it.each(["Abstract", "Résumé"])("keeps %s flush and bold over its paragraph", (text) => {
    expect(label(text)).toMatchObject({
      kind: "paragraph",
      className: "bold",
      content: [{ kind: "text", text, style: { bold: true } }],
    });
  });

  it("leaves title-page text alone when larger, centred, offset or on a page of its own", () => {
    for (const b of [
      label("Abstract", 50, 18),
      label("Abstract", 50, 9, true),
      label("Abstract", 150),
      label("Abstract", 50, 9, false, 1),
      label("An introductory essay"),
    ])
      expect(b).toMatchObject({ kind: "paragraph", className: "title-page" });
  });
});
