import { expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { PageLines } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const prose = Array.from({ length: 14 }, (_, i) =>
  line(bodyText(0, i, 64), 50, 40 + i * 12, { width: 320 }),
);
const img = (id: string, x: number, y: number, width: number, height: number) => ({
  id,
  box: { x, y, width, height },
  pixelWidth: 400,
  pixelHeight: 300,
});
const figures = (p: PageLines) =>
  detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "figure");
it("separates side-by-side views with distinct captions", () => {
  const p = page(
    0,
    [
      ...prose,
      line("Figure 1: First view", 50, 365),
      line("Figure 2: Second view", 210, 365),
      line("from above", 50, 377),
      line("from below", 210, 377),
    ],
    { images: [img("a", 50, 240, 155, 110), img("b", 210, 240, 155, 110)] },
  );
  const f = figures(p);
  expect(f.map((f) => f.caption?.map((l) => l.text))).toEqual([
    ["Figure 1: First view", "from above"],
    ["Figure 2: Second view", "from below"],
  ]);
});
it("uses a single picture for the inset layer on a border", () => {
  const p = page(0, [...prose], {
    images: [img("a", 70, 240, 100, 100), img("b", 75, 245, 90, 90)],
  });
  expect(figures(p)).toHaveLength(1);
});
it("keeps a centred numbered diagram title with its image", () => {
  const p = page(0, [...prose, line("Gambar 3.1. Analisis", 160, 220), line("Data", 200, 232)], {
    images: [img("a", 100, 240, 220, 120)],
  });
  expect(figures(p)[0]?.caption?.map((l) => l.text)).toEqual(["Gambar 3.1. Analisis", "Data"]);
});
it("keeps a sparse line plot together with its scale", () => {
  const p = page(
    0,
    [
      ...prose,
      line("Figure 2", 50, 230),
      line("Annual results", 50, 242, {
        style: { bold: true, italic: false, mono: false, smallCaps: false, math: false },
      }),
      ...["30", "20", "10", "0"].map((label, i) => line(label, 52, 260 + 20 * i, { size: 8 })),
    ],
    {
      paths: [
        { box: { x: 70, y: 318, width: 200, height: 0 }, stroke: true, fill: false },
        { box: { x: 73, y: 258, width: 190, height: 45 }, stroke: true, fill: false },
      ],
    },
  );
  const chart = figures(p)[0];
  expect(chart?.caption?.map((l) => l.text)).toEqual(["Figure 2", "Annual results"]);
  expect(chart?.text).toContain("30 20 10 0");
});
