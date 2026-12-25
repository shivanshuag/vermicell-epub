// W-1910 to W-1912: Hindi set in fonts from before Unicode. Such a font draws Devanagari at the
// codes of Latin letters, by the keys of a Hindi typewriter: "tyok;q" is "जलवायु". The PDF then
// says the text is Latin, and nothing in it says otherwise but the font: its vowel signs sit at
// the codes of letters ("s", "a", "q") and take no width, as no Latin letter does.

import { REPH_MARK } from "../extract/font-tables.ts";

/** What the typewriter fonts read as, by the character their code is in Windows' Latin set. */
const TYPEWRITER: Record<string, string> = {
  // The plain keys. A half letter ("ख्") is completed by the stem "k", which is "ा" elsewhere.
  a: "ं",
  b: "इ",
  c: "ब",
  d: "क",
  e: "म",
  f: "ि",
  g: "ह",
  h: "ी",
  i: "प",
  j: "र",
  k: "ा",
  l: "स",
  m: "उ",
  n: "द",
  o: "व",
  p: "च",
  q: "ु",
  r: "त",
  s: "े",
  t: "ज",
  u: "न",
  v: "अ",
  w: "ू",
  x: "ग",
  y: "ल",
  z: "्र",
  A: "।",
  B: "ठ",
  C: "ब्",
  D: "क्",
  E: "म्",
  F: "थ्",
  G: "ळ",
  H: "भ्",
  I: "प्",
  J: "श्र",
  K: "ज्ञ",
  L: "स्",
  M: "ड",
  N: "छ",
  O: "व्",
  P: "च्",
  Q: "फ",
  R: "त्",
  S: "ै",
  T: "ज्",
  U: "न्",
  V: "ट",
  W: "ॅ",
  X: "ग्",
  Y: "ल्",
  Z: `${REPH_MARK}र्`,
  "!": "!",
  '"': "ष्",
  "#": "रु",
  $: "+",
  "%": ":",
  "&": "-",
  "'": "श्",
  "(": ";",
  ")": "द्ध",
  "*": "’",
  "+": "़",
  ",": "ए",
  "-": ".",
  ".": "ण्",
  "/": "ध्",
  ":": "रू",
  ";": "य",
  "<": "ढ",
  "=": "त्र",
  ">": "झ",
  "?": "घ्",
  "@": "/",
  "[": "ख्",
  "\\": "?",
  "]": ",",
  "^": "‘",
  _: "ऋ",
  "`": "ृ",
  "{": "क्ष्",
  "|": "द्य",
  "}": "द्व",
  "~": "्",
  // The keys typed by number.
  "¡": "ँ",
  "¥": "ञ",
  ª: "्र",
  "±": `${REPH_MARK}र्ं`,
  "³": "ङ",
  "¶": "फ्",
  º: "ह्",
  "¼": "(",
  "½": ")",
  Ã: "ई",
  Å: "ऊ",
  Æ: `ि${REPH_MARK}र्`,
  Ç: "िं",
  È: "ीं",
  É: `िं${REPH_MARK}र्`,
  Ê: `ी${REPH_MARK}र्`,
  Ì: "द्द",
  Ø: "क्र",
  Ù: "त्त्",
  Ü: "श्",
  Ý: "फ्र",
  Þ: "“",
  ß: "”",
  à: "ह्न",
  á: "ह्य",
  â: "हृ",
  ã: "ह्म",
  ä: "क्त",
  å: "०",
  æ: "द्र",
  ç: "प्र",
  è: "ध्",
  ê: "ट्ट",
  ë: "ट्ठ",
  ì: "ड्ड",
  í: "द्द",
  î: "्य",
  ô: "क्क",
  "–": "दृ",
  "—": "कृ",
  "‘": "‘",
  "’": "ष्",
  "‚": "ॉ",
  "“": "श्",
  "”": "श्",
  "•": "ू",
  Œ: "०",
  ƒ: "१",
  "„": "२",
  "…": "३",
  "†": "४",
  "‡": "५",
  ˆ: "६",
  "‰": "७",
  Š: "८",
  "‹": "९",
};

/** The right half of "क", "फ", "ऊ" and "क्त", which one family draws after "व", "प", "उ", "त्त". */
export const TAIL = "﷐";

