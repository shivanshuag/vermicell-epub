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
    const start = item.transform[4] as number;
    const end = (prev.transform[4] as number) + prev.width;
    if (at < 0 || !whole || start >= end) continue;
    k = at + 1;
    const spaced = (found[at] as BackAccent).spaced;
    out[p] = { ...prev, str: prev.str.slice(0, -letter.length) + whole };
    const transform = [...item.transform];
    transform[4] = Math.min(end, start + item.width);
    transform[5] = prev.transform[5] as number;
    out[i] = {
      ...item,
      str: spaced ? text : text.trimStart(),
      transform,
      width: Math.max(0, start + item.width - end),
    };
  }
  return out;
}
