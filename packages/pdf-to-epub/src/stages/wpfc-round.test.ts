import { expect, it } from "vitest";
import { line } from "../../test/lines.ts";
import type { Block } from "../types.ts";
import { pairCards } from "./s14-cards.ts";
import { filterImages } from "./s16-images.ts";

it("keeps a small high-resolution mark only beside a copyright line", () => {
  const badge = {
    id: "mark",
    pixelWidth: 160,
    pixelHeight: 60,
    box: { x: 50, y: 700, width: 32, height: 12 },
  };
  const page = { kind: "text" as const, width: 600, height: 800, index: 0, images: [badge] };
  expect(filterImages({ ...page, lines: [line("© Example", 87, 709)] }).kept).toEqual([badge]);
  expect(filterImages({ ...page, lines: [line("Example", 87, 709)] }).kept).toEqual([]);
});
it("pairs opposite sides of a cut sheet and preserves wrapped field labels", () => {
  const path = (x: number, y: number, width: number, height: number) => ({
    box: { x, y, width, height },
    stroke: true,
    fill: false,
  });
  const cuts = [path(0, 450, 600, 0), path(300, 450, 0, 150)];
  const front = { index: 0, width: 600, height: 600, paths: cuts };
  const back = {
    ...front,
    index: 1,
    paths: [...cuts, path(320, 500, 185, 12), path(320, 525, 185, 12)],
  };
  const p = (id: string, x: number, pageIndex: number, text = id): Block => ({
    kind: "paragraph",
    id,
    pageIndex,
    box: { x, y: 455, width: 55, height: 10 },
    content: [{ kind: "text", text }],
  });
  const rows = ["أ", "ب", "ج"].map((text, i) => {
    const l = line(text, 512, [509, 529, 539][i] ?? 0);
    l.dir = "rtl";
    l.pageIndex = 1;
    for (const r of l.runs) r.dir = "rtl";
    return l;
  });
  const blocks: Block[] = [
    p("A", 355, 0),
    p("B", 50, 0),
    p("reverseB", 355, 1, "cut"),
    {
      kind: "verse",
      id: "v",
      pageIndex: 1,
      lines: rows,
      box: { x: 512, y: 501, width: 18, height: 40 },
      rows: rows.map((l) => [{ kind: "text", text: l.text }]),
    },
    p("reverseA", 50, 1, "cut"),
  ];
  expect(pairCards(blocks, [front, { ...back, paths: cuts }], 10)).toBeUndefined();
  expect(pairCards(blocks, [front, back], 10)).toBe(true);
  expect(blocks.map((b) => b.id)).toEqual(["A", "reverseA", "B", "reverseB", "v", "v-field-1"]);
  expect(blocks.slice(-2).map((b) => b.kind === "paragraph" && b.fields)).toEqual([
    ["text"],
    ["text"],
  ]);
});
