// WP-AQ round: wrong and missing pictures in reports. Bars painted by a gradient were not seen
// at all; caption words of other languages were not known; header, footer and note rules,
// source lines and a title's last line went into charts; a chart's grid and its value axis
// were left out of its picture.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import { readPaths } from "../extract/pdfjs.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import {
  applyMask,
  CAPTION_START,
  chartGrids,
  detectPageFloats,
  floatMetrics,
  markRepeatedRules,
} from "./s16-floats.ts";

const prose = (n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, k, 64).padEnd(64, "x"), 50, y + 12 * k, { width: 320 }),
  );
const rect = (x: number, y: number, width: number, height: number, fill = true): PathBox => ({
  box: { x, y, width, height },
  fill,
  stroke: !fill,
});
/** Six bars standing on y = 360, 25 pt apart, from x = 100. */
const bars = (top = 290): PathBox[] =>
  Array.from({ length: 6 }, (_, k) => rect(100 + 25 * k, top + 5 * k, 20, 360 - top - 5 * k));
const chartPage = (lines: Line[], paths: PathBox[]): PageLines =>
  page(0, [...lines, ...prose(12, 600)], { height: 842, paths });
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));

describe("W-860 a shading paints its clip", () => {
  const OPS = { beginGroup: 1, endGroup: 2, shadingFill: 3, setFillColorN: 4 } as never;
  it("boxes a gradient fill clipped to a group's box (should fire)", () => {
    const paths = readPaths(
      { OPS },
      { fnArray: [1, 3, 2], argsArray: [[{ bbox: [10, 20, 110, 70] }], null, null] },
      [1, 0, 0, 1, 0, 0],
      { width: 400, height: 600 },
    );
    expect(paths).toHaveLength(1);
    expect(paths[0]?.box).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(paths[0]?.fill).toBe(true);
  });
  it("makes nothing of a shading with no clip, which paints the page (should not fire)", () => {
    const paths = readPaths({ OPS }, { fnArray: [3], argsArray: [null] }, [1, 0, 0, 1, 0, 0], {
      width: 400,
      height: 600,
    });
    expect(paths).toHaveLength(0);
  });
});

describe("W-861 caption words of other languages", () => {
  it("knows Figura, Abbildung, Graphique, Gráfico, Cuadro (should fire)", () => {
    for (const t of [
      "Figura 2.",
      "Abbildung 3: Entwicklung",
      "Abb. 4 – Anteil",
      "Graphique 5 – Taux",
      "Gráfico 1. Evolución",
      "Cuadro 2. Resultados",
      "Tabelle 3: Werte",
    ])
      expect(CAPTION_START.test(t), t).toBe(true);
  });
  it("leaves prose that starts with such a word (should not fire)", () => {
    expect(CAPTION_START.test("Figuras y tablas muestran")).toBe(false);
    expect(CAPTION_START.test("Graphique montre 3 courbes")).toBe(false);
  });
});

describe("W-862 a header or footer rule repeated through the document", () => {
  const footer = (index: number, extra: PathBox[] = []) =>
    page(index, prose(10, 100), { height: 842, paths: [rect(50, 800, 320, 0.5, false), ...extra] });
  it("is marked on three pages, and no chart takes it (should fire)", () => {
    const low = bars().map((b) => ({ ...b, box: { ...b.box, y: b.box.y + 435 } }));
    const pages = [footer(0, low), footer(1), footer(2)];
    expect(markRepeatedRules(pages)).toBe(3);
    const fs = detectPageFloats(pages[0] as PageLines, floatMetrics(pages));
    expect(fs.length).toBeGreaterThan(0);
    for (const f of fs) expect(f.box.y + f.box.height).toBeLessThan(799);
  });
  it("is not marked on two pages only (should not fire)", () => {
    expect(markRepeatedRules([footer(0), footer(1)])).toBe(0);
  });
});

describe("W-863 a wider rule apart from a figure's edge is the page's", () => {
  it("leaves a notes rule under a chart (should fire)", () => {
    const p = chartPage([], [...bars(), rect(60, 366, 300, 0.5, false)]);
    const f = floatsOf(p)[0];
    expect(f).toBeDefined();
    expect((f?.box.y ?? 0) + (f?.box.height ?? 0)).toBeLessThanOrEqual(361);
  });
  it("keeps an axis rule that touches the bars (should not fire)", () => {
    const p = chartPage([], [...bars(), rect(60, 360, 300, 0.5, false)]);
    const f = floatsOf(p)[0];
    expect(f?.box.x).toBe(60);
  });
});

