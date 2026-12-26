// W-170 (WP-M) Side boxes: a tinted or framed box of prose with page text beside it (a pull
// quote between two columns, a callout or reference box set into a column, a grid of cards)
// is read as a block of its own. Its lines are taken out of the page before S6 looks for
// gutters, so the columns on either side are found and read whole, and the box is read on its
// own (its own columns top to bottom).

import { SAME_SIZE_TOL } from "../constants.ts";
import type { Box, Line, LineRun, PageLines, PathBox } from "../types.ts";
import { lineText } from "./s2-characters.ts";

/** W-170: a box is at least this wide and this tall (ems of the page's body text). */
const BOX_MIN_WIDTH_EM = 6;
const BOX_MIN_HEIGHT_EM = 2;
/** W-170: lines of words (two or more) inside a box, at least. */
const BOX_MIN_LINES = 2;
/**
 * W-170: where the box cuts a line in two, the gap between the pieces at the box's edge is at
 * least this (ems): a word gap there is a highlight behind part of a line, not a box.
 */
const BOX_EDGE_GAP_EM = 0.6;
/** W-170: a box this close to the whole page (share of its area) is the page's backdrop. */
const BOX_PAGE_SHARE = 0.6;

/** W-1767: a frame's title tab is at most this tall (ems): one line with its padding. */
const TAB_MAX_HEIGHT_EM = 3;

/** A side box and the line pieces read inside it. */
export interface SideBox {
  box: Box;
  lines: Line[];
  /** Page text sits beside it, on its rows. */
  beside: boolean;
  /** W-1767: a frame under a title tab. */
  card?: true;
  /** The page lines it takes, each with the pieces of it left outside the box. */
  taken: Map<Line, Line[]>;
}

interface Candidate {
  path: PathBox;
  /** The path's box, with its title tab's (W-1767). */
  box: Box;
  tabbed: boolean;
  inside: Line[];
}

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const centreIn = (b: Box, o: Box) => {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return cx > o.x && cx < right(o) && cy > o.y && cy < bottom(o);
};
const overlaps = (a: Box, b: Box) =>
  a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);
const inner = (b: Box, by: number): Box => ({
  x: b.x + by,
  y: b.y + by,
  width: b.width - 2 * by,
  height: b.height - 2 * by,
});
const within = (a: Box, b: Box, tol: number) =>
  a.x >= b.x - tol &&
  a.y >= b.y - tol &&
  right(a) <= right(b) + tol &&
  bottom(a) <= bottom(b) + tol;
const wordCount = (text: string) =>
  text
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w)).length;

function piece(line: Line, runs: LineRun[]): Line {
  const first = runs[0] as LineRun;
  const own = [{ ...first, gapBefore: "none" as const }, ...runs.slice(1)];
  return {
    ...line,
    runs: own,
    text: lineText(own),
    box: unionBox(own),
    ...pieceMetrics(line, own),
  };
}

/** W-380: a piece's size differs from its line's by more than this share to take its own. */
const PIECE_SIZE_DIFF = 0.15;

/**
 * W-380 (WP-R2): the size and baseline of a piece cut from a line. S3 can put two streams on
 * one line (a pull quote in 13 pt beside 9 pt text on a shared baseline); the line takes the
 * size of the stream with more letters, and a piece cut from it at a gutter or a box's edge
 * kept that size. The body piece then read as a size change and broke its paragraph, and the
 * quote's piece read as body text. A piece whose own size (the one carrying the most of its
 * letters) differs from the line's by over PIECE_SIZE_DIFF takes its own size and baseline.
 */
