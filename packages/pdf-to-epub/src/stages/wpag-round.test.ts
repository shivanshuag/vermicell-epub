// WP-AG: press books. Contents links that graze the next entry (W-660), a drop cap in a narrow
// opening column (W-662), destinations on a spread's facing page (W-663).

import { describe, expect, it } from "vitest";
import { line, page, run } from "../../test/lines.ts";
import { candidate, line as streamLine, stats as streamStats } from "../../test/stream.ts";
import { line as sline, stats } from "../../test/synthetic-lines.ts";
import { facingPage, spreadPoints } from "../extract/pdfjs.ts";
import type { Block, HeadingBlock, Line, PageZones, PdfLink } from "../types.ts";
import { caselessFonts } from "./s2-smallcaps.ts";
import { startsWithNoteMarker } from "./s8-footnote-zones.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { junkEntryTitle, settleHeadings } from "./s14-headings.ts";
import { linkFootnotes } from "./s15-footnotes.ts";
import { findContentsPages, linkContents } from "./s16-contents.ts";

describe("W-660: a contents link belongs to the entry it covers most", () => {
  const at = (text: string, y: number) => line(text, 60, y, { pageIndex: 2 });
  const rows = [
    at("CONTENTS", 50),
    at("Introduction . . . . . . . . 3", 80),
    at("The Early Years . . . . . . . 17", 95),
    at("The Middle Years . . . . . . 30", 110),
    at("Afterword . . . . . . . . . . 45", 125),
  ];
  // Each link is drawn a little taller than its line and grazes the line below (a 2 pt overlap);
  // its destination names the page only.
  const pages = [5, 19, 32, 47];
  const links: PdfLink[] = [80, 95, 110, 125].map((b, i) => ({
    box: { x: 60, y: b - 9, width: 150, height: 18 },
    target: { pageIndex: pages[i] as number },
  }));
  const headings = [
    { id: "h1", pageIndex: 5, text: "Introduction" },
    { id: "h2", pageIndex: 19, text: "The Early Years" },
    { id: "h3", pageIndex: 32, text: "The Middle Years" },
    { id: "h4", pageIndex: 47, text: "Afterword" },
  ];

  it("each entry follows its own link, not its neighbour's", () => {
    const [page] = findContentsPages([{ index: 2, lines: rows, links }]);
    const out = linkContents(page as never, headings);
    expect(out.block?.entries.map((e) => e.target)).toEqual(["h1", "h2", "h3", "h4"]);
    expect(out.usedLinks.size).toBe(4);
  });
});

describe("W-662: lines beside a drop cap start where the cap starts", () => {
  it("keeps the opening paragraph whole in a column set right of the frame", () => {
    const capRun = (l: Line): Line => {
      const cap = l.runs[0];
      if (cap) {
        cap.size = 30;
        cap.height = 30;
        cap.y = l.baseline - 30;
      }
      return l;
    };
    const title = sline("A LONG CHAPTER TITLE SET ACROSS THE PAGE WIDTH", {
      x: 50,
      y: 100,
      right: 350,
    });
    const first = capRun(
      sline([{ text: "P" }, { text: "rior to 1961, the number of Africans immi-", gap: "space" }], {
        x: 150,
        y: 160,
        right: 350,
      }),
    );
    first.dropcap = true;
    const beside = [172, 184].map((y, i) => {
      const l = sline(
        i
          ? "5,000 per year. After 1970, however, the num-"
          : "grating to Canada was a trickle, under",
        { x: 176, y, right: 350 },
      );
      l.besideDropcap = true;
      return l;
    });
    const after = [196, 208, 220].map((y, i) =>
      sline(
        [
          "ber of African immigrants arriving in Canada each",
          "year increased dramatically. For example, during",
          "the period from then on.",
        ][i] as string,
        { x: 150, y, right: i < 2 ? 350 : undefined },
      ),
    );
    const lines = [title, first, ...beside, ...after];
    const x = Math.min(...lines.map((l) => l.box.x));
    const zones: PageZones = {
      pageIndex: 0,
      regions: [
        {
          pageIndex: 0,
          kind: "column",
          band: 0,
          box: { x, y: 90, width: 300, height: 140 },
          lines,
        } as never,
      ],
      notes: [],
      continuesNote: false,
    };
    const ps = buildParagraphs(zones, stats());
    const opening = ps.find((p) => p.lines.includes(first));
    expect(opening?.lines.map((l) => l.text.split(" ")[0])).toEqual([
      "P",
      "grating",
      "5,000",
      "ber",
      "year",
      "the",
    ]);
  });
});

