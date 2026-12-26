// W-2200: accented letters, and others beyond the plain alphabet, whose advance width in the font is
// smaller than the letter drawn. The producer sets the next letter where the drawn one ends, by a
// move or by character spacing, and pdf.js reads that way as a space: "espé cies", "á gua", "aç ão".

import { inkEnd, inkOf } from "./ink.ts";

/** W-2200: the letter's body reaches at least this far past its advance width (em). */
const REACH_MIN_EM = 0.05;
/** W-2200: the rows judged as a letter's body (em): from the baseline to under the accents. */
const BODY_LOW_EM = 0;
const BODY_HIGH_EM = 0.42;
/** W-2200: the same for a capital, whose serifs at the top are its widest part (em). */
const CAPITAL_HIGH_EM = 0.68;
/** W-2200: letters that lean right over their body, by an arm or a caron, and how high (em). */
const TOP_RIGHT = /^[rdltL]\p{M}/u;
const TOP_HIGH_EM = 0.75;
/** W-2200: the next letter of the word starts at most this far after the body's ink (em). */
const NEXT_MAX_EM = 0.1;
/** W-2200: and at most this far before it, or above or under its baseline (em). */
const NEXT_BACK_EM = 0.1;
const LEVEL_EM = 0.05;

/** The bare letters, their accents, and the Latin letters beyond ASCII but for the ligatures. */
const ACCENTED = /^\p{L}\p{M}+$/u;
const LATIN = /^(?=\p{Script=Latin})[\p{Lu}\p{Ll}]$/u;

/** Whether a text is one accented Latin letter, or another beyond the plain alphabet ("ß", "ø"). */
export function isAccented(text: string): boolean {
  if (text.length > 3 || /^[ -~]*$/.test(text)) return false;
  const one = text.normalize("NFC");
  if ([...one].length !== 1) return false;
  return (LATIN.test(one) && one < "\ufb00") || ACCENTED.test(text.normalize("NFD"));
}

/**
 * Where the drawn body of an accented letter ends (em from its origin), when its advance `width`
 * (thousandths of an em) is too small for it. An accent or a stroke that leans over the next
 * letter, as in italics, doesn't count.
 */
export function bodyPastWidth(
  path: ArrayLike<number> | undefined,
  width: number,
  text: string,
): number | undefined {
  const ink = inkOf(path);
  const high = TOP_RIGHT.test(text.normalize("NFD")) ? TOP_HIGH_EM : BODY_HIGH_EM;
  const end = ink && inkEnd(ink, BODY_LOW_EM, high);
  if (!ink || end === undefined || end - width / 1000 < REACH_MIN_EM) return undefined;
  return high === BODY_HIGH_EM && /^\p{Lu}/u.test(text)
    ? inkEnd(ink, BODY_LOW_EM, CAPITAL_HIGH_EM)
    : end;
}

/** W-2200: an accented letter of a too small width, in the order drawn. */
export interface NarrowLetter {
  font: string;
  text: string;
  /** The next glyph goes on in the same word: it starts where the drawn letter ends. */
  joined: boolean;
}

/** Where a glyph's origin lies from that of the one before it, along and across the line (em). */
type Offset = readonly [along: number, across: number] | undefined;

/** Follows the page's glyphs and says for each narrow letter whether the next goes on its word. */
export function narrowLetters() {
  const found: NarrowLetter[] = [];
  let open: { letter: NarrowLetter; end: number } | undefined;
  return {
    found,
    /** `end` is the glyph's own `bodyPastWidth`. */
    show(font: string, text: string, end: number | undefined, offset: () => Offset): void {
      if (open && text.trim()) {
        const at = offset();
        const gap = at ? at[0] - open.end : Number.POSITIVE_INFINITY;
        open.letter.joined =
          gap <= NEXT_MAX_EM && gap >= -NEXT_BACK_EM && Math.abs(at?.[1] ?? 1) <= LEVEL_EM;
      }
      open = undefined;
      if (end === undefined) return;
      open = { letter: { font, text, joined: false }, end };
      found.push(open.letter);
    },
  };
}

export interface Item {
  str: string;
  transform: number[];
  width: number;
  fontName: string;
  hasEOL?: boolean;
}

/**
 * W-2200: the items without the spaces read after narrow letters inside words. The narrow letters
 * of a font stand in its items in the order drawn; when they don't, the font's are left alone. A
 * letter that ends its item is widened to the start of the next, so no later stage reads the gap.
 */
export function closeNarrowLetters<T extends Item>(
  items: T[],
  found: readonly NarrowLetter[],
): T[] {
  if (!found.some((l) => l.joined)) return items;
  const fonts = new Map<string, { texts: Set<string>; letters: NarrowLetter[]; at: number }>();
  for (const letter of found) {
    const font = fonts.get(letter.font) ?? { texts: new Set(), letters: [], at: 0 };
    fonts.set(letter.font, font);
    font.texts.add(letter.text);
    font.letters.push(letter);
  }
  for (const [id, { texts, letters }] of fonts) {
    let read = "";
    for (const e of items)
      if (e.fontName === id) for (const c of e.str) if (texts.has(c)) read += c;
    if (read !== letters.map((l) => l.text).join("")) fonts.delete(id);
  }
  if (!fonts.size) return items;
  const out: T[] = [];
  /** The last item, when its last letter's word goes on in the next. */
  let last: { at: number; space: number } | undefined;
  for (const e of items) {
    const blank = !e.str.trim();
    if (last && blank && !e.hasEOL) {
      if (e.str && last.space < 0) last.space = out.length;
      out.push(e);
      continue;
    }
    if (last && !blank) {
      const { at, space } = last;
      const prev = out[at] as T;
      const [a = 1, b = 0, , , x = 0, y = 0] = prev.transform;
      const [, , , , nx = 0, ny = 0] = e.transform;
      const along = ((nx - x) * a + (ny - y) * b) / (Math.hypot(a, b) || 1);
      if (along > prev.width) out[at] = { ...prev, width: along };
      if (space >= 0) out[space] = { ...(out[space] as T), str: "", width: 0 };
    }
    last = undefined;
    const font = fonts.get(e.fontName);
    if (!font || blank) {
      out.push(e);
      continue;
    }
    let str = "";
    let joined = false;
    let gap = "";
    for (const c of e.str) {
      if (joined && !c.trim()) {
        gap += c;
        continue;
      }
      joined = font.texts.has(c) && (font.letters[font.at++] as NarrowLetter).joined;
      str += c;
      gap = "";
    }
    // a space at the item's end belongs to the gap too when the word goes on
    if (joined && !e.hasEOL) last = { at: out.length, space: -1 };
    else str += gap;
    out.push(str === e.str ? e : { ...e, str });
  }
  return out;
}
