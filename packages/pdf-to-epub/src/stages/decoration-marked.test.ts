// Text a PDF marks as decoration though it is the page's content (W-2340).
import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { detectFurniture } from "./s5-furniture.ts";

const PROSE = "and the words of this line run on across the whole of its column";
const path = (x: number, y: number, width: number, height: number, fill = true): PathBox => ({
  box: { x, y, width, height },
  fill,
  stroke: !fill,
});
const prose = (y: number, n: number): Line[] =>
  Array.from({ length: n }, (_, k) => line(`${k} ${PROSE}`, 50, y + 12 * k, { width: 300 }));
const art = (text: string, x: number, y: number, size = 8): Line =>
  line(text, x, y, { size, artifact: true });
/** The book's pages after S5: the given one, and others of prose with a marked folio. */
const furnish = (lines: Line[], extra: Partial<PageLines> = {}, others = 8) => {
  const pages = Array.from({ length: others + 1 }, (_, i) =>
    page(i, i ? [...prose(80, 36), art(String(i + 1), 200, 580)] : lines, i ? {} : extra),
  );
  return detectFurniture(pages).pages[0] as PageLines;
};
const kept = (p: PageLines) =>
  p.lines.filter((l) => l.runs.some((r) => r.artifact) && !l.furniture).map((l) => l.text);
const held = (p: PageLines) => p.lines.filter((l) => l.artifactSentence).map((l) => l.text);

describe("W-2340 content marked as decoration", () => {
  const rows = [0, 1, 2, 3, 4, 5];
  const cells = rows.flatMap((k) => [
    art(`0.${k}12`, 60, 304 + 14 * k),
    art(`(0.${k}4)`, 160, 304 + 14 * k),
  ]);
  const ruled = [0, 1, 2, 3, 4, 5, 6].map((k) => path(50, 301 + 14 * k, 300, 0.5));

  it("keeps the cells of a ruled table", () => {
    const p = furnish([...prose(80, 15), ...cells, ...prose(420, 8)], { paths: ruled });
    expect(kept(p)).toEqual(cells.map((l) => l.text));
  });
  it("keeps the last rows of a ruled table that reaches the foot of the page", () => {
    const low = Array.from({ length: 18 }, (_, k) => art(`1.${k + 10}`, 60, 304 + 14 * k));
    const paths = Array.from({ length: 19 }, (_, k) => path(50, 301 + 14 * k, 300, 0.5));
    const p = furnish([...prose(80, 15), ...low], { paths });
    expect(kept(p)).toEqual(low.map((l) => l.text));
  });
  it("keeps the columns' headings a table prints again on each page, not a line under it", () => {
    const sheet = (i: number) => {
      const values = rows.map((k) => art(`${i}.${k}12`, 60, 304 + 14 * k));
      const lines = [art("Stage 3", 60, 290), ...values, art("Copy for reading", 60, 420)];
      return page(i, [...prose(80, 10), ...lines], { paths: [path(50, 287, 300, 0.5), ...ruled] });
    };
    const pages = Array.from({ length: 12 }, (_, i) =>
      i === 4 || i === 6 ? sheet(i) : page(i, prose(80, 36)),
    );
    const p = detectFurniture(pages).pages[4] as PageLines;
    expect(kept(p)).toEqual(["Stage 3", ...rows.map((k) => `4.${k}12`)]);
  });
  it("keeps words on a page that is marked as a whole", () => {
    const names = rows.map((k) => art(`Rate ${k}`, 60, 304 + 14 * k));
    const said = art("a sentence of the page that runs on over many words and ends here.", 50, 200);
    expect(kept(furnish([said, ...names], { paths: ruled }))).toEqual(
      expect.arrayContaining(names.map((l) => l.text)),
    );
  });
  it("keeps the page numbers of a list, each on its entry's row", () => {
    const nums = ["2", "3", "5", "7", "8"].map((t, k) => art(t, 400, 80 + 12 * k, 9));
    const p = furnish([...prose(80, 20), ...nums]);
    expect(kept(p)).toEqual(["2", "3", "5", "7", "8"]);
  });
  it("holds the values beside a drawing for the figure", () => {
    const p = furnish([...prose(80, 15), art("14%", 200, 320), art("9%", 200, 350)], {
      paths: [path(100, 316, 95, 14), path(100, 346, 60, 14)],
    });
    expect(kept(p)).toEqual([]);
    expect(held(p)).toEqual(["14%", "9%"]);
  });
  it("holds a bar chart's values, whose grid lines are no table's rules", () => {
    const bars = [100, 160, 220].map((x, k) => path(x, 310 + 6 * k, 40, 75 - 6 * k));
    const values = [100, 160, 220].map((x, k) => art(`${90 - k}%`, x + 10, 322 + 6 * k));
    const p = furnish([...prose(80, 15), ...values], { paths: [...ruled, ...bars] });
    expect(kept(p)).toEqual([]);
    expect(held(p)).toEqual(["90%", "89%", "88%"]);
  });
  it("leaves out what repeats: a mark on every page, a number that counts the pages", () => {
    const pages = Array.from({ length: 8 }, (_, i) =>
      page(i, [
        ...prose(80, 30),
        art("Draft copy", 400, 300),
        art(String(i + 4), 400, 330),
        art("a11111", 400, 360),
      ]),
    );
    const lines = detectFurniture(pages).pages.flatMap((p) => p.lines);
    const back = lines.filter(
      (l) => l.runs.some((r) => r.artifact) && (!l.furniture || l.artifactSentence),
    );
    expect(back).toEqual([]);
  });
  it("leaves out a letterhead that reaches the edge, and letters of a broken table", () => {
    const p = furnish([
      ...prose(80, 30),
      ...["The Ministry", "4 Long Street", "020 555 010"].map((t, k) =>
        art(t, 400, 526 + 10 * k, 7),
      ),
      art("ܸ஼ܯ ൌ ஼ߩ", 400, 300),
    ]);
    expect(kept(p)).toEqual([]);
    expect(p.lines.filter((l) => l.artifactSentence && l.box.y < 500)).toEqual([]);
  });
});

describe("W-2353 the last words of a marked paragraph", () => {
  const paragraph = (last: string) => [
    line(PROSE, 50, 304, { width: 300, artifact: true }),
    line("and the terms used here are unlikely and very", 50, 316, { width: 280, artifact: true }),
    line(last, 50, 328, { width: 30, artifact: true }),
  ];
  // The same word is a label on other pages.
  const read = (last: string) => {
    const pages = Array.from({ length: 9 }, (_, i) =>
      page(
        i,
        i
          ? [...prose(80, 36), art("likely", 200, 540)]
          : [...prose(80, 15), ...paragraph(last), ...prose(420, 8)],
      ),
    );
    const p = detectFurniture(pages).pages[0] as PageLines;
    return [...kept(p), ...held(p)].includes(last);
  };
  it("stay with it", () => {
    expect(read("likely.")).toBe(true);
  });
  it("a label under a line of text is no such words", () => {
    expect(read("likely")).toBe(false);
  });
});
