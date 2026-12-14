// Shapes from sites the rules had not met: a list of points Readability left out between kept
// paragraphs, a standfirst set as an h2 under the headline, a field whose label is hidden, text
// in components named "cmp-text", a section heading nested in a title box beside its buttons,
// and a glossary word whose class says it opens a pop-up.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = (html: string) =>
  convertHtml({ html, url: "https://news.example/2026/a-quiet-harbour", now: NOW });
const page = (body: string, title = "A quiet harbour") =>
  `<html><head><title>${title} | The Example News</title></head><body><header class="site-header"><nav><a href="/">Home</a></nav></header>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const text = async (html: string) => article((await convert(html)).epub as Uint8Array);

describe("pages from new sites", () => {
  it("keeps a list of points between two paragraphs of the text", async () => {
    const item = (i: number) =>
      `<li><p><strong>Point ${i}:</strong> the tide tables ${words(14, "tide")} for the boats.</p></li>`;
    const list = `<ul>${[1, 2, 3].map(item).join("")}</ul>`;
    const x = await text(
      page(
        `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${list}${paras(4, 3)}</article></main>`,
      ),
    );
    expect(x).toContain("Point 2:");
    expect(x.indexOf("Paragraph 3")).toBeLessThan(x.indexOf("Point 1:"));
    expect(x.indexOf("Point 3:")).toBeLessThan(x.indexOf("Paragraph 4"));
  });

  it("puts back a standfirst set as an h2 right under the headline", async () => {
    const x = await text(
      page(
        `<main><article><div class="head"><h1>A quiet harbour</h1><h2 class="alt">The ferry stops for the winter, and the town turns to the old coastal bus.</h2></div><div class="body">${paras(1, 6)}</div></article></main>`,
      ),
    );
    expect(x).toContain("The ferry stops for the winter");
  });

  it("keeps a field whose label is hidden and text components named cmp-text", async () => {
    const summary = `<div class="field field--label-hidden"><p>The summary: ${words(30, "summary")}.</p></div>`;
    const comp = (i: number) =>
      `<div class="cmp-text"><p>Paragraph ${i}: ${words(45)}, as always.</p></div>`;
    const x = await text(
      page(`<main><h1>A quiet harbour</h1>${summary}${[1, 2, 3, 4, 5].map(comp).join("")}</main>`),
    );
    expect(x).toContain("The summary:");
    expect(x).toContain("Paragraph 5:");
  });

  it("keeps a section heading set in a title box beside its buttons", async () => {
    const head = (t: string) =>
      `<div class="section-header"><div class="section-title"><h2>${t}</h2></div><div class="section-button"><button aria-label="Expand"><span class="icon"></span></button></div></div>`;
    const x = await text(
      page(
        `<main><article><h1>A quiet harbour</h1>${para(1)}<section>${head("How the ferry runs")}<div class="section-body">${paras(2, 2)}</div></section><section>${head("When it stops")}<div class="section-body">${paras(4, 2)}</div></section></article></main>`,
      ),
    );
    expect(x).toMatch(/<h2[^>]*>How the ferry runs<\/h2>/);
    expect(x).toMatch(/<h2[^>]*>When it stops<\/h2>/);
  });

  it("drops a heading's self-link labelled for screen readers, not the heading", async () => {
    const head = (id: string, t: string) =>
      `<h2 id="${id}"><a id="${id}-1" href="#${id}-1" class="x1"><span><svg viewBox="0 0 24 24"><line x1="2" y1="8" x2="22" y2="8"></line></svg><span class="x2">Link to this heading</span></span></a>${t}</h2>`;
    const x = await text(
      page(
        `<main><article><h1>A quiet harbour</h1>${para(1)}${head("ferry", "How the ferry runs")}${paras(2, 2)}${head("winter", "When it stops")}${paras(4, 2)}</article></main>`,
      ),
    );
    expect(x).not.toContain("Link to this heading");
    expect(x).toMatch(/<h2[^>]*>How the ferry runs<\/h2>/);
  });

  it("keeps a word in a sentence whose class says it opens a pop-up", async () => {
    const p = `<p>The harbour master checks the <a href="#" class="glossary-modal">mooring lines</a> every morning before the boats go out to sea, ${words(30)}.</p>`;
    const x = await text(
      page(`<main><article><h1>A quiet harbour</h1>${para(1)}${p}${paras(2, 3)}</article></main>`),
    );
    expect(x).toContain("mooring lines");
  });
});
