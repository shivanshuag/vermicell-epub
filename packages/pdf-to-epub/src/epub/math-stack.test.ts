import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sampleBook } from "../../test/book.ts";
import { epubcheck, hasEpubcheck } from "../../test/epubcheck.ts";
import { item, itemsPage } from "../../test/items.ts";
import { stats } from "../../test/synthetic-lines.ts";
import { cleanRuns } from "../stages/s2-characters.ts";
import { buildLines } from "../stages/s3-lines.ts";
import { inlineContent } from "../stages/s11-inline-styles.ts";
import type { Inline } from "../types.ts";
import { writeEpub } from "./writer.ts";
import { renderInlines } from "./xhtml.ts";

const ctx = { images: {} };

function transpose(sign: string, lower = "+1", width = 9): Inline[] {
  const page = itemsPage([
    item("we obtain", 20, 653, { width: 78 }),
    item("B", 100, 653, { width: 8, font: "italic" }),
    item("k", 109, 657, { size: 7, width: 4, font: "italic" }),
    item(sign, 110, 650, { size: 7, width: 6 }),
    item(lower, 113, 657, { size: 7, width }),
  ]);
  page.fonts.italic = { id: "italic", name: "CM-MathItalic" };
  return inlineContent(buildLines(cleanRuns(page), 0), stats());
}

const transposeMarkup =
  'we obtain <span class="math-stack"><i>B</i><span class="math-levels"><sub><i>k</i>+1</sub><sup>⊤</sup></span></span>';

function write(content: Inline[]) {
  return writeEpub(
    sampleBook({
      chapters: [
        {
          id: "ch001",
          title: "Chapter One",
          blocks: [{ kind: "paragraph", id: "p1", pageIndex: 0, content }],
        },
      ],
      cover: undefined,
      toc: [],
      landmarks: [],
      pageList: [],
    }),
  );
}

describe("W-1530 overlapping operator scripts", () => {
  it("keeps one cell for mixed styles, with the base and both levels in reading order", () => {
    expect(renderInlines(transpose("⊤"), ctx)).toBe(transposeMarkup);
  });

  it("keeps a wide index and an ambiguous prose marker in ordinary markup", () => {
    expect(renderInlines(transpose("†"), ctx)).toContain(
      "<sub><i>k</i></sub><sub>+1</sub><sup>†</sup>",
    );
    expect(renderInlines(transpose("⊤", "+12345678", 38), ctx)).not.toContain('class="math-stack"');
  });

  it("leaves a linked script and a note reference intact", () => {
    const inlines = transpose("⊤");
    const original = inlines.at(-1);
    if (original?.kind !== "text") throw new Error("Expected a text superscript");
    const withLink: Inline[] = [...inlines.slice(0, -1), { ...original, href: "#ref" }];
    expect(renderInlines(withLink, ctx)).toContain('<a href="#ref"><sup>⊤</sup></a>');
    expect(renderInlines(withLink, ctx)).not.toContain('class="math-stack"');
    const withNote: Inline[] = [...inlines, { kind: "noteref", noteId: "n1", marker: "1" }];
    const noteHtml = renderInlines(withNote, ctx);
    expect(noteHtml).not.toContain('class="math-stack"');
    expect(noteHtml).toContain('id="ref-n1" href="#n1"><sup>1</sup></a>');
  });

  it("includes stack CSS only when a chapter uses it", () => {
    const plain = unzipSync(write(transpose("†")));
    const stacked = unzipSync(write(transpose("⊤")));
    const cssOf = (files: typeof plain) => strFromU8(files["OEBPS/style.css"] as Uint8Array);
    expect(cssOf(plain)).not.toContain(".math-stack");
    expect(cssOf(stacked)).toContain("@supports (display: inline-table)");
    expect(cssOf(stacked)).not.toContain(".script-dialogue");
    expect(strFromU8(stacked["OEBPS/ch001.xhtml"] as Uint8Array)).toContain(transposeMarkup);
  });

  it.skipIf(!hasEpubcheck)("validates the semantic fallback and feature query", async () => {
    expect(await epubcheck(write(transpose("⊤")))).toEqual([]);
  });
});
