// WP-AN: paragraph breaks in S9 (W-801..W-804, W-806, W-808, W-809). The S5, S6 and S7 rules
// (W-805, W-807, W-800) are tested in their stages' test files.

import { describe, expect, it } from "vitest";
import { type LineSpec, type RunSpec, line as sline, stats } from "../../test/synthetic-lines.ts";
import type { Line, PageZones } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";

const regionOf = (lines: Line[], column = 0) => {
  const x = Math.min(...lines.map((l) => l.box.x));
  const y = Math.min(...lines.map((l) => l.box.y));
  const r = Math.max(...lines.map((l) => l.box.x + l.box.width));
  const b = Math.max(...lines.map((l) => l.box.y + l.box.height));
  return {
    pageIndex: 0,
    kind: "column" as const,
    band: 0,
    column,
    box: { x, y, width: r - x, height: b - y },
    lines,
  };
};
const zonesOf = (...regions: Line[][]): PageZones => ({
  pageIndex: 0,
  regions: regions.map((r, i) => regionOf(r, i)),
  notes: [],
  continuesNote: false,
});
const paras = (...regions: Line[][]) =>
  buildParagraphs(zonesOf(...regions), stats()).map((p) =>
    p.lines.map((l) => l.text.split(" ")[0]).join(" "),
  );
type Row = [string | RunSpec[], LineSpec];
const rows = (items: Row[], y0 = 100) =>
  items.map(([c, s], i) => sline(c, { y: y0 + 12 * i, ...s }));

describe("W-801 endnotes numbered with no stop, set with a hanging indent", () => {
  const notes: Row[] = [
    ["136 Ahdoot, Samantha, and colleagues, Climate change and children's", { right: 350 }],
    [
      "health: building a healthy future for every child in the world, 2023.",
      { x: 60, right: 350 },
    ],
    ["137 Climate Health Network, The impact of heat on the health of the young", { right: 350 }],
    [
      "and the old across the cities of the south, a review of the evidence.",
      { x: 60, right: 350 },
    ],
    ["138 World Weather Group, Extreme heat in the years to come, a report on", { right: 350 }],
    ["the summers since the year two thousand and the ones ahead, 2024.", { x: 60, right: 300 }],
  ];

  it("starts a note at each next number (should fire)", () => {
    expect(paras(rows(notes))).toEqual(["136 health:", "137 and", "138 the"]);
  });

  it("keeps rows that count on with no turnover between them together (should not fire)", () => {
    const table: Row[] = [
      ["12 cases were seen in the first year of the survey across the towns and", { right: 350 }],
      [
        "13 more in the year after, as the survey reached the villages of the north",
        { right: 350 },
      ],
      ["of the region, where the clinics had opened their doors in the spring.", { right: 330 }],
    ];
    expect(paras(rows(table))).toHaveLength(1);
  });
});

describe("W-804 a number at a line's start is tied to the word after it", () => {
  // A ragged column: each line wraps where the next word would pass the widest line (222).
  const col = (l1: string, r1: number, l2: string): Row[] => [
    ["Alpha the reasons young people in", { right: 215 }],
    ["England aged sixteen are out of", { right: 222 }],
    [l1, { right: r1 }],
    [l2, { right: 208 }],
    ["reason as being sick, affecting", { right: 196 }],
    ["around one in four of those out", { right: 218 }],
    ["of work for a long time now.", { right: 160 }],
  ];

  it("keeps '… con un calo di' / '1,9 miliardi …' in one paragraph (should fire)", () => {
    expect(
      paras(rows(col("work for a while, a fall of", 200, "1,9 billion young people cite"))),
    ).toHaveLength(1);
  });

  it("still breaks where the number and its word had room (should not fire)", () => {
    expect(paras(rows(col("work for a while", 130, "1,9 billion young people cite")))).toHaveLength(
      2,
    );
  });
});

describe("W-806 a bold emphasis that starts a wrapped line", () => {
  const make = (bold: RunSpec[]): Row[] => [
    ["Le problème de la croissance italienne ne vient pas de la dette mais réside", { right: 350 }],
    [bold, { right: 350 }],
    ["la justice et de l'administration, qui pèsent sur les entreprises du pays.", { right: 300 }],
  ];

  it("keeps the sentence in one paragraph (should fire)", () => {
    const b: RunSpec[] = [
      { text: "plutôt dans les retards du système judiciaire, de l'éducation, de", bold: true },
    ];
    expect(paras(rows(make(b)))).toHaveLength(1);
  });

  it("still breaks at a bold line after a stop (should not fire)", () => {
    const lines = rows(
      make([{ text: "Les retards du système judiciaire, de l'éducation, de", bold: true }]),
    );
    lines[0] = sline("Le problème de la croissance italienne ne vient pas de la dette, voilà.", {
      y: 100,
      right: 350,
    });
    expect(paras(lines).length).toBeGreaterThan(1);
  });
});

