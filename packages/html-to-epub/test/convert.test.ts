import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import type { ConvertResult } from "../src/types.ts";
import { epubcheck, hasEpubcheck } from "./epubcheck.ts";
import { article, opf, picture, unzip, webp } from "./helpers.ts";

const URL_ = "https://blog.example.org/2026/03/the-quiet-river";
const para = (n: number, words = 40) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + 1}: ${"the river keeps its own slow counsel and ".repeat(words / 8)}end.</p>`,
  ).join("\n");

const PAGE = `<!doctype html>
<html lang="en-GB"><head>
<meta charset="utf-8">
<title>The Quiet River | Field Notes</title>
<meta property="og:title" content="The Quiet River">
<meta property="og:site_name" content="Field Notes">
<meta property="og:image" content="/img/lead.jpg">
<meta property="og:description" content="A walk along a river nobody hurries.">
<link rel="canonical" href="https://blog.example.org/2026/03/the-quiet-river">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"BlogPosting","@id":"#post","headline":"The Quiet River","datePublished":"2026-03-04T08:00:00Z",
  "author":{"@id":"#ada"},"publisher":{"@type":"Organization","name":"Field Notes"}},
 {"@type":"Person","@id":"#ada","name":"Ada Lovelace"}]}</script>
<style>body{color:red}</style>
<script>window.track && track()</script>
</head><body>
<div class="cookie-banner">We use cookies. <button>Accept all</button></div>
<header class="site-header"><nav><a href="/">Home</a> <a href="/about">About</a></nav></header>
<main><article class="post">
<h1>The Quiet River</h1>
<div class="share-bar"><a href="https://twitter.com/share">Share on X</a> <a href="https://facebook.com/share">Share on Facebook</a></div>
<p class="byline">By Ada Lovelace</p>
<p onclick="evil()">The first paragraph begins here, where the river turns<a class="footnote-ref" href="#fn1" id="fnref1"><sup>1</sup></a> and the path goes quiet.</p>
${para(4)}
<h2 id="setup">Setting out</h2>
<figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/img/bridge-800.jpg" data-srcset="/img/bridge-800.jpg 800w, /img/bridge-1600.jpg 1600w, /img/bridge-3000.jpg 3000w" alt="An old stone bridge"><figcaption>The bridge at dawn.</figcaption></figure>
<p>See the <a href="#setup">setting out</a> section and <a href="/elsewhere">another page</a>.<a class="footnote-ref" href="#fn2" id="fnref2"><sup>2</sup></a></p>
<pre><code class="language-js">function flow(river) {
  return river.map((drop) =&gt; drop * 2);
}</code></pre>
<table><thead><tr><th>Mile</th><th>Bird</th></tr></thead><tbody><tr><td>1</td><td>Heron</td></tr><tr><td>2</td><td>Kingfisher</td></tr></tbody></table>
<div class="newsletter-signup"><h3>Get the newsletter</h3><form><input type="email"><button>Subscribe</button></form></div>
<iframe src="https://www.youtube.com/embed/abc123" title="River sounds"></iframe>
<blockquote class="twitter-tweet"><p>What a river.</p>&mdash; Someone (@someone) <a href="https://twitter.com/someone/status/1">March 1, 2026</a></blockquote>
<figure><picture><source type="image/webp" srcset="/img/otter.webp 1200w"><img src="/img/otter.webp" alt="An otter"></picture><figcaption>An otter, briefly.</figcaption></figure>
<img src="https://pixel.tracker.example/p.gif?u=1" width="1" height="1" alt="">
${para(3)}
<p>H<sub>2</sub>O and E = mc<sup>2</sup>. The last paragraph ends the walk at the weir.</p>
<section class="footnotes"><hr><ol>
<li id="fn1"><p>Rivers turn because of the land, not the water. <a href="#fnref1" class="footnote-back">↩︎</a></p></li>
<li id="fn2"><p>The other page is about bridges. <a href="#fnref2" class="footnote-back">↩︎</a></p></li>
</ol></section>
<aside class="related-posts"><h3>Related posts</h3><ul><li><a href="/a">A lake</a></li><li><a href="/b">A sea</a></li><li><a href="/c">A pond</a></li></ul></aside>
</article></main>
<footer>© Field Notes</footer>
</body></html>`;

const images: Record<string, Uint8Array> = {
  "https://blog.example.org/img/lead.jpg": picture(1200, 630),
  "https://blog.example.org/img/bridge-1600.jpg": picture(1600, 1000),
  "https://blog.example.org/img/bridge-800.jpg": picture(800, 500),
  "https://blog.example.org/img/otter.webp": webp(),
};
const requested: string[] = [];
const fetchImage = async (u: string) => {
  requested.push(u);
  return images[u] ?? null;
};
const NOW = new Date("2026-03-05T00:00:00Z");

async function ok(r: Promise<ConvertResult>) {
  const res = await r;
  if ("gaveUp" in res && res.gaveUp) throw new Error(`gave up: ${res.gaveUp.message}`);
  return res as Extract<ConvertResult, { epub: Uint8Array }>;
}

describe("convertHtml on a feature-rich article", async () => {
  const res = await ok(convertHtml({ html: PAGE, url: URL_, fetchImage, now: NOW }));
  const xhtml = article(res.epub);

  it("reads the metadata from JSON-LD, OpenGraph and the page", () => {
    const m = res.report.metadata;
    expect(m?.title).toBe("The Quiet River");
    expect(m?.authors.map((a) => a.name)).toEqual(["Ada Lovelace"]);
    expect(m?.site).toBe("Field Notes");
    expect(m?.published).toMatch(/^2026-03-04/);
    expect(m?.language).toBe("en-GB");
    expect(m?.canonicalUrl).toBe(URL_);
    const o = opf(res.epub);
    expect(o).toContain("<dc:source>https://blog.example.org/2026/03/the-quiet-river</dc:source>");
    expect(o).toContain("<dc:publisher>Field Notes</dc:publisher>");
    expect(o).toContain('<dc:creator id="creator1">Ada Lovelace</dc:creator>');
    expect(o).toContain("<dc:date>2026-03-04");
    expect(o).toContain('<meta property="dcterms:modified">2026-03-05T00:00:00Z</meta>');
  });

  it("starts with a title block", () => {
    expect(xhtml).toMatch(
      /<header class="title-block">\s*<h1 id="title">The Quiet River<\/h1>\s*<p class="byline">By Ada Lovelace<\/p>/,
    );
    expect(xhtml).toContain("Field Notes · <time");
    expect(xhtml).toContain("4 March 2026");
    expect(xhtml).toContain('<a href="https://blog.example.org/2026/03/the-quiet-river">');
    // The page's own h1 and byline are not repeated.
    expect(xhtml.match(/The Quiet River<\/h/g)?.length).toBe(1);
  });

  it("keeps the article and drops the furniture", () => {
    expect(xhtml).toContain("The first paragraph begins here");
    expect(xhtml).toContain("ends the walk at the weir");
    for (const junk of [
      "cookies",
      "Accept all",
      "Share on",
      "newsletter",
      "Subscribe",
      "Related posts",
      "A lake",
      "© Field Notes",
      "Home",
      "<script",
      "<style",
      "<iframe",
      "<form",
      "onclick",
    ])
      expect(xhtml).not.toContain(junk);
  });

  it("keeps headings, code, tables, sub and sup", () => {
    expect(xhtml).toMatch(/<h2 id="[^"]+">Setting out<\/h2>/);
    expect(xhtml).toContain(
      "<pre><code>function flow(river) {\n  return river.map((drop) =&gt; drop * 2);\n}</code></pre>",
    );
    expect(xhtml).toMatch(
      /<table class="fit">[\s\S]*<thead>[\s\S]*<th>Mile<\/th>[\s\S]*<td>Kingfisher<\/td>/,
    );
    expect(xhtml).toContain("H<sub>2</sub>O");
    expect(xhtml).toContain("mc<sup>2</sup>");
    expect(res.report.codeBlocks).toBe(1);
    expect(res.report.tables).toBe(1);
  });

  it("makes links absolute and keeps internal anchors", () => {
    expect(xhtml).toContain('<a href="https://blog.example.org/elsewhere">another page</a>');
    const internal = /<a href="#([^"]+)">setting out<\/a>/.exec(xhtml);
    expect(internal).not.toBeNull();
    expect(xhtml).toContain(`id="${internal?.[1]}"`);
  });

  it("turns footnotes into EPUB pop-up notes", () => {
    expect(xhtml).toMatch(/<a epub:type="noteref" href="#fn-1" id="fnref-1">1<\/a>/);
    expect(xhtml).toMatch(/<li id="fn-1" epub:type="footnote">.*Rivers turn because of the land/);
    expect(xhtml).toContain('epub:type="endnotes"');
    expect(xhtml).not.toContain("↩");
    expect(res.report.footnotes).toBe(2);
  });

  it("downloads the best image, keeps the caption, and drops WebP with a link", () => {
    expect(requested).toContain("https://blog.example.org/img/bridge-1600.jpg");
    expect(requested).not.toContain("https://blog.example.org/img/bridge-3000.jpg");
    expect(requested.some((u) => u.includes("pixel.tracker"))).toBe(false);
    expect(xhtml).toMatch(
      /<figure><img src="images\/img-\d+\.jpg" alt="An old stone bridge"\/><figcaption>The bridge at dawn\.<\/figcaption><\/figure>/,
    );
    expect(xhtml).toContain(
      '<a href="https://blog.example.org/img/otter.webp">[Image: An otter]</a>',
    );
    const otter = res.report.images.find((i) => i.url.endsWith("otter.webp"));
    expect(otter?.status).toBe("dropped");
    expect(otter?.reason).toMatch(/webp/);
  });

  it("makes videos and tweets links", () => {
    expect(xhtml).toMatch(
      /<p class="embed"><a href="https:\/\/www\.youtube\.com\/watch\?v=abc123">[^<]*River sounds[^<]*<\/a><\/p>/,
    );
    expect(xhtml).toContain("What a river.");
    expect(xhtml).toContain('href="https://twitter.com/someone/status/1"');
  });

  it("uses the lead image as the cover", () => {
    expect(res.report.cover).toBe("lead-image");
    expect(opf(res.epub)).toMatch(/properties="cover-image"/);
  });

  it("marks the cover and contents, and no start page (W-105)", () => {
    const nav = new TextDecoder().decode(unzip(res.epub)["OEBPS/nav.xhtml"]);
    const marks = nav.slice(nav.indexOf('epub:type="landmarks"'));
    expect(marks).toMatch(/epub:type="cover"/);
    expect(marks).toMatch(/epub:type="toc"/);
    expect(marks).not.toMatch(/bodymatter/);
    expect(opf(res.epub)).not.toMatch(/type="text"/);
    expect(opf(res.epub)).toMatch(/<itemref idref="cover-page" linear="no"\/>/);
  });

  it("reports words and reading time", () => {
    expect(res.report.wordCount).toBeGreaterThan(250);
    expect(res.report.readingMinutes).toBe(Math.max(1, Math.round(res.report.wordCount / 238)));
  });

  it("writes a valid EPUB 3 layout", () => {
    const files = unzip(res.epub);
    expect(Object.keys(files)[0]).toBe("mimetype");
    expect(new TextDecoder().decode(files.mimetype)).toBe("application/epub+zip");
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        "META-INF/container.xml",
        "OEBPS/content.opf",
        "OEBPS/nav.xhtml",
        "OEBPS/style.css",
      ]),
    );
    expect(new TextDecoder().decode(files["OEBPS/nav.xhtml"])).toContain("Setting out");
  });

  it.runIf(hasEpubcheck)("passes EPUBCheck with no errors or warnings", async () => {
    expect(await epubcheck(res.epub)).toEqual([]);
  });

  it("is deterministic", async () => {
    const again = await ok(convertHtml({ html: PAGE, url: URL_, fetchImage, now: NOW }));
    expect(Buffer.from(again.epub).equals(Buffer.from(res.epub))).toBe(true);
  });
});

describe("covers", () => {
  it("draws a title card when there is no usable picture", async () => {
    const html = `<html><head><title>No Pictures Here</title></head><body><article><h1>No Pictures Here</h1>${para(6)}</article></body></html>`;
    const res = await ok(convertHtml({ html, url: "https://words.example.com/p/1", now: NOW }));
    expect(res.report.cover).toBe("title-card");
    const png = unzip(res.epub)["OEBPS/images/cover.png"];
    expect(png?.subarray(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
  });
});

describe("giving up", () => {
  it("on a page that is too short", async () => {
    const r = await convertHtml({
      html: "<html><body><p>Just a line.</p></body></html>",
      url: "https://x.example/",
    });
    expect(r.gaveUp?.code).toMatch(/too-short|no-article/);
  });

  it("on a page that is mostly links", async () => {
    const links = Array.from(
      { length: 80 },
      (_, i) =>
        `<li><a href="/p/${i}">A rather long link title number ${i} about rivers and lakes</a></li>`,
    ).join("");
    const r = await convertHtml({
      html: `<html><body><main><h1>Archive</h1><p>Some posts.</p><ul>${links}</ul></main></body></html>`,
      url: "https://x.example/archive",
    });
    expect(r.gaveUp?.code).toMatch(/mostly-links|no-article|too-short/);
  });

  it("on bad input", async () => {
    expect((await convertHtml({ html: "", url: "https://x.example/" })).gaveUp?.code).toBe(
      "bad-input",
    );
    expect((await convertHtml({ html: "<p>x</p>", url: "not a url" })).gaveUp?.code).toBe(
      "bad-input",
    );
  });
});

describe("footnote markups", () => {
  const wrap = (body: string) =>
    `<html><head><title>Notes test</title></head><body><article><h1>Notes test</h1>${body}</article></body></html>`;

  it("MediaWiki cite_note references", async () => {
    const html =
      wrap(`${para(4)}<p>A claim.<sup id="cite_ref-a_1-0" class="reference"><a href="#cite_note-a-1">[1]</a></sup> Another.<sup id="cite_ref-2" class="reference"><a href="#cite_note-2">[2]</a></sup></p>${para(2)}
      <div class="mw-heading mw-heading2"><h2 id="References">References</h2></div>
      <div class="reflist"><ol class="references">
        <li id="cite_note-a-1"><span class="mw-cite-backlink"><b><a href="#cite_ref-a_1-0">^</a></b></span> <span class="reference-text">Smith, <i>Rivers</i>, 1999.</span></li>
        <li id="cite_note-2"><span class="mw-cite-backlink"><b><a href="#cite_ref-2">^</a></b></span> <span class="reference-text">Jones 2001.</span></li>
      </ol></div>`);
    const res = await ok(convertHtml({ html, url: "https://wiki.example/wiki/River", now: NOW }));
    const x = article(res.epub);
    expect(res.report.footnotes).toBe(2);
    expect(x).toMatch(
      /<sup[^>]*><a epub:type="noteref" href="#fn-1" id="fnref-1">\[1\]<\/a><\/sup>/,
    );
    expect(x).toMatch(/<li id="fn-1" epub:type="footnote">.*Smith, <i>Rivers<\/i>, 1999\./);
    expect(x).toContain('<h2 id="h-notes">References</h2>');
    expect(x).not.toMatch(/>\^</);
  });

  it("newsletter-platform footnote anchors", async () => {
    const html =
      wrap(`${para(4)}<p>Claim<a class="footnote-anchor" data-component-name="FootnoteAnchorToDOM" id="footnote-anchor-1" href="#footnote-1">1</a>.</p>${para(2)}
      <div class="footnote" data-component-name="FootnoteToDOM"><a id="footnote-1" href="#footnote-anchor-1" class="footnote-number">1</a><div class="footnote-content"><p>The note text.</p></div></div>`);
    const res = await ok(
      convertHtml({ html, url: "https://someone.newsletter.example/p/x", now: NOW }),
    );
    const x = article(res.epub);
    expect(res.report.footnotes).toBe(1);
    expect(x).toMatch(/<li id="fn-1" epub:type="footnote">.*The note text\./);
    expect(x.match(/The note text/g)?.length).toBe(1);
  });

  it("hand-written notes sharing a block with the text", async () => {
    const body = `<font>${"Words of the essay go here and on. ".repeat(60)}A point.[<a href="#f1n"><font color=#999999>1</font></a>] More words.[<a href="#f2n"><font color=#999999>2</font></a>]<br><br>${"Further words in the essay. ".repeat(30)}<br><br><b>Notes</b><br><br>[<a name="f1n"><font color=#000000>1</font></a>] The first note.<br><br>[<a name="f2n"><font color=#000000>2</font></a>] The second note.<br><br></font>`;
    const html = `<html><head><title>An Essay</title></head><body><table><tr><td>${body}</td></tr></table></body></html>`;
    const res = await ok(
      convertHtml({ html, url: "https://essays.example.com/essay.html", now: NOW }),
    );
    const x = article(res.epub);
    expect(res.report.footnotes).toBe(2);
    expect(x).toContain("Words of the essay go here");
    expect(x).toMatch(/<li id="fn-2" epub:type="footnote">.*The second note\./);
    expect(x.match(/The first note/g)?.length).toBe(1);
    expect(x).not.toMatch(/<b>Notes<\/b>/);
  });
});

