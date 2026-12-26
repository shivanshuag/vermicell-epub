// WP-DW round: structure, figures, captions and links in maths papers. A figure reaches its
// caption past its panel labels (W-1440), which follow the caption's words (W-1441); links found
// on every page a block's text is on (W-1442), never a caption's link to itself (W-1443), a
// reference number without the next small word (W-1444), URLs in references joined (W-1445);
// numbered heads set whole (W-1446) and in the contents one level deeper (W-1447); no scene
// breaks inside statements (W-1448) or in a book of statements and proofs (W-1449); an abstract
// is no quotation (W-1450); lone numbered points among paragraphs (W-1451); formulas are not
// verse (W-1452) and a display's first row no quotation (W-1453); running text is no heading on
// weak cues (W-1454); a title page's affiliations as notes (W-1455); a float waits for its
// sentence's end (W-1456); a caption runs on past a tall line (W-1457).

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import {
  candidate,
  line as sline,
  para as spara,
  stats as streamStats,
} from "../../test/stream.ts";
import { first, full, region, short, stack, stats, words } from "../../test/synthetic-lines.ts";
import type {
  Block,
  FigureBlock,
  HeadingBlock,
  Inline,
  Line,
  PageLines,
  ParagraphBlock,
  PathBox,
} from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { classifyBlocks, statementBookGaps } from "./s10-block-types.ts";
import { inlineText, urlContinues } from "./s11-inline-styles.ts";
import { deepSectionEntry, settleHeadings } from "./s14-headings.ts";
import { linkFootnotes } from "./s15-footnotes.ts";
import { detectPageFloats, floatMetrics, floatsAfterSentence, placeFloats } from "./s16-floats.ts";
import { placeLinks } from "./s18-links.ts";

const plain = (text: string): Inline => ({ kind: "text", text });
const para = (id: string, text: string, extra: Partial<ParagraphBlock> = {}): ParagraphBlock => ({
  kind: "paragraph",
  id,
  pageIndex: 0,
  content: [plain(text)],
  ...extra,
});

const rect = (x: number, y: number, width: number, height: number): PathBox => ({
  box: { x, y, width, height },
  fill: true,
  stroke: false,
});
/** Six bars standing on y = 360, 25 pt apart, from x = 100. */
const bars = (): PathBox[] =>
  Array.from({ length: 6 }, (_, k) => rect(100 + 25 * k, 290 + 5 * k, 20, 70 - 5 * k));
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));
const prose = (y: number, n: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, k, 60).padEnd(60, "x"), 50, y + 12 * k, { width: 300 }),
  );

describe("W-1440 an uncaptioned figure reaches its caption past its panel labels", () => {
  const build = (labels: boolean) => {
    const lines = [
      ...(labels
        ? [
            line("(a) Ridgeless", 105, 386, { size: 9, width: 50 }),
            line("(b) Variance", 180, 386, { size: 9, width: 50 }),
            line("(c) Bias", 105, 400, { size: 9, width: 40 }),
          ]
        : []),
      line("Figure 3. Test errors of the two predictors.", 60, 428, { size: 9, width: 200 }),
      ...prose(460, 20),
    ];
    const p = page(0, lines, { height: 842, paths: bars() });
    return floatsOf(p).find((f) => f.kind === "figure");
  };
  it("takes the caption two pitches under the labels (should fire)", () => {
    expect(build(true)?.caption?.[0]?.text).toMatch(/^Figure 3\./);
  });
  it("leaves a caption that far under a picture with no labels (should not fire)", () => {
    expect(build(false)?.caption).toBeUndefined();
  });
});

