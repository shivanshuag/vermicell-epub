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
