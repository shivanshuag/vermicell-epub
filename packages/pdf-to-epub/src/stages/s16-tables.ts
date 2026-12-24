// W-130 (new in X4 round, fourth pass): a table float made of real PDF text is written as an
// HTML table rather than a picture. Columns come from the table's vertical rules, or else from
// the white gaps between its words; rows from its horizontal rules, or else from its baselines
// (a row whose first cell is empty carries on the row above). When the cells cannot be told
// apart reliably (a word across a column gap, stacked maths in a cell, a mostly empty grid),
// there is no grid and the float stays a picture.

import { TABLE_MIN_ROWS } from "../constants.ts";
import type { Box, FloatRegion, Inline, Line, LineRun, PageLines, TableGrid } from "../types.ts";
import { linesToInlines } from "./s18-inlines.ts";

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;

/** A path at most this thick (pt) is a rule. */
const RULE_THICK = 1.5;
/** A gap between columns, in body sizes, when the table has no vertical rules. */
export const COLUMN_GAP_EM = 0.8;
const PAIRED_GUTTER_EM = COLUMN_GAP_EM / 3;
/** W-983: the frame's top rule may lie this many body sizes above the table's first text. */
const FRAME_TOP_REACH_EM = 0.6;
/** W-1041: a frame open at the bottom holding this many lines or fewer holds only a header. */
const OPEN_FRAME_HEAD_LINES = 3;
/** W-1042: pieces of a rule this close (pt) meet: one rule drawn a cell at a time. */
const RULE_JOIN = 1.5;
/** At most this share of the cells may be empty. */
const MAX_EMPTY = 0.5;
/** W-602: a first-row cell of this many words, ending at a stop, is data, not a heading. */
export const HEAD_MAX_WORDS = 6;
/** W-1779: at most this many rows of names under a group label. */
const HEAD_MAX_ROWS = 3;
/** Words of three letters or more: "2. Q. 3. Q." or "2° tr. 3° tr." (quarters) is a row of labels, not a sentence. */
const words = (t: string) => t.match(/\p{L}{3,}/gu)?.length ?? 0;
/**
 * W-1248: a piece that is only figures in brackets ("(0.0705)", "(0.107) (0.146)", "[1.2, 3.4]"):
 * the standard errors, t-values or intervals a statistics table sets under each estimate.
 */
const BRACKETED = /^(?:[([][^()[\]]*\d[^()[\]]*[)\]][*†‡]*\s*)+$/u;

interface Atom {
  run: LineRun;
  line: Line;
  box: Box;
}

/** Positions (x or y) of rules, grouped within 1 pt, with how much of the span they cover. */
function rules(
  boxes: Box[],
  pos: (b: Box) => number,
  from: (b: Box) => number,
  to: (b: Box) => number,
): Array<{ at: number; cover: number }> {
  const groups: Array<{ at: number; spans: Array<[number, number]> }> = [];
  for (const b of [...boxes].sort((a, c) => pos(a) - pos(c))) {
    const g = groups.find((x) => Math.abs(x.at - pos(b)) <= 1);
    if (g) g.spans.push([from(b), to(b)]);
    else groups.push({ at: pos(b), spans: [[from(b), to(b)]] });
  }
  return groups.map((g) => {
    const spans = g.spans.sort((a, b) => a[0] - b[0]);
    let cover = 0;
    let end = -Infinity;
    for (const [a, b] of spans) {
      const s = Math.max(a, end);
      if (b > s) cover += b - s;
      end = Math.max(end, b);
    }
    return { at: g.at, cover };
  });
}

/** Column separators from white gaps no word crosses (at least COLUMN_GAP_EM wide). */
function gapSeparators(atoms: Atom[], box: Box, B: number, gap = COLUMN_GAP_EM): number[] {
  const spans = atoms.map((a) => [a.box.x, right(a.box)] as [number, number]);
  spans.sort((a, b) => a[0] - b[0]);
  const seps: number[] = [];
  let end = spans[0]?.[1] ?? box.x;
  for (const [a, b] of spans.slice(1)) {
    if (a - end >= gap * B) seps.push((a + end) / 2);
    end = Math.max(end, b);
  }
  return seps;
}

export function tableGrid(
  page: PageLines,
  floatId: string,
  box: Box,
  B: number,
  columnGutters?: number[],
): TableGrid | undefined {
  // W-1047 (new in WP-BA): the rows W-1045 takes over the frame, and the body W-1041 takes
  // under an open one, are guesses; when they leave no grid (a word across the columns
  // further down, a cell of stacked lines, too many empty cells), the frame alone is the
  // table, as before them, rather than none (a picture of the table).
  const up = { take: true, took: false };
  const grid = gridOf(page, floatId, box, B, up, columnGutters);
  return grid || !up.took
    ? grid
    : gridOf(page, floatId, box, B, { take: false, took: false }, columnGutters);
}

// W-130: the last numbered entry can have a stub centred vertically
// beside several lines. Look for matching stacks above and below it,
// with tighter spacing than the gap between successive entries.
function joinCentredTail(rows: Atom[][][], B: number) {
  const centre = rows.findLastIndex((row) => row[0]?.length);
  const half = rows.length - 1 - centre;
  const first = centre - half;
  if (half < 1 || first < 2) return;
  const number = (i: number) => Number(rows[i]?.[0]?.[0]?.run.text.trim().match(/^\d+/u)?.[0]);
  if (number(centre) !== number(first - 1) + 1 || number(first - 1) !== number(first - 2) + 1)
    return;
  const stack = rows.slice(first);
  if (stack.some((r, i) => (i !== half && r[0]?.length) || r.slice(1).some((c) => !c.length)))
    return;
  const y = (i: number) => rows[i]?.[1]?.[0]?.run.baseline ?? NaN;
  const pitch = y(first + 1) - y(first);
  if (!(pitch > 0 && pitch <= 1.5 * B && y(first) - y(first - 1) > 1.35 * pitch)) return;
  const stub = rows[centre]?.[0]?.[0];
  if (!stub || Math.abs(stub.run.baseline - y(centre)) > 0.2 * B) return;
  if (
    !stack.every((r, i) =>
      r
        .slice(1)
        .every((c) =>
          c.every(
            (a) => a.run.script || Math.abs(a.run.baseline - y(first) - i * pitch) <= 0.2 * B,
          ),
        ),
    )
  )
    return;
  const merged = (stack[0] as Atom[][]).map((_, c) => stack.flatMap((r) => r[c] ?? []));
  rows.splice(first, stack.length, merged);
}

const midLine = (l: Line) => l.box.y + l.box.height / 2;
/** W-1763: words of one phrase stand less than this many ems apart. */
const WORD_GAP_EM = 0.6;
/** Two pieces are neighbouring words of one text piece that `splitWords` cut. */
const wordsOfOne = (a: Atom, b: Atom) =>
  a.line === b.line &&
  b.run.gapBefore === "space" &&
  Math.abs(a.run.baseline - b.run.baseline) < 0.1 &&
  b.box.x > a.box.x &&
  b.box.x - right(a.box) < WORD_GAP_EM * a.run.size;
/** W-1763: where a row's names repeat in rounds to its end ("F, M, F, M"), and a round's size. */
function nameRound(names: string[]): { from: number; size: number } | undefined {
  for (let from = 0; from < Math.min(names.length, 3); from++) {
    const run = names.slice(from);
    for (let size = 2; size <= run.length / 2; size++)
      if (
        run.length % size === 0 &&
        new Set(run.slice(0, size)).size === size &&
        run.every((t, i) => /\p{L}/u.test(t) && t === run[i % size])
      )
        return { from, size };
  }
  return undefined;
}
const xInside = (a: Box, b: Box) => a.x >= b.x - 1 && right(a) <= right(b) + 1;