describe("W-1441 panel labels come after the caption's words", () => {
  it("opens the caption with its label", async () => {
    const cap = [line("Figure 3. Test errors.", 66, 230, { size: 9, width: 100 })];
    const label: ParagraphBlock = {
      ...para("p1-b1", "(a) Ridgeless"),
      box: { x: 80, y: 205, width: 50, height: 9 },
      lines: [line("(a) Ridgeless", 80, 213, { size: 9, width: 50 })],
    };
    const capBlock: ParagraphBlock = {
      ...para("p1-b2", "Figure 3. Test errors."),
      box: cap[0]?.box,
      lines: cap,
    };
    const rgba = { data: new Uint8ClampedArray(64).fill(255), width: 4, height: 4 };
    const r = await placeFloats({
      blocks: [label, capBlock],
      floats: [
        {
          id: "float-p1-1",
          pageIndex: 0,
          kind: "figure",
          box: { x: 66, y: 57, width: 143, height: 158 },
          text: "",
          caption: cap,
        },
      ],
      render: async () => ({ rgba }),
      bodySize: 10,
      columnWidth: () => 300,
    });
    const fig = r.blocks.find((b) => b.kind === "figure") as FigureBlock;
    expect(inlineText(fig.caption ?? [])).toMatch(/^Figure 3\. Test errors\..*\(a\)/);
  });
});

describe("W-1457 a caption line runs on past a tall line", () => {
  const build = (end: string) => {
    const lines = [
      line(`Figure 8. Eigenvalues for various values of P${end}`, 60, 380, {
        size: 9,
        width: 200,
      }),
      line("and two different decays of the spectrum.", 60, 397, { size: 9, width: 180 }),
      ...prose(460, 20),
    ];
    const p = page(0, lines, { height: 842, paths: bars() });
    floatsOf(p);
    return p.lines.filter((l) => l.caption).length;
  };
  it("takes the lower-case line after a mid-sentence end (should fire)", () => {
    expect(build("")).toBe(2);
  });
  it("still ends at a sentence's end (should not fire)", () => {
    expect(build(".")).toBe(1);
  });
});

const linked = (content: Inline[]) =>
  content
    .map((i) => (i.kind === "text" ? (i.href ? `[${i.text}→${i.href}]` : i.text) : ""))
    .join("");

describe("W-1442 a link is looked for on every page a block's text is on", () => {
  const target = { x: 55, y: 600, width: 200, height: 20 };
  const destBlock = { ...para("t", "Section two of the paper.", { pageIndex: 5 }), box: target };
  const linkTo = (x: number, y: number, width: number) => ({
    box: { x, y: y - 9, width, height: 11 },
    target: { pageIndex: 5, y: 600 },
  });
  it("carries the page from one list item to the next (should fire)", () => {
    const l = line("Then Section 2 gives the setup.", 55, 100, { pageIndex: 1 });
    const list: Block = {
      kind: "list",
      id: "l",
      pageIndex: 0,
      ordered: false,
      items: [
        {
          marker: "•",
          content: [plain("The first point."), { kind: "page", pageIndex: 1, label: "2" }],
        },
        { marker: "•", content: [plain("Then Section 2 gives the setup.")] },
      ],
    };
    const out = placeLinks({
      blocks: [list, destBlock],
      pages: [{ index: 1, lines: [l], links: [linkTo(55 + 25 * 5, 100, 5 * 5)] }],
    });
    const items = (out.blocks[0] as Extract<Block, { kind: "list" }>).items;
    expect(linked(items[1]?.content ?? [])).toContain("[setup→#t]");
  });
  it("reads a block whose text runs onto the page with no marker of it (should fire)", () => {
    const l1 = line("as shown by Geman et al. (1992)", 55, 100, { pageIndex: 0 });
    const l2 = line("and in later work by others.", 55, 60, { pageIndex: 1 });
    const body = {
      ...para("b", "as shown by Geman et al. (1992) and in later work by others."),
      lines: [l1, l2],
    };
    const out = placeLinks({
      blocks: [body, destBlock],
      pages: [{ index: 1, lines: [l2], links: [linkTo(55 + 22 * 5, 60, 6 * 5)] }],
    });
    expect(linked((out.blocks[0] as ParagraphBlock).content)).toContain("[others→#t]");
  });
});