describe("W-806 a bold lead-in over a narrow column's sentence", () => {
  it("is no break once the paragraph has a line in the body's weight", () => {
    const col: Row[] = [
      [[{ text: "60 square metres", bold: true }], { x: 400, right: 496 }],
      ["is the size of the", { x: 400, right: 490 }],
      ["President's office, as", { x: 400, right: 500 }],
      ["she says with a smile,", { x: 400, right: 495 }],
      ["bigger than my flat.", { x: 400, right: 470 }],
    ];
    expect(paras(rows(col))).toHaveLength(1);
  });
});

describe("W-2110 a year in a bold sentence's middle is no new weight", () => {
  const col = (first: string, right: number): Row[] => [
    [[{ text: first, bold: true }], { right }],
    [
      [
        { text: "1983.", bold: true },
        { text: " You must sign the form or the rate that the law sets will be kept", bold: false },
      ],
      { right: 350 },
    ],
    ["back by the bank from each payment.", { right: 220 }],
  ];

  it("keeps the bold lead and its sentence in one paragraph (should fire)", () => {
    const lead = "2. Interest, dividend and barter accounts that a person opened after";
    expect(paras(rows(col(lead, 348)))).toHaveLength(1);
  });

  it("still breaks after a line drawn with signs (should not fire)", () => {
    expect(paras(rows(col("_".repeat(60), 348)))).toHaveLength(2);
  });

  it("still breaks where the bold line had room (should not fire)", () => {
    expect(paras(rows(col("Accounts opened after", 150)))).toHaveLength(2);
  });
});

describe("W-2374 the last words of a list of bold references", () => {
  const col = (right: number, last: string): Row[] => [
    ["The distance from the first point to the last is given for each wing.", { right: 350 }],
    [
      [
        { text: "Sizes are the finished ones unless told. See also " },
        { text: "Span", bold: true },
        { text: ", and " },
        { text: "Line (Design),", bold: true },
      ],
      { right },
    ],
    [[{ text: last, bold: true }], { right: 90 }],
  ];

  it("stay in their sentence (should fire)", () => {
    expect(paras(rows(col(348, "Chord.")))).toHaveLength(1);
  });

  it("start a paragraph where the line had room (should not fire)", () => {
    expect(paras(rows(col(240, "Chord.")))).toHaveLength(2);
  });

  it("start a paragraph as a term of their own (should not fire)", () => {
    expect(paras(rows(col(348, "Construction,")))).toHaveLength(2);
  });
});

describe("W-808 a hyphen or dash that opens a region mid-sentence", () => {
  const left = rows([
    ["The answer to the shortage was sought and found", { right: 350 }],
    ["by the ministry in the old way, with a decree", { right: 330 }],
  ]);
  const right = (first: string) =>
    rows(
      [
        [first, { x: 370, right: 600 }],
        ["who had asked for it for years before the law came.", { x: 370, right: 560 }],
      ],
      100,
    );

  it("reads '- by the unions …' at the next column's top as the sentence's dash (should fire)", () => {
    const p = buildParagraphs(
      zonesOf(left, right("- requested by the unions and employers,")),
      stats(),
    );
    expect(p.some((x) => x.item)).toBe(false);
  });

  it("keeps a list item after a line that ends a sentence (should not fire)", () => {
    left[1] = sline("by the ministry in the old way, with a decree.", { y: 112, right: 330 });
    const p = buildParagraphs(
      zonesOf(left, right("- requested by the unions and employers,")),
      stats(),
    );
    expect(p.some((x) => x.item)).toBe(true);
  });
});

