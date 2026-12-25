import { describe, expect, it } from "vitest";
import { candidate, line, para, stats } from "../../test/stream.ts";
import type { Block, HeadingBlock, OutlineEntry } from "../types.ts";
import { inlinesText, type NavEntry, settleHeadings } from "./s14-headings.ts";
import { linkContents, promoteHeadings } from "./s16-contents.ts";

const body = (page: number, y = 200, text = "Some ordinary words of the body text run on.") =>
  para([
    line(text, 50, y, { page, width: 300 }),
    line("and more of them here.", 50, y + 12, { page }),
  ]);
const head = (text: string, page: number, y = 100, size = 14, bold = false) =>
  candidate([line(text, 50, y, { page, size, bold })]);
const entry = (
  title: string,
  pageIndex: number,
  y?: number,
  children: OutlineEntry[] = [],
): OutlineEntry => ({ title, target: { pageIndex, y }, children });
const run = (blocks: Block[], outline: OutlineEntry[] = []) =>
  settleHeadings({ blocks, outline, outlineUsable: outline.length > 0, stats: stats() });
const heads = (blocks: Block[]) =>
  blocks.flatMap((b) =>
    b.kind === "heading" ? [[(b as HeadingBlock).level, inlinesText(b.content)]] : [],
  );
const flat = (nav: NavEntry[], depth = 1): [number, string, string][] =>
  nav.flatMap((e) => [[depth, e.label, e.target], ...flat(e.children, depth + 1)] as never);

describe("an outline entry with the wrong page (W-2010)", () => {
  const book = () => {
    const mines = head("The Copper Mines", 9);
    return {
      mines,
      blocks: [
        head("The Harbour", 2),
        body(2),
        body(4),
        head("The Old Railway", 6),
        body(6),
        mines,
        body(9),
      ],
    };
  };
  const outline = (title = "The Copper Mines") => [
    entry("The Harbour", 2, 90),
    entry(title, 4, 190),
    entry("The Old Railway", 6, 90),
  ];

  it("opens on the one heading that is its title", () => {
    const { mines, blocks } = book();
    const r = run(blocks, outline());
    expect(flat(r.nav).find((e) => e[1] === "The Copper Mines")?.[2]).toBe(mines.id);
    expect(r.blocks.find((b) => b.id === mines.id)?.kind).toBe("heading");
  });

  it("stays where it points when the title is printed there or twice elsewhere", () => {
    const { mines, blocks } = book();
    const said = blocks.with(2, body(4, 200, "We now come to The Copper Mines of the north."));
    const opens = (b: Block[]) =>
      flat(run(b, outline()).nav).filter((e) => e[1] === "The Copper Mines" && e[2] !== mines.id);
    expect(opens(blocks)).toHaveLength(0);
    expect(opens(said)).toHaveLength(1);
    const again = [...blocks, head("The Copper Mines", 12), body(12)];
    expect(opens(again).length).toBeGreaterThan(0);
  });

  it("is a heading of the level its style has, not one deeper where the outline nests it", () => {
    const { mines, blocks } = book();
    const r = run(
      [...blocks, head("Sources", 12), body(12)],
      [
        entry("The Harbour", 2, 90),
        entry("The Old Railway", 6, 90, [
          entry("The Copper Mines", 4, 190, [entry("Sources", 12, 90)]),
        ]),
      ],
    );
    expect(r.blocks.find((b) => b.id === mines.id)).toMatchObject({ kind: "heading", level: 1 });
    expect(flat(r.nav).map((e) => [e[0], e[1]])).toEqual([
      [1, "The Harbour"],
      [1, "The Old Railway"],
      [1, "The Copper Mines"],
      [2, "Sources"],
    ]);
  });

  it("takes the large heading, not the running header with the same words", () => {
    const small = head("The Harbour at Night", 3, 30, 7);
    const large = head("The Harbour at Night", 3, 100, 18);
    const r = run(
      [head("The Coast", 1), body(1), small, large, body(3)],
      [entry("The Coast", 1, 90), entry("The Harbour at Night", 3)],
    );
    expect(flat(r.nav).map((e) => e[2])).toContain(large.id);
    expect(flat(r.nav).map((e) => e[2])).not.toContain(small.id);
  });
});

