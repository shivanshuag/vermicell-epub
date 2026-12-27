// Text that repeats from page to page and is no running head, foot or watermark.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines } from "../types.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { orderPage } from "./s6-reading-order.ts";

const BOLD = { bold: true, italic: false, mono: false, smallCaps: false, math: false };

/** Pages of body text round the lines that `extra` gives for each page. */
const pagesOf = (extra: (i: number) => Line[], count = 8): PageLines[] =>
  Array.from({ length: count }, (_, i) => {
    const own = extra(i);
    const taken = own.map((l) => l.baseline);
    const body = Array.from({ length: 24 }, (_, k) => 110 + 14 * k)
      .filter((y) => taken.every((t) => Math.abs(t - y) > 10))
      .map((y, k) => line(bodyText(i, k), 60, y));
    return page(i, [...own, ...body]);
  });
const rulesOf = (pages: PageLines[], text: string) =>
  detectFurniture(pages)
    .pages.flatMap((p) => p.lines)
    .filter((l) => l.text === text)
    .map((l) => l.furnitureRule);
const eight = (rule?: string) => Array(8).fill(rule);
const TOWNS = ["Ashby", "Brill", "Corve", "Dunton", "Elstow", "Frome", "Garth", "Hythe"];

describe("W-2362 the labels of a form at the top of a page", () => {
  const form = (value: (i: number) => string) =>
    pagesOf((i) => [line("Site:", 60, 40), line(value(i), 110, 40)]);
  it("stay where their values differ (should fire)", () => {
    expect(
      rulesOf(
        form((i) => TOWNS[i] as string),
        "Site:",
      ),
    ).toEqual(eight());
  });
  it("go with one value on every page (should not fire)", () => {
    expect(
      rulesOf(
        form(() => "Ashby"),
        "Site:",
      ),
    ).not.toContain(undefined);
  });
});

describe("W-2363 the last lines of a paragraph at the foot of a page", () => {
  const rest = "shown at constant prices and adjusted for the season";
  const foot = (first: (i: number) => string, count: number) =>
    pagesOf(
      (i) =>
        i < 4 ? [line(first(i), 60, 540), line(rest, 60, 552), line(`${i + 1}`, 200, 575)] : [],
      count,
    );
  it("stay with a first line that is text (should fire)", () => {
    const own = (i: number) => `Note: the ${bodyText(i, 3, 30)} of ${TOWNS[i]} are`;
    expect(rulesOf(foot(own, 16), rest)).toEqual(Array(4).fill(undefined));
  });
  it("go with a notice that is on most pages (should not fire)", () => {
    const got = rulesOf(
      foot(() => "Note: the prices of the whole country are", 6),
      rest,
    );
    expect(got).not.toContain(undefined);
  });
});

describe("W-2364 a small heading that comes on most pages", () => {
  const under = (i: number) => 200 + 28 * (i % 7);
  const heads = (y: (i: number) => number, x: number) =>
    pagesOf((i) => [line("Example", x, y(i) - 4, { style: BOLD })]);
  it("stays over the text it heads (should fire)", () => {
    expect(rulesOf(heads(under, 60), "Example")).toEqual(eight());
  });
  it("goes where it stands at one height (should not fire)", () => {
    expect(
      rulesOf(
        heads(() => 270, 60),
        "Example",
      ),
    ).toEqual(eight("W-22"));
  });
  it("goes as the first line of a label that repeats whole (should not fire)", () => {
    const label = pagesOf((i) => [
      line("May have an attic", 60, under(i) - 4),
      line("or a cellar", 60, under(i) + 7),
    ]);
    expect(rulesOf(label, "May have an attic")).toEqual(eight("W-22"));
  });
});

describe("W-2364 the page's layout with a heading that stays", () => {
  const order = (lines: Line[]) =>
    orderPage(page(0, lines))
      .regions.flatMap((r) => r.lines)
      .map((l) => l.text);
  /** Lines beside each other, three of them parted by lines that run across. */
  const tipping = Array.from({ length: 13 }, (_, k) => {
    const y = 100 + 14 * (k + Math.min(3, Math.ceil((k - 2) / 4)));
    const row = [line(bodyText(0, k, 22), 60, y), line(bodyText(1, k, 30), 230, y)];
    return k % 4 === 2 && k < 12 ? [...row, line(bodyText(2, k), 60, y + 14)] : row;
  }).flat();
  /** Two columns, a blank, and two columns parted at another place. */
  const pair = (from: number, x: number) =>
    Array.from({ length: 4 }, (_, k) => {
      const y = 100 + 82 * from + 14 * k;
      const chars = (width: number) => Math.floor((width - 14) / 5);
      const right = line(bodyText(from + 3, k, chars(430 - x)), x, y);
      return [line(bodyText(from, k, chars(x - 60)), 60, y), right];
    }).flat();
  const parted = [...pair(0, 200), ...pair(1, 310)];
  for (const [name, lines, y] of [
    ["rows that nearly read as columns", tipping, 82],
    ["a blank between two blocks", parted, 168],
  ] as const) {
    const heading = line("Example", 60, y);
    const others = (with_: Line) => order([...lines, with_]).filter((t) => t !== "Example");
    it(`is the one it has without it: ${name} (should fire)`, () => {
      expect(others({ ...heading, returned: true })).toEqual(order(lines));
    });
    it(`counts any other line: ${name} (should not fire)`, () => {
      expect(others(heading)).not.toEqual(order(lines));
    });
  }
  it("reads the heading over the line below it (should fire)", () => {
    const got = order([...parted, { ...line("Example", 60, 168), returned: true }]);
    expect(got[got.indexOf("Example") + 1]).toBe(pair(1, 310)[0]?.text);
  });
  it("sets one wider than its column apart, so the column keeps its measure (should fire)", () => {
    const wide = line("Take a few more measures at home", 60, 168);
    const apart: Line = { ...wide, box: { ...wide.box, width: 300 }, returned: true };
    const { regions } = orderPage(page(0, [...parted, apart]));
    expect(regions.find((r) => r.lines.some((l) => l.text === wide.text))?.lines).toHaveLength(1);
  });
});

