// Unit tests for the X4 round's rule changes that have no better home: W-36(c), W-39, W-42,
// W-89 title and the W-92 equation markup.

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { line, page as pageOf, run } from "../../test/lines.ts";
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
import { renderBlocks } from "../epub/xhtml.ts";
import { dropClusterCopies, splitTrailingScripts } from "../extract/pdfjs.ts";
import type { Block, BookStats, FigureBlock, PageBlocks, RawItem } from "../types.ts";
import { fontStyle } from "./fonts.ts";
import { cleanRuns, insertSpaces } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { type BlockContext, classifyBlocks } from "./s10-block-types.ts";
import { inlineText } from "./s11-inline-styles.ts";
import {
  applyMask,
  cropBox,
  detectPageFloats,
  floatMetrics,
  placeFloats,
  proseInside,
  retargetNav,
  splitEquationNumbers,
  trimWhite,
} from "./s16-floats.ts";
import { tableGrid } from "./s16-tables.ts";
import { isByline, markTitleBlocks, moveLicenceNotes, titleFromPages } from "./s16-title.ts";

function page(items: Item[], c: Partial<BlockContext> = {}, s: BookStats = stats()): PageBlocks {
  const lines = stack(items);
  const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 610 } };
  const zones = { pageIndex: 0, regions: [r], notes: [], continuesNote: false };
  return classifyBlocks(zones, buildParagraphs(zones, s), s, {
    pageCount: 100,
    width: 400,
    height: 800,
    ...c,
  });
}

const text = (pb: PageBlocks) =>
  pb.blocks.map((b) => (b.kind === "paragraph" ? inlineText(b.content) : b.kind));

