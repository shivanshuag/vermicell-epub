// W-1830…W-1832: pictures and tables that share a region. A table written as cells is not drawn,
// so a picture inside its box would be shown nowhere.

import {
  BACKGROUND_AREA,
  CAPTION_MAX_GAP_LP,
  RULE_ASPECT,
  RULE_MAX_THICK_PT,
  TABLE_MIN_CELL_ROWS,
} from "../constants.ts";
import type { Box, Line, PageLines, RawImage, TableGrid } from "../types.ts";
import { PHOTO_MIN_EM } from "./s16-photo-tables.ts";

/** W-1830: a rule that closes a table runs across at least this share of its region's width. */
const FULL_RULE_SHARE = 0.9;
/** W-1831, W-1832: a rule of the table runs across at least this share of its width. */
const TABLE_RULE_SHARE = 0.5;
/** W-1830, W-1832: a ruled table has at least this many of them. */
const TABLE_RULES = 2;
/** W-1830: a note under a table's last rule has at least this many words; less is a label. */
const NOTE_WORDS = 3;
/** W-1831: at least this share of a picture's width lies in its cell's column. */
const CELL_SHARE = 0.8;
/** W-1831: a mark (a tick, a dot) in a cell of its own is at least this large both ways. */
const MARK_MIN_EM = 0.5;
/** W-1832: a picture with at least this share of the region's words on it is what they label. */
const LABEL_SHARE = 0.5;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const midY = (b: Box) => b.y + b.height / 2;
const midX = (b: Box) => b.x + b.width / 2;
const centreIn = (a: Box, b: Box, tol = 1) =>
  midX(a) >= b.x - tol &&
  midX(a) <= right(b) + tol &&
  midY(a) >= b.y - tol &&
  midY(a) <= bottom(b) + tol;
const xOverlap = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
const yOverlap = (a: Box, b: Box) => Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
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

/**
 * The pictures in a box that are content: not a stencil, a page's repeated image or background,
 * a strip, or an icon. With `marks`, the icons only.
 */
export function contentPictures(
  page: PageLines,
  box: Box,
  repeated: ReadonlySet<string>,
  B: number,
  marks = false,
): RawImage[] {
  return page.images.filter(({ id, box: b, mask }) => {
    const shown =
      Math.max(0, Math.min(right(b), page.width) - Math.max(b.x, 0)) *
      Math.max(0, Math.min(bottom(b), page.height) - Math.max(b.y, 0));
    const [short, long] = [Math.min(b.width, b.height), Math.max(b.width, b.height)];
    return (
      !mask &&
      !repeated.has(id) &&
      centreIn(b, box) &&
      short >= (marks ? MARK_MIN_EM : PHOTO_MIN_EM) * B &&
      !(marks && short >= PHOTO_MIN_EM * B) &&
      long <= RULE_ASPECT * short &&
      shown < BACKGROUND_AREA * page.width * page.height
    );
  });
}

/** The heights at which level rules run across at least this share of a box. */
function levelRules(page: PageLines, box: Box, share = TABLE_RULE_SHARE): number[] {
  const at: Array<{ y: number; cover: number }> = [];
  const pieces = (page.paths ?? [])
    .map((p) => p.box)
    .filter((b) => b.height <= RULE_MAX_THICK_PT && b.width > b.height && centreIn(b, box, 2))
    .sort((a, b) => midY(a) - midY(b));
  for (const b of pieces) {
    const last = at.at(-1);
    if (last && midY(b) - last.y <= RULE_MAX_THICK_PT) last.cover += b.width;
    else at.push({ y: midY(b), cover: b.width });
  }
  return at.filter((r) => r.cover >= share * box.width).map((r) => r.y);
}

interface TableCaption {
  kind: string;
  box: Box;
  lines: Line[];
}

/**
 * W-1830: a table and a captioned figure stacked under or over it, taken for one region, are two.
 * All the table's rules (two, or one and a table caption) and rows lie on one side of the
 * pictures; a figure caption stands beside the pictures or was given to the region. Each part
 * keeps its own caption. `captions` are those no other region has.
 */
