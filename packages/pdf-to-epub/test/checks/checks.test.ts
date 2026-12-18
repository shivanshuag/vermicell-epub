// Each no-key check fires on a broken case and stays quiet on a good one.

import { describe, expect, it } from "vitest";
import {
  type BleedPage,
  checkBleed,
  checkCentred,
  checkDisplayText,
  checkLinkTargets,
  checkLinkText,
  checkOrder,
  checkPageList,
  checkReplacedGlyphs,
  checkScript,
  checkStructure,
  checkStyleMidWord,
  checkText,
  checkWordOrder,
  namesPage,
  runInHead,
  tokens,
} from "./checks.ts";
import { bodyLines, fakeBook, fakePdf } from "./fake.ts";
import { markArtifacts, rotatedText } from "./pdf.ts";

const para = (html: string) => fakeBook({ chapters: [`<p id="a">${html}</p><p id="r29">ref</p>`] });

describe("link-text", () => {
  it("fires on a link shifted by a character: [2<a>9],</a> and (1<a>3)</a>", () => {
    const f = checkLinkText(para(`as shown [2<a href="#r29">9],</a> and (1<a href="#r29">3)</a>.`));
    expect(f).toHaveLength(2);
    expect(f[0]?.detail).toMatch(/starts inside a word/);
    expect(f[1]?.detail).toMatch(/unbalanced/);
  });
  it("fires on a link over punctuation only", () => {
    expect(checkLinkText(para(`Aachen<a href="#r29">,</a> Germany`))[0]?.detail).toMatch(
      /no letter/,
    );
  });
  it("reads same-href links split by formatting as one link", () => {
    const one = `<i><a href="#r29">Phys. Rev.</a></i> <b><a href="#r29">37</a></b><a href="#r29">, 405 (1931)</a>.`;
    expect(checkLinkText(para(one))).toEqual([]);
    const cut = `<a href="#r29">https://x.org/</a><a href="#r29">ab</a>cd`;
    expect(checkLinkText(para(cut))[0]?.detail).toMatch(/ends inside a word/);
  });
  it("is quiet on whole citations, references and note markers", () => {
    const html = [
      `as shown [<a href="#r29">29</a>], [<a href="#r29">6</a>, <a href="#r29">22</a>]`,
      `<a href="#r29">(Smith et al., 2020)</a>, see <a href="#r29">Fig. 3</a> and <a href="#r29">Eq. (4)</a>`,
      `(Smith <a href="#r29">et al.</a>) a word<sup><a href="#r29">1</a></sup> and`,
      `a marker<a epub:type="noteref" href="#r29">2</a>; 孔乙己<a href="#r29">注</a>`,
    ].join(" ");
    expect(checkLinkText(para(html))).toEqual([]);
  });
});

describe("link-targets", () => {
  it("fires on a missing file or id, is quiet when both exist", () => {
    const bad = fakeBook({
      chapters: [
        `<p id="a"><a href="ch2.xhtml#nope">x</a> <a href="ch9.xhtml">y</a></p>`,
        `<p id="b">b</p>`,
      ],
      toc: `<ol><li><a href="ch2.xhtml#gone">B</a></li></ol>`,
    });
    expect(
      checkLinkTargets(bad)
        .map((f) => f.detail)
        .sort(),
    ).toEqual(["no file: ch9.xhtml", "no id: ch2.xhtml#gone", "no id: ch2.xhtml#nope"]);
    const good = fakeBook({
      chapters: [
        `<p id="a"><a href="ch2.xhtml#b">x</a> <a href="https://e.org">e</a></p>`,
        `<p id="b">b</p>`,
      ],
      toc: `<ol><li><a href="ch2.xhtml#b">B</a></li></ol>`,
    });
    expect(checkLinkTargets(good)).toEqual([]);
  });
});

