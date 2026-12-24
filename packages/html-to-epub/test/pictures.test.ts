// Pictures in articles: lightbox boxes, WebP-only sources, and pictures sized for e-readers.

import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { encodeJpeg, encodePng, type Rgba } from "../src/images/codec.ts";
import { prepareImage } from "../src/images/process.ts";
import { convertHtml } from "../src/index.ts";
import { markPictureParagraphs } from "../src/sanitize.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-01-01T00:00:00Z");
const para = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + 1} of the article tells the reader something worth knowing about the subject at some length, so that it reads as running prose.</p>`,
  ).join("");
const PLACEHOLDER =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

async function convert(body: string, fetched: Record<string, Uint8Array> = {}) {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A story</title></head><body><article><h1>A story</h1>${body}</article></body></html>`,
    url: "https://news.example/a-story",
    now: NOW,
    fetchImage: async (u) => {
      asked.push(u);
      return fetched[u] ?? picture(800, 500);
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { r, text: article(r.epub), asked };
}

describe("pictures that open larger when clicked", () => {
  it("keeps a picture in a box named for its pop-up", async () => {
    const { text } = await convert(
      `${para(2)}<div class="image-popup-fit" title="The harbour at dawn"><img src="https://cdn.example/harbour.jpg" alt="The harbour at dawn"></div><p class="caption">The harbour at dawn, seen from the hill.</p>${para(2)}`,
    );
    expect(text).toContain('src="images/img-001.jpg"');
  });

  it("still drops a pop-up box with words in it", async () => {
    const { asked } = await convert(
      `${para(2)}<div class="popup"><img src="https://cdn.example/offer.jpg" alt="Offer"><p>Subscribe now for our offer</p></div>${para(2)}`,
    );
    expect(asked).not.toContain("https://cdn.example/offer.jpg");
  });
});

describe("<picture> sources", () => {
  it("takes a WebP source when it is the only one and the img holds a placeholder", async () => {
    const { asked } = await convert(
      `${para(2)}<figure><picture><source type="image/webp" srcset="https://cdn.example/p-800.webp 800w, https://cdn.example/p-1200.webp 1200w"><img src="${PLACEHOLDER}" alt="Harbour"></picture><figcaption>The harbour.</figcaption></figure>${para(2)}`,
    );
    expect(asked).toContain("https://cdn.example/p-1200.webp");
  });

  it("still prefers a JPEG source, and the img's own address over WebP sources", async () => {
    const one = await convert(
      `${para(2)}<picture><source type="image/webp" srcset="https://cdn.example/q.webp"><source type="image/jpeg" srcset="https://cdn.example/q.jpg"><img src="${PLACEHOLDER}" alt="Q"></picture>${para(2)}`,
    );
    expect(one.asked).toContain("https://cdn.example/q.jpg");
    expect(one.asked).not.toContain("https://cdn.example/q.webp");
    const two = await convert(
      `${para(2)}<picture><source type="image/webp" srcset="https://cdn.example/r.webp"><img src="https://cdn.example/r.jpg" alt="R"></picture>${para(2)}`,
    );
    expect(two.asked).toEqual(["https://cdn.example/r.jpg"]);
  });
});

/** A photo-like picture (noise over a gradient), with a see-through corner when `alpha`. */
function photo(width: number, height: number, alpha: boolean): Rgba {
  const data = new Uint8Array(width * height * 4);
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = Math.min(255, (x * 200) / width + rand() * 55);
      data[i + 1] = Math.min(255, (y * 200) / height + rand() * 55);
      data[i + 2] = Math.min(255, 90 + rand() * 80);
      data[i + 3] = alpha && x < 20 && y < 20 ? 0 : 255;
    }
  return { width, height, data };
}

