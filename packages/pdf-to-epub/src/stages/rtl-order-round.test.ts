import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { region, stack, stats } from "../../test/synthetic-lines.ts";
import { formMarkLag } from "../extract/pdfjs.ts";
import type { Block, Line, NoteBlock } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { classifyBlocks } from "./s10-block-types.ts";
import { linkFootnotes, noteText } from "./s15-footnotes.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

describe("W-1915 right-to-left words after an invisible mark", () => {
  const g = (unicode: string, width: number) => ({ unicode, width, isSpace: false });
  // The glyphs are drawn from the word's end, in letter forms its text no longer has.
  const ops = {
    fnArray: [
      OPS.beginText,
      OPS.setFont,
      OPS.setTextMatrix,
      OPS.showText,
      OPS.showText,
      OPS.showText,
    ],
    argsArray: [
      null,
      ["f1", 20],
      [[1, 0, 0, 1, 50, 500]],
      [[g("ﻢ", 500), g("ﻠ", 500), g("ﻋ", 500)]],
      [[g("​", 278)]],
      [[g("ﺏ", 500), g("ﺎ", 500), g("ﺑ", 500)]],
    ],
  };
  const moved = (dir: string) => {
    const items = [
      { str: "علم", dir, transform: [20, 0, 0, 20, 50, 500], width: 30 },
      { str: "باب", dir, transform: [20, 0, 0, 20, 80, 500], width: 30 },
    ] as unknown as Parameters<typeof formMarkLag>[2];
    const out = formMarkLag(pdfjs, ops, items);
    return (out[1] as { transform: number[] }).transform[4];
  };

  it("moves the word by the mark's advance, told by its place alone", () => {
    expect(moved("rtl")).toBeCloseTo(85.56, 2);
  });

  it("still asks for the letter in a left-to-right item (should not fire)", () => {
    expect(moved("ltr")).toBeCloseTo(80, 2);
  });
});

describe("W-1916 a lone bullet is no formula", () => {
  const maths = { bold: false, italic: false, mono: false, smallCaps: false, math: true };
  const prose = (from: number, n: number, y: number): Line[] =>
    Array.from({ length: n }, (_, k) =>
      line(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
    );
  const equations = (text: string) => {
    const l = line(text, 180, 250, { row: 250, style: maths });
    // The start of the item's text, low beside the bullet: a display draws such a piece in.
    const item = line("אב 12", 160, 258, { row: 258 });
    const p = page(0, [...prose(0, 14, 60), l, item, ...prose(20, 14, 290)]);
    return detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "equation").length;
  };

  it("starts no display at the bullet", () => {
    expect(equations("•")).toBe(0);
  });

  it("still takes a display (should not fire)", () => {
    expect(equations("K = ∑ c x + y")).toBe(1);
  });
});

describe("W-1917 an item's number in two styles", () => {
  it("takes the whole marker off the text", () => {
    const item = (n: string, text: string) => ({
      c: [{ text: n, bold: true }, { text: ".", gap: "none" as const }, { text }],
      s: {},
    });
    const lines = stack([item("1", "apples"), item("2", "pears"), item("3", "plums")], {});
    const r = { ...region(lines, 0), box: { x: 50, y: 90, width: 300, height: 610 } };
    const zones = { pageIndex: 0, regions: [r], notes: [], continuesNote: false };
    const s = stats();
    const list = classifyBlocks(zones, buildParagraphs(zones, s), s, {
      pageCount: 100,
      width: 400,
      height: 800,
    }).blocks[0];
    if (list?.kind !== "list") throw new Error(`no list: ${list?.kind}`);
    expect(list.items.map((i) => i.marker)).toEqual(["1.", "2.", "3."]);
    expect(
      list.items.map((i) => i.content.map((c) => (c.kind === "text" ? c.text : "")).join("")),
    ).toEqual(["apples", "pears", "plums"]);
  });
});

describe("W-1918 notes of a right-to-left page", () => {
  const RIGHT = 360;
  const rtl = (y: number, marker: string | undefined, text: string, inset = 0): Line => {
    const width = text.length * 4.25;
    const x = RIGHT - inset - width;
    const runs = [run(text, x, y, { size: 8.5 })];
    if (marker) runs.unshift(run(marker, x + width - 4, y, { size: 6, script: "sup" }));
    return {
      ...line(text, x, y, { runs, pageIndex: 0 }),
      box: { x, y: y - 8.5, width, height: 8.5 },
      dir: "rtl",
      text: marker ? `${marker}${text}` : text,
    };
  };

  it("starts each short note at the right edge and keeps its last line in it", () => {
    const blocks: Block[] = [
      {
        kind: "paragraph",
        id: "p1",
        pageIndex: 0,
        content: ["1", "2", "3"].flatMap((m) => [
          { kind: "text" as const, text: "מילה" },
          { kind: "text" as const, text: m, style: { sup: true } },
        ]),
      },
    ];
    const lines = [
      rtl(500, "1", "ראו שם עמוד עשר"),
      rtl(510, "2", "הספר יצא לאור בירושלים במהדורה ראשונה בשנת תש"),
      rtl(520, undefined, "ולאחר מכן שוב"),
      rtl(530, "3", "שם"),
    ];
    const out = linkFootnotes({ blocks, zones: [{ pageIndex: 0, lines }] });
    const notes = out.blocks.filter((b): b is NoteBlock => b.kind === "note");
    expect(notes.map((n) => n.marker)).toEqual(["1", "2", "3"]);
    expect(noteText(notes[1] as NoteBlock)).toContain("תש ולאחר מכן שוב");
    expect(out.linked).toBe(3);
  });
});
