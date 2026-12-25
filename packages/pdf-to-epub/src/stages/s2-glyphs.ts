// W-108 Ligatures and unmapped glyphs (extends W-07 and W-02). Ligatures U+FB00–FB06 are
// expanded by cleanText (s2-characters.ts); here we count them, read characters from glyph
// names when an extractor gives them, and remap symbol-font private-use text, each derived
// mapping accepted per font only when the book's own words confirm it.

import { GLYPH_MAP_LEXICON_MIN, GLYPH_MAP_MIN_WORDS } from "../constants.ts";
import type { Run } from "../types.ts";

const LIGATURE = /[ﬀ-ﬆ]/gu;
const PRIVATE_USE = /[-]/u;
const SYMBOL_PUA = /[-]/gu;
const SYMBOL_PUA_ANY = /[\uF020-\uF0FF]/u;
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
// W-1181 (changed in WP-CH): the glyph list's combining marks.
Object.assign(AGL, {
  gravecomb: "̀",
  acutecomb: "́",
  tildecomb: "̃",
  hookabovecomb: "̉",
  dotbelowcomb: "̣",
});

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

/** A font named only by its resource ("F7", "CIDFont+F7", "T1_0") or not at all. */
const NAMELESS_FONT = /^((CIDFont|Font)\+)?([A-Z]{1,2}\d+(_\d+)?)?$/;

/**
 * W-1081 (WP-BC): a run of one character in a symbol or dingbat font (its name, without the
 * subset prefix, starts "Symbol" or holds "Wingdings" or "Dingbats") whose code is a bullet in
 * that font is written as the bullet's own character. Only a lone character: a font whose
 * codes pdf.js maps needs nothing, and a longer run is no bullet.
 *
 * *(Changed in WP-CH.)* A lone U+F0B7 in a font with no name to go by (a writer's own
 * "CIDFont+F7") is a bullet too: it is the symbol-font code of the bullet Word puts on lists.
 */
export function mapDingbatBullets(runs: Run[], fontName: (id: string) => string): Run[] {
  return runs.map((r) => {
    const t = r.text.trim();
    if ([...t].length !== 1) return r;
    const name = fontName(r.font).replace(/^[A-Z]{6}\+/, "");
    const font = DINGBAT_FONTS.find((f) => f.name.test(name));
    const cp = t.codePointAt(0) as number;
    if (!font) {
      return cp === 0xf0b7 && NAMELESS_FONT.test(name) ? { ...r, text: r.text.replace(t, "•") } : r;
    }
    const ch = font.codes[cp >= 0xf000 && cp <= 0xf0ff ? cp - 0xf000 : cp];
    return ch ? { ...r, text: r.text.replace(t, ch) } : r;
  });
}

/** W-2160: the space after a ring drawn as "o", in ems of its size: a list's, not a word's. */
const RING_GAP_MIN_EM = 0.45;
const RING_GAP_MAX_EM = 4;
const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;
/** W-2160: an "o" in the font of the text stands this far from it, on two rows or more. */
const RING_TAB_EM = 1;

/**
 * W-2160 (new in WP-IB): a word processor draws the ring of a list's second level, and of answer
 * options, as the letter "o" of a fixed-pitch font. An "o" alone, with nothing right before it on
 * its row, is written as "◦" in two cases: it is fixed-pitch and the text a list's space after it is
 * not (in a program's listing both are); or, whatever the fonts, it is the first thing on its row, a
 * tab parts it from the text, and another row of the page has an "o" and a text at the same two
 * places. After other text it may be a word in a table's column: "o" is "or" in Spanish.
 */
