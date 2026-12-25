// WP-GQ round: ordinary prose held in a picture. A shading painted in many fills, a script with
// no spaces between its words, and a side panel of short lines each
// passed for a drawing with labels.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import {
  cutsParagraph,
  detectFloats,
  detectPageFloats,
  type FloatMetrics,
  type Flow,
  namedRows,
  nextLines,
  paragraphsPart,
  parts,
  runKey,
  textGrounds,
} from "./s16-floats.ts";

const m: FloatMetrics = { bodySize: 10, linePitch: 12, smallSize: 8 };
const path = (x: number, y: number, width: number, height: number, fill: boolean): PathBox => ({
  box: { x, y, width, height },
  stroke: !fill,
  fill,
});
const stroke = (x: number, y: number, w: number, h: number) => path(x, y, w, h, false);
const fill = (x: number, y: number, w: number, h: number) => path(x, y, w, h, true);
const prose = (from: number, n: number, y: number, x: number, width: number, pitch = 12) =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, from + k, Math.round(width / 5)), x, y + pitch * k, { width }),
  );
const held = (p: PageLines, ls: Line[]) =>
  ls.filter((l) => p.lines.find((x) => x.text === l.text)?.float !== undefined).length;

describe("W-1890 a shading painted in pieces under running text", () => {
  /** One fill per line, edge to edge, in a frame of thin bars. */
  const strips = (n: number, y: number) => [
    ...Array.from({ length: n }, (_, k) => fill(43, y + 15 * k, 334, 15)),
    ...Array.from({ length: n }, (_, k) => fill(40, y + 15 * k, 3, 15)),
    ...Array.from({ length: n }, (_, k) => fill(377, y + 15 * k, 3, 15)),
    fill(40, y - 3, 340, 3),
    fill(40, y + 15 * n, 340, 3),
  ];

  it("keeps a box of paragraphs shaded line by line as text (should fire)", () => {
    const box = prose(0, 12, 211, 50, 310, 15);
    const p = page(0, [...prose(20, 6, 60, 40, 340), ...box, ...prose(30, 6, 440, 40, 340)], {
      paths: strips(12, 200),
    });
    expect(detectPageFloats(p, m)).toEqual([]);
    expect(held(p, box)).toBe(0);
  });

  it("marks for the statistics only the lines that a picture would hold", () => {
    const marked = (width: number) => {
      const box = prose(0, 12, 211, 50, width, 15);
      const p = page(0, [...prose(20, 6, 60, 40, 340), ...box, ...prose(30, 6, 440, 40, 340)], {
        triage: { kind: "text" } as PageLines["triage"],
        paths: strips(12, 200),
      });
      expect(detectFloats([p], { render: true }).floats).toEqual([]);
      return p.lines.filter((l) => l.panel);
    };
    // Narrow lines in the box would be a drawing's labels; full ones are text either way.
    expect(marked(160).length).toBe(12);
    expect(marked(310).length).toBe(0);
  });

  it("leaves the picture in the box a picture (should fire)", () => {
    const box = prose(0, 12, 211, 50, 200, 15);
    const p = page(0, box, {
      paths: [
        ...strips(12, 200),
        ...[0, 1, 2, 3, 4, 5].map((k) => stroke(280 + 12 * k, 240, 9, 60)),
      ],
    });
    const floats = detectPageFloats(p, m);
    expect(held(p, box)).toBe(0);
    expect(floats.length).toBe(1);
    expect(floats[0]?.box.x).toBeGreaterThan(260);
  });

  it("keeps a table shaded row by row a table (should not fire)", () => {
    const rows = Array.from({ length: 12 }, (_, k) => [
      line(
        `Region of the ${"north south east west inner outer".split(" ")[k % 6]} number ${k}`,
        50,
        211 + 15 * k,
        { width: 130 },
      ),
      line(`${k}4.${k}`, 240, 211 + 15 * k, { width: 20 }),
      line(`${k}7.1`, 320, 211 + 15 * k, { width: 20 }),
    ]).flat();
    const p = page(0, rows, { paths: strips(12, 200) });
    detectPageFloats(p, m);
    expect(held(p, rows)).toBe(rows.length);
  });

  it("takes no infographic, and no row across a drawn table, for a box of text", () => {
    const text = prose(0, 11, 226, 50, 310, 15);
    const taken = (lines: Line[], more: PathBox[] = []) =>
      textGrounds(page(0, lines, { paths: [...strips(12, 200), ...more] }), m, lines).lines.size;
    expect(taken(text)).toBe(11);
    // A count set large on it.
    expect(taken([line("$607.6 million", 50, 211, { size: 24, width: 150 }), ...text])).toBe(0);
    // Column rules that run on past it; a rule inside it between two columns is a gutter.
    expect(taken(text, [stroke(150, 100, 0, 100), stroke(150, 380, 0, 100)])).toBe(0);
    const columns = [...prose(0, 11, 211, 50, 140, 15), ...prose(20, 11, 218, 220, 140, 15)];
    expect(taken(columns, [stroke(205, 202, 0, 170)])).toBe(22);
    // Three columns of a few lines each.
    const three = [50, 160, 270].flatMap((x) => prose(x, 6, 211 + x / 20, x, 100, 15));
    expect(taken(three)).toBe(0);
  });

  it("takes no column of a table's shaded cells for a box of text", () => {
    const text = prose(0, 6, 211, 50, 180, 24);
    const cells = Array.from({ length: 6 }, (_, k) => fill(40, 200 + 24 * k, 200, 24));
    const beside = Array.from({ length: 6 }, (_, k) => fill(240, 200 + 24 * k, 60, 24));
    const names = ["Line", "Curve", "Arrow", "Shape", "Text", "Frame"].map((t, k) =>
      line(t, 250, 219 + 24 * k, { width: 30 }),
    );
    const taken = (lines: Line[], paths: PathBox[]) =>
      textGrounds(page(0, lines, { paths }), m, lines).paths.size;
    expect(taken(text, cells)).toBeGreaterThan(0);
    expect(taken([...text, ...names], [...cells, ...beside])).toBe(0);
  });

  it("keeps the shaded names of a chart's bars in the chart (should not fire)", () => {
    const names = ["Wheat", "Barley", "Oats", "Rye", "Maize", "Rice"].map((t, k) =>
      line(t, 50, 211 + 15 * k, { width: 30 }),
    );
    const p = page(0, names, {
      paths: [...strips(6, 200), ...names.map((_, k) => fill(120, 203 + 15 * k, 60 + 20 * k, 9))],
    });
    detectPageFloats(p, m);
    expect(held(p, names)).toBe(names.length);
  });

  it("leaves a band that holds only a caption to the frame under it", () => {
    const caption = prose(0, 3, 62, 50, 310, 14);
    (caption[0] as Line).text = "Figure 3: How the harvest changed from year to year in the north";
    const bands = [fill(40, 54, 340, 42), ...[54, 67, 81].map((y) => fill(45, y, 330, 14))];
    const p = page(0, [...caption, ...prose(20, 4, 400, 40, 340)], {
      paths: [...bands, fill(40, 95, 340, 1), fill(40, 350, 340, 1)],
    });
    expect(textGrounds(p, m, p.lines).paths.size).toBeGreaterThan(0);
    expect(textGrounds(p, m, p.lines, new Set(p.lines.slice(0, 3))).paths.size).toBe(0);
  });

  it("leaves the legend band under a drawing in its picture (should not fire)", () => {
    const legend = [line("Figure 5. How it grew", 50, 211, { width: 200 })];
    legend.push(...prose(0, 11, 226, 50, 310, 15));
    const above = prose(20, 3, 40, 40, 340);
    const taken = (drawing: PathBox[]) => {
      const p = page(0, [...above, ...legend], { paths: [...strips(12, 200), ...drawing] });
      const own = p.lines.slice(above.length);
      return textGrounds(p, m, p.lines, new Set(own.slice(0, 1))).lines.size;
    };
    expect(taken([0, 1, 2, 3].map((k) => stroke(80 + 40 * k, 100, 30, 80)))).toBe(0);
    // The drawing is on the page before.
    expect(taken([])).toBe(12);
  });
});

