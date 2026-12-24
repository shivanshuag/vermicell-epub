// S1 Page triage (W-01…W-03): what kind of page this is, and the counts the give-up rules
// need (garbled text, maths, vertical writing).

import {
  MIN_TEXT_CHARS,
  ROTATION_TOL,
  SCAN_IMAGE_AREA,
  VERTICAL_CHAIN_MIN,
  VERTICAL_STEP_MAX,
} from "../constants.ts";
import { PROFILES } from "../script/registry.ts";
import type { Box, FontInfo, PageInput, PageTriage, RawImage, ScriptSignals } from "../types.ts";
import { isMathFont } from "./fonts.ts";

/**
 * Text "covers the page body" (W-01, scanned with OCR) when it spans at least this share of
 * the page height. The rules leave the measure open; an OCR layer runs the full page, while a
 * caption under a plate does not.
 */
const OCR_TEXT_SPAN = 0.5;
/** W-01 (round A): the share of glyphs painted that makes a page's text drawn, not OCR. */
const VISIBLE_TEXT_MIN_FRACTION = 0.5;

/**
 * A full-page image only counts as a scan when it has at least this many pixels per inch on
 * its long side. The rules leave this open; it keeps tinted background boxes (a few pixels
 * stretched over the page) from making a text page look scanned. Unknown sizes count.
 */
const SCAN_MIN_PPI = 50;

const MATH_CHAR = /[∀-⋿⟀-⟯⦀-⧿⨀-⫿\u{1d400}-\u{1d7ff}]/u;
/**
 * W-02 (changed in language round): combining marks count as letters. Devanagari vowel signs
 * and viramas, Arabic harakat and Hebrew points are a third of the characters of a good page.
 */
const LETTER = /[\p{L}\p{M}]/u;
const PRIVATE_USE = /\p{Co}/u;
const CONTROL = /\p{Cc}/u;
const SPACE = /\s/u;
/**
 * W-92 (changed in WP-BK): decimal digits in any script, and dot leaders (a run of three or more
 * of one dot character, set close or with single spaces between).
 */
const DIGIT = /\p{Nd}/u;
const LEADER = /([.…·‥․])(?: ?\1){2,}/gu;

interface TriageText {
  /** No advance width (W-121); undefined when the extractor gives none. */
  zeroWidth?: boolean;
  text: string;
  font: string;
  box: Box;
  vertical: boolean;
  unmapped: number;
}