describe("W-664: a font whose words flip case inside is given in capitals", () => {
  // Touching runs of one font, as a layout program draws small caps whose text map gives some
  // letters as capitals and the rest as lowercase at different sizes on the same baseline.
  const pieces = (parts: string[], y: number, font: string) => {
    let x = 50;
    const runs = parts.map((t, i) => {
      const r = run(t, x, y, {
        font,
        size: /[a-z]/.test(t) ? 7 : 10,
        gapBefore: i && t.startsWith(" ") ? "space" : "none",
      });
      x += r.width;
      return { ...r, text: t.trim() };
    });
    return line("", 50, y, { runs });
  };
  const titles = [
    ["T", "e", "CH", "no", "L", "og", "Y"],
    ["C", "HALL", "enges"],
    ["refer", "en", "C", "ing"],
    ["C", "A", "ro", "L", "ine"],
    ["we", "A", "ver"],
    ["s", "A", "in", "T"],
  ];
  const body = (n: number, y: number) =>
    line(n % 7 ? "the weaving of patterns with threads" : "as McLean wrote on the iPhone", 50, y, {
      font: "body",
    });

  it("gives the flipping font's letters as capitals and keeps the body font", () => {
    const lines = [
      ...[0, 1].flatMap((k) => titles.map((t, i) => pieces(t, 100 + 20 * (6 * k + i), "sc"))),
      ...Array.from({ length: 80 }, (_, i) => body(i, 400 + 12 * i)),
    ];
    const { pages, fonts } = caselessFonts([page(0, lines)]);
    expect(fonts).toEqual(["sc"]);
    const out = pages[0]?.lines ?? [];
    expect(out[0]?.text).toBe("TECHNOLOGY");
    expect(out[3]?.text).toBe("CAROLINE");
    expect(out.some((l) => l.text.includes("McLean wrote on the iPhone"))).toBe(true);
  });

  it("keeps case when touching runs form expressions across script levels", () => {
    const lines = Array.from({ length: 12 }, (_, i) => {
      const y = 100 + 20 * i;
      const base = run("xy", 50, y, { font: "italic", size: 10 });
      const script = run("AB", 50 + base.width, y + (i % 2 ? 2 : -2), {
        font: "italic",
        size: 6,
        gapBefore: "none",
      });
      return line("xyAB", 50, y, { runs: [base, script] });
    });
    const { fonts, pages } = caselessFonts([page(0, lines)]);
    expect(fonts).toEqual([]);
    expect(pages[0]?.lines).toEqual(lines);
  });

  it("leaves a font with a few names and abbreviations alone", () => {
    const lines = Array.from({ length: 40 }, (_, i) =>
      line(
        i % 8 ? "das Gericht hat darüber entschieden" : "nach EuGH und BVerfG sowie BeckOK",
        50,
        100 + 12 * i,
        {
          font: "body",
        },
      ),
    );
    expect(caselessFonts([page(0, lines)]).fonts).toEqual([]);
  });
});

describe("W-665: a file name with a date stamp is no outline title", () => {
  it("takes date-stamped file names as codes and keeps titles", () => {
    expect(junkEntryTitle("261123bookname-print")).toBe(true);
    expect(junkEntryTitle("261123thebook-cover-ebook-front")).toBe(true);
    expect(junkEntryTitle("2023book_cover")).toBe(true);
    expect(junkEntryTitle("1984")).toBe(false);
    expect(junkEntryTitle("2001: A Space Odyssey")).toBe(false);
    expect(junkEntryTitle("1960s-style")).toBe(false);
    expect(junkEntryTitle("Covid-19")).toBe(false);
  });
});