describe("W-1443 a caption never links to its own figure", () => {
  it("places the body's link in the body, not in the caption", () => {
    const fig: FigureBlock = {
      kind: "figure",
      id: "f3",
      pageIndex: 0,
      imageId: "i",
      width: 1,
      alt: "",
      box: { x: 55, y: 300, width: 400, height: 200 },
      caption: [plain("Figure 3. Test errors.")],
    };
    const l = line("Figure 3 shows the errors.", 55, 100);
    const body = { ...para("b", "Figure 3 shows the errors."), lines: [l] };
    const out = placeLinks({
      blocks: [fig, body],
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            { box: { x: 55, y: 91, width: 8 * 5, height: 11 }, target: { pageIndex: 0, y: 300 } },
          ],
        },
      ],
    });
    expect(linked((out.blocks[0] as FigureBlock).caption ?? [])).not.toContain("→");
    expect(linked((out.blocks[1] as ParagraphBlock).content)).toContain("[Figure 3→#f3]");
  });
});

describe("W-1443 a caption's own link is not moved into the text", () => {
  it("leaves a section number alone when the link sits in the figure's caption", () => {
    const cap = line("Panels (left; 3) and (right).", 55, 520);
    const fig: FigureBlock = {
      kind: "figure",
      id: "f3",
      pageIndex: 0,
      imageId: "i",
      width: 1,
      alt: "",
      box: { x: 55, y: 300, width: 400, height: 200 },
      caption: [plain("Figure 3. Panels (left; 3) and (right).")],
    };
    const l = line("Following §3.4, we learn it.", 55, 100);
    const body = { ...para("b", "Following §3.4, we learn it."), lines: [l] };
    const out = placeLinks({
      blocks: [body, fig],
      pages: [
        {
          index: 0,
          lines: [l, cap],
          links: [
            {
              box: { x: 55 + 14 * 5, y: 511, width: 5, height: 11 },
              target: { pageIndex: 0, y: 300 },
            },
          ],
        },
      ],
    });
    expect(linked((out.blocks[0] as ParagraphBlock).content)).not.toContain("→");
    expect(linked((out.blocks[1] as FigureBlock).caption ?? [])).not.toContain("→");
  });
});

describe("W-1458 a link opening a paragraph is found by its own line's words", () => {
  it("links the mention, not the same number in the paragraph above (should fire)", () => {
    const fig: FigureBlock = {
      kind: "figure",
      id: "f3",
      pageIndex: 0,
      imageId: "i",
      width: 1,
      alt: "",
      box: { x: 55, y: 500, width: 400, height: 200 },
      caption: [plain("Figure 3. Panels.")],
    };
    const a = line("Following §3.4, we learn it well.", 55, 100);
    const b = line("Fig. 3 shows the result.", 55, 112);
    const one = { ...para("a", "Following §3.4, we learn it well."), lines: [a] };
    const two = { ...para("b", "Fig. 3 shows the result."), lines: [b] };
    const out = placeLinks({
      blocks: [one, two, fig],
      pages: [
        {
          index: 0,
          lines: [a, b],
          links: [
            {
              box: { x: 55 + 5 * 5, y: 103, width: 5, height: 11 },
              target: { pageIndex: 0, y: 500 },
            },
          ],
        },
      ],
    });
    expect(linked((out.blocks[0] as ParagraphBlock).content)).not.toContain("→");
    expect(linked((out.blocks[1] as ParagraphBlock).content)).toContain("[3→#f3]");
  });
});

describe("W-1448 a paragraph after a statement's wide gap introduces no heading", () => {
  const inFace = (l: Line, font: string): Line => ({
    ...l,
    runs: l.runs.map((r) => ({ ...r, font })),
  });
  const prose = (page: number) =>
    spara([
      sline("Some ordinary words of the body text run on.", 50, 200, { page, width: 300 }),
      sline("and more of them.", 50, 212, { page }),
    ]);
  const faced = (text: string, page: number) =>
    spara([inFace(sline(text, 50, 180, { page }), "f2")]);
  it("keeps the line before the gap a paragraph (should fire)", () => {
    const after = { ...prose(2), statementGap: true } as Block;
    const blocks = [
      faced("Results", 0),
      prose(0),
      faced("Discussion", 1),
      prose(1),
      faced("which enjoys", 2),
      after,
    ];
    const out = settleHeadings({ blocks, outline: [], outlineUsable: false, stats: streamStats() });
    const heads = out.blocks.filter((b) => b.kind === "heading");
    expect(heads).toHaveLength(2);
  });
});

