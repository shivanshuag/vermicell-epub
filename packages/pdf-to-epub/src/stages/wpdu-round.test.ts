// WP-DU round: a sum's limits kept in its display's picture (W-1410), a figure's axis titles
// kept in its picture (W-1411), and a section number not taken for an equation's (W-1412).

import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import type { Block, FloatRegion, Inline, PageLines, ParagraphBlock, Run } from "../types.ts";
import { panelsTogether, tightBox, turnedBox } from "./s16-floats.ts";
import { placeLinks } from "./s18-links.ts";

describe("W-1410 a limit moved for reading order is masked and kept where it is drawn", () => {
  it("measures the limit's ink at its drawn x, under the sign", () => {
    // "∑" drawn at 315–329; S3 moved its lower limit "p=1" (drawn at 315) to the sign's end.
    const sum = run("∑", 315, 307, { width: 14 });
    const limit = run("p=1", 329.3, 328, { size: 7, width: 10, drawnX: 315.2 });
    const box = tightBox(line("∑p=1", 315, 316, { runs: [sum, limit] }));
    expect(box.x).toBeCloseTo(315, 0);
    const own = tightBox(line("p=1", 329, 328, { runs: [limit] }));
    expect(own.x).toBeCloseTo(315.2);
    expect(own.x + own.width).toBeCloseTo(325.2);
  });
});

const rotatedRun = (extra: Partial<Run>): Run => ({
  text: "Test error",
  x: 65.5,
  y: 128,
  width: 21,
  height: 5.8,
  baseline: 132.6,
  size: 4.9,
  font: "f",
  style: { bold: false, italic: false, mono: false, smallCaps: false, math: false },
  dir: "ltr",
  order: 0,
  ...extra,
});

describe("W-1411 a figure keeps its axis titles", () => {
  it("draws text read upwards left of its origin", () => {
    const b = turnedBox(rotatedRun({ angle: 90 }));
    expect(b.x).toBeCloseTo(65.5 - 4.6, 1);
    expect(b.x + b.width).toBeCloseTo(65.5 + 1.2, 1);
    expect(b.y).toBeCloseTo(132.6 - 21, 1);
    expect(b.y + b.height).toBeCloseTo(132.6, 1);
    // Read downwards, right of it.
    const d = turnedBox(rotatedRun({ angle: -90 }));
    expect(d.x).toBeCloseTo(65.5 - 1.2, 1);
    expect(d.y).toBeCloseTo(132.6, 1);
  });

  const fig = (): FloatRegion =>
    ({
      id: "f",
      pageIndex: 0,
      kind: "figure",
      box: { x: 65.5, y: 73, width: 470, height: 100 },
      text: "",
    }) as FloatRegion;
  const glyph = (x: number, y: number, w = 5, h = 6) => ({
    box: { x, y, width: w, height: h },
    fill: true,
    stroke: false,
  });
  const page = (paths: ReturnType<typeof glyph>[], rotated: Run[] = []): PageLines =>
    ({
      index: 0,
      width: 612,
      height: 792,
      lines: [line("(a) Ridgeless vs. Ridge", 96, 194, { size: 9 })],
      rotated,
      paths,
      images: [],
      links: [],
    }) as unknown as PageLines;

  it("takes in a y title read upwards at its left edge", () => {
    const f = fig();
    panelsTogether(page([], [rotatedRun({ angle: 90 })]), [f], 10);
    expect(f.box.x).toBeLessThan(61.5);
  });

  it("takes in the titles drawn as outlines just under it", () => {
    const f = fig();
    panelsTogether(page([glyph(143, 175), glyph(306, 175), glyph(469, 175)]), [f], 10);
    expect(f.box.y + f.box.height).toBeCloseTo(181);
  });

  it("not a caption line drawn as outlines", () => {
    const f = fig();
    const row = Array.from({ length: 60 }, (_, i) => glyph(70 + 7 * i, 176));
    panelsTogether(page(row), [f], 10);
    expect(f.box.y + f.box.height).toBe(173);
  });

  it("not the first of several lines drawn as outlines", () => {
    const f = fig();
    const rows = [176, 188].flatMap((y) => [glyph(143, y), glyph(306, y)]);
    panelsTogether(page(rows), [f], 10);
    expect(f.box.y + f.box.height).toBe(173);
  });

  it("takes in slanted tick labels hanging under it, not into the figure below", () => {
    const top = fig();
    const below = { ...fig(), id: "g", box: { x: 65.5, y: 210, width: 470, height: 100 } };
    // set at 30 degrees, from just under the axis down towards the next figure
    const tick = rotatedRun({
      text: "Equal capture",
      x: 300,
      y: 196.4,
      baseline: 201,
      width: 55,
      angle: 30,
    });
    const p = page([], [tick]);
    p.lines = [];
    panelsTogether(p, [top, below], 10);
    expect(top.box.y + top.box.height).toBeGreaterThan(200);
    expect(below.box.y).toBe(210);
  });

  it("leaves a grid chart's slanted tick labels to it, not to the chart below", () => {
    const top = { ...fig(), grid: { rows: [], cols: [] } as unknown as FloatRegion["grid"] };
    const below = { ...fig(), id: "g", box: { x: 65.5, y: 205, width: 470, height: 100 } };
    const tick = rotatedRun({
      text: "Equal capture",
      x: 300,
      y: 196.4,
      baseline: 201,
      width: 55,
      angle: 30,
    });
    const p = page([], [tick]);
    p.lines = [];
    panelsTogether(p, [top, below], 10);
    expect(below.box.y).toBe(205);
  });

  it("leaves slanted tick labels reaching into the chart below to the chart they hang under", () => {
    const top = fig();
    const below = { ...fig(), id: "g", box: { x: 65.5, y: 192, width: 470, height: 100 } };
    const tick = rotatedRun({
      text: "Equal capture",
      x: 300,
      y: 196.4,
      baseline: 201,
      width: 55,
      angle: 30,
    });
    const p = page([], [tick]);
    p.lines = [];
    panelsTogether(p, [top, below], 10);
    expect(below.box.y).toBe(192);
    expect(top.box.y + top.box.height).toBeGreaterThan(200);
  });

  it("not past the page's text", () => {
    const f = fig();
    const p = page([glyph(143, 190)]);
    p.lines = [line("(a) Ridgeless vs. Ridge", 96, 183, { size: 9 })];
    panelsTogether(p, [f], 10);
    expect(f.box.y + f.box.height).toBe(173);
  });
});

