import { describe, expect, it } from "vitest";
import type { Block, Line, ParagraphBlock } from "../types.ts";
import { settleHeadings } from "./s14-headings.ts";
import { missedHeads } from "./s14-missed-heads.ts";

const line = (text: string, y: number, size: number, bold: boolean): Line =>
  ({
    pageIndex: 7,
    text,
    size,
    baseline: y,
    box: { x: 50, y, width: text.length * 5, height: size },
    runs: [
      {
        text,
        font: bold ? "FB" : "F",
        size,
        x: 50,
        width: text.length * 5,
        style: { bold, italic: false, mono: false, serif: true, smallCaps: false },
      },
    ],
  }) as unknown as Line;

let n = 0;
const para = (text: string, size = 10, bold = false): ParagraphBlock => {
  n++;
  return {
    kind: "paragraph",
    id: `b${n}`,
    pageIndex: 7,
    lines: [line(text, 14 * n, size, bold)],
    content: [{ kind: "text", text }],
  };
};
const mark = (text: string, size = 10): ParagraphBlock => ({
  ...para(text, size, true),
  className: "heading-like",
});
const head = (text: string, level = 1, size = 16): Block => ({
  ...para(text, size, true),
  align: undefined,
  className: undefined,
  kind: "heading",
  level,
  navLabel: text,
  chapterStart: false,
  source: "outline",
});
const prose = () =>
  para("The samples were taken in the morning and kept cold until the evening of that day.");
const heads = (blocks: Block[]) =>
  blocks.flatMap((b) => (b.kind === "heading" ? [`${b.level} ${b.navLabel}`] : []));
const run = (blocks: Block[]) => {
  const rules: Record<string, number> = {};
  const nav = blocks.flatMap((b, order) =>
    b.kind === "heading" ? [{ label: b.navLabel, target: b.id, depth: b.level, order }] : [],
  );
  const out = missedHeads(blocks, nav, 10, { inText: new Set() }, (r, k = 1) => {
    rules[r] = (rules[r] ?? 0) + k;
  });
  return { heads: heads(blocks), nav: out.map((e) => `${e.depth} ${e.label}`), rules };
};

it("leaves the levels a book had, and sets a new head like the ones beside it", () => {
  const blocks = [head("Rivers"), mark("Summary"), prose(), head("Banks", 3), prose()];
  run(blocks);
  expect(blocks.flatMap((b) => (b.kind === "heading" ? [b.level] : []))).toEqual([1, 3, 3]);
});

it("marks a head whose text looked like none", () => {
  const bold = { ...mark("Notes"), className: "bold" } as Block;
  const blocks = [head("Rivers"), prose(), bold, prose(), mark("Conclusion"), prose()];
  run(blocks);
  const was = blocks.flatMap((b) => (b.kind === "heading" ? [b.wasText] : []));
  expect(was).toEqual([undefined, true, undefined]);
});

describe("W-2270 sections known by their names", () => {
  it("stand below each chapter, in the contents too", () => {
    const r = run([
      ...[head("On rivers"), mark("Abstract"), prose(), mark("Conclusion"), prose()],
      ...[head("On lakes"), mark("Abstract"), prose(), mark("Conclusion"), prose()],
    ]);
    const want = ["1 On rivers", "2 Abstract", "2 Conclusion", "1 On lakes", "2 Abstract"];
    expect(r.heads).toEqual([...want, "2 Conclusion"]);
    expect(r.nav).toEqual(r.heads);
    expect(r.rules["W-2270"]).toBe(4);
  });

  it("take the level of a heading set like them", () => {
    const r = run([
      head("Title"),
      head("Methods used", 2, 12),
      prose(),
      mark("Notes", 12),
      prose(),
    ]);
    expect(r.heads.at(-1)).toBe("2 Notes");
  });

  it("end the article, not the numbered section before them, and go in no other one", () => {
    const r = run([
      ...[head("On rivers"), head("3.4 Banks", 2, 14), head("3.4.2 Sand", 3, 12), prose()],
      ...[mark("References"), para("Smith, A. (2001). On the sand of rivers.")],
      ...[head("On lakes"), head("1. Introduction", 2, 14), prose(), mark("Abstract"), prose()],
    ]);
    expect(r.heads.filter((h) => /Ref|Abs/.test(h))).toEqual(["2 References", "2 Abstract"]);
  });

  it("are no labels with a colon and no rows of a list of tables", () => {
    const row = "Table 1. The samples that were taken from the river in the morning ........ 20";
    const blocks = [head("Rivers"), mark("Notes:"), prose(), mark("Introduction"), para(row)];
    expect(run(blocks).heads).toEqual(["1 Rivers"]);
  });

  it("are none in running text, over no text, cut in two or under their own name", () => {
    const blocks = [
      ...[head("Introduction"), prose(), mark("INTRODUCTION"), prose()],
      ...[para("Conclusion"), prose()],
      ...[mark("Summary"), mark("Table of the lakes")],
      ...[
        mark("Discussion"),
        para("of the samples that were taken in the morning and kept until then"),
      ],
    ];
    expect(run(blocks).heads).toEqual(["1 Introduction"]);
  });
});

