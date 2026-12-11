// Parts of a page kept that the clean-up or Readability left out: headings classed as headers
// or wrapped with an anchor, headings alone in their own component box, folded sections, note
// boxes without a full stop, caption boxes, captions inside a picture or a repeated item, and a
// paywall's boxes after the free body. A card for another page is set as a line, not a heading.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = async (html: string) => {
  const r = await convertHtml({ html, url: "https://news.example/2026/a-quiet-harbour", now: NOW });
  return article(r.epub as Uint8Array);
};
const page = (body: string) =>
  `<html><head><title>A quiet harbour | The Example News</title></head><body><header class="site-header"><nav><a href="/">Home</a></nav></header>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const body = (inner: string) =>
  page(`<main><article><h1>A quiet harbour</h1>${inner}</article></main>`);

describe("parts of a page kept", () => {
  it("keeps headings classed as headers and headings wrapped with an anchor link", async () => {
    const html = body(
      `${paras(1, 3)}<h2 class="header-anchor-post">The quay at dawn</h2>${paras(4, 3)}<div class="heading-wrapper"><h2 id="nets">Nets on the wall</h2><a href="#nets" aria-label="Link"><svg></svg></a></div>${paras(7, 3)}`,
    );
    const x = await convert(html);
    expect(x).toMatch(/<h2[^>]*>The quay at dawn<\/h2>/);
    expect(x).toMatch(/<h2[^>]*>Nets on the wall<\/h2>/);
    expect(x).toContain("Paragraph 9");
  });

  it("keeps a subheading alone in its own component box", async () => {
    const box = (inner: string) => `<div class="component-wrapper">${inner}</div>`;
    const html = body(
      `${box(paras(1, 4))}${box('<h2 class="heading">The quay at dawn</h2>')}${box(paras(5, 4))}`,
    );
    const x = await convert(html);
    expect(x).toMatch(/<h2[^>]*>The quay at dawn<\/h2>\s*<p>Paragraph 5/);
  });

  it("keeps a heading whose id carries an escaped space and a word of a consent box", async () => {
    const html = body(
      `${paras(1, 3)}<h2 id="h-4-nbsp-the-cookie-jar-on-the-quay-nbsp">The cookie jar on the quay</h2>${paras(4, 3)}`,
    );
    expect(await convert(html)).toMatch(/<h2[^>]*>The cookie jar on the quay<\/h2>/);
  });

  it("keeps a section folded until found", async () => {
    const html = body(
      `${paras(1, 3)}<h2>Later years</h2><section hidden="until-found"><p>Folded: the harbour was dredged again in the spring, and the fishing fleet came back for the summer season.</p>${paras(4, 2)}</section>`,
    );
    const x = await convert(html);
    expect(x).toContain("Folded: the harbour was dredged");
    expect(x).toContain("Paragraph 5");
  });

  it("leaves folds of links or table cells folded", async () => {
    const links = Array.from(
      { length: 8 },
      (_, i) => `<li><a href="https://news.example/p/${i}">Port ${i}</a></li>`,
    ).join("");
    const html = body(
      `${paras(1, 3)}<div class="navbox"><ul hidden="until-found">${links}</ul></div><table class="facts"><tr><th>Crew</th><td><div hidden="until-found">Folded cell: a long list of the crews of the harbour boats</div></td></tr></table>${paras(4, 3)}`,
    );
    const x = await convert(html);
    expect(x).not.toContain("Port 3");
    expect(x).not.toContain("Folded cell");
    expect(x).toContain("Paragraph 6");
  });

  it("keeps a linked heading alone in its wrapper as a heading", async () => {
    const html = body(
      `${paras(1, 3)}<div class="heading-box"><h2><a href="https://news.example/wiki/Quay">The quay</a></h2></div>${paras(4, 3)}`,
    );
    expect(await convert(html)).toMatch(/<h2[^>]*><a[^>]*>The quay<\/a><\/h2>/);
  });

  it("keeps a note box without a full stop and a version-changed note", async () => {
    const html = body(
      `${paras(1, 3)}<div class="note"><p>Tip: <a href="https://news.example/tides">tide tables</a> for the harbour mouth change every week in winter</p></div>${paras(4, 2)}<div class="versionchanged"><p><span>Changed in version 3.2: </span>the <a href="https://news.example/quay">quay</a> opens an hour earlier</p></div>${paras(6, 2)}`,
    );
    const x = await convert(html);
    expect(x).toContain("for the harbour mouth change every week in winter");
    expect(x).toMatch(/Changed in version 3\.2: the <a[^>]*>quay<\/a> opens an hour earlier/);
  });

  it("keeps a caption box beside a picture", async () => {
    const html = body(
      `${paras(1, 3)}<div class="image-block"><img src="https://news.example/i/quay.jpg" alt=""><div class="image__meta"><p>The quay in 1931, before the wall was raised. <a href="https://news.example/archive">Archive</a></p></div></div>${paras(4, 3)}`,
    );
    expect(await convert(html)).toContain("The quay in 1931, before the wall was raised.");
  });

  it("keeps a caption set inside a picture element", async () => {
    const html = body(
      `${paras(1, 3)}<figure><picture><source srcset="https://news.example/i/q.webp"><img src="https://news.example/i/q.jpg" alt=""><figcaption>The harbour wall after the storm in March.</figcaption></picture></figure>${paras(4, 3)}`,
    );
    expect(await convert(html)).toContain("The harbour wall after the storm in March.");
  });

  it("keeps the paywalled boxes that follow the free body", async () => {
    const html = body(
      `<div class="free-body">${paras(1, 4)}</div><div class="paywall">${para(5)}</div><div class="paywall"><p>Paragraph 6: after the meeting the council agreed to pay for the new harbour lights, which will go up in the spring before the season opens.</p></div>`,
    );
    const x = await convert(html);
    expect(x).toContain("Paragraph 5");
    expect(x).toContain("Paragraph 6: after the meeting");
  });

  it("sets a card for another page as a line, not a heading", async () => {
    const html = body(
      `${paras(1, 3)}<h2>The quay at dawn</h2>${paras(4, 3)}<h3><a href="https://news.example/2026/harbour-lights">Council pays for new harbour lights</a></h3><p>The lights go up in spring.</p>`,
    );
    const x = await convert(html);
    expect(x).toMatch(/<h2[^>]*>The quay at dawn<\/h2>/);
    expect(x).not.toMatch(/<h3[^>]*><a[^>]*>Council pays/);
    expect(x).toMatch(/<strong><a[^>]*>Council pays for new harbour lights<\/a><\/strong>/);
  });
});
