// Pictures shown through links: a preview card for a picture file, whose picture is a box's
// background, becomes a figure of it; a picture-only link to an offer (a campaign or discount
// code in its address) is a banner and goes, while a deals roundup's coupon link and a link to a
// picture's larger copy stay.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, gif, picture } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const URL_ = "https://blog.example/2026/launch-week";
const words = (n: number) => Array.from({ length: n }, (_, i) => `launch${i % 7}`).join(" ");
const paras = (from: number, n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Paragraph ${from + i}: ${words(45)}, as the notes show, and then.</p>`,
  ).join("");
const page = (inner: string) =>
  `<html><head><title>Launch week | The Example Blog</title></head><body><main><article><h1>Launch week</h1>${paras(1, 3)}${inner}${paras(4, 3)}</article></main></body></html>`;

const convert = async (inner: string) => {
  const r = await convertHtml({
    html: page(inner),
    url: URL_,
    now: NOW,
    fetchImage: async (u) => (/\.gif/.test(u) ? gif(320, 200) : picture(640, 400)),
  });
  return { r, text: article(r.epub as Uint8Array) };
};

describe("pictures shown through links", () => {
  it("a preview card for a picture file becomes a figure of its background picture", async () => {
    const { r, text } = await convert(
      `<div class="embed-card"><a href="https://media.example/m/abc/just-relax.gif"><div class="card-image" style="background-image: url('https://media.example/m/abc/just-relax.gif?w=1600&amp;q=60')"></div><div><p>Just Relax GIF - Discover and Share</p><p>Click to view the GIF</p><p>media.example</p></div></a></div>`,
    );
    expect(r.report.images.filter((i) => i.status === "kept")).toHaveLength(1);
    expect(text).toMatch(
      /<figure><img src="images\/[^"]+" alt="Just Relax GIF - Discover and Share"\/>/,
    );
    expect(text).not.toContain("Click to view");
  });

  it("a box's background elsewhere stays decoration", async () => {
    const { r } = await convert(
      `<a href="https://blog.example/2026/other-post"><div style="background-image: url(/img/pattern.png)"></div><p>Another post</p></a>`,
    );
    expect(r.report.images).toHaveLength(0);
  });

  it("an offer banner goes; a coupon in a deals roundup and a larger copy's link stay", async () => {
    const { r, text } = await convert(
      `<p class="incontent-banner"><a href="https://shop.example/join?discountCode=ABC&amp;utm_campaign=winter"><img src="/b/desk.png" alt="Join now"><img src="/b/mob.png" alt="Join now"></a></p>` +
        `<p><a href="https://courses.example/css/?coupon=FRIEND"><img src="/c/course.jpg" alt="The CSS course"></a></p>` +
        `<p><a href="/photos/harbour-large.jpg"><img src="/photos/harbour.jpg" alt="The harbour"></a></p>`,
    );
    expect(text).not.toContain("Join now");
    expect(text).toContain('alt="The CSS course"');
    expect(text).toContain('alt="The harbour"');
    expect(r.report.removed).toContain("offer banner");
  });
});
