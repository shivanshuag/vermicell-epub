import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { corpusPath, hasCorpus } from "../../test/corpus.ts";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { extractor } from "../../test/pdf.ts";
import type { Line, PageLayout, PageLines, PageNumbering, RawImage } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import {
  detectFurniture,
  marginLineNumbers,
  normaliseHead,
  noteLike,
  oldPageMarkers,
  sentenceLike,
  textEdges,
  unlistRepeats,
} from "./s5-furniture.ts";

/** A book page: running head on top, 20 body lines, a folio at the bottom. */
function bookPage(i: number, head: string | undefined, folio: string | undefined): PageLines {
  const lines: Line[] = [];
  if (head) lines.push(line(head, 60, 40, { size: 9 }));
  for (let k = 0; k < 20; k++) lines.push(line(bodyText(i, k), 60, 80 + 14 * k));
  if (folio) lines.push(line(folio, 200, 400));
  return page(i, lines);
}

const NAMES8 = ["north", "south", "east", "west", "london", "wales", "midlands", "coast"];
const roman = ["i", "ii", "iii", "iv", "v", "vi"];

describe("S5 page furniture", () => {
  it("keeps a section heading a page whose number counts up like a folio (W-18, WP-H round)", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      bookPage(
        i,
        `${i + 1}. About ${["air", "water", "soil", "food", "waste", "people"][i]}`,
        undefined,
      ),
    );
    const r = detectFurniture(pages);
    const heads = r.pages.map((p) => p.lines[0]);
    expect(heads.map((l) => l?.furniture)).toEqual(Array(6).fill(undefined));
  });

  it("uses a listed heading's real footer before counting page offsets (W-18)", () => {
    const read = (offset = 0, bold = true, explicitLabels = false) => {
      const pages = Array.from({ length: 7 }, (_, i) => bookPage(i, undefined, String(i + 1)));
      const toc = pages[0] as PageLines;
      for (const [j, title] of ["1 Echoes", "2 Waves"].entries()) {
        const y = 136 + j * 14;
        toc.lines.splice(2 * j + 4, 1, line(title, 60, y), line(String(j + 3 + offset), 368, y));
        const target = pages[j + 2] as PageLines;
        target.lines.unshift(
          line(title, 60, 40, {
            size: 13,
            pageIndex: j + 2,
            style: { bold, italic: false, mono: false, math: false, smallCaps: false },
          }),
        );
      }
      // A chart tick at the same offset would complete a spurious sequence.
      const chart = pages[4] as PageLines;
      chart.lines.unshift(line("3", 60, 40, { size: 9, pageIndex: 4 }));
      const pageLabels = explicitLabels ? ["i", "ii", "1", "2", "3", "4", "5"] : undefined;
      const result = detectFurniture(pages, { pageLabels }).pages.slice(2, 5);
      expect(result.every((p) => p.lines.at(-1)?.furniture === "page-number")).toBe(true);
      return result.map((p) => p.lines[0]?.furniture);
    };
    expect(read()).toEqual([undefined, undefined, undefined]);
    expect(read(1)).toEqual(Array(3).fill("page-number"));
    expect(read(0, false)).toEqual(Array(3).fill("page-number"));
    expect(read(0, true, true)).toEqual(Array(3).fill("page-number"));
  });

  it("keeps the credit under an album's pictures once (W-2206)", () => {
    const album = (credit: string, body = 0) =>
      Array.from({ length: 5 }, (_, i) => {
        const lines = Array.from({ length: body }, (_, k) =>
          line(bodyText(i, k), 60, 320 + 14 * k),
        );
        const p = page(i, [...lines, line(credit, 220, 390, { size: 6 })]);
        const box = { x: 40, y: 60, width: 0.6 * p.width, height: 240 };
        p.images = [{ id: `i${i}`, box } as RawImage];
        return p;
      });
    const kept = (pages: PageLines[]) =>
      detectFurniture(pages).pages.map((p) => p.lines.at(-1)?.furniture === undefined);
    expect(kept(album("Photos: the harbour team"))).toEqual([true, false, false, false, false]);
    // pages of text, or a line that is no credit
    expect(kept(album("Photos: the harbour team", 4))).toEqual(Array(5).fill(false));
    expect(kept(album("The harbour and its team"))).toEqual(Array(5).fill(false));
  });

  it("keeps a date one year before the year in a repeated running head", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      bookPage(i, "(2018) 7:12", i === 3 ? "May 9, 2017" : undefined),
    );
    const r = detectFurniture(pages);
    expect(r.pages[3]?.lines.at(-1)?.furniture).toBeUndefined();
    expect(r.numbering.map((n) => n.label)).toEqual(["1", "2", "3", "4", "5", "6"]);
    for (const p of r.pages) expect(p.lines[0]?.furniture).toBe("running-head");
  });

  it("counts a changing number beside otherwise repeated text", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      bookPage(i, `Report ${2018 + i}`, String(i + 1)),
    );
    for (const p of detectFurniture(pages).pages) {
      expect(p.lines[0]?.furniture).toBe("page-number");
      expect(p.lines.at(-1)?.furniture).toBe("page-number");
    }
  });

  it("keeps numbered labels side by side even when their numbers count up like folios", () => {
    const pages = NAMES8.map((name, i) => {
      const p = bookPage(i, `#${i + 1} ${name}`, `#${i + 1}`);
      p.lines.splice(
        1,
        0,
        line(`#${i + 17} ${NAMES8[(i + 2) % NAMES8.length]}`, 210, 40, { size: 9, pageIndex: i }),
      );
      return p;
    });
    const r = detectFurniture(pages);
    for (const p of r.pages) {
      expect(p.lines[0]?.furniture).toBeUndefined();
      expect(p.lines[1]?.furniture).toBeUndefined();
      expect(p.lines.at(-1)?.furniture).toBe("page-number");
    }
  });

  it("drops a stamp's repeated code tokens and keeps a single one (W-125, new in X4 round)", () => {
    const stamp = [0, 1, 2, 3, 4].map((k) => line("a1111111111", 36, 300 + 11.5 * k));
    const body = [0, 1, 2].map((k) => line(bodyText(0, k), 100, 300 + 12 * k));
    const once = line("x2024abc1", 100, 400);
    const r = detectFurniture([page(0, [...stamp, ...body, once])]);
    const lines = r.pages[0]?.lines ?? [];
    expect(lines.filter((l) => l.furniture === "artifact").map((l) => l.text)).toEqual(
      Array(5).fill("a1111111111"),
    );
    expect(lines.find((l) => l.text === "x2024abc1")?.furniture).toBeUndefined();
  });

  it("keeps Artifact-marked lines set as the body's prose (W-05, changed in WP-J)", () => {
    const head = line("Quarterly News", 60, 40, { size: 9, artifact: true });
    const body = [0, 1, 2, 3, 4].map((k) => line(bodyText(0, k), 60, 80 + 14 * k));
    const box = [0, 1].map((k) =>
      line(
        `A boxed example of the rule set in the body type, marked as Artifact by its producer, line ${k}`,
        70,
        200 + 14 * k,
        {
          artifact: true,
        },
      ),
    );
    const r = detectFurniture([page(0, [head, ...body, ...box])]);
    const marked = (r.pages[0]?.lines ?? []).filter((l) => l.furniture === "artifact");
    // The short running head is furniture; the boxed prose at body size is not.
    expect(marked.map((l) => l.text)).toEqual(["Quarterly News"]);
  });

  it("keeps a boxed Artifact block in another size, not a short stack (W-05, changed in WP-K)", () => {
    const body = [0, 1, 2, 3, 4].map((k) => line(bodyText(0, k), 60, 80 + 14 * k));
    // A boxed summary in larger type: short bullet lines, marked as Artifact.
    const box = [0, 1, 2, 3].map((k) =>
      line(`Point ${["one", "two", "three", "four"][k]} here`, 70, 250 + 17 * k, {
        size: 13,
        artifact: true,
      }),
    );
    // Two Artifact lines in larger type: a stamp, not a block.
    const stamp = [0, 1].map((k) =>
      line(`Stamp ${k}`, 300, 420 + 17 * k, { size: 13, artifact: true }),
    );
    const r = detectFurniture([page(0, [...body, ...box, ...stamp])]);
    const marked = (r.pages[0]?.lines ?? []).filter((l) => l.furniture === "artifact");
    expect(marked.map((l) => l.text)).toEqual(["Stamp 0", "Stamp 1"]);
  });

  it("keeps a wrapped title's first line though it repeats (W-19, changed in WP-K)", () => {
    const deck = (wrapped: boolean) =>
      Array.from({ length: 8 }, (_, i) => {
        const lines: Line[] = [
          line(`Slide ${i + 1}. Weekly positivity of confirmed`, 40, 40, { size: 14 }),
        ];
        if (wrapped) lines.push(line(`cases by region ${NAMES8[i]}`, 40, 58, { size: 14 }));
        for (let k = 0; k < 20; k++) lines.push(line(bodyText(i, k), 60, 100 + 14 * k));
        return page(i, lines);
      });
    const kept = detectFurniture(deck(true));
    expect(kept.pages.map((p) => p.lines[0]?.furniture)).toEqual(Array(8).fill(undefined));
    // Alone on its line, the same text is a running head.
    const head = detectFurniture(deck(false));
    expect(head.pages.map((p) => p.lines[0]?.furniture)).toEqual(Array(8).fill("running-head"));
  });

  it("keeps page 1's display type, Artifact or a number (W-05, W-18, changed in WP-K)", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      i === 0
        ? page(0, [
            line("Annual tests", 60, 40, { size: 20, artifact: true }),
            line("Key stage 2", 60, 120, { size: 40, artifact: true }),
            line("A short note", 60, 300),
          ])
        : bookPage(i, undefined, `${i + 1}`),
    );
    const r = detectFurniture(pages);
    expect(r.pages[0]?.lines.map((l) => l.furniture)).toEqual([undefined, undefined, undefined]);
    expect(r.pages[3]?.lines.at(-1)?.furniture).toBe("page-number");
  });

  it("keeps a later page's Artifact display heading inside the page, not one at its edge (W-05, WP-K)", () => {
    const pages = Array.from({ length: 6 }, (_, i) =>
      i === 3
        ? page(3, [
            line("Big Banner", 60, 20, { size: 20, artifact: true }),
            line("List of figures", 60, 160, { size: 20, artifact: true }),
            line("120", 60, 300, { size: 40, artifact: true }),
            line("A short note", 60, 400),
          ])
        : bookPage(i, undefined, `${i + 1}`),
    );
    const r = detectFurniture(pages);
    expect(r.pages[3]?.lines.map((l) => l.furniture)).toEqual([
      "artifact",
      undefined,
      "artifact",
      undefined,
    ]);
  });

  it("removes alternating running heads and folios, and nothing else (W-17…W-19)", () => {
    const pages = Array.from({ length: 12 }, (_, i) =>
      bookPage(
        i,
        i % 2 ? "The Book Title" : `Chapter the ${i % 4 ? "first" : "second"}`,
        `${i + 1}`,
      ),
    );
    const r = detectFurniture(pages);
    for (const p of r.pages) {
      expect(p.lines[0]?.furniture).toBe("running-head");
      expect(p.lines.at(-1)?.furniture).toBe("page-number");
      expect(p.lines.slice(1, -1).every((l) => !l.furniture)).toBe(true);
    }
    expect(r.numbering.map((n) => n.label)).toEqual(pages.map((_, i) => `${i + 1}`));
    expect(r.numbering[3]?.source).toBe("printed");
  });

  it("reads Roman front-matter folios and fills unnumbered pages by offset (W-18, W-104)", () => {
    const pages = [
      bookPage(0, undefined, undefined),
      ...roman.slice(1).map((n, i) => bookPage(i + 1, undefined, n)),
      ...Array.from({ length: 6 }, (_, i) =>
        bookPage(i + 6, undefined, i ? `${i + 1}` : undefined),
      ),
    ];
    const r = detectFurniture(pages);
    expect(r.numbering.map((n) => n.label)).toEqual([...roman, "1", "2", "3", "4", "5", "6"]);
    expect(r.numbering[0]?.source).toBe("offset");
    expect(r.numbering[2]?.roman).toBe(true);
    expect(r.pages[3]?.lines.at(-1)?.furniture).toBe("page-number");
  });

  it("keeps a number that is body text, and a line too long to be a head", () => {
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, `${i + 1}`);
      // A centred number in the middle of the page (a section number) is body text.
      p.lines.splice(10, 0, line("12", 200, 220));
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.every((p) => p.lines[10]?.text === "12" && !p.lines[10]?.furniture)).toBe(true);
    expect(r.pages.every((p) => p.lines.at(-1)?.furniture === "page-number")).toBe(true);
  });

  it("uses the PDF's page labels when the folio matches them (W-18)", () => {
    const pages = Array.from({ length: 5 }, (_, i) => bookPage(i, undefined, `A-${i + 1}`));
    const labels = pages.map((_, i) => `A-${i + 1}`);
    const r = detectFurniture(pages, { pageLabels: labels });
    expect(r.pages.every((p) => p.lines.at(-1)?.furniture === "page-number")).toBe(true);
    expect(r.numbering.map((n) => n.source)).toEqual(labels.map(() => "pdf-label"));
  });

  it("removes a watermark repeated on most pages (W-22)", () => {
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      p.lines.splice(8, 0, line("DRAFT COPY — NOT FOR SALE", 120, 190, { size: 20 }));
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.every((p) => p.lines[8]?.furniture === "watermark")).toBe(true);
    expect(r.removed).toBe(6);
  });

  it("keeps a repeated line set clear of the text in the page body (W-402)", () => {
    // A chart's source line under each page's figure, on every page, drawn over nothing.
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      p.lines.push(
        line("Source: own calculations based on the household panel.", 60, 400 + 10 * i),
      );
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.some((p) => p.lines.at(-1)?.furniture === "watermark")).toBe(false);
  });

  it("leaves a repeated line the page prints twice to W-22 (W-402)", () => {
    // A form's label drawn again on each copy page, once on its own and once in its paragraph.
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      p.lines.push(line("Box 1a", 300, 380 + 10 * i));
      p.lines.push(line("Box 1a. Shows the total amount paid in the year.", 60, 360));
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages[0]?.lines.at(-2)?.furniture).toBe("watermark");
    expect(r.pages.every((p) => p.lines.at(-1)?.furniture === undefined)).toBe(true);
  });

  it("keeps a paragraph's line that repeats at another height on each page (W-1760)", () => {
    // The study's title wraps the same way in half the paragraphs that name it.
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      const row = p.lines[3 + i] as Line;
      p.lines[3 + i] = line("learning in raising results", 60, row.baseline);
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.flatMap((p) => p.lines).some((l) => l.furniture === "watermark")).toBe(false);
  });

  it("removes a mark laid between two lines at one height on each page (W-1760, should not fire)", () => {
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      const row = p.lines[8] as Line;
      p.lines[8] = line("learning in raising results", 60, row.baseline);
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.every((p) => p.lines[8]?.furniture === "watermark")).toBe(true);
  });

  it("removes a mark that moves down the page clear of any paragraph (W-1760, should not fire)", () => {
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      p.lines.push(line("Reading room copy", 250, 400 + 20 * i));
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.every((p) => p.lines.at(-1)?.furniture !== undefined)).toBe(true);
  });

  /** Six pages of text with the same `rows` (text, x, step down) in a gap; what became of each. */
  const repeated = (...rows: [string, number, number][]) =>
    detectFurniture(
      Array.from({ length: 6 }, (_, i) => {
        const p = bookPage(i, undefined, undefined);
        p.lines.splice(8, 6, ...rows.map(([text, x, down]) => line(text, x, 210 + down)));
        return p;
      }),
    ).pages.map((p) => p.lines.slice(8, 8 + rows.length).map((l) => l.furniture));
  const kept = (rows: number) => Array(6).fill(Array(rows).fill(undefined));

  it("counts the words of a repeated line in a script without spaces (W-2095)", () => {
    // An instruction printed again on each page, in Thai, Chinese and Japanese.
    expect(repeated(["ให้เขียนชื่อของผู้แต่งทุกคนเป็นภาษาอังกฤษไว้ในวงเล็บต่อจากชื่อเรื่อง", 60, 0])).toEqual(
      kept(1),
    );
    expect(repeated(["所有作者的姓名都应当用英文写在题目后面的括号里。", 60, 0])).toEqual(kept(1));
    expect(repeated(["著者の名前はすべて題名のあとの括弧に英語で書いてください。", 60, 0])).toEqual(
      kept(1),
    );
  });

  it("removes a short repeated mark in a script without spaces (W-2095, should not fire)", () => {
    for (const mark of ["ฉบับร่าง", "内部资料", "社外秘"])
      expect(repeated([mark, 200, 40])).toEqual(Array(6).fill(["watermark"]));
  });

  it("keeps the short last line of a repeated paragraph (W-2096)", () => {
    const first = "Write the names of all the authors in English, and put them";
    expect(repeated([first, 60, 0], ["after the title", 60, 14])).toEqual(kept(2));
    // The first line is set further in.
    expect(repeated([first, 80, 0], ["after the title", 60, 14])).toEqual(kept(2));
  });

  it("removes a repeated mark that ends no paragraph (W-2096, should not fire)", () => {
    const first = "Write the names of all the authors in English, and put them";
    const mark = (x: number, down: number) =>
      repeated([first, 60, 0], ["Reading room copy", x, down]).map((f) => f[1]);
    expect(mark(60, 40)).toEqual(Array(6).fill("watermark")); // clear of the paragraph
    expect(mark(150, 14)).toEqual(Array(6).fill("watermark")); // further in than the paragraph
    // The line above belongs to the page, not to what is repeated.
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      p.lines.splice(8, 1, line("Reading room copy", 60, 80 + 14 * 8));
      return p;
    });
    expect(detectFurniture(pages).pages.map((p) => p.lines[8]?.furniture)).toEqual(
      Array(6).fill("watermark"),
    );
  });

  it("keeps a title's first line whose next line changes (W-1842)", () => {
    const titled = (second: (i: number) => string) =>
      detectFurniture(
        Array.from({ length: 6 }, (_, i) => {
          const p = bookPage(i, undefined, undefined);
          p.lines.unshift(line("What to do in", 60, 30, { size: 24, pageIndex: i }));
          p.lines.splice(1, 0, line(second(i), 60, 58, { size: 24, pageIndex: i }));
          return p;
        }),
      ).pages.map((p) => p.lines[0]?.furniture);
    expect(titled((i) => `a ${NAMES8[i]} wind storm`)).toEqual(Array(6).fill(undefined));
    // A mark of two lines, both the same on every page, is still one.
    expect(titled(() => "the reading room")).not.toContain(undefined);
  });

  it("keeps a figure's label whose number agrees with the page count by chance (W-1843)", () => {
    // Figures 1 to 4 on pages 1 to 4, then 5 to 8 on pages 6, 8, 10 and 12.
    const figureOn = [1, 2, 3, 4, 0, 5, 0, 6, 0, 7, 0, 8];
    const pages = figureOn.map((n, i) => {
      const p = bookPage(i, undefined, String(i + 101));
      if (n) p.lines.unshift(line(`Figure ${n}`, 60, 40, { size: 8, pageIndex: i }));
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.map((p) => p.lines.find((l) => /^Figure/.test(l.text))?.furniture)).toEqual(
      Array(12).fill(undefined),
    );
    expect(r.pages.every((p) => p.lines.at(-1)?.furniture === "page-number")).toBe(true);
  });

  it("keeps labels that all count with the pages, below the page's place (W-1843)", () => {
    // Tables 1 to 6 on pages 3 to 8, every other one in the middle of its page.
    const pages = Array.from({ length: 14 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      const y = i % 2 ? 80 + 14 * 20 : 30;
      const label = line(`Table ${i - 1}`, 60, y, { size: 7, pageIndex: i });
      const under = Array.from({ length: 6 }, (_, k) =>
        line(bodyText(i, 30 + k), 60, y + 14 + 14 * k),
      );
      if (i > 1 && i < 8)
        p.lines.splice(i % 2 ? p.lines.length : 0, 0, label, ...(i % 2 ? under : []));
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.rules["W-1843"]).toBe(3);
    expect(r.pages.flatMap((p) => p.lines).filter((l) => l.furniture)).toEqual([]);
  });

  it("removes a chapter's running head and worded folios (W-1843, should not fire)", () => {
    const heads = detectFurniture(
      Array.from({ length: 12 }, (_, i) => bookPage(i, `Chapter ${1 + Math.floor(i / 3)}`, `${i}`)),
    );
    expect(heads.pages.every((p) => p.lines[0]?.furniture !== undefined)).toBe(true);
    const folios = detectFurniture(
      Array.from({ length: 12 }, (_, i) => bookPage(i, undefined, `Page ${i + 1}`)),
    );
    expect(folios.pages.every((p) => p.lines.at(-1)?.furniture === "page-number")).toBe(true);
    // A folio right above the text is not seen; it is no reason to keep those that are.
    const close = detectFurniture(
      Array.from({ length: 5 }, (_, i) => {
        const p = bookPage(i, undefined, undefined);
        if (i % 2) p.lines.unshift(line("the text runs on over the whole of the line", 60, 42));
        if (i) p.lines.unshift(line(`Page ${i + 1}`, 340, 30, { width: 25, pageIndex: i }));
        return p;
      }),
    );
    expect(close.rules["W-1843"]).toBeUndefined();
    expect(close.pages.filter((p) => p.lines[0]?.furniture === "page-number")).toHaveLength(2);
  });

  it("judges a repeated text's heights once, however long the book (W-1760)", () => {
    // Work that grows with the pages, not with their square: twice the pages, twice the places
    // ("x,y") read back.
    const reads = (count: number) => {
      const pages = Array.from({ length: count }, (_, i) => {
        const p = bookPage(i, undefined, undefined);
        const row = p.lines[3 + (i % 6)] as Line;
        p.lines[3 + (i % 6)] = line("learning in raising results", 60, row.baseline);
        return p;
      });
      const split = vi.spyOn(String.prototype, "split");
      detectFurniture(pages);
      const n = split.mock.calls.filter(([by]) => (by as unknown) === ",").length;
      split.mockRestore();
      return n;
    };
    expect(reads(60)).toBeGreaterThan(0);
    expect(reads(120)).toBeLessThan(2.5 * reads(60));
  });

  it("still removes the repeated line at a page edge (W-22 with W-402)", () => {
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      p.lines.push(
        line("Downloaded from the publisher's archive by a guest reader", 60, 580, { size: 7 }),
      );
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.every((p) => p.lines.at(-1)?.furniture !== undefined)).toBe(true);
  });

  it("removes a long running foot above a deep margin (W-2323)", () => {
    const foot =
      "Journal of the History of Old Things, Vol. 87, Article 3. Publication date: September 2026.";
    const build = (opts: { size: number; step?: number; on?: number }) =>
      detectFurniture(
        Array.from({ length: 6 }, (_, i) => {
          const p = bookPage(i, undefined, undefined);
          if (i < (opts.on ?? 6))
            p.lines.push(line(foot, 60, 500 + (opts.step ?? 0) * i, { size: opts.size }));
          return p;
        }),
      ).pages.map((p) => p.lines.find((l) => l.text === foot)?.furniture);
    expect(build({ size: 8 })).toEqual(Array(6).fill("running-head"));
    // A source line under a figure stands at another height on each page; the text's own size.
    expect(build({ size: 8, step: 4 })).toEqual(Array(6).fill(undefined));
    expect(build({ size: 10 })).toEqual(Array(6).fill(undefined));
    expect(build({ size: 8, on: 2 }).slice(0, 2)).toEqual([undefined, undefined]);
  });

  it("scans a running head drawn on two rows 1 pt apart as one slot (W-805, WP-AN)", () => {
    // At the foot: the folio, then the running head, its date set 1 pt lower.
    const pages = Array.from({ length: 8 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      const lines = [
        line(`${i + 1}`, i % 2 ? 60 : 340, 372),
        line(i % 2 ? "THE PLAN SERIES OCTOBER" : "WWW.THEPLAN.EXAMPLE", 120, 388, { size: 8 }),
      ];
      lines.push(line("OCTOBER 2026", 220, 389, { size: 8 }));
      p.lines.push(...lines);
      return page(i, p.lines);
    });
    const r = detectFurniture(pages);
    for (const p of r.pages) {
      expect(p.lines.find((l) => l.baseline === 372)?.furniture).toBe("page-number");
      expect(p.lines.filter((l) => l.baseline < 372).every((l) => !l.furniture)).toBe(true);
    }
  });

  it("finds a page number of five digits set larger than the address beside it (W-18, W-805)", () => {
    const pages = Array.from({ length: 8 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      p.lines.push(
        line(`${35620 + i}`, 340, 388, { size: 10 }),
        line(`www.lamps.example/article-${i}`, 60, 388, { size: 8 }),
        line("Lamp Studies 2026", 60, 395, { size: 8 }),
      );
      return page(i, p.lines);
    });
    const r = detectFurniture(pages);
    for (const [i, p] of r.pages.entries())
      expect(p.lines.find((l) => l.text === `${35620 + i}`)?.furniture).toBe("page-number");
  });

  it("keeps footnotes set solid at the foot, their boxes overlapping, in the text (W-805, WP-AN)", () => {
    // Numbered notes 10.5 pt apart whose 11 pt boxes overlap: each is a line of its own.
    const pages = Array.from({ length: 8 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      const where = NAMES8[i];
      const notes = [
        "Ebenda.",
        `See the ${where} annex.`,
        `On ${where}, ebenda.`,
        `${where} report.`,
      ];
      notes.forEach((t, k) => {
        p.lines.push(line(`${12 * i + k + 21} ${t}`, 60, 362 + 10.5 * k, { size: 9, height: 11 }));
      });
      return page(i, p.lines);
    });
    const r = detectFurniture(pages);
    for (const p of r.pages)
      expect(
        p.lines.filter((l) => l.furniture).map((l) => `${p.index} ${l.furniture} ${l.text}`),
      ).toEqual([]);
  });

  it("keeps a first body line drawn as several rows under the running head (W-805, WP-AN)", () => {
    // A running head, then a caption whose maths symbols sit on rows a fraction of a point off.
    const pages = Array.from({ length: 8 }, (_, i) => {
      const lines = [line("Certified Networks: from Checks to Design", 60, 40, { size: 8 })];
      lines.push(line(`Table ${i + 1}. Policy synthesis for`, 60, 64, { size: 9 }));
      lines.push(line("P", 200, 63.4, { size: 9 }));
      lines.push(line(`= ${i}. In all ${NAMES8[i]} inputs we fix`, 210, 64.6, { size: 9 }));
      lines.push(line("a", 330, 63.2, { size: 9 }));
      for (let k = 0; k < 20; k++) lines.push(line(bodyText(i, k), 60, 80 + 14 * k));
      return page(i, lines);
    });
    const r = detectFurniture(pages);
    for (const p of r.pages) {
      const kept = p.lines.filter((l) => l.baseline > 60 && l.baseline < 70 && l.furniture);
      expect(kept.map((l) => `${p.index} ${l.furniture} ${l.text}`)).toEqual([]);
    }
  });

  it("keeps a table head repeated under a head and folio drawn 1 pt apart (W-805, WP-AN)", () => {
    // The running title and the folio share the edge slot; the table's head row below them is
    // repeated on every page of the table but is no furniture.
    const pages = Array.from({ length: 8 }, (_, i) => {
      const lines = [
        line("Survey of rural work and schooling", 60, 40, { size: 8 }),
        line(`${i + 30}`, 340, 41, { size: 9 }),
      ];
      // The table runs over pages 3 to 5; the other pages start with text.
      if (i >= 3 && i <= 5)
        lines.push(
          line("Date", 60, 70, { size: 8 }),
          line("Activities of the survey teams", 110, 70, { size: 8 }),
        );
      else lines.push(line(bodyText(i, 30), 60, 70));
      for (let k = 0; k < 20; k++) lines.push(line(bodyText(i, k), 60, 90 + 14 * k));
      return page(i, lines);
    });
    const r = detectFurniture(pages);
    for (const p of r.pages) {
      const head = p.lines.filter((l) => l.baseline === 70 && l.furniture && l.size === 8);
      expect(head.map((l) => `${p.index} ${l.furniture} ${l.text}`)).toEqual([]);
    }
  });

  it("does not take a note sharing the folio's row for a running title (W-403)", () => {
    expect(noteLike("See the company website, 7 April 2026, https://example.org/glass.")).toBe(
      true,
    );
    expect(noteLike("For the full survey see the annex to this report.")).toBe(true);
    expect(noteLike("Journal of Things, November 2013")).toBe(false);
    expect(noteLike("Chapter 3. Methods.")).toBe(false);
  });

  it("keeps a repeated word that S3 cut from a justified line (W-22, WP-G; should not fire)", () => {
    // The same term ends a cut piece of a body row on most pages: it is text, not a watermark.
    const pages = Array.from({ length: 6 }, (_, i) => {
      const p = bookPage(i, undefined, undefined);
      const row = p.lines[8] as Line;
      const cut = line("superhydrophobic", 60 + row.box.width + 8, row.baseline);
      p.lines.splice(9, 0, cut);
      return p;
    });
    const r = detectFurniture(pages);
    expect(r.pages.some((p) => p.lines[9]?.furniture === "watermark")).toBe(false);
  });

  it("normalises heads so folios and case do not matter (W-19)", () => {
    expect(normaliseHead("CHAPTER 12. The End")).toBe(normaliseHead("Chapter 3 the end"));
  });

  it("keeps the page-top heading an outline entry points at (W-19, WP-F round)", () => {
    const names = ["Introduction", "Approach", "Results", "Summary", "Outlook", "Appendix"];
    // Every page opens with "N.0 Name" in a running head's place; each chapter is two pages.
    const pages = Array.from({ length: 12 }, (_, i) => {
      const n = Math.floor(i / 2);
      return page(i, [
        line(`${n + 1}.0`, 50, 40, { size: 16 }),
        line(names[n] as string, 86, 40, { size: 16 }),
        ...Array.from({ length: 20 }, (_, k) => line(bodyText(i, k), 50, 80 + 14 * k)),
      ]);
    });
    const outlineTitles = names.map((t, n) => `${n + 1}.0 ${t}`);
    const outlineTargets = outlineTitles.map((title, n) => ({ title, pageIndex: 2 * n }));
    const top = (r: ReturnType<typeof detectFurniture>, i: number) =>
      r.pages[i]?.lines.filter((l) => l.baseline <= 41 && !l.furniture).map((l) => l.text);
    const without = detectFurniture(pages, { outlineTitles });
    expect(top(without, 0)).toEqual([]);
    const r = detectFurniture(pages, { outlineTitles, outlineTargets });
    expect(top(r, 0)).toEqual(["1.0", "Introduction"]);
    expect(top(r, 2)).toEqual(["2.0", "Approach"]);
    // The chapter's second page repeats it as a running head.
    expect(top(r, 1)).toEqual([]);
  });

  it("an outline that names the head of page after page names no heading (W-2133)", () => {
    const pages = Array.from({ length: 12 }, (_, i) =>
      page(i, [
        line(i % 2 ? "The Winter Months" : "A Writer", 50, 30),
        ...Array.from({ length: 20 }, (_, k) => line(bodyText(i, k), 50, 80 + 14 * k)),
      ]),
    );
    const outlineTargets = pages.flatMap((p) =>
      p.lines.map((l) => ({ title: l.text, pageIndex: p.index })),
    );
    const outlineTitles = outlineTargets.map((t) => t.title);
    const r = detectFurniture(pages, { outlineTitles, outlineTargets });
    expect(r.pages.map((p) => p.lines[0]?.furniture)).toEqual(Array(12).fill("running-head"));
  });

  it("titles that differ in their number only are headings, not a running head (W-2133)", () => {
    const pages = Array.from({ length: 8 }, (_, i) =>
      page(i, [
        line(`Song ${20 + 3 * i}`, 50, 30),
        ...Array.from({ length: 20 }, (_, k) => line(bodyText(i, k), 50, 80 + 14 * k)),
      ]),
    );
    const outlineTargets = pages.map((_, i) => ({ title: `Song ${20 + 3 * i}`, pageIndex: i }));
    const outlineTitles = outlineTargets.map((t) => t.title);
    const r = detectFurniture(pages, { outlineTitles, outlineTargets });
    expect(r.pages.map((p) => p.lines[0]?.furniture)).toEqual(Array(8).fill(undefined));
  });

  it("an outline title printed at a page top once is a heading, not a head (W-19, WP-K)", () => {
    const names = ["Methods", "Radiographic data", "Results", "Discussion"];
    const pages = Array.from({ length: 8 }, (_, i) =>
      page(i, [
        line("Journal of Things 12:34", 50, 30, { size: 8 }),
        ...(i % 2 === 0 ? [line(names[i / 2] as string, 50, 60, { size: 11 })] : []),
        ...Array.from({ length: 20 }, (_, k) => line(bodyText(i, k), 50, 90 + 14 * k)),
      ]),
    );
    const r = detectFurniture(pages, { outlineTitles: names });
    expect(r.pages[2]?.lines.find((l) => l.text === "Radiographic data")?.furniture).toBe(
      undefined,
    );
    expect(r.pages[1]?.lines[0]?.furniture).toBe("running-head");
  });
});

