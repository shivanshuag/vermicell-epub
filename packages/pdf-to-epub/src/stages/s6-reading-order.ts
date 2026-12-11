// S6 Reading order and columns (W-23…W-25), per page, after furniture removal. We sort by
// position rather than trusting drawing order, find column gutters from a coverage count of the
// page's rows, and read full-width bands top to bottom with the columns between them.

import {
  BASELINE_TOL,
  COLUMN_CROSS_FACTOR,
  COLUMN_GRID_ENOUGH_PAGES,
  COLUMN_GRID_MIN_FRACTION,
  COLUMN_GRID_MIN_PAGES,
  COLUMN_GRID_TOL_EM,
  COLUMN_MIN_CHARS_PER_ROW,
  COLUMN_MIN_GUTTER_EM,
  COLUMN_MIN_ROWS,
  COLUMN_MIN_SHARE,
  COLUMN_NARROW_GUTTER_EM,
  ROW_OVERLAP,
} from "../constants.ts";
import { dominantProfile } from "../script/registry.ts";
import type { Box, FloatRegion, Line, LineRun, PageLayout, PageLines, Region } from "../types.ts";
import { lineText } from "./s2-characters.ts";
import { outsideBoxes, pieceMetrics, pullQuotes, sideBoxes } from "./s6-boxes.ts";

/** Blank space between rows, in line pitches, that starts a new block (our W-23 extension). */
const STRIP_GAP_LP = 1.5;
/** W-320 (WP-O): a column is ordered again on its own when it has this many times COLUMN_MIN_ROWS lines. */
const NESTED_MIN_ROWS = 2;
/** W-560 (WP-AB): how many times a column is ordered again inside the one it came from. */
const NESTED_MAX_DEPTH = 2;
/** W-117 (WP-H2): the share of a page's lines that start at its text's left edge, at least. */
const TEXT_LEFT_SHARE = 0.1;
/**
 * W-23 (WP-H2): a narrow gutter with no grid stands when at most this share of the lines on
 * its smaller side share a baseline with a line on the other side (two text streams).
 */
