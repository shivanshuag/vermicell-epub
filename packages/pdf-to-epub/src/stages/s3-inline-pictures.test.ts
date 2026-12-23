import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { renderInlines } from "../epub/xhtml.ts";
import type { RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import {
  INLINE_PICTURES_PER_PAGE,
  markInlinePictures,
  PICTURE_MARK,
  pictureAlt,
  pictureMarksAsText,
} from "./s3-inline-pictures.ts";
import { buildLines } from "./s3-lines.ts";

const lines = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0);

describe("W-1782 inline formula pictures", () => {
  it("draws the formula holding an unread glyph, and keeps the prose beside it as text", () => {
    const got = lines([
      item("so that ", 50, 100),
      item("x", 90, 100, { width: 5 }),
      item("￼", 95, 100, { width: 6, font: "m" }),
      item("y", 101, 100, { width: 5 }),
      item(" holds", 106, 100),
    ]);
    const pictures = markInlinePictures(got, 0, 0);
    expect(pictures).toHaveLength(1);
    const p = pictures[0] as (typeof pictures)[number];
    expect(p.alt).toBe("x y");
    expect(pictureAlt("￼")).toBe("symbol");
    expect(pictureAlt("40\uFFFC")).toBe("40");
    expect(pictureAlt("(\uFFF1)")).toBe("symbol");
    expect(p.box.x).toBeLessThan(90);
    expect(p.box.x + p.box.width).toBeGreaterThan(106);
    const text = got[0]?.text ?? "";
    expect(text.startsWith("so that ")).toBe(true);
    expect(text.endsWith(" holds")).toBe(true);
    expect([...text.matchAll(PICTURE_MARK)].map((m) => m[1])).toEqual([p.id]);
    expect(pictureMarksAsText(text)).toBe("so that x y holds");
  });

  it("leaves a page with no unread glyph alone", () => {
    const got = lines([item("plain text", 50, 100)]);
    expect(markInlinePictures(got, 0, 0)).toEqual([]);
    expect(got[0]?.text).toBe("plain text");
  });

  it("gives U+FFFD past the page's limit, never dropping the glyph", () => {
    const items: RawItem[] = [];
    for (let i = 0; i <= INLINE_PICTURES_PER_PAGE; i++)
      items.push(item(`a${i}`, 50, 100 + 14 * i), item("￼", 70, 100 + 14 * i, { width: 6 }));
    const got = lines(items);
    expect(markInlinePictures(got, 0, 0)).toHaveLength(INLINE_PICTURES_PER_PAGE);
    expect(got.at(-1)?.text).toContain("�");
  });

  it("keeps the font's own Latin-1 text for an unread glyph in a run of words", () => {
    // "¼" its outline denies, marked U+FFF0 (W-1793), inside a run holding a space
    const got = lines([item("rate \uFFF0 half", 50, 100, { width: 60 })]);
    expect(markInlinePictures(got, 0, 0)).toEqual([]);
    expect(got[0]?.text).toBe("rate ¼ half");
  });

  it("writes the picture on the line, and its alt text when it was not drawn", () => {
    const text = "so ￹m1-1￺x�y￻ holds";
    const img = {
      href: "images/m1-1.png",
      mediaType: "image/png" as const,
      bytes: new Uint8Array(),
    };
    const ctx = {
      images: { "m1-1": { ...img, inline: { widthEm: 1.5, depthEm: 0.25 } } },
    } as never;
    expect(renderInlines([{ kind: "text", text }], ctx)).toBe(
      'so <img class="math-inline" src="images/m1-1.png" alt="x�y" style="width:1.5em;vertical-align:-0.25em"/> holds',
    );
    expect(renderInlines([{ kind: "text", text }], { images: {} } as never)).toBe("so x�y holds");
  });
});