describe("W-19 one-off lines (WP-K)", () => {
  it("a line in the heads' slot printed on one page only is no running head", () => {
    const pages = Array.from({ length: 8 }, (_, i) =>
      page(i, [
        line(i === 5 ? "def init(self, width, height)" : "The Python Guide", 50, 30, { size: 8 }),
        ...Array.from({ length: 20 }, (_, k) => line(bodyText(i, k), 50, 90 + 14 * k)),
      ]),
    );
    const r = detectFurniture(pages);
    expect(r.pages[4]?.lines[0]?.furniture).toBe("running-head");
    expect(r.pages[5]?.lines[0]?.furniture).toBe(undefined);
  });
});

// ---------------------------------------------------------------------------------------------
// Real books

async function readBook(id: string, to: number) {
  const session = await extractor.open(new Uint8Array(readFileSync(corpusPath(id))));
  const pages: PageLines[] = [];
  try {
    for await (const p of session.pages()) {
      if (p.index > to) break;
      if (p.entry !== "items") continue;
      const clean = cleanRuns(p);
      pages.push({
        ...p,
        lines: buildLines(clean, p.index),
        rotated: clean.rotated,
        triage: {} as PageLines["triage"],
      } as PageLines);
    }
    return { pages, labels: session.info.pageLabels };
  } finally {
    await session.close();
  }
}

