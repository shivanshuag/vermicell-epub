// W-150: the drop ledger.
import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import { makePdf, readPages } from "../../test/pdf.ts";
import type { ItemsPage } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { furnitureDrops, ledgerReport, pageDrop } from "./s19-ledger.ts";

describe("W-150 drop ledger", () => {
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