const OWN_PITCH_MAX_ALIGNED = 0.5;
/** W-24 (WP-C): two sides whose own line pitches differ by more than this share are two streams. */
const SIDE_PITCH_DIFF = 0.1;
/** W-25 (WP-C): a partly spanning line has column text beside it within this distance. */
const BESIDE_SPAN_EM = 1;
/** W-117 (round A): a line this wide (× the text width) is page-wide and may cross a gutter. */
const GRID_PAGE_WIDE = 0.8;
/** W-117 (round A): with n gutters, a line under this × text width / (n + 1) is column-wide. */
const GRID_MULTI_WIDE = 1.5;
/** W-117 (round A): the share of rows that may cross a page's only grid gutter. */
const GRID_SOLO_CROSS = 0.3;
/** W-521 (WP-Z): a run goes through a gutter when it reaches this far past each side (em). */
const THROUGH_EM = 1;
/** W-521: a line this share of its column's width, or more, is the column's own line. */
const COLUMN_LINE_SHARE = 0.5;
/** W-520 (WP-Z): a side block has a line beside at least this share of the column's rows. */
const SIDE_BLOCK_ROWS = 0.7;
/** W-520: a side block's line ends run on into a lower-case line at least this often… */
const SIDE_RUN_ON_MIN = 2;
/** W-520: …and at this share of its line pairs, at least. */
const SIDE_RUN_ON_SHARE = 0.5;
/** W-520: a text that ends a sentence or a clause (a stop, colon or semicolon, closing marks). */
const SENTENCE_END_TEXT = /[.!?:;…]["'”’»)\]]*$/u;
/** W-520: a run-on line ends in a letter, or a comma or hyphen after one. */
const RUN_ON_END = /\p{L}[,\-‐–]?$/u;
/** W-520: a line of running text holds at least this many words of two letters or more. */
const PROSE_WORDS = 2;
/** W-520: a line with a gap of an em or more between its runs holds cells, not running text. */
const cells = (l: Line, em: number) =>
  l.runs.some((r, i) => {
    const next = l.runs[i + 1];
    return next !== undefined && next.x - (r.x + r.width) >= em;
  });
/** W-520: a text with PROSE_WORDS words or more (code, cells and glosses have fewer). */
const prose = (t: string) =>
  (t.match(/(?:^|\s)\p{L}\p{L}+[,;:.!?’”"')]*(?=\s|$)/gu)?.length ?? 0) >= PROSE_WORDS;
/** W-482: a word at a gap's edge has two letters in a row (not a number or a lone symbol). */
const WORD_EDGE = /\p{L}{2}/u;
/** W-23 (WP-C): a narrow gap is flush on a side when its text ends or starts this close (em). */
const FLUSH_TOL_EM = 0.5;
// W-422 (WP-T): a line this many times the page's size is display type (a title in pieces).
const SPAN_CHAIN_SIZE = 1.3;
// W-422: a piece this close (× its size) to a spanning piece of the title spans with it.
const SPAN_CHAIN_GAP = 0.5;
/** W-23 (WP-R): CJK and full-width punctuation ending a text (a cell's own blank follows). */
const FULL_WIDTH_PUNCT = /[\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]$/u;
/** W-23 (WP-C): the share of a side's rows that must meet a narrow gap flush. */
const FLUSH_SHARE = 0.6;
/** W-23 (WP-F2): a ragged side of a narrow gap ends within this distance of it (em). */
const RAGGED_TOL_EM = 2.5;
/**
 * W-67 (WP-T3): the share of a column's lines, at least, that end in a page-number list after a
 * comma ("Darwin, 12, 45–47"). An entry turned over onto a second line leaves about half.
 */
const INDEX_COLUMN_SHARE = 0.4;
/** W-67: a line that ends in a page-number list after a comma. */
export const INDEX_ENTRY_END = /,\s*\d+(?:\s*[–-]\s*\d+)?(?:,\s*\d+(?:\s*[–-]\s*\d+)?)*\.?$/u;
/**
 * W-844 (WP-AP): a line of an index entry whose page numbers turn over, so it ends in the list's
 * comma ("aquisição 11, 12, 16," / "40, 41, 42,"). An index that runs long lists counts these
 * as its own lines too: they were half of one two-column index, below INDEX_COLUMN_SHARE.
 */
export const INDEX_TURNOVER_END =
  /(?:^|,\s*|[\p{L})]\s+)\d+(?:\s*[–-]\s*\d+)?(?:,\s*\d+(?:\s*[–-]\s*\d+)?)*,$/u;

export interface ReadingOrderOptions {
  /** W-117: the book-wide column grid (`columnGrid`), for narrow gutters and mixed pages. */
  grid?: ColumnGrid;
  /** W-67 (WP-T3): the page is in the book's back third, where index pages sit. */
  back?: boolean;
  /** W-320 (WP-O): the lines are one column of the page, ordered again on their own. */
  nested?: boolean;
}

/** A column gutter: the blank x range between two columns, and its middle (the boundary). */
export interface Gutter {
  mid: number;
  left: number;
  right: number;
  /** W-117 (WP-H2), grid gutters only: the middle's distance from its pages' text left edge. */
  fromText?: number;
}

/** W-117: gutters that recur at the same x on several pages of the book. */
export interface ColumnGrid {
  gutters: Gutter[];
  /** Pages that showed each gutter on their own, and pages with enough rows to show one. */
  pages: number[];
  eligible: number;
}

/** W-23…W-26: one page's body lines (furniture skipped) as regions in reading order. */
export function orderPage(page: PageLines, options: ReadingOrderOptions = {}): PageLayout {
  const layout = withSideBoxes(page, options);
  for (const r of layout.regions) r.lines = captionsWhole(r.lines, page.floats ?? []);
  return layout;
}

/**
 * W-170 (WP-M): a tinted or framed box of prose with page text beside it is read as a block of
 * its own. The page is ordered without the boxes' lines (so the columns beside a pull quote
 * keep their gutter and flow whole), each box is ordered on its own (a two-column box reads
 * each column top to bottom), and each box goes in after the region it interrupts, at the
 * first paragraph break there after the box's top, else after the region.
 */
function withSideBoxes(page: PageLines, options: ReadingOrderOptions): PageLayout {
  const body = page.lines.filter((l) => !l.furniture && l.text !== "");
  if (!body.length) return orderRegions(page, options);
  const em = medianSize(body);
  const framed = sideBoxes(page, em);
  // W-381 (WP-R2): pull quotes in display type with no box, the text wrapped round them.
  const all = options.nested ? framed : [...framed, ...pullQuotes(page, em, framed)];
  if (!all.length) return orderRegions(page, options);
  // A box with no page text beside it is one only when it holds columns of its own (a
  // two-column reference box in a one-column flow), and only on a page that reads as one
  // column without it: across a two-column page it is a band, read in place.
  const ownOrder = new Map(
    all.map((sb) => [
      sb,
      orderRegions({ ...page, lines: sb.lines, floats: [] }, { back: options.back }),
    ]),
  );
  let boxes = all.filter((sb) => sb.beside || (ownOrder.get(sb)?.columns ?? 1) > 1);
  if (!boxes.length) return orderRegions(page, options);
  let layout = orderRegions({ ...page, lines: outsideBoxes(page.lines, boxes) }, options);
  if (layout.columns > 1 && boxes.some((sb) => !sb.beside)) {
    boxes = boxes.filter((sb) => sb.beside);
    if (!boxes.length) return orderRegions(page, options);
    layout = orderRegions({ ...page, lines: outsideBoxes(page.lines, boxes) }, options);
  }
  // A box is set into the page's columns, not the columns into the box: every gutter of the
  // whole page that no box sits over must still part the page's text without the boxes. Boxes
  // that are the cells of a page-wide grid (a flow chart of framed steps in four columns)
  // leave the columns between them short of lines, and the gutters move.
  if (layout.columns > 1) {
    const whole = orderRegions(page, options);
    const tol = COLUMN_MIN_GUTTER_EM * em;
    // W-1244 (WP-CC): a gutter that is only a box's margin beside the page text is no column.
    const outside = outsideBoxes(page.lines, boxes).filter((l) => !l.furniture && l.text !== "");
    const kept = whole.gutters.every(
      (g) =>
        boxes.some((sb) => sb.box.x < g && g < sb.box.x + sb.box.width) ||
        boxes.some((sb) => besideGap(sb.box, outside, g, tol)) ||
        layout.gutters.some((h) => Math.abs(h - g) <= tol),
    );
    if (!kept) return whole;
  }
  const rtl = pageRtl(body);
  const regions = layout.regions;
  type Insert = { at: number; split?: number; box: Box; regions: Region[] };
  const inserts: Insert[] = [];
  for (const sb of boxes) {
    const own = ownOrder.get(sb)?.regions ?? [];
    if (!own.length) continue;
    const b = sb.box;
    const beside = (l: Line) => {
      const cy = l.box.y + l.box.height / 2;
      return (
        cy > b.y &&
        cy < b.y + b.height &&
        (l.box.x + l.box.width <= b.x || l.box.x >= b.x + b.width)
      );
    };
    let at = -1;
    regions.forEach((r, i) => {
      if (r.lines.some(beside)) at = i;
    });
    if (at < 0)
      regions.forEach((r, i) => {
        if (r.box.y < b.y) at = i;
      });
    // The first paragraph break in that region after the box's top; else the first one in the
    // regions read after it (the paragraph the box interrupts runs on into the next column);
    // else the last one before the box, the box going before the paragraph it interrupts.
    // Only with no break on the page does it go after the region.
    const breaks = (i: number) => {
      const lines = regions[i]?.lines ?? [];
      const out: number[] = [];
      for (let j = 1; j < lines.length; j++)
        if (paragraphBreak(lines[j - 1] as Line, lines[j] as Line)) out.push(j);
      return out;
    };
    let place: { at: number; split?: number } = { at };
    const here = breaks(at).find((j) => ((regions[at] as Region).lines[j] as Line).box.y >= b.y);
    if (here !== undefined) place = { at, split: here };
    else {
      let found = false;
      for (let i = at + 1; i < regions.length && !found; i++) {
        const j = breaks(i)[0];
        if (j !== undefined) {
          place = { at: i, split: j };
          found = true;
        }
      }
      for (let i = at; i >= 0 && !found; i--) {
        const j = breaks(i)
          .filter((k) => i < at || ((regions[i] as Region).lines[k] as Line).box.y < b.y)
          .pop();
        if (j !== undefined) {
          place = { at: i, split: j };
          found = true;
        }
      }
    }
    inserts.push({ ...place, box: b, regions: own });
  }
  if (!inserts.length) return layout;
  // Boxes at the same place read in rows (top to bottom), each row from the reading side.
  const rowOrder = (a: Insert, c: Insert) => {
    const sameRow = a.box.y < c.box.y + c.box.height && c.box.y < a.box.y + a.box.height;
    if (!sameRow) return a.box.y - c.box.y;
    return rtl ? c.box.x - a.box.x : a.box.x - c.box.x;
  };
  // Each piece of the page's own order keeps its band; each box is a band of its own.
  const out: Array<{ r: Region; key: string }> = [];
  const place = (at: number, cut: boolean) => {
    const here = inserts
      .filter((x) => x.at === at && (x.split !== undefined) === cut)
      .sort(rowOrder);
    for (const x of here) {
      const key = `box${inserts.indexOf(x)}`;
      for (const r of x.regions) out.push({ r, key });
    }
  };
  place(-1, false);
  regions.forEach((r, i) => {
    const key = `page${r.band}`;
    const cuts = inserts.filter((x) => x.at === i && x.split !== undefined);
    if (!cuts.length) out.push({ r, key });
    else {
      const k = Math.min(...cuts.map((x) => x.split as number));
      out.push({ r: region(r.pageIndex, r.kind, r.band, r.column, r.lines.slice(0, k)), key });
      place(i, true);
      out.push({
        r: region(r.pageIndex, r.kind, r.band, r.column, r.lines.slice(k)),
        key: `${key}+`,
      });
    }
    place(i, false);
  });
  let band = -1;
  let last: string | undefined;
  layout.regions = out.map(({ r, key }) => {
    if (key !== last) band++;
    last = key;
    return { ...r, band };
  });
  return layout;
}

/**
 * W-1244: a gutter `g` of the whole page (ordered with its boxes) that is only the blank between
 * a box and the page text beside it, on the box's rows: from the edge of the nearest text on
 * one side of the box to the box itself (within `tol`), where that side's column runs past `g`
 * off the box's rows (the median far edge of its own lines there, which start, or end, where
 * most lines beside the box do). Such a gap is the box's margin, not a column boundary: the text
 * beside a pull quote or a box set into a column is that column's short lines, and the gutter
 * goes when the box is taken out. A column that stays clear of `g` above and below the box is
 * a column of its own, and its gutter stands.
 */
function besideGap(box: Box, lines: Line[], g: number, tol: number): boolean {
  const on = (l: Line) => {
    const cy = l.box.y + l.box.height / 2;
    return cy > box.y && cy < box.y + box.height;
  };
  const rows = lines.filter(on);
  const off = lines.filter((l) => !on(l));
  const right = (l: Line) => l.box.x + l.box.width;
  const lefts = rows.filter((l) => right(l) <= box.x);
  const rights = rows.filter((l) => l.box.x >= box.x + box.width);
  if (lefts.length >= COLUMN_MIN_ROWS) {
    const edge = Math.max(...lefts.map(right));
    const start = mid(lefts.map((l) => l.box.x));
    const own = off.filter((l) => Math.abs(l.box.x - start) <= tol).map(right);
    if (g >= edge - tol && g <= box.x + tol && runsPast(own, (e) => e > g + tol)) return true;
  }
  if (rights.length >= COLUMN_MIN_ROWS) {
    const edge = Math.min(...rights.map((l) => l.box.x));
    const end = mid(rights.map(right));
    const own = off.filter((l) => Math.abs(right(l) - end) <= tol).map((l) => l.box.x);
    if (g >= box.x + box.width - tol && g <= edge + tol && runsPast(own, (e) => e < g - tol))
      return true;
  }
  return false;
}

/** W-1244: at least `COLUMN_MIN_ROWS` edges, and their median passes the test. */
function runsPast(edges: number[], past: (e: number) => boolean): boolean {
  return edges.length >= COLUMN_MIN_ROWS && past(mid(edges));
}

function mid(v: number[]): number {
  return [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] as number;
}

/**
 * W-25 (changed in WP-M, W-171): a page reads its columns from the right when most of its
 * letters are in a script that runs right to left (the script profile's direction, W-144).
 * Lines of figures (a chart's axis, a table's numbers) have no letters and no say: counted as
 * lines, they made a Hebrew page of charts read its columns from the left.
 */
function pageRtl(lines: Line[]): boolean {
  return dominantProfile(lines.map((l) => l.text).join(" ")).direction === "rtl";
}

/**
 * W-320 (WP-O): a column of the page that holds columns of its own (a side column of key
 * points beside a two-column article under a full-width title and deck; a two-column article
 * beside a full-height first column, its foot a full-width biography box) is read with them.
 * The page's own strips miss it: the full-height column bridges every blank row, so the strip
 * with the inner gutter is never set apart, and the inner columns' lines, sharing baselines,
 * come out woven row by row. Each column region of a multi-column page is ordered again on its
 * own lines (its own strips and gutters, under the same W-23/W-24 tests); one that finds
 * columns is replaced by its own regions, read in their order within the page's band.
 */
function orderRegions(page: PageLines, options: ReadingOrderOptions, depth = 0): PageLayout {
  const layout = orderFlat(page, options);
  if (layout.columns < 2) return layout;
  const out: Region[] = [];
  let nested = false;
  let inner = layout.columns;
  const columns = new Map<number, number>();
  for (const r of layout.regions) {
    let parts = [r];
    if (r.kind === "column" && r.lines.length >= NESTED_MIN_ROWS * COLUMN_MIN_ROWS) {
      // W-560 (a) (WP-AB): a column found inside a column is ordered again in turn (a caption
      // beside the right-hand page's last column on a two-page spread).
      const own = { ...page, lines: r.lines };
      const sub =
        depth + 1 < NESTED_MAX_DEPTH
          ? orderRegions(own, { back: options.back, nested: true }, depth + 1)
          : orderFlat(own, { back: options.back, nested: true });
      if (sub.columns > 1 && sub.regions.length > 1) {
        parts = sub.regions;
        nested = true;
        layout.gutters.push(...sub.gutters);
        inner = Math.max(inner, layout.columns - 1 + sub.columns);
      }
    }
    for (const p of parts) {
      const column = columns.get(r.band) ?? 0;
      columns.set(r.band, column + 1);
      out.push({ ...p, kind: r.kind, band: r.band, column });
    }
  }
  if (!nested) return layout;
  layout.regions = out;
  layout.gutters.sort((a, b) => a - b);
  layout.columns = inner;
  return layout;
}

function orderFlat(page: PageLines, options: ReadingOrderOptions): PageLayout {
  const lines = page.lines.filter((l) => !l.furniture && l.text !== "");
  const layout: PageLayout = {
    pageIndex: page.index,
    regions: [],
    columns: 1,
    gutters: [],
  };
  if (lines.length === 0) return layout;

  const em = medianSize(lines);
  const rtl = pageRtl(lines);
  const grid = options.grid;
  const floats = page.floats ?? [];
  const back = options.back === true;
  const gutters = detect(lines, em, grid, floats, back);
  // Our extension of W-23: a table or a long caption across the top of a two-column page can
  // cover the gutter in more than COLUMN_CROSS_FACTOR of the rows. When the page as a whole has
  // no gutter, look again in each block of rows set apart by blank space, and read a block
  // without one as a full-width band. (Changed in WP-C) When it has gutters, a block that keeps
  // them all and finds more (three columns of references above a two-column abstract) is read
  // with its own; the other blocks keep the page's.
  // W-521 (WP-Z): with gutters, a run of rows that cross them is a block of its own.
  const strips = gutters.length
    ? splitStrips(lines).flatMap((strip) => crossingRuns(strip, gutters, em))
    : splitStrips(lines);
  let found = strips.map((strip) => detect(strip, em, grid, floats, back));
  if (gutters.length > 0) {
    const finer = (f: Gutter[]) =>
      f.length > gutters.length &&
      gutters.every((g) => f.some((h) => h.left < g.right && g.left < h.right));
    // W-423 (WP-T): a block whose lines run through the page's gutters in more than
    // COLUMN_CROSS_FACTOR of its rows, and that finds gutters of its own, keeps its own (two
    // columns of prose over three of references: the references' gutters cut every prose line).
    const crossedIn = (strip: Line[]) => {
      const rows = groupRows(strip);
      const through = rows.filter((row) =>
        row.some((l) => gutters.some((g) => l.runs.some((r) => intrudes(r, g, em)))),
      ).length;
      return through > Math.max(1, Math.round(COLUMN_CROSS_FACTOR * rows.length));
    };
    const own = (f: Gutter[], i: number) => f.length > 0 && crossedIn(strips[i] as Line[]);
    if (strips.length < 2 || !found.some((f, i) => finer(f) || own(f, i))) {
      layout.gutters = gutters.map((g) => g.mid);
      layout.columns = gutters.length + 1;
      layout.regions = regionsFor(page.index, lines, gutters, em, rtl, floats);
      return layout;
    }
    found = found.map((f, i) => (finer(f) || own(f, i) ? f : gutters));
  }
  if (!found.some((g) => g.length > 0)) {
    layout.regions = regionsFor(page.index, lines, [], em, rtl, floats);
    return layout;
  }
  // W-320: inside a column, blocks next to each other that part at the same gutters are one
  // run of columns (rows the inner columns share a baseline on were built as one wide line,
  // and split the column into blocks at every such row).
  if (options.nested)
    for (let i = strips.length - 1; i > 0; i--) {
      const a = found[i - 1] as Gutter[];
      const b = found[i] as Gutter[];
      const same =
        a.length > 0 &&
        a.length === b.length &&
        a.every((g, k) => {
          const h = b[k] as Gutter;
          return Math.max(g.left, h.left) < Math.min(g.right, h.right);
        });
      if (!same) continue;
      const left = (k: number) => Math.max((a[k] as Gutter).left, (b[k] as Gutter).left);
      const right = (k: number) => Math.min((a[k] as Gutter).right, (b[k] as Gutter).right);
      found.splice(
        i - 1,
        2,
        a.map((_, k) => ({ left: left(k), right: right(k), mid: (left(k) + right(k)) / 2 })),
      );
      strips.splice(i - 1, 2, [...(strips[i - 1] as Line[]), ...(strips[i] as Line[])]);
    }
  let band = 0;
  strips.forEach((strip, i) => {
    const g = found[i] as Gutter[];
    const regions = g.length
      ? regionsFor(page.index, strip, g, em, rtl, floats)
      : [region(page.index, "band", 0, 0, joinRows(strip))];
    const first = band;
    for (const r of regions) {
      r.band += first;
      band = Math.max(band, r.band + 1);
      layout.regions.push(r);
    }
    if (g.length + 1 > layout.columns) {
      layout.columns = g.length + 1;
      layout.gutters = g.map((x) => x.mid);
    }
  });
  return layout;
}

/**
 * W-23 with W-117: a page's own gutters (at least COLUMN_MIN_GUTTER_EM wide); else, in a book
 * with a column grid, narrower gaps that sit on the grid; else the grid's gutters themselves
 * when the page's columns pass W-24 with them (a page whose full-width title block, figure or
 * one-column section covers the gutter in too many rows).
 */
function detect(
  lines: Line[],
  em: number,
  grid?: ColumnGrid,
  floats: FloatRegion[] = [],
  back = false,
): Gutter[] {
  const own = findGutters(lines, em);
  // W-23 (changed in WP-C): a narrow gap that two justified measures meet at is a gutter of
  // the page's own, grid or not (three columns of 9 pt type with 13 pt gutters).
  // The other tests' gutters stand beside them (a column that runs short beside a float
  // spoils one gap's flush share; a side column meets the abstract ragged).
  const flush = findGutters(lines, em, COLUMN_NARROW_GUTTER_EM, undefined, false, true);
  // W-67 (WP-T3): a back-of-book page whose columns are index entries ("Darwin, 12, 45") splits
  // at a gap down to COLUMN_NARROW_GUTTER_EM: the entries are too short for W-24's characters
  // per row, and the longest ones reach close to the next column.
  const index =
    !own.length && back ? findGutters(lines, em, COLUMN_NARROW_GUTTER_EM, undefined, "index") : [];
  const rest = own.length ? own : index.length ? index : fallback(lines, em, grid, floats);
  // An added gutter leaves room for a column of W-24's characters per row (at half an em each)
  // between it and the others: a column beside a figure meets its caption flush, not a column.
  const room = COLUMN_MIN_CHARS_PER_ROW * 0.5 * em;
  const added = flush.filter(
    (f) => !rest.some((g) => f.left - room < g.right && g.left < f.right + room),
  );
  const found = [...rest, ...added].sort((a, b) => a.left - b.left);
  // W-520 (WP-Z): with no gutter from any other test, a side block beside a column.
  if (found.length) return found;
  return findGutters(lines, em, COLUMN_MIN_GUTTER_EM, undefined, false, false, true);
}

function fallback(
  lines: Line[],
  em: number,
  grid: ColumnGrid | undefined,
  floats: FloatRegion[],
): Gutter[] {
  if (!grid || grid.gutters.length === 0) return sideColumns(lines, em);
  const narrow = findGutters(lines, em, COLUMN_NARROW_GUTTER_EM, grid);
  if (narrow.length) return narrow;
  const fitted = fitGrid(lines, em, grid, floats);
  if (fitted.length) return fitted;
  // W-117 (changed in WP-H2): with mirrored margins the other pages' gutter sits at the same
  // distance from their text's left edge, not at the same x. A narrow gap of this page's own
  // at that distance from its text edge is its gutter (left and right pages read alike).
  const left = textLeft(lines);
  if (left === undefined) return [];
  const moved = grid.gutters
    .filter((g) => g.fromText !== undefined)
    .map((g) => ({ ...g, mid: left + (g.fromText as number) }));
  if (!moved.length) return sideColumns(lines, em);
  const shifted = findGutters(lines, em, COLUMN_NARROW_GUTTER_EM, { ...grid, gutters: moved });
  return shifted.length ? shifted : sideColumns(lines, em);
}

/**
 * W-23 (changed in WP-H2): a narrow gutter (down to COLUMN_NARROW_GUTTER_EM) needs no grid when
 * the text on its two sides runs at its own line pitch: a side column of affiliations or
 * article history in small type beside the abstract. Most of the smaller side's lines share no
 * baseline with the other side's. Such a column may be small: W-24's share and characters per
 * row are not asked of it, only COLUMN_MIN_ROWS rows. Table columns and list labels share their rows, so they are
 * not split.
 */
/** WP-O2: the text right of a gap has no more letters than digits (a table's figures). */
function figuresBeside(lines: Line[], g: Gutter): boolean {
  return figures(lines.filter((l) => l.box.x >= g.right - 0.5).map((l) => l.text));
}

/** WP-O: no more letters than digits. */
function figures(texts: string[]): boolean {
  const text = texts.join("");
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const digits = (text.match(/\p{N}/gu) ?? []).length;
  return letters <= digits;
}

/** Exported for tests. */
export function sideColumns(lines: Line[], em: number): Gutter[] {
  const gutters = findGutters(lines, em, COLUMN_NARROW_GUTTER_EM, undefined, true);
  if (!gutters.length) return [];
  const tol = 0.25 * em;
  // "pitch": the two sides run at their own pitches; "share": few baselines shared; null: neither.
  const own = (g: Gutter): "pitch" | "share" | null => {
    const left = lines.filter((l) => l.box.x + l.box.width <= g.left + 0.5);
    const right = lines.filter((l) => l.box.x >= g.right - 0.5);
    if (left.length < COLUMN_MIN_ROWS || right.length < COLUMN_MIN_ROWS) return null;
    const [few, many] = left.length <= right.length ? [left, right] : [right, left];
    // (Changed in WP-C) Two streams whose line pitches differ (glosses in smaller type beside
    // verse) meet on many baselines by chance; their own pitches tell them apart.
    const a = ownPitch(few);
    const b = ownPitch(many);
    if (a > 0 && b > 0 && Math.abs(a - b) > SIDE_PITCH_DIFF * Math.max(a, b)) return "pitch";
    const aligned = few.filter((l) =>
      many.some((m) => Math.abs(m.baseline - l.baseline) <= tol),
    ).length;
    return aligned <= OWN_PITCH_MAX_ALIGNED * few.length ? "share" : null;
  };
  // (Changed in WP-C) Each gutter on its own: a column of verse numbers on the text's baselines
  // stays with the text without taking the gloss column's gutter with it. (Changed in WP-O) But
  // only a gutter whose sides run at their own pitches stands without the others: when a gap
  // fails (two columns of figures on the same rows), a gap that passes only on the share of
  // shared baselines is a table's too (labels whose heading rows have no figures beside them).
  const kinds = gutters.map(own);
  // (Changed in WP-O2) The failed gap is a table's only when figures run beside it: two
  // columns of words on the same rows (a card's headline beside its caption) leave the other
  // gaps standing.
  if (!gutters.some((g, i) => kinds[i] === null && figuresBeside(lines, g)))
    return gutters.filter((_, i) => kinds[i] !== null);
  return gutters.filter((_, i) => kinds[i] === "pitch");
}

/**
 * W-24 (WP-C): the median step between successive lines of one stream that follow on within
 * a paragraph (under 1.6 × their size); 0 with fewer than COLUMN_MIN_ROWS such steps.
 */
function ownPitch(lines: Line[]): number {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline);
  const steps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1] as Line;
    const b = sorted[i] as Line;
    const step = b.baseline - a.baseline;
    if (step > 0.5 * b.size && step < 1.6 * Math.max(a.size, b.size)) steps.push(step);
  }
  if (steps.length < COLUMN_MIN_ROWS) return 0;
  steps.sort((x, y) => x - y);
  return steps[Math.floor(steps.length / 2)] as number;
}

