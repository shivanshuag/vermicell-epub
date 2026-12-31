// S2 Characters and spaces (W-04…W-09). Per run: geometry, rotation, tags, duplicates and
// character cleanup. Space insertion and letter-spacing (W-08, W-09) need a run's neighbours
// on its baseline, so S3 calls them once runs are grouped into lines.

import {
  LETTERSPACE_UNIFORMITY,
  OVERPRINT_TOL,
  ROTATION_TOL,
  SENTENCE_SPACE_MIN_EM,
  SHADOW_TOL,
  SPACE_FILL_MAX_EM,
  SPACE_MIN_EM,
  SPACE_MIN_EM_FONT_CHANGE,
  SUPSUB_MIN_SHIFT_EM,
  TAB_GAP_EM,
} from "../constants.ts";
import { repeatedSignDropped } from "../script/devanagari.ts";
import { normaliseText } from "../script/registry.ts";
import {
  marksDoubled,
  plainThaiForms,
  repeatedThaiMarkDropped,
  settleDoubledTones,
  splitSaraAm,
} from "../script/thai.ts";
import type {
  BlocksPage,
  Box,
  CleanRuns,
  Gap,
  ItemsPage,
  LineRun,
  LinesPage,
  PathBox,
  RawItem,
  Run,
  SpaceBox,
} from "../types.ts";
import { fontStyle } from "./fonts.ts";
import { normaliseAngle } from "./s1-page-triage.ts";
import { inlineDelimiters } from "./s2-delimiters.ts";
import { CASED, CJK_CHAR, CJK_PUNCT, FOLLOWING_SIGN, isCjk, UNSPACED_CHAR } from "./scripts.ts";

const THAI = /\p{Script=Thai}/u;

// W-2590: a math accent recorded before its base may be drawn over the
// following letter, across a prose space and font transition.
function followingMathAccentOwner(
  page: ItemsPage,
  order: number,
  mark: RawItem,
  previous: Run,
): number | undefined {
  const nextOrder = order + (page.items[order + 1]?.text.trim() === "" ? 2 : 1);
  const next = page.items[nextOrder];
  if (
    !next ||
    mark.dir !== "ltr" ||
    previous.dir !== "ltr" ||
    next.dir !== "ltr" ||
    Math.abs(normaliseAngle(mark.angle)) > ROTATION_TOL ||
    Math.abs(normaliseAngle(next.angle)) > ROTATION_TOL ||
    !/math/i.test(page.fonts[mark.font]?.name ?? "") ||
    /math/i.test(page.fonts[previous.font]?.name ?? "") ||
    !/(?:\p{L}\p{M}*){2}$/u.test(previous.text.trimEnd()) ||
    previous.font === next.font ||
    !/math|italic|oblique|It$/i.test(page.fonts[next.font]?.name ?? "") ||
    !/^\p{L}$/u.test(next.text.trim()) ||
    next.width <= 0 ||
    (nextOrder === order + 1 && page.items[order - 1]?.text.trim() !== "")
  ) {
    return;
  }

  const tolerance = OVERPRINT_TOL * next.size;
  const markCenter = mark.x + mark.width / 2;
  if (
    Math.abs(previous.baseline - next.baseline) <= tolerance &&
    mark.baseline <= next.baseline + tolerance &&
    next.baseline - mark.baseline < next.size / 2 &&
    mark.x > previous.x + previous.width &&
    markCenter >= next.x - tolerance &&
    markCenter <= next.x + next.width + tolerance
  ) {
    return nextOrder;
  }
}