export function cutStackedFigure<C extends TableCaption>(
  page: PageLines,
  lines: Line[],
  region: { box: Box; caption?: C },
  captions: C[],
  repeated: ReadonlySet<string>,
  m: { bodySize: number; linePitch: number },
): { table: { box: Box; caption?: C }; figure: { box: Box; caption: C } } | undefined {
  const B = m.bodySize;
  const { box } = region;
  const pictures = contentPictures(page, box, repeated, B);
  // Shorter rules part a figure's panels, or a table's group heads.
  const rules = levelRules(page, box, FULL_RULE_SHARE);
  if (!pictures.length || !rules.length) return undefined;
  const block = union(pictures.map((p) => p.box));
  const under = rules.every((y) => y <= block.y + B);
  if (!under && !rules.every((y) => y >= bottom(block) - B)) return undefined;
  const edge = under ? Math.max(...rules) : Math.min(...rules);
  const own = lines.filter((l) => centreIn(l.box, box));
  const table = own.filter((l) => (under ? midY(l.box) < edge : midY(l.box) > edge));
  const rows = new Map<number, number>();
  for (const l of table) rows.set(l.row, (rows.get(l.row) ?? 0) + 1);
  if ([...rows.values()].filter((n) => n > 1).length < TABLE_MIN_CELL_ROWS) return undefined;
  // The table's notes follow its last rule line by line.
  let end = edge;
  if (under)
    for (const l of own
      .filter((l) => midY(l.box) >= edge && bottom(l.box) <= block.y + 1)
      .sort((a, b) => a.box.y - b.box.y)) {
      if (l.box.y - end > m.linePitch || l.text.split(/\s+/u).length < NOTE_WORDS) break;
      table.push(l);
      end = Math.max(end, bottom(l.box));
    }
  const rest = own.filter((l) => !table.includes(l));
  const drawn = (page.paths ?? [])
    .map((p) => p.box)
    .filter((b) => centreIn(b, box) && (under ? b.y > end : bottom(b) < edge));
  const figure = union([block, ...drawn, ...rest.map((l) => l.box)]);
  const ruled = (page.paths ?? [])
    .map((p) => p.box)
    .filter((b) => centreIn(b, box) && (under ? midY(b) <= edge + 1 : midY(b) >= edge - 1));
  const cells = union([...ruled, ...table.map((l) => l.box)]);
  const beside = (kind: string, b: Box, not?: C) => {
    const reach = CAPTION_MAX_GAP_LP * m.linePitch + B;
    const gap = (c: C) => Math.max(c.box.y - bottom(b), b.y - bottom(c.box));
    return captions
      .filter((c) => c !== not && c.kind === kind && xOverlap(c.box, b) > 0 && gap(c) <= reach)
      .sort((a, b) => gap(a) - gap(b))[0];
  };
  const caption =
    region.caption?.kind === "figure" ? region.caption : beside("figure", figure, region.caption);
  if (!caption) return undefined;
  const tableCaption =
    region.caption && region.caption !== caption ? region.caption : beside("table", cells);
  if (rules.length < TABLE_RULES && !tableCaption) return undefined;
  return {
    table: { box: cells, ...(tableCaption ? { caption: tableCaption } : {}) },
    figure: { box: figure, caption },
  };
}

/**
 * W-1832: a region read as a table that is a picture with words on it: its caption is a figure's,
 * and no rules part its rows, or it has none and one picture that no rule crosses lies under most
 * of its words.
 */
export function labelledPicture(
  page: PageLines,
  region: { id: string; box: Box; caption?: Line[] },
  figureCaption: boolean,
  pictures: RawImage[],
): boolean {
  if (!pictures.length) return false;
  const rules = levelRules(page, region.box);
  if (region.caption?.length) {
    const parting = rules.filter((y) => y > region.box.y + 2 && y < bottom(region.box) - 2);
    return figureCaption && !parting.length;
  }
  const words = page.lines.filter((l) => l.float === region.id).flatMap((l) => l.runs);
  return pictures.some(
    ({ box: b }) =>
      !rules.some((y) => y > b.y + 1 && y < bottom(b) - 1) &&
      words.filter((r) => centreIn(r, b)).length >= LABEL_SHARE * words.length,
  );
}

/**
 * W-1831: the pictures that stand in a table's cells are shown in them, after their words. The
 * column comes from the table's column edges, the row from the rules over and under the picture or
 * the words level with it; pictures with no words level with them are a row of their own. One that
 * fits no cell is shown after the table (`after`). A picture under the words of several cells is
 * their backdrop, and one drawn on another is in that one's picture. A mark (`marks`: a tick drawn
 * as an image) is shown only in a cell with nothing else, and never with words on it: then it is a
 * picture of those words. Changes the grid.
 */
