import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { splitPaintedScripts } from "../extract/pdfjs.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines, stackedBars } from "./s3-lines.ts";

describe("W-1710 same-font scripts drawn at different scales", () => {
  const first = { font: "f1", text: "A", x: 20, y: 90, size: 10 };
  const second = { ...first, text: "ij", x: 27, y: 92, size: 7 };
  const joined = item("Aij", 20, 90, { width: 13 });
  it("uses both matrices and preserves the end of the measured item", () => {
    expect(splitPaintedScripts([joined], [[first, second]])).toMatchObject([
      { text: "A", width: 7, size: 10, baseline: 90 },
      { text: "ij", x: 27, width: 6, size: 7, baseline: 92, height: 7 },
    ]);
  });
  it("matches the pen position inside the right item after unpositioned draws", () => {
    const prior = item("Aij", 3, 90, { width: 13 });
    expect(
      splitPaintedScripts([prior, joined], [[{ ...first, x: undefined }, second]]).map(
        (r) => r.text,
      ),
    ).toEqual(["Aij", "A", "ij"]);
  });
  it("ends the script before an operator returning to the larger baseline", () => {
    const script = { ...second, text: "3" };
    const op = { ...first, text: "+", x: 31 };
    expect(
      splitPaintedScripts([item("3+", 27, 92, { size: 7, width: 10 })], [[script, op]]),
    ).toMatchObject([
      { text: "3", size: 7 },
      { text: "+", size: 10, baseline: 90 },
    ]);
  });
  it("leaves baseline neighbours, other fonts and incomplete glyph evidence intact", () => {
    for (const change of [{ y: 90 }, { size: 10 }, { text: "i" }, { font: "f2" }, { x: 34 }]) {
      expect(splitPaintedScripts([joined], [[first, { ...second, ...change }]])).toEqual([joined]);
    }
  });
});

describe("W-1711 legacy symbol encodings", () => {
  it("reads punctuation only in its own alphabet", () => {
    const p = itemsPage([
      item("¼ðÞ", 10, 50, { font: "sy" }),
      item(":;", 30, 50, { font: "it" }),
      item("¼ðÞ:;", 50, 50),
    ]);
    p.fonts.sy = { id: "sy", name: "TeX_CM_Maths_Symbols" };
    p.fonts.it = { id: "it", name: "ABCDEF+TeX_CM_Maths_Italic" };
    expect(cleanRuns(p).runs.map((r) => r.text)).toEqual(["=()", ".,", "¼ðÞ:;"]);
  });
  function power(advance: number, name = "TeX_CM_Maths_Symbols", baseline = 46) {
    const p = itemsPage([
      item("v", 10, 50),
      item("\0", 15, baseline, { size: 6, width: 1.5, font: "sy" }),
      item(" ", 16.5, baseline, { size: 6 }),
      item("3", 15 + advance, baseline, { size: 6 }),
      item("j", 15, 52, { size: 6 }),
      item("is positive.", 26, 50),
    ]);
    p.fonts.sy = { id: "sy", name };
    return buildLines(cleanRuns(p), 0).flatMap((l) => l.runs);
  }
  it("preserves a minus in the raised script beside a lowered index", () => {
    const runs = power(4.66);
    expect(
      runs
        .filter((r) => r.script === "sup")
        .map((r) => r.text)
        .join(""),
    ).toBe("−3");
    expect(runs.find((r) => r.text === "j")?.script).toBe("sub");
  });
  it("does not infer a minus from a null without the font, advance and raised baseline", () => {
    for (const runs of [power(2), power(4.66, "Symbol"), power(4.66, undefined, 50)]) {
      expect(runs.map((r) => r.text).join("")).not.toContain("−");
    }
  });
});

describe("W-1712 extension bars", () => {
  function bars(step: number, name = "ABCDEF+CMEX10") {
    const p = itemsPage([50, 50 + step].map((y) => item("∣", 15, y, { height: 37, font: "ex" })));
    p.fonts.ex = { id: "ex", name };
    return stackedBars(cleanRuns(p).runs);
  }
  it("reads contiguous extenders as one sign", () => {
    expect(bars(6)).toMatchObject([{ text: "∣", height: 12 }]);
  });
  it("keeps overlapping bars from another font or without the extension pitch separate", () => {
    expect(bars(6, "Other")).toHaveLength(2);
    expect(bars(9)).toHaveLength(2);
  });
});

describe("W-1713 bracketed fractions", () => {
  function rows(x: number) {
    const p = itemsPage([
      item("Long line of preceding words", 10, 86, { width: 130 }),
      item("Take y =", 10, 100, { width: 40 }),
      item("[", 52, 89, { height: 37, font: "ex" }),
      item("∞", 59, 96, { size: 7, height: 12, width: 6, font: "sy" }),
      item("n", 58, 104, { size: 7, width: 8 }),
      item("]", 67, 89, { height: 37, font: "ex" }),
      item("m", x, 91, { size: 7 }),
      item("in this case.", 78, 100),
    ]);
    p.fonts.ex = { id: "ex", name: "CMEX10" };
    p.fonts.sy = { id: "sy", name: "CMSY7" };
    p.paths = [{ box: { x: 58, y: 97.5, width: 8, height: 0 }, stroke: true, fill: false }];
    return buildLines(cleanRuns(p), 0);
  }
  it("keeps a tall-box numerator above its denominator and the outer power after the closing delimiter", () => {
    const lines = rows(72);
    expect(lines[0]?.text).toBe("Long line of preceding words");
    expect(lines[1]?.text).toContain("/n");
    expect(lines[1]?.runs.find((r) => r.text === "m")?.script).toBe("sup");
  });
  it("does not pull an unrelated letter down to the fraction", () => {
    expect(rows(100)[1]?.runs.some((r) => r.text === "m")).toBe(false);
  });
});
