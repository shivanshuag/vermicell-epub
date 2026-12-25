// W-2112 The page's paragraphs at a figure's edges. Called for each figure before it is made.

import { FLOAT_PAD_PT, FLOAT_PROSE_MIN_WORDS, FLOAT_TINT_THIN_EM } from "../constants.ts";
import type { Box, Line, PageLines } from "../types.ts";

/** W-2112: a paragraph's lines are at most this far apart, baseline to baseline (× the size). */
const EDGE_PITCH = 1.7;
/** W-2112: how much the step into the figure may differ from the paragraph's own (× the size). */
const EDGE_PITCH_TOL = 0.12;
/** W-2112: with no third line to compare the step with, it is at most this (× the size). */
const EDGE_PITCH_ALONE = 1.4;
/** W-2112: a first line's indent, or a list's hanging one, is at most this (× the size). */
const EDGE_INDENT_EM = 3;
/** W-2112: a head stands at most this far over its paragraph's first line (× that line's size). */
const EDGE_HEAD_STEP = 2.6;
/** W-2112: a mark no larger than this either way (× the size) is a bullet or a tick box. */
const EDGE_MARK_EM = 1.5;
/** W-2112: a row of this many pieces is a table's: a page of text has fewer columns. */
const EDGE_ROW_PIECES = 5;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const xOverlap = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
const yOverlap = (a: Box, b: Box) => Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
const holds = (a: Box, b: Box) =>
  a.x <= b.x + 2 && a.y <= b.y + 2 && right(a) >= right(b) - 2 && bottom(a) >= bottom(b) - 2;
const centreIn = (l: Box, b: Box) => {
  const x = l.x + l.width / 2;
  const y = l.y + l.height / 2;
  return x >= b.x && x <= right(b) && y >= b.y && y <= bottom(b);
};
const letterWords = (l: Line) => (l.text.match(/\p{L}{2,}/gu) ?? []).length;
const bold = (l: Line) => l.runs.every((r) => !r.text.trim() || r.style.bold);
/** What a line draws, near enough: its capitals' height above the baseline, its tails below. */
const inkOf = (l: Line): Box => ({
  ...l.box,
  y: l.baseline - 0.7 * l.size,
  height: 0.8 * l.size,
});

export interface EdgeText {
  /** The page's text among the figure's lines. */
  lines: Line[];
  /** Those the figure's picture cannot end before: they are masked out of it. */
  masked: Line[];
  /** What is left of the figure, or undefined when nothing but text was in it. */
  box?: Box;
}

/**
 * W-2112: the lines of a figure that belong to a paragraph of the page beside it. A figure grows
 * over the short lines near it (its labels), and a narrow column's first line under a wide
 * photo is as short; a frame cut into bands at its paragraphs holds a line or two in each band.
 * Such a line stands at the figure's edge and goes on outside it: the next line there has its
 * size, its left or right edge and its paragraph's own step, and nothing is drawn between them
 * or over the line. Then the line is text and the picture ends before it. A picture with a
 * `photo` in it cannot be masked: it ends before the line whatever box or curve reaches into it.
 */