/** W-117: the grid's gutters (all of them, else each alone), when W-24 accepts them here. */
/** W-117 (round A): a line that is mostly numbers (a table row: "Row 110.2 a 109.7 a …"). */
function tableRow(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  const figures = words.filter((w) => /\d/.test(w)).length;
  return words.length >= 4 && figures >= 0.4 * words.length;
}

function fitGrid(
  lines: Line[],
  em: number,
  grid: ColumnGrid,
  floats: FloatRegion[] = [],
): Gutter[] {
  const left = Math.min(...lines.map((l) => l.box.x));
  const right = Math.max(...lines.map((l) => l.box.x + l.box.width));
  // W-117 (changed in round A): a grid gutter that this page's column-wide lines cross is not
  // this page's gutter. Books with mirrored margins have two grids (odd and even pages), and the
  // other page's gutter lies inside one of this page's columns; W-24 alone accepts it, since
  // the lines crossing it are left out of its count. Lines spanning nearly the whole text width
  // (a title, an abstract) may cross any gutter and do not count.
  const textWidth = right - left;
  const rowCount = groupRows(lines).length;
  const gridWithin = grid.gutters.filter((g) => g.left > left && g.right < right);
  // With three or more columns, a line two columns wide (a wide table caption) is no column's.
  const columnWide =
    gridWithin.length >= 2
      ? Math.min(GRID_PAGE_WIDE, GRID_MULTI_WIDE / (gridWithin.length + 1)) * textWidth
      : GRID_PAGE_WIDE * textWidth;
  const inFloat = (l: Line) =>
    floats.some(
      (f) =>
        l.box.y >= f.box.y - em &&
        l.box.y + l.box.height <= f.box.y + f.box.height + em &&
        l.box.x >= f.box.x - em &&
        l.box.x + l.box.width <= f.box.x + f.box.width + em,
    );
  // A table's rows (mostly figures) and the lines of a float (W-114) run across a real gutter
  // on a page of tables; W-24 and the float stage judge those, so they do not count here.
  const crossers = (g: Gutter, wide = columnWide) =>
    lines.filter(
      (l) =>
        l.box.width < wide &&
        !tableRow(l.text) &&
        !inFloat(l) &&
        l.runs.some((r) => intrudes(r, g, em)),
    );
  const crossing = (g: Gutter) => groupRows(crossers(g)).length;
  // W-384 (WP-R2): a grid gutter that a column of this page runs through (lines narrower than
  // the page cross it in more than COLUMN_CROSS_FACTOR of the rows), its lines ending (or
  // starting) flush beside the next column's across a narrow gap, moves to that gap when that
  // many rows or fewer cross the gap (one gap taking several grid gutters is one gutter).
  const pageWide = GRID_PAGE_WIDE * textWidth;
  const within: Gutter[] = [];
  const through = Math.max(1, Math.round(COLUMN_CROSS_FACTOR * rowCount));
  for (const g of gridWithin) {
    const across = crossers(g, pageWide);
    const moved =
      groupRows(across).length > through ? movedGutter(lines, across, g, em, pageWide) : undefined;
    const m = moved && groupRows(crossers(moved, pageWide)).length <= through ? moved : g;
    if (!within.some((w) => w.left === m.left && w.right === m.right)) within.push(m);
  }
  // W-780 (WP-AM): grid gutters closer than a column's room (W-24's characters per row at half
  // an em each) are rivals, not two gutters: the odd and even pages' copies of one gutter, or
  // two layouts' gutters. A rival that a column of this page runs through (lines narrower than
  // the page cross it in more than COLUMN_CROSS_FACTOR of the rows) gives way to one they do
  // not cross. Before, with several rivals in the grid the column-wide measure fell under the
  // body's measure, the body lines no longer counted as crossing, and the wrong rival cut every
  // body line into a band.
  const room = COLUMN_MIN_CHARS_PER_ROW * 0.5 * em;
  const clean = (g: Gutter) => groupRows(crossers(g, pageWide)).length <= through;
  const kept = within.filter(
    (g) => clean(g) || !within.some((h) => h !== g && Math.abs(h.mid - g.mid) < room && clean(h)),
  );
  within.splice(0, within.length, ...kept);
  // Between two grid gutters (odd and even pages') the less crossed wins at W-24's tolerance; a
  // lone grid gutter is rejected only when a good share of the rows cross it (a table or a
  // figure's labels cross a real gutter on some rows).
  const allowed = Math.max(
    1,
    Math.round((within.length >= 2 ? COLUMN_CROSS_FACTOR : GRID_SOLO_CROSS) * rowCount),
  );
  const inside = within.filter((g) => crossing(g) <= allowed);
  if (inside.length === 0) return [];
  inside.sort((a, b) => a.mid - b.mid);
  if (rowCount >= COLUMN_MIN_ROWS && validColumns(lines, inside, em)) return inside;
  // (Changed in check round) Too few rows for W-24 to judge (a few rows between a page-wide
  // caption and the foot): the grid's gutters still hold when no line crosses them except
  // page-wide lines above or below all the others, and every column has text. A head
  // "3.5. Removing User Tool" level with the other column's line is not one line with it.
  const pieces = lines.flatMap((l) => cut(l, inside, em));
  const cols = pieces.filter((p) => !p.spanning);
  const base = cols.map((p) => p.line.baseline);
  const edgesOnly = pieces.every(
    (p) =>
      !p.spanning || p.line.baseline < Math.min(...base) || p.line.baseline > Math.max(...base),
  );
  const used = new Set(cols.map((p) => p.column));
  if (
    edgesOnly &&
    used.size === inside.length + 1 &&
    groupRows(cols.map((p) => p.line)).length >= 2
  )
    return inside;
  if (inside.length > 1) {
    // The gutter crossed by the fewest lines first.
    const best = [...inside].sort((a, b) => crossing(a) - crossing(b));
    for (const g of best) if (validColumns(lines, [g], em)) return [g];
  }
  return [];
}

