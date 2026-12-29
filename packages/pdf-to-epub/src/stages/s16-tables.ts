// W-130 (new in X4 round, fourth pass): a table float made of real PDF text is written as an
// HTML table rather than a picture. Columns come from the table's vertical rules, or else from
// the white gaps between its words; rows from its horizontal rules, or else from its baselines
// (a row whose first cell is empty carries on the row above). When the cells cannot be told
// apart reliably (a word across a column gap, stacked maths in a cell, a mostly empty grid),
// there is no grid and the float stays a picture.

import { ROW_OVERLAP, SUP_RAISE_EM, SUPSUB_SIZE_RATIO, TABLE_MIN_ROWS } from "../constants.ts";
import type { Box, FloatRegion, Inline, Line, LineRun, PageLines, TableGrid } from "../types.ts";
import { linesToInlines } from "./s18-inlines.ts";

// W-130: Chinese columns and headings.
const TOTAL_MIN_COLUMNS = 2;
const TOTAL_MIN_CHARS = 2;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;

/** W-2344: a figure with a decimal mark, its sign, brackets and stars: no year, no count. */
const MEASURED = /^[([]?[−–+-]?\p{Nd}*[.,]\p{Nd}+[)\]]?%?\*{0,3}$/u;

/** A path at most this thick (pt) is a rule. */
const RULE_THICK = 1.5;
/** W-130: width limit and minimum height share for a group's heavier separator. */
const GROUP_RULE_THICK = 2 * RULE_THICK;
const GROUP_RULE_COVER = 0.9;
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
/** W-2039: a group's label at the table's left edge has at most this many words, on one line. */
const GROUP_LABEL_MAX_WORDS = 2 * HEAD_MAX_WORDS;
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

/** W-2213: a sign stands this many ems at most from the figure that it belongs to. */
const SIGN_GAP_EM = 0.25;

/** W-2210: the least pieces of a border that show the columns. */
const BORDER_PIECES = 3;

const dividedColumn = (a: Atom, edges: number[]) =>
  edges.filter((x) => x < a.box.x + a.box.width / 2).length;

const crossesDivision = (a: Atom, edges: number[]) =>
  edges.some((x) => a.box.x < x - 1 && right(a.box) > x + 1);

/**
 * W-2210: the columns that a border drawn one cell at a time shows: its pieces meet where the
 * cells do. A name over a group of rows, or a wide cell, closes the white gaps the columns are
 * read from, and two or three of them came out as one. Only when every column so drawn holds text
 * on two lines or more, and no text but a line alone, or the headings' first two lines, crosses
 * from one into the next. `seps`: the columns the gaps show; nothing if the border shows no more.
 * `alone`: the lines with nothing beside them, which may run across the columns.
 */
function drawnColumns(
  horizontal: Box[],
  atoms: Atom[],
  box: Box,
  B: number,
  seps: number[],
): { seps: number[]; alone: Atom[] } | undefined {
  const levels: Atom[][] = [];
  for (const a of [...atoms].sort((x, y) => x.line.baseline - y.line.baseline)) {
    const last = levels.at(-1);
    if (last && a.line.baseline - (last[0] as Atom).line.baseline <= 0.3 * a.run.size) last.push(a);
    else levels.push([a]);
  }
  const alone = (level: Atom[], edges: number[]) => {
    const sorted = [...level].sort((a, b) => a.box.x - b.box.x);
    return sorted.every((o, i) => i === 0 || onePhrase(sorted[i - 1] as Atom, o, edges, B));
  };
  const drawn = ruleChains(horizontal)
    .filter((c) => {
      const whole = boxOf(c);
      return c.length >= BORDER_PIECES && whole.x <= box.x + B && right(whole) >= right(box) - B;
    })
    .map((c) => c.slice(1).map((p, i) => (right(c[i] as Box) + p.x) / 2))
    .filter((edges) => edges.length > seps.length)
    .sort((a, b) => b.length - a.length);
  const found = drawn.find((edges) => {
    const crossed = levels.filter(
      (l) => !alone(l, edges) && l.some((a) => crossesDivision(a, edges)),
    );
    if (crossed.some((l) => levels.indexOf(l) > 1)) return false;
    const colOf = (a: Atom) => dividedColumn(a, edges);
    return [...edges, 0].every(
      (_, c) => levels.filter((l) => l.some((a) => colOf(a) === c)).length >= TABLE_MIN_ROWS,
    );
  });
  return found && { seps: found, alone: levels.filter((l) => alone(l, found)).flat() };
}

/** W-2210: whether two pieces on a line are one phrase: close together, and no column between. */
function onePhrase(a: Atom, b: Atom, edges: number[], B: number): boolean {
  const gap = b.box.x - right(a.box);
  if (gap >= COLUMN_GAP_EM * B) return false;
  return gap < 0.5 * b.run.size || !edges.some((x) => x > right(a.box) - 1 && x < b.box.x + 1);
}

/**
 * W-2210: the columns that each heading of the first row stands over, in a table whose borders
 * drew them: a heading that crosses from one into the next is centred over its columns, up to
 * where the next heading stands. The lines under it, centred as it is, go with it. Where strokes
 * part the headings, one stands over the columns between the two strokes beside it.
 */
function headReach(
  row: Atom[],
  box: Box,
  B: number,
  seps: number[],
  vertical: Box[],
): Map<Atom, [number, number]> {
  const labels: Atom[][] = [];
  const main = row.filter((a) => !a.run.script);
  for (const a of main.sort((x, y) => x.line.baseline - y.line.baseline || x.box.x - y.box.x)) {
    const last = labels.at(-1)?.at(-1);
    const near =
      last &&
      Math.abs(last.line.baseline - a.line.baseline) <= 0.3 * a.run.size &&
      onePhrase(last, a, seps, B);
    if (near) labels.at(-1)?.push(a);
    else labels.push([a]);
  }
  const boxes = labels.map((l) => boxOf(l.map((a) => a.box)));
  const middle = (b: Box) => b.x + b.width / 2;
  const edges = [box.x, ...seps, right(box)];
  const out = new Map<Atom, [number, number]>();
  const y = Math.min(...main.map(midY));
  const strokes = seps.flatMap((x, i) =>
    vertical.some((p) => p.y < y && bottom(p) > y && Math.abs(p.x + p.width / 2 - x) <= 2)
      ? [i + 1]
      : [],
  );
  const parted = [0, ...strokes, seps.length + 1];
  labels.forEach((label, k) => {
    const b = boxes[k] as Box;
    const n = parted.findIndex((e) => (edges[e] as number) > middle(b));
    const [i0, i1] = [parted[n - 1] ?? 0, parted[n] ?? 0];
    const between = (o: Box) =>
      middle(o) > (edges[i0] as number) && middle(o) < (edges[i1] as number);
    if (strokes.length && i1 - i0 > 1 && boxes.filter(between).length === 1) {
      for (const a of label) out.set(a, [i0, i1 - 1]);
      return;
    }
    // Figures close together are cells of their own.
    if (!label.some((a) => /\p{L}/u.test(a.run.text))) return;
    if (label.some((a) => out.has(a)) || !seps.some((x) => b.x < x - 1 && right(b) > x + 1)) return;
    const same = boxes.map((o) => Math.abs(middle(o) - middle(b)) <= 0.5 * B);
    let best: [number, number] | undefined;
    let least = Infinity;
    for (let i = 0; i < edges.length - 1; i++)
      for (let j = i + 1; j < edges.length; j++) {
        const [x0, x1] = [edges[i] as number, edges[j] as number];
        if (x0 > b.x + 1 || x1 < right(b) - 1) continue;
        // The nearest to its middle; of those as near, the widest.
        const off = Math.floor(Math.abs((x0 + x1) / 2 - middle(b)) / (0.15 * B));
        if (off > 2 || off > least) continue;
        const met = boxes.filter((o, n) => !same[n] && o.x < x1 - 1 && right(o) > x0 + 1);
        // Two or more headings under it, all within its columns, are those of its parts.
        const parts = met.every((o) => o.y > bottom(b) - 1 && o.x > x0 - 1 && right(o) < x1 + 1);
        if (met.length && !(parts && met.length > 1)) continue;
        if (!best || off < least || j - 1 - i > best[1] - best[0]) best = [i, j - 1];
        least = off;
      }
    if (!best) return;
    const range = best;
    labels.forEach((l, n) => {
      const o = boxes[n] as Box;
      const inside = o.x >= (edges[range[0]] as number) - 1;
      if (same[n] && inside && right(o) <= (edges[range[1] + 1] as number) + 1)
        for (const a of l) out.set(a, range);
    });
  });
  return out;
}

/** How a table is read, and which guesses the reading took. */
interface Reading {
  /** W-1047: rows over or under the frame may be taken into it. */
  take: boolean;
  took: boolean;
  /** W-2210: not to read the columns from the borders; whether they were. */
  borders?: boolean;
  drawn?: boolean;
  /** W-130: heavier dividers still give exact vertical rules, unlike inferred borders. */
  heavier?: boolean;
  /** W-2213: not to take a sign or a dash for the start of a cell; whether one was. */
  signs?: boolean;
  signed?: boolean;
  /** W-2220: not to make one row of the lines between two borders; whether some were. */
  joins?: boolean;
  joined?: boolean;
}

/** W-2216: a cell that says it has no value; a figure; and a year or years, which may name a column. */
const NO_VALUE = /^n(?:\.\s?a\.?|\/a\.?)$/iu;
const HEAD_VALUE = /^[<>≤≥~]?[-−–+]?\(?[-−–+]?[£$€¥]?[.,]?\p{N}[\p{N}.,\s]*[%)*†‡a-e\s,]*$/u;
const YEARS = /^[(*]*(?:1[89]|20)\d\d(?:\s*[-–/]\s*\d{2,4})?\d?[)*]*$/u;

/** W-2220: a table of at least this many bordered rows, half of them of lines that run on. */
const OWN_BORDERS_MIN = 3;
/** W-2220: the steps between the lines of one row's cells differ by no more than this ratio. */
const ONE_LEADING = 1.5;
const FIGURE_ONLY = /^[-−–+<>≤≥$€£(]*\d[\d.,\s]*[%)*]*$/u;

/** W-2219: a cell that starts with the day and the month of a date. */
const DAY = /^\d{1,2}\.?\s*(?:de\s+)?\p{L}{3,}/u;

/** W-2216: the most rows of headings, none with a name in the first column. */
const MOST_HEADS = 6;

/** W-2216: as many bands at least show that the lines drawn part a table's rows. */
const ROW_BANDS = 2;

const textOfCell = (c: Atom[]) => c.map((a) => a.run.text).join(" ");

const textOfLine = (l: Line) =>
  l.runs
    .map((o) => (o.gapBefore === "space" ? " " : "") + o.text)
    .join("")
    .trim();

/**
 * W-2216: whether a table was read wrong for certain: a cell or a row's name cut in two, two rows
 * of values between two drawn lines that hold one elsewhere, values with no name of their row or
 * of their column, or a name over a group of columns that the line under it does not reach, or
 * that stands in one cell with another's.
 */
function misread(grid: TableGrid, page: PageLines, box: Box): boolean {
  const cols = (grid.rows[0] ?? []).reduce((n, c) => n + (c.span ?? 1), 0);
  // Each row's cells by the column they start in.
  const rows = grid.rows.map((row) => {
    let c = 0;
    return row.map((cell) => {
      const at = c;
      c += cell.span ?? 1;
      const text = cell.lines.map(textOfLine).join(" ");
      return { at, span: cell.span ?? 1, lines: cell.lines, text };
    });
  });
  const start = (r: number, c: number) => rows[r]?.find((q) => q.at === c && q.span === 1);
  const body = rows.map((_, r) => r).filter((r) => r >= grid.head);
  const valued = (r: number) =>
    (rows[r] ?? []).some((q) => q.at > 0 && q.span === 1 && q.text.length > 0);
  const horizontal = (page.paths ?? [])
    .map((p) => p.box)
    .filter((p) => p.height <= RULE_THICK && p.width >= 2);
  // A cell cut in two: a bracket opened in one row and closed in the next.
  const open = (t: string) => t.lastIndexOf("(") > t.lastIndexOf(")");
  const closes = (t: string) => t.includes(")") && !t.slice(0, t.indexOf(")")).includes("(");
  // A row's name that stops at a small word, a comma or a hyphen, or goes on in small letters.
  const goesOn = (up: string, down: string) =>
    /(?:\p{L}[-\u00ad]|[,&/]|(?:^|\s)(?:\p{Ll}{1,2}|and|for|the|und|der|des|del|les))$/u.test(up) ||
    /^\p{Ll}/u.test(down);
  for (const r of body.slice(1)) {
    const cut = (rows[r] ?? []).some((q) => {
      const above = start(r - 1, q.at);
      return q.span === 1 && !!above && open(above.text) && closes(q.text);
    });
    if (cut) return true;
    const [up, down] = [start(r - 1, 0)?.text, start(r, 0)?.text];
    if (up && down && valued(r - 1) && !valued(r) && goesOn(up, down)) return true;
  }
  // Two rows of values in one band of a table drawn row by row.
  const across = rules(
    horizontal,
    (b) => b.y + b.height / 2,
    (b) => b.x,
    right,
  )
    .filter((q) => q.cover >= 0.6 * box.width)
    .map((q) => q.at);
  const bands = new Map<number, number>();
  for (const r of body.filter(valued)) {
    const ys = (rows[r] ?? []).flatMap((q) => q.lines.map((l) => l.baseline));
    const n = across.filter((y) => y < Math.min(...ys)).length;
    bands.set(n, (bands.get(n) ?? 0) + 1);
  }
  const single = [...bands.values()].filter((n) => n === 1).length;
  if (single >= ROW_BANDS && single < bands.size && 2 * single > bands.size) return true;
  // Values without a name.
  const nameless = (r: number) => {
    const filled = (rows[r] ?? []).filter((q) => q.span === 1 && q.text);
    const [first, ...rest] = filled;
    if (!first || first.at === 0 || (first.at === 1 && /\p{L}/u.test(first.text))) return false;
    // The errors under each value, and the numbers of the columns, have none.
    return ![first, ...rest].every((q) => BRACKETED.test(q.text));
  };
  if (body.some(nameless)) return true;
  const named = (c: number) =>
    rows.slice(0, grid.head).some((r) => r.some((q) => q.text && q.at <= c && q.at + q.span > c));
  for (let c = 1; c < cols; c++)
    if (!named(c) && body.filter((r) => start(r, c)?.text).length >= TABLE_MIN_ROWS) return true;
  // The names over groups of columns.
  const extent = Array.from({ length: cols }, (_, c) => {
    const held = body.flatMap((r) => start(r, c)?.lines.map((l) => l.box) ?? []);
    return held.length ? boxOf(held) : undefined;
  });
  return rows.slice(0, grid.head).some((row) =>
    row.some((q) =>
      q.lines.some((l) => {
        const runs = l.runs.filter((o) => o.text.trim()).toSorted((a, b) => a.x - b.x);
        const under = (x0: number, x1: number, size: number) =>
          horizontal.find(
            (p) =>
              p.width < 0.6 * box.width &&
              p.y > l.baseline - 1 &&
              p.y < l.baseline + 1.2 * size &&
              Math.min(right(p), x1) - Math.max(p.x, x0) > 0.5 * (x1 - x0),
          );
        const own = runs.map((o) => under(o.x, o.x + o.width, o.size));
        // Two names with a line under each.
        if (own.some((p, i) => p && own[i - 1] && right(own[i - 1] as Box) < p.x)) return true;
        const line = own.find((p) => p);
        if (!line || q.span === 1) return false;
        return extent.some((e, c) => {
          if (!e) return false;
          const reached = Math.min(right(e), right(line)) - Math.max(e.x, line.x);
          return reached > 0.5 * e.width !== (c >= q.at && c < q.at + q.span);
        });
      }),
    ),
  );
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
  const up: Reading = { take: true, took: false };
  let first = gridOf(page, floatId, box, B, up, columnGutters);
  // W-2210: columns read from the borders that leave no grid are given up for the gaps.
  if (!first && (up.drawn || up.heavier)) {
    Object.assign(up, { took: false, borders: false, drawn: false, heavier: false });
    first = gridOf(page, floatId, box, B, up, columnGutters);
  }
  // W-2216: a table that only these readings make one stays a picture where a name or a value of
  // it stands wrong.
  if (first && (up.drawn || up.signed || up.joined) && misread(first, page, box)) {
    const plain: Reading = {
      take: true,
      took: false,
      borders: false,
      signs: false,
      joins: false,
    };
    const before =
      gridOf(page, floatId, box, B, plain, columnGutters) ??
      (plain.took
        ? gridOf(page, floatId, box, B, { ...plain, take: false, took: false }, columnGutters)
        : undefined);
    if (!before) return sidePanels(page, floatId, box, B, 0);
  }
  const grid =
    first || !up.took
      ? first
      : gridOf(page, floatId, box, B, { take: false, took: false }, columnGutters);
  const cols = grid?.rows[0]?.reduce((n, c) => n + (c.span ?? 1), 0) ?? 0;
  return sidePanels(page, floatId, box, B, cols) ?? grid;
}