export function pieceMetrics(line: Line, runs: LineRun[]): { size: number; baseline: number } {
  const bySize = new Map<number, number>();
  for (const r of runs) {
    const k = Math.round(r.size * 4) / 4;
    bySize.set(k, (bySize.get(k) ?? 0) + r.text.replace(/\s/g, "").length);
  }
  let size = line.size;
  let most = -1;
  for (const [k, n] of bySize)
    if (n > most) {
      most = n;
      size = k;
    }
  if (Math.abs(size - line.size) <= PIECE_SIZE_DIFF * Math.max(size, line.size))
    return { size: line.size, baseline: line.baseline };
  const own = runs.filter((r) => Math.abs(r.size - size) < 0.2);
  const byBase = new Map<number, number>();
  for (const r of own) {
    const k = Math.round(r.baseline * 2) / 2;
    byBase.set(k, (byBase.get(k) ?? 0) + r.text.length);
  }
  let baseline = line.baseline;
  most = -1;
  for (const [k, n] of byBase)
    if (n > most) {
      most = n;
      baseline = k;
    }
  return { size, baseline };
}

/**
 * W-170: the page's side boxes, and its body lines with the boxes' lines taken out (a line the
 * box's edge cuts is split there). Furniture lines stay with the page.
 */
export function sideBoxes(page: PageLines, em: number): SideBox[] {
  const paths = page.paths ?? [];
  if (!paths.length) return [];
  const body = page.lines.filter((l) => !l.furniture && l.text !== "" && !l.caption);
  if (body.length < BOX_MIN_LINES + 1) return [];
  const floats = page.floats ?? [];
  const pageArea = page.width * page.height;
  const candidates: Candidate[] = [];
  // Found once: a page of drawings has thousands of paths, and few of them can be a tab.
  const tabs = paths.filter(
    (q) =>
      q.fill &&
      q.box.height >= em &&
      q.box.height <= TAB_MAX_HEIGHT_EM * em &&
      q.box.width >= BOX_MIN_WIDTH_EM * em,
  );
  for (const p of paths) {
    const tab = titleTab(p, tabs, body, em);
    const b = tab ? unionBox([p.box, tab]) : p.box;
    if (!p.fill && !p.stroke) continue;
    if (b.width < BOX_MIN_WIDTH_EM * em || b.height < BOX_MIN_HEIGHT_EM * em) continue;
    if (b.width * b.height > BOX_PAGE_SHARE * pageArea) continue;
    // A float's own paths (a chart's panel, a table's frame) are W-114's.
    if (floats.some((f) => overlaps(f.box, b))) continue;
    const inside = body.filter((l) => l.runs.some((r) => centreIn(r, b)));
    const words = inside.filter((l) => wordCount(l.text) >= 2);
    if (words.length < BOX_MIN_LINES) continue;
    candidates.push({ path: p, box: b, tabbed: !!tab, inside });
  }
  if (!candidates.length) return [];
  // The outermost boxes: a box inside another (a frame round a tint, a panel in a card) is
  // part of it.
  candidates.sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);
  const kept: Candidate[] = [];
  for (const c of candidates) {
    // (Changed with W-1767) cards stacked edge to edge touch by a hair: no overlap.
    if (kept.some((k) => overlaps(k.box, c.tabbed && k.tabbed ? inner(c.box, 0.1 * em) : c.box)))
      continue;
    kept.push(c);
  }
  const boxes: SideBox[] = [];
  for (const { path, box: b, tabbed, inside } of kept) {
    const tol = 0.5 * em;
    const pieces: Line[] = [];
    const outside = new Map<Line, Line[]>();
    let cutBad = false;
    for (const l of inside) {
      const inRuns = l.runs.filter((r) => centreIn(r, b));
      const outRuns = l.runs.filter((r) => !centreIn(r, b));
      if (outRuns.length) {
        // The box's edge must fall in a gap wider than a word space.
        const gapOk = l.runs.every((r, i) => {
          const prev = l.runs[i - 1];
          if (!prev || centreIn(prev, b) === centreIn(r, b)) return true;
          return r.x - (prev.x + prev.width) >= BOX_EDGE_GAP_EM * l.size;
        });
        if (!gapOk) cutBad = true;
        // The pieces left and right of the box are lines of their own (two columns' pieces).
        const cx = (r: LineRun) => r.x + r.width / 2;
        const sides = [
          outRuns.filter((r) => cx(r) < b.x + b.width / 2),
          outRuns.filter((r) => cx(r) >= b.x + b.width / 2),
        ].filter((rs) => rs.length);
        outside.set(
          l,
          sides.map((rs) => piece(l, rs)),
        );
      }
      pieces.push(outRuns.length ? piece(l, inRuns) : l);
    }
    if (cutBad) continue;
    if (!pieces.every((l) => within(l.box, b, tol))) continue;
    // A table set in a tint: three or more pieces on one row, or rows of figures.
    const letters = pieces.map((l) => l.text).join("");
    if ((letters.match(/\p{L}/gu) ?? []).length <= (letters.match(/\p{N}/gu) ?? []).length)
      continue;
    const rowOf = (l: Line) => pieces.filter((o) => Math.abs(o.baseline - l.baseline) < 0.5 * em);
    if (pieces.some((l) => rowOf(l).length >= 3)) continue;
    // A shaded row with others like it just above or below is one of a table's banded rows;
    // a taller one is a bar of a list set as a stack of bars, unless it also has a neighbour
    // beside it on the same rows (a grid of cards).
    const stacked = paths.filter((q) => q !== path && stacks(q.box, b, em));
    if (stacked.some((q) => Math.max(q.box.height, b.height) < 3 * em)) continue;
    if (stacked.length && !paths.some((q) => q !== path && besideRow(q.box, b, em))) continue;
    // Page text beside it, on its rows, wholly left or right of it (else S6 decides whether
    // its own columns make it a box).
    const others = body.filter((l) => !inside.includes(l));
    for (const [, outs] of outside) others.push(...outs);
    const aside = (l: Line) => right(l.box) <= b.x || l.box.x >= right(b);
    // W-1767: a frame under a title tab is one of the page's cards when any of its text stands
    // to the frame's side, on its rows or not. An abstract's frame as wide as the text is not.
    const beside = others.some((l) => {
      const cy = l.box.y + l.box.height / 2;
      return aside(l) && (tabbed || (cy > b.y && cy < bottom(b)));
    });
    const taken = new Map<Line, Line[]>();
    for (const l of inside) taken.set(l, outside.get(l) ?? []);
    boxes.push({ box: b, lines: pieces, beside, taken, ...(tabbed ? { card: true } : {}) });
  }
  return boxes;
}

