/**
 * W-2275 (new in WP-HX): "by A. Writer" under a title names who wrote it and heads nothing.
 *
 * A magazine sets the line larger than its text, so it is a heading by its style (W-42), and the
 * contents list names every article twice, or only by its writer where the title was left as text.
 */

import { HEADING_MAX_WORDS, HEADING_SIZE_RATIO, SAME_SIZE_TOL } from "../constants.ts";
import type { Block, HeadingBlock, ParagraphBlock } from "../types.ts";
import { inlinesText, promote } from "./s14-headings.ts";
import { takeBack } from "./s14-take-back.ts";

/** The word for "by" in small letters, then a name of two words or more, or several names. */
const NAME = String.raw`\p{Lu}[\p{L}\p{M}.'’-]*`;
const JOIN = String.raw`(?:\s*,|\s+(?:and|e|ed|y|et|und|en|&|de|da|do|dos|del|della|di|du|la|le|van|von|der|den|ten|bin|al))*`;
const BY = new RegExp(`^(?:by|di|por|par|von|door)\\s+${NAME}(?:${JOIN}\\s+${NAME})+[.,]?$`, "u");

const sizeOf = (b: Block) => Math.max(0, ...(b.lines ?? []).map((l) => l.size));

export function bylines<T extends { target: string; label: string }>(
  blocks: Block[],
  nav: T[],
  fire: (rule: string, n?: number) => void,
): T[] {
  const says = (b: HeadingBlock | ParagraphBlock) =>
    inlinesText(b.content).replace(/\s+/gu, " ").trim();
  const gone = new Set<string>();
  let out = nav;
  for (const [i, h] of blocks.entries()) {
    if (h.kind !== "heading" || h.source === "tags" || h.label || !BY.test(says(h))) continue;
    const title = blocks[i - 1];
    if (title?.pageIndex !== h.pageIndex) continue;
    if (title.kind !== "heading") {
      if (title.kind !== "paragraph" || sizeOf(title) < HEADING_SIZE_RATIO * sizeOf(h)) continue;
      // The title over it was left as text: the entry of its writer becomes the title's own.
      const over = blocks[i - 2];
      const same = (b: Block) => Math.abs(sizeOf(b) / sizeOf(title) - 1) <= SAME_SIZE_TOL;
      const part = over?.pageIndex === title.pageIndex && same(over);
      if (
        title.className !== "title-page" &&
        !part &&
        says(title).split(" ").length <= HEADING_MAX_WORDS
      ) {
        const like = blocks.find((b): b is HeadingBlock => b.kind === "heading" && same(b));
        const made = promote(title, like?.level ?? h.level, "style");
        made.className = undefined;
        blocks[i - 1] = made;
        const depth = like && nav.find((e) => e.target === like.id);
        out = out.map((e) =>
          e.target === h.id
            ? {
                ...e,
                ...(depth && { depth: (depth as { depth?: number }).depth }),
                label: made.navLabel,
                target: made.id,
              }
            : e,
        );
      }
    }
    gone.add(h.id);
  }
  if (gone.size) fire("W-2275", gone.size);
  out = takeBack(blocks, out, gone);
  for (const b of blocks) if (b.kind === "paragraph" && gone.has(b.id)) b.role = "byline";
  return out;
}
