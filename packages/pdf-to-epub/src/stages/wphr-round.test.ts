// Speech set with dashes is no list (W-2085), and an item whose second line goes back to the
// margin is whole (W-2086). A running head over the heading it names goes (W-2087). Initials
// are no list marker (W-2089).

import { describe, expect, it } from "vitest";
import { line as at, bodyText, page } from "../../test/lines.ts";
import { line as sline, para as spara, stats as sstats } from "../../test/stream.ts";
import {
  first,
  full,
  type Item,
  region,
  short,
  stack,
  stats,
  words,
} from "../../test/synthetic-lines.ts";
import type { Block, ListBlock, PageLayout } from "../types.ts";
import { detectFurniture, giveBackHeads } from "./s5-furniture.ts";
import { orderPage } from "./s6-reading-order.ts";
import { computeBookStats } from "./s7-statistics.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { speechDashes } from "./s9-speech.ts";
import { joinPages } from "./s12-joins.ts";

const zones = (items: Item[]) => ({
  pageIndex: 0,
  regions: [region(stack(items))],
  notes: [],
  continuesNote: false,
});
const layouts = (items: Item[]) =>
  [{ pageIndex: 0, regions: [region(stack(items))] }] as unknown as PageLayout[];
const texts = (items: Item[], speech: boolean) =>
  buildParagraphs(zones(items), stats(speech ? { speech } : {})).map((p) => ({
    lines: p.lines.length,
    item: p.item?.marker,
  }));
const times = (n: number, items: Item[]) => Array.from({ length: n }, () => items).flat();

// A speech of two lines, the second at the margin, then a line of telling.
const spoken: Item[] = [
  first(`— Vous ${words(50)}`),
  short("la porte de la maison?"),
  first(`Il ${words(52)}`),
  short("dans la chambre."),
];
// The same words as entries: the second line hangs under the first word.
const entries: Item[] = [
  first(`— Vous ${words(50)}`),
  { c: "la porte de la maison?", s: { x: 75 } },
];
const bare: Item[] = [first(`— la ${words(50)}`), short("la porte de la maison ;")];

describe("W-2085 speech set with dashes is no list", () => {
  it("knows a book of speech, and a book of lists (should and should not fire)", () => {
    expect(speechDashes(layouts(times(10, spoken)), stats())).toBe(true);
    expect(speechDashes(layouts(times(10, entries)), stats())).toBe(false);
    expect(speechDashes(layouts(times(10, bare)), stats())).toBe(false);
    expect(speechDashes(layouts(times(3, spoken)), stats())).toBe(false);
  });

  it("sets each speech as a whole paragraph (should fire)", () => {
    expect(texts(spoken, true)).toEqual([
      { lines: 2, item: undefined },
      { lines: 2, item: undefined },
    ]);
  });

  it("reads on over a dash inside a sentence (should fire)", () => {
    const items = [
      first(`— Vous ${words(50)}`),
      full(`— es ${words(52)}`),
      short("de la maison."),
      ...spoken,
    ];
    expect(texts(items, true).map((p) => p.lines)).toEqual([3, 2, 2]);
  });

  it("starts a paragraph in a quotation set in, which has no indent of its own (should fire)", () => {
    const inset = (c: string): Item => ({ c, s: { x: 110 } });
    const items = [inset(`Il ${words(42)} dit :`), inset(`— Vous ${words(38)}`), inset("non.")];
    expect(texts([...items, ...spoken], true).map((p) => p.lines)).toEqual([1, 2, 2, 2]);
  });

  it("starts a paragraph at the margin of a book with no indent (should fire)", () => {
    const m = { left: 50, right: 350, width: 300 };
    const items = [full(`— Vous ${words(52)}.`), full(`— Je ${words(52)}.`), short("Oui.")];
    const got = buildParagraphs(zones(items), stats({ speech: true, odd: m, even: m }));
    expect(got.map((p) => p.lines.length)).toEqual([1, 2]);
  });

  it("goes on through a second speaker inside the paragraph (should not fire)", () => {
    const items = [
      first(`— Vous ${words(50)}.`),
      full(`— Oui, dit-il, ${words(40)}`),
      short("là."),
    ];
    expect(texts(items, true)).toEqual([{ lines: 3, item: undefined }]);
  });

  it("keeps a list with hanging lines in such a book (should not fire)", () => {
    expect(texts([...entries, ...entries], true).map((p) => p.item)).toEqual(["—", "—"]);
  });
});

