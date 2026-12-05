// WP-Z round: a side block on the column's baselines (W-520), a block of rows through the
// page's gutters (W-521).

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";

describe("W-520 a side block on the column's baselines (WP-Z)", () => {
  // A body column at 202–358 on a 12 pt grid, twenty rows; a side box at 34 in the left
  // margin beside rows 6 to 11, on the same baselines.
  const body = Array.from({ length: 20 }, (_, k) =>
    line(bodyText(0, k, 40), 202, 100 + 12 * k, { size: 7.5, width: 156 }),
  );
  const side = (texts: string[]) =>
    texts.map((t, k) => line(t, 34, 100 + 12 * (6 + k), { size: 8, width: 60 }));
  const read = (lines: Line[]) =>
    orderPage(page(0, lines)).regions.flatMap((r) => r.lines.map((l) => l.text));

  it("reads a box of running text apart from the column beside it (should fire)", () => {
    const box = side([
      "A short note set",
      "beside the column",
      "and read on its",
      "own, line after",
      "line, as a box",
      "of its own.",
    ]);
    const out = read([...body, ...box]);
    // No line holds words of both; the box reads whole and the column in order.
    expect(out.some((t) => t.includes("note") && t.includes("alpha0"))).toBe(false);
    const first = out.indexOf("A short note set");
    expect(out.slice(first, first + 6)).toEqual(box.map((l) => l.text));
    const col = out.filter((t) => t.startsWith("alpha0"));
    expect(col).toEqual(body.map((l) => l.text));
  });

  it("keeps a column of labels, each starting afresh, with its rows (should not fire)", () => {
    const labels = side(["Battery", "Screen", "Weight", "Ports", "Camera", "Price"]);
    const layout = orderPage(page(0, [...body, ...labels]));
    expect(layout.columns).toBe(1);
  });

  it("leaves a callout beside chart labels to the other rules (should not fire)", () => {
    // The fuller side is axis and series labels, two to a row: no running text.
    const labels = Array.from({ length: 20 }, (_, k) => [
      line(`Jan ${10 + k}`, 202, 100 + 12 * k, { size: 7.5, width: 30 }),
      line(`${(k / 10).toFixed(1)} 2.${k} 3.${k}`, 290, 100 + 12 * k, { size: 7.5, width: 68 }),
    ]).flat();
    const box = side([
      "A short note set",
      "beside the column",
      "and read on its",
      "own, line after",
      "line, as a box",
      "of its own.",
    ]);
    const plain = orderPage(page(0, labels)).columns;
    expect(orderPage(page(0, [...labels, ...box])).columns).toBe(plain);
  });

  it("keeps a column of code tokens with its rows (should not fire)", () => {
    // Lower-case pieces with no stop "run on" by the letter test alone; they are no prose.
    const code = side(["z", "x:z", "x:z:s", "x:y:z:s", "x1:x2:z:s", "x1:xn:z:s"]);
    const layout = orderPage(page(0, [...body, ...code]));
    expect(layout.columns).toBe(1);
  });

  it("keeps a term column with a term only where an entry starts (should not fire)", () => {
    const terms = [0, 3, 6, 9].map((k) =>
      line(
        ["first term", "second term", "third term", "fourth term"][k / 3] as string,
        34,
        100 + 12 * (4 + k),
        {
          size: 8,
          width: 60,
        },
      ),
    );
    const layout = orderPage(page(0, [...body, ...terms]));
    expect(layout.columns).toBe(1);
  });
});

describe("W-521 a block of rows through the page's gutters (WP-Z)", () => {
  // Three columns of body text, thirty rows; under them, closer than a blank line, a list of
  // readings in two columns of smaller type whose lines run through the body's gutters.
  const body = [48, 224, 400].flatMap((x, c) =>
    Array.from({ length: 30 }, (_, k) =>
      line(bodyText(c, k, 40), x, 100 + 11.5 * k, { size: 9.5, width: 160 }),
    ),
  );
  const left = Array.from({ length: 5 }, (_, k) =>
    line(bodyText(5, k, 50), 48, 455 + 11.5 * k, { size: 9, width: k === 4 ? 80 : 246 }),
  );
  const right = Array.from({ length: 4 }, (_, k) =>
    line(bodyText(6, k, 50), 312, 455 + 11.5 * k, { size: 9, width: 236 }),
  );

  it("reads the list's two columns one after the other (should fire)", () => {
    const out = orderPage(page(0, [...body, ...left, ...right], { width: 600 })).regions.flatMap(
      (r) => r.lines.map((l) => l.text),
    );
    expect(out.some((t) => t.includes("foxtrot5") && t.includes("golf6"))).toBe(false);
    const list = out.filter((t) => t.startsWith("foxtrot5") || t.startsWith("golf6"));
    expect(list).toEqual([...left, ...right].map((l) => l.text));
  });

  it("leaves a caption that reaches into a gutter in the columns' order (should not fire)", () => {
    // Rows 8 to 12 of the first column hold a caption whose line ends just past the gutter.
    const cap = Array.from({ length: 5 }, (_, k) =>
      line(bodyText(7, k, 30), 120, 100 + 11.5 * (8 + k), { size: 8.5, width: 95 }),
    );
    const cols = body.filter((l) => !(l.box.x < 200 && l.baseline >= 192 && l.baseline <= 238));
    const out = orderPage(page(0, [...cols, ...cap], { width: 600 })).regions.flatMap((r) =>
      r.lines.map((l) => l.text),
    );
    const second = out.filter((t) => t.startsWith("bravo1"));
    expect(second).toEqual(body.filter((l) => l.text.startsWith("bravo1")).map((l) => l.text));
  });
});