describe("S5 on real books", () => {
  it.skipIf(!hasCorpus("alice"))(
    "alice: finds exactly the tagged artifacts, both heads",
    async () => {
      const { pages, labels } = await readBook("alice", 15);
      // Judge geometry alone: hide the tags, then compare with them.
      const artifact = new Set<string>();
      const bare = pages.map((p) => ({
        ...p,
        lines: p.lines.map((l, k) => {
          if (l.runs.every((r) => r.artifact)) artifact.add(`${p.index}:${k}`);
          return { ...l, runs: l.runs.map(({ artifact: _, ...r }) => r) };
        }),
      }));
      const r = detectFurniture(bare, { pageLabels: labels });
      const found = new Set<string>();
      r.pages.forEach((p) => {
        p.lines.forEach((l, k) => {
          if (l.furniture) found.add(`${p.index}:${k}`);
        });
      });
      expect([...found].sort()).toEqual([...artifact].sort());
      const heads = r.pages.flatMap((p) => p.lines.filter((l) => l.furniture === "running-head"));
      expect(heads.some((l) => /Alice’s Adventures in Wonderland/.test(l.text))).toBe(true);
      expect(heads.some((l) => /Down the Rabbit-Hole/.test(l.text))).toBe(true);
    },
  );

  it.skipIf(!hasCorpus("poincare"))("poincare: Roman front-matter folios", async () => {
    const { pages, labels } = await readBook("poincare", 30);
    const r = detectFurniture(pages, { pageLabels: labels });
    const romanPages = r.pages.filter((p) =>
      p.lines.some(
        (l) => l.furniture === "page-number" && /^[ivxlc]+$/.test(l.text.split(/\s/).at(-1) ?? ""),
      ),
    );
    expect(romanPages.length).toBeGreaterThanOrEqual(10);
    // Every removed line is a head or a folio: short, at the page's top.
    for (const p of r.pages) {
      for (const l of p.lines.filter((x) => x.furniture)) {
        expect(l.text.split(/\s+/).length).toBeLessThanOrEqual(8);
        expect(l.baseline).toBeLessThan(20);
      }
    }
  });
});