describe("W-1892 a side panel of short lines", () => {
  const items = (n: number, y: number) =>
    Array.from({ length: n }, (_, k) =>
      line(`panel${k} of short words`, 35, y + 11 * k, { size: 8, width: 60 + ((k * 7) % 30) }),
    );
  const body = prose(0, 30, 100, 160, 240);
  const logo = [0, 1, 2, 3, 4, 5].flatMap((k) =>
    [0, 1, 2, 3, 4, 5].map((j) => stroke(40 + 13 * k, 100 + 13 * j, 12, 12)),
  );

  it("is text, and its logo a picture of its own (should fire)", () => {
    const text = items(20, 200);
    const p = page(0, [...text, ...body], {
      paths: [stroke(28, 90, 115, 340), stroke(28, 188, 115, 0), stroke(28, 300, 115, 0), ...logo],
    });
    const floats = detectPageFloats(p, m);
    expect(held(p, text)).toBe(0);
    expect(floats.length).toBe(1);
    expect((floats[0]?.box.y ?? 0) + (floats[0]?.box.height ?? 0)).toBeLessThan(190);
  });

  it("keeps every word where the panel is text already (should not fire)", () => {
    const text = Array.from({ length: 20 }, (_, k) =>
      line(bodyText(0, k, 45), 35, 200 + 11 * k, { size: 8, width: 100 }),
    );
    const tile = line("topics", 45, 140, { width: 40 });
    const p = page(0, [...text, tile, ...body], {
      paths: [stroke(28, 90, 115, 450), ...logo.slice(0, 18)],
    });
    detectPageFloats(p, m);
    expect(held(p, [...text, tile])).toBe(0);
  });

  it("is a drawing when its lines are labels set about it (should not fire)", () => {
    const text = items(20, 200).map((l, k) => {
      const x = 35 + ((k * 37) % 50);
      return line(l.text, x, l.baseline, { size: 8, width: 40 });
    });
    const p = page(0, [...text, ...body], {
      paths: [stroke(28, 90, 115, 340), stroke(28, 188, 115, 0), ...logo],
    });
    detectPageFloats(p, m);
    expect(held(p, text)).toBe(text.length);
  });
});

