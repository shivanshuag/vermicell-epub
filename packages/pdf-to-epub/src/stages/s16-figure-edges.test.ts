import { expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Box, Line } from "../types.ts";
import { edgeText } from "./s16-figure-edges.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

/** A drawing over the page's width: its outline and the shapes in it. */
const drawing = Array.from({ length: 7 }, (_, j) => ({
  box: { x: 40 + 48 * j, y: j % 2 ? 80 : 60, width: 45, height: j % 2 ? 120 : 140 },
  stroke: true,
  fill: false,
}));
const right = (l: Line) => l.box.x + l.box.width;
const fill = (box: Box) => ({ box, stroke: false, fill: true });
const body = (y: number, n: number, x = 40) =>
  Array.from({ length: n }, (_, j) =>
    line("The field work took several weeks of steady effort to complete.", x, y + 12 * j),
  );
const figures = (p: ReturnType<typeof page>) =>
  detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "figure");
const pixelsOnly = (ls: Line[]) => ls.filter((l) => l.float).map((l) => l.text);

it("keeps the first line of each narrow column under a wide drawing", () => {
  const cols = [40, 210].map((x) =>
    Array.from({ length: 8 }, (_, j) =>
      line(j ? "and the set was then moved once" : "stations near them),", x, 212 + 12 * j),
    ),
  );
  const p = page(0, [...body(330, 18), ...cols.flat()], {
    paths: drawing,
  });
  const [f] = figures(p);
  expect(pixelsOnly(p.lines)).toEqual([]);
  expect(f?.box.y).toBeLessThan(65);
  expect((f?.box.y ?? 0) + (f?.box.height ?? 0)).toBeLessThanOrEqual(cols[0]?.[0]?.baseline ?? 0);
});

it("leaves a label under a drawing in the picture", () => {
  const label = line("Distance from the shore", 180, 212);
  const p = page(0, [label, ...body(260, 20)], {
    paths: drawing,
  });
  figures(p);
  expect(pixelsOnly(p.lines)).toEqual(["Distance from the shore"]);
});

it("makes no picture of a tinted box's paragraph painted a strip a line", () => {
  const texts = [
    "Write to the office at the address on the back of the form, or",
    "ask for the list by telephone.",
    "Allow enough time for the request to be read and for the list",
    "to be sent to you by post. The office is closed on holidays.",
  ];
  const box = texts.map((t, j) => line(t, 60, 100 + 16 * j));
  const p = page(0, [...box, ...body(260, 20)], {
    paths: box.flatMap((l) => [
      fill({ x: 54, y: l.box.y - 2, width: 340, height: 16 }),
      fill({ x: 48, y: l.box.y - 2, width: 6, height: 16 }),
      fill({ x: 394, y: l.box.y - 2, width: 6, height: 16 }),
    ]),
  });
  expect(figures(p)).toEqual([]);
  expect(pixelsOnly(p.lines)).toEqual([]);
});

it("keeps a paragraph's line that has only the short last line after it", () => {
  const p = page(
    0,
    [
      line("notwithstanding considerable practical difficulties", 60, 212),
      line("the team went on with it all year.", 60, 224),
      ...body(290, 20),
    ],
    { paths: drawing },
  );
  figures(p);
  expect(pixelsOnly(p.lines)).toEqual([]);
});

it("leaves the head row of a table under a drawing whole", () => {
  const row = ["Least length of all", "Greatest crimp depth", "Model"].map((t, j) =>
    line(t, 45 + 120 * j, 206),
  );
  const under = Array.from({ length: 6 }, (_, j) =>
    line("and the set was then moved once more", 45, 218 + 12 * j),
  );
  const p = page(0, [...row, ...under, ...body(330, 18)], { paths: drawing });
  figures(p);
  expect(pixelsOnly(p.lines)).toEqual(row.map((l) => l.text));
});

it("keeps a first line the bottom of a round drawing reaches into", () => {
  const col = Array.from({ length: 8 }, (_, j) =>
    line(j ? "and the set was then moved once" : "stations near them),", 40, 208 + 12 * j),
  );
  const first = col[0] as Line;
  const round = {
    box: { x: 60, y: 120, width: 20, height: first.baseline - 0.7 * first.size + 2 - 120 },
    stroke: true,
    fill: false,
  };
  const p = page(0, [...col, ...body(330, 18)], { paths: [...drawing, round] });
  figures(p);
  expect(pixelsOnly(p.lines)).toEqual([]);
});

