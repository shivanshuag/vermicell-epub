// W-600 (new in WP-AD): a diagram of text boxes (a flow chart, a swim-lane process, an
// organisation chart) is a figure. Its boxes are text tints or frames, so W-114's graphic
// clusters leave them out (a tint behind text is no picture's part), and what was left (the
// arrows, an icon) made no figure: the boxes' text came out as loose sentences, read row by row
// across the chart and mixed with the body text. Found per page in `detectPageFloats`, from the
// painted paths and the S3 lines alone.

import { RULE_MAX_THICK_PT } from "../constants.ts";
import type { Box, Line, PageLines, PathBox } from "../types.ts";
import { tableGrid } from "./s16-tables.ts";

/** W-600: a box and a connector touch when they come this close (× B). */
export const DIAGRAM_LINK_EM = 0.6;
/** W-600: a diagram links at least this many text boxes. */
export const DIAGRAM_MIN_BOXES = 3;
/** W-600: text boxes closer than this (× B) are a table's cells; a diagram spaces its boxes. */
export const DIAGRAM_CELL_GAP_EM = 0.4;
/** W-600: a running-text line outside the boxes has this many words, at least. */
const DIAGRAM_PROSE_WORDS = 6;
/** W-600: a diagram carries its words in its boxes; words outside them stay under this share. */
export const DIAGRAM_MAX_LOOSE_SHARE = 0.5;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const words = (t: string) => t.match(/\S+/g)?.length ?? 0;
const near = (a: Box, b: Box, g: number) =>
  a.x - g <= right(b) && b.x - g <= right(a) && a.y - g <= bottom(b) && b.y - g <= bottom(a);
const centreIn = (l: Box, b: Box) => {
  const cx = l.x + l.width / 2;
  const cy = l.y + l.height / 2;
  return cx >= b.x && cx <= right(b) && cy >= b.y && cy <= bottom(b);
};
const holds = (outer: Box, inner: Box, tol: number) =>
  inner.x >= outer.x - tol &&
  inner.y >= outer.y - tol &&
  right(inner) <= right(outer) + tol &&
  bottom(inner) <= bottom(outer) + tol;
const sameBox = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < 1 &&
  Math.abs(a.y - b.y) < 1 &&
  Math.abs(right(a) - right(b)) < 1 &&
  Math.abs(bottom(a) - bottom(b)) < 1;

interface TextBox {
  box: Box;
  lines: Line[];
}

/**
 * W-600: the diagrams on a page, each as the box round its text boxes and connectors.
 *
 * A **text box** is a painted path (filled or stroked) at least two of its text's ems wide and
 * one tall that holds the whole of each line whose middle lies in it, at least one. A text box
 * that holds another is a **container** (a swim lane's band, a frame round the chart). A
 * **connector** is any other path that holds no line and no text box: an arrow, a line, a dash
 * of a dashed line, an arrowhead. Connectors that come within DIAGRAM_LINK_EM × B of each other
 * are one; a connector touches the boxes it comes that close to, and **links** two text boxes
 * when it touches both. A text box within DIAGRAM_CELL_GAP_EM × B of another is a table's cell,
 * not a diagram's box. Text boxes, connectors and containers that touch (a container touches
 * what it holds) make a group; a group is a **diagram** when it holds at least
 * DIAGRAM_MIN_BOXES text boxes, a connector links two of them, and two of them sit side by side
 * (their heights overlap, their widths do not): only then is the chart read across. It is no
 * diagram when a line of running text (DIAGRAM_PROSE_WORDS words or more, the body's size or
 * larger) lies inside it outside every text box: the boxes are asides set in the text. Its box
 * is the union of its text boxes, its containers and the connectors that link.
 */
