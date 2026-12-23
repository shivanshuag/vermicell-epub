// W-143 (WP-L2): Thai script. Left to right, no spaces between words (line joins: W-40 in
// stages/scripts.ts, which lists Thai with the other unspaced scripts).

import type { ScriptProfile } from "./profile.ts";

/** Vowel signs above and below, sara am, and tone and other marks: none is ever written twice. */
const MARK = "[\\u0E31\\u0E33-\\u0E3A\\u0E47-\\u0E4E]";
/** The four tone marks. */
const TONE = "[\\u0E48-\\u0E4B]";
const CONSONANT = "[\\u0E01-\\u0E2E]";
const SARA_AA = "า";
const SARA_AM = "ำ";
const DOUBLED = new RegExp(`(${MARK})(?:\\uFFFD?\\1)+`, "gu");
const ANY_DOUBLED = new RegExp(`(${MARK})\\uFFFD?\\1`, "u");
const REPLACEMENT_BY_LETTER = /(?<=\p{Script=Thai})�+|�+(?=\p{Script=Thai})/gu;
const IS_TONE = new RegExp(`^${TONE}$`, "u");
/** A sara am drawn as its two pieces, the ring mapped to U+FFFD: consonant, tone?, U+FFFD, aa. */
const SPLIT_AM = new RegExp(`(${CONSONANT})(${TONE}?)\\uFFFD(${TONE}?)${SARA_AA}`, "gu");
/** A tone mark twice before sara aa: the doubling fault, or the ring of a sara am mapped as it. */
const TONE_TWICE_AA = new RegExp(`(${TONE})\\1${SARA_AA}`, "gu");
/** A vowel sign (not a tone mark) or sara am twice: the page's fonts map every mark twice. */
const VOWEL_TWICE = /([ัำ-ฺ็])\1/u;

/**
 * W-157 (changed in WP-BK): some Thai fonts map each mark glyph (a vowel sign or tone mark set
 * over or under the consonant) to its mark and to the mark again ("ปีี", "ที่่"), and map the
 * positioned pieces they draw with no character to U+FFFD, as the Devanagari fonts of W-157 do.
 * A mark twice in a row is never Thai spelling, so the repeat goes; a U+FFFD next to a Thai
 * letter is a glyph with no character and goes too, except where it is the ring of a sara am
 * drawn in two pieces (before sara aa), which gives the sara am. A tone mark twice before sara
 * aa is left for `settleDoubledTones`, which knows the page.
 */
export function undoubleThaiMarks(text: string): string {
  let out = text;
  if (ANY_DOUBLED.test(out))
    out = out.replace(DOUBLED, (m: string, mark: string, at: number, all: string) =>
      m.length === 2 && IS_TONE.test(mark) && all[at + 2] === SARA_AA ? m : mark,
    );
  if (!out.includes("�")) return out;
  out = out.replace(SPLIT_AM, `$1$2$3${SARA_AM}`);
  return out.includes("�") ? out.replace(REPLACEMENT_BY_LETTER, "") : out;
}

/**
 * W-157 (changed in WP-BK): whether a page's fonts map every mark twice, seen in a vowel sign
 * given twice in any of its texts.
 */
export function marksDoubled(texts: Iterable<string>): boolean {
  for (const t of texts) if (VOWEL_TWICE.test(t)) return true;
  return false;
}

/**
 * W-157 (changed in WP-BK): a tone mark twice before sara aa. On a page whose fonts map every
 * mark twice it is the tone given twice ("ว่่า" is "ว่า"); elsewhere the second is the ring of a
 * sara am mapped as the tone ("น้้า" is "น้ำ", "ต่่า" is "ต่ำ").
 */
export function settleDoubledTones(text: string, doubling: boolean): string {
  if (!text.includes(SARA_AA)) return text;
  return text.replace(TONE_TWICE_AA, doubling ? `$1${SARA_AA}` : `$1${SARA_AM}`);
}

const LEADING_MARK = new RegExp(`^${MARK}`, "u");
const THAI_LETTER = /\p{Script=Thai}/u;
const ENDS_SPLIT_AM = new RegExp(`${CONSONANT}${TONE}?\\uFFFD$`, "u");
const STARTS_AA = new RegExp(`^(${TONE}?)${SARA_AA}`, "u");

/**
 * W-157 (changed in WP-BK): the same across two items. An item that starts with the mark the
 * item before ended on loses it, and an item that is only U+FFFD after a Thai letter (a piece
 * drawn with no character, usually with no advance) goes. A tone mark given again before sara
 * aa is settled as `settleDoubledTones` does, with the page's `doubling`.
 */
export function repeatedThaiMarkDropped(before: string, text: string, doubling = true): string {
  if (!THAI_LETTER.test(before.slice(-1))) return text;
  if (/^�+$/u.test(text.trim())) return "";
  const mark = LEADING_MARK.exec(text)?.[0];
  if (!mark || !before.endsWith(mark)) return text;
  if (!doubling && IS_TONE.test(mark) && text[mark.length] === SARA_AA)
    return SARA_AM + text.slice(mark.length + 1);
  return text.slice(mark.length);
}

/**
 * W-157 (changed in WP-BK): a sara am split over two items, the first ending on the consonant
 * (and tone) and the U+FFFD of the ring, the next starting with sara aa. Returns the two texts
 * with the ring dropped and the sara aa made a sara am, or undefined when they are not that.
 */
export function splitSaraAm(text: string, next: string): [string, string] | undefined {
  if (!ENDS_SPLIT_AM.test(text)) return undefined;
  const m = STARTS_AA.exec(next);
  if (!m) return undefined;
  return [text.slice(0, -1), m[1] + SARA_AM + next.slice(m[0].length)];
}

/** W-1742: the letters and marks Windows Thai fonts give codes of their own, from U+F700. */
const SHIFTED = "ฐิีึื่้๊๋์่้๊๋์ญัํ็่้๊๋์ฺุู";
const SHIFTED_FORM = /[\uF700-\uF71A]/gu;

/**
 * W-1742 (WP-GB): Thai fonts made for Windows draw a mark moved left of a tall letter or down
 * onto a bare one, and a letter without its tail, as glyphs with private codes U+F700 to
 * U+F71A. Each stands for one plain character.
 */
export function plainThaiForms(text: string): string {
  return text.replace(SHIFTED_FORM, (c) => SHIFTED[c.charCodeAt(0) - 0xf700] as string);
}

export const thai: ScriptProfile = {
  code: "Thai",
  letter: /\p{Script=Thai}/u,
  direction: "ltr",
  lang: "th",
  langs: ["th"],
  normalise: undoubleThaiMarks,
};
