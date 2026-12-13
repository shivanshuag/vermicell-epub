// Charts and maps on web pages: an SVG drawn in the page is kept as an SVG picture with the
// page's styles copied in and its own pictures put inside it; SVG picture files are kept; a
// chart drawn with positioned boxes gives its description, not its axis labels; a chart's data
// table beside its picture stays; a key of labels set apart by CSS is spaced.
import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { sniff } from "../src/images/sniff.ts";
import { convertHtml } from "../src/index.ts";
import { epubcheck, hasEpubcheck } from "./epubcheck.ts";
import { article, opf, picture, unzip } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "snowfall") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as the records show, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const page = (inner: string, head = "") =>
  `<html><head><title>Winters past | The Example Blog</title>${head}</head><body><header class="site-header"><nav><a href="/">Home</a></nav></header><main><article><h1>Winters past</h1>${inner}</article></main><footer><p>All rights reserved.</p></footer></body></html>`;

const MAP = `<svg viewBox="0 0 560 400" role="img" aria-label="Snow is common in the north and rare in the south."><image href="/maps/base.png" width="560" height="400"></image><g transform="translate(80,190)" class="city"><circle r="4" fill="white" stroke="black"></circle><text x="8" y="6">Seattle</text></g><g transform="translate(200,300)" class="city"><circle r="4" fill="white" stroke="black"></circle><text x="8" y="6">Denver</text></g></svg>`;

const svgFiles = (epub: Uint8Array) =>
  Object.entries(unzip(epub))
    .filter(([n]) => n.endsWith(".svg"))
    .map(([, b]) => strFromU8(b));

