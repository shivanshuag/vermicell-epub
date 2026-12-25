import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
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
