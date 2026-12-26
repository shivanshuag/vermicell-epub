import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Block, Line, PathBox } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";
import {
  detectPageFloats,
  floatMetrics,
  placeFloats,
  restOfCaption,
  restOfCaptionBlocks,
  retargetNav,
  runTogether,
} from "./s16-floats.ts";

const text = (n: number, x: number, y: number, width: number, from = 0): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(1, from + k, width / 5), x, y + 12 * k, { size: 10, width }),
  );

/** A drawn chart: a frame, and pieces of every size in it. */
const chart = (x: number, y: number, width: number, height: number): PathBox[] => [
  { box: { x, y, width, height }, stroke: true, fill: false },
  ...Array.from({ length: 6 }, (_, i) => ({
    box: {
      x: x + 8 + (i * (width - 20)) / 6,
      y: y + 10 + 9 * i,
      width: width / 9,
      height: height - 20 - 9 * i,
    },
    stroke: false,
    fill: true,
  })),
];

const captions = (lines: Line[], paths: PathBox[], width = 595) => {
  const p = page(0, lines, { width, height: 842, paths });
  return detectPageFloats(p, floatMetrics([p]))
    .filter((f) => f.kind === "figure")
    .sort((a, b) => a.box.y - b.box.y)
    .map((f) => f.caption?.map((l) => l.text) ?? []);
};

describe("W-2165 small print beside a title is no part of the title", () => {
  const title = [
    line("Networks of friends and the", 200, 100, { size: 20, width: 260 }),
    line("ranking of popular people", 200, 124, { size: 20, width: 250 }),
  ];
  const print = [
    line("Left: the network drawn as", 40, 92, { size: 7, width: 90 }),
    line("a graph, with a dot for each", 40, 100, { size: 7, width: 90 }),
    line("person and a line for each", 40, 108, { size: 7, width: 90 }),
  ];
  const read = (lines: Line[]) =>
    orderPage(page(0, lines, { width: 595, height: 842 })).regions.flatMap((r) =>
      r.lines.map((l) => l.text),
    );
  // S3 gives lines that overlap in height one row.
  const rows = (lines: Line[], row: number) => lines.map((l) => ({ ...l, row }));

  it("reads the title alone, then the block whole", () => {
    const out = read([
      ...rows([title[0] as Line, print[1] as Line], 1),
      print[0] as Line,
      print[2] as Line,
      title[1] as Line,
      ...text(20, 200, 170, 300),
    ]);
    const at = out.indexOf("Networks of friends and the");
    expect(out.slice(at, at + 5)).toEqual([...title, ...print].map((l) => l.text));
  });

  it("leaves a paragraph that wraps around the title alone", () => {
    const on = line("in every town of the land", 20, 116, { size: 7, width: 110 });
    const out = read([
      ...rows([title[0] as Line, print[1] as Line], 1),
      print[0] as Line,
      print[2] as Line,
      on,
      ...text(20, 200, 170, 300),
    ]);
    expect(out).toContain(`${print[1]?.text} ${title[0]?.text}`);
  });

  it("leaves a tag of one line on the title's row", () => {
    const tag = line("for the third time", 40, 100, { size: 7, width: 60 });
    const out = read([
      ...rows([title[0] as Line, tag], 1),
      title[1] as Line,
      ...text(20, 200, 170, 300),
    ]);
    expect(out[0]).toBe("for the third time Networks of friends and the");
  });
});

