// Parts of an article that the clean-up dropped with the furniture they look like: a transcript
// behind a button, a wiki article's fact box, a recipe's units, a roundup's numbered headings.
// And the reverse: other articles that the page loads below its own.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const URL_ = "https://news.example/2026/a-quiet-harbour";
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const page = (body: string, head = "") =>
  `<html><head><title>A quiet harbour | The Example News</title>${head}</head><body>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const convert = async (html: string, url = URL_) => {
  const r = await convertHtml({ html, url, now: NOW });
  return { x: r.epub ? article(r.epub) : "", report: r.report };
};
const plain = (x: string) =>
  x
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("closed panels", () => {
  const spoken = (i: number) =>
    `<p>00:0${i} Host: line ${i} of the talk, in which ${words(30, "tide")} and so on until the end.</p>`;
  const panel = (label: string, inner: string, hide = 'aria-hidden="true"') =>
    `<div class="fold"><div role="button" id="b1" aria-controls="p1" aria-expanded="false"><h5>${label}</h5></div><div role="region" id="p1" aria-labelledby="b1" ${hide}>${inner}</div></div>`;
  const talk = Array.from({ length: 9 }, (_, i) => spoken(i)).join("");
  const wrap = (inner: string) =>
    page(`<main><article><h1>A quiet harbour</h1>${paras(1, 3)}${inner}</article></main>`);

  // Fails with a compareDocumentPosition that compares nesting depth (W-1924).
  it("sets the panel's heading one level under the last one before it, however deep that is", async () => {
    const deep = `<h2>The boats</h2>${paras(4, 2)}<div><div><div><div><h3>The small boats</h3>${paras(6, 2)}</div></div></div></div>`;
    const { x } = await convert(
      wrap(`${deep}${panel("Show the full transcript", talk).replace(/<\/?h5>/g, "")}`),
    );
    expect(x).toMatch(/<h4[^>]*>Show the full transcript<\/h4>/);
  });

  it("keeps a transcript that a button opens, under the button's words", async () => {
    for (const hide of ['aria-hidden="true"', "hidden", 'style="display: none"']) {
      const { x } = await convert(wrap(panel("Show the full transcript", talk, hide)));
      expect(x).toMatch(/<h\d[^>]*>Show the full transcript<\/h\d>/);
      expect(plain(x).match(/Show the full transcript/g)).toHaveLength(1);
      expect(x).toContain("line 0 of the talk");
      expect(x).toContain("line 8 of the talk");
      expect(x).toContain("Paragraph 3");
      expect(x.indexOf("Paragraph 3")).toBeLessThan(x.indexOf("line 0 of the talk"));
    }
  });

  it("does not take a long transcript for the whole article", async () => {
    const long = Array.from({ length: 200 }, (_, i) => spoken(i)).join("");
    const box = (inner: string) => `<div><div><div>${inner}</div></div></div>`;
    const { x } = await convert(
      wrap(`${box(paras(4, 2))}${box(panel("Show the full transcript", long))}`),
    );
    for (const i of [1, 3, 4, 5]) expect(x).toContain(`Paragraph ${i}:`);
    expect(x).toContain("line 199 of the talk");
  });

  it("leaves out panels that repeat the page, pitch, ask or list links", async () => {
    const links = Array.from(
      { length: 8 },
      (_, i) => `<p><a href="https://news.example/s/${i}">Another story ${i} ${words(12)}</a></p>`,
    ).join("");
    for (const [label, inner, gone] of [
      ["Read the text again", paras(1, 3), "Read the text again"],
      ["Share this article", talk, "line 0 of the talk"],
      ["Comments", talk, "line 0 of the talk"],
      ["Your say", `${talk}<form><input name="mail"></form>`, "line 0 of the talk"],
      ["Stay in touch", `<p>Subscribe to our newsletter: ${words(30)}</p>`, "Subscribe to our"],
      ["From the archive", links, "Another story 1"],
    ] as const) {
      const { x } = await convert(wrap(panel(label, inner)));
      expect(x, label).toContain("Paragraph 3");
      expect(x, label).not.toContain(gone);
      expect(plain(x).match(/Paragraph 2:/g), label).toHaveLength(1);
    }
  });

  it("leaves out a panel that nothing opens", async () => {
    const { x } = await convert(wrap(`<div aria-hidden="true">${talk}</div>`));
    expect(x).not.toContain("line 0 of the talk");
  });
});

describe("a wiki article's fact box", () => {
  const img = (name: string, w = 250) =>
    `<img src="https://wiki.example/${name}" width="${w}" height="200" alt="">`;
  const row = (k: string, v: string) =>
    `<tr><th class="infobox-label">${k}</th><td class="infobox-data">${v}</td></tr>`;
  const box = `<table class="infobox vcard"><tbody>
    <tr><th colspan="2" class="infobox-above">Quiet Harbour Town</th></tr>
    <tr><td colspan="2" class="infobox-image">${img("quay.jpg")}<div class="infobox-caption">The quay at dawn<span style="display:none">zoom:4;</span></div></td></tr>
    <tr><td colspan="2" class="infobox-image">${img("Coast_location_map.png")}<div>Where it lies</div></td></tr>
    <tr><th colspan="2" class="infobox-header">Harbour</th></tr>
    ${row("Built", "1874")}${row("Depth", "9 m")}
    ${row("People", "")}${row("in the town", "4,310")}
    ${row("Coordinates", '<span class="geo-default">50°N 4°W</span>')}
    ${row("Boats", "<ul><li>Trawlers</li><li>Ferries</li></ul>")}
    <tr><td colspan="2" class="infobox-below"><a href="https://files.example/">Media files</a></td></tr></tbody></table>`;
  const wiki = (b: string) =>
    page(`<main><h1>A quiet harbour</h1><div class="content">${b}${paras(1, 5)}
      <table class="navbox"><tr><th>Harbours</th><td>Navbox harbour</td></tr><tr><th>Towns</th><td>Navbox town</td></tr></table></div></main>`);

  it("stays as a table before the text, its pictures as figures", async () => {
    const { x } = await convert(wiki(box));
    expect(x).toContain("<caption>Quiet Harbour Town</caption>");
    expect(x).toMatch(/<th>Built<\/th><td>1874<\/td>/);
    expect(x).toMatch(/<th colspan="2">People<\/th>/);
    expect(x).toMatch(/<td><ul>\s*<li>Trawlers<\/li>/);
    expect(x).toMatch(/quay\.jpg[\s\S]*<figcaption>The quay at dawn<\/figcaption>/);
    expect(x.indexOf("Built")).toBeLessThan(x.indexOf("Paragraph 1"));
    for (const gone of [
      "Coordinates",
      "50°N",
      "location",
      "Where it lies",
      "Media files",
      "Navbox",
    ])
      expect(x, gone).not.toContain(gone);
  });

  it("moves pictures that stand side by side together, a narrow one too, but no icon", async () => {
    const pair = (w: number) => `<tr><td colspan="2"><table><tbody><tr>
      <td>${img("flag.png", 100)}<div>Flag</div></td>
      <td><img src="https://wiki.example/arms.png" width="${w}" height="${w}" alt=""><div>Arms</div></td>
      </tr></tbody></table></td></tr><tr><td colspan="2">${img("quay.jpg")}</td></tr>`;
    const order = async (w: number) => {
      const { x } = await convert(
        wiki(box.replace(/<tr><td colspan="2" class="infobox-image">/, `${pair(w)}$&`)),
      );
      return ["flag.png", "arms.png", "<table"].map((s) => x.indexOf(s));
    };
    const [flag, arms, table] = (await order(62)) as [number, number, number];
    expect(flag).toBeGreaterThan(-1);
    expect(arms).toBeGreaterThan(flag);
    expect(arms).toBeLessThan(table);
    const [, icon, under] = (await order(49)) as [number, number, number];
    expect(icon).toBeGreaterThan(under);
  });

  it("stays when it is built of boxes around its tables", async () => {
    const parts = `<div class="infobox_v3 infobox"><div class="title">Quiet Harbour Town</div><div class="images">${img("quay.jpg")}</div><table><caption>Harbour</caption><tr><th>Built</th><td>1874</td></tr><tr><th>Depth</th><td>9 m</td></tr></table></div>`;
    const { x } = await convert(wiki(parts));
    expect(x).toContain("<caption>Quiet Harbour Town</caption>");
    expect(x).toMatch(/<th colspan="2">Harbour<\/th>/);
    expect(x).toMatch(/<th>Depth<\/th><td>9 m<\/td>/);
  });

  it("loses no map or place when the notes are cited in it, and keeps captions by pictures", async () => {
    const cited = `<table class="infobox">
      <tr><td colspan="2"><table><tr><td>${img("quay.jpg")}</td><td>${img("pier.jpg")}</td></tr></table>The quay and the pier</td></tr>
      <tr><td colspan="2">${img("Town_location_map.png")}<table><tr><td>Red: the town</td></tr></table></td></tr>
      ${row("Built", '1874<sup class="reference"><a href="#cite_note-1" id="cite_ref-1">[1]</a></sup>')}
      ${row("Place", '<span class="geo-default">50°N 4°W</span>')}
      <tr><td>10</td><td>20</td><td>30</td></tr>
      <tr><td>3</td><td>–</td><td>1</td></tr></table>`;
    const notes =
      '<ol class="references"><li id="cite_note-1"><a href="#cite_ref-1">^</a> <span>The harbour book, page 12.</span></li></ol>';
    const { x } = await convert(wiki(cited).replace("</main>", `${notes}</main>`));
    expect(x).toMatch(/pier\.jpg[^\n]*<figcaption>The quay and the pier<\/figcaption>/);
    expect(x).toMatch(/location_map\.png[^\n]*<figcaption>Red: the town<\/figcaption>/);
    expect(x).toContain("50°N 4°W");
    expect(x).toMatch(/<td colspan="2">10 · 20 · 30\s*<\/td>/);
    expect(x).toMatch(/<td colspan="2">3 – 1\s*<\/td>/);
  });

  it("leaves a gallery in a plain box of its own in the text", async () => {
    const shots = ["a", "b", "c", "d"]
      .map(
        (n) =>
          `<li class="gallerybox"><div class="thumb"><a href="/wiki/File:${n}.jpg">${img(`${n}.jpg`)}</a></div><div class="gallerytext">View ${n}</div></li>`,
      )
      .join("");
    const gallery = `<h2>Gallery</h2><div style="text-align:center"><ul class="gallery">${shots}</ul></div>`;
    const { x } = await convert(
      wiki(box).replace('<table class="navbox">', `${gallery}<table class="navbox">`),
    );
    expect(x).toContain("Gallery</h2>");
    for (const n of ["a", "b", "c", "d"]) expect(x).toContain(`View ${n}`);
  });

  it("goes when it only links to the years around the page's", async () => {
    const near = (n: number) =>
      [0, 1, 2].map((i) => `<a href="https://wiki.example/${n + i}">${n + i}</a>`).join(" ");
    const years = `<table class="infobox">${row("Years", near(1980))}${row("Decades", near(1950))}</table>`;
    expect((await convert(wiki(years))).x).not.toContain("Decades");
  });
});

describe("headings and units", () => {
  it("keeps the number and link of an item whose card repeats its heading", async () => {
    const item = (i: number, name: string, card: string) =>
      `<h3>${i}. <a href="https://news.example/r/${i}">${name}</a></h3><div class="card"><h3><span>${card}</span></h3><p>Item ${i}: ${words(30)}, and it is good.</p></div>`;
    const { x } = await convert(
      page(
        `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}<h2>The list</h2>${item(1, "Fish Soup", "Fish Soup")}${item(2, "Crab Toast", "Crab Toast Recipe")}${item(3, "Baked Cod", "How to Bake Fish")}${item(4, "Easy Mussels", "Mussels")}</article></main>`,
      ),
    );
    const heads = [...x.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => plain(m[1] as string));
    expect(heads).toEqual([
      "1. Fish Soup",
      "2. Crab Toast Recipe",
      "3. Baked Cod",
      "How to Bake Fish",
      "4. Easy Mussels",
    ]);
    expect(x).toContain('href="https://news.example/r/2"');
  });

  it("keeps a unit written once for the eye and once for screen readers", async () => {
    const time = (n: number, ear: string, eye: string) =>
      `<span class="time"><span class="n">${n}<span class="sr-only"> ${ear}</span></span> <span class="unit" aria-hidden="true">${eye}</span></span>`;
    const { x } = await convert(
      page(
        `<main><article><h1>A quiet harbour</h1>${paras(1, 3)}<p>Prep Time ${time(10, "minutes", "minutes")}, then ${time(2, "hours", "hr")}.</p><p>Read on <span class="sr-only">Opens a page</span> <span aria-hidden="true">Open</span></p>${paras(4, 2)}</article></main>`,
      ),
    );
    expect(plain(x)).toMatch(/Prep Time 10 minutes ?, then 2 hr ?\./);
    expect(x).not.toContain("Open");
  });
});

describe("other articles loaded below the page's own", () => {
  const box = (path: string, title: string, from: number, tag = "h1") =>
    `<section class="post" data-url="https://news.example${path}" data-title="${title}"><div><${tag}>${title}</${tag}>${paras(from, 4)}</div></section>`;

  it("go, and the report says so", async () => {
    const { x, report } = await convert(
      page(
        `<div>${box("/2026/a-quiet-harbour", "A quiet harbour", 1)}<hr>${box("/2026/a-loud-town", "A loud town", 11)}${box("/2026/the-road", "The road", 21)}</div>`,
      ),
    );
    expect(x).toContain("Paragraph 4:");
    expect(x).not.toContain("Paragraph 11:");
    expect(x).not.toContain("Paragraph 21:");
    expect(report.removed).toContain('another article "A loud town"');
  });

  it("stay when they are the page's own parts, or the page is a collection", async () => {
    for (const second of [
      box("/2026/a-quiet-harbour#noon", "At noon", 11, "h2"),
      box("/2026/a-quiet-harbour/2", "Part two", 11, "h2"),
      box("/2026/a-quiet-harbour-2", "A quiet harbour", 11, "h2"),
    ]) {
      const { x } = await convert(
        page(`<div>${box("/2026/a-quiet-harbour", "A quiet harbour", 1)}${second}</div>`),
      );
      expect(x).toContain("Paragraph 11:");
    }
    const digest = await convert(
      page(
        `<main><h1>A quiet harbour</h1>${box("/p/1", "One", 1, "h2")}${box("/p/2", "Two", 11, "h2")}</main>`,
      ),
    );
    expect(digest.x).toContain("Paragraph 1:");
    expect(digest.x).toContain("Paragraph 11:");
  });
});
