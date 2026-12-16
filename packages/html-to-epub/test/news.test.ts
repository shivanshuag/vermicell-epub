import { describe, expect, it } from "vitest";
import { all, parseHtml, textOf } from "../src/dom.ts";
import { convertHtml, laterPageUrls, nextPageUrl, plainDate } from "../src/index.ts";
import { collectCandidates } from "../src/metadata.ts";
import {
  dropAuthorBio,
  dropBylineEcho,
  dropTrustBox,
  figuresFromCaptions,
  flattenRepeatedItems,
  plainImageUrl,
  removeBoilerplate,
  shieldHeadingIds,
} from "../src/preclean.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const para = (n: number, size = 60) =>
  Array.from({ length: n }, (_, i) => `<p>Paragraph ${i + 1} ${words(size)} end.</p>`).join("");
const body = (html: string) => parseHtml(`<html><body>${html}</body></html>`);
const art = async (html: string) => {
  const d = await body(`<article>${html}</article>`);
  return d.querySelector("article") as Element;
};

describe("image addresses", () => {
  it("asks image CDNs for JPEG rather than WebP or AVIF", async () => {
    expect(plainImageUrl("https://x.example/a/pic.jpg.webp")).toBe("https://x.example/a/pic.jpg");
    expect(plainImageUrl("https://res.cloudinary.com/x/image/upload/f_avif,q_auto/a.jpg")).toBe(
      "https://res.cloudinary.com/x/image/upload/f_jpg,q_auto/a.jpg",
    );
    expect(plainImageUrl("https://x.imgix.net/a.png?w=800&fm=webp")).toBe(
      "https://x.imgix.net/a.png?w=800&fm=jpg",
    );
    expect(plainImageUrl("https://x.example/a.webp")).toBe("https://x.example/a.webp");
  });

  it("leaves a signed CDN address as written (the server refuses it changed)", () => {
    const cloud = "https://media.cdn.example/image/upload/s--I3hL3YPV--/w_800/f_auto/q_auto/a_png";
    expect(plainImageUrl(cloud)).toBe(cloud);
    const imgix = "https://x.imgix.net/a.png?w=800&fm=webp&s=0123456789abcdef0123456789abcdef";
    expect(plainImageUrl(imgix)).toBe(imgix);
  });
});

describe("list pages", () => {
  it("flattens a list of product cards into its headings, pictures and paragraphs", async () => {
    const item = (i: number) =>
      `<div class="subbuzz card"><div class="wrap"><h2>${i}. A thing</h2><figure class="xs-overflow-hidden"><img src="/${i}.jpg"></figure><div class="text"><p>${words(12)} item ${i}.</p></div><a class="buy" href="/b">Buy</a></div></div>`;
    const d = await body(
      `<main>${Array.from({ length: 6 }, (_, i) => item(i + 1)).join("")}</main>`,
    );
    expect(flattenRepeatedItems(d)).toBe(6);
    const main = d.querySelector("main") as Element;
    expect(all(main, ":scope > h2").length).toBe(6);
    expect(all(main, ":scope > p").length).toBe(6);
    expect(all(main, "figure img").length).toBe(6);
  });

  it("keeps the text set loose beside the headings of each item", async () => {
    const item = (i: number) =>
      `<div class="slide-view"><div class="slide"><h2><strong>Part ${i}</strong></h2>Loose sentence ${i} ${words(14)} said the study.&nbsp;<h3>${i}. A group that grows the fastest of all</h3><strong>Label ${i}: </strong>first claim ${words(10)}.<br><strong>Second ${i}: </strong>another claim ${words(10)}.<br><div class="count">${i}/6</div><a class="more" href="/m">Read more</a><span class="copied">Link copied to clipboard</span></div></div>`;
    const d = await body(
      `<main>${Array.from({ length: 6 }, (_, i) => item(i + 1)).join("")}</main>`,
    );
    expect(flattenRepeatedItems(d)).toBe(6);
    const main = d.querySelector("main") as Element;
    const text = textOf(main);
    for (let i = 1; i <= 6; i++) {
      expect(text).toContain(`Loose sentence ${i}`);
      expect(text).toContain(`Label ${i}:`);
      expect(text).toContain(`Second ${i}:`);
      expect(text).not.toContain(`${i}/6`);
    }
    expect(text).not.toContain("Read more");
    expect(text).not.toContain("Link copied");
    expect(all(main, ":scope > p").length).toBe(12);
    expect(all(main, ":scope > p br").length).toBe(6);
  });

  it("leaves fewer than five items alone", async () => {
    const d = await body(`<main>${`<div class="card"><p>${words(12)}</p></div>`.repeat(3)}</main>`);
    expect(flattenRepeatedItems(d)).toBe(0);
  });
});

