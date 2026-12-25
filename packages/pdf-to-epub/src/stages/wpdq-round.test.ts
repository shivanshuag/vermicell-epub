// WP-DQ round: links in two-column papers. A destination with no x lands on the block its link's
// text names (W-1330); a link opening its line is placed after the line above (W-1331); a figure
// number goes to the figure (W-1332). Reference entries with an elided particle (W-1333) or a
// turnover opening with a number (W-1334), and bold run-in heads after a full line (W-1335).
// Displays after their own lead-ins (W-1336), a figure's panels and labels together (W-1337), a
// list item run on across a page (W-1338) and alignment from lines that show it (W-1339).

import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import { show, line as sline, para as spara, stats } from "../../test/stream.ts";
import {
  full,
  region,
  short,
  stack,
  stats as synthStats,
  words,
} from "../../test/synthetic-lines.ts";
import type {
  Block,
  FloatRegion,
  Inline,
  Line,
  ListBlock,
  PageLines,
  PageZones,
  ParagraphBlock,
} from "../types.ts";
import { buildParagraphs, runInHead } from "./s9-paragraphs.ts";
import { joinPages } from "./s12-joins.ts";
import { insertAt, panelLabel, panelsTogether } from "./s16-floats.ts";
import { markReferences } from "./s16-references.ts";
import { destinationHref, linkNames, nameScore, placeLinks } from "./s18-links.ts";

const para = (
  id: string,
  text: string,
  box: { x: number; y: number; width: number; height: number },
  extra: Partial<ParagraphBlock> = {},
): ParagraphBlock => ({
  kind: "paragraph",
  id,
  pageIndex: 8,
  content: [{ kind: "text", text }],
  box,
  ...extra,
});

// A reference page in two columns: entries at the same heights in both.
const left = { x: 55, width: 235 };
const right = { x: 307, width: 235 };
const refs: Block[] = [
  para("l1", "Advani, M. S. and Saxe, A. M. High-dimensional dynamics. 2017.", {
    ...left,
    y: 88,
    height: 45,
  }),
  para("l2", "Bai, Z. and Wang, Z. Large sample covariance matrices. 2008.", {
    ...left,
    y: 147,
    height: 45,
  }),
  para("r1", "Gabriel, F. Combinatorial theory of random matrices. 2015.", {
    ...right,
    y: 70,
    height: 45,
  }),
  para("r2", "Geiger, M., Jacot, A. and Spigler, S. Scaling description. 2019.", {
    ...right,
    y: 128,
    height: 45,
  }),
];

