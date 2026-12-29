// W-1782, W-1783: a formula holding a glyph no evidence reads (U+FFFC, W-1793) is shown as a
// small picture of itself, set on the line at the text's size, with its best text as the
// alternative. The picture travels through the stages as text: a mark "￹ id ￺ alt
// ￻" (Unicode's interlinear annotation characters, which no PDF text keeps: W-1793 runs
// after extraction strips format characters). The writer draws the mark as an <img> when the
// picture was made, and as its alt text otherwise; nothing reads it as a word.

import { LATIN_SUSPECTS, UNREAD_LATIN } from "../extract/math-fonts.ts";
import type { Box, Line, LineRun } from "../types.ts";
import { lineText } from "./s2-characters.ts";

/** An unread glyph: U+FFFC, or U+FFF0 on for one the font named a Latin-1 suspect (W-1793). */
const UNREAD_ANY = /[\uFFF0-\uFFF6\uFFFC]/gu;
const hasUnread = (text: string) => /[\uFFF0-\uFFF6\uFFFC]/u.test(text);
const OPEN = "￹";
const MID = "￺";
const CLOSE = "￻";
/** A picture mark in text: its id and its alt text. */
export const PICTURE_MARK = /￹([^￹-￻]*)￺([^￹-￻]*)￻/gu;

/** W-1783: the most inline pictures one page may gain; past it, the glyph keeps its
 * font's text (W-1782). */
export const INLINE_PICTURES_PER_PAGE = 30;
/** W-1782: the picture reaches this far (em of the line's size) past its runs' boxes. */
const PICTURE_PAD_EM = 0.08;
/** W-1782: above and below, the runs' boxes already hold ascenders and descenders: only the
 * antialiased edge is added, so a table rule or underline just below stays out. */
const PICTURE_EDGE_EM = 0.02;
/** W-1861: a run whose baseline is this far (em) from the formula's is on another line. */
const LINE_APART_EM = 0.9;
/** W-1861: the reach of another line's text above and below its baseline (em of its size),
 * painted out of a picture: a Latin face's capitals and descenders, short of a picture's own
 * glyphs a line pitch away. */
const ASCENT_EM = 0.8;
const DESCENT_EM = 0.25;
/** W-1861: a picture's box taller than this (em of the line's size) is not its glyphs'. */
const TALL_BOX_EM = 2;
/** W-1861: how far over and under its baseline (em of the line's size) a line's signs reach. */
const SIGN_UP_EM = 1.2;
const SIGN_DOWN_EM = 0.5;
/** W-1861: how far (em of its size) a run's end letters may reach past its box's sides. */
const OVERHANG_EM = 0.15;
/** W-1782: a formula run longer than this (characters) is never drawn whole: a sentence. */
const PICTURE_MAX_CHARS = 24;
/** W-1782: a word: two letters in a row. */
const WORD = /\p{L}{2}/u;
/** W-2290: a letter of the maths alphabets is a quantity ("Δ𝐶"), never part of a word. */
const MATHS_LETTER = /[\u{1D400}-\u{1D7FF}]/gu;
const hasWord = (text: string) => WORD.test(text.replace(MATHS_LETTER, "="));
/** W-1863: a word of three letters or more joined to a picture's glyph by a hyphen. */
const HYPHEN_WORD_AFTER = /^[-‐]\p{L}{3}/u;
const HYPHEN_WORD_BEFORE = /\p{L}{3}[-‐]$/u;
/** W-2026: a word, or its closing punctuation: a raised number after it is a note's, not a power. */
const WORD_BEFORE_NOTE = /\p{L}{3}[.,;:!?)\]”’"'»]*$/u;

/** W-1782: a formula to draw: where it is on its page, and how it sits on the line. */
export interface InlinePicture {
  id: string;
  pageIndex: number;
  box: Box;
  baseline: number;
  /** The size of the line's text: 1 em of the picture. */
  size: number;
  /** Other text the box overlaps, painted out (W-92's mask). */
  mask: Box[];
  alt: string;
}

/** W-1788: a picture's alternative text: its readable part, each unread glyph a space; the
 * word "symbol" when no letter, number or mapping arrow is left.
 * No alt text holds U+FFFD: it cannot be searched
 * or read aloud. */
