// Text kept that was lost: a figure's own caption over the caption of a screen-reader figure
// nested in it, a slider of thumbnails that open in a lightbox (with its heading), and margin
// notes worded alike beside two charts.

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

async function convert(page: string, url = "https://news.example/2026/a-story") {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A page</title></head><body>${page}</body></html>`,
    url,
    now: NOW,
    fetchImage: async (u) => {
      asked.push(u);
      return picture(800, 500);
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { text: article(r.epub), asked };
}

describe("a figure with a figure nested in it", () => {
  it("keeps the figure's own caption, not the nested one's", async () => {
    const fig =
      '<figure><div class="slider"><img src="https://cdn.example/a/before.jpg" alt="Before"><img src="https://cdn.example/a/after.jpg" alt="After"><figure class="sr"><img src="https://cdn.example/a/before.jpg" alt=""><figcaption>Before and after images</figcaption></figure></div><figcaption>The river bank before the flood and a week after it, seen from the bridge</figcaption></figure>';
    const { text } = await convert(
      `<article><h1>A story</h1>${para(3)}${fig}${para(3, 4)}</article>`,
    );
    expect(text).toContain("The river bank before the flood and a week after it");
  });
});

describe("a slider of thumbnails that open in a lightbox", () => {
  it("keeps its pictures and its heading", async () => {
    const items = ["plan", "section", "elevation"]
      .map(
        (n) =>
          `<li class="slide"><button type="button" data-toggle="modal" aria-label="Open image: ${n}"><img src="https://cdn.example/up/house-${n}-300x200.jpg" srcset="https://cdn.example/up/house-${n}-300x200.jpg 300w, https://cdn.example/up/house-${n}-1024x683.jpg 1024w" alt=""><span class="zoom"><svg viewBox="0 0 8 8"><path d="M0 0h8"/></svg></span></button></li>`,
      )
      .join("");
    const slider = `<section class="slider-block"><div class="slider"><header class="slider-head"><h3>Drawings of the house</h3><div class="arrows"><button aria-label="Previous"></button><button aria-label="Next"></button></div></header><ul class="track">${items}</ul></div></section>`;
    const { text, asked } = await convert(
      `<article><h1>A story</h1>${para(4)}${slider}${para(3, 5)}</article>`,
    );
    expect(asked.filter((u) => /house-(plan|section|elevation)/.test(u))).toHaveLength(3);
    expect(text).toMatch(/<h\d[^>]*>Drawings of the house<\/h\d>/);
  });

  it("leaves a row of icon buttons that open nothing", async () => {
    const items = ["print", "email", "save"]
      .map(
        (n) =>
          `<li><button type="button" aria-label="${n}"><img src="https://cdn.example/icons/${n}-tool.png" alt=""></button></li>`,
      )
      .join("");
    const { asked } = await convert(
      `<article><h1>A story</h1>${para(4)}<ul class="tools">${items}</ul>${para(3, 5)}</article>`,
    );
    expect(asked.filter((u) => /-tool\.png$/.test(u))).toHaveLength(0);
  });
});

describe("margin notes worded alike", () => {
  it("keeps both notes, each beside its own chart", async () => {
    const note = (year: number) =>
      `<aside class="note-right"><span>Aside: </span><span>The chart starts in 2020 by default, but you can extend the timeline back to ${year}.</span></aside>`;
    const { text } = await convert(
      `<article><h1>A story</h1>${para(2)}${note(1999)}${para(3, 3)}<figure><img src="https://cdn.example/c1.png" alt=""></figure>${para(3, 6)}${note(2010)}${para(3, 9)}</article>`,
    );
    expect(text).toContain("back to 1999");
    expect(text).toContain("back to 2010");
  });

  it("keeps one of two versions of a note set side by side", async () => {
    const shared =
      "<p>As I write this the property is supported only in some browsers, though that will change soon enough as the others ship it in their next releases.</p>";
    const a = `<aside class="note"><strong>Support</strong>${shared}<p>In the meantime it is fine to use it as an enhancement, since the page still looks alright without it.</p></aside>`;
    const b = `<aside class="note"><strong>Support</strong>${shared}<p>It appears your browser does not support this property, so the examples below will look plainer than they should.</p></aside>`;
    const { text } = await convert(
      `<article><h1>A story</h1>${para(3)}${a}<span></span>${b}${para(3, 4)}</article>`,
    );
    expect(text.split("As I write this").length - 1).toBeLessThanOrEqual(1);
  });
});
