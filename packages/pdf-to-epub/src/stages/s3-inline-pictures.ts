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
/** W-1782: a formula run longer than this (characters) is never drawn whole: a sentence. */
const PICTURE_MAX_CHARS = 24;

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
 * word "symbol" when nothing readable is left. No alt text holds U+FFFD: it cannot be searched
 * or read aloud. */
export const pictureAlt = (text: string) => {
  const t = text
    .replace(UNREAD_ANY, " ")
    .replace(/[�￹-￻]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return /[\p{L}\p{N}]/u.test(t) ? t : "symbol";
};

/** W-1783: an unread glyph left in running text (no picture made): the font's own text when it
 * named one, so the page reads as it would without W-1793, and U+FFFD otherwise. */
export const unreadAsOwn = (text: string) =>
  text.replace(UNREAD_ANY, (c) =>
    c === "￼" ? "�" : (LATIN_SUSPECTS[c.charCodeAt(0) - UNREAD_LATIN] ?? "�"),
  );

/** W-1782: the text with each picture mark as its alt text (where no picture can be drawn). */
export const pictureMarksAsText = (text: string) => {
  const t = text.includes(OPEN) ? text.replace(PICTURE_MARK, (_, _id, alt) => alt) : text;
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
      let a = i;
      while (
        a > 0 &&
        (runs[a] as LineRun).gapBefore === "none" &&
        !/\s/u.test((runs[a - 1] as LineRun).text)
      )
        a--;
      let b = i;
      while (
        b + 1 < runs.length &&
        (runs[b + 1] as LineRun).gapBefore === "none" &&
        !/\s/u.test((runs[b + 1] as LineRun).text)
      )
        b++;
      // runs before `i` already pushed are taken back
      const take = runs.slice(a, b + 1);
      const text = take.map((r) => r.text).join("");
      if (
        /\s/u.test(run.text) ||
        text.length > PICTURE_MAX_CHARS ||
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
      const y0 = Math.min(...own.map((o) => o.y)) - edge;
      const y1 = Math.max(...own.map((o) => o.y + o.height)) + edge;
      const box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      const id = `m${pageIndex + 1}-${made + out.length + 1}`;
      const alt = pictureAlt(text);
      const base = take.find((r) => !r.script) ?? run;
      out.push({
        id,
        pageIndex,
        box,
        baseline: base.baseline,
        size,
        alt,
        mask: boxes.filter((o) => !take.includes(o.r) && overlaps(o.box, box)).map((o) => o.box),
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

function runBox(r: LineRun): Box {
  const top = Math.min(r.y, r.ink?.top ?? r.y);
  const bottom = Math.max(r.y + r.height, r.ink?.bottom ?? r.y + r.height);
  return { x: r.drawnX ?? r.x, y: top, width: r.width, height: bottom - top };
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
