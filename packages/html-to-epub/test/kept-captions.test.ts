// Parts of a page kept around pictures, frames and code: a caption box inside a figure's
// caption or alone beside its picture, a layout table's caption, a picture set in a small table
// with its caption row, an embedded chart's box with its heading and source, a table of linked
// names each described, a one-sentence standfirst, a section heading like the title after the
// text has begun, a time stamp run into the title after it, and a code sample's comments.

import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, unzip } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = async (html: string, url = "https://news.example/2026/a-quiet-harbour") => {
  const r = await convertHtml({ html, url, now: NOW });
  return { x: article(r.epub as Uint8Array), r };
};
const page = (body: string, title = "A quiet harbour | The Example News") =>
  `<html><head><title>${title}</title></head><body><header class="site-header"><nav><a href="/">Home</a></nav></header>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const body = (inner: string) =>
  page(`<main><article><h1>A quiet harbour</h1>${inner}</article></main>`);
const img = (name: string) =>
  `<img src="https://news.example/img/${name}.jpg" width="600" height="400" alt="">`;

describe("captions, frames and code kept", () => {
  it("keeps a linked caption box inside a figure's caption", async () => {
    const html = body(
      `${paras(1, 3)}<figure>${img("quay")}<figcaption><div class="pano-desc"><div>The <a href="/w/quay">quay</a> and the <a href="/w/old-mill">old mill</a> seen from the <a href="/w/east-pier">east pier</a> at night.</div></div></figcaption></figure>${paras(4, 3)}`,
    );
    const { x } = await convert(html);
    expect(x).toContain("seen from the");
    expect(x).toContain("at night.");
  });

  it("keeps the frame round a figure whose linked caption is its only text", async () => {
    const pano = (s: string) =>
      `<div class="pano" style="max-width:700px"><figure>${img(s)}<figcaption><div class="pano-desc"><div>A view of the <a href="/w/${s}-quay">${s} quay</a> from <a href="/w/hill">the hill</a>, <a href="/w/town">town</a></div></div></figcaption></figure></div>`;
    const html = body(
      `<section>${paras(1, 3)}${pano("north")}${pano("south")}</section><section><h2>Weather</h2>${paras(4, 3)}</section>`,
    );
    const { x } = await convert(html);
    expect(x).toMatch(
      /A view of the <a[^>]*>north quay<\/a>[\s\S]*A view of the <a[^>]*>south quay/,
    );
    expect(x.indexOf("south quay")).toBeLessThan(x.indexOf("Weather"));
  });

  it("keeps a gallery item's linked text set alone under its picture", async () => {
    const items = ["north", "south", "west"]
      .map(
        (s) =>
          `<li class="gallerybox"><div class="thumb">${img(s)}</div><div class="gallerytext">The <a href="/w/${s}-quay">${s} quay</a> by <a href="/w/painter">a painter</a>, 1890</div></li>`,
      )
      .join("");
    const html = body(`${paras(1, 3)}<ul class="gallery">${items}</ul>${paras(4, 3)}`);
    const { x } = await convert(html);
    for (const s of ["north", "south", "west"]) expect(x).toContain(`${s} quay`);
  });

  it("keeps a layout table's caption, after its pictures when set at the bottom", async () => {
    const html = body(
      `${paras(1, 3)}<table><caption style="caption-side:bottom">The founders on the quay in 1900 (a detail of a family photograph).</caption><tbody><tr><td>${img("a")}</td></tr></tbody></table>${paras(4, 3)}`,
    );
    const { x } = await convert(html);
    expect(x).toContain('<p class="caption">The founders on the quay in 1900');
  });

  it("makes a picture in a small table with a caption row a figure", async () => {
    const labels = ["mast", "bow", "stern", "keel", "deck", "rudder"]
      .map((l) => `<div style="position:absolute"><a href="/w/${l}">${l}</a></div>`)
      .join("");
    const html = body(
      `${paras(1, 3)}<table style="margin:auto"><tbody><tr><td><div role="img" style="position:relative">${img("boat")}${labels}</div></td></tr><tr><td>The boat (white and blue) is moored at the <a href="/w/quay">quay</a> against the tide, waiting for the morning.</td></tr></tbody></table>${paras(4, 3)}`,
    );
    const { x } = await convert(html);
    expect(x).toContain("waiting for the morning.");
    expect(x).toMatch(/<figcaption>[^<]*The boat \(white and blue\)/);
  });

  it("keeps an embedded chart's box with its heading and source, out of the contents", async () => {
    const html = body(
      `${paras(1, 3)}<div class="lead-in"><h3>Landings have doubled since 2010</h3><figure><iframe src="https://datawrapper.dwcdn.net/abc/1/" title="Landings"></iframe><figcaption>Source: the harbour office</figcaption></figure></div>${paras(4, 2)}<h2>The new quay</h2>${paras(6, 2)}`,
    );
    const { x, r } = await convert(html);
    expect(x).toContain("Landings have doubled since 2010");
    expect(x).toContain("Source: the harbour office");
    const nav = strFromU8(unzip(r.epub as Uint8Array)["OEBPS/nav.xhtml"] ?? new Uint8Array());
    expect(nav).toContain("The new quay");
    expect(nav).not.toContain("Landings have doubled");
  });

  it("keeps a video's title beside its frame", async () => {
    const html = body(
      `${paras(1, 3)}<div class="Enhancement"><div class="VideoEnhancement"><div class="VideoEnhancement-player"><iframe src="https://www.youtube.com/embed/abcdefghijk" title="YouTube video player"></iframe></div><div class="VideoEnhancement-title">Introducing the new harbour ferry</div></div></div>${paras(4, 3)}`,
    );
    const { x } = await convert(html);
    expect(x).toContain("Introducing the new harbour ferry");
  });

  it("keeps a small table of linked names, each described", async () => {
    const html = body(
      `${paras(1, 4)}<p>The quay holds parts under these other licences:</p><div class="table"><table class="annotated"><tr><td><p><a href="/lib/rope">rope headers, version 1.2</a></p></td><td><p>Free licence 2.1, or the general public licence 2.0 or later</p></td></tr></table></div>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("Free licence 2.1, or the general public licence");
  });

  it("keeps a one-sentence standfirst under the headline", async () => {
    const html = page(
      `<main><header><h1>A quiet harbour</h1><p class="dek">Some boats fare better, but all wait alike.</p></header><article><div class="body">${paras(1, 6)}</div></article></main>`,
    );
    const { x } = await convert(html);
    expect(x).toContain("Some boats fare better, but all wait alike.");
  });

  it("keeps a section heading like the title once the text has begun", async () => {
    const html = page(
      `<main><article><h1>Moving the harbour? The boats come with you</h1><div class="body">${paras(1, 3)}<h2>Moving to the harbour? Your boat comes with you</h2>${paras(4, 3)}<h2>What else comes</h2>${paras(7, 2)}</div></article></main>`,
      "Moving to the harbour? Bring your boat with you",
    );
    const { x } = await convert(html);
    expect(x).toMatch(/<h2[^>]*>Moving to the harbour\? Your boat comes with you<\/h2>/);
  });

  it("sets a time stamp apart from the title run into it", async () => {
    const items = [1, 2, 3]
      .map(
        (i) =>
          `<li><h3><span><time datetime="2026-12-01T0${i}:00">${i} hours ago</time></span><span>Ferry ${i} leaves the quay</span></h3>${para(i)}</li>`,
      )
      .join("");
    const html = body(`<ol class="timeline">${items}</ol>`);
    const { x } = await convert(html);
    expect(x).toContain("1 hours ago · Ferry 1 leaves the quay");
    expect(x).not.toContain("agoFerry");
  });

  it("keeps a code sample's comments coloured by class in a bare pre", async () => {
    const html = body(
      `${paras(1, 3)}<pre class="ruby"><span class="ruby-comment"># File harbour.rb, line 12</span>\n<span class="ruby-keyword">def</span> <span class="ruby-identifier">moor</span>(boat)\n  boat.<span class="ruby-identifier">tie</span>\n<span class="ruby-keyword">end</span></pre>${paras(4, 2)}`,
    );
    const { x } = await convert(html);
    expect(x).toContain("# File harbour.rb, line 12");
    expect(x).toContain("def moor(boat)");
  });
});