/** Where the family with a tail at "Q" reads otherwise. */
const WITH_TAIL: Record<string, string> = {
  ...TYPEWRITER,
  Q: TAIL,
  "/": "ध",
  "=": "त्र्",
  "(": "(",
  ")": ")",
  _: ";",
  "£": `ि${REPH_MARK}र्`,
  "¯": "िं",
  "¶": "“",
  "¸": "”",
  "”": "ज़्",
  "¹": "[",
  º: "]",
  "¼": "द्ध",
  "½": "ऋ",
  "¿": "ऽ",
  Â: "न्न",
  Ä: "ङ",
  Ç: "ल",
  È: "ह्ल",
  É: "ह्न",
  Í: "ऋ",
  Ï: "स्र",
  Ñ: "कृ",
  "×": "ञ्",
  Ô: "्य",
  Õ: "य्",
  ß: "ह्र",
  à: "ह्व",
  "‰": "द्भ",
  μ: "—",
  µ: "—",
  ñ: "॰",
  "†": "ङ्घ",
  "…": "ङ्ख",
  "–": "ख्र",
  "‹": "ष्ट्व",
  À: "श्",
  Á: "द्म",
  Ê: "ह्ण",
  Ò: "व",
  Ó: "च",
  Û: "ञ्",
  Ý: "फ्",
  "²": `िं${REPH_MARK}र्`,
  "§": "ँ",
  "¦": "ँ",
  "·": "*",
  "¾": "=",
  ö: "६",
  "÷": "७",
  ø: "८",
  ù: "९",
  ú: "०",
  û: "१",
  ü: "२",
  ý: "३",
  þ: "४",
  ÿ: "५",
};
for (const c of "Ìåäêëìîô—‘’‚“”•Œƒ„‡ˆŠ") delete WITH_TAIL[c];

/**
 * Where a typewriter family made for Sanskrit reads otherwise: its digits are Devanagari, a colon
 * is always a visarga, letters go below others, and strokes over and under the letters are Vedic
 * accents, some with a numeral. Read from the font's own glyphs beside the printed page.
 */
const SANSKRIT: Record<string, string> = {
  ...TYPEWRITER,
  "0": "०",
  "1": "१",
  "2": "२",
  "3": "३",
  "4": "४",
  "5": "५",
  "6": "६",
  "7": "७",
  "8": "८",
  "9": "९",
  "%": "ः",
  "£": `ि${REPH_MARK}र्`,
  "¤": "ॄ",
  "¥": "िं",
  "«": "त्र्",
  "´": "ञ्",
  µ: "॥",
  μ: "॥",
  "·": "ऽ",
  "¸": "य्",
  Á: "्क",
  Â: "्ग",
  È: "ऌ",
  Ê: "ह्न",
  Ì: "ङ्ख",
  Î: "ह्र",
  Ï: "कृ",
  Ô: "ङ्घ",
  Ú: "द्भ",
  Þ: "ु",
  ß: "ू",
  à: "ह्व",
  å: "द्ग",
  é: "न्न्",
  ò: "स्र्",
  ó: "स्त्र्",
  ù: "द्म",
  ú: "॑",
  ü: "ें",
  ý: "[",
  þ: "]",
  "–": "॑",
  "‰": "॑",
  "‚": "॒",
  "„": "॒",
  ƒ: "॒",
  "…": "॒",
  "•": "१॒॑",
  "†": "१",
  "‡": "२",
  ˆ: "३",
  // The sign for a visarga before "क" and "प", which stand for its two sounds.
  "˜": "ᳲ",
  "—": "—",
  "“": "“",
  "”": "”",
};
for (const c of "$(+@¶ºÃÆÇÉÝëô‘’Œ‹Š") delete SANSKRIT[c];

/** Stands for a dot drawn before the letter it goes under. */
export const NUKTA_FIRST = "\ufdd1";

