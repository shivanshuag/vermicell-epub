// S6, listings: a program's lines are read whole and in order. Columns are looked for in blank
// space, and a listing has much of it: comments set out to the right, the indent of a block, the
// columns of a program's output. In typewriter type every character starts on one grid, so a
// piece after a gap can be told from another column's line.

import type { Line, LineRun, PageLayout, PageLines, Region } from "../types.ts";
import { allMono } from "./s9-paragraphs.ts";

/** W-2066: a listing's rows follow each other within this many type sizes (a blank line or two). */
const ROW_STEP_EM = 4;
/** W-2066: a piece starts this close to the character grid, in characters. */
const GRID_TOL = 0.12;
/** W-2066: the character width is measured on runs of this many characters or more. */
const WIDTH_MIN_CHARS = 6;
/** W-2066, W-2068: rows this long still fit on a small screen, in characters. */
export const CODE_ALIGNED_MAX_CHARS = 40;
/** W-2066, W-2068: what is left of the blank space between a listing's columns, in characters. */
export const CODE_COLUMN_GAP = 2;
/** W-2066: a comment at the end of a program's line, by the sign that starts it. */
const COMMENT = /^(?:\/\/|\/\*|\(\*|<!--|\{-|(?:#+|--+|;+|%+|!+|')(?:\s|$))/u;

const right = (l: { box: { x: number; width: number } }) => l.box.x + l.box.width;

/** The width of a character, from the runs long enough to measure it. */
function charWidth(lines: Line[]): number | undefined {
  let width = 0;
  let chars = 0;
  for (const r of lines.flatMap((l) => l.runs)) {
    const n = [...r.text].length;
    if (n < WIDTH_MIN_CHARS) continue;
    width += r.width;
    chars += n;
  }
  return chars ? width / chars : undefined;
}

/** The page's rows, top to bottom, each left to right. */
function rowsOf(lines: Line[]): Line[][] {
  const rows = new Map<number, Line[]>();
  for (const l of lines) {
    const row = rows.get(l.row);
    if (row) row.push(l);
    else rows.set(l.row, [l]);
  }
  return [...rows.values()]
    .map((row) => row.sort((a, b) => a.box.x - b.box.x))
    .sort((a, b) => (a[0] as Line).baseline - (b[0] as Line).baseline);
}

/** A listing's rows and the blank space inside it. */
interface Listing {
  rows: Line[][];
  from: number;
  to: number;
}

/**
 * W-2066: the page's listings that columns could be read into: rows all in typewriter type, one
 * under the other, with blank space down the page inside them. A listing of the page's one
 * column, not two columns' listings side by side: the page's other text runs through that space
 * more often than it stops at both sides of it, and each piece after a gap is on the character
 * grid of the row's start. Columns that a small screen can't show side by side are left to the
 * search for columns.
 */
export function listings(lines: Line[]): Listing[] {
  const rows = rowsOf(lines);
  const code = rows.map((row) => row.every((l) => l.dir === "ltr" && !l.caption && allMono(l)));
  if (!code.includes(true) || !code.includes(false)) return [];
  const others = rows.filter((_, i) => !code[i]);
  const out: Listing[] = [];
  for (let i = 0; i < rows.length; ) {
    if (!code[i]) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < rows.length && code[j]) {
      const a = (rows[j - 1] as Line[])[0] as Line;
      const b = (rows[j] as Line[])[0] as Line;
      if (b.baseline - a.baseline > ROW_STEP_EM * a.size) break;
      j++;
    }
    const block = rows.slice(i, j);
    i = j;
    if (block.length < 2) continue;
    // The blank space: from the end of the shortest first piece to the last start of a piece.
    const from = Math.min(...block.map((row) => right(row[0] as Line)));
    const to = Math.max(...block.map((row) => (row.at(-1) as Line).box.x));
    if (from >= to) continue;
    let through = 0;
    let apart = 0;
    for (const row of others) {
      if (row.some((l) => l.box.x <= from && right(l) >= to)) through++;
      else if (row.some((l) => right(l) <= to) && row.some((l) => l.box.x >= from)) apart++;
    }
    if (through <= apart) continue;
    const width = charWidth(block.flat());
    const onGrid = (row: Line[]) =>
      row.slice(1).every((l) => {
        const at = (l.box.x - (row[0] as Line).box.x) / (width as number);
        return Math.abs(at - Math.round(at)) <= GRID_TOL;
      });
    if (block.some((row) => row.length > 1) && !(width && block.every(onGrid))) continue;
    if (width && !columnsFit(block, width)) continue;
    out.push({ rows: block, from, to });
  }
  return out;
}

/**
 * The second column of a listing can stand beside the first on a small screen: it has one left
 * edge (a program set beside another has indents of its own), and the longest row fits once the
 * blank space is narrowed. A comment is no column: it belongs to its line at any length.
 */
function columnsFit(block: Line[][], width: number): boolean {
  const paired = block.filter((row) => row[1] && !COMMENT.test(row[1].text));
  if (!paired.length) return true;
  const left = Math.min(...block.map((row) => (row[0] as Line).box.x));
  const cell = (x: number) => Math.round((x - left) / width);
  const start = Math.min(...paired.map((row) => cell((row[1] as Line).box.x)));
  let first = 0;
  let second = 0;
  for (const row of block) {
    for (const [i, l] of row.entries()) {
      const at = cell(l.box.x);
      if (at < start) first = Math.max(first, cell(right(l)));
      else if (i < 2 && at > start && !COMMENT.test(l.text)) return false;
      else if (!COMMENT.test(l.text)) second = Math.max(second, cell(right(l)) - start);
    }
  }
  return first + CODE_COLUMN_GAP + second <= CODE_ALIGNED_MAX_CHARS;
}

/** The page with each row of a listing as one run over its blank space, and the way back. */
export function wholeListings(page: PageLines): {
  page: PageLines;
  restore: (layout: PageLayout) => PageLayout;
} {
  const found = listings(page.lines.filter((l) => !l.furniture && l.text !== ""));
  if (!found.length) return { page, restore: (layout) => layout };
  const whole = new Map<Line, Line>();
  const rest = new Set<Line>();
  const own = new Map<LineRun, Line[]>();
  for (const block of found) {
    for (const row of block.rows) {
      const first = row[0] as Line;
      // No wider than that: a longer row could close the gutter to a note beside the listing.
      const x = Math.min(first.box.x, block.from);
      const width = Math.max(right(row.at(-1) as Line), block.to) - x;
      const text = row.map((l) => l.text).join(" ");
      const run: LineRun = { ...(first.runs[0] as LineRun), text, x, width };
      own.set(run, row);
      whole.set(first, { ...first, runs: [run], text, box: { ...first.box, x, width } });
      for (const l of row.slice(1)) rest.add(l);
    }
  }
  const back = (l: Line): Line => {
    const row = own.get(l.runs[0] as LineRun);
    return row ? joined(row) : l;
  };
  return {
    page: {
      ...page,
      lines: page.lines.filter((l) => !rest.has(l)).map((l) => whole.get(l) ?? l),
    },
    restore: (layout) => ({
      ...layout,
      regions: layout.regions.map((r) => withLines(r, r.lines.map(back))),
    }),
  };
}

/** The pieces of a row as one line; the gaps stay tab gaps. */
function joined(row: Line[]): Line {
  const first = row[0] as Line;
  if (row.length === 1) return first;
  const runs = row.flatMap((l, i) =>
    l.runs.map((r, k) => (i && !k ? { ...r, gapBefore: "tab" as const } : r)),
  );
  const y = Math.min(...row.map((l) => l.box.y));
  const width = right(row.at(-1) as Line) - first.box.x;
  const height = Math.max(...row.map((l) => l.box.y + l.box.height)) - y;
  return {
    ...first,
    runs,
    text: row.map((l) => l.text).join(" "),
    box: { x: first.box.x, y, width, height },
  };
}

function withLines(r: Region, lines: Line[]): Region {
  if (lines.every((l, i) => l === r.lines[i])) return r;
  const x = Math.min(...lines.map((l) => l.box.x));
  const y = Math.min(...lines.map((l) => l.box.y));
  const width = Math.max(...lines.map(right)) - x;
  const height = Math.max(...lines.map((l) => l.box.y + l.box.height)) - y;
  return { ...r, lines, box: { x, y, width, height } };
}
