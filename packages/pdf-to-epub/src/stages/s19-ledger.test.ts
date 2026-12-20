// W-150: the drop ledger.
import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import { makePdf, readPages } from "../../test/pdf.ts";
import { pdfjsExtractor } from "../extract/pdfjs.ts";
import { convertPdf } from "../index.ts";
import type { ItemsPage } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { furnitureDrops, ledgerReport, pageDrop } from "./s19-ledger.ts";

describe("W-150 drop ledger", () => {
  it("W-1600 accounts for a quarter-turned archive stamp, not a turned label or a body reference", async () => {
    const stamp = "Repository:2041.12345v2 [physics.math] 4 Jul 2041";
    const legacy = "Repository:math/0102034v1 3 May 2002";
    const body = Array.from({ length: 24 }, (_, k) => ({
      text: bodyText(0, k, 72),
      x: 80,
      y: 700 - 16 * k,
    }));
    const pdf = await makePdf([
      {
        width: 620,
        height: 800,
        texts: [
          ...body,
          { text: stamp, x: 28, y: 390, rotate: 90 },
          { text: legacy, x: 580, y: 210, rotate: -90 },
          { text: stamp, x: 250, y: 390, rotate: 90 },
          { text: legacy, x: 80, y: 140 },
          { text: "Velocity at the archive date", x: 30, y: 400, rotate: 90 },
        ],
      },
    ]);
    const result = await convertPdf(pdf, { extractor: pdfjsExtractor() });
    expect(result.gaveUp).toBeUndefined();
    expect(result.report.dropped?.sample.filter((drop) => drop.rule === "W-1600")).toEqual([
      { rule: "W-1600", kind: "margin-stamp", page: 1, text: stamp },
      { rule: "W-1600", kind: "margin-stamp", page: 1, text: legacy },
    ]);
  });

  it("lists S5's furniture with its rule, not float lines", () => {
    const head = (i: number) => line("A Running Head", 60, 30, { pageIndex: i });
    const pages = [0, 1, 2, 3].map((i) =>
      page(i, [
        head(i),
        line(`Body text of page ${i} goes on here for a while.`, 60, 100, { pageIndex: i }),
      ]),
    );
    const { pages: tagged } = detectFurniture(pages);
    const float = line("tick 10", 60, 300, { pageIndex: 0 });
    float.furniture = "float";
    (tagged[0] as (typeof tagged)[0]).lines.push(float);
    const drops = furnitureDrops(tagged);
    expect(drops.length).toBe(4);
    // At the top of the page: an edge drop (W-150 audit).
    expect(drops[0]).toMatchObject({ pageIndex: 0, text: "A Running Head", edge: true });
    expect(drops.every((d) => d.kind !== "float")).toBe(true);
    expect(drops[0]?.rule).toMatch(/^W-\d+$/);
  });

  it("a whole page is one drop; the report counts per rule and caps its sample", () => {
    const lines = [line("Contents", 60, 30), line("Chapter One 1", 60, 60)];
    const d = pageDrop("W-77", "contents", 4, lines);
    expect(d).toEqual([
      {
        rule: "W-77",
        kind: "contents",
        pageIndex: 4,
        text: "Contents\nChapter One 1",
        size: 10,
        wholePage: true,
      },
    ]);
    expect(pageDrop("W-77", "contents", 4, [])).toEqual([]);
    const many = Array.from({ length: 100 }, (_, i) => ({
      rule: "W-18",
      kind: "page-number",
      pageIndex: 99 - i,
      text: String(100 - i),
    }));
    const r = ledgerReport([...d, ...many], 10);
    expect(r.rules["W-18"]).toEqual({ kind: "page-number", drops: 100, words: 100 });
    expect(r.rules["W-77"]).toEqual({ kind: "contents", drops: 1, words: 4 });
    expect(r.words).toBe(104);
    expect(r.sample.length).toBe(40);
    expect(r.sample[0]).toMatchObject({ page: 1, text: "1" });
    expect(r.bodySize).toBe(10);
  });

  it("W-06 lists the overprinted copy it left out", async () => {
    const pdf = await makePdf([
      {
        texts: [
          { text: "Chapter One", x: 50, y: 100, size: 18 },
          { text: "Chapter One", x: 50.3, y: 100, size: 18 },
        ],
      },
    ]);
    const [p] = await readPages(pdf);
    const clean = cleanRuns(p as ItemsPage);
    expect(clean.overprints?.map((r) => r.text)).toEqual(["Chapter One"]);
  });
});
