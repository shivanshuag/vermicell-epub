import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { stats } from "../../test/synthetic-lines.ts";
import { namedCapitals } from "../extract/pdfjs.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { inlineContent, inlineText } from "./s11-inline-styles.ts";

describe("W-1510 symbol font capitals", () => {
  function read(text: string, name: string, names = "") {
    const page = itemsPage([item(text, 50, 100)]);
    page.fonts = { f1: { id: "f1", name, namedCapitals: names } };
    const lines = buildLines(cleanRuns(page), 0);
    const output = inlineText(inlineContent(lines, stats()));
    expect(lines[0]?.text).toBe(text);
    return output;
  }

  it("separates script from double-struck letters and keeps other symbols", () => {
    expect(read("F∪X", "ABCDEF+txsy")).toBe("ℱ∪𝒳");
    expect(read("V→X", "txsys")).toBe("𝒱→𝒳");
    expect(read("R⊊C", "txsyb")).toBe("ℝ⊊ℂ");
  });

  it("uses only the capitals confirmed by the encoding, including in bold", () => {
    const names = namedCapitals(
      [
        { font: "letters", text: "R", originalCharCode: 82 },
        { font: "marks", text: "R", originalCharCode: 82 },
        { font: "letters", text: "F", originalCharCode: 70 },
        { font: "letters", text: "A", originalCharCode: 65 },
        { font: "other", text: "F", originalCharCode: 70 },
      ],
      (id) =>
        id === "letters"
          ? new Map([
              [82, "R"],
              [70, "F"],
              [65, "B"],
            ])
          : id === "marks"
            ? new Map([[82, "arrowvert"]])
            : undefined,
    );
    expect(names).toBe("F");
    expect(
      namedCapitals(
        [
          { font: "same", text: "R", originalCharCode: 82 },
          { font: "same", text: "R", originalCharCode: 144 },
        ],
        () =>
          new Map([
            [82, "R"],
            [144, "arrowvert"],
          ]),
      ),
    ).toBe("");
    expect(read("R+F", "MNOPQR+MnSymbol10", names)).toBe("R+ℱ");
    expect(read("R+F", "MnSymbol-Bold7", "RF")).toBe("𝓡+𝓕");
    expect(read("R", "MnSymbol10")).toBe("R");
  });

  it("leaves other fonts and existing Unicode letters alone", () => {
    for (const name of ["NewTXMI", "LibertineMathMI", "txsya", "MnSymbol", "Notxsy"]) {
      expect(read("F", name, "F")).toBe("F");
    }
    expect(read("𝒳+x", "txsys")).toBe("𝒳+x");
  });

  it.each([
    ["txsys", "Times-Roman", "ℱ/R"],
    ["txsys", "txsyb", "ℱ/ℝ"],
    ["Times-Roman", "txsyb", "F/ℝ"],
  ])("keeps a %s numerator separate from a %s denominator", (top, bottom, result) => {
    const page = itemsPage([
      item("we obtain", 20, 100, { width: 78 }),
      item("F", 100, 97, { size: 7, width: 4, font: "top" }),
      item("R", 100, 107, { size: 7, width: 4, font: "bottom" }),
      item("after this", 106, 100, { width: 64 }),
    ]);
    page.fonts.top = { id: "top", name: top };
    page.fonts.bottom = { id: "bottom", name: bottom };
    const clean = cleanRuns(page);
    clean.bars = [{ x: 99, y: 99.8, width: 6, height: 0.4 }];
    const lines = buildLines(clean, 0);
    expect(lines[0]?.text).toContain("F/R");
    expect(inlineText(inlineContent(lines, stats()))).toContain(result);
  });

  it.each([
    ["txsys", "Times-Roman", "ℱX"],
    ["txsys", "txsyb", "ℱ𝕏"],
    ["Times-Roman", "txsyb", "F𝕏"],
  ])("keeps a %s script separate from its %s subscript", (outer, inner, result) => {
    const page = itemsPage([
      item("we obtain y", 20, 100, { width: 80 }),
      item("F", 100, 103, { size: 7, width: 4, font: "outer" }),
      item("X", 104, 105, { size: 5, width: 3, font: "inner" }),
      item("after this", 110, 100, { width: 64 }),
    ]);
    page.fonts.outer = { id: "outer", name: outer };
    page.fonts.inner = { id: "inner", name: inner };
    const lines = buildLines(cleanRuns(page), 0);
    expect(lines[0]?.runs.some((r) => r.text.includes("F") && r.text.includes("X"))).toBe(true);
    expect(inlineText(inlineContent(lines, stats()))).toContain(result);
  });
});
