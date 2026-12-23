// W-1790: a negation slash drawn over a relation sign (TeX's \not, the slash of \notin) is a
// glyph of its own, so the text layer holds the sign and a slash beside it: "∈/", "/=", or a
// combining long solidus (U+0338) before the sign, where it would join the character before.
// Where the slash's middle lies on the first glyph of an item whose first character Unicode
// composes with U+0338 into one character, the two become that character: "≠", "∉", "≢".

import type { RawItem } from "../types.ts";

const SLASH = /^\s*(?:\/|\u0338)\s*$/u;
/** W-1790: the slash and the sign share a baseline within this (em of the slash's size). */
export const NEGATION_BASELINE_EM = 0.25;
/** W-1790: the sign's size is within this ratio of the slash's, either way. */
export const NEGATION_SIZE_RATIO = 1.4;
/** W-1790: a slash of no width (TeX's \not) may start this far (em) before its sign. */
export const NEGATION_LEAD_EM = 0.1;

/** The one character Unicode composes `c` and the long solidus overlay into, or undefined. */
export function negated(c: string): string | undefined {
  const n = `${c}̸`.normalize("NFC");
  return [...n].length === 1 && n !== c ? n : undefined;
}

/**
 * W-1790: composes each negation slash with the sign under it and returns the items left (the
 * signs changed in place). A sign is under a slash when the slash's middle falls on the first
 * glyph of the sign's item (its width shared evenly among its characters); a slash over no
 * such sign, or over two, stays.
 */
export function composeNegations(items: RawItem[]): RawItem[] {
  const slashes = items.filter((e) => e.angle === 0 && e.size > 0 && SLASH.test(e.text));
  if (!slashes.length) return items;
  const taken = new Set<RawItem>();
  for (const s of slashes) {
    const cx = s.x + s.width / 2;
    const under = items.filter((r) => {
      if (r === s || taken.has(r) || r.angle !== 0 || r.size <= 0 || r.dir !== "ltr") return false;
      if (r.text.trimStart() !== r.text) return false;
      const first = [...r.text][0];
      if (!first || !negated(first)) return false;
      if (Math.max(r.size / s.size, s.size / r.size) > NEGATION_SIZE_RATIO) return false;
      if (Math.abs(r.baseline - s.baseline) > NEGATION_BASELINE_EM * s.size) return false;
      const glyph = r.width / [...r.text].length;
      return r.x - NEGATION_LEAD_EM * s.size <= cx && cx < r.x + glyph;
    });
    if (under.length !== 1) continue;
    const r = under[0] as RawItem;
    const first = [...r.text][0] as string;
    r.text = `${negated(first)}${r.text.slice(first.length)}`;
    taken.add(s);
  }
  return taken.size ? items.filter((e) => !taken.has(e)) : items;
}

/**
 * W-1791: a maths font's wide accents (a tilde or hat stretched over its base) that a TeX
 * engine maps to the spacing accent and a variation selector naming the size (U+FE01 to
 * U+FE0D): "˜︁", "ˆ︂". No standard variant of a spacing accent uses a selector; it goes, so the
 * accent reads as itself and W-116 sets it on its letter.
 */
export function dropSizeVariants(items: RawItem[]): RawItem[] {
  for (const e of items)
    if (SIZE_VARIANT.test(e.text)) e.text = e.text.replace(SIZE_VARIANT_ALL, "$1");
  return items;
}

/** A spacing accent (the modifier letters ˆ ˇ ˉ included) and a size selector after it. */
const SIZE_VARIANT = /[\p{Sk}\u02C6\u02C7\u02C9][\uFE01-\uFE0D]/u;
const SIZE_VARIANT_ALL = /([\p{Sk}\u02C6\u02C7\u02C9])[\uFE01-\uFE0D]+/gu;
