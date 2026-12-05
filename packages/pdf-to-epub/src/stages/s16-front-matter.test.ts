import { describe, expect, it } from "vitest";
import { line } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import {
  alphabeticalIndex,
  findContentsPages,
  isContentsTitle,
  linkContents,
  pageForLabel,
} from "./s16-contents.ts";
import { discoverIsbn, isbn10to13, isbn10Valid, isbn13Valid, normalizeIsbn } from "./s16-isbn.ts";
import { detectLanguage } from "./s16-language.ts";

const at = (text: string, x: number, y: number, page = 2, extra: Partial<Line> = {}) => ({
  ...line(text, x, y, { pageIndex: page }),
  ...extra,
});

describe("contents pages (W-66, W-77, W-102)", () => {
  const rows = [
    at("CONTENTS", 120, 50),
    at("1. The Storm . . . . . . . . 3", 60, 80),
    at("2. The Calm . . . . . . . . 17", 60, 95),
    at("The Harbour . . . . . . . . 30", 75, 110),
    at("3. The Shore . . . . . . . 45", 60, 125),
  ];
  const headings = [
    { id: "h1", pageIndex: 5, text: "1. The Storm" },
    { id: "h2", pageIndex: 19, text: "The Calm" },
    { id: "h3", pageIndex: 32, text: "The Harbour" },
    { id: "h4", pageIndex: 47, text: "The Shore" },
  ];

  it("finds the page and cleans the entries", () => {
    expect(isContentsTitle("Table of Contents")).toBe(true);
    expect(isContentsTitle("CON TEN TS.")).toBe(true);
    const [page] = findContentsPages([{ index: 2, lines: rows, links: [] }]);
    expect(page?.pages).toEqual([2]);
    expect(page?.rows.map((r) => [r.text, r.number])).toEqual([
      ["1. The Storm", "3"],
      ["2. The Calm", "17"],
      ["The Harbour", "30"],
      ["3. The Shore", "45"],
    ]);
  });

  it("links entries by printed page number, nests by indent, and drops page numbers", () => {
    const [page] = findContentsPages([{ index: 2, lines: rows, links: [] }]);
    const labels = Array.from({ length: 60 }, (_, i) => (i >= 2 ? String(i - 2) : ""));
    const out = linkContents(page as never, headings, { pageForNumber: pageForLabel(labels) });
    expect(out.matched).toBe(4);
    expect(out.block?.title).toBe("Contents");
    expect(out.block?.entries.map((e) => [e.target, e.level])).toEqual([
      ["h1", 1],
      ["h2", 1],
      ["h3", 2],
      ["h4", 1],
    ]);
  });

  it("keeps the page as plain entries when too few entries match (W-401)", () => {
    const [page] = findContentsPages([{ index: 2, lines: rows, links: [] }]);
    const out = linkContents(page as never, [{ id: "x", pageIndex: 90, text: "Unrelated" }]);
    expect(out.block?.entries.map((e) => [e.content, e.target])).toEqual([
      [[{ kind: "text", text: "1. The Storm" }], undefined],
      [[{ kind: "text", text: "2. The Calm" }], undefined],
      [[{ kind: "text", text: "The Harbour" }], undefined],
      [[{ kind: "text", text: "3. The Shore" }], undefined],
    ]);
    expect(out.warnings.some((w) => w.startsWith("contents-unlinked"))).toBe(true);
    expect(out.seeds).toHaveLength(4);
  });

  describe("leader-dot index pages are not contents pages (W-400)", () => {
    const words = ["accept", "address", "backups", "cache", "certificate", "debug", "dns"];
    const more = ["entropy", "ftp", "hosts", "http", "idn", "input", "logging", "proxy"];
    const index = [...words, ...more].map((w, i) =>
      at(`${w} . . . . . . . . . ${10 + i}`, 60, 60 + 14 * i, 95),
    );
    const pages = (lines: Line[], at = 95) => [
      { index: 0, lines: [], links: [] },
      ...Array.from({ length: 99 }, (_, i) => ({
        index: i + 1,
        lines: i + 1 === at ? lines : [],
        links: [],
      })),
    ];

    it("keeps an alphabetical page in the back third out of the contents", () => {
      expect(findContentsPages(pages(index))).toEqual([]);
    });

    it("still finds a contents page whose entries run in chapter order", () => {
      const chapters = [
        "Overview",
        "Invoking",
        "Recursive Download",
        "Following Links",
        "Time-Stamping",
        "Startup File",
        "Examples",
        "Various",
        "Appendix",
      ];
      const toc = chapters.map((t, i) =>
        at(`${t} . . . . . . . . . ${1 + 7 * i}`, 60, 60 + 14 * i, 95),
      );
      expect(findContentsPages(pages(toc))[0]?.pages).toEqual([95]);
    });

    it("judges only the main entries, column by column", () => {
      const e = (title: string, x = 60) => ({ title, x, size: 10 });
      const main = ["apple", "banana", "cherry", "date", "elder", "fig", "grape", "hazel", "iris"];
      // Sub-entries (indented) restart the alphabet under their main entry.
      const withSubs = main.flatMap((m) => [e(m), e("zeta", 75), e("alpha", 75)]);
      expect(alphabeticalIndex([withSubs])).toBe(true);
      // Two columns, each in order, the second starting over.
      expect(
        alphabeticalIndex([main.slice(0, 5).map((m) => e(m)), main.slice(0, 5).map((m) => e(m))]),
      ).toBe(true);
      // Too few entries to judge.
      expect(alphabeticalIndex([main.slice(0, 4).map((m) => e(m))])).toBe(false);
      // Chapter order.
      expect(
        alphabeticalIndex([
          ["intro", "methods", "data", "results", "analysis", "tools", "notes", "bibliography"].map(
            (m) => e(m),
          ),
        ]),
      ).toBe(false);
    });
  });

  it("uses the PDF's own link on an entry first (W-102 a)", () => {
    const [page] = findContentsPages([
      {
        index: 2,
        lines: rows,
        links: [{ box: { x: 200, y: 72, width: 20, height: 10 }, target: { pageIndex: 5 } }],
      },
    ]);
    const out = linkContents(page as never, headings);
    expect(out.block?.entries[0]?.target).toBe("h1");
    expect(out.usedLinks.size).toBe(1);
  });

  // W-360: a contents block sharing its page with a two-column editorial.
  const prose = (k: number, x: number, y: number) =>
    at(`editorial text line number ${k} reads on`, x, y);
  const shared = [
    ...[0, 1, 2, 3].map((k) => prose(k, 40, 60 + 12 * k)),
    ...[4, 5, 6, 7].map((k) => prose(k, 320, 60 + 12 * k)),
    at("Contents", 40, 200),
    at("The Storm . . . . . . 3", 40, 220),
    at("Later Days . . . . . 30", 320, 220),
    at("The Calm . . . . . . 17", 40, 232),
    at("The Shore . . . . . 45", 320, 232),
  ];

  it("takes only the titled contents block, column by column (W-360)", () => {
    const [page] = findContentsPages([{ index: 2, lines: shared, links: [] }]);
    expect(page?.rows.map((r) => [r.text, r.number])).toEqual([
      ["The Storm", "3"],
      ["The Calm", "17"],
      ["Later Days", "30"],
      ["The Shore", "45"],
    ]);
    const taken = page?.partial?.[2]?.lines.map((l) => l.text) ?? [];
    expect(taken).toHaveLength(5);
    expect(taken.some((t) => t.startsWith("editorial"))).toBe(false);
    // The whole page's rows are kept for a page whose blocks do not split there.
    expect(page?.partial?.[2]?.wholeRows.length).toBeGreaterThan(4);
  });

  it("keeps a number column after a tab as one column (W-360)", () => {
    const tabbed = [
      at("Contents", 40, 60),
      ...[1, 2, 3].flatMap((k) => [
        at(`Chapter title ${k}`, 40, 60 + 15 * k),
        at(String(10 * k), 300, 60 + 15 * k, 2, { tabBefore: true }),
      ]),
    ];
    const [page] = findContentsPages([{ index: 2, lines: tabbed, links: [] }]);
    expect(page?.rows.map((r) => r.number)).toEqual(["10", "20", "30"]);
    expect(page?.partial).toBeUndefined();
  });

  it("takes a contents word in small type as a label, not a title (W-362)", () => {
    const chart = (size: number) => [
      at("Indice", 40, 60, 2, { size }),
      at("A paragraph of body text that runs across the column here", 40, 80),
      at("Another line of the same body text set under the first one", 40, 92),
      at("Prices rose . . . . . . 3", 40, 104),
    ];
    expect(findContentsPages([{ index: 2, lines: chart(6), links: [] }])).toEqual([]);
    expect(findContentsPages([{ index: 2, lines: chart(16), links: [] }])).toHaveLength(1);
  });
});