describe("W-1444 a reference number does not take the small word after it", () => {
  const build = (width: number) => {
    const target = { x: 55, y: 600, width: 200, height: 20 };
    const head: Block = {
      kind: "heading",
      id: "h",
      pageIndex: 5,
      level: 2,
      content: [plain("4.1 Results")],
      navLabel: "4.1 Results",
      box: target,
    } as HeadingBlock;
    const l = line("in Section 4.1 is shown.", 55, 100);
    const body = { ...para("b", "in Section 4.1 is shown."), lines: [l] };
    const out = placeLinks({
      blocks: [body, head],
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            { box: { x: 55 + 11 * 5, y: 91, width, height: 11 }, target: { pageIndex: 5, y: 600 } },
          ],
        },
      ],
    });
    return linked((out.blocks[0] as ParagraphBlock).content);
  };
  it("drops the word the rectangle reaches into (should fire)", () => {
    expect(build(5 * 5)).toContain("[4.1→#h] is");
  });
  it("keeps the number alone as it is (should not fire)", () => {
    expect(build(3 * 5)).toContain("[4.1→#h] is");
  });
});

describe("W-1445 a URL broken over a line end joins without a space", () => {
  it("joins after a dot before a path and after a bare scheme (should fire)", () => {
    expect(urlContinues("see https://www.example.", "org/abs/1234")).toBe(true);
    expect(urlContinues("https://example.org/files/report.", "en.pdf")).toBe(true);
    expect(urlContinues("Available at https:", "//example.org/x")).toBe(true);
  });
  it("leaves a sentence's end and plain words alone (should not fire)", () => {
    expect(urlContinues("see https://www.example.org.", "The next sentence")).toBe(false);
    expect(urlContinues("as in the paper.", "org/abs")).toBe(false);
    expect(urlContinues("see https://www.example.org.", "in the next")).toBe(false);
    expect(urlContinues("as in the paper.", "en.pdf")).toBe(false);
  });
  it("W-1934: goes on after a DOI with no scheme, and at a mark no sentence opens with", () => {
    expect(urlContinues("doi:10.1038/", "nature10137")).toBe(true);
    expect(urlContinues("https://doi.org/10.1016/j.neuroimage.2021", ".118095, PubMed")).toBe(true);
    expect(urlContinues("https://doi.org/10", ".5281/zenodo.2021")).toBe(true);
    expect(urlContinues("https://www.example.org", "The next line")).toBe(false);
    expect(urlContinues("the ratio 10.5/", "nature")).toBe(false);
    expect(urlContinues("as in the paper", ".118095")).toBe(false);
  });

  it("W-2311: joins an address broken after a dot or a low line", () => {
    const doi = "see https://doi.org/10.1016/j.";
    expect(urlContinues(doi, "wsif.2018.03.006")).toBe(true);
    expect(urlContinues("https://doi.org/10.1080/18902138.2014.", "892289")).toBe(true);
    expect(urlContinues("https://doi.org/10.1016/j.jadohealth.", "2017.11.065")).toBe(true);
    expect(urlContinues("https://doi.org/10.1006/jmva.1995.", "1083. URL")).toBe(true);
    expect(urlContinues("https://www.example.org/report.", "2019. A second title")).toBe(false);
    expect(urlContinues("https://www.example.org/index.", "php?title=Main")).toBe(true);
    expect(urlContinues("https://www.example.org/rules_v0.9.en.", "pdf")).toBe(true);
    expect(urlContinues("https://www.example.org/The_Making_of_a_", "South_Town")).toBe(true);
    // What follows the address is a new sentence, a new entry or a name in small letters.
    expect(urlContinues("https://www.example.org/a.pdf.", "Retrieved in 2012")).toBe(false);
    expect(urlContinues("https://doi.org/10.1007/978-3-319-17464-8_7.", "von Fintel, K.")).toBe(
      false,
    );
    expect(urlContinues("https://doi.org/10.1007/978-3-319-17464-8_7.", "12. Smith, J.")).toBe(
      false,
    );
    expect(urlContinues("as in the paper by j.", "wsif.2018.03.006")).toBe(false);
  });
});