describe("text marked as behind the paywall", () => {
  it("keeps headings and lists marked like the paragraphs around them", async () => {
    const d = await body(
      `<article><p>${words(40)}</p><h2 class="paywall">Check the clearance shelf for savings</h2><p class="paywall">Closeout items ${words(30)} can be good buys.</p><ul class="paywall"><li>first point</li><li>second point</li></ul><p class="paywall">More text ${words(30)} here.</p><h2 class="paywall">Subscribe to keep reading</h2><div class="paywall-bar"><p>Log in or subscribe.</p></div></article>`,
    );
    removeBoilerplate(d, []);
    const text = textOf(d.querySelector("article"));
    expect(text).toContain("Check the clearance shelf");
    expect(text).toContain("second point");
    expect(text).not.toContain("Subscribe to keep reading");
    expect(text).not.toContain("Log in or subscribe");
  });
});

describe("section anchors", () => {
  it("keeps a section whose id is made from its heading, whatever words it has", async () => {
    const d = await body(
      `<main><section id="import-related-attributes"><h2>3.1. Import-related attributes</h2><p>${words(40)}</p></section><div id="related-posts"><p>${words(20)}</p></div><div id="sign-up-for-our-newsletter"><h2>Sign up for our newsletter</h2><p>${words(20)}</p></div></main>`,
    );
    const removed: string[] = [];
    removeBoilerplate(d, removed);
    expect(d.querySelector("section#import-related-attributes p")).toBeTruthy();
    expect(d.querySelector("#related-posts")).toBeNull();
    expect(d.querySelector("#sign-up-for-our-newsletter")).toBeNull();
  });

  it("keeps such a section through Readability, with its id", async () => {
    const sec = (id: string, h: string, i: number) =>
      `<section id="${id}"><h2>${h}</h2><p>Section ${i} ${words(60)}, and more.</p><p>Then ${words(50)}.</p></section>`;
    const html = `<html><head><title>Reference</title></head><body><main><h1>Reference</h1>${sec("modules", "Modules", 1)}${sec("import-related-attributes", "3.1. Import-related attributes", 2)}${sec("comments-and-docstrings", "Comments and docstrings", 3)}${sec("classes", "Classes", 4)}</main></body></html>`;
    const r = await convertHtml({ html, url: "https://docs.example/ref", now: NOW });
    const x = article(r.epub as Uint8Array);
    expect(x).toContain("Section 2");
    expect(x).toContain("Section 3");
  });

  it("leaves alone a heading id that Readability reads as the article's", async () => {
    const d = await body(
      `<main><h2 id="too-much-posthog" class="x">Too much PostHog</h2><h2 id="the-related-work">The related work</h2></main>`,
    );
    expect(shieldHeadingIds(d)).toBe(1);
    expect(d.querySelector("#too-much-posthog")).toBeTruthy();
  });

  it("keeps a defined term whose id reads like a byline, and takes no byline from it", async () => {
    const terms = ["keep-base", "committer-date-is-author-date", "quiet", "verbose"]
      .map(
        (t) =>
          `<dt id="opt---${t}"><a class="anchor" href="#opt---${t}"></a>--${t}</dt><dd><p>The option ${t} ${words(30)}.</p></dd>`,
      )
      .join("");
    const html = `<html><head><title>Options</title></head><body><main><h1>Options</h1><p>${words(60)}</p><dl>${terms}</dl><p>${words(40)}</p></main></body></html>`;
    const r = await convertHtml({ html, url: "https://docs.example/opts", now: NOW });
    const x = article(r.epub as Uint8Array);
    expect(x).toContain("--committer-date-is-author-date");
    expect(x).not.toMatch(/By --committer/);
  });
});

describe("captions outside figures", () => {
  it("make a figure from the picture and its caption", async () => {
    const d = await body(
      `<article><p>${words(40)}</p><div class="image"><div class="inner"><img src="/a.jpg" alt=""></div><div class="image__metadata"><span class="image__caption">The bridge at dawn.</span><span class="image__credit">Jo Bloggs</span></div></div><p>${words(40)}</p></article>`,
    );
    expect(figuresFromCaptions(d)).toBe(1);
    const fig = d.querySelector("figure");
    expect(fig?.querySelector("img")).toBeTruthy();
    expect(textOf(fig?.querySelector("figcaption"))).toContain("The bridge at dawn.");
  });
});

