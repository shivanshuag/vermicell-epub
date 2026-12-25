import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import type { Block, Inline, Line, NoteBlock, ParagraphBlock } from "../types.ts";
import { linkFootnotes, noteText, textInBox } from "./s15-footnotes.ts";

/** A paragraph from inline pieces; `^x` makes a superscript "x". */
function para(id: string, page: number, ...pieces: string[]): ParagraphBlock {
  const content: Inline[] = pieces.map((p) =>
    p.startsWith("^")
      ? { kind: "text", text: p.slice(1), style: { sup: true } }
      : { kind: "text", text: p },
  );
  return { kind: "paragraph", id, pageIndex: page, content };
}

/** A note line at the page foot: an optional superscript marker run, then the text. */
function noteLine(page: number, y: number, marker: string | undefined, text: string, x = 61): Line {
  const runs = marker
    ? [
        run(marker, x, y, { size: 6, script: "sup" }),
        run(text, x + 6, y, { size: 8.5, gapBefore: "none" }),
      ]
    : [run(text, x, y, { size: 8.5 })];
  return {
    ...line(text, x, y, { runs, pageIndex: page }),
    text: marker ? `${marker}${text}` : text,
  };
}

const notes = (blocks: Block[]) => blocks.filter((b): b is NoteBlock => b.kind === "note");
const refs = (block: Block) =>
  block.kind === "paragraph" ? block.content.filter((i) => i.kind === "noteref") : [];