describe("W-2086 an item set as a paragraph is whole", () => {
  it("takes the lines at the margin (should fire)", () => {
    expect(texts([...bare, ...bare], false)).toEqual([
      { lines: 2, item: "—" },
      { lines: 2, item: "—" },
    ]);
  });

  it("leaves a line that opens with a capital, perhaps a new paragraph (should not fire)", () => {
    const items = [
      first(`• Age, gender and ${words(45)}`),
      full(`Scores ${words(50)}`),
      short("fin."),
    ];
    expect(texts(items, false)[0]).toEqual({ lines: 1, item: "•" });
  });

  it("ends where the item's line ends a sentence (should not fire)", () => {
    expect(texts([first(`— la ${words(50)}.`), full(words(55)), short("fin.")], false)[0]).toEqual({
      lines: 1,
      item: "—",
    });
  });
});

describe("W-2087 a head over the heading it names goes", () => {
  const kept = (head: string, heading: string[], size: number) => {
    const lines = [at(head, 60, 40, { size: 10 })];
    lines.push(...heading.map((t, k) => at(t, 60, 70 + 17 * k, { size })));
    for (let k = 0; k < 20; k++) lines.push(at(bodyText(0, k), 60, 120 + 14 * k));
    return detectFurniture([page(0, lines)]).pages[0]?.lines[0]?.furniture === undefined;
  };

  it("drops the head (should fire)", () => {
    expect(kept("2.6 Operators and operands", ["2.6 Operators and operands"], 14)).toBe(false);
    expect(kept("4. A new age limit for all", ["4. A new age limit", "for all"], 14)).toBe(false);
  });

  it("comes back when the heading is a picture's lettering (should not fire)", () => {
    const lines = [at("VIII. Annexes", 60, 40, { size: 10 })];
    lines.push(at("VIII. Annexes", 60, 70, { size: 14 }));
    for (let k = 0; k < 20; k++) lines.push(at(bodyText(0, k), 60, 120 + 14 * k));
    const pages = detectFurniture([page(0, lines)]).pages;
    const [head, heading] = pages[0]?.lines ?? [];
    expect(head?.furniture).toBe("running-head");
    if (heading) heading.float = "figure";
    giveBackHeads(pages);
    expect(head?.furniture).toBeUndefined();
  });

  it("leaves the book's margins as printed (W-31)", () => {
    // 95 lines end at 290 and 4 at 540: with the head, the fifth of these, the edge is 540.
    const lines = Array.from({ length: 95 }, (_, k) =>
      at(bodyText(0, k, 40), 50, 100 + 14 * k, { width: 240 }),
    );
    for (let k = 95; k < 99; k++) lines.push(at(bodyText(0, k), 50, 100 + 14 * k, { width: 490 }));
    const layout = orderPage(page(0, lines));
    const printed = orderPage(page(0, [at("Summary", 50, 40, { width: 490 }), ...lines]));
    expect(computeBookStats([layout]).odd.right).toBeCloseTo(290);
    expect(computeBookStats([layout], [printed]).odd.right).toBeCloseTo(540);
  });

  it("keeps other words, another section's number, and type of one size (should not fire)", () => {
    expect(kept("2.6 Operators and operands", ["2.6 Operators"], 14)).toBe(true);
    expect(kept("2.6 Operators and operands", ["2.7 Operators and operands"], 14)).toBe(true);
    expect(kept("2.6 Operators and operands", ["2.6 Operators and operands"], 10)).toBe(true);
  });
});

describe("W-2089 a person's initials are no list marker", () => {
  const under = (above: string, name: string) =>
    texts([full(above), full(name), { c: "fin.", s: { x: 60 } }], false).map((p) => p.item);

  it("reads on with a name under a line that ends no sentence (should fire)", () => {
    const name = `L. T. Baranskaya, E. I. Babushkina and ${words(22)}`;
    expect(under(`Edited by ${words(48)},`, name)).toEqual([undefined]);
    expect(under(words(58), `J. H. van Leeuwen ${words(40)}`)).toEqual([undefined]);
  });

  it("keeps an entry after a full stop, and an item (should not fire)", () => {
    expect(under(`${words(56)}.`, `L. T. Baranskaya, ${words(40)}`)).toContain("L.");
    expect(under(`${words(56)}:`, `L. The last of ${words(42)}`)).toContain("L.");
    expect(under(`${words(56)}:`, `C. U.S. Department ${words(40)}`)).toContain("C.");
  });
});