describe("a title its page prints twice (W-2010)", () => {
  const page = (first: string, second: string) => {
    const before = body(1);
    const small = head(first, 3, 30, 7);
    const large = head(second, 3, 100, 18);
    const blocks = [head("The Coast", 1), before, small, large, body(3)];
    const r = run(blocks, [entry("The Coast", 1, 90), entry(second, 3)]);
    return { r, small, large, ids: r.blocks.map((b) => b.id), before };
  };

  it("is said once, by the heading, which starts the chapter", () => {
    for (const [first, second] of [
      ["The Harbour at Night", "The Harbour at Night"],
      ["The Harbour at Night", "2 | The Harbour at Night"],
    ] as const) {
      const { r, small, large, ids, before } = page(first, second);
      expect(r.twice.map((b) => b.id)).toEqual([small.id]);
      expect(ids.indexOf(large.id)).toBe(ids.indexOf(before.id) + 1);
      expect(r.chapterStarts).toContain(large.id);
    }
  });

  it("is said once though a raised letter of the heading is lost to its line (W-2140)", () => {
    // Three heads of the running header's style make it a level the outline leaves out (W-2012).
    const sub = (t: string, p: number) => [head(t, p, 300, 12, true), body(p, 330)];
    const small = head("2.4 Working with XeLATEX and PDF", 3, 30, 12, true);
    const large = head("2.4 Working with XeLTEX and PDF", 3, 100, 18);
    const blocks = [
      head("The Coast", 1, 100, 18),
      body(1),
      ...["Boats", "Nets", "Ropes"].flatMap((t, i) => sub(t, i + 1)),
      small,
      large,
      body(3, 400),
    ];
    const r = run(blocks, [
      entry("The Coast", 1, 90),
      entry("2.4 Working with XeLTEX and PDF", 3, 95),
    ]);
    expect(heads(r.blocks).map((h) => h[1])).toContain("Boats");
    expect(r.twice.map((b) => b.id)).toEqual([small.id]);
    expect(heads(r.blocks).filter((h) => String(h[1]).startsWith("2.4"))).toHaveLength(1);
  });

  it("keeps a numbered head over one with another number (W-2140)", () => {
    const { r, ids, small } = page("2.4 The Harbour at Night", "2.5 The Harbour at Night");
    expect(r.twice.map((b) => b.id).concat(ids)).toContain(small.id);
    expect(r.twice).toEqual([]);
  });

  it("keeps a number that only the first has, below the heading", () => {
    const { r, small, large, ids } = page("2 | The Harbour at Night", "The Harbour at Night");
    expect(r.twice).toEqual([]);
    expect(ids).toContain(large.id);
    expect(ids).toContain(small.id);
    expect(ids[ids.indexOf(small.id) - 1] === large.id || r.chapterStarts.includes(small.id)).toBe(
      true,
    );
  });

  it("leaves another title above it alone", () => {
    const { r, small, ids } = page("The Harbour", "The Harbour at Night");
    expect(r.twice).toEqual([]);
    expect(ids).toContain(small.id);
  });
});

describe("a name nobody wrote in the outline (W-2011)", () => {
  const blocks = (more = "") => [
    head("The Harbour", 1),
    body(1, 200, `Some ordinary words of the body text run on ${more}`),
    head("The Old Railway", 3),
    body(3),
  ];
  const labels = (name: string, more?: string) =>
    flat(
      run(blocks(more), [
        entry("The Harbour", 1, 90),
        entry(name, 1, 190, [entry("The Old Railway", 3, 90)]),
      ]).nav,
    ).map((e) => e[1]);

  it("goes, and what stands under it moves up", () => {
    for (const name of ["_GoBack", "_heading=h.30j0zll", "title_link", "Slide Number 11"])
      expect(labels(name)).toEqual(["The Harbour", "The Old Railway"]);
  });

  it("stays where the book prints it", () => {
    expect(labels("title_link", "title_link")).toContain("title_link");
  });
});

