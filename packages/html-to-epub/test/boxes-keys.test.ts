// Boxes and keys kept: a heading over a group of example boxes, a sandbox's console line, a
// summary box's heading, a reading list under a heading whose id reads as furniture, a
// picture box and a title box in a side column, a notes list's own heading, and a chart's view
// switches and key.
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

describe("boxes and keys", () => {
  it("keeps a heading over a run of boxes that each open with a heading of its rank", async () => {
    const box = (i: number) =>
      `<div class="example"><div><h4>Example ${i} of 3: Tide ${i}</h4></div><p>${words(30, "tide")}.</p></div>`;
    const { x } = await convert(
      body(
        `${paras(1, 3)}<h3>Tides</h3>${para(4)}<h4>Examples of tides</h4>${box(1)}${box(2)}${box(3)}${paras(5, 2)}`,
      ),
    );
    expect(x).toMatch(/<h3[^>]*>Examples of tides<\/h3>/);
    expect(x).toMatch(/<h4[^>]*>Example 1 of 3: Tide 1<\/h4>/);
  });

  it("keeps a summary box's heading with its lede", async () => {
    const { x } = await convert(
      body(
        `<div class="summary"><h2>In short</h2><p>The harbour reopened this week after the storm, and the boats are back out at dawn.</p></div>${paras(1, 6)}`,
      ),
    );
    expect(x).toMatch(/<h2[^>]*>In short<\/h2>\s*<p>The harbour reopened/);
  });

  it("keeps a reading list under a heading whose id reads as furniture", async () => {
    const item = (i: number) =>
      `<li>The tide tables for the north quay, volume ${i}, with notes on the moorings</li>`;
    const { x } = await convert(
      body(
        `${paras(1, 5)}<h2 id="side-nav-1">Further reading</h2><ul>${item(1)}${item(2)}${item(3)}</ul>`,
      ),
    );
    expect(x).toMatch(/<h2[^>]*>Further reading<\/h2>/);
    expect(x).toContain("volume 3");
  });

  it("keeps a side column's picture with its caption, and a title box over a text box", async () => {
    const { x } = await convert(
      body(
        `${paras(1, 3)}<div class="story-sidebar"><img src="https://news.example/quay.jpg" width="800" height="500"><p>The north quay at dawn, before the boats go out.</p><p>Photo Ann Lee</p></div>${paras(4, 2)}<div class="story-sidebar"><h3>The keepers of the light</h3><p>How three families kept the lamp lit.</p></div><div class="story-sidebar"><p>${words(80, "lamp")}.</p><p>${words(80, "wick")}.</p></div>${paras(6, 2)}`,
      ),
    );
    expect(x).toContain("The north quay at dawn");
    expect(x).toContain("The keepers of the light");
    expect(x).toContain("lamp0 lamp1");
  });

  it("names a notes list by its own short heading", async () => {
    const note = (i: number) =>
      `<li id="cite-${i}"><a href="#ref-${i}">^</a> Tide records, volume ${i}, the north quay archive.</li>`;
    const ref = (i: number) => `<sup id="ref-${i}"><a href="#cite-${i}">[${i}]</a></sup>`;
    const { x } = await convert(
      body(
        `<p>Paragraph 1: ${words(40)}${ref(1)}.</p><p>Paragraph 2: ${words(40)}${ref(2)}.</p>${paras(3, 3)}<section class="notes"><h2>Quellen</h2><ol>${note(1)}${note(2)}</ol></section>`,
      ),
    );
    expect(x).toContain("Quellen");
    expect(x).toContain("volume 2");
  });

  it("sets a chart's view switches as the view shown, and its key's shown series", async () => {
    const svg = `<svg viewBox="0 0 400 200" role="img" aria-label="Boats against tide height"><line x1="0" y1="0" x2="400" y2="200" stroke="#000"/><line x1="0" y1="200" x2="400" y2="0" stroke="#000"/><circle cx="200" cy="100" r="5"/></svg>`;
    const opt = (n: string, v: string, on: boolean) =>
      `<label><input type="radio" name="${n}" value="${v}"${on ? " checked" : ""}><span>${v}</span></label>`;
    const key = (t: string, on: boolean) =>
      `<li><button type="button" aria-pressed="${on}">${t}</button></li>`;
    const { x } = await convert(
      body(
        `${paras(1, 3)}<figure><div class="chart"><fieldset><legend>Scale</legend>${opt("s", "Linear", true)}${opt("s", "Log", false)}</fieldset>${svg}<ul class="key">${key("North quay", true)}${key("South quay", false)}${key("Old pier", true)}</ul></div></figure>${paras(4, 2)}`,
      ),
    );
    expect(x).toContain("Scale: Linear");
    expect(x).not.toMatch(/Linear\W+Log/);
    expect(x).toMatch(/North quay · Old pier/);
    expect(x).not.toContain("South quay");
  });
});