export function mapRingBullets(runs: Run[]): Run[] {
  const rings = new Map<Run, { run: Run; after: Run; gap: number; first: boolean }>();
  for (const r of runs) {
    if (r.text.trim() !== "o") continue;
    const row = runs.filter(
      (o) => o !== r && o.text.trim() && Math.abs(o.baseline - r.baseline) < 0.2 * r.size,
    );
    const gap = (a: Run, b: Run) => (b.x - a.x - a.width) / r.size;
    const left = row.filter((o) => o.x < r.x).sort((a, b) => b.x - a.x)[0];
    const right = row.filter((o) => o.x > r.x).sort((a, b) => a.x - b.x)[0];
    // Text that runs from right to left has its ring at the right.
    const rtl = !!left && RTL_LETTER.test(left.text);
    const [before, after] = rtl ? [right, left] : [left, right];
    const space = (o: Run) => (o.x < r.x ? gap(o, r) : gap(r, o));
    if (!after || (before && space(before) < RING_GAP_MAX_EM)) continue;
    const g = space(after);
    if (g >= RING_GAP_MIN_EM && g <= RING_GAP_MAX_EM)
      rings.set(r, { run: r, after, gap: g, first: !before });
  }
  const near = (a: Run, b: Run) => {
    const end = (o: Run) => (RTL_LETTER.test(o.text) ? o.x + o.width : o.x);
    return Math.abs(end(a) - end(b)) < 0.1 * a.size;
  };
  const drawn = [...rings.values()].filter(
    (a, _, all) =>
      (a.run.style.mono && !a.after.style.mono) ||
      (a.first &&
        a.gap >= RING_TAB_EM &&
        all.some((b) => b !== a && near(a.run, b.run) && near(a.after, b.after))),
  );
  if (!drawn.length) return runs;
  const ring = new Set(drawn.map((d) => d.run));
  return runs.map((r) =>
    ring.has(r) ? { ...r, text: r.text.replace("o", "◦"), style: { ...r.style, mono: false } } : r,
  );
}

/**
 * W-1246 (new in WP-CH): what the codes of the classic symbol fonts draw, as Unicode. A font
 * of this kind that a writer embeds with a "symbol" map gives its text as U+F020–F0FF (the
 * code plus U+F000), so readers show boxes or "?". The code is the font's own encoding:
 * Adobe's Symbol encoding (Greek, maths signs, arrows; "SymbolMT", the URW clones), Microsoft's
 * Wingdings and Wingdings 3, and ITC Zapf Dingbats, each as published by its maker. Where the
 * standard character lies outside the Basic Multilingual Plane (Wingdings' heavy arrows) or
 * only names a piece of a drawn sign, the nearest plain one stands in (➡ for 🡪), since
 * reading devices carry no fonts for those planes. Codes left out (Wingdings' pictures with
 * no plain equivalent) stay as they are.
 */