export function boxDiagrams(page: PageLines, lines: Line[], bodySize: number): Box[] {
  const paths = (page.paths ?? []).filter(
    (p) =>
      (p.fill || p.stroke) &&
      !(p.box.width > 0.98 * page.width && p.box.height > 0.98 * page.height),
  );
  if (paths.length < DIAGRAM_MIN_BOXES + 1) return [];
  const B = bodySize;
  const link = DIAGRAM_LINK_EM * B;
  // Text boxes.
  let boxes: Array<TextBox & { path: PathBox }> = [];
  for (const p of paths) {
    const on = lines.filter((l) => centreIn(l.box, p.box));
    if (!on.length || !on.every((l) => holds(p.box, l.box, 1))) continue;
    const em = Math.max(...on.map((l) => l.size));
    if (p.box.width < 2 * em || p.box.height < em) continue;
    if (boxes.some((b) => sameBox(b.box, p.box))) continue;
    boxes.push({ box: p.box, lines: on, path: p });
  }
  if (boxes.length < DIAGRAM_MIN_BOXES) return [];
  const containers = boxes.filter((b) =>
    boxes.some((o) => o !== b && holds(b.box, o.box, 1) && !sameBox(o.box, b.box)),
  );
  boxes = boxes.filter((b) => !containers.includes(b));
  // A text box touching another is a table's cell.
  const gap = DIAGRAM_CELL_GAP_EM * B;
  const cells = new Set(boxes.filter((b) => boxes.some((o) => o !== b && near(b.box, o.box, gap))));
  boxes = boxes.filter((b) => !cells.has(b));
  if (boxes.length < DIAGRAM_MIN_BOXES) return [];
  const own = new Set([...boxes, ...containers].map((b) => b.path));
  const connectors = paths.filter(
    (p) =>
      !own.has(p) &&
      ![...boxes, ...containers].some((b) => sameBox(b.box, p.box)) &&
      !boxes.some((b) => centreIn(b.box, p.box)) &&
      !lines.some((l) => centreIn(l.box, p.box)),
  );
  // Connector groups, and the text boxes each touches.
  const n = boxes.length;
  const k = connectors.length;
  const cParent = connectors.map((_, i) => i);
  const cFind = (i: number): number => {
    while (cParent[i] !== i) {
      cParent[i] = cParent[cParent[i] as number] as number;
      i = cParent[i] as number;
    }
    return i;
  };
  // W-600: visit only rows that can touch this connector. The later pass
  // still collects each component in the original order.
  const rows = connectors.map(({ box }, i) => ({ box, i })).sort((a, b) => a.box.y - b.box.y);
  for (const [at, { box, i }] of rows.entries()) {
    const end = bottom(box);
    for (let next = at + 1; next < rows.length; next++) {
      const other = rows[next] as { box: Box; i: number };
      if (other.box.y - link > end) break;
      if (near(box, other.box, link)) cParent[cFind(i)] = cFind(other.i);
    }
  }
  const touched = new Map<number, Set<number>>();
  for (let i = 0; i < k; i++) {
    const r = cFind(i);
    const set = touched.get(r) ?? new Set<number>();
    boxes.forEach((b, t) => {
      if (near((connectors[i] as PathBox).box, b.box, link)) set.add(t);
    });
    touched.set(r, set);
  }
  const linking = (i: number) => (touched.get(cFind(i)) as Set<number>).size >= 2;
  // Groups: text boxes 0..n-1, connectors n..n+k-1, containers after them.
  const all: Box[] = [
    ...boxes.map((b) => b.box),
    ...connectors.map((c) => c.box),
    ...containers.map((c) => c.box),
  ];
  const parent = all.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  const join = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  for (let i = 0; i < k; i++) {
    const r = cFind(i);
    if (r !== i) join(n + i, n + r);
    for (const t of touched.get(r) ?? []) join(n + i, t);
  }
  containers.forEach((c, ci) => {
    const at = n + k + ci;
    boxes.forEach((b, t) => {
      if (holds(c.box, b.box, 1)) join(at, t);
    });
    containers.forEach((o, oi) => {
      if (oi < ci && near(c.box, o.box, link)) join(at, n + k + oi);
    });
    connectors.forEach((q, qi) => {
      if (linking(qi) && near(c.box, q.box, link)) join(at, n + qi);
    });
  });
  const groups = new Map<number, number[]>();
  all.forEach((_, i) => {
    const r = find(i);
    const group = groups.get(r);
    if (group) group.push(i);
    else groups.set(r, [i]);
  });
  const out: Box[] = [];
  for (const g of groups.values()) {
    const tb = g.filter((i) => i < n).map((i) => boxes[i] as TextBox);
    if (tb.length < DIAGRAM_MIN_BOXES) continue;
    const links = g.filter((i) => i >= n && i < n + k && linking(i - n));
    if (!links.length) continue;
    const side = tb.some((a) =>
      tb.some(
        (b) =>
          b !== a &&
          b.box.x >= right(a.box) &&
          Math.min(bottom(a.box), bottom(b.box)) > Math.max(a.box.y, b.box.y),
      ),
    );
    if (!side) continue;
    const box = union([
      ...tb.map((b) => b.box),
      ...links.map((i) => all[i] as Box),
      ...g.filter((i) => i >= n + k).map((i) => all[i] as Box),
    ]);
    const inBoxes = new Set(tb.flatMap((b) => b.lines));
    const loose = lines.filter(
      (l) =>
        !inBoxes.has(l) &&
        centreIn(l.box, box) &&
        words(l.text) >= DIAGRAM_PROSE_WORDS &&
        l.size >= B - 0.5,
    );
    if (loose.length) continue;
    // Its words are in its boxes: a map's street lines reach its tags, and its legend (a
    // numbered list beside them, in small type, on the map's ground) is text to read, not a
    // chart's labels. A container's own lines (a lane's name) count as outside.
    let boxed = 0;
    let outside = 0;
    for (const l of lines)
      if (centreIn(l.box, box))
        if (inBoxes.has(l)) boxed += words(l.text);
        else outside += words(l.text);
    if (outside > DIAGRAM_MAX_LOOSE_SHARE * (boxed + outside)) continue;
    out.push(box);
  }
  // Diagrams whose boxes overlap are one.
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < out.length && !changed; i++)
      for (let j = i + 1; j < out.length; j++)
        if (near(out[i] as Box, out[j] as Box, 0)) {
          out[i] = union([out[i] as Box, out[j] as Box]);
          out.splice(j, 1);
          changed = true;
          break;
        }
  }
  return out;
}

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map(right)) - x,
    height: Math.max(...boxes.map(bottom)) - y,
  };
}

