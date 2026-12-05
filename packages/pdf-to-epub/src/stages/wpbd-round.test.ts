// WP-BD: magazines (W-1100 …): a display word's last letters held apart as drop caps, folios
// in the side margin, soft hyphens at line ends, decks and captions read as verse.

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line as tline, page as tpage } from "../../test/lines.ts";
import { type LineSpec, line as sline, stats as synthStats } from "../../test/synthetic-lines.ts";
import { formMarkLag } from "../extract/pdfjs.ts";
import type { Line, PageLines, PageZones, RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";

const { OPS } = pdfjs;

// ---------------------------------------------------------------------------------------------
// W-1100 (S3)

const lines = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0);
/** A big letter whose box is its whole em, as pdf.js gives it. */
const big = (text: string, x: number, baseline: number, size: number, width: number) =>
  item(text, x, baseline, { size, y: baseline - size, height: size, width });
const body = [
  item("The body text of the page, set in its own size, runs on.", 56.7, 286),
  item("A second line of the body text on the page, in that size.", 56.7, 299),
  item("A third line of the body text on the page, in that size.", 56.7, 312),
];

describe("W-1100 a display word's last letters held apart rejoin it (WP-BD)", () => {
  it("puts a title's last two letters back on it, in order (should fire)", () => {
    const got = lines([
      big("EDITORI", 40, 120, 30, 120),
      big("L", 182, 120, 30, 16),
      big("A", 160, 120, 30, 21),
      ...body,
    ]);
    expect(got.map((l) => l.text)).toContain("EDITORIAL");
    expect(got.some((l) => l.text === "A" || l.text === "L")).toBe(false);
  });

  it("puts a ligature drawn apart back on its word, with no space (should fire)", () => {
    const got = lines([big("Wassersto", 40, 120, 30, 130), big("ff", 170.5, 120, 30, 18), ...body]);
    expect(got.map((l) => l.text)).toContain("Wasserstoff");
  });

  it("leaves a letter a word space or more away from the title alone (should not fire)", () => {
    const got = lines([big("EDITORI", 40, 120, 30, 120), big("A", 190, 120, 30, 21), ...body]);
    expect(got.map((l) => l.text)).not.toContain("EDITORIA");
  });

  it("keeps the word space a space character draws before a last word set apart (should not fire)", () => {
    // a display line's last word drawn on its own, 0.15 em on, a narrow space character before it
    const got = lines([
      big("Your Raspberry", 40, 120, 30, 210),
      big(" ", 250, 120, 30, 0.25),
      big("Pi", 254.4, 120, 30, 20),
      ...body,
    ]);
    expect(got.map((l) => l.text)).toContain("Your Raspberry Pi");
  });

  it("leaves a big letter beside a title in another size alone (should not fire)", () => {
    const got = lines([big("EDITORI", 40, 120, 20, 80), big("A", 121, 120, 30, 21), ...body]);
    expect(got.map((l) => l.text)).not.toContain("EDITORIA");
  });
});

// ---------------------------------------------------------------------------------------------
// W-1101 (S5)

describe("W-1101 a folio half way down the side margin is a page number (WP-BD)", () => {
  /** 16 pages of prose at 60–330, with `side(i)` beside it. */
  const book = (side: (i: number) => Line[]) =>
    Array.from({ length: 16 }, (_, i) => {
      const text = Array.from({ length: 20 }, (_, k) =>
        tline(bodyText(i, k), 60, 80 + 14 * k, { width: 270 }),
      );
      return tpage(i, [...text, ...side(i)]);
    });
  const tagged = (pages: PageLines[], x: number) =>
    detectFurniture(pages)
      .pages.flatMap((p) => p.lines)
      .filter((l) => /^\d+$/.test(l.text) && l.box.x === x)
      .map((l) => l.furniture ?? "none");

  it("takes a number counting up with the pages in the outer margin, level with the text (should fire)", () => {
    const pages = book((i) => [tline(String(i + 3), 380, 300, { size: 7, width: 8 })]);
    expect(tagged(pages, 380)).toEqual(Array(16).fill("page-number"));
  });

  it("leaves a number that does not count with the pages (should not fire)", () => {
    const pages = book((i) => [tline(String((i * 7) % 11), 380, 300, { size: 7, width: 8 })]);
    expect(tagged(pages, 380)).toEqual(Array(16).fill("none"));
  });

  it("leaves a number inside the text's span, between its lines (should not fire)", () => {
    const pages = book((i) => [tline(String(i + 3), 200, 351, { size: 7, width: 8 })]);
    expect(tagged(pages, 200)).toEqual(Array(16).fill("none"));
  });

  it("leaves a column of page references beside the text, though one of them counts (should not fire)", () => {
    // a table of cases: right-aligned page references; the third one happens to count up
    const pages = book((i) => [
      tline(String(40 + 9 * i), 380, 108, { size: 7, width: 8 }),
      tline(String(i + 3), 380, 206, { size: 7, width: 8 }),
      tline(String(200 + 13 * i), 380, 304, { size: 7, width: 8 }),
    ]);
    expect(tagged(pages, 380)).toEqual(Array(48).fill("none"));
  });
});

// ---------------------------------------------------------------------------------------------
// W-1102 (extraction)

