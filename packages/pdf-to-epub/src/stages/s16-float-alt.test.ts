import { describe, expect, it } from "vitest";
import { captionAlt, equationText, floatAlt, repairEquationAlt } from "./s16-float-alt.ts";

describe("W-124 float alt text (new in X4 round)", () => {
  it("numbers an equation and drops stray brackets at the ends", () => {
    expect(
      floatAlt({ kind: "equation", text: ") dρ(u) = Z−1 exp λ u4dx dμ(u),", number: "1.1" }),
    ).toBe("Equation (1.1): dρ(u) = Z−1 exp λ u4dx dμ(u)");
  });

  it("reads MathType's brackets and signs back and removes the printed number", () => {
    expect(equationText("fr ¼ 2p ð13Þ b3 ¼ 2p CfðLi MigÞðLg Migþ LsÞ:", "13")).toBe(
      "fr = 2p b3 = 2p Cf(Li Mig)(Lg Mig+ Ls)",
    );
  });

  it("gives a labelled picture its words, cut between two of them (W-1894)", () => {
    expect(floatAlt({ kind: "figure", labels: "loss of blood" })).toBe("loss of blood");
    const alt = floatAlt({ kind: "figure", labels: "label ".repeat(600).trim() });
    expect(alt.length).toBeLessThanOrEqual(2000);
    expect(alt.endsWith("label…")).toBe(true);
  });

  it("removes radical extender fragments", () => {
    expect(equationText("sffiffiffiffi ffi x = y")).toBe("x = y");
  });

  it("drops MathType brace pieces and finds a number left at the end", () => {
    expect(equationText("8 Ni(Rg+Rm) > > > F = ; > > < Ng ig")).toBe("8 Ni(Rg+Rm) F = ; Ng ig");
    expect(equationText("pffiffiffiffiffi P1 I2 THD = I1")).toBe("P1 I2 THD = I1");
    expect(floatAlt({ kind: "equation", text: "˜Lk = WkBk⊤ + Wk−1. (2)" })).toBe(
      "Equation (2): ˜Lk = WkBk⊤ + Wk−1.",
    );
    expect(floatAlt({ kind: "equation", text: "Recall(s) = δ ≤ s , (10) i ntrue j" })).toBe(
      "Equation (10): Recall(s) = δ ≤ s , i ntrue j",
    );
  });

  it("an unnumbered equation is just 'Equation'", () => {
    expect(floatAlt({ kind: "equation", text: "a + b" })).toBe("Equation: a + b");
    expect(floatAlt({ kind: "equation", text: ")" })).toBe("Equation");
  });

  it("captions read 'Kind N: text'", () => {
    expect(captionAlt("Fig 7.  Bode diagrams for the four filters.")).toBe(
      "Figure 7: Bode diagrams for the four filters.",
    );
    expect(captionAlt("Table 2. Parameter values for the EMUs inverter.")).toBe(
      "Table 2: Parameter values for the EMUs inverter.",
    );
    expect(captionAlt("TABLE IV: Results")).toBe("Table IV: Results");
    expect(captionAlt("Algorithm 1 Greedy search")).toBe("Algorithm 1: Greedy search");
    expect(captionAlt("A plain caption")).toBe("A plain caption");
    expect(floatAlt({ kind: "table", caption: "Table 1: Results.", text: "a b c" })).toBe(
      "Table 1: Results.",
    );
  });

  it.each([
    ["1", "-D"],
    ["2", "4"],
    ["95", "%"],
    ["13", "°"],
    ["10", "⁵"],
    ["12", ".7"],
    ["1", ",000"],
    ["B3LYP/6-31", "G*"],
    ["doi:10.137", "1/example"],
    ["−1", ".2"],
    [".", "05"],
  ])("omits a partial caption token (%s|%s)", (left, right) => {
    const lead = `${"Measured against the reference. ".repeat(8)}😀`;
    const prefix = lead + "x".repeat(298 - [...lead].length - left.length);
    expect(floatAlt({ kind: "figure", caption: `${prefix} ${left}${right} in the plot` })).toBe(
      `${prefix}…`,
    );
  });

  it.each([
    ["24", " hours"],
    ["24", ", 26"],
    ["24", ". The next series"],
    ["words", "plit here"],
  ])("keeps the existing cut for complete numbers and prose (%s|%s)", (left, right) => {
    const prefix = "A".repeat(298 - left.length);
    expect(floatAlt({ kind: "figure", caption: `${prefix} ${left}${right}` })).toBe(
      `${prefix} ${left}…`,
    );
  });

  it("retains a hard cut in a long unspaced caption with a digit", () => {
    const prefix = `${"波".repeat(298)}1`;
    expect(floatAlt({ kind: "figure", caption: `${prefix}2測定値` })).toBe(`${prefix}…`);
  });

  it("leaves captioned equations and tables on their existing cut", () => {
    const prefix = "A".repeat(297);
    for (const kind of ["equation", "table"]) {
      expect(floatAlt({ kind, caption: `${prefix} 24 hours` })).toBe(`${prefix} 2…`);
    }
  });

  it("caps the length", () => {
    expect([...floatAlt({ kind: "equation", text: "x ".repeat(400) })].length).toBe(300);
  });
});

it("keeps a script equal to the printed number and ignores trailing powers when inferring labels", () => {
  expect(floatAlt({ kind: "equation", text: "a_(3) = z^(3) (3)", number: "3" })).toBe(
    "Equation (3): a_(3) = z^(3)",
  );
  expect(floatAlt({ kind: "equation", text: "b = y^(3)" })).toBe("Equation: b = y^(3)");
});

describe("W-2400 missing letters in equation descriptions", () => {
  const words = new Map([
    ["Xa��", "Xavg"],
    ["Y���", "Ysum"],
  ]);
  it("uses only complete terms in a single font and leaves the source unchanged", () => {
    const text = "Xa�� = Y��� / X";
    expect(repairEquationAlt(text, [words])).toBe("Xavg = Ysum / X");
    expect(text).toBe("Xa�� = Y��� / X");
    expect(repairEquationAlt("𝑋𝑎��", [words])).toBe("𝑋𝑎vg");
  });

  it("leaves parts of other words, conflicting readings and unknown glyphs alone", () => {
    const text = "Xa�� + ZXa�� + Xa��7 + ���";
    expect(repairEquationAlt(text, [words])).toBe("Xavg + ZXa�� + Xa��7 + ���");
    expect(repairEquationAlt(text, [words, new Map([["Xa��", "Xalt"]])])).toBe(text);
    expect(repairEquationAlt(text, [new Map([["Xa��", null]])])).toBe(text);
  });
});
