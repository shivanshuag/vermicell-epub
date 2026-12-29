import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Block, FloatRegion } from "../types.ts";
import { detectPageFloats, floatMetrics, insertAt } from "./s16-floats.ts";

const prose = (y: number) => line(bodyText(0, y, 64), 50, y, { width: 320 });
const text = (from: number, n: number) => Array.from({ length: n }, (_, i) => prose(from + i * 12));

describe("W-1866 a display's number beside its other rows", () => {
  it("gives a fraction its number set level with the bar, on the denominator's row (should fire)", () => {
    // The number's row holds the fraction's lower row, which starts left of the upper row's end.
    const p = page(0, [
      ...text(42, 14),
      line("ρ(s) = F(s)", 150, 252, { width: 60 }),
      line("G(s) H(s)", 170, 266, { width: 50, row: 9 }),
      line("(8)", 355, 260, { row: 9 }),
      ...text(290, 14),
    ]);
    const f = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(f?.number).toBe("8");
  });

  it("leaves the number apart when prose shares its row (should not fire)", () => {
    const p = page(0, [
      ...text(42, 14),
      line("ρ(s) = F(s)", 150, 252, { width: 60 }),
      line("G(s) H(s)", 170, 266, { width: 50 }),
      line("which holds for every", 230, 260, { width: 100, row: 9 }),
      line("(8)", 355, 260, { row: 9 }),
      ...text(290, 14),
    ]);
    const f = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(f?.number).toBeUndefined();
  });
});

describe("W-1868 a display flush with the next column's start", () => {
  const at = (x: number, y: number, width: number, t: string): Block =>
    ({
      kind: "paragraph",
      id: t.slice(0, 8),
      pageIndex: 0,
      box: { x, y, width, height: 10 },
      content: [{ kind: "text", text: t }],
    }) as Block;
  const blocks = [
    at(51, 62, 238, "Detrended fluctuation analysis estimates"),
    at(51, 311, 18, "with"),
    at(306.1417, 62, 238, "Replacing the denominator yields"),
    at(306.1417, 330, 238, "the scale-wise slope for regressing"),
  ];
  const eq = (x: number): FloatRegion =>
    ({
      id: "eq",
      pageIndex: 0,
      kind: "equation",
      box: { x, y: 284, width: 238, height: 27 },
      text: "",
    }) as FloatRegion;

  it("goes in its own column when its ink starts a hair left of the column (should fire)", () => {
    expect(insertAt(blocks, eq(306.1414))).toBe(3);
  });

  it("still takes a short line left of it in its own column (should not fire)", () => {
    // A display centred in the left column, the short line under it at the margin.
    const left = { ...eq(100), box: { x: 100, y: 284, width: 150, height: 27 } } as FloatRegion;
    expect(insertAt(blocks, left)).toBe(1);
  });
});

describe("W-2176 a float after a sentence that runs past the page before's figure", () => {
  const block = (kind: string, pageIndex: number): Block =>
    ({ kind, id: `${kind}${pageIndex}`, pageIndex, content: [] }) as unknown as Block;
  const table = {
    id: "t",
    pageIndex: 1,
    kind: "table",
    box: { x: 50, y: 300, width: 300, height: 90 },
    text: "",
  } as FloatRegion;

  it("goes after the earlier page's figure, not before it (should fire)", () => {
    // The sentence is whole on page 0, its note is on page 1, and page 0's figure follows both.
    const blocks = [
      block("paragraph", 0),
      block("note", 1),
      block("figure", 0),
      block("paragraph", 2),
    ];
    expect(insertAt(blocks, table)).toBe(3);
  });

  it("goes before a later page's figure (should not fire)", () => {
    const blocks = [block("paragraph", 0), block("note", 1), block("figure", 2)];
    expect(insertAt(blocks, table)).toBe(2);
  });
});

describe("W-92 a big bracket hanging in the row under a display", () => {
  // Three numbered rows of a group, 15 pt apart; the last row has a "\\big(" whose box hangs
  // from a baseline 8 pt over the row's, so 0.76 em over that baseline reaches the row above.
  const rows = (hanging: boolean) => {
    const last = [
      run("ζ̇ = g(y)", 150, 260, { width: 40 }),
      hanging
        ? run("(", 191, 252, { width: 3, y: 251.6, height: 6.4 })
        : run("(", 191, 260, { width: 3 }),
      run("g′(y) + ν′(y)).", 195, 260, { width: 50 }),
    ];
    return page(0, [
      ...text(42, 14),
      line("u = k(q, q̇) − ν(y) + ζ,", 150, 230, { width: 90 }),
      line("(18a)", 345, 230, { row: 230 }),
      line("η̇ = k(q, q̇),", 150, 245, { width: 50 }),
      line("(18b)", 345, 245, { row: 245 }),
      line("ζ̇ = g(y)(g′(y) + ν′(y)).", 150, 260, { runs: last }),
      line("(18c)", 345, 260, { row: 260 }),
      ...text(290, 14),
    ]);
  };
  const numbers = (hanging: boolean) => {
    const p = rows(hanging);
    return detectPageFloats(p, floatMetrics([p]))
      .filter((f) => f.kind === "equation")
      .map((f) => f.number);
  };

  it("keeps each row's picture with its own number (should fire)", () => {
    expect(numbers(true)).toEqual(["18a", "18b", "18c"]);
  });

  it("gives the same rows the same pictures with the bracket on the row's baseline (should not fire)", () => {
    expect(numbers(false)).toEqual(["18a", "18b", "18c"]);
  });
});

