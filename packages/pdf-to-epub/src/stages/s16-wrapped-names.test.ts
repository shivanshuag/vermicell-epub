import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, PathBox, TableGrid } from "../types.ts";
import { tableGrid } from "./s16-tables.ts";

type Piece = [x: number, text: string];
const at = (y: number, ...pieces: Piece[]): Line[] =>
  pieces.map(([x, text]) => ({ ...line(text, x, y), float: "t" }));
const across = (...ys: number[]): PathBox[] =>
  ys.map((y) => ({ box: { x: 50, y, width: 300, height: 0 }, stroke: true, fill: false }));
const shape = (lines: Line[], paths: PathBox[]) =>
  tableGrid(page(0, lines, { paths }), "t", { x: 50, y: 88, width: 300, height: 220 }, 10);
const cells = (g: TableGrid | undefined) =>
  g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")).join(" | "));
const head = at(100, [54, "Sign"], [180, "Sleep"], [280, "Score"]);

describe("W-2214 a row's name over two lines", () => {
  it("is one name between the lines drawn round its row, its values level with either line", () => {
    const lines = [
      ...head,
      ...at(120, [54, "Loss of"], [180, "0.19"], [280, "0.07"]),
      ...at(132, [54, "weight"]),
      ...at(150, [54, "Weaker"]),
      ...at(162, [54, "grip"], [180, "0.23"], [280, "0.20"]),
      ...at(185, [54, "Tired"], [180, "0.14"], [280, "0.16"]),
      ...at(205, [54, "Slow"], [180, "0.02"], [280, "0.05"]),
    ];
    expect(cells(shape(lines, across(88, 106, 137, 167, 191, 211)))).toEqual([
      "Sign | Sleep | Score",
      "Loss of weight | 0.19 | 0.07",
      "Weaker grip | 0.23 | 0.20",
      "Tired | 0.14 | 0.16",
      "Slow | 0.02 | 0.05",
    ]);
  });

  it("is one name where its lines stand closer than the rows do", () => {
    const lines = [
      ...head,
      ...at(120, [54, "Loss of"], [180, "0.19"], [280, "0.07"]),
      ...at(131, [54, "weight"]),
      ...at(149, [54, "Tired"], [180, "0.14"], [280, "0.16"]),
      ...at(167, [54, "Slow"], [180, "0.02"], [280, "0.05"]),
      ...at(185, [54, "Weak"], [180, "0.03"], [280, "0.06"]),
      ...at(203, [54, "Cold"], [180, "0.04"], [280, "0.08"]),
    ];
    const got = cells(shape(lines, across(88, 106, 210)));
    expect(got).toContain("Loss of weight | 0.19 | 0.07");
    expect(got).toHaveLength(6);
  });

  it("leaves a row with no values and a group's heading as they are (should not fire)", () => {
    const lines = [
      ...head,
      ...at(120, [54, "Loss"], [180, "0.19"], [280, "0.07"]),
      ...at(138, [54, "No answer"]),
      ...at(156, [54, "Tired"], [180, "0.14"], [280, "0.16"]),
      ...at(174, [54, "Other signs"]),
      ...at(192, [54, "Weak"], [180, "0.03"], [280, "0.06"]),
      ...at(210, [54, "Cold"], [180, "0.04"], [280, "0.08"]),
    ];
    for (const paths of [across(88, 106, 216), across(88, 106, 126, 144, 162, 180, 198, 216)]) {
      const got = cells(shape(lines, paths)) ?? [];
      expect(got).toHaveLength(7);
      expect(got[2]).toMatch(/^No answer/);
      expect(got[4]).toMatch(/^Other signs/);
    }
  });

  it("leaves a list of names in one row as it is (should not fire)", () => {
    const lines = [
      ...head,
      ...at(120, [54, "Slow walk"], [180, "0.19"], [280, "0.07"]),
      ...at(132, [54, "Falls"]),
      ...at(150, [54, "Trouble with stairs"], [180, "0.23"], [280, "0.20"]),
      ...at(173, [54, "Tired"], [180, "0.14"], [280, "0.16"]),
      ...at(193, [54, "Weak"], [180, "0.02"], [280, "0.05"]),
    ];
    const got = cells(shape(lines, across(88, 106, 137, 155, 179, 199)));
    expect(got).toHaveLength(6);
    expect(got?.[2]).toMatch(/^Falls/);
  });

  it("leaves a line of marks with no letter as it is (should not fire)", () => {
    const lines = [
      ...head,
      ...at(120, [54, "Loss"], [180, "0.19"], [280, "0.07"]),
      ...at(131, [54, "( )"]),
      ...at(149, [54, "Tired"], [180, "0.14"], [280, "0.16"]),
      ...at(167, [54, "Slow"], [180, "0.02"], [280, "0.05"]),
      ...at(185, [54, "Weak"], [180, "0.03"], [280, "0.06"]),
      ...at(203, [54, "Cold"], [180, "0.04"], [280, "0.08"]),
    ];
    expect(cells(shape(lines, across(88, 106, 210)))).toContain("Loss | 0.19 | 0.07");
  });
});
