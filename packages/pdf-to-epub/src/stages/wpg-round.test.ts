// WP-G round: text hidden by a clip (W-133), join health that counts order breaks (W-84),
// headings in a face of their own (W-42), pages drawn sideways (W-04).

import { describe, expect, it } from "vitest";
import { makePdf, readPages } from "../../test/pdf.ts";
import { line, stats, para as streamPara } from "../../test/stream.ts";
import type { Block, Line, PageLines } from "../types.ts";
import { settleHeadings } from "./s14-headings.ts";
import { joinHealth, orderHealth, qualityGate, retention } from "./s17-quality.ts";

describe("W-133 text the clip hides (WP-G)", () => {
  it("drops text drawn outside its clip, keeps the rest (should fire)", async () => {
    const box = { x: 40, y: 200, width: 200, height: 60 };
    const bytes = await makePdf([
      {
        texts: [
          { text: "Visible body text on the page.", x: 40, y: 80 },
          // A pasted page cut down to its picture: one line inside the window, one outside.
          { text: "Label inside the window", x: 50, y: 230, clip: box },
          { text: "Hidden manuscript line", x: 50, y: 400, clip: box },
        ],
      },
    ]);
    const [page] = await readPages(bytes);
    const text = page?.items.map((i) => i.text).join(" ") ?? "";
    expect(text).toContain("Visible body text");
    expect(text).toContain("Label inside the window");
    expect(text).not.toContain("Hidden manuscript");
  });

  it("W-2060: keeps a line that starts left of its clip and shows most of its width", async () => {
    const box = { x: 140, y: 200, width: 300, height: 60 };
    const bytes = await makePdf([
      {
        texts: [
          { text: "Visible body text on the page.", x: 40, y: 80 },
          { text: "120. An entry whose number hangs past the edge", x: 134, y: 230, clip: box },
          { text: "Text of a cell that print cuts", x: 118, y: 215, clip: box },
          // Only the last letters of this one reach into the window.
          { text: "A pasted page's hidden words", x: 20, y: 250, clip: box },
        ],
      },
    ]);
    const [page] = await readPages(bytes);
    const text = page?.items.map((i) => i.text).join(" ") ?? "";
    expect(text).toContain("120. An entry whose number");
    expect(text).not.toContain("hidden words");
    expect(text).not.toContain("that print cuts");
    expect(page?.dropped?.map((d) => d.text).join(" ")).toContain("hidden words");
  });

  // pdf.js reads the words after a wide blank as an item of their own.
  const head = "1.6.          Heat Production Efficiency";
  const formula = { x: 90, y: 336, width: 30, height: 12 };

  it("W-2368: keeps the words after a wide blank beside a formula's hidden sign", async () => {
    const bytes = await makePdf([
      {
        texts: [
          { text: head, x: 72, y: 293, size: 12 },
          { text: "Q", x: 91, y: 293.8, size: 9, font: "Courier", clip: formula },
        ],
      },
    ]);
    const [page] = await readPages(bytes);
    expect(page?.items.length).toBeGreaterThan(1);
    expect(page?.items.map((i) => i.text).join(" ")).toContain("Heat Production Efficiency");
  });

  it("W-2368: drops a hidden line's later words beside a shown sign (should not fire)", async () => {
    const bytes = await makePdf([
      {
        texts: [
          { text: "Body text of the page.", x: 40, y: 80 },
          { text: head, x: 72, y: 293, size: 12, clip: formula },
          { text: "Q", x: 60, y: 293.8, size: 9, font: "Courier" },
        ],
      },
    ]);
    const [page] = await readPages(bytes);
    const text = page?.items.map((i) => i.text).join(" ") ?? "";
    expect(text).toContain("Body text");
    expect(text).not.toContain("Efficiency");
  });

  it("W-2368: drops a formula's sign whose clip shows only the empty top of its box", async () => {
    const band = { x: 60, y: 295, width: 200, height: 7.4 };
    const page = (hidden: boolean) =>
      makePdf([
        {
          texts: [
            { text: "Body text of the page.", x: 40, y: 80 },
            { text: "1,162", x: 185, y: 309.1, size: 9.9, font: "Courier", clip: band },
            ...(hidden
              ? [{ text: "100", x: 145, y: 316.7, size: 9.9, font: "Courier" as const, clip: band }]
              : []),
          ],
        },
      ]);
    const read = async (hidden: boolean) =>
      (await readPages(await page(hidden)))[0]?.items.map((i) => i.text).join(" ");
    expect(await read(true)).toBe("Body text of the page.");
    // Nothing else is hidden by that band: the text stays.
    expect(await read(false)).toContain("1,162");
  });

  it("keeps everything when nothing is clipped (should not fire)", async () => {
    const bytes = await makePdf([
      {
        texts: [
          { text: "One line.", x: 40, y: 80 },
          { text: "Another line.", x: 40, y: 400 },
        ],
      },
    ]);
    const [page] = await readPages(bytes);
    expect(page?.items.map((i) => i.text).join(" ")).toContain("Another line.");
  });
});