const linked = (content: Inline[]) =>
  content
    .map((i) => (i.kind === "text" ? (i.href ? `[${i.text}→${i.href}]` : i.text) : ""))
    .join("");

describe("W-1412 a section's number is not an equation's", () => {
  const heading: Block = {
    kind: "heading",
    id: "h2",
    pageIndex: 2,
    level: 2,
    content: [{ kind: "text", text: "2. Setup" }],
    box: { x: 55, y: 293, width: 41, height: 11 },
  } as Block;
  const eq: Block = {
    kind: "figure",
    id: "eq2",
    pageIndex: 2,
    imageId: "img",
    width: 1,
    alt: "",
    float: "equation",
    number: "2",
    box: { x: 103, y: 558, width: 138, height: 13 },
  };
  const placed = (text: string, at: number, target: { pageIndex: number; y: number }) => {
    const r = run(text, 306, 568);
    const l = line(text, 306, 568, { runs: [r] });
    const body: ParagraphBlock = {
      kind: "paragraph",
      id: "b",
      pageIndex: 1,
      content: [{ kind: "text", text }],
      box: { x: 306, y: 558, width: 235, height: 12 },
    };
    const out = placeLinks({
      blocks: [body, heading, eq],
      pages: [
        {
          index: 1,
          lines: [l],
          links: [{ box: { x: 306 + at * 5, y: 559, width: 5, height: 10 }, target }],
        },
      ],
    });
    return linked((out.blocks[0] as ParagraphBlock).content);
  };

  it("leaves 'Section 2' on the section its destination names", () => {
    expect(placed("In Section 2 the setup", 11, { pageIndex: 2, y: 283 })).toContain("[2→#h2]");
  });

  it("leaves a bare number on a heading that opens with it", () => {
    expect(placed("as seen in 2 above", 11, { pageIndex: 2, y: 283 })).toContain("[2→#h2]");
  });

  it("still sends a number after 'Eq.' to the equation", () => {
    expect(placed("using Eq. 2 we get", 10, { pageIndex: 2, y: 283 })).toContain("[2→#eq2]");
  });

  it("still sends a bare number whose destination is no such heading to the equation", () => {
    expect(placed("using 2 we get", 6, { pageIndex: 2, y: 400 })).toContain("[2→#eq2]");
  });
});