describe("W-104 page list names each number once (check round)", () => {
  it("keeps the surest of two pages with one number, Roman numerals by value", () => {
    const n = (
      pageIndex: number,
      label: string,
      source: "printed" | "offset" | "index",
      roman = false,
    ): PageNumbering => ({
      pageIndex,
      label,
      source,
      roman,
    });
    const pages = [
      n(0, "1", "index"),
      n(1, "ii", "printed", true),
      n(2, "1", "printed"),
      n(3, "2", "printed"),
      n(4, "II", "printed", true),
    ];
    unlistRepeats(pages);
    expect(pages.map((p) => p.listed)).toEqual([false, true, true, true, false]);
  });

  it("flags an Artifact statement in the page's middle as a sentence (W-05, changed in WP-K2)", () => {
    const body = (i: number) => [0, 1, 2, 3, 4].map((k) => line(bodyText(i, k), 60, 80 + 14 * k));
    const statement = [
      line("Women now hold more of the seats on boards,", 70, 300, { size: 13, artifact: true }),
      line("but the gap has barely closed.", 70, 317, { size: 13, artifact: true }),
    ];
    const label = [
      line("Share of women", 70, 460, { size: 13, artifact: true }),
      line("per cent, 2025", 70, 477, { size: 13, artifact: true }),
    ];
    // The same statement on the page's bottom edge, and a repeated one on both pages.
    const edge = line("This report was printed on paper from managed forests.", 70, 580, {
      size: 13,
      artifact: true,
    });
    const repeated = (i: number) =>
      line("Every page carries this same notice about the data.", 70, 400 + i, {
        size: 13,
        artifact: true,
      });
    const r = detectFurniture([
      page(0, [...body(0), ...statement, ...label, edge, repeated(0)]),
      page(1, [...body(1), repeated(1)]),
    ]);
    const lines = r.pages.flatMap((p) => p.lines).filter((l) => l.furniture === "artifact");
    // All stay furniture in S5; the statement is flagged for S16 to give back, and (W-191,
    // WP-R) so is the label at the body's size or larger, in case no picture takes it.
    // (W-200, WP-C) the edge line printed on this page only is held too; the repeated one is not.
    expect(lines.filter((l) => l.artifactSentence).map((l) => l.text)).toEqual(
      [...statement, ...label, edge].map((l) => l.text),
    );
    expect(lines.length).toBe(7);
  });

  it("holds a one-off Artifact stamp at the page edge, not a short label or a repeat (W-200)", () => {
    const body = (i: number) => [0, 1, 2, 3, 4].map((k) => line(bodyText(i, k), 60, 80 + 14 * k));
    const stamp = line(
      "Published in final edited form as: J Hypothetical Res. 2019; 4: 1-9.",
      60,
      20,
      {
        size: 7,
        artifact: true,
      },
    );
    const label = line("Open access", 60, 585, { size: 7, artifact: true });
    const footer = (i: number) =>
      line(`Journal of Hypothetical Results, volume ${i + 3}`, 60, 585, {
        size: 7,
        artifact: true,
      });
    const r = detectFurniture([
      page(0, [stamp, ...body(0), label]),
      page(1, [...body(1), footer(1)]),
      page(2, [...body(2), footer(2)]),
    ]);
    const held = r.pages.flatMap((p) => p.lines).filter((l) => l.artifactSentence);
    expect(held.map((l) => l.text)).toEqual([stamp.text]);
  });

  it("holds one-off Artifact notes in small type anywhere on the page, not labels or repeats (W-310)", () => {
    const body = (i: number) => [0, 1, 2, 3, 4].map((k) => line(bodyText(i, k), 60, 80 + 14 * k));
    const small = { size: 7, artifact: true };
    // An NGO report's footnote set as Artifact, with its second line; a chart's source note
    // (English, Spanish, French); a chart's tick labels; a notice printed on every page.
    const note = [
      line("10 United Nations Office (2021), Global Report on Young People in", 60, 440, small),
      line("Civic Space", 60, 448, small),
    ];
    const sources = [
      line("Source: Annual data in the statistics office.", 60, 300, small),
      line("Fuente: Instituto Nacional de Estadística, 2024.", 60, 320, small),
      line("Note : les données portent sur l’année 2023.", 60, 340, small),
    ];
    const ticks = [line("20 to 24", 60, 260, small), line("2024", 120, 260, small)];
    const notice = (i: number) =>
      line("Prepared by the statistics office team", 60, 400 + i, small);
    const r = detectFurniture([
      page(0, [...body(0), ...ticks, ...sources, ...note, notice(0)]),
      page(1, [...body(1), notice(1)]),
      page(2, [...body(2), notice(2)]),
    ]);
    const art = r.pages.flatMap((p) => p.lines).filter((l) => l.furniture === "artifact");
    expect(art.filter((l) => l.artifactSentence).map((l) => l.text)).toEqual(
      [...sources, ...note].map((l) => l.text),
    );
    const out = r.pages.flatMap((p) => p.lines).filter((l) => l.furniture && !l.artifactSentence);
    expect(out.map((l) => l.text)).toEqual([
      "20 to 24",
      "2024",
      notice(0).text,
      notice(1).text,
      notice(2).text,
    ]);
  });

  it("names a section head beside a sequenced folio as a pattern (W-311), not a lone folio row (W-18)", () => {
    // A press's book: every page's top row is the folio and the section the page is in, which
    // changes every page; a magazine page cut out alone has a folio row with its title.
    const sections = ["Options", "Character protrusion", "Font expansion", "Tracking", "Kerning"];
    const top = (i: number) => [
      line(`CHAPTER : ${sections[i]}`, 60, 30, { size: 8 }),
      line(String(i + 5), 380, 30, { size: 8 }),
    ];
    const body = (i: number) =>
      Array.from({ length: 12 }, (_, k) => line(bodyText(i, k), 60, 80 + 14 * k));
    const book = detectFurniture([0, 1, 2, 3, 4].map((i) => page(i, [...top(i), ...body(i)])));
    const heads = book.pages.flatMap((p) => p.lines).filter((l) => l.furniture === "running-head");
    expect(heads.map((l) => l.furnitureRule)).toEqual([
      "W-311",
      "W-311",
      "W-311",
      "W-311",
      "W-311",
    ]);
    const alone = detectFurniture([
      page(0, [
        line("Journal Name, November 2013", 60, 580, { size: 8 }),
        line("15", 380, 580, { size: 8 }),
        ...body(0),
      ]),
    ]);
    const head = alone.pages[0]?.lines.find((l) => l.text.startsWith("Journal"));
    expect([head?.furniture, head?.furnitureRule]).toEqual(["running-head", "W-18"]);
  });

  it("tells a sentence from a label (W-05, WP-K2)", () => {
    expect(
      [
        "the gap has closed by only a few points.",
        "Women are under-represented in senior management across all sectors",
        "Share of Women in Senior Management",
        "Sources and notes",
        "per cent of firms",
      ].map(sentenceLike),
    ).toEqual([true, true, false, false, false]);
  });

  it("drops a margin column of rising line numbers, not a table's numbers (W-160, WP-K2)", () => {
    const text = Array.from({ length: 20 }, (_, k) => line(bodyText(0, k), 60, 80 + 14 * k));
    const numbers = Array.from({ length: 20 }, (_, k) =>
      line(String(101 + k), 30, 80 + 14 * k, { size: 8 }),
    );
    const p = page(0, [...text, ...numbers]);
    expect(marginLineNumbers(p, 10).map((l) => l.text)).toEqual(numbers.map((l) => l.text));
    const r = detectFurniture([p]);
    expect(
      r.pages[0]?.lines.filter((l) => l.furniture === "line-number").map((l) => l.text),
    ).toEqual(numbers.map((l) => l.text));
    // Numbers that do not rise one line at a time (a column of values), or that sit inside
    // the text block, are not line numbers.
    const values = Array.from({ length: 20 }, (_, k) =>
      line(String([12, 7, 30, 4, 18][k % 5]), 30, 80 + 14 * k, { size: 8 }),
    );
    expect(marginLineNumbers(page(0, [...text, ...values]), 10)).toEqual([]);
    const inside = Array.from({ length: 20 }, (_, k) =>
      line(String(101 + k), 200, 80 + 14 * k + 7, { size: 8 }),
    );
    expect(marginLineNumbers(page(0, [...text, ...inside]), 10)).toEqual([]);
    // A form's item numbers, printed again on the same row by the amount box.
    const boxes = Array.from({ length: 20 }, (_, k) =>
      line(String(101 + k), 380, 80 + 14 * k, { size: 8 }),
    );
    expect(marginLineNumbers(page(0, [...text, ...numbers, ...boxes]), 10)).toEqual([]);
    // A list's numbers hanging in the margin, one per item of three lines, count items.
    const items = Array.from({ length: 6 }, (_, k) =>
      line(String(k + 1), 30, 80 + 42 * k, { size: 8 }),
    );
    expect(marginLineNumbers(page(0, [...text, ...items]), 10)).toEqual([]);
    // Nor do the numbers of notes whose web address, one word, fills the line under each.
    const notes = Array.from({ length: 12 }, (_, k) =>
      line(k % 2 ? "https://example.org/a-long-page" : bodyText(1, k), 60, 80 + 14 * k),
    );
    const marks = Array.from({ length: 6 }, (_, k) =>
      line(String(k + 5), 30, 80 + 28 * k, { size: 6 }),
    );
    expect(marginLineNumbers(page(0, [...notes, ...marks]), 10)).toEqual([]);
    // Verse numbered at every fifth line has glosses of one word beside it, off its baselines.
    const verse = Array.from({ length: 30 }, (_, k) => line(bodyText(1, k), 60, 80 + 14 * k));
    const gloss = Array.from({ length: 12 }, (_, k) =>
      line("gloss", 600, 87 + 28 * k, { size: 7 }),
    );
    const fifths = Array.from({ length: 6 }, (_, k) =>
      line(String(5 * (k + 1)), 30, 80 + 14 * (5 * k + 4), { size: 7 }),
    );
    expect(marginLineNumbers(page(0, [...verse, ...gloss, ...fifths]), 10)).toHaveLength(6);
    // A contents page's page numbers, one per line but jumping pages, are no line count.
    const refs = Array.from({ length: 20 }, (_, k) =>
      line(String(3 + k + 2 * Math.floor(k / 2)), 700, 80 + 14 * k, { size: 8 }),
    );
    expect(marginLineNumbers(page(0, [...text, ...refs]), 10)).toEqual([]);
    // Numbers at the text's size are a list's or a form's, not a margin's.
    const big = Array.from({ length: 20 }, (_, k) => line(String(101 + k), 30, 80 + 14 * k));
    expect(marginLineNumbers(page(0, [...text, ...big]), 10)).toEqual([]);
    // The same jumping numbers in the left margin are still found when they rise by one only.
    expect(
      marginLineNumbers(
        page(0, [...text, ...refs.map((r, k) => ({ ...r, text: String(3 + k) }))]),
        10,
      ),
    ).toHaveLength(20);
  });

  describe("W-260 an older edition's page markers (WP-I)", () => {
    /** A body line with a small marker run drawn over its right end. */
    const marked = (text: string, marker: string, y: number) =>
      line(text, 48, y, {
        runs: [
          run(text, 48, y, { size: 12, width: 500 }),
          run(marker, 528, y, { size: 6.5, width: 10 }),
        ],
      });
    const book = (markers: string[]) =>
      markers.map((m, i) =>
        page(i, [
          ...Array.from({ length: 10 }, (_, k) =>
            line(bodyText(i, k), 48, 80 + 14 * k + (k >= 5 ? 14 : 0), { size: 12, width: 500 }),
          ),
          // In the middle of the page: a marked line at the foot reads as a folio (W-18).
          marked(`so that Edmund ${NAMES8[i]} only`, m, 150),
        ]),
      );

    it("cuts rising markers out of their lines, keeping the sentence, into the ledger", () => {
      const r = detectFurniture(book(["{ix}", "{x}", "{xi}", "{1}", "{2}", "{3}"]));
      const p0 = r.pages[0] as PageLines;
      const kept = p0.lines.find((l) => l.text.startsWith("so that"));
      expect(kept?.text).toBe("so that Edmund north only");
      expect(kept?.runs).toHaveLength(1);
      const cut = p0.lines.find((l) => l.text === "{ix}");
      expect(cut?.furniture).toBe("page-number");
      expect(cut?.furnitureRule).toBe("W-260");
      expect(r.rules["W-260"]).toBe(6);
    });

    it("leaves markers that do not rise through the book (labels, not pages)", () => {
      const r = detectFurniture(book(["[1]", "[2]", "[1]", "[2]", "[1]", "[2]"]));
      expect(r.rules["W-260"]).toBeUndefined();
    });

    it("leaves a call that follows its word, and a note label beside its note", () => {
      const pages = Array.from({ length: 6 }, (_, i) =>
        page(i, [
          ...Array.from({ length: 10 }, (_, k) =>
            line(bodyText(i, k), 48, 80 + 14 * k, { size: 12, width: 500 }),
          ),
          // A call after its word: it overlaps no run.
          line("as the author says", 48, 240, {
            runs: [
              run("as the author says", 48, 240, { size: 12, width: 110 }),
              run(`[${i + 1}]`, 158, 236, { size: 7, width: 8 }),
            ],
          }),
          // A note's label, a word space from its note.
          line(`[${i + 10}]`, 48, 260, { size: 10, width: 12 }),
          line("Some render it otherwise in the notes", 64, 260, { size: 10, width: 200 }),
        ]),
      );
      expect(oldPageMarkers(pages, 12)).toEqual([]);
    });

    it("leaves labels gathered on a few pages (a notes section)", () => {
      const pages = Array.from({ length: 6 }, (_, i) =>
        page(i, [
          ...(i === 5
            ? Array.from({ length: 6 }, (_, k) =>
                line(`[${k + 40}]`, 52, 60 + 80 * k, { size: 10.8, width: 14 }),
              )
            : []),
          ...Array.from({ length: 10 }, (_, k) =>
            line(bodyText(i, k), 52, 70 + 14 * k, { size: 12, width: 450 }),
          ),
        ]),
      );
      expect(oldPageMarkers(pages, 12)).toEqual([]);
    });

    it("takes a marker alone at the text's edge, clear of its row", () => {
      const pages = Array.from({ length: 6 }, (_, i) =>
        page(i, [
          line(`[${i + 40}]`, 52, 60, { size: 10.8, width: 14 }),
          ...Array.from({ length: 10 }, (_, k) =>
            line(bodyText(i, k), 52, 80 + 14 * k, { size: 12, width: 450 }),
          ),
        ]),
      );
      expect(oldPageMarkers(pages, 12).map((m) => m.value)).toEqual([40, 41, 42, 43, 44, 45]);
    });
  });
});

