import { describe, expect, it } from "vitest";
import type { Block } from "../types.ts";
import { renderBlocks } from "./xhtml.ts";

/**
 * Walks the markup's tags: throws on a closing tag that does not match the open one, and
 * returns the deepest nesting of <a> elements seen.
 */
function linkDepth(html: string): number {
  const open: string[] = [];
  let deepest = 0;
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w:-]*)[^>]*?(\/?)>/g)) {
    const [, closing, name, selfClosing] = m;
    if (selfClosing) continue;
    if (closing) {
      const top = open.pop();
      if (top !== name) throw new Error(`</${name}> closes <${top}>`);
      continue;
    }
    open.push(name as string);
    deepest = Math.max(deepest, open.filter((t) => t === "a").length);
  }
  if (open.length) throw new Error(`unclosed <${open.join("><")}>`);
  return deepest;
}

describe("a contents entry with a link inside (W-250)", () => {
  const contents: Block = {
    kind: "contents",
    id: "c1",
    pageIndex: 0,
    title: "Contents",
    entries: [
      {
        target: "ch002.xhtml#p4-b1",
        content: [
          { kind: "text", text: "What the evidence suggests", href: "ch003.xhtml#p9-b1" },
          { kind: "noteref", noteId: "n1", marker: "1" },
        ],
      },
      {
        content: [{ kind: "text", text: "Annex", href: "ch004.xhtml#p12-b1" }],
      },
    ],
  } as Block;
  const html = renderBlocks([contents], { images: {} });

  it("writes markup that parses, with no link inside a link", () => {
    expect(linkDepth(html)).toBe(1);
  });

  it("keeps the entry's own target, the text, and the note marker's id", () => {
    expect(html).toContain('<a href="ch002.xhtml#p4-b1">What the evidence suggests');
    expect(html).toContain('id="ref-n1"');
  });

  it("keeps an inner link when the entry has no target of its own", () => {
    expect(html).toContain('<a href="ch004.xhtml#p12-b1">Annex</a>');
  });
});

describe("W-1914 figures in the tables of a right-to-left book", () => {
  const table = (...cells: string[]): Block => ({
    kind: "figure",
    id: "t",
    pageIndex: 0,
    imageId: "",
    width: 1,
    alt: "",
    grid: { head: 0, rows: [cells.map((text) => ({ content: [{ kind: "text", text }] }))] },
  });

  it("marks figures with signs as left-to-right, and nothing else", () => {
    const html = renderBlocks([table("מגדר", ".79", "12")], { images: {}, language: "he" });
    expect(html).toContain('<td><span dir="ltr">.79</span></td>');
    expect(html).toContain("<td>12</td>");
    expect(html).toContain("<td>מגדר</td>");
  });

  it("sets a note's number apart from the year before it, but not a power", () => {
    const html = (text: string, sup: string) =>
      renderBlocks(
        [
          {
            kind: "paragraph",
            id: "p",
            pageIndex: 0,
            content: [
              { kind: "text", text },
              { kind: "text", text: sup, style: { sup: true } },
            ],
          } as Block,
        ],
        { images: {}, language: "he" },
      );
    expect(html("בשנת 2017.", "27")).toContain('2017.<sup dir="rtl">27</sup>');
    expect(html("בערך 10", "2")).toContain("10<sup>2</sup>");
    expect(html("שטח 5 m", "2")).toContain("m<sup>2</sup>");
  });

  it("leaves a left-to-right book as it was", () => {
    expect(renderBlocks([table("a", ".79")], { images: {}, language: "en" })).toContain(
      "<td>.79</td>",
    );
  });
});
