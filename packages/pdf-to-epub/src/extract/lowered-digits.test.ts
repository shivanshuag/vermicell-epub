import { describe, expect, it } from "vitest";
import { item } from "../../test/items.ts";
import { rawPdf } from "../../test/raw-pdf.ts";
import { pdfjsExtractor, splitLoweredDigits } from "./pdfjs.ts";

describe("W-2610 lowered digits inside a merged line", () => {
  const whole = item("Air CO2 was used.", 20, 90, { width: 80 });
  const left = { font: whole.font, text: "Air CO", x: 20, end: 47, inkEnd: 47, y: 90, size: 10 };
  const digit = { ...left, text: "2", x: 47, end: 50, inkEnd: 50, y: 92, size: 7 };
  const right = { ...left, text: " was used.", x: 50, end: 100, inkEnd: 100 };

  it("splits at paint boundaries while keeping the text and the original right edge", () => {
    expect(splitLoweredDigits([whole], [{ left, digit, right }])).toMatchObject([
      { text: "Air CO", x: 20, width: 27, baseline: 90 },
      { text: "2", x: 47, width: 3, baseline: 92, size: 7 },
      { text: " was used.", x: 50, width: 50, baseline: 90 },
    ]);
  });

  it("accepts a partial right draw with verified tracking cleanup", () => {
    const tracked = item("Air CO2,1mM was used.", 20, 90, { width: 80 });
    const partial = { ...right, text: ", 1 m", trackedText: ",1m", end: 61, inkEnd: 61 };
    expect(splitLoweredDigits([tracked], [{ left, digit, right: partial }])).toMatchObject([
      { text: "Air CO" },
      { text: "2", baseline: 92 },
      { text: ",1mM was used." },
    ]);
    expect(
      splitLoweredDigits([tracked], [{ left, digit, right: { ...partial, trackedText: ",1x" } }]),
    ).toEqual([tracked]);
  });

  it("leaves baseline and raised digits and incomplete or ambiguous evidence intact", () => {
    for (const change of [{ y: 90 }, { y: 88 }, { x: 37 }, { text: "3" }]) {
      expect(
        splitLoweredDigits([whole], [{ left, digit: { ...digit, ...change }, right }]),
      ).toEqual([whole]);
    }
    expect(splitLoweredDigits([whole], [{ left, digit }])).toEqual([whole]);
    expect(
      splitLoweredDigits(
        [whole],
        [
          { left, digit, right },
          { left, digit, right },
        ],
      ),
    ).toEqual([whole]);
  });
  it("uses the final digit without attaching the painted blank to a script in the text", () => {
    const terminal = item("Air CO2", 20, 90, { width: 31 });
    const withBlank = { ...digit, text: "2 ", end: 51 };
    expect(splitLoweredDigits([terminal], [{ left, digit: withBlank }])).toMatchObject([
      { text: "Air CO", x: 20, width: 27, baseline: 90 },
      { text: "2", x: 47, width: 4, baseline: 92, size: 7 },
    ]);
  });

  it("keeps an item intact on a row with a nearby stacked fraction", () => {
    const bar = { box: { x: 104, y: 86, width: 15, height: 0.5 }, fill: true, stroke: false };
    const top = item("XYZ", 104, 82, { width: 15 });
    const bottom = item("123", 104, 98, { width: 15 });
    const draws = [{ left, digit, right }];
    const stacked = [whole, top, bottom];
    expect(splitLoweredDigits(stacked, draws, [bar])).toEqual(stacked);
    expect(splitLoweredDigits([whole, top], draws, [bar])[1]?.text).toBe("2");
    expect(splitLoweredDigits(stacked, draws)[1]?.text).toBe("2");
  });

  it("leaves extreme or non-finite item geometry intact", () => {
    for (const change of [{ baseline: Number.MAX_VALUE }, { size: Infinity }, { size: 1e150 }]) {
      const extreme = { ...whole, ...change };
      expect(splitLoweredDigits([extreme], [{ left, digit, right }])).toEqual([extreme]);
    }
  });
  it("leaves a terminal digit outside the item rather than emitting a negative width", () => {
    const terminal = item("Air CO2", 20, 90, { width: 26.9 });
    const beyond = { ...digit, end: 47.5, inkEnd: 47.5 };
    expect(splitLoweredDigits([terminal], [{ left, digit: beyond }])).toEqual([terminal]);
  });
  it("leaves a terminal digit intact when the item ends before the digit ink does", () => {
    const terminal = item("Air CO2", 20, 90, { width: 29 });
    expect(splitLoweredDigits([terminal], [{ left, digit }])).toEqual([terminal]);
  });

  it.each([
    ["graphics restore", "( ) Tj q [( ) 408] TJ Q (Al) Tj", 27.59, [["Al2O", 90]]],
    ["ExtGState font", "/GS gs ( ) Tj /F1 1 Tf (Al) Tj", 28.89, [["Al2O", 90]]],
    [
      "horizontal scale",
      "50 Tz ( ) Tj 100 Tz (Al) Tj",
      27.5,
      [
        ["Al", 90],
        ["2", 92],
        ["O", 90],
      ],
    ],
    [
      "text spacing",
      "0.01 Tc 0.02 Tw [( ) -30] TJ 0 Tc 0 Tw (Al) Tj",
      29.49,
      [
        ["Al", 90],
        ["2", 92],
        ["O", 90],
      ],
    ],
  ])("checks advance across %s", async (_, prefix, x, expected) => {
    const bytes = rawPdf({
      content: [
        `BT /F1 1 Tf 10 0 0 10 17.22 210 Tm ${prefix}`,
        `7 0 0 7 ${x} 208 Tm (2) Tj 10 0 0 10 ${x + 3.892} 210 Tm (O) Tj ET`,
      ].join("\n"),
      resources: "/ExtGState << /GS 7 0 R >>",
      objects: ["<< /Type /ExtGState /Font [4 0 R 1.5] >>"],
    });
    const session = await pdfjsExtractor().open(bytes);
    try {
      for await (const page of session.pages()) {
        if (!("items" in page)) throw new Error("Expected PDF text items");
        expect(page.items.map(({ text, baseline }) => [text, baseline])).toEqual(expected);
      }
    } finally {
      await session.close?.();
    }
  });

  it("leaves the digit joined when the renderer uses an invalid-font fallback", async () => {
    const glyphWidths: Record<string, number> = { " ": 278, "2": 556, A: 667, O: 778, l: 222 };
    const widths = Array.from({ length: 77 }, (_, index) => {
      const character = String.fromCharCode(32 + index);
      return glyphWidths[character] ?? 0;
    });
    const bytes = rawPdf({
      content: [
        "BT /F1 1 Tf 10 0 0 10 17.22 210 Tm ( ) Tj (Al) Tj",
        "7 0 0 7 28.89 208 Tm (2) Tj 10 0 0 10 32.782 210 Tm (O) Tj ET",
      ].join("\n"),
      font: `<< /Type /Font /Subtype /Type1 /BaseFont /InvalidPDFjsFont_serif_1
        /FontDescriptor 7 0 R /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 108 /Widths [${widths.join(" ")}] >>`,
      objects: ["<< /Type /FontDescriptor /FontName /InvalidPDFjsFont_serif_1 /Flags 32 >>"],
    });
    const session = await pdfjsExtractor().open(bytes);
    try {
      for await (const page of session.pages()) {
        if (!("items" in page)) throw new Error("Expected PDF text items");
        expect(page.items.map(({ text }) => text)).toEqual(["Al2O"]);
      }
    } finally {
      await session.close?.();
    }
  });

  it.each([
    [
      "a lowered digit",
      208,
      "",
      [
        ["Al", 90],
        ["2", 92],
        ["O", 90],
      ],
    ],
    ["a baseline digit", 210, "", [["Al2O", 90]]],
    ["an unseen preceding show", 208, "3 Tr", [["Al2O", 90]]],
  ])("checks the left anchor after an adjacent show with %s", async (_, y, mode, expected) => {
    const bytes = rawPdf({
      content: [
        `BT /F1 1 Tf 10 0 0 10 17.22 210 Tm ${mode} ( ) Tj 0 Tr (Al) Tj`,
        `7 0 0 7 28.89 ${y} Tm (2) Tj`,
        "10 0 0 10 32.782 210 Tm (O) Tj ET",
      ].join("\n"),
    });
    const session = await pdfjsExtractor().open(bytes);
    try {
      for await (const page of session.pages()) {
        if (!("items" in page)) throw new Error("Expected PDF text items");
        expect(page.items.map(({ text, baseline }) => [text, baseline])).toEqual(expected);
      }
    } finally {
      await session.close?.();
    }
  });

  it.each([
    [100, 0, "[(,) -240 (pH) -240 (8.0)]", ", pH 8.0"],
    [40, 0, "[(,) -240 (pH)]", ",pH"],
    [150, 0, "[(,) -90 (pH)]", ", pH"],
    [70, 0, "[(,) -240 (pH) -240 (8.0)]", ", pH 8.0"],
    [100, 0.06, "[(,) -50 (pH)]", ",pH"],
    [100, -0.18, "[(,) -240 (pH)]", ",pH"],
    [100, 0, "[(,) -240 220 (pH)]", ",pH"],
  ])("matches net word spacing at Tz %s, Tc %s (%s)", async (tz, tc, run, prose) => {
    const x = (offset: number) => 20 + (offset * tz) / 100;
    const bytes = rawPdf({
      content: [
        `BT /F1 1 Tf ${tz} Tz 10 0 0 10 20 210 Tm (Na) Tj`,
        `7 0 0 7 ${x(12.23)} 208 Tm (2) Tj`,
        `10 0 0 10 ${x(16.122)} 210 Tm (HPO) Tj`,
        `7 0 0 7 ${x(37.792)} 208 Tm (4) Tj`,
        `10 0 0 10 ${x(41.684)} 210 Tm ${tc} Tc ${run} TJ ET`,
      ].join("\n"),
    });
    const session = await pdfjsExtractor().open(bytes);
    try {
      for await (const page of session.pages()) {
        if (!("items" in page)) throw new Error("Expected PDF text items");
        expect(page.items.map(({ text, baseline }) => [text, baseline])).toEqual([
          ["Na", 90],
          ["2", 92],
          ["HPO", 90],
          ["4", 92],
          [prose, 90],
        ]);
      }
    } finally {
      await session.close?.();
    }
  });

  it.each([
    ["negative Tc", "-.18 Tc [(,) -240 (pH)] TJ", ",pH"],
    ["Tc with punctuation", ".24 Tc (,abcde) Tj", ",abcde"],
    ["Tc with letters", ".24 Tc (abcde) Tj", "abcde"],
    ["TJ with punctuation", "[(,) -240 (a) -240 (b) -240 (c) -240 (d) -240 (e)] TJ", ", a b c d e"],
    ["TJ with letters", "[(a) -240 (b) -240 (c) -240 (d) -240 (e)] TJ", "a b c d e"],
    ["nonuniform TJ", "[(a) -120 (b) -140 (c) -140 (d) -140 (e) -120 (f)] TJ", "abcdef"],
  ])("keeps the earlier full-sized digit with %s in the continuation", async (_name, run, text) => {
    const bytes = rawPdf({
      content: [
        "BT /F1 1 Tf 10 0 0 10 20 210 Tm (HPO4, pH / ) Tj",
        "10 0 0 10 73.91 210 Tm (HPO) Tj",
        "7 0 0 7 95.58 208 Tm (4) Tj",
        `10 0 0 10 99.472 210 Tm ${run} ET`,
      ].join("\n"),
    });
    const session = await pdfjsExtractor().open(bytes);
    try {
      for await (const page of session.pages()) {
        if (!("items" in page)) throw new Error("Expected PDF text items");
        expect(page.items.map(({ text, baseline }) => [text, baseline])).toEqual([
          ["HPO4, pH / HPO", 90],
          ["4", 92],
          [text, 90],
        ]);
      }
    } finally {
      await session.close?.();
    }
  });

  it("requires the full remaining text when the continuation reaches the item end", () => {
    const line = item("CO2, pH / CO2,pH", 20, 90, { width: 100 });
    const earlier = { ...left, text: "CO", x: 85, end: 95, inkEnd: 95 };
    const lowered = { ...digit, x: 95, end: 100, inkEnd: 100 };
    const continuation = {
      ...right,
      text: ", pH",
      fullText: ", pH",
      x: 100,
      end: 120,
      inkEnd: 120,
    };
    expect(
      splitLoweredDigits([line], [{ left: earlier, digit: lowered, right: continuation }]),
    ).toEqual([line]);
  });

  it("rejects decoded spaces that lack corresponding paint advances", () => {
    const line = item("Air CO2, pH 8.0", 20, 90, { width: 80 });
    expect(
      splitLoweredDigits([line], [{ left, digit, right: { ...right, text: ",pH8.0" } }]),
    ).toEqual([line]);
  });

  it.each(["30 TL", "0 -30 TD"])(
    "does not misapply a script after Form leading (%s)",
    async (form) => {
      const bytes = rawPdf({
        content: [
          "BT /F1 10 Tf 10 TL ET",
          "/X Do",
          "BT /F1 10 Tf 1 0 0 1 20 210 Tm T* (Air CO) Tj",
          "/F1 7 Tf 1 0 0 1 50 208 Tm T* (2) Tj",
          "/F1 10 Tf 1 0 0 1 53.892 210 Tm T* (. works) Tj ET",
          "BT /F1 10 Tf 1 0 0 1 20 180 Tm (Air CO2. works) Tj ET",
        ].join("\n"),
        resources: "/XObject << /X 7 0 R >>",
        objects: [
          {
            dict: "/Type /XObject /Subtype /Form /BBox [0 0 300 300]",
            stream: `BT ${form} ET`,
          },
        ],
      });
      const session = await pdfjsExtractor().open(bytes);
      try {
        for await (const page of session.pages()) {
          if (!("items" in page)) throw new Error("Expected PDF text items");
          expect(page.items.map(({ text, baseline }) => [text, baseline])).toEqual([
            ["Air CO", 100],
            ["2", 102],
            [". works", 100],
            ["Air CO2. works", 120],
          ]);
        }
      } finally {
        await session.close?.();
      }
    },
  );
});
