import { describe, expect, it } from "vitest";
import type { Line, PageLayout, Region } from "../types.ts";
import { referencesBelow } from "./s6-reading-order.ts";

const line = (text: string, x: number, y: number, size: number): Line =>
  ({
    pageIndex: 9,
    text,
    size,
    baseline: y + size,
    box: { x, y, width: 230, height: size },
    runs: [],
  }) as unknown as Line;
const column = (n: number, lines: Line[]): Region => ({
  pageIndex: 9,
  kind: "column",
  band: 0,
  column: n,
  box: { x: n * 250, y: 0, width: 230, height: 700 },
  lines,
});
const body = (x: number, from: number, n: number, size = 10) =>
  Array.from({ length: n }, (_, i) => line(`words ${x} ${from + i * 12}`, x, from + i * 12, size));
const layout = (left: Line[], right: Line[]): PageLayout => ({
  pageIndex: 9,
  columns: 2,
  gutters: [240],
  regions: [column(0, left), column(1, right)],
});
const texts = (l: PageLayout) => l.regions.map((r) => r.lines.map((x) => x.text.slice(0, 10)));

describe("W-2183 a reference list in columns of its own under the text's", () => {
  const list = (x: number) => body(x, 160, 4, 7);
  it("is read after both columns of the text", () => {
    const r = referencesBelow(
      layout(
        [...body(0, 20, 4), line("References", 0, 140, 11), ...list(0)],
        [...body(250, 20, 5), ...list(250)],
      ),
    );
    expect(r.regions.map((q) => [q.band, q.column, q.lines.length])).toEqual([
      [0, 0, 4],
      [0, 1, 5],
      [1, 0, 5],
      [1, 1, 4],
    ]);
    expect(texts(r)[2]?.[0]).toBe("References");
  });

  it("stays in one column where the list runs on to the top of the next", () => {
    const page = layout(
      [...body(0, 20, 4), line("References", 0, 140, 11), ...list(0)],
      [...body(250, 20, 10, 7), ...list(250)],
    );
    expect(referencesBelow(page)).toBe(page);
  });

  it("stays in one column where text goes on beside it", () => {
    const page = layout(
      [...body(0, 20, 4), line("References", 0, 140, 11), ...list(0)],
      body(250, 20, 16),
    );
    expect(referencesBelow(page)).toBe(page);
  });
});
