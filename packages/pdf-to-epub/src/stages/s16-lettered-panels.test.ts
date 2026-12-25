import { expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Block, FloatRegion, Line, ListBlock } from "../types.ts";
import { detectPageFloats, earlyDrawings, floatMetrics } from "./s16-floats.ts";
import { letteredPanels, placeLetteredPanels } from "./s16-lettered-panels.ts";

const names = ["first bench", "second bench", "third bench", "fourth bench"];
/** Two rows of two pictures, each with its letter under it. */
const grid = (over: Parameters<typeof page>[2] = {}, more: Line[] = []) => {
  const made = names.map((t, i) =>
    line(`(${"abcd"[i]}) ${t}`, i % 2 ? 260 : 80, i < 2 ? 206 : 366),
  );
  const images = names.map((_, i) => ({
    id: `im${i}`,
    box: { x: i % 2 ? 220 : 40, y: i < 2 ? 100 : 260, width: 160, height: 100 },
  }));
  const p = page(0, [...made, ...more], { images: images as never, ...over });
  return { labels: p.lines.slice(0, 4), p };
};
const region = (id: number, x: number, y: number, width: number, height: number): FloatRegion => ({
  id: `float-p1-${id}`,
  pageIndex: 0,
  kind: "figure",
  box: { x, y, width, height },
  text: "",
});
const labelsOf = (rs: FloatRegion[]) => rs.map((r) => r.panel?.label.map((l) => l.text).join(" "));

it("makes a figure of each lettered panel, none with another one's label (W-2115)", () => {
  const { p, labels } = grid();
  // The third picture was found with the first one's label in it.
  const regions = [region(1, 40, 206, 160, 154)];
  (labels[0] as Line).float = "float-p1-1";
  (labels[0] as Line).furniture = "float";
  letteredPanels(p, regions, 10);
  expect(labelsOf(regions)).toEqual(labels.map((l) => l.text));
  expect(regions.map((r) => r.box.y)).toEqual([100, 100, 260, 260]);
  expect(labels.map((l) => l.furniture)).toEqual([undefined, undefined, undefined, undefined]);
  expect(labels.map((l) => l.caption)).toEqual(regions.map((r) => r.id));
});

it("takes a label's second line with it, and not the figure's caption (W-2115)", () => {
  const second = line("with the lid off", 262, 378);
  const caption = line(`Fig. 3. ${"The four benches of the workshop. ".repeat(2)}`, 40, 390);
  const { p, labels } = grid({}, [second, caption]);
  const regions: FloatRegion[] = [];
  letteredPanels(p, regions, 10);
  expect(labelsOf(regions)[3]).toBe(`${labels[3]?.text} ${second.text}`);
  expect(p.lines[5]?.caption).toBeUndefined();
});

it("makes a panel of a drawing of which only the words were read (W-2115)", () => {
  const ticks = Array.from({ length: 6 }, (_, j) => line(`${j}0`, 225, 262 + 12 * j, { size: 6 }));
  const { p } = grid({ images: [] }, ticks);
  const regions = [
    region(1, 40, 100, 160, 95),
    region(2, 220, 100, 160, 95),
    region(3, 40, 260, 160, 95),
  ];
  letteredPanels(p, regions, 10);
  expect(regions.map((r) => r.box)).toHaveLength(4);
  expect(regions[3]?.box).toMatchObject({ x: 220, y: 260, width: 160, height: 95 });
  expect(p.lines.slice(4).every((l) => l.float === regions[3]?.id)).toBe(true);
});

it("leaves a figure that is one picture, and a lettered list, alone (W-2115)", () => {
  const { p } = grid();
  const whole = [region(1, 40, 100, 340, 280)];
  letteredPanels(p, whole, 10);
  expect(whole.map((r) => r.panel)).toEqual([undefined]);
  const list = page(
    0,
    names.map((t, i) => line(`(${"abcd"[i]}) ${t}`, i % 2 ? 260 : 80, i < 2 ? 206 : 366)),
  );
  const none: FloatRegion[] = [];
  letteredPanels(list, none, 10);
  expect(none).toEqual([]);
});

