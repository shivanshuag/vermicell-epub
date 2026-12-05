// W-143 (WP-L2): Devanagari (Hindi, Marathi, Nepali, Sanskrit). Spaced, left to right.

import type { ScriptProfile } from "./profile.ts";

/** Dependent vowel signs, candrabindu and anusvara: none is ever written twice in a row. */
const SIGN = "[\\u0901\\u0902\\u093E-\\u094C\\u0962\\u0963]";
const DOUBLED = new RegExp(`(${SIGN})(?:\\uFFFD?\\1)+`, "gu");
const ANY_DOUBLED = new RegExp(`(${SIGN})\\uFFFD?\\1`, "u");
/** A reph ("र्") and the consonant it sits on, the consonant given twice. */
const REPH_DOUBLED = /र्([क-ह])\1/gu;
const REPLACEMENT_BY_LETTER =
  /(?<=\p{Script=Devanagari}) ?\uFFFD ?(?=\p{Script=Devanagari})|(?<=\p{Script=Devanagari})\uFFFD|\uFFFD(?=\p{Script=Devanagari})/gu;

/**
 * W-157 (WP-L3): some Devanagari fonts map each vowel-sign glyph to its sign and also to the
 * sign again ("कीी", "मूूल्य"), give the consonant under a reph twice ("वर्षष"), and map the
 * piece of the "ि" glyph to U+FFFD. A sign twice in a row is never Devanagari spelling, so
 * the repeat goes. The reph's consonant is undoubled only in a run that shows the doubled
 * signs, since a reph on a doubled consonant can be real at a compound's seam. A U+FFFD next to
 * a Devanagari letter is a glyph with no character and goes too.
 */
export function undoubleSigns(text: string): string {
  let out = text;
  if (ANY_DOUBLED.test(out)) out = out.replace(DOUBLED, "$1").replace(REPH_DOUBLED, "र्$1");
  return out.includes("�") ? out.replace(REPLACEMENT_BY_LETTER, "") : out;
}

const LEADING_SIGN = new RegExp(`^${SIGN}`, "u");

const DEVA_LETTER = /\p{Script=Devanagari}/u;

/**
 * W-157: the same doubling across two items. The text of an item that starts with the vowel
 * sign the item before it ended on loses that sign. An item with no advance (`unadvanced`)
 * that only repeats the letter the item before ended on is a glyph drawn over the word again
 * and goes: real letters advance. An item that is only U+FFFD there is a piece of the glyph
 * before it, with no character.
 */
export function repeatedSignDropped(before: string, text: string, unadvanced = false): string {
  if (!DEVA_LETTER.test(before.slice(-1))) return text;
  if (text.trim() === "\uFFFD") return "";
  if (unadvanced && DEVA_LETTER.test(text) && before.endsWith(text)) return "";
  const sign = LEADING_SIGN.exec(text)?.[0];
  return sign && before.endsWith(sign) ? text.slice(sign.length) : text;
}

export const devanagari: ScriptProfile = {
  code: "Deva",
  letter: /\p{Script=Devanagari}/u,
  direction: "ltr",
  lang: "hi",
  langs: ["hi", "mr", "ne", "sa", "kok", "mai", "bho"],
  normalise: undoubleSigns,
};