it("leaves a legend's entry in the chart when the next one has another key", () => {
  const first = line("Change on the quarter", 60, 212);
  const second = line("Level of the whole output (the scale on the right)", 60, 224);
  const p = page(0, [first, second, ...body(290, 20)], {
    paths: [
      ...drawing,
      fill({ x: 46, y: first.baseline - 6, width: 6, height: 6 }),
      { box: { x: 40, y: second.baseline - 3, width: 16, height: 1 }, stroke: true, fill: false },
    ],
  });
  const area = { x: 40, y: 60, width: 340, height: 164 };
  expect(edgeText([first], [second], p, area, 10)).toBeUndefined();
});

it("leaves a cell of a table whose lower rows are the picture", () => {
  const texts = [
    "the charts of the year were read again",
    "with the records of each of the visits",
    "and a talk by telephone",
  ];
  const cell = (more: number) => {
    const cells = Array.from({ length: more }, (_, j) => line("none", 250 + 30 * j, 176));
    const [first, second, third] = texts.map((t, j) => line(t, 40, 176 + 12 * j)) as Line[];
    const p = page(0, [], { paths: [] });
    const outside = [first as Line, second as Line, ...cells];
    return edgeText([third as Line], outside, p, { x: 40, y: 192, width: 340, height: 160 }, 10);
  };
  expect(cell(1)?.lines).toHaveLength(1);
  expect(cell(4)).toBeUndefined();
});

it("ends a photo before the line whatever a box reaches into it, and masks a drawing", () => {
  const col = Array.from({ length: 8 }, (_, j) =>
    line(j ? "and the set was then moved once" : "stations near them),", 40, 212 + 12 * j),
  );
  const first = col[0] as Line;
  const frame = { x: 60, y: 150, width: 80, height: first.baseline - 0.45 * first.size - 150 };
  const p = page(0, [...col, ...body(330, 18)], {
    paths: [{ box: frame, stroke: true, fill: false }],
  });
  const area = { x: 40, y: 60, width: 330, height: first.baseline - 60 };
  const cut = (photo: boolean) =>
    edgeText([p.lines[0] as Line], p.lines.slice(1), p, area, first.size, photo);
  expect(cut(false)?.masked).toHaveLength(1);
  expect(cut(true)?.masked).toHaveLength(0);
  const box = cut(true)?.box as Box;
  expect(box.y + box.height + 2).toBeLessThanOrEqual(first.baseline - 0.7 * first.size);
});

it("ends the picture over the accent of the line's first capital", () => {
  const text = ["Évolution des ventes de la", "maison pendant ces deux", "années de travail lent"];
  const p = page(0, [...text.map((t, j) => line(t, 40, 212 + 12 * j)), ...body(330, 18)], {
    paths: drawing,
  });
  const first = p.lines[0] as Line;
  const area = { x: 40, y: 60, width: 330, height: first.baseline - 60 };
  const box = edgeText([first], p.lines.slice(1), p, area, first.size)?.box;
  expect(box && box.y + box.height + 2).toBeLessThanOrEqual(first.baseline - 0.95 * first.size);
});

it("leaves the last lines of two panels' titles in their picture", () => {
  // The first lines of the titles stand so near that they were read as one.
  const over = line("Totals for the first ten hours Totals for the last ten hours", 60, 20);
  const titles = ["forecasts", "forecasts"].map((t, i) => line(t, i ? 230 : 60, 32));
  const last = ["(before the flood)", "(after the flood)"].map((t, i) => line(t, i ? 230 : 60, 44));
  const p = page(0, [over, ...titles, ...last, ...body(260, 20)], { paths: drawing });
  const area = { x: 40, y: 44, width: 330, height: 156 };
  const [inside, outside] = [last, [over, ...titles]];
  expect(right(over)).toBeGreaterThan(300);
  expect(edgeText(inside, outside, p, area, 10)).toBeUndefined();
  // Without the line over both they end a paragraph each.
  expect(
    edgeText(
      inside,
      [
        line("Totals for the first ten hours and", 60, 8),
        line("the totals of all ten", 60, 20),
        ...titles,
      ],
      p,
      area,
      10,
    )?.lines,
  ).toContain(last[0]);
});

it("leaves a listing's last line in its picture beside the first line of a column", () => {
  const code = ["if ready():", "ready.clear()", "next_frame()"].map((t, i) =>
    line(t, 230, 176 + 12 * i),
  );
  const col = Array.from({ length: 6 }, (_, j) =>
    line("and the set was moved once", 40, 200 + 12 * j),
  );
  const p = page(0, [...code, ...col, ...body(330, 18)], {
    paths: [fill({ x: 40, y: 60, width: 150, height: 120 })],
  });
  const area = { x: 40, y: 60, width: 330, height: 142 };
  const cut = (from: number) =>
    edgeText([...code.slice(from), col[0] as Line], col.slice(1), p, area, 10)?.lines;
  expect(cut(0)).toEqual([col[0]]);
  // Alone in its row's column it is a signature.
  expect(cut(2)).toEqual([col[0], code[2]]);
});
