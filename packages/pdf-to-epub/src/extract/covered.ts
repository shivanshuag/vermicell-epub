// W-2062 Text painted over: an opaque shape drawn after the text hides it whole.

import type { Box } from "../types.ts";

/** One opaque rectangle painted over text already drawn; `order` counts the page's drawing. */
export interface Cover {
  box: Box;
  order: number;
}

/** A run of text as drawn: where it starts, and when. */
export interface DrawnRun {
  x: number;
  y: number;
  order: number;
  /** Not painted (an OCR layer): it was never there to be covered. */
  unseen?: boolean;
}

/** W-2062: the part of the size above the baseline that a shape must cover to hide a line. */
const COVER_HEIGHT_EM = 0.7;
/** W-2062: a shape may fall short of the text by this at each side, pt. */
const COVER_TOL = 0.5;
/** W-2062: runs this near a point (pt) start there. */
const SAME_START = 1;
/** W-2062: pdf.js starts a piece after the space its run opens with, about this far on (× size). */
const LEAD_SPACE_EM = 0.3;
/** W-2062: shapes no taller than this (× size), over this share of the text's width, may be its
 * letters drawn as shapes. */
const LETTER_SHAPE_EM = 2;
const LETTER_SHAPE_SHARE = 0.3;

/** W-2062: whether `cover` hides a level piece of text at (x, y), `width` wide. */
function covers(cover: Box, x: number, y: number, width: number, size: number): boolean {
  return (
    cover.x <= x + COVER_TOL &&
    cover.x + cover.width >= x + width - COVER_TOL &&
    cover.y <= y - COVER_HEIGHT_EM * size + COVER_TOL &&
    cover.y + cover.height >= y - COVER_TOL
  );
}

/**
 * W-2062: `runs` without those of other pieces that start where this one does: a page's new running
 * head printed at the place of the old one. As many runs as pieces start there, in the same order.
 */
function ownRuns(runs: DrawnRun[], starts: Array<{ x: number; y: number }>, at: number) {
  const here = starts[at];
  if (!here) return runs;
  const near = (p: { x: number; y: number }) =>
    Math.abs(p.x - here.x) <= SAME_START && Math.abs(p.y - here.y) <= SAME_START;
  const drawn = runs.filter(near).sort((a, b) => a.order - b.order);
  if (drawn.length < 2 || drawn.length !== starts.filter(near).length) return runs;
  const own = drawn[starts.slice(0, at).filter(near).length];
  return runs.filter((r) => r === own || !near(r));
}

/**
 * W-2062: whether a level piece of text is hidden by a shape painted over it. Every run it is
 * drawn in must be older than the shape. It stays when a picture is drawn over it later, or
 * shapes that may be its own letters: the page then shows those words, and only this text says
 * what they are.
 */
export function paintedOver(
  text: { x: number; y: number; width: number; size: number },
  runs: DrawnRun[],
  over: Cover[],
  shapes: Cover[],
  pictures: Cover[],
  /** Where the page's pieces of text start, in the order they are drawn; and this one's index. */
  starts: Array<{ x: number; y: number }>,
  at: number,
): boolean {
  const { x, y, width, size } = text;
  const hiding = over.filter((c) => covers(c.box, x, y, width, size));
  if (!hiding.length) return false;
  const last = Math.max(...hiding.map((c) => c.order));
  const level = ownRuns(runs, starts, at).filter((r) => Math.abs(r.y - y) <= SAME_START);
  const inside = level.filter((r) => r.x >= x - SAME_START && r.x <= x + width - SAME_START);
  // A piece pdf.js split off further along a run belongs to the nearest run before it.
  if (!inside.some((r) => r.x <= x + SAME_START)) {
    const before = level.filter((r) => r.x < x).sort((a, b) => b.x - a.x)[0];
    if (!before) return false;
    inside.push(...level.filter((r) => Math.abs(r.x - before.x) <= SAME_START));
  }
  // A later run further along is another piece of text, drawn over the shape, when one starts
  // there; otherwise this piece goes on in it, and the page shows that part.
  const other = (r: DrawnRun) =>
    r.x > x + SAME_START &&
    starts.some(
      (s) =>
        s.x >= r.x - SAME_START &&
        s.x <= r.x + SAME_START + LEAD_SPACE_EM * size &&
        Math.abs(s.y - r.y) <= SAME_START,
    );
  if (inside.some((r) => r.unseen || (r.order > last && !other(r)))) return false;
  const line = { x, y: y - size, width, height: 1.3 * size };
  const across = (b: Box) =>
    b.y < line.y + line.height && line.y < b.y + b.height
      ? Math.min(b.x + b.width, x + width) - Math.max(b.x, x)
      : 0;
  if (pictures.some((p) => p.order > last && across(p.box) > 0)) return false;
  let drawn = 0;
  for (const s of shapes)
    if (s.order > last && s.box.height <= LETTER_SHAPE_EM * size)
      drawn += Math.max(0, across(s.box));
  return drawn < LETTER_SHAPE_SHARE * width;
}