describe("margin line numbers (WP-R)", () => {
  it("leaves a rising margin column of numbers out, and a list's numbers in", () => {
    const prose = (i: number): [string, number, number, number] => [
      `the line of prose number ${i} runs on`,
      72,
      528,
      100 + 14 * i,
    ];
    const rows = [0, 1, 2, 3, 4, 5];
    const numbered = fakePdf([
      [
        ...rows.map(prose),
        ...rows.map((i): [string, number, number, number] => [`${41 + i}`, 40, 52, 100 + 14 * i]),
      ],
    ]);
    const book = fakeBook({ chapters: [`<p>${rows.map((i) => prose(i)[0]).join(" ")}</p>`] });
    expect(checkText(book, numbered).missing).toEqual([]);
    // Numbers that do not rise (a column of values) are asked for.
    const values = fakePdf([
      [
        ...rows.map(prose),
        ...rows.map((i): [string, number, number, number] => [`${90 - i}`, 40, 52, 100 + 14 * i]),
      ],
    ]);
    expect(checkText(book, values).missing.length).toBe(6);
  });
});

describe("text conservation", () => {
  const pdf = fakePdf([
    [
      ["Running Head", 72, 300, 20],
      ["The quick brown fox is well-", 72, 528, 100],
      ["known for conser-", 72, 528, 114],
      ["vation of words.", 72, 528, 128],
      ["7", 290, 300, 770],
    ],
    [
      ["Running Head", 72, 300, 20],
      ["Second page text.", 72, 528, 100],
      ["8", 290, 300, 770],
    ],
    [
      ["Running Head", 72, 300, 20],
      ["Third page.", 72, 528, 100],
      ["Inside a figure", 100, 200, 400],
    ],
  ]);
  const floats = [{ pageIndex: 2, x: 90, y: 380, width: 200, height: 60 }];
  it("is quiet when every word is there once (heads, page numbers, float text and hyphens aside)", () => {
    const book = fakeBook({
      chapters: [
        `<p>The quick brown fox is well-known for conservation of words.</p><p>Second page text. Third page.</p>`,
      ],
    });
    const r = checkText(book, pdf, floats);
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
  });
  it("does not ask for text a clip hides (W-133 drops), and still asks for the rest", () => {
    const book = fakeBook({
      chapters: [
        "<p>The quick brown fox is well-known for conservation of words.</p><p>Third page.</p>",
      ],
    });
    expect(checkText(book, pdf, floats).missing.map((f) => f.detail)).toEqual([
      "page",
      "second",
      "text",
    ]);
    // The clip hid page 2's line: nothing else is missing.
    expect(checkText(book, pdf, floats, ["Second page text."]).missing).toEqual([]);
    // A clipped drop takes off its own words once, and only its own.
    expect(checkText(book, pdf, floats, ["Second text"]).missing.map((f) => f.detail)).toEqual([
      "page",
    ]);
  });
  it("fires on a lost word and on a doubled one", () => {
    const book = fakeBook({
      chapters: [
        `<p>The quick fox is well-known for conservation of words.</p><p>Second page text. Third page. Third</p>`,
      ],
    });
    const r = checkText(book, pdf, floats);
    expect(r.missing.map((f) => f.detail)).toEqual(["brown"]);
    expect(r.extra.map((f) => f.detail)).toEqual(["third"]);
  });
  it("splits CJK into characters and drops punctuation", () => {
    expect(tokens("孔乙己，Hello-World 1273–1282")).toEqual([
      "孔",
      "乙",
      "己",
      "hello",
      "world",
      "1273",
      "1282",
    ]);
  });
});

