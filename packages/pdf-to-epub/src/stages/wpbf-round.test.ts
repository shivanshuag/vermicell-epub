// WP-BF: printed contents pages. W-1140 (a title over several rows is one entry), W-1141 (a
// chapter label over an entry opens it), W-1142 (subtitle and author rows stay in the entry),
// W-1143 (levels on facing pages), W-1144 (rows with no number link by title), W-1145 (a number
// in the title's piece), W-1146 (heading-like text an entry names becomes a heading).
import { describe, expect, it } from "vitest";
import { type LineOpts, line } from "../../test/stream.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { Block, ContentsBlock, PdfLink } from "../types.ts";
import { inlinesText, type NavEntry } from "./s14-headings.ts";
import {
  type ContentsRow,
  candidateRef,
  entryPages,
  type HeadingRef,
  type LinkContentsOptions,
  linkContents,
  promoteHeadings,
} from "./s16-contents.ts";

const row = (
  text: string,
  x: number,
  y: number,
  number?: string,
  opts: LineOpts = {},
  links: PdfLink[] = [],
): ContentsRow => {
  const l = line(text, x, y, { page: 4, size: 10, ...opts });
  const pageIndex = opts.page ?? 4;
  return { pageIndex, text, number, entry: !!number, box: l.box, lines: [l], links };
};
const texts = (
  rows: ContentsRow[],
  headings: HeadingRef[] = [],
  options: LinkContentsOptions = {},
) =>
  (
    linkContents({ pages: [4], title: "Contents", rows }, headings, options).block?.entries ?? []
  ).map(
    (e) =>
      `${e.level ?? 1} ${inlinesText(e.content)}${e.after ? ` / ${inlinesText(e.after)}` : ""}${e.target ? ` -> ${e.target}` : ""}`,
  );
const byPage = { pageForNumber: (n: string) => Number(n) + 10 };

describe("W-1140 a contents title over several rows", () => {
  it("is one entry when its rows are set closer than the entries", () => {
    const rows = [
      row("Introduction", 57, 100, "1"),
      row("Chapter 2 ■ Understanding change at the University", 57, 130),
      row("of the High Plains: Management perspectives and", 126, 143),
      row("Initiatives, 1980–2008", 126, 156, "39"),
      row("Introduction", 57, 172, "40"),
      row("South Africa in transition and the implication for higher education,", 57, 188),
      row("1980–2008", 57, 201, "42"),
      row("Concluding notes", 57, 217, "49"),
    ];
    expect(texts(rows)).toEqual([
      "1 Introduction",
      "1 Chapter 2 ■ Understanding change at the University of the High Plains: Management perspectives and Initiatives, 1980–2008",
      "1 Introduction",
      "1 South Africa in transition and the implication for higher education, 1980–2008",
      "1 Concluding notes",
    ]);
  });
  it("starts a new entry at a row that opens with a section number", () => {
    // An entry printed with no page number, then a long one turned over onto a second row.
    const rows = [
      row("５ 体制整備等", 57, 100, "10"),
      row("６ 定性検査の適切な実施", 57, 112),
      row("７ 検査の適切な実施を推進するための都道府県警察と都道府県医師会", 57, 124),
      row("等との連携強化等", 69, 136, "11"),
      row("８ 研修の充実", 57, 152, "12"),
      row("９ 情報共有", 57, 168, "13"),
    ];
    expect(texts(rows)).toEqual([
      "1 ５ 体制整備等",
      "1 ６ 定性検査の適切な実施",
      "1 ７ 検査の適切な実施を推進するための都道府県警察と都道府県医師会 等との連携強化等",
      "1 ８ 研修の充実",
      "1 ９ 情報共有",
    ]);
  });
  it("is one entry when one link covers its rows, and the entry finds its heading", () => {
    const link: PdfLink = {
      box: { x: 70, y: 268, width: 350, height: 40 },
      target: { pageIndex: 26 },
    };
    const rows = [
      row("Capítulo 1", 71, 255, undefined, { italic: true }),
      row(
        "Salud mental en estudiantes universitarios de primer semestre:",
        71,
        270,
        undefined,
        { bold: true },
        [link],
      ),
      row(
        "un análisis cuantitativo de cohortes postpandemia en la Universidad",
        71,
        283,
        undefined,
        { bold: true },
        [link],
      ),
      row("Nacional de Colombia, Sede Palmira", 71, 296, "27", { bold: true }, [link]),
    ];
    const heads: HeadingRef[] = [
      {
        id: "h1",
        pageIndex: 26,
        text: "Salud mental en estudiantes universitarios de primer semestre: un análisis cuantitativo de cohortes postpandemia en la Universidad Nacional de Colombia, Sede Palmira",
      },
    ];
    expect(texts(rows, heads)).toEqual([
      "1 Capítulo 1 Salud mental en estudiantes universitarios de primer semestre: un análisis cuantitativo de cohortes postpandemia en la Universidad Nacional de Colombia, Sede Palmira -> h1",
    ]);
  });
  it("leaves a part title over its first entry alone (another weight, spaced as entries)", () => {
    const rows = [
      row("CHAPTER 1 | CHOOSING A CAREER", 57, 184, undefined, { bold: true }),
      row("1. Introduction", 80, 202, "1"),
      row("2. Subject choice", 80, 218, "2"),
      row("3. Career choice", 80, 234, "3"),
      row("Part two", 57, 250),
      row("4. Career knowledge", 80, 266, "6"),
    ];
    expect(texts(rows)).toEqual([
      "1 CHAPTER 1 | CHOOSING A CAREER",
      "1 1. Introduction",
      "1 2. Subject choice",
      "1 3. Career choice",
      "1 Part two",
      "1 4. Career knowledge",
    ]);
  });
});