describe("W-2271 numbered sections", () => {
  it("stand below the chapter whose number is not printed with them", () => {
    const r = run([
      ...[head("Chapter Two"), prose(), mark("2.1 The rivers"), prose(), mark("2.1.1 Their banks")],
      ...[prose(), mark("2.2 The lakes"), prose()],
    ]);
    expect(r.heads).toEqual([
      "1 Chapter Two",
      "2 2.1 The rivers",
      "3 2.1.1 Their banks",
      "2 2.2 The lakes",
    ]);
    expect(r.nav).toEqual(r.heads);
  });

  it("move the subsections that were headings already below them", () => {
    const r = run([
      ...[head("Chapter Two"), mark("2.1 The rivers"), prose(), head("2.1.1 Their banks", 2, 12)],
      ...[prose(), mark("2.2 The lakes"), prose()],
    ]);
    expect(r.heads.slice(1, 3)).toEqual(["2 2.1 The rivers", "3 2.1.1 Their banks"]);
    expect(r.nav).toEqual(r.heads);
  });

  it("have no parent in an earlier chapter that was numbered like them", () => {
    const annex = [head("Annex"), head("X 2. The lakes", 2, 12), mark("2.1 Small ones"), prose()];
    const r = run([head("2 Rivers"), prose(), ...annex, mark("2.2 Large ones"), prose()]);
    expect(r.heads.slice(-2)).toEqual(["3 2.1 Small ones", "3 2.2 Large ones"]);
  });

  it("stand beside the one before though that was a heading on the chapter's level", () => {
    const r = run([
      ...[head("Terms"), mark("2.1.1 Parts"), prose(), mark("2.1.2 Weight"), prose()],
      ...[head("2.1.3 Speed"), prose(), mark("2.1.4 Life"), prose()],
    ]);
    const levels = r.heads.map((h) => h[0]);
    expect(new Set(levels.slice(1)).size).toBe(1);
  });

  it("need a heading and a run in the style of the text", () => {
    const deep = () => [
      para("3.1.1 The first bank"),
      prose(),
      para("3.1.2 The second bank"),
      prose(),
    ];
    expect(run([head("3 Rivers"), head("3.1 Banks", 2, 12), ...deep()]).heads.slice(2)).toEqual([
      "3 3.1.1 The first bank",
      "3 3.1.2 The second bank",
    ]);
    expect(run([head("Rivers"), ...deep()]).heads).toEqual(["1 Rivers"]);
    expect(run([head("3.1 Banks"), para("3.1.4 One bank"), prose()]).heads).toHaveLength(1);
  });

  it("are none where the numbers count paragraphs, or in a list of contents", () => {
    const long = (k: number) =>
      para(
        `2.${k} The inquiry heard that the samples were kept cold until the evening of that day.`,
      );
    const counted = [
      head("Two"),
      long(1),
      mark("2.2 She said"),
      prose(),
      mark("2.3 He said"),
      prose(),
    ];
    expect(run([...counted, long(4), long(5)]).heads).toEqual(["1 Two"]);
    const listed = [mark("1.1 The rivers"), mark("1.2 The lakes"), mark("1.3 The seas"), prose()];
    expect(run([head("Contents"), ...listed.slice(0, 3)]).heads).toEqual(["1 Contents"]);
    expect(
      run([head("One"), head("1.1 The rivers", 2), ...listed.slice(0, 1), prose()]).heads,
    ).toEqual(["1 One", "2 1.1 The rivers"]);
  });

  it("take their own subsections down with them", () => {
    const r = run([
      ...[head("Tests"), mark("4.3.1 Packing"), prose(), mark("4.3.2 Release"), prose()],
      ...[head("4.3.3 Drops"), head("4.3.3.1 Direct drops"), prose()],
    ]);
    const levels = r.heads.map((h) => Number(h[0]));
    expect(levels[3]).toBe(levels[2]);
    expect(levels[4]).toBe((levels[3] as number) + 1);
  });

  it("take a head without a number among them down too", () => {
    const r = run([
      ...[head("Peace"), mark("5.1 Aims"), prose(), mark("5.2 Missions"), prose()],
      ...[head("5.2.1 North", 2), prose(), mark("5.2.2 South"), prose()],
      ...[head("The joint force", 2), prose(), head("5.2.3 East", 2), prose()],
      ...[head("Thanks to all", 2), prose()],
    ]);
    const levels = r.heads.map((h) => Number(h[0]));
    expect(levels).toEqual([1, 2, 2, 3, 3, 3, 3, 2]);
  });

  it("leave alone the numbers of an appendix that start again", () => {
    const r = run([
      ...[head("Review"), head("1.1 Aims", 2), prose(), mark("1.2 Costs"), prose()],
      ...[head("1.3 Risks", 2), prose(), head("Appendix", 2), head("1.1 Details", 3), prose()],
    ]);
    expect(r.heads.slice(-2)).toEqual(["2 Appendix", "3 1.1 Details"]);
  });
});

