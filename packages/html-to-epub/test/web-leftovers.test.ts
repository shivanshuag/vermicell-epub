import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { hasText, parseHtml, textBeside } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { withoutEmoji } from "../src/sanitize.ts";
import { article, opf, unzip } from "./helpers.ts";

const NOW = new Date("2026-12-15T12:00:00Z");
const words = (n: number, w = "meadow") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const para = (n: number, size = 50, w = "meadow") =>
  Array.from({ length: n }, (_, i) => `<p>Paragraph ${w} ${i + 1} ${words(size, w)} end.</p>`).join(
    "",
  );
const convert = (html: string, url = "https://howto.example/guide") =>
  convertHtml({ html, url, now: NOW });
const nav = (epub: Uint8Array) => strFromU8(unzip(epub)["OEBPS/nav.xhtml"] ?? new Uint8Array());

describe("a section heading in a box with its label and a download button", () => {
  const section = (n: number, label: string, title: string, w: string) => `
    <div class="section steps">
      <div class="headline_container block_header">
        <div class="altblock">${label.startsWith("#") ? `<div><span>${label.slice(1)}</span></div>` : ""}</div>
        <div class="headline_info">${label.startsWith("#") ? "" : `<div class="method_label">${label}</div>`}<h3><span class="mw-headline" id="s${n}">${title}</span></h3></div>
        <a class="pdf_link" href="#"><img src="/icon-pdf.svg" alt="PDF download" width="150" height="150"><span class="pdfText">Download PDF</span></a>
      </div>
      <div id="steps_${n}" class="section_text"><ol><li>${para(2, 40, w)}</li><li>${para(1, 40, w)}</li></ol></div>
    </div>`;

  it("keeps the heading, with its label ('Section 1 of 3:') as part of it", async () => {
    const html = `<html><head><title>How to Plant Bulbs</title></head><body><main><h1>How to Plant Bulbs</h1>${para(1)}
      ${section(1, "Section 1 of 3:", "Choosing Bulbs", "tulip")}
      ${section(2, "Section 2 of 3:", "Digging the Bed", "spade")}
      ${section(3, "Section 3 of 3:", "Aftercare Through Winter", "frost")}</main></body></html>`;
    const r = await convert(html);
    const x = article(r.epub as Uint8Array);
    expect(x).toMatch(/<h\d[^>]*>Section 1 of 3: Choosing Bulbs<\/h\d>/);
    expect(x).toMatch(/<h\d[^>]*>Section 2 of 3: Digging the Bed<\/h\d>/);
    expect(x).toMatch(/<h\d[^>]*>Section 3 of 3: Aftercare Through Winter<\/h\d>/);
    expect(x).not.toContain("Download PDF");
    expect(nav(r.epub as Uint8Array)).toContain("Section 2 of 3: Digging the Bed");
  });

  it("keeps the heading with the number set before it in a box of its own", async () => {
    const html = `<html><head><title>Ways to Dry Herbs</title></head><body><main><h1>Ways to Dry Herbs</h1>${para(1)}
      ${section(1, "#1", "Air Drying", "basil")}
      ${section(2, "#2", "Oven Drying", "thyme")}</main></body></html>`;
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toMatch(/<h\d[^>]*>1 Air Drying<\/h\d>/);
    expect(x).toMatch(/<h\d[^>]*>2 Oven Drying<\/h\d>/);
  });

  it("does not take a label that is a sentence, or has no number, into the heading", async () => {
    const html = `<html><head><title>Notes</title></head><body><main><h1>Notes</h1>${para(1)}
      <div><div class="kicker">Read this first:</div><h2>Getting Started</h2></div>${para(2, 40, "start")}</main></body></html>`;
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).not.toContain("Read this first: Getting Started");
  });
});