export function cleanRuns(page: ItemsPage): CleanRuns {
  const delimiters = inlineDelimiters(page);
  const runs: Run[] = [];
  const rotated: Run[] = [];
  const spaces: SpaceBox[] = [];
  const styles = new Map<string, Run["style"]>();
  let previous: Run | undefined;
  let pendingAccent: string | undefined;
  let mathAccent: { order: number; mark: string } | undefined;
  // W-157 (changed in WP-BK): whether this page's fonts map every Thai mark twice, and a sara am
  // split over two items (the ring as U+FFFD at the end of one, sara aa starting the next).
  const thaiPage = THAI.test(page.items.map((i) => i.text).join(""));
  const doubling = thaiPage ? marksDoubled(page.items.map((i) => i.text)) : true;
  let carried: { order: number; text: string } | undefined;
  let pendingOver = false;
  let negated = -1;

  page.items.forEach((item, order) => {
    let raw = carried?.order === order ? carried.text : item.text;
    carried = undefined;
    const following = page.items[order + 1];
    if (following && Math.abs(following.baseline - item.baseline) < item.size) {
      const split = splitSaraAm(raw, following.text);
      if (split) {
        raw = split[0];
        carried = { order: order + 1, text: split[1] };
      }
    }
    const fontName = page.fonts[item.font]?.name ?? "";
    // W-1711: legacy TeX CM math fonts use a different encoding from OMS.
    if (/(?:^|\+)TeX_CM_Maths_Symbols$/.test(fontName)) {
      // A spacing item from a nearby script may separate two overlaid marks.
      const at = order + (following?.text === " " ? 2 : 1);
      const relation = page.items[at];
      if (
        raw === "6" &&
        item.width === 0 &&
        relation?.font === item.font &&
        /^[¼=]/u.test(relation.text) &&
        Math.abs(item.x - relation.x) < 0.02 * item.size &&
        Math.abs(item.baseline - relation.baseline) < 0.02 * item.size &&
        Math.abs(item.size - relation.size) < 0.02 * item.size
      ) {
        negated = at;
        return;
      }
      if (order === negated) raw = raw.replace(/^[¼=]/u, "≠");
      raw = raw
        .replace(/¼/g, "=")
        .replace(/ð/g, "(")
        .replace(/Þ/g, ")")
        .replace(/þ/g, "+")
        .replace(/·\s*·\s*·/gu, "⋯");
      // A null may stand for anything. Require the minus advance before a
      // digit sharing the raised baseline, and a larger base to its left.
      const digit = following?.text === " " ? page.items[order + 2] : following;
      if (
        raw === "\0" &&
        digit &&
        /^\d/.test(digit.text) &&
        previous &&
        item.size < 0.85 * previous.size &&
        previous.baseline > item.baseline + 0.15 * previous.size &&
        previous.baseline < item.baseline + 0.75 * previous.size &&
        Math.abs(previous.x + previous.width - item.x) < 0.2 * previous.size &&
        Math.abs(digit.baseline - item.baseline) < 0.02 * item.size &&
        Math.abs(digit.size - item.size) < 0.02 * item.size &&
        Math.abs((digit.x - item.x) / item.size - 7 / 9) < 0.03
      ) {
        raw = "−";
        item = { ...item, width: digit.x - item.x };
      }
    } else if (/(?:^|\+)TeX_CM_Maths_Italic$/.test(fontName))
      raw = raw.replace(/:/g, ".").replace(/;/g, ",");
    // W-1712: CMEX vertical extenders advance six tenths of an em down the
    // stack. The font box covers even the tallest bracket in the font.
    if (
      /(?:^|\+)CMEX10$/.test(fontName) &&
      /^[∣∥]$/u.test(raw) &&
      item.height > 3 * item.size &&
      [page.items[order - 1], following].some(
        (n) =>
          n &&
          n.font === item.font &&
          n.text === raw &&
          Math.abs(n.x - item.x) < 0.02 * item.size &&
          Math.abs(n.size - item.size) < 0.02 * item.size &&
          Math.abs(Math.abs(n.baseline - item.baseline) / item.size - 0.6) < 0.02,
      )
    ) {
      item = { ...item, y: item.baseline, height: 0.6 * item.size };
    }
    // W-1340: a symbol font's codes under 32 are its relations and operators (OMS), not
    // control characters to strip.
    if (TEX_SYMBOL_FONT.test(fontName) && hasLowCodes(raw)) raw = omsLowCodes(raw);
    if (thaiPage) raw = plainThaiForms(raw);
    let text = cleanText(raw, raw.includes(" ") && betweenFallbackLetters(page, order));
    // W-1300: TeX symbol and maths-italic glyphs the text layer gave as their codes.
    if (TEX_SYMBOL_FONT.test(fontName) && /[67<=]/.test(text)) text = texSymbols(text);
    else if (TEX_MATH_ITALIC_FONT.test(fontName)) text = operatorNames(text.replace(/`/g, "ℓ"));
    // W-1424: a TeX maths alphabet's letters given as plain ones.
    text = mathAlphabet(text, fontName);
    // W-116: TeX's spacing accents ("Schr¨odinger") become the accented letter, outside maths.
    if (
      SPACING_ACCENT.test(text) &&
      !/CMSY|CMMI|CMEX|Math|Symbol/i.test(page.fonts[item.font]?.name ?? "")
    )
      text = composeAccents(text);
    if (text.trim() === "") {
      if (text !== "" && Math.abs(normaliseAngle(item.angle)) <= ROTATION_TOL) {
        spaces.push({
          x: item.x,
          y: item.baseline - item.size / 2,
          width: item.width,
          height: 0,
          ...(thaiPage && doubling && { doubledSigns: true as const }),
        });
      }
      return;
    }

    // W-1299: a cedilla or ogonek opening an item, drawn back under the last letter of the
    // item before, belongs to that letter.
    if (
      previous &&
      /^[¸˛]/u.test(text) &&
      !/CMSY|CMMI|CMEX|Math|Symbol/i.test(page.fonts[item.font]?.name ?? "")
    ) {
      const hung = hangingAccent(previous, item, text);
      if (hung !== undefined) {
        if (hung.trim() === "") {
          widenOver(previous, item);
          return;
        }
        text = hung;
      }
    }

    // W-116: a spacing accent drawn as its own item goes on the letter drawn under it.
    if (
      SPACING_ACCENT_ONLY.test(text.trim()) &&
      !page.fonts[item.font]?.name?.match(/CMSY|CMMI|CMEX|Math|Symbol/i)
    ) {
      const next = page.items[order + 1];
      // W-2203: drawn over the end of the item before, it is that letter's
      if (previous && !overStart(item, next) && accentOverEnd(previous, item, text.trim())) return;
      if (
        next &&
        Math.abs(next.baseline - item.baseline) < item.size &&
        Math.abs(next.x - item.x) < item.size
      ) {
        pendingAccent = text.trim();
        // W-116 (changed in WP-BO): drawn over the letter, its middle above the letter's box.
        pendingOver = overStart(item, next);
        return;
      }
    }
    if (pendingAccent) {
      text = carryAccent(pendingAccent, text, pendingOver);
      pendingAccent = undefined;
    }

    // W-07: combining marks drawn as their own item belong to the letter before them.
    if (/^\p{M}+$/u.test(text.trim())) {
      const mark = text.trim();
      if (previous && /^[\u0302\u0307]$/u.test(mark)) {
        const owner = followingMathAccentOwner(page, order, item, previous);
        if (owner !== undefined) {
          mathAccent = { order: owner, mark };
          return;
        }
      }
      if (previous && Math.abs(previous.baseline - item.baseline) < previous.size) {
        // W-157 (WP-L3): the profile's cleanup again over the joined text ("वा" + "ा"); a
        // sign it drops still drew ink, so the run keeps its width.
        const joined = (previous.text + text.trim()).normalize("NFC");
        previous.text = normaliseText(joined);
        if (previous.text !== joined) widenOver(previous, item);
      }
      return;
    }
    text = text.normalize("NFC");
    // W-157 (WP-L3): a vowel sign the item before already ended on, given again.
    if (previous && Math.abs(previous.baseline - item.baseline) < previous.size) {
      text = repeatedSignDropped(previous.text, text, item.width === 0);
      // W-157 (changed in WP-BK): the same for Thai marks and pieces.
      text = repeatedThaiMarkDropped(previous.text, text, doubling);
      if (text.trim() === "") {
        widenOver(previous, item);
        return;
      }
    }

    if (mathAccent?.order === order) {
      text = text.replace(/\S(?=\s*$)/u, `$&${mathAccent.mark}`).normalize("NFC");
      mathAccent = undefined;
    }

    let style = styles.get(item.font);
    if (!style) {
      style = fontStyle(page.fonts[item.font]);
      const capitals = symbolCapitals(fontName, page.fonts[item.font]?.namedCapitals);
      if (capitals) style.mathCapitals = capitals;
      styles.set(item.font, style);
    }
    // W-41, W-109 (changed in language round): a fixed-pitch or "SC" font says nothing about
    // text without case. CJK fonts are fixed-pitch, and "NotoSerifSC" is Simplified Chinese.
    if (style.mono && UNSPACED_CHAR.test(text)) style = { ...style, mono: false };
    if (style.smallCaps && !CASED.test(text) && /\p{L}/u.test(text)) {
      style = { ...style, smallCaps: false };
    }
    const run: Run = {
      text,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      baseline: item.baseline,
      size: item.size,
      font: item.font,
      style,
      dir: item.dir === "rtl" ? "rtl" : "ltr",
      order,
    };
    if (item.artifact) run.artifact = true;
    if (item.mcid) run.mcid = item.mcid;
    if (item.setApart) run.setApart = true;

    // W-04: text off horizontal, or in vertical writing, never joins body lines.
    if (item.dir === "ttb" || Math.abs(normaliseAngle(item.angle)) > ROTATION_TOL) {
      // W-1411: its angle says on which side of its origin its glyphs are drawn.
      if (item.dir !== "ttb") run.angle = item.angle;
      rotated.push(run);
      return;
    }
    runs.push(run);
    previous = run;
  });

  // W-157 (changed in WP-BK): a Thai tone mark twice before sara aa, settled for the page.
  for (const run of runs) run.text = settleDoubledTones(run.text, doubling);
  // W-1300: the arrow drawn after a maps-to stem is part of the "↦".
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i] as Run;
    run.text = run.text.replace(/↦\s*→/gu, "↦");
    const next = runs[i + 1];
    // W-1300: TX and PX also encode the maps-to stem as 7. It occupies no space
    // and is printed directly over an arrow. Keep any text trailing that arrow.
    if (
      run.text === "7" &&
      run.width === 0 &&
      next?.text.startsWith("→") &&
      next.font === run.font &&
      next.x === run.x &&
      next.baseline === run.baseline &&
      /(?:^|\+)[tp]xsys?$/i.test(page.fonts[run.font]?.name ?? "")
    ) {
      next.text = `↦${next.text.slice(1)}`;
      runs.splice(i, 1);
      continue;
    }
    if (!run.text.endsWith("↦") || !next || !/^\s*→/u.test(next.text)) continue;
    next.text = next.text.replace(/^\s*→/u, "");
    if (next.text.trim() !== "") continue;
    widenOver(run, next);
    runs.splice(i + 1, 1);
  }
  // W-2080: a square that gathers small paths is no shape of the page.
  const shapes = (page.paths ?? []).filter((p) => !p.gathered);
  // W-1423: an end-of-proof square drawn as rules is the line's last character.
  // W-2080: one past the page's edge, of a drawing cut there, is not seen.
  const seen = shapes.filter((p) => p.box.x + p.box.width <= page.width);
  runs.push(...drawnProofMarks(seen, runs));
  const overprints: Run[] = [];
  // W-1301: level rules, for fraction bars between stacked scripts (S3).
  const bars = shapes
    .filter((p) => !p.furniture && !p.shading && p.box.height * 3 <= p.box.width)
    .map((p) => p.box);
  return {
    runs: removeOverprints(runs, overprints),
    rotated,
    spaces,
    overprints,
    bars,
    ...(delimiters?.length ? { delimiters } : {}),
  };
}

/**
 * W-1299 (new in WP-DN): TeX draws a cedilla or ogonek after its letter, moved back under it,
 * and the text layer often starts a new item there ("Berfin S" then "¸ ims", the space being the
 * extractor's for the step forward after the mark). The mark goes on the item before's last
 * letter when the item starts on its baseline inside that item's box and Unicode has the
 * accented letter; a space after the mark is dropped when a lowercase letter follows (the word
 * runs on). Returns the item's text without the mark, or undefined to leave it.
 */
function hangingAccent(
  previous: Run,
  item: { x: number; baseline: number; size: number },
  text: string,
): string | undefined {
  if (Math.abs(previous.baseline - item.baseline) > item.size / 2) return undefined;
  const right = previous.x + previous.width;
  if (item.x >= right || item.x < previous.x) return undefined;
  const chars = [...previous.text];
  const last = chars.at(-1) ?? "";
  if (!/\p{L}/u.test(last)) return undefined;
  const composed = composeAccents(last + (text[0] as string));
  if ([...composed].length !== 1) return undefined;
  previous.text = chars.slice(0, -1).join("") + composed;
  return text.slice(1).replace(/^ (?=\p{Ll})/u, "");
}

type Placed = { x: number; width: number; baseline: number; size: number; text: string };

/** The width of one letter of an item, as far as its box tells. */
const letterWidth = (item: { width: number; text: string }) =>
  item.width / Math.max(1, [...item.text.trim()].length);

/** Whether an accent of its own is drawn over the item after it: over its first letter. */
function overStart(accent: Placed, next: Placed | undefined): boolean {
  if (!next) return false;
  const middle = accent.x + accent.width / 2;
  return middle >= next.x && middle <= next.x + next.width;
}

/**
 * W-2203: an accent of its own, set in another font than its letter's, whose middle lies over
 * the last letter of the run before goes on that letter, when Unicode has the letter with it.
 */
function accentOverEnd(previous: Run, item: Placed, accent: string): boolean {
  if (Math.abs(previous.baseline - item.baseline) > item.size / 2) return false;
  const end = previous.x + previous.width;
  const middle = item.x + item.width / 2;
  if (middle >= end || middle < end - LAST_LETTER * letterWidth(previous)) return false;
  const chars = [...previous.text];
  const composed = accentedLetter(chars.at(-1) ?? "", accent);
  if (!composed) return false;
  previous.text = chars.slice(0, -1).join("") + composed;
  return true;
}
/** W-2203: how wide a run's last letter may be, in its letters' mean width. */
const LAST_LETTER = 1.5;

/**
 * W-1340 (new in WP-DR): the first 32 codes of TeX's OMS encoding (Computer Modern's symbol
 * fonts), which a text layer with no Unicode map for the glyph gives as control characters:
 * "∂λλ̃ \u001d 1" is "∂λλ̃ ≫ 1".
 */
const OMS_LOW = "−·×∗÷⋄±∓⊕⊖⊗⊘⊙◯∘•≍≡⊆⊇≤≥⪯⪰∼≈⊂⊃≪≫≺≻";
const OMS_LOW_CHARS = [...OMS_LOW];
function hasLowCodes(text: string): boolean {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) < 0x20) return true;
  return false;
}
function omsLowCodes(text: string): string {
  let out = "";
  for (const c of text) {
    const code = c.charCodeAt(0);
    out += code < 0x20 ? (OMS_LOW_CHARS[code] ?? c) : c;
  }
  return out;
}

/**
 * W-1300: Computer Modern's symbol fonts (TeX's OMS encoding) and maths italic (OML). W-1356:
 * Latin Modern's ("LMMathSymbols10-Regular", "LMMathItalic7-Bold") use the same encodings.
 */
const TEX_SYMBOL_FONT = /(?:^|\+)(?:CMB?SY\d+|LMMathSymbols\d+(?:-\w+)?)$/i;
const TEX_MATH_ITALIC_FONT = /(?:^|\+)(?:CMMIB?\d+|LMMathItalic\d+(?:-\w+)?)$/i;
/**
 * W-1300 (new in WP-DN): in an OMS font the codes of "6", "7", "<" and "=" are the negation
 * slash (\not), the maps-to stem (\mapsto is it and a right arrow), ℜ and ℑ; the font has
 * no glyph for the ASCII characters. A text layer that cannot name those glyphs gives the codes,
 * so "i 6= j", "x 7→ f(x)", "<[z]". The slash becomes U+0338 (W-12 then makes "≠"), the stem
 * "↦" (the arrow after it is dropped); in OML, "`" is ℓ.
 */
function texSymbols(text: string): string {
  return text.replace(/[67<=]/g, (c) => ({ "6": "\u0338", "7": "↦", "<": "ℜ", "=": "ℑ" })[c] ?? c);
}

/**
 * W-1423 (new in WP-DV, changed in WP-DX): an end-of-proof mark TeX draws as rules (amsthm's \qedsymbol, an
 * open box of four rules, or a filled one) is no glyph, so the text layer has none: every proof
 * ended without its mark. A square (sides within PROOF_MARK_SQUARE of each other) drawn as one
 * path or as four (two level rules, two upright ones meeting at its corners), whose side is
 * PROOF_MARK_MIN to PROOF_MARK_MAX of the size of the text it sits on, with its foot on that
 * text's baseline, nothing after it on that baseline for PROOF_MARK_CLEAR em and no drawn ink
 * between the line's end and it, is the line's last character, after its maths: "□" for an
 * open box, "■" for a filled one. A box drawn before words (a check box, a bullet) has words
 * after it, and a chart's marker has the chart's ink beside it; both are left alone.
 */
const PROOF_MARK_SQUARE = 0.2;
const PROOF_MARK_MIN = 0.3;
const PROOF_MARK_MAX = 1.0;
const PROOF_MARK_CLEAR = 2;
const PROOF_MARK_LINE = 0.7;
function drawnProofMarks(paths: PathBox[], runs: Run[]): Run[] {
  const out: Run[] = [];
  const near = (a: number, b: number, d: number) => Math.abs(a - b) <= d;
  const squares: Array<{ box: Box; filled: boolean }> = [];
  for (const p of paths) {
    const b = p.box;
    const side = Math.max(b.width, b.height);
    if (side > 0 && side <= 20 && near(b.width, b.height, PROOF_MARK_SQUARE * side))
      squares.push({ box: b, filled: p.fill });
  }
  // Four rules: a level one on top, one under it a side apart, upright ones at both ends.
  const level = paths.filter(
    (p) => p.box.width > 0 && p.box.width <= 20 && p.box.height <= 0.15 * p.box.width,
  );
  const upright = paths.filter(
    (p) => p.box.height > 0 && p.box.height <= 20 && p.box.width <= 0.15 * p.box.height,
  );
  for (const top of level) {
    const t = top.box;
    const d = PROOF_MARK_SQUARE * t.width;
    const foot = level.find(
      (q) =>
        q !== top &&
        near(q.box.x, t.x, d) &&
        near(q.box.width, t.width, d) &&
        near(q.box.y - t.y, t.width, d),
    );
    if (!foot) continue;
    const sides = upright.filter(
      (q) =>
        near(q.box.y, t.y, d) &&
        near(q.box.height, foot.box.y - t.y, d) &&
        (near(q.box.x, t.x, d) || near(q.box.x, t.x + t.width, d)),
    );
    if (
      !sides.some((q) => near(q.box.x, t.x, d)) ||
      !sides.some((q) => near(q.box.x, t.x + t.width, d))
    )
      continue;
    squares.push({
      box: { x: t.x, y: t.y, width: t.width, height: foot.box.y + foot.box.height - t.y },
      filled: false,
    });
  }
  for (const { box, filled } of squares) {
    const side = Math.max(box.width, box.height);
    const foot = box.y + box.height;
    const left = runs.filter((r) => r.x + r.width <= box.x + 0.1 * side);
    // The line's last glyph on its baseline, maths too: skipping maths set the mark after the
    // last word, inside a formula that ends the line.
    const before = left
      .filter((r) => near(r.baseline, foot, 0.25 * r.size))
      .sort((a, b) => b.x + b.width - (a.x + a.width))[0];
    if (!before || side < PROOF_MARK_MIN * before.size || side > PROOF_MARK_MAX * before.size)
      continue;
    // The line's end: its last ink, scripts and a fraction's parts included.
    const end = Math.max(
      ...left
        .filter((r) => near(r.baseline, before.baseline, PROOF_MARK_LINE * before.size))
        .map((r) => r.x + r.width),
    );
    // Only space between the line's end and the mark: drawn ink there (a chart's axes, its
    // other markers) makes the square part of a picture beside the text.
    const x0 = end + 0.1 * side;
    const x1 = box.x - 0.1 * side;
    if (
      paths.some(
        (p) =>
          p.box.x < x1 &&
          p.box.x + p.box.width > x0 &&
          p.box.y < foot &&
          p.box.y + p.box.height > box.y &&
          // A frame or a tint round the text and the mark both is no ink between them.
          !(p.box.x <= x0 && p.box.x + p.box.width >= box.x + box.width),
      )
    )
      continue;
    if (
      runs.some(
        (r) =>
          near(r.baseline, foot, r.size) &&
          r.x >= box.x - 0.1 * side &&
          r.x < box.x + box.width + PROOF_MARK_CLEAR * before.size,
      )
    )
      continue;
    if (out.some((o) => near(o.x, box.x, 1) && near(o.baseline, before.baseline, 1))) continue;
    // Set after the text it ends, not where it is drawn: a mark set flush right would make
    // the paragraph's short last line look full, and the next paragraph run on (S9).
    out.push({
      ...before,
      text: filled ? "■" : "□",
      x: end + 0.25 * before.size,
      width: box.width,
      style: { ...before.style, bold: false, italic: false, math: false },
      artifact: undefined,
      mcid: undefined,
    });
  }
  return out;
}

/**
 * W-1425 (new in WP-DV): an operator's name typed as maths letters ("$Tr(K)$", "$Var$") is set
 * with each capital's italic correction after it, and the text layer reads that gap as a space:
 * "1/N T r(K)". In a TeX maths-italic run, a capital and the lowercase letters after it, split
 * only by such spaces, that spell one of OPERATOR_NAMES are written as the one word.
 */
const OPERATOR_NAMES = ["Tr", "Var", "Cov", "Corr", "Pr"];
const OPERATOR_SPLIT = new RegExp(
  `(?<!\\p{L})(${OPERATOR_NAMES.map((w) => [...w].join(" ?")).join("|")})(?!\\p{L})`,
  "gu",
);
function operatorNames(text: string): string {
  return text.includes(" ") ? text.replace(OPERATOR_SPLIT, (m) => m.replace(/ /g, "")) : text;
}

/**
 * W-1424 (new in WP-DV): TeX's maths alphabet fonts draw letters of their own shape, which a
 * text layer gives as the plain letters of the font's codes: \mathcal{N} in Computer Modern's
 * symbol font (OMS) is "N", \mathbb{E} in the AMS font MSBM is "E", \mathfrak{g} in EUFM is
 * "g". The letters become Unicode's mathematical letters of that alphabet (𝒩, 𝔼, 𝔤), with its
 * letters that live in the Letterlike Symbols block (ℋ, ℝ, ℭ): the script N of an "effective
 * dimension 𝒩(λ)" read as the sample count N. Only the letters each font draws as that
 * alphabet: OMS's and EUSM's and RSFS's capitals (script; OMS bold, bold script), MSBM's
 * capitals and BBM's capitals and digits (double-struck), EUFM's letters (fraktur).
 */
const MATH_ALPHABETS: Array<{ font: RegExp; letters: RegExp; base: number; digits?: number }> = [
  { font: /(?:^|\+)CMBSY\d+$/i, letters: /[A-Z]/g, base: 0x1d4d0 },
  {
    font: /(?:^|\+)(?:CMSY\d+|LMMathSymbols\d+(?:-Regular)?|EUSM\d+|RSFS\d+|EuclidMathOne)$/i,
    letters: /[A-Z]/g,
    base: 0x1d49c,
  },
  { font: /(?:^|\+)(?:MSBM\d+)$/i, letters: /[A-Z]/g, base: 0x1d538 },
  { font: /(?:^|\+)(?:BBM\w*|DSROM\d+)$/i, letters: /[A-Z0-9]/g, base: 0x1d538, digits: 0x1d7d8 },
  { font: /(?:^|\+)EUFM\d+$/i, letters: /[A-Za-z]/g, base: 0x1d504 },
];
/** The letters of the mathematical alphabets that Unicode keeps in Letterlike Symbols. */
const LETTERLIKE: Record<number, string> = {
  119965: "ℬ",
  119968: "ℰ",
  119969: "ℱ",
  119971: "ℋ",
  119972: "ℐ",
  119975: "ℒ",
  119976: "ℳ",
  119981: "ℛ",
  119994: "ℯ",
  119996: "ℊ",
  120004: "ℴ",
  120070: "ℭ",
  120075: "ℌ",
  120076: "ℑ",
  120085: "ℜ",
  120093: "ℨ",
  120122: "ℂ",
  120127: "ℍ",
  120133: "ℕ",
  120135: "ℙ",
  120136: "ℚ",
  120137: "ℝ",
  120145: "ℤ",
};

/**
 * W-1510: TX symbol fonts use fixed capital slots. In MnSymbol the same slot
 * can instead be a delimiter ("R" or "arrowvert"), so require the glyph name.
 * Defer the substitution to S11 to leave the measured runs intact.
 */
function symbolCapitals(name: string, named: string | undefined) {
  let letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let base = 0x1d49c; // script
  if (/(?:^|\+)MnSymbol(?:-Bold)?\d+$/i.test(name)) {
    if (!named) return;
    letters = named;
    if (/-Bold/i.test(name)) base = 0x1d4d0; // bold script
  } else if (/(?:^|\+)txsyb$/i.test(name)) {
    base = 0x1d538; // double-struck
  } else if (!/(?:^|\+)txsys?$/i.test(name)) return;

  const map: Record<string, string> = {};
  for (const letter of letters) {
    const cp = base + letter.charCodeAt(0) - 0x41;
    map[letter] = LETTERLIKE[cp] ?? String.fromCodePoint(cp);
  }
  return map;
}

export function mathAlphabet(text: string, fontName: string): string {
  const a = MATH_ALPHABETS.find((m) => m.font.test(fontName));
  if (!a) return text;
  return text.replace(a.letters, (c) => {
    const code = c.charCodeAt(0);
    const cp =
      code <= 0x39
        ? (a.digits ?? 0) + code - 0x30
        : a.base + (code <= 0x5a ? code - 0x41 : 26 + code - 0x61);
    return LETTERLIKE[cp] ?? String.fromCodePoint(cp);
  });
}

/** W-157: a run takes in the extent of an item whose text was all a repeat. */
function widenOver(run: Run, item: { x: number; width: number }): void {
  run.width = Math.max(run.width, item.x + item.width - run.x);
}

/** W-07 on pre-built lines (§1.3): the same character cleanup, keeping the extractor's lines. */
export function cleanPrebuiltLines<P extends LinesPage | BlocksPage>(page: P): P {
  return {
    ...page,
    lines: page.lines.map((line) => {
      const runs = closeSpacedNumerals(
        line.runs.map((run) => ({ ...run, text: cleanText(run.text).normalize("NFC") })),
      );
      return { ...line, runs, text: lineText(runs) };
    }),
  };
}

const LIGATURES = /[ﬀ-ﭏ]/gu;
const EXOTIC_SPACES = /[\t   -   　]/gu;
const CONTROLS = /[\p{Cc}]/gu;
const SOFT_HYPHEN = /­/gu;
/**
 * W-07: a letter-spaced word that arrives as one item ("F r a n k e n s t e i n ;"): three or
 * more single letters, each followed by one space, bounded by the item's edges or wider gaps
 * (which stay word breaks, so "C H A P T E R  I" gives "CHAPTER I"). A punctuation mark after
 * it closes up too. Single letters inside ordinary single-spaced text ("x y z") are left alone.
 */
const SPACED_LETTERS =
  /(?<=^|\s\s)(?:\p{L}\p{M}* ){2,}\p{L}\p{M}*(?: ?[\p{Po}\p{Pe}\p{Pf}])?(?=\s\s|\s*$)/gu;
/**
 * W-07 (changed after KOReader review): when the letter-spaced word is a chapter word glued to
 * its Roman numeral ("S E C T I O N I I I", uniformly spaced), the numeral is split off again.
 */
const GLUED_LABEL =
  /^(CHAPTER|PART|BOOK|VOLUME|SECTION|ACT|CANTO)(M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3}))([.:]?)$/u;
const closeSpacedLetters = (m: string) => {
  const closed = m.replace(/ /g, "");
  const g = GLUED_LABEL.exec(closed);
  return g?.[2] ? `${g[1]} ${g[2]}${g[3]}` : closed;
};

/**
 * W-108 (changed after KOReader review): Adobe's "expert" private-use characters, which many
 * fonts use for old-style figures and small capitals: U+F721–F7FF stand for U+0021–00FF
 * (U+F730–F739 old-style 0–9, U+F761–F77A small-cap a–z, U+F7E0–F7FE small-cap à–þ). This is a
 * fixed published convention, not a per-font guess, so it needs no lexicon check.
 */
const EXPERT_PUA = /[\uF721-\uF77E\uF7A1-\uF7FF]/gu;
const fromExpert = (ch: string) => String.fromCharCode((ch.codePointAt(0) ?? 0) - 0xf700);

/**
 * W-1247 (new in WP-CH): the Adobe glyph list's private-use codes for the pieces of big signs
 * (U+F8E5–F8FE: "bracelefttp", "parenrightex", "arrowvertex" …), which pdf.js gives the
 * pieces of TeX's and Symbol's extension fonts, are written as the Unicode pieces made for them
 * (U+239B–23AE, "⎧⎨⎩⎪"), and the sans-serif registered, copyright and trade marks as the plain
 * ones. Like W-108's expert set this is a published convention, the same in every font.
 */
const ADOBE_PIECES: Record<number, string> = {
  63717: "\u203e",
  63718: "⏐",
  63719: "⎯",
  63720: "®",
  63721: "©",
  63722: "™",
  63723: "⎛",
  63724: "⎜",
  63725: "⎝",
  63726: "⎡",
  63727: "⎢",
  63728: "⎣",
  63729: "⎧",
  63730: "⎨",
  63731: "⎩",
  63732: "⎪",
  63733: "⎮",
  63734: "⎞",
  63735: "⎟",
  63736: "⎠",
  63737: "⎤",
  63738: "⎥",
  63739: "⎦",
  63740: "⎫",
  63741: "⎬",
  63742: "⎭",
};
const ADOBE_PIECE = /[\uF8E5-\uF8FE]/gu;
const fromAdobePiece = (ch: string) => ADOBE_PIECES[ch.codePointAt(0) ?? 0] ?? ch;

/**
 * W-07: expand ligatures, fold exotic spaces, delete control characters, and keep a soft hyphen
 * only at the very end (S3 drops it again unless the run ends its line).
 */
/** W-116 (paper round): spacing accents and the combining marks they stand for. */
export const ACCENTS: Record<string, string> = {
  "¨": "\u0308",
  "´": "\u0301",
  "`": "\u0300",
  ˆ: "\u0302",
  "˜": "\u0303",
  ˇ: "\u030c",
  "˘": "\u0306",
  "˙": "\u0307",
  "˚": "\u030a",
  "¯": "\u0304",
  "˝": "\u030b",
  "¸": "\u0327",
  "˛": "\u0328",
};
const SPACING_ACCENT = /[¨´`ˆ˜ˇ˘˙˚¯˝¸˛]/u;
const SPACING_ACCENT_ONLY = /^[¨´`ˆ˜ˇ˘˙˚¯˝¸˛]$/u;

/** The letter with the accent on it, when Unicode has it as one character. */
function accentedLetter(letter: string, accent: string): string | undefined {
  const mark = ACCENTS[accent];
  if (!mark || !/^\p{L}$/u.test(letter)) return undefined;
  // TeX accents a dotless i ("na¨ıve").
  const c = ((letter === "ı" ? "i" : letter) + mark).normalize("NFC");
  return [...c].length === 1 ? c : undefined;
}

/**
 * W-116 (new in paper round): a spacing accent before a letter ("Schr¨odinger", "´ecole"), or a
 * cedilla or ogonek after one ("c¸a"), becomes the precomposed letter ("Schrödinger", "école",
 * "ça"). Only when Unicode has the precomposed letter, so "´T" in a formula stays as it is. A
 * grave accent (the backtick) is taken only between letters, so code keeps its backticks.
 */
export function composeAccents(text: string): string {
  const one = accentedLetter;
  let out = text.replace(/(\p{L})\s?([¸˛])/gu, (m, l: string, a: string) => one(l, a) ?? m);
  out = out.replace(
    /(^|.)([¨´`ˆ˜ˇ˘˙˚¯˝])\s?(\p{L})/gu,
    (m, before: string, a: string, l: string) => {
      if (a === "`" && !/\p{L}/u.test(before)) return m;
      const c = one(l, a);
      return c ? before + c : m;
    },
  );
  return out;
}

/**
 * W-116 (changed in WP-BO): an accent drawn as its own item over the letter drawn next. When
 * Unicode has no precomposed letter ("˜" over "Q"), the letter takes the combining mark ("Q̃"),
 * as W-12 does for an accent S3 finds over its symbol. Only when the accent's middle lies over
 * the letter (`over`): a sign that only comes before it (a times sign a font maps to "ˆ") is not
 * that letter's accent.
 */
function carryAccent(accent: string, text: string, over: boolean): string {
  const composed = composeAccents(accent + text);
  if (!composed.startsWith(accent) || !over) return composed;
  const mark = ACCENTS[accent];
  const [first, ...rest] = [...text];
  // W-2203: a grave accent, a cedilla or an ogonek drawn over or under the letter is its own
  const own = first && /[¸˛`]/u.test(accent) ? accentedLetter(first, accent) : undefined;
  if (own) return own + rest.join("");
  // Cedilla and ogonek hang under the letter before; a backtick may be an opening quote.
  if (!mark || !first || !/\p{L}/u.test(first) || /[¸˛`]/u.test(accent)) return composed;
  return `${first}${mark}${rest.join("")}`;
}

/**
 * W-07 (changed in language round): Kangxi radicals (U+2F00–2FD5), CJK Radicals Supplement
 * (U+2E80–2EF3, by the table below), CJK compatibility
 * ideographs (U+F900–FAFF) and vertical presentation forms (U+FE10–FE19, U+FE30–FE4F) look like
 * the ideographs and punctuation they stand for, but are different characters: search, the
 * dictionary and text-to-speech miss them. Fonts that share one glyph between a radical and an
 * ideograph often map it to the radical. Each becomes its compatibility (NFKC) equivalent; a
 * vertical form whose equivalent is ASCII punctuation becomes the full-width form instead.
 */
const CJK_COMPAT = /[\u2E80-\u2EF3\u2F00-\u2FD5\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE4F]/gu;
/**
 * CJK Radicals Supplement (U+2E80–2EF3) has NFKC forms for two characters only; these radicals
 * are drawn with the glyph of the ideograph that has the same shape. Others stay as they are.
 */
const RADICAL_SUPPLEMENT: Record<string, string> = {
  "\u2EA0": "民",
  "\u2EA3": "灬",
  "\u2EAA": "疋",
  "\u2EB2": "罒",
  "\u2EC3": "覀",
  "\u2EC4": "西",
  "\u2EC5": "见",
  "\u2EC6": "角",
  "\u2ECD": "辶",
  "\u2ECF": "阝",
  "\u2ED1": "長",
  "\u2ED3": "长",
  "\u2ED4": "门",
  "\u2ED8": "青",
  "\u2ED9": "韦",
  "\u2EDA": "页",
  "\u2EDB": "风",
  "\u2EDC": "飞",
  "\u2EDD": "食",
  "\u2EE2": "马",
  "\u2EE3": "骨",
  "\u2EE4": "鬼",
  "\u2EE5": "鱼",
  "\u2EE6": "鸟",
  "\u2EE8": "麦",
  "\u2EE9": "黄",
  "\u2EEC": "齐",
  "\u2EEE": "齿",
  "\u2EF0": "龙",
};
function fromCjkCompat(ch: string): string {
  const radical = RADICAL_SUPPLEMENT[ch];
  if (radical) return radical;
  const n = ch.normalize("NFKC");
  if (n.length === 1 && /[\u0021-\u007E]/.test(n)) {
    return String.fromCharCode((n.charCodeAt(0) as number) + 0xfee0);
  }
  return n;
}

// W-1121 (changed in WP-BE): Chinese and Japanese only; a space between Thai words is a phrase
// space.
const CJK_SPACED = new RegExp(
  `(?<=${CJK_CHAR.source}|${CJK_PUNCT.source}) +(?=${CJK_CHAR.source}|${CJK_PUNCT.source})`,
  "gu",
);

const SPACED_SIGN = new RegExp(`(?<=\\S) +(?=${FOLLOWING_SIGN.source})`, "gu");

// W-07: an item starting and ending inside words is a font fragment. Its edges
// do not delimit a tracked word, even when every letter in it stands alone.
function betweenFallbackLetters(page: ItemsPage, order: number): boolean {
  const left = page.items[order - 1],
    item = page.items[order],
    right = page.items[order + 1];
  if (!left || !right || !item || !/^\p{L}(?: \p{L}){2,}$/u.test(item.text)) return false;
  const tol = SPACE_MIN_EM_FONT_CHANGE * item.size;
  return (
    [left, right].every(
      (o) =>
        o.font !== item.font &&
        o.dir === "ltr" &&
        o.angle === item.angle &&
        Math.abs(o.baseline - item.baseline) < tol &&
        Math.abs(o.size - item.size) < tol,
    ) &&
    item.dir === "ltr" &&
    /\p{L}$/u.test(left.text) &&
    /^\p{L}/u.test(right.text) &&
    Math.abs(left.x + left.width - item.x) < tol &&
    Math.abs(item.x + item.width - right.x) < tol
  );
}

export function cleanText(text: string, fragment = false): string {
  // W-143 (WP-L2): each script profile's normalisation (Arabic and Hebrew presentation forms).
  let out = normaliseText(text)
    .replace(LIGATURES, (ch) => ch.normalize("NFKC"))
    .replace(CJK_COMPAT, fromCjkCompat)
    .replace(EXPERT_PUA, fromExpert)
    .replace(ADOBE_PIECE, fromAdobePiece)
    .replace(EXOTIC_SPACES, " ")
    .replace(CONTROLS, "")
    .replace(SPACED_LETTERS, fragment ? (s) => s : closeSpacedLetters)
    // W-08 (changed in language round): spaces between CJK characters are letter-spacing.
    .replace(CJK_SPACED, "")
    // W-1121: nor before a Thai or Lao vowel sign that follows its consonant.
    .replace(SPACED_SIGN, "")
    .replace(/ {2,}/g, " ");
  const trailingSoft = /­\s*$/u.test(out);
  out = out.replace(SOFT_HYPHEN, "");
  if (trailingSoft) out = `${out.trimEnd()}­`;
  return out;
}

/**
 * W-06: a run drawn again on top of an identical one (within OVERPRINT_TOL of its size) is a
 * duplicate; the first copy is kept and marked fake bold. A single character repeating the last
 * character of the run before it, at that character's position, is the same trick.
 */
function removeOverprints(runs: Run[], dropped: Run[] = []): Run[] {
  const cell = 4;
  // One number for a cell: two cells far apart that share it cost a look, no more.
  const grid = new Map<number, Run[]>();
  const key = (x: number, y: number) => Math.floor(x / cell) * 65536 + Math.floor(y / cell);
  const kept: Run[] = [];
  let last: Run | undefined;

  for (const run of runs) {
    const tol = OVERPRINT_TOL * run.size;
    // W-1253: a shadow's copy may lie further off; only for two characters or more (a row of
    // leader dots is single dots a quarter em apart).
    const reach = [...run.text.trim()].length >= 2 ? SHADOW_TOL * run.size : tol;
    const span = Math.ceil(reach / cell);
    let duplicate: Run | undefined;
    let shadow = false;
    for (let dx = -span; dx <= span && !duplicate; dx++) {
      for (let dy = -span; dy <= span && !duplicate; dy++) {
        const near = grid.get(key(run.x + dx * cell, run.baseline + dy * cell));
        duplicate = near?.find(
          (r) =>
            r.text === run.text &&
            ((Math.abs(r.x - run.x) <= tol && Math.abs(r.baseline - run.baseline) <= tol) ||
              (Math.abs(r.size - run.size) <= tol &&
                Math.abs(r.x - run.x) <= reach &&
                Math.abs(r.baseline - run.baseline) <= reach)),
        );
        if (duplicate)
          shadow =
            Math.abs(duplicate.x - run.x) > tol ||
            Math.abs(duplicate.baseline - run.baseline) > tol;
      }
    }
    if (!duplicate && last && [...run.text].length === 1 && last.text.endsWith(run.text)) {
      const charWidth = last.width / Math.max(1, [...last.text].length);
      const lastCharX = last.x + last.width - charWidth;
      if (
        Math.abs(run.x - lastCharX) <= Math.max(tol, charWidth / 2) &&
        Math.abs(run.baseline - last.baseline) <= tol
      ) {
        duplicate = last;
      }
    }
    if (duplicate) {
      // W-150: the copy left out goes in the drop ledger.
      dropped.push(run);
      // A shadow is no fake bold: the words are drawn once more beside themselves.
      if (!shadow) {
        duplicate.fakeBold = true;
        duplicate.style = { ...duplicate.style, bold: true };
      }
      continue;
    }
    const k = key(run.x, run.baseline);
    const cellRuns = grid.get(k);
    if (cellRuns) cellRuns.push(run);
    else grid.set(k, [run]);
    kept.push(run);
    last = run;
  }
  return withoutPartCopies(kept, dropped);
}

/**
 * W-1254 (new in WP-CK): a run that repeats the start of another run on its baseline from the
 * same left edge ("Basic details of these re" under "Basic details of these research-based
 * …"), or its end up to the same right edge ("erage" over "coverage"), lies within it, and is
 * the same size, is part of the same words drawn twice (a line set again after an edit): the
 * longer run is kept. A single character only as the other's last (its closing bracket drawn
 * twice), as W-06 does for the run just before it.
 */
/** W-1254: how far (in its size) a run's repeated words may stand from where they are in the
 * run before it: their place there is guessed in proportion to the letters. */
const OVERLAP_SHIFT_EM = 1;

function withoutPartCopies(runs: Run[], dropped: Run[]): Run[] {
  const byLine = new Map<number, Run[]>();
  for (const r of runs) {
    if (r.dir !== "ltr" || !r.text.trim()) continue;
    const k = Math.round(r.baseline);
    const list = byLine.get(k);
    if (list) list.push(r);
    else byLine.set(k, [r]);
  }
  const gone = new Set<Run>();
  for (const [k, list] of byLine) {
    const all = [...(byLine.get(k - 1) ?? []), ...list, ...(byLine.get(k + 1) ?? [])];
    for (const a of list) {
      for (const b of all) {
        if (a === b || gone.has(a) || gone.has(b)) continue;
        const tol = OVERPRINT_TOL * Math.max(a.size, b.size);
        const at = a.text.trim();
        const bt = b.text.trim();
        if (at.length >= bt.length || Math.abs(a.size - b.size) > tol) continue;
        if (Math.abs(a.baseline - b.baseline) > tol) continue;
        if (a.x < b.x - tol || a.x + a.width > b.x + b.width + tol) continue;
        const sameStart = at.length >= 2 && Math.abs(a.x - b.x) <= tol && bt.startsWith(at);
        const sameEnd = Math.abs(a.x + a.width - (b.x + b.width)) <= tol && bt.endsWith(at);
        if (sameStart || sameEnd) gone.add(a);
      }
    }
  }
  // And a run that starts inside the one before it on its baseline with that run's last words
  // ("lication and development stages [20]; …" over "… application and development stages",
  // set where those words stand in it, within OVERLAP_SHIFT_EM): the repeated words are cut
  // from its start.
  const trimmed = new Map<Run, Run>();
  for (const [k, list] of byLine) {
    const all = [...(byLine.get(k - 1) ?? []), ...list, ...(byLine.get(k + 1) ?? [])];
    for (const b of list) {
      if (gone.has(b)) continue;
      for (const a of all) {
        if (a === b || gone.has(a) || trimmed.has(b)) continue;
        const tol = OVERPRINT_TOL * Math.max(a.size, b.size);
        if (Math.abs(a.size - b.size) > tol || Math.abs(a.baseline - b.baseline) > tol) continue;
        const aEnd = a.x + a.width;
        if (b.x <= a.x + tol || b.x >= aEnd - tol || b.x + b.width <= aEnd + tol) continue;
        const at = [...a.text];
        const bt = [...b.text];
        let n = Math.min(at.length, bt.length - 1);
        while (n >= 3 && at.slice(at.length - n).join("") !== bt.slice(0, n).join("")) n--;
        const part = bt.slice(0, n).join("");
        if (n < 3 || !/\p{L}.*\p{L}.*\p{L}/su.test(part)) continue;
        const where = a.x + (a.width * (at.length - n)) / at.length;
        if (Math.abs(where - b.x) > OVERLAP_SHIFT_EM * b.size) continue;
        const rest = bt.slice(n).join("");
        const lead = rest.length - rest.trimStart().length;
        const perChar = b.width / bt.length;
        // A space after the repeated words is a word space after the run before.
        const x = Math.max(aEnd + (lead ? 0.25 * b.size : 0), b.x + perChar * (n + lead));
        trimmed.set(b, { ...b, text: rest.trimStart(), x, width: b.x + b.width - x });
        dropped.push({ ...b, text: part, width: perChar * n });
      }
    }
  }
  if (!gone.size && !trimmed.size) return runs;
  dropped.push(...gone);
  return runs.filter((r) => !gone.has(r)).map((r) => trimmed.get(r) ?? r);
}

/**
 * W-08: a run that ends a sentence: two lower-case letters, a stop, any closing quotes.
 * (Changed in WP-M) or a closing bracket or a digit before the stop: a citation, an
 * abbreviation in brackets or a numbered label ends the sentence too ("[1].The", "(LEO).This",
 * "Table 1.The").
 */
const SENTENCE_END = /(?:\p{Ll}{2}|[\p{L}\d][)\]]|\d)[.!?]["'”’»)\]]*$/u;
/** W-08: a run that starts a sentence: a capital, then a lower-case letter. */
const SENTENCE_START = /^["'“‘«(]?\p{Lu}\p{Ll}/u;

/**
 * Scripts written without spaces between words (W-08): no space is ever inserted next to them.
 * W-1121 (changed in WP-BE): Chinese and Japanese only. Thai, Lao, Khmer and Myanmar part
 * phrases, and a Latin word or a number from their text, with a space; a word processor often
 * draws it as a pen move.
 */
const UNSPACED = CJK_CHAR;

/**
 * W-08: the gap before each run of a line, in units of the smaller font size. `runs` are in
 * reading order; for RTL lines the gap is measured from the right.
 */
export function insertSpaces(runs: Run[], rtl = false, spaces: SpaceBox[] = []): LineRun[] {
  const out: LineRun[] = [];
  let tracking: number | undefined;
  const letters = () => {
    tracking ??= letterGap(runs, spaces);
    return tracking;
  };
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i] as Run;
    const prev = out[i - 1];
    let gapBefore: Gap = "none";
    let insideWord = false;
    if (prev) {
      const em = Math.min(prev.size, run.size);
      const gap = gapAfterStack(out, i, run, rtl);
      if (gap >= TAB_GAP_EM * em) {
        const from = rtl ? run.x + run.width : prev.x + prev.width;
        const filled =
          gap <= SPACE_FILL_MAX_EM * em &&
          filledBySpace(spaces, from, gap, (prev.baseline + run.baseline) / 2, em);
        gapBefore = filled ? "space" : "tab";
        // W-08 (changed in language round): a space character between two CJK characters
        // is letter-spacing (justified or tracked CJK), never a word space.
        if (filled && unspacedPair(prev.text, run.text)) gapBefore = "none";
        // W-1121: nor one before a Thai or Lao vowel sign that follows its consonant.
        if (FOLLOWING_SIGN.test([...run.text.trimStart()][0] ?? "")) gapBefore = "none";
      } else if (
        gap >= SPACE_MIN_EM * em ||
        (gap >= SPACE_MIN_EM_FONT_CHANGE * em &&
          prev.font !== run.font &&
          /\p{L}$/u.test(prev.text) &&
          /^\p{L}/u.test(run.text)) ||
        // W-08 (changed in WP-H round): a sentence space drawn as a pen move ("year.The").
        (gap >= SENTENCE_SPACE_MIN_EM * em &&
          // In a right-to-left row the Latin run on the left is read first.
          SENTENCE_END.test((rtl ? run : prev).text) &&
          SENTENCE_START.test((rtl ? prev : run).text)) ||
        // W-2130: Arabic letters that join leave no gap inside a word, so a narrower one parts words.
        (rtl &&
          gap >= UNJOINED_SPACE_MIN_EM * em &&
          prev.dir === "rtl" &&
          JOINS_ON.test(prev.text) &&
          ARABIC_START.test(run.text)) ||
        // W-156 (WP-L3): in a right-to-left row, a space character drawn in the gap is a word
        // space however narrow the gap: pdf.js parts a Hebrew or Arabic line where a number or
        // a Latin word starts, and the space between them comes as an item of its own, a
        // fraction of a point wide ("בשנת 2021 התרחבה" came out "בשנת2021התרחבה").
        // W-156 (changed in WP-BW): left to right too, however narrow the gap: a tightly
        // justified line draws its space characters a fraction of a point wide and the words
        // all but touch ("Historikerund", "Representatives,Committee"). Only a space narrower
        // than half its gap counts there: pdf.js fills a gap of a tenth of an em or more with a
        // space of its own, exactly as wide as the gap, where maths changes font ("f (t"). Both
        // pieces sit on one baseline: a reference raised after its word
        // ("generation⁶") stays against it, and so does a comma or a closing bracket after an
        // italic title ("Power , Vol."). A page that draws a space glyph after a hyphen or an
        // opening bracket marks a place to break the line, not a word space ("age-standardized").
        (gap > 0 &&
          (rtl
            ? gap >= SPACE_MIN_EM_FONT_CHANGE * em
            : sameSetting(prev, run) &&
              !CLOSING.test(run.text.trimStart()) &&
              !OPENING.test(prev.text.trimEnd())) &&
          spaceInGap(
            spaces,
            rtl ? run.x + run.width : prev.x + prev.width,
            gap,
            run.baseline,
            em,
            !rtl,
          ))
      ) {
        const before = [...prev.text.trimEnd()].at(-1) ?? "";
        const after = [...run.text.trimStart()][0] ?? "";
        const spaced =
          !UNSPACED.test(before) && !UNSPACED.test(after) && !FOLLOWING_SIGN.test(after);
        const alreadySpaced = /\s$/.test(prev.text) || /^\s/.test(run.text);
        if (spaced && !alreadySpaced) {
          gapBefore = "space";
          // W-2097: where the fonts map every Thai sign twice, a space item after a sign that
          // leaves no more than the line's own space between letters stands for the second sign.
          insideWord =
            !!spaces[0]?.doubledSigns &&
            gap < SPACE_MIN_EM * em &&
            afterSign(prev.text, run.text) &&
            gap <= (letters() + PHRASE_SPACE_MIN_EM) * em;
        }
      }
    }
    out.push({ ...run, gapBefore, ...(insideWord && { insideWord }) });
  }
  return out;
}

/**
 * W-08 (changed in WP-BO): the gap before `run`, measured from the far edge of the stack the
 * run before it belongs to. A subscript and a superscript set over one place ("b_r^Q", "c_1^⊤")
 * come in x order, so the shorter of the two may come last; the gap after the stack starts at
 * the longer one's end, not the shorter's ("b_r^Q(x)", not "b_r^Q (x)"). A stack is runs over
 * the same x on different baselines.
 */
function gapAfterStack(out: LineRun[], i: number, run: Run, rtl: boolean): number {
  const prev = out[i - 1] as LineRun;
  let edge = rtl ? prev.x : prev.x + prev.width;
  for (let k = i - 2; k >= 0 && k >= i - STACK_DEPTH; k--) {
    const other = out[k] as LineRun;
    const over = Math.min(other.x + other.width, prev.x + prev.width) - Math.max(other.x, prev.x);
    if (over <= 0) break;
    // Stacked: one above the other, not an overprint on the same baseline.
    if (Math.abs(other.baseline - prev.baseline) <= SUPSUB_MIN_SHIFT_EM * run.size) break;
    edge = rtl ? Math.min(edge, other.x) : Math.max(edge, other.x + other.width);
  }
  return rtl ? edge - (run.x + run.width) : run.x - edge;
}
/** W-08 (WP-BO): how many runs back a stack of scripts is looked for. */
const STACK_DEPTH = 3;

const unspacedPair = (a: string, b: string) =>
  isCjk([...a.trimEnd()].at(-1) ?? "") && isCjk([...b.trimStart()][0] ?? "");

/** W-2097: a space between Thai phrases is at least this much wider than the space between letters. */
const PHRASE_SPACE_MIN_EM = 0.07;
/** W-2097: a line with fewer places than this to measure its letter-spacing has none. */
const LETTER_GAPS_MIN = 3;

/** W-2097: `a` ends on a Thai sign above or below its letter, and `b` starts in Thai. */
const afterSign = (a: string, b: string) => THAI_SIGN_END.test(a) && THAI_START.test(b);
const THAI_SIGN_END = /[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]\s*$/u;
const THAI_START = /^\s*\p{Script=Thai}/u;

/**
 * W-2097: the space a line sets between letters (justified or tracked type), in ems: the middle
 * one of the gaps between its runs that hold no space character.
 */
function letterGap(runs: Run[], spaces: Box[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i - 1] as Run;
    const b = runs[i] as Run;
    const em = Math.min(a.size, b.size);
    const from = a.x + a.width;
    const gap = b.x - from;
    if (!sameSetting(a, b) || Math.abs(gap) >= SPACE_MIN_EM * em) continue;
    if (/\s$/.test(a.text) || /^\s/.test(b.text)) continue;
    if (gap > 0 && spaceInGap(spaces, from, gap, b.baseline, em, true)) continue;
    gaps.push(gap / em);
  }
  if (gaps.length < LETTER_GAPS_MIN) return 0;
  gaps.sort((x, y) => x - y);
  return Math.max(0, gaps[Math.floor(gaps.length / 2)] as number);
}