describe("W-823 text on a repeated band", () => {
  const band = (id: string, height: number) => ({
    id,
    box: { x: 0, y: 0, width: 420, height },
    pixelWidth: 1240,
    pixelHeight: 3 * height,
  });
  /** Six pages; a coloured band across the top of pages 1, 3 and 5 with a section's title. */
  function bandPages(titles: Record<number, string[]>, bandHeight = 80, size = 14): PageLines[] {
    return Array.from({ length: 6 }, (_, i) => {
      const title = titles[i] ?? [];
      const lines: Line[] = title.map((t, k) => line(t, 10, 40 + 17 * k, { size }));
      for (let k = 0; k < 20; k++) lines.push(line(bodyText(i, k), 60, 110 + 14 * k));
      return page(i, lines, { images: i % 2 === 0 ? [band(`b${i}`, bandHeight)] : [] });
    });
  }
  const heading = ["Building the homes the country needs so housing", "becomes more affordable"];

  it("drops a wrapped band title that repeats on another page as a running head", () => {
    const pages = bandPages({ 0: heading, 2: heading, 4: ["Another section on its own band"] });
    const out = detectFurniture(pages);
    const tagged = out.pages.flatMap((p) =>
      p.lines
        .filter((l) => l.furniture)
        .map((l) => [p.index, l.furniture, l.furnitureRule, l.text]),
    );
    expect(tagged).toEqual([
      [0, "running-head", "W-823", heading[0]],
      [0, "running-head", "W-823", heading[1]],
      [2, "running-head", "W-823", heading[0]],
      [2, "running-head", "W-823", heading[1]],
    ]);
  });

  it("keeps a paragraph repeated on a band as text, past a heading's length (W-900)", () => {
    const notice = [
      "This site stores small files on your device so that it can work and so",
      "that we can learn how readers use our pages; we also share what we learn",
      "with partners who help us measure and improve the service. Read the policy",
    ];
    const pages = bandPages({ 0: notice, 2: notice }, 80, 7);
    expect(detectFurniture(pages).pages.flatMap((p) => p.lines.filter((l) => l.furniture))).toEqual(
      [],
    );
  });

  it("keeps text repeated on a page-high background image", () => {
    const pages = bandPages({ 0: heading, 2: heading }, 595);
    expect(detectFurniture(pages).pages.flatMap((p) => p.lines.filter((l) => l.furniture))).toEqual(
      [],
    );
  });
});