describe("bleed", () => {
  const page = (keep: BleedPage["floats"]): BleedPage[] => [
    {
      index: 0,
      lines: [
        {
          text: "prose line",
          box: { x: 72, y: 100, width: 400, height: 12 },
          runs: [{ baseline: 110, size: 10 }],
        },
      ],
      floats: keep,
    },
  ];
  it("fires when a crop takes in a prose line", () => {
    const f = checkBleed(
      page([
        {
          id: "f1",
          kind: "figure",
          box: { x: 72, y: 50, width: 400, height: 40 },
          crop: { x: 72, y: 50, width: 400, height: 60 },
        },
      ]),
    );
    expect(f).toHaveLength(1);
  });
  it("measures a sign hanging from its baseline from its box's top", () => {
    // A sum from an extension font, its baseline at the line's x-height, its box under it.
    const hanging = (y: number) => [
      {
        index: 0,
        lines: [
          {
            text: "prose with a sum",
            box: { x: 72, y: 100, width: 400, height: 12 },
            runs: [
              { baseline: 110, size: 10 },
              { baseline: 102, size: 10, y },
            ],
          },
        ],
        floats: [
          {
            id: "f1",
            kind: "equation",
            box: { x: 72, y: 50, width: 400, height: 40 },
            crop: { x: 72, y: 50, width: 400, height: 51.5 },
          },
        ],
      },
    ];
    expect(checkBleed(hanging(101.7))).toEqual([]);
    // A run whose box starts well over its baseline is measured from 0.85 em over it.
    expect(checkBleed(hanging(94))).toHaveLength(1);
  });
  it("is quiet when the crop stops above the line, or the mask whites it out", () => {
    expect(
      checkBleed(
        page([{ id: "f1", kind: "figure", box: { x: 72, y: 50, width: 400, height: 40 } }]),
      ),
    ).toEqual([]);
    expect(
      checkBleed(
        page([
          {
            id: "f1",
            kind: "figure",
            box: { x: 72, y: 50, width: 400, height: 60 },
            mask: [{}],
            keep: [],
          },
        ]),
      ),
    ).toEqual([]);
  });
});

describe("centred", () => {
  const pdf = fakePdf([
    [
      ...bodyLines(10),
      ["A Centred Title Line", 220, 380, 300],
      ["Left aligned short line", 72, 260, 320],
    ],
  ]);
  it("fires on a block centred in the EPUB but not in the PDF", () => {
    const book = fakeBook({ chapters: [`<p class="center">Left aligned short line</p>`] });
    expect(checkCentred(book, pdf)).toHaveLength(1);
  });
  it("is quiet when the PDF line is centred too", () => {
    const book = fakeBook({
      chapters: [`<p class="center">A Centred Title Line</p><p>Left aligned short line</p>`],
    });
    expect(checkCentred(book, pdf)).toEqual([]);
  });
});

describe("page-list and order", () => {
  it("page-list: fires on a repeat and a drop, quiet on i, ii, 1, 2, 3", () => {
    const pl = (labels: string[]) =>
      fakeBook({
        chapters: [`<p id="a">x</p>`],
        pages: labels.map((l) => `<li><a href="ch1.xhtml#a">${l}</a></li>`),
      });
    expect(checkPageList(pl(["1", "1", "3", "2"]))).toHaveLength(2);
    expect(checkPageList(pl(["i", "ii", "1", "2", "3"]))).toEqual([]);
  });
  const two = [`<h1 id="h1">One</h1><h1 id="h2">Two</h1>`, `<h1 id="h3">Three</h1>`];
  it("contents and spine order: fire when entries go backwards", () => {
    const book = fakeBook({
      chapters: two,
      toc: `<ol><li><a href="ch2.xhtml#h3">Three</a></li><li><a href="ch1.xhtml#h2">Two</a></li><li><a href="ch1.xhtml#h1">One</a></li></ol>`,
    });
    const r = checkOrder(book);
    expect(r.contents).toHaveLength(2);
    expect(r.spine).toHaveLength(2);
  });
  it("contents and spine order: quiet in book order", () => {
    const book = fakeBook({
      chapters: two,
      toc: `<ol><li><a href="ch1.xhtml#h1">One</a></li><li><a href="ch1.xhtml#h2">Two</a></li><li><a href="ch2.xhtml#h3">Three</a></li></ol>`,
    });
    expect(checkOrder(book)).toEqual({ contents: [], spine: [] });
  });
});

