// Entries of a list of references that stay whole: the hanging indent the items share (W-2185), a
// short line ending in a stop inside an entry (W-2186), and a long list of authors (W-2187).

import { describe, expect, it } from "vitest";
import { type Item, region, stack, stats, words } from "../../test/synthetic-lines.ts";
import type { Block, ParagraphBlock } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { markReferences } from "./s16-references.ts";

const paras = (items: Item[]) =>
  buildParagraphs(
    { pageIndex: 0, regions: [region(stack(items))], notes: [], continuesNote: false },
    stats({}),
  ).map((p) => p.lines.map((l) => l.text.slice(0, 12)));
const at = (c: string, x = 50, right?: number): Item => ({ c, s: { x, right } }) as Item;
/** An entry whose second line stands at `hang`, its marker stretched so that it says less. */
const entry = (n: number, second: string, hang = 78, end = `(200${n}).`): Item[] => [
  at(`[${n}] A. Name and ${words(44)} or`, 50, 350),
  at(second, hang, 350),
  at(`rest of it ${end}`, hang),
];

describe("W-2185 the items of a list share their hanging indent", () => {
  it("goes on with a capital at the others' second lines (should fire)", () => {
    const got = paras([
      ...entry(1, `the ${words(50)}`),
      ...entry(2, `the ${words(50)}`),
      ...entry(3, `Alava, ${words(48)}`),
    ]);
    expect(got.map((p) => p.length)).toEqual([3, 3, 3]);
  });
  it("leaves a line that opens with a dot, even in an entry (should not fire)", () => {
    const book = (n: number): Item[] => [
      at(`[${n}] A. Name, ${words(46)}`, 50, 350),
      at(`·Kim, Lee, eds., 201${n}, pp. 3-4`, 78),
    ];
    const got = paras([wide, wide, ...book(1), ...book(2), ...book(3)]);
    expect(got.slice(-6).map((p) => p.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it("leaves the paragraph under a short numbered title (should not fire)", () => {
    const part = (n: number): Item[] => [
      at(`[${n}] Financially healthy`, 50),
      at(`While ${words(48)} pp. 3-4`, 78, 350),
      at(`rest of it in 197${n}.`, 78),
    ];
    const got = paras([wide, wide, ...part(1), ...part(2), ...part(3)]);
    expect(got.slice(-6).map((p) => p.length)).toEqual([1, 2, 1, 2, 1, 2]);
  });
});

describe("W-2264 what is no turnover of a numbered item", () => {
  /** A line with a piece set apart, its left edge at `to`. */
  const parted = (text: string, x: number, piece: string, to: number): Item => {
    const l = { text, x };
    const pad = { c: [{ text: l.text }, { text: piece, gap: "tab" }], s: { x: l.x } } as Item;
    return Object.assign(pad, { to });
  };
  const build = (items: Item[]) => {
    const lines = stack(items);
    for (const [k, it] of items.entries()) {
      const to = (it as { to?: number }).to;
      const l = lines[k] as (typeof lines)[number];
      const last = l.runs.at(-1);
      if (to === undefined || !last) continue;
      last.x = to;
      l.box.width = to + last.width - l.box.x;
    }
    const zone = { pageIndex: 0, regions: [region(lines)], notes: [], continuesNote: false };
    return buildParagraphs(zone, stats({})).map((p) => p.lines.map((l) => l.text));
  };
  it("a contents entry takes in no entry under it (should fire)", () => {
    const row = (text: string, x: number, page: number) => parted(text, x, `p. ${page}`, 325);
    const got = build([
      row("1. The start of it", 60, 10),
      row("2. The festival as it is", 60, 11),
      row("In search of a word", 90, 11),
      row("From the rite on", 90, 15),
      row("3. A short history", 60, 27),
      row("When all began", 90, 27),
      row("4. What it is for", 60, 42),
      row("What it does", 90, 42),
    ]);
    for (const n of ["1.", "2.", "3.", "4."])
      expect(got.find((p) => p[0]?.startsWith(n))).toHaveLength(1);
  });
  it("the rest of an entry under wide spaces that meet goes on with it (should not fire)", () => {
    const got = build(
      [1, 2, 3].flatMap((n) => [
        parted(`[${n}] A. Name and others, 200${n}, pp. 3-4`, 50, "and", 335),
        at("Development.", 78),
      ]),
    );
    expect(got.map((p) => p.length)).toEqual([2, 2, 2]);
  });
  it("nor does an item go on with its own deeper number (should fire)", () => {
    const got = build(
      [1, 2, 3].flatMap((n) => [
        at(`${n}. Heading ${words(44)} at`, 60, 350),
        at(`${n}.1. Under ${words(44)} at`, 90, 350),
      ]),
    );
    for (const n of ["1. ", "2. ", "3. "])
      expect(got.find((p) => p[0]?.startsWith(n))).toHaveLength(1);
  });
  it("an entry takes in no line that the column beside it is read into (should fire)", () => {
    const got = build(
      [1, 2, 3].flatMap((n) => [
        parted(`[${n}] A. Name and others, 200${n}, pp. 3-4 and`, 50, "Address of", 300),
        parted("Study of the things we saw of", 90, "12 Garden", 300),
        at("in the end.", 90),
      ]),
    );
    for (const n of ["[1]", "[2]", "[3]"])
      expect(got.find((p) => p[0]?.startsWith(n))).toHaveLength(1);
  });
  it("an entry with one wide space is whole (should not fire)", () => {
    const got = build([
      ...entry(1, `the ${words(50)}`),
      parted("[2] A. Name and others, 2002, pp. 3-4", 50, "or", 340),
      at(`Alava, ${words(48)}`, 78, 350),
      at("rest of it (2002).", 78),
      ...entry(3, `Alava, ${words(48)}`),
    ]);
    expect(got.map((p) => p.length)).toEqual([3, 3, 3]);
  });
});

/** A full line, which gives the region its measure. */
const wide = at(`${words(58)}.`, 50, 350);

describe("W-2186 a short line inside an entry", () => {
  const short = (n: number, year: string): Item[] => [
    at(`[${n}] A. Name and ${words(44)} or`, 50, 350),
    at(`the ${words(50)}`, 70, 350),
    at("Prevalence of the state.", 70),
    at(`Clinical ${words(44)} it`, 70, 350),
    at(`J Clin Med ${year}.`, 70),
  ];
  it("ends no entry of a list of references (should fire)", () => {
    const got = paras([
      wide,
      wide,
      ...short(1, "2009;4:11-8"),
      ...short(2, "2010;5:21-9"),
      ...short(3, "2011;6:31-7"),
    ]);
    expect(got.slice(-3).map((p) => p.length)).toEqual([5, 5, 5]);
  });
  it("ends a paragraph in a list with no years (should not fire)", () => {
    const got = paras([wide, wide, ...short(1, "one"), ...short(2, "two"), ...short(3, "three")]);
    expect(got.length).toBeGreaterThan(4);
  });
});

describe("W-2187 a list of authors runs on", () => {
  const authors = "T. L. Dowling, P. Lesica, R. D. Miller,";
  it("goes on with the next name's initials (should fire)", () => {
    expect(
      paras([at(authors), at("R. K. Shriver, E. Ashe, M. Pauper,"), at("K. Obi, A. Title.")]),
    ).toEqual([["T. L. Dowlin", "R. K. Shrive", "K. Obi, A. T"]]);
    expect(paras([at(authors), at("M. Pauper, E. Ashe, A. Title.")]).length).toBe(1);
  });
  it("is no verse at the top of a page, set ragged (should fire)", () => {
    const lines = [
      "R. K. Shriver, E. Ashe, M. Pauper,",
      "K. Obi, L. Ito,",
      authors,
      "M. Pauper, E. Ashe,",
    ];
    const got = buildParagraphs(
      {
        pageIndex: 0,
        regions: [region(stack([wide, ...lines.map((c) => at(c, 78))]))],
        notes: [],
        continuesNote: false,
      },
      stats({}),
    );
    expect(got.some((p) => p.kind === "verse")).toBe(false);
    expect(got.at(-1)?.lines.length).toBe(4);
  });
  it("leaves names one to a line and lettered items (should not fire)", () => {
    expect(paras([at("T. Dowling,"), at("M. Pauper,"), at("K. Obi")]).length).toBe(3);
    expect(paras([at(authors), at("B. Second part of the list")]).length).toBe(2);
  });
});

describe("W-2188 the rest of a numbered entry after a column or page turn", () => {
  const para = (text: string): ParagraphBlock => ({
    kind: "paragraph",
    id: text.slice(0, 5),
    pageIndex: 1,
    content: [{ kind: "text", text }],
  });
  const list = (n: number, text: string): Block => ({
    kind: "list",
    id: `l${n}`,
    pageIndex: 1,
    ordered: true,
    items: [{ marker: `${n}.`, content: [{ kind: "text", text }] }],
  });
  const head: Block = {
    kind: "heading",
    id: "h",
    pageIndex: 1,
    level: 1,
    navLabel: "References",
    source: "style",
    chapterStart: false,
    content: [{ kind: "text", text: "References" }],
  };
  const items = (...blocks: Block[]) =>
    markReferences([para("Body."), head, ...blocks], 10).blocks.flatMap((b) =>
      b.kind === "list" ? b.items.map((i) => i.content.length) : [],
    );
  const first = () => list(1, "Roe A. A study of it. J Clin Med 2009;4:1-9.");
  const cut = () => list(2, "Dowling T, Lesica P, Miller R, et al.");
  const last = () => list(3, "Shriver R. More of it. J Clin Med 2011;6:3-9.");

  it("joins what brings the year (should fire)", () => {
    expect(items(first(), cut(), para("Prevalence of it. J Clin Med 2010;5:2-8."), last())).toEqual(
      [1, 3, 1],
    );
  });
  it("finds it behind a running title that also stands outside the list (should fire)", () => {
    const title = "A Study of Many Things";
    const got = markReferences(
      [
        para(title),
        head,
        first(),
        cut(),
        para(title),
        para("Prevalence of it. J Clin Med 2010;5:2-8."),
        last(),
      ],
      10,
    ).blocks;
    expect(
      got.flatMap((b) => (b.kind === "list" ? b.items.map((i) => i.content.length) : [])),
    ).toEqual([1, 3, 1]);
    expect(got.filter((b) => b.kind === "paragraph").length).toBe(2);
  });
  it("leaves a running title, and a paragraph after a whole entry (should not fire)", () => {
    expect(items(first(), cut(), para("A Study of Many Things"), last())).toEqual([1, 1, 1]);
    expect(items(cut(), first(), para("Received 2 May 2010."), last())).toEqual([1, 1, 1]);
  });
});

describe("W-2266 entries numbered with no stop", () => {
  const book = (n: number, short: string, rest: string, x = 78): Item[] => [
    at(`${n} Name, J., ${words(40)} or`, 50, 350),
    at(`the ${short}`, x),
    at(`${rest} ${n + 1990}, pp. 3-4.`, x),
  ];
  it("go on after a short line, and part from the next one (should fire)", () => {
    const got = paras([
      ...book(24, words(46), "rest of it"),
      ...book(25, "short.", "Press of it"),
      ...book(26, "short.", "Press of it"),
    ]);
    expect(got.map((p) => p.length)).toEqual([3, 3, 3]);
  });
  it("go on with a name's initial after a comma (should fire)", () => {
    const got = paras([
      ...book(1, words(46), "rest of it"),
      ...book(2, "Jones, B., & Lee,", "A. The things of it,"),
      ...book(3, words(46), "rest of it"),
    ]);
    expect(got.map((p) => p.length)).toEqual([3, 3, 3]);
  });
  it("leaves rows whose numbers do not follow on (should not fire)", () => {
    const rows = (step: number) =>
      paras([
        ...book(24, "short.", "Press of it"),
        ...book(24 + step, "short.", "Press of it"),
        ...book(24 + 2 * step, "short.", "Press of it"),
      ]);
    expect(rows(1).length).toBe(3);
    expect(rows(5).length).toBe(1);
  });
});

describe("W-2269 entries by author and year, with no numbers", () => {
  const book = (name: string, year: number, x = 50, hang = 62): Item[] => [
    at(`${name}, A., ${words(40)} or`, x, 350),
    at("its short title.", hang),
    at(`Press of it (${year}) 4, 11-18.`, hang),
  ];
  const names = ["Banks", "Cheng", "Dowling", "Evans"];
  it("go on after a short line, and part from the next one (should fire)", () => {
    const got = paras(names.flatMap((n, k) => book(n, 2001 + k)));
    expect(got.map((p) => [p.length, p[0]?.slice(0, 5)])).toEqual(
      names.map((n) => [3, `${n}, A.`.slice(0, 5)]),
    );
  });
  it("go on with a name's initial after a comma (should fire)", () => {
    const run = [
      at(`Cheng, A., ${words(40)} or`, 50, 350),
      at("Jones, B., & Lee,", 62),
      at("A. The things of it, 2004, pp. 3-4.", 62),
    ];
    const got = paras([...book("Banks", 2001), ...run, ...book("Dowling", 2005)]);
    expect(got.map((p) => p.length)).toEqual([3, 3, 3]);
  });
  /** An entry of another language's author, whose second line opens with a page range. */
  const other = (name: string, year: number, x = 50): Item[] => [
    at(`${name}. (${year}). 수업에서의 ${words(40)} 전략`, x, 350),
    at("분석. 수학교육, 64(3),", 62, 350),
    at("417-436.", 62),
  ];
  it("go on in the entries above whose names have no comma: W-2366 (should fire)", () => {
    const own = [
      ...other("김나희, 장혜원", 2025),
      at("교육부. (2022). 교육과정 총론. 제2022-33호.", 50),
      ...other("오영열", 2019),
    ];
    const got = paras([...own, ...names.flatMap((n, k) => book(n, 2001 + k))]);
    expect(got.map((p) => p.length)).toEqual([3, 1, 3, 3, 3, 3, 3]);
  });
  it("leaves the end of a text above, with a year and pages: W-2366 (should not fire)", () => {
    const text = [
      at(`그 연구는 ${words(48)} and`, 50, 350),
      at(`it ${words(50)} in`, 50, 350),
      at("the end (2019), pp. 3-4.", 50),
    ];
    const got = paras([...text, ...names.flatMap((n, k) => book(n, 2001 + k))]);
    expect(got.map((p) => p.length)).toEqual([3, 3, 3, 3, 3]);
  });
  it("leaves a line that goes on in small letters: W-2366 (should not fire)", () => {
    const text = [
      at(`Data for this ${words(40)} are at example.org/`, 50, 350),
      at("full#data.", 50),
      at("sets. J. Things 27, 1611-1618. (2019).", 62),
    ];
    const got = paras([...text, ...names.flatMap((n, k) => book(n, 2001 + k))]);
    expect(got[0]?.length).toBeGreaterThan(1);
  });
  it("leaves the text above the list at the same edge (should not fire)", () => {
    const text = [
      at(`We thank ${words(48)} and`, 50, 350),
      at(`Aylsworth, A. Steward, ${words(35)} of`, 50, 350),
      at(`it ${words(50)} in`, 50, 350),
      at("the end.", 50),
    ];
    const got = paras([...text, ...names.flatMap((n, k) => book(n, 2001 + k))]);
    expect(got.map((p) => p.length)).toEqual([4, 3, 3, 3, 3]);
  });
  it("leaves the second lines of numbered entries, which open with a place (should not fire)", () => {
    const got = paras(
      [42, 43, 44, 45].flatMap((n) => [
        at(`${n} A. Name and ${words(44)} or`, 50, 350),
        at(`Berlin, Heidelberg, 20${n}, pp. 3-4.`, 62),
      ]),
    );
    expect(got.map((p) => p.length)).toEqual([2, 2, 2, 2]);
  });
  it("go on where there are two of them only (W-2322, should fire)", () => {
    const got = paras([...book("Banks", 2001), ...book("Cheng", 2002)]);
    expect(got.map((p) => p.length)).toEqual([3, 3]);
  });
  it("go on where their first lines are indented, but for the last (W-2322)", () => {
    const got = paras([
      ...names.flatMap((n, k) => book(n, 2001 + k, 62, 50)),
      at(`Other text ${words(46)} in`, 50, 350),
    ]);
    expect(got.slice(0, 3).map((p) => p.length)).toEqual([3, 3, 3]);
    expect(got.at(-1)?.[0]).toMatch(/^Other text/u);
  });
  it("go on where names have bare initials and no comma (W-2269, should fire)", () => {
    const got = paras(
      names.flatMap((n, k) => [
        at(`${n} ${k % 2 ? "RE." : "D, Lee M"} 200${k}. ${words(38)} or`, 50, 350),
        at("its short title.", 62),
        at("Press of it 4, 11-18.", 62),
      ]),
    );
    expect(got.map((p) => p.length)).toEqual([3, 3, 3, 3]);
  });
  it("leaves an index and names with a text under each (should not fire)", () => {
    const index = names.flatMap((n) => [
      at(`${n}, Mr., on fossils, 304.`, 50),
      at("Barley, wild, 12.", 62),
      at("Beetles, blind, in caves, 137.", 62),
    ]);
    expect(paras([wide, wide, ...index]).length).toBeGreaterThan(8);
  });
});

describe("W-2382 the rest of an entry set at the entries' first edge", () => {
  const hung = (name: string, year: number): Item[] => [
    at(`${name} (${year}), ${words(44)}, in`, 50, 350),
    at("«Journal of it», v. 4, pp. 11-18.", 78),
  ];
  const lead = (name: string, year: number, end: string): Item =>
    at(`${name} (${year}), ${words(46)}${end}`, 50, 345);
  it("a publisher and its place go on after a comma (should fire)", () => {
    const got = paras([
      lead("Richards G., Palmer R.", 2010, ","),
      at("Routledge, London.", 50),
      ...hung("Rieffly B.", 2015),
      ...hung("Rosati M.", 2012),
      ...hung("Roy P.", 2019),
    ]);
    expect(got.map((p) => p.length)).toEqual([2, 2, 2, 2]);
    expect(got[0]?.[1]).toBe("Routledge, L");
  });
  it("comes to an end where the lines are no list after all (should not fire)", () => {
    const got = paras([
      lead("Richards G., Palmer R.", 2010, ","),
      at("Routledge, London.", 50),
      at(`the ${words(50)}`, 78, 350),
      at(`and ${words(50)}`, 78, 350),
    ]);
    expect(got.flat().length).toBe(4);
  });
  it("a name and its year open an entry, also after a comma (should not fire)", () => {
    const got = paras([
      ...hung("Rieffly B.", 2015),
      ...hung("Rosati M.", 2012),
      lead("Sen A.", 2001, ", Milano,"),
      ...hung("Sennett R.", 1999),
      ...hung("Sharp J.", 2005),
    ]);
    expect(got.map((p) => p[0]?.slice(0, 5))).toEqual([
      "Rieff",
      "Rosat",
      "Sen A",
      "Senne",
      "Sharp",
    ]);
  });
  it("a name with a second line opens an entry with no year (should not fire)", () => {
    const got = paras([
      ...hung("Rieffly B.", 2015),
      ...hung("Rosati M.", 2012),
      lead("Sen A.", 2001, ","),
      at(`Smith, John, ${words(44)}, in`, 50, 350),
      at("«Journal of it», v. 4, pp. 11-18.", 78),
      ...hung("Sharp J.", 2005),
    ]);
    expect(got.map((p) => p.length)).toEqual([2, 2, 1, 2, 2]);
  });
});

describe("W-2268 the document's own DOI under the last entry", () => {
  const text = (t: string) => [{ kind: "text" as const, text: t }];
  const para = (t: string) =>
    ({ kind: "paragraph", id: t, pageIndex: 1, content: text(t), lines: [] }) as unknown as Block;
  const head = {
    ...para("References"),
    kind: "heading",
    level: 1,
    navLabel: "References",
    source: "style",
    chapterStart: false,
  } as unknown as Block;
  const list = {
    kind: "list",
    id: "l",
    pageIndex: 1,
    ordered: true,
    items: [1, 2, 3].map((n) => ({
      marker: `${n}.`,
      content: text(`Roe A. A study of it. J Clin Med 200${n};4:1-9.`),
    })),
  } as unknown as Block;
  const marked = (doi: string | undefined) =>
    markReferences(
      [para("Body."), head, structuredClone(list), para("doi:10.1234/ab-6-21")],
      10,
      doi,
    ).blocks;
  it("stays a line of its own (should fire)", () => {
    expect(marked("10.1234/AB-6-21").map((b) => b.kind)).toEqual([
      "paragraph",
      "heading",
      "list",
      "paragraph",
    ]);
  });
  it("another DOI is the entry's link (should not fire)", () => {
    expect(marked("10.1234/cd-1").length).toBe(3);
    expect(marked(undefined).length).toBe(3);
  });
});