/** W-601: a ruled grid has at least this many rows with text on both sides of a divider. */
export const GRID_MIN_ROWS = 3;
/** W-601: at least this share of a ruled grid's cells hold text. */
export const GRID_MIN_FILLED_SHARE = 0.5;

/**
 * W-601 (new in WP-AD): is this group of painted pieces a ruled grid of cells? A manual's
 * option table (a name, then a description in sentences, each cell framed) reads like prose
 * cell by cell, so W-114 took its frame for a box round an aside, or cut it into bands at each
 * description line, and S6 then read all the names before all the descriptions, or spliced a
 * name into the middle of a description.
 *
 * Thin pieces (at most `thin` thick) are its rules: upright ones at a shared x (within 1 pt) are
 * one divider, level ones at a shared y one row rule. It is a grid when a divider lies inside
 * its box (not at its edges), no run of text crosses a divider where that divider is drawn (a
 * row's cells may be one line, its pieces apart), and at
 * least GRID_MIN_ROWS of the bands between row rules hold text on both sides of one inner
 * divider, and at least GRID_MIN_FILLED_SHARE of the cells (between neighbouring dividers and
 * row rules, the box's own edges among them) hold the middle of a line.
 */
export function cellGrid(paths: PathBox[], lines: Line[], box: Box, thin: number): boolean {
  const ups = paths.filter((p) => p.box.width <= thin && p.box.height > 2 * thin);
  const levels = paths.filter((p) => p.box.height <= thin && p.box.width > 2 * thin);
  if (ups.length < 2 || levels.length < GRID_MIN_ROWS + 1) return false;
  const mid = (b: Box) => b.x + b.width / 2;
  const xs: number[] = [];
  for (const p of ups) if (!xs.some((x) => Math.abs(x - mid(p.box)) < 1)) xs.push(mid(p.box));
  const inner = xs.filter((x) => x > box.x + thin + 2 && x < right(box) - thin - 2);
  if (!inner.length) return false;
  // No run of text crosses a divider where it is drawn.
  for (const l of lines)
    for (const p of ups) {
      const x = mid(p.box);
      if (!centreYIn(l.box, p.box)) continue;
      if (l.runs.some((r) => r.x < x - 1 && r.x + r.width > x + 1)) return false;
    }
  const ys: number[] = [];
  for (const p of levels) {
    const y = p.box.y + p.box.height / 2;
    if (!ys.some((v) => Math.abs(v - y) < 1)) ys.push(y);
  }
  ys.sort((a, b) => a - b);
  let rows = 0;
  for (let i = 0; i + 1 < ys.length; i++) {
    const top = ys[i] as number;
    const end = ys[i + 1] as number;
    const band = lines.filter((l) => {
      const cy = l.box.y + l.box.height / 2;
      return cy > top && cy < end && l.box.x >= box.x - 1 && right(l.box) <= right(box) + 1;
    });
    if (inner.some((x) => band.some((l) => right(l.box) <= x) && band.some((l) => l.box.x >= x)))
      rows++;
  }
  if (rows < GRID_MIN_ROWS) return false;
  // Most cells hold text: a street map's blocks are cells too, nearly all of them empty.
  const edges = (v: number[], lo: number, hi: number) => {
    const out = [...v];
    for (const e of [lo, hi]) if (!out.some((t) => Math.abs(t - e) < thin + 2)) out.push(e);
    return out.sort((a, b) => a - b);
  };
  const cx = edges(xs, box.x, right(box));
  const cy = edges(ys, box.y, box.y + box.height);
  const at = (v: number[], t: number) => {
    let i = 0;
    while (i + 1 < v.length && (v[i + 1] as number) < t) i++;
    return i;
  };
  const cells = (cx.length - 1) * (cy.length - 1);
  const filled = new Set<number>();
  // By runs: S3 may have made a row's cells one line.
  for (const l of lines) {
    const y = l.box.y + l.box.height / 2;
    if (y < (cy[0] as number) || y > (cy.at(-1) as number)) continue;
    const spans = l.runs.length ? l.runs : [l.box];
    for (const r of spans) {
      const x = r.x + r.width / 2;
      if (x < (cx[0] as number) || x > (cx.at(-1) as number)) continue;
      filled.add(at(cy, y) * cx.length + at(cx, x));
    }
  }
  return filled.size >= GRID_MIN_FILLED_SHARE * cells;
}