describe("W-1141 a chapter label over an entry", () => {
  it("opens the entry, which still finds its heading by the title", () => {
    const rows = [
      row("Introduction", 85, 152, "1"),
      row("Chapter 1", 85, 187),
      row("WHAT DO I CARE ABOUT THE OTHER?", 85, 202, "6"),
      row("Chapter 2", 85, 237),
      row("LAZINESS? WHAT LAZINESS?", 85, 252, "24"),
    ];
    const heads: HeadingRef[] = [
      { id: "a", pageIndex: 9, text: "What do I care about the other?" },
      { id: "b", pageIndex: 27, text: "Laziness? What laziness?" },
    ];
    expect(texts(rows, heads)).toEqual([
      "1 Introduction",
      "1 Chapter 1 WHAT DO I CARE ABOUT THE OTHER? -> a",
      "1 Chapter 2 LAZINESS? WHAT LAZINESS? -> b",
    ]);
  });
});

describe("W-1142 subtitle and author rows under an entry", () => {
  it("stay in the entry, after its link", () => {
    const rows = [
      row("WHAT DO I CARE ABOUT THE OTHER?", 71, 202, "6"),
      row("Antipathy as leverage for good care", 77, 215, undefined, {
        size: 9.5,
        italic: true,
        bold: true,
      }),
      row("Prólogo", 71, 240, "15"),
      row("Mónica Roncancio-Moreno", 71, 254, undefined, { size: 9 }),
      row("Concluding notes", 71, 280, "30"),
    ];
    expect(texts(rows)).toEqual([
      "1 WHAT DO I CARE ABOUT THE OTHER? / Antipathy as leverage for good care",
      "1 Prólogo / Mónica Roncancio-Moreno",
      "1 Concluding notes",
    ]);
    const block = linkContents({ pages: [4], title: "Contents", rows }, [
      { id: "x", pageIndex: 9, text: "What do I care about the other?" },
    ]).block as ContentsBlock;
    const html = renderBlocks([block], { images: {}, language: "en" });
    expect(html).toContain("ABOUT THE OTHER?</a> <br/>Antipathy as leverage for good care");
  });
  it("a smaller numbered row under an entry is no subtitle", () => {
    const rows = [
      row("1 Methods", 71, 100, "3"),
      row("1.1 Sampling", 71, 114, undefined, { size: 9 }),
      row("Results", 71, 140, "9"),
    ];
    expect(texts(rows)).toEqual(["1 1 Methods", "1 1.1 Sampling", "1 Results"]);
  });
});

describe("W-847 (changed) a turnover in lower case that hangs", () => {
  it("joins its title, a word broken at the row's end with no space", () => {
    const rows = [
      row("7.1 Listings inside arguments", 145, 169, "59"),
      row("7.2 Listings with a background", 145, 181),
      row("colour and escaped for-", 168, 193),
      row("mulas", 168, 205, "59"),
      row("8 How tos", 145, 219, "60"),
    ];
    expect(texts(rows)).toEqual([
      "1 7.1 Listings inside arguments",
      "1 7.2 Listings with a background colour and escaped for-mulas",
      "1 8 How tos",
    ]);
  });
});