export const pictureAlt = (text: string) => {
  const t = text
    .replace(UNREAD_ANY, " ")
    .replace(/[�￹-￻]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return /[\p{L}\p{N}→↦]/u.test(t) ? t : "symbol";
};

/** W-1783: an unread glyph left in running text (no picture made): the font's own text when it
 * named one, so the page reads as it would without W-1793, and U+FFFD otherwise. */
export const unreadAsOwn = (text: string) =>
  text.replace(UNREAD_ANY, (c) =>
    c === "￼" ? "�" : (LATIN_SUSPECTS[c.charCodeAt(0) - UNREAD_LATIN] ?? "�"),
  );

/** W-2028: what a mark cut in two leaves beside its alt text: its signs, and its id or the part of
 * it on either side of the cut (what stands before a middle sign with no opening one is an id's end). */
const PART_MARK = /￹[^￹-￻]*(?:￺|$)|^[^￹-￻]*￺|[￹-￻]/gu;

/** W-1782: the text with each picture mark as its alt text (where no picture can be drawn).
 * W-2028: a part of a mark is never text of the book; its words are. */
export const pictureMarksAsText = (text: string) => {
  const t = /[￹-￻]/u.test(text)
    ? text.replace(PICTURE_MARK, (_, _id, alt) => alt).replace(PART_MARK, "")
    : text;
  return hasUnread(t) ? unreadAsOwn(t) : t;
};

/**
 * W-1782, W-1783: on one page's lines, each stretch of runs joined without a space that holds an
 * unread glyph becomes one run whose text is a picture mark; the stretch takes no run that
 * holds a space (prose beside the formula stays text). Past `INLINE_PICTURES_PER_PAGE`, or
 * for a stretch too long to be a formula, the glyph keeps its font's text (U+FFFD when it had none). Returns the pictures made.
 */
export function markInlinePictures(
  lines: Line[],
  pageIndex: number,
  made: number,
): InlinePicture[] {
  const out: InlinePicture[] = [];
  if (!lines.some((l) => hasUnread(l.text))) return out;
  const boxes = lines.flatMap((l) => l.runs.map((r) => ({ r, box: runBox(r) })));
  for (const line of lines) {
    if (!hasUnread(line.text)) continue;
    const runs = line.runs;
    const next: LineRun[] = [];
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i] as LineRun;
      if (!hasUnread(run.text)) {
        next.push(run);
        continue;
      }
      // the stretch: neighbours joined with no gap and holding no space
      // (W-1863: nor a word joined to it by a hyphen, as in "β-sulfur": the word stays text)
      // W-1782 (changed in WP-HC): nor, for a glyph whose own run holds no word, a run beside it
      // that holds one ("IL-9R" before an unread α, a long primer before its prime)
      const word = (r: LineRun) => !WORD.test(run.text) && WORD.test(r.text);
      let a = i;
      while (
        a > 0 &&
        (runs[a] as LineRun).gapBefore === "none" &&
        !/\s/u.test((runs[a - 1] as LineRun).text) &&
        !word(runs[a - 1] as LineRun) &&
        !HYPHEN_WORD_BEFORE.test((runs[a - 1] as LineRun).text) &&
        !noteNumber(runs, a - 1)
      )
        a--;
      let b = i;
      while (
        b + 1 < runs.length &&
        (runs[b + 1] as LineRun).gapBefore === "none" &&
        !/\s/u.test((runs[b + 1] as LineRun).text) &&
        !word(runs[b + 1] as LineRun) &&
        !HYPHEN_WORD_AFTER.test((runs[b + 1] as LineRun).text)
      )
        b++;
      // runs before `i` already pushed are taken back
      const take = runs.slice(a, b + 1);
      const text = take.map((r) => r.text).join("");
      // W-1861: a run that holds spaces but no word (two letters in a row) is a formula set
      // with spaces ("￼ ± ￼￼ = 63.4", a masked font's): it is drawn whole too, and a stretch
      // with no word is drawn however long it is
      if (
        (/\s/u.test(run.text) && hasWord(run.text)) ||
        (text.length > PICTURE_MAX_CHARS && hasWord(text)) ||
        made + out.length >= INLINE_PICTURES_PER_PAGE
      ) {
        next.push({ ...run, text: unreadAsOwn(run.text) });
        continue;
      }
      next.splice(next.length - (i - a), i - a);
      const size = line.size || run.size;
      const pad = PICTURE_PAD_EM * size;
      const own = take.map(runBox);
      const x0 = Math.min(...own.map((o) => o.x)) - pad;
      const x1 = Math.max(...own.map((o) => o.x + o.width)) + pad;
      const edge = PICTURE_EDGE_EM * size;
      const base = take.find((r) => !r.script) ?? run;
      let y0 = Math.min(...own.map((o) => o.y)) - edge;
      let y1 = Math.max(...own.map((o) => o.y + o.height)) + edge;
      // W-1861: a font's box may be far taller than its glyphs (a masked font's is four lines
      // tall): the picture stops at the baselines of the lines over and under it, which its own
      // glyphs do not reach; those lines' text inside it is painted out (`reach`), and the
      // drawing is cut to the rows its ink covers (s16-inline-pictures.ts)
      // W-1861: a box over TALL_BOX_EM is a masked font's, not its glyphs': it is held to the
      // reach of a line's tallest signs, so that a chart's label or a cell's tint over a
      // caption's line, which are not lines of text, stay out of it
      if (y1 - y0 > TALL_BOX_EM * size) {
        y0 = Math.max(y0, base.baseline - SIGN_UP_EM * size);
        y1 = Math.min(y1, base.baseline + SIGN_DOWN_EM * size);
      }
      for (const o of boxes) {
        if (take.includes(o.r) || o.box.x >= x1 || o.box.x + o.box.width <= x0) continue;
        const gap = o.r.baseline - base.baseline;
        if (gap <= -LINE_APART_EM * size) y0 = Math.max(y0, o.r.baseline);
        else if (gap >= LINE_APART_EM * size) y1 = Math.min(y1, o.r.baseline);
      }
      const box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      const id = `m${pageIndex + 1}-${made + out.length + 1}`;
      const alt = pictureAlt(text);
      out.push({
        id,
        pageIndex,
        box,
        baseline: base.baseline,
        size,
        alt,
        // W-1861: another line's run is painted out over its text's reach only, not its font's box
        mask: boxes
          .filter((o) => !take.includes(o.r))
          .map((o) =>
            Math.abs(o.r.baseline - base.baseline) >= LINE_APART_EM * size ? reach(o) : o.box,
          )
          .filter((o) => o.height > 0 && overlaps(o, box)),
      });
      next.push({
        ...base,
        text: `${OPEN}${id}${MID}${alt}${CLOSE}`,
        x: x0 + pad,
        width: x1 - x0 - 2 * pad,
        y: y0 + pad,
        height: y1 - y0 - 2 * pad,
        gapBefore: (take[0] as LineRun).gapBefore,
        ...(take.every((r) => r.script) ? {} : { script: undefined }),
      });
      i = b;
    }
    line.runs = next;
    line.text = lineText(next);
  }
  return out;
}

