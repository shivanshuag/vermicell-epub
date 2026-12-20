import { expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { PageLayout } from "../types.ts";
import { sourceColumns } from "./s6-reading-order.ts";

function fixture(cols = 3) {
  const lines = Array.from({ length: cols }, (_, i) =>
    Array.from({ length: 9 }, (_, j) =>
      line(
        j === 8 && i === 0
          ? "an inter-"
          : i === 1 && !j
            ? "rupted word here"
            : "the long text that continues",
        20 + 120 * i,
        60 + j * 12,
        { width: 110, order: i * 9 + j },
      ),
    ),
  );
  const body = lines.flat();
  const p = page(0, body);
  const mixed = (lines[0] ?? []).map((l, j) =>
    line("", 20, l.baseline, {
      runs: lines.flatMap((c) =>
        (c[j]?.runs ?? []).map((q) => ({ ...q, gapBefore: "tab" as const })),
      ),
    }),
  );
  const layout: PageLayout = {
    pageIndex: 0,
    regions: [
      {
        kind: "column",
        column: 0,
        band: 0,
        pageIndex: 0,
        lines: mixed,
        box: { x: 20, y: 50, width: cols * 120, height: 110 },
      },
    ],
    columns: 1,
    gutters: [],
  };
  return { p, layout, body };
}
it("restores all lines from a woven row in their original prose columns", () => {
  const { p, layout, body } = fixture();
  const out = sourceColumns(p, layout);
  expect(out.regions.flatMap((r) => r.lines)).toEqual(body);
  expect(out.regions).toHaveLength(3);
});
it("requires independent evidence from drawing order and prose", () => {
  for (const change of ["row", "no hyphen", "duplicate", "table", "narrow", "two", "missing"]) {
    const { p, layout } = fixture(change === "two" ? 2 : 3);
    p.lines.forEach((l, i) => {
      const run = l.runs[0];
      if (!run) return;
      if (change === "row") run.order = 3 * (i % 9) + Math.floor(i / 9);
      if (change === "no hyphen") l.text = l.text.replace("-", "");
      if (change === "duplicate") run.order = 0;
      if (change === "table") l.text = "Total value 100";
      if (change === "narrow" && i >= 18) l.box.width = 40;
    });
    if (change === "missing") layout.regions[0]?.lines.pop();
    expect(sourceColumns(p, layout)).toBe(layout);
  }
});

it("leaves a spanning title between sections in place", () => {
  const { p, layout } = fixture();
  const title = line("A new section", 20, 109, { width: 350, order: 100 });
  p.lines.push(title);
  layout.regions[0]?.lines.push(title);
  expect(sourceColumns(p, layout)).toBe(layout);
});
it("leaves an already ordered page alone", () => {
  const { p, layout } = fixture();
  if (layout.regions[0]) layout.regions[0].lines = p.lines;
  expect(sourceColumns(p, layout)).toBe(layout);
});
