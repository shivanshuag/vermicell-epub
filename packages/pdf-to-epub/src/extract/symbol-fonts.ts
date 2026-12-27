// W-2292: the signs of publishers' symbol fonts. Such a font puts its signs at the codes of letters
// and digits and says nothing of it: "6" is drawn as "×", "2" as "−". Which glyphs are meant is
// settled in `glyph-decision.ts`; here a certain shape is given the one sign it is.

import { pictureBox } from "./glyph-pictures.ts";

/** A bar that covers at most this share of its advance is a minus, and a cross a "×": it is as wide
 * as a plus sign, with the same room at each side. */
const MINUS_SHARE = 0.8;
/** A bar that covers this share of its advance is a dash, if it is longer than a text face's minus,
 * which covers as much, ... */
const DASH_SHARE = 0.85;
const LONG_BAR = 0.6;
/** ... or if it fills the advance from side to side. A round shape that does is no bullet. */
const FULL_SHARE = 0.98;
/** A bar shorter than this (em) is a hyphen. */
const HYPHEN_WIDTH = 0.4;
/** A bar this long (em) is an em dash. */
const EM_DASH_WIDTH = 0.8;
/** A dot wider than this (em) is a bullet. */
const BULLET_WIDTH = 0.2;
/** A dot that starts no higher over the baseline (em) is a full stop. */
const ON_LINE = 0.06;
/** A dot with this share of itself under the baseline, or more, is a drawing's, no full stop. */
const UNDER_LINE = 0.25;

const USUAL: Record<string, string> = { "▶": "►", "⩽": "≤", "⩾": "≥" };
const BAR = /^[-‐‑−–—―‒‾¯ˉ_⎯]$/;
const ROUND = /^[·⋅.•∙●․]$/;

/** The form of a sign that readers' fonts have. */
export const usualSign = (sign: string) => USUAL[sign] ?? sign;

/** The sign a certain shape stands for, or undefined where it is a letter, a digit or an accent,
 * or where the shape alone doesn't say which of several signs it is. `width`: the advance. */
export function signOf(
  picture: Float32Array,
  shape: string,
  width: number | undefined,
): string | undefined {
  const box = pictureBox(picture);
  // a mark on the letter beside it, a stroke through a sign, a piece of a drawing
  if (width !== undefined && 1000 * box.width > width) return undefined;
  if (BAR.test(shape)) {
    if (!width || box.low < 0.1 || box.low > 0.45) return undefined;
    if (box.width < HYPHEN_WIDTH) return undefined;
    const share = (1000 * box.width) / width;
    if (share <= MINUS_SHARE) return "−";
    if (share < (box.width >= LONG_BAR ? DASH_SHARE : FULL_SHARE)) return undefined;
    return box.width >= EM_DASH_WIDTH ? "—" : "–";
  }
  if (ROUND.test(shape)) {
    // a disc from side to side of its advance is the ground of an icon
    if (box.width > BULLET_WIDTH)
      return width && 1000 * box.width >= FULL_SHARE * width ? undefined : "•";
    if (box.low <= -UNDER_LINE * box.height) return undefined;
    return box.low <= ON_LINE ? "." : box.low > 0.4 ? undefined : "·";
  }
  // a letter covers nearly all of its advance; a sign has the room a plus sign has
  if (/^[xX×]$/.test(shape))
    return width && 1000 * box.width <= MINUS_SHARE * width ? "×" : undefined;
  if (/^[lI|∣]$/.test(shape)) return box.height > 0.8 ? "|" : undefined;
  if (/^[\p{Ll}\p{Lu}]$/u.test(shape)) return /^\p{Script=Greek}$/u.test(shape) ? shape : undefined;
  // the form readers' fonts have
  const usual = USUAL[shape];
  if (usual) return usual;
  // a heavy "<" is as near to "≺"; square brackets differ from "⌈" by one stroke, quotes by a turn
  if (/^[≺≻[\]⌈⌉⌊⌋⎡⎢⎣⎤⎥⎦"“”„‟″‴˝]$/.test(shape)) return undefined;
  return /^[\p{S}\p{P}]$/u.test(shape) && !/^[´`¨˜ˆˇ˘¸˙˚°◦○^~'′’‘]$/.test(shape)
    ? shape
    : undefined;
}
