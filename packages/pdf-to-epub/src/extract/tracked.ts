// W-760 (WP-AL): tracked-out letters take the glyph stream's word spaces.
//
// A line set with wide tracking (a character spacing of a tenth of an em or more, common in
// display capitals and small caps) comes out of pdf.js with a space after every letter, its own
// word spaces folded in among them ("B u i l d i n g t h e S o c i a l"), or with a space where a
// kern widens one tracked gap a little ("THE CRAF TING OF THE", "D E EPÍLOGO"). The glyphs the
// page draws say which spaces are words: a space glyph, or a pen move of a word space or more.
// Letters never change, and no space is added: only spaces the glyph stream does not have go.

import { SPACE_MIN_EM } from "../constants.ts";

/** One glyph or a pen move, as pdf.js's operator list gives a text-showing operation. */
export type GlyphOrMove = number | { unicode?: string; isSpace?: boolean } | null | undefined;

/** W-760: what one text-showing operation drew, and whether it was set with tracking. */
export interface Drawn {
  text: string;
  /** Character spacing of at least TRACKING_MIN_EM was in force. */
  tracked: boolean;
  /** W-1550: a pair, or two gaps around a digit or dash, set by character spacing. */
  widePair?: boolean;
  tightPair?: boolean;
  font?: string;
}

/** W-760: character spacing, in ems of the font size, that makes a line tracked out. */
export const TRACKING_MIN_EM = 0.05;
const MIN_WIDE_PAIRS = 2;
/** W-2332: gaps between letters an operation set apart by pen moves alone must have. */
const MOVED_MIN_GAPS = 3;
const LETTER = /^\p{L}/u;
const PAIR_WORD_EM = 2 * TRACKING_MIN_EM;

/**
 * What one text-showing operation draws, with character spacing `tcEm` (ems) in force. The gap
 * after each letter is the character spacing plus the pen moves (TJ numbers, in thousandths of
 * an em) before the next. The operation's letter gap is the lower quartile of its gaps, or the
 * character spacing if less; a space goes where it draws a space glyph or a gap is SPACE_MIN_EM
 * or more wider than its letter gap.
 * It is tracked when its letter gap is TRACKING_MIN_EM or more. *(Changed in WP-AL: a line can
 * set a wide character spacing and pull its letters back together with TJ kerns, so that only
 * its word gaps are wide; neither the character spacing nor the moves alone say which is which.)*
 */
export function drawnOp(glyphs: readonly GlyphOrMove[], tcEm = 0): Drawn {
  type Piece = { text: string; space: boolean; gap: number };
  const pieces: Piece[] = [];
  for (const g of glyphs) {
    const last = pieces.at(-1);
    if (typeof g === "number") {
      if (last) last.gap -= g / 1000;
    } else if (g) {
      const u = g.unicode ?? "";
      const space = !!g.isSpace || /^\s+$/u.test(u);
      pieces.push({ text: space ? " " : u, space, gap: tcEm });
    }
  }
  // Gaps between two letters (not at a space glyph, not after the last piece).
  const gaps: number[] = [];
  let letterPairs = 0;
  for (let i = 0; i + 1 < pieces.length; i++) {
    const a = pieces[i] as Piece;
    const b = pieces[i + 1] as Piece;
    if (a.space || b.space) continue;
    gaps.push(a.gap);
    if (LETTER.test(a.text) && LETTER.test(b.text)) letterPairs++;
  }
  const sorted = [...gaps].sort((x, y) => x - y);
  const quartile = sorted.length ? (sorted[Math.floor((sorted.length - 1) / 4)] as number) : tcEm;
  const letterGap = movedGap(gaps.length, letterPairs, quartile)
    ? quartile
    : Math.min(quartile, tcEm);
  let s = "";
  pieces.forEach((p, i) => {
    s += p.text;
    if (!p.space && i + 1 < pieces.length && p.gap - letterGap >= SPACE_MIN_EM) s += " ";
  });
  const pair =
    tcEm >= PAIR_WORD_EM &&
    ((glyphs.length === 2 && gaps.length === 1) ||
      (glyphs.length === 3 &&
        gaps.length === 2 &&
        /^[\p{Nd}\p{Pd}]$/u.test(pieces[1]?.text ?? "")));
  return {
    ...(pair ? { widePair: true } : {}),
    ...(glyphs.length === 2 && gaps.length === 1 && tcEm < TRACKING_MIN_EM
      ? { tightPair: true }
      : {}),
    text: s.replace(/\s+/gu, " ").trim(),
    tracked: letterGap >= TRACKING_MIN_EM,
  };
}

/**
 * W-2332: a word's letters set apart by the pen moves between them, with no character spacing: the
 * lower quartile of its gaps is tracking, and is narrower than any word space. Two gaps of
 * three must be between two letters: the thin spaces of "(V, E, F)" are not tracking.
 */
const movedGap = (count: number, letterPairs: number, quartile: number) =>
  count >= MOVED_MIN_GAPS &&
  3 * letterPairs >= 2 * count &&
  quartile >= TRACKING_MIN_EM &&
  quartile < SPACE_MIN_EM;

/** W-2332: whether one operation sets its letters apart by pen moves (the cheap test). */
export function movedApart(glyphs: readonly GlyphOrMove[]): boolean {
  let gaps = 0;
  let wide = 0;
  let letter = false;
  let move = 0;
  for (const g of glyphs) {
    if (typeof g === "number") {
      move -= g / 1000;
      continue;
    }
    if (!g) continue;
    const now = !g.isSpace && LETTER.test(g.unicode ?? "");
    if (letter && now) {
      gaps++;
      if (move >= TRACKING_MIN_EM) wide++;
    }
    letter = now;
    move = 0;
  }
  return wide >= MOVED_MIN_GAPS && 4 * wide >= 3 * gaps;
}

