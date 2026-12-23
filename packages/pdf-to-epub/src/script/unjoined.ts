// W-1745: a letter drawn in its final or isolated shape is not joined to the one after it. Where
// no space parts the two (the prefix of a Persian verb, a plural ending), the text needs a
// zero-width non-joiner there, or the reader's shaping joins what the page prints apart. pdf.js
// gives some shapes (U+FB50–FDFF) as their base letters, so the shape is read from the glyphs.

import { pdfjsNormalize } from "./glyph-units.ts";

const NON_JOINER = "‌";
/** Blocks of four shapes in the order isolated, final, initial, medial: first and last code. */
const FOURS: Array<[number, number]> = [
  [0xfb52, 0xfb81],
  [0xfb8e, 0xfb9d],
  [0xfba0, 0xfba3],
  [0xfba6, 0xfbad],
  [0xfbd3, 0xfbd6],
  [0xfbe4, 0xfbe7],
  [0xfbfc, 0xfbff],
  [0xfe89, 0xfe8c],
  [0xfe8f, 0xfe92],
  [0xfe95, 0xfea8],
  [0xfeb1, 0xfeec],
  [0xfef1, 0xfef4],
];

/** A final or isolated shape of a letter that joins the one after it. */
export function unjoinedShape(glyph: string): boolean {
  const code = glyph.codePointAt(0) ?? 0;
  if (glyph.length !== 1 || code < 0xfb52) return false;
  return FOURS.some(([from, to]) => code >= from && code <= to && (code - from) % 4 < 2);
}

export interface ShapedLetter {
  str: string;
  dir: string;
  x: number;
  y: number;
  width: number;
  size: number;
  font: string;
}

const LETTER = /^\p{M}*(?!ـ)\p{Script=Arabic}$/u;
const STARTS = /^\p{M}*(?!ـ)(?=\p{L})\p{Script=Arabic}/u;
/** How far apart (in em) two letters may stand and still touch. */
const TOUCH_EM = 0.02;

/**
 * W-1745: the indexes of the one-letter items to close with a non-joiner: drawn in an unjoined
 * shape and touched on their left by another letter of the same font. The items must follow the
 * page's glyphs one for one; at the first that does not, the rest are left alone.
 */
export function unjoinedItems(items: ShapedLetter[], glyphs: string[]): number[] {
  if (!glyphs.some(unjoinedShape)) return [];
  const drawn = glyphs.filter((g) => g.trim());
  const found: number[] = [];
  let at = 0;
  for (const [i, item] of items.entries()) {
    const chars = item.str.replace(/\s/gu, "");
    if (!chars) continue;
    let seen = "";
    const from = at;
    while (seen.length < chars.length && at < drawn.length)
      seen += pdfjsNormalize(drawn[at++] as string).replace(/\s/gu, "");
    // The order inside an item is pdf.js's; only its characters are compared.
    if ([...seen].sort().join("") !== [...chars].sort().join("")) break;
    if (item.dir !== "rtl" || !LETTER.test(chars)) continue;
    if (!drawn.slice(from, at).some(unjoinedShape)) continue;
    const touching = items.some(
      (n) =>
        n !== item &&
        n.font === item.font &&
        n.dir === "rtl" &&
        n.y === item.y &&
        STARTS.test(n.str) &&
        Math.abs(n.x + n.width - item.x) <= TOUCH_EM * item.size,
    );
    if (touching) found.push(i);
  }
  return found;
}

export const closeUnjoined = (text: string): string => text + NON_JOINER;
