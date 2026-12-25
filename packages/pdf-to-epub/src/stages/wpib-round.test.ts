// The ring of a list drawn as a letter "o" (W-2160), and a bulleted item over several lines that
// is no verse (W-2161).

import { describe, expect, it } from "vitest";
import { run } from "../../test/lines.ts";
import { type Item, line, region, stack, stats } from "../../test/synthetic-lines.ts";
import type { PageLines, Run } from "../types.ts";
import { mapRingBullets } from "./s2-glyphs.ts";
import { orderPage } from "./s6-reading-order.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { classifyBlocks } from "./s10-block-types.ts";

const fixed = (r: Run): Run => ({ ...r, style: { ...r.style, mono: true } });
const texts = (runs: Run[]) => mapRingBullets(runs).map((r) => r.text);
const row = (y: number, gap: number, text: string): Run[] => {
  const o = run("o", 60, y);
  return [o, run(text, o.x + o.width + gap, y)];
};

describe("W-2160 a ring drawn as the letter o is a bullet", () => {
  it("reads a fixed-pitch o before text in another font (should fire)", () => {
    const [o, text] = row(100, 9, "Strongly agree") as [Run, Run];
    const out = mapRingBullets([fixed(o), text]);
    expect(out.map((r) => r.text)).toEqual(["◦", "Strongly agree"]);
    expect(out[0]?.style.mono).toBe(false);
  });

  it("reads an o in the font of the text on two rows with one tab (should fire)", () => {
    expect(texts([...row(100, 14, "Agree"), ...row(114, 14, "Disagree")])).toEqual([
      "◦",
      "Agree",
      "◦",
      "Disagree",
    ]);
  });

  it("reads the ring at the right of text that runs from right to left (should fire)", () => {
    const text = run("מסכים מאוד", 60, 100);
    expect(texts([text, fixed(run("o", text.x + text.width + 9, 100))])[1]).toBe("◦");
  });

  it("leaves one such row, a word's space, a listing and an o inside a row (should not fire)", () => {
    const [o, text] = row(100, 9, "x = 1") as [Run, Run];
    expect(texts(row(100, 14, "Agree"))[0]).toBe("o");
    expect(texts([...row(100, 2.5, "homem"), ...row(114, 2.5, "menino")])[0]).toBe("o");
    expect(texts([fixed(o), fixed(text)])[0]).toBe("o");
    expect(texts([run("ou", 40, 100), fixed(o), text])[1]).toBe("o");
    // A column of a table with the Spanish "o" ("or") between two others.
    const cells = (y: number) => [run("si", 0, y), run("o", 60, y), run("tal vez", 80, y)];
    expect(texts([...cells(100), ...cells(114)])[1]).toBe("o");
  });
});

describe("W-2160 a regular bullet before bold text", () => {
  const cut = (turn: string, x: number) =>
    buildParagraphs(
      {
        pageIndex: 0,
        regions: [
          region(
            stack([
              {
                c: [
                  { text: "•" },
                  { text: "The clinic calls every patient back within", bold: true },
                ],
                s: { x: 65, right: 350 },
              },
              { c: [{ text: turn, bold: true }], s: { x } },
            ]),
          ),
        ],
        notes: [],
        continuesNote: false,
      },
      stats(),
    ).length;
  // The text of the item starts a bullet and a space in.
  it("keeps the bold line under the text (should fire)", () => {
    expect(cut("Three days of the call.", 72)).toBe(1);
  });
  it("leaves a bold line at the margin (should not fire)", () => {
    expect(cut("Opening hours", 50)).toBe(2);
  });
});

