// W-1867 (changed in WP-HC): a display in one column of two does not take a line that runs on
// across the gutter into the other column's prose; a display set across both columns stays whole.

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

/** Prose lines of 48 characters (240pt wide at 10pt) at x, from baseline y, 12pt apart. */
const prose = (from: number, n: number, x: number, y: number, skip: number[] = []): Line[] =>
  Array.from({ length: n }, (_, k) => k)
    .filter((k) => !skip.includes(y + 12 * k))
    .map((k) => line(bodyText(0, from + k, 48).padEnd(48, "x"), x, y + 12 * k));

/** A two-row display; its second row is one line with `tail` (if any) joined on at x 310. */
const twoRows = (left: number, tail?: string, gap: "space" | "none" = "space", x = 310) => {
  const top = [
    run("L = ", left, 236),
    run("∑", left + 45, 236, { size: 14 }),
    run("k", left + 48, 244, { size: 7, stackedLimit: true }),
    run("C(p, q) + M(P, Q)", left + 60, 236),
  ];
  const second = [
    run("= −", left + 30, 254),
    run("∑", left + 48, 254, { size: 14 }),
    run("p log q − tr(P log Q).", left + 62, 254),
    ...(tail ? [run(tail, x, 255, { gapBefore: gap })] : []),
  ];
  return [line("", left, 236, { runs: top }), line("", left + 30, 254, { runs: second })];
};

const floats = (lines: Line[]) => {
  const p = page(0, lines, { width: 600, height: 800 });
  detectPageFloats(p, floatMetrics([p]));
  return p;
};

describe("W-1867 a display stays out of the next column's prose", () => {
  it("leaves the line that runs on into the other column as text", () => {
    const [top, second] = twoRows(50, "Huang is supported by the open fund and the");
    const p = floats([
      ...prose(0, 30, 50, 56, [224, 236, 248, 260]),
      ...prose(40, 30, 310, 62, [254]),
      top as Line,
      second as Line,
    ]);
    const joined = p.lines.find((l) => l.text === (second as Line).text);
    expect(joined?.furniture).toBeUndefined();
    const beside = p.lines.filter((l) => l.box.x >= 300 && l.baseline > 220 && l.baseline < 280);
    expect(beside.every((l) => l.furniture === undefined)).toBe(true);
  });

  it("cuts the joined row at the gutter: both rows a picture, the other column's words text", () => {
    const [top, second] = twoRows(50, "Huang is supported by the open fund and the");
    const p = floats([
      ...prose(0, 30, 50, 56, [224, 236, 248, 260]),
      ...prose(40, 30, 310, 62, [254]),
      top as Line,
      second as Line,
    ]);
    const tail = p.lines.find((l) => l.text === "Huang is supported by the open fund and the");
    expect(tail?.box.x).toBe(310);
    expect(tail?.furniture).toBeUndefined();
    const rows = p.lines.filter((l) => l.box.x < 300 && (l.baseline === 236 || l.baseline === 254));
    expect(rows.map((l) => l.furniture)).toEqual(["float", "float"]);
    expect(rows[1]?.text).toMatch(/^= −.*Q\)\.$/u);
  });

  it("cuts nothing where no gap is, or away from the other column's edge", () => {
    for (const [gap, x] of [
      ["none", 310],
      ["space", 330],
    ] as const) {
      const [top, second] = twoRows(50, "Huang is supported by the open fund and the", gap, x);
      const p = floats([
        ...prose(0, 30, 50, 56, [224, 236, 248, 260]),
        ...prose(40, 30, 310, 62, [254]),
        top as Line,
        second as Line,
      ]);
      expect(p.lines.find((l) => l.text === "Huang is supported by the open fund and the")).toBe(
        undefined,
      );
    }
  });

  it("keeps both rows of the same display, with nothing beside it, as one picture", () => {
    const [top, second] = twoRows(50);
    const p = floats([
      ...prose(0, 30, 50, 56, [224, 236, 248, 260]),
      ...prose(40, 30, 310, 62),
      top as Line,
      second as Line,
    ]);
    const rows = p.lines.filter(
      (l) => l.text === (top as Line).text || l.text === (second as Line).text,
    );
    expect(rows.map((l) => l.furniture)).toEqual(["float", "float"]);
  });

  it("keeps a display set across both columns whole", () => {
    const [top, second] = twoRows(180, undefined);
    const wide = {
      ...second,
      runs: [...(second as Line).runs, run("+ R(x, y) − S(y, z)", 330, 254)],
    };
    const p = floats([
      ...prose(0, 14, 50, 60),
      ...prose(20, 14, 310, 60),
      top as Line,
      line("", 210, 254, { runs: wide.runs }),
      ...prose(60, 20, 50, 290),
      ...prose(80, 20, 310, 290),
    ]);
    const rows = p.lines.filter((l) => l.baseline === 236 || l.baseline === 254);
    expect(rows.length).toBe(2);
    expect(rows.map((l) => l.furniture)).toEqual(["float", "float"]);
  });
});
