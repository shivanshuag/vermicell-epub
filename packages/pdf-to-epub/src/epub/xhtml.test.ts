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
