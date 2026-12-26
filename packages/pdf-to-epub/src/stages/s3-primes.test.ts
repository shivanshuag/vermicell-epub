// The prime of a letter in tight lines stays on its letter (W-2302).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines, hasStrayPrime } from "./s3-lines.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const lines = (items: ReturnType<typeof item>[]) => buildLines(cleanRuns(itemsPage(items)), 0);
/** Each line's text with its scripts marked. */
const marked = (items: ReturnType<typeof item>[]) =>
  lines(items).map((l) =>
    l.runs
      .map((r) =>
        r.script === "sup" ? `^{${r.text}}` : r.script === "sub" ? `_{${r.text}}` : r.text,
      )
      .join(""),
  );

describe("W-2302: a prime belongs to the letter it touches", () => {
  // "r → ∞," over "ϕ′(r) dr", 11.5 points apart: the arrow's font has a box that reaches down over
  // the prime, and next to the prime the subscript is the row's longest piece
  const tight = (letterEnd: number) => [
    item("as r", 50, 100, { width: 20 }),
    item("→ ∞", 73, 100, { width: 25, y: 92.3, height: 17.3 }),
    item(", each pair term can be written", 98, 100, { width: 150 }),
    item("ϕ", letterEnd - 6, 111.5, { width: 6 }),
    item("Rbg", 96, 115.5, { size: 7, width: 17 }),
    item("′", 96, 107.8, { size: 7, width: 2.3 }),
    item("(r) dr. Summing over the neighbors", 114, 111.5, { width: 150 }),
  ];

  it("puts it on its letter, not under the line above (should fire)", () => {
    const [above, below] = marked(tight(96));
    expect(above).not.toContain("′");
    expect(below).toMatch(/ϕ.*\^\{′\}/u);
  });

  it("keeps the prime of a subscript in the subscript (should not fire)", () => {
    const [line] = marked([
      item("the traces n", 50, 100, { width: 60 }),
      item("λ", 110, 102, { size: 7, width: 4 }),
      item("′", 114, 100.6, { size: 5, width: 2 }),
      item("times for each noisy trace", 119, 100, { width: 120 }),
    ]);
    expect(line).toMatch(/n_\{λ.*′/u);
  });

  it("goes by the rows' overlap where it touches no letter (should not fire)", () => {
    const [above] = lines(tight(88));
    expect(above && hasStrayPrime(above)).toBe(true);
  });

  // A paragraph of 20 lines; line 10 says "r → ∞" with a small sign under the infinity.
  const pictures = (sign: string, before: "sub" | undefined) => {
    const runs = [
      run("and the sum goes to zero as r → ∞", 50, 176),
      run("k", 215, 178, { size: 7, script: before }),
      run(sign, 219, 178, { size: 7, script: "sub" }),
      run("so each pair term is", 224, 176),
    ];
    const p = page(0, [
      ...Array.from({ length: 20 }, (_, k) => line(bodyText(0, k, 48), 50, 56 + 12 * k)).filter(
        (_, k) => k !== 10,
      ),
      line("", 50, 176, { runs }),
    ]);
    return detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "equation").length;
  };

  it("keeps a row as a picture where a prime found no letter (should fire)", () => {
    expect(pictures("′", undefined)).toBe(1);
  });

  it("leaves other subscripts, and primes in a subscript, in the text (should not fire)", () => {
    expect(pictures("2", undefined)).toBe(0);
    expect(pictures("′", "sub")).toBe(0);
  });
});
