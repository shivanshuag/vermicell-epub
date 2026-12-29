// WP-DR round: maths set in TeX's text style read in place. A symbol font's low codes (W-1340),
// limits that are another row's scripts (W-1341), fractions' lines and terms (W-1342, W-1343),
// radicals (W-1344), tall bars drawn in pieces (W-1345), scripts of scripts (W-1346), a text
// line's hanging sign beside a display (W-1347) and TeX's largest brackets (W-1348).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, page as linesPage, line as textLine, run as textRun } from "../../test/lines.ts";
import { full, region, stack, stats, words } from "../../test/synthetic-lines.ts";
import type { ItemsPage, Line, PageLines, PathBox } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines, hangs, stackedBars } from "./s3-lines.ts";
import { bracketTerm, nestScripts, plainScripts, scriptText, termText } from "./s3-scripts.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import {
  detectPageFloats,
  floatMetrics,
  hangsByBox,
  shareOutPieces,
  thickenHairlines,
} from "./s16-floats.ts";

const bar = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0.4 },
  stroke: true,
  fill: false,
});
const lines = (p: ItemsPage): Line[] => buildLines(cleanRuns(p), 0);
const texts = (p: ItemsPage): string[] => lines(p).map((l) => l.text);
/** The line's text with its scripts marked, as the EPUB writes them. */
const marked = (l: Line | undefined): string =>
  (l?.runs ?? [])
    .map((r) =>
      r.script === "sup" ? `^{${r.text}}` : r.script === "sub" ? `_{${r.text}}` : r.text,
    )
    .join("");

describe("W-1340 a TeX symbol font's low codes", () => {
  it("reads code 0x1D in a symbol font as ≫ (should fire)", () => {
    const p = itemsPage([
      item("we assume that", 50, 100, { width: 60 }),
      item("a", 112, 100, { width: 5 }),
      item("\u001d", 119, 100, { width: 10, font: "f2" }),
      item("1 here.", 131, 100, { width: 30 }),
    ]);
    p.fonts.f2 = { id: "f2", name: "ABCDEF+CMSY10" };
    expect(texts(p)[0]).toContain("a ≫ 1 here.");
  });

  it("leaves a control character in a text font alone (should not fire)", () => {
    const p = itemsPage([item("we assume \u001d that", 50, 100)]);
    expect(texts(p)[0]).not.toContain("≫");
  });
});

describe("W-1341 a script of another row is no limit", () => {
  // "f̂" with a subscript λ in the line above; a sum's upper limit P under it, in the next line.
  const page = (touching: boolean) => {
    const p = itemsPage([
      item("observing that", 50, 100, { width: 60 }),
      item("f", 112, 100, { width: 5 }),
      item("λ", touching ? 117 : 121, 102, { size: 7, width: 4 }),
      item("only depends", 140, 100, { width: 60 }),
      item("the product", 50, 115, { width: 50 }),
      item("P", 117.5, 107, { size: 7, width: 4 }),
      // The sum hangs from its baseline (its box lies under it).
      item("∑", 116, 106.5, { width: 10, height: 13, y: 106 }),
      item("j=1", 116, 121, { size: 7, width: 9 }),
      item("f(x) between them.", 130, 115, { width: 80 }),
    ]);
    return p;
  };

  it("keeps λ as f's subscript, not the sum's limit (should fire)", () => {
    const got = lines(page(true));
    const sum = got.find((l) => l.text.includes("∑"));
    expect(sum?.text).not.toContain("λ");
    expect(got.find((l) => l.text.includes("observing"))?.text).toContain("λ");
  });

  it("takes a small run over the sum and clear of any letter as its limit (should not fire)", () => {
    const got = lines(page(false));
    expect(got.find((l) => l.text.includes("∑"))?.text).toContain("λ");
  });
});