describe("S5 a folio that sets the body's bottom edge (W-18, changed in WP-BM)", () => {
  const BOLD = { bold: true, italic: false, mono: false, smallCaps: false, math: false };
  /** `n` pages of body text at a 14 pt pitch, `rows(i)` of them, then `extra(i)`. */
  const book = (rows: (i: number) => number, extra: (i: number) => Line[], n = 12) =>
    Array.from({ length: n }, (_, i) =>
      page(i, [
        ...Array.from({ length: rows(i) }, (_, k) => line(bodyText(i, k), 60, 80 + 14 * k)),
        ...extra(i),
      ]),
    );
  const numbers = (pages: PageLines[]) =>
    detectFurniture(pages)
      .pages.flatMap((p) => p.lines)
      .filter((l) => /^\d+$/.test(l.text))
      .map((l) => l.furniture ?? "none");

  it("tags a centred number at the foot, counting with the pages, though it is the lowest line close under the text (should fire)", () => {
    // most pages run their text to 346 and the folio sits one pitch under it at 360, in the
    // body's size and style (its bold comes from the font only later): W-17 does not set it
    // apart, and it is the usual body bottom itself
    const pages = book(
      (i) => (i % 4 === 3 ? 14 : 20),
      (i) => [line(String(i + 1), 205, 360)],
    );
    expect(numbers(pages)).toEqual(Array(12).fill("page-number"));
  });

  it("keeps a numbered section's number on a line of its own mid-page, though it counts with the pages (should not fire)", () => {
    const pages = book(
      () => 20,
      (i) => [line(String(i + 1), 60, 227, { style: BOLD, size: 14 })],
    );
    expect(numbers(pages)).toEqual(Array(12).fill("none"));
  });

  it("keeps chapter numbers at the top of their pages (should not fire)", () => {
    // a chapter opens every 13 pages, its number alone over the text
    const pages = book(
      () => 20,
      (i) => (i % 13 === 0 ? [line(String(i / 13 + 1), 205, 50, { style: BOLD, size: 14 })] : []),
      39,
    );
    expect(numbers(pages)).toEqual(["none", "none", "none"]);
  });
});

