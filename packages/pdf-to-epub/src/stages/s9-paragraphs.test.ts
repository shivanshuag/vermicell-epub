import { describe, expect, it } from "vitest";
import { hasCorpus, realPages, truth } from "../../test/corpus.ts";
import {
  first,
  full,
  line,
  type RunSpec,
  region,
  short,
  stack,
  stats,
  words,
} from "../../test/synthetic-lines.ts";
import type { PageZones } from "../types.ts";
import { findNoteZone } from "./s8-footnote-zones.ts";
import {
  buildParagraphs,
  codeLike,
  contentsEntry,
  endsSentenceText,
  hadRoom,
  listMarker,
  regionFrame,
  sceneSymbol,
} from "./s9-paragraphs.ts";

const zonesOf = (lines: ReturnType<typeof stack>): PageZones => ({
  pageIndex: 0,
  regions: [region(lines)],
  notes: [],
  continuesNote: false,
});
const paras = (items: Parameters<typeof stack>[0], opts?: Parameters<typeof stack>[1]) =>
  buildParagraphs(zonesOf(stack(items, opts)), stats());
const texts = (ps: ReturnType<typeof paras>) => ps.map((p) => p.lines.map((l) => l.text).join(" "));

describe("S9 notes under a chart", () => {
  const under = (opening: string) =>
    paras([
      full(`${opening} ${words(50)}`),
      short("Deflator of the year."),
      short("Source: The office, Outlook."),
    ]);
  it("go on in their second line, and are no verse (W-2081)", () => {
    const got = under("Notes:");
    expect(got.map((p) => p.kind)).not.toContain("verse");
    expect(got[0]?.lines).toHaveLength(2);
  });
});

describe("S9 helpers", () => {
  it("W-34: room is the next line's first word plus slack", () => {
    const s = stats();
    const frame = regionFrame(region(stack([full(words(60)), short("short line")])), s);
    const l1 = line("ends here at 250", { x: 50 }); // 16 chars → right 130
    expect(hadRoom(l1, line("word"), frame)).toBe(true);
    const l2 = line(words(58), { x: 50 });
    expect(hadRoom(l2, line("someverylongword"), frame)).toBe(false);
  });
  it("W-34: a quantity's letter goes with the relation after it", () => {
    const frame = regionFrame(region(stack([full(words(60)), short("short line")])), stats());
    const l1 = line("x".repeat(56), { x: 50 }); // ends at 330, 20 short of the edge
    expect(hadRoom(l1, line("(𝑁 = 96, 2 trials each)"), frame)).toBe(false);
    expect(hadRoom(l1, line("(𝑁 values, 2 trials each)"), frame)).toBe(true);
  });
  it("W-39: formulas in smaller type don't make a paragraph of body-size words small", () => {
    const small = (first: string) =>
      paras([
        {
          c: [
            { text: first, size: 8 },
            { text: "among them it had the largest", size: 10 },
          ],
          s: { size: 8 },
        },
      ])[0]?.attrs.small;
    expect(small("(𝑡 = 23.786, 𝑝 = 4.7×10−7, 𝑡 = 12.5, 𝑝 = 3.1×10−5)")).toBeFalsy();
    // the same in letters is small type
    expect(small("(for every one of the older men and the women here)")).toBe(true);
  });
  it("W-1080: a line that reads as code", () => {
    expect(codeLike("ls | xargs mv -t ../d --")).toBe(true);
    expect(codeLike("wget [option]... [URL]...")).toBe(true);
    expect(codeLike("$ make")).toBe(true);
    expect(codeLike("ISBN 978-1-23456-789-7")).toBe(false);
    expect(codeLike("{ann, bob}@example.edu")).toBe(false);
    expect(codeLike("make check")).toBe(false);
    expect(codeLike(">>> import math")).toBe(true);
    expect(codeLike("gnuplot> set key off")).toBe(true);
    expect(codeLike("CHAPTER 1 – THE SILENCE / 36")).toBe(false);
    expect(codeLike("book) whether")).toBe(false);
  });
  it("W-35: sentence ends, with closers and abbreviations", () => {
    expect(endsSentenceText("He left.")).toBe(true);
    expect(endsSentenceText("“Go!”")).toBe(true);
    expect(endsSentenceText("and then,")).toBe(false);
  });
  it("W-62: list markers", () => {
    expect(listMarker(line("• apples"))?.family).toBe("bullet");
    expect(listMarker(line("2. pears"))?.family).toBe("digit");
    expect(listMarker(line("(iv) plums"))?.family).toBe("roman");
    expect(listMarker(line("plain text"))).toBeUndefined();
    // W-2292: the key to a chart's sign.
    expect(listMarker(line("■ - cells with the protein"))).toBeUndefined();
    expect(listMarker(line("■ cells with the protein"))?.family).toBe("bullet");
    // W-1081: the dingbat bullets S2 writes as their own characters.
    expect(listMarker(line("❒ Get away from windows"))?.family).toBe("bullet");
    expect(listMarker(line("❖ Item"))?.family).toBe("bullet");
    // Changed in WP-H round: a year at a line start is not a marker.
    expect(listMarker(line("(2022) offers a way to"))).toBeUndefined();
    expect(listMarker(line("2019. Title of the work"))).toBeUndefined();
  });
  it("W-68 and W-66 symbols and entries", () => {
    expect(sceneSymbol("* * *")).toBeTruthy();
    expect(sceneSymbol("Hello")).toBeUndefined();
    // W-2265: the number with its label, in one piece or three.
    const frame = regionFrame(region(stack([full(words(60))])), stats());
    const cell = (...runs: RunSpec[]) => {
      const l = line([{ text: "2.1 In search of a word" }, ...runs]);
      return contentsEntry(l, { ...frame, right: l.box.x + l.box.width });
    };
    const entry = { title: "2.1 In search of a word", page: "11" };
    expect(cell({ text: "p. 11", gap: "tab" })).toEqual(entry);
    expect(
      cell({ text: "p", gap: "tab" }, { text: ".", gap: "none" }, { text: "11", gap: "space" }),
    ).toEqual(entry);
    // The end of a sentence or a reference is no page number.
    expect(cell({ text: "p. 11", gap: "space" })).toBeNull();
    expect(cell({ text: "see p. 11", gap: "tab" })).toBeNull();
    expect(contentsEntry(line("Down the Rabbit-Hole . . . . . 12"))).toEqual({
      title: "Down the Rabbit-Hole",
      page: "12",
    });
  });
});