describe("W-2161 a bulleted item over several lines is no verse", () => {
  const kinds = (items: Item[]) =>
    buildParagraphs(
      { pageIndex: 0, regions: [region(stack(items))], notes: [], continuesNote: false },
      stats(),
    ).map((p) => ({ lines: p.lines.length, kind: p.kind }));
  const wide: Item = {
    c: "The answers are listed here, one to a line, for all.",
    s: { right: 350 },
  };
  const item = (turn: string): Item[] => [
    wide,
    { c: "• How a sequence of images shows an", s: { x: 65 } },
    { c: turn, s: { x: 75 } },
  ];

  it("keeps the item whole (should fire)", () => {
    expect(kinds(item("animation of the design")).at(-1)).toEqual({ lines: 2, kind: "prose" });
  });

  it("keeps an item whole whose third line starts a sentence (should fire)", () => {
    const [head, first] = item("") as [Item, Item];
    const second = { c: "animation of the whole design.", s: { x: 75, right: 330 } };
    const third = { c: "However, leave the details out.", s: { x: 75 } };
    expect(kinds([head, first, second, third]).at(-1)).toEqual({ lines: 3, kind: "prose" });
  });

  it("keeps the full lines of an item with short lines of its own (should fire)", () => {
    const at = (c: string, right?: number): Item => ({ c, s: { x: 75, right } });
    const rows: Item[] = [
      wide,
      { c: "• How the medicine was given", s: { x: 65 } },
      at("The reason was not clear."),
      at("The order did not say how"),
      at("The patient got a double dose by the drip and the report has", 349),
      at("nothing on it."),
      at("The treatment is not in the letter of discharge and so the", 349),
      at("summary is not whole."),
    ];
    expect(kinds(rows).filter((k) => k.kind === "verse")).toEqual([]);
  });

  it("leaves a formula under a bulleted one on its line (should not fire)", () => {
    expect(kinds(item("0/[j]/ x [i] y")).at(-1)).toEqual({ lines: 2, kind: "verse" });
  });

  it("leaves a line that opens with a ring by itself (should not fire)", () => {
    expect(kinds(item("o animation of the design")).at(-1)?.kind).toBe("verse");
  });

  it("leaves lines that open with a capital (should not fire)", () => {
    expect(kinds(item("Animation of the design")).at(-1)?.kind).toBe("verse");
  });

  it("reads no title in the line under a list that opens the page (should fire)", () => {
    const headings = (above: Item[]) => {
      const lines = stack([
        ...above,
        { c: "The disadvantages of the plan:", s: { y: 200 } },
        { c: "• It costs the owner more than the plan it is to replace.", s: { x: 65, y: 230 } },
      ]);
      const zones = { pageIndex: 0, regions: [region(lines)], notes: [], continuesNote: false };
      const s = stats();
      const page = { pageCount: 10, width: 400, height: 800, previousShort: true };
      return classifyBlocks(zones, buildParagraphs(zones, s), s, page).blocks.filter(
        (b) => b.flow?.heading,
      ).length;
    };
    expect(headings([])).toBe(1);
    expect(headings([{ c: "• It saves the owner time.", s: { x: 65 } }])).toBe(0);
  });
});

describe("W-2160 a ring smaller than its text", () => {
  const sizeOf = (mark: string) => {
    const lines = [
      line(mark, { x: 60, y: 100, size: 10 }),
      line("the first line of the item", { x: 80, y: 100, size: 14 }),
      line("and its second line", { x: 80, y: 118, size: 14 }),
    ].map((l, i) => ({ ...l, row: i < 2 ? 0 : 1, tabBefore: i === 1 }));
    const page = {
      index: 0,
      width: 500,
      height: 700,
      lines,
      rotated: [],
      images: [],
      links: [],
      triage: {},
      fonts: {},
    } as unknown as PageLines;
    return orderPage(page).regions.flatMap((r) => r.lines)[0];
  };
  it("leaves the line the size of its text (should fire)", () => {
    expect(sizeOf("◦")).toMatchObject({ text: "◦ the first line of the item", size: 14 });
  });
  it("leaves another first piece alone (should not fire)", () => {
    expect(sizeOf("Term")?.size).toBe(10);
  });
});
