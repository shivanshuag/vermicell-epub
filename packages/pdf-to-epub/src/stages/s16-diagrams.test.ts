import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { boxDiagrams, cellGrid, columnRuledGrid } from "./s16-diagrams.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const prose = (pageIndex: number, from: number, n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(pageIndex, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
  );
const tint = (x: number, y: number, width: number, height: number): PathBox => ({
  box: { x, y, width, height },
  stroke: false,
  fill: true,
});
const stroke = (x: number, y: number, width: number, height: number): PathBox => ({
  box: { x, y, width, height },
  stroke: true,
  fill: false,
});

/** Two columns of three tinted boxes, 130 x 30 pt (text tints: 13 B wide), each with three lines
 * of 7 pt text, 78 words in all. */
function chart(gapX: number, gapY: number, arrows: boolean) {
  const paths: PathBox[] = [];
  const inside: Line[] = [];
  const words = ["Draft the", "plan now", "Check it", "with staff", "Send to", "the office"];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 2; c++) {
      const x = 70 + c * (130 + gapX);
      const y = 250 + r * (30 + gapY);
      paths.push(tint(x, y, 130, 30));
      const k = (r * 2 + c) % 3;
      inside.push(line(`${words[2 * k]} ${r}${c}`, x + 6, y + 12, { size: 7 }));
      inside.push(line(`${words[2 * k + 1]} and then`, x + 6, y + 20, { size: 7 }));
      inside.push(line("pass it on to them", x + 6, y + 28, { size: 7 }));
      if (arrows && c === 0) paths.push(stroke(x + 131, y + 15, gapX - 2, 0.5));
      if (arrows && r < 2) paths.push(stroke(x + 65, y + 31, 0.5, gapY - 2));
    }
  return { paths, inside };
}

const furniture = (p: PageLines, l: Line) =>
  p.lines.find((x) => x.text === l.text && x.baseline === l.baseline)?.furniture;

describe("W-600 a diagram of text boxes is a figure (WP-AD)", () => {
  it("takes tinted boxes joined by arrows as one figure, with its caption", () => {
    // Before W-600 the arrows alone made a figure only by taking the boxes' labels in; a
    // wordy chart with no caption next to it was rejected (over 60 words) and read as text.
    const { paths, inside } = chart(30, 20, true);
    const caption = line("Figure 1: How a request is handled.", 50, 235);
    const p = page(0, [...prose(0, 0, 14, 60), caption, ...inside, ...prose(0, 20, 10, 420)], {
      paths,
    });
    const floats = detectPageFloats(p, floatMetrics([p]));
    const fig = floats.find((f) => f.kind === "figure");
    expect(fig).toBeDefined();
    expect(fig?.caption?.[0]?.text).toMatch(/^Figure 1/);
    for (const l of inside) expect(furniture(p, l)).toBe("float");
    expect(p.lines.filter((l) => !l.furniture).length).toBeGreaterThanOrEqual(24);
  });

  it("takes a wordy chart with no caption beside it as a figure", () => {
    const { paths, inside } = chart(30, 20, true);
    const p = page(0, [...prose(0, 0, 14, 60), ...inside, ...prose(0, 20, 10, 420)], { paths });
    const floats = detectPageFloats(p, floatMetrics([p]));
    expect(floats.filter((f) => f.kind === "figure")).toHaveLength(1);
    for (const l of inside) expect(furniture(p, l)).toBe("float");
  });

  it("leaves tinted boxes with no connector between them as text", () => {
    const { paths, inside } = chart(30, 20, false);
    const p = page(0, [...prose(0, 0, 14, 60), ...inside, ...prose(0, 20, 10, 420)], { paths });
    detectPageFloats(p, floatMetrics([p]));
    for (const l of inside) expect(furniture(p, l)).toBeUndefined();
  });

  it("makes no figure of shaded cells that touch (a table's)", () => {
    const { paths, inside } = chart(0.5, 0.5, false);
    const p = page(0, [...prose(0, 0, 14, 60), ...inside, ...prose(0, 20, 10, 420)], { paths });
    expect(boxDiagrams(p, p.lines, 10)).toEqual([]);
  });

  it("leaves boxes with running text between them as text (W-600)", () => {
    const { paths, inside } = chart(30, 20, true);
    const between = line(bodyText(0, 40, 64).padEnd(64, "x"), 50, 292);
    const p = page(0, [...prose(0, 0, 14, 60), ...inside, between, ...prose(0, 20, 10, 420)], {
      paths,
    });
    expect(boxDiagrams(p, p.lines, 10)).toEqual([]);
  });
});