describe("a level the outline leaves out (W-2012)", () => {
  const outline = [entry("The Harbour", 1, 90), entry("The Old Railway", 5, 90)];
  const book = (subs: string[], after: (page: number) => Block = (p) => body(p, 330)) => [
    head("The Harbour", 1, 100, 18),
    body(1),
    ...subs.slice(0, 2).flatMap((t, i) => [head(t, i + 2, 300, 12, true), after(i + 2)]),
    head("The Old Railway", 5, 100, 18),
    body(5),
    ...subs.slice(2).flatMap((t, i) => [head(t, i + 6, 300, 12, true), after(i + 6)]),
  ];

  it("makes the printed heads below its levels headings, on the page they stand on", () => {
    const r = run(book(["Ships and crews", "The quay wall", "Rails", "Signals by night"]), outline);
    expect(heads(r.blocks)).toEqual([
      [1, "The Harbour"],
      [2, "Ships and crews"],
      [2, "The quay wall"],
      [1, "The Old Railway"],
      [2, "Rails"],
      [2, "Signals by night"],
    ]);
    expect(flat(r.nav).map((e) => [e[0], e[1]])).toContainEqual([2, "The quay wall"]);
    const starts = r.blocks.filter((b) => r.chapterStarts.includes(b.id));
    expect(heads(starts)).toEqual([
      [1, "The Harbour"],
      [1, "The Old Railway"],
    ]);
  });

  it("leaves labels over no text, labels that repeat and lone lines alone", () => {
    const names = ["Ships and crews", "The quay wall", "Rails", "Signals by night"];
    const short = (p: number) => para([line("Yes or no", 50, 330, { page: p })]);
    expect(heads(run(book(names, short), outline).blocks)).toHaveLength(2);
    expect(heads(run(book(["Answer", "Answer", "Answer", "Answer"]), outline).blocks)).toHaveLength(
      2,
    );
    expect(heads(run(book(names.slice(0, 2)), outline).blocks)).toHaveLength(2);
  });

  it("leaves words lifted out of the text, one label's fields and cut lines alone", () => {
    const plain = (subs: string[], after?: (p: number) => Block) =>
      expect(heads(run(book(subs, after), outline).blocks)).toHaveLength(2);
    const said = [
      "The ships came home in autumn",
      "Nobody had seen the quay wall",
      "Rails were laid by the crews",
      "Signals were lit by night",
    ];
    plain(said, (p) => body(p, 330, `${said[p < 4 ? p - 2 : p - 4]} and more ordinary words.`));
    plain(["Source: Ships", "Source: Crews", "Source: Rails", "Source: Signals"]);
    plain([
      "Ships and mer-",
      "The quay wall and its foun-",
      "Rails for the rail-",
      "Signals by mid-",
    ]);
  });

  it("leaves the first line of a bold sentence that runs on into its paragraph alone", () => {
    const names = ["Ships and crews", "The quay wall", "Rails", "Signals by night"];
    const at = { page: 9, size: 12, bold: true };
    const lead = line("Low tide. ", 50, 330, { ...at, width: 50 });
    const rest = line("The body text runs on over the whole line.", 100, 330, at);
    const first = {
      ...lead,
      runs: [...lead.runs, ...rest.runs.map((r) => ({ ...r, font: "f2" }))],
      text: lead.text + rest.text,
      box: { ...lead.box, width: 300 },
    };
    const text = para([first, line("and more of the ordinary words are here.", 50, 344, at)]);
    const last = (width: number) =>
      candidate([line("The harbour wall was seen at", 50, 316, { ...at, width })]);
    const found = (width: number) =>
      heads(run([...book(names), last(width), text], outline).blocks).length;
    // With room for the next word on its line, it is a head over a paragraph with a bold lead.
    expect(found(200)).toBe(7);
    expect(found(295)).toBe(6);
  });

  it("leaves formulas, heads of a table's columns and labels of a drawing alone", () => {
    const names = ["Ships and crews", "The quay wall", "Rails", "Signals by night"];
    const own = { page: 9, size: 12, bold: true };
    const added = (...blocks: Block[]) =>
      heads(run([...book(names), ...blocks], outline).blocks).length - 6;
    const top = (text: string, x = 50) => candidate([line(text, x, 300, own)]);
    const spread = () => {
      const [a, b] = [line("Kind of ship", 50, 300, own), line("Usual load", 250, 300, own)];
      const box = { ...a.box, width: 260 };
      return candidate([{ ...a, runs: [...a.runs, ...b.runs], text: `${a.text} ${b.text}`, box }]);
    };
    expect(added(top("Growth of trade"), body(9, 316))).toBe(1);
    expect(added(top("Growth of trade = ships + rails"), body(9, 316))).toBe(0);
    // Words far apart are a title and its label where the text starts right below them.
    expect(added(spread(), body(9, 316))).toBe(1);
    expect(added(spread(), body(9, 400))).toBe(0);
    const [cell, next] = [line("Barge", 50, 316, { page: 9 }), line("Coal", 250, 316, { page: 9 })];
    const row = para([{ ...cell, runs: [...cell.runs, ...next.runs], text: "Barge Coal" }]);
    expect(added(spread(), row)).toBe(0);
    // Two columns of the page may open with a head each; three pieces in a row are cells.
    expect(added(top("Kind"), body(9, 316), top("Load", 200), body(9, 316))).toBe(2);
    expect(
      added(
        top("Kind"),
        body(9, 316),
        top("Load", 200),
        body(9, 316),
        top("Port", 350),
        body(9, 316),
      ),
    ).toBe(0);
  });

  it("leaves a contents page's lines alone", () => {
    const listed = [
      entry("The Harbour Town", 3, 90),
      entry("The Old Railway", 5, 90),
      entry("The Copper Mines", 7, 90),
    ];
    const contents = para(
      ["The Harbour Town 3", "The Old Railway 5", "The Copper Mines 7"].map((t, i) =>
        line(t, 50, 300 + 12 * i, { page: 2, width: 300 }),
      ),
    );
    const r = run(
      [
        head("Foreword by the editors", 1, 100, 18),
        body(1),
        head("Articles", 2, 250, 12, true),
        contents,
        ...listed.flatMap((e, i) => [
          head(e.title, 3 + 2 * i, 100, 18),
          body(3 + 2 * i),
          head(["Ships and crews", "Rails", "Shafts"][i] as string, 3 + 2 * i, 300, 12, true),
          body(3 + 2 * i, 330),
        ]),
      ],
      [entry("Foreword by the editors", 1, 90), ...listed],
    );
    expect(heads(r.blocks).map((h) => h[1])).toContain("Ships and crews");
    expect(heads(r.blocks).map((h) => h[1])).not.toContain("Articles");
  });
});

