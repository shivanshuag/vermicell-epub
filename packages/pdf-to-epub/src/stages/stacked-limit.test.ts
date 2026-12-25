// W-1867: a row with a limit stacked under a big sign is a display, kept whole as a picture,
// even where little of it reads as maths.

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

/** Prose lines of 64 characters (320pt wide at 10pt) from baseline y, 12pt apart. */
const prose = (from: number, n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
  );

describe("W-1867 a row with a limit stacked under a big sign is a display", () => {
  const withRow = (stacked: boolean, words = "H(a) = −") => {
    // The row set off from the text, in upright text type: the maths share and set-off tests
    // see too little maths in it.
    const y = 236;
    const runs = [
      run(words, 140, y),
      run("∑", 185, y, { size: 14 }),
      run("x", 188, y + 8, { size: 7, ...(stacked ? { stackedLimit: true } : {}) }),
      run("p(x) log p(x)", 200, y),
    ];
    const row = line("", 140, y, { runs });
    const p = page(0, [...prose(0, 14, 60), row, ...prose(20, 14, 260)]);
    detectPageFloats(p, floatMetrics([p]));
    return p.lines.find((l) => l.text === row.text)?.furniture;
  };

  it("makes the row a picture when its limit is stacked under the sign", () => {
    expect(withRow(true)).toBe("float");
  });

  it("leaves the row as text when the script sits beside the sign", () => {
    expect(withRow(false)).toBeUndefined();
  });

  it("leaves a row with a word of prose as text", () => {
    expect(withRow(true, "where the sum")).toBeUndefined();
  });
});