describe("boilerplate in news pages", () => {
  it("keeps prose paragraphs a paywall script marks, drops promos, menus and related links", async () => {
    const d = await body(
      `<article><p class="paywall">${words(30)} kept paragraph.</p>
       <p>ADVERTISEMENT</p><p>Article continues below this ad</p><p>Key events</p><p>23h ago</p>
       <p><a href="/a">RIVERS RISE AGAIN IN THE NORTH</a></p>
       <p>Related: <a href="/b">A river story from last year about the floods</a></p>
       <div><a href="/1">One</a> <a href="/2">Two</a> <a href="/3">Three</a> <a href="/4">Four more links</a> <a href="/5">Five links here</a></div>
       <p>विज्ञापन</p><p>Trending Videos</p><p>أخبار مقترحة</p>
       <p>${words(30)} last paragraph.</p></article>`,
    );
    const removed: string[] = [];
    removeBoilerplate(d, removed);
    const t = textOf(d.body);
    expect(t).toContain("kept paragraph");
    expect(t).toContain("last paragraph");
    for (const junk of [
      "ADVERTISEMENT",
      "continues below",
      "Key events",
      "23h ago",
      "RIVERS RISE",
      "Related:",
      "Four more links",
      "विज्ञापन",
      "Trending",
      "أخبار مقترحة",
    ])
      expect(t).not.toContain(junk);
  });

  it("drops the author's bio at the end, and the byline repeated at the top", async () => {
    const a = await art(
      `<ul><li>Jo Bloggs</li><li>Business reporter</li></ul><div><time datetime="2026-11-18">18 November</time></div>
       <p>${words(30)} first.</p><p>${words(30)} last.</p><p>Jo Bloggs is a business reporter for the Example Times.</p>`,
    );
    const removed: string[] = [];
    dropAuthorBio(a, ["Jo Bloggs"], removed);
    dropBylineEcho(a, ["Jo Bloggs"], removed);
    const t = textOf(a);
    expect(t).not.toContain("business reporter for");
    expect(t).not.toContain("Business reporter");
    expect(t).not.toContain("18 November");
    expect(t).toContain("first.");
    expect(t).toContain("last.");
  });

  it("drops a closing 'Why trust us?' box", async () => {
    const a = await art(
      `<h2>1. A lamp</h2><p>${words(30)} lamp.</p><h2>Why Trust Example Shopping?</h2><p>We test everything.</p>`,
    );
    dropTrustBox(a, []);
    expect(textOf(a)).not.toContain("We test everything");
    expect(textOf(a)).toContain("lamp.");
  });
});

describe("metadata in news pages", () => {
  it("does not take the date of a comment or a person as the site", async () => {
    const d =
      await parseHtml(`<html><head><script type="application/ld+json">{"@type":"BlogPosting","headline":"Cookies","publisher":{"@type":"Person","name":"Jo Bloggs"}}</script></head>
      <body><article><p>${words(40)}</p></article><div class="comments"><time pubdate datetime="2020-01-01">1 Jan</time></div></body></html>`);
    const c = collectCandidates(d, "https://x.example/cookies");
    expect(c.published.map(([v]) => v)).not.toContain("2020-01-01");
    expect(c.site.map(([v]) => v)).not.toContain("Jo Bloggs");
  });

  it("reads a plain 'Written by … on <date>' byline", async () => {
    const d = await parseHtml(
      `<html><body><div class="author">Written by <a href="/me">Jo Bloggs</a> in <a href="/r">Reviews</a> on 18 November 2026 at 04:37 PM EST.</div><p>${words(40)}</p></body></html>`,
    );
    const c = collectCandidates(d, "https://x.example/review/a");
    expect(c.authors.map(([v]) => v)).toContainEqual([{ name: "Jo Bloggs" }]);
    expect(c.published.map(([v]) => v)).toContain("2026-11-18");
  });

  it("reads a date standing alone on a line", async () => {
    expect(plainDate("July 2023")).toBe("2023-07");
    expect(plainDate("13th May, 2021")).toBe("2021-05-13");
    expect(plainDate("May 13, 2021")).toBe("2021-05-13");
    expect(plainDate("In May 2021 we went")).toBeUndefined();
  });
});