describe("the printed contents and the heads the outline leaves out (W-2012)", () => {
  const h = (id: string, level: number) =>
    ({ ...head(id, 1), kind: "heading", id, level }) as Block;
  const leaf = (target: string, level: number, children: NavEntry[] = []): NavEntry => ({
    label: target,
    target,
    level,
    children,
  });
  const levels = (blocks: Block[]) =>
    blocks.map((b) => (b.kind === "heading" ? `${b.id} ${b.level}` : b.kind));

  it("levels and lists those it names, and keeps the others below them", () => {
    const blocks = [h("A", 1), h("A.I", 5), h("a note", 6), h("A.II", 5), h("B", 1), h("other", 3)];
    const nav = [leaf("A", 1), leaf("B", 1, [leaf("other", 2)])];
    const made = promoteHeadings(
      blocks,
      new Map([
        ["A.I", 2],
        ["A.II", 2],
      ]),
      nav,
      new Map(["A", "A.I", "A.II", "B"].map((t, i) => [t, i])),
      new Set(["A.I", "a note", "A.II", "other"]),
    );
    expect(levels(made.blocks)).toEqual(["A 1", "A.I 2", "a note 3", "A.II 2", "B 1", "other 3"]);
    expect(flat(made.nav).map((e) => [e[0], e[2]])).toEqual([
      [1, "A"],
      [2, "A.I"],
      [2, "A.II"],
      [1, "B"],
      [2, "other"],
    ]);
  });

  it("lists an entry the contents names, though such a head stands in its way", () => {
    const text = { ...para([line("A.2", 50, 100, { page: 1 })]), id: "A.2" };
    const made = promoteHeadings(
      [h("A", 1), h("A.1", 2), text, h("aside", 3)],
      new Map([["A.2", 2]]),
      [leaf("A", 1, [leaf("A.1", 2, [leaf("aside", 3)])])],
      new Map(["A", "A.1", "A.2"].map((t, i) => [t, i])),
      new Set(["aside"]),
    );
    expect(made.refused.size).toBe(0);
    expect(flat(made.nav).map((e) => [e[0], e[2]])).toEqual([
      [1, "A"],
      [2, "A.1"],
      [2, "A.2"],
      [3, "aside"],
    ]);
  });

  it("do not make a contents page of a list whose other entries find nothing", () => {
    const names = ["The scoring scale", "Rainfall by year", "Losses by region"];
    const rows = names.map((text, i) => {
      const l = line(text, 50, 100 + 20 * i, { page: 1 });
      return {
        pageIndex: 1,
        text,
        number: `${7 + i}`,
        entry: true,
        box: l.box,
        lines: [l],
        links: [],
      };
    });
    const ref = { id: "s", pageIndex: 7, text: names[0] as string, level: 3 };
    const linked = (more: object) =>
      linkContents({ pages: [1], rows }, [{ ...ref, ...more }], { pageForNumber: Number });
    expect(linked({ candidate: "heading-like" }).notContents).toBe(true);
    expect(linked({}).notContents).toBeUndefined();
  });
});