/**
 * W-1767: the filled tab a frame's title is set in: it stands on the frame's top edge, starts at
 * its left or right corner, is narrower than the frame and one line tall, and holds that one
 * line. A header band as wide as its frame is a table's or a box's own first row.
 */
function titleTab(frame: PathBox, tabs: PathBox[], body: Line[], em: number): Box | undefined {
  const f = frame.box;
  if (!frame.stroke && !frame.fill) return undefined;
  // Two labels stacked over a picture (a name, a place) are no frame and tab.
  if (f.height <= TAB_MAX_HEIGHT_EM * em) return undefined;
  const tab = tabs.find((q) => {
    const t = q.box;
    if (q === frame) return false;
    if (Math.abs(bottom(t) - f.y) > 0.25 * em || t.width > f.width - 2 * em) return false;
    if (Math.abs(t.x - f.x) > 0.25 * em && Math.abs(right(t) - right(f)) > 0.25 * em) return false;
    const held = body.filter((l) => l.runs.some((r) => centreIn(r, t)));
    return held.length === 1;
  });
  return tab?.box;
}

/** W-381: a pull quote's type is at least this many times the page's body size. */
const PULL_MIN_SIZE = 1.4;
/** W-381: a pull quote has at least this many lines and words. */
const PULL_MIN_LINES = 2;
const PULL_MIN_WORDS = 4;
/** W-381: successive lines of one quote sit at most this many of their size apart. */
const PULL_MAX_STEP = 2;
/** W-742: a quote in display type takes at most this many credit lines set under it. */
const PULL_CREDIT_LINES = 2;
/** W-381: the text that wraps round a quote runs on within this many ems (plus the quote's height) above or below it. */
const PULL_WRAP_EM = 3;

/** W-2290: a letter of an alphabet of text; those of the maths alphabets are a formula's. */
const TEXT_LETTER = /(?![\u{1D400}-\u{1D7FF}])\p{L}/u;