describe("X4 round", () => {
  it("W-36(c): a section title a little larger than the body ends at the body text", () => {
    const pb = page([
      full("5.3 Context Matrix and Typical Patterns of the Data", { size: 11.6 }),
      first(words(56)),
      short("the end."),
    ]);
    expect(text(pb)[0]).toBe("5.3 Context Matrix and Typical Patterns of the Data");
    expect(pb.blocks[0]?.flow?.heading?.cues).toContain("size");
  });

  it("W-39: a title centred on the book's measure is centred on a shifted page", () => {
    const shifted = stats({ pages: { 0: { left: 70, indent: 85, right: 350, width: 280 } } });
    const pb = page(
      [{ c: "A Small Matter", s: { x: 165 } }, first(words(56), { y: 130 }), short("the end.")],
      {},
      shifted,
    );
    const h = pb.blocks[0];
    expect(h?.kind === "paragraph" && h.align).toBe("center");
  });

  it("W-42: the mid-sentence veto holds only for the page's first text", () => {
    const items: Item[] = [
      { c: "carried on from the page before.", s: { x: 50 } },
      { c: "A Small Matter", s: { x: 165, y: 130 } },
      first(words(56), { y: 160 }),
      short("the end."),
    ];
    const pb = page(items, { previousMidSentence: true });
    expect(pb.blocks[0]?.flow?.heading).toBeUndefined();
    expect(pb.blocks[1]?.flow?.heading?.cues).toEqual(["centred"]);
  });

  it("W-89: the title is the largest text on the first pages, lines joined", () => {
    const lines = [
      line("arXiv:2401.00001v1", 20, 400, { size: 10 }),
      line("CRITICAL THRESHOLD FOR WEAKLY INTERACTING LOG-", 80, 100, { size: 14 }),
      line("CORRELATED FOCUSING GIBBS MEASURES", 120, 118, { size: 14 }),
      line("TADAHIRO OH AND ANOTHER AUTHOR", 150, 150, { size: 10 }),
      line(words(80), 50, 200, { size: 10 }),
    ];
    expect(titleFromPages([{ lines }], 10)).toBe(
      "CRITICAL THRESHOLD FOR WEAKLY INTERACTING LOG-CORRELATED FOCUSING GIBBS MEASURES",
    );
    // A title in body-size capitals: the first lines of page 1 in that style.
    const caps = [
      line("CRITICAL THRESHOLD FOR WEAKLY INTERACTING", 136, 123, { size: 11 }),
      line("LOG-CORRELATED FOCUSING GIBBS MEASURES", 149, 137, { size: 11 }),
      line("DAMIANO GRECO AND TADAHIRO OH", 129, 167, { size: 9 }),
      line(words(80), 50, 200, { size: 11 }),
    ];
    expect(titleFromPages([{ lines: caps }], 10.9)).toBe(
      "CRITICAL THRESHOLD FOR WEAKLY INTERACTING LOG-CORRELATED FOCUSING GIBBS MEASURES",
    );
    // Nothing stands out from the body: no title.
    expect(titleFromPages([{ lines: [line(words(80), 50, 200)] }], 10)).toBeUndefined();
  });

  it("W-70: a gap scene break next to a placed float goes, unless the contents point at it", async () => {
    const para = (id: string, y: number): Block => ({
      kind: "paragraph",
      id,
      pageIndex: 0,
      content: [{ kind: "text", text: "Some prose." }],
      lines: [line("Some prose.", 50, y)],
    });
    const gap = (id: string): Block => ({ kind: "scene-gap", id, pageIndex: 0 }) as Block;
    const blocks = [para("p1-b1", 100), gap("p1-b9"), para("p1-b2", 300), gap("p1-b10")];

    const rgba = { data: new Uint8ClampedArray(4 * 4 * 4).fill(255), width: 4, height: 4 };
    const run = () =>
      placeFloats({
        blocks,
        floats: [
          {
            id: "float-p1-1",
            pageIndex: 0,
            kind: "figure",
            box: { x: 50, y: 150, width: 300, height: 100 },
            text: "",
          },
        ],
        render: async () => ({ rgba }),
        bodySize: 10,
        columnWidth: () => 300,
      });
    const kinds = (r: Awaited<ReturnType<typeof run>>) => r.blocks.map((b) => b.id);
    // The float lands after the last block: the gap before it was its space; the gap between
    // two paragraphs stays.
    expect(kinds(await run())).toEqual(["p1-b1", "p1-b9", "p1-b2", "float-p1-1"]);
    // A contents entry at a block that went away points at the next one still there.
    const after = (await run()).blocks;
    expect(
      retargetNav(
        [{ label: "x", target: "gone", children: [] }],
        ["gone", "p1-b10", "p1-b2"],
        after,
      ),
    ).toEqual([{ label: "x", target: "p1-b2", children: [] }]);
  });

  it("W-92: the equation number follows its picture in the same block", () => {
    const eq: FigureBlock = {
      kind: "figure",
      id: "float-p2-1",
      pageIndex: 1,
      imageId: "float-p2-1",
      width: 1,
      alt: "Equation (1.1): x = y",
      float: "equation",
      number: "1.1",
    };
    const html = renderBlocks([eq], {
      images: {
        "float-p2-1": {
          href: "images/float-p2-1.png",
          mediaType: "image/png",
          bytes: new Uint8Array(),
        },
      },
    });
    expect(html).toMatch(
      /<div id="float-p2-1" class="equation"><img [^>]*\/><span class="eqno">\(1\.1\)<\/span><\/div>/,
    );
  });
});

