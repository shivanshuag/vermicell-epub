// W-2125: spaces that pdf.js reads between letters set apart, where each letter is drawn alone.
//
// W-760 (`tracked.ts`) judges the spaces inside one text-showing operation. A browser prints a
// title set with letter-spacing one glyph per operation, each at its own place, and typesetters
// break a tracked heading at every kerned pair, so the gaps lie between operations. pdf.js calls
// a gap over a tenth of an em a space ("The Art o f Wa r"). Here every glyph has its own box: the
// gaps along the line say what its letter gap is, and only a gap clearly wider is a word's.
// Letters never change, and no space is added.

import { SPACE_MIN_EM } from "../constants.ts";
import { type EqGlyph, MATH_SIGN } from "./math-glyphs.ts";
import { letterSpaced, TRACKING_MIN_EM } from "./tracked.ts";

type Matrix = [number, number, number, number, number, number];

/** W-2125: letter gaps a line, or else all the page's text in its font and size, must show. */
const MIN_GAPS = 4;
/** W-2125: how far a gap may exceed the letter gap on a line that draws no space (em). */
const PLAIN_LINE_SLACK_EM = 0.05;
/** W-2125: how far apart two glyphs' baselines may be, and an item's start from its glyph (em). */
const SAME_PLACE_EM = 0.02;

/** W-2125: the widest letter gap of tracked text; letters further apart stand in columns (em). */
const LETTER_GAP_MAX_EM = 0.5;
/** W-2125: from here a gap may be a word space, so single letters in untracked text stay apart (em). */
const WORD_GAP_EM = 0.18;

