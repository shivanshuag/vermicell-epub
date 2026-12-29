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

/** A glyph pdf.js puts no character of in an item: white space, an invisible format mark. */
const INVISIBLE = /^[\s\p{Cf}]*$/u;
/** The signs pdf.js's bidi step takes out of a string that has a right-to-left letter. */
const BIDI_DROPS = /^[<>]$/u;

function streamOf(glyphs: string[], dropInvisible = false): Stream {
  let text = "";
  const glyph: number[] = [];
  const multi = new Set<number>();
  glyphs.forEach((g, i) => {
    const n = pdfjsNormalize(g);
    const s = dropInvisible && INVISIBLE.test(n) ? "" : n.replace(/\s/gu, "");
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

/** W-1181: one glyph of the page, with the text its glyph name gives when pdf.js misread it. */
export interface NamedGlyph {
  /** W-1510, W-1540: original PDF slot for a capital or delimiter, before the ToUnicode mapping. */
  originalCharCode?: number;
  /** W-1740: its character code, in a composite TrueType font. */
  code?: number;
  /** pdf.js's string for the glyph. */
  text: string;
  /** The font the glyph was drawn with (pdf.js's font id, as text items name it). */
  font: string;
  /** The glyph name's text, to use in place of `text`. */
  named?: string;
  /** W-2202: `named` is an accented letter read from the glyph's outline. */
  outline?: boolean;
  /** W-1743: `named` is an Arabic mark, which belongs to the letter drawn before it. */
  mark?: boolean;
  /** The first glyph drawn after the text position was set (a new line, or a move in one). */
  moved?: boolean;
  /** W-1740: the same, but it stands where the glyph before it ended, or a word space on. */
  near?: boolean;
  /** W-2306: a glyph the file calls a space, though it draws something. */
  inked?: boolean;
  /** W-2306: a gap as wide as a word space stands before it, next to an inked glyph. */
  apart?: boolean;
}

/** W-2306: the glyphs an item was drawn with, the invisible ones read into its ends included. */
export interface ItemPlace {
  lead: number;
  first: number;
  last: number;
  tail: number;
  /** A white item after it gave it its width. */
  closed?: boolean;
}

/**
 * W-1181: `items` (pdf.js's text items, in drawing order) with each glyph that has a `named`
 * text given that text. An item's visual text (pdf.js's result reordered back, as W-142 does)
 * is found in the glyph stream, all of it drawn in the item's font; the glyphs it covers become
 * units (a named glyph's text is one unit, as is a right-to-left multi-letter glyph), and the
 * units are put in reading order again, so a name's letters keep their own order and the item
 * takes the direction its new text reads in. A named glyph pdf.js put no character of in the
 * item (it read it as white space or an invisible mark) is found between the item's glyphs, or
 * next to its first or last one, and takes the place of the space pdf.js put there, if any.
 * Items that cannot be matched exactly are left as they are. Returns the same array when
 * nothing changed; `done` gets the indexes of the items it rebuilt, `used` those of the
 * invisible glyphs it read into an item.
 */
export function renameByGlyphs<
  T extends {
    str: string;
    dir: string;
    fontName: string;
    hasEOL?: boolean;
  },
>(
  items: T[],
  glyphs: NamedGlyph[],
  done?: Set<number>,
  used = new Set<number>(),
  places?: Map<number, ItemPlace>,
): T[] {
  // The strings pdf.js gave the named glyphs, per font: an item with none is not looked at,
  // unless the font has a named glyph pdf.js leaves out of its items.
  const misread = new Map<string, Set<string>>();
  // W-1740: the same for the glyphs read from their fonts' tables, whatever font an item names:
  // a word processor draws a line's points and Latin with a second font, and pdf.js puts both
  // in one item under the first glyph's font.
  const coded = new Set<string>();
  const signs = new Set<string>();
  const hidden = new Set<string>();
  for (const g of glyphs) {
    if (g.named === undefined) continue;
    let set = misread.get(g.font);
    if (!set) {
      set = new Set();
      misread.set(g.font, set);
    }
    const text = pdfjsNormalize(g.text);
    if (g.text === "\u00ad" && g.named === "-") signs.add(g.font);
    else if (g.code !== undefined) coded.add(text);
    if (INVISIBLE.test(text) || (g.mark && BIDI_DROPS.test(text))) hidden.add(g.font);
    else set.add(text);
  }
  if (!misread.size) return items;
  const s = streamOf(
    glyphs.map((g) => g.text),
    true,
  );
  let cursor = 0;
  let changed = false;
  // W-1743: one letter with a mark and one without are the same item to pdf.js when it drops the
  // mark, so every item is followed through the stream.
  // W-2076: so is it where a font draws one text both rightly and wrongly named (a comma, and a
  // hyphen the font calls a comma): a "," alone in its item says nothing of which it is.
  // W-2202: and so where letters were read from outlines, which a file may call white space.
  const inStep =
    glyphs.some((g) => g.mark || g.outline || g.inked) ||
    glyphs.some((g) => g.named === undefined && !!misread.get(g.font)?.has(g.text));
  // Two items never take the same invisible glyph: `used` holds those already read into one.
  // pdf.js gives a white glyph after an item's last one an item of its own (" "): when the
  // item before (`at`) took that glyph's name, the space is gone and its width is that item's.
  let owed: { at: number; spaces: number } | undefined;
  const out: T[] = [];
  items.forEach((item, i) => {
    const blank = !item.str.trim();
    const before = owed ? (out[owed.at] as T) : undefined;
    if (owed && before && blank && item.str && before.fontName === item.fontName) {
      if (item.str.length <= owed.spaces) {
        owed.spaces -= item.str.length;
        done?.add(i);
        changed = true;
        out.push({ ...item, str: "" });
        const w = (item as { width?: unknown }).width;
        const v = (before as { width?: unknown }).width;
        if (typeof w === "number" && typeof v === "number")
          out[owed.at] = { ...before, width: v + w };
        const place = places?.get(owed.at);
        if (place) place.closed = true;
        return;
      }
    }
    if (!blank) owed = undefined;
    out.push(item);
    const set = misread.get(item.fontName);
    const has = (texts: Set<string>) => [...texts].some((t) => t && item.str.includes(t));
    if (!inStep && !(set && (hidden.has(item.fontName) || has(set))) && !has(coded)) return;
    const fallback = coded.size ? "table" : signs.has(item.fontName) ? "bar" : false;
    const r = renamed(item, glyphs, s, cursor, used, fallback, items[i + 1]?.str);
    if (!r) return;
    places?.set(i, r.place);
    if (!r.named) {
      if (inStep) cursor = r.end;
      return;
    }
    cursor = r.end;
    done?.add(i);
    if (r.spaces) owed = { at: i, spaces: r.spaces };
    if (r.text === item.str && r.dir === item.dir) return;
    changed = true;
    out[i] = { ...item, str: r.text, dir: r.dir };
  });
  return changed ? out : items;
}

/** W-1181: one item's text with its named glyphs read from their names, or undefined. */
function renamed(
  item: { str: string; fontName: string; hasEOL?: boolean },
  glyphs: NamedGlyph[],
  s: Stream,
  from: number,
  used: Set<number>,
  fallback: false | "table" | "bar",
  following?: string,
):
  | { text: string; dir: string; end: number; spaces: number; named: boolean; place: ItemPlace }
  | undefined {
  const visual = bidiUnits(item.str.split("")).units;
  if (visual.join("").length !== item.str.length) return undefined;
  if (bidiUnits(visual).units.join("") !== item.str) return undefined;
  const plain = visual.filter((c) => !SPACE.test(c)).join("");
  if (!plain) return undefined;
  const ownBar = (g: NamedGlyph | undefined) =>
    g?.font === item.fontName && g.text === "\u00ad" && g.named === "-";
  const fits = (at: number) => {
    const end = at + plain.length;
    // A glyph cut by the match's edge is a different text that happens to share letters.
    if (at > 0 && s.glyph[at - 1] === s.glyph[at]) return false;
    if (end < s.text.length && s.glyph[end] === s.glyph[end - 1]) return false;
    for (let k = at; k < end; k++) {
      const g = glyphs[s.glyph[k] as number];
      if (g?.font !== item.fontName && !mixed) return false;
      if (k === at && g?.font !== item.fontName) return false;
      if (g?.mark && used.has(s.glyph[k] as number)) return false;
    }
    // W-2076: a degree sign in another face can share an item with a signed number.
    // Only cross fonts for a dropped bar strictly inside this matching run.
    if (mixed === "bar") {
      const last = s.glyph[end - 1] as number;
      for (let j = (s.glyph[at] as number) + 1; j < last; j++) {
        if (ownBar(glyphs[j])) return true;
      }
      return false;
    }
    return true;
  };
  const find = (start: number) => {
    for (let at = s.text.indexOf(plain, start); at >= 0; at = s.text.indexOf(plain, at + 1)) {
      if (fits(at)) return at;
    }
    return -1;
  };
  // W-1740: an item of two fonts is only looked for when no run of its own font matches.
  let mixed: typeof fallback = false;
  let at = find(from);
  if (at < 0 && from > 0) at = find(0);
  if (at < 0 && fallback) {
    mixed = fallback;
    at = find(from);
    if (at < 0 && from > 0) at = find(0);
  }
  if (at < 0) return undefined;
  const end = at + plain.length;
  const isNamed = (g: number) =>
    glyphs[g]?.named !== undefined &&
    (mixed === "table" || glyphs[g]?.font === item.fontName) &&
    !used.has(g);
  const invisible = (g: number) => INVISIBLE.test(pdfjsNormalize(glyphs[g]?.text ?? ""));
  // Named invisible glyphs drawn just before the item's first glyph, with only invisible glyphs
  // between (a word's start: white space before it is the space before the word), and just
  // after its last, with none between (a word space after the item ends its word). Never across
  // a move of the text position: glyphs drawn after one start another line or run, unless they
  // go on where the last glyph ended (some PDFs place every letter of a line). An earlier item
  // takes those just after it first.
  const first = s.glyph[at] as number;
  const lastGlyph = s.glyph[end - 1] as number;
  const moved = (g: number) =>
    (glyphs[g]?.moved === true && !glyphs[g]?.near) || glyphs[g]?.apart === true;
  let lead = first;
  while (lead > 0 && !moved(lead) && invisible(lead - 1) && !used.has(lead - 1)) lead--;
  while (lead < first && !isNamed(lead)) lead++;
  let tail = lastGlyph;
  // W-1743: a mark is its letter's, moved over it or not, and `<` or `>` when it is no item.
  const next = (g: number) =>
    glyphs[g]?.mark
      ? invisible(g) || (BIDI_DROPS.test(glyphs[g].text) && following !== glyphs[g].text)
      : g < glyphs.length && !moved(g) && invisible(g);
  while (next(tail + 1) && isNamed(tail + 1)) tail++;
  const place = { lead, first, last: lastGlyph, tail };
  let named = false;
  for (let g = lead; g <= tail && !named; g++) named = isNamed(g);
  if (!named) return { text: item.str, dir: "", end, spaces: 0, named, place };
  // The glyphs from `a` to `b` (not included), all invisible: their names, and a space for each
  // run of unnamed white glyphs; or `run` (pdf.js's spaces there) when none is named.
  const between = (a: number, b: number, run: string[]): string[] => {
    let any = false;
    for (let g = a; g < b && !any; g++) any = isNamed(g);
    if (!any) return run;
    const out: string[] = [];
    let space = false;
    for (let g = a; g < b; g++) {
      if (glyphs[g]?.apart && !space) out.push(" ");
      if (isNamed(g)) {
        out.push(glyphs[g]?.named as string);
        used.add(g);
        space = false;
      } else if (!space && SPACE.test(glyphs[g]?.text ?? "")) {
        out.push(" ");
        space = true;
      }
    }
    if (glyphs[b]?.apart && !space) out.push(" ");
    return out;
  };
  // The glyphs from `a` to `b` (not included) pdf.js read as white space.
  const whites = (a: number, b: number) => {
    let n = 0;
    for (let g = a; g < b; g++) if (SPACE.test(glyphs[g]?.text ?? "")) n++;
    return n;
  };
  const units: string[] = [];
  let k = at;
  let prev = -1;
  let run: string[] = [];
  for (const c of visual) {
    if (SPACE.test(c)) {
      run.push(c);
      continue;
    }
    const g = s.glyph[k++] as number;
    const name = glyphs[g]?.named;
    // W-2202: white space that was part of the renamed glyph's own text went with it
    const ended = glyphs[prev];
    if (g !== prev && ended?.outline && isNamed(prev) && /\S\s+$/u.test(ended.text)) run.shift();
    // pdf.js's spaces before the first glyph are the white glyphs before it, if any.
    if (prev < 0) units.push(...run.slice(whites(lead, first)), ...between(lead, first, []));
    else if (g !== prev) units.push(...between(prev + 1, g, run));
    else units.push(...run);
    if (g === prev && !run.length && (name !== undefined || s.multi.has(g))) {
      if (name === undefined) units[units.length - 1] += c;
    } else units.push(name ?? c);
    run = [];
    prev = g;
  }
  // The same after the last glyph; the white glyphs pdf.js gave no space here gave it an item
  // of its own after this one (`spaces`), unless a true word space follows them, which that
  // item stands for as well.
  const after = whites(lastGlyph + 1, tail + 1);
  units.push(...between(lastGlyph + 1, tail + 1, []), ...run.slice(after));
  let space = false;
  for (let g = tail + 1; g < glyphs.length && invisible(g) && !space; g++) {
    space = SPACE.test(glyphs[g]?.text ?? "");
  }
  const bidi = bidiUnits(units);
  const text = bidi.units.join("");
  const spaces = space ? 0 : Math.max(0, after - run.length);
  return { text, dir: bidi.ltr ? "ltr" : "rtl", end, spaces, named, place };
}

/** W-1740: the letters and signs named for glyphs pdf.js read as white space, in no item. */
export const unplacedNames = (glyphs: NamedGlyph[], used: ReadonlySet<number>): string[] =>
  glyphs.flatMap((g, i) =>
    g.code !== undefined &&
    g.named !== undefined &&
    !g.mark &&
    !used.has(i) &&
    INVISIBLE.test(pdfjsNormalize(g.text)) &&
    /[\p{L}\p{N}]/u.test(g.named)
      ? [g.named]
      : [],
  );
