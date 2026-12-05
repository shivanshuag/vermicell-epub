// WP-T3 round: index pages in two columns with a narrow gap (W-67 in S6).

import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";

const HEADS = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima".split(" ");

/** Index entries: a word and its page numbers, a long one now and then reaching the gap. */
function entries(x: number, from: number, n: number, longAt: number): Line[] {
  return Array.from({ length: n }, (_, k) => {
    const head = `${HEADS[k % HEADS.length]}${from + k}`;
    const text =
      k % longAt === 0 ? `${head} function method, ${10 + k}, ${40 + k}` : `${head}, ${10 + k}`;
    return line(text, x, 80 + 12 * k);
  });
}

describe("W-67 index columns with a narrow gap (WP-T3)", () => {
  // Short entries (about 10 characters a row on average): W-24's characters per row fail.
  const left = entries(60, 0, 30, 5);
  const right = entries(240, 100, 30, 7);
  const lines = [...left, ...right];

  it("reads a back-of-book index page down each column (should fire)", () => {
    const layout = orderPage(page(0, lines, { width: 420, height: 595 }), { back: true });
    expect(layout.columns).toBe(2);
    const first = layout.regions[0]?.lines.map((l) => l.text) ?? [];
    expect(first).toHaveLength(30);
    expect(first.every((t) => /^[a-z]+\d,|^[a-z]+\d\d?[ ,]/.test(t) && !t.includes("100"))).toBe(
      true,
    );
  });

  it("leaves such a page alone outside the back third (should not fire)", () => {
    const layout = orderPage(page(0, lines, { width: 420, height: 595 }));
    expect(layout.columns).toBe(1);
  });

  it("leaves two narrow columns of words without page numbers alone (should not fire)", () => {
    const plain = (x: number, from: number) =>
      Array.from({ length: 30 }, (_, k) =>
        line(`${HEADS[k % HEADS.length]}${from + k} item`, x, 80 + 12 * k),
      );
    const layout = orderPage(page(0, [...plain(60, 0), ...plain(240, 100)]), { back: true });
    expect(layout.columns).toBe(1);
  });
});