/** W-2125: what follows a letter in its word: a letter, or a sign set close to the word. */
const IN_WORD = /^[\p{L}\p{M}.,:;!?'’\-‐–]/u;

/** W-2125: what a word goes on after: a letter, or a sign that stands inside words. */
const BEFORE_LETTER = /[\p{L}\p{M}'’\-‐–]$/u;

/** W-2125: a line of program code, whose letters a listing sets on a grid, or of a formula. */
const CODE_SIGN = /[{}<>=#_\\\u2217]/u;

/** W-2125: a statement of program code ends so; a title does not. */
const STATEMENT_END = ";";

/** W-2125: maths italic, whose letters are variables with a gap of their own ("M T", "x A"). */
const MATH_FONT = /CMMI|Math/i;

/** W-2125: a glyph this much larger than the next, off its baseline, carries it as a script. */
const SCRIPT_SIZE = 0.85;

/** W-2125: letters of the maths alphabets stand for themselves, not for a word. */
const MATH_LETTER = /[\u{1D400}-\u{1D7FF}]/u;

interface TextItem {
  str: string;
  transform: number[];
  hasEOL?: boolean;
  /** Its letters are set apart, and the spaces read between them were closed. */
  setApart?: boolean;
}

/** W-2125: short pieces only ("Wa r", "o f"): the cheap test for a page worth the walk. */
const SHORT_PIECES = /^\s*\p{L}{1,2}(?:\s+\p{L}{1,2})+\s*$/u;

/** Whether a page has items that letters set apart leave: the glyph walk is only for those. */
export function letterGapsWanted(items: readonly { str: string }[]): boolean {
  return items.some((e) => /\s/u.test(e.str) && (SHORT_PIECES.test(e.str) || letterSpaced(e.str)));
}

const lowerQuartile = (gaps: number[]) =>
  [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 4)] as number;

/**
 * For each glyph, whether the gap after it is only its line's letter spacing. `spaces` holds the
 * glyphs that a space glyph was drawn before.
 */
export function trackedGaps(glyphs: readonly EqGlyph[], spaces: ReadonlySet<number>): boolean[] {
  const only = new Array<boolean>(glyphs.length).fill(false);
  const style = (g: EqGlyph) => `${g.font} ${g.size.toFixed(1)}`;
  const onLine = (a: EqGlyph, b: EqGlyph) =>
    a.font === b.font &&
    (a.size === b.size || style(a) === style(b)) &&
    Math.abs(a.baseline - b.baseline) <= SAME_PLACE_EM * a.size &&
    b.x0 > a.x0;
  const code = glyphs
    .filter((g) => CODE_SIGN.test(g.text) || MATH_SIGN.test(g.text))
    .map((g) => g.baseline);
  // An index or exponent beside its letter: its letters are variables ("n" with "i j"). A formula
  // may draw its large letters first, so the letter can be any of the page.
  const script = (base: EqGlyph, g: EqGlyph) =>
    g.size < SCRIPT_SIZE * base.size &&
    Math.abs(g.baseline - base.baseline) > SAME_PLACE_EM * base.size &&
    Math.abs(g.baseline - base.baseline) < base.size / 2 &&
    Math.abs(g.x0 - base.x1) < base.size / 4;
  // Code, formulas and variables, told by a line's first glyph: they are left alone.
  const variables = (a: EqGlyph) =>
    MATH_FONT.test(a.font) ||
    code.some((y) => Math.abs(y - a.baseline) <= SAME_PLACE_EM * a.size) ||
    glyphs.some((g) => script(g, a));
  // Lines as they are drawn: the glyphs' gaps, in em, where no space glyph is.
  const lines: Array<{
    first: EqGlyph;
    style: string;
    code: boolean;
    spaced: boolean;
    own: number[];
    gaps: Array<[number, number]>;
  }> = [];
  const byStyle = new Map<string, number[]>();
  let line: (typeof lines)[number] | undefined;
  let initial: [number, number] | undefined;
  for (let i = 0; i + 1 < glyphs.length; i++) {
    const a = glyphs[i] as EqGlyph;
    const b = glyphs[i + 1] as EqGlyph;
    if (!a.text || !b.text || a.size <= 0 || !onLine(a, b)) {
      line = undefined;
      // A capital before the small capitals of its word: judged by their line's letter gap.
      if (
        a.font === b.font &&
        a.size > b.size &&
        b.size > 0 &&
        Math.abs(a.baseline - b.baseline) <= SAME_PLACE_EM * b.size &&
        /^\p{Lu}$/u.test(a.text) &&
        /^\p{L}/u.test(b.text) &&
        b.x0 > a.x0 &&
        !spaces.has(i + 1)
      )
        initial = [i, (b.x0 - a.x1) / b.size];
      continue;
    }
    if (!line) {
      line = { first: a, style: style(a), code: false, spaced: false, own: [], gaps: [] };
      if (initial?.[0] === i - 1) line.gaps.push(initial);
      lines.push(line);
    }
    const next = glyphs[i + 2];
    if (b.text === STATEMENT_END && !(next && onLine(b, next))) line.code = true;
    if (spaces.has(i + 1)) {
      line.spaced = true;
      continue;
    }
    // "part.name": a full stop inside a name of program code.
    if (a.text === "." && /^\p{Ll}/u.test(b.text) && b.x0 - a.x1 < WORD_GAP_EM * a.size)
      line.code = true;
    if (!BEFORE_LETTER.test(a.text) || !IN_WORD.test(b.text)) continue;
    if (MATH_LETTER.test(a.text) || MATH_LETTER.test(b.text)) continue;
    const gap = (b.x0 - a.x1) / a.size;
    line.gaps.push([i, gap]);
    // The letter gap is learned from letters alone.
    if (!/\p{L}/u.test(a.text) || !/^\p{L}/u.test(b.text)) continue;
    line.own.push(gap);
    const all = byStyle.get(line.style);
    if (all) all.push(gap);
    else byStyle.set(line.style, [gap]);
  }
  const styles = new Map<string, boolean>();
  const tracked = (of: string) => {
    let is = styles.get(of);
    if (is === undefined) {
      const all = [...(byStyle.get(of) ?? [])].sort((a, b) => a - b);
      is = (all[Math.floor((all.length - 1) / 2)] ?? 0) >= TRACKING_MIN_EM;
      styles.set(of, is);
    }
    return is;
  };
  for (const l of lines) {
    if (l.code) continue;
    const page = byStyle.get(l.style) ?? [];
    const from = l.own.length >= MIN_GAPS ? l.own : page;
    if (from.length < MIN_GAPS) continue;
    const letterGap = lowerQuartile(from);
    if (letterGap < TRACKING_MIN_EM || letterGap > LETTER_GAP_MAX_EM) continue;
    // A row of single letters ("f ʃ h z") in text whose words are not set apart is a list.
    if (letterGap >= WORD_GAP_EM && !tracked(l.style)) continue;
    const slack = l.spaced ? SPACE_MIN_EM : PLAIN_LINE_SLACK_EM;
    if (variables(l.first)) continue;
    for (const [i, gap] of l.gaps) if (gap - letterGap < slack) only[i] = true;
  }
  return only;
}

/**
 * The items without the spaces that are only letter spacing. An item's glyphs are those from the
 * place it starts at; one whose letters are not the glyphs' own is left as it is. `vt` takes the
 * items' places to the glyphs' (page points, y down).
 */
export function closeLetterGaps<T extends TextItem>(
  items: T[],
  glyphs: readonly EqGlyph[],
  spaces: ReadonlySet<number>,
  vt: Matrix,
): T[] {
  const only = trackedGaps(glyphs, spaces);
  if (!only.includes(true)) return items;
  // Where each item's letters stand among the glyphs; items and glyphs come in one order.
  let next = 0;
  const placed = items.map((e) => {
    const letters = e.str.normalize("NFKC").replace(/\s+/gu, "");
    if (!letters) return undefined;
    const [, , , , e4 = 0, f4 = 0] = e.transform;
    const x = vt[0] * e4 + vt[2] * f4 + vt[4];
    const y = vt[1] * e4 + vt[3] * f4 + vt[5];
    for (let n = 0, i = next; n < glyphs.length; n++, i = (i + 1) % glyphs.length) {
      const g = glyphs[i] as EqGlyph;
      const reach = Math.max(SAME_PLACE_EM * g.size, 0.05);
      if (Math.abs(g.x0 - x) > reach || Math.abs(g.baseline - y) > reach) continue;
      // The glyph before each code unit of the item's letters.
      const at: number[] = [];
      let read = "";
      let k = i;
      for (; k < glyphs.length && read.length < letters.length; k++) {
        const text = (glyphs[k] as EqGlyph).text.normalize("NFKC").replace(/\s+/gu, "");
        read += text;
        for (let u = 0; u < text.length; u++) at.push(k);
      }
      if (read !== letters) continue;
      next = k % glyphs.length;
      return { at, first: i, last: k - 1 };
    }
    return undefined;
  });
  const out: T[] = [];
  let changed = false;
  items.forEach((e, n) => {
    const place = placed[n];
    if (!place) {
      // A space of its own between two items whose letters are one word's.
      const before = placed[n - 1];
      const after = placed[n + 1];
      if (
        /^\s+$/u.test(e.str) &&
        !e.hasEOL &&
        before &&
        after &&
        after.first === before.last + 1 &&
        only[before.last]
      ) {
        changed = true;
        return;
      }
      out.push(e);
      return;
    }
    let units = 0;
    let text = "";
    let pending = "";
    // The item's own characters stay as they are; only their places are counted in NFKC.
    for (const c of e.str) {
      if (/\s/u.test(c)) {
        pending += c;
        continue;
      }
      const a = place.at[units - 1];
      const inWord = a !== undefined && place.at[units] === a + 1 && only[a];
      if (pending && !inWord) text += pending;
      pending = "";
      text += c;
      units += c.normalize("NFKC").replace(/\s+/gu, "").length;
    }
    text += pending;
    if (text === e.str) out.push(e);
    else {
      changed = true;
      out.push({ ...e, str: text, setApart: true });
    }
  });
  return changed ? out : items;
}