describe("pictures sized for e-readers", () => {
  it("stores a large photo saved as PNG with an alpha channel as JPEG, on white", () => {
    const png = encodePng(photo(900, 700, true));
    expect(png.length).toBeGreaterThan(600_000);
    const p = prepareImage(png, 1600);
    if (!p.ok) throw new Error(p.reason);
    expect(p.image.mediaType).toBe("image/jpeg");
    expect(p.converted).toContain("on white");
    expect(p.image.bytes.length).toBeLessThan(png.length / 2);
    expect([p.image.width, p.image.height]).toEqual([900, 700]);
  });

  it("keeps a smooth drawing saved as PNG as PNG", () => {
    const p = prepareImage(picture(900, 700, "png"), 1600);
    if (!p.ok) throw new Error(p.reason);
    expect(p.image.mediaType).toBe("image/png");
  });

  it("re-encodes a JPEG over a megabyte at its own size", () => {
    const jpg = encodeJpeg(photo(1200, 900, false), 100);
    expect(jpg.length).toBeGreaterThan(1_000_000);
    const p = prepareImage(jpg, 1600);
    if (!p.ok) throw new Error(p.reason);
    expect(p.image.mediaType).toBe("image/jpeg");
    expect(p.image.bytes.length).toBeLessThan(jpg.length);
    expect([p.image.width, p.image.height]).toEqual([1200, 900]);
  });

  it("gives the same bytes every time", () => {
    const png = encodePng(photo(900, 700, true));
    const a = prepareImage(png, 1600);
    const b = prepareImage(png, 1600);
    if (!a.ok || !b.ok) throw new Error("not prepared");
    expect(Buffer.from(a.image.bytes).equals(Buffer.from(b.image.bytes))).toBe(true);
  });
});

describe("pictures that fit a narrow screen", () => {
  it("marks a paragraph of pictures only, so the reader's first-line indent does not push it off", async () => {
    const { text } = await convert(
      `${para(2)}<p><strong><img src="https://cdn.example/c.jpg" alt="C"></strong><br><img src="https://cdn.example/d.jpg" alt="D"></p>${para(2)}`,
    );
    expect(text).toContain(
      '<p class="picture"><strong><img src="images/img-001.jpg" alt="C"/></strong><br/><img',
    );
    expect(
      markPictureParagraphs('<p><a href="https://x.example/"><img src="a.jpg" alt=""/></a></p>'),
    ).toBe('<p class="picture"><a href="https://x.example/"><img src="a.jpg" alt=""/></a></p>');
  });

  it("marks a paragraph that opens with a picture and leaves the others as they are", async () => {
    const { text } = await convert(
      `${para(2)}<p><img src="https://cdn.example/a.jpg" alt="A"> A picture, then words that run on in the same paragraph.</p><p>Words come first, then <img src="https://cdn.example/b.jpg" alt="B"> a picture inside the sentence.</p>${para(2)}`,
    );
    expect(text).toContain(
      '<p class="picture-first"><img src="images/img-001.jpg" alt="A"/> A picture',
    );
    expect(text).toContain("<p>Words come first, then <img");
    expect(text).toContain("<p>Paragraph 1 of the article");
  });

  it("adds the mark to a paragraph's own class and leaves text paragraphs alone", () => {
    expect(
      markPictureParagraphs('<p class="caption"><img src="a.jpg" alt=""/> The harbour.</p>'),
    ).toBe('<p class="caption picture-first"><img src="a.jpg" alt=""/> The harbour.</p>');
    const text =
      '<p>Words.</p>\n<p class="caption">A <em>caption</em>.</p>\n<p>More <img src="b.jpg" alt=""/></p>';
    expect(markPictureParagraphs(text)).toBe(text);
  });

  it("styles them so they start at the text's edge", async () => {
    const { r } = await convert(`${para(3)}`);
    const css = new TextDecoder().decode(unzipSync(r.epub as Uint8Array)["OEBPS/style.css"]);
    expect(css).toContain("p.picture { text-indent: 0;");
    expect(css).toContain("p.picture-first { text-indent: 0; }");
  });
});

