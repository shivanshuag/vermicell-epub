// WP-GP round: books that were refused although they read well. The system's symbol fonts are no
// maths (W-1881), a contents list left as it is keeps its page numbers (W-1882), an entry beside
// its number is no watermark (W-1883).

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Block, ContentsBlock, Line, PageLines } from "../types.ts";
import { isMathFont } from "./fonts.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { restorePageNumbers } from "./s16-contents.ts";
import { mathChars } from "./s16-floats.ts";
import { retention } from "./s17-quality.ts";
import { blockText } from "./s18-inlines.ts";

describe("W-1881 the system's symbol fonts are no maths fonts", () => {
  it("leaves out the fonts a system falls back on for signs (should fire)", () => {
    for (const name of ["ABCDEF+SegoeUISymbol", "AppleSymbols", "NotoSansSymbols-Regular"])
      expect(isMathFont(name)).toBe(false);
  });

  it("counts signs alone in one of them toward a display, not words and figures", () => {
    const chars = (text: string, name: string) => {
      const l = line(text, 60, 80);
      return mathChars(l, { [l.runs[0]?.font ?? ""]: { name } } as unknown as PageLines["fonts"]);
    };
    expect(chars("\u2460", "ABCDEF+SegoeUISymbol")).toBe(1);
    expect(chars("Cost 12", "ABCDEF+SegoeUISymbol")).toBe(0);
    expect(chars("Cost 12", "SymbolMT")).toBe(6);
  });

  it("keeps the symbol fonts formulas are set in (should not fire)", () => {
    for (const name of ["SymbolMT", "EuclidSymbol-Italic", "LMMathSymbols10-Regular"])
      expect(isMathFont(name)).toBe(true);
  });
});

describe("W-1882 a contents list left as it is keeps its page numbers", () => {
  const entry = (text: string, pageNumber?: string, leaders?: number) => ({
    content: [{ kind: "text" as const, text }],
    pageNumber,
    leaders,
  });
  const list = (lines?: Line[], fish = "12"): Block[] => [
    {
      kind: "contents",
      id: "c",
      pageIndex: 0,
      lines,
      entries: [entry("Soups", "4", 30), entry("Fish", fish, 0), entry("From the grill")],
    } as unknown as ContentsBlock,
  ];

  it("shows each entry's number, and counts all but one of its dots as left out", () => {
    const blocks = list([line("Soups", 60, 80)]);
    expect(restorePageNumbers(blocks)).toEqual({ entries: 2, leaderChars: 29, unproven: 0 });
    expect(blockText(blocks[0] as Block).replace(/\s+/g, " ")).toBe(
      "Soups … 4 Fish 12 From the grill",
    );
  });

  it("leaves the linked contents without numbers (should not fire)", () => {
    const blocks = list();
    expect(restorePageNumbers(blocks)).toEqual({ entries: 0, leaderChars: 0, unproven: 0 });
    expect(blockText(blocks[0] as Block)).not.toContain("4");
  });

  it("does not count numbers that do not rise as kept text", () => {
    const blocks = list([line("Soups", 60, 80)], "3");
    const { unproven, ...rest } = restorePageNumbers(blocks);
    expect(rest).toEqual({ entries: 2, leaderChars: 0 });
    expect(blockText(blocks[0] as Block)).toContain("3");
    const { kept } = retention(blocks, 30, 0, unproven);
    expect(kept).toBe("SoupsFishFromthegrill".length);
  });
});

describe("W-1883 an entry beside its number is no watermark", () => {
  // Every chapter of the report has a section of this name, at the same height on each page.
  const listing = (numbers: boolean, numbered?: string, others = (_row: number) => true) =>
    detectFurniture(
      Array.from({ length: 6 }, (_, i) => {
        const rows = Array.from({ length: 12 }, (_, k) => {
          const text = k === 5 ? "Supplies for the district" : bodyText(i, k).slice(0, 24);
          const at = 80 + 18 * k;
          return [
            line(text, 90, at, { pageIndex: i }),
            ...(numbers && (k === 5 || others(k))
              ? [line(String(10 + 12 * i + k), 340, at, { pageIndex: i })]
              : []),
            ...(numbered ? [line(`${numbered} ${k}`, 362, at, { pageIndex: i })] : []),
          ];
        });
        return page(i, rows.flat());
      }),
    )
      .pages.flatMap((p) => p.lines)
      .filter((l) => l.text === "Supplies for the district")
      .map((l) => l.furniture);

  it("keeps the entry on every page (should fire)", () => {
    expect(listing(true)).toEqual(Array(6).fill(undefined));
  });

  it("still removes a line that repeats with no number beside it (should not fire)", () => {
    expect(listing(false)).toEqual(Array(6).fill("watermark"));
  });

  it("still removes it where the number is another text's (should not fire)", () => {
    expect(listing(true, "A sentence of the list")).toEqual(Array(6).fill("watermark"));
  });

  it("still removes it where the other numbers stand far away (should not fire)", () => {
    const far = (row: number) => row === 0 || row >= 11;
    expect(listing(true, undefined, far)).toEqual(Array(6).fill("watermark"));
  });
});
