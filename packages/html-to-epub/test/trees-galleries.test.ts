// Tree diagrams drawn as nested tables, set as nested lists; thumbnail galleries that lead to
// larger pictures, kept as figures with their captions; lists lettered by their own style.

import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-01-01T00:00:00Z");
const para = (n: number, from = 1) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + from} of the article tells the reader something worth knowing about the subject at some length, so that it reads as running prose.</p>`,
  ).join("");

async function convert(page: string, url = "https://wiki.example/wiki/Birds", size = 300) {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A page</title></head><body>${page}</body></html>`,
    url,
    now: NOW,
    fetchImage: async (u) => {
      asked.push(u);
      return picture(size, size);
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { r, text: article(r.epub), asked };
}

// One fork of a tree: a label cell beside a body cell (rowspan 2), then a row for the sub label.
const fork = (label: string, body: string, sub = "") =>
  `<tr><td>${label}</td><td rowspan="2">${body}</td></tr><tr><td>${sub}</td></tr>`;
const forks = (...rows: string[]) =>
  `<table cellspacing="0" cellpadding="0"><tbody>${rows.join("")}</tbody></table>`;

describe("tree diagrams in nested tables", () => {
  const tree = forks(
    fork(
      "",
      forks(
        fork(
          "",
          'Ostriches <img src="https://wiki.example/img/ostrich.png" width="60" height="50">',
        ),
        fork("", "Emus"),
      ),
      "Ratites",
    ),
    fork(
      "",
      forks(fork("", "Ducks"), fork("", forks(fork("", "Hens"), fork("", "Quails")), "Fowl")),
      "Neognaths",
    ),
  );

  it("sets the tree as nested lists, its names and pictures kept", async () => {
    const { text, asked } = await convert(
      `<main><h1>Birds</h1>${para(3)}${tree}${para(3, 4)}</main>`,
    );
    expect(text).toContain('<ul class="tree"');
    for (const name of [
      "Ostriches",
      "Emus",
      "Ducks",
      "Hens",
      "Quails",
      "Ratites",
      "Fowl",
      "Neognaths",
    ])
      expect(text).toContain(name);
    // Hens sit inside Fowl, inside Neognaths.
    const inner = text.slice(text.indexOf("Neognaths"));
    expect(inner.indexOf("Fowl")).toBeLessThan(inner.indexOf("Hens"));
    expect(asked).toContain("https://wiki.example/img/ostrich.png");
  });

  it("leaves a layout table of two columns alone", async () => {
    const { text } = await convert(
      `<main><h1>Birds</h1><table><tr><td>${para(3)}</td><td>${para(2, 4)}</td></tr></table></main>`,
    );
    expect(text).not.toContain('class="tree"');
    expect(text).toContain("Paragraph 5 ");
  });
});

describe("thumbnail galleries", () => {
  const gallery = (href: (i: number) => string) =>
    `<ul class="thumbs">${[1, 2, 3]
      .map(
        (i) =>
          `<li><a href="${href(i)}"><img src="https://site.example/thumbs/pic${i}t.jpg" alt="Part ${i}" width="120" height="90"></a><span class="cap">Part ${i} of the body</span></li>`,
      )
      .join("")}</ul>`;

  it("keeps a gallery whose thumbnails link to their pictures' pages, with captions", async () => {
    const { text, asked } = await convert(
      `<main><h1>A procedure</h1>${para(4)}<h2>Images</h2>${gallery((i) => `/images/pic${i}.htm`)}<h2>References</h2><p>A reference book, third edition, a publisher, a city, a year of printing and its pages.</p></main>`,
      "https://site.example/article/a-procedure.htm",
    );
    for (const i of [1, 2, 3]) expect(asked).toContain(`https://site.example/thumbs/pic${i}t.jpg`);
    expect(text).toContain("<figcaption>Part 2 of the body</figcaption>");
  });

  it("leaves out cards linking to other articles", async () => {
    const { text } = await convert(
      `<main><h1>A procedure</h1>${para(4)}${gallery((i) => `/news/another-story-${i}`)}</main>`,
      "https://site.example/article/a-procedure.htm",
    );
    expect(text).not.toContain("<figcaption>Part 1 of the body</figcaption>");
  });
});

describe("lettered lists", () => {
  it("keeps a list lettered by its own style or its type", async () => {
    const { r, text } = await convert(
      `<main><h1>Questions</h1>${para(3)}<ol style="list-style-type: lower-alpha;"><li>Seventy to a hundred</li><li>A hundred and more</li></ol><ol type="I"><li>The first part</li><li>The second part</li></ol>${para(3, 4)}</main>`,
    );
    expect(text).toContain('<ol class="lower-alpha">');
    expect(text).toContain('<ol class="upper-roman">');
    expect(r.epub).toBeDefined();
  });
});
