// WP-DQ round: links in two-column papers. A destination with no x lands on the block its link's
// text names (W-1330); a link opening its line is placed after the line above (W-1331); a figure
// number goes to the figure (W-1332). Reference entries with an elided particle (W-1333) or a
// turnover opening with a number (W-1334), and bold run-in heads after a full line (W-1335).

import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import type { Block, Inline, ListBlock, ParagraphBlock } from "../types.ts";
import { runInHead } from "./s9-paragraphs.ts";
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
