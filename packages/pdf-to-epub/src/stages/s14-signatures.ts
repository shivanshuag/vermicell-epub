/**
 * W-2274 (new in WP-HX): a name in capitals that signs a letter, and words in capitals that a story
 * quotes, are no headings.
 *
 * A line of its own in capitals is a heading by its style (W-42). In a novel it is also how a letter is
 * signed, a sign or a telegram quoted: “VIOLET HUNTER.” The quotation mark it opens with, or the
 * "Yours truly," above it, tells the two apart.
 */

import type { Block, HeadingBlock } from "../types.ts";
import { inlinesText } from "./s14-headings.ts";
import { takeBack } from "./s14-take-back.ts";
import { isAllCaps } from "./scripts.ts";

const QUOTE = /^[“„«"‘']/u;
/** How a letter closes, at the end of the block above. */
const CLOSING =
  /(?:^|[\s“‘"'])(?:yours(?:\s+\p{L}+){0,2}|(?:sincerely|faithfully|truly|respectfully)(?:\s+yours)?|(?:kind|best|warm)\s+regards|obedient servant|mit freundlichen gr[üu][ßs]+en|hochachtungsvoll|cordialement|atentamente|atenciosamente|cordialmente|distinti saluti)[,.]?$/iu;
/** A sentence that goes on: the words below belong to it. */
const GOES_ON = /[\p{L}\p{N},:;—–-]$/u;
/** Most words in the name of who signs. */
const NAME_MAX_WORDS = 5;
/** Larger than this much of the text's size, words are set as a title. */
const TEXT_SIZE = 1.1;
/** Where more of the headings than this open with a quotation mark, the book titles its parts so. */
const QUOTED_SHARE = 1 / 3;

export function signatures<T extends { target: string }>(
  blocks: Block[],
  nav: T[],
  bodySize: number,
  fire: (rule: string, n?: number) => void,
): T[] {
  const says = (b: Block | undefined) =>
    b?.kind === "heading" || b?.kind === "paragraph" ? inlinesText(b.content).trim() : "";
  const heads = blocks.filter((b): b is HeadingBlock => b.kind === "heading");
  const quotedToo = heads.filter((h) => QUOTE.test(says(h))).length > QUOTED_SHARE * heads.length;
  const gone = new Set<string>();
  for (const [i, h] of blocks.entries()) {
    if (h.kind !== "heading" || h.source !== "style" || h.label || !h.lines?.length) continue;
    if (h.lines.some((l) => l.size > TEXT_SIZE * bodySize)) continue;
    const text = says(h);
    const above = blocks[i - 1];
    const samePage = above?.pageIndex === h.pageIndex;
    if (!isAllCaps(text) || /\p{N}/u.test(text)) continue;
    const signs =
      samePage &&
      above?.kind === "paragraph" &&
      CLOSING.test(says(above)) &&
      text.split(/\s+/u).length <= NAME_MAX_WORDS;
    const quotes =
      QUOTE.test(text) && !quotedToo && (samePage || GOES_ON.test(says(above).slice(-1)));
    if (signs || quotes) gone.add(h.id);
  }
  if (gone.size) fire("W-2274", gone.size);
  return takeBack(blocks, nav, gone);
}