describe("W-1341 (changed in WP-HC) a sum's limit under it, over the next line's sum", () => {
  // Two lines of text-style sums set close: the upper line's lower limit "j=1" hangs just under
  // its sum's box, over the sum of the line under it, whose upper limit is "k".
  const page = () =>
    itemsPage([
      item("with b +", 20, 100, { width: 39 }),
      item("∑", 60, 93, { width: 8, height: 6.7, y: 92.4 }),
      item("j", 68.6, 102.6, { size: 7.3, width: 2.8, height: 4.5, y: 99.4 }),
      item("=1", 71.4, 102.6, { size: 7.3, width: 7, height: 4.5, y: 99.4 }),
      item("c x and more words", 82, 100, { width: 80 }),
      item("then b +", 20, 114.3, { width: 44 }),
      item("∑", 66, 107.3, { width: 8, height: 6.7, y: 106.7 }),
      item("k", 74, 110.1, { size: 7.3, width: 3, height: 4.5, y: 106.9 }),
      item("j=1", 74, 116.9, { size: 7.3, width: 9, height: 4.5, y: 113.7 }),
      item("d y < e.", 86, 114.3, { width: 40 }),
    ]);

  it("keeps the limit and the rest of it with the sum it follows (should fire)", () => {
    const got = lines(page());
    const upper = got.find((l) => l.text.includes("with b"));
    const lower = got.find((l) => l.text.includes("then b"));
    expect(lower?.text).toContain("∑");
    expect(upper?.text).toContain("j=1");
    expect([...(lower?.text ?? "")].filter((c) => c === "j")).toHaveLength(1);
  });
});

describe("W-1342 a fraction's line, height and terms", () => {
  it("sets a fraction beside a hanging sum on its bar's line, not the sum's (should fire)", () => {
    // "K(x) = 1/P ∑ f": the ∑ hangs from y=108 (its box under it); the bar is on the axis 125.5.
    const p = itemsPage([
      item("We then have a sentence", 50, 108, { width: 230 }),
      item("K(x) =", 50, 128, { width: 30 }),
      item("1", 84, 124, { size: 7, width: 3.5 }),
      item("P", 83.5, 132, { size: 7, width: 5 }),
      item("∑", 90, 120.5, { width: 10, height: 13, y: 120 }),
      item("f(x) and more words here.", 103, 128, { width: 120 }),
    ]);
    p.paths = [bar(83, 125.5, 6)];
    const got = texts(p);
    expect(got).toHaveLength(2);
    expect(got[1]).toContain("K(x) = 1/P");
  });

  it("keeps a fraction over its host's axis as a superscript (should fire)", () => {
    // "K^{1/2} = U": the bar sits 0.3 em over the line's axis (125.5).
    const p = itemsPage([
      item("and set", 50, 128, { width: 30 }),
      item("K", 84, 128, { width: 7 }),
      item("1", 92, 121.5, { size: 5, width: 2.5 }),
      item("2", 92, 127, { size: 5, width: 2.5 }),
      item("= U and so on.", 98, 128, { width: 60 }),
    ]);
    p.paths = [bar(91.8, 122.6, 3)];
    const l = lines(p)[0];
    expect(marked(l)).toContain("K^{1/2}");
  });

  it("puts a fraction on the line when its bar is on the axis (should not fire)", () => {
    const p = itemsPage([
      item("and set", 50, 128, { width: 30 }),
      item("K =", 84, 128, { width: 16 }),
      item("1", 102, 124, { size: 7, width: 3.5 }),
      item("2", 102, 132, { size: 7, width: 3.5 }),
      item("U and so on.", 108, 128, { width: 60 }),
    ]);
    p.paths = [bar(101.8, 125.5, 4)];
    const l = lines(p)[0];
    expect(l?.text).toContain("K = 1/2 U");
    expect(marked(l)).not.toContain("^{1/2}");
  });

  it("takes the terms' size from their letters, not brackets set larger (should fire)", () => {
    // "(B(z))⁻¹ / P": the brackets are 10 pt round a 7 pt term, beside a 10 pt line.
    const p = itemsPage([
      item("arises since", 50, 128, { width: 50 }),
      item("(", 104, 123.5, { size: 10, width: 3 }),
      item("B(z)", 107, 123.5, { size: 7, width: 12 }),
      item(")", 119, 123.5, { size: 10, width: 3 }),
      item("−1", 122, 119.5, { size: 5, width: 5 }),
      item("P", 110, 132, { size: 7, width: 5 }),
      item("is symmetric here.", 130, 128, { width: 70 }),
    ]);
    p.paths = [bar(104, 125.5, 23)];
    expect(texts(p)[0]).toContain("(B(z))⁻¹/P is symmetric");
  });

  it("brackets a product but not one symbol with its scripts", () => {
    expect(bracketTerm("dᵢ")).toBe("dᵢ");
    expect(bracketTerm("c₁′")).toBe("c₁′");
    expect(bracketTerm("P²dᵢ⁴")).toBe("(P²dᵢ⁴)");
    expect(bracketTerm("1+dᵢ")).toBe("(1+dᵢ)");
    expect(bracketTerm("(B₍ᵢ₎(z))⁻¹")).toBe("(B₍ᵢ₎(z))⁻¹");
  });
});

