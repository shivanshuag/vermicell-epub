// WP-O2 round: the last round's table rules kept from cutting text: a short line of the next
// column is no cell (W-114), and a gap between two columns of words is no table's (W-24).

import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { orderPage, sideColumns } from "./s6-reading-order.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const rule = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0.5 },
  stroke: true,
  fill: false,
});

const WORDS = "the results of the analyses are shown in the figures below and above".split(" ");
const sentence = (k: number, n: number) =>
  Array.from({ length: n }, (_, i) => WORDS[(k + i) % WORDS.length]).join(" ");

function table(top: number, rows: number): Line[] {
  return Array.from({ length: rows }, (_, r) => [
    line(`Row ${r}`, 60, top + 12 * r),
    line(`${r}.25`, 200, top + 12 * r),
    line(`${r}.50`, 300, top + 12 * r),
    line(`${r}.75`, 400, top + 12 * r),
  ]).flat();
}

describe("W-114 a column's short lines beside prose between two tables (WP-O2)", () => {
  it("splits the rule stack: a paragraph's last line and a heading are no cells (should fire)", () => {
    const body: Line[] = [];
    const right: [string, number][] = [
      [sentence(0, 9), 200],
      ["Figure 1.", 40],
      ["Discussion", 50],
      [sentence(3, 6), 200],
      [sentence(5, 6), 200],
      [sentence(7, 6), 200],
    ];
    for (let k = 0; k < 6; k++) {
      const y = 140 + 12 * k;
      if (k === 0) body.push(line("of the analyses.", 50, y, { width: 70 }));
      else body.push(line(`${sentence(k, 9)} x${k}`, 50, y, { width: 200 }));
      const [text, width] = right[k] as [string, number];
      body.push(line(text, 270, y, { width }));
    }
    const cap1 = line("Table 1. The first results.", 50, 50);
    const cap2 = line("Table 2. The second results.", 50, 260);
    const p = page(0, [cap1, ...table(72, 4), ...body, cap2, ...table(282, 4)], {
      width: 520,
      paths: [
        rule(50, 60, 420),
        rule(50, 70, 420),
        rule(50, 120, 420),
        rule(50, 270, 420),
        rule(50, 280, 420),
        rule(50, 330, 420),
      ],
    });
    const tables = detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "table");
    expect(tables).toHaveLength(2);
    for (const t of tables) expect(t.box.height).toBeLessThan(100);
  });
});

describe("W-24 side columns of words on one card's rows (WP-O2)", () => {
  const card = (capText: (k: number) => string) => {
    // Headlines at their own baselines on the left; on the right a card's text with a short
    // piece beside each of its lines, on the same baselines (that narrow gap fails).
    const lines: Line[] = [];
    for (let k = 0; k < 3; k++)
      lines.push(
        line(`Head${k} ${sentence(k, 5)}`, 50, 105.5 + 13.5 * k, { width: 165, size: 9.5 }),
      );
    for (let k = 0; k < 10; k++) {
      const y = 100 + 11 * k;
      lines.push(line(`Card${k} ${sentence(k + 2, 4)}`, 224, y, { width: 100, size: 7.3 }));
      lines.push(line(capText(k), 334, y + 0.5, { width: 48, size: 8 }));
    }
    return sideColumns(lines, 8).map((g) => [g.left, g.right]);
  };
  it("keeps the headline gap when words share the card's rows (should fire)", () => {
    expect(card((k) => `Cap${k} words`)).toEqual([[215, 224]]);
  });
  it("drops it when figures share them: a table's labels (should not fire)", () => {
    expect(card((k) => `${k}.25 1${k}0`)).toEqual([]);
  });
});

const picture = (box: { x: number; y: number; width: number; height: number }) =>
  ({ id: "im", pixelWidth: 100, pixelHeight: 100, box }) as PageLines["images"][number];