const centreYIn = (l: Box, b: Box) => {
  const cy = l.y + l.height / 2;
  return cy >= b.y && cy <= bottom(b);
};

/** W-1245: a column rule runs down at least this share of its grid's height. */
export const COLUMN_RULE_COVER = 0.9;
/** W-1245: a column-ruled grid has at least this many inner column rules (three columns). */
export const COLUMN_RULED_MIN_DIVIDERS = 2;

/** How much of [lo, hi] the pieces' spans cover. */
function covered(spans: Array<[number, number]>, lo: number, hi: number): number {
  const s = spans
    .map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0]);
  let total = 0;
  let end = lo;
  for (const [a, b] of s) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

/**
 * W-1245 (new in WP-CF): a column-ruled grid, a table whose columns are ruled all the way down
 * but whose rows are not (an interview transcript's speaker and speech columns, a plan's
 * parallel columns of steps, rows parted by space or by a rule every few rows). At least
 * `COLUMN_RULED_MIN_DIVIDERS` inner dividers (upright thin pieces at one x, within 1 pt) each
 * cover `COLUMN_RULE_COVER` of the box's height or more (a rule drawn a row at a time counts
 * whole), two level rules or more run across `COLUMN_RULE_COVER` of its width (its frame, a
 * header's rule), no run of text crosses a divider where it is drawn, and `GRID_MIN_ROWS` rows
 * of text or more have words on both sides of one inner divider.
 */
export function columnRuledGrid(paths: PathBox[], lines: Line[], box: Box, thin: number): boolean {
  const ups = paths.filter((p) => p.box.width <= thin && p.box.height > 2 * thin);
  const levels = paths.filter((p) => p.box.height <= thin && p.box.width > 2 * thin);
  const mid = (b: Box) => b.x + b.width / 2;
  const at = new Map<number, PathBox[]>();
  for (const p of ups) {
    const key = [...at.keys()].find((x) => Math.abs(x - mid(p.box)) < 1) ?? mid(p.box);
    at.set(key, [...(at.get(key) ?? []), p]);
  }
  const inner = [...at.entries()]
    .filter(([x]) => x > box.x + thin + 2 && x < right(box) - thin - 2)
    .filter(
      ([, ps]) =>
        covered(
          ps.map((p) => [p.box.y, bottom(p.box)]),
          box.y,
          bottom(box),
        ) >=
        COLUMN_RULE_COVER * box.height,
    )
    .map(([x]) => x);
  if (inner.length < COLUMN_RULED_MIN_DIVIDERS) return false;
  const rows = new Map<number, PathBox[]>();
  for (const p of levels) {
    const y = p.box.y + p.box.height / 2;
    const key = [...rows.keys()].find((v) => Math.abs(v - y) < 1) ?? y;
    rows.set(key, [...(rows.get(key) ?? []), p]);
  }
  const across = [...rows.values()].filter(
    (ps) =>
      covered(
        ps.map((p) => [p.box.x, right(p.box)]),
        box.x,
        right(box),
      ) >=
      COLUMN_RULE_COVER * box.width,
  );
  if (across.length < 2) return false;
  for (const l of lines)
    for (const p of ups) {
      const x = mid(p.box);
      if (!centreYIn(l.box, p.box)) continue;
      if (l.runs.some((r) => r.x < x - 1 && r.x + r.width > x + 1)) return false;
    }
  // Rows of text (lines on one baseline) with words on both sides of an inner divider.
  const both = new Set<number>();
  for (const x of inner)
    for (const l of lines) {
      if (right(l.box) > x || !/\p{L}/u.test(l.text)) continue;
      const tol = 0.5 * l.size;
      if (
        lines.some(
          (o) => o.box.x >= x && Math.abs(o.baseline - l.baseline) <= tol && /\p{L}/u.test(o.text),
        ) &&
        ![...both].some((b) => Math.abs(b - l.baseline) <= tol)
      )
        both.add(l.baseline);
    }
  return both.size >= GRID_MIN_ROWS;
}

