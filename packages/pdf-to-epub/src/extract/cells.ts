// W-2145: program code whose characters are spread over the columns of a grid.
//
// Typesetters of listings give each character a column wider than its glyph, and set each word in
// the middle of its columns. The gaps beside a one-character word (a dot, a quote, a bracket) are
// then wider than those between letters, wide enough for pdf.js to read a space there
// ("openai . py"). Counting columns tells them apart: a character that starts nearer to one column
// after the character before it than to two follows it with no space between.

/** One glyph drawn: where it starts and ends along its line, in user space. */
export interface CellGlyph {
  text: string;
  /** Drawn as a space. */
  space: boolean;
  font: string;
  /** Its advance, in thousandths of the font size. */
  width: number;
  /** Start and end of the glyph on the page. */
  x: number;
  y: number;
  endX: number;
  endY: number;
  /** The font size along the line, on the page, and the line's direction (a unit vector). */
  em: number;
  dx: number;
  dy: number;
}

type Matrix = [number, number, number, number, number, number];
type Ops = Record<
  | "save"
  | "restore"
  | "transform"
  | "paintFormXObjectBegin"
  | "paintFormXObjectEnd"
  | "beginGroup"
  | "endGroup"
  | "beginText"
  | "setTextMatrix"
  | "moveText"
  | "setLeadingMoveText"
  | "setLeading"
  | "nextLine"
  | "setFont"
  | "setCharSpacing"
  | "setWordSpacing"
  | "setHScale"
  | "setTextRise"
  | "showText",
  number
>;

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const START: Matrix = [1, 0, 0, 1, 0, 0];
const toMatrix = (m: unknown): Matrix =>
  m ? (Array.from(m as ArrayLike<number>).slice(0, 6) as Matrix) : START;

/** The page's glyphs in drawing order, where they are drawn. */
export function cellGlyphs(
  OPS: Ops,
  ops: { fnArray: number[]; argsArray: unknown[] },
  names?: Map<object, string>,
): CellGlyph[] {
  const out: CellGlyph[] = [];
  let st = { ctm: START, font: "", size: 0, tc: 0, tw: 0, th: 1, rise: 0 };
  const stack: (typeof st)[] = [];
  let tm = START;
  let line = START;
  let leading = 0;
  const move = (x: number, y: number) => {
    tm = line = times(line, [1, 0, 0, 1, x, y]);
  };
  const show = (glyphs: readonly unknown[]) => {
    const m = times(st.ctm, tm);
    const long = Math.hypot(m[0], m[1]) || 1;
    const [dx, dy] = [m[0] / long, m[1] / long];
    const em = long * Math.abs(st.size * st.th);
    const [ox, oy] = [m[2] * st.rise + m[4], m[3] * st.rise + m[5]];
    let pen = 0;
    const at = (by: number): [number, number] => [ox + m[0] * by, oy + m[1] * by];
    for (const g of glyphs) {
      if (typeof g === "number") {
        pen -= (g / 1000) * st.size * st.th;
        continue;
      }
      if (!g || typeof g !== "object") continue;
      const glyph = g as { width?: number; unicode?: string; isSpace?: boolean };
      const width = glyph.width ?? 0;
      const text = names?.get(glyph) ?? glyph.unicode ?? "";
      const space = !!glyph.isSpace || /^\s+$/u.test(text);
      const [x, y] = at(pen);
      const wide = (width / 1000) * st.size * st.th;
      const [endX, endY] = at(pen + wide);
      out.push({ text, space, font: st.font, width, x, y, endX, endY, em, dx, dy });
      pen += wide + (st.tc + (glyph.isSpace ? st.tw : 0)) * st.th;
    }
    tm = times(tm, [1, 0, 0, 1, pen, 0]);
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const args = (ops.argsArray[i] ?? []) as unknown[];
    const n = (k: number) => Number(args[k]) || 0;
    switch (ops.fnArray[i]) {
      case OPS.save:
        stack.push({ ...st });
        break;
      case OPS.transform:
        st.ctm = times(st.ctm, toMatrix(args));
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...st });
        st.ctm = times(st.ctm, toMatrix(args[0]));
        break;
      case OPS.beginGroup:
        stack.push({ ...st });
        st.ctm = times(st.ctm, toMatrix((args[0] as { matrix?: unknown } | null)?.matrix));
        break;
      case OPS.restore:
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd:
        st = stack.pop() ?? st;
        break;
      case OPS.beginText:
        tm = line = START;
        break;
      case OPS.setTextMatrix:
        tm = line = toMatrix(args[0] && typeof args[0] === "object" ? args[0] : args);
        break;
      case OPS.moveText:
        move(n(0), n(1));
        break;
      case OPS.setLeadingMoveText:
        leading = -n(1);
        move(n(0), n(1));
        break;
      case OPS.setLeading:
        leading = n(0);
        break;
      case OPS.nextLine:
        move(0, -leading);
        break;
      case OPS.setFont:
        st.font = String(args[0]);
        st.size = n(1);
        break;
      case OPS.setCharSpacing:
        st.tc = n(0);
        break;
      case OPS.setWordSpacing:
        st.tw = n(0);
        break;
      case OPS.setHScale:
        st.th = (n(0) || 100) / 100;
        break;
      case OPS.setTextRise:
        st.rise = n(0);
        break;
      case OPS.showText:
        if (Array.isArray(args[0])) show(args[0]);
        break;
    }
  }
  return out;
}