describe("W-1343 a fraction inside a script", () => {
  it("reads e^{−(i−1)/2} as one superscript (should fire)", () => {
    const p = itemsPage([
      item("decay with", 50, 128, { width: 45 }),
      item("e", 98, 128, { width: 5 }),
      item("−", 103.5, 123, { size: 7, width: 5 }),
      item("(i−1)", 109, 121.5, { size: 5, width: 11 }),
      item("2", 113, 127, { size: 5, width: 2.5 }),
      item("for all i.", 124, 128, { width: 35 }),
    ]);
    p.paths = [bar(109, 122.6, 11)];
    const l = lines(p)[0];
    expect(marked(l)).toContain("^{(i−1)/2}");
  });
});

describe("W-1344 a radical on its radicand", () => {
  // TeX's √ from the symbol font: its box lies over the radicand, and the rule starts at its end.
  const page = (radicand: string, width: number) => {
    const p = itemsPage([
      item("the decay of O(", 50, 128, { width: 62 }),
      // The sign's box stands over its baseline, which lies 0.8 em over the radicand's.
      item("√", 112, 120, { width: 8, height: 10, y: 111 }),
      item(radicand, 120, 128, { width }),
      item(") on the error.", 121 + width, 128, { width: 60 }),
    ]);
    p.paths = [bar(120, 118.4, width)];
    return p;
  };

  it("joins the √ to its radicand's line, in brackets for more than one symbol (should fire)", () => {
    const got = texts(page("N log N", 30));
    expect(got).toHaveLength(1);
    expect(got[0]).toContain("O(√(N log N)) on the error.");
  });

  it("writes one symbol under the root without brackets", () => {
    const got = texts(page("N", 7));
    expect(got).toHaveLength(1);
    expect(got[0]).toContain("O(√N) on the error.");
  });

  it("leaves a √ with no rule from its end alone (should not fire)", () => {
    const p = page("N", 7);
    p.paths = [];
    expect(texts(p).join(" | ")).not.toContain("O(√N)");
  });
});

describe("W-1345 a tall bar drawn in pieces is one sign", () => {
  const page = (stacked: boolean) =>
    itemsPage([
      item("Recall that", 50, 128, { width: 45 }),
      // Two pieces of each bar, hanging (their boxes under their baselines).
      item("∣", 98, 119.5, { width: 3, height: 6.4, y: 119 }),
      item("∣", stacked ? 98 : 104, 125.5, { width: 3, height: 6.4, y: 125 }),
      item("Tr(B) − Tr(C)", 102, 128, { width: 60 }),
      item(")∣", 162, 119.5, { width: 6, height: 6.4, y: 119 }),
      item("∣", 165, 125.5, { width: 3, height: 6.4, y: 125 }),
      item("≤ 1/d here.", 170, 128, { width: 50 }),
    ]);

  it("makes the stacked pieces one bar in the sentence (should fire)", () => {
    const got = texts(page(true));
    expect(got).toHaveLength(1);
    expect(got[0]).toContain("∣Tr(B) − Tr(C))∣ ≤ 1/d here.");
  });
});

