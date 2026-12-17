// Pictures that promote rather than show: a deal badge laid over the article's picture, a
// podcast's logo in its tools box, a heading drawn as a section's logo, a banner linking to the
// site's sign-up page, and related-story cards. The article's own pictures stay.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const para = (i: number) =>
  `<p>Paragraph ${i} of the article tells the reader something worth knowing about the harbour at some length, so that it reads as running prose and nothing else.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const PAGE = "https://news.example/2026/a-quiet-harbour";

async function convert(body: string) {
  const r = await convertHtml({
    html: `<html><head><title>A quiet harbour</title></head><body><header><nav><a href="/">Home</a> <a href="/news">News</a></nav></header><main><article><h1>A quiet harbour</h1>${body}</article></main><footer><p>All rights reserved.</p></footer></body></html>`,
    url: PAGE,
    now: NOW,
    fetchImage: async () => picture(800, 500),
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { xhtml: article(r.epub), removed: r.report.removed };
}
const pictures = (x: string) => (x.match(/<img /g) ?? []).length;

describe("promotion pictures", () => {
  it("drops a badge laid over the article's picture, keeping the picture", async () => {
    const { xhtml } = await convert(
      `${paras(1, 2)}<figure class="hero"><img src="https://img.example/harbour.jpg" alt="The harbour at dawn"><img src="https://img.example/deals-200-100.png" class="hero-badge endorsement-top-right"><figcaption>The harbour at dawn.</figcaption></figure>${paras(3, 4)}`,
    );
    expect(xhtml).toContain("The harbour at dawn");
    expect(pictures(xhtml)).toBe(1);
  });

  it("drops a badge's own figure when its caption repeats the picture's credit", async () => {
    const { xhtml } = await convert(
      `<figure><img src="https://img.example/harbour.jpg" alt="The harbour"><figcaption>(Image credit: Port)</figcaption></figure>${paras(1, 2)}<figure class="badge"><img src="https://img.example/deals.png" class="badge"><img src="https://img.example/deals-small.png" class="badge"><figcaption>(Image credit: Port)</figcaption></figure>${paras(3, 4)}`,
    );
    expect(xhtml.match(/Image credit: Port/g)?.length).toBe(1);
    expect(pictures(xhtml)).toBe(1);
  });

  it("drops a badge's figure left with only a credit, keeping a caption that says more", async () => {
    const badges = `<img src="https://img.example/deals.png" class="badge"><img src="https://img.example/deals-small.png" class="badge">`;
    const { xhtml } = await convert(
      `${paras(1, 2)}<figure>${badges}<figcaption>(Photo credit: Port)</figcaption></figure>${paras(3, 2)}<figure>${badges}<figcaption>The deals our editors picked this week along the quay.</figcaption></figure>${paras(5, 3)}`,
    );
    expect(xhtml).not.toContain("Photo credit: Port");
    expect(xhtml).toContain("The deals our editors picked this week along the quay.");
    expect(pictures(xhtml)).toBe(0);
  });

  it("drops a podcast's logo in its tools box, keeping the article's pictures", async () => {
    const { xhtml } = await convert(
      `${paras(1, 2)}<div class="podcast-tools"><div class="imagewrap"><img src="https://img.example/show-logo.png" alt="Morning Show"></div><a href="/podcasts/morning">Listen · 15:00</a> <a href="/transcripts/morning">Transcript</a></div>${paras(3, 1)}<figure><img src="https://img.example/boats.jpg" alt="Boats in the harbour"></figure>${paras(4, 4)}`,
    );
    expect(xhtml).not.toContain('alt="Morning Show"');
    expect(xhtml).toContain('alt="Boats in the harbour"');
  });

  it("keeps a heading drawn as a logo as its words", async () => {
    const { xhtml } = await convert(
      `${paras(1, 5)}<h2><img src="https://img.example/careers-logo.png" alt="Harbour Careers"></h2>${paras(6, 3)}`,
    );
    expect(xhtml).toMatch(/<h2[^>]*>Harbour Careers<\/h2>/);
    expect(pictures(xhtml)).toBe(0);
  });

  it("drops a picture-only link to the site's sign-up page", async () => {
    const { xhtml } = await convert(
      `${paras(1, 6)}<div class="widget"><a href="https://news.example/subscribe/"><img src="https://img.example/free-guide.png" alt="Get our free guide"></a></div>`,
    );
    expect(xhtml).not.toContain("Get our free guide");
  });

  it("drops related-story cards' pictures, keeping their headlines", async () => {
    const card = (i: number) =>
      `<li><a href="https://news.example/2026/story-${i}"><img src="https://img.example/s${i}.jpg" alt=""> Another story number ${i} about the coast</a></li>`;
    const { xhtml } = await convert(
      `${paras(1, 6)}<figure><img src="https://img.example/quay.jpg" alt="The quay"></figure>${paras(7, 2)}<h2>Subjects</h2><ul>${[1, 2, 3].map(card).join("")}</ul>`,
    );
    expect(xhtml).toContain('alt="The quay"');
    expect(pictures(xhtml)).toBe(1);
  });

  it("keeps a roundup's linked pictures that carry their own descriptions", async () => {
    const item = (i: number) =>
      `<li><a href="https://news.example/2026/walk-${i}"><img src="https://img.example/w${i}.jpg" alt="Walk ${i}"> Coastal walk number ${i}</a><p>${"This walk follows the cliffs past the old lighthouse and down to the shingle beach, where the boats are drawn up. ".repeat(4)}</p></li>`;
    const { xhtml } = await convert(`${paras(1, 3)}<ol>${[1, 2, 3].map(item).join("")}</ol>`);
    expect(pictures(xhtml)).toBe(3);
  });
});