describe("structure", () => {
  const chapters = [
    `<h1 id="c1">Chapter 1</h1><p id="p1">Text of one.</p><h2 id="s1">1.1 Part</h2><p>x</p>`,
    `<h1 id="c2">Chapter 2</h1><p>Text of two.</p>`,
  ];
  const goodToc = `<ol><li><a href="ch1.xhtml#c1">Chapter 1</a><ol><li><a href="ch1.xhtml#s1">1.1 Part</a></li></ol></li><li><a href="ch2.xhtml">Chapter 2</a></li></ol>`;
  const quiet = (r: ReturnType<typeof checkStructure>) => Object.values(r).flat();

  it("is quiet on a well-made book", () => {
    expect(quiet(checkStructure(fakeBook({ chapters, toc: goodToc })))).toEqual([]);
  });
  it("nav-on-heading: fires on an entry landing on a paragraph or the wrong heading", () => {
    const toc = `<ol><li><a href="ch1.xhtml#p1">Chapter 1</a></li><li><a href="ch2.xhtml#c2">Chapter 7</a></li></ol>`;
    expect(checkStructure(fakeBook({ chapters, toc }))["nav-on-heading"]).toHaveLength(2);
  });
  it("nav-nesting: fires when an h2 sits beside h1s, or an h1 under an h1", () => {
    const flat = `<ol><li><a href="ch1.xhtml#c1">Chapter 1</a></li><li><a href="ch1.xhtml#s1">1.1 Part</a></li><li><a href="ch2.xhtml#c2">Chapter 2</a><ol><li><a href="ch1.xhtml#c1">Chapter 1</a></li></ol></li></ol>`;
    expect(checkStructure(fakeBook({ chapters, toc: flat }))["nav-nesting"]).toHaveLength(2);
  });
  it("nav-nesting: quiet on an article's only h1 (its title) beside its h2 sections", () => {
    const article = [
      `<h1 id="t">Title</h1><p>x</p><h2 id="a">One</h2><p>y</p><h2 id="b">Two</h2><p>z</p>`,
    ];
    const toc = `<ol><li><a href="ch1.xhtml#t">Title</a></li><li><a href="ch1.xhtml#a">One</a></li><li><a href="ch1.xhtml#b">Two</a></li></ol>`;
    expect(checkStructure(fakeBook({ chapters: article, toc }))["nav-nesting"]).toEqual([]);
    // Two h1s beside an h2 is still wrong.
    const two = [`${article[0]}<h1 id="u">Other</h1>`];
    const toc2 = toc.replace("</ol>", `<li><a href="ch1.xhtml#u">Other</a></li></ol>`);
    expect(checkStructure(fakeBook({ chapters: two, toc: toc2 }))["nav-nesting"]).toHaveLength(1);
  });
  it("heading-skips: fires on h1 → h3", () => {
    const book = fakeBook({
      chapters: [`<h1 id="a">A</h1><h3 id="b">B</h3>`],
      toc: `<ol><li><a href="ch1.xhtml#a">A</a></li></ol>`,
    });
    expect(checkStructure(book)["heading-skips"]).toHaveLength(1);
  });
  it("headings-in-nav: fires on a chapter heading with no entry", () => {
    const toc = `<ol><li><a href="ch1.xhtml#c1">Chapter 1</a></li></ol>`;
    expect(checkStructure(fakeBook({ chapters, toc }))["headings-in-nav"]).toHaveLength(1);
  });
  it("printed-contents: fires on a contents link that lands on the wrong heading, quiet when right", () => {
    const page = (a: string, b: string) =>
      `<ol><li><a href="ch2.xhtml#c1">Chapter 1</a> 3</li><li><a href="ch2.xhtml#${a}">Chapter 2</a></li><li><a href="ch2.xhtml#${b}">Chapter 3</a> . . . 9</li></ol>`;
    const body = `<h1 id="c1">Chapter 1</h1><p>x</p><h1 id="c2">Chapter 2</h1><p>y</p><h1 id="c3">Chapter 3</h1>`;
    const toc = `<ol><li><a href="ch2.xhtml#c1">Chapter 1</a></li><li><a href="ch2.xhtml#c2">Chapter 2</a></li><li><a href="ch2.xhtml#c3">Chapter 3</a></li></ol>`;
    const bad = fakeBook({ chapters: [page("c3", "c2"), body], toc });
    expect(checkStructure(bad)["printed-contents"]).toHaveLength(2);
    const good = fakeBook({ chapters: [page("c2", "c3"), body], toc });
    expect(checkStructure(good)["printed-contents"]).toEqual([]);
    // Cross-references in a prose paragraph are not a contents list.
    const prose = `<p>${"As we argue at length in this paper, ".repeat(4)}see <a href="ch2.xhtml#c3">§1</a>, <a href="ch2.xhtml#c1">§2</a> and <a href="ch2.xhtml#c2">§3</a>.</p>`;
    expect(checkStructure(fakeBook({ chapters: [prose, body], toc }))["printed-contents"]).toEqual(
      [],
    );
  });
  it("landmarks: fires without cover and toc, and on any start mark", () => {
    const book = fakeBook({
      chapters,
      toc: goodToc,
      landmarks: [`<li><a epub:type="bodymatter" href="ch1.xhtml">Start</a></li>`],
    });
    expect(checkStructure(book).landmarks.map((f) => f.detail)).toEqual([
      "no cover landmark",
      "no contents (toc) landmark",
      expect.stringMatching(/start \(bodymatter\) landmark/),
    ]);
  });
  it("landmarks: quiet with cover and toc only", () => {
    expect(checkStructure(fakeBook({ chapters, toc: goodToc })).landmarks).toEqual([]);
  });
  it("bookmarks: fires on a PDF bookmark missing from the contents", () => {
    const book = fakeBook({ chapters, toc: goodToc });
    const pdf = fakePdf([[]], ["Chapter 1", "1.1 Part", "Chapter 2", "Appendix"]);
    expect(checkStructure(book, pdf).bookmarks.map((f) => f.detail)).toEqual([
      'bookmark "Appendix" is not in the contents',
    ]);
  });
});

