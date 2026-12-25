// Pictures of the text that were left out though they stand between its paragraphs.

import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const para = (n: number, from = 1) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${from + i} of the article tells the reader something worth knowing about the subject at some length, so that it reads as running prose.</p>`,
  ).join("");

async function convert(body: string, head = "") {
  return whole(`<article><h1>A story</h1>${body}</article>`, head);
}

/** Converts a page given with everything round its article. */
async function whole(body: string, head: string) {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A story</title>${head}</head><body>${body}</body></html>`,
    url: "https://news.example/a-story",
    now: new Date("2026-01-01T00:00:00Z"),
    fetchImage: async (u) => {
      asked.push(u);
      return picture(800, 500);
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { text: article(r.epub), asked };
}

describe("pictures left out of the text", () => {
  it("keeps a picture in a field whose label, not the picture, is hidden", async () => {
    for (const mark of ["field--label-visually_hidden", "field--label-visually-hidden"]) {
      const { asked } = await convert(
        `${para(2)}<article class="media media--type-image"><div class="media__content"><div class="field field--type-image ${mark}"><div class="field__label visually-hidden">Image</div><img src="https://cdn.example/screen.jpg" alt="A letter"></div></div></article>${para(2, 3)}`,
      );
      expect(asked).toContain("https://cdn.example/screen.jpg");
    }
    const { text } = await convert(
      `${para(2)}<div class="visually_hidden">Words for a screen reader</div>${para(2, 3)}`,
    );
    expect(text).not.toContain("Words for a screen reader");
  });

  it("puts back pictures alone in a box between the text's own boxes, in their place", async () => {
    const plot = (n: string) =>
      `<tr><td><a href="plot/${n}-big.svg"><img src="plot/${n}.png" width="600" height="300"></a></td></tr>`;
    const wide = `<div class="main-wide"><table><tr><td></td></tr>${plot("first")}${plot("second")}</table></div>`;
    const { text, asked } = await convert(
      `<div class="main">${para(4)}</div>${wide}<div class="main"><h3>What the plots show</h3>${para(4, 5)}</div>`,
    );
    expect(asked).toEqual([
      "https://news.example/plot/first.png",
      "https://news.example/plot/second.png",
    ]);
    expect(text).toMatch(
      /Paragraph 4 [^<]*<\/p>\s*<figure>\s*<img[^>]*img-001[^>]*>\s*<\/figure>\s*<figure>\s*<img[^>]*img-001[^>]*>\s*<\/figure>\s*<h\d[^>]*>What the plots show/,
    );
  });

  it("leaves out a picture that links to another page, and one in a card", async () => {
    const { asked } = await convert(
      `<div class="main">${para(4)}</div><div class="media"><a href="/shop"><img src="https://cdn.example/shop.jpg"></a></div><div class="main">${para(4, 5)}</div><div class="media"><div><img src="https://cdn.example/card.jpg"></div><div>Our other story</div></div><div class="main">${para(4, 9)}</div>`,
    );
    expect(asked).toEqual([]);
  });

  const aside = (cap: string) =>
    `<aside class="post-aside"><figure class="media"><div class="image"><img src="https://cdn.example/guest.jpg" alt=""></div><figcaption>${cap}</figcaption></figure></aside>`;

  it("puts back a picture whose short caption also stands in a sentence", async () => {
    const { text } = await convert(
      `${para(2)}<p>My guest today is Maria Lindqvist, who has studied how rivers move for thirty years and has a great deal to say about it.</p>${aside("Maria Lindqvist")}${para(3, 3)}`,
    );
    expect(text).toMatch(/<figure>\s*<img[^>]*>\s*<figcaption>Maria Lindqvist<\/figcaption>/);
  });

  it("puts back a figure set in the link to its own picture page, not a card", async () => {
    const fig = (href: string) =>
      `<div class="media"><figure><a href="${href}"><img src="https://cdn.example/AS20261120002014.jpg" alt="" width="640" height="426"><figcaption>The two trees that were planted in the garden fifty-six years ago</figcaption></a></figure></div>`;
    const own = await convert(
      `${para(3)}${fig("https://news.example/articles/photo/AS20261120002014.html")}${para(3, 4)}`,
    );
    expect(own.text).toContain("<figcaption>The two trees");
    const card = await convert(
      `${para(3)}${fig("https://news.example/articles/the-two-trees.html")}${para(3, 4)}`,
    );
    expect(card.text).not.toContain("The two trees");
  });

  const shown = (caption: string) =>
    `${para(3)}<figure><img src="https://cdn.example/ship.jpg" alt="The ship on the sandbank.">${caption}</figure>${para(3, 4)}`;

  it("keeps a caption that is hidden from screen readers only", async () => {
    const { text } = await convert(
      shown(
        '<figcaption aria-hidden="true">The ship on the sandbank. <span aria-hidden="true">COAST GUARD</span></figcaption>',
      ),
    );
    expect(text).toContain("The ship on the sandbank. COAST GUARD</figcaption>");
  });

  it("reads a figure's footer as its caption, or as the credit after it", async () => {
    const alone = await convert(
      shown("<footer><div><p>The ship at dawn.</p></div><div><p>Coast Guard</p></div></footer>"),
    );
    expect(alone.text).toMatch(/<figcaption>The ship at dawn\.\s+Coast Guard<\/figcaption>/);
    const credit = await convert(
      shown("<figcaption><p>The ship at dawn.</p></figcaption><footer>COAST GUARD</footer>"),
    );
    expect(credit.text).toMatch(/<figcaption>The ship at dawn\.\s+COAST GUARD<\/figcaption>/);
  });

  it("leaves a link box in a figure's footer out", async () => {
    const { text } = await convert(
      shown('<footer><a href="/gallery">See all pictures</a></footer>'),
    );
    expect(text).not.toContain("See all pictures");
  });

  it("shows the picture under the headline once when the page has it in two sizes", async () => {
    const { asked, text } = await convert(
      `<div class="menu"><img src="https://cdn.example/ship-1152x648.jpg" alt="The ship"></div><p>A line under the headline that says what the story is about.</p>${shown("<figcaption>The ship at dawn.</figcaption>").replace("ship.jpg", "ship-640x427.jpg")}`,
      '<meta property="og:image" content="https://cdn.example/ship-1152x648.jpg">',
    );
    expect(text.match(/<img/g)).toHaveLength(1);
    expect(asked).toContain("https://cdn.example/ship-640x427.jpg");
    expect(text).toContain("The ship at dawn.</figcaption>");
  });

  const og = (src: string) => `<meta property="og:image" content="${src}">`;

  it("takes the lead from the page's large copy, not from a gallery's thumbnail", async () => {
    const { asked, text } = await whole(
      `<div class="gallery"><img src="https://cdn.example/ship-150x84.jpg" alt="The ship"></div><main><h1>A story</h1><div class="block"><div class="wrap"><img src="https://cdn.example/ship-1287x836.jpg" alt="The old ship"></div><div class="block__description">The old ship | Coast Guard</div></div><div class="text">${para(5)}</div></main>`,
      og("https://cdn.example/ship-1287x836.jpg"),
    );
    expect(asked).toContain("https://cdn.example/ship-1287x836.jpg");
    expect(asked).not.toContain("https://cdn.example/ship-150x84.jpg");
    expect(text).toContain("<figcaption>The old ship | Coast Guard</figcaption>");
  });

  it("keeps the caption beside a picture above the headline", async () => {
    const { text } = await whole(
      `<img src="https://cdn.example/header-ship.jpg" alt="" width="2500" height="1201"><div class="post-thumbnail-caption">Illustration by Maria Lindqvist</div><article><header><h1>A story</h1></header>${para(5)}</article>`,
      og("https://cdn.example/facebook-card.jpg"),
    );
    expect(text).toContain("<figcaption>Illustration by Maria Lindqvist</figcaption>");
  });

  it("does not take the label of a contents list for the lead's caption", async () => {
    const { text } = await whole(
      `<div><img src="https://cdn.example/ship.jpg" alt="The ship"></div><div><p class="text-caption">On this page</p><nav><a href="#a">One</a><a href="#b">Two</a></nav></div><article><h1>A story</h1>${para(5)}</article>`,
      og("https://cdn.example/ship.jpg"),
    );
    expect(text).toContain("<img");
    expect(text).not.toContain("On this page");
  });

  it("shows the only picture of a slideshow once", async () => {
    const slide =
      '<figure><img src="https://cdn.example/house.jpg" alt="The house"><figcaption>The house by the lake in spring</figcaption></figure>';
    const once = await convert(`${para(2)}${slide}<p>View 1 Images</p>${slide}${para(3, 3)}`);
    expect(once.text.match(/<img/g)).toHaveLength(1);
    expect(once.text).not.toContain("View 1 Images");
    const told = await convert(`${para(2)}${slide}${para(1, 9)}${slide}${para(3, 3)}`);
    expect(told.text.match(/<img/g)).toHaveLength(2);
  });

  it("drops the label of a video advertisement's feedback button", async () => {
    const { text } = await convert(
      `${para(3)}<div><div>Video Ad Feedback</div></div>${para(3, 4)}`,
    );
    expect(text).not.toContain("Ad Feedback");
  });
});