/**
 * W-384 (WP-R2): the gap a column of this page meets the next at, when the grid gutter `g` lies
 * inside the column: at least COLUMN_MIN_ROWS of the lines crossing `g` end within FLUSH_TOL_EM
 * of one x past it (or start at one x before it), and each has a line on its baseline beyond
 * that x by COLUMN_NARROW_GUTTER_EM or more. Between the first and last of those lines, no line
 * narrower than `wide` (one across the columns) runs into the gap. Undefined otherwise.
 * Exported for tests.
 */
export function movedGutter(
  lines: Line[],
  crossers: Line[],
  g: Gutter,
  em: number,
  wide: number,
): Gutter | undefined {
  const tol = FLUSH_TOL_EM * em;
  const min = COLUMN_NARROW_GUTTER_EM * em;
  const level = (a: Line, b: Line) =>
    Math.abs(a.baseline - b.baseline) <= 0.25 * Math.max(a.size, b.size);
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] as number;
  for (const side of ["right", "left"] as const) {
    const edge = (l: Line) => (side === "right" ? l.box.x + l.box.width : l.box.x);
    const own = crossers.filter((c) => (side === "right" ? edge(c) > g.right : edge(c) < g.left));
    if (own.length < COLUMN_MIN_ROWS) continue;
    const at = median(own.map(edge));
    const flush = own.filter((c) => Math.abs(edge(c) - at) <= tol);
    const far = (o: Line) => (side === "right" ? o.box.x : o.box.x + o.box.width);
    const beyond = (c: Line, o: Line) =>
      o !== c &&
      level(o, c) &&
      (side === "right" ? far(o) >= edge(c) + min : far(o) <= edge(c) - min);
    const paired = flush.filter((c) => lines.some((o) => beyond(c, o)));
    if (paired.length < COLUMN_MIN_ROWS) continue;
    const ends = paired.map(edge);
    const others = paired.flatMap((c) => lines.filter((o) => beyond(c, o)).map(far));
    const lo = side === "right" ? Math.max(...ends) : Math.max(...others);
    const hi = side === "right" ? Math.min(...others) : Math.min(...ends);
    if (hi - lo < min) continue;
    const gap: Gutter = { mid: (lo + hi) / 2, left: lo, right: hi };
    const top = Math.min(...paired.map((c) => c.baseline));
    const bottom = Math.max(...paired.map((c) => c.baseline));
    const into = (l: Line) =>
      l.baseline >= top &&
      l.baseline <= bottom &&
      l.box.width < wide &&
      l.runs.some((r) => intrudes(r, gap, em));
    if (lines.some(into)) continue;
    return gap;
  }
  return undefined;
}

/**
 * W-117: the book-wide column grid. Each page with enough rows is searched for gutters down to
 * COLUMN_NARROW_GUTTER_EM that pass W-24; a gutter x found on at least COLUMN_GRID_MIN_PAGES
 * pages and COLUMN_GRID_MIN_FRACTION of those pages (within COLUMN_GRID_TOL_EM) is a grid
 * gutter. Single-column books have none, so they read exactly as before.
 */
export function columnGrid(pages: PageLines[]): ColumnGrid {
  const hits: Array<{ page: number; g: Gutter; text: number }> = [];
  const ems: number[] = [];
  let eligible = 0;
  for (const page of pages) {
    // W-1000 (new in WP-AY): with the legend lines W-981 took into a figure, as before it.
    const lines = page.lines.filter(
      (l) => (!l.furniture || (l.furniture === "float" && l.legend)) && l.text !== "",
    );
    if (lines.length === 0 || groupRows(lines).length < COLUMN_MIN_ROWS) continue;
    eligible++;
    const em = medianSize(lines);
    ems.push(em);
    const text = textLeft(lines) ?? 0;
    for (const g of findGutters(lines, em, COLUMN_NARROW_GUTTER_EM))
      hits.push({ page: page.index, g, text });
  }
  const grid: ColumnGrid = { gutters: [], pages: [], eligible };
  if (hits.length === 0) return grid;
  ems.sort((a, b) => a - b);
  const tol = COLUMN_GRID_TOL_EM * (ems[Math.floor(ems.length / 2)] ?? 10);
  hits.sort((a, b) => a.g.mid - b.g.mid);
  const need = Math.max(COLUMN_GRID_MIN_PAGES, Math.ceil(COLUMN_GRID_MIN_FRACTION * eligible));
  const used = new Set<number>();
  let i = 0;
  while (i < hits.length) {
    let j = i + 1;
    while (
      j < hits.length &&
      (hits[j] as { g: Gutter }).g.mid - (hits[j - 1] as { g: Gutter }).g.mid <= tol
    )
      j++;
    const group = hits.slice(i, j);
    const onPages = new Set(group.map((h) => h.page));
    // (Changed in check round) or on COLUMN_GRID_ENOUGH_PAGES pages, however many single-column
    // appendix pages a long paper has.
    if (onPages.size >= need || onPages.size >= COLUMN_GRID_ENOUGH_PAGES) {
      const med = (f: (g: Gutter) => number) => {
        const v = group.map((h) => f(h.g)).sort((a, b) => a - b);
        return v[Math.floor(v.length / 2)] as number;
      };
      const off = group.map((h) => h.g.mid - h.text).sort((a, b) => a - b);
      grid.gutters.push({
        mid: med((g) => g.mid),
        left: med((g) => g.left),
        right: med((g) => g.right),
        fromText: off[Math.floor(off.length / 2)] as number,
      });
      for (const p of onPages) used.add(p);
    }
    i = j;
  }
  grid.pages = [...used].sort((a, b) => a - b);
  return grid;
}

/**
 * W-117 (WP-H2): the text's left edge, an x many lines start at (to the point); a line set out
 * into the margin (a label, a hanging number) does not move it. Undefined with no lines.
 */
function textLeft(lines: Line[]): number | undefined {
  const count = new Map<number, number>();
  for (const l of lines) {
    const x = Math.round(l.box.x);
    count.set(x, (count.get(x) ?? 0) + 1);
  }
  // The leftmost x that a tenth of the lines start at (at least two): hanging indents and the
  // right column's edge are as common as the left edge, a stray label is not.
  const need = Math.max(2, TEXT_LEFT_SHARE * lines.length);
  const xs = [...count].filter(([, c]) => c >= need).map(([x]) => x);
  return xs.length ? Math.min(...xs) : undefined;
}

/**
 * Splits a page's rows where the blank space between them is at least STRIP_GAP_LP lines.
 * (Changed in WP-C) Also where a run of at least COLUMN_MIN_ROWS rows with no page-wide line
 * (GRID_PAGE_WIDE of the text width) meets rows that hold one: a full-width caption or
 * abstract set close above two columns covers their gutter in too many rows of the page.
 */
