// Pictures set among the article's paragraphs keep their place and their captions: a wrapper
// Readability drops or never takes in, a caption box inside a box that also names a caption,
// a caption <div> Readability turns into a bare paragraph.
import { describe, expect, it } from "vitest";
import { parseHtml, textOf } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { figuresFromCaptions } from "../src/preclean.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const para = (i: number) => `<p>Paragraph ${i} ${words(50)}, with commas, and more.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const page = (body: string) =>
  `<html><head><title>A report</title></head><body><header><nav><a href="/">Home</a></nav></header>${body}</body></html>`;
const pic = picture(800, 500);
const convert = (html: string, images = false) =>
  convertHtml({
    html,
    url: "https://news.example/a-report",
    now: NOW,
    fetchImage: images ? async () => pic : undefined,
  });

describe("pictures among the paragraphs", () => {
  it("keeps a figure whose wrapper's class names media, with its caption, in place", async () => {
    const fig = `<div class="block-media media-module"><div class="media-wrapper"><figure><img src="/one.jpg" alt="A ship"><figcaption>The ship leaves the harbour at dawn, its crew on deck.</figcaption></figure></div></div>`;
    const html = page(
      `<main><article><h1>A report</h1>${paras(1, 3)}${fig}${paras(4, 3)}</article></main>`,
    );
    for (const images of [false, true]) {
      const x = article((await convert(html, images)).epub as Uint8Array);
      expect(x).toContain("The ship leaves the harbour at dawn");
      expect(x.indexOf("Paragraph 3")).toBeLessThan(x.indexOf("The ship leaves"));
      expect(x.indexOf("The ship leaves")).toBeLessThan(x.indexOf("Paragraph 4"));
    }
  });

  it("keeps a figure in a wrapper beside the paragraphs' own", async () => {
    const block = (from: number) => `<div class="text-block">${paras(from, 3)}</div>`;
    const fig = `<div class="wide-wrapper"><figure class="styled-figure"><div class="figure-box"><span><img src="/two.jpg" alt="A field"></span><span class="figure-copyright">Agency</span></div><figcaption><div><p>Farmers cut the field before the storm reached the valley.</p></div></figcaption></figure></div>`;
    const html = page(
      `<main><article><h1>A report</h1>${block(1)}${fig}${block(4)}</article></main>`,
    );
    const x = article((await convert(html, true)).epub as Uint8Array);
    expect(x).toContain("Farmers cut the field before the storm");
    expect(x.indexOf("Paragraph 3")).toBeLessThan(x.indexOf("Farmers cut"));
    expect(x.indexOf("Farmers cut")).toBeLessThan(x.indexOf("Paragraph 4"));
  });

  it("leaves out a card for another story and a figure after the text", async () => {
    const card = `<div class="media-card"><a href="/other-story"><figure><img src="/card.jpg" alt=""><figcaption>Another story you might like</figcaption></figure></a></div>`;
    const late = `<div class="media-strip"><figure><img src="/late.jpg" alt=""><figcaption>A picture under the article</figcaption></figure></div>`;
    const html = page(
      `<main><article><h1>A report</h1>${paras(1, 3)}${card}${paras(4, 3)}</article></main>${late}`,
    );
    const x = article((await convert(html, true)).epub as Uint8Array);
    expect(x).not.toContain("Another story you might like");
    expect(x).not.toContain("A picture under the article");
  });
});

describe("captions", () => {
  it("reads the caption inside a box whose own class names a caption", async () => {
    const d = await parseHtml(
      `<html><body><article><p>${words(40)}</p><div class="wp-caption alignnone"><a href="/big.jpg"><img src="/a.jpg" alt="A map"></a><p class="wp-caption-text">The coast from the north, with the three stations marked.</p></div><p>${words(40)}</p></article></body></html>`,
    );
    expect(figuresFromCaptions(d)).toBe(1);
    expect(textOf(d.querySelector("figure figcaption"))).toBe(
      "The coast from the north, with the three stations marked.",
    );
  });

  it("takes a figure's own text as its caption when no element names one", async () => {
    // A caption <div> with only text, which Readability turns into a bare <p>.
    const fig = `<figure class="figure"><img src="/three.jpg" alt="Three people at a table"><div class="figure-content"><div class="figure-caption">Three leaders meet at the summit on Thursday.</div><div class="figure-credit">(Pool Photo)</div></div></figure>`;
    const html = page(
      `<main><article><h1>A report</h1>${paras(1, 3)}${fig}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html, true)).epub as Uint8Array);
    expect(x).toMatch(/<figcaption>[^<]*Three leaders meet at the summit on Thursday\./);
    expect(x).toContain("(Pool Photo)");
  });
});

// A sibling heading stops the slot walk at img.
it("wraps a bare preview below a heading without moving its new figure inside itself", async () => {
  const html = page(
    `<section><div><div hidden><img alt="Selected painting preview" id="preview"><div><h2></h2></div></div></div>
    <div class="caption"><span>Painting credit</span></div></section>
    <article><h1>A report</h1>${paras(1, 6)}</article>`,
  );
  const doc = await parseHtml(html);
  expect(figuresFromCaptions(doc)).toBe(1);
  expect(doc.querySelector("figure > img#preview")?.isConnected).toBe(true);
  expect(doc.querySelector("figcaption")?.textContent).toBe("Painting credit");
  expect(doc.querySelector("h2")).toBeTruthy();
  expect((await convert(html)).epub).toBeDefined();
});
