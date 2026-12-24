import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const URL_ = "https://news.example.org/2026/river";
const prose = (who: string, n = 4) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + 1} of the ${who} story says how it keeps its own slow counsel, past the mill and the weir, until the ${i + 2} bridges are behind it and the sea is near.</p>`,
  ).join("");
const book = async (body: string, title = "The Quiet River", head = "") => {
  const res = await convertHtml({
    html: `<!doctype html><html lang="en"><head><title>${title}</title>${head}</head><body>${body}</body></html>`,
    url: URL_,
    fetchImage: async (u) => picture(480 + (u.length % 50), 320),
  });
  if (!res.epub) throw new Error(JSON.stringify(res));
  return article(res.epub).replace(/[\s\S]*<\/header>/, "");
};
const story = (h: string, who: string, n: number, by = `<div class="byline">By Ada ${who}</div>`) =>
  `<section class="story part"><h1>${h}</h1>${by}<div class="text">${prose(who, n)}</div></section>`;

describe("other stories on a page that scrolls on into them (W-1960)", () => {
  const wrap = (...s: string[]) =>
    `<main>${s.map((x, i) => `<div class="step${i}"><div class="col">${x}</div></div>`).join("")}</main>`;

  it("keeps the story whose headline is the page's title, not the longest one", async () => {
    for (const title of ["The Quiet River", "The Quiet River | Field Notes"]) {
      const out = await book(
        wrap(
          story("The Quiet River", "river", 4),
          story("A Loud Mountain", "mountain", 14),
          story("Some Other Lake", "lake", 6),
        ),
        title,
      );
      expect(out).toContain("Paragraph 4 of the river story");
      expect(out).not.toMatch(/of the (mountain|lake) story/);
    }
  });

  it("knows the story on a page saved after scrolling", async () => {
    // The window's title follows the story in view, later boxes sit deeper, a dialog has a
    // main heading of its own, and the stories say their hour in a plain line.
    const day = "<div>24.12.2026 16:19</div>";
    const out = await book(
      `<main>${story("The Quiet River", "river", 3, day)}<div id="more">${story("A Loud Mountain", "mountain", 14, day)}${story("Some Other Lake", "lake", 6, day)}</div></main>
<div class="dialog"><div class="head"><h1>Your choices about cookies</h1></div><p>We and our partners keep your choices about cookies and the data they hold in this browser for a year.</p></div>`,
      "A Loud Mountain | Field Notes",
      `<meta property="og:title" content="The Quiet River | Field Notes">`,
    );
    expect(out).toContain("Paragraph 3 of the river story");
    expect(out).not.toMatch(/of the (mountain|lake) story/);
  });

  it("changes nothing when no headline, or more than one, is the page's title", async () => {
    const two = wrap(
      story("The Quiet River", "river", 4),
      story("A Loud Mountain", "mountain", 14),
    );
    expect(await book(two, "Field Notes, today's stories")).toContain("of the mountain story");
    const same = wrap(story("The Quiet River", "river", 4), story("The Quiet River", "second", 14));
    expect(await book(same)).toContain("of the second story");
  });

  it("keeps the entries of a live blog and of a digest", async () => {
    const entries = [1, 2, 3, 4]
      .map((n) => story(`Entry ${n} from the bank`, `entry${n}`, 3, `<time>1${n}:05</time>`))
      .join("");
    const out = await book(`<main><article><h1>The Quiet River</h1>${entries}</article></main>`);
    for (const n of [1, 2, 3, 4]) expect(out).toContain(`of the entry${n} story`);
    const live = await book(
      `<main><article>${entries}</article></main>`,
      "Entry 1 from the bank",
      `<script type="application/ld+json">{"@type":"LiveBlogPosting"}</script>`,
    );
    expect(live).toContain("of the entry3 story");
  });

  it("keeps an article cut into boxes under main headings", async () => {
    const out = await book(
      `<main><article>${story("The Quiet River", "river", 4)}${story("The Mill", "mill", 4, "")}${story("The Weir", "weir", 4, "")}</article></main>`,
    );
    for (const who of ["river", "mill", "weir"]) expect(out).toContain(`of the ${who} story`);
  });

  it("keeps the boxes when the page's title stands outside them", async () => {
    const out = await book(
      `<main><header><h1>The Quiet River</h1></header><article>${story("The Mill", "mill", 5)}${story("The Weir", "weir", 5)}</article></main>`,
    );
    for (const who of ["mill", "weir"]) expect(out).toContain(`of the ${who} story`);
  });
});

describe("a picture that is the button that enlarges it (W-1961)", () => {
  const around = (x: string, after = "") =>
    `<main><article><h1>The Quiet River</h1>${prose("river", 3)}${x}${prose("second", 3)}${after}</article></main>`;
  const pics = (s: string) => s.split("<img").length - 1;

  it("keeps the picture of a figure, and one whose button says that it enlarges", async () => {
    for (const x of [
      `<figure><button type="button"><img src="/a.jpg" alt="A mill"></button></figure>`,
      `<div><button type="button" aria-label="Open viewer"><img src="/a.jpg" alt="A mill"></button></div>`,
    ])
      expect(pics(await book(around(x)))).toBe(1);
  });

  it("leaves out icons, menus, labelled buttons and second copies", async () => {
    for (const x of [
      `<div><button aria-label="Share"><img src="/share.png" alt="Share"></button></div>`,
      `<div><button aria-label="Zoom"><img src="/zoom.svg" alt=""></button></div>`,
      `<div><button class="gallery"><img src="/zoom.png" width="24" alt=""></button></div>`,
      `<div><button class="gallery-open"><img src="/next.jpg" alt="">Read the next story</button></div>`,
    ])
      expect(pics(await book(around(x))), x).toBe(0);
    const twice = `<figure><img src="/a.jpg" alt="A mill"><figcaption>The mill</figcaption></figure>