describe("a numbered heading whose id spells its number", () => {
  it("is kept although its id holds a furniture word ('scroll')", async () => {
    const html = `<html><head><title>New in CSS</title></head><body><article><h1>New in CSS</h1>${para(2)}
      <h2 id="five-anchor-positioning">5. Anchor positioning</h2>${para(2, 50, "anchor")}
      <h2 id="six-scroll-driven-animations">6. Scroll-driven animations</h2>${para(2, 50, "timeline")}
      <h2 id="seven-view-transitions">7. View transitions</h2>${para(2, 50, "view")}</article></body></html>`;
    const x = article((await convert(html, "https://blog.example/css")).epub as Uint8Array);
    expect(x).toMatch(/<h2[^>]*>6\. Scroll-driven animations<\/h2>/);
  });
});

describe("a note box with a live code sample", () => {
  it("is kept: its editor's textarea over the code and its empty preview frame are no form", async () => {
    const html = `<html><head><title>Corners</title></head><body><article><h1>Corners</h1>${para(3)}
      <aside class="callout note"><strong>Why it works</strong><p>${words(40, "corner")} so the shape follows.</p>
        <div class="playground"><div class="editor"><textarea spellcheck="false">.box { corner-shape: bevel; }</textarea><pre><code>.box { corner-shape: bevel; }</code></pre></div><iframe title="preview"></iframe></div>
        <p>${words(30, "bevel")} as the sample shows.</p></aside>
      ${para(3, 50, "after")}</article></body></html>`;
    const x = article((await convert(html, "https://blog.example/corners")).epub as Uint8Array);
    expect(x).toContain("as the sample shows.");
    expect(x).toContain("so the shape follows.");
  });

  it("still leaves out a box with a form", async () => {
    const html = `<html><head><title>Corners</title></head><body><article><h1>Corners</h1>${para(3)}
      <aside class="callout"><p>${words(40, "signup")} for more.</p><form action="/s"><input name="e"><textarea name="m"></textarea></form></aside>
      ${para(3, 50, "after")}</article></body></html>`;
    const x = article((await convert(html, "https://blog.example/corners")).epub as Uint8Array);
    expect(x).not.toContain("for more.");
  });
});

describe("a link's screen-reader label", () => {
  it("('(opens in new tab)', 'external link') does not run into the link's words", async () => {
    const html = `<html><head><title>Links</title></head><body><article><h1>Links</h1>${para(2)}
      <p>I built a site of <a href="https://sounds.example/">button sound effects<span class="visually-hidden">(opens in new tab)</span></a> and read <a href="https://docs.example/">the spec <span>external link</span></a> twice. ${words(20)}</p>
      ${para(2, 50, "end")}</article></body></html>`;
    const x = article((await convert(html, "https://blog.example/links")).epub as Uint8Array);
    expect(x).toContain("button sound effects</a>");
    expect(x).not.toMatch(/opens in new tab|external link/);
  });

  it("stays when it is the link's only text", async () => {
    const html = `<html><head><title>Links</title></head><body><article><h1>Links</h1>${para(2)}
      <p>The article is <a href="https://x.example/"><span>external link</span></a> here. ${words(20)}</p>${para(2)}</article></body></html>`;
    const x = article((await convert(html, "https://blog.example/links")).epub as Uint8Array);
    expect(x).toContain(">external link</a> here");
  });
});

