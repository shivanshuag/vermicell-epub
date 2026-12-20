// WP-V: pages kept as pictures of the page (W-450) instead of giving the whole book up.
import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { FloatRegion, PageKind, PageTriage } from "../types.ts";
import { pageTextBroken, textLayerGiveUp, triageBook } from "./s4-book-triage.ts";
import {
  onlyPlotMarkers,
  pagePictureAlt,
  picturePage,
  placePagePictures,
} from "./s16-page-pictures.ts";
import { scrambledPages } from "./s17-quality.ts";

function triage(
  index: number,
  extra: Partial<PageTriage> = {},
  kind: PageKind = "text",
): PageTriage {
  return {
    index,
    kind,
    chars: 1000,
    letters: 800,
    garble: { replacement: 0, privateUse: 0, control: 0, unmapped: 0 },
    mathChars: 0,
    verticalRuns: 0,
    verticalChars: 0,
    largestImageArea: 0,
    imageArea: 0,
    ...extra,
  };
}
const book = (n: number, broken: (i: number) => boolean, extra: Partial<PageTriage>) =>
  Array.from({ length: n }, (_, i) => triage(i, broken(i) ? extra : {}));

describe("W-450 broken text pages kept as pictures (S4)", () => {
  const zeroWidth = { zeroWidthLetters: 400 };
  const garbled = { garble: { replacement: 0, privateUse: 300, control: 0, unmapped: 0 } };

  it("pictures a minority of pages whose letters have no width (should fire)", () => {
    const t = triageBook({ pages: book(20, (i) => i >= 15, zeroWidth), outline: [] });
    expect(t.giveUp).toBe(undefined);
    expect(t.pictured?.pages).toEqual([15, 16, 17, 18, 19]);
    expect(t.pictured?.rule).toBe("W-121");
    expect(t.pictured?.giveUp.rule).toBe("W-121");
  });

  it("pictures a minority of garbled pages (W-92, should fire)", () => {
    const t = triageBook({ pages: book(20, (i) => i < 3, garbled), outline: [] });
    expect(t.giveUp).toBe(undefined);
    expect(t.pictured?.pages).toEqual([0, 1, 2]);
    expect(t.pictured?.rule).toBe("W-92");
  });

  it("still gives the book up when half its pages or more are broken (should not fire)", () => {
    const t = triageBook({ pages: book(10, (i) => i < 5, zeroWidth), outline: [] });
    expect(t.giveUp?.rule).toBe("W-121");
    expect(t.pictured).toBe(undefined);
  });

  it("gives up when the rest is still broken, spread thin over every page (should not fire)", () => {
    const t = triageBook({ pages: book(10, () => true, { zeroWidthLetters: 15 }), outline: [] });
    // At 15 per 1,000 no page fails alone, and neither does the book.
    expect(t.pictured).toBe(undefined);
    const t2 = triageBook({ pages: book(10, () => true, { zeroWidthLetters: 30 }), outline: [] });
    expect(t2.giveUp?.rule).toBe("W-121");
    expect(t2.pictured).toBe(undefined);
  });

  it("leaves a book whose text is right alone", () => {
    const t = triageBook({ pages: book(10, () => false, {}), outline: [] });
    expect(t.giveUp).toBe(undefined);
    expect(t.pictured).toBe(undefined);
  });

  it("tests a page by its own counts; a page of numbers is not broken", () => {
    expect(pageTextBroken(triage(0, zeroWidth))).toBe(true);
    expect(pageTextBroken(triage(0, garbled))).toBe(true);
    expect(pageTextBroken(triage(0, { letters: 100 }))).toBe(false);
    expect(pageTextBroken(triage(0))).toBe(false);
    expect(textLayerGiveUp([triage(0, garbled)])?.rule).toBe("W-92");
    expect(textLayerGiveUp([triage(0)])).toBe(undefined);
  });
});

