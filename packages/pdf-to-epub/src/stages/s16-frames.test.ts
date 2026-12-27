// A frame round text set as text, and what is a picture all the same.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox } from "../types.ts";
import { detectFloats } from "./s16-floats.ts";

const path = (x: number, y: number, width: number, height: number, fill = false): PathBox =>
  ({ box: { x, y, width, height }, fill, stroke: !fill }) as PathBox;
/** Four sides drawn as thin fills. */
const FRAME = [
  path(60, 200, 300, 0.5, true),
  path(60, 200, 0.5, 58, true),
  path(359.5, 200, 0.5, 58, true),
  path(60, 257.5, 300, 0.5, true),
];
/** The figures and tables of a page that holds `inside` in a frame, between body text. */
const floatsOf = (inside: Line[], paths: PathBox[]) => {
  const body = [...Array(8).keys()].flatMap((k) => [
    line(bodyText(0, k), 60, 60 + 14 * k),
    line(bodyText(0, k + 8), 60, 320 + 14 * k),
  ]);
  const p = page(0, [...body, ...inside], {
    paths,
    triage: { kind: "text" } as PageLines["triage"],
  });
  return detectFloats([p], { render: true }).floats.map((f) => f.kind);
};
const small = { size: 8.5 };
const summary = [
  line("Fibre in food and disease of the heart", 66, 213, small),
  line("\u2022 No association", 80, 234, small),
  line("\u2022 Limited evidence", 80, 250, small),
];

describe("W-2367 a frame round text", () => {
  it("is no picture of a title and a short list (should fire)", () => {
    expect(floatsOf(summary, FRAME)).toEqual([]);
  });
  it("may have drawn bullets (should fire)", () => {
    const drawn = summary.map((l) =>
      line(l.text.replace("\u2022 ", ""), l.box.x, l.baseline, small),
    );
    const dots = [path(70, 229, 3, 3, true), path(70, 245, 3, 3, true)];
    expect(floatsOf(drawn, [...FRAME, ...dots])).toEqual([]);
  });
  it("is a picture where something is drawn in it (should not fire)", () => {
    const drawing = [path(100, 224, 60, 30), path(200, 230, 40, 30)];
    expect(floatsOf(summary, [...FRAME, ...drawing])).toHaveLength(1);
  });
  it("stays text under a captioned drawing, which does not grow over it (should fire)", () => {
    const words = ["Canada", "Latin America and Europe", "North America", "Brazil"];
    const list = words.map((t, k) => line(`\u2022 ${t}`, 160, 209 + 11 * k, small));
    const drawing = [0, 1, 2, 3, 4].map((k) =>
      path(150 + 24 * k, 110 + 6 * k, 20, 80 - 6 * k, true),
    );
    const p = page(
      0,
      [
        line("Figure 3. The countries where they had studied before", 60, 100),
        ...list,
        ...[...Array(12).keys()].map((k) => line(bodyText(0, k), 60, 300 + 14 * k)),
      ],
      { paths: [...drawing, ...FRAME], triage: { kind: "text" } as PageLines["triage"] },
    );
    const { floats } = detectFloats([p], { render: true });
    expect(floats.map((f) => f.kind)).toEqual(["figure"]);
    const foot = floats.map((f) => f.box.y + f.box.height);
    expect(Math.max(...foot)).toBeLessThan(205);
  });
  it("is one round a formula or labels side by side (should not fire)", () => {
    const labels = [0, 1, 2].flatMap((r) =>
      [0, 1, 2].map((c) => line(`Part ${"abc"[c]}${r}`, 70 + 100 * c, 213 + 18 * r, small)),
    );
    expect(floatsOf(labels, FRAME)).toHaveLength(1);
  });
});