describe("W-1897 a table that a sign in its head made a display", () => {
  const rows = (cells: string[][]) =>
    cells.flatMap((r, k) =>
      r.map((t, j) => ({
        ...line(t, 60 + 90 * j, 100 + 12 * k, { width: 40 }),
        row: k,
        float: "f",
      })),
    );

  it("counts rows that open with a word and go on with numbers", () => {
    const table = [
      ["Factor", "Good", "Poor"],
      ["Age", "65±13", "67±12"],
      ["Women", "52 (26.1)", "68"],
    ];
    expect(namedRows(rows(table), "f")).toBe(2);
    expect(namedRows(rows(table), "g")).toBe(0);
  });

  it("counts no row of a system of equations or a matrix", () => {
    const system = [
      ["x + 2y", "= 5", "(1)"],
      ["1", "0", "3"],
      ["max", "f(x) = 2"],
      ["cos", "= 0.5"],
    ];
    expect(namedRows(rows(system), "f")).toBe(0);
  });
});

describe("W-1890, W-1892 a panel that a paragraph runs round", () => {
  const box = { x: 380, y: 95, width: 170, height: 130 };
  const panel = prose(50, 10, 100, 390, 150);
  const cuts = (body: Line[]) => {
    const p = page(0, [...body, ...panel]);
    return cutsParagraph(p, { box, own: p.lines.slice(body.length) }, m);
  };
  /** Lines from the page's top: `beside` narrow ones next to the panel, then wide ones under it. */
  const flow = (beside: number, under: number, gap: number) => [
    ...prose(0, beside, 100, 40, 320, 14),
    ...prose(20, under, 100 + 14 * beside + gap, 40, 500, 14),
  ];

  it("cuts a sentence that goes on under it in wider lines (should fire)", () => {
    expect(cuts(flow(10, 12, 0))).toBe(true);
  });

  it("cuts nothing when a new paragraph starts under it (should not fire)", () => {
    expect(cuts(flow(10, 12, 16))).toBe(false);
  });

  it("cuts nothing beside a column of one width (should not fire)", () => {
    expect(cuts(prose(0, 30, 100, 40, 320, 14))).toBe(false);
  });

  it("cuts nothing in a list whose marks are lines of their own (should not fire)", () => {
    const list = [0, 1, 2, 3].flatMap((i) => [
      line("\u2022", 40, 100 + 42 * i, { width: 5 }),
      ...prose(50 + 10 * i, 3, 100 + 42 * i, 58, 480, 14),
    ]);
    const low = prose(90, 10, 340, 60, 480);
    const p = page(0, [...list, ...low]);
    const around = { x: 40, y: 330, width: 520, height: 150 };
    expect(cutsParagraph(p, { box: around, own: p.lines.slice(list.length) }, m)).toBe(false);
  });

  it("sees the cut when a second panel stands beside the text too (should fire)", () => {
    const body = flow(26, 12, 0);
    const second = prose(70, 8, 310, 390, 150);
    const p = page(0, [...body, ...panel, ...second]);
    const own = p.lines.slice(body.length);
    const a = { box, own: own.slice(0, panel.length) };
    const b = { box: { ...box, y: 305, height: 110 }, own: own.slice(panel.length) };
    expect(cutsParagraph(p, a, m, [b])).toBe(true);
  });

  it("counts a picture that stays in the panel (should fire)", () => {
    const body = prose(0, 24, 100, 40, 320, 14);
    const p = page(0, [...body, ...panel]);
    const own = p.lines.slice(body.length);
    const pictures = [{ x: 45, y: 210, width: 300, height: 20 }];
    expect(cutsParagraph(p, { box, own }, m)).toBe(false);
    expect(cutsParagraph(p, { box, own, pictures }, m)).toBe(true);
  });

  it("compares the finished pages: a full line made short parts, a mark before a line does not", () => {
    const names = prose(0, 5, 100, 40, 300, 12);
    const was = nextLines(page(0, names), m);
    expect(parts(was, nextLines(page(0, names), m), m).size).toBe(0);
    const wide = nextLines(page(0, [...names, ...prose(20, 4, 160, 40, 480, 12)]), m);
    expect(parts(was, wide, m).size).toBeGreaterThan(0);
    const [first, ...rest] = names as [Line, ...Line[]];
    const marked = line(`A ${first.text}`, 34, 100, { width: 306 });
    marked.runs = [...first.runs];
    expect(parts(was, nextLines(page(0, [marked, ...rest]), m), m).size).toBe(0);
  });
});

