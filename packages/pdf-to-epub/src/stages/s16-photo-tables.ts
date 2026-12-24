// W-1781 A framed table with a photo in each row. Found with S16's graphic clusters.

import type { Box, Line, LineRun, PageLines, PathBox, TableGrid } from "../types.ts";
import { lineText } from "./s2-characters.ts";
import { CELL_RULE_COVER } from "./s16-diagrams.ts";
import { COLUMN_GAP_EM } from "./s16-tables.ts";

/** W-1781: a photo in a cell is at least this large both ways (× B); less is an icon. */
export const PHOTO_MIN_EM = 2;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map(right)) - x,
    height: Math.max(...boxes.map(bottom)) - y,
  };
};
const centreIn = (l: Box, b: Box) => {
  const x = l.x + l.width / 2;
  const y = l.y + l.height / 2;
  return x >= b.x && x <= right(b) && y >= b.y && y <= bottom(b);
};

/** The distinct places of a set of rules, in order. */
function places(at: number[], tol: number): number[] {
  const out: number[] = [];
  for (const v of [...at].sort((a, b) => a - b)) if (v - (out.at(-1) ?? -1e9) > tol) out.push(v);
  return out;
}

/**
 * W-1781: rows of text with a photo in a column of its own, every cell framed. W-601 takes no
 * cluster that holds a picture, so such a table became one picture of its photos and its words.
 * The frames say all: every cell has its four rules drawn (none is merged), nothing else is
 * painted but the photos, no word crosses a rule or lies on a photo, no cell holds two columns, each photo stands inside
 * one cell, and under an optional first row of names the photos' columns hold only photos and
 * the others only words. Returns the cells, each photo's box in its own, or nothing.
 */
export function photoTable(
  page: PageLines,
  paths: PathBox[],
  lines: Line[],
  box: Box,
  thin: number,
  B: number,
): TableGrid | undefined {
  const photos = page.images.map((im) => im.box).filter((b) => centreIn(b, box));
  if (!photos.length || !lines.length) return undefined;
  if (photos.some((b) => Math.min(b.width, b.height) < PHOTO_MIN_EM * B)) return undefined;
  const ups = paths.map((p) => p.box).filter((b) => b.width <= thin && b.height > b.width);
  const levels = paths.map((p) => p.box).filter((b) => b.height <= thin && b.width >= b.height);
  if (ups.length + levels.length < paths.length) return undefined;
  const xs = places(
    ups.map((b) => b.x + b.width / 2),
    thin,
  );
  const ys = places(
    levels.map((b) => b.y + b.height / 2),
    thin,
  );
  if (xs.length < 3 || ys.length < 3) return undefined;
  const drawn = (upright: boolean, at: number, from: number, to: number) => {
    let cover = 0;
    let end = from;
    const spans = (upright ? ups : levels)
      .filter((b) => Math.abs((upright ? b.x + b.width / 2 : b.y + b.height / 2) - at) <= thin)
      .map((b) => (upright ? [b.y, bottom(b)] : [b.x, right(b)]) as [number, number])
      .sort((a, b) => a[0] - b[0]);
    for (const [a, b] of spans) {
      const s = Math.max(a, end);
      const e = Math.min(b, to);
      if (e > s) cover += e - s;
      end = Math.max(end, e);
    }
    return cover >= CELL_RULE_COVER * (to - from);
  };
  const pairs = (v: number[]) => v.slice(1).map((b, i) => [v[i] as number, b] as const);
  const cols = pairs(xs);
  const bands = pairs(ys);
  if (!xs.every((x) => bands.every(([a, b]) => drawn(true, x, a, b)))) return undefined;
  if (!ys.every((y) => cols.every(([a, b]) => drawn(false, y, a, b)))) return undefined;

  const cells = bands.map(() =>
    cols.map(() => ({ runs: new Map<Line, LineRun[]>(), photo: [] as Box[] })),
  );
  const find = (b: Box) => {
    const y = b.y + b.height / 2;
    const row = bands.findIndex(([a, e]) => y > a && y < e);
    const col = cols.findIndex(([a, e]) => b.x >= a - thin && right(b) <= e + thin);
    return cells[row]?.[col];
  };
  for (const b of photos) {
    const cell = find(b);
    if (!cell || !bands.some(([a, e]) => b.y >= a - thin && bottom(b) <= e + thin))
      return undefined;
    cell.photo.push(b);
  }
  for (const line of lines)
    for (const run of line.runs) {
      if (!run.text.trim()) continue;
      const cell = find(run);
      if (!cell || photos.some((b) => centreIn(run, b))) return undefined;
      cell.runs.set(line, [...(cell.runs.get(line) ?? []), run]);
    }
  // Two columns with no rule between them would run together as one cell.
  const parted = (runs: LineRun[]) =>
    runs.some((a) =>
      runs.some(
        (b) =>
          b.x > a.x &&
          Math.abs(a.baseline - b.baseline) < 0.5 * B &&
          b.x - right(a) >= COLUMN_GAP_EM * B &&
          !runs.some(
            (c) => c !== a && c.x > a.x && c.x < b.x && Math.abs(a.baseline - c.baseline) < 0.5 * B,
          ),
      ),
    );
  if (cells.flat().some((c) => parted([...c.runs.values()].flat()))) return undefined;
  const head = cells[0]?.every((c) => c.runs.size && !c.photo.length) ? 1 : 0;
  const body = cells.slice(head);
  const kinds = cols.map((_, c) => {
    const words = body.filter((r) => r[c]?.runs.size).length;
    const pictures = body.filter((r) => r[c]?.photo.length).length;
    return words && pictures ? "mixed" : pictures ? "photos" : words ? "words" : "empty";
  });
  if (kinds.includes("mixed") || !kinds.includes("photos")) return undefined;
  // A photo's row says what it shows: some column of words is filled beside each.
  if (!body.every((r) => !r.some((c) => c.photo.length) || r.some((c) => c.runs.size)))
    return undefined;
  return {
    head,
    rows: cells.map((row) =>
      row.map(({ runs, photo }) => ({
        lines: [...runs]
          .map(([line, own]) =>
            own.length === line.runs.length
              ? line
              : { ...line, runs: own, text: lineText(own), box: union(own) },
          )
          .sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x),
        ...(photo.length ? { photos: photo } : {}),
      })),
    ),
  };
}