function splitStrips(lines: Line[]): Line[][] {
  const rows = groupRows(lines);
  const pitch = linePitch(lines);
  const left = Math.min(...lines.map((l) => l.box.x));
  const width = Math.max(...lines.map((l) => l.box.x + l.box.width)) - left;
  const wide = rows.map((row) => row.some((l) => l.box.width >= GRID_PAGE_WIDE * width));
  // Runs of narrow rows long enough to hold columns; a short one (a paragraph's last line)
  // stays with the wide rows round it.
  const narrowRun = new Array<boolean>(rows.length).fill(false);
  for (let i = 0; i < rows.length; ) {
    if (wide[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < rows.length && !wide[j]) j++;
    // (Changed in WP-O) Columns are running text: a run of rows that is mostly figures is a
    // table's body, its wide rows (a label and its figures on one line) no caption above it.
    const text = rows.slice(i, j).flatMap((row) => row.map((l) => l.text));
    if (j - i >= COLUMN_MIN_ROWS && !figures(text)) for (let k = i; k < j; k++) narrowRun[k] = true;
    i = j;
  }
  const strips: Line[][] = [];
  let bottom = Number.NEGATIVE_INFINITY;
  for (const [i, row] of rows.entries()) {
    const top = Math.min(...row.map((l) => l.box.y));
    const turn = i > 0 && narrowRun[i] !== narrowRun[i - 1];
    if (strips.length === 0 || turn || (pitch > 0 && top - bottom >= STRIP_GAP_LP * pitch))
      strips.push([]);
    (strips.at(-1) as Line[]).push(...row);
    bottom = Math.max(bottom, ...row.map((l) => l.box.y + l.box.height));
  }
  return strips;
}

/**
 * W-521 (WP-Z): a block's rows, cut where COLUMN_MIN_ROWS rows or more in a row cross the page's
 * gutters (a run of the row goes right through one, and no column's own line is in it), when
 * the run has gutters of its own; fewer rows than that between such a run and the block's edge (or the next run) go
 * with it. A
 * two-column list of readings in small type under a three-column article sits closer than
 * STRIP_GAP_LP below it, and the article's gutters cut each of its lines: read as bands, the
 * two columns' lines on one baseline were joined into one line, woven. Set apart, the block is
 * looked at for its own gutters as W-423 has it, and keeps the page's when it finds none.
 */
function crossingRuns(strip: Line[], gutters: Gutter[], em: number): Line[][] {
  const rows = groupRows(strip);
  // A row crosses when a run of it goes right through a gutter, THROUGH_EM or more on each
  // side: a caption that only reaches into one beside the columns' own lines is no block.
  const reach = THROUGH_EM * em;
  const through = (r: LineRun, g: Gutter) =>
    r.x < g.left - reach && r.x + r.width > g.right + reach;
  // And when no line of it is a column's own line (inside one column, at least COLUMN_LINE_SHARE
  // of its width): a caption over two of three columns runs beside the first column's lines.
  const lo = Math.min(...strip.map((l) => l.box.x));
  const hi = Math.max(...strip.map((l) => l.box.x + l.box.width));
  const edges = [lo, ...gutters.flatMap((g) => [g.left, g.right]), hi];
  const columnLine = (l: Line) => {
    if (gutters.some((g) => l.runs.some((r) => intrudes(r, g, em)))) return false;
    const c = gutters.filter((g) => g.mid <= l.box.x + l.box.width / 2).length;
    const width = (edges[2 * c + 1] as number) - (edges[2 * c] as number);
    return l.box.width >= COLUMN_LINE_SHARE * width;
  };
  const crossed = rows.map(
    (row) =>
      row.some((l) => l.runs.some((r) => gutters.some((g) => through(r, g)))) &&
      !row.some(columnLine),
  );
  const run = new Array<boolean>(rows.length).fill(false);
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j < rows.length && crossed[j] === crossed[i]) j++;
    // The run must have columns of its own (a list in two columns); a wide paragraph across
    // the page stays in its strip, read as a band there.
    if (
      crossed[i] &&
      j - i >= COLUMN_MIN_ROWS &&
      findGutters(rows.slice(i, j).flat(), em).length > 0
    )
      for (let k = i; k < j; k++) run[k] = true;
    i = j;
  }
  if (!run.some(Boolean)) return [strip];
  // Fewer than COLUMN_MIN_ROWS rows between a run and the block's edge or another run (an
  // entry's short last line, inside its column) belong to the run.
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j < rows.length && run[j] === run[i]) j++;
    const edged = (i === 0 || run[i - 1]) && (j === rows.length || run[j]);
    if (!run[i] && j - i < COLUMN_MIN_ROWS && edged) for (let k = i; k < j; k++) run[k] = true;
    i = j;
  }
  if (run.every(Boolean)) return [strip];
  const out: Line[][] = [];
  rows.forEach((row, i) => {
    if (i === 0 || run[i] !== run[i - 1]) out.push([]);
    (out.at(-1) as Line[]).push(...row);
  });
  return out;
}

/** The median step from a line to the next line below it that overlaps it horizontally. */
function linePitch(lines: Line[]): number {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline);
  const steps: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i] as Line;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j] as Line;
      const step = b.baseline - a.baseline;
      if (step < 0.5 * Math.min(a.size, b.size)) continue;
      if (horizontalOverlap(a.box, b.box) <= 0) continue;
      steps.push(step);
      break;
    }
  }
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)] ?? 0;
}

function horizontalOverlap(a: Box, b: Box): number {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
}

// ---------------------------------------------------------------------------------------------
// W-23 rows and gutters

/** Groups line pieces into rows with W-11's test, each compared with the row's first line. */
export function groupRows(lines: Line[]): Line[][] {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x);
  const rows: Line[][] = [];
  for (const line of sorted) {
    const row = rows.at(-1);
    const ref = row?.[0];
    if (row && ref && sameRow(ref, line)) row.push(line);
    else rows.push([line]);
  }
  return rows;
}

function sameRow(a: Line, b: Line): boolean {
  const small = Math.min(a.size, b.size);
  if (Math.abs(a.baseline - b.baseline) < BASELINE_TOL * small) return true;
  const overlap =
    Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
  return overlap > ROW_OVERLAP * Math.min(a.box.height, b.box.height);
}

/**
 * The x spans a line's text covers. Runs closer than a gutter's width are one span, so word
 * gaps never look like gutters, but a line that bridges a gutter (a drawn space between two
 * columns) leaves it open.
 */
function spans(line: Line, em: number, minEm = COLUMN_MIN_GUTTER_EM): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const runs = [...line.runs].sort((a, b) => a.x - b.x);
  for (const run of runs) {
    const last = out.at(-1);
    if (last && run.x - last[1] < minEm * em) {
      last[1] = Math.max(last[1], run.x + run.width);
    } else {
      out.push([run.x, run.x + run.width]);
    }
  }
  return out;
}

/**
 * W-781 (WP-AM): whether the text on the two sides of the gap [x0, x1] stands side by side: at
 * least COLUMN_MIN_ROWS lines on each side share some height with a line on the other side. A
 * block that ends above the column beside it (a byline over a column that starts lower) is
 * read before it in any order, so a gutter between them separates nothing.
 */
function beside(lines: Line[], x0: number, x1: number, em: number, minEm: number): boolean {
  const height = (l: Line): [number, number] => [l.baseline - l.size, l.baseline];
  const sideOf = (l: Line) => {
    const s = spans(l, em, minEm);
    if (s.every(([, b]) => b <= x0)) return -1;
    if (s.every(([a]) => a >= x1)) return 1;
    return 0;
  };
  const west = lines.filter((l) => sideOf(l) === -1).map(height);
  const east = lines.filter((l) => sideOf(l) === 1).map(height);
  const meets = (a: [number, number], others: Array<[number, number]>) =>
    others.some((b) => a[0] < b[1] && b[0] < a[1]);
  return (
    west.filter((a) => meets(a, east)).length >= COLUMN_MIN_ROWS &&
    east.filter((a) => meets(a, west)).length >= COLUMN_MIN_ROWS
  );
}

/**
 * W-23 then W-24: column gutters, left to right; none for one column. Gaps down to `minEm`
 * wide are looked at; with a `grid` (W-117), a gap narrower than COLUMN_MIN_GUTTER_EM counts
 * only when its middle is on a grid gutter.
 */
function findGutters(
  lines: Line[],
  em: number,
  minEm = COLUMN_MIN_GUTTER_EM,
  grid?: ColumnGrid,
  side: boolean | "index" = false,
  flush = false,
  blocks = false,
): Gutter[] {
  const rows = groupRows(lines);
  if (rows.length < COLUMN_MIN_ROWS) return [];
  const left = Math.floor(Math.min(...lines.map((l) => l.box.x)));
  const right = Math.ceil(Math.max(...lines.map((l) => l.box.x + l.box.width)));
  const width = right - left;
  if (width <= 0) return [];
  // How many rows cover each 1 pt column of the text area.
  const cover = new Int32Array(width);
  for (const row of rows) {
    const mark = new Uint8Array(width);
    for (const line of row) {
      for (const [x0, x1] of spans(line, em, minEm)) {
        const from = Math.max(0, Math.floor(x0 - left));
        const to = Math.min(width, Math.ceil(x1 - left));
        for (let x = from; x < to; x++) mark[x] = 1;
      }
    }
    for (let x = 0; x < width; x++) cover[x] = (cover[x] as number) + (mark[x] as number);
  }
  const allowed = Math.max(1, Math.round(COLUMN_CROSS_FACTOR * rows.length));
  const tol = COLUMN_GRID_TOL_EM * em;
  const gaps: Array<Gutter & { width: number; real: number }> = [];
  const consider = (start: number, x: number) => {
    // W-321 (WP-O): the gap's own width, not its whole 1 pt cells: a span that ends or starts
    // inside a cell blanks the whole cell, so the cells undercount the gap by up to 2 pt (an
    // 8 pt gutter between two justified 9.5 pt measures counted 7, under 0.8 em). Only for a
    // clean gap, one no row runs into: rows let into it say its edges are not the columns'.
    let clean = true;
    for (let k = start; k < x && clean; k++) if ((cover[k] as number) > 0) clean = false;
    let real =
      start > 0 && x < width
        ? clean
          ? realGap(rows, em, minEm, left + start, left + x)
          : x - start
        : 0;
    // W-421 (WP-T): two justified measures set close meet some rows' gap with a word space's
    // worth less; for the flush test the gap is as wide as most rows leave it.
    if (flush && real > 0 && real < minEm * em)
      real = Math.max(real, rowGap(rows, left + start, left + x));
    // A gutter never touches the text's left or right edge.
    if (start > 0 && x < width && real >= minEm * em) {
      const g = {
        mid: left + (start + x) / 2,
        left: left + start,
        right: left + x,
        width: x - start,
        real,
      };
      const wide = real >= COLUMN_MIN_GUTTER_EM * em;
      const ok = flush
        ? wide || flushGap(rows, g, em, minEm)
        : !grid || wide || grid.gutters.some((k) => Math.abs(k.mid - g.mid) <= tol);
      if (ok) gaps.push(...shortColumn(g, lines, em).map((p) => tighten(p, lines, em)));
    }
  };
  for (let x = 0; x < width; ) {
    if ((cover[x] as number) > allowed) {
      x++;
      continue;
    }
    const start = x;
    while (x < width && (cover[x] as number) <= allowed) x++;
    if (start > 0 && x < width) {
      consider(start, x);
      continue;
    }
    // W-781 (WP-AM): a run of thin cover that reaches the text's edge is the side of the page
    // where a smaller block stands (a pull quote, a side box, a column that runs short beside a
    // picture), and few rows reach into it: judged against all the page's rows, its own gutter
    // (between the block and the column beside it, or inside it) is lost in the run. Its cells
    // are looked at again against COLUMN_CROSS_FACTOR of the rows that reach into it; a gap
    // there that has text on both sides is a gap like any other (W-24, W-520 and the tests
    // after it still judge it). A float's caption (W-114) is not such a block: captionsWhole
    // places it.
    if (start === 0 && x === width) continue;
    const into = rows.filter((row) =>
      row.some(
        (l) => !l.caption && spans(l, em, minEm).some(([a, b]) => a < left + x && b > left + start),
      ),
    );
    const inner = Math.max(1, Math.round(COLUMN_CROSS_FACTOR * into.length));
    if (into.length < COLUMN_MIN_ROWS || inner >= allowed) continue;
    for (let k = start; k < x; ) {
      if ((cover[k] as number) > inner) {
        k++;
        continue;
      }
      const from = k;
      while (k < x && (cover[k] as number) <= inner) k++;
      if (from > 0 && k < width && beside(lines, left + from, left + k, em, minEm))
        consider(from, k);
    }
  }
  if (gaps.length === 0) return [];
  // W-24: keep the split only when every column is real text; else try the widest gutters alone.
  const strip = (g: Gutter & { width: number }): Gutter => ({
    mid: g.mid,
    left: g.left,
    right: g.right,
  });
  if (validColumns(lines, gaps, em, side)) return gaps.map(strip);
  for (const g of [...gaps].sort((a, b) => b.width - a.width)) {
    if (validColumns(lines, [g], em, side)) return [strip(g)];
  }
  // W-520 (WP-Z): a side block of running text beside a column, on the column's own baselines.
  // Only when detect asks, after every other test found nothing (never for the W-117 grid).
  if (blocks && !side && !flush)
    for (const g of [...gaps].sort((a, b) => b.width - a.width)) {
      // W-782 (WP-AM): the gap's real width (W-321), not its count of whole 1 pt cells.
      if (g.real >= COLUMN_MIN_GUTTER_EM * em && sideBlock(lines, g, em)) return [strip(g)];
    }
  return [];
}