/** The pictures of the book's text, by the last part of their addresses, in order. */
function shown(r: { report: { images: Array<{ status: string; url: string }> } }, text: string) {
  const kept = r.report.images.filter((i) => i.status === "kept");
  return [...text.matchAll(/images\/img-(\d+)\./g)].map((m) =>
    (kept[Number(m[1]) - 1]?.url ?? "").replace(/^.*\//, ""),
  );
}

describe("wide pictures between the parts of an article (W-1921)", () => {
  const fig = (n: string, cls = "fig") =>
    `<figure class="${cls}"><img src="https://cdn.example/${n}.jpg" alt=""><figcaption>Caption of ${n}.</figcaption></figure>`;
  const part = (inside: string) =>
    `<div class="boxed"><div class="row"><div class="main">${inside}</div><aside class="side"><h2>Popular now</h2><p>Another story that the site would like the reader to open next, told in a sentence of some length.</p></aside></div></div>`;
  const page = (flow: string) => ({
    html: `<html><head><title>A story</title></head><body><main><div class="flow"><div class="boxed"><header><h1>A story</h1></header></div>${flow}</div></main></body></html>`,
    url: "https://news.example/a-story",
    now: NOW,
  });
  // (Each picture its own colour: a repeated picture is kept once.)
  let shade = 0;
  const run = async (flow: string) => {
    const r = await convertHtml({
      ...page(flow),
      fetchImage: async () => picture(800 + ++shade, 500),
    });
    return { r, text: article(r.epub as Uint8Array) };
  };

  it("keeps them and the later parts in page order, a part with only a picture too", async () => {
    const { r, text } = await run(
      `${part(para(5) + fig("one"))}${fig("wide-a", "fig fig-wide")}${part(para(3) + fig("two"))}${fig("wide-b", "fig fig-wide")}${part(fig("three"))}`,
    );
    expect(shown(r, text)).toEqual(["one.jpg", "wide-a.jpg", "two.jpg", "wide-b.jpg", "three.jpg"]);
    expect(text).toContain("Caption of wide-b.");
    expect(text).not.toContain("Another story that the site");
  });
});

describe("the picture above the headline (W-1922)", () => {
  it("is the one the page names as its own, not the first of a strip of other stories", async () => {
    const strip = ["x", "y", "z"]
      .map(
        (n) =>
          `<div class="latest"><div class="thumb"><img src="https://cdn.example/${n}.jpg" width="150" height="150" alt=""></div><div>Story ${n}</div></div>`,
      )
      .join("");
    const r = await convertHtml({
      html: `<html><head><title>A story</title><meta property="og:image" content="https://cdn.example/hero.jpg"></head><body><div class="top">${strip}</div><section><div class="hero"><img src="https://cdn.example/hero.jpg" width="1920" height="1080" alt="A hiker"></div></section><article><header><h1>A story</h1></header><div class="text">${para(6)}</div></article></body></html>`,
      url: "https://news.example/a-story",
      now: NOW,
      fetchImage: async () => picture(900, 500),
    });
    expect(shown(r, article(r.epub as Uint8Array))).toEqual(["hero.jpg"]);
  });
});

describe("a page of hundreds of pictures (W-1923)", () => {
  const body = (n: number) =>
    Array.from(
      { length: n },
      (_, i) => `${para(1)}<figure><img src="https://cdn.example/${i}.png" alt=""></figure>`,
    ).join("");
  /** A small picture of its own for each address. */
  const small = (u: string) => {
    const n = Number(/(\d+)\.png/.exec(u)?.[1]);
    const data = new Uint8Array(120 * 100 * 4).fill(255);
    for (let i = 0; i < 120 * 100; i++) data[i * 4 + (i % 3)] = (n * 7 + i * (n % 5)) % 256;
    data[0] = n % 256;
    data[1] = n >> 8;
    return encodePng({ width: 120, height: 100, data });
  };
  const run = async (n: number, maxImageBytes?: number, concurrency = 4) => {
    let asked = 0;
    const r = await convertHtml({
      html: `<html><head><title>A story</title></head><body><article><h1>A story</h1>${body(n)}</article></body></html>`,
      url: "https://news.example/a-story",
      now: NOW,
      fetchImage: async (u) => {
        asked++;
        // Answers out of order, as a network does.
        for (let i = Number(/(\d+)\.png/.exec(u)?.[1]) % 4; i > 0; i--) await Promise.resolve();
        return small(u);
      },
      limits: { concurrency, ...(maxImageBytes ? { maxImageBytes } : {}) },
    });
    const kept = r.report.images.filter((i) => i.status === "kept").length;
    return { kept, asked, r };
  };

  it("keeps 150 pictures", async () => {
    expect((await run(150)).kept).toBe(150);
  });

  it("fetches no more once the book is full, and keeps the same ones however they arrive", async () => {
    const all = (await run(160)).r.report.imageBytes;
    const room = Math.round((all * 110) / 160);
    const [one, four] = [await run(160, room, 1), await run(160, room, 4)];
    expect(one.asked).toBeLessThan(130);
    expect(one.kept).toBeGreaterThan(95);
    expect(four.r.report.images).toEqual(one.r.report.images);
  });
});