/**
 * W-424: a line's runs of another size than the body's (not display type) with body text
 * between them are marks inside its text (line numbers, subscripts, a symbol), not an inset's
 * line sharing a row with the column beside it, whose runs sit together at one end.
 */
function inline(l: Line, rs: readonly Line["runs"][number][], min: number): boolean {
  if (rs.every((r) => r.size >= min)) return false;
  const runs = l.runs.filter((r) => r.text.trim() !== "");
  const at = rs.map((r) => runs.indexOf(r)).filter((i) => i >= 0);
  return at.length > 0 && Math.max(...at) - Math.min(...at) + 1 > at.length;
}

/**
 * W-381 (WP-R2): a pull quote with no box: a stack of lines in display type (PULL_MIN_SIZE ×
 * the body or more) set into the text, which wraps round it: page text sits beside it on its
 * rows, and that same text runs on over the quote's width just above or below it (the column
 * is set narrower beside the quote). Read by rows, the quote's lines wove into the column
 * beside it, or cut two columns into bands line by line. It is read as a side box (W-170):
 * taken out of the page, read on its own, and put in at a paragraph break. A heading in one
 * column of two has the other column beside it, but the text above and below it is its own
 * column's, which never reaches the column beside it; it stays in place.
 *
 * W-424 (WP-T): an inset in type of another size than the body's (over SAME_SIZE_TOL off it,
 * not display type: a quote a little larger, a summary a little smaller) is one too when it is
 * set into the middle of the text: page text beside it on both sides, and a run of body text
 * just above or below it reaching over both the inset and the text beside it. Its lines are
 * cut from the rows S3 built across the columns (runs of its size only).
 */
