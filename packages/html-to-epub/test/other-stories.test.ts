// Text round an article that is not the article's: cards of other stories, sign-up boxes, words
// of controls; the same picture twice in a figure; and names that start with "By", "Von", "Por".
import { describe, expect, it } from "vitest";
import { bareByline } from "../src/bylines.ts";
import { parseHtml } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { splitByline } from "../src/metadata.ts";
import { dropOtherParts, markOtherStories } from "../src/other-stories.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const convert = (html: string) =>
  convertHtml({
    html,
    url: "https://news.example/2026/a-quiet-harbour",
    now: NOW,
    fetchImage: async () => picture(600, 400),
  });
const text = async (html: string) => article((await convert(html)).epub as Uint8Array);
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const paras = (from: number, n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Paragraph ${from + i}: ${words(45)}, as we always do, and then.</p>`,
  ).join("");
const page = (inside: string, after = "", head = "") =>
  `<html><head><title>A quiet harbour | The Example News</title>${head}</head><body><header><nav><a href="/">Home</a></nav></header><main><h1>A quiet harbour</h1><div class="b1">${paras(1, 6)}${inside}</div>${after}</main><footer><p>All rights reserved.</p></footer></body></html>`;
const card = (n: number) =>
  `<div class="c${n}"><a href="/2026/other-${n}"><img src="/i/${n}.jpg" width="600" height="400"/></a><h3><a href="/2026/other-${n}">Another story of the coast ${n}</a></h3><p>${words(30, "coast")} on story ${n}.</p></div>`;

describe("cards of other stories", () => {
  it("stay in the text's own box when they are more than links", async () => {
    const x = await text(page(`<div class="b2">${[1, 2, 3].map(card).join("")}</div>`));
    expect(x).toContain("Another story of the coast 3");
  });

  it("go when they stand after the text", async () => {
    const x = await text(
      page("", `<div class="b2"><h2>Latest</h2>${[1, 2, 3].map(card).join("")}</div>`),
    );
    expect(x).toContain("Paragraph 6:");
    expect(x).not.toContain("Another story");
    expect(x).not.toContain("Latest");
  });

  it("go when they close the text's own box", async () => {
    const whole = (n: number) =>
      `<div class="c${n}"><a href="/2026/other-${n}"><h3>Another story of the coast ${n}</h3><p>${words(30, "coast")} on story ${n}.</p></a></div>`;
    const url = "https://news.example/2026/a-quiet-harbour";
    const drop = async (body: string) => {
      const doc = await parseHtml(page(body));
      markOtherStories(doc, url);
      const removed: string[] = [];
      dropOtherParts(doc.querySelector("main") as Element, removed);
      return { text: doc.querySelector("main")?.textContent ?? "", removed: removed.length };
    };
    const cards = `<section>${[1, 2, 3].map(whole).join("")}</section>`;
    const end = await drop(cards);
    expect(end.text).toContain("Paragraph 6:");
    expect(end.text).not.toContain("Another story");
    expect(end.removed).toBeGreaterThan(0);
    // Between the paragraphs they stay.
    const middle = await drop(cards + paras(7, 3));
    expect(middle.text).toContain("Another story of the coast 1");
    expect(middle.removed).toBe(0);
  });

  it("stay between the paragraphs", async () => {
    const x = await text(page(`<div class="b2">${[1, 2].map(card).join("")}</div>${paras(7, 3)}`));
    expect(x).toContain("Another story of the coast 1");
  });

  it("go as a list in a box of its own, with their label", async () => {
    const li = (n: number) =>
      `<li><a href="/2026/other-${n}">Another story of the coast ${n}</a></li>`;
    const x = await text(
      page(
        `<div class="tag"><p>Related stories:</p><ul>${[1, 2, 3, 4, 5].map(li).join("")}</ul></div>`,
      ),
    );
    expect(x).not.toContain("Another story");
    expect(x).not.toContain("Related stories");
  });
});

describe("lists of the author's own", () => {
  it("stay: links under the author's words", async () => {
    const li = (n: number) =>
      `<li><a href="/2026/other-${n}">Another story of the coast ${n}</a></li>`;
    const x = await text(
      page(`<h2>How the harbour was built</h2><ul>${li(1)}${li(2)}${li(3)}</ul>`),
    );
    expect(x).toContain("Another story of the coast 3");
  });

  it("stay: paragraphs of links that the author introduces", async () => {
    const link = (n: number) =>
      `<p><a href="/2026/other-${n}">Another story of the coast ${n}</a></p>`;
    const x = await text(page(`<p>The best guides:</p>${link(1)}${link(2)}`));
    expect(x).toContain("Another story of the coast 2");
  });

  it("stay: links among the paragraphs, under a label that names them as related", async () => {
    const link = (n: number) => `<a href="/2026/other-${n}">Another story of the coast ${n}</a>`;
    const lines = await text(
      page(`<p><b>Related Posts and Recipes</b></p><p>${link(1)}</p><p>${link(2)}</p>`),
    );
    expect(lines).toMatch(/Related Posts and Recipes.*coast 1.*coast 2/s);
    const list = await text(
      page(`<p>More trips to the harbour:</p><ul><li>${link(1)}</li><li>${link(2)}</li></ul>`),
    );
    expect(list).toMatch(/More trips.*coast 1.*coast 2/s);
    const bare = await text(page(`<p>${link(1)}</p><p>${link(2)}</p>`));
    expect(bare).toContain("Another story of the coast 2");
  });

  it("stay: a plain list after the text, and any list on a wiki", async () => {
    const li = (n: number) =>
      `<li><a href="/wiki/Other_${n}">Another page of the coast ${n}</a></li>`;
    const marked = async (after: string, head = "") => {
      const doc = await parseHtml(page("", after, head));
      return markOtherStories(doc, "https://news.example/2026/a-quiet-harbour");
    };
    const list = `<div class="b2"><h2>See also</h2><ul>${li(1)}${li(2)}</ul></div>`;
    expect(await marked(list)).toBe(0);
    const cards = `<div class="b2">${[1, 2, 3].map(card).join("")}</div>`;
    expect(await marked(cards)).toBe(1);
    expect(await marked(cards, '<meta name="generator" content="MediaWiki 1.45"/>')).toBe(0);
  });

  it("stay: links to other sites, and chapters of this page", async () => {
    const x = await text(
      page(
        `<p><a href="https://museum.example/boats">The boats of the old museum</a></p><p><a href="https://archive.example/maps">The maps of the old archive</a></p>`,
      ),
    );
    expect(x).toContain("The maps of the old archive");
    const y = await text(
      page(
        `<p><a href="/2026/a-quiet-harbour/2">The second part of this story</a></p><p><a href="/2026/a-quiet-harbour/3">The third part of this story</a></p>`,
      ),
    );
    expect(y).toContain("The third part of this story");
  });

  it("stay: a round-up whose items have the author's prose", async () => {
    const item = (n: number) =>
      `<div class="c${n}"><h3><a href="/2026/other-${n}">Another story of the coast ${n}</a></h3><p>${words(70, "coast")}.</p></div>`;
    const x = await text(page(`<div>${[1, 2, 3].map(item).join("")}</div>`));
    expect(x).toContain("Another story of the coast 3");
  });
});

describe("sign-up boxes and controls", () => {
  it("go, and a long text round a field stays", async () => {
    const field = `<form action="/s"><input type="email" name="email"/><button>Go</button></form>`;
    const x = await text(
      page(`<div class="b3"><p>Our week by letter, each Friday, in your box.</p>${field}</div>`),
    );
    expect(x).toContain("Paragraph 6:");
    expect(x).not.toContain("Our week by letter");
    const y = await text(page(`<div class="b3">${paras(7, 3)}${field}</div>`));
    expect(y).toContain("Paragraph 9:");
  });

  it("go as last words only", async () => {
    const x = await text(page(`<p>Loading</p><p>The boat left at noon.</p><p>Show more</p>`));
    expect(x).not.toContain("Show more");
    expect(x).toContain("The boat left at noon.");
    expect(x).toContain("Loading");
  });
});

describe("a picture twice in its figure", () => {
  it("is shown once", async () => {
    const x = await text(
      page(
        `<figure><img src="/i/a.jpg" width="600" height="400"/><img src="/i/a.jpg" alt="A boat" width="600" height="400"/><figcaption>The boat at noon.</figcaption></figure>${paras(7, 2)}`,
      ),
    );
    expect(x.match(/<img /g)?.length).toBe(1);
    expect(x).toContain('alt="A boat"');
    expect(x).toContain("The boat at noon.");
  });
});

describe("names that start with a byline's word", () => {
  it("keep a German name with a particle in the page's data", () => {
    expect(bareByline("Von der Leyen", { language: "de" })).toBe("Von der Leyen");
  });

  const authors = async (name: string, lang = "en") =>
    (
      await convert(
        page(
          "",
          "",
          `<meta property="og:locale" content="${lang}"/><script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", headline: "A quiet harbour", author: { "@type": "Person", name } })}</script>`,
        ),
      )
    ).report.metadata?.authors.map((a) => a.name);

  it("stay whole when the page's data gives them", async () => {
    expect(await authors("Von Miller")).toEqual(["Von Miller"]);
    expect(await authors("Von Miller Hayes")).toEqual(["Von Miller Hayes"]);
    expect(await authors("By Hallman")).toEqual(["By Hallman"]);
    expect(await authors("Por Silva")).toEqual(["Por Silva"]);
    expect(splitByline("Von Miller", true).map((a) => a.name)).toEqual(["Von Miller"]);
  });

  it("lose the word where it is a byline's", async () => {
    expect(await authors("By Ada Lovelace")).toEqual(["Ada Lovelace"]);
    expect(await authors("By: Lovelace")).toEqual(["Lovelace"]);
    expect(await authors("Von Ada Lovelace", "de_DE")).toEqual(["Ada Lovelace"]);
    expect(bareByline("Von Ada Lovelace")).toBe("Ada Lovelace");
    expect(bareByline("By Von Miller")).toBe("Von Miller");
  });
});
