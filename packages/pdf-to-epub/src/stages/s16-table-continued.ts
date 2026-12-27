// W-2155: a table that goes on over the page often doesn't print its headings again. The first
// row of the new page is then a row of data, and read as headings it would stand over every
// figure below it. This runs once every page has its tables.

import type { Box, FloatRegion, Line, PageLines, TableGrid } from "../types.ts";
import { firstRowsApart } from "./s16-tables.ts";

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;

/** W-2155: a column stands where one did when they share this much of the narrower one. */
const COLUMN_SHARED = 0.5;

interface Column {
  from: number;
  to: number;
}

/** Where the words of each column stand, over all rows; nothing for a column with no words. */
function columnsOf(grid: TableGrid): Array<Column | undefined> {
  const count = Math.max(...grid.rows.map((r) => r.reduce((n, c) => n + (c.span ?? 1), 0)));
  const cols = new Array<Column | undefined>(count).fill(undefined);
  for (const row of grid.rows) {
    let c = 0;
    for (const cell of row) {
      if ((cell.span ?? 1) === 1)
        for (const { box } of cell.lines) {
          const at = cols[c];
          cols[c] = {
            from: Math.min(at?.from ?? box.x, box.x),
            to: Math.max(at?.to ?? right(box), right(box)),
          };
        }
      c += cell.span ?? 1;
    }
  }
  return cols;
}

/** The same columns, in the same places from the left edge of the first one. */
function sameColumns(a: TableGrid, b: TableGrid): boolean {
  const [up, down] = [columnsOf(a), columnsOf(b)];
  if (up.length !== down.length) return false;
  const pairs = up.flatMap((u, i) => (u && down[i] ? [[u, down[i]] as [Column, Column]] : []));
  if (pairs.length < 2 || 2 * pairs.length < up.length) return false;
  // Facing pages may have different margins.
  const [u0, d0] = pairs[0] as [Column, Column];
  const shift = u0.from - d0.from;
  return pairs.every(([u, d]) => {
    const shared = Math.min(u.to, d.to + shift) - Math.max(u.from, d.from + shift);
    return shared >= COLUMN_SHARED * Math.min(u.to - u.from, d.to - d.from);
  });
}

const textOf = (lines: Line[]) =>
  lines
    .map((l) => l.text)
    .join("")
    .replace(/[^\p{L}\d]/gu, "")
    .toLowerCase();

/** The words of the first `n` rows, cell by cell. */
const namesIn = (grid: TableGrid, n: number): string[] =>
  grid.rows
    .slice(0, n)
    .flatMap((r) => r.map((c) => textOf(c.lines)))
    .filter((t) => /\p{L}/u.test(t));

/** The page's own text, over or under a table: not its furniture, but another float's words. */
const textBeside = (page: PageLines, f: FloatRegion, over: boolean): Line[] =>
  page.lines.filter(
    (l) =>
      l.float !== f.id &&
      (!l.furniture || l.furniture === "float") &&
      l.text.trim() !== "" &&
      (over ? bottom(l.box) <= f.box.y + 1 : l.box.y >= bottom(f.box) - 1),
  );

/** Nothing follows the table on its page but footnotes: no larger, the first with a mark. */
function endsPage(page: PageLines, f: FloatRegion): boolean {
  const under = textBeside(page, f, false).sort((a, b) => a.baseline - b.baseline);
  if (!under.length) return true;
  const sizes = (f.grid?.rows ?? []).flat().flatMap((c) => c.lines.map((l) => l.size));
  const size = sizes.sort((a, b) => a - b)[sizes.length >> 1] ?? 0;
  const mark = /^\s*(?:\d{1,3}|[*\u2020\u2021]+)\s?[^\d.):\s]/u;
  return mark.test(under[0]?.text ?? "") && under.every((l) => l.size <= size);
}

/** W-2155: tables that go on from the page before keep no row of data as their headings. */
export function continuedTables(pages: PageLines[], floats: FloatRegion[]): number {
  let changed = 0;
  let before: { page: number; table: FloatRegion; names: string[] } | undefined;
  for (const page of pages) {
    const tables = floats
      .filter((f) => f.pageIndex === page.index && f.kind === "table" && f.grid)
      .sort((a, b) => a.box.y - b.box.y);
    const first = tables[0];
    const last = tables.at(-1);
    let goesOn: string[] | undefined;
    if (
      first?.grid &&
      before?.table.grid &&
      before.page === page.index - 1 &&
      !first.caption?.length &&
      !first.grid.lead?.length &&
      !textBeside(page, first, true).length &&
      sameColumns(before.table.grid, first.grid)
    ) {
      const { names } = before;
      const own = namesIn(first.grid, first.grid.head + 1);
      // Headings printed again share a name with those of the page before.
      if (!own.some((t) => names.includes(t)) && !firstRowsApart(first.grid, page)) {
        goesOn = names;
        if (first.grid.head) {
          first.grid.head = 0;
          changed++;
        }
      }
    }
    before = undefined;
    if (last?.grid && endsPage(page, last)) {
      // The row under the headings may be a second one of them.
      const names =
        last === first && goesOn
          ? goesOn
          : last.grid.head
            ? namesIn(last.grid, last.grid.head + 1)
            : [];
      before = { page: page.index, table: last, names };
    }
  }
  return changed;
}

/** W-2158: cells of a row stand apart by this much of the type's size; words of a line don't. */
const CELL_GAP = 0.6;