describe("display-text (WP-Q)", () => {
  type L = BleedPage["lines"][number];
  const line = (text: string, y: number, size = 10, math = false, x = 72): L =>
    ({
      text,
      box: { x, y, width: text.length * size * 0.5, height: size },
      runs: [{ text, baseline: y + size * 0.8, size, style: { math } }],
    }) as L;
  const prose = Array.from({ length: 20 }, (_, i) =>
    line("a line of prose that sets the body size", 400 + i * 14),
  );
  it("fires on a lone big operator with its limits under it, as one display", () => {
    const lines = [...prose, line("P", 100, 10, true, 200), line("k=1", 112, 7, true, 198)];
    expect(checkDisplayText([{ index: 0, lines }]).map((x) => x.detail)).toEqual([
      "displays 1",
      "lone big operator: P",
    ]);
  });
  it("is quiet on a reference's small page range and on prose", () => {
    const lines = [...prose, line("17–32.", 100, 8)];
    expect(checkDisplayText([{ index: 0, lines }])).toEqual([]);
  });
});

describe("text conservation (WP-B)", () => {
  it("counts a repeated notice above the bottom band as furniture", () => {
    const notice: [string, number, number, number] = [
      "J Coastal Sea Life. Author manuscript; available in PMC 2019 January 19.",
      150,
      400,
      700,
    ];
    const pdf = fakePdf([
      [["First page body.", 72, 528, 100], notice],
      [["Second page body.", 72, 528, 100], notice],
      [["Third page body.", 72, 528, 100], notice],
    ]);
    const book = fakeBook({
      chapters: ["<p>First page body. Second page body. Third page body.</p>"],
    });
    expect(checkText(book, pdf).missing).toEqual([]);
  });
  it("counts a long running head on every odd page only as furniture (WP-AV)", () => {
    // Nine pages: the title head on pages 1, 3, 5 and 7 (4 of 9, under half), below the 9% band.
    const head = (n: number): [string, number, number, number] => [
      `A LONG TITLE OF THE PAPER SET AS ITS HEAD ${n}`,
      100,
      500,
      96,
    ];
    const pages = Array.from({ length: 9 }, (_, i) => [
      ...(i % 2 === 1 ? [head(i + 1)] : []),
      [`Body of page ${i}.`, 72, 528, 300] as [string, number, number, number],
    ]);
    const book = fakeBook({
      chapters: [`<p>${Array.from({ length: 9 }, (_, i) => `Body of page ${i}.`).join(" ")}</p>`],
    });
    expect(checkText(book, fakePdf(pages)).missing).toEqual([]);
  });
  it("counts a line printed twice over itself once", () => {
    const pdf = fakePdf([
      [
        ["Figure 1: Joint density of the model.", 72, 400, 300],
        ["Figure 1: Joint density of the model.", 72.3, 400.2, 301],
        ["Body text after it.", 72, 528, 330],
      ],
    ]);
    const book = fakeBook({
      chapters: ["<p>Figure 1: Joint density of the model.</p><p>Body text after it.</p>"],
    });
    const r = checkText(book, pdf);
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
  });
  it("takes rotated text (a landscape table) as the PDF's, so it is not extra", () => {
    const pdf = fakePdf([[["Body text here.", 72, 528, 100]]]);
    const p0 = pdf.pages[0];
    if (p0) p0.rotated = ["Landscape cell values"];
    const book = fakeBook({
      chapters: ["<p>Body text here.</p><table><tr><td>Landscape cell values</td></tr></table>"],
    });
    expect(checkText(book, pdf).extra).toEqual([]);
  });
  it("rotatedText keeps only rotated or mirrored items", () => {
    const items = [
      { str: "Upright", transform: [10, 0, 0, 10, 72, 700], width: 40, hasEOL: true },
      { str: "Turned", transform: [0, 10, -10, 0, 300, 400], width: 40 },
      { str: " ", transform: [0, 10, -10, 0, 300, 440], width: 4 },
      { str: "cell", transform: [0, 10, -10, 0, 300, 450], width: 20, hasEOL: true },
    ];
    expect(rotatedText(items)).toEqual(["Turned", "cell"]);
  });
});