describe("ISBN discovery (W-99)", () => {
  it("checks checksums and converts ISBN-10", () => {
    expect(isbn13Valid("9780306406157")).toBe(true);
    expect(isbn13Valid("9780306406158")).toBe(false);
    expect(isbn10Valid("0306406152")).toBe(true);
    expect(isbn10Valid("080442957X")).toBe(true);
    expect(isbn10to13("0306406152")).toBe("9780306406157");
    expect(normalizeIsbn("0-306-40615-2")).toBe("9780306406157");
  });

  it("prefers the ebook ISBN on a copyright page, and reports every candidate", () => {
    const out = discoverIsbn([
      {
        index: 3,
        lines: [
          "Copyright © 2020 A. Writer. All rights reserved.",
          "ISBN 978-0-306-40615-7 (hardcover)",
          "ISBN 978-1-4028-9462-6 (ebook)",
          "ISBN 0-306-40615-3",
        ],
      },
    ]);
    expect(out.identifier).toEqual({ scheme: "isbn", value: "9781402894626" });
    expect(out.candidates.map((c) => [c.isbn, c.label, c.valid, c.used])).toEqual([
      ["9780306406157", "print", true, false],
      ["9781402894626", "ebook", true, true],
      ["0306406153", "none", false, false],
    ]);
    expect(out.warnings.some((w) => w.startsWith("isbn-bad-checksum"))).toBe(true);
  });

  it("writes a print-only ISBN as dc:source, and ignores list pages and bare numbers", () => {
    const print = discoverIsbn([{ index: 1, lines: ["ISBN-13: 978-0-306-40615-7 (pbk.)"] }]);
    expect(print.identifier).toBeUndefined();
    expect(print.source?.value).toBe("9780306406157");
    const list = discoverIsbn([
      {
        index: 1,
        lines: [
          "Also by the author",
          "ISBN 978-0-306-40615-7",
          "ISBN 978-1-4028-9462-6",
          "ISBN 978-3-16-148410-0",
        ],
      },
    ]);
    expect(list.identifier).toBeUndefined();
    const bare = discoverIsbn([{ index: 1, lines: ["Call 9780306406157 now"] }]);
    expect(bare.candidates).toHaveLength(0);
    const bareCopyright = discoverIsbn([{ index: 1, lines: ["© 2001 Someone", "9780306406157"] }]);
    expect(bareCopyright.identifier?.value).toBe("9780306406157");
  });
});