/**
 * W-520 (WP-Z): a magazine's side box (a maker's or author's note, a fact box, a short gloss)
 * set beside part of a column on the page's baseline grid. Its rows share the column's
 * baselines, so W-23's own-pitch test (`sideColumns`) misses it, and it is too small for W-24's
 * share and characters per row, so the two sides were read as one line per row, woven. The gap
 * stands when the smaller side is one block of running text: COLUMN_MIN_ROWS rows or more, more
 * letters than digits, a line beside at least SIDE_BLOCK_ROWS of the other side's rows over its
 * height (a term column of a definition list has a term only where an entry starts), and line
 * ends that run on (a line of PROSE_WORDS words that ends in a letter, not a sentence, then one
 * that starts with a lower-case word) at
 * least SIDE_RUN_ON_MIN times and at SIDE_RUN_ON_SHARE of its line pairs (labels, names and
 * table cells start each line afresh). The larger side must be a column as W-24 has it, and
 * SIDE_BLOCK_ROWS of its lines beside the block running text (PROSE_WORDS words, no cells).
 * Exported for tests.
 */
export function sideBlock(lines: Line[], g: Gutter, em: number): boolean {
  const sides: [Line[], Line[]] = [[], []];
  for (const line of lines)
    for (const p of cut(line, [g], em)) if (!p.spanning) sides[p.column === 0 ? 0 : 1].push(p.line);
  const count = (s: Line[]) => s.reduce((n, l) => n + chars(l), 0);
  const [few, many] = count(sides[0]) <= count(sides[1]) ? sides : [sides[1], sides[0]];
  const manyRows = groupRows(many).length;
  if (manyRows < COLUMN_MIN_ROWS || count(many) / manyRows < COLUMN_MIN_CHARS_PER_ROW) return false;
  const rows = groupRows(few);
  if (rows.length < COLUMN_MIN_ROWS || figures(few.map((l) => l.text))) return false;
  const tol = 0.25 * em;
  const sorted = [...few].sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x);
  // W-560 (b) (WP-AB): the side may hold several boxes down the page (a callout high up, a
  // verdict box at the foot), parted by more than two lines' blank space: each box is judged
  // over its own height.
  const boxes: Line[][] = [];
  for (const [i, l] of sorted.entries()) {
    const prev = sorted[i - 1];
    if (prev && l.baseline - prev.baseline <= 2 * Math.max(l.size, prev.size))
      (boxes.at(-1) as Line[]).push(l);
    else boxes.push([l]);
  }
  const near: Line[] = [];
  for (const box of boxes) {
    const top = (box[0] as Line).baseline - tol;
    const bottom = (box.at(-1) as Line).baseline + tol;
    const here = many.filter((l) => l.baseline >= top && l.baseline <= bottom);
    if (groupRows(box).length < SIDE_BLOCK_ROWS * groupRows(here).length) return false;
    near.push(...here);
  }
  // The column beside it is running text too (chart labels beside a callout are not).
  // W-560 (c) (WP-AB): row by row; a loose justified line comes as one line per word.
  const nearRows = groupRows(near);
  const running = nearRows.filter((row) => {
    const text = [...row]
      .sort((a, b) => a.box.x - b.box.x)
      .map((l) => l.text.trim())
      .join(" ");
    return prose(text) && !row.some((l) => cells(l, em));
  }).length;
  if (running < SIDE_BLOCK_ROWS * nearRows.length) return false;
  let pairs = 0;
  let on = 0;
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1] as Line;
    const b = sorted[i] as Line;
    const step = b.baseline - a.baseline;
    if (step <= tol || step > 2 * Math.max(a.size, b.size)) continue;
    pairs++;
    const at = a.text.trim();
    const bt = b.text.trim();
    if (
      prose(at) &&
      prose(bt) &&
      !cells(a, em) &&
      !cells(b, em) &&
      !SENTENCE_END_TEXT.test(at) &&
      RUN_ON_END.test(at) &&
      /^\p{Ll}\p{L}/u.test(bt)
    )
      on++;
  }
  return on >= SIDE_RUN_ON_MIN && on >= SIDE_RUN_ON_SHARE * pairs;
}

/**
 * W-421 (WP-T): the median blank width rows leave at the gap `lo`..`hi`, from the last run end
 * before its middle to the first run start after it, over the rows with text on both sides and
 * no run across the middle. 0 with fewer than COLUMN_MIN_ROWS such rows.
 */
function rowGap(rows: Line[][], lo: number, hi: number): number {
  const mid = (lo + hi) / 2;
  const widths: number[] = [];
  for (const row of rows) {
    let end = Number.NEGATIVE_INFINITY;
    let start = Number.POSITIVE_INFINITY;
    let before = "";
    let after = "";
    let across = false;
    for (const line of row)
      for (const r of line.runs) {
        const e = r.x + r.width;
        if (r.x < mid && e > mid) across = true;
        else if (e <= mid) {
          if (e > end) before = r.text;
          end = Math.max(end, e);
        } else {
          if (r.x < start) after = r.text;
          start = Math.min(start, r.x);
        }
      }
    if (across || end === Number.NEGATIVE_INFINITY || start === Number.POSITIVE_INFINITY) continue;
    // W-482 (WP-X): only rows whose words meet the gap on both sides: two justified columns of
    // prose. A table's cells (".871  .805") line up flush too, and its rows are no measure.
    if (!WORD_EDGE.test(before.trim().split(/\s+/).at(-1) ?? "")) continue;
    if (!WORD_EDGE.test(after.trim().split(/\s+/)[0] ?? "")) continue;
    widths.push(start - end);
  }
  if (widths.length < COLUMN_MIN_ROWS) return 0;
  widths.sort((a, b) => a - b);
  return widths[Math.floor(widths.length / 2)] as number;
}

/**
 * W-321 (WP-O): the blank width between the cells `lo`..`hi`: from the last span end in the
 * cell before `lo` to the first span start in the cell at `hi` (each within 1 pt of the cells).
 */
function realGap(rows: Line[][], em: number, minEm: number, lo: number, hi: number): number {
  let a = lo - 1;
  let b = hi + 1;
  for (const row of rows)
    for (const line of row)
      for (const [x0, x1] of spans(line, em, minEm)) {
        if (x1 <= lo && x1 > a) a = x1;
        if (x0 >= hi && x0 < b) b = x0;
      }
  return Math.max(hi - lo, b - a);
}

/**
 * W-23 (changed in WP-C): two justified measures meet at the gap. In at least FLUSH_SHARE of
 * the rows with text on both sides, the text just left of the gap ends within FLUSH_TOL_EM of
 * it, and the text right of it starts within FLUSH_TOL_EM of it, or two ems further (a
 * paragraph indent or a hanging one). Ragged table columns and word
 * spaces that happen to line up do not meet a gap flush on both sides.
 */
function flushGap(
  rows: Line[][],
  g: { left: number; right: number },
  em: number,
  minEm: number,
): boolean {
  const tol = FLUSH_TOL_EM * em;
  const measure = COLUMN_MIN_CHARS_PER_ROW * 0.5 * em;
  let both = 0;
  let leftFlush = 0;
  let rightFlush = 0;
  let leftWide = 0;
  let crossed = 0;
  for (const row of rows) {
    let end = Number.NEGATIVE_INFINITY;
    let start = Number.POSITIVE_INFINITY;
    let endWidth = 0;
    let startWidth = 0;
    for (const line of row) {
      // A figure's labels are no measure: a column beside a chart meets its tick labels.
      if (line.float) continue;
      for (const [x0, x1] of spans(line, em, minEm)) {
        if (x0 < (g.left + g.right) / 2 && x1 > (g.left + g.right) / 2) crossed++;
        if (x1 <= g.left + 1 && x1 > end) [end, endWidth] = [x1, x1 - x0];
        if (x0 >= g.right - 1 && x0 < start) [start, startWidth] = [x0, x1 - x0];
      }
    }
    // Only rows with text on both sides: beside a float one column runs short on its own.
    if (end === Number.NEGATIVE_INFINITY || start === Number.POSITIVE_INFINITY) continue;
    // (Changed in WP-R.) Not a row whose text stops at a full-width stop or comma: CJK text
    // sits on a grid of whole cells, so every clause break leaves the same blank half-cell at
    // the same x, line after line, flush on both sides.
    const before = row
      .flatMap((l) => (l.float ? [] : l.runs))
      .filter((r) => r.x + r.width <= g.left + 1)
      .sort((a, b) => b.x + b.width - (a.x + a.width))[0];
    if (before && FULL_WIDTH_PUNCT.test(before.text.trimEnd())) continue;
    both++;
    // (Changed in WP-R.) A measure is a line of text: a cell of a table set in the body's size
    // ("$100.0" over "$120.0", right-aligned) meets its neighbour flush too, but it is narrower
    // than the column W-24 asks for (COLUMN_MIN_CHARS_PER_ROW at half an em each).
    if (end >= g.left - tol && endWidth >= measure) leftFlush++;
    if (end >= g.left - RAGGED_TOL_EM * em && endWidth >= measure) leftWide++;
    if (start <= g.right + tol + 2 * em && startWidth >= measure) rightFlush++;
  }
  // (Changed in WP-F2.) A ragged left side: a column whose run widths the font's metrics get
  // wrong ends up to RAGGED_TOL_EM short of the gap. It still is a column when no row runs
  // across the gap's middle and its rows are measures ending that close, the right side flush.
  const left = leftFlush >= FLUSH_SHARE * both || (crossed === 0 && leftWide >= FLUSH_SHARE * both);
  return both >= COLUMN_MIN_ROWS && left && rightFlush >= FLUSH_SHARE * both;
}

/**
 * W-23 (changed in paper round): the gutter's blank range is where no column line starts or
 * ends. The coverage threshold lets a few rows into the gap, such as reference labels set out
 * into the gutter ("[10] P. Blanchard…" with its turnovers indented) or a hyphen hung past the
 * measure; the range is narrowed to the edges of those runs, so they are not read as spanning
 * the gutter. Runs that cross the whole gap are spanning lines and do not narrow it.
 */
/**
 * W-385 (WP-R2): a gap that a short column stands in (too few rows to cover it: three columns
 * above a figure two columns wide, the third running on) is two gutters, one each side of the
 * column. The column is the lines wholly inside the gap: COLUMN_MIN_ROWS rows or more, at
 * COLUMN_MIN_CHARS_PER_ROW characters a row, clear of the gap's edges by COLUMN_NARROW_GUTTER_EM.
 * Exported for tests.
 */
