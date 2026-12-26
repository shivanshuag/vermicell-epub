/** W-2279: a title longer than a heading may be, which the outline names word for word. */

import { HEADING_SIZE_RATIO } from "../constants.ts";
import type { Block, Line } from "../types.ts";
import { inlinesText } from "./s14-headings.ts";

/** W-2279: the longest title an entry can make a heading of (words). */
const LONG_TITLE_MAX_WORDS = 60;

const solid = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Whether two titles have the same letters and digits in the same order. */
export const sameWords = (a: string, b: string) => solid(a) === solid(b);

/** Larger than the text, or bold, from its first line to its last. */
function setApart(lines: Line[], bodySize: number): boolean {
  const bold = (l: Line) => l.runs.every((r) => !r.text.trim() || r.style.bold);
  return lines.every((l) => l.size >= HEADING_SIZE_RATIO * bodySize) || lines.every(bold);
}

/**
 * The index in `at` (blocks of the entry's page) of a paragraph that is the entry's title and
 * nothing more, set apart from the text. It is too long for a heading on its looks alone; a
 * paragraph that a writer copied into the outline is set like any other, or ends its sentence.
 */
export function longTitle(
  blocks: Block[],
  at: number[],
  used: ReadonlySet<string>,
  title: string,
  bodySize: number,
): number | undefined {
  if (title.trim().split(/\s+/u).length > LONG_TITLE_MAX_WORDS) return undefined;
  return at.find((i) => {
    const b = blocks[i] as Block;
    if (b.kind !== "paragraph" || used.has(b.id) || !b.lines?.length) return false;
    if (b.lines.some((l) => l.caption) || !setApart(b.lines, bodySize)) return false;
    // A note's mark at its end is none of its words.
    const text = inlinesText(b.content.filter((x) => !(x.kind === "text" && x.style?.sup))).trim();
    return !/[.;:?!]["”’»]?$/u.test(text) && sameWords(text, title);
  });
}