/** W-1778: a cell's rule runs along at least this share of its text's side. */
export const CELL_RULE_COVER = 0.9;

/**
 * W-1778: does this block of text stand in a cell of a ruled table? Thin rules run along all four
 * of its sides, the nearest ones to it, and those over and under it run on past the rule at one
 * side over text of the same row. A panel of text beside a drawing may be framed too, but its
 * frame ends at its own sides. Nor is a panel on a chart a cell, though the axes and lines of the
 * chart run round it: its box (one of `boxes`) stands clear of all four, and a cell's tint does not.
 */
export function inRuledCell(
  block: Box,
  others: Box[],
  ups: Box[],
  levels: Box[],
  boxes: Box[] = [],
): boolean {
  const near = (rules: Box[], ahead: boolean, upright: boolean): number | undefined => {
    const at = (b: Box) => (upright ? b.x + b.width / 2 : b.y + b.height / 2);
    const [lo, hi] = upright ? [block.y, block.y + block.height] : [block.x, block.x + block.width];
    const edge = upright ? (ahead ? right(block) : block.x) : ahead ? bottom(block) : block.y;
    const side = rules
      .filter((b) => (ahead ? at(b) >= edge - 1 : at(b) <= edge + 1))
      .sort((a, b) => (ahead ? at(a) - at(b) : at(b) - at(a)));
    // One rule may be drawn in pieces: those level with one another are taken together.
    for (let i = 0, j = 0; i < side.length; i = j) {
      const y = at(side[i] as Box);
      while (j < side.length && Math.abs(at(side[j] as Box) - y) < 1) j++;
      const line = side.slice(i, j).map((b) => span(b, upright));
      if (covered(line, lo, hi) >= CELL_RULE_COVER * (hi - lo)) return y;
    }
    return undefined;
  };
  const span = (b: Box, upright: boolean): [number, number] =>
    upright ? [b.y, bottom(b)] : [b.x, right(b)];
  const top = near(levels, false, false);
  const end = near(levels, true, false);
  if (top === undefined || end === undefined) return false;
  const lo = near(ups, false, true);
  const hi = near(ups, true, true);
  if (lo === undefined || hi === undefined) return false;
  const clear = RULE_MAX_THICK_PT;
  const panel = (b: Box) =>
    b.x > lo + clear && right(b) < hi - clear && b.y > top + clear && bottom(b) < end - clear;
  const holds = (b: Box) =>
    b.x <= block.x && b.y <= block.y && right(b) >= right(block) && bottom(b) >= bottom(block);
  if (boxes.some((b) => holds(b) && panel(b))) return false;
  const along = (y: number, from: number, to: number) =>
    covered(
      levels.filter((b) => Math.abs(b.y + b.height / 2 - y) < 1).map((b) => span(b, false)),
      from,
      to,
    ) >=
    CELL_RULE_COVER * (to - from);
  return others.some((o) => {
    if (o.y < top - 1 || bottom(o) > end + 1) return false;
    const [from, to] = right(o) <= lo + 1 ? [o.x, lo] : o.x >= hi - 1 ? [hi, right(o)] : [0, 0];
    return to > from && along(top, from, to) && along(end, from, to);
  });
}