describe("W-802, W-803 a glossary set with a hanging indent", () => {
  const glossary: Row[] = [
    ["Alpha rate Increase over time of the level of all", { right: 340 }],
    ["prices, which lowers the value of money. In the", { x: 150, right: 350 }],
    ["country it is measured by the index of prices.", { x: 150, right: 348 }],
    ["Beta rate A measure of the rate of inflation that", { right: 330 }],
    ["leaves out the goods whose prices swing a great", { x: 150, right: 345 }],
    ["deal from month to month over the whole year.", { x: 150, right: 349 }],
    ["Gamma rate The price paid by the debtor to the", { right: 340 }],
    ["creditor for the use of money over some time.", { x: 150, right: 300 }],
  ];

  it("reads each entry as one paragraph (should fire)", () => {
    const p = buildParagraphs(zonesOf(rows(glossary)), stats());
    expect(p.map((x) => x.kind)).toEqual(["prose", "prose", "prose"]);
    expect(p.map((x) => x.lines[0]?.text.split(" ")[0])).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("keeps a turnover that goes on in lower case in its entry (should not fire)", () => {
    const g = [...glossary];
    g[3] = ["beta rate, a measure of the rate of inflation that", { right: 330 }];
    expect(paras(rows(g))).toHaveLength(2);
  });
});

describe("W-809 a column set round a picture wraps at a measure that changes line by line", () => {
  const col: Row[] = [
    ["As a sniffer she investigates odor-", { right: 300 }],
    ["ous substances in the institute for", { right: 298 }],
    ["process engineering near the city and", { right: 296 }],
    ["she investigates materials including", { right: 300 }],
    ["plastic recyclates, that are made", { right: 245 }],
    ["when plastics are recycled with", { right: 205 }],
    ["the help of her nose and the", { right: 200 }],
    ["sense of the team at the", { right: 195 }],
    ["Northfield Institute in the", { right: 190 }],
    ["south of the land where", { right: 185 }],
    ["she works on the odors.", { right: 180 }],
  ];

  it("keeps the sentence in one paragraph (should fire)", () => {
    expect(paras(rows(col))).toHaveLength(1);
  });

  it("still breaks after a stop (should not fire)", () => {
    const c = [...col];
    c[7] = ["sense of the team, so.", { right: 160 }];
    expect(paras(rows(c))).toHaveLength(2);
  });
});

describe("W-810 a numbered note set with a hanging indent", () => {
  // The text after "4. " starts at 50 + 3 characters of 5 pt.
  const note: Row[] = [
    ["4. Budget office of the land", { right: 200 }],
    ["(2025), Report on the budget", { x: 65, right: 175 }],
    ["of the land, a June report", { x: 65, right: 180 }],
    ["on a bonus that is generous", { x: 65, right: 185 }],
    ["to renew homes, which lifted", { x: 65, right: 170 }],
    ["up the output.", { x: 65, right: 120 }],
  ];

  it("is a list entry, not verse (should fire)", () => {
    const p = buildParagraphs(zonesOf(rows(note)), stats());
    expect(p.map((x) => x.kind)).toEqual(["prose"]);
    expect(p[0]?.item?.marker).toBe("4.");
  });

  it("leaves lines that turn over elsewhere than the text after the marker alone (should not fire)", () => {
    // Set further in than the marker's text, the lines are a term's definition (W-622).
    const other = note.map(([c, s], i): Row => [c, i ? { ...s, x: 80 } : s]);
    const p = buildParagraphs(zonesOf(rows(other)), stats());
    expect(p).toHaveLength(2);
    expect(p[0]?.lines).toHaveLength(1);
  });
});

describe("W-802, W-810 ragged notes and list lines are no verse", () => {
  it("reads short notes numbered with no stop as notes, not lines of verse (W-810)", () => {
    const notes: Row[] = [
      ["191 Office for Statistics, Yearbook of Industry, Vienna,", { right: 330 }],
      ["accessed on 5 November 2025.", { x: 68, right: 210 }],
      ["192 Council for Coastal Trade, Harbours and Freights,", { right: 320 }],
      ["accessed 5 November 2025.", { x: 68, right: 200 }],
      ["193 Board of Shipping, Harbour Freight Review, Leeds,", { right: 325 }],
      ["accessed 25 October 2025.", { x: 68, right: 200 }],
    ];
    expect(paras(rows(notes))).toEqual(["191 accessed", "192 accessed", "193 accessed"]);
  });

  it("joins a line that met the region's edge to the word it wrapped (W-802)", () => {
    const lines: Row[] = [
      ["All the young people were told of the use made of their", { x: 70, right: 350 }],
      ["contributions.", { x: 70, right: 140 }],
      ["All names and places were removed from the record.", { x: 70, right: 330 }],
      ["Each drawing was read as work made with the team.", { x: 70, right: 320 }],
    ];
    const p = paras(rows(lines));
    expect(p[0]).toBe("All contributions.");
  });
});