describe("S5 a footnote at the page's foot (W-1360, new in WP-DK)", () => {
  /** A book page with no folio at its foot (or one tagged Artifact) whose last body line cites
   * note `n`, the note set at the foot: its number a tab before its text, in small type, citing
   * the same minutes as the other pages' notes. */
  const notePage = (i: number, n: number) => {
    const lines: Line[] = [line("A Book Title", 60, 40, { size: 9 })];
    for (let k = 0; k < 19; k++) lines.push(line(bodyText(i, k), 60, 80 + 14 * k));
    const y = 80 + 14 * 19;
    lines.push(
      line("", 60, y, {
        runs: [
          run(bodyText(i, 19, 40), 60, y),
          run(String(n), 260, y - 4, { size: 6, script: "sup" }),
        ],
      }),
    );
    lines.push(line(String(n), 60, 380, { size: 8, row: 380 }));
    lines.push({
      ...line(`Council minutes, ${10 + i} May 2008.`, 80, 380, { size: 8, row: 380 }),
      tabBefore: true,
    });
    return page(i, lines);
  };

  it("keeps the note's number and text, which repeat from page to page", () => {
    const r = detectFurniture(Array.from({ length: 8 }, (_, i) => notePage(i, 20 + 3 * i)));
    for (const p of r.pages) {
      const note = p.lines.filter((l) => l.baseline === 380);
      expect(note.map((l) => l.furniture)).toEqual([undefined, undefined]);
      expect(p.lines.find((l) => l.baseline === 40)?.furniture).toBe("running-head");
    }
  });

  it("leaves a folio a tab before the authors at the top a running head, whatever the page cites", () => {
    /** A paper's page: folio, tab, authors at the top; an exponent equal to the folio below. */
    const paperPage = (i: number) => {
      const y = 80;
      const lines: Line[] = [
        line(String(i + 1), 60, 40, { size: 8, row: 40 }),
        { ...line("A. AUTHOR AND B. AUTHOR", 200, 40, { size: 8, row: 40 }), tabBefore: true },
        line("", 60, y, {
          runs: [
            run(bodyText(i, 0, 40), 60, y),
            run(String(i + 1), 260, y - 4, { size: 6, script: "sup" }),
          ],
        }),
      ];
      for (let k = 1; k < 20; k++) lines.push(line(bodyText(i, k), 60, 80 + 14 * k));
      return page(i, lines);
    };
    const r = detectFurniture(Array.from({ length: 8 }, (_, i) => paperPage(i)));
    for (const p of r.pages) {
      const head = p.lines.filter((l) => l.baseline === 40);
      expect(head.every((l) => l.furniture !== undefined)).toBe(true);
    }
  });
});

describe("S5 the last notes of a page (W-1840)", () => {
  /** A book page, its folio at the head, whose foot holds the given rows in small type. */
  const footPage = (i: number, rows: Line[]) =>
    page(i, [...bookPage(i, String(i + 1), undefined).lines, ...rows]);
  const small = (text: string, y: number) => line(text, 60, y, { size: 8 });
  const raised = (mark: string, text: string, y: number) => ({
    ...line("", 60, y, {
      runs: [run(mark, 60, y - 3, { size: 5, script: "sup" }), run(text, 70, y, { size: 8 })],
    }),
    size: 8,
  });
  const left = (pages: PageLines[], y: number) =>
    detectFurniture(pages).pages.map((p) => p.lines.find((l) => l.baseline === y)?.furniture);

  it("puts a kept note's number, set apart, on the note's own line", () => {
    const apart = (i: number, x: number, shift: number, size: number) =>
      footPage(i, [
        ...[3 * i + 1, 3 * i + 2, 3 * i + 3].flatMap((n, k) => {
          const y = 372 + 12 * k;
          const number = { ...line(String(n), x, y - shift, { size, row: 900 + k }) };
          const text = `www.example.org/act/${i}/${n}`;
          return [number, { ...line(text, 80, y, { size: 8, row: 900 + k }), tabBefore: true }];
        }),
      ]);
    for (const [shift, size] of [
      [0, 8],
      [4, 5],
    ] as const) {
      const r = detectFurniture(Array.from({ length: 8 }, (_, i) => apart(i, 60, shift, size)));
      r.pages.forEach((p, i) => {
        const last = p.lines.find((l) => l.baseline === 396);
        expect(last?.text).toBe(`${3 * i + 3} www.example.org/act/${i}/${3 * i + 3}`);
        expect(last?.box.x).toBe(60);
        expect(last?.runs[0]?.script).toBe(shift ? "sup" : undefined);
        expect(p.lines.filter((l) => l.furniture === undefined && /^\d+$/.test(l.text))).toEqual(
          [],
        );
      });
      // Two numbers make no column: they stay where they are.
      const two = Array.from({ length: 8 }, (_, i) => {
        const p = apart(i, 60, shift, size);
        return { ...p, lines: p.lines.filter((l) => l.row !== 900) };
      });
      detectFurniture(two).pages.forEach((p, i) => {
        const text = p.lines.find((l) => l.baseline === 396 && l.box.x === 80)?.text;
        expect(text).toBe(`www.example.org/act/${i}/${3 * i + 3}`);
      });
    }
  });

  it("drops a folio that counts the pages where the page cites its number", () => {
    const pages = Array.from({ length: 9 }, (_, i) => {
      const p = footPage(i, [small(`${i + 1} of 9`, 400), small("Tenth Meeting on Scales", 420)]);
      const body = p.lines[0] as Line;
      body.runs.push(run(String(i + 1), 330, body.baseline - 4, { size: 5, script: "sup" }));
      return p;
    });
    expect(left(pages, 400)).toEqual(Array(9).fill("page-number"));
  });

  it("leaves the numbers of notes set across two columns of text where they are", () => {
    const foot = (i: number, columns: boolean) => {
      const notes = [1, 2, 3].flatMap((k) => {
        const y = 360 + 12 * k;
        const text = `www.example.org/act/${i}/${3 * i + k}`;
        return [
          line(String(3 * i + k), 60, y, { size: 8, row: 900 + k, width: 8 }),
          { ...line(text, 80, y, { size: 8, row: 900 + k, width: 280 }), tabBefore: true },
        ];
      });
      const body = Array.from({ length: 6 }, (_, k) =>
        (columns ? [60, 220] : [60]).map((x) =>
          line(`${String.fromCodePoint(97 + i, 97 + k, 110)} runs on here`, x, 100 + 14 * k, {
            row: k,
            width: 140,
          }),
        ),
      ).flat();
      return page(i, [...body, ...notes]);
    };
    const alone = (columns: boolean) =>
      detectFurniture(Array.from({ length: 8 }, (_, i) => foot(i, columns))).pages.map(
        (p) => p.lines.filter((l) => l.size === 8 && /^\d+$/.test(l.text)).length,
      );
    expect(alone(true)).toEqual(Array(8).fill(3));
    expect(alone(false)).toEqual(Array(8).fill(0));
  });

  it("does not take a fraction's raised numerator for a note's mark", () => {
    const pages = Array.from({ length: 8 }, (_, i) =>
      footPage(i, [raised("7", "\u2044 8 ounce target load", 400)]),
    );
    expect(left(pages, 400)).toEqual(Array(8).fill("running-head"));
  });

  it("keeps a short last note after a raised mark, of any script", () => {
    for (const digits of [
      (n: number) => String(n),
      (n: number) => String.fromCodePoint(0x966 + (n % 10)),
    ]) {
      const pages = Array.from({ length: 8 }, (_, i) =>
        footPage(i, [raised(digits(1200 + i), "Ibid.", 400)]),
      );
      expect(left(pages, 400)).toEqual(Array(8).fill(undefined));
    }
  });

  it("keeps a last note that carries on the number above", () => {
    const pages = Array.from({ length: 8 }, (_, i) =>
      footPage(i, [
        small(`${11 + 2 * i}. The minutes of ${NAMES8[i]} say so in full.`, 389),
        small(`${12 + 2 * i}. Ibid.`, 400),
      ]),
    );
    expect(left(pages, 400)).toEqual(Array(8).fill(undefined));
  });

  it("keeps a last note's wrapped line", () => {
    const pages = Array.from({ length: 8 }, (_, i) =>
      footPage(i, [
        raised(String(5 + 3 * i), `${NAMES8[i]} and the council it reports to, published in`, 389),
        small(`York, 20${10 + i}, p. ${40 + i}.`, 400),
      ]),
    );
    expect(left(pages, 400)).toEqual(Array(8).fill(undefined));
  });

  it("still removes a folio and a name on one line, though the page cites its number", () => {
    const pages = Array.from({ length: 8 }, (_, i) =>
      footPage(i, [
        raised(String(i + 11), "The minutes say so.", 389),
        small(`${i + 11} ${NAMES8[i >> 2]} Author`, 430),
      ]),
    );
    expect(left(pages, 430)).not.toContain(undefined);
    expect(left(pages, 389)).toEqual(Array(8).fill(undefined));
  });

  it("still removes a running foot and folio under the notes", () => {
    // A row's distance below the notes, and right under them with its number set apart. Each
    // foot runs over too few pages to be a watermark.
    for (const y of [420, 398]) {
      const pages = Array.from({ length: 12 }, (_, i) =>
        footPage(i, [
          raised(String(5 + 3 * i), `${NAMES8[i % 8]} and the council it reports to.`, 389),
          line(`The ${NAMES8[Math.floor(i / 3)]} years`, 60, y, { size: 8, row: y }),
          { ...line(String(i + 1), 340, y, { size: 8, row: y }), tabBefore: true },
        ]),
      );
      for (const p of detectFurniture(pages).pages) {
        const foot = p.lines.filter((l) => l.baseline === y);
        expect(foot.every((l) => l.furniture !== undefined)).toBe(true);
        expect(p.lines.find((l) => l.baseline === 389)?.furniture).toBeUndefined();
      }
    }
  });
});

