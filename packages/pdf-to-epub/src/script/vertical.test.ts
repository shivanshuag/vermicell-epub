// W-158 (WP-J): vertical CJK pages are turned so their columns read as lines.

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { cleanRuns } from "../stages/s2-characters.ts";
import { buildLines } from "../stages/s3-lines.ts";
import type { ImageBytes, RawItem } from "../types.ts";
import { turnedRenderer, turnVerticalPage } from "./vertical.ts";

const SIZE = 10;
/** A column of upright glyphs drawn one by one, top to bottom, at `x`. */
function column(text: string, x: number, top = 60, size = SIZE): RawItem[] {
  return [...text].map((ch, i) =>
    item(ch, x, top + (i + 1) * 1.05 * size, { width: size, height: size, size }),
  );
}
const COLS = [
  "吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。",
  "何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。",
  "吾輩はここで始めて人間というものを見た。",
];

function lines(items: RawItem[]) {
  const turned = turnVerticalPage(itemsPage(items));
  expect(turned).toBeDefined();
  const page = turned?.page ?? itemsPage([]);
  return { turned, lines: buildLines(cleanRuns(page), 0).map((l) => l.text) };
}

describe("W-158: vertical writing is read column by column, right to left", () => {
  it("turns the columns into lines, the rightmost first", () => {
    const items = [
      ...column(COLS[0] ?? "", 360),
      ...column(COLS[1] ?? "", 340),
      ...column(COLS[2] ?? "", 320),
    ];
    const got = lines(items);
    expect(got.lines).toEqual(COLS);
    expect(got.turned?.width).toBe(420);
    expect(got.turned?.page.width).toBe(595);
  });

  it("reads a column drawn as one vertical run (a vertical font) the same way", () => {
    const run = (text: string, x: number): RawItem => ({
      ...item(text, x, 70),
      y: 60,
      width: SIZE,
      height: [...text].length * SIZE,
      dir: "ttb",
    });
    const got = lines([run(COLS[1] ?? "", 300), run(COLS[0] ?? "", 320)]);
    expect(got.lines).toEqual([COLS[0], COLS[1]]);
  });

  it("drops ruby beside a column and raises a note marker onto its line", () => {
    const base = column(COLS[0] ?? "", 360);
    // Ruby for the second and third glyphs, at half size right of the column.
    const ruby = column("わがはい", 371, 70, 5);
    // A note marker beside the sixth glyph ("あ").
    const sixth = base[5] as RawItem;
    const marker = item("(1)", 371, sixth.baseline - 2, { size: 5, width: 5, height: 5 });
    const got = lines([...base, ...ruby, marker, ...column(COLS[1] ?? "", 340)]);
    expect(got.turned?.ruby.map((r) => r.text).join("")).toBe("わがはい");
    expect(got.lines[0]).toContain("吾輩は猫であ(1)る");
    expect(got.lines[1]).toBe(COLS[1]);
  });

  it("leaves a horizontal page and a page with only a vertical title alone", () => {
    const horizontal = [...(COLS[0] ?? "")].map((ch, i) =>
      item(ch, 40 + i * SIZE, 100, { width: SIZE }),
    );
    expect(turnVerticalPage(itemsPage(horizontal))).toBeUndefined();
    const title = column("吾輩は猫である", 380);
    const body = [0, 1, 2, 3, 4, 5].flatMap((k) => [
      item("The quick brown fox jumps over the lazy dog.", 40, 300 + 14 * k),
    ]);
    expect(turnVerticalPage(itemsPage([...title, ...body]))).toBeUndefined();
  });

  it("maps a turned box back to the page for a picture, and turns raw pixels", async () => {
    const calls: unknown[] = [];
    const render = turnedRenderer(
      async (_i, o) => {
        calls.push(o.box);
        // A 2×1 page render: red at the left, blue at the right.
        return {
          rgba: {
            data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
            width: 2,
            height: 1,
          },
        } satisfies ImageBytes;
      },
      new Map([[0, { width: 420, height: 595 }]]),
    );
    await render(0, { box: { x: 10, y: 20, width: 30, height: 40 }, scale: 1 });
    expect(calls[0]).toEqual({ x: 360, y: 10, width: 40, height: 30 });
    const raw = await render(0, { scale: 1, raw: true });
    // Turned, the page's right edge is the top: blue above red.
    expect(raw?.rgba?.width).toBe(1);
    expect([...(raw?.rgba?.data ?? [])]).toEqual([0, 0, 255, 255, 255, 0, 0, 255]);
  });
});
