// Script-aware helpers shared by several stages (language round): which characters are written
// without spaces between words (W-08, W-34, W-40), which have case (W-42, W-56, W-109), right-to-
// left text (W-122) and the chapter labels of Chinese, Japanese, Hindi and Arabic books (W-43).

/**
 * W-08: scripts written without spaces between words. W-1120 (WP-BE): with the kana marks that
 * Unicode files under no script (Script=Common): the prolonged sound mark "ー" (and its
 * half-width form) and the voicing marks ゛゜, which only ever stand inside a kana word.
 */
export const UNSPACED_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\u30FC\uFF70\u309B\u309C]/u;

/**
 * W-1121 (new in WP-BE): Chinese and Japanese characters, whose spaces inside a line are
 * letter-spacing (tracked or justified type). Thai, Lao, Khmer and Myanmar are unspaced between
 * words too (W-08, W-40), but a space there parts phrases and sentences, and a space beside a
 * Latin word or a number is a word space: those are kept.
 */
export const CJK_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u30FC\uFF70\u309B\u309C]/u;

/**
 * W-1121: Thai and Lao vowel signs and marks that follow their consonant (า ะ ำ, the vowels above
 * and below, tone marks): no word starts with one, so a space before one is never a word space
 * (a font that draws the ring of "ำ" apart leaves a gap there).
 */
export const FOLLOWING_SIGN = /[\u0E30-\u0E3A\u0E45\u0E47-\u0E4E\u0EB0-\u0EBC\u0EC8-\u0ECD]/u;

/**
 * W-40: CJK punctuation and full-width forms (、。「」『』（）！？：；… and the like). They carry
 * their own spacing, so no space goes either side of them at a line join.
 */
export const CJK_PUNCT = /[　-〿＀-｠︰-﹏・…‥]/u;

/** Unspaced-script letter or CJK punctuation. */
export const isUnspaced = (c: string): boolean => UNSPACED_CHAR.test(c) || CJK_PUNCT.test(c);
/** W-1121: a CJK character or CJK punctuation. */
export const isCjk = (c: string): boolean => CJK_CHAR.test(c) || CJK_PUNCT.test(c);

/**
 * W-40 (changed in language round): a line join puts no space when the character before it
 * and the one after it are both unspaced-script letters or CJK punctuation, or when either is
 * CJK punctuation (which is full-width and spaced by itself).
 */
export function joinsWithoutSpace(endText: string, startText: string): boolean {
  const a = [...endText.trimEnd()].at(-1) ?? "";
  const b = [...startText.trimStart()][0] ?? "";
  if (!a || !b) return false;
  if (CJK_PUNCT.test(a) || CJK_PUNCT.test(b)) return true;
  return UNSPACED_CHAR.test(a) && UNSPACED_CHAR.test(b);
}

/** Punctuation that Latin text uses too: the ellipsis and the two-dot leader. */
const SHARED_PUNCT = /[…‥]/u;

/**
 * W-1120 (WP-BE): W-40 for the lines of a cell, note or caption, where Latin and CJK text mix:
 * an ellipsis or two-dot leader joins without a space only when the other side is CJK too
 * ("now… Daniel" keeps its space; "考える…。" does not take one).
 */
export function joinsWithoutSpaceInLine(endText: string, startText: string): boolean {
  if (!joinsWithoutSpace(endText, startText)) return false;
  const a = [...endText.trimEnd()].at(-1) ?? "";
  const b = [...startText.trimStart()][0] ?? "";
  const cjk = (c: string) => isUnspaced(c) && !SHARED_PUNCT.test(c);
  if (SHARED_PUNCT.test(a)) return cjk(b);
  if (SHARED_PUNCT.test(b)) return cjk(a);
  return true;
}

/** Letters that have an upper and a lower case (Latin, Greek, Cyrillic, Armenian…). */
export const CASED = /[\p{Lu}\p{Ll}\p{Lt}]/u;

/**
 * W-42, W-56, W-109 (changed in language round): text is "all capitals" only when it has cased
 * letters and none of them is lower case. Han, kana, Devanagari and Arabic have no case, so
 * `s === s.toUpperCase()` holds for them and must not count.
 */
export function isAllCaps(text: string): boolean {
  const letters = text.replace(/[^\p{L}]/gu, "");
  return CASED.test(letters) && letters === letters.toUpperCase();
}