<div><button aria-label="Enlarge"><img src="/a.jpg" alt="A mill"></button></div>`;
    expect(pics(await book(around(twice)))).toBe(1);
  });

  it("puts a gallery of such buttons after the text, each with its caption", async () => {
    const cell = (n: number) =>
      `<div class="cell"><button class="gallery-image"><img src="/p${n}.jpg" alt=""><span>Scroll to load all.</span></button><div class="cell-caption"><p>Leaf ${n}.</p></div></div>`;
    const out = await book(
      `<main><article><h1>The Quiet River</h1><div class="text">${prose("river", 5)}</div></article>
<div class="facts"><p>Held by the town library</p></div><div class="gal">${[1, 2, 3].map(cell).join("")}</div></main>`,
    );
    expect(pics(out)).toBe(3);
    expect(out).not.toContain("Scroll to load");
    expect(out.indexOf("Leaf 1.")).toBeGreaterThan(out.indexOf("Paragraph 5"));
    expect(out).toMatch(/<figcaption>(<p>)?Leaf 3\./);
  });
});

describe("a plain box of a picture and its caption (W-1962)", () => {
  const page = (box: string) =>
    `<main><article><h1>The Quiet River</h1>${prose("river", 3)}${box}${prose("second", 3)}</article></main>`;
  const box = (line: string, alt = "") =>
    `<div class="pic"><div class="content"><img src="/a.jpg" alt="${alt}"></div><div class="title">${line}</div></div>`;

  it("makes a figure of it: a labelled line, or one that says what the picture's text says", async () => {
    expect(await book(page(box("Figure 4. The mill in spring")))).toMatch(
      /<figure><img [^>]*><figcaption>Figure 4\. The mill in spring<\/figcaption>/,
    );
    expect(await book(page(box("The old mill in spring", "The old mill in spring")))).toContain(
      "<figcaption>The old mill in spring</figcaption>",
    );
  });

  it("leaves a box with any other line as it is", async () => {
    const out = await book(page(box("We walked on to the weir after lunch")));
    expect(out).not.toContain("<figcaption>We walked");
  });
});

describe("a picture that names a blurred preview beside its address (W-1963)", () => {
  it("takes the picture, not the preview", async () => {
    const asked: string[] = [];
    const res = await convertHtml({
      html: `<!doctype html><html lang="en"><head><title>The Quiet River</title></head><body><main><article><h1>The Quiet River</h1>${prose("river", 3)}<figure><img class="lazy wide" src="/a.jpg?w=1200" data-blursrc="/a.jpg?w=1200&amp;blur=70" data-src="/a.jpg?w=1200" alt="A mill"></figure>${prose("second", 3)}</article></main></body></html>`,
      url: URL_,
      fetchImage: async (u) => {
        asked.push(u);
        return picture(480, 320);
      },
    });
    expect(res.epub).toBeDefined();
    expect(asked).toEqual(["https://news.example.org/a.jpg?w=1200"]);
  });
});