describe("W-1345 (changed) norm bars opening two rows stay two", () => {
  // biome-ignore lint/suspicious/noExplicitAny: hand-made runs
  const norm = (y: number): any => ({
    text: "∥",
    x: 100,
    y,
    width: 6,
    height: 11.3,
    baseline: y + 9,
    size: 12,
    font: "f1",
    order: y,
  });

  it("keeps two bars a quarter of an em apart (should not fire)", () => {
    expect(stackedBars([norm(100), norm(114.4)])).toHaveLength(2);
  });

  it("still joins pieces that touch", () => {
    const got = stackedBars([norm(100), norm(110.8)]);
    expect(got).toHaveLength(1);
    expect(got[0]?.height).toBeCloseTo(22.1, 1);
  });
});

describe("W-1346 a script's own script", () => {
  it("writes the inverse of a subscript into it (should fire)", () => {
    // "‖y‖_{K^{−1}}": K a 7 pt subscript, −1 a 5 pt superscript of K.
    const p = itemsPage([
      item("We denote by", 50, 128, { width: 55 }),
      item("‖y‖", 108, 128, { width: 14 }),
      item("K", 122, 130, { size: 7, width: 5 }),
      item("−1", 127.2, 127.5, { size: 5, width: 5 }),
      item("the norm.", 136, 128, { width: 40 }),
    ]);
    expect(marked(lines(p)[0])).toContain("‖y‖_{K⁻¹}");
  });

  it("reads limits on both sides of the line as siblings (should not fire)", () => {
    const runs = [
      { text: "P", x: 10, width: 5, size: 7, baseline: 96, y: 90, height: 7 },
      { text: "=1", x: 15.2, width: 8, size: 7, baseline: 106, y: 100, height: 7 },
    ].map((r) => ({ ...r, font: "f1", order: 0 }));
    // biome-ignore lint/suspicious/noExplicitAny: a hand-made run
    expect(nestScripts(runs as any, () => true, 100)).toHaveLength(2);
  });

  it("writes a fraction term's scripts as scripts", () => {
    const run = (text: string, x: number, size: number, baseline: number) => ({
      text,
      x,
      width: 4,
      size,
      baseline,
      y: baseline - size,
      height: size,
      font: "f1",
      order: 0,
    });
    // biome-ignore lint/suspicious/noExplicitAny: hand-made runs
    const t = termText([run("P", 10, 7, 100), run("2", 14, 5, 97), run("d", 18, 7, 100)] as any);
    expect(t).toBe("P²d");
    // (Changed in WP-DS, W-1381: a script with no Unicode form is marked, written as markup.)
    expect(plainScripts(scriptText("K", "sub"))).toBe("_K");
    expect(scriptText("−1", "sup")).toBe("⁻¹");
  });
});

describe("W-1348 TeX's largest bracket hangs on its row", () => {
  it("joins a \\Bigg bracket 1.5 em over the axis to its row (should fire)", () => {
    const p = itemsPage([
      item("yields the bound", 50, 108, { width: 230 }),
      // Axis at 150.5; the brackets' tops (their baselines) 14.5 pt over it.
      item("[", 60, 136, { width: 5, height: 6.4, y: 135.5 }),
      item("E (Tr [M])", 66, 153, { width: 50 }),
      item("]", 117, 136, { width: 5, height: 6.4, y: 135.5 }),
      item("whereas the rest.", 125, 153, { width: 70 }),
    ]);
    const got = texts(p);
    expect(got).toHaveLength(2);
    expect(got[1]).toContain("[E (Tr [M])] whereas");
  });
});

const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
const prose = (from: number, n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    textLine(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
  );
const equations = (p: PageLines) =>
  detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "equation");

describe("W-1349 a display's group reaches across its fraction bars", () => {
  // A long numerator set 0.45 em over its bar and a denominator just under it: 6 pt apart.
  const build = (withBar: boolean) => {
    const num = textLine("d P Tr ( B w w B )", 150, 240, { style: maths });
    const den = textLine("1 + d g ( z )", 175, 256, { style: maths });
    return linesPage(0, [...prose(0, 14, 60), num, den, ...prose(20, 14, 280)], {
      paths: withBar ? [bar(148, 246.5, 95)] : [],
    });
  };

  it("makes one picture of the numerator, bar and denominator (should fire)", () => {
    expect(equations(build(true))).toHaveLength(1);
  });

  it("leaves the two rows apart with no bar between them (should not fire)", () => {
    expect(equations(build(false))).toHaveLength(2);
  });
});

