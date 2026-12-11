// Text that went missing or ran together: a note box of linked sentences, the article's own
// header marked as a masthead, numbered steps whose labels are headings, labels and values set
// apart by CSS only, a caption and its credit in two boxes, a body cut into one "paywall" box
// per paragraph, and a body split in two boxes around an ad.
import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture, unzip } from "./helpers.ts";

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
const nav = (epub: Uint8Array) =>
  Object.entries(unzip(epub))
    .filter(([k]) => /nav\.xhtml$/.test(k))
    .map(([, v]) => strFromU8(v))
    .join("");

describe("text that went missing or ran together", () => {
  it("keeps a note box of a few sentences that link as they go", async () => {
    const link = (t: string) => `<a href="https://news.example/guide/${t.length}">${t}</a>`;
    const note = `<div class="note"><p><strong>Note</strong></p><p>The ferry runs only in summer, so ${link("check the summer timetable")} before you set out; in winter the ${link("coastal bus from the station")} stops at the old pier twice a day instead of the boat.</p></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${note}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("The ferry runs only in summer");
    expect(x).toContain("stops at the old pier");
    expect(x).toContain("Paragraph 6");
  });

  it("still drops a linked box that pitches or links to other pages", async () => {
    const link = (t: string) => `<a href="https://news.example/more/${t.length}">${t}</a>`;
    const pitch = `<div class="note"><p>Enjoyed this? ${link("Subscribe to our newsletter")} for more stories like this one, and ${link("follow us")} to hear about new walks along the coast every week.</p></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${pitch}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 6");
    expect(x).not.toContain("Subscribe to our newsletter");
  });

  it("keeps the standfirst of a post header whose classes name a masthead", async () => {
    const header = `<section class="post-header post-header--masthead"><div class="post-header__body" role="banner"><div class="post-header__title"><h1>A quiet harbour</h1></div><div class="share-tools"><a href="https://social.example/share">Share</a></div><div class="post-masthead__description"><p>Where the fishing boats still come in at dawn, and the town wakes up to the sound of the market on the quay below.</p></div></div></section>`;
    const html = page(`<main>${header}<article>${paras(1, 6)}</article></main>`);
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Where the fishing boats still come in at dawn");
    expect(x).toContain("Paragraph 6");
    expect(x).not.toContain(">Share<");
  });

  it("keeps numbered steps whole, their labels in bold and out of the contents", async () => {
    const step = (i: number) =>
      `<li class="method-steps__item"><div class="method-steps__wrap"><h3 class="method-steps__label">step ${i}</h3><div class="editor-content"><p>Step ${i} text: ${words(30, "stir")} until it thickens.</p></div></div></li>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}<h2>Method</h2><ol class="method-steps">${[1, 2, 3, 4, 5].map(step).join("")}</ol><h2>Serving</h2>${paras(4, 2)}</article></main>`,
    );
    const epub = (await convert(html)).epub as Uint8Array;
    const x = article(epub);
    for (const i of [1, 2, 3, 4, 5])
      expect(x).toMatch(
        new RegExp(`<li><p><strong>step ${i}</strong></p>\\s*<p>Step ${i} text:[^<]*</p></li>`),
      );
    expect(nav(epub)).toContain("Method");
    expect(nav(epub)).not.toContain("step 1");
  });

  it("keeps a heading that names each item of a numbered list", async () => {
    const item = (i: number, name: string) =>
      `<li><h2>${i}. ${name}</h2><p>${words(40)} and more about ${name.toLowerCase()}.</p></li>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}<ol>${item(1, "The harbour wall")}${item(2, "The fish market")}${item(3, "The lighthouse")}</ol></article></main>`,
    );
    const epub = (await convert(html)).epub as Uint8Array;
    expect(nav(epub)).toContain("The fish market");
  });

  it("sets a label apart from its value and a box after a value on a new line", async () => {
    const facts = `<ul class="facts-list"><li class="facts-list__item"><span class="facts-list__label">kcal</span>354<div class="facts-list__note">low</div></li><li class="facts-list__item"><span class="facts-list__label">fat</span>12g</li><li class="facts-list__item"><label>Servings</label>4</li></ul>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${facts}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("kcal 354");
    expect(x).toContain("fat 12g");
    expect(x).toContain("Servings 4");
    expect(x).not.toContain("354low");
  });

  it("keeps a caption and its credit apart when both are boxes in a caption box", async () => {
    const slide = `<div class="slide"><img src="https://news.example/img/wall.jpg" width="1200" height="800" alt="The harbour wall"><div class="slide-caption" itemprop="caption"><div class="slide-description">The harbour wall at low tide</div><div class="slide-byline">Jane Doe</div></div></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${slide}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("The harbour wall at low tide Jane Doe");
  });

  it("keeps a figure's photo credit printed beside its caption", async () => {
    const fig = `<figure><div class="picture-box"><img src="https://news.example/img/wall.jpg" width="1200" height="800" alt="The harbour wall"><p class="image-copyright">Jane Doe/Photo Agency</p></div><figcaption>The harbour wall at low tide</figcaption></figure>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${fig}${paras(4, 3)}</article></main>`,
    );
    const pic = picture(800, 500);
    const res = await convertHtml({
      html,
      url: "https://news.example/2026/a-quiet-harbour",
      now: NOW,
      fetchImage: async () => pic,
    });
    const x = article(res.epub as Uint8Array);
    expect(x).toMatch(/The harbour wall at low tide <span class="credit">Jane Doe\/Photo Agency/);
  });

  it("keeps a body sent as one paywall box per paragraph", async () => {
    const box = (p: string) => `<div class="paywall"><div class="body-paragraph">${p}</div></div>`;
    const short = (i: number) => `<p>Short paragraph ${i} of the story.</p>`;
    const body = [para(1), short(2), para(3), short(4), para(5), short(6)].map(box).join("");
    const html = page(
      `<main><article><h1>A quiet harbour</h1><div class="article-body">${body}</div></article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    for (const i of [2, 4, 6]) expect(x).toContain(`Short paragraph ${i}`);
    expect(x).toContain("Paragraph 5");
  });

  it("joins an article body split in two boxes around an ad", async () => {
    const html = page(
      `<div class="page"><h1>A quiet harbour</h1><div class="grid"><div class="col"><div class="cell"><div class="post-content">${paras(1, 6)}</div></div></div><div class="ad-slot">Advertisement</div><div class="row"><div class="wide"><div class="cell"><div class="post-content">${paras(7, 3)}</div></div></div></div></div></div>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 1:");
    expect(x).toContain("Paragraph 9:");
    expect(x.indexOf("Paragraph 6:")).toBeLessThan(x.indexOf("Paragraph 7:"));
  });
});