const para = (text: string, pageIndex = 0): Block =>
  ({
    kind: "paragraph",
    id: text.slice(0, 8),
    pageIndex,
    content: [{ kind: "text", text }],
  }) as Block;

describe("W-84 counts splits that break the reading order (WP-G)", () => {
  it("does not count a sentence running around an equation or an image (should not fire)", () => {
    const h = joinHealth([
      para("the distance between the points being"),
      para("x′ = ct′"),
      para("from which, by division, the expression follows."),
    ]);
    expect(h.broken).toBe(0);
  });

  it("does not count an affiliation label (should not fire)", () => {
    const h = joinHealth([
      para("Cantonal Hospital, Rorschacher Strasse 95, St. Gallen, Switzerland"),
      para("b Breast Center, St. Gallen Cantonal Hospital, Switzerland"),
    ]);
    expect(h.broken).toBe(0);
  });

  it("still counts a split at a page break the joiner missed (should fire)", () => {
    const h = joinHealth([
      para("Ultimately, we provide comprehensive proof that", 1),
      para("the healthy brain is indeed in a critical state.", 2),
    ]);
    expect(h.broken).toBe(1);
  });

  it("counts the split around a bare page number (should fire)", () => {
    const h = joinHealth([
      para("persecution for the faith, enduring hardship"),
      para("1"),
      para("and suffering as the prophets of old did for standing up for the truth."),
    ]);
    expect(h.broken).toBe(1);
  });

  it("still counts a split inside a page (should fire)", () => {
    const h = joinHealth([
      para(
        "health. Antiviral drugs are crucial for managing viral infections, yet their effects on",
      ),
      para("these drugs might induce oxidative stress and the implications for maternal health."),
    ]);
    expect(h.broken).toBe(1);
  });
});

const inFace = (l: Line, font: string): Line => ({
  ...l,
  runs: l.runs.map((r) => ({ ...r, font })),
});
const prose = (page: number) =>
  streamPara([
    line("Some ordinary words of the body text run on.", 50, 200, { page, width: 300 }),
    line("and more of them.", 50, 212, { page }),
  ]);
const faced = (text: string, page: number, font = "f2") =>
  streamPara([inFace(line(text, 50, 180, { page }), font)]);

describe("W-42 face cue: headings in a face of their own (WP-G)", () => {
  it("makes short paragraphs in a heading face headings (should fire)", () => {
    const blocks = [
      faced("Patients and methods", 0),
      prose(0),
      faced("Statistical analysis", 1),
      prose(1),
      faced("Results", 2),
      prose(2),
    ];
    const out = settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() });
    expect(out.blocks.filter((b) => b.kind === "heading")).toHaveLength(3);
  });

  it("leaves a face used mostly for whole prose paragraphs alone (should not fire)", () => {
    const long = (page: number) =>
      streamPara([
        inFace(line("A quoted letter set in another face, line one.", 50, 200, { page }), "f2"),
        inFace(line("and its second line ends the sentence.", 50, 212, { page }), "f2"),
      ]);
    const blocks = [
      faced("Dear Sir", 0),
      prose(0),
      long(0),
      long(1),
      long(2),
      faced("Yours", 2),
      prose(2),
    ];
    const out = settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() });
    expect(out.blocks.some((b) => b.kind === "heading")).toBe(false);
  });

  it("does not fire on the body face (should not fire)", () => {
    const blocks = [faced("Results", 0, "f1"), prose(0), faced("Discussion", 1, "f1"), prose(1)];
    const out = settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() });
    expect(out.blocks.some((b) => b.kind === "heading")).toBe(false);
  });
});