export function shortColumn<G extends Gutter & { width: number }>(
  g: G,
  lines: Line[],
  em: number,
): G[] {
  const inner = lines.filter((l) => l.box.x >= g.left && l.box.x + l.box.width <= g.right);
  const rows = groupRows(inner).length;
  if (rows < COLUMN_MIN_ROWS) return [g];
  if (inner.reduce((n, l) => n + chars(l), 0) / rows < COLUMN_MIN_CHARS_PER_ROW) return [g];
  const lo = Math.min(...inner.map((l) => l.box.x));
  const hi = Math.max(...inner.map((l) => l.box.x + l.box.width));
  const min = COLUMN_NARROW_GUTTER_EM * em;
  if (lo - g.left < min || g.right - hi < min) return [g];
  const part = (a: number, b: number): G => ({
    ...g,
    left: a,
    right: b,
    mid: (a + b) / 2,
    width: b - a,
  });
  return [part(g.left, lo), part(hi, g.right)];
}

function tighten<G extends Gutter>(g: G, lines: Line[], em: number): G {
  let lo = g.left;
  let hi = g.right;
  for (const line of lines) {
    const ends: number[] = [];
    const starts: number[] = [];
    for (const r of line.runs) {
      const end = r.x + r.width;
      if (r.x < g.left && end > g.left && end < g.right) ends.push(end);
      if (end > g.right && r.x > g.left && r.x < g.right) starts.push(r.x);
    }
    // A line whose words meet across the gap (a word space inside it) spans it.
    if (ends.length && starts.length && Math.min(...starts) - Math.max(...ends) < em) continue;
    lo = Math.max(lo, ...ends);
    hi = Math.min(hi, ...starts);
  }
  if (hi - lo < 1 || (lo === g.left && hi === g.right)) return g;
  return { ...g, left: lo, right: hi, mid: (lo + hi) / 2 };
}

/** W-24: each column needs COLUMN_MIN_SHARE of the characters, rows, and chars per row. */
function validColumns(
  lines: Line[],
  gutters: Gutter[],
  em: number,
  side: boolean | "index" = false,
): boolean {
  const columns: Line[][] = gutters.map(() => []);
  columns.push([]);
  let total = 0;
  for (const line of lines) {
    for (const piece of cut(line, gutters, em)) {
      if (piece.spanning) continue;
      (columns[piece.column] as Line[]).push(piece.line);
      total += chars(piece.line);
    }
  }
  if (total === 0) return false;
  return columns.every((col) => {
    const c = col.reduce((n, l) => n + chars(l), 0);
    const rows = groupRows(col).length;
    // (WP-H2) A side column at its own pitch (sideColumns) may be small and short-lined.
    // W-67 (WP-T3): index columns, each with its share of the text, but short entries.
    if (side === "index")
      return rows >= COLUMN_MIN_ROWS && c >= COLUMN_MIN_SHARE * total && indexColumn(col);
    if (side) return rows >= COLUMN_MIN_ROWS;
    return (
      c >= COLUMN_MIN_SHARE * total &&
      rows >= COLUMN_MIN_ROWS &&
      c / Math.max(rows, 1) >= COLUMN_MIN_CHARS_PER_ROW
    );
  });
}

/** W-67 (WP-T3): at least INDEX_COLUMN_SHARE of the lines end in a page-number list. */
function indexColumn(lines: Line[]): boolean {
  // W-844 (WP-AP): with the lines whose page-number lists turn over.
  const ends = lines.filter((l) => {
    const t = l.text.trim();
    return INDEX_ENTRY_END.test(t) || INDEX_TURNOVER_END.test(t);
  }).length;
  return ends >= INDEX_COLUMN_SHARE * lines.length;
}

// ---------------------------------------------------------------------------------------------
// W-25 regions

interface Piece {
  line: Line;
  column: number;
  spanning: boolean;
}

/**
 * Places a line against the column gutters. A line with a run inside a gutter spans it; a line
 * with text on both sides but none inside the gutter (a gutter bridged by one drawn space, or
 * two columns' lines merged on one baseline) is cut there into one piece per column. W-117:
 * the test is by run against the gutter's blank range, so a narrow gutter splits too.
 */
function cut(line: Line, gutters: Gutter[], em: number): Piece[] {
  if (gutters.length === 0) return [{ line, column: 0, spanning: false }];
  if (
    gutters.some((g) => line.runs.some((r) => intrudes(r, g, em) && !outdented(line, r, g, em)))
  ) {
    return [{ line, column: 0, spanning: true }];
  }
  const columnOf = (x: number) => gutters.filter((g) => g.mid <= x).length;
  const groups = new Map<number, LineRun[]>();
  for (const run of line.runs) {
    const col = columnOf(run.x + run.width / 2);
    groups.set(col, [...(groups.get(col) ?? []), run]);
  }
  if (groups.size === 1) {
    return [{ line, column: [...groups.keys()][0] as number, spanning: false }];
  }
  return [...groups.entries()].map(([column, runs]) => ({
    line: subLine(line, runs),
    column,
    spanning: false,
  }));
}

/** A run reaches into the gutter's blank range by more than a small tolerance. */
function intrudes(run: { x: number; width: number }, g: Gutter, em: number): boolean {
  const tol = Math.min(0.25 * em, (g.right - g.left) / 4);
  return run.x < g.right - tol && run.x + run.width > g.left + tol;
}

/**
 * W-211 (new in WP-D): a run that starts past the gutter's middle, a clear em or more after
 * anything before it on its line, is the right-hand column's, set out into the gutter (the
 * number of a reference with a hanging indent, "32. Fujisawa Y" left of its entry's lines).
 * It reaches into the gutter's blank range, measured from the column's other lines, but does
 * not cross the gutter; read as a line across the page, each such line cut the columns into
 * bands and wove the two columns' entries together.
 */
export function outdented(line: Line, run: LineRun, g: Pick<Gutter, "mid">, em: number): boolean {
  if (run.x <= g.mid) return false;
  return line.runs.every((o) => o === run || o.x >= run.x || o.x + o.width <= run.x - em);
}

function subLine(line: Line, runs: LineRun[]): Line {
  const first = runs[0] as LineRun;
  const own = [{ ...first, gapBefore: "none" as const }, ...runs.slice(1)];
  return {
    ...line,
    runs: own,
    text: lineText(own),
    box: unionBox(own),
    tabBefore: first !== line.runs[0],
    // W-380 (WP-R2): a piece of another stream takes its own size.
    ...pieceMetrics(line, own),
  };
}

function regionsFor(
  pageIndex: number,
  lines: Line[],
  gutters: Gutter[],
  em: number,
  rtl: boolean,
  floats: FloatRegion[] = [],
): Region[] {
  type Item = Piece | { barrier: number };
  const pieces: Item[] = besideSpans(
    spanChains(
      lines.flatMap((l) => cut(l, gutters, em)),
      em,
    ),
    gutters,
    em,
  );
  // W-114/W-117: a float that crosses a gutter is a band boundary at its top, like a spanning
  // line, so the columns above it are read before the columns below it.
  const top = Math.min(...lines.map((l) => l.box.y));
  const bottom = Math.max(...lines.map((l) => l.box.y + l.box.height));
  if (gutters.length) {
    for (const f of floats) {
      const crosses =
        f.spanning || gutters.some((g) => intrudes({ x: f.box.x, width: f.box.width }, g, em));
      // (Changed in WP-C) A float with column text beside it (a picture two thirds of the page
      // wide, the left column running on at a shorter measure) parts no bands: the column
      // beside it reads on past its top.
      const beside = lines.some(
        (l) =>
          l.box.y < f.box.y + f.box.height &&
          l.box.y + l.box.height > f.box.y &&
          (l.box.x + l.box.width <= f.box.x || l.box.x >= f.box.x + f.box.width),
      );
      if (crosses && !beside && f.box.y > top && f.box.y < bottom)
        pieces.push({ barrier: f.box.y });
    }
  }
  const key = (p: Item) => ("barrier" in p ? p.barrier : p.line.baseline);
  pieces.sort(
    (a, b) =>
      key(a) - key(b) || ("barrier" in a ? -1 : "barrier" in b ? 1 : a.line.box.x - b.line.box.x),
  );
  const regions: Region[] = [];
  let band = 0;
  let columns: Line[][] = [];
  let spanning: Line[] = [];
  // W-807: lines set between the columns (a credit under a pull quote that straddles the
  // gutter), read after the band's columns.
  let between: Line[] = [];
  const flushColumns = () => {
    const order = columns.map((_, i) => i);
    if (rtl) order.reverse();
    let k = 0;
    let any = false;
    for (const i of order) {
      const col = columns[i];
      if (!col || col.length === 0) continue;
      regions.push(region(pageIndex, "column", band, k++, joinRows(col)));
      any = true;
    }
    if (between.length) {
      regions.push(region(pageIndex, "column", band, k++, joinRows(between)));
      any = true;
      between = [];
    }
    if (any) band++;
    columns = [];
  };
  const flushSpanning = () => {
    if (spanning.length === 0) return;
    regions.push(
      region(pageIndex, gutters.length ? "band" : "column", band++, 0, joinRows(spanning)),
    );
    spanning = [];
  };
  // W-25 (changed in round A): the short last line of a page-wide paragraph ("disease 2019
  // pandemic." under an abstract) does not cross the gutter, but it is the band's, not a
  // column's: it starts at the band's left edge one line below it, and nothing else is on its
  // row or follows it closely in the columns.
  const tailOfBand = (i: number, piece: Piece): boolean => {
    const last = spanning.at(-1);
    if (!last || columns.length > 0 || spanning.length < 2) return false;
    const prev = spanning.at(-2) as Line;
    const pitch = last.baseline - prev.baseline;
    const step = piece.line.baseline - last.baseline;
    if (pitch <= 0 || step < 0.5 * pitch || step > 1.3 * pitch) return false;
    if (Math.abs(piece.line.box.x - Math.min(last.box.x, prev.box.x)) > em) return false;
    const next = pieces[i + 1];
    if (!next || "barrier" in next || next.spanning) return true;
    return next.line.baseline - piece.line.baseline > 1.5 * pitch;
  };
  const inBetween = betweenColumns(
    pieces.filter((p): p is Piece => !("barrier" in p)),
    em,
  );
  for (const [i, piece] of pieces.entries()) {
    if ("barrier" in piece) {
      flushColumns();
      flushSpanning();
    } else if (inBetween.has(piece)) {
      between.push(piece.line);
    } else if (piece.spanning || tailOfBand(i, piece)) {
      flushColumns();
      spanning.push(piece.line);
    } else {
      flushSpanning();
      columns[piece.column] = [...(columns[piece.column] ?? []), piece.line];
    }
  }
  flushColumns();
  flushSpanning();
  return regions;
}

/**
 * W-807 (WP-AN): a line across a gutter with column text on both sides of it on its row (within
 * BESIDE_SPAN_EM): a credit or caption set between the columns (under a pull quote that
 * straddles the gutter), not a line that spans them. It parts no bands: it is read after the
 * band's columns, in a region of its own. Before, each such line cut both columns there, and
 * the left column's sentence was read across the right column's top.
 */
