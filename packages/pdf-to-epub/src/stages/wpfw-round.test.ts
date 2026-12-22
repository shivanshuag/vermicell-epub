import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

function displays(rows: Line[]) {
  const prose = (y: number) => line(bodyText(0, y, 64), 50, y, { width: 320 });
  const p = page(0, [
    ...Array.from({ length: 12 }, (_, i) => prose(40 + i * 12)),
    ...rows,
    ...Array.from({ length: 12 }, (_, i) => prose(330 + i * 12)),
  ]);
  const regions = detectPageFloats(p, floatMetrics([p]));
  return regions.map((f) => ({
    kind: f.kind,
    number: f.number,
    lines: p.lines.filter((l) => l.float === f.id).map((l) => l.text),
  }));
}

describe("W-1643 tagged display groups", () => {
  const tag = { mcid: "formula" };
  it("keeps aligned rows inside a built-up brace available for the numbered display", () => {
    const rows = [
      ["⎧", "x = 2", "y"],
      ["⎪", "x = 4", "z"],
      ["⎨", "y = 3", "w"],
      ["⎩", "x = 1", "v"],
    ].flatMap((row, i) => row.map((text, j) => line(text, 100 + 70 * j, 230 + 14 * i, tag)));
    const found = displays([...rows, line("(7)", 355, 282)]);
    expect(found.find((r) => r.number === "7")?.lines).toEqual(
      expect.arrayContaining(rows.map((l) => l.text)),
    );
  });
  it("preserves a grid of ordinary marked measurements", () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      [0, 1, 2].map((j) => line(String(20.2 - i + 10 * j), 100 + 70 * j, 220 + 14 * i, tag)),
    ).flat();
    expect(displays(rows).map((r) => r.kind)).toContain("table");
  });
  function cases(offset = 0, mcid = "formula") {
    return [
      line("q = {", 110, 250, tag),
      line("a", 160, 243, tag),
      line("z ∈ [0,1)", 202, 243, tag),
      line("b", 160, 257, tag),
      line("z ∈ [1,2)", 202 + offset, 257, { mcid }),
    ];
  }
  it("includes the interval column in an unnumbered definition", () => {
    const rows = cases();
    expect(displays(rows).find((f) => f.kind === "equation")?.lines).toEqual(
      expect.arrayContaining(rows.map((l) => l.text)),
    );
  });
  it("leaves unrelated conditions out", () => {
    for (const rows of [
      cases(34),
      cases(0, "other"),
      [...cases(), line("another label", 180, 250)],
    ]) {
      expect(displays(rows).some((f) => f.lines.includes("z ∈ [1,2)"))).toBe(false);
    }
  });
  function steps(x: number, mcid = "formula") {
    const left = line("", x, 245, {
      runs: [run("Z", x, 245, { mcid }), run("j", x + 5, 247, { size: 7, script: "sub", mcid })],
    });
    return [
      left,
      line("≤", 160, 245, tag),
      line("p + q", 190, 237, tag),
      line("2", 200, 253, tag),
      line("≤ a + b", 160, 269, tag),
      line("(8)", 355, 269),
    ];
  }
  it("recovers an indexed operand beside the first relation of a derivation", () => {
    expect(displays(steps(140)).find((f) => f.number === "8")?.lines).toContain("Z j");
  });
  it("does not annex another column or a separately tagged operand", () => {
    for (const rows of [steps(52), steps(140, "other")])
      expect(displays(rows).find((f) => f.number === "8")?.lines).not.toContain("Z j");
  });
});
