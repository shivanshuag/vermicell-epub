import { expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { FigureBlock } from "../types.ts";
import { cellInlines, tableGrid } from "./s16-tables.ts";

const label = (t: string, x: number, y: number) => ({ ...line(t, x, y), float: "t" });
const row = (y: number, names: string[]) =>
  names.flatMap((t, i) => (t ? [label(t, 55 + i * 60, y)] : []));
const rule = (x: number, y: number, width: number, height = 0.5) => ({
  box: { x, y, width, height },
  stroke: true,
  fill: false,
});
function grid(
  lines: ReturnType<typeof row>,
  count: number,
  ys: number[],
  ruled = true,
  extra: ReturnType<typeof rule>[] = [],
) {
  const width = count * 60;
  const paths = [
    ...extra,
    ...ys.map((y) => rule(50, y, width)),
    ...(ruled ? Array.from({ length: count - 1 }, (_, i) => rule(110 + i * 60, 70, 0.5, 140)) : []),
  ];
  return tableGrid(page(0, lines, { paths }), "t", { x: 50, y: 70, width, height: 140 }, 10);
}

it("keeps a numbered final stub beside its stacked entries only at closer pitch", () => {
  const table = (pitch: number) =>
    grid(
      [
        ...row(90, ["Set", "Name", "Code"]),
        ...row(110, ["1st", "River", "R"]),
        ...row(130, ["2nd", "Lake", "L"]),
        ...row(150, ["", "Stream", "S"]),
        ...row(150 + pitch, ["3rd", "Pond", "P"]),
        ...row(150 + 2 * pitch, ["", "Bay", "B"]),
      ],
      3,
      [],
      false,
    );
  expect(table(12)?.rows[3]?.[1]?.lines.map((l) => l.text)).toEqual(["Stream", "Pond", "Bay"]);
  expect(table(20)?.rows).toHaveLength(6);
});

it("keeps independent left-aligned labels even where a word crosses the gap midpoint", () => {
  const table = grid(
    [
      ...row(90, ["Zone", "Total count", "Rate", "Age"]),
      ...row(110, ["A", "3", "5", "7"]),
      ...row(130, ["B", "4", "6", "8"]),
      ...row(150, ["C", "5", "7", "9"]),
    ],
    4,
    [80, 95, 160],
    false,
  );
  expect(table?.rows[0]?.map((c) => c.lines[0]?.text)).toEqual([
    "Zone",
    "Total count",
    "Rate",
    "Age",
  ]);
});

it("keeps a centred stub with a whole numbered cell and preserves its list markup", () => {
  const table = (last: string) =>
    grid(
      [
        ...row(90, ["Region", "Cities"]),
        ...row(110, ["", "1. Hull"]),
        ...row(122, ["West", "2. York"]),
        ...row(134, ["", last]),
        ...row(156, ["East", "Leeds"]),
      ],
      2,
      [80, 96, 142, 165],
    );
  const html = (last: string) => {
    const g = table(last);
    expect(g?.rows).toHaveLength(3);
    const fig = {
      kind: "figure",
      id: "t",
      pageIndex: 0,
      imageId: "",
      width: 1,
      alt: "",
      float: "table",
      table: true,
      grid: {
        head: 1,
        rows: g?.rows.map((r) => r.map((c) => ({ content: cellInlines(c.lines) }))),
      },
    } as FigureBlock;
    return renderBlocks([fig], { images: {} });
  };
  expect(html("3. Bath")).toContain("<td><ol><li>Hull</li><li>York</li><li>Bath</li></ol></td>");
  expect(html("4. Bath")).not.toContain("<ol>");
});

it("keeps a wrapped heading and description beside single centred labels", () => {
  const g = grid(
    [
      ...row(86, ["", "", "Affected"]),
      ...row(91, ["Code", "Name"]),
      ...row(96, ["", "", "Areas"]),
      ...row(110, ["", "Added more"]),
      ...row(115, ["A", "", "North"]),
      ...row(120, ["", "Stations"]),
      ...row(140, ["B", "Closed", "South"]),
    ],
    3,
    [75, 100, 128, 148],
  );
  expect(g?.head).toBe(1);
  expect(g?.rows).toHaveLength(3);
  expect(g?.rows[1]?.[1]?.lines.map((l) => l.text)).toEqual(["Added more", "Stations"]);
});
it("keeps a short final column and numbered first row as data unless there are headings", () => {
  const body = [
    ...row(110, ["#1 Red", "#3 Blue", "#5 Green"]),
    ...row(130, ["#2 Gray", "#4 Gold", ""]),
  ];
  const g = grid(body, 3, [100, 115, 138]);
  expect(g?.head).toBe(0);
  expect(g?.rows[0]?.[0]?.lines[0]?.text).toBe("#1 Red");
  expect(g?.rows[1]?.[2]?.lines).toEqual([]);
  expect(
    grid([...row(90, ["Left", "Middle", "Right"]), ...body], 3, [80, 100, 115, 138])?.head,
  ).toBe(1);
});

it("recovers ruled group labels over repeating columns only", () => {
  const table = (last: string) =>
    grid(
      [
        label("Run", 55, 90),
        label("East", 159, 90),
        label("West", 279, 90),
        ...row(110, ["Unit", "A", "B", "A", last]),
        ...row(130, ["Rain", "1", "2", "3", "4"]),
        ...row(150, ["Sun", "5", "6", "7", "8"]),
      ],
      5,
      [115, 140, 160],
      true,
      [rule(50, 96, 60), rule(110, 96, 120), rule(230, 96, 120)],
    );
  const g = table("B");
  expect(g?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 2, 2]);
  expect(g?.head).toBe(2);
  expect(g?.lead).toBeUndefined();
  expect(table("C")?.head).toBe(1);
});

it("uses the height of the final entry rather than a fixed number of lines", () => {
  const rows = ["A", "B", "C", "D", "E"].flatMap((name, i) =>
    row(150 + i * 10, [i === 2 ? "9" : "", name, name]),
  );
  const g = grid(
    [
      ...row(90, ["No", "Code", "Alias"]),
      ...row(110, ["7", "S", "S"]),
      ...row(130, ["8", "T", "T"]),
      ...rows,
    ],
    3,
    [],
    false,
  );
  expect(g?.rows).toHaveLength(4);
  expect(g?.rows[3]?.[2]?.lines.map((l) => l.text)).toEqual(["A", "B", "C", "D", "E"]);
});

it("keeps sparse rows separated by explicit borders", () => {
  const g = grid(
    [
      ...row(90, ["Type", "Value"]),
      ...row(110, ["", "Blue"]),
      ...row(124, ["Mid", "Green"]),
      ...row(138, ["", "Gold"]),
      ...row(154, ["End", "Red"]),
    ],
    2,
    [80, 96, 117, 131, 146, 163],
  );
  expect(g?.rows).toHaveLength(5);
  expect(g?.rows[1]?.[0]?.lines).toEqual([]);
  expect(g?.rows[3]?.[1]?.lines[0]?.text).toBe("Gold");
});

it("splits aligned entries in several columns sharing a centred stub", () => {
  const g = grid(
    [
      ...row(90, ["Region", "Town", "County"]),
      ...row(110, ["", "Alder", "Lake"]),
      ...row(122, ["West", "Birch", "Hill"]),
      ...row(134, ["", "Cherry", "Reed"]),
      ...row(156, ["East", "Oak", "Wood"]),
    ],
    3,
    [80, 96, 142, 165],
  );
  expect(g?.rows).toHaveLength(5);
});