function betweenColumns(pieces: Piece[], em: number): Set<Piece> {
  const out = new Set<Piece>();
  const near = BESIDE_SPAN_EM * em;
  for (const p of pieces) {
    if (!p.spanning) continue;
    const l = p.line;
    const side = (left: boolean) =>
      pieces.some(
        (q) =>
          !q.spanning &&
          Math.abs(q.line.baseline - l.baseline) <= near &&
          (left
            ? q.line.box.x + q.line.box.width <= l.box.x
            : q.line.box.x >= l.box.x + l.box.width),
      );
    if (side(true) && side(false)) out.add(p);
  }
  return out;
}

/**
 * W-422 (WP-T): a display line that S3 left in pieces (a letter-spaced or kerned title, one
 * line per few letters) spans the gutter as a whole when one of its pieces does: a piece on the
 * spanning piece's row, in display type (SPAN_CHAIN_SIZE × the page's size or more, within
 * 15 % of the spanning piece's size), that reaches within SPAN_CHAIN_GAP × its size of it (or of a piece
 * already taken) spans too. Before, the title's pieces left of the gutter went to one column
 * and those right of it to the other, and the title was read in two halves.
 */
function spanChains(pieces: Piece[], em: number): Piece[] {
  const out = [...pieces];
  const display = (l: Line) => l.size >= SPAN_CHAIN_SIZE * em;
  const taken = out.filter((p) => p.spanning && display(p.line)).map((p) => p.line);
  if (taken.length === 0) return pieces;
  for (let grew = true; grew; ) {
    grew = false;
    for (const [i, p] of out.entries()) {
      if (p.spanning || !display(p.line)) continue;
      const l = p.line;
      const near = taken.some(
        (t) =>
          sameRow(t, l) &&
          Math.abs(t.size - l.size) <= 0.15 * Math.max(t.size, l.size) &&
          Math.max(t.box.x, l.box.x) - Math.min(t.box.x + t.box.width, l.box.x + l.box.width) <=
            SPAN_CHAIN_GAP * l.size,
      );
      if (!near) continue;
      out[i] = { ...p, spanning: true };
      taken.push(l);
      grew = true;
    }
  }
  return out;
}

/**
 * W-25 (changed in WP-C): a line that spans some columns but not all, with another column's
 * text beside it (a caption or chart label under a figure over two of three columns, the
 * left column running on), parts no bands: it is read in the first column it covers. Before,
 * each such line cut the column beside it, weaving it with the captions.
 */
function besideSpans(pieces: Piece[], gutters: Gutter[], em: number): Piece[] {
  if (gutters.length < 2) return pieces;
  const columnOf = (x: number) => gutters.filter((g) => g.mid <= x).length;
  const near = BESIDE_SPAN_EM * em;
  return pieces.map((p) => {
    if (!p.spanning) return p;
    const first = columnOf(p.line.box.x);
    const last = columnOf(p.line.box.x + p.line.box.width);
    if (first === 0 && last === gutters.length) return p;
    const beside = pieces.some(
      (q) =>
        !q.spanning &&
        (q.column < first || q.column > last) &&
        Math.abs(q.line.baseline - p.line.baseline) <= near,
    );
    return beside ? { ...p, column: first, spanning: false } : p;
  });
}

/**
 * W-25 steps 3–4: lines by baseline; tab-gap pieces of one row that share a column become one
 * line again, joined by a single space (the gap stays "tab" on the run, for W-65).
 */
function joinRows(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const row of groupRows(lines)) {
    // W-25 (changed in WP-J): lines that overlap across more than half the narrower one's
    // width are stacked, not side by side: a line holding a built-up fraction has a box tall
    // enough to overlap the line above it, and was read as one row with it, the lower line
    // first ("± L𝜋 , due to … condi" + "the order of 𝜆 …"). They stay lines of their own,
    // in baseline order. Only lines of words count: a tall sign and its superscript ("´" over
    // "2") are pieces of one line of maths.
    if (stacked(row)) {
      out.push(...[...row].sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x));
      continue;
    }
    const ordered = [...row].sort((a, b) => {
      const d = overprintOrder(a, b);
      if (d !== 0) return a.dir === "rtl" ? -d : d;
      return a.dir === "rtl" ? b.box.x - a.box.x : a.box.x - b.box.x;
    });
    let current = ordered[0] as Line;
    for (const next of ordered.slice(1)) {
      // (Changed in WP-O2) Pieces of two captions (figures side by side) stay apart.
      if (next.row !== current.row || next.caption !== current.caption) {
        out.push(current);
        current = next;
        continue;
      }
      const runs = [
        ...current.runs,
        { ...(next.runs[0] as LineRun), gapBefore: "tab" as const },
        ...next.runs.slice(1),
      ];
      current = {
        ...current,
        runs,
        text: lineText(runs),
        box: unionBox([current.box, next.box]),
        dropcap: current.dropcap || next.dropcap || undefined,
      };
      if (!current.dropcap) delete current.dropcap;
    }
    out.push(current);
  }
  return out;
}

/** W-25 (WP-J): two lines of a row overlap across more than half the narrower one's width. */
const wordy = (l: Line) => l.text.trim().split(/\s+/).length > 1;

/** W-382 (WP-R2): a label this many times a line's size, set over it, is a line of its own. */
const BIG_LABEL_RATIO = 2;

/**
 * W-382 (WP-R2): a label in display type (a year over a timeline entry, a big number) whose
 * baseline sits above a line of words that it overlaps across is a line above it, not a
 * piece of its row: its tall box reaches down into the row, and read by x it came after the
 * entry's first line, between two lines of one paragraph. Only a label at least
 * BIG_LABEL_RATIO × the line's size and on a baseline over half the line's size higher
 * counts: a drop cap hangs below its first line, and a superscript is smaller.
 */
function bigLabelOver(label: Line, line: Line): boolean {
  return (
    wordy(line) &&
    label.size >= BIG_LABEL_RATIO * line.size &&
    line.baseline - label.baseline > 0.5 * line.size
  );
}

/**
 * W-220 (WP-E2): a note label ("[3]", "12", "*") drawn over a line of words on the same row
 * (overprinted on the note's first word) is read by its middle, not its left edge: over the
 * line's first half it comes before the line, not after the line's last word. 0 for pieces
 * that do not overlap, and for anything else (pieces of a formula keep left-edge order).
 */
export function overprintOrder(a: Line, b: Line): number {
  const overlap =
    Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x);
  if (overlap <= 0) return 0;
  const label = (l: Line) => NOTE_LABEL.test(l.text.trim());
  const prose = (l: Line) =>
    /^\p{L}/u.test(l.text.trim()) && (l.text.match(PROSE_WORD) ?? []).length >= 3;
  // The label sits over the line's first word: within LABEL_REACH_EM of its left edge.
  const over = (lab: Line, l: Line) =>
    label(lab) && prose(l) && lab.box.x - l.box.x <= LABEL_REACH_EM * l.size;
  if (!over(a, b) && !over(b, a)) return 0;
  const mid = (l: Line) => l.box.x + l.box.width / 2;
  return mid(a) - mid(b);
}

/** W-220: a note label: up to four digits or note signs, bracketed or bare. */
const NOTE_LABEL = /^[[(]?[\p{N}*†‡§]{1,4}[\])]?$/u;
/** W-220: how far into a line a note label drawn over it may start, in the line's ems. */
const LABEL_REACH_EM = 2;
/** W-220: a word of three letters or more. */
const PROSE_WORD = /\p{L}{3,}/gu;

function stacked(row: Line[]): boolean {
  for (let i = 0; i < row.length; i++)
    for (let j = i + 1; j < row.length; j++) {
      const p = row[i] as Line;
      const q = row[j] as Line;
      const a = p.box;
      const b = q.box;
      const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      if (overlap <= 0.5 * Math.min(a.width, b.width)) continue;
      if (wordy(p) && wordy(q)) return true;
      if (bigLabelOver(p, q) || bigLabelOver(q, p)) return true;
    }
  return false;
}

function region(
  pageIndex: number,
  kind: Region["kind"],
  band: number,
  column: number,
  lines: Line[],
): Region {
  return { pageIndex, kind, band, column, box: unionBox(lines.map((l) => l.box)), lines };
}

/**
 * W-114 (WP-O2): a figure's caption set beside a column of text (the figure beside the text),
 * or beside another figure's caption, runs on the same rows; read by baseline, the two weave
 * line by line, or the caption cuts a paragraph of the text beside it. Each such caption is
 * read whole, at the first paragraph break among the lines beside its figure (the region's
 * start counts), else after the last of them.
 */
function captionsWhole(lines: Line[], floats: FloatRegion[]): Line[] {
  let out = lines;
  for (const id of new Set(lines.flatMap((l) => (l.caption ? [l.caption] : [])))) {
    const cap = out.filter((l) => l.caption === id);
    const float = floats.find((f) => f.id === id);
    const box = unionBox([...cap.map((l) => l.box), ...(float ? [float.box] : [])]);
    const capBox = unionBox(cap.map((l) => l.box));
    const beside = (l: Line) =>
      l.caption !== id &&
      l.box.y < box.y + box.height &&
      l.box.y + l.box.height > box.y &&
      (l.box.x + l.box.width <= capBox.x || l.box.x >= capBox.x + capBox.width);
    const rest = out.filter((l) => l.caption !== id);
    const at = rest.flatMap((l, i) => (beside(l) ? [i] : []));
    const first = at[0];
    const last = at.at(-1);
    if (first === undefined || last === undefined) continue;
    // Only a caption that weaves with them or sits among them moves.
    const i0 = out.indexOf(cap[0] as Line);
    const i1 = out.indexOf(cap.at(-1) as Line);
    const mixed =
      out.slice(i0, i1 + 1).some((l) => l.caption !== id) ||
      (i0 > out.indexOf(rest[first] as Line) && i0 < out.indexOf(rest[last] as Line));
    if (!mixed) continue;
    let k = last + 1;
    for (let j = first; j <= last; j++)
      if (j === 0 || paragraphBreak(rest[j - 1] as Line, rest[j] as Line)) {
        k = j;
        break;
      }
    // W-261 (WP-I): a caption tied to a picture that is no float (S16's side captions) waits
    // for the paragraph beside it to end, at the next break or the region's end.
    if (!float && k === last + 1) {
      k = rest.length;
      for (let j = last + 1; j < rest.length; j++)
        if (paragraphBreak(rest[j - 1] as Line, rest[j] as Line)) {
          k = j;
          break;
        }
    }
    out = [...rest.slice(0, k), ...cap, ...rest.slice(k)];
  }
  return out;
}

/** WP-O2: `b` starts a paragraph after `a`: `a` ends a sentence and `b` is indented or `a` is short. */
function paragraphBreak(a: Line, b: Line): boolean {
  if (a.caption || b.caption) return false;
  if (!/[.!?:]["')\]’”]?$/.test(a.text.trim())) return false;
  const em = b.size;
  return b.box.x > a.box.x + 0.5 * em || a.box.x + a.box.width < b.box.x + b.box.width - 2 * em;
}

// ---------------------------------------------------------------------------------------------

function chars(line: Line): number {
  return line.text.replace(/\s/g, "").length;
}

function medianSize(lines: Line[]): number {
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 10;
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