/** W-2158: a row outside the table stands no further from its first row than this many rows. */
const ROW_REACH = 1.35;

const baselineOf = (row: TableGrid["rows"][number]): number =>
  Math.min(...row.flatMap((c) => c.lines.map((l) => l.baseline)));

/**
 * W-2158: a table whose first rows were left outside it. When the line right over it, as far up
 * as its rows stand apart, has words in three of its columns or more and none across two, the
 * table did not start where it was cut, and its first row names nothing.
 */
export function cutBelowHeadings(pages: PageLines[], floats: FloatRegion[]): number {
  let changed = 0;
  for (const f of floats) {
    const { grid } = f;
    const page = pages.find((p) => p.index === f.pageIndex);
    if (f.kind !== "table" || !page || !grid?.head || grid.lead?.length || grid.rows.length < 3)
      continue;
    const [first, second] = grid.rows.map(baselineOf) as [number, number];
    const over = textBeside(page, f, true).filter((l) => !l.caption);
    const last = Math.max(...over.map((l) => l.baseline));
    if (!(first - last <= ROW_REACH * (second - first))) continue;
    const cols = columnsOf(grid);
    const runs = over
      .filter((l) => last - l.baseline <= 0.3 * l.size)
      .flatMap((l) => l.runs.filter((r) => r.text.trim()).map((r) => ({ ...r, size: l.size })))
      .sort((a, b) => a.x - b.x);
    const at = runs.map((r) =>
      cols.flatMap((c, i) => (c && r.x < c.to && r.x + r.width > c.from ? [i] : [])),
    );
    if (at.some((hit) => hit.length > 1) || new Set(at.flat()).size < 3) continue;
    // Words of a line of text may fall one to a column, but no wide gaps part them.
    const own: Array<{ text: string; first: boolean; to: number }> = [];
    for (const r of runs) {
      const cell = own.at(-1);
      const first = r.x < (cols[0]?.to ?? 0);
      if (!cell || r.x - cell.to >= CELL_GAP * r.size) own.push({ text: "", first, to: 0 });
      const to = own.at(-1) as (typeof own)[number];
      to.text += r.text;
      to.to = r.x + r.width;
    }
    if (own.length < 3) continue;
    // Figures over a row of words end another table: the words are this one's headings.
    const ends = own.filter((c) => !c.first && /^[^\p{L}]*\d[^\p{L}]*$/u.test(c.text)).length >= 2;
    if (ends && !grid.rows[0]?.slice(1).some((c) => c.lines.some((l) => /\d/.test(l.text))))
      continue;
    grid.head = 0;
    changed++;
  }
  return changed;
}

/** W-2350: a table drawn over two facing pages has this many rows on both, or more. */
const FACING_ROWS = 4;

/** W-2350: a rule of the table reaches this close to the page's edge at the fold, in points. */
const FOLD_REACH = 2;

/**
 * W-2350: a table drawn over two facing pages: the rules of its left half run off the page at the
 * fold, those of its right half start there, and their rows stand on the same lines. The rows'
 * names are printed in the left half only: the right half gets them too, or its first figure stood
 * for the name of its row.
 */
export function facingTables(pages: PageLines[], floats: FloatRegion[]): number {
  let changed = 0;
  const only = (page: PageLines | undefined) => {
    const own = floats.filter((f) => f.pageIndex === page?.index && f.kind === "table" && f.grid);
    return own.length === 1 ? own[0] : undefined;
  };
  const named = (row: TableGrid["rows"][number]) =>
    (row[0]?.span ?? 1) === 1 && /\p{L}/u.test(textOf(row[0]?.lines ?? []));
  for (const page of pages) {
    const next = pages.find((p) => p.index === page.index + 1);
    const [a, b] = [only(page), only(next)];
    if (!next || !a?.grid || !b?.grid || b.caption?.length || b.grid.lead?.length) continue;
    const rulesOf = (p: PageLines, f: FloatRegion) =>
      (p.paths ?? [])
        .map((q) => q.box)
        .filter((q) => q.height <= 2 && q.y >= f.box.y - 2 && q.y <= bottom(f.box) + 2);
    const off = rulesOf(page, a).filter((q) => right(q) >= page.width - FOLD_REACH);
    const on = rulesOf(next, b).filter((q) => q.x <= FOLD_REACH);
    if (off.length < FACING_ROWS || on.length < FACING_ROWS) continue;
    const size = a.grid.rows.flat().find((c) => c.lines.length)?.lines[0]?.size ?? 0;
    const left = a.grid.rows.filter((r) => r.some((c) => c.lines.length));
    const pairs = b.grid.rows.map((row) => {
      const y = baselineOf(row);
      return left.find((r) => Math.abs(baselineOf(r) - y) <= 0.3 * size);
    });
    const met = pairs.filter((r) => r).length;
    // A second line of figures (their errors) may have nothing beside it in the left half.
    if (met < FACING_ROWS || met < 0.9 * pairs.length) continue;
    if (left.some((r) => !pairs.includes(r)) || b.grid.rows.slice(b.grid.head).some(named))
      continue;
    if (pairs.slice(b.grid.head).filter((r) => r && named(r)).length < FACING_ROWS) continue;
    b.grid.rows = b.grid.rows.map((row, i) => {
      const name = i >= (b.grid?.head ?? 0) && pairs[i]?.[0];
      return [{ lines: name ? [...name.lines] : [] }, ...row];
    });
    if (b.grid.columns) b.grid.columns.unshift(b.box.x);
    changed++;
  }
  return changed;
}