describe("a date line at the top", () => {
  it("becomes the published date and leaves the text", async () => {
    const html = `<html><head><title>An essay</title></head><body><article><h1>An essay</h1><p>13th May, 2021</p>${para(8)}</article></body></html>`;
    const r = await convertHtml({ html, url: "https://x.example/essay", now: NOW });
    expect(r.report.metadata?.published).toBe("2021-05-13");
    if (!r.epub) throw new Error("no epub");
    expect(article(r.epub)).not.toContain("<p>13th May, 2021</p>");
  });
});

describe("multi-page articles", () => {
  it("finds page 2 on the same site, and nothing else", async () => {
    const d = (links: string) => parseHtml(`<html><head></head><body>${links}</body></html>`);
    const here = "https://x.example/review/laptop";
    expect(nextPageUrl(await d(`<a href="/review/laptop/2">Next Page</a>`), here)).toBe(
      "https://x.example/review/laptop/2",
    );
    expect(nextPageUrl(await d(`<link rel="next" href="?page=2">`), here)).toBe(
      "https://x.example/review/laptop?page=2",
    );
    expect(nextPageUrl(await d(`<a href="/review/other">Next Page</a>`), here)).toBeUndefined();
    expect(
      nextPageUrl(await d(`<a href="https://y.example/review/laptop/2">Next Page</a>`), here),
    ).toBeUndefined();
  });

  it("says in the book that the article goes on", async () => {
    const html = `<html><head><title>Laptop review</title></head><body><article><h1>Laptop review</h1>${para(8)}<a href="/review/laptop/2">Next Page</a></article></body></html>`;
    const r = await convertHtml({ html, url: "https://x.example/review/laptop", now: NOW });
    expect(r.gaveUp).toBeUndefined();
    if (!r.epub) throw new Error("no epub");
    expect(article(r.epub)).toMatch(/continues on the next page[\s\S]*review\/laptop\/2/);
    expect(r.report.nextPages).toEqual(["https://x.example/review/laptop/2"]);
  });

  const nav = (n: number) =>
    `<nav class="pages">${[1, 2, 3, 4]
      .map((i) => `<a href="/review/laptop${i > 1 ? `/${i}` : ""}">${i}</a>`)
      .join(" ")}${n < 4 ? `<a href="/review/laptop/${n + 1}">Next Page</a>` : ""}</nav>`;
  const reviewPage = (n: number) =>
    `<html><head><title>Laptop review - Site</title></head><body><article><h1>Laptop review</h1>${para(6).replaceAll("Paragraph", `Page ${n} paragraph`)}<figure><img src="/img/p${n}.jpg" alt="Chart ${n}"><figcaption>Chart ${n}</figcaption></figure>${para(2).replaceAll("Paragraph", `Page ${n} end`)}</article>${nav(n)}</body></html>`;

  it("lists every later page, in order", async () => {
    const doc = await parseHtml(reviewPage(1));
    expect(laterPageUrls(doc, "https://x.example/review/laptop")).toEqual([
      "https://x.example/review/laptop/2",
      "https://x.example/review/laptop/3",
      "https://x.example/review/laptop/4",
    ]);
    const doc3 = await parseHtml(reviewPage(3));
    expect(laterPageUrls(doc3, "https://x.example/review/laptop/3")).toEqual([
      "https://x.example/review/laptop/4",
    ]);
  });

  it("puts several pages into one book", async () => {
    const url = (n: number) => `https://x.example/review/laptop${n > 1 ? `/${n}` : ""}`;
    const r = await convertHtml({
      html: reviewPage(1),
      url: url(1),
      pages: [2, 3].map((n) => ({ html: reviewPage(n), url: url(n) })),
      fetchImage: async () => picture(800, 500),
      now: NOW,
    });
    if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
    const text = article(r.epub);
    const at = (s: string) => text.indexOf(s);
    expect(at("Page 1 paragraph 1")).toBeGreaterThan(0);
    expect(at("Page 2 paragraph 1")).toBeGreaterThan(at("Page 1 end 2"));
    expect(at("Page 3 paragraph 1")).toBeGreaterThan(at("Page 2 end 2"));
    // The title is printed once, the images of every page are kept.
    expect(text.match(/Laptop review<\/h1>/g)?.length).toBe(1);
    expect(r.report.images.map((i) => i.url.replace(/.*\//, ""))).toEqual([
      "p1.jpg",
      "p2.jpg",
      "p3.jpg",
    ]);
    expect(text.match(/<img /g)?.length).toBe(3);
    expect(r.report.pages).toBe(3);
    // Page 4 was not given: the book says so and the report names it.
    expect(r.report.nextPages).toEqual([url(4)]);
    expect(text).toMatch(/continues on the next page[\s\S]*review\/laptop\/4/);
    const ids = [...text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ends without a note when every page is given", async () => {
    const url = (n: number) => `https://x.example/review/laptop${n > 1 ? `/${n}` : ""}`;
    const r = await convertHtml({
      html: reviewPage(1),
      url: url(1),
      pages: [2, 3, 4].map((n) => ({ html: reviewPage(n), url: url(n) })),
      now: NOW,
    });
    if (!r.epub) throw new Error("no epub");
    expect(r.report.nextPages).toEqual([]);
    expect(article(r.epub)).not.toContain("continues on the next page");
    expect(article(r.epub)).toContain("Page 4 end 2");
  });
});

describe("giving up on news pages", () => {
  it("on a subscriber teaser", async () => {
    const html = `<html><head><title>Big story</title><script type="application/ld+json">{"@type":"NewsArticle","headline":"Big story","isAccessibleForFree":false}</script></head><body><article><h1>Big story</h1>${para(3, 40)}<div class="gate">Subscribe now to continue reading.</div></article></body></html>`;
    const r = await convertHtml({ html, url: "https://news.example/big", now: NOW });
    expect(r.gaveUp?.code).toBe("paywalled");
  });

  it("on a bot check", async () => {
    const html = `<html><head><title>Just a moment...</title></head><body><h1>Access Denied</h1><p>You don't have permission to access this page. Please verify you are a human.</p></body></html>`;
    const r = await convertHtml({ html, url: "https://news.example/big", now: NOW });
    expect(r.gaveUp?.code).toBe("blocked");
  });

  it("not on a free article that mentions subscribing", async () => {
    const html = `<html><head><title>Big story</title></head><body><article><h1>Big story</h1>${para(10)}<p>Subscribe now to continue reading our newsletter.</p></article></body></html>`;
    const r = await convertHtml({ html, url: "https://news.example/big", now: NOW });
    expect(r.gaveUp).toBeUndefined();
  });
});

describe("title block and captions", () => {
  it("keeps a photo credit apart from the caption", async () => {
    const html = `<html><head><title>Vote</title></head><body><article><h1>Vote</h1>${para(3)}<figure><img src="/a.jpg" alt="x"><figcaption><span class="caption__container">The mayor after the vote Wednesday.</span><span class="caption__source">Jane Doe / Photo Agency</span></figcaption></figure>${para(3)}</article></body></html>`;
    const r = await convertHtml({
      html,
      url: "https://news.example/vote",
      fetchImage: async () => picture(800, 500),
      now: NOW,
    });
    if (!r.epub) throw new Error("no epub");
    expect(article(r.epub)).toContain(
      'The mayor after the vote Wednesday. <span class="credit">Jane Doe / Photo Agency</span>',
    );
  });

  it("prefers the site name written with spaces and capitals", async () => {
    const html = `<html><head><title>Story</title><meta property="og:site_name" content="Daily Courier"><script type="application/ld+json">{"@type":"NewsArticle","headline":"Story","publisher":{"@type":"Organization","name":"Dailycourier"}}</script></head><body><article><h1>Story</h1>${para(4)}</article></body></html>`;
    const r = await convertHtml({ html, url: "https://www.dailycourier.example/story", now: NOW });
    expect(r.report.metadata?.site).toBe("Daily Courier");
  });

  it("isolates each part of the title block's line in a right-to-left book", async () => {
    const html = `<html lang="ar" dir="rtl"><head><title>خبر</title><meta property="og:site_name" content="الأخبار"><meta property="article:published_time" content="2026-11-19T07:00:00Z"></head><body><article><h1>خبر</h1>${para(4)}</article></body></html>`;
    const r = await convertHtml({
      html,
      url: "https://www.news.example/news/%D8%AE%D8%A8%D8%B1",
      now: NOW,
    });
    if (!r.epub) throw new Error("no epub");
    const text = article(r.epub);
    expect(text).toMatch(
      /<p class="site" dir="auto"><bdi>الأخبار<\/bdi> · <bdi><time[^>]*>19 November 2026<\/time><\/bdi> · <bdi>\d+ min read<\/bdi><\/p>/,
    );
    expect(text).toContain(">news.example/news/خبر</a>");
  });
});
