import { describe, expect, it } from "vitest";
import { applyActualText } from "./pdfjs.ts";

type Entries = Parameters<typeof applyActualText>[0];
/** One glyph in a span of its own, `y` up the page. */
const span = (x: number, y: number, width: number, str = "�") => [
  { type: "beginMarkedContentProps", tag: "Span", id: null },
  {
    ...{ str, dir: "ltr", transform: [10, 0, 0, 10, x, y], width, height: 10 },
    ...{ fontName: "f", hasEOL: false },
  },
  { type: "endMarkedContent" },
];
const read = (entries: unknown[], list: string[]) =>
  applyActualText(entries as Entries, list).flatMap((e) => ("str" in e ? [e.str] : []));

describe("spans that give the same text (W-2307)", () => {
  it("keeps equal signs that stand below each other", () => {
    // the decimal points of a column, one row apart
    const column = [span(100, 300, 2), span(100, 288, 2), span(100, 276, 2)].flat();
    expect(read(column, [".", ".", "."])).toEqual([".", ".", "."]);
    // rows set as close as their type
    expect(read([span(100, 300, 2), span(101, 291, 2)].flat(), ["•", "•"])).toEqual(["•", "•"]);
  });

  it("still takes a cluster's second glyph for a copy, at the height of a mark", () => {
    expect(read([span(100, 300, 6), span(101, 300, 5)].flat(), ["कि", "कि"])).toEqual(["कि"]);
    expect(read([span(100, 300, 6), span(104, 305, 0)].flat(), ["कं", "कं"])).toEqual(["कं"]);
    expect(read([span(100, 300, 6), span(104, 297, 0)].flat(), ["बड़े", "ड़े"])).toEqual(["बड़े"]);
  });
});
