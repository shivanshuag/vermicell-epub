/**
 * W-2273 (new in WP-HX): a number alone that heads nothing.
 *
 * Chapters do open with a bare "4", so a number is text again only where the page shows what else it
 * is: a page number at the foot, the numbers of a list or an axis with nothing between them, a figure
 * with its unit ("55%"), or a number that no other heading of the book comes before or after.
 */

import type { Block, HeadingBlock } from "../types.ts";
import { inlinesText } from "./s14-headings.ts";
import { takeBack } from "./s14-take-back.ts";

/** Digits, perhaps in brackets or with a stop: "4", "04", "(12)", "20.". */
const ALONE = /^[([]?(\p{Nd}{1,6})[)\].]{0,2}$/u;
/** "55%", "~2%", "17×", "US$59", "14,900": it counts something. */
const AMOUNT =
  /^[~<>≈±+–-]*\s?(?:(?:\p{Lu}{1,3})?[$€£¥]\s?\p{Nd}[\p{Nd}.,]*|\p{Nd}[\p{Nd}.,]*\s?[%٪×x]|\p{Nd}{1,3}(?:,\p{Nd}{3})+)$/u;
/** Numbers side by side, as in the row of a table: "10 12". */
const ROW = /^\p{Nd}{1,3}(?: \p{Nd}{1,3})+$/u;
/** The number a heading opens with, after its word: "3 Results", "Chapter 3". */
const OPENS = /^(?:\p{L}+\s+)?(\p{Nd}{1,3})(?![\p{Nd}]|[.,]\p{Nd})/u;
/** Smaller than this much of the text's size, a number is printed too small to head it. */
const SMALL = 0.95;
/** How near in number another heading makes a series: a heading between two may be missed. */
const SERIES_GAP = 2;
/** A page number stands at the same height on every page, within so many points. */
const SAME_HEIGHT = 3;

const digits = (text: string) =>
  Number(
    [...text]
      .map((c) => {
        // The digits of a script stand in a block of ten that starts at its zero.
        let zero = c.codePointAt(0) as number;
        const value = zero;
        while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && value - zero < 9) zero--;
        return value - zero;
      })
      .join(""),
  );
const isYear = (n: number) => n >= 1000 && n <= 2100;
const topOf = (b: Block) => b.lines?.[0]?.box.y ?? b.box?.y;

export function loneNumbers<T extends { target: string }>(
  blocks: Block[],
  nav: T[],
  bodySize: number,
  fire: (rule: string, n?: number) => void,
): T[] {
  const says = (h: HeadingBlock) =>
    inlinesText([...(h.label ?? []), ...h.content])
      .replace(/\s+/gu, " ")
      .trim();
  const alone = new Map<number, number>();
  const gone = new Set<string>();
  const opens = new Map<string, number>();
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading") continue;
    const text = says(b);
    const number = ALONE.exec(text)?.[1];
    const first = number ?? OPENS.exec(text)?.[1];
    if (first) opens.set(b.id, digits(first));
    if (number) alone.set(i, digits(number));
    else if (b.source !== "tags" && (AMOUNT.test(text) || ROW.test(text))) gone.add(b.id);
  }
  // W-2613. Consecutive chapter numbers on nonconsecutive pages cannot be ordinary folios.
  const openers = [...alone].filter(([i]) => {
    const h = blocks[i] as HeadingBlock;
    return h.source === "outline" && blocks[i - 1]?.pageIndex !== h.pageIndex;
  });
  const chapters = new Set<number>();
  for (const [j, [i, n]] of openers.entries()) {
    const prior = openers[j - 1];
    const page = blocks[i]?.pageIndex;
    const prev = prior && blocks[prior[0]]?.pageIndex;
    if (
      prior &&
      prior[1] + 1 === n &&
      page !== undefined &&
      prev !== undefined &&
      page > prev + 1
    ) {
      chapters.add(prior[0]);
      chapters.add(i);
    }
  }
  const series = (id: string, n: number) =>
    [...opens].some(([other, m]) => other !== id && m !== n && Math.abs(m - n) <= SERIES_GAP);
  for (const [i, n] of alone) {
    const h = blocks[i] as HeadingBlock;
    if (h.source === "tags" || gone.has(h.id)) continue;
    const small = h.lines?.length && h.lines.every((l) => l.size < SMALL * bodySize);
    // Two in a row with nothing between them: a list whose items stand elsewhere, or an axis.
    const row = [i - 1, i + 1].some(
      (k) => alone.has(k) && blocks[k]?.pageIndex === h.pageIndex && !h.lines?.[1],
    );
    const top = topOf(h);
    const opensPage = blocks[i - 1]?.pageIndex !== h.pageIndex;
    const folio =
      !opensPage &&
      top !== undefined &&
      [...alone].some(([k, m]) => {
        const other = blocks[k] as HeadingBlock;
        return (
          other.pageIndex !== h.pageIndex &&
          m - other.pageIndex === n - h.pageIndex &&
          Math.abs((topOf(other) ?? Number.NaN) - top) <= SAME_HEIGHT
        );
      });
    const single =
      h.source !== "outline" && !isYear(n) && (!opensPage || n > 99) && !series(h.id, n);
    if ((small && !chapters.has(i)) || row || folio || single) gone.add(h.id);
  }
  if (gone.size) fire("W-2273", gone.size);
  return takeBack(blocks, nav, gone);
}
