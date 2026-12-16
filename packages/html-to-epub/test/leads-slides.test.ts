// Pictures kept that were lost: an embed shown by its snapshot picture, a lead image served by a
// resizing proxy in another crop, the slides of a carousel above the text, a slideshow whose
// pictures link to their own pages (with its title), and gallery lists without list marks.

import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-01-01T00:00:00Z");
const para = (n: number, from = 1) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + from} of the article tells the reader something worth knowing about the subject at some length, so that it reads as running prose.</p>`,
  ).join("");

async function convert(page: string, url = "https://news.example/2026/a-story", head = "") {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A page</title>${head}</head><body>${page}</body></html>`,
    url,
    now: NOW,
    fetchImage: async (u) => {
      asked.push(u);
      return picture(800, 500);
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { r, text: article(r.epub), asked };
}

describe("an embed shown by its snapshot", () => {
  it("keeps the snapshot picture and drops the embed's link", async () => {
    const embed =
      '<figure><iframe src="https://embeds.example/frame/9f3a?token=abc" title="HTML embed"></iframe><img src="https://cdn.example/snapshots/chart-of-votes.png" alt=""></figure>';
    const { text, asked } = await convert(
      `<article><h1>A story</h1>${para(3)}${embed}${para(3, 4)}</article>`,
    );
    expect(asked).toContain("https://cdn.example/snapshots/chart-of-votes.png");
    expect(text).not.toContain("Embedded content");
  });
});

describe("a lead image through a resizing proxy", () => {
  const proxy = (crop: string, file: string) =>
    `https://img.example/resize/${crop}/?url=${encodeURIComponent(`https://store.example/photos/${file}`)}`;

  it("puts the page's own picture first, with its caption, when the share image is another crop", async () => {
    const head = `<meta property="og:image" content="${proxy("1200x630", "wagon-front-view.jpg")}">`;
    const lead = `<div class="hero"><img src="${proxy("420x280", "wagon-front-view.jpg")}" alt="The wagon from the front"><span class="caption">The wagon from the front, on a coast road</span></div>`;
    const inText = `<figure><img src="https://store.example/photos/dashboard.jpg" alt=""><figcaption>The dashboard</figcaption></figure>`;
    const { text } = await convert(
      `<header><h1>A story</h1>${lead}</header><article>${para(2)}${inText}${para(3, 3)}</article>`,
      "https://news.example/2026/a-story",
      head,
    );
    expect(text).toContain("The wagon from the front, on a coast road");
    expect(text.indexOf("wagon from the front")).toBeLessThan(text.indexOf("The dashboard"));
  });
});

describe("a carousel above the text", () => {
  const slide = (n: number, what: string) =>
    `<div class="slide"><figure><img src="https://cdn.example/gallery/bike-${what}.jpg" alt="The bike's ${what}"><figcaption>Slide ${n}: the bike's ${what}</figcaption></figure></div>`;

  it("puts back every slide the text does not show, in order", async () => {
    const carousel = `<div class="slides">${slide(1, "tank")}${slide(2, "exhaust")}${slide(3, "seat")}${slide(4, "tail-lamp")}</div>`;
    const body = `<figure><img src="https://cdn.example/gallery/bike-exhaust.jpg" alt=""><figcaption>Slide 2: the bike's exhaust</figcaption></figure>`;
    const { text } = await convert(
      `<main><h1>A story</h1>${carousel}<div class="body">${para(2)}${body}${para(3, 3)}</div></main>`,
    );
    expect(text).toContain("Slide 1: the bike's tank");
    expect(text).toContain("Slide 3: the bike's seat");
    expect(text).toContain("Slide 4: the bike's tail-lamp");
    expect(text.indexOf("Slide 1")).toBeLessThan(text.indexOf("Slide 4"));
    expect(text.split("Slide 2: the bike's exhaust").length).toBe(2);
  });
});

describe("a slideshow linking to each picture's own page", () => {
  const item = (slug: string, alt: string, file: string) =>
    `<li><figure><a href="https://museum.example/${slug}/"><img class="attachment-medium size-medium" src="https://museum.example/uploads/${file}.jpg" alt="${alt}"><figcaption>${alt}</figcaption></a></figure></li>`;

  it("keeps the pictures, their captions and the slideshow's title", async () => {
    const show = `<div class="slideshow"><h3>Brass Kettle</h3><ul>${item("brass-kettle-lid", "Brass Kettle Lid", "1931.4.12-lid")}${item("brass-kettle-handle", "Brass Kettle Handle", "1931.4.12-side")}${item("brass-kettle-spout", "Brass Kettle Spout", "1931.4.12-spout")}</ul></div>`;
    const { text, asked } = await convert(
      `<article><h1>The works</h1>${para(3)}${show}${para(3, 4)}</article>`,
      "https://museum.example/entries/the-works/",
    );
    for (const f of ["lid", "side", "spout"])
      expect(asked).toContain(`https://museum.example/uploads/1931.4.12-${f}.jpg`);
    expect(text).toContain("Brass Kettle Handle");
    expect(text).toMatch(/<h\d[^>]*>Brass Kettle<\/h\d>/);
  });

  it("leaves out a row of story cards whose pictures are post thumbnails", async () => {
    const card = (slug: string, title: string) =>
      `<li><figure><a href="https://museum.example/${slug}/"><img class="attachment-thumb size-thumb wp-post-image" src="https://museum.example/uploads/photo-${slug.length}.jpg" alt="${title}"><figcaption>${title}</figcaption></a></figure></li>`;
    const row = `<div><ul>${card("old-mills", "Old Mills")}${card("river-boats", "River Boats")}${card("iron-roads", "Iron Roads")}</ul></div>`;
    const { asked } = await convert(
      `<article><h1>The works</h1>${para(3)}${row}${para(3, 4)}</article>`,
      "https://museum.example/entries/the-works/",
    );
    expect(asked.some((u) => u.includes("/uploads/photo-"))).toBe(false);
  });
});

describe("gallery lists", () => {
  it("are written without list marks", async () => {
    const items = [1, 2, 3]
      .map(
        (i) =>
          `<li><a href="/images/pic${i}.htm"><img src="/thumbs/pic${i}.jpg" alt=""></a><span>View ${i} of the hall</span></li>`,
      )
      .join("");
    const { text } = await convert(
      `<main><h1>The hall</h1>${para(3)}<h2>Images</h2><ul>${items}</ul>${para(2, 4)}</main>`,
      "https://wiki.example/wiki/Hall",
    );
    expect(text).toContain("View 2 of the hall");
    expect(text).toMatch(/<ul class="gallery"/);
  });
});