describe("W-1330 a destination with no x lands on the entry its link names", () => {
  it("takes the column whose entry carries the surnames and year", () => {
    // y 83 is inside Gabriel's entry (right) and just above Advani's (left).
    const dest = { pageIndex: 8, y: 83 };
    expect(destinationHref(refs, dest, 12)).toBe("#r1");
    expect(destinationHref(refs, dest, 12, undefined, ["Advani & Saxe", "2017"])).toBe("#l1");
    expect(destinationHref(refs, dest, 12, undefined, ["Gabriel", "2015"])).toBe("#r1");
  });

  it("an equation's number at the margin makes no column of a one-column page", () => {
    // "we define ρ by" (79–298), the display's picture under it (141–471), its number at x 512.
    const page: Block[] = [
      para("b5", "we define the truncated measure by", { x: 79, y: 303, width: 219, height: 12 }),
      {
        kind: "figure",
        id: "eq",
        pageIndex: 8,
        float: "equation",
        src: "",
        alt: "",
        box: { x: 141, y: 311, width: 330, height: 40 },
      } as unknown as Block,
      para("b6", "A standard argument shows that it is Cauchy.", {
        x: 79,
        y: 350,
        width: 454,
        height: 80,
      }),
    ];
    expect(destinationHref(page, { pageIndex: 8, x: 512, y: 318 }, 12, undefined, ["1.9"])).toBe(
      "#eq",
    );
  });

  it("a figure across both columns, or set in from its column's edge, is the column's", () => {
    const fig = (id: string, x: number, y: number, width: number) =>
      ({
        kind: "figure",
        id,
        pageIndex: 8,
        src: "",
        alt: "",
        box: { x, y, width, height: 90 },
      }) as unknown as Block;
    const page: Block[] = [
      fig("wide", 75, 51, 463),
      para("l1", "First item of a list in the left column.", {
        x: 49,
        y: 201,
        width: 251,
        height: 45,
      }),
      para("l2", "A heading low in the left column", { x: 59, y: 307, width: 231, height: 9 }),
      fig("right", 325, 200, 226),
      para("r1", "Text under the right column's figure.", {
        x: 312,
        y: 344,
        width: 251,
        height: 69,
      }),
    ];
    expect(destinationHref(page, { pageIndex: 8, x: 49, y: 45 }, 12)).toBe("#wide");
    expect(destinationHref(page, { pageIndex: 8, x: 312, y: 194 }, 12)).toBe("#right");
  });

  it("keeps the block the height picked when the names match none better", () => {
    const dest = { pageIndex: 8, y: 83 };
    expect(destinationHref(refs, dest, 12, undefined, ["Smith et al.", "2001"])).toBe("#r1");
  });

  it("takes a section head in the other column by its number", () => {
    const blocks: Block[] = [
      para("p", "We will denote by γ the ratio of features to data points.", {
        ...left,
        y: 340,
        height: 60,
      }),
      {
        kind: "heading",
        id: "h",
        pageIndex: 8,
        level: 2,
        content: [{ kind: "text", text: "3.1. Expected predictor" }],
        navLabel: "3.1. Expected predictor",
        source: "style",
        chapterStart: false,
        box: { ...right, y: 372, height: 11 },
      },
    ];
    expect(destinationHref(blocks, { pageIndex: 8, y: 366 }, 12, undefined, ["3.1"])).toBe("#h");
  });

  it("with an x, takes the block across it", () => {
    expect(destinationHref(refs, { pageIndex: 8, y: 83, x: 56 }, 12)).toBe("#l1");
  });

  it("reads names without accents, kind words or 'et al.'", () => {
    const names = linkNames(["Benigni & Péché", "(2019)", "Section 3.1", "et al."]);
    expect([...names.words].sort()).toEqual(["benigni", "peche"]);
    expect([...names.labels].sort()).toEqual(["2019", "3.1"]);
    expect(nameScore("Benigni, L. and Péché, S. Eigenvalues. 2019.", names)).toBeGreaterThan(
      nameScore("Bai, Z. and Wang, Z. Covariance. 2019.", names),
    );
  });
});

const linked = (content: Inline[]) =>
  content
    .map((i) => (i.kind === "text" ? (i.href ? `[${i.text}→${i.href}]` : i.text) : ""))
    .join("");

describe("W-1331 a link opening its line is placed after the line above", () => {
  it("links the second 'Belkin et al.' when its link is on the second line", () => {
    const l1 = line("models (Belkin et al., 2018; Mei, 2019;", 307, 220);
    const l2 = line("Belkin et al., 2019; Nakkiran, 2019).", 307, 232);
    const body = para("b", `${l1.text} ${l2.text}`, { ...right, y: 210, height: 26 });
    body.pageIndex = 0;
    const out = placeLinks({
      blocks: [body, ...refs],
      pages: [
        {
          index: 0,
          lines: [l1, l2],
          // Only the second line's "Belkin et al." is linked.
          links: [
            {
              box: { x: 307, y: 224, width: 65, height: 10 },
              target: { pageIndex: 8, y: 130, name: "cite.b19" },
            },
          ],
        },
      ],
    });
    const text = linked((out.blocks[0] as ParagraphBlock).content);
    expect(text).toMatch(/2019; \[Belkin et al.→#\w+\], 2019/);
    expect(text).toContain("(Belkin et al., 2018");
  });
});

describe("W-1332 a figure number goes to the figure", () => {
  it("takes the figure over its sub-captions, not an equation with that number", () => {
    const fig: Block = {
      kind: "figure",
      id: "f2",
      pageIndex: 4,
      imageId: "img",
      width: 1,
      alt: "",
      box: { x: 79, y: 73, width: 454, height: 152 },
    };
    const sub: ListBlock = {
      kind: "list",
      id: "sub",
      pageIndex: 4,
      ordered: true,
      items: [{ marker: "(a)", content: [{ kind: "text", text: "Evolution" }] }],
      box: { x: 149, y: 246, width: 65, height: 8 },
    };
    const cap = para("cap", "Figure 2. Comparison of the test errors.", {
      x: 55,
      y: 268,
      width: 487,
      height: 43,
    });
    cap.pageIndex = 4;
    const eq: Block = { ...fig, id: "eq2", float: "equation", number: "2", box: undefined };
    const r = run("as Figure (2b) shows.", 55, 150);
    const l = line(r.text, 55, 150, { runs: [r] });
    const body = para("b", r.text, { x: 55, y: 140, width: 200, height: 12 });
    body.pageIndex = 0;
    const out = placeLinks({
      blocks: [body, fig, sub, cap, eq],
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            {
              box: { x: 55 + 10 * 5, y: 141, width: 4 * 5, height: 10 },
              target: { pageIndex: 4, y: 236 },
            },
          ],
        },
      ],
    });
    expect(linked((out.blocks[0] as ParagraphBlock).content)).toContain("[(2b)→#f2]");
  });
});

