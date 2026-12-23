import { describe, expect, it } from "vitest";
import { EQUATION_LAYOUTS } from "../../test/equation-layouts.ts";
import { formulaText, textCanonical } from "./equation-text.ts";
import { barRules, checkFormula, lettersOf, nestsScripts, placesOf } from "./inline-formulas.ts";

const read = (name: string) => {
  const f = EQUATION_LAYOUTS[name];
  if (!f) throw new Error(name);
  return formulaText(f.layout);
};

describe("W-1730 formulas written as plain text from their glyphs", () => {
  it("writes fractions, scripts, roots, accents and big operators as text", () => {
    expect(read("fraction").text).toBe("(a + b)/c");
    expect(read("scripts").text).toBe("xᵢ² + yⱼ");
    expect(read("root").text).toBe("√(x + 1) = ³√y");
    expect(read("accent").text).toBe("x̂ + ȳ");
    expect(read("sum").text).toBe("∑ₖ₌₁ⁿ k");
    expect(read("negation").text).toBe("a ≠ b, x ∉ S");
  });

  it("doubts what has no plain form: stacked rows and aligned lines", () => {
    for (const name of ["matrix", "cases", "aligned"]) {
      const r = read(name);
      expect(r.text).toBeNull();
      expect(r.doubts.length).toBeGreaterThan(0);
    }
  });

  it("reads plain text back in the reader's canonical form", () => {
    expect(textCanonical("(a+b)/c²")).toBe("⟦Fa+b∕c⟦^2⟧⟧");
    expect(textCanonical("e′/√P")).toBe("⟦Fe′∕⟦√P⟧⟧");
    expect(textCanonical("c₁′/P")).toBe("⟦Fc⟦_1⟧′∕P⟧");
    expect(textCanonical("³√y")).toBe("⟦√y⟦i3⟧⟧");
    expect(textCanonical("t/(A∗)")).toBe("⟦Ft∕A∗⟧");
    // an unbracketed term is what the writer leaves unbracketed: a number, letters with
    // scripts only at their end; a space ends it
    expect(textCanonical("1/13")).toBe("⟦F1∕13⟧");
    expect(textCanonical("βL²/2")).toBe("⟦FβL⟦^2⟧∕2⟧");
    expect(textCanonical("xᵢy/2")).toBe("x⟦_i⟧⟦Fy∕2⟧");
    expect(textCanonical("a b/c")).toBe("a⟦Fb∕c⟧");
    // a binomial read as a fraction of two rows is not the same as the fraction of products
    expect(textCanonical("(n−c k)/(n k)")).not.toBe(textCanonical("(n−k)/c"));
  });
});

describe("W-1731 an inline fraction checked against its glyphs", () => {
  it("keeps every character as written: a replacement only moves and groups them", () => {
    expect(lettersOf("Tk/t")).toBe(lettersOf("Tₖ/t"));
    expect(lettersOf("1/(μ\uFDD0d\uFDD2(˜t∗+K))")).toBe(
      lettersOf("1/(µ_d(t̃∗+K))".replace("_", "")),
    );
    expect(lettersOf("1/𝔗k")).not.toBe(lettersOf("1/Tₖ"));
  });

  it("leaves a script set on a script to the runs when they hold each letter's place", () => {
    const read = "(∑ₖ\uFDD1n\uFDD0c\uFDD2\uFDD2 ρₖ)";
    expect(nestsScripts(read)).toBe(true);
    expect(nestsScripts("Tₖ/\uFDD0μ\uFDD2")).toBe(false);
    expect(placesOf(read)).toBe(placesOf("(∑ₖⁿᶜ ρₖ)"));
    expect(placesOf("(∑ₖ\uFDD1n\uFDD0c\uFDD2\uFDD2)")).not.toBe(placesOf("(∑ₖnc)"));
  });

  const g = (text: string, x0: number, baseline: number, size = 7, font = "CMMI7") => ({
    text,
    x0,
    x1: x0 + 4,
    baseline,
    size,
    font,
  });
  // (1 − √γ)/√γ: TeX's radical signs hang below their baselines, at the top of the root
  const glyphs = [
    g("1", 0, 10, 7, "CMR7"),
    g("−", 4, 10, 7, "CMSY7"),
    g("√", 12, 5.4, 7, "CMSY7"),
    g("γ", 16, 10),
    g("√", 7, 14.5, 7, "CMSY7"),
    g("γ", 11, 19),
  ];
  const bars = [
    { x: 16, y: 5.3, width: 4.6, height: 0.2 },
    { x: 0, y: 12.6, width: 20.6, height: 0.2 },
    { x: 11, y: 14.4, width: 4.6, height: 0.2 },
  ];
  const box = { x: 0, y: 4, width: 20.6, height: 16 };

  it("keeps the runs' text when both readings agree", () => {
    expect(checkFormula("(1−√γ)/√γ", box, 7, glyphs, barRules(bars)).verdict).toBe("agree");
  });

  it("keeps the runs' text when a radical sign hanging above the box is not lost", () => {
    // without the hanging sign the top root's bar reads as an accent over γ
    const v = checkFormula("(1−√γ)/√γ", box, 7, glyphs, barRules(bars));
    expect(v.verdict).not.toBe("replace");
  });

  it("writes the glyphs' reading when the runs lost a stacked term's order", () => {
    const v = checkFormula("(1−γ√)/√γ", box, 7, glyphs, barRules(bars));
    expect(v.verdict).toBe("replace");
    expect(v.verdict === "replace" && v.text.replace(/\s/g, "")).toBe("(1−√γ)/√γ");
  });

  it("leaves the runs' text alone where a longer rule above belongs to a larger formula", () => {
    const one = [g("1", 1, 10, 5, "CMR5"), g("N", 0, 15, 5)];
    const rules = barRules([
      { x: -20, y: 6, width: 50, height: 0.2 },
      { x: 0, y: 11, width: 5, height: 0.2 },
    ]);
    expect(checkFormula("1/N", { x: 0, y: 6.5, width: 5, height: 9 }, 5, one, rules).verdict).toBe(
      "agree",
    );
  });
});
