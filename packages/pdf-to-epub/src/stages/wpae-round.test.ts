// WP-AE round: text set one item per line that W-460/W-461 had merged into running prose. The
// next item of a series starts a paragraph (W-620), a narrow measure that a wider one's lines
// run past is a wrap (W-621), a term over its indented definition (W-622), notes fill a page
// (W-623), German closing quotes end a sentence (W-624).

import { describe, expect, it } from "vitest";
import { region, stack, stats } from "../../test/synthetic-lines.ts";
import type { Line } from "../types.ts";
import {
  buildParagraphs,
  endsSentenceText,
  followsInSeries,
  regionFrame,
  regionParagraphs,
  seriesMarker,
} from "./s9-paragraphs.ts";
import { classifyBlocks } from "./s10-block-types.ts";
import { endsSentence as joinEndsSentence } from "./s12-joins.ts";

const texts = (lines: Line[]) =>
  regionParagraphs(region(lines), 0, stats()).map((p) => p.lines.map((l) => l.text).join(" "));

const follows = (a: string, b: string) => {
  const ma = seriesMarker(a);
  const mb = seriesMarker(b);
  return !!ma && !!mb && followsInSeries(ma, mb);
};

describe("W-620 the next item of a series starts a paragraph (WP-AE)", () => {
  it("reads markers and their order (should fire)", () => {
    expect(follows("c. Increase the capacity", "d. Prevent fraud")).toBe(true);
    expect(follows("Zeile 7: Soll man", "Zeile 8: Wird das")).toBe(true);
    expect(follows("ii. FHA Rehabilitation", "iii. USDA Disaster")).toBe(true);
    expect(follows("i. One", "j. Two")).toBe(true);
    expect(follows("(a) first", "(b) second")).toBe(true);
    expect(follows("9. Key partners", "10. All agreements")).toBe(true);
  });

  it("needs one counting, one word and the next value (should not fire)", () => {
    expect(follows("Zeile 7: Soll man", "Seite 8: Wird das")).toBe(false);
    expect(follows("(a) first", "b) second")).toBe(false);
    expect(follows("c. Increase", "e. Provide")).toBe(false);
    expect(follows("a. Lower", "B. Upper")).toBe(false);
    expect(seriesMarker("2019. The year began")).toBeUndefined();
    expect(seriesMarker("Moreover the text")).toBeUndefined();
  });

  // Lettered items at 68 with turnover lines at 83; four lines in a row end about 250, so the
  // hidden-picture wrap run (W-34) reads them as a narrower measure with no room.
  const list = () =>
    stack([
      { c: "8. Process and procedures to do the following:", s: { x: 50 } },
      { c: "a. Involve local stakeholders,", s: { x: 68 } },
      {
        c: "b. Expedite administrative processes such as enforcement of",
        s: { x: 68, right: 350 },
      },
      { c: "permit requirements, and licensing of contractors,", s: { x: 83, right: 300 } },
      { c: "c. Increase the capacity of the department to manage the", s: { x: 68, right: 350 } },
      { c: "issues related to claims,", s: { x: 83, right: 250 } },
      { c: "d. Prevent fraudulent contracting,", s: { x: 68, right: 253 } },
      { c: "e. Provide assistance after it,", s: { x: 68, right: 251 } },
      { c: "f. Monitor the programs, and", s: { x: 68, right: 248 } },
      { c: "g. Ensure that plans in place address the needs of the", s: { x: 68, right: 350 } },
      { c: "special populations.", s: { x: 83 } },
    ]);

  it("splits lettered items a narrow wrap run had merged (should fire)", () => {
    const out = texts(list());
    for (const m of ["a.", "b.", "c.", "d.", "e.", "f.", "g."])
      expect(out.some((t) => t.startsWith(`${m} `))).toBe(true);
  });

  it("splits a run of numbered question lines (should fire)", () => {
    // "Zeile n:" is no list marker; the line ran full and ends no sentence.
    const out = texts(
      stack([
        { c: "Zeile 7: Soll man diese Frau heiraten, ist es ratsam oder", s: { right: 350 } },
        { c: "Zeile 8: Wird das Ende dieser Person gut sein oder nicht", s: { right: 340 } },
        { c: "Zeile 9: Wird diese Reise stattfinden oder nicht", s: {} },
      ]),
    );
    expect(out).toHaveLength(3);
  });

  it("leaves a wrapped sentence whose line starts with a number (should not fire)", () => {
    const out = texts(
      stack([
        { c: "The results of the second trial are given in Table", s: { right: 350 } },
        { c: "2. They show that the first effect holds for all of", s: { right: 350 } },
        { c: "the samples and the second for none of them.", s: {} },
      ]),
    );
    expect(out).toHaveLength(1);
  });
});

