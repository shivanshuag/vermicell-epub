// Web round A4: site chrome left in the article (cards with an overlay link, call-to-action
// boxes, a post's meta and action lines).
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = (html: string, url = "https://news.example/story") =>
  convertHtml({ html, url, now: NOW });
const text = (r: Awaited<ReturnType<typeof convert>>) =>
  article(r.epub as Uint8Array).replace(/<[^>]+>/g, " ");

describe("cards whose link is an empty box over the card", () => {
  it("are read as links, so a grid of them is not the article", async () => {
    const card = (i: number) =>
      `<article class="card"><a class="absolute inset-0" aria-labelledby="t${i}" href="/v/${i}"></a><div><a href="/topic/${i}">TOPIC ${i}</a><h4 id="t${i}">Another film about ${words(8, "place")}, number ${i}</h4></div></article>`;
    const grid = `<div class="flex gap-4">${Array.from({ length: 12 }, (_, i) => card(i)).join("")}</div>`;
    const html = `<html><head><title>A film</title></head><body><main>${grid}<div><h2>A film</h2><div class="article-content"><p>On a small island, ${words(90, "tide")}, members of a community live, work, and decide, as they always have, whether to stay.</p></div></div></main></body></html>`;
    const r = await convert(html);
    expect(r.gaveUp).toBeUndefined();
    expect(text(r)).toContain("On a small island");
    expect(text(r)).not.toContain("Another film about");
  });
});

describe("chrome around a post", () => {
  const ps = Array.from(
    { length: 4 },
    (_, i) => `<p>Paragraph ${i + 1} ${words(50)}, with commas, and more.</p>`,
  ).join("");
  it("drops a call-to-action box, the post's meta line and its action bar", async () => {
    const html = `<html><head><title>Story</title></head><body><main><div class="post"><div class="post-meta"><span>an old post from 2016</span> · <span>gift link</span></div><h1>Story</h1>${ps}<div class="post-actions"><a href="#">Fave · 1</a></div></div><section class="cta-content"><p>Every article here is written by experts and checked with care for you to read.</p><p>Will you support us today?</p></section></main></body></html>`;
    const r = await convert(html);
    const t = text(r);
    expect(t).toContain("Paragraph 4");
    expect(t).not.toContain("gift link");
    expect(t).not.toContain("Fave");
    expect(t).not.toContain("support us today");
  });
});

describe("the site's own lines in the text", () => {
  const ps = Array.from(
    { length: 5 },
    (_, i) => `<p>Paragraph ${i + 1} ${words(50)}, with commas, and more.</p>`,
  ).join("");
  it("drops affiliate notes and newsletter pitches, wherever they sit", async () => {
    const html = `<html><head><title>Story</title></head><body><article><p>Was this email forwarded to you? Subscribe here!</p><p>Disclosure: This post may contain affiliate links which provide us a small commission.</p>${ps}<p>If you like Some Blog, sign up for our email list and we will send you new posts.</p><p>Notes</p><p>1 A note on the text.</p></article></body></html>`;
    const t = text(await convert(html));
    expect(t).toContain("Paragraph 5");
    expect(t).toContain("A note on the text");
    expect(t).not.toContain("forwarded to you");
    expect(t).not.toContain("affiliate links");
    expect(t).not.toContain("sign up for our email list");
  });
  it("drops other posts as cards and a closing aside", async () => {
    const cards = `<div><article><h3><a href="/a">Another post</a></h3><p>Its summary in a line.</p></article><article><p></p></article><article><h3><a href="/b">A third post</a></h3></article></div>`;
    const html = `<html><head><title>Story</title></head><body><main><div class="post-body">${ps}${ps}${cards}<aside><h2>Explore more from us</h2><div><p>Docs</p><p>Everything you need in one place.</p></div></aside></div></main></body></html>`;
    const t = text(await convert(html));
    expect(t).toContain("Paragraph 5");
    expect(t).not.toContain("Another post");
    expect(t).not.toContain("Explore more");
  });
});

describe("a commenter's name", () => {
  it("is not taken for the article's author", async () => {
    const html = `<html><head><title>Story</title></head><body><article><p>${words(200)}.</p></article><ol class="comment-list"><li class="comment"><div class="comment-author"><b class="author-name">Pat in Town</b></div><p>Lovely.</p></li></ol></body></html>`;
    const r = await convert(html);
    expect(r.report.metadata?.authors.map((a) => a.name)).not.toContain("Pat in Town");
  });
});
