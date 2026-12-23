// W-1731: an inline formula that S3 builds from text runs (a fraction set in a line, W-1303) is
// read a second time from the glyphs and rules the PDF draws in its box (W-1730), and the two
// readings are compared in canonical form. Where they agree the runs' text stays. Where the glyph
// reading is sure, holds the same glyphs and keeps every character, and the two differ, the runs
// placed a glyph wrong and the glyph reading is written. Otherwise the runs' text stays: no
// formula is drawn as a picture.

import { layoutIn } from "../extract/math-glyphs.ts";
import { SCRIPT_CLOSE, SUB, SUB_OPEN, SUP_OPEN, SUPER, unmarked } from "../stages/s3-scripts.ts";
import type { Box } from "../types.ts";
import { canonicalSymbols, type EqGlyph, type EqRule } from "./equation-layout.ts";
import { formulaText, textCanonical } from "./equation-text.ts";

/** W-1731: how far past a formula's runs its glyphs may reach and still be read, × its size. */
export const FORMULA_PAD_EM = 0.1;

/** For probes: keep each disagreeing formula's glyphs and rules in its verdict. */
export let debugLayouts = false;
export function setDebugLayouts(on: boolean): void {
  debugLayouts = on;
}

export type FormulaVerdict =
  /** Both readings agree, or there is nothing to read: the runs' text stays. */
  | {
      verdict: "agree" | "none";
      doubts?: string[];
      canon?: string;
      wasCanon?: string;
      counted?: boolean;
      layout?: unknown;
    }
  /** The glyph reading is sure and differs: its text replaces the runs'. */
  | {
      verdict: "replace";
      text: string;
      was: string;
      canon?: string;
      wasCanon?: string;
      counted?: boolean;
      layout?: unknown;
    }
  /** The glyph reading is unsure and differs: the formula is drawn. */
  | {
      verdict: "picture";
      doubts: string[];
      draft: string;
      was: string;
      canon?: string;
      wasCanon?: string;
      counted?: boolean;
      layout?: unknown;
    };

/** The letters, digits and main operators of a text or of glyphs, sorted (for accounting). */
export function symbolsOf(texts: string[]): string {
  // radical signs count too: a lost one leaves its rule to be read as a bar accent
  return [...texts.map((t) => canonicalSymbols(unmarked(t)) + t.replace(/[^√]/g, "")).join("")]
    .sort()
    .join("");
}

/**
 * W-1731: the formula in `box` read from its glyphs and compared with `text`, the reading S3
 * built from its runs. `glyphs` and `rules` are the page's; `lineSize` is the size of the line
 * the formula is set in.
 */
export function checkFormula(
  text: string,
  box: Box,
  size: number,
  glyphs: EqGlyph[],
  rules: EqRule[],
  lineSize = 0,
): FormulaVerdict {
  const pad = FORMULA_PAD_EM * size;
  const layout = layoutIn(glyphs, rules, {
    x: box.x - pad,
    y: box.y - pad,
    width: box.width + 2 * pad,
    height: box.height + 2 * pad,
  });
  if (!layout.glyphs.length) return { verdict: "none" };
  // Glyph accounting: the runs' text holds every letter, digit, operator and root drawn there.
  const drawn = symbolsOf(layout.glyphs.map((g) => g.text));
  const counted = drawn === symbolsOf([text]);
  const read = formulaText(layout, lineSize);
  const was = textCanonical(text);
  const seen = {
    canon: read.canonical,
    wasCanon: was,
    counted,
    ...(debugLayouts ? { layout } : {}),
  };
  if (counted && was === read.canonical) return { verdict: "agree" };
  // only a reading of the same glyphs replaces the runs' text: where the counts differ the box
  // may have caught a neighbour's glyphs or missed some of the formula's own
  if (counted && read.text && lettersOf(read.text) === lettersOf(text)) {
    // a script set on a script, where the runs already hold each letter on or off the line as
    // drawn: the reading only adds the depth, as markup nested in the formula's plain text
    if (nestsScripts(read.text) && placesOf(read.text) === placesOf(text))
      return { verdict: "none", doubts: ["nested"], ...seen };
    return { verdict: "replace", text: read.text, was: text, ...seen };
  }
  // the glyph reading would change a character (a letter's style the runs keep): no verdict
  if (counted && read.text) return { verdict: "none", doubts: ["characters"], ...seen };
  // unsure: the runs' text stays unless it lost or gained glyphs
  if (counted) return { verdict: "none", doubts: read.doubts, ...seen };
  return { verdict: "picture", doubts: read.doubts, draft: read.draft, was: text, ...seen };
}

/** A script character's own letter or digit ("ₖ" → "k"). */
const BASE = new Map<string, string>(
  [...Object.entries(SUPER), ...Object.entries(SUB)].map(([base, script]) => [script, base]),
);

/**
 * W-1731: the letters and digits of a text, each as written (its style kept: "𝔗" is no "T"),
 * scripts as their base letters, sorted. A replacement must keep them: it moves or groups
 * the runs' characters and joins their accents, but never changes one.
 */
export function lettersOf(text: string): string {
  return [...unmarked(text).normalize("NFC")]
    .map((c) => BASE.get(c) ?? (c === "\u00B5" ? "\u03BC" : c))
    .filter((c) => /[\p{L}\p{N}]/u.test(c))
    .sort()
    .join("");
}

/** W-1731: whether a text opens a script inside another script. */
export function nestsScripts(text: string): boolean {
  let depth = 0;
  for (const c of text) {
    if (c === SUB_OPEN || c === SUP_OPEN) {
      if (++depth > 1) return true;
    } else if (c === SCRIPT_CLOSE) depth--;
  }
  return false;
}

/**
 * W-1731: the letters and digits of a text in order, each marked as on the line or in a script
 * (at any depth, raised or lowered alike): "∑ₖⁿᶜ" and "∑ₖ^(n_c)" are both "∑_k_n_c" apart from ∑.
 */
export function placesOf(text: string): string {
  let depth = 0;
  let out = "";
  for (const c of text.normalize("NFC")) {
    if (c === SUB_OPEN || c === SUP_OPEN) depth++;
    else if (c === SCRIPT_CLOSE) depth--;
    else if (BASE.has(c)) out += `_${BASE.get(c)}`;
    else if (/[\p{L}\p{N}]/u.test(c)) out += depth ? `_${c}` : c;
  }
  return out;
}

/** W-1731: a page's thin level strokes as the rules the glyph reader takes. */
export function barRules(bars: Box[] | undefined): EqRule[] {
  return (bars ?? []).map((b) => ({
    x0: b.x,
    x1: b.x + b.width,
    y: b.y + b.height / 2,
    thickness: Math.max(b.height, 0.2),
  }));
}