describe("a number missing between numbered headings (W-2013)", () => {
  const book = (third: Block) => [
    head("1 Copying by hand", 1, 100, 14),
    body(1),
    head("2 Copying by press", 2, 100, 14),
    body(2),
    third,
    body(3),
    head("4 Copying at home", 4, 100, 14),
    body(4),
  ];
  const plain = (text: string, size = 14) => para([line(text, 50, 100, { page: 3, size })]);

  it("is the heading the line with that number holds", () => {
    const r = run(book(plain("3 Copying in quantity")));
    expect(heads(r.blocks).map((h) => h[1])).toContain("3 Copying in quantity");
    expect(new Set(heads(r.blocks).map((h) => h[0])).size).toBe(1);
    expect(flat(r.nav).map((e) => e[1])).toEqual([
      "1 Copying by hand",
      "2 Copying by press",
      "3 Copying in quantity",
      "4 Copying at home",
    ]);
  });

  it("is not a line of body text, a sentence or one of two such lines", () => {
    for (const p of [plain("3 copies were left", 10), plain("3 Copies were left on the table.")])
      expect(heads(run(book(p)).blocks)).toHaveLength(3);
    const twice = book(plain("3 Copying in quantity"));
    twice.splice(5, 0, para([line("3 Copies sold", 50, 150, { page: 3, size: 14 })]));
    expect(heads(run(twice).blocks)).toHaveLength(3);
  });
});
