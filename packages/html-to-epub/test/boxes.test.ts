// Boxes set inside the article's text (an essay's sidebars, a report's "how we did it" note, a
// docs page's note) are the author's prose and stay; the page's own sidebars and pitches go.
import { describe, expect, it } from "vitest";
import { parseHtml } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { keepTextBoxes } from "../src/preclean.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = (html: string, url = "https://essays.example/a-long-essay") =>
  convertHtml({ html, url, now: NOW });
const page = (body: string) =>
  `<html><head><title>An essay</title></head><body><header><nav><a href="/">Home</a></nav></header>${body}</body></html>`;
const para = (i: number) => `<p>Paragraph ${i} ${words(50)}, with commas, and more.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");

describe("a box among the text's paragraphs", () => {
  it("keeps a sidebar box between two paragraphs, set off as a box", async () => {
    const box = `<aside class="sidebar"><h3>An older way</h3><p>Before this, teams ${words(40, "tested")} by hand, and the box says why it changed.</p></aside>`;
    const html = page(
      `<main><article><h1>An essay</h1>${paras(1, 3)}${box}${paras(4, 3)}</article></main>`,
    );
    const r = await convert(html);
    const x = article(r.epub as Uint8Array);
    expect(x).toContain("Paragraph 6");
    expect(x).toContain("the box says why it changed");
    expect(x).toMatch(/<div class="box">\s*<h\d[^>]*>An older way<\/h\d>/);
    // In reading order: after paragraph 3, before paragraph 4.
    expect(x.indexOf("Paragraph 3")).toBeLessThan(x.indexOf("An older way"));
    expect(x.indexOf("An older way")).toBeLessThan(x.indexOf("Paragraph 4"));
  });

  it("keeps a sidebar set between the sections of an essay", async () => {
    const box = `<aside class="sidebar no-float"><h2>Tables save the day</h2><p>A colleague told me ${words(40, "story")} and the box tells that story.</p></aside>`;
    const sub = (i: number) => `<section><h3>Part ${i}</h3>${paras(i * 10, 3)}</section>`;
    const html = page(
      `<main><article><h1>An essay</h1>${paras(1, 2)}<section><h2>Core ideas</h2>${sub(1)}${sub(2)}${box}${sub(3)}</section></article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("the box tells that story");
    expect(x.indexOf("Paragraph 22")).toBeLessThan(x.indexOf("Tables save the day"));
    expect(x.indexOf("Tables save the day")).toBeLessThan(x.indexOf("Paragraph 30"));
  });

  it("keeps a box written as loose text, and one whose table says log in", async () => {
    const loose = `<aside class="sidebar"><h2>A story from the field</h2>A colleague <a href="/p">told me</a> ${words(30, "story")} and it ends well.<br>The code <a href="/c">is still there</a>, ${words(10, "code")}.</aside>`;
    const table = `<aside class="sidebar"><p>Rows can carry state, ${words(20, "row")}, as here:</p><pre>| action | result |\n| login as admin | ok |</pre><p>Each row ${words(15, "cell")} stands alone.</p></aside>`;
    const html = page(
      `<main><article><h1>An essay</h1>${paras(1, 3)}${loose}${paras(4, 2)}${table}${paras(6, 2)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("and it ends well");
    expect(x).toContain("login as admin");
  });

  it("keeps a closing note on method with its heading", async () => {
    const box = `<aside class="wp-block-group article-aside"><h2>How we counted</h2><p>We read ${words(30, "record")} from the public files.</p><p>Each case was counted once, ${words(20, "count")}.</p></aside>`;
    const html = page(`<main><article><h1>An essay</h1>${paras(1, 6)}${box}</article></main>`);
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("How we counted");
    expect(x).toContain("Each case was counted once");
  });

  it("keeps a note inside a list item with its own paragraphs", async () => {
    const step = (i: number) =>
      `<li><p>Step ${i}: ${words(25, "move")}, then check.</p><p>After that, ${words(25, "look")}, and go on.</p>${i === 2 ? `<aside aria-label="Note"><p>Note: the folder can have any name, ${words(25, "name")}, as long as the import matches.</p><pre><code>const a = 1;</code><button>Copy</button></pre></aside>` : ""}</li>`;
    const html = page(
      `<main><article><h1>A guide</h1>${paras(1, 2)}<ol>${[1, 2, 3].map(step).join("")}</ol>${paras(3, 2)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("the folder can have any name");
  });

  it("unfolds a fact box the page's script folds shut", async () => {
    const box = `<aside class="fact widget"><h3>Who may do it</h3><button aria-expanded="false"><span></span></button><div class="fact__body" aria-hidden="true"><p>Since the new law, only trained staff ${words(20, "staff")} may give the treatment.</p><ol><li>nurses</li><li>doctors</li></ol></div></aside>`;
    const html = page(
      `<main><article><h1>A story</h1>${paras(1, 3)}${box}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Who may do it");
    expect(x).toContain("only trained staff");
    expect(x).toContain("doctors");
  });
});

describe("boxes that are the page's, not the text's", () => {
  it("drops the page's sidebar beside the article", async () => {
    const side = `<aside class="sidebar-primary"><h2>About this site</h2><p>We are two cooks who ${words(30, "cook")} and write it all down for you here.</p></aside>`;
    const html = page(
      `<div class="content-area"><main><article><h1>An essay</h1>${paras(1, 6)}</article></main>${side}</div>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 6");
    expect(x).not.toContain("two cooks");
  });

  it("drops a pitch box and a pull quote set among the paragraphs", async () => {
    const pitch = `<aside class="wp-block-group"><p>We are a newsroom that ${words(20, "dig")}. Sign up to receive our biggest stories as soon as they come out.</p></aside>`;
    const quote = `<aside class="pullquote"><p>Paragraph 2 ${words(30)}</p></aside>`;
    const html = page(
      `<main><article><h1>An essay</h1>${paras(1, 2)}${quote}${paras(3, 2)}${pitch}${paras(5, 2)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 6");
    expect(x).not.toContain("biggest stories");
    expect(x.split("Paragraph 2 ").length).toBe(2);
  });

  it("drops a pull quote reworded from the text and a card for another story", async () => {
    const said = `<p>Paragraph 3 ${words(30)}, and then she said, as we sat there, that the old mill by the water had stood empty for forty years before anyone thought of it again.</p>`;
    const quote = `<aside class="right"><div><p>The old mill by the water had stood empty for forty years before anyone thought of it again.</p></div></aside>`;
    const card = `<aside class="right"><a href="/news/other-story"><h3>Five things from the summit</h3></a><img src="https://news.example/a.jpg" alt="Leaders"/><p>From trade to the war, here are ${words(15, "point")} from the meeting.</p></aside>`;
    const html = page(
      `<main><article><h1>An essay</h1>${paras(1, 2)}${quote}${said}${paras(4, 2)}${card}${paras(6, 2)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 7");
    expect(x.split("the old mill by the water").length).toBe(2);
    expect(x).not.toContain("Five things from the summit");
  });

  it("leaves boxes of links, short boxes and boilerplate classes as asides", async () => {
    const doc = await parseHtml(
      page(
        `<article>${paras(1, 2)}<aside class="related"><p>More stories ${words(30, "other")} from our team.</p></aside><aside><p>Short note.</p></aside><aside><ul><li><a href="/1">${words(12, "link")}</a></li><li><a href="/2">${words(12, "link")}</a></li></ul></aside>${paras(3, 2)}</article>`,
      ),
    );
    expect(keepTextBoxes(doc)).toBe(0);
    expect(doc.querySelectorAll("aside").length).toBe(3);
  });
});