/** W-156: a space character's middle lies in the gap [from, from + gap]. */
/** W-156 (WP-BW): punctuation that closes what comes before it, never after a word space. */
const CLOSING = /^[\p{Pe},.;:!?]/u;

/** W-156 (WP-BW): a hyphen or an opening bracket, never before a word space. */
const OPENING = /[\p{Ps}\-\u2010\u2011]$/u;

/** W-156 (WP-BW): two runs on one baseline, neither raised nor lowered against the other. */
function sameSetting(a: { baseline: number; size: number }, b: { baseline: number; size: number }) {
  return Math.abs(a.baseline - b.baseline) <= SUPSUB_MIN_SHIFT_EM * Math.min(a.size, b.size);
}

export function spaceInGap(
  spaces: Box[],
  from: number,
  gap: number,
  baseline: number,
  em: number,
  drawn = false,
) {
  const mid = baseline - em / 2;
  return spaces.some((s) => {
    if (Math.abs(s.y - mid) > em / 2) return false;
    // W-156 (WP-BW): a space the page draws, not one pdf.js made up to fill the gap.
    if (drawn && s.width > gap / 2) return false;
    const centre = s.x + s.width / 2;
    return centre >= from && centre <= from + gap;
  });
}

/** A space character covers at least half of the gap [from, from + gap]. */
function filledBySpace(spaces: Box[], from: number, gap: number, baseline: number, em: number) {
  const mid = baseline - em / 2;
  return spaces.some((s) => {
    if (Math.abs(s.y - mid) > em / 2) return false;
    const covered = Math.min(s.x + s.width, from + gap) - Math.max(s.x, from);
    return covered >= gap / 2;
  });
}

