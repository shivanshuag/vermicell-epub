import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const URL_ = "https://news.example.org/2026/river";
const PROSE = Array.from(
  { length: 6 },
  (_, i) =>
    `<p>Paragraph ${i + 1} of the story says how the river keeps its own slow counsel, past the mill and the weir, until the ${i + 2} bridges are behind it and the sea is near.</p>`,
).join("");
const page = (under: string, head = "", text = PROSE) => `<!doctype html><html lang="en"><head>
<title>The Quiet River</title>${head}</head><body><main><article>
<header><h1>The Quiet River</h1>${under}</header><div class="text">${text}</div></article></main></body></html>`;
const book = async (html: string) => {
  const res = await convertHtml({ html, url: URL_ });
  if (!res.epub) throw new Error(JSON.stringify(res));
  return article(res.epub).replace(/[\s\S]*<\/header>/, "");
};
const told = (t: string) => `<meta name="description" content="${t}">`;

describe("the standfirst under the headline (W-1950)", () => {
  const DECK = "A walk along a river nobody hurries";

  it("brings back a box, a small heading or a line without a full stop that the page's description repeats", async () => {
    for (const tag of ["div", "h2", "h3", "p", "span"]) {
      const out = await book(
        page(`<div class="by">By Ada</div><${tag} class="x1">${DECK}</${tag}>`, told(DECK)),
      );
      expect(out.split(DECK).length, tag).toBe(2);
      expect(out, tag).toContain(`<p>${DECK}</p>`);
      expect(out.indexOf(DECK), tag).toBeLessThan(out.indexOf("Paragraph 1"));
    }
  });

  it("brings back a line whose box is named a standfirst, but no line of facts, motto or pitch", async () => {
    const out = await book(page(`<div class="post-subtitle">${DECK}</div>`));
    expect(out).toContain(`<p>${DECK}</p>`);
    for (const [cls, line] of [
      ["post-subtitle", "Ada Lovelace | Field Notes | March 4, 2026 | 1,965 words"],
      ["subtitle", "By Ada Lovelace and others, 7 min read"],
      ["subtitle", "Subscribe to our newsletter for a story like this every week"],
      ["site-description subtitle", "Slow news from the river for thirty long years"],
      ["subtitle", "After reading this guide, you will know:"],
    ])
      expect(await book(page(`<div class="${cls}">${line}</div>`)), line).not.toContain(line);
  });

  it("does not say the text's first paragraph twice", async () => {
    const first =
      "Paragraph 1 of the story says how the river keeps its own slow counsel, past the mill";
    const out = await book(page(`<div class="summary">${first}</div>`, told(first)));
    expect(out.split("Paragraph 1 of the story").length).toBe(2);
  });

  it("brings back an abstract with its heading", async () => {
    const line =
      "We measured the speed of one river for a year and found that it does not hurry in any season";
    const out = await book(
      page(
        `<ul><li>Ada</li></ul><section><h2>Abstract</h2><div class="c1"><p>${line}.</p></div></section>`,
        told(line),
      ),
    );
    expect(out).toMatch(/Abstract<\/h\d>\s*<p>We measured/);
  });

  it("takes this story's line only, not the cards of other stories, a name or the writer", async () => {
    const card = (t: string) =>
      `<div class="card"><h4><a href="/x">${t} news</a></h4><p class="latest-stories__dek">${t}</p></div>`;
    const others = ["Two bridges close for a week of repairs", "An ode to the mill and its cat"];
    const line = `${DECK} <span class="story-author"><span>By </span><a href="/ada">Ada Lovelace</a></span>`;
    const html = page(
      `<h4 class="x1">${line}</h4><div class="contact">River Institute of Slow Science</div>`,
      told(DECK) +
        '<meta property="og:description" content="River Institute of Slow Science walkers measured a river for a year">',
    ).replace(
      "</main>",
      `</main><div class="latest">${[DECK, ...others].map(card).join("")}</div>`,
    );
    const out = await book(html);
    expect(out).toContain(`<p>${DECK}</p>`);
    expect(out.split(DECK).length).toBe(2);
    for (const t of [...others, "Ada Lovelace", "River Institute"]) expect(out).not.toContain(t);
  });

  it("leaves out the site's own description, set beside its name", async () => {
    const motto = "Mathematics and other slow things";
    const out = await book(page(`<div class="slogan">${motto}</div>`, told(motto)));
    expect(out).not.toContain(motto);
  });
});