/** W-2103: the least columns of figures and rows of them that make one side a table. */
const PANEL_COLUMNS = 3;
const PANEL_ROWS = 4;
/** W-2103: the least share of a side's lines that hold them. */
const PANEL_FULL_ROWS = 0.33;
/** W-2104: a figure of this many digits was measured; steps of a scale have fewer. */
const MEASURED_DIGITS = 3;
/** W-2103: the least rows of figures when both sides carry the same headings. */
const PANEL_LEAST_ROWS = 2;
/** W-2103: the least share of each side's full rows that stand beside no full row. */
const PANEL_OWN_ROWS = 0.2;
/** W-2103: the least row labels that both sides use when their headings differ. */
const PANEL_LABELS = 3;
/** W-2103: a piece with less than this share of its width over a column does not stand in it. */
const PANEL_REACH = 0.25;

/**
 * W-2103: two tables set side by side, each with its own headings and rows, share no row: read as
 * one table, the right one's figures stand under the left one's labels. When a white gutter parts
 * two sides that each hold three columns or more, and both carry the same headings, or their rows
 * run out of step under the same labels, the grid holds the left side's rows and then the right
 * side's, without a heading. `found`: the columns of the grid read as one table.
 */
function sidePanels(
  page: PageLines,
  floatId: string,
  box: Box,
  B: number,
  found: number,
): TableGrid | undefined {
  const own = page.lines.filter((l) => l.float === floatId);
  if (own.some((l) => l.dir === "rtl")) return undefined;
  const atoms: Atom[] = splitFigures(
    own.flatMap((line) =>
      line.runs
        .filter((run) => run.text.trim())
        .map((run) => ({
          run,
          line,
          box: { x: run.x, y: run.y, width: run.width, height: run.height },
        })),
    ),
  );
  const letter = (a: Atom) => [...a.run.text.trim()].length === 1;
  const told = atoms.filter((a) => !letter(a));
  const from = Math.min(...told.map((a) => a.box.x));
  const to = Math.max(...told.map((a) => right(a.box)));
  // Letters down the margin beside the rows ("P I S T O L") stand in no column.
  const aside = atoms.filter((a) => letter(a) && (right(a.box) < from || a.box.x > to));
  const main = atoms.filter((a) => !a.run.script && !aside.includes(a));
  if (main.length < 2 * PANEL_COLUMNS * PANEL_ROWS) return undefined;
  const down = (page.paths ?? [])
    .map((p) => p.box)
    .filter(
      (p) =>
        p.width <= RULE_THICK &&
        p.height >= 0.4 * box.height &&
        p.y < bottom(box) &&
        bottom(p) > box.y,
    );
  const side = (part: Atom[]) => {
    const levels = lineLevels(part).map((l) => {
      const pieces: Box[] = [];
      for (const a of l.atoms) {
        const last = pieces.at(-1);
        if (last && a.box.x - right(last) < COLUMN_GAP_EM * B)
          last.width = Math.max(right(last), right(a.box)) - last.x;
        else pieces.push({ ...a.box });
      }
      return { ...l, pieces };
    });
    const often = (n: number) => levels.filter((l) => l.pieces.length === n).length;
    const cols = Math.max(
      0,
      ...levels.map((l) => l.pieces.length).filter((n) => often(n) >= PANEL_LEAST_ROWS),
    );
    if (cols < PANEL_COLUMNS) return undefined;
    const cells = levels.filter((l) => l.pieces.length === cols).flatMap((l) => l.atoms);
    const seps = gapSeparators(cells, box, B);
    if (seps.length !== cols - 1) return undefined;
    const col = (at: number) => seps.filter((s) => s < at).length;
    const full = levels.filter(
      (l) =>
        l.pieces.length >= PANEL_COLUMNS &&
        l.pieces.every(
          (p, i) =>
            col(p.x) === col(right(p)) && (!i || col(p.x) > col((l.pieces[i - 1] as Box).x)),
        ),
    );
    return full.length >= PANEL_LEAST_ROWS
      ? { levels, full, seps, end: Math.max(...cells.map((a) => right(a.box))) }
      : undefined;
  };
  const words = (l: Level) => l.atoms.map((a) => a.run.text.trim()).join(" ");
  const gutters = gapSeparators(main, box, B).flatMap((x) => {
    const sides = [side(main.filter((a) => a.box.x < x)), side(main.filter((a) => a.box.x > x))];
    const [l, r] = sides;
    if (!l || !r) return [];
    const start = Math.min(...main.filter((a) => a.box.x > x).map((a) => a.box.x));
    if (down.some((p) => p.x > box.x + 2 && p.x < right(box) - 2 && (p.x < l.end || p.x > start)))
      return [];
    const alone = (p: Level[], q: Level[]) =>
      p.filter((a) => !q.some((b) => Math.abs(a.y - b.y) <= 0.3 * B)).length;
    const many = [l, r].every(
      (s) => s.full.length >= PANEL_ROWS && s.full.length >= PANEL_FULL_ROWS * s.levels.length,
    );
    const apart =
      many &&
      alone(l.full, r.full) >= PANEL_OWN_ROWS * l.full.length &&
      alone(r.full, l.full) >= PANEL_OWN_ROWS * r.full.length;
    // The same headings over both, that of the labels too: each side has labels of its own.
    const first = (s: { seps: number[] }, a: Level) =>
      (a.atoms[0] as Atom).box.x < (s.seps[0] as number);
    const twins = l.levels.some(
      (a) =>
        a.atoms.length >= PANEL_COLUMNS &&
        !/\d/u.test(words(a)) &&
        first(l, a) &&
        r.levels.some((b) => first(r, b) && words(a) === words(b)),
    );
    const labels = (p: { full: Level[] }) =>
      p.full.map((f) => (f.atoms[0] as Atom).run.text.trim()).filter((t) => /[\p{L}\d]/u.test(t));
    const shared = new Set(labels(l).filter((t) => labels(r).includes(t))).size;
    const more = l.seps.length + r.seps.length + 1 > found;
    // A rule drawn down between the sides parts them too.
    const ruled = down.some((p) => p.x >= l.end && p.x <= start);
    const enough = shared >= (ruled ? 1 : PANEL_LABELS);
    if (twins ? more || apart : apart && enough && l.seps.length === r.seps.length)
      return [{ l, r, twins }];
    return [];
  });
  const at = gutters.find((g) => g.twins) ?? gutters[0];
  if (at) {
    const { l, r } = at;
    const rows: TableGrid["rows"] = [];
    const width = Math.max(l.seps.length, r.seps.length) + 1;
    // A raised or lowered character goes with the piece of its own line it touches.
    const scripts = atoms.filter((a) => a.run.script);
    const away = (a: Atom, o: Atom) =>
      Math.max(a.box.x - right(o.box), o.box.x - right(a.box), 0) +
      Math.max(a.box.y - bottom(o.box), o.box.y - bottom(a.box), 0);
    const hosts = new Map(
      scripts.map((o) => {
        const near = main.filter((a) => a.line === o.line);
        return [o, (near.length ? near : main).toSorted((p, q) => away(p, o) - away(q, o))[0]];
      }),
    );
    for (const s of [l, r]) {
      const edges = [...s.seps, Infinity];
      for (const level of s.levels) {
        const row: { from: number; to: number; atoms: Atom[] }[] = [];
        for (const a of level.atoms) {
          // The columns it covers, but for one it only just reaches into.
          const on = edges.flatMap((e, c) =>
            Math.min(right(a.box), e) - Math.max(a.box.x, edges[c - 1] ?? 0) >=
            PANEL_REACH * a.box.width
              ? [c]
              : [],
          );
          const last = row.at(-1);
          const from = last && on.length ? (on[0] as number) : edges.findIndex((e) => a.box.x < e);
          const to = Math.max(from, ...on);
          const touches =
            last && a.box.x - right((last.atoms.at(-1) as Atom).box) < WORD_SPACE_EM * a.run.size;
          if (last && (touches || from <= last.to)) {
            last.atoms.push(a);
            last.to = Math.max(last.to, to);
          } else row.push({ from, to, atoms: [a] });
        }
        const out: TableGrid["rows"][number] = [];
        let at = 0;
        for (const c of row) {
          for (; at < c.from; at++) out.push({ lines: [] });
          const marks = scripts.filter((o) => c.atoms.includes(hosts.get(o) as Atom));
          const span = c.to - c.from + 1;
          out.push({ lines: cellLines([...c.atoms, ...marks]), ...(span > 1 ? { span } : {}) });
          at = c.to + 1;
        }
        for (; at < width; at++) out.push({ lines: [] });
        if (row.length) rows.push(out);
      }
    }
    return { head: 0, rows, ...(aside.length ? { notes: cellLines(aside) } : {}) };
  }
  return undefined;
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
/** W-2101: a line this share of the rows' distance under the one above it is as far as a row. */
const SAME_PITCH = 0.97;
/** W-2101: lines this many ems apart are not the lines of one cell's text. */
const OPEN_STEP_EM = 1.5;
/** A space between words, in ems. */
const WORD_SPACE_EM = 0.25;
/** W-2100: a formula's limits and indices stand less than this many ems off its line. */
const LIMIT_REACH_EM = 0.8;
/** W-2100: steps between lines within this ratio of the least one are the leading inside a cell. */
const TIGHT_STEP = 1.08;
/** W-2100: steps this many times the least one part two rows. */
const LOOSE_STEP = 1.18;

/** W-2100: in fewer lines than this, one that goes on from the line above leaves the rows open. */
const FEW_LINES = 5;
/** W-2102: an item of a list inside a cell. */
const LISTED = /^[•◦▪‣·*–—-]\s*\S/u;

interface Level {
  y: number;
  atoms: Atom[];
}
/** The lines of a table's text, top to bottom, each with its pieces left to right. */
function lineLevels(main: Atom[]): Level[] {
  const out: Level[] = [];
  for (const a of [...main].sort((p, q) => p.run.baseline - q.run.baseline)) {
    const last = out.at(-1);
    if (last && a.run.baseline - last.y <= 0.3 * a.run.size) last.atoms.push(a);
    else out.push({ y: a.run.baseline, atoms: [a] });
  }
  for (const l of out) l.atoms.sort((p, q) => p.box.x - q.box.x);
  return out;
}

/** How a cell's line follows the one right above it in its column. */
type LineBreak = "hyphen" | "on" | "free" | "open" | undefined;
interface CellLines {
  levels: Level[];
  grid: Atom[][][];
  filled: number[];
  breaks: (level: number, col: number) => LineBreak;
}
const textOf = (c: Atom[] | undefined) =>
  (c ?? [])
    .map((a, i) => (i && a.run.gapBefore === "space" ? " " : "") + a.run.text)
    .join("")
    .trim();
/**
 * The lines of a stretch of a table in their columns. `breaks` says how a line follows the one
 * right above it: after a hyphen, going on ("on": in lower case, its first word did not fit up
 * there), where its first word would have fitted ("free": the text above had ended), or either.
 */
function linesInColumns(main: Atom[], colOf: (b: Box) => number, cols: number): CellLines {
  const levels = lineLevels(main);
  const grid = levels.map((l) => {
    const row: Atom[][] = Array.from({ length: cols }, () => []);
    for (const a of l.atoms) row[colOf(a.box)]?.push(a);
    return row;
  });
  const filled = grid.map((r) => r.filter((c) => c.length).length);
  const reach = Array.from({ length: cols }, (_, c) =>
    Math.max(...grid.flatMap((r) => (r[c] as Atom[]).map((a) => right(a.box)))),
  );
  const breaks = (i: number, c: number): LineBreak => {
    const up = grid[i - 1]?.[c];
    const down = grid[i]?.[c];
    if (!up?.length || !down?.length) return undefined;
    const last = up.at(-1) as Atom;
    const first = down[0] as Atom;
    if (/\p{L}[-\u00ad]$/u.test(textOf(up))) return "hyphen";
    const text = first.run.text.trim();
    const word = text.split(/\s+/u)[0] ?? "";
    const width = (first.box.width * word.length) / Math.max(1, text.length);
    if (right(last.box) + WORD_SPACE_EM * last.run.size + width <= (reach[c] as number))
      return "free";
    return /^\p{Ll}/u.test(word) ? "on" : "open";
  };
  return { levels, grid, filled, breaks };
}

/**
 * W-2100: where the rows of a stretch of a table start, when its lines show it beyond doubt: by
 * their leading (each row's first line stands further from the line above than the lines within
 * a cell do), by the numbers its labels count up ("L0", "L1", ...), or because every line fills
 * every column and its cells end where another word would have fitted. Returns the edge over
 * each row's first line, or undefined when the lines leave it open.
 */
function clearRows(at: CellLines, colOf: (b: Box) => number, cols: number): number[] | undefined {
  const { levels, grid, filled, breaks } = at;
  if (cols < 2 || levels.length < 3) return undefined;
  const has = (i: number, c: number) => !!grid[i]?.[c]?.length;
  const isOn = (b: LineBreak) => b === "on" || b === "hyphen";
  const goesOn = (i: number) =>
    2 * (grid[i] as Atom[][]).filter((_, c) => isOn(breaks(i, c))).length >= (filled[i] as number);
  const edges = (starts: number[]) =>
    starts.map((i) => {
      const l = levels[i] as Level;
      const p = levels[i - 1];
      return p ? (p.y + l.y) / 2 - 0.35 * (l.atoms[0] as Atom).run.size : -Infinity;
    });

  // By the leading.
  const steps = levels.slice(1).map((l, i) => l.y - (levels[i] as Level).y);
  const least = Math.min(...steps);
  const loose = steps.flatMap((s, i) => (s >= LOOSE_STEP * least ? [i + 1] : []));
  const tight = steps.flatMap((s, i) => (s <= TIGHT_STEP * least ? [i + 1] : []));
  if (
    loose.length >= 2 &&
    tight.length >= 2 &&
    loose.length + tight.length === steps.length &&
    [0, ...loose].every((i) => has(i, 0) && 2 * (filled[i] as number) > cols) &&
    tight.every(
      (i) =>
        // Every value under a row's first line goes on from one above it.
        (grid[i] as Atom[][]).every((c, k) => k === 0 || !c.length || has(i - 1, k)) &&
        (2 * (filled[i] as number) <= cols || goesOn(i)),
    )
  )
    return edges([0, ...loose]);

  // By the numbers that count up.
  const key = grid.map((r) => /^(\D{0,12}?)(\d+)(?!\d|[.,]\d)/u.exec(textOf(r[0])));
  const prefix = key[0]?.[1];
  const from = Number(key[0]?.[2]);
  const keyed: number[] = [];
  for (let i = 0; i < key.length; i++)
    if (key[i]?.[1] === prefix && Number(key[i]?.[2]) === from + keyed.length) keyed.push(i);
  // The other lines of the first column are its labels' second lines (a table whose labels have
  // one line each needs no such help, and may set them level with a cell's middle line).
  const rest = grid.flatMap((_, i) => (has(i, 0) && !keyed.includes(i) ? [i] : []));
  if (
    keyed.length >= 4 &&
    (rest.length || filled.every((n) => n === cols)) &&
    keyed.every((i) => (filled[i] as number) >= 2) &&
    rest.every(
      (i) =>
        key[i]?.[1] !== prefix &&
        (isOn(breaks(i, 0)) ||
          (i < (keyed.at(-1) as number) &&
            (filled[i] as number) < cols &&
            (breaks(i, 0) === "open" || /^\p{Ll}/u.test(textOf(grid[i]?.[0]))))),
    )
  )
    return edges(keyed);

  // Every line full, and some column's lines end short of the next word.
  // A level without a label is a limit or an index of a formula, close to a line's own level.
  const labelled = levels.flatMap((_, i) => (has(i, 0) ? [i] : []));
  if (
    labelled[0] === 0 &&
    labelled.length >= 3 &&
    labelled.every((i) => filled[i] === cols) &&
    levels.every(
      (l, i) =>
        labelled.includes(i) ||
        labelled.some(
          (k) =>
            Math.abs((levels[k] as Level).y - l.y) < LIMIT_REACH_EM * (l.atoms[0] as Atom).run.size,
        ),
    )
  ) {
    const lines = linesInColumns(
      labelled.flatMap((i) => (levels[i] as Level).atoms),
      colOf,
      cols,
    );
    const count = (c: number, is: (b: LineBreak) => boolean) =>
      labelled.slice(1).filter((_, i) => is(lines.breaks(i + 1, c))).length;
    const columns = Array.from({ length: cols }, (_, c) => c);
    // In a few lines, text that wraps in any column leaves it open.
    const wraps = labelled.length < FEW_LINES && columns.some((c) => count(c, isOn) > 0);
    // Or most columns hold one word a line: no text that wraps does. A label in lower case among
    // labels in capitals may be the second line of the one above it.
    const labels = labelled.map((i) => textOf(grid[i]?.[0]));
    const mixed =
      labels.some((t) => /^\p{Lu}/u.test(t)) && labels.some((t) => /^\p{Ll}+$/u.test(t));
    const words = columns.map((c) => lines.grid.every((r) => !/\s/u.test(textOf(r[c]))));
    if (
      (!wraps && columns.some((c) => 2 * count(c, (b) => b === "free") >= labelled.length - 1)) ||
      (!mixed && 3 * words.filter(Boolean).length >= 2 * cols)
    )
      return labelled.map((i, k) => {
        const l = levels[i] as Level;
        const p = levels[labelled[k - 1] ?? -1];
        return p ? (p.y + l.y) / 2 - 0.35 * (l.atoms[0] as Atom).run.size : -Infinity;
      });
  }
  return undefined;
}

/** W-2143: one bracket and nothing beside it, no number of an item ("(2)", "(b)", "(iv)"). */
const BRACKETS_ONLY = /^\((?!(?:\d+|\p{L}|[ivx]+)\))[^()]+\)$/u;