it("runs with an outline that names the chapter only", () => {
  const blocks = [head("Rivers"), prose(), mark("Notes"), prose()];
  const stats = { bodySize: 10, linePitch: 12, paraPitch: 12 };
  const outline = [{ title: "Rivers", target: { pageIndex: 7 }, children: [] }];
  const r = settleHeadings({ blocks, outline, outlineUsable: true, stats });
  expect(r.rules["W-2270"]).toBe(1);
});

it("keeps the head of a paragraph below a section found over it", () => {
  const runIn = { ...head("Cold samples.", 3, 10), className: "run-in" } as Block;
  const r = run([head("Rivers"), prose(), mark("Summary"), prose(), runIn, prose()]);
  expect(r.nav).toEqual(["1 Rivers", "2 Summary", "3 Cold samples."]);
});

describe("W-2278 capitals set like the headings", () => {
  const known = () => ["RIVERS", "BANKS", "FLOODS"].flatMap((t) => [head(t, 2), prose()]);
  const caps = (text: string, size = 16) => mark(text, size);

  it("are a heading beside them", () => {
    const r = run([head("Water"), ...known(), caps("SPRINGS"), prose()]);
    expect(r.heads.slice(-1)).toEqual(["2 SPRINGS"]);
    expect(r.nav.slice(-1)).toEqual(["2 SPRINGS"]);
    expect(r.rules).toEqual({ "W-2278": 1 });
  });

  it("are none in another size, twice in the book, or over no text of their own", () => {
    const none = (...blocks: Block[]) =>
      expect(run([head("Water"), ...known(), ...blocks]).rules).toEqual({});
    none(caps("SPRINGS", 12), prose());
    none(caps("NOTE"), prose(), caps("NOTE"), prose());
    none(caps("ADA LAKE"), caps("UGO RIVA"));
    none(caps("SPRINGS:"), prose());
    none(head("REFERENCES", 1), caps("SPRINGS"), prose());
    none(caps("THE SPRINGS"), caps("AND WELLS"), prose());
    none(caps("“SPRINGS”"), prose());
  });

  it("need three such headings", () => {
    expect(run([head("RIVERS"), prose(), caps("SPRINGS"), prose()]).rules).toEqual({});
  });
});
