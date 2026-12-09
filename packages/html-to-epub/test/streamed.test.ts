// Pages rendered by a streaming server send a fallback first and the real content later, in a
// hidden container that an inline script moves into place. The converter runs no scripts, so it
// reads those instructions and moves the content itself, before any clean-up.
import { describe, expect, it } from "vitest";
import { parseHtml } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const para = (i: number) => `<p>Paragraph ${i} ${words(50)}, with commas, and more.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const page = (body: string) =>
  `<html><head><title>A streamed post</title></head><body><header><nav><a href="/">Home</a></nav></header>${body}</body></html>`;
// The runtime's definition comes with the first call, as the renderer sends it.
const RC = `$RC=function(b,c,e){c=document.getElementById(c);c.parentNode.removeChild(c)};`;

describe("streamed server rendering", () => {
  it("puts the post where the fallback was, nested segment included", async () => {
    // Boundary B:0 holds a spinner; segment S:0 is the post, with a placeholder P:1 that the
    // later segment S:1 fills (the post's second half).
    const html = page(
      `<main><article><h1>A streamed post</h1>` +
        `<!--$?--><template id="B:0"></template><div class="spinner">Loading the post</div><!--/$-->` +
        `</article></main>` +
        `<div hidden id="S:1">${paras(4, 3)}</div><script>$RS=function(a,b){};$RS("S:1","P:1")</script>` +
        `<div hidden id="S:0"><div class="post-body">${paras(1, 3)}<template id="P:1"></template><p>The last line after the nested part.</p></div></div>` +
        `<script>${RC}$RC("B:0","S:0")</script>`,
    );
    const r = await convertHtml({ html, url: "https://forum.example/posts/1/a-post", now: NOW });
    expect(r.gaveUp).toBeUndefined();
    const x = article(r.epub as Uint8Array);
    for (const i of [1, 2, 3, 4, 5, 6]) expect(x).toContain(`Paragraph ${i} `);
    expect(x).not.toContain("Loading the post");
    // In order: the nested segment sits where its placeholder was.
    expect(x.indexOf("Paragraph 3 ")).toBeLessThan(x.indexOf("Paragraph 4 "));
    expect(x.indexOf("Paragraph 6 ")).toBeLessThan(x.indexOf("The last line"));
  });

  it("applies the instructions in document order on the parsed page", async () => {
    const doc = await parseHtml(
      `<div id="root"><!--$?--><template id="B:2"></template><p>Fallback</p><!--$--><p>Inner done</p><!--/$--><!--/$--><p>After</p></div>` +
        `<div hidden id="S:2"><p>Real</p><template id="P:3"></template></div>` +
        `<script>$RC("B:2","S:2")</script>` +
        `<div hidden id="S:3"><p>Late</p></div><script>$RS("S:3","P:3")</script>`,
    );
    const root = doc.getElementById("root") as Element;
    expect(root.textContent).toBe("RealLateAfter");
    expect(doc.getElementById("S:2")).toBeNull();
    expect(doc.getElementById("S:3")).toBeNull();
    expect(doc.getElementById("B:2")).toBeNull();
    // The boundary is marked complete, as the runtime marks it.
    const marks = Array.from(root.childNodes)
      .filter((n) => n.nodeType === 8)
      .map((n) => (n as Comment).data);
    expect(marks).toEqual(["$", "/$"]);
  });

  it("reads the template form and the style-sheet form", async () => {
    const doc = await parseHtml(
      `<div id="a"><!--$?--><template id="B:0"></template>Wait<!--/$--></div>` +
        `<div id="b"><!--$?--><template id="B:1"></template>Wait<!--/$--></div>` +
        `<div hidden id="S:0"><p>One</p></div><template data-rci="" data-bid="B:0" data-sid="S:0"></template>` +
        `<div hidden id="S:1"><p>Two</p></div><script>$RR("B:1","S:1",[["/a.css","high"]])</script>`,
    );
    expect(doc.getElementById("a")?.textContent).toBe("One");
    expect(doc.getElementById("b")?.textContent).toBe("Two");
  });

  it("leaves hidden boxes no instruction names, and a missing piece is a no-op", async () => {
    const doc = await parseHtml(
      `<div id="a"><!--$?--><template id="B:0"></template>Wait<!--/$--></div>` +
        `<div hidden id="S:9"><p>Not named</p></div><div hidden id="menu"><p>Menu</p></div>` +
        `<script>$RC("B:0","S:0");$RS("S:9","P:9");$RX("B:5","","")</script>`,
    );
    expect(doc.getElementById("a")?.textContent).toBe("Wait");
    expect(doc.getElementById("S:9")?.hasAttribute("hidden")).toBe(true);
    expect(doc.getElementById("menu")?.hasAttribute("hidden")).toBe(true);
  });
});
