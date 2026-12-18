// WP-DO round: a two-column paper's title page and maths in lines. Fractions whose terms sit
// over and under their line (W-1303), marks after the names of a title page's author line
// (W-1304) and run-in heads shown run in (W-1305).

import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sampleBook } from "../../test/book.ts";
import { item, itemsPage } from "../../test/items.ts";
import { line, run } from "../../test/lines.ts";
import { RUN_IN_CSS, writeEpub } from "../epub/writer.ts";
import type { Block, HeadingBlock, Inline, ParagraphBlock } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { linkFootnotes } from "./s15-footnotes.ts";
import { markTitleBlocks } from "./s16-title.ts";

describe("W-1303 fractions whose terms sit over and under their line", () => {
  // Line 1 at baseline 100; line 2 at 112 holds a small fraction 1/(a + b) at its start whose
  // numerator reaches up to line 1 and whose denominator hangs under line 2.
  const page = (bar: boolean) => {
    const p = itemsPage([
      item("Proof. It was shown that", 50, 100),
      item("1", 58, 108, { size: 7, width: 3.5 }),
      item("a + b", 50, 116, { size: 7, width: 17 }),
      item("and so on to the end.", 70, 112),
    ]);
    if (bar)
      p.paths = [{ box: { x: 50, y: 109.8, width: 17, height: 0.4 }, stroke: true, fill: false }];
    return buildLines(cleanRuns(p), 0).map((l) => l.text);
  };

  it("reads the stacked terms around a bar as one fraction in the line beside it", () => {
    expect(page(true)).toEqual(["Proof. It was shown that", "1/(a + b) and so on to the end."]);
  });

  it("leaves the terms alone with no bar between them", () => {
    expect(page(false).join(" | ")).not.toContain("1/(a + b)");
  });

  it("needs a larger run beside the bar (a rule between two small lines is no fraction)", () => {
    const p = itemsPage([
      item("Header", 50, 100, { size: 7, width: 20 }),
      item("Value", 50, 110, { size: 7, width: 20 }),
    ]);
    p.paths = [{ box: { x: 50, y: 103, width: 20, height: 0.4 }, stroke: true, fill: false }];
    expect(buildLines(cleanRuns(p), 0).map((l) => l.text)).toEqual(["Header", "Value"]);
  });
});

const sup = (text: string): Inline => ({ kind: "text", text, style: { sup: true } });
const plain = (text: string): Inline => ({ kind: "text", text });

describe("W-1304 marks after the names of a title page's author line", () => {
  const title: HeadingBlock = {
    kind: "heading",
    id: "p1-b1",
    pageIndex: 0,
    level: 1,
    content: [plain("A Study of Things")],
    navLabel: "A Study of Things",
    chapterStart: true,
    source: "style",
  };
  const authors: ParagraphBlock = {
    kind: "paragraph",
    id: "p1-b2",
    pageIndex: 0,
    align: "center",
    content: [
      plain("Ann Lee "),
      sup("* 1"),
      plain(" Bo Wu "),
      sup("1 2"),
      plain(" Cy Day "),
      sup("2"),
    ],
  };
  const text: ParagraphBlock = {
    kind: "paragraph",
    id: "p1-b3",
    pageIndex: 0,
    content: [plain("We use the L"), sup("2"), plain(" norm throughout this work.")],
  };
  const zone = (marker: string, words: string) => {
    const runs = [run(marker, 61, 700, { size: 6, script: "sup" }), run(words, 67, 700)];
    return { ...line(`${marker}${words}`, 61, 700, { runs, pageIndex: 0 }) };
  };

  it("gives the body's marks no note link, and counts their notes as no notes", () => {
    const out = linkFootnotes({
      blocks: [title, authors, text],
      zones: [{ pageIndex: 0, lines: [zone("2", " Department of Examples, Some University.")] }],
    });
    expect(out.found).toBe(0);
    const body = out.blocks.find((b) => b.id === "p1-b3") as ParagraphBlock;
    expect(body.content.some((x) => x.kind === "noteref")).toBe(false);
    // (Changed in WP-DW, W-1455) the affiliation is the author line's note, linked from its mark.
    const byline = out.blocks.find((b) => b.id === "p1-b2") as ParagraphBlock;
    expect(byline.content.filter((x) => x.kind === "noteref")).toHaveLength(1);
    expect(out.blocks.some((b) => b.kind === "note")).toBe(true);
  });

  it("still links a note whose marker is no author mark (should fire W-72, not W-1304)", () => {
    const out = linkFootnotes({
      blocks: [title, authors, { ...text, content: [plain("A claim"), sup("3"), plain(".")] }],
      zones: [{ pageIndex: 0, lines: [zone("3", " A real note on the claim.")] }],
    });
    expect(out.linked).toBe(1);
  });

  it("makes the line under a title heading a byline with plain superscript marks", () => {
    const bold = (t: string): Inline => ({ kind: "text", text: t, style: { bold: true } });
    const boldAuthors: ParagraphBlock = {
      ...authors,
      content: [bold("Ann Lee "), { kind: "text", text: "* 1", style: { sup: true, bold: true } }],
    };
    const got = markTitleBlocks([title, boldAuthors, text], "A Study of Things");
    expect(got[0]).toBe(title);
    const by = got[1] as ParagraphBlock;
    expect(by).toMatchObject({ role: "byline", align: "center" });
    expect(by.content).toContainEqual({ kind: "text", text: "* 1", style: { sup: true } });
    expect(got[2]).toBe(text);
  });
});

describe("W-1305 run-in heads", () => {
  const files = (epub: Uint8Array) => unzipSync(epub);
  it("writes the run-in look only into books that have run-in heads", () => {
    const book = sampleBook();
    const css = (b: typeof book) => strFromU8(files(writeEpub(b))["OEBPS/style.css"] as Uint8Array);
    expect(css(book)).not.toContain("run-in");
    const chapter = book.chapters[0] as (typeof book.chapters)[number];
    const head: Block = {
      kind: "heading",
      id: "h-run",
      pageIndex: 0,
      level: 4,
      content: [plain("Setup.")],
      navLabel: "Setup",
      chapterStart: false,
      source: "pattern",
      className: "run-in",
    };
    const withHead = { ...book, chapters: [{ ...chapter, blocks: [head, ...chapter.blocks] }] };
    expect(css(withHead)).toContain(RUN_IN_CSS);
    expect(strFromU8(files(writeEpub(withHead))["OEBPS/ch001.xhtml"] as Uint8Array)).toContain(
      '<h4 id="h-run" class="run-in">Setup.</h4>',
    );
  });
});
