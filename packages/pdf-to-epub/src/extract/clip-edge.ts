// W-2147: a line of text that stands just past the edge of its clip and is printed again on the
// next page.
//
// A browser cuts its pages out of one long one: each page's clip ends where the next page's
// begins. A line that falls past the cut is in both pages' text, and shows on the second only.

import type { ItemsPage, RawItem } from "../types.ts";

/** The height of a font's letters over the baseline (ems): no letter's top lies above this. */
const LETTER_TOP_EM = 0.8;

/** A clip's lower edge, `y1`, leaves no letter of a line on `baseline` showing (y down). */
export const belowClip = (
  y1: number,
  baseline: number,
  size: number,
  top = LETTER_TOP_EM,
): boolean => size > 0 && y1 <= baseline - top * size;

const solid = (s: string) => s.normalize("NFKC").replace(/\s+/gu, "");

/** The items' text line by line: those on one baseline, from left to right. */
function linesOf(items: readonly RawItem[]): Array<{ text: string; items: RawItem[] }> {
  const out: RawItem[][] = [];
  for (const it of [...items].sort((a, b) => a.baseline - b.baseline)) {
    const last = out.at(-1);
    if (last && it.baseline - (last[0] as RawItem).baseline <= 1) last.push(it);
    else out.push([it]);
  }
  return out.map((line) => ({
    text: solid(
      line
        .sort((a, b) => a.x - b.x)
        .map((it) => it.text)
        .join(""),
    ),
    items: line,
  }));
}

/**
 * W-2147: the page without the lines past its clip (`page.pastClip`) that the next page prints
 * whole. A line that the next page doesn't have stays, though print doesn't show it.
 */
export function withoutRepeats(page: ItemsPage, next: ItemsPage | undefined): ItemsPage {
  const { pastClip, ...rest } = page;
  if (!pastClip?.length || !next) return rest;
  const hidden = new Set(next.pastClip);
  const printed = new Set(linesOf(next.items.filter((it) => !hidden.has(it))).map((l) => l.text));
  const again = linesOf(pastClip).filter((l) => l.text && printed.has(l.text));
  if (!again.length) return rest;
  const gone = new Set(again.flatMap((l) => l.items));
  return {
    ...rest,
    items: page.items.filter((it) => !gone.has(it)),
    dropped: [
      ...(page.dropped ?? []),
      ...again.map((l) => ({
        rule: "W-2147",
        text: l.items.map((it) => it.text).join(" "),
        size: (l.items[0] as RawItem).size,
      })),
    ],
  };
}

/** The pages in order; one with lines past its clip waits for the page after it. */
export async function* settled(pages: AsyncIterable<ItemsPage>): AsyncGenerator<ItemsPage> {
  let held: ItemsPage | undefined;
  for await (const page of pages) {
    if (held) yield withoutRepeats(held, page);
    held = page.pastClip ? page : undefined;
    if (!held) yield page;
  }
  if (held) yield withoutRepeats(held, undefined);
}
