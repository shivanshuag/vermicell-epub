import { describe, expect, it } from "vitest";
import type { Run } from "../types.ts";
import { termText } from "./s3-scripts.ts";

const run = (text: string, x: number, width: number, size: number, baseline: number) =>
  ({
    text,
    x,
    width,
    size,
    baseline,
    y: baseline - size,
    height: size,
    font: "f1",
    order: 0,
  }) as unknown as Run;

describe("W-1459 rows stacked in a fraction's term read row by row", () => {
  it("reads a binomial's top row, then its bottom row (should fire)", () => {
    // "(n−c over k)" at 5 pt between text-size brackets: "k" sits under the middle of "n−c",
    // 1.15 em lower; read by x alone it fell between "−" and "c" ("n−kc").
    const t = termText([
      run("(", 215.7, 3.9, 10, 469.8),
      run("k", 224.2, 3.8, 5, 471.5),
      run(")", 232.6, 3.9, 10, 469.8),
      run("n", 219.6, 4.4, 5, 465.8),
      run("−", 224, 5.4, 5, 465.8),
      run("c", 229.4, 3.2, 5, 465.8),
    ]);
    expect(t).toBe("(n−c k)");
  });

  it("reads two binomials side by side group by group (should fire)", () => {
    // "(n/2 over k)(n/2 over o−k)": the middle brackets are one run ")("; read as one pair of
    // rows the term mixed both binomials ("(n/2 n/2 k )(o−k)").
    const t = termText([
      run("(", 178.5, 3.9, 8, 476.1),
      run("n", 182.5, 4.6, 6, 472.6),
      run("k", 186, 4, 6, 479.5),
      run("/", 187.1, 2.9, 6, 472.6),
      run("2", 190, 3.7, 6, 472.6),
      run(")(", 193.6, 7.8, 8, 476.1),
      run("o", 201.5, 3.7, 6, 479.5),
      run("n", 201.8, 4.6, 6, 472.6),
      run("−", 205.1, 4.1, 6, 479.5),
      run("/", 206.4, 2.9, 6, 472.6),
      run("k", 209.3, 4, 6, 479.5),
      run("2", 209.3, 3.7, 6, 472.6),
      run(")", 213.3, 3.9, 8, 476.1),
    ]);
    expect(t).toBe("(n/2 k)(n/2 o−k)");
  });

  it("leaves one row with a script on it alone (should not fire)", () => {
    // "P²d": the raised "2" is smaller, a script, not a row.
    const t = termText([run("P", 10, 4, 7, 100), run("2", 14, 4, 5, 97), run("d", 18, 4, 7, 100)]);
    expect(t).toBe("P²d");
  });

  it("leaves own-size runs at two heights side by side alone (should not fire)", () => {
    // Two pieces of one row set at different heights but not over one another.
    const t = termText([run("a", 10, 4, 7, 100), run("b", 20, 4, 7, 106)]);
    expect(t).toBe("a b");
  });
});
