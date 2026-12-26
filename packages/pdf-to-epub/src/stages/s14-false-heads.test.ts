import { describe, expect, it } from "vitest";
import type { Block, HeadingBlock, Line, ParagraphBlock } from "../types.ts";
import { inlinesText } from "./s14-headings.ts";
import { loneNumbers } from "./s14-lone-numbers.ts";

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

it("a text taken back keeps its words", () => {
  const blocks = [prose(), head("36"), prose()];
  loneNumbers(blocks, [], BODY, none);
  expect(blocks.map((b) => (b.kind === "paragraph" ? inlinesText(b.content) : ""))[1]).toBe("36");
});