/** A street map: thin streets every 50 pt across and 60 pt down, running off the page, with
 * name tags (filled boxes of two words) set against them, and a numbered legend in small type
 * among the streets. */
function map() {
  const paths: PathBox[] = [];
  for (let k = 0; k <= 8; k++) paths.push(stroke(-50, 100 + 50 * k, 520, 0.5));
  for (let k = 0; k <= 7; k++) paths.push(stroke(10 + 60 * k, 80, 0.5, 440));
  const tags: Line[] = [];
  const at = [
    [30, 102],
    [150, 102],
    [270, 152],
    [30, 202],
    [210, 252],
    [90, 302],
  ];
  at.forEach(([x, y], k) => {
    paths.push(tint(x as number, y as number, 50, 12));
    tags.push(line(`Site ${k + 1}`, (x as number) + 4, (y as number) + 9, { size: 7 }));
  });
  const legend: Line[] = [];
  for (let k = 0; k < 12; k++) {
    const block = Math.floor(k / 4);
    legend.push(
      line(`${k + 1} Centre for local work`, 245, 365 + 50 * block + 10 * (k % 4), { size: 7 }),
    );
  }
  return { paths, tags, legend };
}

describe("W-600 / W-601 a street map is neither a diagram nor a table (WP-AD)", () => {
  it("keeps a map's tags and its legend as text", () => {
    const { paths, tags, legend } = map();
    const p = page(0, [...prose(0, 0, 4, 20), ...tags, ...legend, ...prose(0, 20, 5, 535)], {
      paths,
    });
    expect(boxDiagrams(p, p.lines, 10)).toEqual([]);
    detectPageFloats(p, floatMetrics([p]));
    for (const l of [...tags, ...legend]) expect(furniture(p, l)).toBeUndefined();
  });

  it("is no ruled grid when most of its cells are empty", () => {
    // Labels on both sides of an inner divider in three rows, in 6 of a grid's 35 cells.
    const paths: PathBox[] = [];
    for (let k = 0; k <= 5; k++) paths.push(stroke(40, 100 + 50 * k, 350, 0.5));
    for (let k = 0; k <= 7; k++) paths.push(stroke(40 + 50 * k, 100, 0.5, 250));
    const labels = [0, 1, 2].flatMap((r) => [
      line(`North ${r}`, 46, 130 + 50 * r, { size: 7 }),
      line(`South ${r}`, 246, 130 + 50 * r, { size: 7 }),
    ]);
    const box = { x: 40, y: 100, width: 350, height: 250 };
    expect(cellGrid(paths, labels, box, 3.5)).toBe(false);
  });
});

