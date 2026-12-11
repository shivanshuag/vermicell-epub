// More parts of a page kept: notes cited only from other notes, a closing box of prose after
// the body, a data table whose class names its header cells, a space set alone in a span, a
// caption below a frame of several pictures, a summary set as a description under the headline,
// a standfirst beside the lead picture; and a box of cards titled by a header-classed heading
// goes whole.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = async (html: string, url = "https://news.example/2026/a-quiet-harbour") => {
  const r = await convertHtml({ html, url, now: NOW });
  return { x: article(r.epub as Uint8Array), r };
};
const page = (body: string) =>
  `<html><head><title>A quiet harbour | The Example News</title></head><body><header class="site-header"><nav><a href="/">Home</a></nav></header>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const body = (inner: string) =>
  page(`<main><article><h1>A quiet harbour</h1>${inner}</article></main>`);

describe("more parts of a page kept", () => {
  it("keeps a note cited only from another note", async () => {
    const html = body(
      `<p>Paragraph 1: ${words(45)}<sup class="reference"><a href="#cite_note-1">[1]</a></sup>.</p>${paras(2, 4)}<h2>Notes</h2><ol class="references"><li id="cite_note-1">The quay was rebuilt in 1901.<sup class="reference"><a href="#cite_note-2">[a]</a></sup></li><li id="cite_note-2">After the storm of the winter before.</li></ol>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("The quay was rebuilt in 1901.");
    expect(x).toContain("After the storm of the winter before.");
  });

  it("keeps a closing box of prose set after the body, with its heading", async () => {
    const html = page(
      `<main><article><h1>A quiet harbour</h1><div class="entry-content">${paras(1, 6)}</div><div class="greybox"><h3>Links worth a look</h3><p>Closing one: ${words(30, "pier")} and then.</p><p>Closing two: ${words(30, "mast")} and then.</p></div></article></main>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("Paragraph 6");
    expect(x).toContain("Closing one");
    expect(x).toContain("Closing two");
    expect(x).toContain("Links worth a look");
  });

  it("keeps a data table whose class names its header cells", async () => {
    const rows = Array.from(
      { length: 4 },
      (_, i) =>
        `<tr><th scope="row">${2010 + i}</th><td>Prize for the quay ${i}</td><td>Won</td></tr>`,
    ).join("");
    const html = body(
      `${paras(1, 4)}<h2>Awards</h2><table class="wikitable plainrowheaders"><tbody><tr><th>Year</th><th>Award</th><th>Result</th></tr>${rows}</tbody></table>${paras(5, 2)}`,
    );
    const { x } = await convert(html);
    expect(x).toContain("Prize for the quay 3");
  });

  it("keeps a space set alone in a span between a number and its unit", async () => {
    const html = body(
      `${paras(1, 3)}<p>The tide runs at <span>11.8</span><span>&nbsp;</span><span>km/h</span> when ${words(40)}.</p>${paras(4, 2)}`,
    );
    const { x } = await convert(html);
    expect(x).toMatch(/11\.8(\s|&#160;|&nbsp;| )km\/h/);
  });

  it("keeps the caption below a frame of several pictures", async () => {
    const pic = (n: number) =>
      `<div class="tsingle"><div class="thumbimage"><a href="/f${n}"><img src="https://news.example/p${n}.jpg" width="200" height="150" alt=""></a></div></div>`;
    const html = body(
      `${paras(1, 3)}<div class="thumb tmulti tright"><div class="thumbinner"><div class="trow">${pic(1)}${pic(2)}</div><div class="trow"><div class="thumbcaption">Clockwise from top: <a href="/a">the quay</a>, <a href="/b">the pier</a> and <a href="/c">the lighthouse</a></div></div></div></div>${paras(4, 3)}`,
    );
    const { x } = await convert(html);
    expect(x).toMatch(
      /<figcaption>Clockwise from top: the quay, the pier and the lighthouse<\/figcaption>/,
    );
  });

  it("keeps a summary set as a description under the headline", async () => {
    const html = page(
      `<main><h1>A quiet harbour</h1><dl><dt>Date:</dt><dd>November 19, 2026</dd><dt>Summary:</dt><dd id="abstract">Why does the harbour stay quiet when the tide turns? Scientists are looking at the old sea wall and the way the currents bend around it, and what that means for boats.</dd></dl><div class="story">${paras(1, 6)}</div></main>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("Why does the harbour stay quiet when the tide turns?");
    expect(x).not.toContain("November 19, 2026</p>");
  });

  it("keeps a standfirst in a header that also holds the lead picture's caption", async () => {
    const html = page(
      `<main><article><header><div class="intro"><h1>A quiet harbour</h1><p class="text-gray">The quay will be rebuilt by the spring, the town council says after a long winter.</p><div class="byline"><a href="/by/ann">Ann Lee</a></div><figure class="lead"><img src="https://news.example/lead.jpg" width="1200" height="800" alt="The quay"><div class="caption">The quay at dawn. Credit: Ann Lee</div></figure></div></header><div class="post-content">${paras(1, 6)}</div></article></main>`,
    );
    const { x } = await convert(html);
    expect(x).toContain(
      "The quay will be rebuilt by the spring, the town council says after a long winter.",
    );
    expect(x).toContain("The quay at dawn.");
  });

  it("keeps a header's standfirst and its picture, set in two sizes, with a caption below", async () => {
    const html = page(
      `<main><article><header><div class="top"><h1>A quiet harbour</h1><p class="dek">The quay will be rebuilt by the spring, the town council says after a long winter.</p><div class="byline"><a href="/by/ann">Ann Lee</a></div></div><div class="lead"><div class="frame"><img class="small hidden" src="https://news.example/lead-640.jpg" width="640" height="426" alt="The quay at dawn"><img class="large" src="https://news.example/lead-1024.jpg" width="1024" height="648" alt="The quay at dawn"></div></div><div class="below"><div class="caption">Boats along the quay at dawn.</div><div class="credit">Ann Lee</div></div></header><div class="post-content">${paras(1, 6)}</div></article></main>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("The quay will be rebuilt by the spring");
    expect(x).toMatch(/lead-1024\.jpg/);
    expect(x).not.toMatch(/lead-640\.jpg/);
    expect(x).toMatch(/<figcaption>Boats along the quay at dawn\. Ann Lee<\/figcaption>/);
  });

  it("does not put back an author's bio line from the header, and keeps the lead picture", async () => {
    const html = page(
      `<main><article><div class="head"><h1>A quiet harbour</h1><p class="dek">The quay will be rebuilt by the spring, the town council says after a long winter.</p><div class="minibios-group"><p>Ann Lee covers the harbour, its boats and the people who work on the quay for the paper.</p></div><figure><img src="https://news.example/lead.jpg" width="1200" height="800" alt="The quay"><figcaption>The quay at dawn.</figcaption></figure></div><div class="post-content">${paras(1, 6)}</div></article></main>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("The quay will be rebuilt by the spring");
    expect(x).not.toContain("Ann Lee covers the harbour");
    expect(x).toContain("The quay at dawn.");
  });

  it("drops a box of cards titled by a header-classed heading, heading and all", async () => {
    const card = (n: number) =>
      `<article class="post-summary"><a href="/more-${n}"><div class="post-summary__image"><img src="https://news.example/c${n}.jpg" width="268" height="200" alt=""></div><h3 class="post-summary__title">Easy harbour walks ${n}</h3></a></article>`;
    const html = body(
      `${paras(1, 6)}<div class="block-callout"><h2 class="block-callout__header">More harbour roundups</h2><section class="listing">${card(1)}${card(2)}${card(3)}</section></div>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("Paragraph 6");
    expect(x).not.toContain("More harbour roundups");
  });
});