const head = (id: string, text: string, level: number, pageIndex = 0): HeadingBlock => ({
  kind: "heading",
  id,
  pageIndex,
  level,
  content: [plain(text)],
  navLabel: text,
  chapterStart: false,
  source: "style",
});

describe("W-1446 a numbered head set whole in its own line", () => {
  const body = (page: number, y: number) =>
    spara([
      sline(words(60), 50, y, { page, width: 300 }),
      sline(words(60), 50, y + 12, { page, width: 300 }),
      sline("the end of it.", 50, y + 24, { page }),
    ]);
  let parentLevel = 0;
  const build = (text: string, opts: { bold?: boolean } = {}) => {
    const blocks: Block[] = [
      candidate([sline("1. Introduction", 50, 100, { page: 0, size: 14 })], { align: undefined }),
      body(0, 130),
      candidate([sline("2. Setup", 50, 100, { page: 1, size: 14 })], { align: undefined }),
      body(1, 130),
      spara([sline(text, 50, 180, { page: 1, ...opts })]),
      body(1, 200),
    ];
    const out = settleHeadings({ blocks, outline: [], outlineUsable: false, stats: streamStats() });
    const setup = out.blocks.find((b) => b.kind === "heading" && b.navLabel === "2. Setup");
    parentLevel = setup?.kind === "heading" ? setup.level : 99;
    return out.blocks.find((b) =>
      inlineText(b.kind === "heading" || b.kind === "paragraph" ? b.content : []).startsWith("2.1"),
    ) as Block;
  };
  it("makes a bold numbered line a heading under its parent (should fire)", () => {
    const b = build("2.1. Bias-Variance Decomposition", { bold: true });
    expect(b.kind).toBe("heading");
    expect((b as HeadingBlock).level).toBeGreaterThan(parentLevel);
  });
  it("leaves a plain or sentence line a paragraph (should not fire)", () => {
    expect(build("2.1 Results are shown in the table. They hold.", { bold: true }).kind).toBe(
      "paragraph",
    );
    expect(build("2.1. Bias-Variance Decomposition").kind).toBe("paragraph");
  });
});

describe("W-1447 numbered sections one level deeper in the contents", () => {
  it("knows a three-part section number", () => {
    expect(deepSectionEntry("C.3.1. Expectation of the predictor")).toBe(true);
    expect(deepSectionEntry("2.4.1 Results")).toBe(true);
    expect(deepSectionEntry("Generalization of random features.")).toBe(false);
    expect(deepSectionEntry("2.4 Results")).toBe(false);
  });
});

describe("W-1450 an abstract is not a quotation", () => {
  it("unquotes the paragraphs under the abstract's heading only", () => {
    const quoted = (id: string, page: number) =>
      spara(
        [
          sline(words(50), 70, 130, { page, width: 260 }),
          sline("the end of it.", 70, 142, { page }),
        ],
        { id, blockquote: true },
      );
    const blocks: Block[] = [
      candidate([sline("Abstract", 150, 100, { page: 0, size: 14 })]),
      quoted("a1", 0),
      candidate([sline("Introduction", 150, 100, { page: 1, size: 14 })]),
      quoted("q", 1),
    ];
    const out = settleHeadings({ blocks, outline: [], outlineUsable: false, stats: streamStats() });
    expect((out.blocks.find((b) => b.id === "a1") as ParagraphBlock).blockquote).toBeFalsy();
    expect((out.blocks.find((b) => b.id === "q") as ParagraphBlock).blockquote).toBe(true);
  });
});