describe("style-mid-word (WP-F)", () => {
  it("fires on a style edge with letters on both sides", () => {
    const f = checkStyleMidWord(para("studies have identi<code>fi</code>ed a <b>bold</b> claim"));
    expect(f.map((x) => x.detail)).toEqual(["styled 2", " have identi<code>fi</code>ed a bold cl"]);
  });
  it("is quiet on whole styled words, possessives and CJK", () => {
    expect(checkStyleMidWord(para("the <i>Titanic</i>'s <b>crew</b> 東<b>京</b>都"))).toEqual([]);
  });
});

describe("word-order (WP-F)", () => {
  const lines = [
    "the first paragraph starts on this line",
    "and carries on along this second line",
    "until it comes to an end right here",
    "then the second paragraph opens like so",
    "and runs on for a few more words too",
    "before closing with the last line here",
  ];
  const pdf = fakePdf([
    lines.map((t, i): [string, number, number, number] => [t, 72, 528, 100 + 14 * i]),
  ]);
  it("is quiet when the lines follow on", () => {
    const book = fakeBook({
      chapters: [`<p>${lines.slice(0, 3).join(" ")}</p><p>${lines.slice(3).join(" ")}</p>`],
    });
    expect(checkWordOrder(book, pdf)).toEqual([]);
  });
  it("fires on interleaved lines", () => {
    const mixed = [0, 3, 1, 4, 2, 5].map((i) => lines[i]).join(" ");
    const f = checkWordOrder(fakeBook({ chapters: [`<p>${mixed}</p>`] }), pdf);
    expect(f[0]?.detail).toBe("joins 5 broken 5 worst 5");
    expect(f[1]?.where).toBe("PDF page 1");
  });
});

