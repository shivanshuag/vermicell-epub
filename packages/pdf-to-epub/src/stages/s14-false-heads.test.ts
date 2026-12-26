import { describe, expect, it } from "vitest";
import type { Block, HeadingBlock, Line, ParagraphBlock } from "../types.ts";
import { bylines } from "./s14-bylines.ts";
import { inlinesText } from "./s14-headings.ts";
import { loneNumbers } from "./s14-lone-numbers.ts";
import { signatures } from "./s14-signatures.ts";

const BODY = 10;
interface Look {
  page?: number;
  y?: number;
  size?: number;
  bold?: boolean;
}
let n = 0;
const line = (text: string, { page = 0, y = 14 * n, size = BODY, bold = false }: Look): Line =>
  ({
    pageIndex: page,
    text,
    size,
    baseline: y,
    box: { x: 50, y, width: text.length * 5, height: size },
    runs: [{ text, font: "F", size, x: 50, width: 9, style: { bold, italic: false } }],
  }) as unknown as Line;
const para = (text: string, look: Look = {}): ParagraphBlock => {
  n++;
  return {
    kind: "paragraph",
    id: `b${n}`,
    pageIndex: look.page ?? 0,
    lines: [line(text, look)],
    content: [{ kind: "text", text }],
  };
};
const head = (text: string, look: Look = {}, source: HeadingBlock["source"] = "style") =>
  ({
    ...para(text, look),
    kind: "heading",
    level: 2,
    navLabel: text,
    chapterStart: false,
    source,
  }) as HeadingBlock;
const prose = (page = 0) => para("The samples were taken in the morning.", { page });
const entries = (blocks: Block[]) =>
  blocks.flatMap((b) =>
    b.kind === "heading" ? [{ target: b.id, label: b.navLabel, depth: b.level }] : [],
  );
const left = (blocks: Block[]) => entries(blocks).map((e) => e.label);
const none = () => {};

describe("W-2273 numbers alone", () => {
  const numbers = (blocks: Block[]) => {
    const nav = loneNumbers(blocks, entries(blocks), BODY, none);
    expect(nav.map((e) => e.label)).toEqual(left(blocks));
    return left(blocks);
  };

  it("that count something or stand in a row are text", () => {
    const amounts = ["55%", "~2%", "17×", "US$59", "14,900", "10 12"];
    expect(numbers(amounts.flatMap((t) => [head(t), prose()]))).toEqual([]);
    expect(numbers([prose(), head("1"), head("2"), head("3"), prose()])).toEqual([]);
  });

  it("at the foot of pages are page numbers", () => {
    const foot = (page: number) => [prose(page), head(`${page + 3}`, { page, y: 750 })];
    expect(numbers([...foot(4), ...foot(5), ...foot(6)])).toEqual([]);
  });

  it("with no neighbour in the book are no chapter's", () => {
    expect(numbers([prose(), head("36", { size: 20 }), prose()])).toEqual([]);
  });

  it("stay where chapters open with them", () => {
    const chapter = (t: string, page: number) => [head(t, { page, size: 20 }), prose(page)];
    expect(numbers([...chapter("1", 2), ...chapter("2", 9)])).toEqual(["1", "2"]);
    expect(numbers([...chapter("๑", 2), ...chapter("๒", 2)])).toEqual(["๑", "๒"]);
    expect(numbers([prose(), head("04"), prose(), head("05 Later"), prose()])).toEqual([
      "04",
      "05 Later",
    ]);
    // A year, the only one of its book; a number that opens its page.
    expect(numbers([prose(), head("1861"), prose(), ...chapter("7", 3)])).toEqual(["1861", "7"]);
    expect(numbers([prose(), head("36", {}, "tags"), prose()])).toEqual(["36"]);
  });
});

describe("W-2274 signatures and quoted capitals", () => {
  const signed = (blocks: Block[]) => {
    signatures(blocks, entries(blocks), BODY, none);
    return left(blocks);
  };
  const book = ["One", "Two", "Three"].map((t) => head(t, { size: 16 }));

  it("are text again, as printed", () => {
    const blocks = [...book, para("“Yours truly,"), head("“VIOLET HUNTER.”", { bold: true })];
    expect(signed(blocks)).toEqual(["One", "Two", "Three"]);
    expect(blocks[4]).toMatchObject({ kind: "paragraph", className: "bold" });
    expect(signed([...book, para("Yours sincerely,"), head("LORD MOOR")])).toHaveLength(3);
    expect(signed([...book, para("The notice said:"), head("“LOST A DOG”")])).toHaveLength(3);
  });

  it("other capitals stay headings", () => {
    expect(signed([...book, prose(), head("THE LETTER")])).toHaveLength(4);
    expect(signed([...book, para("Yours truly,"), head("ANNEX 2")])).toHaveLength(4);
    // A book that titles its parts with quotations; one that opens a page.
    expect(signed([prose(), head("“LOST”"), prose(), head("“FOUND”")])).toHaveLength(2);
    expect(signed([...book, para("It ended."), head("“LOST”", { page: 1 })])).toHaveLength(4);
  });
});

describe("W-2275 bylines", () => {
  const by = (blocks: Block[]) => bylines(blocks, entries(blocks), none);

  it("below a title head nothing", () => {
    const blocks = [head("A Winter Sky", { size: 24 }), head("by Ada Lake", { size: 14 }), prose()];
    expect(by(blocks).map((e) => e.label)).toEqual(["A Winter Sky"]);
    expect(blocks[1]).toMatchObject({ kind: "paragraph", role: "byline" });
  });

  it("give their entry to a title left as text", () => {
    const blocks = [
      para("Cielo d’inverno", { size: 24 }),
      head("di Ada Lago e Ugo de Riva"),
      prose(),
    ];
    expect(by(blocks).map((e) => [e.label, e.target])).toEqual([
      ["Cielo d’inverno", blocks[0]?.id],
    ]);
    expect(blocks[0]).toMatchObject({ kind: "heading" });
  });

  it("titles that open with such a word stay", () => {
    for (const t of ["By the River", "Por qué", "By Road and Rail", "di Roma"])
      expect(by([head("Part", { size: 24 }), head(t), prose()])).toHaveLength(2);
    expect(by([prose(), head("by Ada Lake"), prose()])).toHaveLength(1);
  });
});

it("a text taken back keeps its words", () => {
  const blocks = [prose(), head("36"), prose()];
  loneNumbers(blocks, [], BODY, none);
  expect(blocks.map((b) => (b.kind === "paragraph" ? inlinesText(b.content) : ""))[1]).toBe("36");
});