describe("W-1890 a paragraph outside the panels, as S9 builds it with and without them", () => {
  const body = [
    "The first line of it has ended.",
    "The next goes on to a third line",
    "that ends.",
  ];
  const lines = body.map((t, k) => line(t, 40, 100 + 12 * k, { width: 300 - 40 * k }));
  const flow = (paragraphs: Line[][], kind: "prose" | "verse" = "prose"): Flow =>
    new Map(
      paragraphs.flatMap((p) =>
        p.map((l, i) => [runKey(l.runs[0]), { line: l, next: p[i + 1], kind }] as const),
      ),
    );
  const [a, b, c] = lines as [Line, Line, Line];
  const was = flow([[a, b, c]]);

  it("parts when it is cut, after a full stop too (should fire)", () => {
    expect(paragraphsPart(was, flow([[a, b], [c]]), 12)).toBe(true);
    expect(paragraphsPart(was, flow([[a], [b, c]]), 12)).toBe(true);
  });

  it("parts when its lines become verse (should fire)", () => {
    expect(paragraphsPart(was, flow([[a, b, c]], "verse"), 12)).toBe(true);
  });

  it("parts when a line of the text goes into a table (should fire)", () => {
    const head = line("A heading over the next part", 40, 300, { width: 120 });
    expect(paragraphsPart(flow([[head]]), flow([]), 12)).toBe(false);
    head.furniture = "float";
    expect(paragraphsPart(flow([[head]]), flow([]), 12)).toBe(true);
  });

  it("does not part when it stays whole, or was never one (should not fire)", () => {
    expect(paragraphsPart(was, flow([[a, b, c]]), 12)).toBe(false);
    expect(paragraphsPart(flow([[a], [b, c]]), flow([[a], [b, c]]), 12)).toBe(false);
  });

  it("lets go of items and sentences that were run together (should not fire)", () => {
    const item = line("\u2022 An item of a list", 40, 112, { width: 200 });
    const last = line("Every line here is a sentence.", 40, 112, { width: 200 });
    expect(paragraphsPart(flow([[a, item]]), flow([[a], [item]]), 12)).toBe(false);
    expect(paragraphsPart(flow([[a, last]]), flow([[a], [last]]), 12)).toBe(false);
  });
});