/** A text item, as far as this rule reads it. */
export interface CellItem {
  str: string;
  dir?: string;
  width: number;
  transform: readonly unknown[];
}

/** Letters stand apart by at least this much (ems) in a listing set on a grid. */
const SPREAD_MIN_EM = 0.02;
/** Pairs of letters on the page that show the grid. */
const SPREAD_MIN_PAIRS = 20;
/** On a grid this share of the steps from letter to letter is one column, give or take a quarter:
 * an unseen text layer fitted to a scan or a drawing steps by its true letters' widths. */
const GRID_SHARE = 0.9;
const GRID_TOL = 0.25;
/** A character this many columns after the one before leaves an empty column between them. */
const EMPTY_COLUMN = 1.5;
/** A glyph starting further on than this (ems) begins another piece of the line, or column. */
const PIECE_STEP_EM = 2;
/** How far (pt) an item's start may sit from its first glyph's. */
const START_TOL = 0.5;
/** How far (ems) two glyphs of one line may sit above each other. */
const LEVEL_EM = 0.05;

/** Letters of the scripts written without spaces between words. */
const UNSPACED = /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}]/u;

const solid = (s: string) => s.normalize("NFKC").replace(/\s+/gu, "");

/** The distance from the start of `a` to the start of `b` along the line, in ems, or undefined
 * when they don't stand on one line in one size, `b` after `a`. */
function step(a: CellGlyph | undefined, b: CellGlyph | undefined): number | undefined {
  if (!a || !b || !a.em || Math.abs(a.em - b.em) > 0.01 * a.em) return undefined;
  if (Math.abs(a.dx - b.dx) + Math.abs(a.dy - b.dy) > 1e-3) return undefined;
  const x = b.x - a.x;
  const y = b.y - a.y;
  if (Math.abs(y * a.dx - x * a.dy) > LEVEL_EM * a.em) return undefined;
  const along = (x * a.dx + y * a.dy) / a.em;
  return along > 0 ? along : undefined;
}

/** A font at one size: a font may set words in the text and, smaller, a listing on a grid. */
const face = (g: CellGlyph) => `${g.font} ${g.em.toFixed(1)}`;

/**
 * The width of a column in ems, for each face of one width (`fixed`) that is set on a grid. Only
 * lines all in such fonts count: a name in typewriter type in a sentence is on no grid.
 */
export function cellWidths(
  glyphs: readonly CellGlyph[],
  fixed: (font: string) => boolean,
): Map<string, number> {
  const drawn = new Map<string, Set<number>>();
  for (const g of glyphs) {
    if (!g.text || g.space) continue;
    const widths = drawn.get(g.font);
    if (widths) widths.add(Math.round(g.width));
    else drawn.set(g.font, new Set([Math.round(g.width)]));
  }
  const width = new Map<string, number>();
  for (const [id, widths] of drawn) {
    const [w = 0] = widths;
    if (widths.size === 1 && w > 0 && fixed(id)) width.set(id, w);
  }
  if (!width.size) return new Map();
  // Faces of one width and size (regular and bold) are on one grid.
  const size = (g: CellGlyph) => `${width.get(g.font)} ${g.em.toFixed(1)}`;
  const mixed = mixedLines(glyphs, (g) => width.has(g.font));
  const steps = new Map<string, number[]>();
  for (let i = 1; i < glyphs.length; i++) {
    const a = glyphs[i - 1] as CellGlyph;
    const b = glyphs[i] as CellGlyph;
    const w = width.get(a.font);
    if (w === undefined || w !== width.get(b.font) || a.space || b.space) continue;
    if (!/^\p{L}$/u.test(a.text) || !/^\p{L}$/u.test(b.text) || mixed.has(a)) continue;
    const s = step(a, b);
    if (s === undefined || s >= (EMPTY_COLUMN * w) / 1000) continue;
    const list = steps.get(size(a));
    if (list) list.push(s);
    else steps.set(size(a), [s]);
  }
  const column = new Map<string, number>();
  for (const [key, list] of steps) {
    list.sort((p, q) => p - q);
    const middle = list[list.length >> 1] as number;
    if (list.length < SPREAD_MIN_PAIRS) continue;
    if (middle - Number.parseFloat(key) / 1000 < SPREAD_MIN_EM) continue;
    const even = list.filter((s) => Math.abs(s - middle) <= GRID_TOL * middle).length;
    if (even >= GRID_SHARE * list.length) column.set(key, middle);
  }
  const out = new Map<string, number>();
  if (column.size)
    for (const g of glyphs) {
      const c = width.has(g.font) ? column.get(size(g)) : undefined;
      if (c !== undefined) out.set(face(g), c);
    }
  return out;
}