const zonesOf = (lines: Line[], pageIndex = 0) => {
  const r = { ...region(lines, pageIndex), box: { x: 50, y: 90, width: 300, height: 610 } };
  return { pageIndex, regions: [r], notes: [], continuesNote: false };
};
const classify = (lines: Line[], ctx: Record<string, unknown> = {}, pageIndex = 0) => {
  const zones = zonesOf(lines, pageIndex);
  const s = stats();
  return classifyBlocks(zones, buildParagraphs(zones, s), s, {
    pageCount: 10,
    width: 400,
    height: 800,
    ...ctx,
  });
};

describe("W-1448 a gap inside a statement is no scene break", () => {
  const build = (end: string, next: string) =>
    classify(
      stack([
        full(words(60)),
        short(`${words(30)} and so we have${end}`),
        { c: `${next} ${words(40)}`, s: { y: 160, right: 350 } },
        full(words(60, "ut enim ad minim veniam quis nostrud")),
        short("the end of the paragraph."),
      ]),
    ).blocks.filter((b) => b.kind === "scene-gap").length;
  it("sees no break after a line ending mid-sentence or before 'where' (should fire)", () => {
    expect(build(",", "Then")).toBe(0);
    expect(build(".", "where")).toBe(0);
    expect(build(".", "Theorem 2.1. Let")).toBe(0);
  });
  it("still sees a break between two whole sentences (should not fire)", () => {
    expect(build(".", "Then")).toBe(1);
  });
});

describe("W-1449 a book of statements and proofs has no scene breaks", () => {
  const page = (openers: string[]) => {
    const blocks: Block[] = [];
    openers.forEach((t, k) => {
      blocks.push({ ...para(`b${k}`, t), lines: [line(t, 50, 100 + 30 * k)] });
      blocks.push({ kind: "scene-gap", id: `g${k}`, pageIndex: 0 } as Block);
    });
    return { blocks };
  };
  it("drops every gap in a paper of theorems (should fire)", () => {
    const pages = [
      page(["Theorem 1. Let x.", "Lemma 2. Let y.", "Proof. Clear.", "Corollary 3. So."]),
    ];
    expect(statementBookGaps(pages)).toBe(4);
    expect(pages[0]?.blocks.some((b) => b.kind === "scene-gap")).toBe(false);
  });
  it("keeps a novel's gaps (should not fire)", () => {
    const pages = [page(["It was late.", "Theorem 1. Let x.", "She left."])];
    expect(statementBookGaps(pages)).toBe(0);
    expect(pages[0]?.blocks.filter((b) => b.kind === "scene-gap")).toHaveLength(3);
  });
});

describe("W-1451 a lone numbered point among numbered paragraphs", () => {
  const build = (neighbour: string) =>
    classify(
      stack([
        { c: `(2) ${words(56)}`, s: { right: 350 } },
        short(`${words(30)}.`),
        { c: "(3) Using the bound we conclude.", s: { y: 140 } },
        { c: `${neighbour} ${words(56)}`, s: { y: 160, right: 350 } },
        short(`${words(30)}.`),
      ]),
    ).blocks.map((b) => b.kind);
  it("keeps a short point as a paragraph beside its numbered neighbours (should fire)", () => {
    expect(build("(4)")).not.toContain("list");
  });
});

describe("W-1452 lines with formulas are not verse", () => {
  const build = (rel: string) =>
    buildParagraphs(
      zonesOf(
        stack([
          first(words(60)),
          short(`${words(30)}.`),
          { c: `Where the sea ${rel} the sky`, s: { y: 130 } },
          { c: `And the light ${rel} the shore`, s: { y: 142 } },
          { c: `When the wind ${rel} the rain`, s: { y: 154 } },
          { c: `Then the night ${rel} the day.`, s: { y: 166 } },
          { c: words(56), s: { x: 65, y: 184, right: 350 } },
          short(`${words(30)}.`),
        ]),
      ),
      stats(),
    ).some((p) => p.kind === "verse");
  it("sets short lines with relations as prose (should fire)", () => {
    expect(build("=")).toBe(false);
  });
  it("keeps the same lines without them as verse (should not fire)", () => {
    expect(build("and")).toBe(true);
  });
});