/** A column of text (x 72, 190 wide) beside a figure (x 274) whose caption runs at its own baselines. */
function besideFigure(capRows: number[], capTop: number) {
  const body: Line[] = [];
  for (let k = 0; k < 24; k++)
    body.push(line(`B${k} ${sentence(k, 8)}`, 72, 100 + 11.5 * k, { width: 190, row: k }));
  const cap = capRows.map((r, i) =>
    line(
      i === 0 ? "Figure 3: The rig in its frame and" : `C${i} ${sentence(i, 7)}`,
      274,
      capTop + 11.5 * i,
      {
        width: 260,
        row: r,
      },
    ),
  );
  return { body, cap };
}

describe("W-114 a caption beside a column of text (WP-O2)", () => {
  it("reads the caption whole at a paragraph break of the text beside its figure (should fire)", () => {
    const { body, cap } = besideFigure([12, 13, 14], 243.5);
    // A paragraph ends on B9 (short, a full stop) and B10 starts indented.
    const b9 = body[9] as Line;
    body[9] = { ...b9, text: "the end of it.", box: { ...b9.box, width: 60 } };
    const b10 = body[10] as Line;
    body[10] = { ...b10, box: { ...b10.box, x: 86, width: 176 } };
    const float = {
      id: "float-p1-1",
      kind: "figure",
      box: { x: 274, y: 180, width: 260, height: 50 },
      pageIndex: 0,
    } as unknown as NonNullable<PageLines["floats"]>[number];
    for (const c of cap) c.caption = float.id;
    const t = orderPage(
      page(0, [...body, ...cap], { width: 612, floats: [float] }),
    ).regions.flatMap((r) => r.lines.map((l) => l.text.split(" ")[0]));
    const at = t.indexOf("Figure");
    expect(t.slice(at, at + 3)).toEqual(["Figure", "C1", "C2"]);
    expect(t[at - 1]).toBe("the");
    expect(t[at + 3]).toBe("B10");
  });
});

describe("W-114 a caption on the rows of the text beside it (WP-O2)", () => {
  it("finds the caption and keeps the text's lines out of it (should fire)", () => {
    const { body, cap } = besideFigure([18, 19, 20], 100 + 11.5 * 18 + 6);
    const p = page(0, [...body, ...cap], {
      width: 612,
      images: [picture({ x: 274, y: 90, width: 260, height: 200 })],
    });
    const floats = detectPageFloats(p, floatMetrics([p]));
    const fig = floats.find((f) => f.caption?.length);
    expect(fig?.caption?.map((l) => l.text.split(" ")[0])).toEqual(["Figure", "C1", "C2"]);
  });
});

describe("W-114 a paragraph's last line over a figure is no label (WP-O2)", () => {
  it("leaves the column's lines above a picture out of it (should not fire)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 6; k++)
      lines.push(line(`R${k} ${sentence(k, 6)}`, 380, 300 + 11.5 * k, { width: 160 }));
    lines.push(line("of the modes.", 380, 300 + 11.5 * 6, { width: 70 }));
    lines.push(
      line("Figure 8: A drop on the surface in the tower.", 68, 380 + 160, { width: 300 }),
    );
    const p = page(0, lines, {
      width: 612,
      images: [picture({ x: 68, y: 375, width: 468, height: 150 })],
    });
    const fig = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "figure");
    expect(fig?.box.y).toBeGreaterThan(370);
  });
});

describe("W-114 a caption's row pieces are on its baseline (WP-O2)", () => {
  it("keeps the next column's line on the caption's row out of it (should not fire)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 14; k++)
      lines.push(line(`R${k} ${sentence(k, 8)}`, 318, 300 + 11.5 * k, { width: 222, row: k }));
    lines.push(
      line("Figure 4: A drop sliding on a surface with", 72, 300 + 11.5 * 10 - 3, {
        width: 237,
        row: 10,
      }),
      line(`C1 ${sentence(1, 7)}`, 72, 300 + 11.5 * 11 - 3, { width: 211, row: 11 }),
    );
    const p = page(0, lines, {
      width: 612,
      images: [picture({ x: 72, y: 300, width: 237, height: 100 })],
    });
    const fig = detectPageFloats(p, floatMetrics([p])).find((f) => f.caption?.length);
    expect(fig?.caption?.map((l) => l.text.split(" ")[0])).toEqual(["Figure", "C1"]);
  });
});
