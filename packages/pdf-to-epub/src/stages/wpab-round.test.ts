// WP-AB round: columns inside columns ordered again in turn, side boxes judged one by one
// (W-560).

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";

const texts = (lines: Line[]) =>
  orderPage(page(0, lines, { width: 1190 })).regions.flatMap((r) => r.lines.map((l) => l.text));

describe("W-560 a caption beside the last column of a spread (WP-AB)", () => {
  // A two-page spread: two columns on the left page, two on the right, and beside the right
  // page's last column a caption in smaller type at its own pitch.
  const col = (c: number, x: number, rows: number, y0: number, width: number) =>
    Array.from({ length: rows }, (_, k) =>
      line(bodyText(c, k, 44), x, y0 + 11 * k, { size: 9.3, width }),
    );
  const left = [...col(0, 22, 18, 227.5, 258), ...col(1, 293, 18, 227.5, 250)];
  const right = [...col(2, 637, 24, 464, 190), ...col(3, 842, 24, 464, 190)];
  const caption = [
    "Two people stand",
    "beside the machine",
    "during the final",
    "round of the game,",
    "with two robots at",
    "their feet: one red",
    "and one blue.",
  ].map((t, k) => line(t, 1060, 474 + 8.7 * k, { size: 7.3, width: 105 }));

  it("reads the caption apart from the column beside it (should fire)", () => {
    const out = texts([...left, ...right, ...caption]);
    expect(out.some((t) => t.includes("delta3") && t.includes("beside"))).toBe(false);
    expect(out.filter((t) => t.startsWith("delta3"))).toEqual(
      right.filter((l) => l.text.startsWith("delta3")).map((l) => l.text),
    );
    const first = out.indexOf("Two people stand");
    expect(out.slice(first, first + caption.length)).toEqual(caption.map((l) => l.text));
  });

  it("leaves the spread's columns alone with no caption (should not fire)", () => {
    const out = texts([...left, ...right]);
    expect(out).toEqual([...left, ...right].map((l) => l.text));
  });
});

describe("W-560 side boxes down a column, each judged on its own (WP-AB)", () => {
  // A body column at 202–358 on a 12 pt grid, twenty rows; a callout beside rows 2 to 5 and a
  // note beside rows 13 to 17, on the same baselines, in the left margin.
  const body = Array.from({ length: 20 }, (_, k) =>
    line(bodyText(0, k, 40), 202, 100 + 12 * k, { size: 7.5, width: 156 }),
  );
  const box = (from: number, lines: string[]) =>
    lines.map((t, k) => line(t, 34, 100 + 12 * (from + k), { size: 8, width: 60 }));
  const callout = box(2, ["Build the arm", "from acrylic parts", "and four small", "servos."]);
  const note = box(13, [
    "A fairly basic but",
    "effective arm that",
    "is ideal for those",
    "who are starting",
    "out with robots.",
  ]);

  it("reads two boxes apart from the column (should fire)", () => {
    const out = orderPage(page(0, [...body, ...callout, ...note])).regions.flatMap((r) =>
      r.lines.map((l) => l.text),
    );
    expect(out.some((t) => t.includes("arm") && t.includes("alpha0"))).toBe(false);
    expect(out.filter((t) => t.startsWith("alpha0"))).toEqual(body.map((l) => l.text));
  });

  it("counts a loose row of the column, one line per word, as one row (should fire)", () => {
    // Row 3 of the column comes as one line per word (a justified line set loose).
    const loose = ["alpha0", "then", "the", "loose", "words", "of", "a", "row"].map((t, k) =>
      line(t, 202 + 20 * k, 136, { size: 7.5, width: 14 }),
    );
    const cols = body.filter((l) => l.baseline !== 136);
    const layout = orderPage(page(0, [...cols, ...loose, ...callout]));
    expect(layout.columns).toBe(2);
  });

  it("keeps labels down the margin with their rows (should not fire)", () => {
    const labels = [2, 5, 9, 13, 17].map((k, i) =>
      line(["Battery", "Screen", "Weight", "Ports", "Price"][i] as string, 34, 100 + 12 * k, {
        size: 8,
        width: 40,
      }),
    );
    expect(orderPage(page(0, [...body, ...labels])).columns).toBe(1);
  });
});