/**
 * W-09: three or more single letters with uniform synthetic spaces between them are one
 * letter-spaced word; clearly wider gaps stay word breaks ("C H A P T E R   O N E"), even when
 * they are wide enough to count as a tab gap.
 */
export function closeLetterSpacing(runs: LineRun[], rtl = false): LineRun[] {
  const single = (r: LineRun) => /^\p{L}$/u.test(r.text.trim());
  const gapOf = (a: LineRun, b: LineRun) => (rtl ? a.x - (b.x + b.width) : b.x - (a.x + a.width));
  let i = 0;
  while (i < runs.length) {
    if (!single(runs[i] as LineRun)) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < runs.length) {
      const r = runs[j] as LineRun;
      if (!single(r) || r.gapBefore === "none") break;
      j++;
    }
    // W-2131: joined letters in a line are not spaced out: "و" stands alone between the ends of
    // two words, and an alphabet is a list of letters. A line of nothing else, or gaps wider than
    // a justified line's, are one word pulled wide.
    const chain = runs.slice(i, j);
    const words =
      j - i < runs.length &&
      chain.some((r) => CURSIVE.test(r.text)) &&
      (chain.length > 3 || LONE.test(chain[1]?.text.trim() ?? "")) &&
      chain.slice(1).every((r, k) => gapOf(chain[k] as LineRun, r) <= JOINED_SPACE_MAX_EM * r.size);
    if (j - i >= 3 && !words) {
      const gaps: number[] = [];
      for (let k = i + 1; k < j; k++) gaps.push(gapOf(runs[k - 1] as LineRun, runs[k] as LineRun));
      const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
      // The median is the letter gap when letters outnumber word breaks, which they do.
      for (let k = i + 1; k < j; k++) {
        const gap = gaps[k - i - 1] ?? 0;
        (runs[k] as LineRun).gapBefore =
          gap <= median * (1 + LETTERSPACE_UNIFORMITY) ? "none" : "space";
      }
    }
    i = j;
  }
  return runs;
}