describe("S9 paragraphs", () => {
  it("W-2118: a note whose number had a column of its own starts at the number", () => {
    // Body text first, so that the notes' text stands at the paragraphs' indent.
    const body = [first(words(56)), full(words(60)), full(words(60)), short("the end.")];
    const lines = stack([...body, ...body, full(`71 ${words(57)}`), full(`72 ${words(57)}`)]);
    const lengths = (ls: typeof lines) =>
      buildParagraphs(zonesOf(ls), stats()).map((p) => p.lines.length);
    expect(lengths(lines)).toEqual([4, 4, 2]);
    expect(lengths(lines.map((l, k) => (k > 7 ? { ...l, entry: true } : l)))).toEqual([4, 4, 1, 1]);
  });
  it("splits indented paragraphs at the indent", () => {
    const ps = paras([
      first(words(56)),
      full(words(60)),
      short("and stopped."),
      first(words(56)),
      short("the end."),
    ]);
    expect(ps).toHaveLength(2);
    expect(ps.map((p) => p.kind)).toEqual(["prose", "prose"]);
    expect(ps[0]?.attrs.indented).toBe(true);
  });

  it("splits block paragraphs at a gap (W-36 a)", () => {
    const lines = stack([full(words(60)), short("ends here.")]);
    const more = stack([full(words(60)), short("and here.")], { y: 100 + 2 * 12 + 18 });
    const ps = buildParagraphs(zonesOf([...lines, ...more]), stats());
    expect(ps).toHaveLength(2);
  });

  it("joins a short comma line whose next word would not fit (W-38 fixture)", () => {
    // The line ends 40 pt short but the next word is longer than that.
    const ps = paras([
      first(words(56)),
      { c: `${words(50)},`, s: {} },
      full(`${"incomprehensibilities".repeat(2)} ${words(15)}`),
      short("done."),
    ]);
    expect(ps).toHaveLength(1);
  });

  it("splits after a sentence end with room (W-36 e)", () => {
    const ps = paras([full(words(60)), short("It ended."), full(words(60)), short("Again.")]);
    expect(texts(ps)).toHaveLength(2);
  });

  it("does not take a numbered paragraph for a list item", () => {
    const ps = paras([
      first(`1. Moral philosophy, or the science of human nature, may be treated`),
      full(words(60)),
      short("the end."),
    ]);
    expect(ps).toHaveLength(1);
    expect(ps[0]?.item).toBeUndefined();
  });

  it("marks list items (W-62)", () => {
    const ps = paras(["• apples", "• pears", "• plums"]);
    expect(ps).toHaveLength(3);
    expect(ps.every((p) => p.item?.family === "bullet")).toBe(true);
  });

  it("never takes a title in display type for verse (W-38, changed in WP-F3)", () => {
    const lines = stack(
      [
        { c: "On Reform", s: { x: 50, size: 30, y: 100 } },
        { c: "Spaces and Pathways", s: { x: 50, size: 30, y: 136 } },
        full(words(60), { y: 200 }),
        full(words(60), { y: 214 }),
        short("the end.", { y: 228 }),
      ],
      { lp: 14 },
    );
    const r = region(lines);
    const ps = buildParagraphs(
      { pageIndex: 0, regions: [r], notes: [], continuesNote: false },
      stats(),
    );
    expect(ps.map((p) => p.kind)).not.toContain("verse");
    expect(texts(ps)[0]).toBe("On Reform Spaces and Pathways");
  });

  it("reads a list of abbreviations with their meanings as prose (W-38, changed in WP-HI)", () => {
    const kinds = (rows: string[]) => {
      const lines = stack(
        rows.map((c) => ({ c, s: { x: 50 } })),
        { lp: 14 },
      );
      const r = { ...region(lines), box: { x: 50, y: 90, width: 420, height: 70 } };
      return buildParagraphs(
        { pageIndex: 0, regions: [r], notes: [], continuesNote: false },
        stats(),
      ).map((p) => p.kind);
    };
    expect(
      kinds([
        "Abbreviations: DBP, binding protein; PTH,",
        "parathyroid hormone; SNS, sick nonseptic; TLR,",
        "Toll receptor; VDR, vitamin D",
        "receptor in foals.",
      ]),
    ).not.toContain("verse");
    // Lines of a poem with semicolons and names keep their form.
    expect(
      kinds([
        "O Rome, my country; O Troy,",
        "The mother of heroes; O Greece,",
        "Lone mother of dead empires;",
        "They come to thee in sorrow",
      ]),
    ).toEqual(["verse"]);
  });

  it("keeps verse lines (W-38): short lines starting with capitals", () => {
    const lines = stack(
      [
        { c: "Success is counted sweetest", s: { x: 100 } },
        { c: "By those who ne'er succeed.", s: { x: 100 } },
        { c: "To comprehend a nectar", s: { x: 100 } },
        { c: "Requires sorest need.", s: { x: 100 } },
      ],
      { lp: 14 },
    );
    // The page's text block (S6), not just the poem's own box.
    const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 60 } };
    const ps = buildParagraphs(
      { pageIndex: 0, regions: [r], notes: [], continuesNote: false },
      stats(),
    );
    expect(ps.map((p) => p.kind)).toEqual(["verse"]);
    expect(ps[0]?.lines).toHaveLength(4);
  });

  it("reads a paragraph with a line back from a picture as it reads the others (W-2112)", () => {
    const kinds = (edge: boolean) => {
      const lines = stack(
        ["The rain fell", "All of the day.", "The wind blew hard.", "The boats were in."].map(
          (c) => ({
            c,
            s: { x: 100 },
          }),
        ),
        { lp: 14 },
      );
      if (edge) (lines[0] as (typeof lines)[0]).figureEdge = true;
      const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 60 } };
      return buildParagraphs(
        { pageIndex: 0, regions: [r], notes: [], continuesNote: false },
        stats(),
      ).map((p) => p.kind);
    };
    expect(kinds(false)).toEqual(["verse"]);
    expect(kinds(true)).not.toContain("verse");
  });

  it("makes a monospace run a code block (W-41)", () => {
    const ps = paras([
      full(words(60)),
      short("Run this:"),
      [{ text: "const a = 1;", mono: true }],
      [{ text: "  return a;", mono: true }],
    ]);
    expect(ps.at(-1)?.kind).toBe("code");
    expect(ps.at(-1)?.lines).toHaveLength(2);
  });

  it("makes a lone mono line between prose a code block (W-1080)", () => {
    const ps = paras([
      full(words(60)),
      short("For example, run this:"),
      [{ text: "ls | xargs mv -t ../d --", mono: true }],
      full(words(60)),
      short("The end of it."),
    ]);
    const lone = ps.find((p) => p.lines[0]?.text.startsWith("ls |"));
    expect(lone?.kind).toBe("code");
    expect(lone?.lines).toHaveLength(1);
    // A wholly bold mono line is a head in a typewriter face, not code.
    const bold = paras([
      full(words(60)),
      short("The end of it."),
      [{ text: "Options", mono: true, bold: true }],
      full(words(60)),
    ]);
    expect(bold.find((p) => p.lines[0]?.text === "Options")?.kind).toBe("prose");
    // A line of one token (a URL, an address, a number) belongs to what is around it.
    for (const t of [
      "https://example.org/a/b",
      "help@example.org",
      "7171",
      "framework-beta.",
      "ISBN 978-1-23456-789-7",
      "These pictures were taken by the probe’s (second) camera on the way",
    ]) {
      const ps2 = paras([
        full(words(60)),
        short("The end of it."),
        [{ text: t, mono: true }],
        full(words(60)),
      ]);
      expect(ps2.find((p) => p.lines[0]?.text === t)?.kind).toBe("prose");
    }
  });

  it("marks a centred line (W-39)", () => {
    const ps = paras([full(words(60)), short("The end of it."), { c: "Chapter 2", s: { x: 178 } }]);
    expect(ps.at(-1)?.attrs.align).toBe("center");
  });
});