describe("W-1333 and W-1334 reference entries", () => {
  const entry = (id: string, text: string, x: number, y: number): ParagraphBlock => ({
    kind: "paragraph",
    id,
    pageIndex: 8,
    content: [{ kind: "text", text }],
    lines: [line(text, x, y, { pageIndex: 8 })],
  });
  const heading: Block = {
    kind: "heading",
    id: "h",
    pageIndex: 8,
    level: 2,
    content: [{ kind: "text", text: "References" }],
    navLabel: "References",
    source: "style",
    chapterStart: false,
  };
  const text = (b: Block) =>
    "content" in b ? b.content.map((i) => ("text" in i ? i.text : "")).join("") : "";

  it("starts an entry at a surname with an elided particle", () => {
    const r = markReferences(
      [
        heading,
        entry("a", "Caponnetto, A. and De Vito, E. Optimal rates. 2007.", 55, 100),
        entry("b", "d’Ascoli, S. and Biroli, G. Double trouble. 2020.", 55, 130),
        entry("c", "Dobriban, E. and Wager, S. Asymptotics. 2018.", 55, 160),
      ],
      10,
    );
    expect(r.blocks.filter((b) => b.kind === "paragraph").map(text)).toEqual([
      "Caponnetto, A. and De Vito, E. Optimal rates. 2007.",
      "d’Ascoli, S. and Biroli, G. Double trouble. 2020.",
      "Dobriban, E. and Wager, S. Asymptotics. 2018.",
    ]);
  });

  it("gives a one-item numbered list after an author-year entry back to the entry", () => {
    const list: ListBlock = {
      kind: "list",
      id: "l",
      pageIndex: 8,
      ordered: true,
      items: [{ marker: "1083.", content: [{ kind: "text", text: "URL http://example.org/a." }] }],
    };
    const r = markReferences(
      [
        heading,
        entry(
          "a",
          "Abel, J. Strong convergence. 1995. doi: https://doi.org/10.1006/jmva.1995.",
          55,
          100,
        ),
        list,
        entry("c", "Speicher, R. Free probability. 2017.", 55, 160),
      ],
      10,
    );
    expect(r.blocks.some((b) => b.kind === "list")).toBe(false);
    expect(text(r.blocks[1] as Block)).toBe(
      "Abel, J. Strong convergence. 1995. doi: https://doi.org/10.1006/jmva.1995.1083. URL http://example.org/a.",
    );
  });
});

describe("W-1335 a bold run-in head opening a line", () => {
  const bold = { bold: true, italic: false, mono: false, smallCaps: false, math: false };
  const headed = (head: string, rest: string) => {
    const a = run(head, 55, 100, { style: bold });
    const b = run(rest, 55 + a.width + 3, 100, { gapBefore: "space" });
    return line(`${head} ${rest}`, 55, 100, { runs: [a, b] });
  };

  it("finds 'Lemma C.2.' and 'Remark.' before regular text", () => {
    expect(runInHead(headed("Lemma C.2.", "For any integer m we have"))).toBe(true);
    expect(runInHead(headed("Remark.", "This holds too."))).toBe(true);
  });

  it("not a bold phrase without a stop, a long bold run, or a wholly bold line", () => {
    expect(runInHead(headed("Note that", "this holds."))).toBe(false);
    expect(runInHead(headed("A rather long bold lead sentence here.", "Then text."))).toBe(false);
    const only = run("Lemma C.2.", 55, 100, { style: bold });
    expect(runInHead(line(only.text, 55, 100, { runs: [only] }))).toBe(false);
  });
});

// W-1336 to W-1339: reading order and alignment in a one-column proof and a list across a page.

const at = (x: number, y: number, width: number, n: number, extra: Partial<ParagraphBlock> = {}) =>
  ({
    kind: "paragraph",
    id: `b${x}-${y}`,
    pageIndex: 0,
    box: { x, y, width, height: 12 * n - 2 },
    lines: Array.from({ length: n }, (_, k) => sline("text", x, y + 12 * k, { width })),
    content: [{ kind: "text", text: "text" }],
    ...extra,
  }) as ParagraphBlock;