export function triagePage(page: PageInput): PageTriage {
  const texts = page.entry === "items" ? fromItems(page) : fromLines(page);
  const fonts: Record<string, FontInfo> = page.fonts;
  const pageArea = page.width * page.height || 1;

  const triage: PageTriage = {
    index: page.index,
    kind: "text",
    chars: 0,
    letters: 0,
    garble: { replacement: 0, privateUse: 0, control: 0, unmapped: 0 },
    mathChars: 0,
    verticalRuns: 0,
    verticalChars: 0,
    largestImageArea: 0,
    imageArea: 0,
  };

  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  let before = "";
  for (const t of texts) {
    const mathFont = isMathFont(fonts[t.font]?.name ?? "");
    // W-157 (WP-L3): S2 drops a U+FFFD that is a piece of a Devanagari glyph; it garbles nothing.
    // W-157 (changed in WP-BK): and of a Thai one. An item of U+FFFD alone leaves the letter
    // before it in place, so a row of pieces after one letter are all pieces.
    const devaPiece = PIECED.test(t.text) || PIECED.test(before.slice(-1));
    if (t.text.trim() && !/^\uFFFD+$/u.test(t.text.trim())) before = t.text;
    let chars = 0;
    for (const ch of t.text) {
      if (SPACE.test(ch)) continue;
      chars++;
      if (LETTER.test(ch)) triage.letters++;
      else if (DIGIT.test(ch)) triage.numerals = (triage.numerals ?? 0) + 1;
      if (ch === "�") {
        if (!devaPiece) triage.garble.replacement++;
      } else if (PRIVATE_USE.test(ch)) triage.garble.privateUse++;
      else if (CONTROL.test(ch)) triage.garble.control++;
      if (mathFont || MATH_CHAR.test(ch)) triage.mathChars++;
    }
    for (const m of t.text.matchAll(LEADER))
      triage.numerals = (triage.numerals ?? 0) + m[0].replaceAll(" ", "").length;
    triage.garble.unmapped += t.unmapped;
    if (t.zeroWidth) {
      triage.zeroWidthLetters =
        (triage.zeroWidthLetters ?? 0) + (t.text.match(/\p{L}/gu) ?? []).length;
    }
    triage.chars += chars;
    if (page.entry === "items" && page.legacyFonts?.includes(t.font))
      triage.legacyChars = (triage.legacyChars ?? 0) + chars;
    if (t.vertical) {
      triage.verticalRuns++;
      triage.verticalChars += chars;
    }
    if (chars > 0) {
      top = Math.min(top, t.box.y);
      bottom = Math.max(bottom, t.box.y + t.box.height);
    }
  }

  const scanLike = page.images.filter((img) => !img.mask && scanResolution(img));
  for (const img of page.images) {
    if (img.mask) continue;
    const share = clippedArea(img.box, page.width, page.height) / pageArea;
    triage.imageArea += share;
  }
  triage.imageArea = Math.min(1, triage.imageArea);
  for (const img of scanLike) {
    const share = clippedArea(img.box, page.width, page.height) / pageArea;
    triage.largestImageArea = Math.max(triage.largestImageArea, share);
  }

  const bigImage = triage.largestImageArea >= SCAN_IMAGE_AREA;
  if (triage.chars > 0 && drawsItsText(page)) triage.drawnText = true;
  if (page.entry === "items" && page.reread) triage.reread = true;
  const textSpan = triage.chars > 0 ? (bottom - top) / page.height : 0;
  if (triage.chars === 0 && page.images.length === 0) triage.kind = "blank";
  else if (triage.chars < MIN_TEXT_CHARS && bigImage) triage.kind = "image-only";
  else if (
    bigImage &&
    triage.chars >= MIN_TEXT_CHARS &&
    textSpan >= OCR_TEXT_SPAN &&
    !triage.drawnText
  ) {
    triage.kind = "scanned-ocr";
  }
  return triage;
}

/**
 * W-01 (changed in round A): a page that draws its text over a big picture is born digital (a
 * slide, a magazine spread, a poster): an OCR layer over a scan is invisible (render mode 3).
 * Visible when VISIBLE_TEXT_MIN_FRACTION of the glyphs are painted; unknown counts as a scan.
 */
function drawsItsText(page: PageInput): boolean {
  const paint = page.glyphPaint;
  if (!paint) return false;
  const all = paint.visible + paint.invisible;
  return all > 0 && paint.visible >= VISIBLE_TEXT_MIN_FRACTION * all;
}

/** W-121 and W-1570 must count the same letters before and after line building. */
export const zeroAdvance = (item: { width: number; size: number }) => item.width < 0.05 * item.size;

function fromItems(page: Extract<PageInput, { entry: "items" }>): TriageText[] {
  const stacked = stackedGlyphs(page.items);
  return page.items.map((item, i) => ({
    text: item.text,
    font: item.font,
    box: item,
    vertical:
      item.dir === "ttb" ||
      Math.abs(normaliseAngle(item.angle)) > 90 - ROTATION_TOL ||
      stacked.has(i),
    unmapped: item.unmapped ?? 0,
    zeroWidth: zeroAdvance(item),
  }));
}

const CJK_GLYPH =
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF\uFE10-\uFE19\uFE30-\uFE4F\u2E80-\u2FDF\u30FC]$/u;

/**
 * W-03 (changed in language round): vertical writing drawn with upright glyphs. Browsers and
 * some layout programs print a vertical CJK column as one upright glyph after another, each a
 * glyph's height below the last at the same x; nothing in the run says "vertical". A chain of
 * at least `VERTICAL_CHAIN_MIN` single CJK glyphs stacked like that, with a step of at most
 * `VERTICAL_STEP_MAX` × their size, counts as vertical text. Single characters in table cells
 * sit a line pitch apart (more than that), so they don't chain.
 */