/**
 * W-601 (changed in WP-HF): a small ruled table: a row of heads and one row under it or more, every cell closed by
 * drawn rules. W-601 asks for three rows with words on both sides of a column rule, so a table of
 * a head row and one row of sentences, or one with an empty cell, was a drawing. Each column rule
 * and row rule is drawn over the whole box; the first row has words in all its cells.
 */
export function closedGrid(paths: PathBox[], lines: Line[], box: Box, thin: number): boolean {
  const rules = (upright: boolean) => {
    const [lo, hi] = upright ? [box.y, bottom(box)] : [box.x, right(box)];
    const at = new Map<number, Array<[number, number]>>();
    for (const { box: b } of paths) {
      if (upright ? b.width > thin || b.height <= thin : b.height > thin || b.width <= thin)
        continue;
      const v = upright ? b.x + b.width / 2 : b.y + b.height / 2;
      const key = [...at.keys()].find((k) => Math.abs(k - v) < 1) ?? v;
      at.set(key, [...(at.get(key) ?? []), upright ? [b.y, bottom(b)] : [b.x, right(b)]]);
    }
    const whole = [...at].every(([, s]) => covered(s, lo, hi) >= CELL_RULE_COVER * (hi - lo));
    return whole ? [...at.keys()].sort((a, b) => a - b) : [];
  };
  const xs = rules(true);
  const ys = rules(false);
  if (xs.length < 3 || ys.length < 3) return false;
  const runs = lines.flatMap((l) => (l.runs.length ? l.runs : [l.box]));
  if (runs.some((r) => xs.some((x) => r.x < x - 1 && r.x + r.width > x + 1))) return false;
  const head = lines.filter((l) =>
    centreYIn(l.box, { ...box, y: ys[0] ?? 0, height: (ys[1] ?? 0) - (ys[0] ?? 0) }),
  );
  const inHead = head.flatMap((l) => (l.runs.length ? l.runs : [l.box]));
  return xs
    .slice(1)
    .every((x, i) =>
      inHead.some((r) => r.x + r.width / 2 > (xs[i] as number) && r.x + r.width / 2 < x),
    );
}

/** W-601 (changed in WP-HF): `box` run down over each further row closed by the same side rules. */
export function closedRows(paths: PathBox[], box: Box, thin: number): Box {
  const drawn = paths.map((p) => p.box);
  const levels = drawn.filter((b) => b.height <= thin && b.width > thin);
  let end = bottom(box);
  for (const l of [...levels].sort((a, b) => a.y - b.y)) {
    if (l.y <= end + 1) continue;
    // The closing rule may be drawn a cell at a time, and runs no further than the table.
    const rule = levels.filter((b) => Math.abs(b.y - l.y) < 1);
    const spans = rule.map((b): [number, number] => [b.x, right(b)]);
    const whole =
      covered(spans, box.x, right(box)) >= CELL_RULE_COVER * box.width &&
      rule.every((b) => b.x >= box.x - 1 && right(b) <= right(box) + 1);
    const sides = [box.x, right(box)].every((x) => {
      const side = drawn.filter(
        (b) => b.width <= thin && b.height > thin && Math.abs(b.x + b.width / 2 - x) < 1,
      );
      const spans = side.map((b): [number, number] => [b.y, bottom(b)]);
      return covered(spans, end, l.y) >= CELL_RULE_COVER * (l.y - end);
    });
    if (!whole || !sides) break;
    end = bottom(l);
  }
  return { ...box, height: end - box.y };
}

/**
 * W-601: a ruled grid that W-130 can write as a table of text. A grid whose cells it cannot
 * part (cells spanning rows, bulleted lists in a cell) would be drawn as a picture of a table;
 * it is left to the older tests, which keep its words as text.
 * W-1245 (new in WP-CF): so is a column-ruled grid.
 */
export function textGrid(
  page: PageLines,
  paths: PathBox[],
  lines: Line[],
  box: Box,
  thin: number,
  B: number,
): boolean {
  if (!cellGrid(paths, lines, box, thin) && !columnRuledGrid(paths, lines, box, thin)) return false;
  return writes(page, lines, box, B);
}

/** Can W-130 write these lines as a table of text? */
export function writes(page: PageLines, lines: Line[], box: Box, B: number): boolean {
  const probe = { ...page, lines: lines.map((l) => ({ ...l, float: "grid-probe" })) };
  return tableGrid(probe, "grid-probe", box, B) !== undefined;
}
