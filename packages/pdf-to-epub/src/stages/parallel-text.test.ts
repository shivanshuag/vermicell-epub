import { describe, expect, it } from "vitest";
import { line, page, run } from "../../test/lines.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { Block } from "../types.ts";
import { markParallelText } from "./parallel-text.ts";
import { slideDeck, slidePage } from "./s4-book-triage.ts";
import { detectFurniture } from "./s5-furniture.ts";

const spread = (index: number, separator = "• • •") =>
  page(index, [line("小鳥", 420, 100), line(separator, 540, 150), line("Bird", 420, 200)], {
    width: 720,
    height: 480,
    images: [
      {
        id: String(index),
        pixelWidth: 600,
        pixelHeight: 600,
        box: { x: 40, y: 40, width: 300, height: 300 },
      },
    ],
  });

describe("W-1620 parallel illustrated passages", () => {
  it("keeps separate scenes with matching dimensions and still rejects a presentation", () => {
    for (const parallel of [false, true]) {
      const pages = Array.from({ length: 12 }, (_, i) => spread(i, parallel ? "•••" : "Next"));
      const slides = pages.map((p) => ({ ...slidePage(p), size: 32 }));
      expect(slideDeck(slides, { creator: "PowerPoint" })?.code).toBe(
        parallel ? undefined : "slides",
      );
      expect(Object.keys(detectFurniture(pages).images)).toHaveLength(parallel ? 0 : pages.length);
    }
  });

  it("uses the translation credit even where the script alone is ambiguous", () => {
    const p = spread(1);
    const pages = [
      page(0, [line("Cantonese / English", 420, 100)]),
      p,
      page(2, [line("Translated by: Lee (yue)", 420, 100)]),
    ];
    const blocks: Block[] = p.lines.map((l, i) => ({
      kind: "paragraph",
      id: String(i),
      className: i === 0 ? "title-page" : undefined,
      pageIndex: 1,
      lines: [l],
      content: [{ kind: "text", text: l.text }],
    }));
    expect(markParallelText(blocks, pages)).toBe(1);
    const html = renderBlocks(blocks, { images: {}, language: "en" });
    expect(html).not.toContain("title-page");
    expect(html).toContain('xml:lang="yue" dir="ltr">小鳥');
    expect(html).toContain('xml:lang="en" dir="ltr">Bird');
  });
});

it("keeps longer paired passages with a narrower illustration at their top edge (W-1620)", () => {
  const p = spread(1);
  p.images = [
    {
      id: "narrow",
      pixelHeight: 400,
      pixelWidth: 400,
      box: { x: 40, y: 92, width: 170, height: 170 },
    },
  ];
  p.lines = [line("小鳥", 300, 100), line("•••", 400, 300), line("Bird", 300, 350)];
  expect(slidePage(p).parallel).toBe(true);
  p.lines[0] = line("小鳥", 100, 100);
  expect(slidePage(p).parallel).toBe(false);
});

it("sets the language of verse rows and display headings while keeping the scene together (W-1620)", () => {
  const p = spread(1);
  const blocks: Block[] = [
    {
      kind: "verse",
      id: "a",
      pageIndex: 1,
      rows: [[{ kind: "text", text: "小鳥" }]],
      lines: p.lines.slice(0, 1),
    },
    {
      kind: "figure",
      id: "scene",
      pageIndex: 1,
      imageId: "1",
      box: p.images[0]?.box,
      width: 1,
      alt: "",
    },
    {
      kind: "heading",
      id: "b",
      pageIndex: 1,
      content: [{ kind: "text", text: "Bird" }],
      lines: p.lines.slice(2),
      navLabel: "Bird",
      level: 1,
      source: "style",
      chapterStart: true,
    },
  ];
  const joins = new Set<string>();
  const pages = [
    page(0, [line("Chinese (Mandarin) / English", 410, 100)]),
    p,
    page(2, [line("Translated by: Li (zh)", 420, 100)]),
    page(3, []),
  ];
  expect(markParallelText(blocks, pages, joins)).toBe(1);
  expect(blocks.map((b) => b.id)).toEqual(["scene", "a", "b"]);
  expect([...joins]).toEqual(["b"]);
  const html = renderBlocks(blocks, { images: {}, language: "en" });
  expect(html).toContain('xml:lang="zh" dir="ltr">小鳥');
  expect(html).toContain('xml:lang="en" dir="ltr">Bird');
});

it("uses title breaks independently confirmed in the credits (W-1620)", () => {
  const p = spread(1);
  const blocks: Block[] = [
    {
      kind: "paragraph",
      id: "title",
      pageIndex: 0,
      content: [{ kind: "text", text: "کتاب A book" }],
    },
    {
      kind: "verse",
      id: "credit",
      pageIndex: 2,
      rows: [[{ kind: "text", text: "کتاب" }], [{ kind: "text", text: "A book" }]],
    },
  ];
  const cover = page(0, [
    line("کتاب", 10, 30, { size: 20 }),
    line("A book", 10, 65, { size: 20 }),
    line("Persian / English", 10, 95),
  ]);
  const end = page(2, [
    line("کتاب", 10, 30),
    line("A book", 10, 55),
    line("Translated by: (fa) Author", 10, 90),
  ]);
  markParallelText(blocks, [cover, p, end]);
  const html = renderBlocks(blocks, { images: {}, language: "en" });
  expect(html.match(/xml:lang="fa" dir="rtl">کتاب/g)).toHaveLength(2);
  expect(html.match(/xml:lang="en" dir="ltr">A book/g)).toHaveLength(2);
});

