import { describe, expect, it } from "vitest";
import { line, page, run } from "../../test/lines.ts";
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

describe("W-1650 row boundaries after finding a narrow data column", () => {
  const labels = ["Identifier", "Route", "Status", "Source"];
  const narrow = "abcdefghijklmn".slice(0, 13);
  it("keeps numbered rows with lowercase data and avoids spanning a wide stub label", () => {
    const g = grid(
      [
        ...row(90, labels),
        ...row(105, ["1", narrow, "open", "east"]),
        ...row(117, ["2", narrow, "open", "west"]),
        ...row(129, ["4", narrow, "open", "south"]),
      ],
      [80, 94, 140],
    );
    expect(g?.rows[0]?.map((c) => c.lines[0]?.text)).toEqual(labels);
    expect(g?.rows.slice(1).map((r) => r[0]?.lines.map((l) => l.text))).toEqual([
      ["1"],
      ["2"],
      ["4"],
    ]);
  });
  it("keeps a continued phrase with its previous row when the other columns wrap", () => {
    const g = grid(
      [
        ...row(90, labels),
        ...row(105, ["Northern", narrow, "open", "east"]),
        ...row(117, ["district", narrow, "until", "noon"]),
        ...row(129, ["Southern", narrow, "Open", "West"]),
      ],
      [80, 94, 140],
    );
    expect(g?.rows[1]?.[0]?.lines.map((l) => l.text)).toEqual(["Northern", "district"]);
  });
  it("keeps aligned measurements under their shared key until the next keyed row", () => {
    const g = grid(
      [
        ...row(90, labels),
        ...row(105, ["A", "Main", "open", "east"]),
        ...row(117, ["", "", narrow, "west"]),
        ...row(129, ["", "", narrow, "south"]),
        ...row(141, ["B", "Spare", narrow, "north"]),
      ],
      [80, 94, 150],
    );
    expect(g?.rows.slice(1).map((r) => r[3]?.lines.map((l) => l.text))).toEqual([
      ["east", "west", "south"],
      ["north"],
    ]);
  });
  it("keeps raised terms with their own data row below the header", () => {
    const term = {
      ...line("", 265, 101, {
        runs: [run("2", 265, 105, { script: "sub" }), run("3", 271, 101, { size: 7 })],
      }),
      float: "t",
    };
    const g = grid(
      [
        ...row(90, labels),
        term,
        ...row(105, ["1", "Ready", "ABCDEFGHIJKLM", ""]),
        ...row(117, ["2", "Ready", "ABCDEFGHIJKLM", "5"]),
        ...row(129, ["3", "Ready", "ABCDEFGHIJKLM", "6"]),
        ...row(141, ["4", "Ready", "ABCDEFGHIJKLM", "7"]),
      ],
      [80, 94, 150],
    );
    expect(g?.rows).toHaveLength(5);
    expect(g?.rows[1]?.[3]?.lines[0]?.text).toContain("3");
  });
});

it("keeps repeated decimal measurements in the body of a continued table", () => {
  const measured = (values: string[]) =>
    grid(
      [
        ...row(90, ["Total spent", ...values]),
        ...row(105, ["Other cost", "1.2", "1.3", "2.5"]),
        ...row(120, ["Labour", "0.1", "0.3", "0.4"]),
      ],
      [80, 94, 110, 125],
    );
  const g = measured(["1.2", "1.2", "2.4"]);
  expect(g?.head).toBe(0);
  expect(g?.rows[0]?.[1]?.lines[0]?.text).toBe("1.2");
  expect(measured(["1.0", "2.0", "3.0"])?.head).toBe(1);
});