/** W-2131: scripts whose letters join: one drawn alone is a piece of a word, or a short word. */
export const CURSIVE = /[\p{Script=Arabic}\p{Script=Syriac}]/u;
/**
 * W-2130: ends in an Arabic letter that joins the next one, or that only ends words. Alef, waw and
 * the letters shaped like dal and reh join nothing after them, so a gap after them says nothing.
 * Nor does a gap beside a vowel sign: it is drawn with its letter and changes the measured width.
 */
const JOINS_ON =
  /[\u0626\u0628-\u062E\u0633-\u063F\u0641-\u0647\u0649\u064A\u067E\u0686\u06A9\u06AF\u06CC]$/u;
const ARABIC_START = /^(?=\p{L})\p{Script=Arabic}(?!\p{M}+$)/u;
/** W-2130: the narrowest gap (in em) that parts two words where the letters would join. */
const UNJOINED_SPACE_MIN_EM = 0.12;
/** W-2131: "and", and the long stroke that some writers use as a dash. */
const LONE = /^[\u0648\u0640]$/;
/** W-2131: the widest gap (in em) that is a word space between joined letters drawn alone. */
const JOINED_SPACE_MAX_EM = 1;

const ROMAN = /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
/**
 * W-09 (changed after KOReader review): a letter-spaced label's numeral is often too short for
 * the three-letter test ("C H A P T E R I I" arrives as "C H A P T E R" + "I I"). Spaced capital
 * Roman letters that form a valid numeral close up when the word before them on the line is
 * all capitals ("CHAPTER I I" → "CHAPTER II", "PART I V" → "PART IV"). Works on whole runs and
 * on single-letter runs.
 */