/** W-2157: a cell's later lines set in from its first by this many ems at least, and at most. */
const HANG_EM: [number, number] = [0.4, 3];
/** W-2157: an item with a number of its own. */
const NUMBERED = /^\(?\d+[.)]\s*\p{L}/u;
/** W-2157: the end of a sentence, with the marks that close it. */
const SENTENCE_END = /[.!?…]["'”’»)]*$/u;
/** W-2157: lines set in within this many ems of each other are set in by the same step. */
const SAME_HANG_EM = 0.25;

/**
 * W-2157: the lines that go on from the line above though they have a label of their own: a name
 * wrapped over two lines ("de Ruiter et al," over "2017"). The lines beside it show it: they are
 * set in from their columns' left edges by the same step as the label, or their text goes on.
 */
function wrappedLines(at: CellLines, hRules: number[]): Set<Atom> {
  const { levels, grid, breaks } = at;
  const out = new Set<Atom>();
  const cols = grid[0]?.length ?? 0;
  const letters = (c: Atom[] | undefined) => /\p{L}/u.test(textOf(c));
  const lower = (c: Atom[] | undefined) => /^\p{Ll}/u.test(textOf(c));
  const value = (c: Atom[] | undefined) => /\d/.test(textOf(c)) && !letters(c);
  // A column's left edge: where the first two of its lines from the left start.
  const edge = Array.from({ length: cols }, (_, c) => {
    const xs = grid.flatMap((r) => (r[c]?.[0] ? [r[c][0].box.x] : []));
    const size = grid.find((r) => r[c]?.[0])?.[c]?.[0]?.run.size ?? 0;
    const least = Math.min(...xs);
    return xs.filter((x) => x - least < SAME_HANG_EM * size).length >= 2 ? least : undefined;
  });
  // Lines whose label is set in beside others that are, and beside cells that begin anew: where
  // these are as many, each column wraps by itself (lists of names side by side).
  const hanging: Atom[] = [];
  let anew = 0;
  for (let i = 1; i < levels.length; i++) {
    const row = grid[i] as Atom[][];
    const above = grid[i - 1] as Atom[][];
    const label = row[0]?.[0];
    if (!label || !above[0]?.length) continue;
    const y = (levels[i] as Level).y;
    const y0 = (levels[i - 1] as Level).y;
    if (hRules.some((h) => h > y0 && h < y)) continue;
    const size = label.run.size;
    if (y - y0 > OPEN_STEP_EM * size) continue;
    // A value under a value: the next row, however its cells are set in.
    if (row.some((c, k) => value(c) && value(above[k]))) continue;
    const others = row.flatMap((c, k) => (k && c.length ? [k] : []));
    const inset = (l: number, k: number) => {
      const x = grid[l]?.[k]?.[0]?.box.x;
      const e = edge[k];
      return x === undefined || e === undefined ? undefined : x - e;
    };
    const step = inset(i, 0);
    const hangs =
      step !== undefined &&
      step >= HANG_EM[0] * size &&
      step <= HANG_EM[1] * size &&
      ((inset(i - 1, 0) ?? Infinity) < SAME_HANG_EM * size ||
        (out.has(above[0][0] as Atom) &&
          Math.abs((inset(i - 1, 0) ?? 0) - step) < SAME_HANG_EM * size));
    const same = others.filter(
      (k) =>
        letters(row[k]) &&
        !!above[k]?.length &&
        Math.abs((inset(i, k) ?? Infinity) - (step ?? 0)) < SAME_HANG_EM * size,
    );
    // One word under one word may be the next name: text beside it that starts in lower case goes
    // on from a cell above only if that one starts otherwise.
    const names = !/\s/u.test(textOf(above[0])) && !/\s/u.test(textOf(row[0]));
    const on = others.filter((k) => {
      const b = breaks(i, k);
      if (names && lower(above[k])) return false;
      return b === "hyphen" ? lower(row[k]) : b === "on" && /\s/u.test(textOf(above[k]));
    });
    const free = row.some((c, k) => c.length && (breaks(i, k) === "free" || !above[k]?.length));
    // A label in lower case under a capital one, that did not fit there or stands in a line
    // with fewer cells.
    const goesOn =
      lower(row[0]) &&
      (/^\p{Lu}/u.test(textOf(above[0])) || out.has(above[0][0] as Atom)) &&
      (breaks(i, 0) !== "free" || above.some((c, k) => c.length && !row[k]?.length));
    // An item with a number of its own begins there: the cells are lists, or rows.
    const listed = others.some((k) => !same.includes(k) && NUMBERED.test(textOf(row[k])));
    const beside =
      hangs &&
      !listed &&
      // The label's third line, with nothing beside it.
      ((!others.length && out.has(above[0][0] as Atom)) ||
        (2 * same.length >= others.length &&
          // Not the first lines of paragraphs side by side, set in under a whole sentence.
          same.some((k) => breaks(i, k) !== "free" && !SENTENCE_END.test(textOf(above[k])))));
    if (
      hangs &&
      !beside &&
      others.some((k) => breaks(i, k) === "free" && (inset(i, k) ?? Infinity) < SAME_HANG_EM * size)
    )
      anew++;
    const runsOn =
      (!free && on.length >= 2 && 2 * on.length > others.length) ||
      (goesOn && on.length > 0 && on.length === others.length);
    if (beside || runsOn) for (const a of row.flat()) out.add(a);
    if (beside && !runsOn) hanging.push(...row.flat());
  }
  if (anew && anew >= new Set(hanging.map((a) => a.run.baseline)).size)
    for (const a of hanging) out.delete(a);
  return out;
}

/** W-2214: as many rows at least must show how far a table's rows are from each other. */
const LABEL_ROWS = 3;
/** W-2214: the number or mark of an item, whose row is one of its own. */
const ITEM_MARK = /^(?:\((?:\d+|\p{L}|[ivx]+)\)|\d+[.)]|[•‣▪–—-])/u;

/**
 * W-2214: a row's name over two lines or more whose values stand on one of them ("Perda de" with
 * the values, "Peso" under it) is one row. Two things show it beyond doubt, each for the whole
 * table: the lines drawn between its rows part it into bands that all hold one row of values at
 * most, so that the names in a band are one name; or the line stands closer under the name than
 * any row of values stands under the line above it. A group's heading and a row that is truly
 * empty stand in a band of their own, or as far from the row above as the other rows.
 */
