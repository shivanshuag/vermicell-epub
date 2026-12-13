// Section headings kept as headings, in place, and in the contents only when they head a
// section: a heading inside a link target left open, a heading in a span, a group's heading
// inside a list, a fold's label of headings, headings whose id or wrapper reads as furniture,
// a heading alone in a separator box, a closing line set as a heading. Also code in a sandbox's
// box, a note in a list's step, a margin note that credits its source, and a type in brackets.
import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, unzip } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = async (html: string) => {
  const r = await convertHtml({ html, url: "https://news.example/2026/a-quiet-harbour", now: NOW });
  const epub = r.epub as Uint8Array;
  const nav = strFromU8(unzip(epub)["OEBPS/nav.xhtml"] ?? new Uint8Array());
  return { x: article(epub), nav };
};
const page = (body: string) =>
  `<html><head><title>A quiet harbour | The Example News</title></head><body><header class="site-header"><nav><a href="/">Home</a></nav></header>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const body = (inner: string) =>
  page(`<main><article><h1>A quiet harbour</h1>${inner}</article></main>`);

describe("section headings", () => {
  it("keeps the sections under a link target left open", async () => {
    const { x, nav } = await convert(
      body(
        `${paras(1, 3)}<a id="quay"><h2>The quay at dawn</h2>${paras(4, 2)}<a name="nets"><h3>Nets on the wall</h3>${paras(6, 2)}</article></main>`,
      ).replace("</article></main></article></main>", "</article></main>"),
    );
    expect(x).toMatch(/<h2[^>]*>The quay at dawn<\/h2>\s*<p>Paragraph 4/);
    expect(x).toMatch(/<h3[^>]*>Nets on the wall<\/h3>\s*<p>Paragraph 6/);
    expect(nav).toContain("Nets on the wall");
  });

  it("keeps a heading set in a span as a heading", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<div class="card"><span class="card-title"><h2>Harbour fish stew</h2></span><p>${words(30)}.</p></div>${paras(4, 2)}`,
      ),
    );
    expect(x).toMatch(/<h2[^>]*>Harbour fish stew<\/h2>/);
  });

  it("splits a list at a group's heading and keeps that heading out of the contents", async () => {
    const { x, nav } = await convert(
      body(
        `${paras(1, 3)}<h2>Ingredients</h2><ul><h5>For the crust</h5><li>1 cup flour</li><li>1 stick butter</li><h5>For the filling</h5><li>2 eggs</li><li>1 cup pecans</li></ul>${paras(4, 2)}`,
      ),
    );
    expect(x).toMatch(/<h\d[^>]*>For the crust<\/h\d>\s*<ul>\s*<li>1 cup flour/);
    expect(x).toMatch(/<\/ul>\s*<h\d[^>]*>For the filling<\/h\d>\s*<ul>\s*<li>2 eggs/);
    expect(nav).toContain("Ingredients");
    expect(nav).not.toContain("For the crust");
  });

  it("keeps a list of linked card titles as one list", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<ol><h4><a href="/tide-tables">Tide tables</a></h4><li><a href="/moorings">Moorings</a></li><h4><a href="/ferries">Ferries</a></h4></ol>${paras(4, 2)}`,
      ),
    );
    expect(x).not.toMatch(/<h\d[^>]*><a[^>]*>Tide tables/);
  });

  it("keeps bold text broken by blank lines as one run of text", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<p>Before you begin, check the tide.<strong><br><br>On </strong><a href="/docks"><strong>the north side</strong></a><strong>:</strong></p><ul><li>Walk to the end of the pier.</li><li>Wait for the bell.</li></ul>${paras(4, 2)}`,
      ),
    );
    expect(x).not.toMatch(/<p>On<\/p>/);
  });

  it("sets a fold's heading as a heading out of the contents, its kicker as a line", async () => {
    const { x, nav } = await convert(
      body(
        `${paras(1, 3)}<details><summary><h5>Deep dive</h5><div><h4>How fast does the tide turn?</h4></div></summary><p>${words(40)}.</p></details>${paras(4, 2)}`,
      ),
    );
    expect(x).toMatch(/<p[^>]*><strong>Deep dive<\/strong><\/p>/);
    expect(x).toMatch(/<h\d[^>]*>How fast does the tide turn\?<\/h\d>/);
    expect(nav).not.toContain("How fast does the tide turn");
  });

  it("keeps a short kicker over a heading as a bold line", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<h5>Deep dive</h5><div><h4>Props and state</h4><p>${words(40)}.</p></div>${paras(4, 2)}`,
      ),
    );
    expect(x).toMatch(/<strong>Deep dive<\/strong>/);
    expect(x).toMatch(/<h\d[^>]*>Props and state<\/h\d>/);
  });

  it("keeps headings whose ids hold a furniture word", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<h3 id="Relations_with_the_social_club">Relations with the social club</h3>${paras(4, 2)}<h3 id="sharing">Share by talking</h3><p>Talking is a large topic and there is room only for some of the highlights here, for now.</p>${paras(6, 2)}`,
      ),
    );
    expect(x).toMatch(/<h\d[^>]*>Relations with the social club<\/h\d>/);
    expect(x).toMatch(/<h\d[^>]*>Share by talking<\/h\d>/);
  });

  it("keeps a heading alone in a box classed as a header", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<div class="fold-root"><div class="fold-header"><h3>Career of the harbour master</h3></div><div class="fold-body"><p>1969: first boat</p><p>1971: second boat</p></div></div>${paras(4, 2)}`,
      ),
    );
    expect(x).toMatch(/<h\d[^>]*>Career of the harbour master<\/h\d>/);
  });

  it("keeps a heading alone in a separator box between the text's boxes", async () => {
    const { x, nav } = await convert(
      page(
        `<main><h1>A quiet harbour</h1><div class="text">${paras(1, 3)}</div><section class="sep"><div><hr/><h3>Is it winter yet?</h3></div></section><div class="ad"><div class="slot"></div></div><div class="text">${paras(4, 3)}</div></main>`,
      ),
    );
    expect(x).toMatch(/<h\d[^>]*>Is it winter yet\?<\/h\d>\s*<p>Paragraph 4/);
    expect(nav).toContain("Is it winter yet?");
  });

  it("keeps a closing line set as a heading, as a line", async () => {
    const { x, nav } = await convert(
      body(`${paras(1, 4)}<h4>The new season opens on December 18.</h4>`),
    );
    expect(x).toMatch(/<strong>The new season opens on December 18\.<\/strong>/);
    expect(nav).not.toContain("The new season opens");
  });

  it("drops a last line set above the last section's rank (the site's own line)", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<h2>Sources</h2>${paras(4, 2)}<h3>About the authors</h3>${paras(6, 1)}<h2>A guide to harbours written by harbour masters.</h2>`,
      ),
    );
    expect(x).not.toContain("A guide to harbours written");
  });

  it("drops an empty heading at the end that is no sentence", async () => {
    const { x } = await convert(body(`${paras(1, 4)}<h4>More stories</h4>`));
    expect(x).not.toContain("More stories");
  });
});