describe("the top of the article", () => {
  it("brings back a standfirst and hero figure from above the text, and drops repeated meta lines", async () => {
    const html = `<!doctype html><html lang="en"><head><title>Lanterns on the water</title>
<meta name="author" content="Mara Quill"></head><body>
<header class="site"><nav><a href="/">Home</a></nav></header>
<div class="intro"><h1>Lanterns on the water</h1>
<p>A short history of the floating lantern festivals, and why towns keep them going.</p>
<figure class="hero"><img src="/hero.jpg" width="1200" height="800" alt="Lanterns">
<figcaption>Lanterns at dusk on the old canal.</figcaption></figure></div>
<div class="body"><div class="meta"><span>5 min read</span><p>Mara Quill</p></div>
${para(8)}</div></body></html>`;
    const r = await convertHtml({
      html,
      url: "https://news.example.org/lanterns",
      fetchImage: async () => picture(1200, 800),
    });
    if (r.gaveUp) throw new Error(r.gaveUp.message);
    const x = article(r.epub);
    const body = x.slice(x.indexOf("</header>"));
    expect(body).toMatch(/A short history of the floating lantern festivals/);
    expect(body).toMatch(/<figcaption>Lanterns at dusk on the old canal\.<\/figcaption>/);
    expect(body.indexOf("A short history")).toBeLessThan(body.indexOf("Paragraph 1:"));
    expect(body).not.toMatch(/5 min read/);
    expect(body).not.toMatch(/<p>Mara Quill<\/p>/);
  });
});

describe("clean-up details", () => {
  it("drops brackets left empty and label-only lines, keeps calls like map(), retries a failed fetch", async () => {
    const html = `<!doctype html><html lang="en"><head><title>Water bears</title></head><body>
<article><h1>Water bears</h1>
<p>Image Article</p>
<p><b>Water bears</b> (<span class="IPA" hidden>/ˈwɔːtər/</span>), also called moss piglets, are tiny animals; call <code>map()</code> or map() to see.</p>
<figure><img src="/bear.jpg" width="900" height="600" alt="A water bear"></figure>
${para(8)}</article></body></html>`;
    let calls = 0;
    const r = await convertHtml({
      html,
      url: "https://zoo.example.org/bears",
      fetchImage: async () => (++calls === 1 ? null : picture(900, 600)),
    });
    if (r.gaveUp) throw new Error(r.gaveUp.message);
    const x = article(r.epub);
    expect(x).toMatch(/<b>Water bears<\/b>, also called/);
    expect(x).toMatch(/<code>map\(\)<\/code> or map\(\) to see/);
    expect(x).not.toMatch(/Image Article/);
    expect(calls).toBe(2);
    expect(r.report.images.filter((i) => i.status === "kept").length).toBe(1);
  });
});
