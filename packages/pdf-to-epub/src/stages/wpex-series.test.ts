import { expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { FloatRegion, Line } from "../types.ts";
import { seriesGrid } from "./s16-tables.ts";

function series() {
  const columns = [10, 50, 90, 130, 170, 210, 254, 294];
  const box = { x: 10, y: 20, width: 324, height: 120 };
  const paths = [20, 36, 52, 140].flatMap((y) =>
    columns.flatMap((x, i) =>
      y === 36 && (i === 0 || i === 3)
        ? []
        : [{ box: { x, y, width: 40, height: 0 }, stroke: true, fill: false }],
    ),
  );
  const title = line("Table 1. Trials", 10, 15);
  const group = line("Input", 72, 31);
  const float: FloatRegion = {
    id: "test",
    kind: "table",
    text: "",
    pageIndex: 0,
    box,
    caption: [title, group],
  };
  const lines: Line[] = [line("First", 192, 31), line("Second", 272, 31)];
  for (const [j, text] of ["ID", "A", "B", "Mode", "Early", "Late", "Early", "Late"].entries())
    lines.push(line(text, Number(columns[j]) + 2, 47));
  for (let i = 0; i < 4; i++) {
    const y = 64 + i * 18;
    if (!(i % 2)) lines.push(line(String(i + 1), 18, y + 9), line("√", i === 0 ? 55 : 95, y + 9));
    lines.push(line(i % 2 ? "b" : "a", 135, y));
    for (const x of columns.slice(4)) lines.push(line("1.5", x + 6, y));
  }
  for (const l of lines) l.float = float.id;
  return { float, p: page(0, lines, { paths }) };
}
it("reads repeated labels, paired stubs and centred checkmarks under the segmented frame", () => {
  const { float, p } = series();
  const g = seriesGrid(p, float, 10);
  expect(g?.head).toBe(2);
  expect(g?.rows).toHaveLength(6);
  expect(g?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 2, 1, 2, 2]);
  expect(g?.rows.slice(2).map((r) => r.slice(0, 4).map((c) => c.lines[0]?.text ?? ""))).toEqual([
    ["1", "√", "", "a"],
    ["1", "√", "", "b"],
    ["3", "", "√", "a"],
    ["3", "", "√", "b"],
  ]);
  expect(g?.rows[2]?.[3]?.rowHeader).toBe(true);
  expect(float.caption).toHaveLength(1);
});
it("requires identical subheadings before claiming any caption text", () => {
  const { float, p } = series();
  const last = p.lines.findLast((l) => l.text === "Late")?.runs[0];
  if (!last) throw new Error("missing test label");
  last.text = "Later";
  expect(seriesGrid(p, float, 10)).toBeUndefined();
  expect(float.caption).toHaveLength(2);
});