describe("W-1102 a soft hyphen that ends its line is a visible hyphen (WP-BD)", () => {
  const g = (unicode: string, width: number) => ({ unicode, width, isSpace: false });
  const word = (w: string) => [...w].map((c) => g(c, 500));
  // "Verord" then a soft hyphen drawn 333 wide, then the next line "nung (KI-VO)." below it.
  const ops = (mark: string, after: unknown[] = []) => ({
    fnArray: [
      OPS.beginText,
      OPS.setFont,
      OPS.setTextMatrix,
      OPS.showText,
      OPS.moveText,
      OPS.showText,
    ],
    argsArray: [
      null,
      ["f1", 20],
      [[1, 0, 0, 1, 50, 500]],
      [[...word("Verord"), g(mark, 333), ...after]],
      [0, -24],
      [word("nung")],
    ],
  });
  // As pdf.js gives them: the soft hyphen left out of the first item.
  const items = () =>
    [
      { str: "Verord", transform: [20, 0, 0, 20, 50, 500], width: 60 },
      { str: "nung", transform: [20, 0, 0, 20, 50, 476], width: 40 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
  const strs = (list: Parameters<typeof formMarkLag>[2]) =>
    list.map((e) => (e as { str: string }).str);

  it("ends the item before it with a hyphen (should fire)", () => {
    const out = formMarkLag(pdfjs, ops("­"), items());
    expect(strs(out)).toEqual(["Verord-", "nung"]);
    expect(((out[0] as { width: number }).width as number).toFixed(2)).toBe("66.66");
  });

  it("adds nothing when the soft hyphen is drawn with no width (should not fire)", () => {
    const o = ops("­");
    ((o.argsArray[3] as unknown[][])[0] as unknown[])[6] = g("­", 0);
    expect(strs(formMarkLag(pdfjs, o, items()))).toEqual(["Verord", "nung"]);
  });

  it("adds nothing when a letter follows the soft hyphen on its line (should not fire)", () => {
    const out = formMarkLag(pdfjs, ops("­", [g("x", 500)]), items());
    expect(strs(out)[0]).toBe("Verord");
  });

  it("adds nothing when the soft hyphen is the word space before the next word on its line (should not fire)", () => {
    // each word drawn on its own, a soft hyphen standing for the space, then a move along the line
    const o = ops("­");
    o.argsArray[4] = [66.66, 0];
    const list = [
      { str: "Verord", transform: [20, 0, 0, 20, 50, 500], width: 60 },
      { str: "nung", transform: [20, 0, 0, 20, 116.66, 500], width: 40 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    expect(strs(formMarkLag(pdfjs, o, list))).toEqual(["Verord", "nung"]);
  });
});

// ---------------------------------------------------------------------------------------------
// W-1103 (S9)

const regionOf = (ls: Line[]) => {
  const x = Math.min(...ls.map((l) => l.box.x));
  const y = Math.min(...ls.map((l) => l.box.y));
  const r = Math.max(...ls.map((l) => l.box.x + l.box.width));
  const b = Math.max(...ls.map((l) => l.box.y + l.box.height));
  return {
    pageIndex: 0,
    kind: "column" as const,
    band: 0,
    column: 0,
    box: { x, y, width: r - x, height: b - y },
    lines: ls,
  };
};
type Row = [string, LineSpec];
const kinds = (rows: Row[]) => {
  const ls = rows.map(([c, s], i) => sline(c, { y: 100 + 12 * i, ...s }));
  const zones: PageZones = {
    pageIndex: 0,
    regions: [regionOf(ls)],
    notes: [],
    continuesNote: false,
  };
  return buildParagraphs(zones, synthStats()).map((p) => p.kind);
};

describe("W-1103 a deck or caption wrapped to its own measure is no verse (WP-BD)", () => {
  // The column runs to 350; each box is set narrower, its widest line at 250 or less.
  it("reads a deck whose sentence runs on into a lower-case line as prose (should fire)", () => {
    const deck: Row[] = [
      ["If found early, the outlook for the disease is good.", { right: 236 }],
      ["A new scanner is meant to speed up the work and", { right: 250 }],
      ["make the diagnosis better in the future.", { right: 200 }],
    ];
    expect(kinds(deck)).not.toContain("verse");
  });

  it("keeps a stanza that breaks where it had room as verse (should not fire)", () => {
    const stanza: Row[] = [
      ["so much depends", { right: 120 }],
      ["upon a red wheel barrow glazed with rain", { right: 250 }],
      ["beside the white chickens.", { right: 170 }],
    ];
    expect(kinds(stanza)).toEqual(["verse"]);
  });

  it("keeps a stanza with a capital after a line that ends in a comma (should not fire)", () => {
    const stanza: Row[] = [
      ["Remove from us all the barriers", { right: 205 }],
      ["that separate us from You,", { right: 180 }],
      ["Our father in heaven.", { right: 155 }],
      ["Save us from stumbling in our path,", { right: 210 }],
      ["Keep us from going astray.", { right: 180 }],
    ];
    expect(kinds(stanza)).toEqual(["verse"]);
  });

  it("keeps an address block of short lines line by line (should not fire)", () => {
    const address: Row[] = [
      ["Northern Science Press", { right: 205 }],
      ["Harbour Road 6", { right: 186 }],
      ["10099 Berlin, Germany", { right: 201 }],
      ["northern-press.org", { right: 175 }],
    ];
    expect(kinds(address)).toEqual(["verse"]);
  });

  it("keeps equations set one to a line line by line (should not fire)", () => {
    const equations: Row[] = [
      // indices run into their letters: each line holds many "words" of two letters or more
      ["tbt = ytT + ptCo yCo − ctT − xtT − GtT", { right: 230 }],
      ["pt gdpt = ytT + ptS ytS + ptC ytC + ptCo yCo", { right: 246 }],
      ["rert = 1/pt", { right: 112 }],
    ];
    expect(kinds(equations)).toEqual(["verse"]);
  });
});
