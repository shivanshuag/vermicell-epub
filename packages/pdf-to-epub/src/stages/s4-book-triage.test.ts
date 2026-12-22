import { describe, expect, it } from "vitest";
import type { OutlineEntry, PageKind, PageTriage } from "../types.ts";
import {
  insertedScans,
  outlineUsable,
  type SlidePage,
  slideDeck,
  triageBook,
} from "./s4-book-triage.ts";

describe("S4 a scan inserted among born-digital pages (W-340, WP-P)", () => {
  const drawn = (index: number) => page("text", { index, drawnText: true });
  const scan = (index: number) => page("scanned-ocr", { index, largestImageArea: 1 });

  it("does not count a screenshot page between drawn text pages as a scan", () => {
    const pages = [drawn(0), drawn(1), scan(2), drawn(3)];
    expect([...insertedScans(pages)]).toEqual([2]);
    expect(reason(pages)).toBe(undefined);
  });

  it("still gives up on a scanned book with born-digital front matter", () => {
    const pages = [drawn(0), drawn(1), ...Array.from({ length: 8 }, (_, i) => scan(i + 2))];
    expect(insertedScans(pages).size).toBe(0);
    expect(reason(pages)).toBe("scanned");
  });

  it("counts a scan at the document's edge, or beside pages whose text is not drawn", () => {
    expect(reason([scan(0), drawn(1), drawn(2), drawn(3)])).toBe("scanned");
    expect(reason([page("text", { index: 0 }), scan(1), page("text", { index: 2 })])).toBe(
      "scanned",
    );
  });
});

function page(kind: PageKind, extra: Partial<PageTriage> = {}): PageTriage {
  const chars = kind === "text" || kind === "scanned-ocr" ? 1000 : 0;
  return {
    index: 0,
    kind,
    chars,
    letters: chars * 0.8,
    garble: { replacement: 0, privateUse: 0, control: 0, unmapped: 0 },
    mathChars: 0,
    verticalRuns: 0,
    verticalChars: 0,
    largestImageArea: 0,
    imageArea: 0,
    ...extra,
  };
}

const many = (n: number, make: () => PageTriage) => Array.from({ length: n }, make);
const reason = (pages: PageTriage[]) => triageBook({ pages, outline: [] }).giveUp?.code;

describe("S4 book triage", () => {
  it("rebuilds an ordinary book, with a few plates and blank pages", () => {
    expect(
      reason([
        ...many(90, () => page("text")),
        ...many(5, () => page("image-only")),
        page("blank"),
      ]),
    ).toBe(undefined);
  });

  it("gives up on scans (W-91)", () => {
    expect(reason(many(10, () => page("image-only")))).toBe("scanned");
    expect(reason([...many(7, () => page("scanned-ocr")), ...many(3, () => page("text"))])).toBe(
      "scanned",
    );
  });

  it("distinguishes scans with a separate text layer from bare images (W-91)", () => {
    const check = (kind: PageKind) =>
      triageBook({ pages: many(4, () => page(kind)), outline: [] }).giveUp;
    expect(check("scanned-ocr")).toMatchObject({
      code: "scanned",
      rule: "W-91",
      message: expect.stringContaining("separate text layer"),
    });
    expect(check("image-only")?.message).not.toContain("separate text layer");
  });

  it("explains missing characters only when replacements themselves exceed the limit (W-92)", () => {
    const check = (replacement: number) =>
      triageBook({
        pages: [
          page("text", {
            garble: { replacement, privateUse: 40 - replacement, control: 0, unmapped: 0 },
          }),
        ],
        outline: [],
      }).giveUp;
    expect(check(40)).toMatchObject({
      code: "garbled",
      rule: "W-92",
      message: expect.stringContaining("replacement characters"),
    });
    expect(check(1)?.message).not.toContain("replacement characters");
  });

  it("does not count picture pages that draw their text as scans (W-91, round A)", () => {
    // A slide deck: every page a big picture with its title drawn on it (should not fire).
    expect(reason(many(10, () => page("image-only", { drawnText: true, chars: 120 })))).not.toBe(
      "scanned",
    );
    // The same deck with no text at all is pictures (should fire).
    expect(reason(many(10, () => page("image-only")))).toBe("scanned");
  });

  it("gives up when there is no text at all", () => {
    expect(reason(many(3, () => page("blank")))).toBe("no-text");
  });

  it("gives up on garbled, maths-heavy and vertical text (W-92)", () => {
    const garbled = page("text", {
      garble: { replacement: 0, privateUse: 50, control: 0, unmapped: 0 },
    });
    expect(reason(many(5, () => garbled))).toBe("garbled");
    expect(reason(many(5, () => page("text", { letters: 300 })))).toBe("garbled");
    expect(reason(many(5, () => page("text", { mathChars: 200 })))).toBe("maths");
    expect(reason(many(5, () => page("text", { verticalChars: 500 })))).toBe("vertical");
  });

  it("gives up when pre-built lines carry no boxes (W-93)", () => {
    expect(
      triageBook({ pages: [page("text")], outline: [], missingLineBoxes: true }).giveUp?.code,
    ).toBe("no-line-boxes");
  });

  it("trusts an outline with enough resolved entries (W-14)", () => {
    const entry = (title: string, pageIndex?: number): OutlineEntry => ({
      title,
      target: pageIndex === undefined ? undefined : { pageIndex },
      children: [],
    });
    expect(outlineUsable([entry("One", 1), entry("Two", 5)])).toBe(false);
    expect(
      outlineUsable([
        entry("One", 1),
        entry("Two", 5),
        { ...entry("Three", 9), children: [entry("3.1", 10)] },
      ]),
    ).toBe(true);
    expect(outlineUsable([entry("One", 1), entry("Two"), entry("Three"), entry("Four", 4)])).toBe(
      false,
    );
  });
});

describe("W-93 slide decks (round A)", () => {
  const deck = (n: number, page: Partial<SlidePage>): SlidePage[] =>
    Array.from({ length: n }, (_, i) => ({
      width: 720,
      height: 405,
      words: 30,
      size: 18,
      maxSize: i % 2 ? 18 : 32,
      ...page,
    }));

  it("keeps a 16:9 deck of titled slides in large type (should fire)", () => {
    expect(slideDeck(deck(12, {}))?.code).toBe("slides");
  });

  it("keeps a deck its presentation program names, at any landscape size (should fire)", () => {
    const letter = deck(10, { width: 792, height: 612, maxSize: 18 });
    expect(slideDeck(letter)).toBeUndefined();
    expect(slideDeck(letter, { creator: "Microsoft® PowerPoint® 2013" })?.code).toBe("slides");
  });

  it("does not fire on a landscape report with a page of words (should not fire)", () => {
    expect(slideDeck(deck(12, { words: 420, size: 10, maxSize: 16 }))).toBeUndefined();
  });

  it("does not fire on a landscape book in one large size, no titles (should not fire)", () => {
    expect(
      slideDeck(deck(30, { width: 381, height: 282, words: 45, maxSize: 18 })),
    ).toBeUndefined();
  });

  it("does not fire on a paper, portrait pages (should not fire)", () => {
    expect(
      slideDeck(deck(12, { width: 612, height: 792 }), { creator: "PowerPoint" }),
    ).toBeUndefined();
  });
});