it("puts the panels in the order of their letters, each with its label (W-2115)", () => {
  const { p, labels } = grid();
  const regions: FloatRegion[] = [];
  letteredPanels(p, regions, 10);
  const figure = (i: number): Block => ({
    kind: "figure",
    id: regions[i]?.id as string,
    pageIndex: 0,
    imageId: regions[i]?.id as string,
    width: 0.4,
    alt: "",
  });
  const label = (i: number): Block => ({
    kind: "paragraph",
    id: `p${i}`,
    pageIndex: 0,
    content: [{ kind: "text", text: labels[i]?.text as string }],
    lines: [labels[i] as Line],
  });
  // A list with another one in an item: its own lines are only the first item's.
  const listed = (i: number, children?: ListBlock): ListBlock => ({
    kind: "list",
    id: `list${i}`,
    pageIndex: 0,
    ordered: false,
    items: [
      { marker: "", content: [], lines: [labels[i] as Line], ...(children ? { children } : {}) },
    ],
    lines: [labels[i] as Line],
  });
  const joined = listed(2, listed(1));
  const marked = { ...label(0), pageMarkers: [{ pageIndex: 0, label: "7" }] };
  // A label that a list made an item of, out of a line of two labels.
  const d = labels[3] as Line;
  const item = { ...d, box: { ...d.box, x: d.box.x + 40, width: d.box.width - 40 } };
  const part = { ...label(3), id: "part", lines: [item] } as Block;
  const text = { ...label(0), id: "t", lines: [line("The text.", 40, 420)] } as Block;
  const out = placeLetteredPanels(
    [figure(0), marked, figure(2), joined, figure(1), label(3), figure(3), part, text],
    regions,
  );
  expect(out.map((b) => b.id)).toEqual([...regions.map((r) => r.id), "t"]);
  expect(out.flatMap((b) => b.pageMarkers ?? [])).toEqual([{ pageIndex: 0, label: "7" }]);
  expect(out.map((b) => (b.kind === "figure" ? b.caption : undefined))).toEqual([
    ...labels.map((l) => [{ kind: "text", text: l.text }]),
    undefined,
  ]);
});

it("finds the panels when a page's figures are found (W-2115)", () => {
  const { p, labels } = grid(
    {},
    Array.from({ length: 12 }, (_, j) =>
      line("The field work took several weeks of steady effort to complete.", 40, 420 + 12 * j),
    ),
  );
  const found = detectPageFloats(p, floatMetrics([p]));
  expect(labelsOf(found)).toEqual(labels.map((l) => l.text));
});

it("cuts no figure again in the second look, which does not see that it was left whole", () => {
  // Past the path cap (W-2080); the panels' axis numbers stand over their labels.
  const paths = Array.from({ length: 6001 }, (_, k) => ({
    box: { x: 50 + (k % 100), y: 110 + (k % 60), width: 1, height: 1 },
    fill: true,
    stroke: false,
  }));
  const ticks = names.flatMap((_, i) =>
    Array.from({ length: 6 }, (_, j) =>
      line(`${j}0`, i % 2 ? 225 : 45, (i < 2 ? 102 : 262) + 16 * j, { size: 6 }),
    ),
  );
  const wide = names.map((_, i) =>
    line("0 20 40 60 80 100", i % 2 ? 230 : 50, i < 2 ? 196 : 356, { size: 6, width: 140 }),
  );
  const { p } = grid({ images: [], paths }, [...ticks, ...wide]);
  const m = floatMetrics([p]);
  const whole = [region(1, 40, 95, 340, 285)];
  p.floats = whole;
  for (const l of p.lines) l.float = "float-p1-1";
  expect(earlyDrawings(p, m, new Set())).toEqual([]);
  expect(p.floats).toEqual(whole);
});
