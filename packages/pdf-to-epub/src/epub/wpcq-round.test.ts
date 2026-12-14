// WP-CQ: lists hang from their markers, and heavy discs read at body size.

import { describe, expect, it } from "vitest";
import type { Block, ListBlock } from "../types.ts";
import { stylesheet } from "./writer.ts";
import { hangOf, markerEm, renderBlocks } from "./xhtml.ts";

const text = (t: string) => [{ kind: "text" as const, text: t }];
const list = (markers: string[], ordered = false, children?: ListBlock): ListBlock => ({
  kind: "list",
  id: "l1",
  pageIndex: 0,
  ordered,
  items: markers.map((marker, i) => ({
    marker,
    content: text(`Item ${i + 1} with words enough to wrap on a narrow screen`),
    ...(i === markers.length - 1 && children ? { children } : {}),
  })),
});
const render = (blocks: Block[]) => renderBlocks(blocks, { images: {}, language: "en" });

describe("W-1258 a list hangs from its markers", () => {
  it("sizes the indent from the widest marker, in half ems", () => {
    expect(hangOf(["•"])).toBe(2);
    expect(hangOf(["1.", "2."])).toBe(3);
    expect(hangOf(["9.", "10."])).toBe(4);
    expect(hangOf(["(a)", "(b)"])).toBe(4);
    expect(hangOf(["iv)"])).toBe(4);
    expect(hangOf(["(viii)"])).toBe(6);
    // Wider than the stylesheet goes: the widest indent it has.
    expect(hangOf(["MMMMMM"])).toBe(9);
    expect(markerEm("10.")).toBeGreaterThan(markerEm("1."));
  });

  it("writes the marker and its space in one box and the indent class on the list", () => {
    const html = render([list(["1.", "2.", "10."], true)]);
    expect(html).toContain('<ol id="l1" class="marked hang hang-4">');
    expect(html).toContain('<li><span class="lbl">10. </span>Item 3');
    // The text a reader extracts still has the marker, a space and the words.
    expect(html.replace(/<[^>]+>/g, "")).toContain("1. Item 1 with");
  });

  it("gives a nested list its own indent inside its item", () => {
    const html = render([list(["•", "•"], false, list(["(a)", "(b)"], true))]);
    expect(html).toMatch(
      /<ul id="l1" class="marked hang hang-2">.*<li><span class="lbl">• <\/span>Item 2[^<]*<ol class="marked hang hang-4">/,
    );
  });

  it("has a rule for every indent, padding and pulling back by as much", () => {
    const css = stylesheet();
    for (let n = 2; n <= 9; n++) {
      const em = `${n / 2}em`;
      expect(css).toContain(`.hang-${n} > li { padding-left: ${em}; text-indent: -${em}; }`);
      expect(css).toContain(`.hang-${n} > li > .lbl { width: ${em}; }`);
      expect(css).toContain(
        `[dir="rtl"] .hang-${n} > li { padding-left: 0; padding-right: ${em}; }`,
      );
    }
    expect(css).toContain(".hang .lbl { display: inline-block; text-indent: 0;");
  });

  it("leaves the printed contents list without markers or indents", () => {
    const html = render([
      {
        kind: "contents",
        id: "c1",
        pageIndex: 0,
        entries: [{ content: text("Chapter one"), level: 1 }],
      } as Block,
    ]);
    expect(html).toContain('<ol class="marked"><li>Chapter one</li></ol>');
  });
});

describe("W-1259 heavy discs and large squares read at body size", () => {
  it("writes a heavy disc as a bullet, a square as a small square", () => {
    expect(render([list(["●", "●"])])).toContain('<span class="lbl">• </span>');
    expect(render([list(["○"])])).toContain('<span class="lbl">◦ </span>');
    expect(render([list(["■"])])).toContain('<span class="lbl">▪ </span>');
  });

  it("keeps every other marker as printed", () => {
    for (const m of ["•", "–", "➢", "✓", "◆", "*", "1.", "(a)", "iv)"])
      expect(render([list([m])])).toContain(`<span class="lbl">${m} </span>`);
  });
});
