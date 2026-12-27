// Charts' whole grids, labelled stored pictures and small drawings in their text (W-2341 to W-2349).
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

describe("W-2343 a small drawing in its context", () => {
  // Two arcs under a rule with four ends, 60 x 30 pt.
  const drawing = (x: number, y: number) => [
    path(x, y, 60, 1),
    path(x + 5, y, 1, 30),
    path(x + 15, y, 30, 18, false),
    path(x + 18, y, 24, 12, false),
    path(x + 54, y, 1, 30),
  ];
  const around = (lines: Line[], paths: PathBox[]) =>
    figures(page(0, [...prose(0, 14, 60), ...lines, ...prose(20, 14, 320)], { paths }));
  it("is whole in the picture of its equation", () => {
    const math = {
      style: { bold: false, italic: true, mono: false, smallCaps: false, math: true },
    };
    const eq = [line("= 2 x + 3 y", 185, 274, math), line("(4)", 352, 274)];
    const p = page(0, [...prose(0, 14, 60), ...eq, ...prose(20, 14, 320)], {
      paths: drawing(120, 255),
    });
    const fs = detectPageFloats(p, floatMetrics([p]));
    expect(fs.map((f) => f.kind)).toEqual(["equation"]);
    expect(fs[0]?.box.x).toBeLessThanOrEqual(120);
    expect((fs[0]?.box.y ?? 0) + (fs[0]?.box.height ?? 0)).toBeGreaterThanOrEqual(285);
  });
  it("stands beside a sign of a formula that is no display", () => {
    const term = line("e (", 104, 274, { width: 14 });
    expect(around([term], drawing(120, 255))).toHaveLength(1);
  });
  it("has an equation's number on its row", () => {
    expect(around([line("(2.15)", 340, 274)], drawing(170, 255))).toHaveLength(1);
  });
  it("has an axis's numbers under it", () => {
    const axis = [line("0", 118, 296, small), line("5", 176, 296, small)];
    expect(around(axis, drawing(120, 255))).toHaveLength(1);
  });
  it("stands beside another drawing on a page with a caption, not with other logos", () => {
    const pair = [...drawing(120, 255), ...drawing(210, 255)];
    const caption = line("Figure 3. Two states of the ring.", 100, 304);
    expect(around([caption], pair).length).toBeGreaterThan(0);
    expect(around([], pair)).toHaveLength(0);
  });
  it("is an ornament or a logo alone, beside words or over a chapter's number", () => {
    expect(around([], drawing(170, 255))).toHaveLength(0);
    expect(around([line("Creative Commons licence", 186, 274)], drawing(120, 255))).toHaveLength(0);
    expect(around([line("7", 147, 298)], drawing(120, 255))).toHaveLength(0);
  });
});

describe("W-2347 the bars of a pictogram", () => {
  const stack = (x: number, top: number, w = 44) =>
    Array.from({ length: (330 - top) / 10 }, (_, k) => [
      path(x, top + 10 * k, w - 12, 8),
      path(x + w - 10, top + 10 * k, 10, 8),
    ]).flat();
  const shot = (paths: PathBox[]) =>
    figures(page(0, [...prose(0, 14, 60), ...prose(20, 14, 380)], { paths }));
  it("are a figure, the low one too", () => {
    const f = shot([...stack(50, 250), ...stack(112, 290)]);
    expect(Math.max(...f.map((r) => r.box.x + r.box.width))).toBeGreaterThanOrEqual(151);
  });
  it("are none beside a drawing of another width or on another foot", () => {
    const lone = shot(stack(112, 290));
    expect(lone).toHaveLength(0);
    const other = shot([...stack(50, 250), ...stack(112, 290, 60)]);
    expect(Math.max(...other.map((r) => r.box.x + r.box.width))).toBeLessThan(112);
  });
});

describe("W-2348 a low term of a formula of drawings", () => {
  const drawn = (x: number, y: number, height: number, width = 60) => [
    path(x, y, width, 1),
    path(x + 5, y, 1, height),
    path(x + 15, y, 30, 0.6 * height, false),
    path(x + 18, y, 24, 0.4 * height, false),
    path(x + 54, y, 1, height),
  ];
  const reach = (sign: string) => {
    const lines = [line(sign, 182, 274, { width: 10 })];
    const paths = [...drawn(120, 261, 18), ...drawn(196, 250, 42)];
    const p = page(0, [...prose(0, 14, 60), ...lines, ...prose(20, 14, 320)], { paths });
    return Math.min(...detectPageFloats(p, floatMetrics([p])).map((f) => f.box.x));
  };
  it("is in the formula's picture", () => {
    expect(reach("=")).toBeLessThanOrEqual(120);
  });
  it("is none beside a word", () => {
    expect(reach("on")).toBeGreaterThan(120);
  });
});

describe("W-2349 drawings in a box that frames text", () => {
  const marked = {
    style: { bold: false, italic: false, mono: false, smallCaps: false, math: false },
  };
  const frame = [path(45, 240, 335, 230, false), path(45, 262, 0.5, 46), path(45, 329, 0.5, 46)];
  const bar = (y: number) => [0, 1, 2, 3, 4, 5].map((k) => path(80 + 40 * k, y, 38, 26));
  const cells = (y: number) =>
    [0, 1, 2, 3, 4, 5].map((k) =>
      line(`${k}%`, 90 + 40 * k, y + 16, { size: 8, artifact: true, ...marked }),
    );
  const said = {
    ...line("100 less 35 is the share of the last class (65%)", 90, 334, { artifact: true }),
    furniture: "artifact" as const,
    furnitureRule: "W-05",
    artifactSentence: true,
  };
  const box = () =>
    page(
      0,
      [
        ...prose(0, 14, 60),
        ...cells(270),
        said,
        ...cells(350),
        ...prose(20, 3, 420),
        ...prose(40, 6, 500),
      ],
      // A label's white ground reaches over the lower half of the sentence.
      { paths: [...frame, ...bar(270), ...bar(350), path(46, 262, 60, 20), path(46, 329, 60, 20)] },
    );
  it("stand alone, and the sentences around them stay text", () => {
    const p = box();
    const f = figures(p);
    expect(f).toHaveLength(2);
    const taken = p.lines.filter((l) => l.furniture === "float").map((l) => l.text);
    expect(taken).toContain("0%");
    expect(taken.filter((t) => t.split(" ").length > 3)).toEqual([]);
  });
});