describe("X4 round, second pass", () => {
  const mk = (text: string, x: number, width: number, font = "f", baseline = 200) =>
    ({
      text,
      x,
      y: baseline - 10,
      width,
      height: 11,
      baseline,
      size: 11,
      angle: 0,
      font,
      dir: "ltr",
    }) as RawItem;

  it("W-92: an equation number at the line's end is split off as its own line", () => {
    const l = line("", 100, 200, { runs: [run("x = y + z", 100, 200), run("(2)", 400, 200)] });
    const p = pageOf(0, [l]);
    splitEquationNumbers(p, 10);
    expect(p.lines.map((x) => x.text)).toEqual(["x = y + z", "(2)"]);
    // Prose that ends in a bracket keeps it.
    const prose = line("", 100, 200, {
      runs: [run("as shown in the last section of the paper", 100, 200), run("(2)", 400, 200)],
    });
    const q = pageOf(0, [prose]);
    splitEquationNumbers(q, 10);
    expect(q.lines).toHaveLength(1);
  });

  it("W-92: the crop stops at prose lines above and below and at the number beside", () => {
    const above = line("the text just above the display runs on here", 50, 190);
    const eq = { ...line("x = y", 150, 205), float: "float-p0-1" };
    const no = { ...line("(3)", 330, 205), float: "float-p0-1" };
    const below = line("and the text just below the display goes on", 50, 220);
    const p = pageOf(0, [above, eq, no, below]);
    const f = {
      id: "float-p0-1",
      pageIndex: 0,
      kind: "equation" as const,
      box: eq.box,
      text: "x = y",
    };
    const c = cropBox(f, p, 10);
    expect(c.y).toBeGreaterThanOrEqual(190 + 0.22 * 10);
    expect(c.y + c.height).toBeLessThanOrEqual(220 - 0.76 * 10);
    expect(c.x + c.width).toBeLessThanOrEqual(330);
    expect(c.x).toBeLessThan(150);
  });

  it("W-92: a picture is cut to its ink, and masked prose is painted out around kept glyphs", () => {
    const w = 10;
    const data = new Uint8ClampedArray(w * w * 4).fill(255);
    const dot = (x: number, y: number) => data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
    dot(5, 5);
    dot(1, 1);
    const px = { width: w, height: w, data };
    applyMask(px, { x: 0, y: 0, width: 10, height: 10 }, [{ x: 0, y: 0, width: 3, height: 3 }], []);
    expect(data[(1 * w + 1) * 4]).toBe(255);
    const t = trimWhite(px, { x: 0, y: 0, width: 10, height: 10 }, 1);
    expect(t.box).toEqual({ x: 4, y: 4, width: 3, height: 3 });
    // A kept box survives the mask.
    dot(1, 1);
    applyMask(
      px,
      { x: 0, y: 0, width: 10, height: 10 },
      [{ x: 0, y: 0, width: 3, height: 3 }],
      [{ x: 1, y: 1, width: 1, height: 1 }],
    );
    expect(data[(1 * w + 1) * 4]).toBe(0);
  });

  it("W-126: the title paragraph and the line of names under it get their own roles", () => {
    expect(isByline("Jane Q. Doe and John Smith")).toBe(true);
    expect(isByline("We study the free field on the torus.")).toBe(false);
    const para = (t: string, align?: "center") =>
      ({ kind: "paragraph", pageIndex: 0, content: [{ kind: "text", text: t }], align }) as Block;
    const out = markTitleBlocks(
      [
        para("A Gibbs Measure", "center"),
        para("Jane Doe and John Smith", "center"),
        para("Abstract text."),
      ],
      "A Gibbs Measure",
    );
    expect(out.map((b) => (b.kind === "paragraph" ? b.role : undefined))).toEqual([
      "title",
      "byline",
      undefined,
    ]);
  });

  it("W-119: a cluster copy shifted onto its base, and one leading the next item, are dropped", () => {
    const shifted = [mk("ड़ू", 100, 8), { ...mk("ू", 104, 0), baseline: 202.5 }];
    expect(dropClusterCopies(shifted).map((i) => i.text)).toEqual(["ड़ू"]);
    const lead = [mk("ग", 100, 6), mk("ईं", 106, 6), mk("ईं हल्", 108, 20)];
    const got = dropClusterCopies(lead);
    expect(got.map((i) => i.text)).toEqual(["ग", "ईं", " हल्"]);
    expect(got[2]?.x).toBe(112);
  });

  it("W-08: a narrow gap at a change of font between letters is a word space", () => {
    const a = { ...run("fr", 0, 10), font: "a" };
    const b = { ...run("can", 11, 10), font: "b" };
    expect(insertSpaces([a, b]).map((g) => g.gapBefore)).toEqual(["none", "space"]);
    const c = { ...run("can", 11, 10), font: "a" };
    expect(insertSpaces([a, c]).map((g) => g.gapBefore)).toEqual(["none", "none"]);
  });
});