describe("charts kept", () => {
  it("keeps an SVG map from the page as an SVG picture, with its base picture inside", async () => {
    const html = page(
      `${paras(1, 3)}<figure class="chart"><figcaption><h2>Chance of snow</h2><p>Darker means more snow.</p></figcaption><div class="key"><span><i style="background:#eee"></i>Under 10%</span><span><i style="background:#333"></i>90% or more</span></div><section class="area"><strong>North America</strong>${MAP}</section><section class="area"><strong>Europe</strong>${MAP.replace("Seattle", "Oslo")}</section><div class="view"><table><thead><tr><th>City</th><th>Share</th></tr></thead><tbody><tr><th>Seattle</th><td>10%</td></tr><tr><th>Denver</th><td>43%</td></tr></tbody></table></div></figure>${paras(4, 3)}`,
      `<style>.area text { font-size: 19px; font-weight: 600; paint-order: stroke; stroke: #fff; stroke-width: 4px; } .city circle { fill: var(--dot, #fff); } .chart { --dot: #123456; }</style>`,
    );
    const fetched: string[] = [];
    const r = await convertHtml({
      html,
      url: "https://blog.example/2026/winters",
      now: NOW,
      fetchImage: async (u) => {
        fetched.push(u);
        return picture(800, 600, "png");
      },
    });
    const epub = r.epub as Uint8Array;
    const x = article(epub);
    expect(x).toMatch(/<img src="images\/img-\d+\.svg" alt="Snow is common in the north/);
    expect(opf(epub)).toContain('media-type="image/svg+xml"');
    const [svg] = svgFiles(epub);
    expect(svg).toBeDefined();
    expect(sniff(new TextEncoder().encode(svg))).toEqual({ type: "svg" });
    // Written as SVG: its own names' case, the base picture inside as a data URL.
    expect(svg).toContain('viewBox="0 0 560 400"');
    expect(svg).toContain('xlink:href="data:image/png;base64,');
    expect(fetched).toContain("https://blog.example/maps/base.png");
    // The page's styles: the font size, the variable's colour; no halo over the letters.
    expect(svg).toMatch(/<text[^>]*font-size="19px"/);
    expect(svg).toMatch(/<circle[^>]*fill="#123456"/);
    expect(svg).not.toMatch(/<text[^>]*stroke=/);
    expect(svg).not.toMatch(/role=|aria-/);
    // The panel's label over its picture, the key spaced, the data table and caption kept.
    expect(x).toContain('<span class="panel">North America</span>');
    expect(x).toContain('<span class="panel">Europe</span>');
    expect(x).not.toContain("<p><strong>Europe</strong></p>");
    expect(x).toContain("Under 10% · 90% or more");
    expect(x).toContain("<th>Denver</th>");
    expect(x).toContain("<strong>Chance of snow</strong><br/>Darker means more snow.");
    if (hasEpubcheck) expect(await epubcheck(epub)).toEqual([]);
  }, 60_000);

  it("keeps an SVG drawn in the page without fetching anything", async () => {
    const lines = Array.from(
      { length: 5 },
      (_, i) => `<line x1="0" y1="${i * 40}" x2="400" y2="${i * 40}" stroke="#ccc"></line>`,
    ).join("");
    const html = page(
      `${paras(1, 3)}<figure><svg viewBox="0 0 400 200" xmlns:xlink="http://www.w3.org/1999/xlink"><rect width="400" height="200" fill="var(--background-color-base, #fff)"></rect><text xml:space="preserve" fill="var(--color-base)" x="4" y="12">Days</text>${lines}<polyline points="0,180 100,120 200,140 300,60 400,40" fill="none" stroke="#0072b2"></polyline><script>alert(1)</script><foreignObject><div>html</div></foreignObject></svg><figcaption>Snow days per winter</figcaption></figure>${paras(4, 3)}`,
    );
    const r = await convertHtml({ html, url: "https://blog.example/2026/winters", now: NOW });
    const epub = r.epub as Uint8Array;
    expect(article(epub)).toMatch(/<figure><img src="images\/img-\d+\.svg" alt=""\/>/);
    const [svg] = svgFiles(epub);
    expect(svg).toContain("<polyline");
    expect(svg).not.toMatch(/script|foreignObject|alert/);
    // Variables in attributes: the fallback, or no attribute (an unread fill draws black).
    expect(svg).toContain('<rect width="400" height="200" fill="#fff"/>');
    expect(svg).toMatch(/<text xml:space="preserve" x="4" y="12">Days<\/text>/);
    expect(svg).not.toMatch(/var\(| xlink="| space="/);
  });

  it("leaves icons out: small, in a link or button, or marked hidden", async () => {
    const icon = (attrs: string) =>
      `<svg viewBox="0 0 24 24" ${attrs}><path d="M0 0h24v24H0z"></path><path d="M1 1h2"></path><path d="M2 2h2"></path></svg>`;
    const big = `<svg viewBox="0 0 400 300" aria-hidden="true"><rect width="400" height="300"></rect><rect width="10" height="10"></rect><rect width="20" height="20"></rect></svg>`;
    const html = page(
      `${paras(1, 3)}<p>Share ${icon("")} this. <a href="/x">${icon('role="img" aria-label="Link"')}</a></p><div>${big}</div>${paras(4, 3)}`,
    );
    const r = await convertHtml({ html, url: "https://blog.example/2026/winters", now: NOW });
    expect(svgFiles(r.epub as Uint8Array)).toEqual([]);
  });

  it("keeps an SVG picture file", async () => {
    const file = `<?xml version="1.0"?>\n<!-- drawn by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY ns "x">]>\n<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" onload="alert(1)"><rect width="300" height="200" fill="#fff"/><path d="M0 0L300 200"/><text x="10" y="20">Rainfall</text></svg>`;
    const html = page(
      `${paras(1, 3)}<figure><img src="/charts/rain.svg" alt="Rainfall by month"><figcaption>Rainfall</figcaption></figure>${paras(4, 3)}`,
    );
    const r = await convertHtml({
      html,
      url: "https://blog.example/2026/winters",
      now: NOW,
      fetchImage: async () => new TextEncoder().encode(file),
    });
    const epub = r.epub as Uint8Array;
    expect(article(epub)).toMatch(/<img src="images\/img-\d+\.svg" alt="Rainfall by month"\/>/);
    const [svg] = svgFiles(epub);
    expect(svg).toContain("Rainfall</text>");
    expect(svg).not.toContain("onload");
    // Never the book's cover.
    expect(opf(epub)).not.toMatch(/svg[^>]*cover-image|cover-image[^>]*svg/);
  });

  it("gives a chart drawn with positioned boxes its description, not its axis labels", async () => {
    const ticks = [1950, 1970, 1990, 2010]
      .map((y, i) => `<div class="tick" style="left:${i * 30}%"><span>${y}</span></div>`)
      .join("");
    const rules = [0, 50, 100]
      .map((v) => `<div class="rule" style="bottom:${v}%"><span>${v}%</span></div>`)
      .join("");
    const html = page(
      `${paras(1, 3)}<figure class="chart"><figcaption>White winters since 1950</figcaption><div class="key"><strong>North</strong><strong>South</strong></div><div class="plot" role="img" aria-label="In the last five years the averages were 16% in the north and 5% in the south.">${rules}${ticks}<svg viewBox="0 0 100 100" aria-hidden="true"><polyline points="0,10 50,20 100,40"></polyline></svg></div><table><tr><th>Year</th><th>North</th></tr><tr><td>1950</td><td>40%</td></tr></table></figure>${paras(4, 3)}`,
    );
    const r = await convertHtml({ html, url: "https://blog.example/2026/winters", now: NOW });
    const x = article(r.epub as Uint8Array);
    expect(x).toContain("In the last five years the averages were 16%");
    expect(x).not.toContain("<p>1970</p>");
    expect(x).not.toContain("<p>50%</p>");
    expect(x).toContain("North</strong> · <strong>South");
    expect(x).toContain("<td>40%</td>");
  });
});