describe("language detection (W-100)", () => {
  it("detects common languages by stop words", () => {
    expect(
      detectLanguage(
        "It was the best of times, it was the worst of times, and we had everything before us.",
      ).language,
    ).toBe("en");
    expect(
      detectLanguage(
        "Il était une fois une petite fille qui vivait dans la forêt avec sa mère et son père.",
      ).language,
    ).toBe("fr");
    expect(
      detectLanguage(
        "Es war einmal ein kleines Mädchen, das mit der Mutter in einem Haus auf dem Land wohnte und nicht allein war.",
      ).language,
    ).toBe("de");
    expect(
      detectLanguage(
        "Había una vez una niña que vivía en el bosque con su madre y su padre, y era muy feliz.",
      ).language,
    ).toBe("es");
    expect(
      detectLanguage(
        "Жил-был старик со своею старухой у самого синего моря, и он не знал, что это было.",
      ).language,
    ).toBe("ru");
  });

  it("decides by script for non-Latin scripts, and is inconclusive on junk", () => {
    expect(detectLanguage("これは日本語の文章です。漢字とひらがな。").language).toBe("ja");
    expect(detectLanguage("这是中文的句子，没有假名。").language).toBe("zh");
    expect(detectLanguage("Αυτό είναι ελληνικό κείμενο.").language).toBe("el");
    expect(detectLanguage("xq zv kkp qqt").language).toBeUndefined();
  });
});
