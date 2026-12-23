// Text kept that the clean-up or Readability left out: a live blog's entries set as loose text,
// a scrolling story's text boxes, a magazine's timeline box classed as a sidebar, a body cut
// into many small boxes, formulas set as pictures with their TeX as fallback, and a list of
// prose items each led by a small flag icon, a legend number set against its label, and a live
// code editor's lines.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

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

describe("text kept that was left out", () => {
  it("keeps live-blog entries whose text is loose lines in an inner box", async () => {
    const entry = (i: number) =>
      `<div class="entry"><div class="entry-time">10:0${i}</div><div style="margin:4px">Update ${i}: the harbour master said the ferry will run again at noon, and the boats waiting outside the breakwater can come in now.<br><br>Crews on the quay are clearing the nets that washed up overnight, ${words(12)}.</div></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${para(1)}<div class="entries">${[1, 2, 3, 4].map(entry).join("")}</div></article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    for (const i of [1, 2, 3, 4]) expect(x).toContain(`Update ${i}: the harbour master`);
    expect(x).toContain("Crews on the quay are clearing the nets");
  });

  it("keeps a scrolling story's text boxes set among pictures", async () => {
    const step = (i: number) =>
      `<div class="scroller__item"><figure><img src="https://news.example/s/${i}.jpg" alt="Step ${i}"></figure></div><div class="scroller__item"><p class="gfx-text">Scene ${i}: the boat leaves the quay before dawn and turns along the coast, where the water is calm and the gulls follow it out.</p></div>`;
    const scroller = `<figure class="wp-block-graphic"><div class="scroller"><div class="scroller__wrapper"><div id="scroller__items" class="scroller__items">${[1, 2, 3].map(step).join("")}</div></div></figure>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${scroller}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    for (const i of [1, 2, 3]) expect(x).toContain(`Scene ${i}: the boat leaves the quay`);
    expect(x).toContain("Paragraph 6");
  });

  it("keeps a timeline box classed as a sidebar among the paragraphs", async () => {
    const entry = (i: number, linked: boolean) =>
      `<h4>${i}. ${linked ? `<a href="https://news.example/tag/${i}">Harbour wall</a>` : "Harbour wall"}</h4><p><strong>${1900 + i * 10}</strong></p><p>Entry ${i}: the town raised the harbour wall again after the winter storms broke through.</p>`;
    const box = `<div class="item item-sidebar-fullwidth">${[1, 2, 3, 4].map((i) => entry(i, i === 1)).join("")}</div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1><div class="body">${paras(1, 3)}${box}${paras(4, 3)}</div></article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    for (const i of [1, 2, 3, 4]) expect(x).toContain(`Entry ${i}: the town raised`);
    expect(x).toContain("Paragraph 6");
  });

  it("still drops a sidebar box of linked cards", async () => {
    const card = (i: number) =>
      `<h4><a href="https://news.example/story/${i}">Story ${i} about the coast</a></h4><p>Teaser ${i}: a short look at what happened on the coast this week and why it matters to everyone.</p>`;
    const box = `<div class="item item-sidebar-left">${[1, 2, 3].map(card).join("")}</div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1><div class="body">${paras(1, 3)}${box}${paras(4, 3)}</div></article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 6");
    expect(x).not.toContain("Teaser 2: a short look");
  });

  it("puts back paragraphs of a body cut into many small boxes", async () => {
    const box = (body: string, cls = "rich-text") =>
      `<div class="mt-32"><div><div class="${cls}">${body}</div></div></div>`;
    const big = (i: number) => box(paras(i, 3));
    const small = (i: number, cls?: string) =>
      box(
        `<p>Short ${i}: the ferry company said the timetable for the winter would be printed next week and posted on the quay.</p><span class="end-mark">&#9632;</span>`,
        cls,
      );
    const ad = `<div class="ad-slot"><p>Advertisement</p></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${big(1)}${ad}${small(1)}${ad}${big(4)}${ad}${small(2)}${ad}${big(7)}${small(3, "rich-text rich-text--meta")}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 9");
    for (const i of [1, 2, 3]) expect(x).toContain(`Short ${i}: the ferry company`);
    // In page order.
    expect(x.indexOf("Short 1:")).toBeLessThan(x.indexOf("Paragraph 4:"));
    expect(x.indexOf("Short 2:")).toBeLessThan(x.indexOf("Paragraph 7:"));
    expect(x.indexOf("Paragraph 9:")).toBeLessThan(x.indexOf("Short 3:"));
  });

  it("reads formulas set as pictures with their TeX as fallback text", async () => {
    const obj = (tex: string, cls = "align-center") =>
      `<object class="${cls}" data="https://news.example/m/${tex.length}.svg" type="image/svg+xml">${tex}</object>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1><div class="entry">${paras(1, 2)}<p>Recall that the ${obj("N", "latex-math")}-th roots of unity can be written as:</p>${obj("\\[z_k=e^{i2\\pi k/N}\\]")}<p>Since all of these are powers of the first one, we can write them in the shorter form:</p>${obj("\\[z_k=w^k\\]")}${paras(3, 2)}</div></article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Recall that the N-th roots");
    expect(x).toContain("z<sub>k</sub> = e<sup>i2πk/N</sup>");
    expect(x).toContain("z<sub>k</sub> = w<sup>k</sup>");
    expect(x).not.toContain("Embedded content");
  });

  it("keeps a list of prose items each led by a small flag", async () => {
    const flag = (i: number) =>
      `<img src="https://news.example/flags/${i}.png" width="23" height="15" alt="">`;
    const item = (i: number) =>
      `<li>${flag(i)} <a href="https://news.example/day/${i}">Harbour day ${i}</a><dl><dd>Holiday ${i}: the towns along the coast close their shops and hold a market on the quay.</dd></dl></li>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}<ul>${[1, 2, 3, 4, 5].map(item).join("")}</ul>${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    for (const i of [1, 2, 3, 4, 5]) expect(x).toContain(`Holiday ${i}: the towns`);
  });

  it("keeps a one-sentence note box whose class names it a note", async () => {
    const note = `<div class="aside-note info"><p>Internally, <code>harbour_tag</code> uses <a href="https://docs.example/api/harbour_path"><code>harbour_path</code> from the path helpers</a> to build the path.</p></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${note}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("to build the path.");
  });

  it("keeps a legend's number apart from its label, but not a number's own suffix", async () => {
    const row = (i: number) =>
      `<div class="legend-row"><span class="num">${i}</span><span class="name"><a href="https://news.example/part/${i}">Harbour light</a></span><div class="text">Part ${i} of the harbour, lit at night for the boats coming in late.</div></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}<div class="legend">${[1, 2, 3].map(row).join("")}</div><p>It came <span>2</span><span>nd</span> in the regatta, ${words(30)}.</p>${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toMatch(/2 <a [^>]*>Harbour light/);
    expect(x).not.toMatch(/2<a [^>]*>Harbour light/);
    expect(x).toContain("2nd in the regatta");
  });

  it("writes a live code editor's lines as one code block", async () => {
    const line = (h: string) => `<div class="cm-line">${h}</div>`;
    const editor = `<div class="cm-editor"><div class="cm-scroller"><div class="cm-content" role="textbox" contenteditable="true">${[
      line(
        '<span class="kw">import</span> { boats } <span class="kw">from</span> <span class="str">"./harbour.js"</span>;',
      ),
      line("<br>"),
      line('<span class="kw">function</span> count() {'),
      line('  <span class="kw">return</span> boats.length;'),
      line("}"),
    ].join("")}</div></div></div>`;
    const html = page(
      `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${editor}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain(
      'import { boats } from "./harbour.js";\n\nfunction count() {\n  return boats.length;\n}',
    );
    expect(x).toMatch(/<pre><code>import/);
  });
});
