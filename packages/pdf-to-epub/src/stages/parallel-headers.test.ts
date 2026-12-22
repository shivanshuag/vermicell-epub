import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import { joinedBorders, tableGrid } from "./s16-tables.ts";

const row = (y: number, labels: string[]) =>
  labels.flatMap((t, i) => (t ? [{ ...line(t, 55 + i * 70, y), float: "t" }] : []));
const border = (y: number) => ({
  box: { x: 50, y, width: 280, height: 0.5 },
  stroke: true,
  fill: false,
});
const grid = (ls: ReturnType<typeof row>, ys: number[]) =>
  tableGrid(
    page(0, ls, { paths: ys.map(border) }),
    "t",
    { x: 50, y: 70, width: 280, height: 100 },
    10,
  );
describe("W-1650 independent header levels", () => {
  it("joins touching borders without bridging real gaps", () => {
    const a = { x: 0, y: 10, width: 50, height: 1 };
    expect(joinedBorders([a, { ...a, x: 50 }, { ...a, x: 130 }])).toEqual([{ ...a, width: 100 }]);
  });
  it("keeps a parameter above a lowercase column name", () => {
    const g = grid(
      [
        ...row(90, ["z = 4"]),
        ...row(103, ["t", "Height", "Width"]),
        ...row(115, ["1", "5", "8"]),
        ...row(128, ["2", "1", "2"]),
      ],
      [80, 91, 106, 120, 132],
    );
    expect(g?.head).toBe(2);
    expect(g?.rows[1]?.[0]?.lines[0]?.text).toBe("t");
  });
  it("keeps a sparse continuation inside a ruled row", () => {
    const g = grid(
      [
        ...row(90, ["名前", "値", "概要", "形式"]),
        ...row(105, ["表", "1", "東京", "A"]),
        ...row(117, ["の続き", "", "日本", ""]),
        ...row(130, ["他", "2", "京都", "B"]),
      ],
      [80, 94, 120, 135],
    );
    expect(g?.rows).toHaveLength(3);
    expect(g?.rows[1]?.[0]?.lines.map((l) => l.text)).toEqual(["表", "の続き"]);
  });
});

it("requires separate headings and repeated values for a narrow gutter", () => {
  const ruled = (titles: string[]) =>
    grid(
      [
        ...row(90, titles),
        ...row(110, ["A", "1234567890123", "43", "7"]),
        ...row(125, ["B", "1234567890123", "13", "9"]),
        ...row(140, ["C", "1234567890123", "17", "3"]),
      ],
      [80, 95, 150],
    );
  expect(ruled(["Type", "Count", "Rate", "Days"])?.rows[1]?.map((c) => c.lines[0]?.text)).toEqual([
    "A",
    "1234567890123",
    "43",
    "7",
  ]);
  expect(ruled(["Type", "Count", "", "Days"])?.rows[1]).toHaveLength(3);
});
