import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, TableGrid } from "../types.ts";
import { tableGrid } from "./s16-tables.ts";

type Piece = [x: number, text: string];
/** A line of a table from its pieces, five points a character. */
const at = (y: number, ...pieces: Piece[]): Line[] =>
  pieces.map(([x, text]) => ({ ...line(text, x, y), float: "t" }));

/** Borders drawn one piece per cell, at each height. */
const borders = (edges: number[], ys: number[]) =>
  ys.flatMap((y) =>
    edges.slice(1).map((x, i) => ({
      box: { x: edges[i] as number, y, width: x - (edges[i] as number), height: 0 },
      stroke: true,
      fill: false,
    })),
  );
const cells = (g: TableGrid | undefined) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));

describe("W-2213 a sign drawn apart from its figure", () => {
  it("starts a cell, so a line of signed figures is a row", () => {
    const xs = [210, 260, 310, 360];
    const all = (y: number, text: string) => at(y, ...xs.map((x): Piece => [x, text]));
    const group = (y: number, name: string) => [
      ...at(y, [54, name], [110, "Mean"], [160, "9.62"]),
      ...all(y, "7.92"),
      ...at(y + 18, [110, "p"], [160, "—"]),
      ...all(y + 18, "0.14"),
      ...at(y + 36, [110, "Effect"]),
      ...xs.flatMap((x) => at(y + 36, [x - 5, "−"], [x, "0.45"])),
    ];
    const lines = [
      ...at(100, [54, "Band"], [110, "Value"], [160, "Rest"]),
      ...at(100, [210, "One"], [260, "Two"], [310, "Three"], [360, "Four"]),
      ...group(120, "Low"),
      ...group(180, "High"),
    ];
    const paths = borders([50, 400], [88, 107, 163, 223]);
    const box = { x: 50, y: 86, width: 350, height: 140 };
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    expect(cells(g)?.map((r) => r[1])).toEqual([
      "Value",
      ...["Mean", "p", "Effect"],
      ...["Mean", "p", "Effect"],
    ]);
  });

  it("counts a dash that stands alone for a value", () => {
    const row = (y: number, ...texts: string[]) =>
      at(
        y,
        ...texts.map((t, i): Piece => [[54, 150, 250, 330][i] as number, t]).filter((q) => q[1]),
      );
    const lines = [
      ...row(100, "Measure", "Method", "Value", "Change"),
      ...row(120, "Gain", "First", "1.595", "—"),
      ...row(132, "", "Second", "1.596", "0.08"),
      ...row(150, "size of set", "Best", "31", "—"),
      ...row(162, "", "First", "29", "—"),
      ...row(174, "", "Second", "35", "20.7"),
    ];
    const paths = borders([50, 400], [88, 107, 180]);
    const g = tableGrid(
      page(0, lines, { paths }),
      "t",
      { x: 50, y: 86, width: 350, height: 96 },
      10,
    );
    expect(cells(g)?.map((r) => r[2])).toEqual(["Value", "1.595", "1.596", "31", "29", "35"]);
  });

  it("keeps a name over three lines whole, its values beside the middle one", () => {
    // The names stand on the right.
    const xs = [54, 114, 174, 234];
    const signed = (y: number) => xs.flatMap((x) => at(y, [x, "−"], [x + 5, "5.7"]));
    const lines = [
      ...at(100, [54, "One"], [114, "Two"], [174, "Three"], [234, "Four"], [294, "Fund"]),
      ...at(125, [294, "Pensions"]),
      ...signed(125),
      ...at(150, [294, "Funds"]),
      ...at(165, [294, "Holding"]),
      ...signed(165),
      ...at(180, [294, "Shares"]),
      ...at(205, [294, "Total"]),
      ...signed(205),
    ];
    const paths = borders([50, 110, 170, 230, 290, 380], [88, 110, 135, 190, 215]).concat(
      [50, 110, 170, 230, 290, 380].map((x) => ({
        box: { x, y: 88, width: 0, height: 127 },
        stroke: true,
        fill: false,
      })),
    );
    const g = tableGrid(
      page(0, lines, { paths }),
      "t",
      { x: 50, y: 88, width: 330, height: 127 },
      10,
    );
    expect(cells(g)?.map((r) => r[4])).toEqual([
      "Fund",
      "Pensions",
      "Funds Holding Shares",
      "Total",
    ]);
  });

  it("is not told by a dash in the middle of a cell beside three lines", () => {
    const xs = [54, 150, 200, 250, 310];
    const row = (y: number, ...texts: string[]) =>
      at(y, ...texts.map((t, i): Piece => [xs[i] as number, t]).filter((q) => q[1]));
    const lines = [
      ...row(100, "Property", "Sign", "Unit", "Here", "There"),
      ...row(120, "Bend", "b", "—", "3.46", "4.2"),
      ...row(140, "", "d10", "m", "9.0", ""),
      ...row(150, "Diameter", "d50", "m", "16.3", "—"),
      ...row(160, "", "d90", "m", "27.0", ""),
      ...row(180, "Area", "a", "m", "1.2", "1.3"),
    ];
    const edges = [50, 145, 195, 245, 305, 380];
    const paths = borders(edges, [88, 107, 130, 167, 190]).concat(
      edges.map((x) => ({ box: { x, y: 88, width: 0, height: 102 }, stroke: true, fill: false })),
    );
    const box = { x: 50, y: 88, width: 330, height: 102 };
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    expect(cells(g)?.map((r) => r[1])).toEqual(["Sign", "b", "d10 d50 d90", "a"]);
  });

  it("keeps two rows of headings where the first column only names groups", () => {
    const xs = [54, 110, 210, 290, 370];
    const row = (y: number, ...texts: string[]) =>
      at(y, ...texts.map((t, i): Piece => [xs[i] as number, t]).filter((q) => q[1]));
    const lines = [
      ...row(100, "", "", "", "", "Tested"),
      ...row(117, "", "", "Rigid", "Flexible", "Test 12,13"),
      ...row(130, "Low", "Length", "6.70", "6.71", "6.76(4) a"),
      ...row(141, "", "Width", "3.34", "3.35", "3.38(3) a"),
      ...row(152, "", "Origin", "-", "2835.8", "2809.8(9) a"),
      ...row(163, "", "Depth", "-", "6.74", "6.81(4) b"),
      ...row(174, "High", "Mass", "-", "3.37", "3.41(23) b"),
      ...row(185, "", "Shift", "-", "2.60", "2.73(38) a"),
    ];
    const g = tableGrid(page(0, lines), "t", { x: 50, y: 88, width: 390, height: 104 }, 10);
    expect(g?.head).toBe(2);
    expect(cells(g)?.map((r) => r[1])).toEqual([
      ...["", "", "Length", "Width"],
      ...["Origin", "Depth", "Mass", "Shift"],
    ]);
  });
});

describe("W-2391 a check mark or a cross as a table's value", () => {
  it("starts a cell, so names under one group label are rows", () => {
    const row = (y: number, name: string, mark: string, group = "") => [
      ...(group ? at(y, [54, group]) : []),
      ...at(y, [110, name], [230, "Land"], [330, mark]),
    ];
    const lines = [
      ...at(100, [54, "Band"], [110, "Name"], [230, "Kind"], [330, "Apart"]),
      ...row(120, "Alder", "✔", "low"),
      ...row(132, "Birch", "✗"),
      ...row(144, "Cedar", "✔"),
      ...row(156, "Dogwood", "✗", "high"),
      ...row(168, "Elm", "✔"),
    ];
    const paths = borders([50, 400], [88, 107, 175]);
    const box = { x: 50, y: 86, width: 350, height: 91 };
    const g = tableGrid(page(0, lines, { paths }), "t", box, 10);
    expect(cells(g)?.map((r) => r[1])).toEqual([
      ...["Name", "Alder", "Birch", "Cedar", "Dogwood", "Elm"],
    ]);
  });
});
