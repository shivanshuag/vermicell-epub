// W-142 (WP-L2): right-to-left text items rebuilt from their glyphs. pdf.js reverses each
// right-to-left chunk character by character, so a glyph mapped to two or more letters (lam-alef,
// lam-meem, "في") comes out with its letters swapped. The page's operator list still has every
// glyph's string in drawing order; an item whose visual text is found there is reordered again
// with each glyph as one unit. Items that cannot be matched exactly are left as pdf.js gave them.

import { bidiUnits } from "./bidi.ts";

/** pdf.js's normalizeUnicode (applied to the joined chunk before its bidi step). */
const PDFJS_NORMALIZE =
  /([ µ;ຳ -  Ωﬀ-ﬄﬆﬠ-זּטּ-לּמּנּסּףּפּצּ-ﮡﮤ-ﮩﮮ-ﮱﯓ-ﯜﯞ-ﯧﯪ-ﯸﯼﯽﰀ-ﱝﱤ-ﳱﳵ-ﴽﶈﷴﷺﷻﹱﹷﹹﹻﹽ]+)|(ﬅ+)/gu;
export const pdfjsNormalize = (s: string): string =>
  s.replace(PDFJS_NORMALIZE, (_, p1: string | undefined, p2: string) =>
    p1 ? p1.normalize("NFKC") : "ſt".repeat(p2.length),
  );

const RTL_LETTER = /[֐-ࣿיִ-﷿ﹰ-﻿]/u;
const SPACE = /\s/u;

/** A glyph whose string is two or more non-space characters, one of them right to left. */
export const isRtlMultiGlyph = (g: string): boolean =>
  RTL_LETTER.test(g) && g.replace(/\s/gu, "").length >= 2;

interface Stream {
  /** The page's glyph strings joined, white space left out. */
  text: string;
  /** For each UTF-16 code unit of `text`, the glyph it came from. */
  glyph: number[];
  /** Glyphs with two or more characters. */
  multi: Set<number>;
}

function streamOf(glyphs: string[]): Stream {
  let text = "";
  const glyph: number[] = [];
  const multi = new Set<number>();
  glyphs.forEach((g, i) => {
    const s = pdfjsNormalize(g).replace(/\s/gu, "");
    if (s.length >= 2 && isRtlMultiGlyph(s)) multi.add(i);
    text += s;
    for (let k = 0; k < s.length; k++) glyph.push(i);
  });
  return { text, glyph, multi };
}

/**
 * The logical text of one right-to-left item `str` (pdf.js's result), rebuilt from the glyph
 * stream, or undefined when it cannot be matched or has no multi-letter glyph. `from` is where
 * to start looking; the match's end is returned so the next item starts there.
 */
function rebuild(str: string, s: Stream, from: number): { text: string; end: number } | undefined {
  const chars = str.split("");
  // pdf.js's bidi undoes itself on these runs: its result reordered again is the visual text.
  const visual = bidiUnits(chars).units;
  if (visual.join("").length !== str.length) return undefined;
  if (bidiUnits(visual).units.join("") !== str) return undefined;
  const plain = visual.filter((c) => !SPACE.test(c)).join("");
  if (!plain) return undefined;
  let at = s.text.indexOf(plain, from);
  if (at < 0) at = s.text.indexOf(plain);
  if (at < 0) return undefined;
  const end = at + plain.length;
  // A glyph cut by the match's edge is a different text that happens to share letters.
  if (at > 0 && s.glyph[at - 1] === s.glyph[at]) return undefined;
  if (end < s.text.length && s.glyph[end] === s.glyph[end - 1]) return undefined;
  let hasMulti = false;
  for (let k = at; k < end; k++) if (s.multi.has(s.glyph[k] as number)) hasMulti = true;
  if (!hasMulti) return { text: str, end };
  // Group the visual characters into glyph units; spaces stay units of their own.
  const units: string[] = [];
  let k = at;
  let last = -1;
  for (const c of visual) {
    if (SPACE.test(c)) {
      units.push(c);
      last = -1;
      continue;
    }
    const g = s.glyph[k++] as number;
    if (g === last && s.multi.has(g)) units[units.length - 1] += c;
    else units.push(c);
    last = g;
  }
  return { text: bidiUnits(units).units.join(""), end };
}

/**
 * W-142: `items` (pdf.js's text items, in drawing order) with each right-to-left item that
 * holds a multi-letter glyph reordered by glyphs. `glyphs` are the page's glyph strings from its
 * operator list, in drawing order. Returns the same array when nothing changed.
 */
export function reorderByGlyphs<T extends { str: string; dir: string }>(
  items: T[],
  glyphs: string[],
): T[] {
  if (!glyphs.some(isRtlMultiGlyph)) return items;
  const s = streamOf(glyphs);
  let cursor = 0;
  let changed = false;
  const out = items.map((item) => {
    if (item.dir !== "rtl" || !RTL_LETTER.test(item.str)) return item;
    const r = rebuild(item.str, s, cursor);
    if (!r) return item;
    cursor = r.end;
    if (r.text === item.str) return item;
    changed = true;
    return { ...item, str: r.text };
  });
  return changed ? out : items;
}
