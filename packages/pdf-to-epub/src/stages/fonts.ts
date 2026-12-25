// W-59: reading bold, italic, mono and small caps from a font. pdf.js has no style flags on
// text items, so the font's own name (and the few flags pdf.js keeps) is all we have.

import type { FontInfo, FontStyle } from "../types.ts";

const BOLD = new Set([
  "bold",
  "bd",
  "black",
  "heavy",
  "semibold",
  "semibd",
  "demibold",
  "extrabold",
  "ultrabold",
  "ultra",
  "fat",
  // Semibold abbreviations seen in Adobe font names ("GaramondPremrPro-Smbd").
  "smbd",
  "sbd",
  // W-59 (changed in X4 round, fourth pass): URW's abbreviation ("NimbusRomNo9L-Medi", the
  // Times bold of TeX papers; "Regu" is the roman).
  "medi",
]);
/** Bold tokens that a "not bold" token in the same name overrides. */
const WEAK_BOLD = new Set(["demi"]);
const NOT_BOLD = new Set(["medium", "light", "thin", "book", "regular", "roman"]);
const ITALIC = new Set([
  "italic",
  "it",
  "ital",
  "oblique",
  "obl",
  "slanted",
  "inclined",
  "kursiv",
  "cursive",
]);
const MONO_TOKENS = new Set(["mono", "code", "fixed", "typewriter", "menlo", "consolas", "consol"]);
const MONO_SUBSTRINGS = ["courier", "inconsolata", "nimbusmon", "sourcecode", "firacode"];
/**
 * W-59 (WP-F): a font flagged fixed-pitch is mono when at least this many of its glyphs share
 * one advance. Seen: real code fonts (CMTT, SFTT, LMMono, NimbusMon, LibertinusMono) list
 * 22 to 82; flagged side fonts of ligatures, symbols or digits 1 to 10.
 */
export const MONO_MIN_GLYPHS = 16;
const SMALL_CAPS = new Set(["sc", "smallcaps", "caps", "petite"]);

const CJK_FONT = /cjk|sourcehan|hansans|hanserif|noto(sans|serif)(sc|tc|hk|jp|kr)/;

/** W-03: font names that look like maths fonts. */
const MATH_FONT = /CMMI|CMSY|CMEX|MSAM|MSBM|Symbol|STIX.*Math|Cambria ?Math|Math/i;
/**
 * W-1881: the symbol fonts an operating system falls back on for a sign the text's font lacks.
 * They draw arrows, ticks, bullets and pictures (one also has an alphabet, so whole tables are set
 * in it) in any kind of document, and say nothing of maths; the maths signs in them still count as
 * signs.
 */
const FALLBACK_SYMBOL_FONT = /^(Segoe ?UI ?Symbol|Apple ?Symbols|Noto ?Sans ?Symbols)/i;

/** Drops a subset prefix ("ABCDEF+Minion-It" → "Minion-It"). */
export function baseFontName(name: string): string {
  return name.replace(/^[A-Z]{6}\+/, "");
}

/** Splits a font name at -, comma, _, spaces, camelCase boundaries and digits. */
export function fontNameTokens(name: string): string[] {
  return baseFontName(name)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/(\d+)/g, " $1 ")
    .split(/[\s\-,_+]+/)
    .filter(Boolean);
}

export function isFallbackSymbolFont(name: string): boolean {
  return FALLBACK_SYMBOL_FONT.test(baseFontName(name));
}

export function isMathFont(name: string): boolean {
  return MATH_FONT.test(baseFontName(name)) && !isFallbackSymbolFont(name);
}

export function fontStyle(font: FontInfo | undefined): FontStyle {
  const name = baseFontName(font?.name ?? "");
  const tokens = fontNameTokens(name).map((t) => t.toLowerCase());
  const lower = name.toLowerCase().replace(/[\s\-_,]/g, "");

  const strongBold = tokens.some((t) => BOLD.has(t)) || tokens.at(-1) === "b";
  const weakBold = tokens.some((t) => WEAK_BOLD.has(t));
  const notBold = tokens.some((t) => NOT_BOLD.has(t));
  let bold = strongBold || (weakBold && !notBold);
  let italic = tokens.some((t) => ITALIC.has(t));
  // W-59 (changed in X4 round, fourth pass): Linux Libertine's Type 1 names end in a style
  // code after "T" (or "R"): "LinLibertineTB" bold, "TI" italic, "TBI" both, "TZ" semibold.
  const code = /^[RT](B|I|BI|Z|ZI)$/.exec(fontNameTokens(name).at(-1) ?? "")?.[1];
  if (code && tokens.length >= 2) {
    if (/[BZ]/.test(code)) bold = true;
    if (code.includes("I")) italic = true;
  }
  // W-59 (changed in WP-H2): some typesetters' fonts carry the style as a suffix after a dot
  // ("AdvOTf32ed098.B" bold, ".I" italic, ".BI" both; the roman has none).
  const dotted = /\.(B|I|BI|IB)$/.exec(name)?.[1];
  if (dotted) {
    if (dotted.includes("B")) bold = true;
    if (dotted.includes("I")) italic = true;
  }
  let mono =
    tokens.some((t) => MONO_TOKENS.has(t)) || MONO_SUBSTRINGS.some((s) => lower.includes(s));
  // W-59 (changed in language round): in CJK font names "SC" and "TC" mean Simplified and
  // Traditional Chinese ("NotoSerifCJKsc", "SourceHanSans-SC", "NotoSansTC"), not small caps.
  const cjkFont = CJK_FONT.test(lower);
  let smallCaps = tokens.some((t) => SMALL_CAPS.has(t) && !(cjkFont && t === "sc"));

  // TeX's Computer Modern and Latin Modern families encode the style in the name.
  const tex = name.toUpperCase();
  // W-1424: and their bold maths italic and bold symbols (CMMIB, CMBSY).
  if (/^CMBX|^CMB\d|^CMMIB|^CMBSY/.test(tex)) bold = true;
  if (/^CM(BX)?(TI|SL|MI)/.test(tex)) italic = true;
  if (/^CMTT|^SFTT|^CMITT/.test(tex)) mono = true;
  if (/^CMCSC/.test(tex)) smallCaps = true;

  if (font?.bold || font?.black) bold = true;
  if (font?.italic) italic = true;
  // W-59 step 1 (changed in WP-F): the extractor's fixed-pitch flag needs evidence, at least
  // MONO_MIN_GLYPHS glyphs of one advance width. pdf.js sets it on any font whose few widths
  // are equal: a typesetter's side font of ligatures and symbols ("fi", "fl", "≥"), a heading
  // font with one letter, a TeX font of digits (tabular figures, 10 to 14 glyphs).
  if ((font?.mono || font?.family === "monospace") && (font?.pitchGlyphs ?? 0) >= MONO_MIN_GLYPHS)
    mono = true;
  // W-2127: the face of a text layer under a scan says nothing of the print.
  if (font?.unseen) mono = false;
  return { bold, italic, mono, smallCaps, math: isMathFont(name) };
}