describe("W-666: raised note numbers past 999", () => {
  const noteLine = (y: number, marker: string, text: string): Line => {
    const runs = [
      run(marker, 61, y, { size: 6, script: "sup" }),
      run(text, 67, y, { size: 8.5, gapBefore: "none" }),
    ];
    return { ...line(text, 61, y, { runs, pageIndex: 0 }), text: `${marker}${text}` };
  };
  it("takes a raised four-digit number as a note marker and links it", () => {
    expect(startsWithNoteMarker(noteLine(500, "1437", "Vgl. the report, S. 8."))).toBe(true);
    const blocks: Block[] = [
      {
        kind: "paragraph",
        id: "p1",
        pageIndex: 0,
        content: [
          { kind: "text", text: "A claim" },
          { kind: "text", text: "1437", style: { sup: true } },
          { kind: "text", text: " and another" },
          { kind: "text", text: "1438", style: { sup: true } },
          { kind: "text", text: "." },
        ],
      },
    ];
    const zones = [
      {
        pageIndex: 0,
        lines: [noteLine(500, "1437", "First note."), noteLine(510, "1438", "Second note.")],
      },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.linked).toBe(2);
  });
  it("keeps a plain four-digit number at a line's start as text", () => {
    expect(startsWithNoteMarker(line("2014 erschien der Bericht", 61, 500))).toBe(false);
  });
});

describe("W-668: notes with a hanging indent run on at the hanging edge", () => {
  const marked = (y: number, marker: string, text: string): Line => {
    const runs = [
      run(marker, 61, y, { size: 6, script: "sup" }),
      run(text, 73, y, { size: 8.5, gapBefore: "none" }),
    ];
    return { ...line(text, 61, y, { runs, pageIndex: 0 }), text: `${marker}${text}` };
  };
  const body: Block[] = [
    {
      kind: "paragraph",
      id: "p1",
      pageIndex: 0,
      content: [
        { kind: "text", text: "A claim" },
        { kind: "text", text: "1", style: { sup: true } },
        { kind: "text", text: " and another" },
        { kind: "text", text: "2", style: { sup: true } },
        { kind: "text", text: "." },
      ],
    },
  ];
  const paragraphsOf = (lines: Line[]) => {
    const out = linkFootnotes({ blocks: body, zones: [{ pageIndex: 0, lines }] });
    return out.blocks
      .filter((b) => b.kind === "note")
      .map((b) => 1 + ((b as { more?: unknown[] }).more?.length ?? 0));
  };

  it("keeps each hanging note one paragraph (should fire)", () => {
    const lines = [
      marked(
        500,
        "1",
        "Chiti, The administrative implementation of law, S. 13f.; ablehnend Groß, EuR",
      ),
      line("2005, 54 (54); zu den Grenzen des Begriffs im Zusammenhang mit dem", 73, 510),
      line("Unionsrecht und der mitgliedstaatlichen Verwaltung.", 73, 520),
      marked(530, "2", "EuGH, Urt. v. 23.02.2006, Rs. C-201/04, Rn. 52; Danwitz, System, S. 16;"),
      line("Schill/Krenn, in: Grabitz/Hilf/Nettesheim, Art. 4 EUV, Rn. 88.", 73, 540),
    ];
    expect(paragraphsOf(lines)).toEqual([1, 1]);
  });

  it("still starts a paragraph at a first-line indent (should not fire)", () => {
    const flush = (y: number, marker: string, text: string): Line => {
      const runs = [
        run(marker, 61, y, { size: 6, script: "sup" }),
        run(text, 67, y, { size: 8.5, gapBefore: "none" }),
      ];
      return { ...line(text, 61, y, { runs, pageIndex: 0 }), text: `${marker}${text}` };
    };
    const lines = [
      flush(500, "1", "A first note that runs over a second line set flush at the margin of"),
      line("the zone, and then a second paragraph of the same note.", 61, 510),
      line("Indented, this line opens that second paragraph.", 70, 520),
      flush(530, "2", "Another note."),
    ];
    expect(paragraphsOf(lines)).toEqual([2, 1]);
  });
});