describe("X4 round, third pass", () => {
  const mk = (text: string, x: number, width: number, extra: Partial<RawItem> = {}) =>
    ({
      text,
      x,
      y: (extra.baseline ?? 200) - 0.8 * (extra.size ?? 10),
      width,
      height: extra.size ?? 10,
      baseline: 200,
      size: 10,
      angle: 0,
      font: "it",
      dir: "ltr",
      ...extra,
    }) as RawItem;

  it("W-127: a variable's lowered trailing letters, shown by the space after them, are a subscript", () => {
    // "In" reported as one 10 pt item 11 wide: I is 6 wide, n is 5 at full size, 3.5 drawn.
    const items = [
      mk("In", 100, 11),
      mk(" ", 109.5, 2.5, { size: 7, baseline: 202 }),
      mk("is", 113, 8, { font: "rm" }),
      // The same variable at a line's end, nothing after it: split the same way.
      mk("In", 300, 11),
    ];
    const got = splitTrailingScripts(items);
    expect(got.map((i) => i.text)).toEqual(["I", "n", " ", "is", "I", "n"]);
    expect(got[0]?.width).toBeCloseTo(6);
    expect(got[1]).toMatchObject({ x: 106, size: 7, baseline: 202 });
    expect(got[5]).toMatchObject({ size: 7, baseline: 202 });
    expect(got[4]?.width).toBeCloseTo(6);
  });

  it("W-127: a script tucked under the next item's start, or words back at full size, split", () => {
    // "vf" whose next item (another font, same baseline) starts 1.5 inside its extent.
    const tucked = splitTrailingScripts([mk("vf", 100, 11), mk("=", 109.5, 6, { font: "rm" })]);
    expect(tucked.map((i) => i.text)).toEqual(["v", "f", "="]);
    expect(tucked[1]?.size).toBeCloseTo(7);
    expect(tucked[1]?.baseline).toBeGreaterThan(200);
    // The middle of a word is no variable: accented letters from a font of their own.
    const rm = { font: "rm" };
    const word = [mk("inflama", 60, 40, rm), mk("çã", 100, 11), mk("o", 109.5, 6, rm)];
    expect(splitTrailingScripts(word)).toBe(word);
    // Nor are letters set apart.
    const apart = [mk("vf", 100, 11, { setApart: true }), mk("o", 109.5, 6, rm)];
    expect(splitTrailingScripts(apart)).toBe(apart);
    // A variable with an accent, an accented index and an ordinal's raised letter split as before.
    for (const [text, after] of [
      ["ân", "="],
      ["vẋ", "="],
      ["vẋ", "is"],
      ["nº", "is"],
    ] as const) {
      const got = splitTrailingScripts([
        mk("where ", 60, 36, rm),
        mk(text, 100, 11),
        mk(after, 109.5, 6, rm),
      ]);
      expect(got.map((i) => i.text)).toEqual(["where ", ...text, after]);
    }
    // A plain word in another font, not overlapping, is left alone.
    const plain = [mk("is", 100, 8), mk("x", 110, 5, { font: "rm" })];
    expect(splitTrailingScripts(plain)).toBe(plain);
    // "dc and" reported in the script's size: "and" goes back to the full size and line.
    const back = splitTrailingScripts([
      mk("dc and", 100, 25, { size: 7, baseline: 202 }),
      mk(" ", 140, 2.5),
    ]);
    expect(back.map((i) => i.text)).toEqual(["dc", "and", " "]);
    expect(back[0]).toMatchObject({ size: 7, baseline: 202 });
    expect(back[1]).toMatchObject({ size: 10, baseline: 200 });
  });

  it("W-92: another display's lines are masked, a big operator's generously, own runs kept", () => {
    const own = { ...line("x = y", 150, 205), float: "float-p0-1", furniture: "float" as const };
    const next = {
      ...line("F = ∫", 150, 230),
      float: "float-p0-2",
      furniture: "float" as const,
    };
    const p = pageOf(0, [own, next]);
    const f = { id: "float-p0-1", pageIndex: 0, kind: "equation" as const, box: own.box, text: "" };
    const mask = proseInside(f, { x: 100, y: 180, width: 200, height: 60 }, p);
    expect(mask).toHaveLength(1);
    const m = mask[0] as { x: number; y: number; width: number; height: number };
    // The operator's top reaches 1.6 em above its baseline, and past its advance.
    expect(m.y).toBeLessThanOrEqual(230 - 1.6 * 10 + 0.01);
    expect(m.x).toBeLessThan(150);
    // Its own line is never in the mask.
    expect(m.y).toBeGreaterThan(205);
  });

  it("W-92: a tall display's first-row number clips its side, not its top", () => {
    const fl = { float: "float-p0-1", furniture: "float" as const };
    const row1 = { ...line("a = b + c", 150, 200), ...fl };
    const row2 = { ...line("= d + e", 160, 250), ...fl };
    const no = { ...line("(4a)", 275, 200), ...fl };
    const p = pageOf(0, [row1, row2, no]);
    const box = { x: 150, y: 192, width: 120, height: 62 };
    const c = cropBox({ id: "float-p0-1", pageIndex: 0, kind: "equation", box, text: "" }, p, 10);
    expect(c.y).toBeLessThan(192);
    expect(c.x + c.width).toBeLessThanOrEqual(275);
  });
});

