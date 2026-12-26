// W-2212. The name of a group of rows printed sideways in one tall cell beside them. S2 keeps
// turned text apart from the page's lines, so the cell was empty and the name nowhere.

import { RULE_MAX_THICK_PT } from "../constants.ts";
import type { Box, Line, PageLines, TableGrid } from "../types.ts";
import { type SidewaysLines, turnBox, turnBoxBack } from "./s2-sideways.ts";
import { turnedBox } from "./s16-floats.ts";

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const middle = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const holds = (b: Box, p: { x: number; y: number }) =>
  p.x > b.x && p.x < right(b) && p.y > b.y && p.y < bottom(b);
/** How far, in points, a stroke may stand from the end of the one that it meets. */
const MEET = 2;

/**
 * The cell drawn around a box: the nearest strokes on its four sides. A cell that goes on over the
 * page has no stroke there: it ends with the table.
 */
function drawnCell(b: Box, strokes: Box[], table: Box): Box | undefined {
  const m = middle(b);
  const across = strokes.filter(
    (s) => s.height <= RULE_MAX_THICK_PT && s.x <= m.x + MEET && right(s) >= m.x - MEET,
  );
  const down = strokes.filter(
    (s) => s.width <= RULE_MAX_THICK_PT && s.y <= m.y + MEET && bottom(s) >= m.y - MEET,
  );
  // A stroke drawn through it: it stands in no one cell.
  if (across.some((s) => s.y > b.y + MEET && bottom(s) < bottom(b) - MEET)) return undefined;
  const x0 = Math.max(...down.map((s) => middle(s).x).filter((x) => x <= b.x + MEET));
  const x1 = Math.min(...down.map((s) => middle(s).x).filter((x) => x >= right(b) - MEET));
  const rows = [table.y, ...across.map((s) => middle(s).y), bottom(table)];
  const y0 = Math.max(...rows.filter((y) => y <= b.y + MEET));
  const y1 = Math.min(...rows.filter((y) => y >= bottom(b) - MEET));
  const cell = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  return Number.isFinite(cell.width) && Number.isFinite(cell.height) ? cell : undefined;
}

/** The first row beside a cell and the cell's column, where the cells in it are all empty. */
function emptyCell(grid: TableGrid, cell: Box): { row: number; col: number } | undefined {
  const beside = grid.rows.flatMap((cells, row) => {
    const own = cells.flatMap((c) => c.lines);
    const inside = own.filter((l) => middle(l.box).y > cell.y && middle(l.box).y < bottom(cell));
    return row >= grid.head && own.length && 2 * inside.length > own.length ? [{ row, cells }] : [];
  });
  const first = beside[0];
  if (!first || beside.length < 2) return undefined;
  if (beside.some(({ cells }) => cells.some((c) => (c.span ?? 1) > 1))) return undefined;
  // Right-to-left tables count their columns from the right.
  const fits = (col: number, rtl: boolean) =>
    beside.every(({ cells }) =>
      cells.every((c, k) =>
        c.lines.every((l) => {
          if (k === col) return l.text.trim() === "";
          return k < col === !rtl ? middle(l.box).x < cell.x : middle(l.box).x > right(cell);
        }),
      ),
    );
  const cols = first.cells.flatMap((_, col) => (fits(col, false) || fits(col, true) ? [col] : []));
  return cols.length === 1 ? { row: first.row, col: cols[0] as number } : undefined;
}

/**
 * W-2212: writes the names printed sideways in the drawn, empty cells of a page's tables into the
 * first row beside them, and takes them out of the page's turned text. Returns how many.
 */
export function placeSideNames(page: PageLines, sideways: SidewaysLines[]): number {
  const strokes = (page.paths ?? []).filter((p) => !p.furniture).map((p) => p.box);
  let placed = 0;
  for (const { grid, box, id } of page.floats ?? []) {
    if (!grid) continue;
    const cells = new Map<string, { cell: Box; lines: Line[]; from: SidewaysLines }>();
    for (const from of sideways)
      for (const l of from.page.lines) {
        const b = turnBoxBack(l.box, from.turn, page.width, page.height);
        if (!/\p{L}/u.test(l.text) || !holds(box, middle(b))) continue;
        const cell = drawnCell(b, strokes, box);
        if (!cell) continue;
        const key = [cell.x, cell.y, from.turn].map(Math.round).join();
        const known = cells.get(key);
        if (known) known.lines.push(l);
        else cells.set(key, { cell, lines: [l], from });
      }
    for (const { cell, lines, from } of cells.values()) {
      const at = emptyCell(grid, cell);
      if (!at) continue;
      const row = grid.rows[at.row] as TableGrid["rows"][number];
      const baseline = Math.min(...row.flatMap((c) => c.lines.map((l) => l.baseline)));
      const names = [...lines].sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x);
      (row[at.col] as TableGrid["rows"][number][number]).lines = names.map((l, i) => {
        const dx = cell.x + 1 - l.box.x;
        const dy = baseline + i * l.size - l.baseline;
        const move = <T extends { x: number; y: number }>(b: T) => ({
          ...b,
          x: b.x + dx,
          y: b.y + dy,
        });
        return {
          ...l,
          pageIndex: page.index,
          float: id,
          box: move(l.box),
          baseline: l.baseline + dy,
          runs: l.runs.map((r) => ({ ...move(r), baseline: r.baseline + dy })),
        };
      });
      const own = new Set(names);
      from.page.lines = from.page.lines.filter((l) => !own.has(l));
      page.rotated = page.rotated.filter((r) => {
        const at = middle(turnBox(turnedBox(r), from.turn, page.width, page.height));
        return !names.some((l) =>
          holds({ ...l.box, y: l.box.y - 1, height: l.box.height + 2 }, at),
        );
      });
      placed++;
    }
  }
  return placed;
}
