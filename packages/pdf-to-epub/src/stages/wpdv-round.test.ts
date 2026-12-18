// WP-DV round: displays set off from the text (W-1420), lone marks and stops (W-1421), a
// display picture without its neighbours' specks (W-1422), drawn proof marks (W-1423), maths
// alphabets (W-1424), operator names (W-1425), slash fractions (W-1426) and fractions in a
// script (W-1427).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { FloatRegion, Line, Paragraph, RawItem } from "../types.ts";
import { cleanRuns, mathAlphabet } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { loneStop } from "./s9-paragraphs.ts";
import { cropBox, detectPageFloats, floatMetrics, neighbourBands } from "./s16-floats.ts";
import { linesToInlines } from "./s18-inlines.ts";

const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };

/** Prose lines of 64 characters (320pt wide at 10pt) from baseline y, 12pt apart. */
const prose = (pageIndex: number, from: number, n: number, y: number, chars = 64): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(pageIndex, from + k, chars).padEnd(chars, "x"), 50, y + 12 * k),
  );

describe("W-1420 a row of maths set off from the text is a display", () => {
  const withRow = (gap: number, text = "f(x) = a + b + c + d + e − g", chars = 64) => {
    // A formula as wide as the column, flush with it: W-92's inset and width tests miss it.
    const row = line(text, 50, 216 + gap, {
      row: 216 + gap,
      style: maths,
      width: 5 * chars - 2,
    });
    const p = page(0, [
      ...prose(0, 0, 14, 60, chars),
      row,
      ...prose(0, 20, 14, 216 + 2 * gap, chars),
    ]);
    detectPageFloats(p, floatMetrics([p]));
    return p.lines.find((l) => l.text === row.text);
  };

  it("makes a full-width row set off by display skips a picture", () => {
    expect(withRow(20)?.furniture).toBe("float");
  });

  it("leaves a full-width row set at the paragraph's pitch as text", () => {
    expect(withRow(12)?.furniture).toBeUndefined();
  });

  it('leaves an item of a list ("d) …") as text', () => {
    expect(withRow(20, "d) f(x) = a + b + c + d + e − g")?.furniture).toBeUndefined();
  });

  it("leaves a row too wide to show at a legible size on the standard column as text", () => {
    // 42 em of a 42 em column: the standard column (26 em) would show it at 0.62 of body size.
    expect(withRow(20, undefined, 84)?.furniture).toBeUndefined();
    // 34 em: shown at 0.76 of body size.
    expect(withRow(20, undefined, 68)?.furniture).toBe("float");
  });

  it("leaves two set-off rows of a derivation as text when together they are too wide", () => {
    // Rows of 36 and 36.5 em, the second, under 1.5 em in (not W-92's inset), continuing the
    // first ("= …").
    const rows = (indent: number) => {
      const a = line("f(x) = a + b + c + d + e − g", 50, 236, {
        row: 236,
        style: maths,
        width: 360,
      });
      const b = line("= h + k + m + n + q − r", 50 + indent, 250, {
        row: 250,
        style: maths,
        width: 365,
      });
      const p = page(0, [...prose(0, 0, 14, 60, 90), a, b, ...prose(0, 20, 14, 270, 90)]);
      detectPageFloats(p, floatMetrics([p]));
      return [a, b].map((l) => p.lines.find((x) => x.text === l.text)?.furniture);
    };
    // Together 36.5 em: one picture at 0.71 of body size.
    expect(rows(0)).toEqual(["float", "float"]);
    // Together 37.9 em: it would show at 0.69 of body size.
    expect(rows(14)).toEqual([undefined, undefined]);
  });

  it("leaves a set-off row as text when the display beside it would make one too-wide picture", () => {
    // A left-hand side set off on its own row, and a two-row display (W-92's) beside it: drawn
    // side by side as one picture they are 38.5 em.
    const lhs = line("e(t) E(t, v) f(t) ≤", 50, 257, { row: 257, style: maths, width: 130 });
    const top = line("e(τ) E(τ, v) Q(τ) dτ + c + d", 186, 250, {
      row: 250,
      style: maths,
      width: 249,
    });
    const low = line("e(τ) E(τ, v) Q(τ) dτ + 2 + h", 186, 264, {
      row: 264,
      style: maths,
      width: 249,
    });
    const p = page(0, [...prose(0, 0, 14, 60, 90), lhs, top, low, ...prose(0, 20, 14, 282, 90)], {
      width: 600,
    });
    detectPageFloats(p, floatMetrics([p]));
    const at = (l: Line) => p.lines.find((x) => x.text === l.text)?.furniture;
    expect([at(lhs), at(top), at(low)]).toEqual([undefined, "float", "float"]);
    expect(p.floats?.map((f) => Math.round(f.box.width / 10))).toEqual([25]);
  });

  it("keeps a wide line that a W-92 display's picture takes in, as before", () => {
    // An inset display (W-92's) and a full-width maths row right under it: the display's
    // picture reaches the row, as it did before set-off rows were displays; that stays.
    const a = line("f(x) = a + b", 150, 236, { row: 236, style: maths, width: 150 });
    const b = line("= h + k + m + n + q − r + s + t + u + v + w + y", 50, 250, {
      row: 250,
      style: maths,
      width: 440,
    });
    const p = page(0, [...prose(0, 0, 14, 60, 90), a, b, ...prose(0, 20, 14, 270, 90)]);
    detectPageFloats(p, floatMetrics([p]));
    const at = (l: Line) => p.lines.find((x) => x.text === l.text)?.furniture;
    expect([at(a), at(b)]).toEqual(["float", "float"]);
  });
});