// Real books, through the real S1–S7 (test/corpus.ts). A few pages each.
const norm = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

describe.skipIf(!hasCorpus("frankenstein"))("S9 on frankenstein", () => {
  it("keeps the first sample paragraph of Letter 1 whole across its pages", async () => {
    const { pages, stats: st } = await realPages("frankenstein", 7, 9);
    const ps = pages.flatMap((p) => buildParagraphs(findNoteZone(p.page.index, p.regions, st), st));
    const sample = truth("frankenstein").paragraphs[0];
    const all = ps.map((p) => norm(p.lines.map((l) => l.text).join(" ")));
    const at = all.findIndex((t) => t.startsWith(norm(sample.start)));
    expect(at).toBeGreaterThanOrEqual(0);
    // Continued only by the first paragraph of the next page (S12 joins those), never split.
    let text = all[at] as string;
    let k = at;
    while (!text.endsWith(norm(sample.end)) && k + 1 < ps.length) {
      k++;
      expect(ps[k]?.pageIndex).not.toBe(ps[k - 1]?.pageIndex);
      text += all[k];
    }
    expect(text.endsWith(norm(sample.end))).toBe(true);
  });
});

describe.skipIf(!hasCorpus("dickinson"))("S9 on dickinson", () => {
  it("keeps the first poem's lines separate", async () => {
    const { pages, stats: st } = await realPages("dickinson", 0, 12);
    const ps = pages.flatMap((p) => buildParagraphs(findNoteZone(p.page.index, p.regions, st), st));
    const rows = new Set(
      ps.filter((p) => p.kind === "verse").flatMap((p) => p.lines.map((l) => norm(l.text))),
    );
    for (const l of truth("dickinson").verse[0].lines) expect(rows.has(norm(l))).toBe(true);
  });
});