describe("W-864 a chart's grid is one piece", () => {
  const grid = [200, 240, 280, 320, 360].map((y) => rect(80, y, 300, 0.4, false));
  it("takes the grid lines past the bars (should fire)", () => {
    const f = floatsOf(chartPage([], [...grid, ...bars(300)]))[0];
    expect(f?.box.y).toBeLessThanOrEqual(200.5);
  });
  it("finds no grid in unevenly spaced rules (should not fire)", () => {
    const uneven = [200, 214, 280, 360].map((y) => rect(80, y, 300, 0.4, false));
    expect(chartGrids(uneven)).toEqual([]);
    expect(chartGrids(grid)).toEqual([[0, 1, 2, 3, 4]]);
  });
  it("takes no link underlines on a contents page for a chart's grid (should not fire)", () => {
    // Each entry underlined word by word (a link's strokes, no height), the first word's
    // stroke at one extent on every row: evenly spaced rules, and no mark among them.
    const ls: Line[] = [];
    const ps: PathBox[] = [];
    for (let k = 0; k < 25; k++) {
      const y = 100 + 13.2 * k;
      const w = 20 + ((k * 7) % 30);
      ls.push(line(`3.4.${k + 1}. Entry ${bodyText(0, k, 30)}`, 126, y, { width: 430 }));
      ps.push(rect(126, y + 1, 30.2, 0, false), rect(156.2, y + 1, 44.4, 0, false));
      ps.push(rect(200.6, y + 1, w, 0, false), rect(200.6 + w, y + 1, 41, 0, false));
    }
    const p = page(0, [...ls, ...prose(6, 500)], { width: 595, height: 792, paths: ps });
    expect(floatsOf(p)).toEqual([]);
  });
  it("takes no title rules of charts stacked under captions for one grid (should not fire)", () => {
    // three charts in a column, each under its caption and a rule across the column
    const tops = [60, 300, 540];
    const p = page(
      0,
      [
        ...tops.map((y, k) => line(`Figure ${k + 1}. Rates`, 60, y, { width: 120 })),
        ...prose(6, 780),
      ],
      {
        height: 842,
        paths: tops.flatMap((y) => [
          rect(60, y + 10, 300, 0.8),
          ...Array.from({ length: 6 }, (_, k) =>
            rect(100 + 25 * k, y + 12 + 5 * k, 20, 60 - 5 * k),
          ),
        ]),
      },
    );
    const fs = floatsOf(p);
    expect(fs.length).toBe(3);
    for (const f of fs) expect(f.box.height).toBeLessThan(200);
  });
});

describe("W-865 a source line stays text", () => {
  const src = (text: string) => line(text, 100, 374, { size: 8, width: 90 });
  it("leaves 'Source: …' under a chart out of its picture (should fire)", () => {
    const s = src("Source: survey data");
    const p = chartPage([s], bars());
    floatsOf(p);
    expect(p.lines.find((l) => l.text === s.text)?.float).toBeUndefined();
  });
  it("still takes a short label under it (should not fire)", () => {
    const s = src("Share of total");
    const p = chartPage([s], bars());
    floatsOf(p);
    expect(p.lines.find((l) => l.text === s.text)?.float).toBeDefined();
  });
});

describe("W-866 a title's last line is no label", () => {
  const title = line("Evolution of the quality of democracy by the liberal", 100, 272, {
    width: 250,
  });
  it("leaves the second line of a two-line title above a chart (should fire)", () => {
    const second = line("index, 2010-2025", 150, 284, { width: 80 });
    const p = chartPage([title, second], bars());
    floatsOf(p);
    expect(p.lines.find((l) => l.text === second.text)?.float).toBeUndefined();
  });
  it("takes the same short line with no title over it (should not fire)", () => {
    const second = line("index, 2010-2025", 150, 284, { width: 80 });
    const p = chartPage([second], bars());
    floatsOf(p);
    expect(p.lines.find((l) => l.text === second.text)?.float).toBeDefined();
  });
});

describe("W-867 a chart's value axis", () => {
  const ticks = (x: number) =>
    ["40", "30", "20", "10", "0"].map((t, k) => line(t, x, 296 + 16 * k, { size: 8, width: 8 }));
  it("takes a column of evenly spaced numbers 1.5 em beside the plot (should fire)", () => {
    const col = ticks(77);
    const p = chartPage(col, bars());
    const f = floatsOf(p)[0];
    expect(f?.box.x).toBeLessThanOrEqual(77);
  });
  it("leaves numbers that are not evenly spaced (should not fire)", () => {
    const col = ["40", "30", "0"].map((t, k) =>
      line(t, 77, 296 + ([0, 10, 60][k] ?? 0), { size: 8, width: 8 }),
    );
    const p = chartPage(col, bars());
    const f = floatsOf(p)[0];
    expect(f?.box.x).toBe(100);
  });
});