describe("W-663: a destination off its page's side names the facing page", () => {
  it("moves a point one page width left to the page before", () => {
    expect(facingPage(226, -381, 0, 425, 400)).toEqual([225, 44]);
    expect(facingPage(10, 900, 0, 425, 400)).toEqual([11, 475]);
  });
  it("keeps points on or near the page", () => {
    expect(facingPage(226, 56, 0, 425, 400)).toEqual([226, 56]);
    expect(facingPage(226, -20, 0, 425, 400)).toEqual([226, -20]);
    expect(facingPage(0, -381, 0, 425, 400)).toEqual([0, -381]);
  });
  it("reads a book as spreads only when its bookmarks point both on and off their pages", () => {
    expect(
      spreadPoints([
        [-381, 0, 425],
        [56, 0, 425],
        [60, 0, 425],
      ]),
    ).toBe(true);
    // One x off every page is the producer's, not a spread (should not fire).
    expect(
      spreadPoints([
        [-272, 0, 453],
        [-272, 0, 453],
        [-272, 0, 453],
      ]),
    ).toBe(false);
    // A stray anchor past the side that lands mid-line on the next page (should not fire).
    expect(
      spreadPoints([
        [762, 0, 482],
        [70, 0, 482],
        [56, 0, 482],
        [406, 0, 482],
      ]),
    ).toBe(false);
    expect(
      spreadPoints([
        [56, 0, 425],
        [72, 0, 425],
      ]),
    ).toBe(false);
  });
});

describe("W-667: chapter labels set the chapter level; short front matter is its peer", () => {
  const head = (size: number, bold: boolean, italic: boolean) => (text: string, page: number) =>
    candidate([streamLine(text, 50, 100, { page, size, bold, italic })], { align: undefined });
  const front = head(14, true, false);
  const chapter = head(12, false, true);
  const section = head(12, true, false);
  const sub = head(11, true, true);
  const settle = (blocks: Block[]) =>
    settleHeadings({ blocks, outline: [], outlineUsable: false, stats: streamStats() });
  const heads = (blocks: Block[]) =>
    blocks.filter((b): b is HeadingBlock => b.kind === "heading").map((h) => [h.level, h.navLabel]);

  it("ranks italic chapter titles over bold sections of one size (should fire)", () => {
    const out = settle([
      front("Preface", 3),
      front("Introduction", 5),
      section("A history of the movement", 7),
      chapter("Chapter I Students and sport", 10),
      section("The first institutions", 11),
      sub("Paris and Warsaw", 12),
      section("Games for students", 14),
      chapter("Chapter II Rivals", 20),
      section("Monaco and after", 21),
      sub("The war years", 22),
      front("Bibliography", 30),
      front("Index", 32),
    ]);
    expect(heads(out.blocks)).toEqual([
      [1, "Preface"],
      [1, "Introduction"],
      [2, "A history of the movement"],
      [1, "Chapter I Students and sport"],
      [2, "The first institutions"],
      [3, "Paris and Warsaw"],
      [2, "Games for students"],
      [1, "Chapter II Rivals"],
      [2, "Monaco and after"],
      [3, "The war years"],
      [1, "Bibliography"],
      [1, "Index"],
    ]);
  });

  it("keeps a numbered part level above the chapters (part titles are no peers)", () => {
    const part = head(16, true, false);
    const out = settle([
      part("Part One: The Early Years", 1),
      chapter("Chapter 1 Origins", 2),
      section("Sources and methods", 3),
      chapter("Chapter 2 Growth", 5),
      part("Part Two: Later", 8),
      chapter("Chapter 3 Decline", 9),
      section("Causes and effects", 10),
    ]);
    expect(heads(out.blocks).map((h) => h[0])).toEqual([1, 2, 3, 2, 1, 2, 3]);
  });

  it("moves no peer when longer section titles rank above the chapters (should not fire)", () => {
    const sectionBig = head(13, true, false);
    const byline = head(11, false, true);
    const out = settle([
      front("Acknowledgements", 5),
      chapter("Chapter 1: Introduction", 7),
      byline("Ann Author and Ben Writer", 7),
      sectionBig("Background", 8),
      sectionBig("Gender as a construct", 10),
      sectionBig("Violence in many countries today", 11),
      chapter("Chapter 2: Work and pay", 39),
      byline("Cid Scholar and Dee Reader", 39),
      sectionBig("Introduction", 39),
      sectionBig("The productivity gap in households", 42),
      chapter("Chapter 3: Civic space", 59),
      byline("Eve Editor", 59),
      sectionBig("Conceptual clarifications", 61),
    ]);
    const texts = heads(out.blocks).map((h) => h[1]);
    expect(texts).not.toContain("Ann Author and Ben Writer");
    expect(texts).not.toContain("Eve Editor");
  });
});