describe("W-2138 (WP-HC) a centred formula keeps the text under it out of its block", () => {
  const build = (rel: string) =>
    buildParagraphs(
      zonesOf(
        stack([
          first(words(60)),
          short(`${words(30)} unsatisfiable:`),
          { c: `F(x, y) ${rel} G(x) and H(y),`, s: { x: 140, y: 126 } },
          full(`where G and H are those of the theorem above, whereas the last one is`, {
            y: 140,
          }),
          short("the relaxation of the condition."),
          first(words(60), { y: 190 }),
          short(`${words(30)}.`),
        ]),
      ),
      stats(),
    ).map((p) => p.lines.map((l) => l.text).join(" / "));
  it("sets the sentence under a display whole, apart from it (should fire)", () => {
    const out = build(":=");
    expect(out.some((t) => t.includes(":=") && t.includes("where"))).toBe(false);
    expect(out).toContain(
      "where G and H are those of the theorem above, whereas the last one is / the relaxation of the condition.",
    );
  });
  it("leaves a centred line with no relation alone (should not fire)", () => {
    const out = build("of");
    expect(out.some((t) => t.includes("F(x, y) of") && t.includes("where"))).toBe(true);
  });
  // (Changed in WP-HC fix) a paragraph's indented first line that falls short of the measure
  // by about its indent holds a relation but is text.
  const prose = (spec: { x: number; right: number }) =>
    buildParagraphs(
      zonesOf(
        stack([
          first(words(60)),
          short(`${words(30)}.`),
          { c: "Secondly, to prove if Y ⊆ X then d(Y, X) ≤ r, we have the sum", s: spec },
          full("for the set Y ⊆ Y' = X + B(0, r), where Y' is the set of those points, and"),
          short("the bound follows."),
        ]),
      ),
      stats(),
    ).map((p) => p.lines.map((l) => l.text).join(" / "));
  it("keeps an indented first line holding a relation with the text under it (should not fire)", () => {
    expect(prose({ x: 65, right: 335 }).some((t) => t.includes("sum / for the set"))).toBe(true);
  });
});

describe("W-1453 a display's first row is not a quotation", () => {
  const build = (end: string) =>
    buildParagraphs(
      zonesOf(
        stack([
          first(words(60)),
          short(`${words(40)} we have:`),
          { c: `E[x] <= d y K (K + l I) y ${end}`, s: { x: 110, y: 140 } },
          { c: `where ${words(54)}`, s: { y: 170, right: 350 } },
          short(`${words(30)}.`),
        ]),
      ),
      stats(),
    ).find((p) => p.lines[0]?.text.startsWith("E[x]"));
  it("does not quote a lone row ending on an operator (should fire)", () => {
    expect(build("+")?.attrs.blockquote).toBeFalsy();
  });
  it("still quotes a lone row set in that ends otherwise (should not fire)", () => {
    expect(build("x")?.attrs.blockquote).toBe(true);
  });
});

