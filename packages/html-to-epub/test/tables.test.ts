import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { epubcheck, hasEpubcheck } from "./epubcheck.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const para = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + 1}: ${"the moons keep their own slow counsel and ".repeat(5)}end.</p>`,
  ).join("");

const page = (
  table: string,
) => `<html><head><title>Moons</title></head><body><article><h1>Moons</h1>${para(4)}
${table}
<p>After the table${'<sup><a href="#n1" id="r1">[1]</a></sup>'}.</p>${para(2)}
<ol class="references"><li id="n1">A note about the moons.</li></ol></article></body></html>`;

const convert = async (table: string) => {
  const r = await convertHtml({
    html: page(table),
    url: "https://x.example/moons",
    now: NOW,
    fetchImage: async () => picture(400, 300),
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { r, epub: r.epub, body: article(r.epub) };
};

const WIDE = `<table><caption>The moons</caption>
<thead><tr><th>Label<sup><a href="#n2" id="r2">[a]</a></sup></th><th colspan="2">Name</th><th>Image</th><th>Diameter<br/>(km)</th><th>Mass</th><th>Period</th><th>Eccentricity</th></tr></thead>
<tbody>
<tr><td>I</td><td><a href="/phobos">Phobos</a></td><td><i>FOH-bəs</i></td><td><img src="/p.jpg" alt="Phobos"></td><td>22.2</td><td>1.07×10<sup>16</sup></td><td rowspan="2">short</td><td>0.0151</td></tr>
<tr><td>II</td><td><a href="/deimos">Deimos</a></td><td><i>DY-məs</i></td><td></td><td>12.6</td><td>1.5×10<sup>15</sup></td><td>0.00033</td></tr>
<tr><td colspan="8">Sizes to scale.</td></tr>
</tbody></table>
<ol class="references"><li id="n2">Roman numerals by discovery.</li></ol>`;

describe("wide tables", () => {
  it("become one block per row with 'Column: value' lines", async () => {
    const { body, r } = await convert(WIDE);
    expect(body).not.toContain("<table");
    expect(body).toContain('<div class="narrow-table" data-columns="8">');
    expect(body).toContain('<p class="narrow-caption">The moons</p>');
    // The lead: the short label and the name, in bold, with the link kept.
    expect(body).toMatch(
      /<p class="narrow-lead"><b>I · <a href="https:\/\/x.example\/phobos">Phobos<\/a> · <i>FOH-bəs<\/i><\/b><\/p>/,
    );
    expect(body).toMatch(/<b class="narrow-label">Diameter \(km\):<\/b> 22.2/);
    expect(body).toMatch(/<b class="narrow-label">Mass:<\/b> 1.07×10<sup>16<\/sup>/);
    // Later rows' labels are copies, marked as such.
    expect(body).toMatch(/<b class="narrow-label narrow-repeat">Mass:<\/b> 1.5×10<sup>15<\/sup>/);
    // A cell spanning two rows is given in both.
    expect(body.match(/Period:<\/b> short/g)?.length).toBe(2);
    // Empty cells are left out; the picture is kept.
    expect(body.match(/Image:<\/b>/g)?.length).toBe(1);
    expect(body).toMatch(/Image:<\/b> <img src="images\//);
    expect(r.report.images.filter((i) => i.status === "kept").length).toBeGreaterThanOrEqual(1);
    // A row that is one cell across the table stays a plain block.
    expect(body).toMatch(/<div class="narrow-row"><div class="narrow-cell">Sizes to scale.<\/div>/);
    expect(r.report.tables).toBe(1);
  });

  it("keep each note mark once, so ids stay unique", async () => {
    const { body } = await convert(WIDE);
    const ids = [...body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(body.match(/epub:type="noteref"[^>]*>\[a\]/g)?.length).toBe(1);
  });

  it.runIf(hasEpubcheck)("pass EPUBCheck", async () => {
    const { epub } = await convert(WIDE);
    expect(await epubcheck(epub)).toEqual([]);
  });

  it("stay tables when narrow", async () => {
    const { body } = await convert(
      `<table><thead><tr><th>Moon</th><th>Diameter</th><th>Mass</th></tr></thead><tbody><tr><td>Phobos</td><td>22.2</td><td>1.07</td></tr><tr><td>Deimos</td><td>12.6</td><td>1.5</td></tr></tbody></table>`,
    );
    expect(body).toContain('<table class="fit">');
    expect(body).not.toContain("narrow-table");
  });

  it("stay tables when there is no header row to label the values", async () => {
    const row = (i: number) =>
      `<tr>${Array.from({ length: 7 }, (_, j) => `<td>r${i}c${j}</td>`).join("")}</tr>`;
    const { body } = await convert(`<table><tbody>${row(1)}${row(2)}${row(3)}</tbody></table>`);
    expect(body).toContain('<table class="fit">');
  });

  it("with only a header row stay tables", async () => {
    const head = `<tr>${Array.from({ length: 7 }, (_, j) => `<th>Column ${j}</th>`).join("")}</tr>`;
    const { body } = await convert(`<table><thead>${head}</thead></table>`);
    expect(body).not.toContain("narrow-table");
  });
});