describe("replaced-glyph", () => {
  it("fires on a private-use glyph and on a ? the PDF doesn't have", () => {
    const book = fakeBook({ chapters: ["<p>Example 3.4.The case ?u(0, x) and why?</p>"] });
    const pdf = fakePdf([[["Example 3.4. The case u(0, x) and why?", 72, 500, 300]]]);
    expect(checkReplacedGlyphs(book, pdf)).toHaveLength(2);
  });
  it("stays quiet on the PDF's own question marks", () => {
    const book = fakeBook({ chapters: ["<p>Why? And why not?</p>"] });
    const pdf = fakePdf([[["Why? And why not?", 72, 500, 300]]]);
    expect(checkReplacedGlyphs(book, pdf)).toEqual([]);
  });
});

describe("text marked /Artifact (WP-F3)", () => {
  it("does not ask for a letterhead the PDF marks as an artifact", () => {
    const pdf = fakePdf([[["Journal of Examples Volume Twelve", 72, 528, 60], ...bodyLines(3)]]);
    const head = pdf.pages[0]?.lines[0];
    if (head) head.artifact = true;
    const book = fakeBook({
      chapters: [
        `<p>${bodyLines(3)
          .map((l) => l[0])
          .join(" ")}</p>`,
      ],
    });
    expect(checkText(book, pdf).missing).toEqual([]);
    if (head) head.artifact = false;
    expect(checkText(book, pdf).missing.length).toBeGreaterThan(0);
  });

  it("marks the items inside /Artifact marked content, nested or not", () => {
    const item = (str: string) => ({ str, transform: [10, 0, 0, 10, 72, 700], width: 50 });
    const items = markArtifacts([
      { type: "beginMarkedContent", tag: "Artifact" },
      item("Letterhead"),
      { type: "beginMarkedContentProps", tag: "Span" },
      item("Inside"),
      { type: "endMarkedContent" },
      { type: "endMarkedContent" },
      { type: "beginMarkedContentProps", tag: "P", id: "p1" },
      item("Body"),
      { type: "endMarkedContent" },
    ]);
    expect(items.map((i) => [i.str, i.artifact === true])).toEqual([
      ["Letterhead", true],
      ["Inside", true],
      ["Body", false],
    ]);
  });
});