it("keeps repeated endings under numbered footnote leads at the foot of the page", () => {
  const pages = Array.from({ length: 6 }, (_, i) => {
    const p = bookPage(i, undefined, undefined);
    const y = 480 + 12 * i;
    p.lines.push(
      {
        ...line("", 60, y, {
          runs: [
            run(String(i + 1), 60, y, { size: 6, script: "sup" }),
            run(bodyText(i, 24), 66, y, { size: 9 }),
          ],
        }),
        size: 9,
      },
      line("must apply:", 60, y + 11, { size: 9 }),
      line(`- ${bodyText(i, 27)}`, 78, y + 22, { size: 9 }),
    );
    return p;
  });
  expect(detectFurniture(pages).pages.every((p) => !p.lines.at(-2)?.furniture)).toBe(true);
});

it("leaves kept notes out of the statistics only where they alone set the text's left edge (W-1840)", () => {
  const boxed = [1, 2, 3].map((k) => line(bodyText(k, 40), 86, 100 + 15 * k));
  const notes = [1, 2, 3, 4].map((k) => line(`${k} A source.`, 72, 300 + 12 * k, { size: 9 }));
  const layout = (lines: Line[]): PageLayout => ({
    pageIndex: 0,
    regions: [
      {
        pageIndex: 0,
        kind: "column",
        band: 0,
        column: 0,
        box: { x: 72, y: 100, width: 460, height: 300 },
        lines,
      },
    ],
    columns: 1,
    gutters: [],
  });
  const seen = (lines: Line[]) => textEdges([layout(lines)], new Set(notes))[0]?.regions[0]?.lines;
  expect(seen([...boxed, ...notes])).toEqual(boxed);
  // Text at the notes' own margin, more of it than of them, or notes alone.
  const plain = boxed.map((l) => ({ ...l, box: { ...l.box, x: 72 } }));
  expect(seen([...plain, ...notes])).toHaveLength(7);
  expect(seen([...boxed, ...notes.slice(0, 2)])).toHaveLength(5);
  expect(seen(notes)).toHaveLength(4);
  // Notes set further right than the text.
  const outside = boxed.map((l) => ({ ...l, box: { ...l.box, x: 60 } }));
  expect(seen([...outside, ...notes])).toHaveLength(7);
  // Two notes at the margin of a page whose text stands there too, beside as much set-in text.
  const both = [...plain, ...boxed, line(bodyText(9, 40), 86, 160)];
  expect(seen([...both, ...notes.slice(0, 2)])).toHaveLength(9);
});

describe("S5 a running foot that reads as a note (W-2267, new in WP-HR)", () => {
  /** Ten pages of text, each citing source 6, with a foot of its own. */
  const book = (foot: (i: number) => Line[]) =>
    detectFurniture(
      Array.from({ length: 10 }, (_, i) => {
        const p = bookPage(i, undefined, undefined);
        const runs = [
          run("the words of a source", 60, 122),
          run("6", 260, 118, { size: 6, script: "sup" }),
        ];
        return page(i, [...p.lines, line("", 60, 374, { runs }), ...foot(i)]);
      }),
    ).pages;
  const small = { size: 7, row: 400 };
  const left = (foot: (i: number) => Line[]) =>
    book(foot).map((p) => p.lines.filter((l) => l.row === 400 && !l.furniture).length);

  it("drops the foot of the page whose number the text cites (should fire)", () => {
    const got = left((i) => [
      line(String(i + 1), 60, 400, small),
      line("Journal of Things. 2020;14(6):e23", 100, 400, small),
    ]);
    expect(got).toEqual(Array(10).fill(0));
  });
  it("keeps a page's only note over its foot, one note a page (should not fire)", () => {
    const pages = detectFurniture(
      Array.from({ length: 10 }, (_, i) => {
        const p = bookPage(i, undefined, undefined);
        const runs = [
          run("the words of a source", 60, 122),
          run(String(i + 3), 260, 118, { size: 6, script: "sup" }),
        ];
        return page(i, [
          ...p.lines,
          line("", 60, 374, { runs }),
          line(`${i + 3} Ibid., p. ${320 - ((7 * i) % 5)}.`, 60, 392, { size: 8, row: 392 }),
          line(`${i + 1} Anna Author`, 60, 412, { size: 8, row: 412 }),
        ]);
      }),
    ).pages;
    const kept = (row: number) =>
      pages.filter((p) => p.lines.some((l) => l.row === row && !l.furniture)).length;
    expect([kept(392), kept(412)]).toEqual([10, 0]);
  });
  describe("notes with the same text on pages in a row", () => {
    /** Ten pages; each of the middle four has one note, 13 to 16, that says the same. */
    const notes = (o: { raised?: boolean; folio?: boolean; cited?: boolean }) =>
      detectFurniture(
        Array.from({ length: 10 }, (_, i) => {
          const p = bookPage(i, undefined, undefined);
          const lines = [...p.lines];
          if (i >= 3 && i < 7) {
            const n = String(i + 10);
            const runs = [
              run("an estimate of costs", 60, 122),
              run(o.cited || i === 3 ? n : "x", 260, 118, { size: 6, script: "sup" }),
            ];
            const words = "See Table Two";
            lines.push(line("", 60, 374, { runs }));
            if (o.raised) {
              const own = [
                run(`${n} `, 60, 9, { size: 4, script: "sup" }),
                run(words, 70, 150, small),
              ];
              lines.push(line("", 60, 400, { runs: own, row: 400 }));
            } else lines.push(line(n, 60, 400, small), line(words, 90, 400, small));
          }
          if (o.folio) lines.push(line(String(i + 1), 200, 30, { size: 9 }));
          return page(i, lines);
        }),
      ).pages.filter((p) => p.lines.some((l) => l.row === 400 && !l.furniture)).length;
    it("keeps them when their numbers are raised (should not fire)", () => {
      expect(notes({ raised: true })).toBe(4);
    });
    it("keeps them when the pages have numbers of their own (should not fire)", () => {
      expect(notes({ folio: true, cited: true })).toBe(4);
    });
    it("keeps them when each page cites its own (should not fire)", () => {
      expect(notes({ cited: true })).toBe(4);
    });
  });
  it("keeps a note that repeats under other numbers (should not fire)", () => {
    const got = left((i) => [
      line(String(3 * i + 6), 60, 400, small),
      line("Smith and Jones, The Things", 70, 400, small),
    ]);
    expect(got[0]).toBe(2);
  });

  const artifact = (text: string, y = 580) => line(text, 60, y, { size: 7, artifact: true });
  const titles = [
    "Air we breathe",
    "Water we drink",
    "Soil we till",
    "Food we eat",
    "Waste we make",
  ];
  const held = (foot: (i: number) => Line[]) =>
    book(foot).map((p) => p.lines.filter((l) => l.artifactSentence).length);

  it("does not hold a foot whose title changes with each section (should fire)", () => {
    const title = (i: number) => titles[Math.floor(i / 2)] as string;
    const got = held((i) =>
      i % 2
        ? [artifact(`${i + 1} | ${title(i)}`)]
        : [artifact(`${title(i)} and`, 576), artifact(`all of us | ${i + 1}`, 584)],
    );
    expect(got).toEqual(Array(10).fill(0));
  });
  it("still holds a line whose number does not count with the pages (should not fire)", () => {
    const got = held((i) => [artifact(`${titles[i % 5]} and ${NAMES8[i % 8]}, ${7 * i + 3}`)]);
    expect(got).toEqual(Array(10).fill(1));
  });
});
