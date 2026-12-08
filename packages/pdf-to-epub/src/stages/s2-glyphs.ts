// W-108 Ligatures and unmapped glyphs (extends W-07 and W-02). Ligatures U+FB00–FB06 are
// expanded by cleanText (s2-characters.ts); here we count them, read characters from glyph
// names when an extractor gives them, and remap symbol-font private-use text, each derived
// mapping accepted per font only when the book's own words confirm it.

import { GLYPH_MAP_LEXICON_MIN, GLYPH_MAP_MIN_WORDS } from "../constants.ts";
import type { Run } from "../types.ts";

const LIGATURE = /[ﬀ-ﬆ]/gu;
const PRIVATE_USE = /[-]/u;
const SYMBOL_PUA = /[-]/gu;
const WORD = /\p{L}[\p{L}\p{M}'’]*/gu;

/** W-108: how many ligature characters a text holds (each expands to its letters). */
export function countLigatures(text: string): number {
  return text.match(LIGATURE)?.length ?? 0;
}

/** Ligature glyph names without an underscore. */
const LIGATURE_NAMES: Record<string, string> = {
  ff: "ff",
  fi: "fi",
  fl: "fl",
  ffi: "ffi",
  ffl: "ffl",
};

/** A short Adobe glyph list subset: the names whose glyph is not just their own spelling. */
const AGL: Record<string, string> = {
  space: " ",
  exclam: "!",
  quotedbl: '"',
  numbersign: "#",
  dollar: "$",
  percent: "%",
  ampersand: "&",
  quotesingle: "'",
  parenleft: "(",
  parenright: ")",
  asterisk: "*",
  plus: "+",
  comma: ",",
  hyphen: "-",
  period: ".",
  slash: "/",
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  colon: ":",
  semicolon: ";",
  less: "<",
  equal: "=",
  greater: ">",
  question: "?",
  at: "@",
  bracketleft: "[",
  backslash: "\\",
  bracketright: "]",
  underscore: "_",
  braceleft: "{",
  bar: "|",
  braceright: "}",
  quoteleft: "‘",
  quoteright: "’",
  quotedblleft: "“",
  quotedblright: "”",
  endash: "–",
  emdash: "—",
  ellipsis: "…",
  bullet: "•",
  dagger: "†",
  daggerdbl: "‡",
  section: "§",
  paragraph: "¶",
  germandbls: "ß",
  ae: "æ",
  AE: "Æ",
  oe: "œ",
  OE: "Œ",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedilla: "ç",
  udieresis: "ü",
  odieresis: "ö",
  adieresis: "ä",
};

// W-1180 (new in WP-BL): the rest of the standard Latin set (WinAnsi and Latin-1 names), so a
// suffixed name ("aacute.sc", "sterling.tab", "multiply.lf") reads like its base.
for (const pair of (
  "exclamdown ¡ cent ¢ sterling £ currency ¤ yen ¥ brokenbar ¦ dieresis ¨ copyright © " +
  "ordfeminine ª guillemotleft « logicalnot ¬ registered ® macron ¯ degree ° plusminus ± " +
  "twosuperior ² threesuperior ³ acute ´ mu µ periodcentered · cedilla ¸ onesuperior ¹ " +
  "ordmasculine º guillemotright » onequarter ¼ onehalf ½ threequarters ¾ questiondown ¿ " +
  "Agrave À Aacute Á Acircumflex Â Atilde Ã Adieresis Ä Aring Å Ccedilla Ç Egrave È Eacute É " +
  "Ecircumflex Ê Edieresis Ë Igrave Ì Iacute Í Icircumflex Î Idieresis Ï Eth Ð Ntilde Ñ " +
  "Ograve Ò Oacute Ó Ocircumflex Ô Otilde Õ Odieresis Ö multiply × Oslash Ø Ugrave Ù Uacute Ú " +
  "Ucircumflex Û Udieresis Ü Yacute Ý Thorn Þ aacute á acircumflex â atilde ã aring å " +
  "ecircumflex ê edieresis ë igrave ì iacute í icircumflex î idieresis ï eth ð ntilde ñ " +
  "ograve ò oacute ó ocircumflex ô otilde õ divide ÷ oslash ø ugrave ù uacute ú ucircumflex û " +
  "yacute ý thorn þ ydieresis ÿ Euro € quotesinglbase ‚ florin ƒ quotedblbase „ circumflex ˆ " +
  "perthousand ‰ Scaron Š guilsinglleft ‹ Zcaron Ž tilde ˜ trademark ™ scaron š " +
  "guilsinglright › zcaron ž Ydieresis Ÿ minus − fraction ⁄ dotlessi ı Lslash Ł lslash ł " +
  "asciicircum ^ asciitilde ~ grave ` numero № estimated ℮"
).matchAll(/(\S+) (\S+)/gu))
  AGL[pair[1] as string] = pair[2] as string;

export interface GlyphChar {
  text: string;
  smallCaps?: boolean;
  oldstyle?: boolean;
}

/**
 * W-108: the character a standard glyph name stands for, or undefined when the name is not one
 * we can trust ("g123", "glyph45"). Handles AGL names, uniXXXX (several in a row), uXXXX[XX],
 * ligature names (f_i, f_f_l, fi) and the .sc/.smcp and .osf/.oldstyle suffixes.
 */
export function glyphNameToUnicode(name: string): GlyphChar | undefined {
  const [base = "", ...suffixes] = name.split(".");
  const smallCaps = suffixes.some((s) => s === "sc" || s === "smcp" || s === "c2sc");
  const oldstyle = suffixes.some((s) => s === "osf" || s === "oldstyle" || s === "onum");
  const parts = base.split("_");
  let text = "";
  for (const part of parts) {
    const ch = componentChar(part);
    if (ch === undefined) return undefined;
    text += ch;
  }
  if (text === "") return undefined;
  const out: GlyphChar = { text };
  if (smallCaps) out.smallCaps = true;
  if (oldstyle) out.oldstyle = true;
  return out;
}

function componentChar(part: string): string | undefined {
  if (/^[A-Za-z]$/.test(part)) return part;
  if (AGL[part] !== undefined) return AGL[part];
  if (LIGATURE_NAMES[part] !== undefined) return LIGATURE_NAMES[part];
  let m = /^uni((?:[0-9A-F]{4})+)$/.exec(part);
  if (m) {
    const hex = m[1] as string;
    let s = "";
    for (let i = 0; i < hex.length; i += 4) s += fromCode(Number.parseInt(hex.slice(i, i + 4), 16));
    return s.includes("�") ? undefined : s;
  }
  m = /^u([0-9A-F]{4,6})$/.exec(part);
  if (m) {
    const s = fromCode(Number.parseInt(m[1] as string, 16));
    return s === "�" ? undefined : s;
  }
  return undefined;
}

function fromCode(code: number): string {
  // Surrogates and private use are not characters we can use.
  if ((code >= 0xd800 && code <= 0xdfff) || (code >= 0xe000 && code <= 0xf8ff) || code > 0x10ffff) {
    return "�";
  }
  return String.fromCodePoint(code);
}

/** Text with the symbol-font convention undone: U+F020–F0FF stand for U+0020–00FF. */
export function undoSymbolPua(text: string): string {
  return text.replace(SYMBOL_PUA, (ch) =>
    String.fromCharCode((ch.codePointAt(0) as number) - 0xf000),
  );
}

export interface GlyphRepair {
  runs: Run[];
  /** Fonts whose derived mapping the book's words confirmed. */
  accepted: string[];
  /** Fonts with private-use text whose mapping was not confirmed (left unmapped). */
  rejected: string[];
  /** Characters still private-use after repair; these count toward the garble score (W-02). */
  unmapped: number;
}

/**
 * W-108 verification per font: remap a font's private-use text (symbol convention) only when at
 * least GLYPH_MAP_MIN_WORDS of its remapped words were checked and GLYPH_MAP_LEXICON_MIN of them
 * are in the lexicon built from the other, properly mapped fonts.
 */
export function repairSymbolFonts(runs: Run[]): GlyphRepair {
  const lexicon = new Set<string>();
  const suspect = new Set<string>();
  for (const run of runs) {
    if (PRIVATE_USE.test(run.text)) suspect.add(run.font);
  }
  for (const run of runs) {
    if (suspect.has(run.font)) continue;
    for (const w of run.text.match(WORD) ?? []) lexicon.add(w.toLowerCase());
  }
  const accepted: string[] = [];
  const rejected: string[] = [];
  for (const font of suspect) {
    const words = runs
      .filter((r) => r.font === font)
      .flatMap((r) => undoSymbolPua(r.text).match(WORD) ?? []);
    const known = words.filter((w) => lexicon.has(w.toLowerCase())).length;
    if (words.length >= GLYPH_MAP_MIN_WORDS && known >= GLYPH_MAP_LEXICON_MIN * words.length) {
      accepted.push(font);
    } else {
      rejected.push(font);
    }
  }
  const ok = new Set(accepted);
  let unmapped = 0;
  const out = runs.map((r) => {
    if (!ok.has(r.font)) {
      unmapped += [...r.text].filter((c) => PRIVATE_USE.test(c)).length;
      return r;
    }
    const text = undoSymbolPua(r.text);
    unmapped += [...text].filter((c) => PRIVATE_USE.test(c)).length;
    return { ...r, text };
  });
  return { runs: out, accepted, rejected, unmapped };
}

/**
 * W-1081 (WP-BC): what a symbol or dingbat font's codes draw, for the codes used as list
 * bullets. Word and InDesign set bullets in these fonts; pdf.js gives their codes as private
 * use (U+F000 + code, the symbol-font convention) or as the plain Latin-1 letter, which a
 * reader shows as a box or as a stray "r" or "v".
 */
const DINGBAT_FONTS: Array<{ name: RegExp; codes: Record<number, string> }> = [
  { name: /^Symbol/i, codes: { 183: "•" } },
  {
    name: /Wingdings/i,
    codes: {
      108: "●",
      109: "❍",
      110: "■",
      111: "□",
      113: "❑",
      114: "❒",
      118: "❖",
      159: "•",
      167: "▪",
      168: "◻",
      216: "➢",
      252: "✓",
    },
  },
  {
    name: /Dingbats/i,
    codes: { 108: "●", 109: "❍", 110: "■", 111: "❏", 113: "❑", 114: "❒", 117: "◆", 118: "❖" },
  },
];

/**
 * W-1081 (WP-BC): a run of one character in a symbol or dingbat font (its name, without the
 * subset prefix, starts "Symbol" or holds "Wingdings" or "Dingbats") whose code is a bullet in
 * that font is written as the bullet's own character. Only a lone character: a font whose
 * codes pdf.js maps needs nothing, and a longer run is no bullet.
 */
export function mapDingbatBullets(runs: Run[], fontName: (id: string) => string): Run[] {
  return runs.map((r) => {
    const t = r.text.trim();
    if ([...t].length !== 1) return r;
    const name = fontName(r.font).replace(/^[A-Z]{6}\+/, "");
    const font = DINGBAT_FONTS.find((f) => f.name.test(name));
    if (!font) return r;
    const cp = t.codePointAt(0) as number;
    const ch = font.codes[cp >= 0xf000 && cp <= 0xf0ff ? cp - 0xf000 : cp];
    return ch ? { ...r, text: r.text.replace(t, ch) } : r;
  });
}
