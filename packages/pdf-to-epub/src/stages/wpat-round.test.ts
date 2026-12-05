// WP-AT: narrow rules widened to their general case (W-666, W-770).
import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import { candidate, para, stats, line as streamLine } from "../../test/stream.ts";
import type { Block, HeadingBlock, Line, OutlineEntry } from "../types.ts";
import { startsWithNoteMarker } from "./s8-footnote-zones.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";
import { linkFootnotes } from "./s15-footnotes.ts";

describe("W-666 (changed in WP-AT): a raised note number of any length", () => {
  const noteLine = (y: number, marker: string, text: string): Line => {
    const runs = [
      run(marker, 61, y, { size: 6, script: "sup" }),
      run(text, 67, y, { size: 8.5, gapBefore: "none" }),
    ];
    return { ...line(text, 61, y, { runs, pageIndex: 0 }), text: `${marker}${text}` };
  };
  it("takes a raised five-digit number as a note marker and links it", () => {
    expect(startsWithNoteMarker(noteLine(500, "10437", "Vgl. the report, S. 8."))).toBe(true);
    const blocks: Block[] = [
      {
        kind: "paragraph",
        id: "p1",
        pageIndex: 0,
        content: [
          { kind: "text", text: "A claim" },
          { kind: "text", text: "10437", style: { sup: true } },
          { kind: "text", text: " and another" },
          { kind: "text", text: "10438", style: { sup: true } },
          { kind: "text", text: "." },
        ],
      },
    ];
    const zones = [
      {
        pageIndex: 0,
        lines: [noteLine(500, "10437", "First note."), noteLine(510, "10438", "Second note.")],
      },
    ];
    expect(linkFootnotes({ blocks, zones }).linked).toBe(2);
  });
  it("still keeps a plain number of four digits at a line's start as text", () => {
    expect(startsWithNoteMarker(line("2014 erschien der Bericht", 61, 500))).toBe(false);
  });
});

describe("W-770 (changed in WP-AT): no count of bylines or title blocks", () => {
  const head = (text: string, page: number, y: number, size: number, bold = false) =>
    candidate([streamLine(text, 150, y, { page, size, bold })]);
  const long = (page: number, y: number) =>
    para([
      streamLine(
        "This paragraph runs on for long enough to be body text and not any kind of heading at all, with more than forty words in it so that the page it sits on is a page of text and never a title page, whatever else is on it.",
        50,
        y,
        { page, width: 300 },
      ),
      streamLine("and more words.", 50, y + 12, { page }),
    ]);
  const entry = (title: string, pageIndex: number): OutlineEntry => ({
    title,
    target: { pageIndex },
    children: [],
  });
  const headings = (blocks: Block[]) =>
    blocks.filter((b): b is HeadingBlock => b.kind === "heading");
  const text = (h: HeadingBlock) =>
    `${inlinesText(h.label ?? [])} ${inlinesText(h.content)}`.trim();

  it("skips four bylines and takes a title set in four blocks", () => {
    const blocks = [1, 2].flatMap((p) => [
      head(String(p), p, 100, 60),
      head("Tania Mikaela Garcia Roberto", p, 160, 14),
      head("Ana Paula Souza", p, 180, 14),
      head("Carlos Eduardo Lima", p, 200, 14),
      head("Beatriz Helena Costa", p, 220, 14),
      head("NA SUPERFÍCIE", p, 260, 28, true),
      head("DO TEXTO,", p, 290, 28, true),
      head("MARCAS DE EXCLUSÃO", p, 320, 18),
      head("NUMERO", p, 340, 18),
      long(p, 400),
    ]);
    const outline = [1, 2].map((p) =>
      entry(`${p}. Na superfície do texto, marcas de exclusão numero`, p),
    );
    const out = settleHeadings({ blocks, outline, outlineUsable: true, stats: stats() });
    const hs = headings(out.blocks);
    expect(hs.map(text)).toEqual([
      "1 NA SUPERFÍCIE DO TEXTO, MARCAS DE EXCLUSÃO NUMERO",
      "2 NA SUPERFÍCIE DO TEXTO, MARCAS DE EXCLUSÃO NUMERO",
    ]);
    // The four bylines stay, as text after the heading.
    const at = out.blocks.indexOf(hs[0] as Block);
    expect(out.blocks.slice(at + 1, at + 5).map((b) => b.kind)).toEqual([
      "paragraph",
      "paragraph",
      "paragraph",
      "paragraph",
    ]);
  });
});