describe("visual-order signs in parallel passages", () => {
  function passage(
    code: string,
    lines: ReturnType<typeof line>[],
    evidence: ReturnType<typeof line>[],
  ) {
    const p = spread(1);
    p.lines.splice(0, 1, ...lines);
    const q = spread(2);
    q.lines.splice(0, 1, ...evidence);
    const pages = [
      page(0, [line("Source / English", 420, 100)]),
      p,
      q,
      page(3, [line(`Translated by: Lee (${code})`, 420, 100)]),
    ];
    const block: Block = {
      kind: "paragraph",
      id: "source",
      pageIndex: 1,
      lines,
      content: [{ kind: "text", text: lines.map((l) => l.text).join(" ") }],
    };
    markParallelText([block], pages);
    return renderBlocks([block], { images: {}, language: "en" });
  }

  it("requires word-initial sihari on separate pages and no conflicting logical signs", () => {
    const a = line("ਿਦਨ ਪਿਹਲਾਂ", 420, 100);
    const b = line("ਿਮੱਟੀ", 420, 100);
    expect(passage("pa", [a], [b])).toContain("ਦਿਨ ਪਹਿਲਾਂ");
    expect(passage("pa", [a], [])).toContain(a.text);
    expect(passage("pa", [a], [b, line("ਕਿ", 420, 110)])).toContain(a.text);
  });

  const rtl = (text: string, x: number, width = 5, space = false) =>
    run(text, x, 100, { dir: "rtl", width, gapBefore: space ? "space" : "none" });
  const witness = line("َب", 420, 100, { dir: "rtl" });
  it("restores a nested final glyph before punctuation only on the same baseline", () => {
    const a = line("", 420, 100, { runs: [rtl("ِب", 450), rtl("ن", 437, 5, true)] });
    const b = line("ُک ،", 433, 100, { dir: "rtl", width: 15 });
    expect(passage("fa", [a, b], [witness])).toContain("بِ کُن،");
    expect(
      passage("fa", [a, line("ُک ،", 433, 110, { dir: "rtl", width: 15 })], [witness]),
    ).toContain("بِ ن کُ ،");
  });

  it("W-1743: puts a hamza drawn with its vowel on its alef, as one letter", () => {
    const a = line("\u064e\u0654ا \u064f\u0651ب", 420, 100, {
      runs: [rtl("\u064e\u0654ا", 450), rtl("\u064f\u0651ب", 440, 5, true)],
    });
    expect(passage("ar", [a], [witness])).toContain("\u0623\u064e \u0628\u064f\u0651");
    const b = line("\u064e\u0650\u0654لا \u064eلا", 420, 100, {
      runs: [rtl("\u064e\u0650\u0654لا", 450), rtl("\u064eلا", 440, 5, true)],
    });
    expect(passage("ar", [b], [witness])).toContain("\u0644\u0650\u0623\u064e \u0644\u064eا");
  });

  it("keeps real spacing symbols and word boundaries", () => {
    const sample = (width: number, x: number) => {
      const a = line("", 420, 100, {
        runs: [
          rtl("َب", 460),
          run("+", 457, 100, { width, gapBefore: "space" }),
          rtl("ت", 455),
          rtl("ا", x, 1, true),
          rtl("ا", 434, 4, true),
        ],
      });
      a.text = "َب +ت ا ا";
      return passage("ar", [a], [witness]);
    };
    expect(sample(0, 451)).toContain("بَتا ا");
    expect(sample(2, 448)).toContain("بَ +ت ا ا");
  });
});

it("W-1743: repairs the mark order of a heading's entry in the contents list too", () => {
  const p = spread(1);
  p.lines[0] = line("َب", 420, 100, { dir: "rtl" });
  const q = spread(2);
  q.lines[0] = line("َب", 420, 100, { dir: "rtl" });
  const heading: Block = {
    kind: "heading",
    id: "h",
    pageIndex: 1,
    lines: p.lines.slice(0, 1),
    content: [{ kind: "text", text: "َب" }],
    navLabel: "َب",
    level: 1,
    source: "style",
    chapterStart: true,
  };
  const nav = [{ label: "َب", target: "h", level: 1, children: [] }];
  const pages = [
    page(0, [line("Arabic / English", 420, 100)]),
    p,
    q,
    page(3, [line("Translated by: Lee (ar)", 420, 100)]),
  ];
  markParallelText([heading], pages, undefined, nav);
  expect(nav[0]?.label).toBe("بَ");
});