describe("W-1351 the next row of a derivation", () => {
  const build = (lead: string) => {
    const first = textLine("E [ | m − E m | ] ≤ K E ( ∑ | x | )", 140, 250, { style: maths });
    const next = textLine(`${lead} K ( N ( 2 / d ) ) P`, 170, 269, { style: maths });
    return linesPage(0, [...prose(0, 14, 60), first, next, ...prose(20, 14, 300)]);
  };

  it("joins a row opening with a relation, 9 pt under the display (should fire)", () => {
    expect(equations(build("≤"))).toHaveLength(1);
  });

  it("leaves a row that opens with a letter apart (should not fire)", () => {
    expect(equations(build("Q"))).toHaveLength(2);
  });
});

describe("W-1350 a run of big brackets hangs whatever its length", () => {
  const big = (text: string) => ({
    text,
    x: 100,
    y: 99.6,
    width: 13,
    height: 6.4,
    baseline: 100,
    size: 10,
    font: "f1",
    order: 0,
  });

  it("hangs three closing big brackets (should fire)", () => {
    // biome-ignore lint/suspicious/noExplicitAny: a hand-made run
    expect(hangs(big(")])") as any)).toBe(true);
  });

  it("does not hang three letters (should not fire)", () => {
    // biome-ignore lint/suspicious/noExplicitAny: a hand-made run
    expect(hangs(big("abc") as any)).toBe(false);
  });
});

describe("W-1352 a display sum with wide limits under it", () => {
  const page = (wide: boolean) =>
    itemsPage([
      item("Using the formula, we get:", 50, 80, { width: 110 }),
      // Two display sums hanging from their tops, each with a limit under it.
      item("∑", 100, 100, { width: 14.4, height: 6.4, y: 99.6 }),
      item("∑", 150, 100, { width: 14.4, height: 6.4, y: 99.6 }),
      item("i = 1, . . . , N", 85, 121, { size: 7, width: 45 }),
      item("p ∈ P, p ≤ K", 136, 121, { size: 7, width: wide ? 54 : 42 }),
      item("E [ x ] = 0.", 207, 109.5, { width: 45 }),
    ]);

  it("sets both sums on the row of the term 2 em past them (should fire)", () => {
    const row = lines(page(true)).find((l) => l.text.includes("E [ x ]"));
    expect(row?.runs.filter((r) => r.text === "∑")).toHaveLength(2);
  });
});

describe("W-1353 a slash over a relation is its negation", () => {
  it("reads TeX's \\not over ∈ as ∉, in one line (should fire)", () => {
    const p = itemsPage([
      item("given by blocks with l /", 50, 100, { width: 100 }),
      item("∈", 146, 100, { width: 6.6 }),
      item("I and the rest of them.", 156, 100, { width: 90 }),
    ]);
    expect(texts(p)).toEqual(["given by blocks with l ∉ I and the rest of them."]);
  });

  it("leaves a slash clear of the relation alone (should not fire)", () => {
    const p = itemsPage([
      item("the ratio a /", 50, 100, { width: 60 }),
      item("= b holds.", 114, 100, { width: 40 }),
    ]);
    expect(texts(p).join(" ")).not.toContain("≠");
  });
});

describe("W-1354 arrows and relations in stacked scripts", () => {
  it("reads the subscripts before the superscripts (should fire)", () => {
    const p = itemsPage([
      item("so that", 30, 100, { width: 18 }),
      item("f", 50, 100, { width: 5 }),
      // pdf.js gives the pieces apart, interleaved in x: λ ( RF ↘ 0 ) ,γ
      item("λ", 55, 103, { size: 7, width: 4.7 }),
      item("(", 56.1, 95, { size: 7, width: 3.1 }),
      item("RF", 59.2, 95, { size: 7, width: 11.1 }),
      item("↘", 59.7, 103, { size: 7, width: 7.9 }),
      item("0", 67.7, 103, { size: 7, width: 4 }),
      item(")", 71.4, 95, { size: 7, width: 3.1 }),
      item(",γ", 71.7, 103, { size: 7, width: 6.6 }),
      item("(x) is unbiased.", 79, 100, { width: 60 }),
    ]);
    // Subscripts first, then the superscripts, as TeX's f^{(RF)}_{λ↘0,γ} reads.
    expect(marked(lines(p)[0])).toContain("f_{λ}_{↘}_{0}_{,γ}^{(}^{RF}^{)}(x)");
  });
});