describe("W-621 a narrow measure that wider lines run past is a wrap (WP-AE)", () => {
  const full = (k: number, y?: number) => ({
    c: `Full measure line ${k} runs on to the right margin of the`,
    s: { right: 350, ...(y ? { y } : {}) },
  });
  const narrow = (k: number) => ({ c: `Beside the picture ${k} the line`, s: { right: 200 } });

  it("keeps the column's measure when 4 lines run past the wrap (should fire)", () => {
    const lines = stack([
      ...[0, 1, 2, 3, 4].map((k) => full(k)),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(narrow),
    ]);
    const frame = regionFrame(region(lines), stats());
    expect(frame.right).toBeCloseTo(350, 0);
  });

  it("does not let a caption beside the column's foot set it (should not fire)", () => {
    const lines = stack([
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(narrow),
      ...[0, 1, 2, 3].map((k) => ({
        c: `A caption set beside the column foot ${k}`,
        s: { x: 210, right: 350 },
      })),
    ]);
    const frame = regionFrame(region(lines), stats({ odd: { left: 50, right: 200, width: 150 } }));
    expect(frame.right).toBeCloseTo(200, 0);
  });

  it("keeps the measure of a quotation inset from both sides (should not fire)", () => {
    const lines = stack([
      ...[0, 1, 2, 3, 4].map((k) => full(k)),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k) => ({
        c: `A quoted line ${k} set in from both of the sides`,
        s: { x: 65, right: 330 },
      })),
    ]);
    const frame = regionFrame(region(lines), stats());
    expect(frame.right).toBeCloseTo(330, 0);
  });
});

describe("W-622 a term over its indented definition (WP-AE)", () => {
  it("parts the term from its definition (should fire)", () => {
    const out = texts(
      stack([
        { c: "‘70 (EX_SOFTWARE)’", s: { x: 50 } },
        {
          c: "libopts had an internal error. Please report it to the autogen-",
          s: { x: 100, right: 350 },
        },
        { c: "users@lists.example.net. Thank you.", s: { x: 100 } },
      ]),
    );
    expect(out).toEqual([
      "‘70 (EX_SOFTWARE)’",
      "libopts had an internal error. Please report it to the autogen- users@lists.example.net. Thank you.",
    ]);
  });

  it("keeps a hanging-indent entry whose first line ran full (should not fire)", () => {
    const out = texts(
      stack([
        { c: "Author, A. and Another, B. (2001) A title that runs on to the", s: { right: 350 } },
        { c: "end of the line, Journal 3, 1-10.", s: { x: 80 } },
      ]),
    );
    expect(out).toHaveLength(1);
  });

  it("keeps a reference that wraps where its own second line ends (should not fire)", () => {
    const out = texts(
      stack([
        { c: "Author, A. (2001). A title that runs on to its", s: { right: 300 } },
        { c: "own right edge, set narrower. Publisher.", s: { x: 80, right: 300 } },
        { c: "Other, B. (2002). Another title that runs on to the", s: { right: 350 } },
        { c: "full measure of the list, Journal 3, 1-10, and on", s: { x: 80, right: 350 } },
        { c: "Third, C. (2003). Yet another title that runs on to", s: { right: 350 } },
        { c: "the full measure of the list, Journal 4, 1-10, and", s: { x: 80, right: 350 } },
      ]),
    );
    expect(out.some((p) => p.endsWith("runs on to its"))).toBe(false);
  });
});

describe("W-623 notes fill a page (WP-AE)", () => {
  const body = (y: number) =>
    stack(
      Array.from({ length: 8 }, (_, k) => ({
        c: `Body line ${k} of the page runs on to the full measure of it`,
        s: { right: 350 },
      })),
      { y },
    );
  const pageOf = (lines: Line[], notes: Line[]) => {
    const r = { ...region(lines), box: { x: 50, y: 90, width: 300, height: 610 } };
    const zones = { pageIndex: 0, regions: [r], notes, continuesNote: false };
    const s = stats();
    return classifyBlocks(zones, buildParagraphs(zones, s), s, {
      pageCount: 10,
      width: 400,
      height: 800,
    });
  };

  it("does not call a page short whose notes sit just below its body (should fire)", () => {
    // Body from 500 to 584, notes from 610 to the bottom at 700.
    const notes = stack(
      Array.from({ length: 8 }, (_, k) => `${k + 1} A note line of small print.`),
      { y: 610, lp: 11 },
    ).map((l) => ({ ...l, size: 8 }));
    expect(pageOf(body(500), notes).short).toBe(false);
  });

  it("still calls a page short with white space above its notes (should not fire)", () => {
    const notes = stack(["1 A note line of small print."], { y: 690 });
    expect(pageOf(body(200), notes).short).toBe(true);
  });
});

describe("W-624 German closing quotes end a sentence (WP-AE)", () => {
  it("ends a sentence at ?“ and .‘ (should fire)", () => {
    expect(endsSentenceText("Wird das Ende dieser Person gut sein?“")).toBe(true);
    expect(endsSentenceText("er sagte ‚nein.‘")).toBe(true);
    expect(joinEndsSentence("oder nicht?“")).toBe(true);
  });
  it("does not end one at an opening quote after a word (should not fire)", () => {
    expect(endsSentenceText("and then he wrote “")).toBe(false);
    expect(joinEndsSentence("the word „")).toBe(false);
  });
});