function joinWrappedNames(rows: Atom[][][], horizontal: Box[], kept: Set<Atom>): void {
  const main = (as: Atom[]) => as.filter((a) => !a.run.script);
  const names = rows.map((r) => main(r[0] ?? []));
  const valued = rows.map((r) => r.slice(1).some((c) => c.length > 0));
  const nameOf = (i: number) => (names[i] ?? []).map((a) => a.run.text.trim()).join(" ");
  const alone = (i: number) =>
    !valued[i] && /\p{L}/u.test(nameOf(i)) && !(names[i] as Atom[]).some((a) => kept.has(a));
  if (!rows.some((_, i) => i > 0 && alone(i) && (valued[i - 1] || valued[i + 1]))) return;
  const first = (as: Atom[]) => Math.min(...as.map((a) => a.run.baseline));
  const last = (as: Atom[]) => Math.max(...as.map((a) => a.run.baseline));
  const item = (i: number) => ITEM_MARK.test((names[i]?.[0]?.run.text ?? "").trim());
  // A name of its own ("Easy" over "Hard", two answers to one question): it starts with a capital
  // where its first word would have fitted on the line above, which had come to an end.
  const own = (i: number) => {
    const [a, b] = [names[i - 1]?.at(-1), names[i]?.[0]];
    if (!a || !b || !/^\p{Lu}/u.test(b.run.text.trim())) return false;
    if (/[/&,(–-]$/u.test(a.run.text.trim())) return false;
    if (/[.!?]$/u.test(a.run.text.trim())) return true;
    // Or it is the whole name of another row.
    if (valued.some((v, j) => v && j !== i && nameOf(j) === nameOf(i))) return true;
    const line = (names[i - 1] as Atom[]).filter((o) => o.line === a.line);
    const [text, next] = [b.run.text.trim(), b.run.text.trim().split(/\s+/u)[0] as string];
    const need = (b.box.width * (next.length + 1)) / text.length;
    const room = boxOf(names.flat().map((o) => o.box)).width - boxOf(line.map((o) => o.box)).width;
    return room > need && !/(?:^|\s)\p{Ll}{1,3}$/u.test(a.run.text.trim());
  };
  // The second row's name goes under the first's; the row that has the values keeps them.
  const join = (i: number) => {
    const [up, down] = [rows[i - 1], rows[i]] as [Atom[][], Atom[][]];
    const name = [...(up[0] ?? []), ...(down[0] ?? [])];
    rows.splice(i - 1, 2, [name, ...(valued[i] ? down : up).slice(1)]);
    for (const l of [bands, names, valued]) l.splice(i - (valued[i] ? 1 : 0), 1);
  };
  // The lines drawn over the first column and on over the second.
  const stub = boxOf(names.flat().map((a) => a.box));
  const next = Math.min(...rows.flatMap((r) => r.slice(1).flat()).map((a) => a.box.x));
  const drawn = rules(
    horizontal,
    (b) => b.y + b.height / 2,
    (b) => b.x,
    right,
  )
    .filter((r) =>
      [stub.x + stub.width / 2, next + 1].every((x) =>
        horizontal.some(
          (p) => Math.abs(p.y + p.height / 2 - r.at) <= RULE_JOIN && p.x <= x && right(p) >= x,
        ),
      ),
    )
    .map((r) => r.at)
    .sort((a, b) => a - b);
  const band = (i: number) => {
    const ys = (rows[i] as Atom[][]).flat().map(midY);
    const n = drawn.filter((y) => y < Math.min(...ys)).length;
    return n === drawn.filter((y) => y < Math.max(...ys)).length ? n : undefined;
  };
  const bands = rows.map((_, i) => band(i));
  // The heading's band and what stands over it tell nothing.
  const head = bands[0];
  const body = rows.flatMap((_, i) => (i && bands[i] !== head ? [i] : []));
  const values = new Map<number, number>();
  for (const i of body)
    if (valued[i] && bands[i] !== undefined)
      values.set(bands[i] as number, (values.get(bands[i] as number) ?? 0) + 1);
  if (
    head !== undefined &&
    body.every((i) => bands[i] !== undefined) &&
    values.size >= LABEL_ROWS &&
    [...values.values()].every((n) => n === 1)
  ) {
    // Where a band holds names of their own, its lines are a list.
    if (body.some((i) => bands[i] === bands[i - 1] && own(i))) return;
    for (let i = rows.length - 1; i > 0; i--) {
      if (bands[i] === head || bands[i] !== bands[i - 1]) continue;
      if (item(i)) continue;
      if ((alone(i) && names[i - 1]?.length) || (alone(i - 1) && names[i]?.length)) join(i);
    }
    return;
  }
  // By the steps: from the lowest line of a row to the name of the next.
  const steps = rows.map((_, i) => {
    const over = main((rows[i - 1] ?? []).flat());
    return over.length && names[i]?.length ? first(names[i] as Atom[]) - last(over) : undefined;
  });
  // The first name is a heading's, or has none above it.
  const top = names.findIndex((n) => n.length);
  const between = steps.filter((d, i): d is number => i > top && !!valued[i] && d !== undefined);
  if (between.length < LABEL_ROWS) return;
  const pitch = Math.min(...between);
  for (let i = rows.length - 1; i > 1; i--) {
    if (!alone(i) || !names[i - 1]?.length || item(i) || own(i)) continue;
    // A name of three lines is joined from its last line up; its first line has the values.
    let k = i - 1;
    while (k > top && !valued[k] && names[k]?.length) k--;
    // The first row is the table's heading.
    if (!valued[k] || !names[k]?.length || !k) continue;
    const [a, b] = [(names[k] as Atom[])[0] as Atom, (names[i] as Atom[])[0] as Atom];
    const same =
      Math.abs(a.run.size - b.run.size) < 0.05 * a.run.size &&
      !!a.run.style?.bold === !!b.run.style?.bold &&
      b.box.x > a.box.x - SAME_HANG_EM * a.run.size;
    const tight = rows
      .slice(k + 1, i + 1)
      .every((_, j) => (steps[k + 1 + j] ?? Infinity) * LOOSE_STEP <= pitch);
    if (same && tight) join(i);
  }
}

const xInside = (a: Box, b: Box) => a.x >= b.x - 1 && right(a) <= right(b) + 1;

/**
 * W-130. A heavier rule can part groups of otherwise thinly ruled columns.
 * Require the horizontal borders to meet it from both sides at several levels.
 * A stroke through a word or a divider without populated columns stays out.
 */
function heavierRules(
  paths: Box[],
  horizontal: Box[],
  atoms: Atom[],
  box: Box,
  thin: number[],
): number[] {
  const pieces = paths.filter(
    (p) => p.width > RULE_THICK && p.width <= GROUP_RULE_THICK && p.height > p.width,
  );
  if (!pieces.length) return [];
  const extra = rules(
    pieces,
    (b) => b.x + b.width / 2,
    (b) => b.y,
    bottom,
  )
    .filter(
      ({ at, cover }) =>
        at > box.x + GROUP_RULE_THICK &&
        at < right(box) - GROUP_RULE_THICK &&
        cover >= GROUP_RULE_COVER * box.height &&
        !thin.some((x) => Math.abs(x - at) <= RULE_JOIN),
    )
    .map((r) => r.at)
    .filter((x) => {
      if (atoms.some((a) => a.box.x < x && right(a.box) > x)) return false;
      const left = horizontal.filter((b) => Math.abs(right(b) - x) <= RULE_JOIN);
      const beside = horizontal.filter((b) => Math.abs(b.x - x) <= RULE_JOIN);
      const joints = left.filter((b) => beside.some((p) => Math.abs(p.y - b.y) <= RULE_JOIN));
      return (
        rules(
          joints,
          (b) => b.y,
          (b) => b.x,
          right,
        ).length >= BORDER_PIECES
      );
    });
  if (!extra.length) return [];
  const edges = [box.x, ...thin, ...extra, right(box)].sort((a, b) => a - b);
  for (let i = 1; i < edges.length; i++) {
    const left = edges[i - 1] as number;
    const end = edges[i] as number;
    if (!extra.includes(left) && !extra.includes(end)) continue;
    const inColumn = atoms.filter((a) => a.box.x >= left && right(a.box) <= end);
    if (new Set(inColumn.map((a) => a.line.baseline)).size < TABLE_MIN_ROWS) return [];
  }
  return extra;
}

function gridOf(
  page: PageLines,
  floatId: string,
  box: Box,
  B: number,
  up: Reading,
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
  atoms = raisedMarks(splitFigures(atoms));
  const inside = (p: Box) =>
    p.x < right(box) + 1 &&
    right(p) > box.x - 1 &&
    p.y <= bottom(box) + 2 &&
    bottom(p) >= box.y - 2;
  const paths = (page.paths ?? []).map((p) => p.box).filter(inside);
  // The dots that join the pieces of a border are no lines, but show that it goes on.
  const thin = paths.filter((p) => p.height <= RULE_THICK);
  const horizontal = thin.filter((p) => p.width >= 2);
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
  if (!columnGutters && up.borders !== false && vRules.length && across.length >= BORDER_PIECES) {
    const extra = heavierRules(paths, horizontal, atoms, box, vRules);
    if (extra.length) {
      up.heavier = true;
      for (const p of paths) {
        if (
          p.width > RULE_THICK &&
          p.width <= GROUP_RULE_THICK &&
          p.height > p.width &&
          extra.some((x) => Math.abs(x - p.x - p.width / 2) <= 1)
        )
          vertical.push(p);
      }
      vRules.push(...extra);
      vRules.sort((a, b) => a - b);
    }
  }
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
      let divisions: number[] = [];
      let last = hi;
      for (const b of baselinesOf(below)) {
        const on = below.filter((a) => Math.abs(a.line.baseline - b) <= 0.5 * B);
        const top = Math.min(...on.map((a) => a.box.y));
        if (top - last > 2 * B) break;
        const next = [...body, ...on];
        const seps = gapSeparators(next, box, B);
        const n = seps.length;
        if (n < 1) break;
        if (n < gaps && !divisions.length) {
          // W-1041: a full row may close a gap right at a cell boundary. Require W-2210's
          // divided border to confirm every column, then check later lines against it too.
          if (up.borders === false || columnGutters || vRules.length || on.length <= gaps) break;
          const drawn = drawnColumns(horizontal, next, box, B, seps);
          if (!drawn || drawn.seps.length !== gaps) break;
          const filled = on.map((a) => dividedColumn(a, drawn.seps));
          if (new Set(filled).size !== gaps + 1) break;
          divisions = drawn.seps;
        }
        if (divisions.length && on.some((a) => crossesDivision(a, divisions))) break;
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
    const gaps = vRules.length ? vRules : gapSeparators(framed, box, B);
    const pieces0 = up.borders === false || vRules.length ? undefined : horizontal;
    const gapsIn = (pieces0 && drawnColumns(pieces0, framed, box, B, gaps)?.seps) ?? gaps;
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
      // W-2221: nor are the lines of a sentence before the table, set apart to fill the measure.
      const pre = rowsUp.toReversed().flatMap((on) => on.toSorted((a, b) => a.box.x - b.box.x));
      const said = pre.map((a) => a.run.text).join(" ");
      const sentence =
        rowsUp.length > 1 &&
        words(said) >= HEAD_MAX_WORDS &&
        /[.!?:]$/u.test(said.trim()) &&
        pre.every((a, i) => !i || /^[\p{Ll}\p{P}]/u.test(a.run.text));
      if (rowsUp.length && !sentence) {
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
  const groupLabels = new Set<Atom>();
  const phrases = new Set<Atom>();
  // W-2220: where bold names over a first row with no border under them end.
  let namesEnd: number | undefined;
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
    // W-2039: when no gap is left, a group's label that runs over the columns ("Section A.
    // Biomarkers of exposure") may have closed them all. It is one short phrase alone on its
    // level, starts at the table's left edge, and stands right over a row of two pieces or more.
    if (!seps.length && paired.length < body.length) {
      const stub = Math.min(...atoms.map((a) => a.box.x));
      const levels: Atom[][] = [];
      for (const a of [...body].sort((x, y) => x.run.baseline - y.run.baseline)) {
        const l = levels.at(-1);
        const on = l && a.run.baseline - (l[0] as Atom).run.baseline <= 0.3 * a.run.size;
        if (on) l.push(a);
        else levels.push([a]);
      }
      const several = (l?: Atom[]) => !!l?.some((a) => !alone(a));
      const labels = levels.filter((l, i) => {
        const text = l.map((a) => a.run.text).join(" ");
        return (
          l.every(alone) &&
          several(levels[i + 1]) &&
          Math.min(...l.map((a) => a.box.x)) <= stub + 0.5 * B &&
          words(text) <= GROUP_LABEL_MAX_WORDS &&
          // Not the rest of a wrapped cell ("tion", "(second value)"), nor a sentence or a verse.
          !/^[\p{Ll}(]/u.test(text.trim()) &&
          !/[.!?;,\u0964\u0965\u3002]$/u.test(text.trim()) &&
          !endsCell(levels, i)
        );
      });
      const rows = levels.filter(several).length;
      // Groups have rows: a line over one row alone, time and again, is a wrapped cell's rest.
      const groups = labels.filter((l, i) => {
        const [from, to] = [levels.indexOf(l), labels[i + 1]];
        return levels.slice(from, to && levels.indexOf(to)).filter(several).length >= 2;
      });
      const grouped = labels.length > 0 && 2 * groups.length >= labels.length;
      if (grouped && rows >= TABLE_MIN_ROWS && labels.length < rows) {
        const others = levels.filter((l) => !labels.includes(l)).flat();
        // A narrower gap is a column's when the cells after it start at one left edge, row by row.
        seps = gapSeparators(others, box, B, PAIRED_GUTTER_EM).filter((x) => {
          const after = others.filter((a) => a.box.x > x);
          const edge = Math.min(...after.map((a) => a.box.x));
          const before = others.filter((a) => right(a.box) < x);
          if (edge - Math.max(...before.map((a) => right(a.box))) >= COLUMN_GAP_EM * B) return true;
          const starts = levels.filter(
            (l) =>
              l.some((a) => before.includes(a)) &&
              l.some((a) => after.includes(a) && a.box.x - edge < 0.1 * B),
          );
          return starts.length >= TABLE_MIN_ROWS;
        });
        // Columns the gaps did not part would run their figures together: then no gap holds, and
        // the table stays a picture. So does numbered code: its indents are its structure.
        const column = (a: Atom) => seps.filter((x) => x < a.box.x + a.box.width / 2).length;
        const crowded = levels.filter((l) => {
          if (labels.includes(l)) return false;
          const row = [...l].sort((x, y) => x.box.x - y.box.x);
          return row.some((a, i) => {
            const p = row[i - 1];
            const gap = p ? a.box.x - right(p.box) : 0;
            return !!p && gap >= PAIRED_GUTTER_EM * B && column(p) === column(a);
          });
        }).length;
        const numbered = levels.filter((l) => l.some((a) => /^\d+:$/.test(a.run.text.trim())));
        // Nor is a listing whose wrapped lines open with an arrow a table, and a row of raised
        // stars alone would part them from their figures.
        const wrapped = body.some((a) => /^\s*[\u21a9\u21aa\u21b3\u2937]/u.test(a.run.text));
        const stars = levels.some((l) =>
          l.every((a) => /^[\s*\u2217\u2020\u2021]+$/u.test(a.run.text)),
        );
        // Rows drawn under the last rule would leave the table as a heap of figures.
        const below = notes.some((a) => {
          const next = notes
            .filter((o) => o.box.x > a.box.x && Math.abs(midY(o) - midY(a)) <= 0.3 * a.run.size)
            .sort((x, y) => x.box.x - y.box.x)[0];
          if (!next || next.box.x - right(a.box) < COLUMN_GAP_EM * B) return false;
          return seps.some((x) => x > right(a.box) && x < next.box.x);
        });
        if (4 * crowded > rows || 2 * numbered.length > rows || wrapped || stars || below)
          seps = [];
        if (seps.length) for (const a of labels.flat()) groupLabels.add(a);
      }
    }
    // W-2210: more columns are drawn than the gaps show, or as many as they show without the
    // groups' labels (W-2039); a line alone on its level stands across.
    const shown = groupLabels.size ? seps.slice(1) : seps;
    const drawn = up.borders === false ? undefined : drawnColumns(horizontal, atoms, box, B, shown);
    if (drawn) {
      groupLabels.clear();
      up.drawn = true;
      seps = drawn.seps;
      for (const a of drawn.alone) phrases.add(a);
    }
  }
  const leadLines = (l: Atom[]) => (groupLabels.size ? rowOrder(cellLines(l)) : cellLines(l));
  let recovered = false;
  // W-1650: a wrapped header may hide distinct data columns separated by
  // narrower spaces. Require independent labels across each proposed cut,
  // plus paired data on multiple rows immediately to either side.
  if (!columnGutters && !vRules.length && hRules.length && seps.length >= 1) {
    const oldCount = seps.length;
    // W-2216: the names of the columns stand under the lines of two groups or more, and neither
    // a group's name nor a title alone on its level closes the gaps it runs over.
    const top = hRules[0] as number;
    const groups = ruleChains(thin.filter((p) => Math.abs(p.y + p.height / 2 - top) <= 1))
      .map(boxOf)
      .filter((p) => p.width < 0.6 * box.width);
    const second = hRules[1] ?? -Infinity;
    const grouped = groups.length >= 2 && atoms.some((a) => midY(a) > top && midY(a) < second);
    const firstRule = (grouped ? hRules[1] : top) as number;
    const headers = atoms.filter((a) => midY(a) < firstRule && !(grouped && midY(a) < top));
    const data = atoms.filter((a) => midY(a) > firstRule);
    const onLevel = (a: Atom, b: Atom) =>
      Math.abs(a.run.baseline - b.run.baseline) <= 0.3 * a.run.size;
    const lone = (a: Atom) => {
      const level = data.filter((o) => onLevel(a, o)).sort((o, q) => o.box.x - q.box.x);
      return level.every(
        (o, i) => !i || o.box.x - right((level[i - 1] as Atom).box) < COLUMN_GAP_EM * B,
      );
    };
    const extra = gapSeparators(
      grouped ? atoms.filter((a) => midY(a) > top && !lone(a)) : atoms,
      box,
      B,
      PAIRED_GUTTER_EM,
    );
    const candidates = extra.filter((x) => !seps.some((s) => Math.abs(s - x) < COLUMN_GAP_EM * B));
    const edges = [box.x, ...seps, ...candidates, right(box)].sort((a, b) => a - b);
    for (const x of candidates) {
      const i = edges.indexOf(x);
      const lo = edges[i - 1] as number;
      const hi = edges[i + 1] as number;
      const a = (t: Atom) => t.box.x >= lo && right(t.box) < x;
      const b = (t: Atom) => t.box.x > x && right(t.box) <= hi;
      // W-2216: under groups, a name belongs where its middle is; the rows' own names have none.
      const names = (from: number, to: number) =>
        headers.filter((t) => {
          const middle = t.box.x + t.box.width / 2;
          return middle > from && middle < to;
        });
      const [before, after] = grouped
        ? [names(lo, x), names(x, hi)]
        : [headers.filter(a), headers.filter(b)];
      const byGroup = grouped && groups.some((p) => Math.abs(p.x - x) < B);
      if (!after.length || !(before.length || byGroup)) continue;
      const lhs = data.filter(a);
      const rhs = data.filter(b);
      if (lhs.length < TABLE_MIN_ROWS || rhs.length < TABLE_MIN_ROWS) continue;
      const matched = lhs.filter((t) =>
        rhs.some((u) => Math.abs(t.line.baseline - u.line.baseline) < 0.3 * t.run.size),
      );
      if (new Set(matched.map((t) => t.line.baseline)).size < TABLE_MIN_ROWS) continue;
      const from = Math.max(...[...lhs, ...before].map((t) => right(t.box)));
      const to = Math.min(...[...rhs, ...after].map((t) => t.box.x));
      if (!grouped) seps.push(x);
      else if (from < to) seps.push((from + to) / 2);
    }
    seps.sort((a, b) => a - b);
    recovered = seps.length > oldCount;
    if (grouped && recovered) for (const a of data) if (lone(a)) phrases.add(a);
    // A gap between the body cells may run through a wider column
    // label. Centre it on the whitespace common to header and body if
    // no data cell changes column and all the labels are on one line.
    if (
      recovered &&
      !grouped &&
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
  // W-2216: lines under two groups or more may cover most of the table together: one that stands
  // apart from the others and runs over a gap between columns is under a group still, if the
  // name is no wider than its line.
  const chained = ruleChains(thin);
  const apartFrom = chained.filter(
    (c) =>
      !vRules.length &&
      boxOf(c).width < 0.6 * box.width &&
      chained.some((o) => o !== c && Math.abs((o[0] as Box).y - (c[0] as Box).y) <= 1),
  );
  const acrossAt = (p: Box) => across.some((y) => Math.abs(y - (p.y + p.height / 2)) <= 1);
  const partial = horizontal.filter(
    (p) => p.width < 0.6 * box.width && (!acrossAt(p) || apartFrom.some((c) => c.includes(p))),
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
          Math.min(right(p), right(a.box)) - Math.max(p.x, a.box.x) > 0.5 * a.box.width &&
          (!acrossAt(p) || (a.box.x > p.x - B && right(a.box) < right(p) + B)),
      )
      .sort((p, q) => off(p) - off(q))[0];
  };
  // W-2216: a run of several names over such lines is cut where one line ends and the next starts.
  const named = apartFrom.map(boxOf);
  atoms = atoms.flatMap((a) => {
    if (Math.abs(a.run.baseline - firstBaseline) > 0.3 * a.run.size) return [a];
    const under = named.filter(
      (p) =>
        p.y > a.run.baseline - 1 &&
        p.y < a.run.baseline + 1.2 * a.run.size &&
        Math.min(right(p), right(a.box)) - Math.max(p.x, a.box.x) > B,
    );
    if (under.length < 2) return [a];
    const off = (p: Box, w: Atom) => Math.abs(w.box.x + w.box.width / 2 - p.x - p.width / 2);
    const lineOf = (w: Atom) =>
      under.findIndex((p) => w.box.x > p.x - B && right(w.box) < right(p) + B) + 1 ||
      1 + under.indexOf([...under].sort((p, q) => off(p, w) - off(q, w))[0] as Box);
    const names: Atom[] = [];
    for (const w of splitWords(a)) {
      const last = names.at(-1);
      if (last && lineOf(last) === lineOf(w)) names[names.length - 1] = joinedAtoms(last, w);
      else names.push(w);
    }
    return names;
  });
  const uncut = new Set(atoms);
  atoms = atoms.flatMap((a) =>
    !ruleUnder(a) &&
    !up.drawn &&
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
    // W-2216: a cell beside the level, set off it by less than a line, is centred on its row: signs
    // do not start one there. Nor do dashes alone, the signs of the figures on the line below.
    const held = new Set(level.map((o) => colOf(o.box)));
    const astride = main0.some((o) => {
      const off = Math.abs(o.run.baseline - a.run.baseline);
      return off > 0.3 * a.run.size && off < 0.8 * a.run.size && !held.has(colOf(o.box));
    });
    const bare = level.every((o) => /^[-−–—+]$/u.test(o.run.text.trim()));
    // Nor where one cell, the row's name, between two drawn lines, runs from over its only values to under them.
    const edge = (y: number) => hRules.filter((r) => r < y).length;
    const near = main0.filter((o) => edge(midY(o)) === edge(midY(a)) && !level.includes(o));
    const within =
      near.some((o) => o.run.baseline < a.run.baseline) &&
      near.some((o) => o.run.baseline > a.run.baseline);
    const amidst = within && new Set(near.map((o) => colOf(o.box))).size === 1;
    const cols = new Set<number>();
    for (const o of level) {
      const c = colOf(o.box);
      const first = level.every((x) => colOf(x.box) !== c || x.box.x >= o.box.x);
      // W-1248 (new in WP-CK): a signed figure ("-0.214") starts a cell too.
      // W-2213: also where the sign is a piece of its own, close before its figure.
      const text = o.run.text.trim();
      const next =
        first && /^[-−–+]$/u.test(text)
          ? level.find(
              (x) => x !== o && Math.abs(x.box.x - right(o.box)) <= SIGN_GAP_EM * o.run.size,
            )
          : undefined;
      // W-2391: so do a check mark and a cross, a table's yes and no.
      if (first && /^[-−–+]?[\p{Lu}\p{N}✓-✘]/u.test(text)) cols.add(c);
      else if (up.signs !== false && !astride && !bare && !amidst) {
        const signed = first && next && /^[\p{Lu}\p{N}]/u.test(next.run.text.trim());
        // W-2213: a dash alone in its column stands for a value.
        // Not where it is all that its column holds between two drawn lines, with lines of the other
        // cells over it and under it: it stands in the middle of its cell.
        const dash =
          /^[-−–—]$/u.test(text) &&
          level.every((x) => x === o || colOf(x.box) !== c) &&
          !(within && near.every((x) => colOf(x.box) !== c));
        if (signed || dash) {
          cols.add(c);
          up.signed = true;
        }
      }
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
  // W-2101: the least distance between two neighbouring lines that both start a row.
  const levelsOfAll = lineLevels(main0);
  const rowPitch = Math.min(
    ...levelsOfAll.flatMap((l, i) => {
      const p = levelsOfAll[i - 1];
      return p && startsRow(l.atoms[0] as Atom) && startsRow(p.atoms[0] as Atom) ? [l.y - p.y] : [];
    }),
  );
  const leading = Math.min(
    ...levelsOfAll.slice(1).map((l, i) => l.y - (levelsOfAll[i] as Level).y),
  );
  // Such a distance tells rows apart only where it is more than the leading of a cell's text.
  const apart = (step: number, size: number) =>
    step >= SAME_PITCH * rowPitch &&
    (rowPitch >= LOOSE_STEP * leading || step > OPEN_STEP_EM * size);
  const inColumns = linesInColumns(main0, colOf, seps.length + 1);
  const goingOn = wrappedLines(inColumns, hRules);
  // One row alone is no table: its lines stay rows, and the first of them names no column.
  const oneRow = inColumns.grid.filter((r) => r[0]?.[0] && !goingOn.has(r[0][0])).length < 2;
  const wrapped = oneRow ? new Set<Atom>() : goingOn;
  // W-2143: a unit in brackets alone on the line under a label ("RW uplift" over "(%)") ends the
  // label, where the values between the two rules all stand on the label's line: they are one row.
  const unitUnder = (a: Atom, label: Atom, lo: number, hi: number) => {
    if (!Number.isFinite(lo) || !BRACKETS_ONLY.test(a.line.text.trim())) return false;
    const values = main0.filter((o) => colOf(o.box) > 0 && midY(o) > lo && midY(o) < hi);
    return values.length > 0 && values.every((o) => onLevel(o, label.run.baseline));
  };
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
    // W-2100: lines whose rows are told by their leading, their numbers or their full lines.
    const settled = new Set<Atom>();
    for (let k = 0; k + 1 < edges.length; k++) {
      const lo = edges[k] as number;
      const hi = edges[k + 1] as number;
      const whole = main0.filter((a) => midY(a) > lo && midY(a) < hi);
      const inColumns = linesInColumns(whole, colOf, seps.length + 1);
      const clear = Number.isFinite(lo) ? clearRows(inColumns, colOf, seps.length + 1) : undefined;
      if (clear) {
        for (const l of lineLevels(whole)) for (const a of l.atoms) settled.add(a);
        cuts.push(...clear.slice(1));
        continue;
      }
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
      const under = new Set<Atom>();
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
        const lower = (t: string) => /^\p{Ll}/u.test(t) && !NO_VALUE.test(t);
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
        // W-2102: a full line under text that had ended (its next word would have fitted) is a
        // row of its own, though its cells start in lower case; so is one as far under the line
        // above as the rows are from each other, with a value where that line had none.
        const li = inColumns.levels.findIndex((l) => l.atoms.includes(a));
        const cells = inColumns.grid[li] ?? [];
        const how = cells.map((_, c) => inColumns.breaks(li, c));
        const step = li > 0 ? a.run.baseline - (inColumns.levels[li - 1] as Level).y : 0;
        const above = inColumns.grid[li - 1] ?? [];
        const ended =
          Number.isFinite(lo) &&
          how.includes("free") &&
          !how.includes("hyphen") &&
          ((cells.every((c) => c.length) &&
            !how.includes("on") &&
            2 * how.filter((h) => h === "free").length > cells.length) ||
            // Its label stands under an empty cell, and every value's text above had ended:
            // not the items of a list, nor values about a label centred beside them.
            (!above[0]?.length &&
              !!inColumns.grid[0]?.[0]?.length &&
              !cells.some((c) => LISTED.test(textOf(c))) &&
              how.every((h) => !h || h === "free")));
        if (ended) under.add(a);
        // W-2210: a line alone, a row's distance under text that had ended, is a group's label.
        // W-2101: a bold label alone between two ordinary data rows can start in lower case.
        // The first word must fit above, and the usual spacing test still applies.
        const dataRow = (r: Atom[][]) =>
          !!r[0]?.length &&
          r[0].every((o) => !o.run.style?.bold) &&
          r.slice(1).some((c) => c.length);
        const label =
          how[0] === "free" &&
          !/^[([]/u.test(a.run.text.trim()) &&
          (phrases.has(a) ||
            (!others.length &&
              cells[0]?.every((o) => o.run.style?.bold) &&
              dataRow(above) &&
              dataRow(inColumns.grid[li + 1] ?? [])));
        const fresh =
          ended ||
          (label && apart(step, a.run.size)) ||
          (apart(step, a.run.size) &&
            !how.includes("hyphen") &&
            cells.some((c, k) => k > 0 && c.length && !above[k]?.length));
        const carries =
          !!prev &&
          !complete &&
          !fresh &&
          (lowerHalves.has(a) ||
            wrapped.has(a) ||
            unitUnder(a, prev, lo, hi) ||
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
        if (under.has(b)) {
          const over = inColumns.levels.findLast((l) => l.y < b.run.baseline - 0.3 * b.run.size);
          if (over) cuts.push((over.y + b.run.baseline) / 2 - 0.35 * b.run.size);
          continue;
        }
        // W-2101: a line as far under the one above it as the table's rows are from each other,
        // with nothing between them, begins a row, whichever of its cells are empty.
        if (
          apart(b.run.baseline - a.run.baseline, size) &&
          !/^[([]/u.test(b.run.text.trim()) &&
          !main0.some(
            (o) =>
              o.run.baseline > a.run.baseline + 0.3 * o.run.size &&
              o.run.baseline < b.run.baseline - 0.3 * o.run.size,
          )
        ) {
          cuts.push((midY(a) + midY(b)) / 2);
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
      // W-2039: a group's label is a row of its own, whatever wraps beside or above it.
      const label = groupLabels.has(a) || groupLabels.has(p);
      const goesOn = centred.has(a) || settled.has(a) || !startsRow(a) || held(a) || wrapped.has(a);
      if (!label && goesOn) continue;
      // A raised term above the row's main baseline is part of it.
      if (
        recovered &&
        p.line.runs.some((r) => r.script) &&
        p.run.size < a.run.size &&
        a.run.baseline - p.run.baseline < 0.75 * a.run.size
      )
        continue;
      let cut = (p.run.baseline + a.run.baseline) / 2 - 0.35 * a.run.size;
      // W-130: a cell that starts just above its row and ends in a colon introduces its
      // value below. Keep both together when the neighbouring cells overlap its first line.
      const before = levels[i - 2];
      const overlap = Math.min(bottom(p.box), bottom(a.box)) - Math.max(p.box.y, a.box.y);
      if (
        before &&
        colOf(p.box) > 0 &&
        /:$/u.test(p.run.text.trim()) &&
        overlap > ROW_OVERLAP * Math.min(a.box.height, p.box.height) &&
        !hRules.some((y) => y > before.run.baseline && y < a.run.baseline)
      ) {
        const column = colOf(p.box);
        const k = inColumns.levels.findIndex((l) => l.atoms.includes(p));
        const row = inColumns.grid[k + 1];
        const value = inColumns.grid[k + 2]?.[column]?.[0];
        if (
          inColumns.levels[k]?.atoms.length === 1 &&
          inColumns.levels[k + 1]?.atoms.includes(a) &&
          row?.[0]?.length &&
          !row[column]?.length &&
          value &&
          /^\d/u.test(value.run.text.trim()) &&
          value.run.baseline - p.run.baseline <= OPEN_STEP_EM * p.run.size &&
          !hRules.some((y) => y > a.run.baseline && y < value.run.baseline) &&
          Math.abs(value.box.x - p.box.x) <= SAME_HANG_EM * p.run.size
        )
          cut = (midY(before) + midY(p)) / 2;
      }
      if (!hRules.some((y) => y > p.run.baseline && y < a.run.baseline)) cuts.push(cut);
    }
    // W-2220: a row with borders of its own whose cells all run on from its top is one row.
    const lined = edges.slice(1).map((hi, k) => {
      const lo = edges[k] as number;
      const inside = main0.filter((a) => midY(a) > lo && midY(a) < hi);
      return { lo, hi, at: linesInColumns(inside, colOf, seps.length + 1) };
    });
    const label = (at: CellLines) => textOf(at.grid[0]?.[0]);
    const one = lined.flatMap(({ lo, hi, at }) => {
      const like = lined.filter((o) => o.at !== at && label(o.at) && label(o.at) === label(at));
      const own = ownRow(at, lo === -Infinity && like.length < 2);
      return own ? [{ lo: own[0] ?? lo, hi: own[1] ?? hi }] : [];
    });
    if (up.joins !== false && lined.length >= OWN_BORDERS_MIN && 2 * one.length >= lined.length)
      for (const { lo, hi } of one) {
        const kept = cuts.filter((y) => y <= lo || y >= hi);
        if (kept.length < cuts.length) up.joined = true;
        if (lo > (lined[0]?.lo ?? 0) && hi === lined[0]?.hi) namesEnd = lo;
        cuts.splice(0, cuts.length, ...kept);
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
        .filter((a) => colOf(a.box) === 0 && !lowerHalves.has(a) && !wrapped.has(a))
        .map((a) => near(a.line.baseline)),
    );
    // W-130 (changed in WP-E): or most of the columns start a cell on it (startsRow).
    const lineUp = new Set(
      main
        .filter((a) => startsRow(a) && !held(a) && !wrapped.has(a))
        .map((a) => near(a.line.baseline)),
    );
    const rowOf: number[] = [];
    let r = -1;
    const clear = clearRows(linesInColumns(main, colOf, seps.length + 1), colOf, seps.length + 1);
    for (let i = 0; i < bases.length; i++) {
      const y = bases[i] as number;
      const begins = clear
        ? clear.some((c) => c < y && c > (bases[i - 1] ?? -Infinity))
        : firstCol.has(i) || lineUp.has(i);
      if (i === 0 || begins) r++;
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
  // W-2216: a title alone on its line that runs over several columns belongs to none of them.
  const titles = new Set<Atom>();
  for (const a of atoms) {
    if (titles.has(a)) continue;
    const level = atoms
      .filter((o) => Math.abs(o.run.baseline - a.run.baseline) <= 0.3 * a.run.size)
      .sort((p, q) => p.box.x - q.box.x);
    const whole = boxOf(level.map((o) => o.box));
    const phrase = level.every(
      (o, i) => i === 0 || o.box.x - right((level[i - 1] as Atom).box) < COLUMN_GAP_EM * B,
    );
    if (phrase && seps.some((x) => whole.x < x - 1 && right(whole) > x + 1))
      for (const o of level) titles.add(o);
  }
  const extent: Array<[number, number]> = Array.from({ length: cols }, () => [Infinity, -Infinity]);
  for (const a of atoms) {
    if (bandOf(a) === 0 || groupLabels.has(a) || phrases.has(a)) continue;
    if (titles.has(a)) continue;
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
  joinWrappedNames(cells, horizontal, groupLabels);
  if (!vRules.length && !hRules.length && cols >= 3) joinCentredTail(cells, B);
  // W-1043 (new in WP-BA): a first row whose every cell runs on into the cell under it (its
  // first line set level with it, at its left edge, centre or right edge, starting in lower
  // case or after a hyphen) is the top line of cells wrapped over two lines: the head's "Groups
  // (mean ± SD," over "lives)", "Type of" over "relation". It joins the row under it; as a row
  // of its own it was a header of fragments over the real one, written in the body. Not over a
  // rule between them, a rule under one of its words (a group heading), or a word across a
  // column gap (a heading spanning columns).
  let cutHead = false;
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
    // W-2105: a name in the first row that cannot end there ("Level of", "Demographic param-", an
    // open bracket) goes on in the second row, when that one is set apart from the third.
    const between = (up: Atom[], down: Atom[]) => {
      const from = Math.max(...up.map((a) => a.run.baseline));
      const to = Math.min(...down.map((a) => a.run.baseline));
      return { step: to - from, ruled: horizontal.some((p) => p.y > from && p.y < to) };
    };
    const main = cells.slice(0, 3).map((row) => row.flat().filter((a) => !a.run.script));
    const [m0, m1, m2] = main as [Atom[], Atom[], Atom[]];
    const unended =
      m0.length > 0 &&
      m1.length > 0 &&
      m2.length > 0 &&
      !m0.some(across0) &&
      !m1.some(across0) &&
      !between(m0, m1).ruled &&
      !r0.some((c) => AMOUNT_ALONE.test(text(c))) &&
      filled.some(([up, down]) =>
        // A note's number may stand before the rest of a cut word.
        [down, down.filter((a) => !a.run.script)].some(
          (as) => as.length > 0 && goesOnBelow(text(up), text(as)),
        ),
      );
    const after = unended ? between(m1, m2) : undefined;
    const joined =
      after !== undefined &&
      (after.ruled ||
        (m0.every(bold) && m1.every(bold) && !m2.every(bold)) ||
        after.step >= LOOSE_STEP * between(m0, m1).step);
    cutHead = unended && !joined;
    if (wraps || (units && !divided) || joined) {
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
  // W-2210: a heading over a part of the columns that the one above it stands over ("Yes" and "No"
  // under a question) is a row of its own.
  // W-2216: names of columns that stand over the drawn borders, one over each column, head it.
  // Where they do not, the borders do not show which name is whose.
  let namesOver = false;
  if (up.drawn && 2 * over.length > cols) {
    const y = over
      .map((a) => a.run.baseline)
      .map((v) =>
        over.filter((a) => Math.abs(a.run.baseline - v) <= (a.run.script ? 1 : 0.3) * a.run.size),
      )
      .sort((p, q) => q.length - p.length)[0] as Atom[];
    // The other lines of those names: over or under one of them, a line's step away.
    const inside = (a: Atom) => !seps.some((x) => a.box.x < x - 1 && right(a.box) > x + 1);
    for (const a of over) {
      const step = (o: Atom) => Math.abs(o.run.baseline - a.run.baseline);
      const near = y.filter((o) => step(o) <= OPEN_STEP_EM * a.run.size);
      const alone = over.filter((o) => step(o) <= 0.3 * a.run.size).length === 1;
      if (y.includes(a) || !inside(a) || alone) continue;
      if (near.some((o) => colOf(o.box) === colOf(a.box))) y.push(a);
    }
    const names = Array.from({ length: cols }, (_, c) => y.filter((a) => colOf(a.box) === c));
    const filled = names.filter((c) => c.length);
    const fits = y.every(inside);
    if (fits && 2 * filled.length > cols) {
      namesOver = true;
      over.splice(0, over.length, ...over.filter((a) => !y.includes(a)));
      atoms.push(...y);
      cells.unshift(names);
    } else if (y.some((a) => /\p{N}/u.test(a.run.text)) || filled.length >= 2) return undefined;
  }
  const reach =
    up.drawn && !namesOver
      ? headReach((cells[0] as Atom[][]).flat(), box, B, seps, vertical)
      : undefined;
  let levels = false;
  if (reach?.size) {
    const own = (cells[0] as Atom[][]).flat().filter((a) => !a.run.script);
    const inner = own.filter((a) =>
      own.some((o) => {
        const [wide, part] = [reach.get(o), reach.get(a) ?? [colOf(a.box), colOf(a.box)]];
        if (!wide || o.line.baseline > a.line.baseline - 0.3 * a.run.size) return false;
        const within = (part[0] as number) >= wide[0] && (part[1] as number) <= wide[1];
        return within && (part[1] as number) - (part[0] as number) < wide[1] - wide[0];
      }),
    );
    if (inner.length) {
      levels = true;
      const y = Math.min(...inner.map((a) => a.line.baseline)) - 0.3 * B;
      const split = (top: boolean) =>
        (cells[0] as Atom[][]).map((c) => c.filter((a) => a.line.baseline < y === top));
      cells.splice(0, 1, split(true), split(false));
      const low = own.filter((a) => a.line.baseline >= y);
      for (const [a, range] of headReach(low, box, B, seps, vertical)) reach.set(a, range);
      // One word in the middle of each equal part of the columns stands over that part.
      const edges = [box.x, ...seps, right(box)] as number[];
      for (const [i, j] of new Map([...reach.values()].map((v) => [v.join(), v])).values()) {
        const mid = (a: Atom) => a.box.x + a.box.width / 2;
        const parts = low
          .filter((a) => mid(a) > (edges[i] as number) && mid(a) < (edges[j + 1] as number))
          .sort((a, b) => mid(a) - mid(b));
        const wide = (j - i + 1) / parts.length;
        if (parts.length < 2 || wide < 2 || !Number.isInteger(wide)) continue;
        const shares = parts.map((_, k): [number, number] => [
          i + k * wide,
          i + (k + 1) * wide - 1,
        ]);
        const centred = parts.every((a, k) => {
          const [f, t] = shares[k] as [number, number];
          return (
            Math.abs(((edges[f] as number) + (edges[t + 1] as number)) / 2 - mid(a)) <= 0.5 * B
          );
        });
        if (centred)
          for (const [k, a] of parts.entries()) reach.set(a, shares[k] as [number, number]);
      }
    }
  }
  const figuresRow = (row: Atom[][]) => {
    const values = row.slice(1).filter((c) => c.length);
    const figures = values.filter((c) => {
      const texts = c.filter((a) => !a.run.script).map((a) => a.run.text.trim());
      const value = (t: string) => HEAD_VALUE.test(t) || NO_VALUE.test(t);
      return texts.every(value) && !texts.every((t) => YEARS.test(t));
    });
    return (
      (row[0] ?? []).some((a) => /\p{L}/u.test(a.run.text)) && 2 * figures.length > values.length
    );
  };
  // W-2216: names of columns and the first row of figures under them with no rule between are two
  // rows: the row's own name stands under every name of a column.
  const stub0 = cells[0]?.[0] ?? [];
  if (up.drawn && stub0.length) {
    const top = Math.min(...stub0.map((a) => a.box.y));
    const part = (up0: boolean) =>
      (cells[0] as Atom[][]).map((c) => c.filter((a) => midY(a) < top === up0));
    const [names, row] = [part(true), part(false)];
    if (names.filter((c) => c.length).length >= 2 && figuresRow(row))
      cells.splice(0, 1, names, row);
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
    if (first && all.every((a) => phrases.has(a))) return true;
    return (
      !vRules.length &&
      !!first &&
      (all.every((a) => groupLabels.has(a)) ||
        words(all.map((a) => a.run.text).join(" ")) < HEAD_MAX_WORDS) &&
      all.every(
        (a, i) =>
          Math.abs(a.run.baseline - first.run.baseline) <= 0.3 * a.run.size &&
          (i === 0 || a.box.x - right((all[i - 1] as Atom).box) < COLUMN_GAP_EM * B),
      )
    );
  };
  if (
    atoms.some(
      (a) =>
        crosses(a) &&
        (rowIndex.get(a) ?? 0) > 0 &&
        !reach?.has(a) &&
        !titleRow(rowIndex.get(a) ?? 0),
    )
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
  // W-2216: rows over the rule with no name of their own are headings, however many.
  const unnamed =
    !!(up.drawn || up.signed) &&
    headRows <= MOST_HEADS &&
    cells.slice(0, headRows).every((row) => !row[0]?.length);
  let head = headRows >= 1 && (headRows <= 3 || unnamed) ? headRows : 1;
  // A border drawn a cell at a time is drawn under every row: the first one ends the header
  // only when the rows over it are set apart (bolder than the body). In a table carried over
  // from the page before, it ends the first row of data, cut over several baselines.
  if (head > 1 && headEnd !== undefined && at(headEnd).every((w) => w.drawn)) {
    const boldShare = (as: Atom[]) =>
      as.length ? as.filter((a) => a.run.style?.bold).length / as.length : 0;
    const over = atoms.filter((a) => midY(a) < headEnd);
    const under = atoms.filter((a) => midY(a) > headEnd);
    // W-2211: or when the corner over the rows' names is empty and the rows under it are bordered
    // one by one: the borders do not cut one row over several baselines. Nor do they when the
    // headings stand over parts of one another.
    const singles = full.filter((y, i) => {
      const next = full[i + 1] ?? Infinity;
      const held = under.filter((a) => midY(a) > y && midY(a) < next);
      return new Set(held.map((a) => rowIndex.get(a))).size === 1;
    }).length;
    const corner =
      !(cells[0]?.[0] ?? []).length && (levels || (singles >= 3 && 2 * singles > full.length));
    if (!corner && !unnamed && boldShare(over) < boldShare(under) + 0.5) head = 1;
    // W-2216: a row with a name and figures of its own is one of the body. W-2219: so is one with a
    // name that is not bold as the names over all its cells are, or with dates in columns that hold dates below.
    else {
      const bold = cells.map((row) => boldShare(row.flat()));
      const dates = (row: Atom[][] | undefined) =>
        new Set(row?.flatMap((c, i) => (i && c[0] && DAY.test(textOfCell(c)) ? [i] : [])));
      const below = cells.map((row) => dates(row));
      const first = cells.findIndex((row, i) => {
        if (!i || figuresRow(row)) return i > 0;
        if (!(row[0] ?? []).some((a) => /\p{L}/u.test(a.run.text))) return false;
        const again = [...dates(row)].filter((c) => below.slice(head).some((d) => d.has(c)));
        const named = row.every((c, k) => !k || !c.length || cells[i - 1]?.[k]?.length);
        return (named && (bold[i - 1] ?? 0) >= (bold[i] ?? 0) + 0.5) || again.length > 1;
      });
      if (first > 0) head = Math.min(head, first);
    }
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
  if (namesEnd !== undefined) {
    const end = namesEnd;
    const names = cells.filter((row) => row.flat().some((a) => midY(a) < end)).length;
    head = Math.min(head, Math.max(1, names));
  }
  // W-2344: a row of measured figures alone, over another such row, names no column.
  const measured = (row: Atom[][] | undefined) => {
    const texts = (row ?? []).map((c) => c.map((a) => a.run.text).join("")).filter((t) => t.trim());
    return texts.length >= 2 && texts.every((t) => MEASURED.test(t.replace(/\s/g, "")));
  };
  if (cells.slice(0, head + 1).every(measured)) head = 0;
  // W-2105: a first line of cells that go on for more rows, none set apart, names no column.
  if (cutHead) head = 0;
  // W-2221: a first row whose name starts with the words that later rows' names start with, and
  // another cell of it too, is one of the rows: the table has no names of columns.
  const starts = (c: Atom[]) => {
    const y = Math.min(...c.map((a) => a.run.baseline));
    return textOfCell(c.filter((a) => a.run.baseline <= y + 0.3 * a.run.size)).trim();
  };
  const again = (cells[0] ?? []).map((c, i) => {
    const said = c.length ? starts(c) : "";
    if ((said.match(/\p{L}/gu) ?? []).length < 3 || c.every((a) => a.run.style?.bold)) return 0;
    return cells.slice(1).filter((row) => row[i]?.length && starts(row[i]) === said).length;
  });
  const same = (row: Atom[][]) =>
    row.every((c, i) => textOfCell(c) === textOfCell(cells[0]?.[i] ?? []));
  if (
    head === 1 &&
    (again[0] ?? 0) > 1 &&
    again.slice(1).some((n) => n > 0) &&
    !cells.slice(1).some(same)
  )
    head = 0;
  // W-2216: nor the first row under the drawn borders, when the names stand over them.
  if (up.drawn && 2 * over.length > cols) head = namesOver ? 1 : 0;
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
  if (vRules.length && !columnGutters && !namesOver)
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
            return (
              under.length > 0 &&
              !under.some((a) => /\p{L}/u.test(a.run.text) && !NO_VALUE.test(a.run.text.trim()))
            );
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
    if (r !== 0 && !titleRow(r) && !(r < head && reach?.has(a))) continue;
    const under = r === 0 ? ruleUnder(a) : undefined;
    const phrase = r > 0 && phrases.has(a) ? a.line.box : a.box;
    const x0 = under ? under.x : phrase.x;
    const x1 = under ? right(under) : right(phrase);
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
    const drawnReach = r < Math.max(head, 1) && !under ? reach?.get(a) : undefined;
    if (drawnReach) {
      // W-2216: a name over some of the columns never takes in the rows' own names as well: the
      // border between them was not drawn at its height.
      const left = drawnReach[0] === 0 && drawnReach[1] < cols - 1 && from > 0;
      [from, to] = [left ? from : drawnReach[0], drawnReach[1]];
    }
    // W-1763: a head wider than the short cells under it runs past their dividing line, yet the
    // next column has a head of its own on its row, a column's gap away: it spans only its own.
    if (!under && !drawnReach && to > from && uncut.has(a)) {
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
  // W-2345: a heading cut at the columns' lines gave each piece a reach of its own, and the row
  // more columns than the table. Pieces that read on, a word space apart, are one heading over all
  // their columns; a reach ends where another heading starts.
  const oneHeading = (atoms: Atom[]) => {
    const sorted = [...atoms].sort((a, b) => a.box.x - b.box.x);
    let end = sorted[0] ? right(sorted[0].box) : 0;
    return sorted.every((a) => {
      const near = a.box.x - end <= WORD_GAP_EM * a.run.size;
      end = Math.max(end, right(a.box));
      return near;
    });
  };
  for (const [r, reaches] of spans.entries()) {
    const row = cells[r] as Atom[][];
    for (let c = 0; c < cols; c++) {
      let end = c + (reaches[c] ?? 1);
      if (end <= c + 1) continue;
      for (let k = c + 1; k < end; k++) {
        const joined = [...(row[c] as Atom[]), ...(row[k] as Atom[])];
        if (row[k]?.length && !oneHeading(joined)) {
          end = k;
          break;
        }
        end = Math.max(end, k + (reaches[k] ?? 0));
        row[c] = joined;
        row[k] = [];
        reaches[k] = 0;
      }
      reaches[c] = Math.min(end, cols) - c;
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
  // W-2039: a group's label is one cell across the table, though a wide space parts its words.
  cells.forEach((row, r) => {
    const label = row.flat();
    if (r === 0 || !label.length || !label.every((a) => groupLabels.has(a))) return;
    const inOrder = label.sort((a, b) => a.box.x - b.box.x);
    // Short cells close together look like a phrase: a piece set as its column's cells are is a
    // cell.
    const edges = (a: Atom) => [a.box.x, a.box.x + a.box.width / 2, right(a.box)];
    const inColumn = inOrder.slice(1).some((a) => {
      const column = atoms.filter((o) => !groupLabels.has(o) && colOf(o.box) === colOf(a.box));
      return edges(a).some(
        (x, i) => column.filter((o) => Math.abs((edges(o)[i] as number) - x) < 0.1 * B).length >= 2,
      );
    });
    if (inColumn) return;
    cells[r] = row.map((_, c) => (c ? [] : inOrder));
    spans[r] = row.map((_, c) => (c ? 0 : cols));
  });
  // W-2142: a "label" whose words run on in small letters in the first cell under it, in a table
  // whose other rows begin with none, is that cell's first line, not a group's name.
  const small = (r: number) => /^\p{Ll}/u.test(cellText(cells[r]?.[0] ?? []));
  const isLabel = (r: number) => (spans[r]?.[0] ?? 1) >= cols && r > 0;
  for (let r = groupLabels.size ? cells.length - 2 : 0; r > 0; r--) {
    const label = cells[r]?.[0] ?? [];
    const under = cells[r + 1] as Atom[][];
    if (!isLabel(r) || isLabel(r + 1) || !small(r + 1)) continue;
    if (!label.every((a) => groupLabels.has(a)) || /[:.]$/u.test(cellText(label))) continue;
    if (cells.some((_, k) => k !== r + 1 && small(k))) continue;
    under[0] = [...label, ...(under[0] ?? [])];
    cells.splice(r, 1);
    spans.splice(r, 1);
  }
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
    // W-2213: where the first column only names groups, the labels stand in the next one, and
    // the rows over them leave both empty.
    const corner = cells[0]?.findIndex((_, c) => cells.slice(0, k).some((r) => r[c]?.length)) ?? 0;
    const labelled = cells.slice(k).filter((r) => r.slice(0, corner).some((c) => c.length)).length;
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
  // W-2216: a name alone in the middle of the headings' first row, with a name for each column
  // under it, stands over them all; the lines of the heading beside it are one cell.
  if (up.drawn && head && cols > 3) {
    const top = cells[0] as Atom[][];
    const filled = (r: number) => (cells[r] ?? []).flatMap((c, i) => (c.length ? [i] : []));
    const [c = 0, more] = filled(0).filter((i) => i > 0);
    let k = 1;
    while (filled(k).join() === "0") k++;
    const lettered = (i: number) => (cells[k]?.[i] ?? []).some((a) => /\p{L}/u.test(a.run.text));
    const each =
      filled(k).filter((i) => i > 0 && lettered(i)).length === cols - 1 &&
      cells.slice(k + 1, k + 3).some(figuresRow);
    if (each && more === undefined && c > 1 && c < cols - 1 && spans[0]?.[c] === 1) {
      cells[0] = top.map((_, i) =>
        i ? (i === 1 ? (top[c] as Atom[]) : []) : cells.slice(0, k).flatMap((row) => row[0] ?? []),
      );
      spans[0] = top.map((_, i) => (i ? (i === 1 ? cols - 1 : 0) : 1));
      cells.splice(1, k - 1);
      spans.splice(1, k - 1);
      head = 2;
    }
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
  // W-2104: a first row of values like those under it names no column.
  // W-2106: nor is one under the headings a second row of them.
  const from = cells.slice(Math.max(0, head - 1));
  if (
    head > 0 &&
    !rtl &&
    spans[head - 1]?.every((n) => n === 1) &&
    !setApart(from, page, horizontal)
  )
    if (rowOfValues(from.map((row) => row.map(cellText)))) head--;
  // W-2157: nor does a first row told whole from its wrapped lines, as nothing sets it apart.
  if (
    head === 1 &&
    !rtl &&
    (oneRow ? cells.flat(2) : (cells[0]?.flat() ?? [])).some((a) => goingOn.has(a)) &&
    // With one row under it, a rule between the two says nothing.
    !(cells.length === 2
      ? setApart([...cells, cells[1] as Atom[][]], page, [])
      : setApart(cells, page, horizontal)) &&
    !namesOverRowsOfFigures(cells.map((row) => row.map(cellText)))
  )
    head = 0;
  // W-2156: figures right under a full row of names are the first row of data.
  if (
    head > 1 &&
    !rtl &&
    [head - 2, head - 1].every((r) => spans[r]?.every((n) => n === 1)) &&
    valuesUnderNames(cells.slice(head - 2))
  )
    head--;
  // W-2159: names right under the first line of headings, over figures, are headings too.
  if (head > 0 && !rtl) head += namesOverFigures(cells, spans, head);
  if (
    head > 0 &&
    !rtl &&
    cells.length > head + 1 &&
    numbersColumns(
      cells.slice(0, head + 1).map((r) => r.map(cellText)),
      spans,
      head,
    )
  )
    head++;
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
  // W-2107: a column without a name whose one cell goes on from the text before it is the end of
  // that line, set off by a wide space.
  for (let c = seps.length; !rtl && !vRules.length && c > 0; c--) {
    const filled = cells.filter((r) => r[c]?.length);
    const [end, before] = [filled[0]?.[c] ?? [], filled[0]?.[c - 1] ?? []];
    const y = Math.min(...end.map((a) => a.run.baseline));
    const last = before
      .filter((a) => onLevel(a, y))
      .toSorted((a, b) => right(a.box) - right(b.box));
    if (
      filled.length !== 1 ||
      filled[0] === cells[0] ||
      cells.length < 4 ||
      spans.some((n) => n[c] !== 1 || n[c - 1] !== 1) ||
      !end.every((a) => onLevel(a, y)) ||
      !/\p{L}.*,$/u.test(last.map((a) => a.run.text.trim()).join(" "))
    )
      continue;
    before.push(...end);
    for (const r of cells) r.splice(c, 1);
    for (const n of spans) n.splice(c, 1);
    seps.splice(c - 1, 1);
  }
  // A spaced label in a total row can cross the former column dividers. Only join
  // it where those rules stop above the row and the rule beside the amount continues.
  const tail = cells.at(-1);
  const widths = spans.at(-1);
  if (
    !rtl &&
    !columnGutters &&
    tail &&
    widths &&
    !widths.some((n) => n !== 1) &&
    vRules.length === tail.length - 1
  ) {
    const value = tail.findLastIndex((c) => c.length > 0);
    const label = tail.slice(0, value).flat();
    if (
      value >= TOTAL_MIN_COLUMNS &&
      label.length >= TOTAL_MIN_CHARS &&
      label.every(
        (a) =>
          /^\p{Script=Han}$/u.test(a.run.text.trim()) &&
          onLevel(a, (label[0] as Atom).run.baseline),
      ) &&
      /^\d[\d,.]*$/u.test(cellText(tail[value] ?? []))
    ) {
      const y = midY(label[0] as Atom);
      const border = vRules[value - 1] as number;
      const middle = ((label[0] as Atom).box.x + right((label.at(-1) as Atom).box)) / 2;
      const crosses = (x: number) =>
        vertical.some((v) => Math.abs(v.x - x) < RULE_JOIN && v.y < y && bottom(v) > y);
      if (
        Math.abs(middle - (box.x + border) / 2) < B &&
        crosses(border) &&
        !vRules.slice(0, value - 1).some(crosses)
      ) {
        tail[0] = label;
        widths[0] = value;
        widths.fill(0, 1, value);
      }
    }
  }
  if (head > 0 && !shareHeads(cells, spans, head)) return undefined;
  return {
    head,
    ...(page.images?.length ? { columns: seps } : {}),
    ...(notes.length ? { notes: cellLines(notes) } : {}),
    ...(lead.length || over.length ? { lead: leadLines([...over, ...lead]) } : {}),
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

/**
 * W-2354: every name in the last row of headings stands over the column it names. A name may not
 * stand over the values of a column it does not reach, nor may one cell hold two names, a wide
 * space apart, over the values of two columns. In such a row each name goes to the column it stands
 * over most, when that gives each column one name. False when it does not: the table is read wrong.
 */
function shareHeads(cells: Atom[][][], spans: number[][], head: number): boolean {
  const row = cells[head - 1];
  const reaches = spans[head - 1];
  if (!row || !reaches) return true;
  // W-2357: a form's column that repeats the number its lines begin with holds no values.
  const textOf = (cell?: Atom[]) =>
    (cell ?? [])
      .map((a) => a.run.text)
      .join("")
      .trim();
  const numbersLines = (c: number) => {
    const given = cells.slice(head).filter((r) => textOf(r[c]));
    const same = given.filter((r) => {
      const [, own] = /^(\d{1,3})(?!\d)/.exec(textOf(r[0])) ?? [];
      return own !== undefined && own === textOf(r[c]);
    });
    return c > 0 && same.length >= 3 && same.length >= 0.5 * given.length;
  };
  const values = row.map((_, c) => {
    if (numbersLines(c)) return undefined;
    const held = cells.slice(head).flatMap((r, k) => (spans[head + k]?.[c] === 1 ? r[c] : []));
    return held?.length ? boxOf(held.map((a) => (a as Atom).box)) : undefined;
  });
  /** The names of a cell: pieces more than a word space from one another. */
  const namesIn = (cell: Atom[]) => {
    const names: Atom[][] = [];
    let end = -Infinity;
    for (const a of cell.toSorted((p, q) => p.box.x - q.box.x)) {
      if (a.box.x - end > WORD_GAP_EM * a.run.size) names.push([]);
      names.at(-1)?.push(a);
      end = Math.max(end, right(a.box));
    }
    return names;
  };
  const columnOf = (name: Atom[]) => {
    const b = boxOf(name.map((a) => a.box));
    let [best, most] = [-1, 0];
    values.forEach((v, c) => {
      const over = v ? Math.min(right(v), right(b)) - Math.max(v.x, b.x) : 0;
      if (v && over > most && over >= 0.5 * Math.min(v.width, b.width)) [best, most] = [c, over];
    });
    return best;
  };
  const names = row.flatMap((cell, c) =>
    namesIn(cell).map((name) => ({ name, cell: c, at: columnOf(name) })),
  );
  const wrong = names.some(
    (n) =>
      n.at >= 0 &&
      (n.at < n.cell ||
        n.at >= n.cell + (reaches[n.cell] ?? 1) ||
        names.some((o) => o.cell === n.cell && o.at >= 0 && o.at !== n.at)),
  );
  // A name cut at a cell's edge ("Mean | reduction") is one name: the row's pieces, whichever cell
  // they were put in, come first.
  const whole = namesIn(row.flat()).map((name) => ({ name, at: columnOf(name) }));
  const one = (list: typeof whole) =>
    list.length === row.length && row.every((_, c) => list.some((n) => n.at === c));
  const shared = [whole, names].find(one);
  if (!wrong && !(shared === whole && names.length > row.length)) return true;
  if (!shared) return false;
  row.forEach((_, c) => {
    row[c] = shared.find((n) => n.at === c)?.name ?? [];
    reaches[c] = 1;
  });
  return true;
}

/** W-2105: a cell that is one amount with its thousands marked, "14,038": a value, not a name. */
const AMOUNT_ALONE = /^[^\p{L}\d]*\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?[^\p{L}\d]*$/u;

/** W-2105: a small word that no name of a column ends in. */
const JOINING_WORD = /(?:^|\s)(?:of|and|the|for|or|to|with|&)$/u;

/** W-2105: `up` cannot end where it does: it ends in a small word, a cut word or a bracket closed below. */
const goesOnBelow = (up: string, down: string): boolean =>
  JOINING_WORD.test(up) ||
  (/\p{L}[-\u2010]$/u.test(up) && /^\p{Ll}/u.test(down)) ||
  (/[([][^)\]]*$/u.test(up) && /^[^([]*[)\]]/u.test(down));

/** W-2155: the heading rows of a table already made, told from the rest as in W-2104. */
export function firstRowsApart(grid: TableGrid, page: PageLines): boolean {
  const atoms = grid.rows.map((row) =>
    row.map((c) => c.lines.flatMap((line) => line.runs.map((run) => ({ run, line, box: run })))),
  );
  const head = Math.max(grid.head, 1);
  const rows = [atoms.slice(0, head).flat(), ...atoms.slice(head)];
  if (rows.length < 2) return true;
  // With one row under them, a rule between the two says nothing.
  if (rows.length === 2) return setApart([...rows, rows[1] as Atom[][]], page, []);
  const rules = (page.paths ?? []).map((p) => p.box);
  return setApart(
    rows,
    page,
    rules.filter((p) => p.height <= RULE_THICK && p.width >= 2),
  );
}

/**
 * W-2220: where the one row starts and ends that the lines between two borders are, its edges
 * where they are not the borders: each column's lines go on from the first line at one step, and
 * two columns or more end two lines before the longest. The rows of a group under one border end
 * together, or have figures of their own to the end. Bold headings right over the first row, and
 * a group's label right under the last, are rows of their own.
 */
function ownRow(at: CellLines, top: boolean): [number?, number?] | undefined {
  let from = 0;
  let to = at.levels.length;
  const bold = (l: Level) => l.atoms.every((a) => a.run.style?.bold);
  if (top) {
    while (from < to && bold(at.levels[from] as Level)) from++;
    if (from === to) from = 0;
    // Else nothing tells the names of the columns from the first row under them.
    const how = (at.grid[from + 1] ?? []).map((_, c) => at.breaks(from + 1, c)).filter((h) => h);
    if (!from && how.length > 1 && how.every((h) => h === "free")) return undefined;
  }
  const end = at.grid[to - 1] ?? [];
  if (
    to - from > 2 &&
    end[0]?.length &&
    !end.slice(1).some((c) => c.length) &&
    /^\p{Lu}/u.test(textOf(end[0])) &&
    at.breaks(to - 1, 0) === "free"
  )
    to--;
  const between = (i: number) => {
    const [p, q] = [at.levels[i - 1], at.levels[i]];
    return p && q ? (p.y + q.y) / 2 - 0.35 * (q.atoms[0]?.run.size ?? 0) : undefined;
  };
  const columns = (at.grid[0] ?? []).flatMap((_, c) => {
    const held = at.levels.slice(from, to).flatMap((l, i) => {
      const cell = at.grid[from + i]?.[c] ?? [];
      return cell.length ? [{ i, y: l.y, text: textOf(cell) }] : [];
    });
    return held.length ? [{ c, held }] : [];
  });
  const most = Math.max(...columns.map((o) => o.held.length));
  if (columns.length < 3 || most < 3) return undefined;
  const size = at.levels[from]?.atoms[0]?.run.size ?? 0;
  const start = at.levels[from]?.y ?? 0;
  // W-2220: a one-line name centred beside wrapped text is itself a short cell.
  // Its neighbours still have to start at the top. Counts stacked beside a shared
  // label can describe separate rows, so require text running on across a line break.
  const stub = columns[0];
  const name = stub?.held[0];
  const endY = at.levels[to - 1]?.y ?? start;
  const centred =
    stub?.c === 0 &&
    stub.held.length === 1 &&
    name &&
    /\p{L}/u.test(name.text) &&
    Math.abs(name.y - (start + endY) / 2) <= 0.5 * size &&
    columns.slice(1).some(({ c, held }) =>
      held.slice(1).some(({ i }) => {
        const how = at.breaks(from + i, c);
        return how === "on" || how === "hyphen";
      }),
    );
  if (columns.some((o) => !(centred && o === stub) && (o.held[0]?.y ?? 0) - start > 0.5 * size))
    return undefined;
  const steps = columns.flatMap((o) => o.held.slice(1).map((l, k) => l.y - (o.held[k]?.y ?? 0)));
  const step = Math.min(...steps);
  // One cell may leave a line blank.
  const wide = steps.filter((d) => d > ONE_LEADING * step);
  if (wide.length > 1 || wide.some((d) => d > 2 * ONE_LEADING * step)) return undefined;
  const short = columns.filter(
    (o) => (o.c > 0 || o.held.length > 2 || centred) && o.held.length <= most - 2,
  );
  const last = Math.max(...short.map((o) => o.held.at(-1)?.i ?? 0));
  const figure = columns.some((o) => o.held.some((l) => l.i > last && FIGURE_ONLY.test(l.text)));
  if (short.length < 2 || figure) return undefined;
  return [from ? between(from) : undefined, to < at.levels.length ? between(to) : undefined];
}

/** W-2104: a first row told from the rest by its weight, its ground, or a rule under it alone. */
function setApart(cells: Atom[][][], page: PageLines, rules: Box[]): boolean {
  const rows = cells.slice(0, 3).map((r) => r.flat().filter((a) => !a.run.script));
  const [first, second, third] = rows as [Atom[], Atom[] | undefined, Atom[] | undefined];
  if (!first.length || !second?.length || !third?.length) return true;
  const bold = (as: Atom[]) => as.filter((a) => a.run.style?.bold).length / as.length;
  if (bold(first) >= bold(cells.slice(1).flat(2)) + 0.5) return true;
  const ruled = (up: Atom[], down: Atom[]) => {
    const from = Math.max(...up.map((a) => a.run.baseline));
    const to = Math.min(...down.map((a) => a.run.baseline));
    return rules.some((r) => r.y > from && r.y < to);
  };
  if (ruled(first, second) && !ruled(second, third)) return true;
  const grounds = (page.paths ?? []).filter((p) => p.fill && p.box.height > 3).map((p) => p.box);
  const on = (as: Atom[]) =>
    as.filter((a) =>
      grounds.some(
        (g) =>
          g.y <= midY(a) &&
          bottom(g) >= midY(a) &&
          g.x <= a.box.x + 1 &&
          right(g) >= right(a.box) - 1,
      ),
    ).length / as.length;
  // Not every other row of a striped table.
  return on(first) >= Math.max(on(second), on(third)) + 0.5;
}

/**
 * W-2104: the first row holds values, not the names of the columns: figures of the same kind as
 * those under them (with decimals, per cent, money, whole), and no word stands over a column of
 * figures. Figures can name columns too: years, a count, steps of a scale ("0.1", "0.5", "0.9").
 * So they must also be no such row: they go up and down, or are of several kinds, or one is too
 * exact for a step (MEASURED_DIGITS digits), or the row's own label is a figure like those below.
 */
function rowOfValues(rows: string[][]): boolean {
  const kindOf = (t: string) => {
    const m =
      /^[-−–+]?\s?([$€£])?\s?(?:\d[\d,]*)?(\.\d+)?(?:\s?[-–]\s?\d[\d,.]*)?\s?(%|[kmMB]\b)?[*†‡]*$/u.exec(
        t,
      );
    if (!m || !/\d/u.test(t) || /^(?:19|20)\d\d$/u.test(t)) return undefined;
    return m[1] ? "money" : m[3] ? "share" : m[2] ? "decimal" : "whole";
  };
  const isFigure = (t: string) => /^[-−–+<>≤≥~([$€£]*\s?\.?\d[\d.,\s]*[%)\]]*[*†‡]*$/u.test(t);
  const isStep = (t: string) => /^\d[\d.,\s%–-]*$/u.test(t);
  const first = rows[0] as string[];
  const under = (c: number) => rows.slice(1).flatMap((r) => (r[c] ? [r[c] as string] : []));
  const most = (c: number, ok: (t: string) => boolean) => {
    const all = under(c);
    return all.length > 0 && 2 * all.filter(ok).length > all.length;
  };
  const values: { t: string; kind: string }[] = [];
  for (let c = 1; c < first.length; c++) {
    const t = first[c] as string;
    if (/\p{L}{2}/u.test(t) && most(c, isFigure)) return false;
    const kind = kindOf(t);
    if (!kind) {
      if (/\d/u.test(t) && isFigure(t)) return false;
      continue;
    }
    // A column of decimals may hold whole numbers too.
    const like = (u: string) => {
      const k = kindOf(u);
      return k === kind || (kind === "decimal" && k === "whole");
    };
    const mixed = kind === "whole" && most(c, (u) => kindOf(u) === "decimal");
    if (mixed && first.some((o) => kindOf(o) === "decimal")) continue;
    if (!most(c, like) || !under(c).some((u) => kindOf(u) === kind)) return false;
    values.push({ t, kind });
  }
  if (!values.length) return false;
  const label = first[0] as string;
  // An empty corner over the rows' labels, then figures alone: the top of a chart.
  if (!label && values.length === first.length - 1) return false;
  const amounts = values.map((v) => Number(v.t.replace(/[^\d.]/gu, "")));
  const steps = amounts.slice(1).map((n, i) => n - (amounts[i] as number));
  const measured = values.some(
    ({ t, kind }) =>
      (kind !== "whole" || t.includes(",")) &&
      t.replace(/[^\d]/gu, "").replace(/^0+|0+$/gu, "").length >= MEASURED_DIGITS,
  );
  return (
    measured ||
    values.length === 1 ||
    new Set(values.map((v) => v.kind)).size > 1 ||
    !(steps.every((d) => d > 0) || steps.every((d) => d < 0)) ||
    (isStep(label) && most(0, isStep) && new Set(steps).size > 1)
  );
}

/** W-2159: a cell of figures alone, one or several ("48,4 44,0", "$ 131.00", "<0.001"). */
const FIGURES =
  /^(?=.*\d)[\d\s.,:'%$\u20ac\u00a3<>=\u2264\u2265()[\]*\u2020+\-\u2010-\u2015\u2212]+$/u;
/** W-2159: a name with a decimal figure run into its end ("per run (USD) 0.663"). */
const NAME_AND_VALUE = /\p{L}.*\s[-\u2212]?\d+\s?[.,]\s?\d+\s*%?$/u;
/**
 * W-2157: the first row names columns of figures: most cells under it are bare figures, and it has
 * none but years. A name may hold a number ("Last 3 months").
 */
function namesOverRowsOfFigures(rows: string[][]): boolean {
  const bare = (t: string) => /\d/u.test(t) && !/\p{L}/u.test(t);
  const years = (t: string) => /^(?:19|20)\d\d(?:\D+(?:(?:19|20)?\d\d))*$/u.test(t);
  const cellsOf = (r: string[]) => r.slice(1).filter(Boolean);
  const names = cellsOf(rows[0] ?? []);
  const under = rows.slice(1).flatMap(cellsOf);
  return (
    names.length >= 2 &&
    names.every((t) => !bare(t) || years(t)) &&
    2 * under.filter(bare).length > under.length
  );
}

/** W-2159: what a cell without a figure says ("n.a.", "ref."). */
const NO_FIGURE =
  /^\(?(?:n\.?\s?[adrs]\.?|n\/[adr]|nil|none|ref(?:\.|erence|erent)?|omitted)\)?$/iu;

/**
 * W-2142: whether row `head` holds the columns' numbers, "(1)", "(2)", "(3)", one over each column
 * after the first, under headings that say the same over two columns or more ("All", "All"):
 * only the numbers then tell the columns apart.
 */
function numbersColumns(rows: string[][], spans: number[][], head: number): boolean {
  if (spans[head]?.some((n) => n !== 1)) return false;
  const [first, ...numbers] = rows[head] ?? [];
  if (first || numbers.length < 2 || !numbers.every((t, i) => t === `(${i + 1})`)) return false;
  const names = numbers.map((_, c) =>
    rows
      .slice(0, head)
      .map((row, r) => {
        let from = c + 1;
        while (from > 0 && spans[r]?.[from] === 0) from--;
        return row[from] ?? "";
      })
      .join("\n"),
  );
  return new Set(names).size < names.length;
}

/**
 * W-2159: how many rows under the `head` rows of headings hold names over columns of figures, and
 * no figure. Read as data, they left the columns with the name of their group alone, or none.
 */
function namesOverFigures(cells: Atom[][][], spans: number[][], head: number): number {
  const text = cells.map((r) =>
    r.map((c) =>
      c
        .map((a) => a.run.text)
        .join(" ")
        .trim(),
    ),
  );
  let end = head;
  while (end < text.length && !(text[end] as string[]).some((t, c) => c > 0 && FIGURES.test(t)))
    end++;
  // A label of the rows under it is no heading.
  while (end > head && !(text[end - 1] as string[]).some((t, c) => c > 0 && t)) end--;
  // Nor is the start of one, after the headings, that has nothing over the figures.
  const overFigures = (r: string[]) =>
    r.some((t, c) => c > 0 && t && text.slice(end).some((b) => FIGURES.test(b[c] ?? "")));
  while (end > head + 1 && !overFigures(text[end - 1] as string[])) end--;
  const rows = text.slice(head, end);
  const below = text.slice(end);
  if (!rows.length || end > HEAD_MAX_ROWS + 1 || below.length < 2) return 0;
  // Names with a value of the first row run into them can't be told from it.
  if (rows.flat().filter((t) => NAME_AND_VALUE.test(t)).length >= 2) return 0;
  const figures = (rows[0] as string[]).flatMap((_, c) => {
    const under = below.map((r) => r[c] ?? "").filter(Boolean);
    return c > 0 &&
      under.length >= 2 &&
      4 * under.filter((t) => FIGURES.test(t)).length >= 3 * under.length
      ? [c]
      : [];
  });
  const letter = (t: string | undefined) => /[\p{L}%]/u.test(t ?? "");
  const own = figures.filter((c) => rows.some((r) => letter(r[c]) && !NO_FIGURE.test(r[c] ?? "")));
  const named = (c: number) =>
    text.slice(0, head).some((r, i) => letter(r[c]) && spans[i]?.[c] === 1);
  if (own.length < 2 || !figures.every((c) => own.includes(c) || named(c))) return 0;
  // A part further down that gives its columns other names: these would stand over its values.
  const renamed = below.some((r) => {
    const words = own.map((c) => r[c] ?? "").filter(Boolean);
    return (
      words.length >= 2 &&
      2 * words.length >= own.length &&
      words.every((t) => /\p{L}/u.test(t) && !NO_FIGURE.test(t) && !NAME_AND_VALUE.test(t)) &&
      new Set(words).size === words.length
    );
  });
  if (renamed) return 0;
  // Under a full row of names it is one more only when it names no row, or alone fills the corner
  // they leave empty, or is as bold as they are.
  const bold = (as: Atom[]) => as.filter((a) => a.run.style?.bold).length / (as.length || 1);
  const apart =
    !rows[0]?.[0] ||
    (rows.length === 1 && !text.slice(0, head).some((r) => r[0])) ||
    bold(cells.slice(head, end).flat(2)) >= bold(cells.slice(end).flat(2)) + 0.5;
  return apart || !figures.every(named) ? rows.length : 0;
}

/**
 * W-2156: `rows` start with a name for every column (the first may have none). A row under it,
 * no bolder than the rest, that holds figures of the same kind as those below, is data: the
 * columns have their names already. Not when it numbers the columns ("1", "2", "3").
 */
function valuesUnderNames(rows: Atom[][][]): boolean {
  const text = rows.map((r) =>
    r.map((c) =>
      c
        .map((a) => a.run.text)
        .join(" ")
        .trim(),
    ),
  );
  const [names, row, ...below] = text as [string[], string[], ...string[][]];
  if (!below.length || names.length < 3) return false;
  if (!names.slice(1).every((t) => /\p{L}/u.test(t))) return false;
  const bold = (as: Atom[]) => as.filter((a) => a.run.style?.bold).length / (as.length || 1);
  if (bold((rows[1] as Atom[][]).flat()) >= bold(rows.slice(2).flat(2)) + 0.5) return false;
  const kind = (t: string) =>
    /^(?:19|20)\d\d$/u.test(t) ||
    !/^[-\u2212\u2013+$\u20ac\u00a3<>\u2264\u2265]*\s?[\d.,\u201a]*\d\s?%?$/u.test(t)
      ? undefined
      : t.endsWith("%")
        ? "share"
        : "number";
  const figures = row.flatMap((t, c) => {
    const k = c > 0 ? kind(t) : undefined;
    const under = below.map((r) => r[c] ?? "").filter(Boolean);
    return k && under.length && 2 * under.filter((u) => kind(u) === k).length > under.length
      ? [{ t, c }]
      : [];
  });
  // A word over a column of figures is one more line of its name.
  const named = row.some((t, c) => {
    const under = below.map((r) => r[c] ?? "").filter(Boolean);
    return (
      c > 0 && /\p{L}/u.test(t) && under.length > 0 && 2 * under.filter(kind).length > under.length
    );
  });
  return figures.length > 0 && !named && !figures.every(({ t, c }) => Number(t) === c + 1);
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

/** Two pieces of one run as one piece again. */
function joinedAtoms(a: Atom, b: Atom): Atom {
  const x = Math.min(a.box.x, b.box.x);
  const width = Math.max(right(a.box), right(b.box)) - x;
  const text = `${a.run.text} ${b.run.text}`;
  return { line: a.line, run: { ...a.run, text, x, width }, box: { ...a.box, x, width } };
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

const MARKS_ONLY = /^[*∗⁎⋆†‡]+$/u;
/** How far a mark stands from the end of its figure, and over its baseline, in ems of the figure. */
const MARK_GAP_EM = 0.15;
const MARK_RAISE_EM = 0.7;

/**
 * W-2217: stars or daggers on a line of their own, raised over the end of a figure they touch,
 * are the figure's mark: they go on its line as a raised term, and start no row above it.
 */
function raisedMarks(atoms: Atom[]): Atom[] {
  return atoms.map((a) => {
    if (a.run.script || a.line.dir === "rtl") return a;
    // W-2217: a square or cube on a separate line can fill a blank count in the row above.
    const power = /^[23]$/u.test(a.line.text.trim());
    if (!power && !MARKS_ONLY.test(a.line.text.replace(/\s/gu, ""))) return a;
    const host = atoms.find((o) => {
      const up = o.run.baseline - a.run.baseline;
      return (
        o.line !== a.line &&
        !o.run.script &&
        (power
          ? a.run.size < SUPSUB_SIZE_RATIO * o.run.size &&
            up >= SUP_RAISE_EM * o.run.size &&
            /^\d+(?:[.,]\d+)?\s*\p{L}+$/u.test(o.run.text.trim())
          : /[\d%)\]]$/u.test(o.run.text.trim())) &&
        Math.abs(a.box.x - right(o.box)) <= MARK_GAP_EM * o.run.size &&
        up > 0.1 * o.run.size &&
        up <= MARK_RAISE_EM * o.run.size
      );
    });
    return host ? { ...a, line: host.line, run: { ...a.run, script: "sup" as const } } : a;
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

/** W-2039: a line nearer to the one above it, at its left edge, than to the row below ends a cell. */
function endsCell(levels: Atom[][], i: number): boolean {
  const at = (l?: Atom[]) => l?.[0]?.run.baseline ?? Number.NaN;
  const own = levels[i] ?? [];
  const x = Math.min(...own.map((a) => a.box.x));
  const size = own[0]?.run.size ?? 0;
  const above = levels[i - 1]?.some((a) => Math.abs(a.box.x - x) < 0.1 * size);
  const [up, down] = [at(own) - at(levels[i - 1]), at(levels[i + 1]) - at(own)];
  return !!above && up < down - 0.1 * size;
}

/** W-2039: lines row by row, each row from its left: two cells of one row may stand a little apart. */
function rowOrder(lines: Line[]): Line[] {
  const rows: Line[][] = [];
  for (const l of lines) {
    const top = rows.at(-1)?.[0];
    if (top && l.baseline - top.baseline <= 0.3 * l.size) rows.at(-1)?.push(l);
    else rows.push([l]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.box.x - b.box.x));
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