export function edgeText(
  inside: Line[],
  outside: Line[],
  page: PageLines,
  area: Box,
  B: number,
  photo = false,
): EdgeText | undefined {
  const thin = FLOAT_TINT_THIN_EM * B;
  const slight = (b: Box) => Math.min(b.width, b.height) <= thin;
  const paths = (page.paths ?? []).filter((p) => !p.furniture).map((p) => p.box);
  const images = page.images.map((im) => im.box);
  const ink = [...paths, ...images];
  const out = new Set<Line>();

  /** Nothing is drawn over the line but a ground that ends with it on the paragraph's side. */
  const clear = (l: Line, down: boolean) => {
    const own = inkOf(l);
    return ink.every((b) => {
      if (xOverlap(b, own) <= 0.5 || yOverlap(b, own) <= 0.5) return true;
      if (b.height <= 0.2 * l.size && b.y >= l.baseline - 0.1 * l.size) return true; // an underline
      // The edge or a corner of a drawing that reaches into the line from the figure's side.
      if (yOverlap(b, own) <= (b.width <= 0.25 * l.box.width ? 0.5 : 0.35) * l.size) {
        if (down ? b.y < own.y : bottom(b) > bottom(own)) return true;
      }
      if (!holds(b, own)) return false;
      if (holds(b, area)) return true;
      const past = down ? bottom(b) - l.baseline : l.baseline - 0.7 * l.size - b.y;
      return (
        past <= l.size || outside.some((o) => xOverlap(o.box, l.box) > 0 && holds(b, inkOf(o)))
      );
    });
  };
  const all = [...inside, ...outside];
  const between = (a: Line, b: Line) => {
    const [hi, lo] = a.baseline < b.baseline ? [a, b] : [b, a];
    const x = Math.max(hi.box.x, lo.box.x);
    const span = { x, width: Math.min(right(hi.box), right(lo.box)) - x };
    return (
      all.some(
        (q) =>
          q !== a &&
          q !== b &&
          q.baseline > hi.baseline + 0.5 &&
          q.baseline < lo.baseline - 0.5 &&
          Math.min(right(q.box), span.x + span.width) - Math.max(q.box.x, span.x) > 0,
      ) ||
      // a rule between them, wider than a word's underline
      paths.some(
        (p) =>
          p.height <= thin &&
          p.y > hi.baseline + 0.35 * hi.size &&
          bottom(p) < lo.baseline - 0.7 * lo.size &&
          p.width >= 0.9 * span.width &&
          xOverlap(p, { ...hi.box, ...span }) >= 0.9 * span.width,
      )
    );
  };
  const step = (a: Line, b: Line) => Math.abs(b.baseline - a.baseline);
  /** The two lines have one size, and one edge or an indent between them. */
  const flush = (a: Line, b: Line) => {
    if (Math.abs(a.size - b.size) > 0.5) return false;
    const [hi, lo] = a.baseline < b.baseline ? [a, b] : [b, a];
    const dx = hi.box.x - lo.box.x;
    return (
      Math.abs(dx) <= 1 ||
      Math.abs(right(hi.box) - right(lo.box)) <= 1 ||
      (Math.abs(dx) <= EDGE_INDENT_EM * a.size && xOverlap(a.box, b.box) > 0.5 * lo.box.width)
    );
  };
  const next = (from: Line, down: boolean, pool: Line[]) =>
    pool
      .filter(
        (o) =>
          o !== from &&
          (down ? o.baseline > from.baseline + 0.5 : o.baseline < from.baseline - 0.5) &&
          step(o, from) <= EDGE_PITCH * from.size &&
          flush(from, o) &&
          !between(from, o),
      )
      .sort((a, b) => step(a, from) - step(b, from))[0];

  /** The mark before a line: a bullet, a tick box, or a legend's key. */
  const markOf = (l: Line) =>
    paths.find((b) => {
      const middle = b.y + b.height / 2;
      return (
        right(b) <= l.box.x + 0.5 &&
        l.box.x - right(b) <= EDGE_MARK_EM * l.size &&
        b.width <= 2 * EDGE_MARK_EM * l.size &&
        b.height <= EDGE_MARK_EM * l.size &&
        middle > l.box.y &&
        middle < l.baseline + 0.1 * l.size
      );
    });
  /** The lines have marks of two kinds: the entries of a legend, no list. */
  const keyed = (l: Line, others: Line[]) => {
    const own = markOf(l);
    return (
      !!own &&
      others.some((o) => {
        const b = markOf(o);
        return (
          !!b && (Math.abs(b.width - own.width) > 0.5 || Math.abs(b.height - own.height) > 0.5)
        );
      })
    );
  };

  /** A row of more pieces than a page has columns of text: a table's, half of it in the figure. */
  const tabled = (l: Line) =>
    all.filter((q) => Math.abs(q.baseline - l.baseline) <= 0.3 * l.size).length >= EDGE_ROW_PIECES;

  /** The lines are the titles of panels side by side: one line goes over both, read as one. */
  const titles = (l: Line, chain: Line[], down: boolean, pool: Line[]) =>
    inside.some((q) => {
      if (q === l || Math.abs(q.baseline - l.baseline) > 0.3 * l.size) return false;
      const own = next(q, down, pool);
      const over = (c: Line, t: Line) => xOverlap(c.box, t.box) > 0.5 * t.box.width;
      return !!own && own !== chain[0] && chain.some((c) => over(c, l) && over(c, q));
    });

  /** The paragraph beside the figure that the line opens (`down`) or ends. */
  const goesOn = (l: Line, down: boolean) => {
    const pool = [...outside, ...out];
    const o = next(l, down, pool);
    if (!o) return false;
    const chain = [o];
    for (let at = o; chain.length < 4; ) {
      const n = next(at, down, pool);
      if (!n) break;
      chain.push(n);
      at = n;
    }

    if (keyed(l, chain) || chain.some(tabled) || titles(l, chain, down, pool)) return false;
    const own = step(l, o);
    // The last two lines of a paragraph, its short end outside.
    if (down && letterWords(l) >= 4 && chain.length === 1 && right(o.box) < right(l.box))
      return (
        Math.abs(o.box.x - l.box.x) <= 1 &&
        own <= EDGE_PITCH_ALONE * l.size &&
        letterWords(l) + letterWords(o) >= FLOAT_PROSE_MIN_WORDS
      );
    if (chain.reduce((n, q) => n + letterWords(q), 0) < FLOAT_PROSE_MIN_WORDS) return false;
    const second = chain[1];
    // A paragraph parted from the next one by more than its lines are has a step of its own.
    if (!second || step(o, second) > own + EDGE_PITCH_TOL * l.size)
      return own <= EDGE_PITCH_ALONE * l.size && (!!second || letterWords(o) >= 4);
    return own - step(o, second) <= EDGE_PITCH_TOL * l.size;
  };
  /** A head over a paragraph's first line, both under the figure. */
  const heads = (l: Line) => {
    if (letterWords(l) < 1) return false;
    const o = outside
      .filter(
        (q) =>
          q.baseline > l.baseline &&
          step(q, l) <= EDGE_HEAD_STEP * q.size &&
          Math.abs(q.box.x - l.box.x) <= 1 &&
          !between(l, q),
      )
      .sort((a, b) => step(a, l) - step(b, l))[0];
    if (!o || letterWords(o) < 3) return false;
    if (!(l.size > o.size + 0.4 || (bold(l) && !bold(o) && l.size >= o.size - 0.5))) return false;
    const after = next(o, true, outside);
    return !!after && letterWords(o) + letterWords(after) >= FLOAT_PROSE_MIN_WORDS;
  };
  const beyond = (l: Line, down: boolean) =>
    inside.some(
      (q) =>
        q !== l &&
        !out.has(q) &&
        xOverlap(q.box, l.box) > 0 &&
        (down ? q.baseline > l.baseline + 0.5 : q.baseline < l.baseline - 0.5),
    );
  /** One of three or more pieces of a row that do not all go on outside: a table's head. */
  const cell = (l: Line, down: boolean) => {
    const row = inside.filter((q) => q !== l && Math.abs(q.baseline - l.baseline) <= 0.3 * l.size);
    return row.length >= 2 && !row.every((q) => out.has(q) || goesOn(q, down) || heads(q));
  };
  // A line that stands half in the figure is another column's: the cut takes care of it (W-821).
  const free = inside.filter(
    (l) =>
      !l.furniture &&
      letterWords(l) >= 1 &&
      l.box.x >= area.x - l.size &&
      right(l.box) <= right(area) + l.size,
  );
  const lower = new Set<Line>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of free) {
      if (out.has(l)) continue;
      const down = !beyond(l, true) && clear(l, true) && (goesOn(l, true) || heads(l));
      if (!down && !(!beyond(l, false) && clear(l, false) && goesOn(l, false))) continue;
      if (cell(l, down)) continue;
      out.add(l);
      if (down) lower.add(l);
      grew = true;
    }
  }
  if (!out.size) return undefined;
  // A line level with one of them, clear of the drawing, stands on that side too (the last
  // line's signature), unless it carries on lines of the figure (a listing in the next column).
  for (const l of free)
    if (!out.has(l))
      for (const o of [...out])
        if (
          !next(
            l,
            !lower.has(o),
            inside.filter((q) => !out.has(q)),
          ) &&
          Math.abs(o.baseline - l.baseline) <= 0.3 * l.size &&
          clear(l, lower.has(o))
        ) {
          out.add(l);
          if (lower.has(o)) lower.add(l);
          break;
        }

  const rest = inside.filter((l) => !out.has(l));
  const text = [...out].map(inkOf);
  // What is drawn besides the text's own grounds, borders, bullets and underlines.
  const mine = ink.filter((b) => centreIn(b, area));
  const ground = mine.filter((b) => !images.includes(b) && text.some((t) => holds(b, t)));
  // A tint painted in pieces (a strip a line, its padding apart): the pieces that touch one
  // behind text and are as high, or stand in line with it under the box's other lines.
  for (const g of ground)
    for (const b of mine) {
      if (images.includes(b) || ground.includes(b)) continue;
      const level = Math.abs(b.y - g.y) <= 0.5 && Math.abs(b.height - g.height) <= 0.5;
      const inLine =
        (Math.abs(b.x - g.x) <= 1 || Math.abs(right(b) - right(g)) <= 1) &&
        Math.min(b.width, g.width) >= 0.8 * Math.max(b.width, g.width);
      if ((level && xOverlap(b, g) >= -0.5) || (inLine && yOverlap(b, g) >= -0.5)) ground.push(b);
    }
  const art = mine.filter(
    (b) =>
      images.includes(b) ||
      !(
        slight(b) ||
        ground.includes(b) ||
        Math.max(b.width, b.height) <= EDGE_MARK_EM * B ||
        (Math.min(b.width, b.height) <= EDGE_MARK_EM * B &&
          inside.some((l) => holds(b, inkOf(l)) && letterWords(l) >= 3))
      ),
  );
  const rows = rest.filter((l) =>
    rest.some((o) => o !== l && Math.abs(o.baseline - l.baseline) <= 0.3 * l.size),
  );
  const prose = rest.filter((l) => letterWords(l) >= 3);
  // Only text was in it (a frame's band with a line or two in it): all of it is text.
  if (
    !art.length &&
    !rows.length &&
    !rest.some((l) => l.furniture) &&
    2 * prose.length >= rest.length &&
    (!rest.length || ground.length + mine.filter(slight).length === mine.length || prose.length)
  )
    return { lines: [...inside], masked: [] };

  let top = area.y;
  let end = bottom(area);
  const masked: Line[] = [];
  const kept = [
    ...rest.map(inkOf),
    ...mine.filter((b) => !images.includes(b) && !slight(b) && !ground.includes(b)),
  ];
  const lowest = Math.max(...kept.map(bottom));
  const highest = Math.min(...kept.map((b) => b.y));
  // The picture is cut FLOAT_PAD_PT outside its box: clear of the line's ink, unless what is
  // drawn comes nearer.
  for (const l of out) {
    const t = inkOf(l);
    // The accent of a capital stands over the others.
    const accent = lower.has(l) && /\p{Lu}\p{M}/u.test(l.text.normalize("NFD"));
    const gap = (accent ? 0.35 : 0.1) * l.size;
    const floor = photo && lowest <= bottom(l.box) + gap ? 0 : lowest;
    const roof = photo && highest >= l.box.y - gap ? Infinity : highest;
    if (lower.has(l)) {
      if (floor > t.y + gap) masked.push(l);
      else end = Math.min(end, t.y - gap, Math.max(floor, t.y - gap - FLOAT_PAD_PT));
    } else if (roof < bottom(t) - gap) masked.push(l);
    else top = Math.max(top, bottom(t) + gap, Math.min(roof, bottom(t) + gap + FLOAT_PAD_PT));
  }
  if (end - top <= B) return undefined;
  return { lines: [...out], masked, box: { ...area, y: top, height: end - top } };
}