describe("W-1143 a contents over facing pages", () => {
  it("keeps its levels on the page set a few points over", () => {
    const rows = [
      row("Introduction", 57, 100, "1", { page: 4 }),
      row("The students", 77, 116, "9", { page: 4 }),
      row("The staff", 77, 132, "10", { page: 4 }),
      row("Concluding notes", 71, 100, "12", { page: 5 }),
      row("Pragmatic legitimacy", 91, 116, "13", { page: 5 }),
      row("Moral legitimacy", 91, 132, "14", { page: 5 }),
    ];
    expect(texts(rows)).toEqual([
      "1 Introduction",
      "2 The students",
      "2 The staff",
      "1 Concluding notes",
      "2 Pragmatic legitimacy",
      "2 Moral legitimacy",
    ]);
  });
});

describe("W-1144 a contents row with no page number", () => {
  it("links to the heading its title names, before the next entry's page", () => {
    const rows = [
      row("Preface", 57, 100, "1"),
      row("PART ONE | CHOOSING A CAREER", 57, 120, undefined, { bold: true }),
      row("1. Introduction", 80, 138, "5"),
      row("2. Subject choice", 80, 154, "8"),
    ];
    const heads: HeadingRef[] = [
      { id: "pre", pageIndex: 11, text: "Preface", level: 1 },
      { id: "p1", pageIndex: 14, text: "Part one | Choosing a career", level: 1 },
      { id: "late", pageIndex: 40, text: "Part one | Choosing a career", level: 1 },
      { id: "i1", pageIndex: 15, text: "1. Introduction", level: 2 },
      { id: "s1", pageIndex: 18, text: "2. Subject choice", level: 2 },
    ];
    expect(texts(rows, heads, byPage)).toEqual([
      "1 Preface -> pre",
      "1 PART ONE | CHOOSING A CAREER -> p1",
      "2 1. Introduction -> i1",
      "2 2. Subject choice -> s1",
    ]);
  });
});

describe("W-1145 a page number in the title's piece", () => {
  it("makes an entry when it ends where the other numbers end", () => {
    // Two leader dots, or a word space; the other rows' numbers end at the same right edge.
    const rows = [
      row("9.1 Package loading 64", 145, 280, undefined, { width: 172 }),
      row("9.2 How to define lst-aspects . . 67", 145, 292, undefined, { width: 172 }),
      row("9.3 Internal modes", 145, 304, "70", { width: 172 }),
      row("9.4 Hooks", 145, 316, "72", { width: 172 }),
      row("9.5 Dropping the output . 75", 145, 318, undefined, { width: 172 }),
      row("Edited by A. Writer 2", 145, 330, undefined, { width: 120 }),
    ];
    expect(texts(rows)).toEqual([
      "1 9.1 Package loading",
      "1 9.2 How to define lst-aspects",
      "1 9.3 Internal modes",
      "1 9.4 Hooks",
      "1 9.5 Dropping the output",
      "1 Edited by A. Writer 2",
    ]);
  });
  it("leaves a letter-spaced number whole", () => {
    const rows = [
      row("THE ISLAND TERRITORY 1 0", 145, 268, undefined, { width: 172 }),
      row("anova . . . . . . . 53, 54", 145, 280, undefined, { width: 172 }),
      row("CITY OF NOTHING", 145, 292, "42", { width: 172 }),
      row("THE STUDIOLO", 145, 304, "56", { width: 172 }),
    ];
    expect(texts(rows).slice(0, 2)).toEqual([
      "1 THE ISLAND TERRITORY 1 0",
      "1 anova . . . . . . . 53, 54",
    ]);
  });
});