describe("W-1355 hairlines in equation pictures are drawn two pixels thick", () => {
  /** A white picture 20 x 10 with dark rows `rows` from x 4 to 15. */
  const picture = (rows: number[]) => {
    const data = new Uint8ClampedArray(20 * 10 * 4).fill(255);
    for (const y of rows) for (let x = 4; x < 16; x++) data.set([0, 0, 0, 255], (y * 20 + x) * 4);
    return { data, width: 20, height: 10 };
  };
  const dark = (p: ReturnType<typeof picture>, y: number) =>
    (p.data[(y * 20 + 8) * 4] as number) < 128;

  it("copies a one-pixel minus onto the row under it (should fire)", () => {
    const p = picture([4]);
    expect(thickenHairlines(p)).toBe(12);
    expect(dark(p, 4) && dark(p, 5)).toBe(true);
    expect(dark(p, 6)).toBe(false);
  });

  it("leaves a two-pixel stroke and clear pixels alone (should not fire)", () => {
    const p = picture([4, 5]);
    expect(thickenHairlines(p)).toBe(0);
    const clear = { data: new Uint8ClampedArray(20 * 10 * 4), width: 20, height: 10 };
    expect(thickenHairlines(clear)).toBe(0);
  });
});

describe("W-1356 Latin Modern's maths fonts use TeX's symbol codes", () => {
  const page = (symbols: string, italic: string) => {
    const p = itemsPage([
      item("so that", 50, 100, { width: 30 }),
      item("x", 84, 100, { width: 5, font: "f3" }),
      item("7→", 92, 100, { width: 12, font: "f2" }),
      item("`(w) and", 108, 100, { width: 35, font: "f3" }),
      item("i", 146, 100, { width: 4, font: "f3" }),
      // The slash of \\not from the symbol font, set over the "=" of the text font.
      item("6", 152, 100, { width: 5, font: "f2" }),
      item("= j here.", 152, 100, { width: 40 }),
    ]);
    p.fonts.f2 = { id: "f2", name: symbols };
    p.fonts.f3 = { id: "f3", name: italic };
    return texts(p).join(" ");
  };

  it("reads the codes in LMMathSymbols and LMMathItalic (should fire)", () => {
    const got = page("ABCDEF+LMMathSymbols10-Regular", "ABCDEF+LMMathItalic7-Bold");
    expect(got).toContain("↦");
    expect(got).toContain("ℓ(w)");
    expect(got).toContain("≠");
  });

  it("leaves a text font's digits alone (should not fire)", () => {
    const got = page("ABCDEF+LMRoman10-Regular", "ABCDEF+LMRoman10-Italic");
    expect(got).toContain("6");
    expect(got).not.toContain("≠");
    expect(got).toContain("`(w)");
  });
});

describe("W-1357 a comma after a radicand", () => {
  it("closes the radicand before a comma set at the rule's end (should fire)", () => {
    const p = itemsPage([
      item("the step max{", 50, 128, { width: 62 }),
      item("√", 112, 120, { width: 8, height: 10, y: 111 }),
      item("t + 1", 120, 128, { width: 20 }),
      item(",", 140, 128, { width: 3 }),
      item("T } here.", 146, 128, { width: 40 }),
    ]);
    // The rule runs on over the comma, as TeX's does when the comma sits close.
    p.paths = [bar(120, 118.4, 23)];
    expect(texts(p).join(" ")).toContain("√(t + 1),");
  });
});