/** What the fonts of another layout read as, one made for typesetting, by the same characters. */
const TYPESETTING: Record<string, string> = {
  "¤": "झ्",
  "\uf8ff": "े",
  "◊": "म",
  "∑": "क",
  π: "ख",
  "≈": "ट",
  "∆": "ठ",
  "∞": "ए",
  "∏": "़",
  "√": "व्",
  "˘": "ऽ",
  ˇ: "क्ष्",
  "˙": "ॐ",
  "˝": "्र",
  "˜": "्",
  "0": "०",
  "1": "१",
  "2": "२",
  "3": "३",
  "4": "४",
  "5": "५",
  "6": "६",
  "7": "७",
  "8": "८",
  "9": "९",
  H: "॥",
  L: "रु",
  M: "रू",
  N: "हृ",
  Q: "क्त",
  S: "स्",
  U: "",
  V: "ङ्क",
  X: "ङ्ग",
  Y: "ङ्घ",
  "@": "ञ्च",
  "^": "ट्ट",
  _: "ट्ठ",
  c: "ष्",
  d: "स्र",
  h: "द्ध",
  j: "द्भ",
  k: "द्म",
  l: "द्य",
  r: "ह्म्",
  s: "ह्य",
  u: "ह्व",
  "•": "अ",
  "‡": "श्",
  "…": "ढ",
  "—": ":",
  "–": "।",
  "⁄": "र",
  "‹": "ल",
  "„": "ह",
  "“": "‘",
  "”": "’",
  "’": "ब",
  "‚": "स",
  "™": "ऊ",
  ﬂ: "व",
  Œ: "द",
  Ÿ: "न",
  ı: "ौ",
  œ: "ध",
  "¡": "ज",
  "¢": "ं",
  "¥": "ं",
  "§": "",
  "©": "उ",
  ª: "ग",
  "«": "ड",
  "¬": "प",
  "°": "ँ",
  "´": "ऋ",
  "·": "ष",
  "¸": `${REPH_MARK}र्`,
  º: "द",
  "»": "फ",
  "¿": "छ",
  À: "ल्",
  Á: "ि",
  Â: "ू",
  Ã: "त",
  Ä: "क्",
  Å: "ख्",
  Ç: "ग्",
  È: "ु",
  É: "घ्",
  Ê: "ा",
  Ë: "ी",
  Ì: `ि${REPH_MARK}र्`,
  Í: "ू",
  Î: "ृ",
  Ï: `िं${REPH_MARK}र्`,
  Ò: "ै",
  Ô: "",
  Õ: "थ",
  Ö: "ज्",
  Ù: "ो",
  Ü: "ञ्",
  ß: "इ",
  à: "त्",
  á: "ण्",
  â: "थ्",
  ã: "न्",
  ä: "ध्",
  å: "प्",
  ê: "म्",
  ë: "च्",
  ò: "त्र्",
  ó: "—",
  ô: "ज्ञ्",
  "÷": "भ",
  ø: "च",
  û: "त्त्",
  ü: "श्र्",
  ÿ: "य",
  $: NUKTA_FIRST,
};

/** Stands for a key that draws both the visarga and the colon. */
export const VISARGA_OR_COLON = "\ufdd3";

/**
 * What the fonts of the Nepali layout read as: letters on the keys that sound like them ("k" is
 * "प", "u" is "ग"), signs on the brackets, digits over the number row. Read from a font's own
 * glyphs beside the printed page; the keys that page didn't draw are left out.
 */
const NEPALI: Record<string, string> = {
  a: "ब",
  b: "द",
  c: "अ",
  d: "म",
  e: "भ",
  f: "ा",
  g: "न",
  h: "ज",
  i: "ष्",
  j: "व",
  k: "प",
  l: "ि",
  m: TAIL,
  n: "ल",
  o: "य",
  p: "उ",
  q: "त्र",
  r: "च",
  s: "क",
  t: "त",
  u: "ग",
  v: "ख",
  w: "ध",
  x: "ह",
  y: "थ",
  z: "श",
  A: "ब्",
  B: "द्य",
  C: "ऋ",
  D: "म्",
  E: "भ्",
  F: "ँ",
  G: "न्",
  H: "ज्",
  I: "क्ष्",
  J: "व्",
  K: "प्",
  L: "ी",
  M: VISARGA_OR_COLON,
  N: "ल्",
  O: "इ",
  P: "ए",
  Q: "त्त",
  R: "च्",
  S: "क्",
  T: "त्",
  U: "ग्",
  V: "ख्",
  W: "ध्",
  X: "ह्",
  Y: "थ्",
  Z: "श्",
  "0": "ण्",
  "1": "ज्ञ",
  "2": "द्द",
  "3": "घ",
  "4": "द्ध",
  "5": "छ",
  "6": "ट",
  "7": "ठ",
  "8": "ड",
  "9": "ढ",
  "!": "१",
  "@": "२",
  "#": "३",
  $: "४",
  "%": "५",
  "^": "६",
  "'": "ु",
  '"': "ू",
  "+": "ं",
  ",": ",",
  "-": "(",
  ".": "।",
  "/": "र",
  ":": "स्",
  ";": "स",
  "=": ".",
  ">": "श्र",
  "?": "रु",
  "[": "ृ",
  "\\": "्",
  "]": "े",
  _: ")",
  "{": `${REPH_MARK}र्`,
  "|": "्र",
  "}": "ै",
  "~": "ञ्",
  "£": "घ्",
  "§": "ट्ट",
  ª: "ङ",
  "«": "्र",
  "¿": "रू",
  Å: "हृ",
  Ú: "’",
  Û: "!",
  Þ: "़",
  ß: "द्म",
  å: "द्व",
  ç: "ॐ",
  "˜": "ऽ",
  "–": "-",
  "›": "द्र",
};

