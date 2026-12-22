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

describe("W-1611 a display equation as MathML", () => {
  const images = {
    eq1: { href: "images/p1-1.png", mediaType: "image/png" as const, bytes: new Uint8Array() },
  };
  const equation = (mathml?: string): Block =>
    ({
      kind: "figure",
      id: "e1",
      pageIndex: 0,
      imageId: "eq1",
      width: 1,
      alt: "Equation (2): a over b",
      float: "equation",
      widthEm: 6,
      number: "2",
      ...(mathml ? { mathml } : {}),
    }) as Block;
  const math =
    '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mfrac><mi>a</mi><mi>b</mi></mfrac></math>';

  it("writes the MathML in place of the picture, keeping the number, with alt text and altimg", () => {
    const html = renderBlocks([equation(math)], { images });
    expect(html).toContain(
      '<div id="e1" class="equation"><math alttext="Equation (2): a over b" altimg="images/p1-1.png" xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mfrac>',
    );
    expect(html).toContain('</math><span class="eqno">(2)</span></div>');
    expect(html).not.toContain("<img");
    expect(linkDepth(html)).toBe(0);
  });

  it("keeps the picture when there is no MathML", () => {
    const html = renderBlocks([equation()], { images });
    expect(html).toContain('<img src="images/p1-1.png"');
    expect(html).not.toContain("<math");
  });
});