describe("W-1338 an item set as a paragraph runs on at the top of the next page", () => {
  const set = (later: number, next: number, open = "mail)", width?: number) => {
    const lines = [
      sline("• You give the money back to a user", 60, 500),
      sline("who writes to us (or by", later, 512, { width }),
    ];
    const content = [
      { kind: "text" as const, text: "You give the money back to a user who writes to us (or by" },
    ];
    const list = {
      kind: "list",
      id: "l0",
      pageIndex: 0,
      ordered: false,
      items: [{ marker: "•", content, lines }],
      box: { x: Math.min(60, later), y: 500, width: 280, height: 24 },
      lines,
    } as ListBlock;
    const pages: Block[][] = [
      [spara([sline("Text at the margin.", 50, 480)]), list],
      [
        spara([
          sline(/_/.test(open) ? open : `${open} within a month of the`, next, 60, { page: 1 }),
        ]),
        spara([sline("Text at the margin.", 50, 90, { page: 1 })]),
      ],
    ];
    return joinPages({
      pages: pages.map((blocks, index) => ({ index, label: String(index + 1), blocks })),
      stats: sstats(),
      targets: [],
    }).blocks.filter((b) => b.kind === "paragraph").length;
  };

  it("takes the lines at the margin into the item (should fire)", () => {
    expect(set(50, 50)).toBe(2);
  });

  it("goes on with a capital or a number after a full line only", () => {
    expect(set(50, 50, "Mail", 290)).toBe(2);
    expect(set(50, 50, "60 days", 290)).toBe(2);
    expect(set(50, 50, "Mail", 150)).toBe(3);
  });

  it("goes on at the indent of the marks, as in a list set in as a whole", () => {
    expect(set(50, 60)).toBe(2);
  });

  it("leaves a rule set in underscores (should not fire)", () => {
    expect(set(50, 50, "________", 290)).toBe(3);
  });

  it("leaves text at the margin after an item that hangs, and text set in (should not fire)", () => {
    expect(set(70, 50)).toBe(3);
    expect(set(50, 70)).toBe(3);
  });
});

describe("W-1338 a right-to-left item runs on at the top of the next page", () => {
  /** An item with its mark set in at the right, then the next page's opening; the paragraphs left. */
  const set = (last: string, o: { start?: number; end?: number; next?: string } = {}) => {
    const at = (text: string, left: number, right: number, y: number, page = 0) => ({
      ...sline(text, left, y, { width: right - left, page }),
      dir: "rtl" as const,
    });
    const lines = [
      at("- الأمر الرئاسي المؤرخ في", 60, 240, 500),
      at("المتعلق بقمع مخالفة التشريع", 60, 270, 512),
      at(last, o.start ?? 60, 270, 524),
    ];
    const list = {
      kind: "list",
      id: "l0",
      pageIndex: 0,
      ordered: false,
      items: [{ marker: "-", content: [{ kind: "text" as const, text: last }], lines }],
      box: { x: 60, y: 500, width: 210, height: 36 },
      lines,
    } as ListBlock;
    // The page's first column stands to the right of the item's.
    const first = spara([at("نص في العمود الأول من الصفحة", 300, 510, 100)]);
    const edge = o.end ?? 510;
    const pages: Block[][] = [
      [first, list],
      [
        spara([at(o.next ?? "مخالفة للتشريع والتنظيم", 300, edge, 60, 1)]),
        spara([at("نص آخر في الصفحة الثانية", 300, 510, 90, 1)]),
      ],
    ];
    return joinPages({
      pages: pages.map((blocks, index) => ({ index, label: String(index + 1), blocks })),
      stats: sstats(),
      targets: [],
    }).blocks.filter((b) => b.kind === "paragraph").length;
  };

  it("takes the lines at the right margin into the item (should fire)", () => {
    expect(set("يعد مخالفة أو محاولة")).toBe(2);
  });

  it("leaves text after an item that ends its sentence or its line (should not fire)", () => {
    expect(set("يعد مخالفة أو محاولة.")).toBe(3);
    expect(set("هل يعد مخالفة؟")).toBe(3);
    expect(set("يعد مخالفة", { start: 160 })).toBe(3);
  });

  it("leaves text set in from the right margin (should not fire)", () => {
    expect(set("يعد مخالفة أو محاولة", { end: 495 })).toBe(3);
  });

  it("leaves a numbered title on the next page out of the list (should not fire)", () => {
    const list = (id: string, page: number, marker: string, text: string, left: number) => {
      const lines = [
        { ...sline(text, left, 100, { width: 510 - left, page }), dir: "rtl" as const },
      ];
      return {
        kind: "list",
        id,
        pageIndex: page,
        ordered: true,
        items: [{ marker, content: [{ kind: "text" as const, text }], lines }],
        box: { x: left, y: 100, width: 510 - left, height: 12 },
        lines,
      } as ListBlock;
    };
    const wide = (page: number) => ({
      ...spara([{ ...sline("نص الصفحة", 60, 60, { width: 450, page }), dir: "rtl" as const }]),
    });
    const pages: Block[][] = [
      [wide(0), list("l0", 0, "3)", "صورة الوضع لدى الأهل", 200)],
      [list("l1", 1, "2.", "استنتاجات عامة", 380), wide(1)],
    ];
    const lists = joinPages({
      pages: pages.map((blocks, index) => ({ index, label: String(index + 1), blocks })),
      stats: sstats(),
      targets: [],
    }).blocks.filter((b) => b.kind === "list");
    expect(lists).toHaveLength(2);
  });
});