/**
 * The accents of Vedic text, which a companion of those fonts draws over and under letters, with
 * the numerals of some accents and a colon.
 */
const VEDIC: Record<string, string> = {
  "\u0002": "॒",
  "~": "॒",
  ﬁ: "॑",
  Ó: "॑",
  v: "१",
  w: "२",
  x: "३",
  y: "२र",
  "—": ":",
};

/** A width, in thousandths of an em, that a sign drawn over or under a letter stays under. */
export const NO_WIDTH = 60;

/** A layout: keys of vowel signs, keys of letters, and the names its fonts go by. */
interface Layout {
  signs: string[];
  letters: string[];
  name: RegExp;
  reading: (widths: Widths, name: string) => Record<string, string>;
}
/** Whether a font draws a key narrower than any whole letter ("म", "प", "त", "न", "व", "ब"). */
const narrow = (widths: Widths, key: string): boolean => {
  const letters = [..."eiruoc"].flatMap((c) => widths.get(c) ?? []);
  const width = widths.get(key);
  return width !== undefined && letters.length > 0 && width < Math.min(...letters);
};

/**
 * W-2050: whether a font whose layout is known only by the keys one font drew draws none but
 * those, and draws them as that layout does: the stem of "ा" on the `stem` key is narrower than
 * any letter, or, on a page without it, a sign takes no width. In a Latin font neither is so.
 */
const drawsOnly = (widths: Widths, table: Record<string, string>, stem: string): boolean => {
  const at = widths.get(stem);
  let signs = 0;
  for (const [c, width] of widths) {
    if (c.trim() === "") continue;
    const reading = table[c];
    if (reading === undefined) return false;
    if (at !== undefined && /^\p{Lo}$/u.test(reading) && width <= at) return false;
    if (/^\p{M}$/u.test(reading) && width <= NO_WIDTH) signs++;
  }
  return at !== undefined || signs > 0;
};

/**
 * Layouts that others differ from in a few keys, so that the widths alone don't tell them: the
 * names of their fonts, and the key of the stem.
 */
const NAMED: Array<{ name: RegExp; stem: string; table: Record<string, string> }> = [
  { name: /^(?:[A-Z]{6}\+)?manu(?:bold|italic)*a?$/i, stem: "k", table: SANSKRIT },
  {
    name: /^(?:[A-Z]{6}\+)?preeti(?:[-,]?(?:bold|italic|normal|regular))*$/i,
    stem: "f",
    table: NEPALI,
  },
];

const LAYOUTS: Layout[] = [
  {
    signs: [..."asSqwZ"],
    letters: [..."cdegijlnortuvy"],
    name: /kruti\s?-?dev|devlys|walkman-?chanakya/i,
    // "Q" is a whole "फ", wider than the letters, or only the tail that makes one of it; the digits of
    // that second layout are other keys.
    reading: (widths, name) =>
      narrow(widths, "Q") ||
      (!widths.has("Q") && (/chanakya/i.test(name) || [..."ûüýþ"].some((c) => widths.has(c))))
        ? WITH_TAIL
        : {
            ...TYPEWRITER,
            // Some of its fonts draw brackets where others have ";" and "द्ध", and "त्र" without
            // its stem.
            ...(narrow(widths, ")") || (widths.has("(") && widths.get("(") === widths.get(")"))
              ? { "(": "(", ")": ")" }
              : {}),
            ...(narrow(widths, "=") ? { "=": "त्र्" } : {}),
          },
  },
  {
    signs: [..."\uf8ffÈÍÎÒ¢¸"],
    letters: [..."◊∑¬‚⁄ª¡ÊŸÿ„"],
    name: /^(?:[A-Z]{6}\+)?chanakya(?:bold|italic)*$/i,
    reading: () => TYPESETTING,
  },
  {
    signs: [],
    letters: [],
    name: /^(?:[A-Z]{6}\+)?chanakyas(?:bold|italic)*$/i,
    reading: () => VEDIC,
  },
];
/** The keys a page must draw before a font is told by its widths alone. */
const MIN_SIGN_KEYS = 2;
const MIN_LETTER_KEYS = 3;

