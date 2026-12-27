// Charts' whole grids, and stored pictures with their labels as text (W-2341, W-2342).
import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const prose = (from: number, n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
  );
const path = (x: number, y: number, width: number, height: number, fill = true): PathBox => ({
  box: { x, y, width, height },
  fill,
  stroke: !fill,
});
const figures = (p: PageLines) =>
  detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "figure");
const small = { size: 8 };

describe("W-2341 a chart's whole grid", () => {
  const tagged = (l: Line): Line => ({ ...l, furniture: "artifact", furnitureRule: "W-05" });
  const grid = [0, 1, 2, 3, 4].map((k) => path(100, 260 + 40 * k, 300, 0));
  const bars = [120, 180, 240, 300, 350].map((x, k) => path(x, 340 + 4 * k, 40, 80 - 4 * k));
  const ticks = [40, 30, 20, 10, 0].map((n, k) =>
    tagged(line(String(n), 78, 263 + 40 * k, { size: 8, width: 9 })),
  );
  it("takes in the numbers level with its rules, above the bars too", () => {
    const p = page(0, [...prose(0, 14, 60), ...ticks, ...prose(20, 8, 460)], {
      paths: [...grid, ...bars],
    });
    const f = figures(p);
    expect(f).toHaveLength(1);
    expect(f[0]?.box.x).toBeLessThanOrEqual(78);
    expect(f[0]?.box.y).toBeLessThanOrEqual(260);
  });
  it("does not reach over a line of text", () => {
    const title = line("Spending by year and by kind of household", 100, 290);
    const p = page(0, [...prose(0, 14, 60), ...ticks, title, ...prose(20, 8, 460)], {
      paths: [...grid, ...bars],
    });
    expect(figures(p)[0]?.box.y).toBeGreaterThan(290);
  });
});

describe("W-2342 a stored picture with its labels as text", () => {
  const images = [{ id: "i", box: { x: 100, y: 250, width: 240, height: 150 } }];
  const withLabels = (labels: Line[]) =>
    page(0, [...prose(0, 14, 60), ...labels, ...prose(20, 8, 460)], {
      images: images as PageLines["images"],
    });
  it("is a figure with them", () => {
    const labels = ["0", "10", "20", "30", "40"].map((t, k) => line(t, 110, 270 + 28 * k, small));
    const f = figures(withLabels(labels));
    expect(f).toHaveLength(1);
    expect(f[0]?.box.width).toBeGreaterThanOrEqual(240);
  });
  it("is left to the images' rules with a title or a sentence on it", () => {
    const text = [
      line("The long summer of the wide river", 110, 300, { size: 9 }),
      line("A report from the northern coast", 110, 312, { size: 9 }),
    ];
    expect(figures(withLabels(text))).toHaveLength(0);
  });
});