describe("W-38 flush-right lines are not verse (changed in paper round)", () => {
  it("reads short lines that all end at the same right edge as prose", () => {
    const lines = stack(
      [
        { c: "Abstract. We study the", s: { x: 100, right: 260 } },
        { c: "Gibbs measure of a", s: { x: 100, right: 260 } },
        { c: "Hamiltonian system and", s: { x: 100, right: 260 } },
        { c: "Prove it is unique.", s: { x: 100 } },
      ],
      { lp: 14 },
    );
    const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 60 } };
    const ps = buildParagraphs(
      { pageIndex: 0, regions: [r], notes: [], continuesNote: false },
      stats(),
    );
    expect(ps.map((p) => p.kind)).not.toContain("verse");
  });
});

describe("W-383 flush-right blocks", () => {
  it("a ragged-left block set flush right is one paragraph", () => {
    const rows = [
      "A big year for the",
      "society: after many",
      "decades of its own work,",
      "a mission is set.",
    ];
    const lefts = [260, 250, 230, 255];
    const lines = stack(rows.map((t, i) => ({ c: t, s: { x: lefts[i], right: 350 } })));
    const ps = buildParagraphs(zonesOf(lines), stats());
    expect(texts(ps)).toEqual([rows.join(" ")]);
  });

  it("a flush-right line that ends a sentence still ends its paragraph", () => {
    const rows = ["The first entry", "of the year ends.", "The second entry", "goes on here."];
    const lefts = [250, 240, 260, 270];
    const lines = stack(rows.map((t, i) => ({ c: t, s: { x: lefts[i], right: 350 } })));
    const ps = buildParagraphs(zonesOf(lines), stats());
    expect(texts(ps)[0]).toBe("The first entry of the year ends.");
  });
});