describe("code and notes", () => {
  it("keeps a sandbox's code whose box reads as furniture", async () => {
    const code = "export default function App() {\n  return <h1>Hello, harbour</h1>;\n}";
    const { x } = await convert(
      body(
        `${paras(1, 3)}<div class="sandbox"><div class="tabs"><button>App.js</button></div><div class="layout overflow-hidden"><div class="editor"><pre><code>${code.replace(/</g, "&lt;")}</code></pre></div><div class="preview">Hello</div></div></div>${paras(4, 2)}`,
      ),
    );
    expect(x).toContain("export default function App()");
  });

  it("keeps a note inside a list's step", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<ol><li><p>Make a folder for the pictures.</p><aside aria-label="Note" class="page-aside"><p><code>assets</code> is a common name for the folder, but any name will do.</p></aside></li><li><p>Add the card.</p></li></ol>${paras(4, 2)}`,
      ),
    );
    expect(x).toContain("is a common name for the folder");
  });

  it("keeps a margin note that credits its source by a link", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<aside class="sidebar">This printer of pages into readable and plain text is what <a href="https://other.example/a">a colleague recommended for tests</a></aside>${paras(4, 2)}`,
      ),
    );
    expect(x).toContain("This printer of pages into readable and plain text");
  });

  it("keeps empty brackets set before a word", async () => {
    const { x } = await convert(
      body(`${paras(1, 3)}<h3>Can I convert a []T to an []any?</h3>${paras(4, 2)}`),
    );
    expect(x).toContain("Can I convert a []T to an []any?");
  });
});
