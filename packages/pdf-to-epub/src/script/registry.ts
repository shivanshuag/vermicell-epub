// W-143 (WP-L2): the script profiles and the calls the pipeline makes into them: normaliseText
// (S2, each run), dominantProfile (a block's or the book's script), blockMarkup (S18, a block's
// lang and dir when they differ from the book's) and scriptOfLanguage (W-145, S18 metadata).
// Latin is the default; a text with no letters of another profile goes through unchanged.

import { arabic } from "./arabic.ts";
import { bengali } from "./bengali.ts";
import { cyrillic } from "./cyrillic.ts";
import { devanagari } from "./devanagari.ts";
import { han } from "./han.ts";
import { hangul } from "./hangul.ts";
import { hebrew } from "./hebrew.ts";
import { kana } from "./kana.ts";
import { latin } from "./latin.ts";
import { identity, type ScriptProfile } from "./profile.ts";
import { tamil } from "./tamil.ts";
import { thai } from "./thai.ts";

export type { ScriptProfile } from "./profile.ts";

export const PROFILES: ScriptProfile[] = [
  latin,
  cyrillic,
  arabic,
  hebrew,
  devanagari,
  bengali,
  tamil,
  thai,
  hangul,
  kana,
  han,
];
export const DEFAULT_PROFILE = latin;

/** Text with nothing past Latin Extended-B needs no profile. */
const PLAIN = /^[\s!-\u024F\u2000-\u206F]*$/u;
const NORMALISING = PROFILES.filter((p) => p.normalise !== identity);

/** W-143: each profile's normalisation, for the profiles whose letters the text has. */
export function normaliseText(text: string): string {
  if (PLAIN.test(text)) return text;
  let out = text;
  for (const p of NORMALISING) if (p.letter.test(out)) out = p.normalise(out);
  return out;
}

/** The profile of one character, or undefined (digits, punctuation, other scripts). */
export function profileOfChar(c: string): ScriptProfile | undefined {
  for (const p of PROFILES) if (p.letter.test(c)) return p;
  return undefined;
}

/**
 * The profile most of the text's letters belong to (Latin when it has none). Han text with
 * kana in it is Japanese, as in S16's language test.
 */
export function dominantProfile(text: string): ScriptProfile {
  if (PLAIN.test(text)) return DEFAULT_PROFILE;
  const counts = new Map<ScriptProfile, number>();
  for (const c of text) {
    const p = profileOfChar(c);
    if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  let best: ScriptProfile = DEFAULT_PROFILE;
  let top = 0;
  for (const [p, n] of counts) {
    if (n > top) {
      top = n;
      best = p;
    }
  }
  if (best === han && (counts.get(kana) ?? 0) > 0.05 * top) return kana;
  if (best === han && (counts.get(hangul) ?? 0) > 0.05 * top) return hangul;
  return best;
}

/** W-145: the profile whose script a BCP 47 language tag is written in, if one lists it. */
export function scriptOfLanguage(tag: string | undefined): ScriptProfile | undefined {
  const base = tag?.toLowerCase().split(/[-_]/)[0];
  if (!base) return undefined;
  return PROFILES.find((p) => p.langs?.includes(base));
}

/**
 * W-144: the lang and dir a block needs beyond the book's. A block in another script than the
 * book's language takes its script's language (none for Latin and Cyrillic, which name no
 * single one), and a block whose script runs the other way from the book takes that direction.
 * Latin blocks in a Latin book, and any block in a book of its own script, get nothing.
 */
export function blockMarkup(
  text: string,
  bookLanguage: string | undefined,
): { lang?: string; dir?: "ltr" | "rtl" } {
  const p = dominantProfile(text);
  const book = scriptOfLanguage(bookLanguage) ?? DEFAULT_PROFILE;
  if (p === book) return {};
  // Japanese is written in Han and kana alike, Korean in Hangul and Han.
  if (p === han && (book === kana || book === hangul)) return {};
  const out: { lang?: string; dir?: "ltr" | "rtl" } = {};
  if (p.lang) out.lang = p.lang;
  if (p.direction !== book.direction) out.dir = p.direction;
  return out;
}