const display = (x: number, y: number, width: number, height: number): FloatRegion =>
  ({
    id: "d",
    pageIndex: 0,
    kind: "equation",
    box: { x, y, width, height },
    text: "",
  }) as FloatRegion;

describe("W-1336 a display kept as text starts no column", () => {
  // "… f is Lipschitz:" [display] "Thus," [display] "Since" [a display kept as text, centred].
  const blocks = [
    at(55, 473, 486, 2),
    at(55, 560, 22, 1),
    at(55, 607, 22, 1),
    at(95, 627, 406, 1, { align: "center" }),
    at(55, 649, 479, 1),
  ];

  it("puts each display after its own lead-in, past a centred line", () => {
    expect(insertAt(blocks, display(196, 509, 206, 25))).toBe(1);
    expect(insertAt(blocks, display(126, 570, 346, 30))).toBe(2);
  });

  it("not past a lone display row at a start of its own either", () => {
    const row = [...blocks.slice(0, 3), at(103, 627, 170, 1), blocks[4] as Block];
    expect(insertAt(row, display(126, 570, 346, 30))).toBe(2);
  });

  it("still keeps a short line out of a float in a real column beside it", () => {
    const cols = [at(54, 590, 245, 3), at(54, 667, 16, 1), at(317, 62, 245, 5)];
    expect(insertAt(cols, display(360, 686, 150, 30))).toBe(3);
  });
});

describe("W-1337 a figure's panels and their labels stay together", () => {
  const caption = [sline("Figure 8. Eigenvalues and their limits.", 55, 675, { width: 487 })];
  const pageOf = (): PageLines =>
    ({
      index: 0,
      width: 612,
      height: 792,
      lines: caption,
      rotated: [
        { text: "λ = 10", x: 482, y: 196, width: 26, height: 9 },
        { text: "far away", x: 560, y: 196, width: 40, height: 9 },
      ],
      paths: [{ box: { x: 106, y: 214, width: 8, height: 6 }, fill: true, stroke: false }],
      images: [],
      links: [],
    }) as unknown as PageLines;
  const fig = (id: string, x: number, cap?: Line[]): FloatRegion =>
    ({
      id,
      pageIndex: 0,
      kind: "figure",
      box: { x, y: 171, width: 157, height: 488 },
      text: "",
      ...(cap ? { caption: cap } : {}),
    }) as FloatRegion;

  it("joins two panels under one caption and takes in the labels beside them", () => {
    const regions = [fig("a", 119, caption), fig("b", 314)];
    panelsTogether(pageOf(), regions, 10);
    expect(regions).toHaveLength(1);
    const box = (regions[0] as FloatRegion).box;
    expect(box.x).toBeCloseTo(106);
    expect(box.x + box.width).toBeCloseTo(491);
  });

  it("keeps two captioned figures apart", () => {
    const regions = [fig("a", 119, caption), fig("b", 314, caption)];
    panelsTogether(pageOf(), regions, 10);
    expect(regions).toHaveLength(2);
  });

  it("finds panel labels between a picture and its caption", () => {
    const f = fig("a", 68);
    f.box = { x: 68, y: 74, width: 471, height: 114 };
    const label: ListBlock = {
      kind: "list",
      id: "l",
      pageIndex: 0,
      ordered: true,
      items: [{ marker: "(a)", content: [{ kind: "text", text: "Ridgeless" }] }],
      box: { x: 96, y: 188, width: 84, height: 8 },
      lines: [sline("(a) Ridgeless", 96, 188)],
    };
    expect(panelLabel(label, f, 209)).toBe(true);
    expect(panelLabel({ ...label, box: { ...label.box, y: 220 } } as Block, f, 209)).toBe(false);
  });
});