describe("W-1454 running text is no heading on weak cues", () => {
  const build = (text: string, size?: number) =>
    classify(
      stack([
        { c: text, s: { y: 100, size } },
        { c: words(56), s: { x: 65, y: 130, right: 350 } },
        full(words(60, "ut enim ad minim veniam quis nostrud")),
        short(`${words(30)}.`),
      ]),
      { previousShort: true },
    ).blocks[0]?.flow?.heading;
  it("rejects a clause with a maths sign or a run-on end (should fire)", () => {
    expect(build("For any z ∈ C, we define the function g by")).toBeUndefined();
    expect(build("We define the holomorphic function of")).toBeUndefined();
  });
  it("still takes a short title after a short page (should not fire)", () => {
    expect(build("The Long Way Home")).toBeDefined();
  });
  it("takes no small bare number for a title after a short page (W-43)", () => {
    expect(build("The Long Way Home", 7)).toBeDefined();
    expect(build("38", 7)).toBeUndefined();
  });
  it("takes no drawn arrow and no table that shows something for a title (W-2130)", () => {
    expect(build("Pressure ------> response", 14)).toBeUndefined();
    expect(build("جدول يمثل الفواصل", 14)).toBeUndefined();
    expect(build("Pressure and response", 14)).toBeDefined();
    expect(build("جدول المحتويات", 14)).toBeDefined();
  });
});

describe("W-1455 a title page's affiliations are the author line's notes", () => {
  const sup = (text: string): Inline => ({ kind: "text", text, style: { sup: true } });
  const title: HeadingBlock = { ...head("p1-b1", "A Study of Things", 1), chapterStart: true };
  const authors: ParagraphBlock = {
    ...para("p1-b2", ""),
    content: [plain("Ann Lee "), sup("* 1"), plain(" Bo Wu "), sup("1 2")],
  };
  const body = para("p1-b3", "We use the norm throughout this work.");
  const zone = () => {
    const runs = [
      run("*", 61, 700, { size: 6, script: "sup" }),
      run("Equal contribution", 65, 700),
      run("1", 160, 700, { size: 6, script: "sup" }),
      run("Some University", 165, 700),
    ];
    const l2 = [run("2", 61, 712, { size: 6, script: "sup" }), run("Another Institute", 65, 712)];
    return [
      line("*Equal contribution 1Some University", 61, 700, { runs }),
      line("2Another Institute", 61, 712, { runs: l2 }),
    ];
  };
  it("links each mark's first place to its note (should fire)", () => {
    const out = linkFootnotes({
      blocks: [title, authors, body],
      zones: [{ pageIndex: 0, lines: zone() }],
    });
    const notes = out.blocks.filter((b) => b.kind === "note");
    expect(notes.map((n) => (n.kind === "note" ? n.marker : ""))).toEqual(["*", "1", "2"]);
    const byline = out.blocks.find((b) => b.id === "p1-b2") as ParagraphBlock;
    expect(byline.content.filter((i) => i.kind === "noteref")).toHaveLength(3);
    // The notes follow the author line.
    expect(out.blocks.findIndex((b) => b.kind === "note")).toBe(
      out.blocks.findIndex((b) => b.id === "p1-b2") + 1,
    );
  });
});

describe("W-1456 a float waits for its sentence's end", () => {
  const two = [line("a", 50, 100), line("b", 50, 112)];
  const fig: FigureBlock = {
    kind: "figure",
    id: "f",
    pageIndex: 1,
    imageId: "i",
    width: 1,
    alt: "",
    float: "figure",
  };
  const display = para("d", "E[L(f)] = L(E[f]) + E[Var f]", { align: "center" });
  it("moves past the display and the 'where' line (should fire)", () => {
    const blocks = [
      para("p", "as in Geman et al. (1992)", { lines: two }),
      fig,
      display,
      para("w", "where D is the data."),
      para("n", "Next paragraph."),
    ];
    expect(floatsAfterSentence(blocks).map((b) => b.id)).toEqual(["p", "d", "w", "f", "n"]);
  });
  it("stays after a sentence's end, or when nothing ends it (should not fire)", () => {
    const ended = [para("p", "as in Geman.", { lines: two }), fig, display, para("w", "where D.")];
    expect(floatsAfterSentence(ended).map((b) => b.id)).toEqual(["p", "f", "d", "w"]);
    const open = [para("p", "as in Geman", { lines: two }), fig, para("n", "Next one.")];
    expect(floatsAfterSentence(open).map((b) => b.id)).toEqual(["p", "f", "n"]);
  });
});