export function pullQuotes(page: PageLines, em: number, boxes: SideBox[]): SideBox[] {
  const body = page.lines.filter(
    (l) => !l.furniture && l.text !== "" && !l.caption && l.float === undefined,
  );
  const min = PULL_MIN_SIZE * em;
  const other = (size: number) => size >= min || Math.abs(size - em) > SAME_SIZE_TOL * em;
  const bigRuns = (l: Line) => l.runs.filter((r) => other(r.size));
  const big = body
    .filter((l) => {
      const rs = bigRuns(l);
      return rs.length && TEXT_LETTER.test(rs.map((r) => r.text).join("")) && !inline(l, rs, min);
    })
    .filter((l) => !boxes.some((b) => overlaps(l.box, b.box)))
    .sort((a, b) => a.baseline - b.baseline);
  if (big.length < PULL_MIN_LINES) return [];
  const pieceOf = new Map<Line, Line>();
  for (const l of big) {
    const rs = bigRuns(l);
    pieceOf.set(l, rs.length === l.runs.length ? l : piece(l, rs));
  }
  // Stacks: each line goes on the last stack whose bottom line it follows on.
  const stacks: Line[][] = [];
  for (const l of big) {
    const p = pieceOf.get(l) as Line;
    const stack = stacks.find((s) => {
      const q = pieceOf.get(s.at(-1) as Line) as Line;
      const step = p.baseline - q.baseline;
      const across = Math.min(right(p.box), right(q.box)) - Math.max(p.box.x, q.box.x);
      return (
        step > 0 &&
        step <= PULL_MAX_STEP * Math.max(p.size, q.size) &&
        across > 0 &&
        Math.abs(p.size - q.size) <= 0.15 * Math.max(p.size, q.size) &&
        p.size >= min === q.size >= min
      );
    });
    if (stack) stack.push(l);
    else stacks.push([l]);
  }
  const out: SideBox[] = [];
  const isDisplay = (stack: Line[]) => stack.every((l) => (pieceOf.get(l) as Line).size >= min);
  const boxOf = (stack: Line[]) => unionBox(stack.map((k) => (pieceOf.get(k) as Line).box));
  const inStack = new Set(stacks.flat());
  // W-424: the paragraphs of one inset are one stack when no body text lies between them.
  const bodyRuns = body
    .filter((l) => !inStack.has(l) || l.runs.some((r) => !other(r.size)))
    .flatMap((l) => l.runs.filter((r) => !other(r.size)));
  const between = (a: Box, c: Box) => {
    const x0 = Math.max(a.x, c.x);
    const x1 = Math.min(right(a), right(c));
    const y0 = Math.min(bottom(a), bottom(c));
    const y1 = Math.max(a.y, c.y);
    return bodyRuns.some((r) => {
      const cy = r.y + r.height / 2;
      return cy > y0 && cy < y1 && Math.min(r.x + r.width, x1) > Math.max(r.x, x0);
    });
  };
  for (let i = 0; i < stacks.length; i++) {
    const a = stacks[i] as Line[];
    if (a.length < PULL_MIN_LINES || isDisplay(a)) continue;
    for (let j = i + 1; j < stacks.length; j++) {
      const c = stacks[j] as Line[];
      if (c.length < PULL_MIN_LINES || isDisplay(c)) continue;
      const pa = boxOf(a);
      const pc = boxOf(c);
      const size = (st: Line[]) => (pieceOf.get(st[0] as Line) as Line).size;
      const overlap = Math.min(right(pa), right(pc)) - Math.max(pa.x, pc.x);
      if (overlap < 0.5 * Math.min(pa.width, pc.width)) continue;
      if (Math.abs(size(a) - size(c)) > 0.15 * Math.max(size(a), size(c))) continue;
      if (bottom(pa) > pc.y && bottom(pc) > pa.y) continue;
      if (between(pa, pc)) continue;
      a.push(...c);
      a.sort((x, y) => x.baseline - y.baseline);
      stacks.splice(j, 1);
      j = i;
    }
  }
  for (const stack of stacks) {
    if (stack.length < PULL_MIN_LINES) continue;
    // W-424: an inset not in display type is held to the stricter test below. It takes in
    // whole lines inside its width just above or below it (its title, a byline).
    const display = isDisplay(stack);
    const whole = new Set<Line>();
    for (let grown = !display; grown; ) {
      grown = false;
      const q = boxOf(stack);
      for (const l of body) {
        if (whole.has(l) || stack.includes(l)) continue;
        if (inStack.has(l) && !stacks.some((st) => st.length === 1 && st[0] === l)) continue;
        const p = l.box;
        const gap = Math.max(p.y - bottom(q), q.y - bottom(p));
        if (p.x < q.x - 0.5 * em || right(p) > right(q) + 0.5 * em) continue;
        if (gap > PULL_MAX_STEP * l.size || l.size >= min) continue;
        whole.add(l);
        pieceOf.set(l, l);
        stack.push(l);
        grown = true;
      }
      stack.sort((x, y) => x.baseline - y.baseline);
    }
    // W-742 (WP-AK): a quote in display type takes its credit line(s) set right under it: up
    // to PULL_CREDIT_LINES whole lines in smaller type than the body, inside its width, each
    // within PULL_MAX_STEP of its size below the line above. Left out, the credit line was a
    // band of its own across the gutter the quote straddles, cutting both columns there.
    for (let n = 0; display && n < PULL_CREDIT_LINES; n++) {
      const q = boxOf(stack);
      const credit = body.find(
        (l) =>
          !stack.includes(l) &&
          (!inStack.has(l) || stacks.some((st) => st.length === 1 && st[0] === l)) &&
          l.size < (1 - SAME_SIZE_TOL) * em &&
          l.box.y >= bottom(q) - 0.5 * l.size &&
          l.box.y - bottom(q) <= PULL_MAX_STEP * l.size &&
          l.box.x >= q.x - 0.5 * em &&
          right(l.box) <= right(q) + 0.5 * em,
      );
      if (!credit) break;
      whole.add(credit);
      pieceOf.set(credit, credit);
      stack.push(credit);
    }
    const pieces = stack.map((l) => pieceOf.get(l) as Line);
    if (pieces.reduce((n, l) => n + wordCount(l.text), 0) < PULL_MIN_WORDS) continue;
    const b = unionBox(pieces.map((l) => l.box));
    const taken = new Map<Line, Line[]>();
    for (const l of stack) {
      const rest = whole.has(l) ? [] : l.runs.filter((r) => !other(r.size));
      taken.set(l, rest.length ? [piece(l, rest)] : []);
    }
    const others = body.filter((l) => !taken.has(l));
    for (const [, rest] of taken) others.push(...rest);
    const beside = others.filter((l) => {
      const cy = l.box.y + l.box.height / 2;
      return cy > b.y && cy < bottom(b) && (right(l.box) <= b.x || l.box.x >= right(b));
    });
    if (!beside.length) continue;
    const reach = PULL_WRAP_EM * em + b.height;
    const acrossX = (p: Box, q: Box) => Math.min(right(p), right(q)) > Math.max(p.x, q.x);
    const wraps = others.some(
      (l) =>
        (l.box.y + l.box.height <= b.y + 0.5 * em || l.box.y >= bottom(b) - 0.5 * em) &&
        l.box.y + l.box.height >= b.y - reach &&
        l.box.y <= bottom(b) + reach &&
        l.size < min &&
        acrossX(l.box, b) &&
        beside.some((s) => acrossX(l.box, s.box)),
    );
    if (!wraps) continue;
    if (!display && !inset(b, beside, others, em, reach)) continue;
    out.push({ box: b, lines: pieces, beside: true, taken });
  }
  return out;
}

