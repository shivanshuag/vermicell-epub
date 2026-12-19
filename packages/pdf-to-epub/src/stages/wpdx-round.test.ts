// WP-DX round: a drawn proof mark (W-1423) goes after a line's last maths, and a square
// among a chart's ink beside the text is no proof mark.

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import type { RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";

const lines = (items: RawItem[], paths: unknown[]) =>
  buildLines(
    cleanRuns({
      ...itemsPage(items),
      fonts: {
        f1: { id: "f1", name: "Times-Roman" },
        f2: { id: "f2", name: "ABCDEF+CMMI10" },
      },
      paths,
    } as never),
    0,
  ).map((l) => l.text);

const box = (x: number, y: number, s: number, fill = false) =>
  fill
    ? [{ box: { x, y, width: s, height: s }, stroke: false, fill: true }]
    : [
        { x, y, width: s, height: 0 },
        { x, y: y + s, width: s, height: 0 },
        { x, y, width: 0, height: s },
        { x: x + s, y, width: 0, height: s },
      ].map((b) => ({ box: b, stroke: true, fill: false }));

describe("W-1423 a drawn proof mark ends its line after the maths", () => {
  it("sets the mark after a formula that ends the line", () => {
    const got = lines(
      [
        item("we obtain that", 50, 100),
        item("1 as", 125, 100),
        item("λ", 148, 100, { font: "f2" }),
        item("→ ∞.", 156, 100, { font: "f2" }),
      ],
      box(360, 93.5, 6.5),
    );
    expect(got).toHaveLength(1);
    expect(got[0]).toMatch(/→ ∞\. ?□$/u);
  });

  it("sets the mark after a stacked fraction's parts and the stop", () => {
    const got = lines(
      [
        item("hence the bound", 50, 100),
        item("≤", 130, 100, { font: "f2" }),
        item("e", 141, 96.5, { size: 7, width: 3.5 }),
        item("P", 140, 103.5, { size: 7, width: 5, font: "f2" }),
        item(".", 148, 100, { font: "f2", width: 2.5 }),
      ],
      box(360, 93.5, 6.5),
    );
    expect(got.join(" ")).toMatch(/\. ?□$/u);
    expect(got.join(" ")).not.toMatch(/□.*\S.*$/u);
  });
});

describe("W-1423 a square among a chart's ink is no proof mark", () => {
  it("leaves a chart's filled marker beside a prose line alone", () => {
    const axes = [
      { box: { x: 300, y: 60, width: 0, height: 60 }, stroke: true, fill: false },
      { box: { x: 300, y: 120, width: 100, height: 0 }, stroke: true, fill: false },
      // Another marker of the series, between the text and the one on the baseline.
      { box: { x: 330, y: 96.5, width: 3.5, height: 3.5 }, stroke: false, fill: true },
    ];
    const got = lines(
      [item("as a function", 50, 100), item("of the rate:", 50, 112)],
      [...axes, ...box(360, 96.5, 3.5, true)],
    );
    expect(got.join(" ")).not.toMatch(/[□■]/u);
  });
});
