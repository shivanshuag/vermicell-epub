/**
 * W-2276 (new in WP-HX): paragraphs that the file's outline lists are text.
 *
 * A word processor writes an outline entry for every paragraph in a heading style, and some reports
 * have their numbered paragraphs, notes and references in one: the printed page shows plain text, the
 * contents list held 150 whole paragraphs. A sentence in the text's own type is a paragraph. Where
 * most of the headings in that type are sentences, the type is no heading's, and the rest are text.
 */

import type { Block, HeadingBlock } from "../types.ts";
import { inlinesText } from "./s14-headings.ts";
import { takeBack } from "./s14-take-back.ts";
import { isAllCaps } from "./scripts.ts";

/** Fewer words, though a stop ends them, may be a title ("3. Results."). */
const SENTENCE_MIN_WORDS = 8;
/** A few sentences show that paragraphs are listed; one alone may be a title that ends in a stop. */
const TYPE_MIN_SENTENCES = 3;
/** Text larger than this is not set as the text is. */
const TEXT_SIZE = 1.03;

export function outlineText<T extends { target: string }>(
  blocks: Block[],
  nav: T[],
  bodySize: number,
  fire: (rule: string, n?: number) => void,
): T[] {
  const text = (h: HeadingBlock) => inlinesText(h.content).replace(/\s+/gu, " ").trim();
  const heads = blocks.filter(
    (b): b is HeadingBlock => b.kind === "heading" && b.source === "outline" && !b.label,
  );
  // Words in italics within the paragraph are the text's own; a line wholly in them is set apart.
  const plain = heads.filter((h) => {
    const runs = h.lines?.flatMap((l) => l.runs.filter((r) => r.text.trim())) ?? [];
    return (
      runs.length > 0 &&
      !isAllCaps(text(h)) &&
      h.lines?.every((l) => l.size <= TEXT_SIZE * bodySize) &&
      !runs.some((r) => r.style.bold || r.style.smallCaps) &&
      !runs.every((r) => r.style.italic)
    );
  });
  const sentences = plain.filter(
    (h) => /[.:;]["”’»)]*$/u.test(text(h)) && text(h).split(" ").length >= SENTENCE_MIN_WORDS,
  );
  if (sentences.length < TYPE_MIN_SENTENCES) return nav;
  const all = 2 * sentences.length >= plain.length;
  const gone = new Set((all ? plain : sentences).map((h) => h.id));
  // A paragraph cut off the next one, which was joined to it (W-54's run-in case), is one too.
  const styled = (h: HeadingBlock) =>
    h.content.some((x) => x.kind === "text" && (x.style?.bold || x.style?.italic));
  if (all) for (const h of heads) if (h.className === "run-in" && !styled(h)) gone.add(h.id);
  if (gone.size) fire("W-2276", gone.size);
  // Each entry of the outline is a whole paragraph: two references stay two.
  for (const h of heads) if (h.className === "run-in" && gone.has(h.id)) h.className = undefined;
  const left = takeBack(blocks, nav, gone);
  for (const b of blocks)
    if (b.kind === "paragraph" && (gone.has(b.id) || gone.has(b.id.replace(/-r$/u, ""))))
      b.listed = true;
  return left;
}