/** W-122: right-to-left letters (Hebrew, Arabic, Syriac, Thaana, NKo and their forms). */
export const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/u;
export const RTL_LANGS = new Set(["ar", "he", "fa", "ur", "ps", "yi", "dv", "sd", "ug", "ckb"]);

/**
 * W-34 (changed in language round): the "next word" of a line in an unspaced script is its
 * first character: a CJK line can break after any character.
 */
export function firstWord(text: string): string {
  const t = text.trimStart();
  const first = [...t][0] ?? "";
  if (isUnspaced(first)) return first;
  return t.split(/\s+/)[0] ?? "";
}

/**
 * W-82, W-2095: characters to a word, signs counted, in the alphabetic scripts written without
 * spaces (Thai, Lao, Khmer, Burmese, Tibetan).
 */
export const UNSPACED_WORD_CHARS = 5;

const SPACE_BROKEN = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * W-1124 (new in WP-BE): text a reader can break only at its spaces: most of its letters are
 * Thai, Lao, Khmer or Myanmar, whose words run on without spaces and whose spaces part phrases.
 */
export function breaksOnlyAtSpaces(text: string): boolean {
  let letters = 0;
  let broken = 0;
  for (const c of text) {
    if (!/\p{L}/u.test(c)) continue;
    letters++;
    if (SPACE_BROKEN.test(c)) broken++;
  }
  return letters > 0 && broken * 2 >= letters;
}

/**
 * W-42 (changed in language round): words in a heading-length test. Each unspaced-script
 * character counts as half a word (a Chinese word is one to three characters).
 */
export function wordCount(text: string): number {
  let unspaced = 0;
  const spaced = text.replace(/./gsu, (c) => {
    if (isUnspaced(c)) {
      unspaced++;
      return " ";
    }
    return c;
  });
  return spaced.split(/\s+/).filter(Boolean).length + Math.ceil(unspaced / 2);
}

/** W-43: numbers written in Han characters, full-width or Devanagari/Arabic-Indic digits. */
const HAN_NUMBER = "[〇零一二三四五六七八九十百千两兩壹贰貳叁參肆伍陆陸柒捌玖拾0-9０-９]+";
const DEVA_NUMBER = "[0-9०-९]+";
const ARABIC_ORDINALS =
  "الأول|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|الحادي عشر|الثاني عشر";
const ARABIC_NUMBER = `(?:[0-9٠-٩۰-۹]+|${ARABIC_ORDINALS})`;

/**
 * W-43 (changed in language round): chapter labels in other scripts.
 * - Chinese and Japanese: 第 + number + 章/回/节/節/篇/卷/部/話/话/幕/集 ("第一章", "第3回", "第十二話").
 * - Hindi: अध्याय, भाग, खंड/खण्ड, परिच्छेद + number, in Devanagari or ASCII digits ("भाग 1", "अध्याय १").
 * - Arabic: الفصل, الباب, الجزء + an ordinal word or a number ("الفصل الأول").
 * A title may follow the label after a space or punctuation.
 */
const CJK_LABEL = `第${HAN_NUMBER}[章回节節篇卷部話话幕集]`;
const DEVA_LABEL = `(?:अध्याय|भाग|खंड|खण्ड|परिच्छेद)\\s*${DEVA_NUMBER}`;
const ARABIC_LABEL = `(?:الفصل|الباب|الجزء)\\s+${ARABIC_NUMBER}`;
const SCRIPT_LABEL_RE = new RegExp(`^(?:${CJK_LABEL}|${DEVA_LABEL}|${ARABIC_LABEL})[.:।]?$`, "u");
const SCRIPT_CHAPTER_RE = new RegExp(
  `^(?:${CJK_LABEL}|${DEVA_LABEL}|${ARABIC_LABEL})(?:[\\s.:：、。—–-]*\\S.*)?$`,
  "u",
);

/** A chapter label alone ("第一章", "अध्याय १", "الفصل الأول"). */
export const isScriptLabel = (text: string): boolean => SCRIPT_LABEL_RE.test(text.trim());
/** A chapter label, optionally followed by its title on the same line. */
export const isScriptChapter = (text: string): boolean => SCRIPT_CHAPTER_RE.test(text.trim());