describe("W-601 / W-602 a ruled grid of a name and its description is a table (WP-AD)", () => {
  /** A framed two-column grid: a short name, then two lines of description per row. */
  function grid(rows: number, top: number) {
    const x0 = 40;
    const x1 = 140;
    const x2 = 390;
    const pitch = 34;
    const paths: PathBox[] = [];
    const cells: Line[] = [];
    for (let r = 0; r <= rows; r++) paths.push(stroke(x0, top + r * pitch, x2 - x0, 0.5));
    for (const x of [x0, x1, x2]) paths.push(stroke(x, top, 0.5, rows * pitch));
    for (let r = 0; r < rows; r++) {
      const y = top + r * pitch + 13;
      cells.push(line(`Option ${r}`, x0 + 6, y));
      cells.push(line(bodyText(0, 50 + r, 46).slice(0, 46), x1 + 6, y));
      cells.push(line(`${bodyText(0, 60 + r, 30).slice(0, 30)} was set.`, x1 + 6, y + 12));
    }
    return { paths, cells };
  }

  it("takes the grid as a table, not an aside, and reads it row by row", () => {
    const { paths, cells } = grid(5, 240);
    const p = page(0, [...prose(0, 0, 14, 60), ...cells, ...prose(0, 20, 10, 430)], { paths });
    const floats = detectPageFloats(p, floatMetrics([p]));
    const table = floats.find((f) => f.kind === "table");
    expect(table).toBeDefined();
    for (const l of cells) expect(furniture(p, l)).toBe("float");
    // The first row is data, not column headings (W-602).
    expect(table?.grid?.head).toBe(0);
    expect(table?.grid?.rows).toHaveLength(5);
  });

  it.each(["2. Q. 3. Q. 4. Q. 1. Q.", "2° tr. 3° tr. 4° tr. 1° tr."])(
    "keeps a first row of short labels ending at a stop as the header: %s (W-602)",
    (labels) => {
      const { paths, cells } = grid(5, 240);
      // The first row's description (cells 1 and 2) becomes a row of quarter labels.
      const kept = cells.filter((_, k) => k !== 1 && k !== 2);
      const head = line(labels, 146, 253);
      const p = page(0, [...prose(0, 0, 14, 60), ...kept, head, ...prose(0, 20, 10, 430)], {
        paths,
      });
      const table = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "table");
      expect(table?.grid?.head).toBe(1);
    },
  );

  it("keeps two grids one above the other as two tables of text", () => {
    // A stack of rules from step 1 ran from the first grid into the second; widened by both,
    // the two became one region, which no grid could part, drawn as a picture of a table.
    const a = grid(4, 100);
    const b = grid(4, 280);
    const notes = [line("1. A note on the first table.", 40, 250, { size: 7 })];
    const head = line("More options", 40, 270, { size: 11 });
    const p = page(0, [...a.cells, ...notes, head, ...b.cells, ...prose(0, 20, 10, 440)], {
      paths: [...a.paths, ...b.paths],
    });
    const tables = detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "table");
    expect(tables).toHaveLength(2);
    for (const t of tables) expect(t.grid?.rows).toHaveLength(4);
    expect(furniture(p, head)).toBeUndefined();
  });

  it("is no grid when a line runs across the divider", () => {
    const { paths, cells } = grid(5, 240);
    const across = line(bodyText(0, 90, 64).padEnd(64, "x"), 46, 240 + 34 + 26);
    const box = { x: 40, y: 240, width: 350, height: 170 };
    expect(cellGrid(paths, [...cells, across], box, 3.5)).toBe(false);
    expect(cellGrid(paths, cells, box, 3.5)).toBe(true);
  });
});

describe("column-ruled grids (W-1245)", () => {
  /** A transcript: a code, a speaker and a speech column, ruled down, a rule under the head and
   * at the foot, turns parted by space only; `dividers` is which inner rules are drawn. */
  function transcript(turns: number, top: number, dividers = [100, 180], ruleHeight = 1) {
    const x0 = 40;
    const x3 = 520;
    const pitch = 12;
    const paths: PathBox[] = [];
    const cells: Line[] = [
      line("Code", x0 + 6, top + 13),
      line("Speaker", 106, top + 13),
      line("What was said", 186, top + 13),
    ];
    let y = top + 13 + 24;
    for (let t = 0; t < turns; t++) {
      cells.push(line(`C${t}`, x0 + 6, y));
      cells.push(line(`Speaker ${t}`, 106, y));
      const n = 2 + (t % 2);
      for (let k = 0; k < n; k++)
        cells.push(line(bodyText(0, 40 + 3 * t + k, 52).slice(0, 52), 186, y + k * pitch));
      y += n * pitch + 12;
    }
    const height = y - top;
    paths.push(stroke(x0, top, x3 - x0, 0.5));
    paths.push(stroke(x0, top + 20, x3 - x0, 0.5));
    paths.push(stroke(x0, y, x3 - x0, 0.5));
    for (const x of [x0, x3]) paths.push(stroke(x, top, 0.5, height));
    for (const x of dividers) paths.push(stroke(x, top, 0.5, height * ruleHeight));
    return { paths, cells, box: { x: x0, y: top, width: x3 - x0, height } };
  }

  it("takes a transcript ruled down but not across as a table, a row per turn", () => {
    const { paths, cells, box } = transcript(6, 200);
    expect(cellGrid(paths, cells, box, 3.5)).toBe(false);
    expect(columnRuledGrid(paths, cells, box, 3.5)).toBe(true);
    const p = page(0, [...prose(0, 0, 10, 60), ...cells, ...prose(0, 20, 6, 640)], { paths });
    const table = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "table");
    expect(table?.grid?.rows.length).toBeGreaterThanOrEqual(6);
    for (const l of cells) expect(furniture(p, l)).toBe("float");
  });

  it("is no column-ruled grid with one column rule (a framed page of two columns)", () => {
    const { paths, cells, box } = transcript(6, 200, [180]);
    expect(columnRuledGrid(paths, cells, box, 3.5)).toBe(false);
  });

  it("is no column-ruled grid when the rules stop part of the way down", () => {
    const { paths, cells, box } = transcript(6, 200, [100, 180], 0.5);
    expect(columnRuledGrid(paths, cells, box, 3.5)).toBe(false);
  });
});