describe("W-869 a fill across the page's width is a backdrop band", () => {
  const text = Array.from({ length: 4 }, (_, k) =>
    line(bodyText(2, k, 60).padEnd(60, "x"), 50, 200 + 12 * k, { width: 320 }),
  );
  it("keeps the chart on a page-wide tinted band, without the band (should fire)", () => {
    const fs = floatsOf(chartPage(text, [rect(0, 180, 420, 200), ...bars()]));
    const f = fs.find((x) => x.kind === "figure");
    expect(f).toBeDefined();
    expect(f?.box.x).toBeGreaterThan(50);
  });
  it("keeps a panel narrower than the page in the chart (should not fire)", () => {
    const fs = floatsOf(chartPage([], [rect(80, 270, 200, 100), ...bars()]));
    expect(fs.find((x) => x.kind === "figure")?.box.x).toBe(80);
  });
  it("keeps a page-wide band with only a chart's small type on it (should not fire)", () => {
    const ticks = Array.from({ length: 6 }, (_, k) =>
      line(`${10 * k}`, 104 + 25 * k, 366, { size: 6, width: 8 }),
    );
    const fs = floatsOf(chartPage(ticks, [rect(0, 270, 420, 110), ...bars()]));
    expect(fs.find((x) => x.kind === "figure")?.box.x).toBe(0);
  });
});

describe("W-868 a diagram of labelled shapes is no sidebar", () => {
  const cells = Array.from({ length: 9 }, (_, k) =>
    rect(60 + 100 * (k % 3), 200 + 40 * Math.floor(k / 3), 98, 38),
  );
  const labels = cells.flatMap((c, k) => [
    line(`stage ${k} heat supply`, c.box.x + 8, c.box.y + 14, { size: 8, width: 70 }),
    line(`energy input stage ${k}`, c.box.x + 8, c.box.y + 26, { size: 8, width: 70 }),
  ]);
  it("keeps an uncaptioned diagram whose many words are short labels (should fire)", () => {
    const fs = floatsOf(chartPage(labels, cells));
    expect(fs.some((f) => f.kind === "figure")).toBe(true);
  });
  it("still reads a box of prose across it as text (should not fire)", () => {
    const box = [
      rect(60, 200, 300, 120),
      ...cells.slice(0, 3).map((c) => ({ ...c, box: { ...c.box, y: 322 } })),
    ];
    const text = Array.from({ length: 8 }, (_, k) =>
      line(bodyText(1, k, 60).padEnd(60, "x"), 66, 214 + 12 * k, { width: 288 }),
    );
    const fs = floatsOf(chartPage(text, box));
    expect(fs.some((f) => f.box.y <= 200 && f.box.y + f.box.height >= 300)).toBe(false);
  });
  it("reads a framed notice in small type as text too (should not fire)", () => {
    // a frame of four rules and a logo of ten pieces over a notice of fourteen lines
    const frame = [
      rect(60, 180, 300, 0.5, false),
      rect(60, 360, 300, 0.5, false),
      rect(60, 180, 0.5, 180, false),
      rect(360, 180, 0.5, 180, false),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => rect(70 + 8 * k, 186, 6, 14)),
    ];
    const text = Array.from({ length: 14 }, (_, k) =>
      line(bodyText(3, k, 70).padEnd(70, "x"), 66, 214 + 10 * k, { size: 7, width: 280 }),
    );
    const p = page(0, [...text, ...prose(40, 380)], { height: 842, paths: frame });
    const fs = floatsOf(p);
    expect(fs.some((f) => f.box.y <= 210 && f.box.y + f.box.height >= 300)).toBe(false);
  });
  it("reads a story panel of a photo and narrow columns of small type as text (should not fire)", () => {
    const text = [0, 1, 2].flatMap((col) =>
      Array.from({ length: 14 }, (_, k) =>
        line(bodyText(col + 4, k, 40).padEnd(40, "x"), 66 + 98 * col, 300 + 10 * k, {
          size: 7,
          width: 90,
        }),
      ),
    );
    const photo = {
      id: "im1",
      box: { x: 66, y: 186, width: 280, height: 100 },
      pixelWidth: 800,
      pixelHeight: 300,
    };
    const p = page(0, [...text, ...prose(40, 470)], {
      height: 842,
      paths: [rect(60, 180, 300, 270)],
      images: [photo],
    });
    const fs = floatsOf(p);
    expect(fs.some((f) => f.box.y <= 190 && f.box.y + f.box.height >= 400)).toBe(false);
  });
});