describe("script (WP-L)", () => {
  const book = (text: string) => fakeBook({ chapters: [`<p>${text}</p>`] });
  const rep = (s: string, n: number) => Array.from({ length: n }, () => s).join(" ");
  it("fires on text in the Private Use Area", () => {
    const f = checkScript(book(rep(" abc", 40))).script;
    expect(f[0]?.detail).toMatch(/Private Use Area/);
  });
  it("fires on a Devanagari document whose book is in Latin letters (a legacy font)", () => {
    const latin = book(rep("Hkkjr ljdkj dh ;kstuk", 30));
    expect(checkScript(latin, "Deva").script[0]?.detail).toMatch(/Latin letters/);
    const hindi = book(rep("भारत सरकार की योजना", 30));
    expect(checkScript(hindi, "Deva").script).toEqual([]);
  });
  it("fires on vowel signs with no consonant to sit on (a broken reordering)", () => {
    expect(checkScript(book(rep("िकताब ेक िलए", 20))).script[0]?.detail).toMatch(/combining marks/);
    expect(checkScript(book(rep("किताब के लिए", 20))).script).toEqual([]);
  });
  it("fires on Arabic and Hebrew words in visual order, not on reading order", () => {
    const rev = (s: string) =>
      s
        .split(" ")
        .map((w) => [...w].reverse().join(""))
        .join(" ");
    // (WP-R) distinct words count, not uses: twenty different nouns with the article.
    const nouns =
      "كتاب مدرسة بيت قلم باب ولد شمس قمر نهر جبل بحر طريق سوق عمل علم يوم شهر عام نور حب";
    const ar = nouns
      .split(" ")
      .map((w) => `ال${w}`)
      .join(" في ");
    expect(checkScript(book(rep(ar, 3))).script).toEqual([]);
    expect(checkScript(book(rep(rev(ar), 3))).script[0]?.detail).toMatch(/Arabic words/);
    // A Persian article that names its topic ("تکیلا", ending in "لا") down every line.
    expect(checkScript(book(rep("تکیلا از گیاه آگاوه به دست می‌آید", 60))).script).toEqual([]);
    const he = "שלום עולם ספרים";
    expect(checkScript(book(rep(he, 20))).script).toEqual([]);
    expect(checkScript(book(rep(rev(he), 20))).script[0]?.detail).toMatch(/Hebrew words/);
  });
  it("flags lam-alef ligatures given back in visual order", () => {
    expect(checkScript(book(rep("الإقليمي الأمهات", 10))).script).toEqual([]);
    expect(checkScript(book(rep("اإلقليمي األمهات", 10))).script[0]?.detail).toMatch(
      /visual order/,
    );
  });
  it("notes right-to-left text without dir=rtl, and presentation forms", () => {
    const ar = rep("الكتاب في المدرسة الجديدة", 20);
    expect(
      checkScript(book(ar))
        .form.map((f) => f.detail)
        .join(),
    ).toMatch(/dir="rtl"/);
    const ok = book(ar);
    for (const d of ok.docs) {
      d.body.attrs.dir = "rtl";
      (d.body.parent ?? d.root).attrs.lang = "ar";
    }
    expect(checkScript(ok).form).toEqual([]);
    const pres = checkScript(book(rep("ﻟﻤﺮﺎ", 30))).form;
    expect(pres.map((f) => f.detail).join()).toMatch(/presentation forms/);
  });
});

describe("nav-on-heading run-in heads (WP-F3)", () => {
  it("takes a target that opens with the entry's label and a colon or stop", () => {
    expect(runInHead("Methods: We studied forty patients.", "Methods")).toBe(true);
    expect(runInHead("Study design. This was a trial.", "Study design")).toBe(true);
    expect(runInHead("Methods were chosen with care.", "Methods")).toBe(false);
    expect(runInHead("Baseline levels were measured.", "Results")).toBe(false);
  });
});

describe("nav-on-heading page bookmarks (WP-P)", () => {
  const pdf = fakePdf([
    [["Bibliografische Information der Deutschen Bibliothek", 72, 400, 100]],
    [["Vorwort zur zweiten Auflage", 72, 400, 100]],
  ]);
  it("takes an entry none of whose words is printed on its page for a page bookmark", () => {
    expect(namesPage(pdf, "p1-b1", "Impressum")).toBe(true);
    expect(namesPage(pdf, "p1-b3", "Colophon")).toBe(true);
  });
  it("judges an entry whose words are on the page, or with no words, or no block id", () => {
    expect(namesPage(pdf, "p2-b1", "Vorwort")).toBe(false);
    expect(namesPage(pdf, "p1-b1", "Bibliothek")).toBe(false);
    expect(namesPage(pdf, "p1-b1", "1")).toBe(false);
    expect(namesPage(pdf, undefined, "Impressum")).toBe(false);
    expect(namesPage(pdf, "p9-b1", "Impressum")).toBe(false);
  });
});