describe("emoji in headings and the title", () => {
  it("go; the words stay, and symbols drawn as text (©, ★) stay", () => {
    expect(withoutEmoji("Launch day 🚀")).toBe("Launch day");
    expect(withoutEmoji("✨ What's new ✨")).toBe("What's new");
    expect(withoutEmoji("❌ Generated, ✅ assisted")).toBe("Generated, assisted");
    expect(withoutEmoji("Hello 👋🏽 world")).toBe("Hello world");
    expect(withoutEmoji("Team 👨‍👩‍👧 trip")).toBe("Team trip");
    expect(withoutEmoji("⚠️ Warning")).toBe("Warning");
    expect(withoutEmoji("Step 1️⃣ first")).toBe("Step 1 first");
    expect(withoutEmoji("Made in 🇫🇷 Paris")).toBe("Made in Paris");
    expect(withoutEmoji("© 2026 ★ rated → next")).toBe("© 2026 ★ rated → next");
    expect(withoutEmoji("🎉🎉")).toBe("🎉🎉");
  });

  it("are left out of the book's headings, title and contents, not out of its text", async () => {
    const html = `<html><head><title>Blog while you nap 😴 ✨</title></head><body><article><h1>Blog while you nap 😴 ✨</h1>${para(2)}
      <h2>🚀 Getting started</h2>${para(2, 50, "start")}<p>We shipped it 🎉 today. ${words(20)}</p>
      <h2>Why it matters 💡</h2>${para(2, 50, "matter")}</article></body></html>`;
    const r = await convert(html, "https://blog.example/nap");
    const x = article(r.epub as Uint8Array);
    expect(x).toMatch(/<h2[^>]*>Getting started<\/h2>/);
    expect(x).toMatch(/<h2[^>]*>Why it matters<\/h2>/);
    expect(x).toMatch(/<h1[^>]*>Blog while you nap<\/h1>/);
    expect(x).toContain("shipped it [party popper] today");
    expect(nav(r.epub as Uint8Array)).not.toMatch(/🚀|💡|😴/);
    expect(opf(r.epub as Uint8Array)).toContain("<dc:title>Blog while you nap</dc:title>");
  });
});

describe("a link with nothing in it but a space", () => {
  it("keeps the space between the words beside it", async () => {
    const html = `<html><head><title>Talk</title></head><body><article><h1>Talk</h1>${para(2)}
      <p>Our guest is<a href="https://a.example/"> </a><strong><a href="https://b.example/">Jane Doe</a></strong>, who wrote the report. ${words(20)}</p>${para(2)}</article></body></html>`;
    const x = article((await convert(html, "https://blog.example/talk")).epub as Uint8Array);
    expect(x).toMatch(/guest is <strong>/);
  });
});

describe("a summary of the story in points under the headline", () => {
  it("goes back at the top, as a list, when Readability leaves it out", async () => {
    const point = (t: string) =>
      `<li class="summary__item"><div><div class="content-text"><p class="content-text__container">${t}</p></div></div></li>`;
    const html = `<html><head><title>Bride marries in hospital chapel</title></head><body>
      <header><h1>Bride marries in hospital chapel</h1><h2>So that her grandfather could be there</h2></header>
      <div class="summary"><details class="summary-card"><summary><div class="summary-card__title"></div></summary>
        <div class="summary-card__content"><ul class="summary-card__list">
        ${point("The bride married in the chapel of the cancer hospital so that her grandfather could attend.")}
        ${point("He is seventy-two, has throat cancer and is in palliative care at the hospital.")}
        ${point("Escorted by a medical team, he entered the chapel in a wheelchair beside the bride.")}
        </ul></div></details></div>
      <div class="article-body"><article>${para(6, 50, "wedding")}</article></div></body></html>`;
    const x = article((await convert(html, "https://news.example/bride")).epub as Uint8Array);
    expect(x).toMatch(/<ul>\s*<li>[\s\S]*so that her grandfather could attend/);
    expect(x).toContain("in a wheelchair beside the bride");
    expect(x.indexOf("in palliative care")).toBeLessThan(x.indexOf("Paragraph wedding 1"));
  });

  it("is not a list of links (a 'most read' box) under the headline", async () => {
    const html = `<html><head><title>Story</title></head><body><header><h1>Story</h1></header>
      <div class="mostread"><ul>${[1, 2, 3].map((i) => `<li><p><a href="/s${i}">Another story headline number ${i} that is long enough</a></p></li>`).join("")}</ul></div>
      <article>${para(6, 50, "story")}</article></body></html>`;
    const x = article((await convert(html, "https://news.example/story")).epub as Uint8Array);
    expect(x).not.toContain("Another story headline");
  });
});