export function closeSpacedNumerals<R extends Run & { gapBefore?: Gap }>(runs: R[]): R[] {
  const text = lineText(runs);
  const m = /(?:^|\s)(\p{Lu}{2,})((?: [IVXLCDM])+ [IVXLCDM])\.?$/u.exec(text);
  if (!m?.[2]) return runs;
  const spaced = m[2].trim();
  if (!ROMAN.test(spaced.replace(/ /g, ""))) return runs;
  // Rewrite from the end: drop the spaces inside the trailing numeral, run by run.
  let letters = spaced.replace(/ /g, "").length;
  const out = [...runs];
  for (let i = out.length - 1; i >= 0 && letters > 0; i--) {
    const r = out[i] as R;
    const t = r.text.replace(/\.$/, "");
    const inRun = t.replace(/[^IVXLCDM]/g, "").length;
    if (!/^[IVXLCDM ]*$/.test(t.trim())) break;
    letters -= inRun;
    const closed: R = { ...r, text: r.text.replace(/([IVXLCDM]) (?=[IVXLCDM])/g, "$1") };
    if (letters > 0) closed.gapBefore = "none";
    out[i] = closed;
  }
  return out;
}

/** The text of a line: runs joined with the spaces W-08 decided, whitespace collapsed. */
export function lineText(runs: Array<Run & { gapBefore?: Gap }>): string {
  let text = "";
  for (const run of runs) {
    if (run.gapBefore === "space" || run.gapBefore === "tab") text += " ";
    text += run.text;
  }
  return text.replace(/\s+/g, " ").trim();
}