describe("W-1421 lone marks and lone stops", () => {
  const para = (text: string, stepBefore?: number, stepAfter?: number): Paragraph =>
    ({
      lines: [line(text, 200, 300)],
      box: { x: 200, y: 292, width: 3, height: 10 },
      stepBefore,
      stepAfter,
    }) as unknown as Paragraph;

  it("drops a stop standing alone, far from text and pictures", () => {
    expect(loneStop(para(".", 40, 40), 12, [])).toBe(true);
  });

  it("keeps a stop near a picture, or a word", () => {
    expect(loneStop(para(".", 40, 40), 12, [{ x: 100, y: 200, width: 200, height: 80 }])).toBe(
      false,
    );
    expect(loneStop(para("Yes.", 40, 40), 12, [])).toBe(false);
    expect(loneStop(para(".", 12, 40), 12, [])).toBe(false);
  });

  it("takes a lone closing mark beside a display into it", () => {
    // A display of two rows; the mark closing it is set level with its middle, apart from both.
    const top = line("K = ∑ c x + y", 160, 244, { row: 244, style: maths });
    const low = line("L = ∑ d x + z", 160, 255, { row: 255, style: maths });
    const mark = line(")∣", top.box.x + top.box.width + 8, 250, { row: 250, style: maths });
    const p = page(0, [...prose(0, 0, 14, 60), top, low, mark, ...prose(0, 20, 14, 290)]);
    detectPageFloats(p, floatMetrics([p]));
    expect(p.lines.find((l) => l.text === ")∣")?.furniture).toBe("float");
  });
});

describe("W-1422 a display's picture keeps none of its neighbours' ink", () => {
  const f = { id: "e1", kind: "equation" } as FloatRegion;
  const own = { ...line("x = y + z", 150, 250, { style: maths }), float: "e1" };
  const crop = { x: 140, y: 236, width: 100, height: 22 };

  it("masks the strip a neighbour's subscript reaches into, not the display's own ink", () => {
    // The line over it has a subscript whose ink reaches to 240.
    const over = line("a", 150, 236, {
      runs: [run("a", 150, 236, { ink: { top: 228, bottom: 240 } })],
    });
    const p = page(0, [over, own]);
    const bands = neighbourBands(f, crop, p, 10);
    expect(bands).toHaveLength(1);
    expect(bands[0]?.y).toBe(236);
    // Down to the subscript's reach, short of the display's own ink (242 less 1 for the stroke).
    expect((bands[0]?.y ?? 0) + (bands[0]?.height ?? 0)).toBeCloseTo(241, 1);
  });

  it("leaves a crop no neighbour reaches into alone", () => {
    const far = line("a b", 150, 200);
    expect(neighbourBands(f, crop, page(0, [far, own]), 10)).toEqual([]);
  });

  it("does not take an inline big bracket's font box over a display for its ink", () => {
    // "\big[" in the line over the display: its box hangs 4 em from the top of the bracket.
    const g = { id: "e2", kind: "equation", box: { x: 150, y: 240, width: 100, height: 30 } };
    const bracket = run("[", 200, 216, { y: 216, height: 40 });
    const over = line("such that [", 100, 226, { runs: [run("such that", 100, 226), bracket] });
    const row = { ...line("f = g + h", 150, 262, { style: maths }), float: "e2" };
    const c = cropBox(g as FloatRegion, page(0, [over, row]), 10);
    expect(c.y).toBeLessThan(240);
  });

  it("masks the room drawn under a hanging sign everywhere but under the sign", () => {
    const g = { id: "e3", kind: "equation", box: { x: 140, y: 240, width: 200, height: 20 } };
    const sum = run("∑", 160, 245, { y: 245, height: 8 });
    const row = {
      ...line("∑ x = y", 160, 255, { runs: [sum, run("x = y", 180, 255)] }),
      float: "e3",
    };
    const c = { x: 125, y: 234, width: 230, height: 38 };
    const bands = neighbourBands(g as FloatRegion, c, page(0, [row]), 10);
    // The strip from 0.6 em under the box (266) to the crop's foot, left and right of the sign.
    expect(bands.map((b) => [b.x, b.y, b.x + b.width])).toEqual([
      [125, 266, 155],
      [170, 266, 355],
    ]);
  });
});

const lines = (items: RawItem[], extra: Partial<ReturnType<typeof itemsPage>> = {}) =>
  buildLines(cleanRuns({ ...itemsPage(items), ...extra }), 0).map((l) => l.text);