const SYMBOL_ENCODING = encodingTable(
  0x20,
  " !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼",
  0xa0,
  "€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪",
  0xf1,
  "⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭",
);
const WINGDINGS = encodingTable(
  0x22,
  "✂✁",
  0x28,
  "☎✆",
  0x36,
  "⌛",
  0x3e,
  "✇✍",
  0x41,
  "✌",
  0x45,
  "☜☞☝☟",
  0x4a,
  "☺",
  0x4c,
  "☹",
  0x4e,
  "☠",
  0x51,
  "✈☼",
  0x54,
  "❄",
  0x56,
  "✞",
  0x58,
  "✠✡☪☯ॐ☸♈♉♊♋♌♍♎♏♐♑♒♓",
  0x6c,
  "●❍■□",
  0x71,
  "❑❒⬧⧫◆❖⬥⌧",
  0x7a,
  "⌘",
  0x80,
  "⓪①②③④⑤⑥⑦⑧⑨⑩⓿❶❷❸❹❺❻❼❽❾❿",
  0x9e,
  "·•▪○",
  0xa4,
  "◉◎",
  0xa7,
  "▪◻",
  0xaa,
  "✦★✶✴✹✵",
  0xb1,
  "⌖⟡⌑",
  0xb5,
  "✪✰",
  0xd5,
  "⌫⌦",
  0xd8,
  "➢",
  0xdf,
  "⬅➡⬆⬇⬉⬈⬋⬊⬅➡⬆⬇⬉⬈⬋⬊⇦⇨⇧⇩⬄⇳",
  0xfb,
  "✗✓☒☑",
);
const WINGDINGS_3 = encodingTable(0x21, "←→↑↓", 0x74, "◄►");
/** Zapf Dingbats: Unicode's Dingbats block follows its order, less the signs coded elsewhere. */
const ZAPF_DINGBATS = (() => {
  const t: Record<number, string> = {};
  for (let c = 0x21; c <= 0x7e; c++) t[c] = String.fromCodePoint(0x2700 + c - 0x20);
  const moved: Record<number, string> = {
    37: "☎",
    42: "☛",
    43: "☞",
    72: "★",
    108: "●",
    110: "■",
    115: "▲",
    116: "▼",
    117: "◆",
    119: "◗",
  };
  Object.assign(t, moved);
  for (let c = 0x80; c <= 0x8d; c++) t[c] = String.fromCodePoint(0x2768 + c - 0x80);
  for (let c = 0xa1; c <= 0xa7; c++) t[c] = String.fromCodePoint(0x2761 + c - 0xa1);
  Object.assign(t, { 168: "♣", 169: "♦", 170: "♥", 171: "♠" });
  for (let c = 0xac; c <= 0xb5; c++) t[c] = String.fromCodePoint(0x2460 + c - 0xac);
  for (let c = 0xb6; c <= 0xd3; c++) t[c] = String.fromCodePoint(0x2776 + c - 0xb6);
  Object.assign(t, { 212: "➔", 213: "→", 214: "↔", 215: "↕" });
  for (let c = 0xd8; c <= 0xef; c++) t[c] = String.fromCodePoint(0x2798 + c - 0xd8);
  for (let c = 0xf1; c <= 0xfe; c++) t[c] = String.fromCodePoint(0x27b1 + c - 0xf1);
  return t;
})();

/** A code table from (first code, characters) pairs, one character per code from the first. */
function encodingTable(...pairs: Array<number | string>): Record<number, string> {
  const t: Record<number, string> = {};
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    let code = pairs[i] as number;
    for (const ch of pairs[i + 1] as string) t[code++] = ch;
  }
  return t;
}

/** W-1246: the encoding a font's name (without its subset prefix) says it has. */
function encodingOf(name: string): Record<number, string> | undefined {
  const n = name.replace(/^[A-Z]{6}\+/, "").replace(/[\s_]/g, "");
  if (/^(Symbol(MT|PS)?|StandardSym(L|bolsPS)?)([,-].*)?$/i.test(n)) return SYMBOL_ENCODING;
  if (/^Wingdings-?3([,-].*)?$/i.test(n)) return WINGDINGS_3;
  if (/^Wingdings(MT)?([,-].*)?$/i.test(n)) return WINGDINGS;
  if (/^(ITC)?ZapfDingbats|^Dingbats([,-].*)?$/i.test(n)) return ZAPF_DINGBATS;
  return undefined;
}

/**
 * W-1246: each run in a font that W-1246 names has its U+F020–F0FF characters written as what
 * that code draws in the font's encoding. Characters with no entry are left for W-108.
 */
export function mapSymbolEncodings(runs: Run[], fontName: (id: string) => string): Run[] {
  const cache = new Map<string, Record<number, string> | undefined>();
  return runs.map((r) => {
    if (!SYMBOL_PUA_ANY.test(r.text)) return r;
    if (!cache.has(r.font)) cache.set(r.font, encodingOf(fontName(r.font)));
    const table = cache.get(r.font);
    if (!table) return r;
    const text = r.text.replace(
      SYMBOL_PUA,
      (ch) => table[(ch.codePointAt(0) as number) - 0xf000] ?? ch,
    );
    return text === r.text ? r : { ...r, text };
  });
}
