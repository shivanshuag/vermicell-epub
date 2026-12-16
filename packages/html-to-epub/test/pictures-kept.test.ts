// Pictures Readability or the clean-up left out: the picture beside the headline, a picture's
// frame in a run of repeated items, and thumbnails in a table's cells.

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

async function convert(page: string, head = "") {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A story</title>${head}</head><body>${page}</body></html>`,
    url: "https://news.example/a-story",
    now: NOW,
    fetchImage: async (u) => {
      asked.push(u);
      return picture(1200, 800);
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { r, text: article(r.epub), asked };
}

const OG = '<meta property="og:image" content="https://cdn.example/share-card.jpg">';

describe("the picture beside the headline", () => {
  it("puts back a hero set in a plain box under the headline, before the text", async () => {
    const { text, asked } = await convert(
      `<header><h1>A story</h1><div class="hero-box"><div class="frame"><img src="https://cdn.example/hero.jpg" alt="The harbour at dawn"></div></div></header><main><div class="body">${para(6)}</div></main>`,
      OG,
    );
    expect(asked).toContain("https://cdn.example/hero.jpg");
    const pic = text.indexOf("img-001.jpg");
    expect(pic).toBeGreaterThan(-1);
    expect(pic).toBeLessThan(text.indexOf("Paragraph 1 "));
  });

  it("puts back a hero figure above a short note that ends the run above the text", async () => {
    const { asked } = await convert(
      `<div class="top"><figure class="lead-art"><img src="https://cdn.example/hero2.jpg" alt="A courtroom"><figcaption>A courtroom.</figcaption></figure></div><div class="head"><h1>A story</h1><p class="note">This story was co-published with a partner newsroom.</p></div><main><div class="body">${para(6)}</div></main>`,
      OG,
    );
    expect(asked).toContain("https://cdn.example/hero2.jpg");
  });

  it("leaves out a picture with a paragraph of prose between it and the headline", async () => {
    const { asked } = await convert(
      `<h1>A story</h1><div class="intro">${para(1, 100)}</div><div class="promo"><img src="https://cdn.example/elsewhere.jpg" alt="Elsewhere"></div><main><div class="body">${para(6)}</div></main>`,
      OG,
    );
    expect(asked).not.toContain("https://cdn.example/elsewhere.jpg");
  });

  it("shows one lead: the headline picture, or the page's lead image when that one is too small", async () => {
    const page = (src: string) =>
      `<header><h1>A story</h1><div class="hero-box"><div class="frame"><img src="${src}" alt="Hero"></div></div></header><main><div class="body">${para(6)}</div></main>`;
    const run = async (src: string, small: boolean) => {
      const r = await convertHtml({
        html: `<html><head><title>A story</title>${OG}</head><body>${page(src)}</body></html>`,
        url: "https://news.example/a-story",
        now: NOW,
        fetchImage: async (u) =>
          picture(small && u === src ? 300 : 1200, small && u === src ? 200 : 800),
      });
      if (!r.epub) throw new Error("no epub");
      return article(r.epub);
    };
    const big = await run("https://cdn.example/hero.jpg", false);
    expect((big.match(/<img /g) ?? []).length).toBe(1);
    const small = await run("https://cdn.example/hero.jpg", true);
    expect((small.match(/<figure class="lead"><img /g) ?? []).length).toBe(1);
  });

  it("leaves out a picture in a link under the headline", async () => {
    const { asked } = await convert(
      `<h1>A story</h1><div class="hero-box"><a href="https://news.example/other"><img src="https://cdn.example/other.jpg" alt="Other"></a></div><main><div class="body">${para(6)}</div></main>`,
      OG,
    );
    expect(asked).not.toContain("https://cdn.example/other.jpg");
  });
});

describe("a picture's frame in repeated items", () => {
  const item = (i: number, img: string) =>
    `<section class="block block-${i % 2 ? "text" : "image"}"><div class="wrap"><div class="copy"><p>Step ${i}: the text of this step says what to do next, at enough length to be read as prose.</p></div><div class="art">${img}</div></div></section>`;

  it("keeps the picture of each item as a figure", async () => {
    const body = Array.from({ length: 6 }, (_, i) =>
      item(i + 1, `<img src="https://cdn.example/step-${i + 1}.jpg" alt="Step ${i + 1}">`),
    ).join("");
    const { text } = await convert(`<h1>A story</h1><main><div class="body">${body}</div></main>`);
    expect((text.match(/<img src="images\/img-/g) ?? []).length).toBe(6);
    expect(text.indexOf("img-001.jpg")).toBeLessThan(text.indexOf("Step 2:"));
  });

  it("leaves out a picture that links to another page, or an avatar", async () => {
    const body = Array.from({ length: 6 }, (_, i) =>
      item(
        i + 1,
        i % 2
          ? `<a href="https://news.example/more-${i}"><img src="https://cdn.example/card-${i}.jpg" alt="More"></a>`
          : `<img class="author-avatar" src="https://cdn.example/face-${i}.jpg" alt="">`,
      ),
    ).join("");
    const { asked } = await convert(`<h1>A story</h1><main><div class="body">${body}</div></main>`);
    expect(asked.filter((u) => /card-|face-/.test(u))).toEqual([]);
  });

  it("leaves out the picture of a card whose title links to another page", async () => {
    const card = (i: number) =>
      `<section class="block"><div class="wrap"><div class="copy"><p><a href="https://jobs.example/${i}">Opening number ${i}</a></p><p>The text of this opening says what the work is, at enough length to be read as prose.</p></div><div class="art"><img src="https://cdn.example/mark-${i}.png" alt=""></div></div></section>`;
    const body = Array.from({ length: 6 }, (_, i) => card(i + 1)).join("");
    const { asked } = await convert(
      `<h1>A story</h1><main><div class="body">${para(4)}${body}</div></main>`,
    );
    expect(asked.filter((u) => /mark-/.test(u))).toEqual([]);
  });

  it("leaves out a thumbnail's frame inside a link around a card in an item", async () => {
    const related = (i: number) =>
      `<div class="card"><a href="https://news.example/other-${i}"><div class="thumb"><img src="https://cdn.example/thumb-${i}.jpg" width="120" height="100" alt="Another story number ${i}"></div><div class="info"><h2>Another story number ${i} that is worth a look</h2></div></a></div>`;
    const body = Array.from(
      { length: 6 },
      (_, i) =>
        `<section class="block"><div class="wrap"><div class="copy"><p>Step ${i + 1}: the text of this step says what to do next, at enough length to be read as prose.</p></div>${i === 2 ? `<div class="more">${related(1)}${related(2)}</div>` : ""}</div></section>`,
    ).join("");
    const { asked } = await convert(`<h1>A story</h1><main><div class="body">${body}</div></main>`);
    expect(asked.filter((u) => /thumb-/.test(u))).toEqual([]);
  });
});

describe("thumbnails in a table's cells", () => {
  const table = (w: number, h: number) =>
    `<table class="wikitable"><tr><th>Portrait</th><th>Name</th><th>Years</th></tr>${[1, 2, 3]
      .map(
        (i) =>
          `<tr><td><img src="https://cdn.example/p${i}-${w}.jpg" width="${w}" height="${h}" alt=""></td><td>Officer number ${i}</td><td>19${i}0 to 19${i}5</td></tr>`,
      )
      .join("")}</table>`;

  it("keeps a portrait of 40 px or more in a data table", async () => {
    const { asked } = await convert(
      `<h1>A story</h1><main><div class="body">${para(3)}${table(80, 99)}${para(3, 4)}</div></main>`,
    );
    expect(asked.filter((u) => /\/p\d-80\.jpg$/.test(u))).toHaveLength(3);
  });

  it("still leaves out icons under 40 px in a table", async () => {
    const { asked } = await convert(
      `<h1>A story</h1><main><div class="body">${para(3)}${table(30, 30)}${para(3, 4)}</div></main>`,
    );
    expect(asked.filter((u) => /\/p\d-30\.jpg$/.test(u))).toEqual([]);
  });
});

describe("a picture over the fetcher's size cap", () => {
  const CAP = 3_000_000;
  const U = "https://cdn.example/shot";
  // The full-size original is over the cap; the page's smaller copies are not.
  const sized = (u: string) => {
    if (u === `${U}.png`) return new Uint8Array(CAP + 1);
    const w = Number(/-(\d+)x\d+\.png$/.exec(u)?.[1] ?? 0);
    return w ? picture(w, Math.round(w * 0.64), "png") : null;
  };
  const run = async (img: string, failWidths: number[] = []) => {
    const asked: string[] = [];
    const r = await convertHtml({
      html: `<html><head><title>A story</title></head><body><h1>A story</h1><main><div class="body">${para(2)}<figure>${img}</figure>${para(3, 3)}</div></main></body></html>`,
      url: "https://news.example/a-story",
      now: NOW,
      fetchImage: async (u) => {
        asked.push(u);
        const b = sized(u);
        // As a capped fetcher does: nothing for a file over the cap, or one that fails.
        if (!b || b.length > CAP || failWidths.some((w) => u.includes(`-${w}x`))) return null;
        return b;
      },
    });
    if (!r.epub) throw new Error("no epub");
    return { text: article(r.epub), asked, report: r.report };
  };
  const srcset = `${U}.png 2400w, ${U}-360x231.png 360w, ${U}-1024x657.png 1024w, ${U}-768x493.png 768w, ${U}-1536x986.png 1536w, ${U}-2048x1314.png 2048w`;

  it("takes the smallest copy at least as wide as the book's pictures", async () => {
    const { asked, text } = await run(`<img src="${U}.png" srcset="${srcset}" alt="A page">`);
    expect(asked[0]).toBe(`${U}-2048x1314.png`);
    expect(text).toContain("<img ");
    expect(text).not.toContain("[Image");
  });

  it("keeps that choice for a lazy image (no smaller copy taken as its source)", async () => {
    const { asked } = await run(
      `<img class="lazy" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" data-srcset="${U}-1024x657.png 1x, ${U}-2048x1314.png 2x" alt="A page">`,
    );
    expect(asked[0]).toBe(`${U}-2048x1314.png`);
  });

  it("tries the next smaller copy when one cannot be fetched", async () => {
    const { asked, text, report } = await run(
      `<img src="${U}.png" srcset="${srcset}" alt="A page">`,
      [2048],
    );
    expect(asked.slice(0, 3)).toEqual([
      `${U}-2048x1314.png`,
      `${U}-2048x1314.png`,
      `${U}-1536x986.png`,
    ]);
    expect(text).toContain("<img ");
    expect(text).not.toContain("[Image");
    expect(report.images[0]?.converted).toContain("1536x986");
  });

  it("falls back from an original over the cap with no larger copy offered", async () => {
    const small = `${U}-1024x657.png 1024w, ${U}-768x493.png 768w`;
    const { asked, text } = await run(
      `<img src="${U}.png" data-srcset="${U}.png 2400w, ${small}" alt="A page">`,
    );
    expect(asked[0]).toBe(`${U}.png`);
    expect(asked).toContain(`${U}-1024x657.png`);
    expect(text).toContain("<img ");
    expect(text).not.toContain("[Image");
  });
});
