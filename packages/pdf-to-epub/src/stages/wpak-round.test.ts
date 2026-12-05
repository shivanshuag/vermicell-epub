// WP-AK: magazines. A sentence that wraps onto a new left round an inset (W-740), a line set
// short beside an inset mid-sentence (W-741), a display pull quote's credit line (W-742).

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import { line as sline, stats } from "../../test/synthetic-lines.ts";
import type { Line, PageZones } from "../types.ts";
import { pullQuotes } from "./s6-boxes.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";

const zonesOf = (lines: Line[]): PageZones => ({
  pageIndex: 0,
  regions: [
    {
      pageIndex: 0,
      kind: "column",
      band: 0,
      box: { x: 50, y: 90, width: 300, height: 200 },
      lines,
    } as never,
  ],
  notes: [],
  continuesNote: false,
});
const starts = (lines: Line[]) =>
  buildParagraphs(zonesOf(lines), stats()).map((p) => p.lines[0]?.text.split(" ")[0]);

describe("W-740 a sentence that wraps onto a new left goes on", () => {
  // A justified column 50–350; rows 3–5 are set further in (from 110) beside an inset.
  const texts = [
    "Alpha the first line of a paragraph runs on to the right",
    "edge of the column and stops at a word that goes on in the",
    "next line beside the inset that sits at the column's left",
    "side and pushes the text further in for three rows of type",
    "until the inset ends and the text comes back to the",
    "margin where it ran before and the paragraph ends here.",
  ];
  const make = (third: string) =>
    texts.map((t, i) =>
      sline(i === 2 ? third : t, {
        x: i >= 2 && i <= 4 ? 110 : 50,
        y: 100 + 12 * i,
        right: i < 5 ? 350 : undefined,
      }),
    );

  it("keeps the sentence in one paragraph (should fire)", () => {
    expect(starts(make(texts[2] as string))).toEqual(["Alpha"]);
  });
  it("still breaks where a sentence ended and a new one starts (should not fire)", () => {
    const lines = make("Next line beside the inset that sits at the column's left");
    lines[1] = sline("edge of the column and stops at a word that ends it here.", {
      x: 50,
      y: 112,
      right: 350,
    });
    expect(starts(lines).slice(0, 2)).toEqual(["Alpha", "Next"]);
  });
});

describe("W-741 a line set short mid-sentence ends no paragraph", () => {
  // A justified column 50–350; row 3 stops at 260 where a pull quote in the gutter starts.
  const make = (third: string, fourth: string) =>
    [
      "Alpha the first line of a paragraph runs on to the right",
      "edge of the column and stops at a word that goes on in the",
      third,
      fourth,
      "and the paragraph comes to its end on this line here.",
    ].map((t, i) =>
      sline(t, { x: 50, y: 100 + 12 * i, right: i === 2 ? 260 : i < 4 ? 350 : undefined }),
    );

  it("joins a hyphen-broken word and a clause that runs on (should fire)", () => {
    expect(
      starts(make("next line of this piece of equip-", "ment that runs on right to the edge")),
    ).toEqual(["Alpha"]);
    expect(
      starts(make("next line of this piece of the", "equipment that runs on right to the edge")),
    ).toEqual(["Alpha"]);
  });
  it("still ends a paragraph on a short line that ends a sentence (should not fire)", () => {
    expect(
      starts(make("next line of this piece ends.", "Then a new one runs on right to the edge")),
    ).toEqual(["Alpha", "Then"]);
  });
});

describe("W-742 a display pull quote takes its credit line", () => {
  // Two columns 50–250 and 270–470 at 10 pt; rows 8–17 are set narrower round a quote in
  // 16 pt at 195–325 across the gutter, with its credit in 7.5 pt under it.
  const columns = () => {
    const lines: Line[] = [];
    for (let k = 0; k < 26; k++) {
      const narrow = k >= 8 && k <= 17;
      const y = 100 + 12 * k;
      const words = narrow ? 24 : 36;
      lines.push(line(`L${k} ${bodyText(0, k, words)}`, 50, y, { width: narrow ? 130 : 200 }));
      lines.push(
        line(`R${k} ${bodyText(1, k, words)}`, narrow ? 340 : 270, y, {
          width: narrow ? 130 : 200,
        }),
      );
    }
    return lines;
  };
  const quote = ["“The quote set", "in display type", "across the gutter", "between columns.”"].map(
    (t, k) => line(t, 195, 210 + 20 * k, { size: 16, width: 130 }),
  );

  it("takes the small credit line under the quote (should fire)", () => {
    const credit = line("Jane Doe, Institute", 200, 290, { size: 7.5, width: 100 });
    const [box] = pullQuotes(page(0, [...columns(), ...quote, credit]), 10, []);
    expect(box?.lines.map((l) => l.text)).toContain("Jane Doe, Institute");
  });
  it("takes no small line set far below it (should not fire)", () => {
    const far = line("Jane Doe, Institute", 200, 330, { size: 7.5, width: 100 });
    const [box] = pullQuotes(page(0, [...columns(), ...quote, far]), 10, []);
    expect(box?.lines.map((l) => l.text)).not.toContain("Jane Doe, Institute");
  });
});

describe("W-744 a ragged box set narrower than its region is prose", () => {
  // A region 50–350 holds a ragged box whose lines wrap near 200: each next word would pass
  // the box's own widest line, though the region's edge had room for it.
  const kinds = (texts: string[]) =>
    buildParagraphs(
      zonesOf(texts.map((t, i) => sline(t, { x: 50, y: 100 + 12 * i }))),
      stats(),
    ).map((p) => p.kind);

  it("joins lines that run on (should fire)", () => {
    expect(
      kinds([
        "Almost sixty percent of all the",
        "population lives in villages and",
        "smaller towns far from the city",
        "centres where the buses run less.",
      ]),
    ).toEqual(["prose"]);
  });
  it("keeps short lines that start with capitals as verse (should not fire)", () => {
    expect(
      kinds([
        "The wind is in the trees,",
        "The rain is on the hill,",
        "And all the night is still.",
      ]),
    ).toEqual(["verse"]);
  });
});

describe("W-745 a dash that opens a line mid-sentence is no bullet", () => {
  const items = (above: string, dashed: string) =>
    buildParagraphs(
      zonesOf([
        sline("Alpha the first line of a paragraph runs on to the right", { y: 100, right: 350 }),
        sline(above, { y: 112, right: 350 }),
        sline(dashed, { y: 124, right: 350 }),
        sline("and the paragraph comes to its end on this line here.", { y: 136 }),
      ]),
      stats(),
    ).map((p) => p.lines[0]?.text.split(" ")[0]);

  it("keeps the aside in its sentence (should fire)", () => {
    expect(
      items(
        "edge and stops at the words technical and fundamental analysis",
        "— estimating a value from its earnings, its balance and its cash",
      ),
    ).toEqual(["Alpha"]);
  });
  it("still starts an entry after a colon or before a capital (should not fire)", () => {
    expect(
      items("edge and stops at the words that open a list of the kinds:", "— estimating a value"),
    ).toContain("—");
    expect(
      items(
        "edge and stops at the words technical and fundamental analysis",
        "— Estimating a value",
      ),
    ).toContain("—");
  });
});