describe("W-873 the sides of a border round every page", () => {
  const border = [
    rect(25, 24.5, 562, 0.5),
    rect(25, 767, 562, 0.5),
    rect(24.5, 25, 0.5, 742),
    rect(587, 25, 0.5, 742),
  ];
  // Prose with an underlined heading every twelve lines, the underline near the border's side.
  const framed = (index: number, sides = border) => {
    const ls: Line[] = [];
    const ps: PathBox[] = [...sides];
    for (let s = 0; s < 3; s++) {
      const y = 50 + 230 * s;
      ls.push(line(`Heading ${s + 1}`, 36, y, { size: 14, width: 80 }));
      ps.push(rect(36, y + 17, 80, 0.5));
      for (let k = 0; k < 12; k++)
        ls.push(line(bodyText(s, k, 70).padEnd(70, "x"), 36, y + 26 + 14 * k, { width: 500 }));
    }
    return page(index, ls, { width: 612, height: 792, paths: ps });
  };
  it("marks the upright sides too, and the underlines make no figure (should fire)", () => {
    const pages = [framed(0), framed(1), framed(2)];
    expect(markRepeatedRules(pages)).toBe(12);
    expect(detectPageFloats(pages[0] as PageLines, floatMetrics(pages))).toEqual([]);
  });
  it("leaves an upright rule in the page's middle, a column rule (should not fire)", () => {
    const mid = [rect(306, 25, 0.5, 742)];
    expect(markRepeatedRules([framed(0, mid), framed(1, mid), framed(2, mid)])).toBe(0);
  });
});

describe("W-874 shadings on a full-page photo are the photo's", () => {
  const shaded = bars().map((b) => ({ ...b, shading: true }));
  const photo = { id: "bg", box: { x: 0, y: 0, width: 420, height: 842 } };
  it("makes no figure of glows painted over a photo that fills the page (should fire)", () => {
    const p = chartPage([], shaded);
    p.images = [photo] as never;
    expect(floatsOf(p)).toEqual([]);
  });
  it("keeps gradient bars on a plain page a chart (should not fire)", () => {
    expect(floatsOf(chartPage([], shaded)).length).toBeGreaterThan(0);
  });
});

describe("W-875 a caption between two rules splits their stack", () => {
  // Two charts in a column, each under its caption and a rule across the column.
  const barsAt = (base: number) =>
    Array.from({ length: 6 }, (_, k) => rect(100 + 25 * k, base - 60 + 5 * k, 20, 60 - 5 * k));
  const stacked = (second: string) =>
    page(
      0,
      [
        line("Figure 1. Long-term rates", 60, 60, { width: 120 }),
        line(`${second} Short-term rates`, 60, 300, { width: 120 }),
        ...prose(12, 560),
      ],
      {
        height: 842,
        paths: [rect(60, 70, 300, 0.8), ...barsAt(140), rect(60, 310, 300, 0.8), ...barsAt(380)],
      },
    );
  it("makes two figures, each with its own caption (should fire)", () => {
    const fs = floatsOf(stacked("Figure 2."));
    expect(fs.map((f) => f.caption?.[0]?.text.slice(0, 9)).sort()).toEqual([
      "Figure 1.",
      "Figure 2.",
    ]);
    for (const f of fs) expect(f.box.height).toBeLessThan(200);
  });
  it("leaves the stack whole with no caption between its rules (should not fire)", () => {
    const fs = floatsOf(stacked("Rates:"));
    expect(fs.filter((f) => f.caption).length).toBe(1);
  });
  it("keeps a table's caption over its closing rule the table's (should not fire)", () => {
    // a ruled float: top rule, head row, rule, two rows, the caption, a closing rule
    const cells = [115.5, 129.5, 143.1].flatMap((y) => [
      line(y < 120 ? "Comparison" : "Deontic vs. base", 122, y, { width: 70, row: y }),
      line(y < 120 ? "Estimate" : "6.9", 300, y, { width: 40, row: y }),
      line(y < 120 ? "p-value" : "0.001", 420, y, { width: 40, row: y }),
    ]);
    const p = page(
      0,
      [
        ...cells,
        line("Table 1. Summary of the model", 108, 164.8, { width: 300 }),
        ...prose(20, 213),
      ],
      {
        height: 792,
        paths: [rect(108, 108, 396, 0), rect(108, 127, 396, 0), rect(108, 195.5, 396, 0)],
      },
    );
    const fs = floatsOf(p);
    expect(fs.length).toBe(1);
    expect(fs[0]?.kind).toBe("table");
    expect((fs[0]?.box.y ?? 0) + (fs[0]?.box.height ?? 0)).toBeGreaterThan(190);
    expect(fs[0]?.caption?.[0]?.text).toMatch(/^Table 1/);
  });
});