describe("W-1357 (changed) a radicand at the head of a run", () => {
  // "z = 4√2, which …": the "√" set 0.8 em over the line, its rule over the "2" only, and the
  // "2" the first character of the run that goes on with the sentence.
  const build = (ruleWidth: number) => {
    const p = itemsPage([
      item("will be at z = 4", 50, 170, { width: 80, size: 11 }),
      item("√", 130, 161, { width: 9, height: 11, y: 152.5, size: 11 }),
      item("2, which puts it at the right place.", 139, 170, { width: 180, size: 11 }),
    ]);
    p.paths = [bar(139, 160.8, ruleWidth)];
    return texts(p);
  };

  it("puts the root on the line, over its first character (should fire)", () => {
    const got = build(5);
    expect(got).toHaveLength(1);
    expect(got[0]).toContain("z = 4√2, which puts it");
  });
});

describe("W-1358 a paragraph's last line is no display", () => {
  // A list item's body set 2 em in from the column, full to its right, then its last line:
  // a prose word and some maths ("ensure λ̃(λ) = λ∗."), a line pitch under it.
  const build = (skip: number) => {
    const body = Array.from({ length: 4 }, (_, k) =>
      textLine(bodyText(1, 20 + k, 60).padEnd(60, "x"), 70, 240 + 12 * k),
    );
    const bl = 288 + skip;
    const end = textLine("", 70, bl, {
      runs: [textRun("ensure", 70, bl), textRun("λ(λ) = λ∗.", 103, bl, { style: maths })],
    });
    return linesPage(0, [...prose(0, 14, 60), ...body, end, ...prose(30, 14, 320)]);
  };

  it("leaves the line in its paragraph (should fire)", () => {
    expect(equations(build(0))).toHaveLength(0);
  });

  it("still takes the line set a display skip under the text (should not fire)", () => {
    expect(equations(build(10))).toHaveLength(1);
  });
});

describe("W-1359 a line ending on a relation runs on", () => {
  // "… this yields E[L(f)] =" then "L(f) + O(1/P) as …", 7 pt further apart than the line
  // pitch because the second line's scripts reach up 7 pt over the first's.
  const build = (end: string) => {
    const ls = stack([full(words(60)), full(`${words(50)}${end}`), full(`L(f) + ${words(50)}`)]);
    const l = ls[2];
    if (l) {
      l.baseline += 7;
      // (Changed in WP-DS: the letters move down with their baseline; W-1382 measures their
      // own reach, so only the line's box reaches up.)
      for (const r of l.runs) {
        r.baseline += 7;
        r.y += 7;
      }
      l.box.height += 7;
    }
    return buildParagraphs(
      { pageIndex: 0, regions: [region(ls)], notes: [], continuesNote: false },
      stats(),
    );
  };

  it("keeps the expression's next line in the paragraph (should fire)", () => {
    expect(build(" =")).toHaveLength(1);
  });

  // (Changed in WP-DS: a full line ending in a word runs on too, W-1384; a sentence's end
  // still splits.)
  it("still splits after a line ending a sentence (should not fire)", () => {
    expect(build(" sed.")).toHaveLength(2);
  });
});

describe("W-1352 (changed) a big sign known by its box", () => {
  // An integral from a font with no Unicode map, read as "ˆ" (a modifier letter): one glyph
  // 2.2 em tall hanging from its baseline at the top of its box.
  const sign = (text: string, height: number) =>
    textRun(text, 150, 141, { y: 141, height, width: 6, size: 11, style: maths });

  it("takes a lone tall glyph hanging from its baseline for a big sign (should fire)", () => {
    expect(hangsByBox(sign("ˆ", 24.4))).toBe(true);
  });

  it("does not take a letter, or a glyph of text height (should not fire)", () => {
    expect(hangsByBox(sign("Q", 24.4))).toBe(false);
    expect(hangsByBox(sign("ˆ", 11))).toBe(false);
    expect(hangsByBox(textRun("ˆ", 150, 165, { y: 141, height: 24.4, size: 11 }))).toBe(false);
  });
});