/** W-2026: the run is a raised number right after a word: a note's number. */
function noteNumber(runs: LineRun[], at: number): boolean {
  const run = runs[at] as LineRun;
  return (
    run.script === "sup" &&
    /^\p{Nd}{1,3}$/u.test(run.text) &&
    run.gapBefore === "none" &&
    WORD_BEFORE_NOTE.test(runs[at - 1]?.text ?? "")
  );
}

/** W-2027: whether the stretch from `start` to `end` of a text takes a part of a picture mark. */
export function cutsPictureMark(text: string, start: number, end: number): boolean {
  if (!text.includes(OPEN)) return false;
  for (const m of text.matchAll(PICTURE_MARK)) {
    const to = m.index + m[0].length;
    const inside = (at: number) => at > m.index && at < to;
    if (inside(start) || inside(end)) return true;
  }
  return false;
}

/**
 * W-1861: a run's box cut to the reach of its text over and under its baseline, and widened by
 * the overhang of its end letters (the hook of an "f" past its advance).
 */
function reach(o: { r: LineRun; box: Box }): Box {
  const top = Math.max(o.box.y, o.r.baseline - ASCENT_EM * o.r.size);
  const bottom = Math.min(o.box.y + o.box.height, o.r.baseline + DESCENT_EM * o.r.size);
  const over = OVERHANG_EM * o.r.size;
  return { x: o.box.x - over, y: top, width: o.box.width + 2 * over, height: bottom - top };
}

function runBox(r: LineRun): Box {
  const top = Math.min(r.y, r.ink?.top ?? r.y);
  const bottom = Math.max(r.y + r.height, r.ink?.bottom ?? r.y + r.height);
  return { x: r.drawnX ?? r.x, y: top, width: r.width, height: bottom - top };
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