describe("W-1338 a list item runs on at the top of the next page", () => {
  const item = (marker: string, text: string, x: number, y: number, page: number) => ({
    marker,
    content: [{ kind: "text", text }] as Inline[],
    line: sline(text, x, y, { page }),
  });
  const list = (items: ReturnType<typeof item>[], x: number, page: number): ListBlock => ({
    kind: "list",
    id: `l${page}`,
    pageIndex: page,
    ordered: false,
    items: items.map(({ marker, content, line: l }) => ({ marker, content, lines: [l] })),
    box: { x, y: items[0]?.line.box.y ?? 0, width: 280, height: 30 },
    lines: [sline("• In Section 4,", x, 500, { page }), ...items.map((i) => i.line)],
  });
  const run2 = (pages: Block[][]) =>
    joinPages({
      pages: pages.map((blocks, index) => ({ index, label: String(index + 1), blocks })),
      stats: stats(),
      targets: [],
    });

  it("takes the run-on into the item and the next list into the list", () => {
    const before = list([item("•", "for an explicit λ. As a con-", 70, 512, 0)], 60, 0);
    const turn = spara([sline("sequence, the errors are close.", 70, 60, { page: 1 })]);
    const more = list([item("•", "In Section 5, the variance.", 70, 84, 1)], 60, 1);
    const prose = spara([sline("Since we compare the two predictors.", 50, 120, { page: 1 })]);
    const r = run2([
      [spara([sline("Intro text here.", 50, 480)]), before],
      [turn, more, prose],
    ]);
    const lists = r.blocks.filter((b) => b.kind === "list") as ListBlock[];
    expect(lists).toHaveLength(1);
    expect(lists[0]?.items).toHaveLength(2);
    expect(show(lists[0]?.items[0]?.content ?? [])).toContain("con-^sequence");
    expect(show(lists[0]?.items[0]?.content ?? [])).toContain("sequence, the errors");
    // The item's own lines come along, for the links that lie on them.
    expect(lists[0]?.items[0]?.lines).toHaveLength(2);
  });

  it("leaves a paragraph at the margin after an item that ended its sentence", () => {
    const before = list([item("•", "for an explicit λ.", 70, 512, 0)], 60, 0);
    const turn = spara([sline("sequence, the errors are close.", 70, 60, { page: 1 })]);
    const r = run2([[spara([sline("Intro text here.", 50, 480)]), before], [turn]]);
    expect(r.blocks.filter((b) => b.kind === "paragraph")).toHaveLength(2);
  });

  it("leaves the next title after a number that falls back, and joins one that climbs", () => {
    const lists = (marks: string[]) => {
      const before = list(
        marks.map((m, k) => item(m, "Greet the new nurse.", 70, 480 + 12 * k, 0)),
        60,
        0,
      );
      const more = list([item("10.", "Procedures", 70, 60, 1)], 60, 1);
      return run2([[before], [more]]).blocks.filter((b) => b.kind === "list").length;
    };
    expect(lists(["25.", "26.", "9."])).toBe(2);
    expect(lists(["8.", "9."])).toBe(1);
  });

  it("ends a panel's list before a larger line with the same mark (W-1890)", () => {
    const lists = (panel: boolean, size: number) => {
      const before = list([item("►", "The last point of the panel.", 70, 512, 0)], 60, 0);
      if (panel) for (const l of before.lines ?? []) l.panel = true;
      const head = list([item("►", "Introduction", 70, 60, 1)], 60, 1);
      head.lines = head.items[0]?.lines?.map((l) => ({ ...l, size: size * l.size }));
      const prose = spara([sline("The brief opens here.", 50, 120, { page: 1 })]);
      const pages = [
        [spara([sline("Intro text here.", 50, 480)]), before],
        [head, prose],
      ];
      return run2(pages).blocks.filter((b) => b.kind === "list").length;
    };
    expect(lists(true, 1.6)).toBe(2);
    expect(lists(true, 1)).toBe(1);
    expect(lists(false, 1.6)).toBe(1);
  });
});

describe("W-1339 alignment from lines that show it", () => {
  const zonesOf = (lines: Line[]): PageZones => ({
    pageIndex: 0,
    regions: [region(lines)],
    notes: [],
    continuesNote: false,
  });
  const paras = (items: Parameters<typeof stack>[0]) =>
    buildParagraphs(zonesOf(stack(items)), synthStats());

  it("does not centre a justified paragraph with one line set a little in", () => {
    const ps = paras([
      full(words(60)),
      full(words(60)),
      full(words(60), { x: 52 }),
      full(words(60)),
      short("The end of it."),
    ]);
    expect(ps[0]?.attrs.align).toBeUndefined();
  });

  it("does not set right a lone long line at an indent", () => {
    const ps = paras([full(words(60)), short("The end of it."), full(words(55), { x: 70 })]);
    expect(ps.at(-1)?.attrs.align).toBeUndefined();
  });

  it("still sets right a short line at the right edge", () => {
    const ps = paras([full(words(60)), short("The end of it."), short("— A. Writer", { x: 290 })]);
    expect(ps.at(-1)?.attrs.align).toBe("right");
  });
});