export function stackedGlyphs(items: Extract<PageInput, { entry: "items" }>["items"]): Set<number> {
  const out = new Set<number>();
  let chain: number[] = [];
  const flush = () => {
    if (chain.length >= VERTICAL_CHAIN_MIN) for (const i of chain) out.add(i);
    chain = [];
  };
  let prev: (typeof items)[number] | undefined;
  items.forEach((item, i) => {
    const text = item.text.trim();
    if (!text) return;
    const single = [...text].length === 1 && CJK_GLYPH.test(text);
    if (!single) {
      flush();
      prev = undefined;
      return;
    }
    const size = item.size || 1;
    const below =
      prev !== undefined &&
      Math.abs(item.x - prev.x) <= 0.15 * size &&
      item.baseline - prev.baseline > 0.5 * size &&
      item.baseline - prev.baseline <= VERTICAL_STEP_MAX * size;
    if (!below) flush();
    chain.push(i);
    prev = item;
  });
  flush();
  return out;
}

const DEVANAGARI = /[\u0900-\u097F\uA8E0-\uA8FF]/u;
/** W-157 (changed in WP-BK): the scripts whose fonts map glyph pieces to U+FFFD (S2 drops them). */
const PIECED = /[\u0900-\u097F\uA8E0-\uA8FF\p{Script=Thai}]/u;
/** W-157: the profiles that say which of their signs sit on nothing. */
const SIGNED = PROFILES.filter((p) => p.orphanSign);
const DEVA_CONSONANT = /[\u0915-\u0939\u0958-\u095F\u0978-\u097F]/u;
/** Dependent vowel signs and the virama: each must follow a consonant (or its nukta). */
const DEVA_SIGN = /[\u093A\u093B\u093E-\u094D\u094E\u094F\u0955-\u0957\u0962\u0963]/u;
const NUKTA = "\u093C";
const LATIN_WORD = /^[\p{Script=Latin}]/u;
/**
 * Legacy Hindi fonts (Kruti Dev, Chanakya…) draw Devanagari with Latin code points; their
 * "words" mix case and punctuation inside: "izFkkvksa", "n'kgjsds", "fdlh&u&fdlh", "l³~dksp".
 */
const ODD_LATIN = /\p{Ll}\p{Lu}|\p{L}[[\];&~¡³|{}\\^%$#@+=<>*]+\p{L}|\p{L}[,.]\p{L}{2}/u;

/** W-121: counts on a page's text that show a text layer mapping glyphs to wrong letters. */
export function scriptSignals(text: string): ScriptSignals {
  const s: ScriptSignals = {
    devanagari: 0,
    badMatras: 0,
    latinLetters: 0,
    latinWords: 0,
    oddLatinWords: 0,
  };
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i] as string;
    if (/[A-Za-z\u00C0-\u024F]/u.test(c)) s.latinLetters++;
    // W-157 (WP-L3): the same count for the scripts whose profile knows its vowel signs.
    const indic = SIGNED.find((p) => p.letter.test(c));
    if (indic) {
      s.indic = (s.indic ?? 0) + 1;
      if (indic.orphanSign?.(chars, i)) s.badIndicSigns = (s.badIndicSigns ?? 0) + 1;
      continue;
    }
    if (!DEVANAGARI.test(c)) continue;
    s.devanagari++;
    if (!DEVA_SIGN.test(c)) continue;
    let p = chars[i - 1] ?? " ";
    if (p === NUKTA) p = chars[i - 2] ?? " ";
    if (!DEVA_CONSONANT.test(p)) s.badMatras++;
  }
  for (const word of text.split(/\s+/)) {
    if (LATIN_WORD.test(word)) {
      s.latinWords++;
      if (ODD_LATIN.test(word)) s.oddLatinWords++;
    }
  }
  return s;
}

function fromLines(page: Extract<PageInput, { entry: "lines" | "blocks" }>): TriageText[] {
  return page.lines.flatMap((line) =>
    line.runs.map((run) => ({
      text: run.text,
      font: run.font,
      box: run,
      vertical: false,
      unmapped: 0,
    })),
  );
}

function scanResolution(img: RawImage): boolean {
  if (!img.pixelWidth || !img.pixelHeight) return true;
  const inches = Math.max(img.box.width, img.box.height) / 72;
  const pixels = img.box.width >= img.box.height ? img.pixelWidth : img.pixelHeight;
  return inches === 0 || pixels / inches >= SCAN_MIN_PPI;
}

function clippedArea(box: Box, width: number, height: number): number {
  const w = Math.min(box.x + box.width, width) - Math.max(box.x, 0);
  const h = Math.min(box.y + box.height, height) - Math.max(box.y, 0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Degrees into (-180, 180]. */
export function normaliseAngle(angle: number): number {
  let a = angle % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}
