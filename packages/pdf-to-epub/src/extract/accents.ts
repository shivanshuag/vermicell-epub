// W-2077: accents that a PDF sets as signs of their own after the letter, moved back over it.

import { ACCENTS } from "../stages/s2-characters.ts";

/** W-2077: an accent drawn back over the letter before it, in the order of the page's glyphs. */
export interface BackAccent {
  accent: string;
  letter: string;
  /** The glyph after it starts a new word (a space, or a gap as wide as one). */
  spaced: boolean;
}

/** W-2077: an accent starts at least this far (em) before its letter's end, and at most this. */
const BACK_MIN_EM = 0.15;
const BACK_MAX_EM = 1;
/** W-2077: an accent stands on its letter's baseline, or is raised for a capital (em). */
const RAISED_MAX_EM = 0.45;
const LOWERED_MAX_EM = 0.1;
/** W-2077: a gap after the letter that is a word space (em); pdf.js takes the way back for one. */
const WORD_GAP_EM = 0.16;

const LETTER = /^\p{L}$/u;

/** The letter an accent makes with `letter`, when Unicode has one. */
function accented(letter: string, accent: string): string | undefined {
  const mark = Object.hasOwn(ACCENTS, accent) ? ACCENTS[accent] : undefined;
  if (!mark || !LETTER.test(letter)) return undefined;
  // the accents over an "i" or a "j" are set on the dotless letter
  const c = ((letter === "ı" ? "i" : letter) + mark).normalize("NFC");
  return [...c].length === 1 ? c : undefined;
}

/** Where a glyph starts from the end of the one before it, along and across the line (em). */
type Offset = readonly [along: number, across: number] | undefined;

/**
 * Follows the page's glyphs in the order drawn and collects the accents drawn back over the
 * letter before them. `offset` is asked only where an accent follows a letter.
 */
export function backAccents() {
  const found: BackAccent[] = [];
  let before = "";
  let open: { accent: BackAccent; along: number; width: number } | undefined;
  return {
    found,
    show(text: string, width: number, offset: () => Offset): void {
      if (open) {
        const next = offset();
        // from the letter's end, not from the accent's
        const gap = next ? open.along + open.width + next[0] : Number.POSITIVE_INFINITY;
        open.accent.spaced = !text.trim() || gap >= WORD_GAP_EM || gap < -BACK_MIN_EM;
        found.push(open.accent);
        open = undefined;
      } else if (accented(before, text)) {
        const at = offset();
        if (
          at &&
          at[0] <= -BACK_MIN_EM &&
          at[0] >= -BACK_MAX_EM &&
          at[1] <= RAISED_MAX_EM &&
          at[1] >= -LOWERED_MAX_EM
        )
          open = {
            accent: { accent: text, letter: before, spaced: true },
            along: at[0],
            width: width / 1000,
          };
      }
      before = [...text].at(-1) ?? "";
    },
    end(): void {
      if (open) found.push(open.accent);
      open = undefined;
    },
  };
}

interface Item {
  str: string;
  transform: number[];
  width: number;
  fontName?: string;
}

/** How far `item` starts from the start of `from`, along the way `from` is written. */
function along(from: Item, item: Item): number {
  const [a = 1, b = 0, , , x = 0, y = 0] = from.transform;
  const [, , , , x1 = 0, y1 = 0] = item.transform;
  return ((x1 - x) * a + (y1 - y) * b) / (Math.hypot(a, b) || 1);
}

/** `item`'s place moved to `at` from the start of `from`, along the way `from` is written. */
function placedAlong(from: Item, item: Item, at: number): number[] {
  const [a = 1, b = 0, , , x = 0, y = 0] = from.transform;
  const one = at / (Math.hypot(a, b) || 1);
  return [...item.transform.slice(0, 4), x + a * one, y + b * one];
}

/**
 * W-2077: an item that starts with an accent drawn back over the last letter of the item before
 * it gives it to that letter: "Scho" + "¨ n" is "Schö" + "n". pdf.js starts an item at each
 * step back, and takes the way on from the accent for a space. The page's own order of glyphs
 * (`found`) says which accents these are and whether a word ends there.
 */
