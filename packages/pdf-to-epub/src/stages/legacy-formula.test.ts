import { expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { legacyMathSlot } from "../extract/pdfjs.ts";
import { cleanRuns, mathAlphabet } from "./s2-characters.ts";

it("keeps script capitals distinct from ordinary letters", () => {
  expect(mathAlphabet("ALGz", "ABCDEE+EuclidMathOne")).toBe("𝒜ℒ𝒢z");
  expect(mathAlphabet("ALGz", "Euclid")).toBe("ALGz");
});
it("reads a zero-advance negation over equals only when both marks coincide", () => {
  const test = (x: number, width: number) => {
    const p = itemsPage([
      item("6", 20, 50, { font: "s", width }),
      item("¼", x, 50, { font: "s", width: 7.7 }),
    ]);
    p.fonts.s = { id: "s", name: "TeX_CM_Maths_Symbols" };
    return cleanRuns(p)
      .runs.map((r) => r.text)
      .join("");
  };
  expect(test(20, 0)).toBe("≠");
  expect(test(24, 0)).toBe("6=");
  expect(test(20, 5)).toBe("6=");
});
it("checks the encoding, original slot and advance before restoring symbols", () => {
  const tex = "TeX_CM_Maths_Symbols";
  expect(legacyMathSlot(tex, 1, "�", 270)).toBe("·");
  expect(legacyMathSlot(tex, 20, "�", 770)).toBe("≤");
  expect(legacyMathSlot(tex, 20, "�", 270)).toBeUndefined();
  expect(legacyMathSlot(tex, 1, "*", 270)).toBeUndefined();
  expect(legacyMathSlot("PI_chars_2", 97, "a", 500)).toBe("α");
  expect(legacyMathSlot("PI_chars_2", 98, "b", 552)).toBe("β");
  expect(legacyMathSlot("PI_chars_2", 97, "b", 552)).toBeUndefined();
  expect(legacyMathSlot("PI_chars_2", 98, "b", 500)).toBeUndefined();
  expect(legacyMathSlot("Times", 98, "b", 552)).toBeUndefined();
});

it("allows a script spacer but not another printed glyph between the marks", () => {
  const read = (gap: string) => {
    const p = itemsPage([
      item("6", 20, 50, { font: "s", width: 0 }),
      item(gap, 16, 53, { size: 6 }),
      item("¼", 20, 50, { font: "s" }),
    ]);
    p.fonts.s = { id: "s", name: "TeX_CM_Maths_Symbols" };
    return cleanRuns(p)
      .runs.map((r) => r.text)
      .join("");
  };
  expect(read(" ")).toBe("≠");
  expect(read("3")).toBe("63=");
});