describe("W-872 a plain ruled table is a table whatever its caption calls it", () => {
  // a figure caption and its title over a shaded head row, then rows of cells between rules
  const caption = [
    line("Figure 8.", 85, 306, { width: 38 }),
    line("Applicants for asylum, 2019-2024", 85, 320, { size: 12, width: 240 }),
  ];
  const head = [
    line("Year", 180, 349, { width: 19, row: 349 }),
    line("Applicants (thousands)", 340, 349, { width: 125, row: 349 }),
  ];
  const rows = Array.from({ length: 5 }, (_, k) => [
    line(`${2019 + k}`, 274, 372 + 20 * k, { size: 9, width: 19, row: 372 + 20 * k }),
    line(`${470 - 70 * k}`, 490, 372 + 20 * k, { size: 9, width: 15, row: 372 + 20 * k }),
  ]).flat();
  const rules = [387, 407, 427, 447].flatMap((y) => [
    rect(85, y, 212.3, 0, false),
    rect(297.4, y, 212.4, 0, false),
  ]);
  const tablePage = (extra: PathBox[]) =>
    page(0, [...prose(15, 100), ...caption, ...head, ...rows, ...prose(10, 500)], {
      width: 595,
      height: 842,
      paths: [rect(85, 339, 424.7, 28.3), ...rules, ...extra],
    });
  it("keeps rules over rows of cells, under a figure caption, a table (should fire)", () => {
    const fs = floatsOf(tablePage([]));
    expect(fs.find((f) => f.box.y <= 390 && f.box.y + f.box.height >= 440)?.kind).toBe("table");
  });
  it("lets a grid with bars in it reach its figure caption (should not fire)", () => {
    const bars = rows
      .filter((_, i) => i % 2 === 0)
      .map((l, k) => rect(330, l.box.y, 40 + 20 * k, 8));
    const fs = floatsOf(tablePage(bars));
    expect(fs.find((f) => f.box.y <= 390 && f.box.y + f.box.height >= 440)?.kind).toBe("figure");
  });
});

describe("W-870 a masked box is painted in the colour around it", () => {
  const tinted = () => {
    const w = 20;
    const data = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) data.set([230, 230, 230, 255], i * 4);
    for (let y = 8; y < 11; y++)
      for (let x = 6; x < 14; x++) data.set([0, 0, 0, 255], (y * w + x) * 4);
    return { width: w, height: w, data };
  };
  const area = { x: 0, y: 0, width: 20, height: 20 };
  it("paints text on a grey panel grey, not white (should fire)", () => {
    const px = tinted();
    applyMask(px, area, [{ x: 5, y: 7, width: 10, height: 5 }], []);
    expect(Array.from(px.data.slice((9 * 20 + 9) * 4, (9 * 20 + 9) * 4 + 3))).toEqual([
      230, 230, 230,
    ]);
  });
  it("keeps a kept box's pixels (should not fire)", () => {
    const px = tinted();
    applyMask(
      px,
      area,
      [{ x: 5, y: 7, width: 10, height: 5 }],
      [{ x: 9, y: 9, width: 1, height: 1 }],
    );
    expect(px.data[(9 * 20 + 9) * 4]).toBe(0);
  });
});

describe("W-871 a notes block at a figure's foot stays text", () => {
  const frame = rect(60, 250, 320, 150, false);
  const foot = (t: string) => [
    line(t, 70, 372, { size: 8, width: 280 }),
    line("second line of the same block", 70, 382, { size: 8, width: 150 }),
  ];
  it("ends the picture above 'Notes: …' inside the figure's frame (should fire)", () => {
    const ls = foot("Notes: the figures report product codes added each year");
    const p = chartPage(ls, [frame, ...bars()]);
    expect(floatsOf(p).find((x) => x.kind === "figure")).toBeDefined();
    for (const l of ls) expect(p.lines.find((x) => x.text === l.text)?.float).toBeUndefined();
  });
  it("keeps other lines at the foot in the picture (should not fire)", () => {
    const ls = foot("Share of exports by year and product group");
    const p = chartPage(ls, [frame, ...bars()]);
    floatsOf(p);
    expect(p.lines.find((x) => x.text === ls[0]?.text)?.float).toBeDefined();
  });
});