describe("W-1352 (changed) a piece two displays hold", () => {
  // The integral of the upper display (y 98 to 122) was also taken by the display under it
  // (rows from 116 down), which then began higher and was read first.
  const build = () => {
    const sign = textLine("ˆ", 266, 98, { y: 97.8, height: 24.4, style: maths });
    const upper = textLine("f 2 d x = 1 + O ( M ) ,", 284, 113, { style: maths });
    const lower = textLine("f 4 d x ∼ M d ,", 284, 141.5, { style: maths });
    const under = textLine("T", 266, 127, { style: maths });
    const box = (ls: Line[]) => {
      const x = Math.min(...ls.map((l) => l.box.x));
      const y = Math.min(...ls.map((l) => l.box.y));
      const r = Math.max(...ls.map((l) => l.box.x + l.box.width));
      const b = Math.max(...ls.map((l) => l.box.y + l.box.height));
      return { x, y, width: r - x, height: b - y };
    };
    const a = { lines: [lower, under, sign], box: box([lower, under, sign]) };
    const b = { lines: [upper, sign], box: box([upper, sign]) };
    return { a, b, sign };
  };

  it("leaves it to the display it opens and shrinks the other (should fire)", () => {
    const { a, b, sign } = build();
    shareOutPieces([a, b]);
    expect(a.lines).not.toContain(sign);
    expect(b.lines).toContain(sign);
    expect(a.box.y).toBeGreaterThan(b.box.y);
  });

  it("leaves a piece one display holds alone (should not fire)", () => {
    const { a, b, sign } = build();
    b.lines = b.lines.filter((l) => l !== sign);
    shareOutPieces([a, b]);
    expect(a.lines).toContain(sign);
  });
});

describe("W-1349 a long denominator set in a text face", () => {
  const fraction = (width: number, last: string) => {
    const p = linesPage(
      0,
      [
        ...prose(0, 12, 52),
        textLine("α + β", 195, 240, { width: 30, style: maths }),
        textLine("Q =", 130, 248, { width: 22 }),
        textLine("(4)", 355, 248),
        textLine(last, 160, 260, { width: 100 }),
        ...prose(12, 12, 290),
      ],
      { paths: [bar(160, 245, width)] },
    );
    return equations(p).find((f) => f.number === "4");
  };
  const denominator = "1 + (pqr) (abc) + (x) (y) (θ)";
  it("takes in a denominator aligned with both ends of its bar", () => {
    expect(fraction(100, denominator)?.text).toContain("pqr");
  });
  it("leaves a nearby rule and prose alone", () => {
    expect(fraction(130, denominator)?.text).not.toContain("pqr");
    expect(fraction(100, "the first + the second value in table θ")?.text).not.toContain("value");
  });
});

describe("W-1351 an addition continued over three rows", () => {
  const display = (end: string, numbered = true, finish = "x + y + z", beside?: Line) => {
    const p = linesPage(0, [
      ...prose(0, 12, 52),
      textLine(`α + β + γ ${end}`, 110, 236, { width: 178, style: maths }),
      textLine("f(t) + g(θ) +", 80, 255, { width: 225 }),
      ...(beside ? [beside] : []),
      textLine(finish, 80, 274, { width: 95, style: maths }),
      ...(numbered ? [textLine("(3)", 355, 274)] : []),
      ...prose(12, 12, 300),
    ]);
    return equations(p);
  };
  it("includes the middle row when both rows end with a plus", () => {
    const displays = display("+");
    expect(displays).toHaveLength(1);
    expect(displays[0]?.number).toBe("3");
    expect(displays[0]?.text).toContain("f(t)");
  });
  it("does not borrow the number of a new equality to admit an intermediate row", () => {
    const displays = display("+", true, "x = y + z");
    expect(displays).toHaveLength(2);
    expect(displays[0]?.text).not.toContain("f(t)");
    expect(displays[1]?.number).toBe("3");
  });
  it("leaves an addend in the prose row it belongs to", () => {
    const beside = textLine("the sum is", 308, 252, { width: 60 });
    const displays = display("+", true, "x + y + z", beside);
    expect(displays).toHaveLength(2);
    expect(displays.some((f) => f.text.includes("f(t)"))).toBe(false);
  });
  it("keeps a complete expression apart from the next line", () => {
    expect(display(".")).toHaveLength(2);
    expect(display("+", false)).toHaveLength(2);
  });
});