describe("S15 footnotes (W-71…W-76)", () => {
  it("links notes set at a chapter's end to markers on earlier pages (W-72, X4 round)", () => {
    const blocks = [
      para("p1", 0, "ताल्लुकेदार", "^१", " थे।"),
      para("p2", 1, "Chapter text."),
      para("p3", 2, "दारोगा", "^२", " पद"),
      para("p4", 3, "कम्मल", "^३", " कहाँ"),
    ];
    const zones = [
      { pageIndex: 1, lines: [noteLine(1, 500, "१", " ताल्लुकेदार : मालिक।")] },
      { pageIndex: 3, lines: [noteLine(3, 500, "२", " दारोगा : निरीक्षक।")] },
      { pageIndex: 3, lines: [noteLine(3, 520, "३", " कम्मल : कम्बल।")] },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(3);
    expect(out.linked).toBe(3);
    expect(refs(out.blocks.find((b) => b.id === "p1") as Block)).toHaveLength(1);
  });

  it("no digit of an inline picture's mark is a note's number (W-2027)", () => {
    const mark = "\uFFF9m9-1\uFFFA1 x\uFFFB";
    const zones = [{ pageIndex: 0, lines: [noteLine(0, 500, "1", "First note.")] }];
    const alone = linkFootnotes({ blocks: [para("p1", 0, "A claim", `^${mark}`)], zones });
    expect(alone.linked).toBe(0);
    const out = linkFootnotes({ blocks: [para("p1", 0, "A claim", `^${mark}`, "^1")], zones });
    expect(out.linked).toBe(1);
    expect(JSON.stringify(out.blocks[0])).toContain(mark);
  });

  it("links two superscript markers to two notes, after the reference block (W-72, W-75)", () => {
    const blocks = [
      para("p1", 0, "A claim", "^1", " and another", "^2", "."),
      para("p2", 0, "More text."),
    ];
    const zones = [
      {
        pageIndex: 0,
        lines: [noteLine(0, 500, "1", "First note."), noteLine(0, 510, "2", "Second note.")],
      },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(2);
    expect(out.linked).toBe(2);
    expect(out.trusted).toBe(true);
    expect(out.blocks.map((b) => b.kind)).toEqual(["paragraph", "note", "note", "paragraph"]);
    const [n1, n2] = notes(out.blocks);
    expect(n1?.noteId).toBe("fn-1");
    expect(noteText(n1 as NoteBlock)).toContain("First note.");
    expect(n2?.marker).toBe("2");
    expect(refs(out.blocks[0] as Block)).toEqual([
      { kind: "noteref", noteId: "fn-1", marker: "1" },
      { kind: "noteref", noteId: "fn-2", marker: "2" },
    ]);
    // The input is left alone.
    expect(refs(blocks[0] as Block)).toEqual([]);
  });

  it("continues a note that runs onto the next page as one aside (W-74)", () => {
    const blocks = [para("p1", 0, "Body", "^1", " text."), para("p2", 1, "Next page body.")];
    const zones = [
      { pageIndex: 0, lines: [noteLine(0, 500, "1", "This note is long and runs on to")] },
      { pageIndex: 1, lines: [noteLine(1, 500, undefined, "the next page, where it ends.")] },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(1);
    expect(out.linked).toBe(1);
    const [n] = notes(out.blocks);
    expect(noteText(n as NoteBlock)).toContain("runs on to the next page, where it ends.");
  });

  it("continues a note S8 found running on, though it seemed to end a sentence (W-1210)", () => {
    const blocks = [para("p1", 0, "Body", "^1", " text."), para("p2", 1, "More", "^2", " text.")];
    const zones = [
      { pageIndex: 0, lines: [noteLine(0, 500, "1", "See the edition of 1990, p. 13.")] },
      {
        pageIndex: 1,
        continues: true,
        lines: [
          noteLine(1, 500, undefined, "Later editions differ."),
          noteLine(1, 510, "2", "A second note."),
        ],
      },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(2);
    const [n1, n2] = notes(out.blocks);
    expect(noteText(n1 as NoteBlock)).toContain("p. 13. Later editions differ.");
    expect(noteText(n2 as NoteBlock)).toContain("A second note.");
    // Without S8's finding the first note ends at its sentence end (W-74).
    const apart = linkFootnotes({
      blocks,
      zones: zones.map((z) => ({ pageIndex: z.pageIndex, lines: z.lines })),
    });
    expect(noteText(notes(apart.blocks)[0] as NoteBlock)).not.toContain("Later");
  });

  it("links symbol markers glued to a word (W-72)", () => {
    const blocks = [para("p1", 0, "It was so,* and also so.†")];
    const zones = [
      {
        pageIndex: 0,
        lines: [
          noteLine(0, 500, undefined, "* A star note."),
          noteLine(0, 510, undefined, "† A dagger note."),
        ],
      },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.linked).toBe(2);
    expect(notes(out.blocks).map((n) => n.marker)).toEqual(["*", "†"]);
  });

  it("keeps an unmarked zone (an epigraph) as small text when nothing links (W-73)", () => {
    const blocks = [para("p1", 0, "Body text.")];
    const zones = [
      { pageIndex: 0, lines: [noteLine(0, 500, undefined, "Brevity is the soul of wit.")] },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.linked).toBe(0);
    expect(notes(out.blocks)).toHaveLength(0);
    const small = out.blocks.find((b) => b.kind === "paragraph" && b.small);
    expect(small).toBeDefined();
  });

  it("does not take a plain year as a marker; a true superscript links (W-72)", () => {
    const blocks = [para("p1", 0, "In 1984 he wrote", "^1", ".")];
    const zones = [{ pageIndex: 0, lines: [noteLine(0, 500, "1", "A note.")] }];
    const out = linkFootnotes({ blocks, zones });
    expect(out.linked).toBe(1);
    const p = out.blocks[0] as ParagraphBlock;
    expect(p.content.find((i) => i.kind === "text" && i.text.includes("1984"))).toBeDefined();
    expect(refs(p)).toHaveLength(1);
  });

  it("prefers the PDF's own marker → note link (W-72, W-103)", () => {
    const body = line("A claim1 here.", 61, 100);
    const blocks = [para("p1", 0, "A claim1 here.")];
    const zone = noteLine(0, 500, undefined, "1. The note.");
    const link = {
      box: { x: 61 + 7 * 5, y: 92, width: 5, height: 10 },
      target: { pageIndex: 0, y: zone.box.y + 1 },
    };
    const out = linkFootnotes({
      blocks,
      zones: [{ pageIndex: 0, lines: [zone] }],
      pages: [{ index: 0, links: [link], lines: [body] }],
    });
    expect(out.linked).toBe(1);
    expect(out.usedLinks.has(link)).toBe(true);
  });

  it("takes only the link on a note's number as its way back (W-2090)", () => {
    const zone = noteLine(0, 500, "1", "See Appendix Table 15.");
    const text = zone.runs[1] as Line["runs"][number];
    const w = text.width / text.text.length;
    const box = (x: number, width: number) => ({ x, y: text.y, width, height: text.height });
    const target = { pageIndex: 0, y: 92 };
    const back = { box: box(61, 5), target };
    const table = { box: box(text.x + 19 * w, 2 * w), target: { pageIndex: 7, y: 80 } };
    const out = linkFootnotes({
      blocks: [para("p1", 0, "A claim", "^1", " here.")],
      zones: [{ pageIndex: 0, lines: [zone] }],
      pages: [{ index: 0, links: [back, table], lines: [] }],
    });
    expect(out.linked).toBe(1);
    expect(out.usedLinks.has(back)).toBe(true);
    expect(out.usedLinks.has(table)).toBe(false);
  });

  it("finds the way back at the right of a right-to-left note (W-2090)", () => {
    const zone = { ...noteLine(0, 500, "1", "ראו לוח בנספח"), dir: "rtl" as const };
    const right = zone.box.x + zone.box.width;
    const box = (x: number) => ({ x, y: zone.box.y, width: 5, height: zone.box.height });
    const target = { pageIndex: 0, y: 92 };
    const back = { box: box(right - 5), target };
    const table = { box: box(zone.box.x + 12), target: { pageIndex: 7, y: 80 } };
    const out = linkFootnotes({
      blocks: [para("p1", 0, "טענה", "^1", " כאן.")],
      zones: [{ pageIndex: 0, lines: [zone] }],
      pages: [{ index: 0, links: [back, table], lines: [] }],
    });
    expect(out.usedLinks.has(back)).toBe(true);
    expect(out.usedLinks.has(table)).toBe(false);
  });

  it("reads the text under a link rectangle by character position (W-103)", () => {
    const l = line("Hello world", 0, 10);
    expect(textInBox([l], { x: 30, y: 0, width: 25, height: 12 })).toBe("world");
  });
});

it("keeps a wrapped version number inside the footnote", () => {
  const out = linkFootnotes({
    blocks: [para("x", 0, "See", "^2")],
    zones: [
      {
        pageIndex: 0,
        lines: [noteLine(0, 500, "2", "Version"), noteLine(0, 510, undefined, "4.0 applies here.")],
      },
    ],
  });
  expect(out.found).toBe(1);
  expect(out.linked).toBe(1);
});