describe("pictures between the text's boxes", () => {
  it("come back when a sidebar's line stands between them and the text", async () => {
    const box = (w: string) =>
      `<div class="boxed"><div class="page-body"><div class="page-main prose">${para(3, 50, w)}</div><aside class="sidebar"><div class="nl-card"><h2>subscribe</h2><p class="nl-claim">keep up with our daily and weekly stories</p></div></aside></div></div>`;
    const fig = (n: number) =>
      `<figure class="page-fig page-fig--bleed"><img src="https://img.example/wide-${n}.jpg" width="1800" height="900" alt="wide ${n}"><figcaption>The kinetic room number ${n} in motion | image courtesy the archive</figcaption></figure>`;
    const html = `<html><head><title>States of motion</title></head><body><main class="page-flow"><h1>States of motion</h1>
      ${box("first")}${fig(1)}${box("second")}${fig(2)}${box("third")}</main></body></html>`;
    const x = article((await convert(html, "https://mag.example/motion")).epub as Uint8Array);
    expect(x).toContain("The kinetic room number 1 in motion");
    expect(x).toContain("The kinetic room number 2 in motion");
    expect(x).not.toContain("keep up with our daily");
  });

  it("a closing picture in the text's own box comes back after the last paragraph", async () => {
    const html = `<html><head><title>Sculpture</title></head><body><main><h1>Sculpture</h1>
      <div class="page-body"><div class="page-main prose">${para(4, 50, "kinetic")}</div></div>
      <div class="page-body"><div class="page-main prose"><figure class="opener"><img src="https://img.example/last.jpg" width="818" height="1022" alt="sculpture 4"><figcaption>The spatiodynamic sculpture of 1956 | image courtesy of the archive</figcaption></figure></div></div>
      <div class="teaser-flow"><figure class="bleed"><img src="https://img.example/next.jpg" width="1800" height="900" alt="next"><figcaption>Another story about a library | image by the library</figcaption></figure></div>
      </main></body></html>`;
    const x = article((await convert(html, "https://mag.example/sculpture")).epub as Uint8Array);
    expect(x).toContain("The spatiodynamic sculpture of 1956");
    expect(x.indexOf("spatiodynamic")).toBeGreaterThan(x.indexOf("Paragraph kinetic 4"));
    expect(x).not.toContain("Another story about a library");
  });

  it("a figure styled to sit beside the text ('is-style-sidebar') keeps its caption", async () => {
    const html = `<html><head><title>Lamps</title></head><body><article><h1>Lamps</h1>${para(2, 50, "lamp")}
      <figure class="wp-block-image is-style-sidebar"><img src="https://img.example/lamp.jpg" width="812" height="1024" alt="lamp"><figcaption>The pieces feature abstract forms. Photo by a photographer</figcaption></figure>
      ${para(2, 50, "teak")}</article></body></html>`;
    const x = article((await convert(html, "https://design.example/lamps")).epub as Uint8Array);
    expect(x).toContain("The pieces feature abstract forms.");
  });
});

describe("text tests that stop at the first word", () => {
  it("agree with the text read in full", async () => {
    const doc = await parseHtml(
      `<html><body><div id="up"> <div id="inner"><p>Caption here</p></div> <span> </span><!-- c --></div><div id="two"><div id="i2">x</div><b>more</b></div></body></html>`,
    );
    const up = doc.getElementById("up") as Element;
    const two = doc.getElementById("two") as Element;
    expect(textBeside(up, doc.getElementById("inner") as Element)).toBe(false);
    expect(textBeside(two, doc.getElementById("i2") as Element)).toBe(true);
    expect(hasText(doc.querySelector("span") as Element)).toBe(false);
    expect(hasText(two)).toBe(true);
  });
});