/** The text one operation draws with no character spacing (see `drawnOp`). */
export function drawnText(glyphs: readonly GlyphOrMove[]): string {
  return drawnOp(glyphs).text;
}

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const oneLetter = (t: string) => {
  if (!/^\p{L}/u.test(t)) return false;
  // Two plain ASCII characters are never one letter: no need to ask the (slow) segmenter.
  if (t.length === 1 || /^[!-~]{2}/.test(t)) return t.length === 1;
  const it = GRAPHEMES.segment(t)[Symbol.iterator]();
  const first = it.next();
  return !first.done && it.next().done === true;
};

/**
 * Text set letter by letter: three or more pieces between single spaces are one letter each, and
 * they are at least half of the pieces ("I n t ro d u c t i o n", a kerned pair left together).
 */
export function letterSpaced(text: string): boolean {
  const pieces = text.trim().split(/\s+/u);
  if (pieces.length < 3) return false;
  const single = pieces.filter(oneLetter).length;
  return single >= 3 && 2 * single >= pieces.length;
}

/** W-760: occurrences of an item's letters looked at, at most. */
const MAX_PLACES = 50;

/**
 * W-760: each item with a space inside takes out the spaces the page's glyphs do not draw, where
 * its letters are drawn with tracking or it is letter-spaced (`letterSpaced`). A space stays
 * where the glyphs draw one, where its two letters are drawn by two operations (a pen move
 * between them may be the word space), and wherever the item's letters are found more than
 * once on the page with different answers. Returns the items, changed or not.
 */
export function closeTracking<T extends { str: string }>(items: T[], drawn: readonly Drawn[]): T[] {
  // The page's drawn letters in one string, and for each: its operation, whether that was
  // tracked, and whether a space follows it in the same operation.
  let letters = "";
  const op: number[] = [];
  const spaceAfter: boolean[] = [];
  let tightPairs = 0,
    widePairs = 0;
  drawn.forEach((d, i) => {
    if (d.tightPair) tightPairs++;
    if (d.widePair) widePairs++;
    for (const c of d.text.normalize("NFKC")) {
      if (/\s/u.test(c)) {
        if (op.at(-1) === i) spaceAfter[spaceAfter.length - 1] = true;
        continue;
      }
      // A character outside the BMP is two code units: one entry per code unit.
      for (let u = 0; u < c.length; u++) {
        letters += c[u];
        op.push(i);
        spaceAfter.push(false);
      }
    }
  });
  // W-1550: isolated tracked numbers and short words are common on pages
  // that otherwise use long text operations. Require repeated pair setting.
  const paired = widePairs >= MIN_WIDE_PAIRS && tightPairs * 2 > drawn.length;
  let changed = false;
  const out = items.map((e) => {
    if (!/\S\s+\S/u.test(e.str)) return e;
    const own = e.str.normalize("NFKC");
    const solid = own.replace(/\s+/gu, "");
    // The item's inner spaces, each by the code units before it.
    const cuts: number[] = [];
    let n = 0;
    for (const c of own.trim()) {
      if (/\s/u.test(c)) {
        if (cuts.at(-1) !== n) cuts.push(n);
      } else n += c.length;
    }
    const spaced = letterSpaced(e.str);
    let answer: boolean[] | undefined;
    let places = 0;
    for (let at = letters.indexOf(solid); at >= 0; at = letters.indexOf(solid, at + 1)) {
      if (++places > MAX_PLACES) return e;
      // W-1550: a pair can have just one gap, across two words. Compare it
      // with other pairs within this exact occurrence before removing it.
      const first = op[at] as number;
      const last = op[at + solid.length - 1] as number;
      let tight = false;
      if (paired && !spaced) {
        for (let i = first; i <= last; i++) {
          const part = drawn[i] as Drawn;
          if (part.tightPair && part.font === drawn[first]?.font) {
            tight = true;
            break;
          }
        }
      }
      const keep = cuts.map((k) => {
        const a = at + k - 1;
        const opA = op[a] as number;
        if (spaceAfter[a] || opA !== op[a + 1]) return true;
        const part = drawn[opA] as Drawn;
        if (part.widePair && tight && part.font === drawn[first]?.font) return true;
        return !(spaced || part.tracked);
      });
      if (answer?.some((x, i) => x !== keep[i])) return e;
      answer = keep;
    }
    if (!answer || answer.every(Boolean)) return e;
    // Rebuild from the item's own text: only the inner spaces whose answer is "keep" stay.
    // W-2332: a character that folds to one other ("，", "ℓ") stays as the page has it.
    const raw = [...e.str];
    const folded = [...own];
    const asDrawn = raw.length === folded.length && e.str.length === own.length;
    let text = "";
    let units = 0;
    let cut = 0;
    let pending = "";
    for (const [i, c] of folded.entries()) {
      if (/\s/u.test(c)) {
        pending += c;
        continue;
      }
      if (pending) {
        if (units === 0 || units === solid.length) text += pending;
        else if (cuts[cut] === units) text += answer[cut++] ? " " : "";
        pending = "";
      }
      text += asDrawn ? raw[i] : c;
      units += c.length;
    }
    if (pending) text += pending;
    if (text === e.str) return e;
    changed = true;
    return { ...e, str: text };
  });
  return changed ? out : items;
}