describe("W-92 a big bracket hanging in an unnumbered row run on under a display", () => {
  // A numbered display and, 15 pt under it and right of it, the rest of its sum: no number of
  // its own, and a "\\big(" hanging from 8 pt over its baseline. The row is the display's.
  const p = page(0, [
    ...text(42, 14),
    line("A = ‖E(ψ) − E‖", 150, 230, { width: 90 }),
    line("(5)", 345, 230, { row: 230 }),
    line("+ ‖E(δ)‖.", 236, 245, {
      runs: [
        run("+ ‖E", 236, 245, { width: 20 }),
        run("(", 257, 237, { width: 3, y: 236.6, height: 6.4 }),
        run("δ)‖.", 261, 245, { width: 20 }),
      ],
    }),
    ...text(290, 14),
  ]);
  it("keeps the row in the display's picture (should not fire)", () => {
    const eqs = detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "equation");
    expect(eqs.map((f) => f.number)).toEqual(["5"]);
    // The picture reaches down to the run-on row's baseline.
    expect(Math.max(...eqs.map((f) => f.box.y + f.box.height))).toBeGreaterThan(245);
  });
});

describe("W-2297 a column whose lines mostly end short, with numbers at its edge", () => {
  // Lines of one width that end 90 pt short of the column's right edge, where the display's
  // number stands; one line fills the column. `beside`: prose of a second column there instead.
  const ends = [...Array(10).keys(), ...[13, 14, 15, 16, 17, 18]]
    .map((i) => 54 + i * 12)
    .map((y) => line(bodyText(0, y, 46), 50, y, { width: 230 }));
  const eq = [
    line("‖f‖ ≤ C‖g‖ + ‖h‖", 140, 186, { width: 100 }),
    line("(7)", 352, 186, { width: 18, row: 186 }),
  ];
  const number = (lines: ReturnType<typeof line>[]) => {
    const p = page(0, lines);
    return detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation")?.number;
  };

  it("gives the display its number (should fire)", () => {
    expect(number([prose(42), ...ends, ...eq])).toBe("7");
  });

  it("does not reach into a second column (should not fire)", () => {
    const beside = line(bodyText(0, 9, 30), 300, 210, { width: 130 });
    expect(number([prose(42), ...ends, ...eq, beside])).toBeUndefined();
  });
});

describe("W-2300 a display known by the bar of a drawn root", () => {
  // The row's "≈" came through as nothing readable; the root's bar reads as ligatures.
  const kinds = (bar: string) => {
    const p = page(0, [
      ...text(42, 14),
      line(`NA scatt ${bar} D/2`, 150, 230, { width: 90 }),
      line("(14)", 345, 230, { row: 230 }),
      ...text(260, 14),
    ]);
    return detectPageFloats(p, floatMetrics([p])).map((f) => f.kind);
  };

  it("takes the numbered row as an equation (should fire)", () => {
    expect(kinds("ffiffiffiffiffiffi")).toEqual(["equation"]);
    expect(kinds("ﬃﬃﬃﬃ")).toEqual(["equation"]);
  });

  it("does not take a word with one ligature for a root (should not fire)", () => {
    expect(kinds("office")).toEqual([]);
  });
});

describe("W-1866 a bracketed letter inside a display", () => {
  const example = (trailing: string, detached?: string) => {
    const p = page(0, [
      ...text(42, 14),
      line("ρ(s) = F", 150, 252, { width: 60 }),
      line(trailing, 215, 252),
      line("= g(s) + α + β + γ", 150, 266, { width: 135 }),
      ...(detached ? [line(detached, 350, 259, { width: 20 })] : []),
      ...text(290, 14),
    ]);
    return detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
  };
  it("keeps the argument and finds the number at the column edge", () => {
    const f = example("(T)", "(A1)");
    expect(f?.number).toBe("A1");
    expect(f?.text).toContain("(T)");
  });
  it("does not label an unnumbered formula with its own argument", () => {
    const f = example("(V)");
    expect(f?.number).toBeUndefined();
    expect(f?.text).toContain("(V)");
  });
  it("returns a number on its own line beneath a long expression to the margin", () => {
    const p = page(0, [
      ...text(42, 14),
      line("α + β + γ + ρ(s) + G(s) = η + χ + F(s)", 138, 252, { width: 207, y: 235, height: 20 }),
      line(",", 356, 252, { width: 3 }),
      line("χ", 197, 259),
      line("(x)", 332, 259, { y: 240, height: 20, width: 21 }),
      line("0", 219, 260, { size: 6 }),
      line("(14)", 352, 270, { width: 18, y: 262, height: 9 }),
      ...text(290, 14),
    ]);
    const f = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(f?.number).toBe("14");
    expect(f?.text).toContain("(x)");
    expect((f?.box.y ?? 0) + (f?.box.height ?? 0)).toBeLessThan(262);
  });
  it("leaves an initial label above a wider formula line alone", () => {
    const p = page(0, [
      ...text(42, 14),
      line("(I)", 150, 252),
      line("ρ(s) = F(s)", 200, 252, { width: 60 }),
      line("(II) ρ(s) = G(s) + β", 150, 266, { width: 135 }),
      ...text(290, 14),
    ]);
    const f = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(f?.number).toBe("I");
  });
  it("leaves a real letter at the margin alone", () => {
    const p = page(0, [
      ...text(42, 14),
      line("ρ(s) = F(s)", 150, 252, { width: 60 }),
      line("(S)", 355, 252),
      ...text(290, 14),
    ]);
    const f = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "equation");
    expect(f?.number).toBe("S");
  });
});