describe("the caption beside the lead picture (W-1953)", () => {
  const lead = async (box: string) => {
    const html = page(
      "",
      '<meta property="og:image" content="https://news.example.org/i/mill.jpg">',
    ).replace("</header>", `</header>${box}`);
    const res = await convertHtml({ html, url: URL_, fetchImage: async () => picture(900, 600) });
    return article(res.epub as Uint8Array);
  };
  const IMG = '<img src="/i/mill.jpg" alt="A mill" width="900" height="600">';

  it("takes a caption set after the figure or after the picture's link", async () => {
    for (const box of [
      `<div class="image"><figure>${IMG}</figure><div class="caption">The mill at dawn</div></div>`,
      `<a href="/i/mill.jpg">${IMG}</a><figcaption class="c">The mill at dawn</figcaption>`,
    ])
      expect(await lead(box)).toContain("<figcaption>The mill at dawn</figcaption>");
  });

  it("takes no other line", async () => {
    expect(
      await lead(`<figure>${IMG}</figure><div class="kicker">More about mills</div>`),
    ).not.toContain("<figcaption>");
  });
});

describe("sections left out beside kept ones (W-1951)", () => {
  const lines = (n: number, what: string) =>
    Array.from({ length: n }, (_, i) => {
      const words = Array.from(
        { length: 14 },
        (_, k) => `${what.toLowerCase()}${(i + 3) * (k + 2)}`,
      );
      return `<p>${what} ${i + 1} ${words.join(" ")}.</p>`;
    }).join("");
  const rows = Array.from(
    { length: 60 },
    (_, i) =>
      `<tr><td>op ${i}</td><td><p>Operator number ${i} takes the left value, the right value and gives a new one.</p></td></tr>`,
  ).join("");
  const sect = (title: string, text: string) =>
    `<div class="sect2"><div class="titlepage"><h3>${title}</h3></div>${text}</div>`;

  it("puts the row in place of the one table that was taken, without a section of links", async () => {
    const out = await book(
      `<!doctype html><html lang="en"><head><title>Operators</title></head><body><div id="page"><div class="sect1">
<div class="titlepage"><h2>Operators</h2></div>
${sect("Making values", `${lines(2, "Making")}<div class="table"><table>${rows}</table></div>`)}
${sect("Paths into values", lines(9, "Path"))}
${sect("Tables from values", lines(4, "Table"))}
${sect("See also", `<p>${'<a href="/x">Another page of the manual, with its own long title</a> '.repeat(6)}</p>`)}
</div></div></body></html>`,
    );
    for (const t of ["Making 1 ", "Operator number 59", "Paths into values", "Path 9 ", "Table 4 "])
      expect(out.split(t).length, t).toBe(2);
    expect(out.indexOf("Operator number 59")).toBeLessThan(out.indexOf("Path 1 "));
    expect(out).not.toContain("Another page of the manual");
  });
});

describe("addresses a reader can open (W-1954)", () => {
  it("writes brackets, braces, bars and backslashes after the host as their codes", async () => {
    const link =
      '<p>See <a href="https://a.example/page/n16]?q={{.}}|a\\b&amp;c[1]=2%">the scan</a> for how the river ran before the mill was built beside it.</p>';
    expect(await book(page("", "", link + PROSE))).toContain(
      'href="https://a.example/page/n16%5D?q=%7B%7B.%7D%7D%7Ca%5Cb&amp;c%5B1%5D=2%25"',
    );
    const v6 =
      '<p>See <a href="http://[::1]:8080/x">the test page</a> for how the river ran before the mill.</p>';
    expect(await book(page("", "", v6 + PROSE))).toContain('href="http://[::1]:8080/x"');
  });
});