describe("W-1146 heading-like text a contents entry names", () => {
  const rows = [
    row("4 Prädiktoren von Schulleistungen", 48, 270, "31"),
    row("4.1 Merkmale der Schüler:innen", 48, 292, "32"),
    row("4.1.1 Fachbezogenes Selbstkonzept", 77, 307, "41"),
    row("4.2 Merkmale des Unterrichts", 48, 322, "50"),
  ];
  const heads: HeadingRef[] = [
    { id: "c4", pageIndex: 41, text: "4 Prädiktoren von Schulleistungen", level: 1 },
    { id: "p1", pageIndex: 42, text: "4.1 Merkmale der Schüler:innen", candidate: "heading-like" },
    {
      id: "p2",
      pageIndex: 51,
      text: "4.1.1 Fachbezogenes Selbstkonzept",
      candidate: "heading-like",
    },
    // Named by a title alone, on another page: no link.
    { id: "p3", pageIndex: 80, text: "4.2 Merkmale des Unterrichts", candidate: "heading-like" },
  ];
  it("becomes a heading at the level the contents gives, and the entry links to it", () => {
    const out = linkContents({ pages: [4], title: "Contents", rows }, heads, byPage);
    expect((out.block?.entries ?? []).map((e) => e.target)).toEqual(["c4", "p1", "p2", undefined]);
    expect([...(out.promoted ?? [])]).toEqual([
      ["p1", 2],
      ["p2", 3],
    ]);
  });
  it("takes a short plain paragraph under its chapter, never one level with it or a caption", () => {
    const plain = (id: string, pageIndex: number, text: string): HeadingRef =>
      candidateRef({
        kind: "paragraph",
        id,
        pageIndex,
        content: [{ kind: "text", text }],
      })[0] as HeadingRef;
    const list = [
      row("4 Prädiktoren von Schulleistungen", 48, 270, "31"),
      row("4.1 Merkmale der Schüler:innen", 48, 292, "32"),
      row("Literatur", 48, 310, "60"),
      row("Tab.: 8 Messmodell I und II", 48, 330, "61"),
    ];
    const out = linkContents(
      { pages: [4], title: "Contents", rows: list },
      [
        { id: "c4", pageIndex: 41, text: "4 Prädiktoren von Schulleistungen", level: 1 },
        plain("p1", 42, "4.1 Merkmale der Schüler:innen"),
        plain("lit", 70, "Literatur"),
        plain("tab", 71, "Tab.: 8 Messmodell I und II"),
      ],
      byPage,
    );
    expect([...(out.promoted ?? [])]).toEqual([["p1", 2]]);
    expect((out.block?.entries ?? []).map((e) => e.target)).toEqual([
      "c4",
      "p1",
      undefined,
      undefined,
    ]);
  });
  it("leaves a heading on the page the entry's link, over a paragraph that repeats the title", () => {
    const out = linkContents(
      {
        pages: [4],
        title: "Contents",
        rows: [row("Chapter 1 Mental Health in First-Semester Students", 48, 270, "31")],
      },
      [
        { id: "h", pageIndex: 41, text: "Mental Health in First-Semester Students", level: 1 },
        {
          id: "run",
          pageIndex: 41,
          text: "Chapter 1 Mental Health in First-Semester Students",
          candidate: "plain",
        },
      ],
      byPage,
    );
    expect(out.block?.entries[0]?.target).toBe("h");
    expect(out.promoted?.size).toBe(0);
  });
  it("is listed in the nav under its chapter, in reading order", () => {
    const para = (id: string, pageIndex: number, text: string): Block => ({
      kind: "paragraph",
      id,
      pageIndex,
      content: [{ kind: "text", text }],
      className: "heading-like",
    });
    const blocks: Block[] = [
      {
        kind: "heading",
        id: "c4",
        pageIndex: 41,
        level: 1,
        content: [{ kind: "text", text: "4 Prädiktoren" }],
        navLabel: "4 Prädiktoren",
      } as Block,
      para("p1", 42, "4.1 Merkmale der Schüler:innen"),
      { kind: "paragraph", id: "t", pageIndex: 42, content: [{ kind: "text", text: "Text." }] },
      para("p2", 51, "4.1.1 Fachbezogenes Selbstkonzept"),
    ];
    const nav: NavEntry[] = [{ label: "4 Prädiktoren", target: "c4", level: 1, children: [] }];
    const made = promoteHeadings(
      blocks,
      new Map([
        ["p1", 2],
        ["p2", 3],
      ]),
      nav,
    );
    expect(made.blocks.map((b) => (b.kind === "heading" ? `h${b.level}` : b.kind))).toEqual([
      "h1",
      "h2",
      "paragraph",
      "h3",
    ]);
    const shape = (list: NavEntry[]): unknown =>
      list.map((e) => [e.target, e.level, shape(e.children)]);
    expect(shape(made.nav)).toEqual([["c4", 1, [["p1", 2, [["p2", 3, []]]]]]]);
  });
  const head = (id: string, level: number): Block =>
    ({
      kind: "heading",
      id,
      pageIndex: 1,
      level,
      content: [{ kind: "text", text: id }],
      navLabel: id,
    }) as Block;
  const para = (id: string): Block => ({
    kind: "paragraph",
    id,
    pageIndex: 1,
    content: [{ kind: "text", text: id }],
    className: "heading-like",
  });
  const nav = (): NavEntry[] => [
    {
      label: "6",
      target: "6",
      level: 1,
      children: [
        {
          label: "6.2",
          target: "6.2",
          level: 2,
          children: [
            { label: "6.2.1", target: "6.2.1", level: 3, children: [] },
            { label: "6.3.1", target: "6.3.1", level: 3, children: [] },
          ],
        },
      ],
    },
  ];
  const shape = (list: NavEntry[]): unknown =>
    list.map((e) => [e.target, e.level, shape(e.children)]);
  const blocks = [head("6", 1), head("6.2", 2), head("6.2.1", 3), para("6.3"), head("6.3.1", 3)];
  it("takes the entries listed after it from the heading before it", () => {
    const rank = new Map(["6", "6.2", "6.2.1", "6.3", "6.3.1"].map((t, i) => [t, i]));
    const made = promoteHeadings(blocks, new Map([["6.3", 2]]), nav(), rank);
    expect(shape(made.nav)).toEqual([
      [
        "6",
        1,
        [
          ["6.2", 2, [["6.2.1", 3, []]]],
          ["6.3", 2, [["6.3.1", 3, []]]],
        ],
      ],
    ]);
  });
  it("is left a paragraph when an entry it would take is listed before it", () => {
    // A list of boxes after the sections: the box's entry comes after 6.3.1's.
    const rank = new Map(["6", "6.2", "6.2.1", "6.3.1", "6.3"].map((t, i) => [t, i]));
    const made = promoteHeadings(blocks, new Map([["6.3", 2]]), nav(), rank);
    expect(made.refused).toEqual(new Set(["6.3"]));
    expect(made.count).toBe(0);
    expect(shape(made.nav)).toEqual(shape(nav()));
  });
  it("goes beside a section named by its words that the contents leave out", () => {
    const end = { ...head("Conclusion", 2), source: "pattern" } as Block;
    const list = [head("6", 1), end, para("Calendar")];
    const last: NavEntry = { label: "Conclusion", target: "Conclusion", level: 2, children: [] };
    const tree: NavEntry[] = [{ label: "6", target: "6", level: 1, children: [last] }];
    const rank = new Map(["6", "Calendar"].map((t, i) => [t, i]));
    const made = promoteHeadings(list, new Map([["Calendar", 3]]), tree, rank);
    const entries = [
      ["Conclusion", 2, []],
      ["Calendar", 2, []],
    ];
    expect(shape(made.nav)).toEqual([["6", 1, entries]]);
  });
  it("takes the sections found by its number under it", () => {
    const found = (t: string) => ({ ...head(t, 3), source: "pattern" }) as Block;
    const list = [head("6", 1), para("1. Prisons"), found("1.1 Yards"), found("2.1 Readers")];
    const entry = (t: string): NavEntry => ({ label: t, target: t, level: 2, children: [] });
    const children = [entry("1.1 Yards"), entry("2.1 Readers")];
    const tree: NavEntry[] = [{ label: "6", target: "6", level: 1, children }];
    const rank = new Map(["6", "1. Prisons"].map((t, i) => [t, i]));
    const made = promoteHeadings(list, new Map([["1. Prisons", 2]]), tree, rank);
    const entries = [
      ["1. Prisons", 2, [["1.1 Yards", 3, []]]],
      ["2.1 Readers", 2, []],
    ];
    expect(shape(made.nav)).toEqual([["6", 1, entries]]);
  });
  it("puts the sections found by its number a level below it", () => {
    const found = (t: string) => ({ ...head(t, 2), source: "pattern" }) as Block;
    const list = [head("6", 1), para("1. Prisons"), found("1.1 Yards"), found("2.1 Readers")];
    const tree: NavEntry[] = [{ label: "6", target: "6", level: 1, children: [] }];
    const rank = new Map(["6", "1. Prisons"].map((t, i) => [t, i]));
    const made = promoteHeadings(list, new Map([["1. Prisons", 2]]), tree, rank);
    expect(made.blocks.map((b) => (b.kind === "heading" ? b.level : 0))).toEqual([1, 2, 3, 2]);
  });
});

describe("W-1147 the printed numbers read through the entries the title finds", () => {
  const names = [
    "Early harbours",
    "Salt and trade",
    "The river towns",
    "Famine years",
    "Railways arrive",
    "Afterword",
  ];
  const rows = names.map((t, i) => row(t, 57, 100 + 16 * i, String(1 + 10 * i)));
  const heads: HeadingRef[] = names.slice(0, 5).map((t, i) => ({
    id: t,
    pageIndex: 12 + 10 * i,
    text: t,
    level: 1,
  }));
  it("use the offset most entries share when the page labels miss them", () => {
    expect(entryPages(rows, heads, (n) => Number(n) - 1)?.("51")).toBe(62);
  });
  it("keep the page labels when they fit, or with too few entries to say", () => {
    expect(entryPages(rows, heads, (n) => Number(n) + 11)?.("51")).toBe(62);
    expect(entryPages(rows.slice(0, 3), heads, (n) => Number(n) - 1)?.("51")).toBe(50);
  });
});