describe("W-1423 an end-of-proof square drawn as rules is written", () => {
  const rules = (x: number, y: number, s: number) =>
    [
      { x, y, width: s, height: 0 },
      { x, y: y + s, width: s, height: 0 },
      { x, y, width: 0, height: s },
      { x: x + s, y, width: 0, height: s },
    ].map((box) => ({ box, stroke: true, fill: false }));

  it("ends the proof's last line with a square", () => {
    const got = lines([item("which ends the proof.", 50, 100)], {
      paths: rules(360, 93.5, 6.5),
    } as never);
    expect(got).toEqual(["which ends the proof. □"]);
  });

  it("writes a filled square drawn as one path", () => {
    const got = lines([item("which ends the proof.", 50, 100)], {
      paths: [{ box: { x: 360, y: 93.5, width: 6.5, height: 6.5 }, stroke: false, fill: true }],
    } as never);
    expect(got).toEqual(["which ends the proof. ■"]);
  });

  it("leaves a box with words after it (a tick box) alone", () => {
    const got = lines([item("Yes", 50, 100), item("No", 70, 100)], {
      paths: rules(62, 93.5, 6.5),
    } as never);
    expect(got.join(" ")).not.toMatch(/[□■]/u);
  });
});

describe("W-1424 TeX's maths alphabets", () => {
  it("writes the symbol font's capitals as script letters", () => {
    expect(mathAlphabet("N", "ABCDEF+CMSY10")).toBe("𝒩");
    expect(mathAlphabet("H", "CMSY10")).toBe("ℋ");
    expect(mathAlphabet("E", "XYZ+MSBM10")).toBe("𝔼");
    expect(mathAlphabet("R", "MSBM10")).toBe("ℝ");
    expect(mathAlphabet("g", "EUFM10")).toBe("𝔤");
    expect(mathAlphabet("N", "CMBSY10")).toBe("𝓝");
  });

  it("leaves other fonts, and the symbol font's signs, alone", () => {
    expect(mathAlphabet("N", "Times-Roman")).toBe("N");
    expect(mathAlphabet("≤", "CMSY10")).toBe("≤");
  });

  it("reads a script letter in a line", () => {
    const got = buildLines(
      cleanRuns({
        ...itemsPage([item("dimension", 50, 100), item("N", 100, 100, { font: "f2" })]),
        fonts: {
          f1: { id: "f1", name: "Times-Roman" },
          f2: { id: "f2", name: "ABCDEF+CMSY10" },
        },
      }),
      0,
    ).map((l) => l.text);
    expect(got[0]).toContain("𝒩");
  });
});

describe("W-1425 an operator's name split by italic correction is one word", () => {
  const page2 = (items: RawItem[]) =>
    buildLines(
      cleanRuns({
        ...itemsPage(items),
        fonts: {
          f1: { id: "f1", name: "Times-Roman" },
          f2: { id: "f2", name: "ABCDEF+CMMI10" },
        },
      }),
      0,
    ).map((l) => l.text);

  it("joins T r into Tr", () => {
    expect(page2([item("so T r(K) is", 50, 100, { font: "f2" })])[0]).toContain("Tr(K)");
  });

  it("leaves a product of other letters alone", () => {
    expect(page2([item("so T s(K) is", 50, 100, { font: "f2" })])[0]).toContain("T s(K)");
  });
});

describe("W-1426 a fraction set with a slash between small terms", () => {
  it("reads a raised numerator, a slash and a small denominator as one fraction", () => {
    const items = [
      item("where γ =", 50, 100),
      item("P", 96.5, 97, { size: 7, width: 4.5 }),
      item("/", 101.2, 100, { width: 3 }),
      item("N", 104.4, 101, { size: 7, width: 5 }),
      item("is fixed.", 112, 100),
    ];
    const runs = buildLines(cleanRuns(itemsPage(items)), 0)[0]?.runs ?? [];
    const frac = runs.find((r) => r.text === "P/N");
    expect(frac?.script).toBeUndefined();
    expect(frac?.baseline).toBe(100);
  });
});

describe("W-1427 a fraction in a script runs on from the script before it", () => {
  it("writes no space between a script's sign and its fraction", () => {
    const got = buildLines(
      cleanRuns(
        itemsPage([
          item("so K", 50, 100),
          item("−", 72, 96, { size: 7, width: 5.4 }),
          item("m/2", 78.8, 96, { size: 7, width: 10 }),
          item("is the kernel.", 92, 100),
        ]),
      ),
      0,
    );
    const runs = got[0]?.runs ?? [];
    const frac = runs.find((r) => r.text.includes("m/2"));
    expect(frac?.gapBefore).toBe("none");
  });
});

describe("W-60 in notes: a word's pieces that end up in one style are one span", () => {
  it("joins a bold maths letter outvoted by the plain one after it", () => {
    const bold = { ...maths, bold: true };
    const runs = [
      run("P u", 50, 100, { style: bold }),
      run("c", 65, 100, { style: maths }),
      run("(", 70, 100, { gapBefore: "space" }),
    ];
    const inl = linesToInlines([line("", 50, 100, { runs })]);
    const texts = inl.filter((i) => i.kind === "text").map((i) => i.text);
    expect(texts).toContain("uc");
  });
});
