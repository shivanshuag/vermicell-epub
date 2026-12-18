// A caption or credit line said twice in a row, the headline repeated as the body's first line,
// and promotions known by what is around them: a sponsor's message, an appeal drawn as a
// picture, a site's logo, a section's badge, an advertisement named by its alt text, a "follow
// us" banner. The article's own pictures and words stay.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const para = (i: number) =>
  `<p>Paragraph ${i} of the article tells the reader something worth knowing about the harbour at some length, so that it reads as running prose and nothing else.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const PAGE = "https://news.example/2026/a-quiet-harbour";
const TITLE = "A quiet harbour";

async function convert(body: string, title = TITLE) {
  const r = await convertHtml({
    html: `<html><head><title>${title}</title></head><body><header><nav><a href="/">Home</a> <a href="/news">News</a></nav></header><main><article>${body}</article></main><footer><p>All rights reserved.</p></footer></body></html>`,
    url: PAGE,
    now: NOW,
    fetchImage: async () => picture(800, 500),
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  const xhtml = article(r.epub);
  return { xhtml, body: xhtml.slice(xhtml.indexOf("</header>")), removed: r.report.removed };
}
const pictures = (x: string) => (x.match(/<img /g) ?? []).length;
const count = (x: string, s: string) => x.split(s).length - 1;

describe("repeated caption lines (W-1320)", () => {
  it("says a figure's caption once when the page repeats it as the next line", async () => {
    const { body } = await convert(
      `${paras(1, 2)}<figure><img src="https://img.example/quay.jpg" alt="The quay"><figcaption>Boats tied up along the old quay at low tide.</figcaption></figure><p class="caption">Boats tied up along the old quay at low tide.</p>${paras(3, 4)}`,
    );
    expect(count(body, "Boats tied up along the old quay at low tide.")).toBe(1);
    expect(pictures(body)).toBe(1);
  });

  it("says a picture credit once when it comes twice in a row", async () => {
    const { body } = await convert(
      `${paras(1, 2)}<figure><img src="https://img.example/quay.jpg" alt="The quay"><figcaption>(Image credit: Port Authority)</figcaption></figure><p>(Image credit: Port Authority)</p>${paras(3, 4)}`,
    );
    expect(count(body, "(Image credit: Port Authority)")).toBe(1);
  });

  it("keeps two equal sentences of prose, and captions apart from each other", async () => {
    const { body } = await convert(
      `${paras(1, 2)}<p>The tide came in.</p><p>The tide came in.</p>${paras(3, 2)}<figure><img src="https://img.example/a.jpg" alt="A"><figcaption>Low tide.</figcaption></figure>${para(5)}<figure><img src="https://img.example/b.jpg" alt="B"><figcaption>Low tide.</figcaption></figure>${paras(6, 2)}`,
    );
    expect(count(body, "The tide came in.")).toBe(2);
    expect(count(body, "Low tide.")).toBe(2);
  });
});

describe("headline repeated as the first line (W-1321)", () => {
  it("drops a first heading or whole-bold line that repeats the title", async () => {
    for (const first of [
      `<h2>A Quiet Harbour.</h2>`,
      `<p><strong>A quiet harbour</strong></p>`,
      `<div class="post-title">A quiet harbour</div>`,
    ]) {
      const { body } = await convert(`${first}${paras(1, 5)}`);
      expect(body.toLowerCase()).not.toMatch(/a quiet harbour\.?</);
    }
  });

  it("keeps a first paragraph that only starts with the title's words", async () => {
    const { body } = await convert(
      `<p><strong>A quiet harbour</strong> is what the town wanted, and what it got after the ferry moved.</p>${paras(1, 5)}`,
    );
    expect(body).toContain("is what the town wanted");
    expect(body).toContain("A quiet harbour");
  });

  it("keeps a plain first paragraph or table cell equal to the title", async () => {
    const { body } = await convert(
      `<table><tr><th>A quiet harbour</th></tr><tr><td>Opened 1890</td></tr></table>${paras(1, 5)}`,
    );
    expect(body).toContain("A quiet harbour");
  });
});

describe("promotions known by what is around them", () => {
  it("drops a sponsor's pictures and its banner elsewhere, keeping its words (W-1322)", async () => {
    const ad = "https://sponsor.example/product?utm_source=news&utm_medium=newsletter";
    const { body } = await convert(
      `<figure><a href="${ad}"><img src="https://img.example/top-banner.png" alt=""></a></figure>${paras(1, 4)}<p><strong>A message from our sponsor</strong></p><h3>Ship it safely</h3><figure><a href="${ad}"><img src="https://img.example/sponsor-art.png" alt=""></a></figure><p>The product checks each change before it goes out, and logs it.</p><p><a href="${ad}">Learn more</a></p><figure><img src="https://img.example/boats.jpg" alt="Boats in the harbour"></figure>${paras(5, 3)}`,
    );
    expect(body).toContain("The product checks each change");
    expect(body).toContain('alt="Boats in the harbour"');
    expect(pictures(body)).toBe(1);
  });

  it("drops the logos after a 'Brought to you by' heading", async () => {
    const { body } = await convert(
      `<h2>Brought to you by</h2><figure><img src="https://img.example/row.jpg" alt=""></figure><p>• <a href="https://one.example/">One</a> – a fast database.</p>${paras(1, 5)}<figure><img src="https://img.example/chart.png" alt="Ships per year"></figure>${para(6)}`,
    );
    expect(pictures(body)).toBe(1);
    expect(body).toContain("Ships per year");
    expect(body).toContain("a fast database");
  });

  it("keeps a captioned figure after a sponsor's label", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<p><strong>Sponsored</strong></p><figure><img src="https://img.example/pier.jpg" alt=""><figcaption>The pier the sponsor rebuilt in 2024, seen from the beach.</figcaption></figure>${paras(4, 3)}`,
    );
    expect(pictures(body)).toBe(1);
  });

  it("keeps the picture after an empty advertisement slot", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<div class="slot"><div>Advertisement</div><div id="ad-1"></div></div><figure><img src="https://img.example/summit.jpg" alt=""></figure>${paras(4, 3)}`,
    );
    expect(pictures(body)).toBe(1);
  });

  it("keeps a picture linked to a video or a post on a social network", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<figure><a href="https://www.youtube.com/watch?v=Amz"><img src="https://img.example/talk.jpg" alt=""></a></figure>${paras(4, 3)}`,
    );
    expect(pictures(body)).toBe(1);
  });

  it("drops an appeal drawn as a picture, with its copies (W-1323)", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<div><img src="https://img.example/support.png" alt=""></div>${paras(4, 3)}<p><img src="https://img.example/support.png" alt="Support us"><br>We are funded by readers like you, and every gift keeps the paper free for everyone who reads it.</p>`,
    );
    expect(pictures(body)).toBe(0);
    expect(body).toContain("funded by readers like you");
  });

  it("drops a newsletter's art beside its sign-up line", async () => {
    const { body } = await convert(
      `${paras(1, 5)}<figure><img src="https://img.example/nl-art.png" alt=""></figure><p><em>A weekly e-mail from our editors. <a href="https://news.example/newsletters?from=article">Get the newsletter!</a></em></p>${paras(6, 2)}`,
    );
    expect(pictures(body)).toBe(0);
    expect(body).toContain("Get the newsletter!");
  });

  it("keeps a chart beside a sign-up box of its own", async () => {
    const { body } = await convert(
      `${paras(1, 5)}<div><figure><img src="https://img.example/chart.png" alt=""></figure></div><div class="banner"><h5>Get our latest work by email</h5><p>Hear when we publish new work.</p><a href="https://news.example/subscribe">Subscribe</a></div>${paras(6, 2)}`,
    );
    expect(pictures(body)).toBe(1);
  });

  it("drops a picture named a logo, keeping one linked to another site's front page (W-1324)", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<p><a href="https://magazine.example/"><img src="https://img.example/mark.png" alt=""></a></p>${paras(4, 2)}<p><img src="https://img.example/site-logo-sm.png" alt=""></p>${paras(6, 2)}<figure><img src="https://img.example/harbour-map.png" alt="Map of the harbour"></figure>${para(8)}`,
    );
    expect(pictures(body)).toBe(2);
    expect(body).not.toContain("site-logo");
    expect(body).toContain("Map of the harbour");
  });

  it("puts a section's badge as its name, and drops a section banner (W-1325)", async () => {
    const { body } = await convert(
      `${para(1)}<p><a href="https://news.example/shows/sport/">From the show <img src="https://img.example/sport.svg" alt="Sport"></a></p>${paras(2, 4)}<figure><a href="https://news.example/explore/?ref=news"><img src="https://img.example/explore.jpg" alt=""></a></figure>`,
    );
    expect(body).toMatch(/From the show\s*Sport/);
    expect(pictures(body)).toBe(0);
  });

  it("keeps a picture linked to another article of the site", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<figure><a href="https://news.example/2026/the-ferry-moves-out-of-town"><img src="https://img.example/ferry.jpg" alt=""></a></figure>${paras(4, 3)}`,
    );
    expect(pictures(body)).toBe(1);
  });

  it("keeps an illustration linked to its entry, with alt text or a caption link", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<div><a href="https://news.example/harbour-reel/"><img src="https://img.example/reel.jpg" alt="The Harbour Reel"></a><div class="cap"><a href="https://news.example/harbour-reel/">The Harbour Reel</a></div></div>${paras(4, 2)}<div><a href="https://news.example/old-mill/"><img src="https://img.example/mill.jpg" alt=""></a><div><a href="https://news.example/old-mill/">The old mill</a></div></div>${paras(6, 2)}`,
    );
    expect(pictures(body)).toBe(2);
  });

  it("drops an advertisement named by its alt text and a 'follow us' banner (W-1326, W-1327)", async () => {
    const { body } = await convert(
      `${paras(1, 3)}<div><a href="https://refinery.example/offer.pdf"><img src="https://img.example/ipo.svg" alt="Refinery AD"></a></div>${paras(4, 2)}<div><a href="https://whatsapp.com/channel/0029Va8"><img src="https://img.example/channel.webp" alt="Our channel"></a></div>${paras(6, 2)}<figure><a href="https://www.instagram.com/p/Df6azR/"><img src="https://img.example/post.jpg" alt="A boat"></a></figure>${para(8)}`,
    );
    expect(pictures(body)).toBe(1);
    expect(body).toContain('alt="A boat"');
  });
});
