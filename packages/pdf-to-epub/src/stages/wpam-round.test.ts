// WP-AM: reading order and paragraph breaks. A ragged column measured to the page's margin
// ends no paragraph where a sentence wraps onto a capital or a figure (W-783). The S6 rules
// (W-780..W-782) are tested in s6-reading-order.test.ts.

import { describe, expect, it } from "vitest";
import { line as sline, stats } from "../../test/synthetic-lines.ts";
import type { Line, PageZones } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";

const zonesOf = (lines: Line[]): PageZones => ({
  pageIndex: 0,
  regions: [
    {
      pageIndex: 0,
      kind: "column",
      band: 0,
      box: { x: 50, y: 90, width: 180, height: 200 },
      lines,
    } as never,
  ],
  notes: [],
  continuesNote: false,
});
const starts = (lines: Line[]) =>
  buildParagraphs(zonesOf(lines), stats()).map(
    (p) => `${p.kind} ${p.lines[0]?.text.split(" ")[0]}`,
  );
// Ragged right ends: each line wraps where the next word would pass the widest line.
const RIGHTS = [215, 200, 222, 200, 208, 196, 218, 210, 160];
const make = (texts: string[]) =>
  texts.map((t, i) =>
    sline(t, { x: 50, y: 100 + 12 * i, right: t === "Contents" ? 90 : RIGHTS[i % RIGHTS.length] }),
  );

describe("W-783 a ragged column's sentence wraps onto a capital or a figure", () => {
  const texts = [
    "Alpha the reasons young people in",
    "England aged sixteen are out of",
    "work for a while, which is less",
    "alarming as it may reflect some",
    "transitional periods. A concern is",
    "200,000 young people cite their",
    "reason as being sick, affecting",
    "around one in four of those out",
    "of work for a long time now.",
  ];

  it("keeps the sentence in one paragraph (should fire)", () => {
    expect(starts(make(texts))).toEqual(["prose Alpha"]);
  });

  it("still breaks after a stop or a short line (should not fire)", () => {
    const stopped = [...texts];
    stopped[4] = "transitional periods. A concern.";
    expect(starts(make(stopped))).toEqual(["prose Alpha", "prose 200,000"]);
    const short = ["Contents", ...texts.slice(0, -1)];
    expect(starts(make(short))).toEqual(["prose Contents", "prose Alpha"]);
  });
});
