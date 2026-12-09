// Content wrapped in custom elements (web components: tag names with a hyphen) keeps its
// headings, paragraphs and lists: an unknown element is not phrasing when it holds blocks.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const page = (body: string) =>
  `<html><head><title>A report</title></head><body><header><nav><a href="/">Home</a></nav></header>${body}</body></html>`;
const convert = (html: string) =>
  convertHtml({ html, url: "https://news.example/a-report", now: NOW });

const section = (i: number, tagName: string) =>
  `<section><${tagName} class="article-paragraph"><div class="rich-text"><h2>Heading number ${i}</h2><p>First paragraph ${i} ${words(40)}, with commas, and more.</p><p>Second paragraph ${i} ${words(40)}, with commas, and more.</p><ul><li>Bullet one of ${i} ${words(6)}</li><li>Bullet two of ${i} ${words(6)}</li></ul></div></${tagName}></section>`;

describe("custom elements", () => {
  for (const tagName of ["uni-article-paragraph", "x-block", "div"]) {
    it(`keeps headings, paragraphs and lists inside <${tagName}>`, async () => {
      const body = [1, 2, 3].map((i) => section(i, tagName)).join("");
      const html = page(
        `<main><article><h1>A report</h1>${body}<section><${tagName}><div class="rich-text"><h2>Try it</h2><p>Last words ${words(30)}.</p><p><small>Note: available to some users ${words(10)}.</small></p></div></${tagName}></section></article></main>`,
      );
      const x = article((await convert(html)).epub as Uint8Array);
      for (const i of [1, 2, 3]) {
        expect(x).toMatch(new RegExp(`<h2[^>]*>Heading number ${i}</h2>`));
        expect(x).toMatch(new RegExp(`<p[^>]*>First paragraph ${i} `));
        expect(x).toMatch(new RegExp(`<li[^>]*>Bullet two of ${i} `));
      }
      expect(x).toMatch(/<h2[^>]*>Try it<\/h2>/);
      expect(x).toContain("Note: available to some users");
    });
  }
});

describe("a section heading that shares the title's words", () => {
  it("is kept, while the title heading is not repeated", async () => {
    const html = `<html><head><title>Paper Lantern 3 lights up the long winter nights</title></head><body><main><article><h1>Paper Lantern 3 lights up the long winter nights</h1><p>Opening ${words(60)}, with commas, and more.</p><h2>How it works</h2><p>Middle ${words(60)}, with commas, and more.</p><h2>Try Paper Lantern 3</h2><p>Closing ${words(60)}, with commas, and more.</p></article></main></body></html>`;
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toMatch(/<h2[^>]*>Try Paper Lantern 3<\/h2>/);
    expect(x.match(/lights up the long winter nights/g)?.length ?? 0).toBeLessThanOrEqual(2);
  });
});

describe("a lone footnote whose link holds the superscript", () => {
  it("becomes a note, with the note's text after the article", async () => {
    const html = page(
      `<main><article><h1>A report</h1><p>Opening ${words(60)}, with commas, and more.</p><ul><li><b>For everyone</b> <a href="#footnote-1" id="footnote-source-1"><sup>1</sup></a>: try it ${words(8)}.</li><li>Second item ${words(8)}.</li></ul><p>Closing ${words(60)}, with commas, and more.</p></article><div class="footnotes"><div id="footnote-1"><a href="#footnote-source-1"><span>1</span></a><div><p><i>Disclaimer: open to readers over eighteen.</i></p></div></div></div></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain('epub:type="noteref"');
    expect(x).toContain("Disclaimer: open to readers over eighteen.");
  });
});