describe("W-2035 pieces of one row are no line steps", () => {
  it("keeps a paragraph whole on a page of cut formulas", () => {
    // A line may start with a name's capital, so only the step says that it goes on.
    const text = [
      full("Under the Markov model each state follows from the last"),
      full("Markov chain state, and the walk is as long as it was in"),
      short("the papers before."),
    ];
    // Formulas whose second piece stands on the same row, a little lower.
    const formulas = Array.from({ length: 5 }, (_, i) => [
      { c: `X = f${i}`, s: { y: 200 + 20 * i } },
      { c: `where y${i}`, s: { x: 120, y: 201 + 20 * i } },
    ]).flat();
    const ps = paras([...text, ...formulas]);
    expect(ps[0]?.lines).toHaveLength(3);
  });
});

describe("W-2099 the next of a run of paragraphs numbered in levels", () => {
  // No full stop ends a line in Thai, so only the number and the indent part these.
  const long = "ให้เขียนชื่อผู้แต่งเป็นภาษาอังกฤษไว้ในวงเล็บต่อจากชื่อเรื่องภาษาไทย";
  const rows = (second: string, x = 74) =>
    stack([
      { c: `2.3. ${long}`, s: { x: 74, right: 350 } },
      { c: long, s: { x: 50, right: 350 } },
      { c: `${second} ${long}`, s: { x, right: 350 } },
      { c: "ชื่อเรื่อง", s: { x: 50, right: 90 } },
    ]);
  const opens = (lines: ReturnType<typeof rows>) =>
    buildParagraphs(zonesOf(lines), stats()).map((p) => p.lines[0]?.text.split(" ")[0]);

  it("starts a paragraph at the next number", () => {
    expect(opens(rows("2.4."))).toEqual(["2.3.", "2.4."]);
  });
  it("goes on at another number, or one at the margin (should not fire)", () => {
    expect(opens(rows("2.7."))).toEqual(["2.3."]);
    expect(opens(rows("3.4."))).toEqual(["2.3."]);
    expect(opens(rows("2.4.", 50))).toEqual(["2.3."]);
  });
});

describe("W-2364 a heading that S5 kept", () => {
  const plan = stack([
    short("a plan for the towns"),
    short("the aims"),
    short("a school in each"),
    short("a well by the road"),
    short("a bridge at the mill"),
  ]);
  const sizes = (lines: typeof plan) =>
    buildParagraphs(zonesOf(lines), stats()).map((p) => p.lines.length);
  it("is a paragraph of its own (should fire)", () => {
    const kept = plan.map((l, k) => (k === 1 ? { ...l, returned: true as const } : l));
    expect(sizes(kept).slice(0, 2)).toEqual([1, 1]);
  });
  it("is one of the lines when S5 never took it (should not fire)", () => {
    expect(sizes(plan)[0]).toBeGreaterThan(2);
  });
});

describe("S9 repeated abbreviation in ragged prose", () => {
  const paragraph = (ending: string, start: string, right = 315) =>
    paras([
      first("The original study of several species looked at factors", { right: 342 }),
      full(`that affect DNA synthesis. The samples yielded ${ending}`, { right }),
      full(`${start} fragments which were examined to determine whether`, { right: 334 }),
      full("the species shared a common ancestor in the recent past"),
      short("or further back."),
    ]);

  it("continues through a repeated abbreviation surrounded by lower-case wraps", () => {
    expect(paragraph("the", "DNA")).toHaveLength(1);
  });

  it("keeps the break after a stop, on a short line or before a new abbreviation", () => {
    expect(paragraph("results.", "DNA")).toHaveLength(2);
    expect(paragraph("the", "DNA", 180)).toHaveLength(2);
    expect(paragraph("the", "RNA")).toHaveLength(2);
  });
});