/**
 * W-424: the inset `b` is set into the middle of the text: lines beside it on both sides, and
 * a run of body-size text within `reach` above or below it that runs over the inset and over
 * a line beside it (runs, not lines: S3 builds one line across columns that share baselines).
 */
function inset(b: Box, beside: Line[], others: Line[], em: number, reach: number): boolean {
  // (Changed with W-1768) text, not the marks of a block of notes ("1", "©") beside its lines.
  const text = beside.filter((l) => wordCount(l.text) > 0);
  const leftOf = text.filter((l) => right(l.box) <= b.x);
  const rightOf = text.filter((l) => l.box.x >= right(b));
  if (!leftOf.length || !rightOf.length) return false;
  const over = (r: LineRun, x0: number, x1: number) =>
    Math.min(r.x + r.width, x1) > Math.max(r.x, x0);
  return others.some(
    (l) =>
      (l.box.y + l.box.height <= b.y + 0.5 * em || l.box.y >= bottom(b) - 0.5 * em) &&
      l.box.y + l.box.height >= b.y - reach &&
      l.box.y <= bottom(b) + reach &&
      l.runs.some(
        (r) =>
          Math.abs(r.size - em) <= SAME_SIZE_TOL * em &&
          over(r, b.x, right(b)) &&
          beside.some((s) => over(r, s.box.x, right(s.box))),
      ),
  );
}

/** W-170: the page's lines with the boxes' lines taken out. */
export function outsideBoxes(lines: Line[], boxes: SideBox[]): Line[] {
  return lines.flatMap((l) => {
    for (const b of boxes) {
      const t = b.taken.get(l);
      if (t !== undefined) return t;
    }
    return [l];
  });
}

/** Another box with the same left and right edges just above or below. */
function stacks(q: Box, p: Box, em: number): boolean {
  if (Math.abs(q.x - p.x) >= 2 || Math.abs(right(q) - right(p)) >= 2) return false;
  if (Math.abs(q.y - p.y) < 1 && Math.abs(bottom(q) - bottom(p)) < 1) return false;
  const gap = Math.max(q.y - bottom(p), p.y - bottom(q));
  return gap <= 1.5 * em;
}

/** Another box with the same top and bottom just left or right. */
function besideRow(q: Box, p: Box, em: number): boolean {
  if (Math.abs(q.y - p.y) >= 2 || Math.abs(bottom(q) - bottom(p)) >= 2) return false;
  if (Math.abs(q.x - p.x) < 1 && Math.abs(right(q) - right(p)) < 1) return false;
  const gap = Math.max(q.x - right(p), p.x - right(q));
  return gap <= 1.5 * em;
}

function unionBox(boxes: Box[]): Box {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