export function accentsToLetters<T extends Item>(items: T[], found: readonly BackAccent[]): T[] {
  if (!found.length) return items;
  const out = [...items];
  let k = 0;
  for (let i = 1; i < out.length && k < found.length; i++) {
    const item = out[i] as T;
    const [accent, ...rest] = [...item.str];
    if (!accent || !Object.hasOwn(ACCENTS, accent)) continue;
    const text = rest.join("");
    let p = i - 1;
    while (p > 0 && !(out[p] as T).str) p--;
    const prev = out[p] as T;
    // one letter and its accent, as a formula sets them, is S3's (W-12)
    if ([...prev.str].length < 2 && !text) continue;
    const letter = [...prev.str].at(-1) ?? "";
    const at = found.findIndex((f, j) => j >= k && f.accent === accent && f.letter === letter);
    const whole = accented(letter, accent);
    const start = along(prev, item);
    const end = prev.width;
    if (at < 0 || !whole || start >= end) continue;
    k = at + 1;
    const spaced = (found[at] as BackAccent).spaced;
    out[p] = { ...prev, str: prev.str.slice(0, -letter.length) + whole };
    const transform = placedAlong(prev, item, Math.min(end, start + item.width));
    out[i] = {
      ...item,
      str: spaced ? text : text.trimStart(),
      transform,
      width: Math.max(0, start + item.width - end),
    };
    // W-2205: pdf.js starts the space after an accent at the accent's end, inside a wider letter
    const space = out[i + 1];
    if (!space || text.trim() || space.str.trim()) continue;
    const from = along(prev, space);
    if (from > start && from < end)
      out[i + 1] = {
        ...space,
        transform: placedAlong(prev, space, end),
        width: Math.max(0, from + space.width - end),
      };
  }
  return out;
}

/** W-2203: how far (em) an accent's middle may stand beyond the letter drawn under it. */
const OVER_EM = 0.05;

/**
 * W-2203: follows the page's glyphs as `backAccents` does and collects the accents drawn before
 * their letter: the letter after one starts left of the accent's middle and ends right of it.
 * `spaced` says whether the letter starts a word.
 */
export function foreAccents() {
  const found: BackAccent[] = [];
  let before = "";
  /** The accent just shown, and where it ends from the end of the glyph before it (em). */
  let open: { accent: string; width: number; end: number } | undefined;
  return {
    found,
    show(text: string, width: number, offset: () => Offset): void {
      const last = open;
      open = undefined;
      const wide = width / 1000;
      if (last && accented(text, last.accent)) {
        const at = offset();
        const middle = at && -last.width / 2 - at[0];
        if (
          at &&
          middle !== undefined &&
          at[0] < 0 &&
          middle >= -OVER_EM &&
          middle <= wide + OVER_EM &&
          at[1] <= LOWERED_MAX_EM &&
          at[1] >= -RAISED_MAX_EM
        )
          found.push({
            accent: last.accent,
            letter: text,
            spaced: !before.trim() || last.end + at[0] >= WORD_GAP_EM,
          });
      }
      if (Object.hasOwn(ACCENTS, text)) {
        const at = offset();
        open = { accent: text, width: wide, end: at ? at[0] + wide : Number.POSITIVE_INFINITY };
      } else before = text;
    },
  };
}

/**
 * W-2203: an item that ends with an accent drawn over the first letter of the item after it gives
 * it to that letter: "NI ˜" + "NO" is "NI" + "ÑO". pdf.js ends an item at the step back, and may
 * take the accent's raise for a space.
 */
export function accentsToNext<T extends Item>(items: T[], found: readonly BackAccent[]): T[] {
  if (!found.length) return items;
  const out = [...items];
  let k = 0;
  for (let i = 0; i + 1 < out.length && k < found.length; i++) {
    const item = out[i] as T;
    const accent = [...item.str.trimEnd()].at(-1) ?? "";
    if (!Object.hasOwn(ACCENTS, accent)) continue;
    let n = i + 1;
    while (n + 1 < out.length && !(out[n] as T).str.trim()) n++;
    const next = out[n] as T;
    const [letter = "", ...rest] = [...next.str];
    const at = found.findIndex((f, j) => j >= k && f.accent === accent && f.letter === letter);
    const whole = accented(letter, accent);
    const start = along(item, next);
    // a letter of another font may be a sign of a formula, which its font tells later
    if (at < 0 || !whole || start >= item.width || next.fontName !== item.fontName) continue;
    k = at + 1;
    const text = item.str.trimEnd().slice(0, -accent.length);
    const { spaced } = found[at] as BackAccent;
    // a letter that stands alone under its accent, as a formula sets it, is S3's (W-12)
    if (spaced && !rest.length) continue;
    out[i] = {
      ...item,
      str: spaced ? text : text.trimEnd(),
      width: Math.max(0, start),
    };
    for (let q = i + 1; q < n; q++) out[q] = { ...(out[q] as T), str: "", width: 0 };
    out[n] = { ...next, str: whole + rest.join("") };
  }
  return out;
}