export function placePictures(
  page: PageLines,
  grid: TableGrid,
  box: Box,
  pictures: RawImage[],
  marks: RawImage[] = [],
): void {
  const seps = grid.columns;
  const placed = grid.rows.flatMap((r) => r.flatMap((c) => c.photos ?? []));
  const textRows = grid.rows.map((r) => r.flatMap((c) => c.lines.flatMap((l) => l.runs)));
  const colOf = (b: Box) => (seps ?? []).filter((s) => s < midX(b)).length;
  const shown = [...pictures, ...marks].filter((p) => {
    const b = p.box;
    if (placed.some((o) => centreIn(b, o))) return false;
    const on = textRows.flatMap((runs, r) =>
      runs.filter((run) => run.text.trim() && centreIn(run, b)).map((run) => `${r}:${colOf(run)}`),
    );
    return new Set(on).size <= (marks.includes(p) ? 0 : 1);
  });
  const alone = shown.filter(
    (p) =>
      !shown.some(
        (o) =>
          o !== p &&
          o.box.width * o.box.height > p.box.width * p.box.height &&
          centreIn(p.box, o.box) &&
          xOverlap(p.box, o.box) >= CELL_SHARE * p.box.width &&
          yOverlap(p.box, o.box) >= CELL_SHARE * p.box.height,
      ),
  );
  const cols = (seps?.length ?? 0) + 1;
  const rtl =
    grid.rows
      .flatMap((r) => r.flatMap((c) => c.lines))
      .filter((l) => /\p{L}/u.test(l.text) && l.dir === "rtl").length *
      2 >
    grid.rows.flatMap((r) => r.flatMap((c) => c.lines)).filter((l) => /\p{L}/u.test(l.text)).length;
  const levels = [box.y, ...levelRules(page, box), bottom(box)];
  const spans = textRows.map((runs) => (runs.length ? union(runs) : undefined));
  const after: Box[] = [];
  // A row of pictures only, by the height it stands at.
  const extra: Array<{ before: number; box: Box; cells: TableGrid["rows"][number] }> = [];
  const order = (a: RawImage, b: RawImage) => a.box.y - b.box.y || a.box.x - b.box.x;
  for (const picture of [...alone].sort(order)) {
    const b = picture.box;
    const mark = marks.includes(picture);
    const col = colOf(b);
    const from = col ? (seps?.[col - 1] as number) : -Infinity;
    const to = seps?.[col] ?? Infinity;
    const fits = Math.min(right(b), to) - Math.max(b.x, from) >= CELL_SHARE * b.width;
    if (!seps || !fits) {
      if (!mark) after.push(b);
      continue;
    }
    const top = Math.max(...levels.filter((y) => y <= midY(b)), -Infinity);
    const foot = Math.min(...levels.filter((y) => y > midY(b)), Infinity);
    let row = -1;
    let off = Infinity;
    spans.forEach((s, r) => {
      if (!s || midY(s) < top || midY(s) > foot || yOverlap(s, b) <= 0) return;
      const d = Math.abs(midY(s) - midY(b));
      if (d < off) [row, off] = [r, d];
    });
    const at = rtl ? cols - 1 - col : col;
    // Under the words of the only row between two rules, it is in that row.
    const ruled = spans.flatMap((s, r) =>
      s && r >= grid.head && midY(s) > top && midY(s) < foot ? [r] : [],
    );
    if (row < 0 && ruled.length === 1) row = ruled[0] as number;
    if (row < 0) {
      if (mark) continue;
      const last = extra.at(-1);
      if (last && yOverlap(last.box, b) > 0.5 * Math.min(last.box.height, b.height)) {
        last.box = union([last.box, b]);
        const cell = last.cells[at];
        if (cell) cell.photos = [...(cell.photos ?? []), b];
        continue;
      }
      const cells = Array.from({ length: cols }, (_, c) => ({
        lines: [] as Line[],
        ...(c === at ? { photos: [b] } : {}),
      }));
      const under = spans.findIndex((s) => s && midY(s) > midY(b));
      extra.push({ before: under < 0 ? grid.rows.length : under, box: b, cells });
      continue;
    }
    let c = 0;
    const cell = (grid.rows[row] ?? []).find((x) => {
      c += x.span ?? 1;
      return c > at;
    });
    if (mark) {
      if (cell && !cell.lines.length && !cell.photos) cell.photos = [b];
    } else if (cell) cell.photos = [...(cell.photos ?? []), b];
    else after.push(b);
  }
  for (const e of extra.reverse()) {
    // Pictures over or between the heads leave the heads as they are.
    grid.rows.splice(Math.max(grid.head, e.before), 0, e.cells);
  }
  // A first row with a picture over the pictures of the rows below is one of those rows.
  const pictured = grid.rows.map((r) => r.flatMap((c, i) => (c.photos ? [i] : [])));
  if (pictured.slice(0, grid.head).some((r) => r.some((c) => pictured[grid.head]?.includes(c))))
    grid.head = 0;
  if (after.length) grid.after = after;
}