/**
 * W-2145: the items without the spaces that stand for no empty column. A space the page draws
 * always stays, and so does one in a line that holds letters of another kind of font: there the
 * words are parted by the spaces of the text around the code. Two Chinese or Japanese letters are
 * left as they are too: a later stage reads such letters set apart as a whole. An item that ends at such a gap is
 * widened to the next one's start, so that later stages read no space there either.
 */
export function closeCells<T extends CellItem>(
  items: T[],
  glyphs: readonly CellGlyph[],
  cells: ReadonlyMap<string, number>,
): T[] {
  if (!cells.size) return items;
  const mixed = mixedLines(glyphs, (g) => cells.has(face(g)));
  // The glyphs a gap follows that is no empty column.
  const tight = (i: number): boolean => {
    const a = glyphs[i];
    const b = glyphs[i + 1];
    const cell = a && b && !a.space && !b.space ? cells.get(face(a)) : undefined;
    if (cell === undefined || cells.get(face(b as CellGlyph)) !== cell) return false;
    if (UNSPACED.test((a as CellGlyph).text) && UNSPACED.test((b as CellGlyph).text)) return false;
    const s = step(a, b);
    return s !== undefined && s < EMPTY_COLUMN * cell && !mixed.has(a as CellGlyph);
  };
  const starts = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`;
  glyphs.forEach((g, i) => {
    if (g.space || !cells.has(face(g))) return;
    const list = starts.get(key(g.x, g.y));
    if (list) list.push(i);
    else starts.set(key(g.x, g.y), [i]);
  });
  let changed = false;
  const out = items.map((e) => {
    if (e.dir === "rtl" || !e.str.trim() || /^\s/u.test(e.str)) return e;
    const x = Number(e.transform[4]);
    const y = Number(e.transform[5]);
    for (const dx of [0, -1, 1])
      for (const dy of [0, -1, 1])
        for (const i of starts.get(key(x + dx, y + dy)) ?? []) {
          const g = glyphs[i] as CellGlyph;
          if (Math.abs(g.x - x) > START_TOL || Math.abs(g.y - y) > START_TOL) continue;
          const read = closed(e.str, i, glyphs, tight);
          if (!read) continue;
          const last = glyphs[read.last] as CellGlyph;
          const next = glyphs[read.last + 1];
          const more =
            next && !/\s$/u.test(e.str) && tight(read.last)
              ? (next.x - last.endX) * last.dx + (next.y - last.endY) * last.dy
              : 0;
          if (read.text === e.str && more <= 0) return e;
          changed = true;
          return { ...e, str: read.text, width: e.width + Math.max(0, more) };
        }
    return e;
  });
  return changed ? out : items;
}

/** The item's text over the glyphs from `from` on, or undefined when they don't spell it. */
function closed(
  str: string,
  from: number,
  glyphs: readonly CellGlyph[],
  tight: (i: number) => boolean,
): { text: string; last: number } | undefined {
  let text = "";
  let i = from - 1;
  // What the glyph at `i` still has to spell.
  let left = "";
  let gap = "";
  for (const c of str) {
    if (/\s/u.test(c)) {
      gap += c;
      continue;
    }
    for (const u of solid(c)) {
      if (!left) {
        if (gap && !(i >= from && tight(i))) text += gap;
        gap = "";
        do i++;
        while (
          glyphs[i] &&
          ((glyphs[i] as CellGlyph).space || !solid((glyphs[i] as CellGlyph).text))
        );
        left = solid(glyphs[i]?.text ?? "");
      }
      if (gap || !left.startsWith(u)) return undefined;
      left = left.slice(u.length);
    }
    text += c;
  }
  return left ? undefined : { text: text + gap, last: i };
}

/** The glyphs whose piece of a line holds letters that are not on the grid. */
function mixedLines(
  glyphs: readonly CellGlyph[],
  onGrid: (g: CellGlyph) => boolean,
): Set<CellGlyph> {
  const levels = new Map<number, CellGlyph[]>();
  const wanted = new Set<number>();
  for (const g of glyphs) {
    if (g.space || !g.text) continue;
    const level = Math.round(g.y * g.dx - g.x * g.dy);
    for (const l of [level - 1, level, level + 1]) {
      const list = levels.get(l);
      if (list) list.push(g);
      else levels.set(l, [g]);
    }
    if (onGrid(g)) wanted.add(level);
  }
  const out = new Set<CellGlyph>();
  for (const level of wanted) {
    const along = (g: CellGlyph) => g.x * g.dx + g.y * g.dy;
    const row = (levels.get(level) as CellGlyph[]).sort((a, b) => along(a) - along(b));
    let piece: CellGlyph[] = [];
    const end = () => {
      if (piece.some((g) => !onGrid(g) && /\p{L}/u.test(g.text))) for (const g of piece) out.add(g);
      piece = [];
    };
    for (const g of row) {
      const last = piece.at(-1);
      if (last && along(g) - along(last) > PIECE_STEP_EM * Math.max(g.em, last.em)) end();
      piece.push(g);
    }
    end();
  }
  return out;
}