describe("W-2166 a caption whose lines hang from the text after its label", () => {
  const cut = (second: number | Line, more: Line[] = [], marks: PathBox[] = []) => {
    const first = line("", 60, 330, {
      runs: [
        run("Figure 1:", 60, 330, { width: 45 }),
        run("Accuracy of every model on all of the questions, by the length", 112, 330, {
          width: 400,
          gapBefore: "space",
        }),
      ],
    });
    return captions(
      [
        first,
        typeof second === "number"
          ? line("of the prompt and the number of worked examples.", second, 349.5, { width: 250 })
          : second,
        ...more,
        ...text(20, 60, 400, 460),
      ],
      [...chart(100, 100, 380, 210), ...marks],
    );
  };
  it("takes the widely spaced lines that hang", () => {
    expect(cut(112)[0]).toHaveLength(2);
  });
  it("stops at a row of cells, the header of a table", () => {
    expect(cut(112, [line("Tokens", 400, 349.5, { width: 40 })])[0]).toHaveLength(1);
  });
  it("leaves a line with a mark drawn between its words, which the text would lose", () => {
    const parted = line("", 112, 349.5, {
      runs: [
        run("of the prompt.", 112, 349.5, { width: 70 }),
        run(": the first model", 200, 349.5, { width: 80, gapBefore: "space" }),
      ],
    });
    const mark = { box: { x: 187, y: 341.5, width: 8, height: 8 }, stroke: false, fill: true };
    expect(cut(parted)[0]).toHaveLength(2);
    expect(cut(parted, [], [mark])[0]).toHaveLength(1);
  });
  it("stops at a line that starts elsewhere", () => {
    expect(cut(150)[0]).toHaveLength(1);
  });
});