describe("W-04 a page drawn sideways is read turned back (WP-G)", () => {
  it("turns a page whose text is all at a quarter turn (should fire)", async () => {
    const texts = Array.from({ length: 8 }, (_, i) => ({
      text: `Row ${i} of a landscape table set sideways`,
      x: 60 + 20 * i,
      y: 500,
      rotate: 90,
    }));
    const [page] = await readPages(await makePdf([{ texts }]));
    expect(page?.items.every((i) => Math.abs(i.angle) < 1)).toBe(true);
    expect(page?.width).toBeGreaterThan(page?.height ?? 0);
  });

  it("keeps a page with one sideways stamp upright (should not fire)", async () => {
    const texts = [
      ...Array.from({ length: 8 }, (_, i) => ({
        text: `Line ${i} of ordinary upright body text`,
        x: 40,
        y: 80 + 20 * i,
      })),
      { text: "Downloaded from the archive", x: 400, y: 500, rotate: 90 },
    ];
    const [page] = await readPages(await makePdf([{ texts }]));
    expect(page?.width).toBeLessThan(page?.height ?? 0);
  });
});

describe("W-83 list labels are kept, not lost (WP-G round 2)", () => {
  it("counts a list's markers as kept text (should not fire)", () => {
    const items = Array.from({ length: 4 }, (_, k) => ({
      marker: `${k + 1}.`,
      content: [{ kind: "text" as const, text: "ab" }],
    }));
    const list = { kind: "list", ordered: true, items, pageIndex: 0 } as unknown as Block;
    // Extracted "1. ab" ×4: 12 characters, 8 of them in the items' text.
    expect(retention([list], 12).retention).toBe(1);
  });
});

describe("W-84 gives up only when the book's line order breaks the PDF's (WP-G round 2)", () => {
  // Two columns of four lines each, drawn column by column.
  const words = ["the next words of", "this sentence go on", "and on without", "a stop here"];
  const col = (x: number, first: number) =>
    words.map((t, k) => {
      const l = line(`${t} ${x}`, x, 100 + 12 * k, { width: 150 });
      return { ...l, runs: l.runs.map((r) => ({ ...r, order: first + k })) };
    });
  const left = col(50, 0);
  const right = col(250, 4);
  const lines = [{ index: 0, lines: [...left, ...right] } as unknown as PageLines];
  const gate = (blocks: Block[]) =>
    qualityGate({ blocks, extractedChars: 1, pages: 1, hasStructure: true, lines });

  it("ships split sentences whose lines keep the PDF's order (should not fire)", () => {
    // Every column cut into paragraphs mid-sentence, but each line follows the one before.
    const blocks = [left, right].flatMap((c) => [
      streamPara(c.slice(0, 2)),
      streamPara(c.slice(2)),
    ]);
    expect(joinHealth(blocks).brokenFraction).toBeGreaterThan(0.1);
    expect(orderHealth(lines, blocks).broken).toBe(0);
    expect(gate(blocks).giveUp).toBeUndefined();
  });

  it("gives up when the columns are woven together (should fire)", () => {
    const blocks = left.map((l, k) => streamPara([l, right[k] as Line]));
    expect(orderHealth(lines, blocks).broken).toBeGreaterThan(0);
    expect(gate(blocks).giveUp?.code).toBe("quality-joins");
  });
});