describe("X4 round, fourth pass", () => {
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  const prose = (_from: number, n: number, y: number) =>
    Array.from({ length: n }, (_, k) =>
      line(`${"word ".repeat(13)}text`.slice(0, 64), 50, y + 12 * k),
    );

  it("W-92: a short row ending in a formula keeps the formula as a picture", () => {
    const step = line("3: Compute norm: N2 ←", 50, 250);
    // The norm's tall bars give it a row of its own (its baseline sits a little higher).
    const norm = line("‖∆i‖ ∑ ∆", 170, 247, { style: maths });
    const p = pageOf(0, [...prose(0, 14, 60), step, norm, ...prose(20, 14, 270)]);
    const e = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(e?.box.x).toBe(170);
    expect(p.lines.find((l) => l.text === step.text)?.furniture).toBeUndefined();
  });

  it("W-92: the same formula with the sentence running on after it stays text", () => {
    const head = line("for any norm, where", 50, 250);
    const norm = line("‖∆i‖ ∑ ∆", 150, 247, { style: maths });
    const tail = line("is the limit of", 210, 250);
    const p = pageOf(0, [...prose(0, 14, 60), head, norm, tail, ...prose(20, 14, 270)]);
    expect(detectPageFloats(p, floatMetrics([p])).some((f) => f.kind === "equation")).toBe(false);
  });

  it("W-92: a stray piece of a text row a full row under a display leaves it", () => {
    const fn = line("taking the value", 60, 300, { size: 9 });
    const tail = line("λ.", 142, 300, { size: 9, row: 250 });
    const rowA = line("sup ‖ ∑ ∫ ‖", 150, 250, { style: maths });
    const rowB = line("< ∞.", 230, 250, { style: maths });
    const no = line("(1.12)", 350, 250);
    // S3 gave the footnote's last word the display's row, so it came in the display's segment.
    const p = pageOf(0, [...prose(0, 14, 60), rowA, rowB, no, fn, tail]);
    const e = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(e?.number).toBe("1.12");
    expect(p.lines.find((l) => l.text === "λ.")?.furniture).toBeUndefined();
  });

  it("W-92: a numbered left-hand side over a display opening with '=' starts the display", () => {
    const lhs = line("", 50, 250, {
      runs: [run("PairAcc(", 50, 250), run("p, S)", 90, 250, { style: maths })],
    });
    const no = line("(1)", 350, 250);
    const rhs = line("= ∑ p(a | F) = a(q, c)", 80, 264, { style: maths });
    const p = pageOf(0, [...prose(0, 14, 60), lhs, no, rhs, ...prose(0, 4, 290)]);
    const e = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(e?.number).toBe("1");
    expect(e?.box.x).toBe(50);
  });

  const s3 = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0);

  it("W-11: an exponent over a footnote's line joins that line, not a line of its own", () => {
    const body = Array.from({ length: 12 }, (_, k) =>
      item("body text set at the page's size, long enough", 50, 100 + 14 * k, { size: 11 }),
    );
    const note = item("approximation (1 − ∆ + ε∆", 50, 400, { size: 9, width: 110 });
    const exp = item("2", 160, 395, { size: 6, width: 3 });
    const after = item(") of the operator", 163, 400, { size: 9, width: 70 });
    const got = s3([...body, note, exp, after]).filter((l) => l.baseline > 390);
    expect(got).toHaveLength(1);
    expect(got[0]?.runs.find((r) => r.text === "2")?.script).toBe("sup");
  });

  it("W-12: a short piece's symbol, not its longer subscript, sets the reference", () => {
    const got = s3([
      item("V", 100, 200, { size: 8, width: 7 }),
      item("gg", 107, 202.5, { size: 5.3, width: 3.4 }),
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]?.runs.map((r) => r.script)).toEqual([undefined, "sub"]);
  });

  it("W-59: URW's Medi and Libertine's T-codes are bold and italic", () => {
    const st = (name: string) => fontStyle({ id: "f", name });
    expect(st("PWXWQN+NimbusRomNo9L-Medi").bold).toBe(true);
    expect(st("CKDMYO+LinLibertineTB")).toMatchObject({ bold: true, italic: false });
    expect(st("OWNRYM+LinLibertineTI")).toMatchObject({ bold: false, italic: true });
    expect(st("LinLibertineTBI")).toMatchObject({ bold: true, italic: true });
    expect(st("GNTMEY+LinLibertineT")).toMatchObject({ bold: false, italic: false });
  });

  it("W-114: a page-wide figure is drawn about FLOAT_ZOOM_PX across; an equation is not", async () => {
    const scales: Record<string, number> = {};
    const rgba = { data: new Uint8ClampedArray(4 * 4 * 4).fill(255), width: 4, height: 4 };
    const fl = (id: string, kind: "figure" | "equation", y: number) => ({
      id,
      pageIndex: y < 300 ? 0 : 1,
      kind,
      box: { x: 50, y, width: 466, height: 100 },
      text: "",
    });
    await placeFloats({
      blocks: [],
      floats: [fl("float-p1-1", "figure", 100), fl("float-p2-1", "equation", 400)],
      render: async (_p, o) => {
        scales[(o.box?.y ?? 0) < 300 ? "figure" : "equation"] = o.scale;
        return { rgba };
      },
      bodySize: 10,
      columnWidth: () => 240,
    });
    expect((scales.figure ?? 0) * 470).toBeGreaterThan(1900);
    expect(scales.equation).toBe(3);
  });

  const para = (id: string, lines: ReturnType<typeof line>[], extra: Partial<Block> = {}) =>
    ({
      kind: "paragraph",
      id,
      pageIndex: 0,
      lines,
      content: [{ kind: "text", text: lines.map((l) => l.text).join(" ") }],
      ...extra,
    }) as Block;

  it("W-128: the title and the author block below it keep the PDF's centring and lines", () => {
    // A two-column page: S9 read the centred title as right-aligned in the left column.
    const title = para("p1-b1", [line("Less Noise in Deep Training", 200, 100, { size: 15 })], {
      align: "right",
    } as Partial<Block>);
    const names = para("p1-b2", [
      line("Anna Moreno, Johan Smith and Christina Example", 180, 130),
      line("Example University", 250, 142),
    ]);
    const mail = {
      ...para("p1-b3", [line("amoreno@example.edu", 252, 154)]),
      blockquote: true,
    } as Block;
    const abs = para("p1-b4", [line("Abstract", 278, 180)]);
    const got = markTitleBlocks([title, names, mail, abs], "Less Noise in Deep Training");
    expect(got.map((b) => b.id)).toEqual(["p1-b1", "p1-b2", "p1-b4"]);
    expect(got[0]).toMatchObject({ role: "title", align: "center" });
    const by = got[1] as Extract<Block, { kind: "paragraph" }>;
    expect(by).toMatchObject({ role: "byline", align: "center" });
    expect(by.content.filter((x) => x.kind === "break")).toHaveLength(2);
    expect(inlineText(by.content)).toContain("amoreno@example.edu");
  });

  it("W-128: a title in two paragraphs is one; flush-left authors stay flush left, marks merged", () => {
    const t1 = para("p1-b1", [line("Adjustable Context Sensitivity", 114, 100, { size: 17 })]);
    const t2 = para("p1-b2", [line("and the Dial Behind It", 114, 120, { size: 17 })]);
    const by = {
      kind: "verse",
      id: "p1-b3",
      pageIndex: 0,
      lines: [line("Alice Example D,@ Bo Sample", 114, 150), line("Univ. A Univ. B", 114, 162)],
      rows: [
        [
          { kind: "text", text: "Alice Example" },
          { kind: "text", text: "D", style: { sup: true, smallCaps: true } },
          { kind: "text", text: ",", style: { sup: true, italic: true } },
          { kind: "text", text: "@", style: { sup: true } },
          { kind: "text", text: " Bo Sample" },
        ],
        [{ kind: "text", text: "Univ. A Univ. B" }],
      ],
    } as Block;
    const got = markTitleBlocks(
      [t1, t2, by],
      "Adjustable Context Sensitivity and the Dial Behind It",
    );
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ role: "title", align: "left" });
    const b = got[1] as Extract<Block, { kind: "paragraph" }>;
    expect(b.role).toBe("byline");
    expect(b.content).toContainEqual({ kind: "text", text: "D,@", style: { sup: true } });
  });

  it("W-129: a first page's licence box moves to the end of the front matter, small", () => {
    const heading = (id: string, text: string) =>
      ({ kind: "heading", id, pageIndex: 0, level: 1, content: [{ kind: "text", text }] }) as Block;
    const box = para("p1-b8", [
      line("This work is licensed under a Creative Commons Attribution 4.0 License.", 50, 600),
      line("Conf ’25, Sometown, Country", 50, 612),
      line("© 2025 Copyright held by the owner/author(s).", 50, 624),
      line("ISBN 978-0-00-000000-0/2025/08", 50, 636),
    ]);
    const blocks = [
      heading("p1-b4", "Abstract"),
      para("p1-b5", [line("We propose a method.", 50, 100)]),
      { kind: "scene-gap", id: "p1-b17", pageIndex: 0 } as Block,
      box,
      para("p1-b9", [line("anomaly detection, spectral methods", 50, 300)]),
      heading("p1-b15", "1 Introduction"),
    ];
    const got = moveLicenceNotes(blocks);
    expect(got.map((b) => b.id)).toEqual(["p1-b4", "p1-b5", "p1-b9", "p1-b8", "p1-b15"]);
    const note = got[3] as Extract<Block, { kind: "paragraph" }>;
    expect(note.small).toBe(true);
    expect(note.content.filter((x) => x.kind === "break")).toHaveLength(3);
  });
});