/** The advance width of each character a font draws, in thousandths of an em. */
export type Widths = ReadonlyMap<string, number>;

/**
 * W-1910: what the characters of a font read as when it is a Hindi font from before Unicode, or
 * undefined. Told by its widths: the keys of the vowel signs take none, the keys of letters do.
 * A page that draws too few of them to tell (a heading, a font used for its full stops) is told
 * by the name of the font, unless the widths speak against it.
 */
export function legacyReading(name: string, widths: Widths): Record<string, string> | undefined {
  // A font of the same name can have a map to Unicode.
  if ([...widths.keys()].some((c) => /[\u0900-\u097f]/u.test(c))) return undefined;
  const named = NAMED.find((layout) => layout.name.test(name));
  // Better no reading than that of a layout near it.
  if (named) return drawsOnly(widths, named.table, named.stem) ? named.table : undefined;
  for (const layout of LAYOUTS) {
    const signs = layout.signs.filter((c) => widths.has(c));
    const letters = layout.letters.filter((c) => widths.has(c));
    if (signs.some((c) => (widths.get(c) as number) > NO_WIDTH)) continue;
    if (letters.some((c) => (widths.get(c) as number) <= NO_WIDTH)) continue;
    if (
      (signs.length >= MIN_SIGN_KEYS && letters.length >= MIN_LETTER_KEYS) ||
      layout.name.test(name)
    )
      return layout.reading(widths, name);
  }
  return undefined;
}

/** Whether a font has the name of one with a layout known here. */
export const hasLegacyName = (name: string): boolean =>
  [...NAMED, ...LAYOUTS].some((l) => l.name.test(name));

/** Accents, which fonts of Latin letters may draw without a width. */
const ACCENT = /[\p{M}\p{Sk}\p{Cc}\p{Cf}\s�°'"]/u;
/** Letters and signs of the codes a legacy font uses. */
const LATIN_CODE = /[!-~¡-ÿ]/u;
/** A letter that is not Latin, or a group of them drawn as one. */
const OTHER_SCRIPT = /[^\p{Script=Latin}\P{L}]/u;
/** Codes no keyboard types, which a font numbered in the order of its letters does use. */
const CONTROL = /[^\P{Cc}\s\u007f-\u009f]/u;
const SIGNS_MIN = 3;
const SIGNS_MIN_SHARE = 0.05;
const SIGNS_MAX_SHARE = 0.5;
const SIGNS_MIN_TEXT = 40;

/**
 * W-1911: whether a font draws the signs of another script at Latin codes, by a layout that is
 * not known here: several of its Latin characters take no width, and they are a part of its text
 * that accents never are. A font whose text is mostly in another script has a map of its own: its
 * few Latin characters are signs that map left out; and a subset numbered from 1 up has no typed
 * layout. `counts` are the characters drawn.
 */
export function drawsSigns(counts: ReadonlyMap<string, number>, widths: Widths): boolean {
  let all = 0;
  let signs = 0;
  let kinds = 0;
  let mapped = 0;
  let controls = 0;
  for (const [c, n] of counts) {
    if (CONTROL.test(c)) controls++;
    if (OTHER_SCRIPT.test(c)) mapped += n;
    if (!LATIN_CODE.test(c)) continue;
    all += n;
    if ((widths.get(c) ?? NO_WIDTH + 1) > NO_WIDTH || ACCENT.test(c)) continue;
    signs += n;
    kinds++;
  }
  return (
    mapped < all &&
    controls < SIGNS_MIN &&
    all >= SIGNS_MIN_TEXT &&
    kinds >= SIGNS_MIN &&
    signs >= SIGNS_MIN_SHARE * all &&
    signs <= SIGNS_MAX_SHARE * all
  );
}

/** Words that end in a visarga, which these fonts draw with the colon's key. */
const VISARGA_WORD =
  /(?:^|[^\p{L}\p{M}])(?:अत|पुन|प्राय|प्रात|क्रमश|अक्षरश|शब्दश|नम|छ|अन्त|अंत|(?:स्व|विशेष|मूल|सामान्य|संभव|सम्भव|वस्तु|मुख्य|अन्त|अंत|पूर्ण|अंश|फल|साधारण|प्रधान)त)$/u;

/** W-1912: whether a colon's key is a visarga: inside a word, or after a word that ends in one. */
export const isVisarga = (before: string, after: string): boolean =>
  /[\p{L}\p{M}]$/u.test(before) && (/^[\p{L}\p{M}]/u.test(after) || VISARGA_WORD.test(before));