describe("W-2365 a line under the title in a page's band", () => {
  const band = (i: number) => ({
    id: `b${i}`,
    box: { x: 0, y: 0, width: 420, height: 80 },
    pixelWidth: 1240,
    pixelHeight: 240,
  });
  const plans = (title: (i: number) => string) =>
    pagesOf((i) => [
      line(title(i), 10, 40, { size: 14 }),
      line("1. Aims", 10, 60, { size: 12 }),
    ]).map((p, i) => ({ ...p, images: i % 2 === 0 ? [band(i)] : [] }) as PageLines);
  const inBands = (pages: PageLines[]) =>
    detectFurniture(pages)
      .pages.filter((p) => p.images.length)
      .flatMap((p) => p.lines.filter((l) => l.text === "1. Aims").map((l) => l.furnitureRule));
  it("is text where the title is the page's own (should fire)", () => {
    expect(inBands(plans((i) => `A plan for ${TOWNS[i]}`))).not.toContain("W-823");
  });
  it("goes where the box is laid over the text (should not fire)", () => {
    const over = pagesOf(
      (i) =>
        i < 8
          ? [
              line(`A plan for ${TOWNS[i]}`, 10, 230, { size: 14 }),
              line("1. Aims", 10, 250, { size: 12 }),
            ]
          : [],
      20,
    ).map((p, i) => ({
      ...p,
      images: i < 8 ? [{ ...band(i), box: { x: 0, y: 200, width: 150, height: 80 } }] : [],
    })) as PageLines[];
    expect(new Set(inBands(over))).toEqual(new Set(["W-823"]));
  });
  it("goes with a title that repeats too (should not fire)", () => {
    expect(inBands(plans(() => "A plan for the country"))).not.toContain(undefined);
  });
});

describe("W-2373 the foot of a document bound into the book", () => {
  const RIGHTS = "No part of this standard may be printed again without leave.";
  /** Two documents of five pages with feet of their own, over the feet of a long book. */
  const lines = (text: (i: number) => string) =>
    detectFurniture(
      pagesOf((i) => {
        const at = [4, 20].find((from) => i >= from && i < from + 5);
        const foot = at === undefined ? undefined : text(i - at);
        const own = [540, 552, 564].map((v) => line(`Handbook row ${v}`, 60, v, { size: 8 }));
        if (!foot) return own;
        const y = 500 + 3 * (i % 3);
        return [...own, line(foot, 200, y, { size: 8 }), line(RIGHTS, 60, y + 14, { size: 8 })];
      }, 120),
    )
      .pages.flatMap((p) => p.lines)
      .filter((l) => l.box.y > 480 && l.furnitureRule === "W-2373");
  const feet = (text: (i: number) => string) => lines(text).filter((l) => l.text !== RIGHTS).length;
  it("goes where it counts the document's pages (should fire)", () => {
    expect(feet((i) => `Page ${i + 1} of 5`)).toBe(10);
  });
  it("goes with the same words before it on each page (should fire)", () => {
    const foot = (i: number) => `Standard 135, Revision 1.4, Page ${i + 1} of 5`;
    expect(feet(foot)).toBe(10);
  });
  it("takes the notice under it, but for the first in each document (should fire)", () => {
    const foot = (i: number) => `Page ${i + 1} of 5`;
    expect(lines(foot).filter((l) => l.text === RIGHTS).length).toBe(8);
  });
  it("stays where the number does not count with the pages (should not fire)", () => {
    const told = [2, 4, 5, 3, 1];
    expect(feet((i) => `Page ${told[i]} of 5`)).toBe(0);
  });
  it("stays where each page has words of its own before it (should not fire)", () => {
    const foot = (i: number) => `The road by ${TOWNS[i]}, sheet ${i + 1} of 5`;
    expect(feet(foot)).toBe(0);
  });
  it("stays when it is a figure's caption (should not fire)", () => {
    const foot = (i: number) => `Figure 3. The plan, sheet ${i + 1} of 5`;
    expect(feet(foot)).toBe(0);
  });
});