describe("W-130: tables of real text are HTML tables", () => {
  const rule = (x: number, y: number, width: number, height = 0) => ({
    box: { x, y, width, height },
    stroke: true,
    fill: false,
  });
  const tline = (cells: Array<[string, number]>, baseline: number) => ({
    ...line("", 0, baseline, { runs: cells.map(([t, x]) => run(t, x, baseline)) }),
    float: "t",
  });
  const box = { x: 50, y: 80, width: 300, height: 100 };

  it("rules frame a booktabs table: one row per first-column entry, notes outside the frame", () => {
    const lines = [
      tline(
        [
          ["Season", 60],
          ["North", 200],
          ["South", 280],
        ],
        100,
      ),
      tline(
        [
          ["Spring", 60],
          ["128", 200],
          ["117", 280],
        ],
        120,
      ),
      tline(
        [
          ["Summer", 60],
          ["142", 200],
          ["131", 280],
        ],
        132,
      ),
      tline(
        [
          ["Winter", 60],
          ["86", 200],
          ["79", 280],
        ],
        144,
      ),
      tline([["Source: survey.", 60]], 165),
    ];
    const pg = pageOf(0, lines, {
      paths: [rule(55, 88, 290), rule(55, 106, 290), rule(55, 150, 290)],
    });
    const g = tableGrid(pg, "t", box, 10);
    expect(g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")))).toEqual([
      ["Season", "North", "South"],
      ["Spring", "128", "117"],
      ["Summer", "142", "131"],
      ["Winter", "86", "79"],
    ]);
    expect(g?.head).toBe(1);
    expect(g?.notes?.map((l) => l.text)).toEqual(["Source: survey."]);
  });

  it("falls back to the picture when a word under the header crosses a column", () => {
    const lines = [
      tline(
        [
          ["Name", 60],
          ["A", 200],
          ["B", 280],
        ],
        100,
      ),
      tline(
        [
          ["x", 60],
          ["1", 200],
          ["2", 280],
        ],
        115,
      ),
      tline(
        [
          ["y", 60],
          ["3", 200],
          ["4", 280],
        ],
        130,
      ),
      tline([["a long sentence running across", 60]], 145),
    ];
    const ruled = { paths: [rule(190, 85, 0, 70), rule(270, 85, 0, 70)] };
    expect(tableGrid(pageOf(0, lines.slice(0, 3), ruled), "t", box, 10)?.rows).toHaveLength(3);
    expect(tableGrid(pageOf(0, lines, ruled), "t", box, 10)).toBeUndefined();
  });

  it("writes thead/th and tbody/td, so a narrow-screen 'header: value' form can be built", () => {
    const fig: FigureBlock = {
      kind: "figure",
      id: "float-p1-1",
      pageIndex: 0,
      imageId: "",
      width: 1,
      alt: "Table 1",
      float: "table",
      table: true,
      grid: {
        head: 1,
        rows: [
          [
            { content: [{ kind: "text", text: "Season" }] },
            { content: [{ kind: "text", text: "North" }] },
          ],
          [
            { content: [{ kind: "text", text: "Spring" }] },
            { content: [{ kind: "text", text: "128" }] },
          ],
        ],
      },
    } as FigureBlock;
    const html = renderBlocks([fig], { images: {} });
    expect(html).toContain(
      '<thead><tr><th scope="col">Season</th><th scope="col">North</th></tr></thead>',
    );
    expect(html).toContain('<tbody><tr><th scope="row">Spring</th><td>128</td></tr></tbody>');
    expect(html).not.toContain("<img");
  });
});