function gridOf(
  page: PageLines,
  floatId: string,
  box: Box,
  B: number,
  up: { take: boolean; took: boolean },
  columnGutters?: number[],
): TableGrid | undefined {
  const lines = page.lines.filter((l) => l.float === floatId);
  let atoms: Atom[] = lines.flatMap((line) =>
    line.runs
      .filter((run) => run.text.trim())
      .map((run) => ({
        run,
        line,
        box: { x: run.x, y: run.y, width: run.width, height: run.height },
      })),
  );
  if (atoms.length < 4) return undefined;
  atoms = splitFigures(atoms);
  const inside = (p: Box) =>
    p.x < right(box) + 1 &&
    right(p) > box.x - 1 &&
    p.y <= bottom(box) + 2 &&
    bottom(p) >= box.y - 2;
  const paths = (page.paths ?? []).map((p) => p.box).filter(inside);
  const horizontal = paths.filter((p) => p.height <= RULE_THICK && p.width >= 2);
  const vertical = paths.filter((p) => p.width <= RULE_THICK && p.height >= 2);
  // Vertical rules inside the table (not its frame) that run down most of it.
  const vRules = rules(
    vertical,
    (b) => b.x + b.width / 2,
    (b) => b.y,
    bottom,
  )
    .filter((r) => r.at > box.x + 2 && r.at < right(box) - 2 && r.cover >= 0.4 * box.height)
    .map((r) => r.at);
  // The ruled frame: text above its top rule or under its bottom rule (a DOI line, a note
  // under the table) is not in a cell; it is written under the table.
  const across = rules(
    horizontal,
    (b) => b.y + b.height / 2,
    (b) => b.x,
    right,
  )
    .filter((r) => r.cover >= 0.6 * box.width)
    .map((r) => r.at);
  const notes: Atom[] = [];
  // W-1266 (new in WP-CR): the part of those notes drawn above the frame (a units line under
  // the caption), written above the table.
  const over: Atom[] = [];
  if (across.length >= 2) {
    // W-983 (new in WP-AX): the frame's top rule may sit a little above the box, which ends at
    // its first row's text (a shaded header cell's padding): it still closes the frame, or the
    // header row above the next rule would be written under the table as a note.
    const topRule = rules(
      (page.paths ?? [])
        .map((p) => p.box)
        .filter(
          (p) =>
            p.height <= RULE_THICK &&
            p.width >= 2 &&
            p.x < right(box) + 1 &&
            right(p) > box.x - 1 &&
            bottom(p) < box.y - 2 &&
            p.y >= box.y - FRAME_TOP_REACH_EM * B,
        ),
      (b) => b.y + b.height / 2,
      (b) => b.x,
      right,
    ).filter((r) => r.cover >= 0.6 * box.width);
    if (topRule.length) across.push(Math.min(...topRule.map((r) => r.at)));
    // W-1765: the foot of the filled band its caption is set in closes the frame as a rule does.
    const caption = page.lines.filter((l) => l.caption === floatId);
    const band = (page.paths ?? []).filter(
      (p) =>
        p.fill &&
        p.box.height > RULE_THICK &&
        p.box.width >= 0.6 * box.width &&
        bottom(p.box) <= box.y + B &&
        caption.some(
          (l) => midLine(l) > p.box.y && midLine(l) < bottom(p.box) && xInside(l.box, p.box),
        ),
    );
    if (band.length) across.push(Math.max(...band.map((p) => bottom(p.box))));
    // W-1040 (new in WP-BA): and its bottom rule a little under the box, which ends at its last
    // row's text: missed, the frame closed at the rule under the header, and every row of the
    // body was written under the table as one note.
    const bottomRule = rules(
      (page.paths ?? [])
        .map((p) => p.box)
        .filter(
          (p) =>
            p.height <= RULE_THICK &&
            p.width >= 2 &&
            p.x < right(box) + 1 &&
            right(p) > box.x - 1 &&
            p.y > bottom(box) + 2 &&
            p.y <= bottom(box) + FRAME_TOP_REACH_EM * B,
        ),
      (b) => b.y + b.height / 2,
      (b) => b.x,
      right,
    ).filter((r) => r.cover >= 0.6 * box.width);
    if (bottomRule.length) across.push(Math.max(...bottomRule.map((r) => r.at)));
    let lo = Math.min(...across) - 1;
    let hi = Math.max(...across) + 1;
    const mid = (a: Atom) => a.box.y + a.box.height / 2;
    // W-1041 (new in WP-BA): a frame open at the bottom (a top rule and the rule under the
    // header, the table running on to the next page) holds only the header; the lines under
    // it that stand in columns (no word across a white gap the others keep) are its body, not
    // a note, down to the first line that crosses those gaps (a note across the table).
    const inBand = atoms.filter((a) => mid(a) >= lo && mid(a) <= hi);
    const below = atoms.filter((a) => mid(a) > hi);
    const baselinesOf = (as: Atom[]) => {
      const out: number[] = [];
      for (const b of [...new Set(as.map((a) => a.line.baseline))].sort((x, y) => x - y))
        if (!out.length || b - (out.at(-1) as number) > 0.5 * B) out.push(b);
      return out;
    };
    const headLines = baselinesOf(inBand).length;
    if (up.take && headLines >= 1 && headLines <= OPEN_FRAME_HEAD_LINES && below.length) {
      let body: Atom[] = [];
      let gaps = 0;
      let last = hi;
      for (const b of baselinesOf(below)) {
        const on = below.filter((a) => Math.abs(a.line.baseline - b) <= 0.5 * B);
        const top = Math.min(...on.map((a) => a.box.y));
        if (top - last > 2 * B) break;
        const next = [...body, ...on];
        const n = gapSeparators(next, box, B).length;
        if (n < 1 || (body.length && n < gaps)) break;
        body = next;
        gaps = n;
        last = Math.max(...on.map((a) => bottom(a.box)));
      }
      if (baselinesOf(body).length > headLines) {
        hi = last + 1;
        up.took = true;
      }
    }
    // W-1045 (new in WP-BA): a frame that starts under the table's first rows (their borders
    // drawn too thick to be rules, the lower ones thin): the lines over it that keep the
    // frame's columns (no word across a column rule, or a gap the framed rows keep) are its rows, not a note, up to the first line
    // that crosses them (a caption, a title) or a blank of 2 B; the top one taken must stand
    // in two columns or more (a lone label over one column stays a note).
    const framed = atoms.filter((a) => mid(a) >= lo && mid(a) <= hi);
    const gapsIn = vRules.length ? vRules : gapSeparators(framed, box, B);
    const above = atoms.filter((a) => mid(a) < lo);
    if (up.take && gapsIn.length && above.length) {
      const rowsUp: Atom[][] = [];
      let edge = Math.min(...framed.map((a) => a.box.y));
      for (const b of baselinesOf(above).reverse()) {
        const on = above.filter((a) => Math.abs(a.line.baseline - b) <= 0.5 * B);
        if (edge - Math.max(...on.map((a) => bottom(a.box))) > 2 * B) break;
        const crosses = on.some((a) => gapsIn.some((x) => a.box.x < x && right(a.box) > x));
        if (crosses) break;
        rowsUp.push(on);
        edge = Math.min(...on.map((a) => a.box.y));
      }
      const pieces = (on: Atom[]) =>
        new Set(on.map((a) => gapsIn.filter((x) => x < a.box.x).length)).size;
      while (rowsUp.length && pieces(rowsUp.at(-1) as Atom[]) < 2) rowsUp.pop();
      if (rowsUp.length) {
        lo = Math.min(...rowsUp.flat().map(mid)) - 1;
        up.took = true;
      }
    }
    over.push(...atoms.filter((a) => mid(a) < lo));
    notes.push(...atoms.filter((a) => mid(a) > hi));
    atoms = atoms.filter((a) => !notes.includes(a) && !over.includes(a));
    if (atoms.length < 4) return undefined;
  }
  const top = Math.min(...atoms.map((a) => a.box.y));
  const end = Math.max(...atoms.map((a) => bottom(a.box)));
  // Horizontal rules between its text rows that run across most of it.
  const hRules = rules(
    horizontal,
    (b) => b.y + b.height / 2,
    (b) => b.x,
    right,
  )
    // (Changed in fix round) half the width will do: the short rules under a group heading
    // ("IC SWE" over four columns, "SWE Manager" over four) together cut a header row.
    .filter((r) => r.at > top + 1 && r.at < end - 1 && r.cover >= 0.5 * box.width)
    .map((r) => r.at);
  // Columns.
  // W-1590: known gutters are clear on every row, including a compact table's header.
  let seps = columnGutters ?? vRules;
  if (!seps.length) {
    // Without rules, the header may span columns: the gaps come from the rows under it.
    const firstBase = Math.min(...atoms.map((a) => a.run.baseline));
    const body = atoms.filter((a) => a.run.baseline > firstBase + 0.5 * B);
    // W-1249 (new in WP-CK): nor do the gaps come from a line alone on its level under the
    // first one (a head over several columns set under a banner, "Local projection horizon";
    // a panel's title, "(b) h=5", between two blocks of rows): it is given the columns it
    // spans. A lone line that starts in the first column (a group's label, "Marital status")
    // still closes the gaps it crosses.
    // Alone: the pieces on its level make one phrase (no white gap of a column's width).
    const alone = (a: Atom) => {
      const level = body
        .filter((o) => Math.abs(o.run.baseline - a.run.baseline) <= 0.3 * a.run.size)
        .sort((x, y) => x.box.x - y.box.x);
      return level.every(
        (o, i) => i === 0 || o.box.x - right((level[i - 1] as Atom).box) < COLUMN_GAP_EM * B,
      );
    };
    const paired = body.filter((a) => !alone(a));
    seps = gapSeparators(body.length >= 4 ? body : atoms, box, B);
    if (body.length >= 4 && paired.length >= 4 && paired.length < body.length) {
      const stub = gapSeparators(paired, box, B)[0] ?? Infinity;
      const kept = gapSeparators(
        body.filter((a) => !alone(a) || a.line.box.x < stub),
        box,
        B,
      );
      if (kept.length > seps.length) seps = kept;
    }
  }
  let recovered = false;
  // W-1650: a wrapped header may hide distinct data columns separated by
  // narrower spaces. Require independent labels across each proposed cut,
  // plus paired data on multiple rows immediately to either side.
  if (!columnGutters && !vRules.length && hRules.length && seps.length >= 2) {
    const oldCount = seps.length;
    const firstRule = hRules[0] as number;
    const headers = atoms.filter((a) => midY(a) < firstRule);
    const data = atoms.filter((a) => midY(a) > firstRule);
    const extra = gapSeparators(atoms, box, B, PAIRED_GUTTER_EM);
    const candidates = extra.filter((x) => !seps.some((s) => Math.abs(s - x) < COLUMN_GAP_EM * B));
    const edges = [box.x, ...seps, ...candidates, right(box)].sort((a, b) => a - b);
    for (const x of candidates) {
      const i = edges.indexOf(x);
      const lo = edges[i - 1] as number;
      const hi = edges[i + 1] as number;
      const a = (t: Atom) => t.box.x >= lo && right(t.box) < x;
      const b = (t: Atom) => t.box.x > x && right(t.box) <= hi;
      if (!headers.some(a) || !headers.some(b)) continue;
      const lhs = data.filter(a);
      const rhs = data.filter(b);
      if (lhs.length < TABLE_MIN_ROWS || rhs.length < TABLE_MIN_ROWS) continue;
      const matched = lhs.filter((t) =>
        rhs.some((u) => Math.abs(t.line.baseline - u.line.baseline) < 0.3 * t.run.size),
      );
      if (new Set(matched.map((t) => t.line.baseline)).size >= TABLE_MIN_ROWS) seps.push(x);
    }
    seps.sort((a, b) => a - b);
    recovered = seps.length > oldCount;
    // A gap between the body cells may run through a wider column
    // label. Centre it on the whitespace common to header and body if
    // no data cell changes column and all the labels are on one line.
    if (
      recovered &&
      extra.length === seps.length &&
      headers.every(
        (h) => Math.abs(h.run.baseline - (headers[0] as Atom).run.baseline) < 0.3 * h.run.size,
      ) &&
      extra.every((x, i) => {
        const old = seps[i] as number;
        return data.every((t) => right(t.box) <= Math.min(x, old) || t.box.x >= Math.max(x, old));
      })
    )
      seps = extra;
  }
  // W-984 (new in WP-AX): a framed table of one column, its rows ruled (a list of conditions
  // under shaded group heads), is a table of one column, not a picture of its words.
  // Every line is one piece: no gap of a column's width between words on any baseline (a table
  // of several columns whose gaps were not found would run its cells together).
  const onePiece = () => {
    const sorted = [...atoms].sort((a, b) => a.run.baseline - b.run.baseline || a.box.x - b.box.x);
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1] as Atom;
      const b = sorted[i] as Atom;
      if (Math.abs(a.run.baseline - b.run.baseline) > 0.3 * b.run.size) continue;
      if (b.box.x - right(a.box) >= COLUMN_GAP_EM * B) return false;
    }
    return true;
  };
  // Nor does a frame that holds drawings or images (circuit symbols, icons beside their
  // names): its rows are pictures with labels, and a text table would drop the pictures.
  // A shaded cell is no drawing: it runs across half the table or more.
  const drawn = () =>
    paths.some((p) => p.width > RULE_THICK && p.height > RULE_THICK && p.width < 0.5 * box.width) ||
    page.images.some((im) => inside(im.box));
  if (!seps.length && !(across.length >= 2 && hRules.length >= 2 && onePiece() && !drawn()))
    return undefined;
  // A header run of several words across a column boundary ("Season North" in one run) is
  // cut into its words, placed in proportion to their letters.
  // Only on the header's first line: under it, a run across a boundary means wrong columns.
  const firstBaseline = Math.min(...atoms.filter((a) => !a.run.script).map((a) => a.run.baseline));
  // W-130 (changed in fix round): a short rule just under a header word (booktabs' cmidrule
  // under "IC SWE") marks the columns that word heads: it spans them, whole.
  // (Changed in WP-E) not a piece of a rule drawn across the table in pieces, one per column.
  const partial = horizontal.filter(
    (p) =>
      p.width < 0.6 * box.width && !across.some((y) => Math.abs(y - (p.y + p.height / 2)) <= 1),
  );
  // W-1042 (new in WP-BA): a short rule drawn in pieces that meet (one per column under a
  // group heading) is one rule: each piece and each run of meeting pieces may be the one under
  // a word, and the one centred nearest it is (a heading centred over two columns, its rule
  // drawn as two pieces, spans both; booktabs' trimmed rules never meet, so stay apart).
  const underRules = ruleChains(partial).flatMap((c) =>
    c.flatMap((_, i) => c.slice(i).map((_, k) => boxOf(c.slice(i, i + k + 1)))),
  );
  const ruleUnder = (a: Atom) => {
    const centre = a.box.x + a.box.width / 2;
    const off = (p: Box) => Math.abs(p.x + p.width / 2 - centre);
    return underRules
      .filter(
        (p) =>
          p.y > a.run.baseline - 1 &&
          p.y < a.run.baseline + 1.2 * a.run.size &&
          Math.min(right(p), right(a.box)) - Math.max(p.x, a.box.x) > 0.5 * a.box.width,
      )
      .sort((p, q) => off(p) - off(q))[0];
  };
  const uncut = new Set(atoms);
  atoms = atoms.flatMap((a) =>
    !ruleUnder(a) &&
    Math.abs(a.run.baseline - firstBaseline) <= 0.3 * a.run.size &&
    seps.some((x) => a.box.x < x - 1 && right(a.box) > x + 1) &&
    /\S\s+\S/u.test(a.run.text)
      ? splitWords(a)
      : [a],
  );
  const colOf = (b: Box) => seps.filter((s) => s < b.x + b.width / 2).length;
  // W-130 (changed in WP-E): a baseline on which most of the columns start a cell (a capital or
  // a digit first, not a wrapped cell's lower-case run-on) starts a row: the row's tops line
  // up across the columns, under a first column that only groups rows ("Conventional imaging").
  const main0 = atoms.filter((a) => !a.run.script);
  const startsRow = (a: Atom) => {
    const level = main0.filter(
      (o) => Math.abs(o.run.baseline - a.run.baseline) <= 0.3 * a.run.size,
    );
    const cols = new Set<number>();
    for (const o of level) {
      const c = colOf(o.box);
      const first = level.every((x) => colOf(x.box) !== c || x.box.x >= o.box.x);
      // W-1248 (new in WP-CK): a signed figure ("-0.214") starts a cell too.
      if (first && /^[-−–+]?[\p{Lu}\p{N}]/u.test(o.run.text.trim())) cols.add(c);
    }
    return 2 * cols.size > seps.length + 1;
  };
  // W-1250 (new in WP-CK): a row label of two lines set one over the other with the row's
  // figures level with neither, between them (a ratio written as a fraction, a label centred on
  // its figures) is one label: its lower line starts no row, nor do the figures between.
  const figures = main0.filter((a) => colOf(a.box) > 0);
  const onLevel = (o: Atom, y: number) => Math.abs(o.run.baseline - y) <= 0.3 * o.run.size;
  const stubLines = main0
    .filter((a) => colOf(a.box) === 0)
    .sort((a, b) => a.run.baseline - b.run.baseline);
  const heldLevels: number[] = [];
  const lowerHalves = new Set<Atom>();
  for (let i = 1; i < stubLines.length; i++) {
    const d = stubLines[i] as Atom;
    const p = stubLines
      .slice(0, i)
      .reverse()
      .find((o) => d.run.baseline - o.run.baseline > 0.3 * d.run.size);
    if (!p || d.run.baseline - p.run.baseline > 2 * Math.max(p.run.size, d.run.size)) continue;
    if (figures.some((o) => onLevel(o, p.run.baseline) || onLevel(o, d.run.baseline))) continue;
    const mid = figures.filter(
      (o) => o.run.baseline > p.run.baseline && o.run.baseline < d.run.baseline,
    );
    if (!mid.length) continue;
    for (const o of stubLines) if (onLevel(o, d.run.baseline)) lowerHalves.add(o);
    heldLevels.push(...mid.map((o) => o.run.baseline), d.run.baseline);
  }
  const held = (a: Atom) => heldLevels.some((y) => onLevel(a, y));
  // Rows: bands between the rules, or one per baseline.
  let bandOf: (a: Atom) => number;
  let bands: number;
  if (hRules.length) {
    // A ruled band whose first column holds several entries is several rows: between rules
    // set only under the header (booktabs), one row per entry; where entries are set more than
    // a line apart (two variants of a dataset under one rule), only where a white stripe
    // crosses every column between them (labels centred on a long cell are not split).
    const cuts = [...hRules];
    const edges = [-Infinity, ...hRules, Infinity];
    const centred = new Set<Atom>();
    for (let k = 0; k + 1 < edges.length; k++) {
      const lo = edges[k] as number;
      const hi = edges[k + 1] as number;
      const first = atoms
        .filter((a) => !a.run.script && colOf(a.box) === 0)
        .filter((a) => midY(a) > lo && midY(a) < hi);
      // W-130: a single stub centred beside a wrapped cell in a ruled grid.
      // Capitalised list items and adjacent centred cells can look like row starts.
      const stub = first[0];
      if (vRules.length && stub && first.every((a) => onLevel(a, stub.run.baseline))) {
        const band = main0.filter((a) => midY(a) > lo && midY(a) < hi);
        const ranges = new Map<number, [number, number]>();
        for (const a of band) {
          const col = colOf(a.box);
          const [min, max] = ranges.get(col) ?? [Infinity, -Infinity];
          ranges.set(col, [Math.min(min, a.run.baseline), Math.max(max, a.run.baseline)]);
        }
        // Several stacked columns can be distinct rows sharing a stub.
        // Suppress cuts only when one cell wraps beside single-line entries.
        const wrapped = [...ranges.values()].filter(
          ([min, max]) => max - min > 0.7 * stub.run.size,
        );
        const span = wrapped[0];
        if (
          wrapped.length === 1 &&
          // With body rows, look for a phrase or a list, not two
          // independent short codes separated by a centred value.
          (!main0.some((a) => midY(a) < lo) ||
            band.some(
              (a) =>
                ranges.get(colOf(a.box)) === span &&
                /(?:\p{L}\s+\p{Ll}|^\d+[.)]\s+)/u.test(a.line.text),
            )) &&
          // A measurement on the middle line may belong to just that line.
          !band.some(
            (a) => colOf(a.box) > 0 && /^[-+−]?\d+(?:[.,]\d+)?%?$/u.test(a.line.text.trim()),
          ) &&
          span &&
          Math.abs((span[0] + span[1]) / 2 - stub.run.baseline) < 0.2 * stub.run.size
        )
          for (const a of band) centred.add(a);
      }
      const entries: Atom[][] = [];
      const keyed = new Set<Atom>();
      for (const a of [...first].sort(
        (x, y) => x.run.baseline - y.run.baseline || x.box.x - y.box.x,
      )) {
        const last = entries.at(-1);
        const prev = last?.at(-1);
        const sameLine = prev && Math.abs(prev.run.baseline - a.run.baseline) <= 0.3 * a.run.size;
        // A line that carries on the entry above is not new: the other columns' words on its
        // baseline mostly carry on too (start in lower case), or there are none and it starts
        // in lower case or follows a hyphen.
        const level = new Map<number, Atom>();
        for (const o of atoms) {
          const c = colOf(o.box);
          if (
            c === 0 ||
            o.run.script ||
            Math.abs(o.run.baseline - a.run.baseline) > 0.3 * a.run.size
          )
            continue;
          if (midY(o) <= lo || midY(o) >= hi) continue;
          const had = level.get(c);
          if (!had || o.box.x < had.box.x) level.set(c, o);
        }
        const others = [...level.values()].map((o) => o.run.text.trim());
        const lower = (t: string) => /^\p{Ll}/u.test(t);
        // Recovering two lower-case columns can make a complete numbered
        // row look like a continuation of the previous one.
        const key = last?.[0];
        const complete =
          recovered &&
          Number.isFinite(lo) &&
          level.size === seps.length &&
          !!key &&
          ((/^\d+$/u.test(a.run.text.trim()) &&
            /^\d+$/u.test(key.run.text.trim()) &&
            a.run.text.trim() !== key.run.text.trim()) ||
            (Math.abs(a.box.x - key.box.x) < 0.3 * a.run.size &&
              /^\p{Lu}$/u.test(a.run.text.trim()) &&
              /^\p{Lu}$/u.test(key.run.text.trim()) &&
              a.run.text.trim() !== key.run.text.trim() &&
              /^\p{Lu}/u.test(level.get(1)?.run.text ?? "")));
        if (complete) keyed.add(a);
        const carries =
          !!prev &&
          !complete &&
          (lowerHalves.has(a) ||
            // W-1650: a continuation in uncased text within one ruled row.
            (Number.isFinite(lo) &&
              (Number.isFinite(hi) || across.some((y) => y > a.run.baseline)) &&
              /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(
                a.run.text + others.join(""),
              ) &&
              (others.length + 1) * 2 <= seps.length + 1 &&
              !others.some((t) => /^\d/u.test(t))) ||
            (others.length
              ? others.filter(lower).length >= others.length / 2
              : lower(a.run.text.trim()) || /-$/u.test(prev.run.text.trim())));
        if (last && (sameLine || carries)) last.push(a);
        else entries.push([a]);
      }
      for (let i = 1; i < entries.length; i++) {
        const a = (entries[i - 1] as Atom[]).at(-1) as Atom;
        const b = (entries[i] as Atom[])[0] as Atom;
        const size = Math.max(a.run.size, b.run.size);
        if (b.run.baseline - a.run.baseline <= 1.5 * size) {
          cuts.push((midY(a) + midY(b)) / 2);
          continue;
        }
        // W-1248 (new in WP-CK): between two labels only figures in brackets (each estimate's
        // standard error under it): they belong to the row above, and the row below starts
        // just over its label (no white stripe crosses the columns there).
        const between = figures.filter(
          (o) =>
            o.run.baseline > a.run.baseline + 0.3 * o.run.size &&
            o.run.baseline < b.run.baseline - 0.3 * o.run.size &&
            midY(o) > lo &&
            midY(o) < hi,
        );
        // A shared stub can cover multiple measurement lines. Split just
        // before the next complete keyed row, not at a gap inside the group.
        if (keyed.has(b) && between.length) {
          const prev = between.reduce((p, q) => (p.run.baseline > q.run.baseline ? p : q));
          const aligned = between.filter((o) => onLevel(o, prev.run.baseline));
          if (
            new Set(aligned.map((o) => colOf(o.box))).size >= 2 &&
            b.run.baseline - prev.run.baseline >= 0.75 * size
          ) {
            cuts.push((midY(prev) + midY(b)) / 2);
            continue;
          }
        }
        if (between.length && between.every((o) => BRACKETED.test(o.run.text.trim()))) {
          cuts.push((Math.max(...between.map((o) => bottom(o.box))) + b.box.y) / 2);
          continue;
        }
        const cut = stripe(atoms, bottom(a.box), b.box.y, 0.3 * size);
        if (cut !== undefined) cuts.push(cut);
      }
    }
    // W-130 (changed in WP-E): and where the tops line up across the columns (startsRow).
    const levels = [...main0]
      .sort((a, b) => a.run.baseline - b.run.baseline)
      .filter(
        (a, i, all) =>
          i === 0 || a.run.baseline - (all[i - 1] as Atom).run.baseline > 0.3 * a.run.size,
      );
    for (let i = 1; i < levels.length; i++) {
      const a = levels[i] as Atom;
      const p = levels[i - 1] as Atom;
      if (centred.has(a) || !startsRow(a) || held(a)) continue;
      // A raised term above the row's main baseline is part of it.
      if (
        recovered &&
        p.line.runs.some((r) => r.script) &&
        p.run.size < a.run.size &&
        a.run.baseline - p.run.baseline < 0.75 * a.run.size
      )
        continue;
      const cut = (p.run.baseline + a.run.baseline) / 2 - 0.35 * a.run.size;
      if (!hRules.some((y) => y > p.run.baseline && y < a.run.baseline)) cuts.push(cut);
    }
    cuts.sort((a, b) => a - b);
    bandOf = (a) => cuts.filter((y) => y < midY(a)).length;
    bands = cuts.length + 1;
  } else {
    const main = atoms.filter((a) => !a.run.script);
    const bases: number[] = [];
    for (const b of [...new Set(main.map((a) => a.line.baseline))].sort((x, y) => x - y))
      if (!bases.length || b - (bases.at(-1) as number) > 0.5 * B) bases.push(b);
    const near = (y: number) => {
      let k = 0;
      for (let i = 0; i < bases.length; i++)
        if (Math.abs((bases[i] as number) - y) < Math.abs((bases[k] as number) - y)) k = i;
      return k;
    };
    // A row whose first column is empty carries on the row above (a cell over two lines).
    const firstCol = new Set(
      main
        .filter((a) => colOf(a.box) === 0 && !lowerHalves.has(a))
        .map((a) => near(a.line.baseline)),
    );
    // W-130 (changed in WP-E): or most of the columns start a cell on it (startsRow).
    const lineUp = new Set(
      main.filter((a) => startsRow(a) && !held(a)).map((a) => near(a.line.baseline)),
    );
    const rowOf: number[] = [];
    let r = -1;
    for (let i = 0; i < bases.length; i++) {
      if (i === 0 || firstCol.has(i) || lineUp.has(i)) r++;
      rowOf.push(r);
    }
    bandOf = (a) => rowOf[near(a.line.baseline)] ?? 0;
    bands = r + 1;
  }
  const cols = seps.length + 1;
  if (bands < 2) return undefined;
  const cells: Atom[][][] = Array.from({ length: bands }, () =>
    Array.from({ length: cols }, () => [] as Atom[]),
  );
  // Column extents from the rows under the header; a header word goes to the column it
  // overlaps most (a heading over right-aligned figures starts left of their gap).
  const extent: Array<[number, number]> = Array.from({ length: cols }, () => [Infinity, -Infinity]);
  for (const a of atoms) {
    if (bandOf(a) === 0) continue;
    const e = extent[colOf(a.box)] as [number, number];
    e[0] = Math.min(e[0], a.box.x);
    e[1] = Math.max(e[1], right(a.box));
  }
  const headCol = (b: Box) => {
    let best = colOf(b);
    let most = 0;
    extent.forEach(([x0, x1], c) => {
      const over = Math.min(x1, right(b)) - Math.max(x0, b.x);
      if (over > most) {
        most = over;
        best = c;
      }
    });
    return best;
  };
  // W-1650: a long label can cross the inferred midpoint of a wide
  // gap. If each column has its own left-aligned heading on this
  // baseline, keep even split words together in their original cell.
  // W-1763: such a heading may come in pieces ("H", a small "2", "O"): the pieces a word's space
  // or less apart are one heading, up to a piece at another column's left edge.
  const alignedHeads = new Map<Atom, number>();
  if (!vRules.length) {
    const heads: Atom[][] = [];
    const starts = (b: Box) => extent.findIndex(([x]) => Math.abs(b.x - x) < 0.3 * B);
    const first = atoms
      .filter((a) => !bandOf(a) && Math.abs(a.run.baseline - firstBaseline) <= 0.3 * B)
      .sort((a, b) => a.box.x - b.box.x);
    for (const a of first) {
      const last = heads.at(-1);
      const before = last?.at(-1);
      const near = before && a.box.x - right(before.box) < WORD_GAP_EM * a.run.size;
      if (last && near && starts(a.box) < 0) last.push(a);
      else heads.push([a]);
    }
    let long = false;
    for (const h of heads) {
      const b = boxOf(h.map((a) => a.box));
      const col = starts(b);
      const end = extent[col + 1]?.[0] ?? Infinity;
      if (col < 0 || right(b) >= end || h.some(ruleUnder)) continue;
      for (const a of h) alignedHeads.set(a, col);
      const text = h.map((a) => (a.run.gapBefore === "space" ? " " : "") + a.run.text).join("");
      if (/\p{L}.*\s.*\p{L}/u.test(text) && right(b) > (seps[col] ?? Infinity)) long = true;
    }
    // Only override inferred spans for a multi-word label crossing the
    // divider. Short single tokens may legitimately lead grouped columns.
    if (new Set(alignedHeads.values()).size !== cols || !long) alignedHeads.clear();
  }
  for (const a of atoms) {
    const row = bandOf(a);
    const col =
      row === 0 && !vRules.length ? (alignedHeads.get(a) ?? headCol(a.box)) : colOf(a.box);
    cells[row]?.[col]?.push(a);
  }
  // A band with no text (between a rule and the frame) is no row.
  for (let r = cells.length - 1; r >= 0; r--)
    if ((cells[r] as Atom[][]).every((c) => !c.length)) cells.splice(r, 1);
  if (cells.length < 2) return undefined;
  if (!vRules.length && !hRules.length && cols >= 3) joinCentredTail(cells, B);
  // W-1043 (new in WP-BA): a first row whose every cell runs on into the cell under it (its
  // first line set level with it, at its left edge, centre or right edge, starting in lower
  // case or after a hyphen) is the top line of cells wrapped over two lines: the head's "Groups
  // (mean ± SD," over "lives)", "Type of" over "relation". It joins the row under it; as a row
  // of its own it was a header of fragments over the real one, written in the body. Not over a
  // rule between them, a rule under one of its words (a group heading), or a word across a
  // column gap (a heading spanning columns).
  if (cells.length >= 3) {
    const r0 = cells[0] as Atom[][];
    const r1 = cells[1] as Atom[][];
    const text = (c: Atom[]) =>
      [...c]
        .sort((a, b) => a.run.baseline - b.run.baseline || a.box.x - b.box.x)
        .map((a) => a.run.text)
        .join(" ")
        .trim();
    const topLine = (c: Atom[]) => {
      const b = Math.min(...c.map((a) => a.run.baseline));
      return c.filter((a) => Math.abs(a.run.baseline - b) <= 0.3 * a.run.size);
    };
    const across0 = (a: Atom) => seps.some((x) => a.box.x < x - 1 && right(a.box) > x + 1);
    const lowest = Math.max(...r0.flat().map((a) => bottom(a.box)));
    const highest = Math.min(...r1.flat().map((a) => a.box.y));
    const filled = r0.map((c, k) => [c, r1[k] as Atom[]] as const).filter(([c]) => c.length);
    // W-1650: large glyph ascenders and descenders can cross a border.
    // Compare row centres to that rule before joining a wrapped heading.
    const divided = hRules.some(
      (y) => r0.flat().every((a) => midY(a) < y) && r1.flat().every((a) => midY(a) > y),
    );
    // W-1764: nor a bold head over plain cells: the change of weight parts them, though the
    // entries start in lower case ("ESPAÑOL" over "contento"). The first column's own entries
    // may be bold, the rows' names.
    const bold = (a: Atom) => !!a.run.style?.bold;
    const boldHead =
      filled.length === cols &&
      r0.flat().every(bold) &&
      r1.slice(1).flat().length > 0 &&
      !cells
        .slice(1)
        .flatMap((r) => r.slice(1).flat())
        .some(bold);
    const wraps =
      !divided &&
      !boldHead &&
      filled.length > 0 &&
      !hRules.some((y) => y > lowest && y < highest) &&
      filled.every(([up, down]) => {
        if (!down.length || up.some((a) => ruleUnder(a) || across0(a))) return false;
        const u = boxOf(up.map((a) => a.box));
        const d = boxOf(topLine(down).map((a) => a.box));
        const aligned =
          Math.abs(u.x - d.x) <= B ||
          Math.abs(right(u) - right(d)) <= B ||
          Math.abs(u.x + u.width / 2 - (d.x + d.width / 2)) <= B;
        return aligned && (/^\p{Ll}/u.test(text(down)) || /-$/u.test(text(up)));
      });
    // W-1650: a label above a parenthesized unit, beside single-line headings.
    const units =
      filled.length > 0 &&
      filled.length < cols &&
      r1.every((c) => c.length) &&
      filled.every(
        ([up, down]) => !up.some(across0) && /^\(/u.test(text(down.filter((a) => !a.run.script))),
      ) &&
      !hRules.some((y) => y > lowest && y < highest);
    if (wraps || (units && !divided)) {
      for (const [k, c] of r1.entries()) c.unshift(...(r0[k] as Atom[]));
      cells.splice(0, 1);
    }
  }
  // W-1251 (new in WP-CK): a first row of two levels, a head over several columns above heads
  // one per column ("Wealth" over "(1)" and "(2)", with no rule between them), is two header
  // rows: as one, a narrow screen wrote "Wealth (1) (2)" before the values of both columns.
  const across1 = (a: Atom) => seps.some((x) => a.box.x < x - 1 && right(a.box) > x + 1);
  if (cells.length >= 3) {
    const r0 = (cells[0] as Atom[][]).flat().filter((a) => !a.run.script);
    const lowLine = Math.max(...r0.map((a) => a.run.baseline));
    const low = (a: Atom) => Math.abs(a.line.baseline - lowLine) <= 0.3 * a.run.size;
    const lowCols = new Set(r0.filter(low).map((a) => colOf(a.box)));
    const upper = r0.filter((a) => !low(a));
    if (
      upper.length &&
      lowCols.size >= 2 &&
      upper.some(across1) &&
      !r0.filter(low).some(across1) &&
      !hRules.some((y) => y > Math.max(...upper.map((a) => bottom(a.box))) && y < lowLine)
    ) {
      const top = (cells[0] as Atom[][]).map((c) => c.filter((a) => !low(a)));
      const under = (cells[0] as Atom[][]).map((c) => c.filter(low));
      cells.splice(0, 1, top, under);
    }
  }
  const rowIndex = new Map<Atom, number>();
  cells.forEach((row, r) => {
    for (const c of row) for (const a of c) rowIndex.set(a, r);
  });
  // A word across a column boundary under the header: the columns are not what we think.
  const crosses = (a: Atom) => seps.some((x) => a.box.x < x - 1 && right(a.box) > x + 1);
  // W-1249 (new in WP-CK): unless it is its row's only phrase, short (fewer than
  // HEAD_MAX_WORDS words), in a table whose columns come from its gaps (a head over several
  // columns, a panel's title): it spans the columns it covers.
  const titleRow = (r: number) => {
    const all = ((cells[r] ?? []) as Atom[][])
      .flat()
      .filter((a) => !a.run.script)
      .sort((x, y) => x.box.x - y.box.x);
    const first = all[0];
    return (
      !vRules.length &&
      !!first &&
      words(all.map((a) => a.run.text).join(" ")) < HEAD_MAX_WORDS &&
      all.every(
        (a, i) =>
          Math.abs(a.run.baseline - first.run.baseline) <= 0.3 * a.run.size &&
          (i === 0 || a.box.x - right((all[i - 1] as Atom).box) < COLUMN_GAP_EM * B),
      )
    );
  };
  if (
    atoms.some((a) => crosses(a) && (rowIndex.get(a) ?? 0) > 0 && !titleRow(rowIndex.get(a) ?? 0))
  )
    return undefined;
  // A header word across a boundary spans the columns it covers (or its rule covers).
  // (Changed in fix round) the header is every row above the first rule across the table
  // under the top one (a row of group headings and the column headings under it), up to 3.
  // W-1042: a rule drawn a cell at a time, its pieces meeting, is one rule across the table.
  // Pieces count only when they run the whole width: a row border drawn under the right-hand
  // columns alone (a cell on the left spanning rows) is no end of the header.
  const whole = ruleChains(horizontal).map((c) => {
    const p = boxOf(c);
    const edges = p.x <= box.x + B && right(p) >= right(box) - B;
    return { p, ok: c.length === 1 ? p.width >= 0.6 * box.width : edges, drawn: c.length > 1 };
  });
  const at = (y: number) => whole.filter(({ p, ok }) => ok && Math.abs(p.y - y) <= 1);
  const full = hRules.filter((y) => at(y).length);
  const headEnd = full[0];
  const headRows =
    headEnd === undefined
      ? 1
      : new Set(atoms.filter((a) => midY(a) < headEnd).map((a) => rowIndex.get(a))).size;
  let head = headRows >= 1 && headRows <= 3 ? headRows : 1;
  // A border drawn a cell at a time is drawn under every row: the first one ends the header
  // only when the rows over it are set apart (bolder than the body). In a table carried over
  // from the page before, it ends the first row of data, cut over several baselines.
  if (head > 1 && headEnd !== undefined && at(headEnd).every((w) => w.drawn)) {
    const boldShare = (as: Atom[]) =>
      as.length ? as.filter((a) => a.run.style?.bold).length / as.length : 0;
    const over = atoms.filter((a) => midY(a) < headEnd);
    const under = atoms.filter((a) => midY(a) > headEnd);
    if (boldShare(over) < boldShare(under) + 0.5) head = 1;
  }
  // W-602 (new in WP-AD): a first row with a sentence in a cell (HEAD_MAX_WORDS words or more,
  // ending at a stop) is a row of data, not column headings: the rest of a table carried over
  // from the page before. As a header, a narrow screen wrote every row under its words.
  // (Changed in WP-BA) any header row with such a sentence: W-1042 may end a header lower.
  const sentence = (row: Atom[][]) =>
    row.some((c) => {
      const t = c
        .map((a) => a.run.text)
        .join(" ")
        .trim();
      return /[.!?:;]["”’)]?$/u.test(t) && words(t) >= HEAD_MAX_WORDS;
    });
  if (cells.slice(0, head).some(sentence)) head = 0;
  const spans: number[][] = cells.map((row) => row.map(() => 1));
  const cellText = (cell: Atom[]) =>
    cell
      .map((a) => a.run.text)
      .join(" ")
      .trim();
  // W-1763: a header cell drawn with borders spans the columns between them: a group label
  // centred over four columns is as short as one of them, and only its cell shows its reach.
  const bordered = new Set<Atom>();
  let coveredEmpty = 0;
  if (vRules.length && !columnGutters)
    for (let r = 0; r < head; r++) {
      const row = cells[r] as Atom[][];
      const r0 = spans[r] as number[];
      const own = row.flat().filter((a) => !a.run.script);
      if (!own.length) continue;
      const y = own.reduce((n, a) => n + midY(a), 0) / own.length;
      // A group's border may be drawn a little off the line its columns are parted at below it.
      const drawnAt = seps.map(() => false);
      for (const p of vertical) {
        if (p.y >= y || bottom(p) <= y) continue;
        const off = (i: number) => Math.abs(p.x + p.width / 2 - (seps[i] as number));
        const near = [...seps.keys()].sort((a, b) => off(a) - off(b))[0] as number;
        if (off(near) <= Math.max(RULE_JOIN, B)) drawnAt[near] = true;
      }
      if (!drawnAt.includes(true)) continue;
      // Names that repeat under the labels ("F, M, Ratio, F, M, Ratio") show the groups too. A
      // drawn cell that starts inside one of their rounds would name another group's column.
      const round = nameRound(((cells[r + 1] ?? []) as Atom[][]).map(cellText));
      if (
        round &&
        seps.some((_, i) => drawnAt[i] && i + 1 > round.from && (i + 1 - round.from) % round.size)
      )
        continue;
      const inCell: Atom[] = [];
      let merged = false;
      for (let from = 0; from < cols; from++) {
        let to = from;
        while (to < cols - 1 && !drawnAt[to]) to++;
        const held = row.slice(from, to + 1).filter((c) => c.length);
        // A label cut into its words at a column's line is one label still.
        const whole = held.every((c, i) => {
          const before = held[i - 1];
          return !before || c.some((b) => before.some((a) => wordsOfOne(a, b)));
        });
        // A cell over the rows' names and a column of bare figures is a row's own name run wide.
        const rowName =
          from === 0 &&
          [...Array(to).keys()].some((c) => {
            const under = cells.slice(r + 1).flatMap((q) => q[c + 1] ?? []);
            return under.length > 0 && !under.some((a) => /\p{L}/u.test(a.run.text));
          });
        // Nor is a label alone over the cell's last column and nearer that column's middle than the
        // cell's: its left border was not drawn.
        const label = held.flat();
        const labelMiddle =
          (Math.min(...label.map((a) => a.box.x)) + Math.max(...label.map((a) => right(a.box)))) /
          2;
        const off = (c0: number) => {
          const start = (extent[c0] as [number, number])[0];
          return Math.abs(labelMiddle - (start + (extent[to] as [number, number])[1]) / 2);
        };
        const lastAlone = to > from && held.length === 1 && held[0] === row[to];
        const ownColumn = lastAlone && off(to) < off(from);
        if (whole && !rowName && !ownColumn) inCell.push(...label);
        if (to > from && held.length && whole && !rowName && !ownColumn) {
          merged = true;
          row[from] = held
            .flat()
            .sort((a, b) => a.run.baseline - b.run.baseline || a.box.x - b.box.x);
          r0[from] = to - from + 1;
          coveredEmpty += to - from + 1 - held.length;
          for (let c = from + 1; c <= to; c++) {
            row[c] = [];
            r0[c] = 0;
          }
        }
        from = to;
      }
      if (merged) for (const a of inCell) bordered.add(a);
    }
  for (const a of atoms) {
    const r = rowIndex.get(a) ?? 0;
    if (bordered.has(a)) continue;
    if (r !== 0 && !titleRow(r)) continue;
    const under = r === 0 ? ruleUnder(a) : undefined;
    const x0 = under ? under.x : a.box.x;
    const x1 = under ? right(under) : right(a.box);
    let from = seps.filter((s) => s < x0 + 1).length;
    let to = seps.filter((s) => s < x1 - 1).length;
    // W-1042: a rule drawn to the cell edges ends in the white gap between two columns, a
    // little past their dividing line: it spans the columns whose words it lies under.
    if (under) {
      const covered = extent.flatMap(([e0, e1], c) =>
        e1 > e0 && Math.min(e1, x1) - Math.max(e0, x0) > 0.5 * (e1 - e0) ? [c] : [],
      );
      if (covered.length) {
        from = Math.min(...covered);
        to = Math.max(...covered);
      }
    }
    if (r === 0 && alignedHeads.has(a)) continue;
    // W-1763: a head wider than the short cells under it runs past their dividing line, yet the
    // next column has a head of its own on its row, a column's gap away: it spans only its own.
    if (!under && to > from && uncut.has(a)) {
      const next = (cells[r] as Atom[][])
        .flat()
        .filter(
          (o) => o.box.x > a.box.x && Math.abs(o.run.baseline - a.run.baseline) <= 0.3 * a.run.size,
        )
        .sort((p, q) => p.box.x - q.box.x)[0];
      if (next && next.box.x - right(a.box) >= COLUMN_GAP_EM * a.run.size)
        to = Math.max(from, Math.min(to, colOf(next.box) - 1));
    }
    if (to > from) {
      const r0 = spans[r] as number[];
      r0[from] = Math.max(r0[from] ?? 1, to - from + 1);
      const c0 = cells[r] as Atom[][];
      for (let c = from + 1; c <= to; c++) {
        (c0[from] as Atom[]).push(...(c0[c] as Atom[]));
        c0[c] = [];
        r0[c] = 0;
      }
    }
  }
  // W-1763: the columns a drawn head cell covers count as they did apart: a chart's empty rows
  // under two rows of heads are no table for its heads being merged.
  let empty = coveredEmpty;
  let total = coveredEmpty;
  for (let r = 0; r < cells.length; r++)
    for (let c = 0; c < cols; c++) {
      if ((spans[r] as number[])[c] === 0) continue;
      total++;
      const cell = (cells[r] as Atom[][])[c] as Atom[];
      if (!cell.length) empty++;
      if (stacked(cell)) return undefined;
    }
  if (empty > MAX_EMPTY * total) return undefined;
  // W-155: a table whose words are mostly right to left starts at its right edge, as its book
  // does (the XHTML is dir="rtl", so the first cell is drawn on the right).
  const lettered = atoms.filter((a) => /\p{L}/u.test(a.run.text));
  const rtl = lettered.filter((a) => a.line.dir === "rtl").length * 2 > lettered.length;
  // W-1048 (new in WP-BA): a first header row that is a banner over the columns, not their
  // heads: one cell across the whole table (a title), or the row's only words a label ending
  // in a colon and its value ("Dependent variable: a formula", in one cell or two).
  // As a column head, a narrow screen wrote it before every value of the columns under it;
  // it is a line above the table.
  let lead: Atom[] = [];
  const banners = (cells[0] ?? []).flatMap((cell, c) =>
    (spans[0] as number[])[c] !== 0 && cell.length
      ? [{ cell, span: (spans[0] as number[])[c] as number }]
      : [],
  );
  const banner =
    head >= 1 &&
    cols >= 3 &&
    cells.length - 1 > head &&
    ((banners.length === 1 &&
      ((banners[0] as { span: number }).span >= cols ||
        /^\p{L}[^:]*:\s+\S/u.test(cellText((banners[0] as { cell: Atom[] }).cell)))) ||
      (banners.length === 2 && /:$/u.test(cellText((banners[0] as { cell: Atom[] }).cell))));
  if (banner) {
    lead = banners.flatMap((t) => t.cell);
    cells.shift();
    spans.shift();
    head--;
  }
  // W-1252 (new in WP-CK): a table with no rule under its heads (or only one over them, under
  // a banner): the rows over the first one
  // that has a label in the first column, their first cell empty (the corner over the labels),
  // are its heads (the head over several columns and the columns' numbers under it), as long
  // as most rows under them have a label.
  if ((headEnd === undefined || banner) && !rtl && cols >= 3) {
    let k = 0;
    while (
      k < Math.min(3, cells.length - 2) &&
      !((cells[k] as Atom[][])[0] as Atom[]).length &&
      (cells[k] as Atom[][]).some((c) => c.length)
    )
      k++;
    const labelled = cells.slice(k).filter((r) => ((r as Atom[][])[0] as Atom[]).length).length;
    if (k > head && labelled >= 0.6 * (cells.length - k) && !cells.slice(0, k).some(sentence))
      head = k;
  }
  // W-1650: a parameter assignment over column labels is its own level.
  if (
    head === 1 &&
    cols >= 3 &&
    cells.length > 2 &&
    banners.length === 1 &&
    banners[0]?.cell.some((a) => a.run.text.includes("=")) &&
    cells[1]?.every((c) => c.some((a) => /\p{L}/u.test(a.run.text)))
  ) {
    head = 2;
    // W-1763: and it stands over every column, not over the first one.
    const first = cells[0] as Atom[][];
    if (first[0]?.length && !first.slice(1).some((c) => c.length))
      spans[0] = first.map((_, c) => (c ? 0 : cols));
  }
  // W-1650: children under an explicit spanning group belong to the header.
  if (head === 1 && cells.length > 2 && !rtl) {
    for (const [c, n] of (spans[0] ?? []).entries()) {
      if (
        n > 1 &&
        cells[1]?.every((cell, i) => Boolean(cell.length) === (i >= c && i < c + n)) &&
        cells[1].flat().every((a) => /\p{L}/u.test(a.run.text.trim()) || !!a.run.script)
      )
        head = 2;
    }
  }
  // W-1763, W-1779: the rows over `end` name the columns only when each name stands over one
  // column of values: no column of a group has values and no name, or a name and no values, no
  // cell holds two of either side by side, and no name reaches over a second column's values.
  const namesLineUp = (end: number): boolean => {
    const grouped = (spans[0] ?? []).flatMap((n, c) =>
      n > 1 && n < cols ? Array.from({ length: n }, (_, i) => c + i) : [],
    );
    const inked = (r: number, c: number) =>
      spans[r]?.[c] === 1 ? ((cells[r]?.[c] ?? []) as Atom[]) : [];
    const paired = (atoms: Atom[]) =>
      atoms.some((a) =>
        atoms.some(
          (b) =>
            onLevel(b, a.run.baseline) &&
            b.box.x > right(a.box) &&
            b.box.x - right(a.box) >= COLUMN_GAP_EM * a.run.size &&
            !atoms.some(
              (o) =>
                onLevel(o, a.run.baseline) && o.box.x > a.box.x && o.box.x < b.box.x && o !== b,
            ),
        ),
      );
    const names: (Box | undefined)[] = [];
    const values: (Box | undefined)[] = [];
    for (let c = 0; c < cols; c++) {
      const [over, under]: [Atom[], Atom[]] = [[], []];
      for (let r = 1; r < cells.length; r++) {
        const cell = inked(r, c);
        if (paired(cell)) return false;
        (r < end ? over : under).push(...cell);
      }
      names.push(over.length ? boxOf(over.map((a) => a.box)) : undefined);
      values.push(under.length ? boxOf(under.map((a) => a.box)) : undefined);
    }
    const meet = (a: Box | undefined, b: Box | undefined) =>
      !!a && !!b && Math.min(right(a), right(b)) - Math.max(a.x, b.x) > 1;
    return (
      grouped.every((c) => !names[c] === !values[c]) &&
      names.every((n, c) => !n || values.every((v, k) => k === c || !meet(n, v))) &&
      grouped.every((c) => !names[c] || meet(names[c], values[c]))
    );
  };
  // W-1763: and so do children that repeat, the same names under every spanning group.
  if (head === 1 && cells.length > 2 && !rtl) {
    const under = (spans[0] ?? []).flatMap((n, c) =>
      n > 1 ? [(cells[1] ?? []).slice(c, c + n).map(cellText)] : [],
    );
    const names = under[0] ?? [];
    if (
      under.length > 1 &&
      // A name may be missing at the same place under each group.
      names.filter(Boolean).length > 1 &&
      names.every((t) => !t || /\p{L}/u.test(t)) &&
      under.every((u) => u.join("\n") === names.join("\n")) &&
      namesLineUp(2)
    )
      head = 2;
  }
  // W-1779: a group label names none of the columns under it. When the rows below it are bold down
  // to where each column of every group has a name, a different one each, and most of what stands
  // under those names is not bold, they are the header's rows too (the years under "Year").
  if (head >= 1 && head < HEAD_MAX_ROWS && !rtl) {
    const groups = (spans[0] ?? []).flatMap((n, c) =>
      n > 1 && n < cols ? [Array.from({ length: n }, (_, i) => c + i)] : [],
    );
    const plain = (row: Atom[][], c: number) =>
      (row[c] ?? []).some((a) => /[\p{L}\p{N}]/u.test(a.run.text) && !a.run.style?.bold);
    const isBold = (row: Atom[][]) =>
      row.some((c) => c.length) && !row.some((_, c) => plain(row, c));
    let k = 1;
    while (k <= HEAD_MAX_ROWS && k < cells.length - 2 && isBold(cells[k] as Atom[][])) k++;
    const nameOf = (c: number, end: number) =>
      cells
        .slice(1, end)
        .map((r) => cellText(r[c] ?? []))
        .filter(Boolean)
        .join(" ");
    const namedBy = (end: number) =>
      groups.every((g) => {
        const names = g.map((c) => nameOf(c, end));
        return names.every(Boolean) && new Set(names).size === names.length;
      });
    let end = head;
    while (end <= k && !namedBy(end)) end++;
    if (groups.some((g) => (g[0] as number) > 0) && end > head && end <= k && namesLineUp(end)) {
      const values = cells
        .slice(end)
        .flatMap((r) => groups.flatMap((g) => g.map((c) => [r, c] as const)))
        .filter(([r, c]) => c > 0 && (r[c] as Atom[]).length);
      if (2 * values.filter(([r, c]) => plain(r, c)).length > values.length) head = end;
    }
  }
  // W-602: a continued table can start with a wrapped row label and
  // measurements. Repeated decimals would be ambiguous column labels.
  if (head === 1 && !rtl && cols >= 4 && words(cellText(cells[0]?.[0] ?? [])) >= 2) {
    const measured = (row: Atom[][]) =>
      row[0]?.length && row.slice(1).every((c) => /^\d+[.,]\d+$/u.test(cellText(c)));
    const first = cells[0];
    if (
      first &&
      measured(first) &&
      new Set(first.slice(1).map(cellText)).size < cols - 1 &&
      cells.slice(1).filter(measured).length >= 2
    )
      head = 0;
  }
  // W-602: a numbered inventory reads down the columns with no
  // separate headings, sometimes leaving the last column short.
  if (head === 1 && cols >= 2 && !rtl && cells[0]?.every((c) => c.length)) {
    let last = -1;
    const ordered = cells[0].every((_, k) =>
      cells.every((row) => {
        const cell = row[k] ?? [];
        if (!cell.length) return true;
        const n = Number(cellText(cell).match(/^#(\d+)\s+\p{L}/u)?.[1]);
        if (!(n > last)) return false;
        last = n;
        return true;
      }),
    );
    if (ordered) head = 0;
  }
  // W-1650: group labels just above a frame can cross column rules.
  // Require matching child headings and one ruled label per group.
  const groups = over.length - 1;
  const width = groups > 1 ? (cols - 1) / groups : 0;
  const labels = [...over].sort((a, b) => a.box.x - b.box.x);
  const children = cells[0]?.slice(1).map(cellText) ?? [];
  if (
    head === 1 &&
    !rtl &&
    !lead.length &&
    groups >= 2 &&
    Number.isInteger(width) &&
    width >= 2 &&
    vRules.length === cols - 1 &&
    labels[0] &&
    colOf(labels[0].box) === 0 &&
    children.every((t, i) => t && t === children[i % width]) &&
    labels.every((a, i) => {
      const left = vRules[(i - 1) * width] ?? box.x;
      const rightEdge = vRules[i * width] ?? right(box);
      return (
        a.box.x >= left &&
        right(a.box) <= rightEdge &&
        Math.abs(a.run.baseline - (labels[0] as Atom).run.baseline) <= 0.5 * B &&
        horizontal.some(
          (p) =>
            p.y > a.run.baseline &&
            p.y < a.run.baseline + 1.5 * B &&
            Math.abs(p.x - left) < RULE_JOIN &&
            Math.abs(right(p) - rightEdge) < RULE_JOIN,
        )
      );
    })
  ) {
    cells.unshift(
      Array.from({ length: cols }, (_, i) =>
        i === 0
          ? labels.slice(0, 1)
          : (i - 1) % width === 0
            ? [labels[1 + (i - 1) / width] as Atom]
            : [],
      ),
    );
    spans.unshift((cells[0] as Atom[][]).map((c, i) => (i === 0 ? 1 : c.length ? width : 0)));
    over.length = 0;
    head = 2;
  }
  return {
    head,
    ...(page.images?.length ? { columns: seps } : {}),
    ...(notes.length ? { notes: cellLines(notes) } : {}),
    ...(lead.length || over.length ? { lead: cellLines([...over, ...lead]) } : {}),
    rows: cells.map((row, r) => {
      const out = row.flatMap((cell, c) => {
        const span = (spans[r] as number[])[c] as number;
        if (span === 0) return [];
        return [{ lines: cellLines(cell), ...(span > 1 ? { span } : {}) }];
      });
      return rtl ? out.reverse() : out;
    }),
  };
}

/** W-1042: level rule pieces in chains, left to right, each meeting the one before it. */
export function joinedBorders(pieces: Box[]): Box[] {
  return ruleChains(pieces)
    .filter((c) => c.length > 1)
    .map(boxOf);
}

function ruleChains(pieces: Box[]): Box[][] {
  const chains: Box[][] = [];
  for (const p of [...pieces].sort((a, b) => a.x - b.x || a.y - b.y)) {
    const chain = chains.find((c) => {
      const last = c.at(-1) as Box;
      return Math.abs(last.y - p.y) <= 1 && p.x - right(last) <= RULE_JOIN;
    });
    if (chain) chain.push(p);
    else chains.push([p]);
  }
  return chains;
}

const boxOf = (part: Box[]): Box => {
  const x = Math.min(...part.map((p) => p.x));
  const y = Math.min(...part.map((p) => p.y));
  return {
    x,
    y,
    width: Math.max(...part.map(right)) - x,
    height: Math.max(...part.map(bottom)) - y,
  };
};

function splitWords(a: Atom): Atom[] {
  const text = a.run.text;
  const total = [...text].length || 1;
  const out: Atom[] = [];
  for (const m of text.matchAll(/\S+/gu)) {
    const from = [...text.slice(0, m.index)].length;
    const len = [...m[0]].length;
    const width = (a.run.width * len) / total;
    // W-155: a right-to-left run's first letter is at its right edge.
    const x =
      a.line.dir === "rtl"
        ? a.run.x + a.run.width - (a.run.width * from) / total - width
        : a.run.x + (a.run.width * from) / total;
    // W-1255 (new in WP-CO): a word after the first was parted from the one before it by a
    // space the PDF draws; it keeps that space when both words end up in one cell.
    const run = {
      ...a.run,
      text: m[0],
      x,
      width,
      ...(out.length ? { gapBefore: "space" as const } : {}),
    };
    out.push({ run, line: a.line, box: { ...a.box, x, width } });
  }
  return out;
}

/** A figure as a table sets it: "-0.214***", "(0.0705)", "63,600,525", "12.5%", "[1.2]". */
const FIGURE = /^[-−–+]?[([]?[-−–+]?\d[\d.,]*%?[)\]]?[*†‡]*$/u;

/**
 * W-1249 (new in WP-CK): a run of several figures set apart by spaces ("-0.167*** -0.176***",
 * one text piece over several columns) is one piece per figure. Each figure is as wide as its
 * characters at the width the table's lone figures are set at (half the size when there are
 * none); what is left of the run's width is shared among the spaces between them, so the
 * white gaps between columns show.
 */
function splitFigures(atoms: Atom[]): Atom[] {
  const many = (a: Atom) => {
    const t = a.run.text.trim().split(/\s+/u);
    return t.length >= 2 && t.every((w) => FIGURE.test(w));
  };
  const lone = atoms
    .filter((a) => !many(a) && FIGURE.test(a.run.text.trim()) && a.run.size > 0)
    .map((a) => a.box.width / [...a.run.text.trim()].length / a.run.size)
    .sort((x, y) => x - y);
  const perSize = lone.length ? (lone[lone.length >> 1] as number) : 0.5;
  return atoms.flatMap((a) => {
    if (a.line.dir === "rtl" || !many(a)) return [a];
    const found = a.run.text.trim().split(/\s+/u);
    const widths = found.map((w) => [...w].length * perSize * a.run.size);
    const spare = a.run.width - widths.reduce((x, y) => x + y, 0);
    if (spare <= 0) return splitWords(a);
    const gap = spare / (found.length - 1);
    let at = a.run.x;
    return found.map((w, i) => {
      const width = widths[i] as number;
      const x = at;
      at += width + gap;
      // W-1255: the guessed widths leave the space between two figures narrower than a word
      // space ("4, 5" read "4,5" in one cell); it was drawn, so it stays.
      const run = { ...a.run, text: w, x, width, ...(i ? { gapBefore: "space" as const } : {}) };
      return { run, line: a.line, box: { ...a.box, x, width } };
    });
  });
}

/** Where a script sits: on its line (a sub-subscript can hang below the row's rule). */
const midY = (a: Atom) =>
  a.run.script ? a.line.baseline - 0.35 * a.line.size : a.box.y + a.box.height / 2;

/** The middle of the tallest white stripe (at least `least` high) between y0 and y1. */
function stripe(atoms: Atom[], y0: number, y1: number, least: number): number | undefined {
  const spans = atoms
    .map((a) => [Math.max(y0, a.box.y), Math.min(y1, bottom(a.box))] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let at = y0;
  let best: [number, number] | undefined;
  for (const [a, b] of [...spans, [y1, y1] as [number, number]]) {
    if (a - at >= least && (!best || a - at > best[1] - best[0])) best = [at, a];
    at = Math.max(at, b);
  }
  return best ? (best[0] + best[1]) / 2 : undefined;
}

/** Two full-size words over each other, closer than a line apart: a fraction, a stack. */
function stacked(cell: Atom[]): boolean {
  const main = cell.filter((a) => !a.run.script);
  for (let i = 0; i < main.length; i++)
    for (let j = i + 1; j < main.length; j++) {
      const a = main[i] as Atom;
      const b = main[j] as Atom;
      const over = Math.min(right(a.box), right(b.box)) - Math.max(a.box.x, b.box.x);
      const size = Math.min(a.run.size, b.run.size);
      if (
        over > 0.3 * Math.min(a.box.width, b.box.width) &&
        Math.abs(a.run.baseline - b.run.baseline) > 0.1 * size &&
        Math.abs(a.run.baseline - b.run.baseline) < 0.7 * size
      )
        return true;
    }
  return false;
}

/** W-155: where a run (or a word split from one) stands in its line's reading order. */
function readingIndex(line: Line, run: LineRun): number {
  const i = line.runs.indexOf(run);
  if (i >= 0) return i;
  const mid = run.x + run.width / 2;
  const j = line.runs.findIndex((r) => r.x <= mid && r.x + r.width >= mid);
  return j >= 0 ? j : line.runs.length;
}

/** A cell's words as lines of their own, top to bottom. */
function cellLines(cell: Atom[]): Line[] {
  const byLine = new Map<Line, LineRun[]>();
  for (const a of cell) byLine.set(a.line, [...(byLine.get(a.line) ?? []), a.run]);
  return [...byLine]
    .map(([line, runs]) => {
      // W-155 (WP-L3): a right-to-left line's runs keep the line's reading order (S3 put them
      // in it, left-to-right stretches included); sorted from the left, a Hebrew or Arabic cell
      // drawn glyph by glyph came out with its letters reversed.
      const rtl = line.dir === "rtl";
      const sorted = rtl
        ? runs.sort((a, b) => readingIndex(line, a) - readingIndex(line, b) || b.x - a.x)
        : runs.sort((a, b) => a.x - b.x);
      const x = Math.min(...sorted.map((r) => r.x));
      const y = Math.min(...sorted.map((r) => r.y));
      return {
        ...line,
        // W-130 (changed in check round): a cell's words that came from two line pieces (parted
        // by a tab gap: "SWE   Manager" spread over a spanning header) keep a space between them.
        runs: sorted.map((r, i) => {
          if (i === 0) return r.gapBefore === "none" ? r : { ...r, gapBefore: "none" as const };
          const prev = sorted[i - 1] as LineRun;
          const gap = rtl
            ? Math.max(prev.x - (r.x + r.width), r.x - (prev.x + prev.width))
            : r.x - (prev.x + prev.width);
          const apart = gap > 0.2 * r.size;
          return r.gapBefore === "tab" || (r.gapBefore === "none" && apart)
            ? { ...r, gapBefore: "space" as const }
            : r;
        }),
        text: sorted.map((r) => r.text).join(" "),
        box: {
          x,
          y,
          width: Math.max(...sorted.map((r) => r.x + r.width)) - x,
          height: Math.max(...sorted.map((r) => r.y + r.height)) - y,
        },
      };
    })
    .sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x);
}

/**
 * A cell's inlines: its lines run on as one text, except that a line starting with a capital
 * or a digit after one that does not end in a hyphen starts a new line in the cell.
 */
export function cellInlines(lines: Line[]): Inline[] {
  const parts: Line[][] = [];
  for (const l of lines) {
    const prev = parts.at(-1)?.at(-1);
    if (prev && /^[\p{Lu}\p{N}]/u.test(l.text.trim()) && !/-$/u.test(prev.text.trim()))
      parts.push([l]);
    else if (prev) (parts.at(-1) as Line[]).push(l);
    else parts.push([l]);
  }
  return parts.flatMap((p, i) => [
    ...(i ? [{ kind: "break" as const }] : []),
    ...linesToInlines(p),
  ]);
}
// W-1651: some ruled tables draw the same cell-wide strokes above and
// below the headings and under the data. A fourth, partial set separates
// group headings from repeated sets of column labels.
export function seriesGrid(page: PageLines, f: FloatRegion, B: number): TableGrid | undefined {
  const parts = (page.paths ?? [])
    .map((p) => p.box)
    .filter(
      (b) =>
        b.height <= RULE_THICK &&
        b.width >= B &&
        b.y >= f.box.y - RULE_JOIN &&
        b.y <= bottom(f.box) + RULE_JOIN &&
        right(b) > f.box.x &&
        b.x < right(f.box),
    );
  const same = (a: Box, b: Box) =>
    Math.abs(a.x - b.x) < RULE_JOIN && Math.abs(right(a) - right(b)) < RULE_JOIN;
  const cols = parts.filter((b) => Math.abs(b.y - f.box.y) < RULE_JOIN).sort((a, b) => a.x - b.x);
  const top = cols[0];
  if (
    !top ||
    cols.length < 5 ||
    parts.length < cols.length * 3 ||
    cols.some((c, i) => right(c) > (cols[i + 1]?.x ?? Infinity) + RULE_JOIN)
  )
    return;
  const levels = parts
    .filter((b) => same(b, top) && b.y > top.y + RULE_JOIN)
    .sort((a, b) => a.y - b.y);
  if (levels.length !== 2) return;
  const [cut, base] = levels.map((b) => b.y);
  if (
    !cut ||
    !base ||
    cols.some((c) =>
      levels.some((b) => !parts.some((p) => same(p, c) && Math.abs(p.y - b.y) < RULE_JOIN)),
    )
  )
    return;
  const partial = parts.filter((p) => p.y > top.y + RULE_JOIN && p.y < cut - RULE_JOIN);
  const middle = partial[0]?.y;
  if (!middle || partial.some((p) => Math.abs(p.y - middle) > RULE_JOIN)) return;
  if (partial.length >= cols.length) return;
  const grouped = cols.map((c) => partial.some((p) => same(c, p)));
  if (grouped[0] || !grouped.at(-1)) return;
  const column = (b: Box) =>
    cols.findIndex((c) => b.x + b.width / 2 >= c.x && b.x + b.width / 2 < right(c));
  const own = page.lines.filter((l) => l.float === f.id);
  const taken = (f.caption ?? []).filter((l) => l.baseline > top.y);
  const all = [...taken, ...own];
  if (
    all.some(
      (l) =>
        l.dir === "rtl" ||
        l.baseline <= top.y ||
        l.baseline === cut ||
        (taken.includes(l) && l.baseline > cut),
    )
  )
    return;
  const head = all.filter((l) => l.baseline < cut);
  const row = () => cols.map(() => [] as Atom[]);
  const labels = row();
  const groups: Line[] = [];
  for (const line of head) {
    const col = column(line.box);
    if (col < 0) return;
    if (grouped[col] && line.baseline < middle) {
      groups.push(line);
      continue;
    }
    for (const run of line.runs) {
      const j = column(run);
      const label = labels[j];
      if (!label) return;
      label.push({ line, run, box: run });
    }
  }
  if (labels.some((c) => !c.length)) return;
  const upper: TableGrid["rows"][number] = [];
  const lower = labels.map((c) => ({ lines: cellLines(c) }));
  const spans: number[] = [];
  for (let i = 0; i < cols.length; ) {
    if (!grouped[i]) {
      upper.push({ lines: [] });
      i++;
      continue;
    }
    let end = i + 1;
    while (grouped[end]) {
      const prev = cols[end - 1];
      const col = cols[end];
      if (!prev || !col || col.x - right(prev) > RULE_JOIN) break;
      end++;
    }
    const titles = groups.filter((l) => column(l.box) >= i && column(l.box) < end);
    if (titles.length !== 1 || end - i < 2) return;
    spans.push(i);
    upper.push({ span: end - i, lines: titles });
    i = end;
  }
  // Require two adjacent measures indexed by the same sequence.
  const start = spans.at(-2),
    next = spans.at(-1);
  if (start === undefined || next === undefined || next - start !== cols.length - next) return;
  const keys = labels.map((c) =>
    c
      .map((a) => a.run.text)
      .join("")
      .trim(),
  );
  if (keys.slice(next).some((k, i) => !k || k !== keys[start + i])) return;
  const body = own.filter((l) => l.baseline > cut && l.baseline < base);
  const notes = own.filter((l) => l.baseline >= base);
  const values = body.flatMap((line) => line.runs.map((run) => ({ run, line, box: run })));
  const rows = values
    .filter((a) => column(a.box) === cols.length - 1 && /^[-−+]?\d/u.test(a.run.text))
    .map((a) => a.line.baseline)
    .sort((a, b) => a - b);
  if (rows.length < TABLE_MIN_ROWS) return;
  const data = rows.map(row);
  const paired =
    start > 1 && !grouped[start - 1] && values.some((a) => /^[√✓✔]$/u.test(a.run.text));
  for (const a of values) {
    const j = column(a.box);
    if (j < 0) return;
    const y = a.line.baseline;
    if (paired && j < start - 1) {
      // Stub and checkmarks centred across the two data rows apply to both.
      const k = rows.findIndex((r, i) => !(i % 2) && y > r && y < (rows[i + 1] ?? r));
      if (k < 0 || (j > 0 && !/^[√✓✔]$/u.test(a.run.text))) return;
      const first = data[k]?.[j];
      const second = data[k + 1]?.[j];
      if (!first || !second) return;
      first.push(a);
      second.push(a);
    } else {
      const k = rows.findLastIndex((r) => r <= y + RULE_JOIN);
      const cell = data[k]?.[j];
      const baseline = rows[k];
      if (
        !cell ||
        baseline === undefined ||
        (j >= start && Math.abs(baseline - y) > RULE_JOIN && !BRACKETED.test(a.run.text))
      )
        return;
      cell.push(a);
    }
  }
  if (data.some((r) => !r[0]?.length || r.slice(start - 1).some((c) => !c.length))) return;
  // Commit caption ownership only once the full grid checks out.
  if (taken.length) {
    f.caption = f.caption?.filter((l) => !taken.includes(l));
    for (const l of taken) {
      delete l.caption;
      l.float = f.id;
      l.furniture = "float";
    }
    f.box = { ...f.box, width: right(f.box) - top.x, x: top.x };
  }
  return {
    head: 2,
    rows: [
      upper,
      lower,
      ...data.map((r) =>
        r.map((c, j) => ({
          lines: cellLines(c),
          ...(j === 0 || (paired && j === start - 1) ? { rowHeader: true } : {}),
        })),
      ),
    ],
    ...(notes.length ? { notes } : {}),
  };
}
