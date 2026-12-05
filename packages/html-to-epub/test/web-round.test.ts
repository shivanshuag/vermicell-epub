import { describe, expect, it } from "vitest";
import { linkDensity, parseHtml } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const para = (n: number, size = 60) =>
  Array.from({ length: n }, (_, i) => `<p>Paragraph ${i + 1} ${words(size)} end.</p>`).join("");
const convert = (html: string, url = "https://blog.example/post") =>
  convertHtml({ html, url, now: NOW });

describe("a page that leaves out <body>", () => {
  it("is read like the browser reads it, not a crash", async () => {
    const html = `<!DOCTYPE html><html lang=en><meta charset=utf-8><title>No body</title><style>p{}</style><header><strong>No body</strong></header><main>${para(6)}</main><footer>f</footer>`;
    const doc = await parseHtml(html);
    expect(doc.querySelector("body main")).toBeTruthy();
    expect(doc.querySelector("head title")).toBeTruthy();
    const r = await convert(html);
    expect(r.gaveUp).toBeUndefined();
    expect(article(r.epub as Uint8Array)).toContain("Paragraph 6");
  });
});

describe("a list of links the text introduces", () => {
  it("stays in the article", async () => {
    const html = `<html><head><title>Vote</title></head><body><article>${para(2)}
      <p>Here are the finalists, in order of appearance:</p>
      <p><strong>1: </strong><a href="/a">The Book of Abraham</a><br><strong>2: </strong><a href="/b">Great and Desperate Cures</a><br><strong>3: </strong><a href="/c">Breakdown in Pakistan</a><br><strong>4: </strong><a href="/d">The Epic of Gilgamesh</a></p>
      ${para(1)}</article></body></html>`;
    const r = await convert(html);
    expect(article(r.epub as Uint8Array)).toContain("The Epic of Gilgamesh");
  });
});

describe("headings", () => {
  it("keep their words when they sit in a link with a contents-like class, and lose the ¶ permalink", async () => {
    const h = (t: string, id: string) =>
      `<h2><a class="toc-backref" href="#t-${id}" role="doc-backlink">${t}</a><a class="headerlink" href="#${id}" title="Link to this heading">¶</a></h2>`;
    const html = `<html><head><title>Docs</title></head><body><main>${para(1)}${h("Coroutines", "c")}${para(2)}${h("Awaitables", "a")}${para(2)}</main></body></html>`;
    const r = await convert(html, "https://docs.example/asyncio");
    const x = article(r.epub as Uint8Array);
    expect(x).toMatch(/<h2[^>]*>Coroutines<\/h2>/);
    expect(x).toMatch(/<h2[^>]*>Awaitables<\/h2>/);
    expect(x).not.toContain("¶");
  });
});

describe("named anchors", () => {
  it("are not links: an unclosed <a id> does not make the page mostly links", async () => {
    const doc = await parseHtml(
      `<html><body><div id="x"><a id="one"><a id="two"><p>${words(80)}</p><p><a href="/y">a link</a></p></div></body></html>`,
    );
    expect(linkDensity(doc.getElementById("x") as Element)).toBeLessThan(0.1);
    const r = await convert(
      `<html><head><title>Service</title></head><body><main><p>${words(40)}</p><a id=a1><a id=a2><h2>Part</h2>${para(5)}</main></body></html>`,
      "https://docs.example/service",
    );
    expect(r.gaveUp).toBeUndefined();
  });
});

describe("links in the book", () => {
  it("encode a bare % so the address is valid", async () => {
    const r = await convert(
      `<html><head><title>Ref</title></head><body><article>${para(4)}<p>See <a href="https://archive.example/xwjtL#40%">the archive</a> ${words(20)}.</p></article></body></html>`,
    );
    expect(article(r.epub as Uint8Array)).toContain('href="https://archive.example/xwjtL#40%25"');
  });
});

describe("highlighted code", () => {
  it("keeps its spaces and words like print", async () => {
    const code = `<div class="highlight"><pre><span></span><span class="kn">import</span><span class="w"> </span><span class="nn">asyncio</span>
<span class="k">async</span> <span class="k">def</span><span class="w"> </span><span class="nf">main</span><span class="p">():</span>
    <span class="nb">print</span><span class="p">(</span><span class="s1">'hello'</span><span class="p">)</span></pre></div>`;
    const r = await convert(
      `<html><head><title>Code</title></head><body><main>${para(3)}${code}${para(2)}</main></body></html>`,
    );
    const x = article(r.epub as Uint8Array);
    expect(x).toContain("import asyncio");
    expect(x).toContain("async def main():");
    expect(x).toContain("print('hello')");
  });
});

describe("walls", () => {
  it("gives up as blocked on an ad-blocker wall", async () => {
    const r = await convert(
      `<html><head><title>Site blocked</title></head><body><main><h1>We noticed your ad blocker is on</h1><p>To keep enjoying quality journalism and support it, please turn off your ad blocker. Another option is to buy a digital subscription and browse the site freely, without any limit at all.</p><p>Click the ad blocker icon at the top of your browser and choose "Don't run on pages on this site", then come back.</p></main></body></html>`,
    );
    expect(r.gaveUp?.code).toBe("blocked");
  });
});