describe("W-2168 a caption set in two columns under a wide figure", () => {
  const left = [
    line("Fig. 1. Overview of the three kinds of reply. This", 50, 330, { size: 9, width: 235 }),
    line("diagram shows ideas that do not occur in full", 50, 341, { size: 9, width: 235 }),
    line("isolation. The first box holds the cells and the", 50, 352, { size: 9, width: 235 }),
  ];
  const right = [
    line("second box, under it, the signals that each cell", 305, 330, { size: 9, width: 235 }),
    line("sends out to the others", 305, 341, { size: 9, width: 110 }),
  ];
  const under = [...text(20, 50, 385, 235), ...text(20, 305, 385, 235, 30)];
  it("takes the part in the next column", () => {
    expect(captions([...left, ...right, ...under], chart(60, 100, 470, 210))[0]).toEqual(
      [...left, ...right].map((l) => l.text),
    );
  });
  it("gathers a loose part of it, not a line of the caption beside it", () => {
    const [one, two, three] = left as [Line, Line, Line];
    expect(restOfCaption(right, [...left, ...right])).toBe(true);
    expect(restOfCaption([three], left)).toBe(true);
    const [r1, r2] = right as [Line, Line];
    expect(restOfCaption([r1], [one, r1, two, r2, three])).toBe(false);
    expect(restOfCaption([r1], [one, two, three, r1])).toBe(false);
    expect(restOfCaption([three, ...under.slice(0, 1)], left)).toBe(false);
  });
  it("takes its title back from the headings and out of the contents", async () => {
    const caption = [
      line("Figure 3", 50, 330, { size: 9, width: 40 }),
      line("Kinds of reply. Empty cells stand for noth-", 50, 341, { size: 9, width: 235 }),
      line("ing in the replies.", 50, 352, { size: 9, width: 70 }),
    ];
    const words = (t: string) => [{ kind: "text" as const, text: t }];
    const blocks: Block[] = [
      {
        kind: "paragraph",
        id: "a",
        pageIndex: 0,
        content: words("Figure 3"),
        lines: caption.slice(0, 1),
      },
      {
        kind: "heading",
        id: "b",
        pageIndex: 0,
        level: 3,
        content: words("Kinds of reply."),
        navLabel: "Kinds of reply.",
        chapterStart: false,
        source: "style",
      },
      {
        kind: "paragraph",
        id: "c",
        pageIndex: 0,
        content: words("Empty cells stand for noth-"),
        lines: caption.slice(1, 2),
      },
      {
        kind: "paragraph",
        id: "c2",
        pageIndex: 0,
        content: words("ing in the replies."),
        lines: caption.slice(2),
      },
      { kind: "paragraph", id: "d", pageIndex: 0, content: words("The text goes on.") },
    ];
    const box = { x: 50, y: 100, width: 300, height: 210 };
    const r = await placeFloats({
      blocks: [...blocks],
      floats: [{ id: "f", pageIndex: 0, kind: "figure", box, text: "", caption }],
      render: async () => ({
        rgba: { data: new Uint8ClampedArray(64).fill(255), width: 4, height: 4 },
      }),
      bodySize: 10,
      columnWidth: () => 300,
    });
    expect(r.blocks.map((b) => b.kind)).toEqual(["figure", "paragraph"]);
    expect(r.blocks[0]).toMatchObject({
      alt: "Figure 3: Kinds of reply. Empty cells stand for nothing in the replies.",
    });
    const entry = (target: string, children: { target: string; children: never[] }[] = []) => ({
      target,
      children,
    });
    const ids = blocks.map((b) => b.id);
    expect(
      retargetNav(
        [entry("a", []), entry("b", [entry("d") as never])],
        ids,
        r.blocks,
        r.captionTitles,
      ),
    ).toEqual([entry("d"), entry("d")]);
  });
  describe("joins every loose piece in its order, or none", () => {
    const row = (t: string, x: number, y: number, width: number, size = 9) =>
      line(t, x, y, { size, width });
    const joined = (caption: Line[], loose: Line[][], have = 1) =>
      restOfCaptionBlocks(
        loose.map((lines, i) => ({
          kind: "paragraph" as const,
          id: `p${i}`,
          pageIndex: 0,
          content: [],
          lines,
        })),
        caption,
        new Set(caption.slice(0, have)),
      ).map((p) => (p.block.lines ?? []).map((l) => l.text).join(" "));
    const one = row("Fig. 2. The change of state in treated cells mem-", 50, 330, 235);
    const two = row("brane whole, after a day with cells", 50, 341, 195);
    const end = row("of mem-", 255, 341, 30);
    const three = row("brane bound. The share of each is given in", 50, 352, 235);
    const body = row("The text of the next column goes on here.", 305, 341, 235);
    it("takes in the short end of a row nobody knew", () => {
      expect(joined([one, two, three], [[end], [body], [three]], 2)).toEqual([
        "of mem-",
        "brane bound. The share of each is given in",
      ]);
    });
    it("takes the pieces in the order they are read, not the one they stand in", () => {
      expect(joined([one, two, three], [[three], [end]], 2)).toEqual([
        "of mem-",
        "brane bound. The share of each is given in",
      ]);
    });
    it("joins none past a sum with its limits", () => {
      const head = row("Table 4. The coefficients D", 50, 330, 136);
      const mid = row("for the endpoints u = 3/4 +", 200, 330, 130);
      const limit = row("m=0", 332, 333, 16, 6);
      const tail = row("D v. The half-width of the smooth-", 350, 330, 167);
      const last = row("background transition is derived from these", 50, 341, 400);
      const caption = [head, mid, tail, last];
      expect(joined(caption, [[mid], [limit], [tail], [last]])).toEqual([]);
      expect(joined(caption, [[mid], [tail], [last]])).toHaveLength(3);
    });
    it("joins none when a piece stands before what the caption has", () => {
      expect(joined([one, two, three], [[row("lost", 255, 330.5, 28)], [three]], 2)).toEqual([]);
    });
    it("takes its own row out of a stanza, and its own line out of a list", () => {
      const row0 = [{ kind: "text" as const, text: "of mem-" }];
      const row1 = [{ kind: "text" as const, text: "The text of the next column goes on here." }];
      const block = (b: object) => ({ id: "v", pageIndex: 0, ...b }) as Block;
      const last = block({ kind: "paragraph", content: [], lines: [three] });
      const verse = block({ kind: "verse", rows: [row0, row1], lines: [end, body] });
      const got = restOfCaptionBlocks([verse, last], [one, two, three], new Set([one, two]));
      expect(got.map((p) => p.content)).toEqual([row0, []]);
      expect(got[0]?.left).toMatchObject({ kind: "paragraph", content: row1, lines: [body] });
      const list = block({ kind: "list", ordered: true, items: [], lines: [end] });
      const own = restOfCaptionBlocks([list, last], [one, two, three], new Set([one, two]));
      expect(own[0]?.content).toMatchObject([{ text: "of mem-" }]);
    });
    it("joins a word or a name broken over two pieces", () => {
      const join = (a: string, b: string) =>
        runTogether([{ kind: "text", text: a }], [{ kind: "text", text: b }], [])
          .map((i) => (i.kind === "text" ? i.text : ""))
          .join("");
      expect(join("amastigotes of Leish-", "mania")).toBe("amastigotes of Leishmania");
      expect(join("EPO erythropoietin, G-", "CSF factor")).toBe("EPO erythropoietin, G-CSF factor");
      expect(join("the lower panel", "shows")).toBe("the lower panel shows");
    });
    it("joins none when a piece is held with other text", () => {
      expect(joined([one, two, three], [[end, body], [three]], 2)).toEqual([]);
    });
  });
  it("takes one whose first line is not its widest", () => {
    const ragged = right.map((l, i) => ({ ...l, box: { ...l.box, width: i ? 236 : 225 } }));
    expect(captions([...left, ...ragged, ...under], chart(60, 100, 470, 210))[0]).toEqual(
      [...left, ...ragged].map((l) => l.text),
    );
  });
  it("leaves the next figure's caption, its label in bold with no stop", () => {
    const own = line("Fig. 2 Overview of the four kinds of", 305, 330, { size: 9, width: 235 });
    const label = { ...own.runs[0], text: "Fig. 2", width: 26 } as Line["runs"][number];
    const rest = { ...own.runs[0], text: "Overview of the four kinds of", x: 335, width: 205 };
    const next = [
      { ...own, runs: [{ ...label, style: { ...label.style, bold: true } }, rest] } as Line,
      line("question that are asked here", 305, 341, { size: 9, width: 150 }),
      line("and of what they are for", 305, 352, { size: 9, width: 120 }),
    ];
    const charts = [...chart(60, 100, 220, 210), ...chart(315, 100, 220, 210)];
    expect(captions([...left, ...next, ...under], charts)).toContainEqual(left.map((l) => l.text));
  });
  it("takes it whole over a gutter as narrow as a tab", () => {
    const wide = left.map((l) => ({ ...l, box: { ...l.box, width: 244 } }));
    expect(captions([...wide, ...right, ...under], chart(60, 100, 470, 210))[0]).toEqual(
      [...left, ...right].map((l) => l.text),
    );
  });
  it("leaves the text beside a table under it out of the table", () => {
    const rows = [390, 402, 414, 426, 438, 450].flatMap((y) =>
      ["one", "0.25", "14"].map((t, i) => line(t, 55 + 80 * i, y, { size: 9 })),
    );
    const rule = (y: number): PathBox => ({
      box: { x: 50, y, width: 235, height: 0.5 },
      stroke: true,
      fill: false,
    });
    const p = page(0, [...left, ...right, ...rows, ...text(20, 305, 385, 235, 30)], {
      width: 595,
      height: 842,
      paths: [rule(378), rule(394), rule(456)],
    });
    for (const f of detectPageFloats(p, floatMetrics([p])))
      expect(f.box.x + f.box.width).toBeLessThan(300);
  });
  it("leaves the next column's text beside a caption", () => {
    const column = text(30, 305, 330 - 0, 235, 30).map((l) => ({ ...l, size: 9 }));
    expect(
      captions([...left, ...column, ...text(20, 50, 385, 235)], chart(60, 100, 220, 210))[0],
    ).toEqual(left.map((l) => l.text));
  });
  it("leaves a table's caption, which has text beside it", () => {
    const own = [line("Table 1. Energy of the pair as a", 50, 90, { size: 9, width: 235 })];
    own.push(line("function of the size of the basis", 50, 101, { size: 9, width: 235 }));
    const text2 = [
      line("where the two are the largest of the", 305, 90, { size: 9, width: 235 }),
      line("sets and the third is found from them", 305, 101, { size: 9, width: 235 }),
    ];
    const rule = (y: number): PathBox => ({
      box: { x: 50, y, width: 235, height: 0.5 },
      stroke: true,
      fill: false,
    });
    const rows = [122, 136, 150, 164].flatMap((y) =>
      ["one", "0.25", "14"].map((t, i) => line(t, 55 + 80 * i, y, { size: 9 })),
    );
    const p = page(0, [...own, ...text2, ...rows, ...under], {
      width: 595,
      height: 842,
      paths: [rule(110), rule(127), rule(170)],
    });
    const [table] = detectPageFloats(p, floatMetrics([p]));
    expect(table?.caption?.map((l) => l.text)).toEqual(own.map((l) => l.text));
  });
  it("leaves a block beside a caption that is a whole sentence", () => {
    const whole = [...left.slice(0, 2), line("isolation.", 50, 352, { size: 9, width: 50 })];
    expect(captions([...whole, ...right, ...under], chart(60, 100, 470, 210))[0]).toEqual(
      whole.map((l) => l.text),
    );
  });
});
