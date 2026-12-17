// Text kept that was lost: a labelled picture's list of parts (each a linked name and its
// description), a helpline box (a heading over linked names and their numbers), a credit line
// whose partners are links, a frame of figures under a title line, and a page's two notes lists
// under their own titles.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const para = (i: number) =>
  `<p>Paragraph ${i} of the article tells the reader something worth knowing about the harbour at some length, so that it reads as running prose and nothing else.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");

async function convert(body: string, url = "https://news.example/2026/a-quiet-harbour") {
  const r = await convertHtml({
    html: `<html><head><title>A quiet harbour</title></head><body><header><nav><a href="/">Home</a> <a href="/news">News</a></nav></header><main><article><h1>A quiet harbour</h1>${body}</article></main><footer><p>All rights reserved.</p></footer></body></html>`,
    url,
    now: NOW,
    fetchImage: async () => picture(800, 500),
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return article(r.epub);
}

describe("a labelled picture's parts", () => {
  it("keeps each part's description, linked or not", async () => {
    const part = (i: number, name: string, text: string) =>
      `<div class="part part-${i}"><span class="num">${i}</span><span class="name"><a href="/wiki/${name}">${name} part</a></span><div class="part-text">${text}</div></div>`;
    const parts = [
      part(
        1,
        "Dish",
        'A wide dish used to reach the ground through the <a href="/wiki/Net">Deep Ground Station Network</a>.',
      ),
      part(2, "Body", "The ten-sided main body. It houses the computers and the tape recorder."),
      part(
        3,
        "Camera",
        "The narrow camera, used for close pictures of the moons. Switched off later.",
      ),
      part(
        4,
        "Boom",
        "A long boom that holds the field sensors away from the body. Still working.",
      ),
    ].join("");
    const x = await convert(
      `${paras(1, 4)}<div class="picture-parts"><div class="parts-picture"><img src="https://cdn.example/craft.png" width="600" height="700" alt=""></div><div class="parts-list">${parts}</div></div>${paras(5, 3)}`,
      "https://wiki.example/wiki/Craft",
    );
    expect(x).toContain("A wide dish used to reach the ground");
    expect(x).toContain("The ten-sided main body");
    expect(x).toContain("A long boom that holds");
  });
});

describe("a helpline box", () => {
  it("keeps its heading and its linked names with their numbers", async () => {
    const item = (name: string, num: string) =>
      `<li><a href="https://help.example/${name.toLowerCase()}">${name}</a> on ${num}</li>`;
    const x = await convert(
      `${paras(1, 3)}<aside><h2>If you or someone you know needs help:</h2><ul>${item("Harbour Line national helpline", "13 11 14")}${item("Kids Line for young people", "1800 55 1800")}${item("Beyond Blue (24 hour crisis line)", "1300 22 4636")}</ul></aside>${paras(4, 4)}`,
    );
    expect(x).toContain("If you or someone you know needs help:");
    expect(x).toContain("1800 55 1800");
    expect(x).toContain("Beyond Blue");
  });
});

describe("a credit line", () => {
  it("keeps a line that names the story's partners as links", async () => {
    const x = await convert(
      `${paras(1, 6)}<div class="article-partner-content"><p><em>This story is produced by </em><a href="https://one.example/"><em>The Northern Mountain Free Press</em></a><em>/</em><a href="https://two.example/"><em>Coast and Mountain Journal</em></a><em> in collaboration with us as part of the </em><a href="https://three.example/"><em>Report for the Coast and Country</em></a><em>.</em></p></div>`,
    );
    expect(x).toContain("This story is produced by");
    expect(x).toContain("Coast and Mountain Journal");
  });
});

describe("a frame of figures under a title", () => {
  it("keeps the title as the figures' caption, where the frame stood", async () => {
    const fig = (n: number) =>
      `<div class="tsingle"><div class="thumbimage"><img src="https://cdn.example/car-${n}.jpg" width="220" height="140" alt=""></div><div class="thumbcaption">Car number ${n} at the start</div></div>`;
    const x = await convert(
      `${paras(1, 3)}<h2>The race</h2><div class="thumb tmulti"><div class="thumbinner"><div class="theader">Cars of <a href="/wiki/Red">Red</a> and <a href="/wiki/Blue">Blue</a> in <a href="/wiki/2021">2021</a></div><div class="trow">${fig(1)}${fig(2)}</div></div></div>${paras(4, 3)}<h2>After the race</h2>${paras(7, 2)}`,
      "https://wiki.example/wiki/Race",
    );
    expect(x).toMatch(/Cars of <a[^>]*>Red<\/a> and/);
    // Before the next section's heading, not under it.
    expect(x.indexOf("Cars of")).toBeLessThan(x.indexOf("After the race"));
    expect(x.indexOf("car-2") === -1 || x.indexOf("Car number 2") < x.indexOf("Cars of")).toBe(
      true,
    );
  });
});

describe("two notes lists", () => {
  it("keeps each list's title over its notes", async () => {
    const ref = (id: string, n: string) =>
      `<sup id="cite_ref-${id}" class="reference"><a href="#cite_note-${id}">[${n}]</a></sup>`;
    const note = (id: string, text: string) =>
      `<li id="cite_note-${id}"><span class="mw-cite-backlink"><a href="#cite_ref-${id}">^</a></span> <span class="reference-text">${text}</span></li>`;
    const x = await convert(
      `${paras(1, 3)}<p>A claim.${ref("a", "注 1")} Another.${ref("b", "1")}</p>${paras(4, 2)}<div class="mw-heading mw-heading2"><h2 id="notes">Notes</h2></div><div class="mw-heading mw-heading3"><h3 id="remarks">Remarks</h3></div><div class="reflist"><ol class="references">${note("a", "A remark on the claim, in full.")}</ol></div><div class="mw-heading mw-heading3"><h3 id="sources">Sources</h3></div><div class="reflist"><ol class="references">${note("b", "Smith, Rivers, 1999.")}</ol></div>`,
      "https://wiki.example/wiki/Harbour",
    );
    expect(x).toMatch(/<h[23][^>]*>Remarks<\/h[23]>\s*<ol class="notes">\s*<li[^>]*>.*A remark/);
    expect(x).toMatch(
      /<h[23][^>]*>Sources<\/h[23]>\s*<ol class="notes">\s*<li[^>]*>.*Smith, Rivers/,
    );
  });
});