describe("S9 a larger numbered Chinese heading beside body text", () => {
  const read = (size: number, pitch = 23.5, title = "（五）展覽介紹") => {
    const lines = stack([
      short("前文完。", { size: 11, y: 100 }),
      short(title, { size, y: 132 }),
      short("1.開幕日活動包括工作坊。", { size: 11, y: 164 }),
    ]);
    return buildParagraphs(
      zonesOf(lines),
      stats({ bodySize: 11, linePitch: pitch, paraPitch: 30.5 }),
    ).map((p) => p.lines.length);
  };

  it("keeps a heading separate when a few extra body lines shift the book spacing", () => {
    expect(read(12.5, 22.5)).toEqual([1, 1, 1]);
    expect(read(12.5)).toEqual([1, 1, 1]);
  });
  it("does not treat an ordinary parenthesis as a heading", () => {
    expect(read(12.5, 23.5, "（展覽）介紹")).toEqual([3]);
  });
  it("still wraps a heading before a smaller numbered paragraph", () => {
    const lines = stack([
      full("（四）日常使用的物品", { size: 12.5, y: 100 }),
      short("與製作工藝", { x: 88, size: 12.5, y: 119 }),
      short("1.展品包括不同年代的作品。", { size: 11, y: 151 }),
    ]);
    expect(
      buildParagraphs(
        zonesOf(lines),
        stats({ bodySize: 11, linePitch: 23.5, paraPitch: 30.5 }),
      ).map((p) => p.lines.length),
    ).toEqual([2, 1]);
  });
  it("keeps a short numbered title over an indented Chinese paragraph", () => {
    const lines = stack([
      short("2.圖書館藏品", { size: 11, y: 100 }),
      full("今年新增展品來自不同地區", { x: 72, size: 11, y: 128 }),
      short("與不同年代。", { size: 11, y: 150 }),
    ]);
    expect(
      buildParagraphs(
        zonesOf(lines),
        stats({ bodySize: 11, linePitch: 23.5, paraPitch: 30.5 }),
      ).map((p) => p.lines.length),
    ).toEqual([1, 2]);
  });
  it("leaves a numbered item together when the first line fills its column", () => {
    const lines = stack([
      full("2.這是一個跨行的完整句子", { size: 11, y: 100 }),
      full("在下一行繼續", { x: 72, size: 11, y: 128 }),
      short("直到句尾。", { size: 11, y: 150 }),
    ]);
    expect(
      buildParagraphs(
        zonesOf(lines),
        stats({ bodySize: 11, linePitch: 23.5, paraPitch: 30.5 }),
      ).map((p) => p.lines.length),
    ).toEqual([3]);
  });
});

describe("W-36 rows of marks", () => {
  const ticks = (mark: string, last = 345) => [
    line("Team", { x: 50, y: 100 }),
    line(mark, { x: 295, y: 100 }),
    line(mark, { x: 320, y: 100 }),
    line(mark, { x: last, y: 100 }),
    line("Delivery date", { x: 50, y: 112 }),
    line(mark, { x: 295, y: 112 }),
    line(mark, { x: last, y: 112 }),
    line("Annual cost", { x: 50, y: 124 }),
    line(mark, { x: 320, y: 124 }),
    line(mark, { x: last, y: 124 }),
  ];
  it("keeps repeated marks with the label at their left even at the right margin", () => {
    const got = buildParagraphs(zonesOf(ticks("X")), stats());
    expect(texts(got)).toEqual(["Team X X X", "Delivery date X X", "Annual cost X X"]);
    expect(got.every((p) => p.kind === "prose")).toBe(true);
  });

  it("keeps a single tick with its label between two rows of several ticks", () => {
    const rows = ticks("✓", 340);
    rows.splice(6, 1);
    const got = buildParagraphs(zonesOf(rows), stats());
    expect(texts(got)).toEqual(["Team ✓ ✓ ✓", "Delivery date ✓", "Annual cost ✓ ✓"]);
  });
  it("leaves a single row, other literals, offset labels and marks on another line alone", () => {
    const first = ticks("X").slice(0, 7);
    const offset = [...first];
    offset[4] = line("Delivery date", { x: 100, y: 112 });
    const lower = first.map((l) => (l.text === "X" ? { ...l, baseline: l.baseline + 8 } : l));
    const wide = first.map((l) => (l.baseline > 100 ? { ...l, baseline: l.baseline + 30 } : l));
    for (const control of [first.slice(0, 4), ticks("A"), offset, lower, wide]) {
      const got = buildParagraphs(zonesOf(control), stats());
      expect(
        got.some((p) => p.kind === "prose" && p.lines.length >= 3 && p.lines[0]?.text === "Team"),
      ).toBe(false);
    }
  });
});