describe("W-450 the page picture (S16)", () => {
  const lines = () => [
    { ...line("Running head", 50, 30), furniture: "running-head" as const },
    line("first line of body text on the page", 60, 100),
    line("second line of body text on the page", 60, 114),
  ];

  it("takes the page's body lines into one float over its content", () => {
    const p = page(4, lines(), { width: 400, height: 600 });
    const f = picturePage(p);
    expect(f?.id).toBe("page-p5");
    expect(f?.raster).toBe(true);
    // The box covers the body lines, padded, but not the running head.
    expect(f?.box.y).toBeGreaterThan(30);
    expect(f?.box.x).toBeLessThan(60);
    const body = p.lines.filter((l) => l.furniture !== "running-head");
    expect(body.every((l) => l.furniture === "float" && l.float === "page-p5")).toBe(true);
    expect(p.lines[0]?.furniture).toBe("running-head");
  });

  it("replaces the floats found on a pictured page, and keeps the others", () => {
    const a = page(0, lines(), { width: 400, height: 600 });
    const b = page(1, lines(), { width: 400, height: 600 });
    const own = {
      id: "float-p1-1",
      pageIndex: 1,
      kind: "table",
      box: a.lines[1]?.box,
    } as FloatRegion;
    const other = {
      id: "float-p2-1",
      pageIndex: 0,
      kind: "figure",
      box: a.lines[1]?.box,
    } as FloatRegion;
    (b.lines[1] as { furniture?: string }).furniture = "float";
    const { floats, made } = placePagePictures(
      [a, b],
      [own, { ...other, pageIndex: 0 }],
      new Set([1]),
    );
    expect(made.map((f) => f.id)).toEqual(["page-p2"]);
    expect(floats.map((f) => f.id).sort()).toEqual(["float-p2-1", "page-p2"]);
    expect(b.floats?.map((f) => f.id)).toEqual(["page-p2"]);
    expect(b.lines[2]?.float).toBe("page-p2");
  });

  it("says in its alt text what the picture is and why", () => {
    expect(pagePictureAlt("12", "W-84")).toContain("Page 12 of the original");
    expect(pagePictureAlt("12", "W-84")).toContain("reading order");
    expect(pagePictureAlt("xii", "W-121")).toContain("text layer");
  });
});

describe("W-450 pages read out of order (S17)", () => {
  const perPage = (rows: Array<[number, number]>) =>
    rows.map(([proseJoins, proseBroken], pageIndex) => ({
      pageIndex,
      joins: proseJoins + 20,
      broken: proseBroken + 20,
      proseJoins,
      proseBroken,
    }));

  it("names pages whose prose lines interleave (should fire)", () => {
    expect(
      scrambledPages({
        perPage: perPage([
          [60, 30],
          [50, 1],
          [45, 12],
        ]),
      }),
    ).toEqual([0, 2]);
  });

  it("leaves a moved float or footnote, and maths whose runs come in any order (should not fire)", () => {
    // The 20 broken pairs of maths pieces on every page do not count.
    expect(
      scrambledPages({
        perPage: perPage([
          [60, 4],
          [50, 9],
          [6, 5],
        ]),
      }),
    ).toEqual([]);
  });

  it("in a book W-84 gives up on, takes every page read seriously out of order (should fire)", () => {
    const pages = perPage([
      [96, 9],
      [50, 3],
      [45, 12],
    ]);
    expect(scrambledPages({ perPage: pages })).toEqual([2]);
    expect(scrambledPages({ perPage: pages }, true)).toEqual([0, 2]);
  });
});

it("W-1570 requires clean body text and a complete match inside rendered figure crops", () => {
  const mark = line("A", 40, 55, { width: 0 });
  mark.furniture = "float";
  mark.float = "fig";
  const figure: FloatRegion = {
    id: "fig",
    pageIndex: 0,
    kind: "figure",
    text: "A",
    box: { x: 20, y: 30, width: 100, height: 50 },
    caption: [line("Figure 1. Results", 20, 100)],
  };
  const p = page(0, [mark, line("Measured values ".repeat(20), 20, 120)], {
    floats: [figure],
    triage: triage(0, { zeroWidthLetters: 1 }),
  });
  expect(onlyPlotMarkers(p)).toBe(true);
  expect(onlyPlotMarkers({ ...p, triage: triage(0, { zeroWidthLetters: 2 }) })).toBe(false);
  expect(onlyPlotMarkers({ ...p, floats: [{ ...figure, kind: "table" }] })).toBe(false);
  expect(onlyPlotMarkers({ ...p, floats: [{ ...figure, caption: undefined }] })).toBe(false);
  expect(onlyPlotMarkers({ ...p, floats: [{ ...figure, crop: { ...figure.box, x: 45 } }] })).toBe(
    false,
  );
  expect(onlyPlotMarkers({ ...p, lines: [mark, line("Short", 20, 120)] })).toBe(false);
  expect(onlyPlotMarkers({ ...p, lines: [...p.lines, line(" ि ि ि", 20, 180)] })).toBe(false);
});
