// W-2202: which accented letter an outline draws. The outline is laid over the bare letters of the
// same face; what is left over the letter, under it or across it is a mark, told by its shape and place.
// The words a reading would give are never looked at.

import { CELL_EM, fatter, type Ink, inkOf, ROWS } from "./ink.ts";
import { contours } from "./math-fonts.ts";

type Path = ArrayLike<number>;

const ACUTE = "́";
const GRAVE = "̀";
const CIRCUMFLEX = "̂";
const TILDE = "̃";
const MACRON = "̄";
const BREVE = "̆";
const DOT = "̇";
const DIAERESIS = "̈";
const RING = "̊";
const DOUBLE_ACUTE = "̋";
const CARON = "̌";
const COMMA = "̦";
const CEDILLA = "̧";
const OGONEK = "̨";
/** The marks across a letter, which Unicode doesn't take apart. */
const STRUCK: Readonly<Record<string, string>> = {
  o: "ø",
  O: "Ø",
  l: "ł",
  L: "Ł",
  d: "đ",
  D: "Đ",
  h: "ħ",
  H: "Ħ",
  t: "ŧ",
  T: "Ŧ",
};

/** The accented Latin letters that outlines are read as: Latin-1, Extended-A, and Welsh, Romanian. */
export const ACCENTED_LETTERS: ReadonlySet<string> = new Set([
  ..."ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöøùúûüýÿ",
  ..."ĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİĴĵĶķĹĺĻļĽľŁłŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠš",
  ..."ŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžȘșȚțẀẁẂẃẄẅỲỳ",
]);

/** A bare letter of the face, ready to be compared. */
export interface BareLetter {
  text: string;
  ink: Ink;
  fat: Uint8Array;
  /** Its body's place: the columns its ink takes, on the em's grid. */
  x0: number;
  x1: number;
  /** The same letter on the finer grid that marks are judged on, made when first asked for. */
  fine: () => { ink: Ink; fat: Uint8Array } | undefined;
}

/** W-2202: how many times finer the grid is that marks are judged on: squares of 0.01 em. */
const FINER = 2;

/** The rows whose left edge lines a letter up: from the baseline to under the accents. */
const BAND: [number, number] = [15, 36];

/** The same for a letter that a stroke crosses there: only its foot. */
const FOOT_BAND: [number, number] = [15, 18];

const leftIn = (ink: Ink, finer = 1, [from, to] = BAND): number => {
  for (let c = 0; c < ink.columns; c++)
    for (let r = from * finer; r < to * finer; r++)
      if (ink.cells[c * ink.rows + r]) return c + ink.left;
  return Number.NaN;
};

/** A small letter i or j without its dot; undefined when it has none. */
function dotless(ink: Ink): Ink | undefined {
  const { rows } = ink;
  const filled = (r: number) => {
    for (let c = 0; c < ink.columns; c++) if (ink.cells[c * rows + r]) return true;
    return false;
  };
  let r = ink.high;
  while (r > ink.low && filled(r)) r--;
  if (r <= ink.low) return undefined;
  while (r > ink.low && !filled(r)) r--;
  const cells = ink.cells.slice();
  let count = 0;
  for (let c = 0; c < ink.columns; c++)
    for (let q = 0; q < rows; q++) {
      if (q > r) cells[c * rows + q] = 0;
      count += cells[c * rows + q] as number;
    }
  return { ...ink, cells, count, high: r };
}

/** The letters an accent stands on, from the glyph of a text: "i" gives itself and "ı". */
export function bareLetters(text: string, path: Path | undefined): BareLetter[] {
  if (!/^[A-Za-zı]$/.test(text)) return [];
  const make = (name: string, shape: (ink: Ink) => Ink | undefined): BareLetter[] => {
    const given = inkOf(path);
    const ink = given && shape(given);
    if (!ink) return [];
    let fine: { ink: Ink; fat: Uint8Array } | null | undefined;
    const lazy = () => {
      if (fine === undefined) {
        const whole = inkOf(path, FINER);
        const own = whole && shape(whole);
        fine = own ? { ink: own, fat: fatter(own) } : null;
      }
      return fine ?? undefined;
    };
    let [x0, x1] = [ink.columns, 0];
    for (let c = 0; c < ink.columns; c++)
      for (let r = ink.low; r <= ink.high; r++)
        if (ink.cells[c * ROWS + r]) {
          x0 = Math.min(x0, c);
          x1 = Math.max(x1, c);
        }
    return [
      { text: name, ink, fat: fatter(ink), x0: x0 + ink.left, x1: x1 + ink.left, fine: lazy },
    ];
  };
  const whole = make(text, (ink) => ink);
  if (text !== "i" && text !== "j") return whole;
  return [...whole, ...make(text === "i" ? "ı" : "ȷ", dotless)];
}

/** Cells of the grid as [column, row] pairs. */
type Cells = Array<[number, number]>;

interface Fit {
  /** Share of the letter's cells the glyph has. */
  covered: number;
  /** The glyph's cells that aren't the letter's: over it, under it, beside or inside it. */
  above: Cells;
  below: Cells;
  among: Cells;
  /** The glyph's column of the letter's first. */
  shift: number;
}

/**
 * Lays a letter over a glyph where their left edges meet, one cell off at most. A letter with a
 * stroke through it is also tried by its foot and by its middle.
 */
function fit(
  ink: Ink,
  fat: Uint8Array,
  own: Ink,
  ownFat: Uint8Array,
  crossed: boolean,
  finer = 1,
): Fit | undefined {
  const { rows } = ink;
  const starts = new Set<number>();
  for (const band of crossed ? [BAND, FOOT_BAND] : [BAND]) {
    const at = leftIn(ink, finer, band) - ink.left - (leftIn(own, finer, band) - own.left);
    if (!Number.isNaN(at)) for (const d of [0, -1, 1]) starts.add(at + d);
  }
  if (crossed) {
    const at = Math.round((ink.columns - own.columns) / 2);
    for (const d of [0, -1, 1]) starts.add(at + d);
  }
  const offMax = (1 - COVERED_MIN) * own.count;
  let best: Fit | undefined;
  let most = -1;
  for (const shift of starts) {
    let off = 0;
    for (let c = 0; c < own.columns && off <= offMax; c++) {
      const inside = c + shift >= 0 && c + shift < ink.columns;
      for (let r = own.low; r <= own.high; r++)
        if (own.cells[c * rows + r] && !(inside && fat[(c + shift) * rows + r])) off++;
    }
    if (off > offMax) continue;
    const covered = 1 - off / own.count;
    const out: Fit = { covered, above: [], below: [], among: [], shift };
    for (let c = 0; c < ink.columns; c++)
      for (let r = ink.low; r <= ink.high; r++) {
        if (!ink.cells[c * rows + r]) continue;
        const k = c - shift;
        if (k >= 0 && k < own.columns && ownFat[k * rows + r]) continue;
        (r > own.high ? out.above : r < own.low ? out.below : out.among).push([c, r]);
      }
    const score = covered - out.among.length / own.count;
    if (score > most) {
      most = score;
      best = out;
    }
  }
  return best;
}

/** The largest number of rows any grid has, for keys of cells. */
const KEY = 1024;

/** The pieces of a set of cells that touch, sides or corners, largest first, but for specks. */
function pieces(cells: Cells, least: number): Cells[] {
  const left = new Map(cells.map((cell) => [cell[0] * KEY + cell[1], cell]));
  const out: Cells[] = [];
  for (const cell of cells) {
    if (!left.delete(cell[0] * KEY + cell[1])) continue;
    const piece: Cells = [cell];
    for (let i = 0; i < piece.length; i++) {
      const [c, r] = piece[i] as [number, number];
      for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++) {
          const key = (c + x) * KEY + r + y;
          const next = left.get(key);
          if (next && left.delete(key)) piece.push(next);
        }
    }
    out.push(piece);
  }
  return out.filter((p) => p.length >= least).sort((a, b) => b.length - a.length);
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  w: number;
  h: number;
}
const boxOf = (cells: Cells): Box => {
  let [x0, x1, y0, y1] = [KEY, -KEY, KEY, -KEY];
  for (const [x, y] of cells) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

/** How far (cells) a piece leans to the right from its lowest third to its highest. */
function lean(cells: Cells, box: Box): number {
  const third = Math.max(1, Math.round(box.h / 3));
  const at = (test: (r: number) => boolean) =>
    mean(cells.filter((c) => test(c[1])).map((c) => c[0]));
  return at((r) => r > box.y1 - third) - at((r) => r < box.y0 + third);
}

/** How many columns a row of a piece spans; 0 for the lowest row, 1 for the highest. */
function spanAt(cells: Cells, box: Box, share: number): number {
  const row = box.y0 + Math.round(share * (box.h - 1));
  const at = cells.filter((c) => c[1] === row).map((c) => c[0]);
  return at.length ? Math.max(...at) - Math.min(...at) + 1 : 0;
}

/**
 * Whether a piece closes round a white middle. Its foot may be lost in the letter's top, but it
 * is never widest there, as the arms of a circumflex are.
 */
function ringed(cells: Cells, box: Box): boolean {
  const arms = spanAt(cells, box, 0) > 0.9 * box.w && spanAt(cells, box, 0.5) < 0.85 * box.w;
  if (arms || spanAt(cells, box, 0.85) < 0.45 * box.w) return false;
  const on = new Set(cells.map((c) => c[0] * KEY + c[1]));
  const [x, y] = [Math.round((box.x0 + box.x1) / 2), Math.round((box.y0 + box.y1) / 2)];
  if (on.has(x * KEY + y)) return false;
  const reaches = (dx: number, dy: number) => {
    for (let k = 1; k <= Math.max(box.w, box.h); k++)
      if (on.has((x + dx * k) * KEY + y + dy * k)) return true;
    return false;
  };
  return [-1, 0, 1].every((dx) => [0, 1].every((dy) => (!dx && !dy) || reaches(dx, dy)));
}

/** A dot: about as wide as high, full, and upright. */
function isDot(cells: Cells, box: Box): boolean {
  return (
    box.w <= 1.6 * box.h &&
    box.h <= 1.35 * box.w &&
    cells.length >= 0.68 * box.w * box.h &&
    Math.abs(lean(cells, box)) <= 0.22 * box.h
  );
}

/** The dot of a narrow face: higher than wide, full, and quite upright. */
function isTallDot(cells: Cells, box: Box): boolean {
  return (
    box.h > box.w &&
    box.h <= 1.8 * box.w &&
    cells.length >= 0.75 * box.w * box.h &&
    Math.abs(lean(cells, box)) <= 0.08 * box.h
  );
}

/** W-2202: the mark over a letter that a set of cells draws, when its shape is clear. */
export function markAbove(cells: Cells): string | undefined {
  const parts = pieces(cells, Math.max(6, 0.1 * cells.length));
  if (parts.length === 2) {
    const [a, b] = (parts as [Cells, Cells]).map((p) => ({ p, box: boxOf(p) })) as [
      { p: Cells; box: Box },
      { p: Cells; box: Box },
    ];
    const tall = Math.max(a.box.h, b.box.h);
    const level = [a.box.y0 - b.box.y0, a.box.y1 - b.box.y1].every(
      (d) => Math.abs(d) <= Math.max(2, 0.2 * tall),
    );
    const alike = Math.min(a.p.length, b.p.length) >= 0.7 * Math.max(a.p.length, b.p.length);
    if (!level || !alike) return undefined;
    const both = [a, b];
    const leans = ({ p, box }: (typeof both)[number]) =>
      lean(p, box) >= (box.h >= 1.5 * box.w ? 0.18 : 0.28) * box.h;
    if (both.every((m) => leans(m) && !isDot(m.p, m.box))) return DOUBLE_ACUTE;
    const apart = a.box.x0 > b.box.x1 || b.box.x0 > a.box.x1;
    // narrow faces have narrow dots
    return apart && both.every(({ p, box }) => isDot(p, box) || isTallDot(p, box))
      ? DIAERESIS
      : undefined;
  }
  if (parts.length !== 1) return undefined;
  const [part] = parts as [Cells];
  const box = boxOf(part);
  if (box.w >= 0.7 * box.h && box.w <= 1.6 * box.h && ringed(part, box)) return RING;
  if (isDot(part, box) || isTallDot(part, box)) return DOT;
  // where the middle of the ink stands, column by column
  const sums: Array<[number, number]> = Array.from({ length: box.w }, () => [0, 0]);
  for (const [c, r] of part) {
    const at = sums[c - box.x0] as [number, number];
    at[0] += r - box.y0 + 0.5;
    at[1]++;
  }
  if (sums.some(([, n]) => !n)) return undefined;
  const middles = sums.map(([sum, n]) => sum / n);
  const at = (from: number, to: number) => {
    const a = Math.floor(from * box.w);
    return mean(middles.slice(a, Math.max(a + 1, Math.ceil(to * box.w))));
  };
  const h = box.h;
  const [l, m, r] = [at(0, 0.12), at(0.42, 0.58), at(0.88, 1)];
  const [lq, rq] = [at(0.18, 0.34), at(0.66, 0.82)];
  const full = part.length / (box.w * h);
  if (box.w >= 2.5 * h && full >= 0.85 && Math.abs(l - r) <= 0.25 * h) return MACRON;
  // a flat tilde has a row that goes most of the way across
  const widest = Math.max(...Array.from({ length: h }, (_, k) => spanAt(part, box, k / (h - 1))));
  const across = widest > 0.65 * box.w;
  // one hump on the left, one hollow on the right
  if (lq - rq >= 0.12 * h && lq - l >= 0.1 * h && r - rq >= 0.1 * h && Math.abs(l - r) < 0.7 * h)
    return TILDE;
  // the same drawn flat: level through the middle, one end down and one end up
  const level = across && Math.abs(rq - lq) <= 0.17 * h && box.w >= 1.3 * h && full < 0.75;
  if (level && lq - l >= 0.1 * h && r - rq >= 0.1 * h) return TILDE;
  const arch = (m - (l + r) / 2) / h;
  if (arch >= 0.25 && m - l > 0.15 * h && m - r > 0.15 * h) {
    // the top of a ring round the point of an "A" is widest at its middle
    if (spanAt(part, box, 0.5) < 0.85 * box.w) return CIRCUMFLEX;
    return h >= 0.6 * box.w && h <= 1.2 * box.w ? RING : undefined;
  }
  if (arch <= -0.25 && l - m > 0.15 * h && r - m > 0.15 * h) return caronOrBreve(part, box);
  const slant = lean(part, box) / h;
  // a stroke of one width, never a flat one
  if (widest > (h > 0.8 * box.w ? 0.85 : 0.79) * box.w) return undefined;
  // it climbs all the way, where a tilde is level in the middle
  if (r - l >= 0.3 * h && slant >= 0.25 && rq - lq >= 0.25 * h) return ACUTE;
  if (l - r >= 0.3 * h && slant <= -0.25 && lq - rq >= 0.25 * h) return GRAVE;
  return undefined;
}

/** A caron narrows evenly to its foot, a breve only near it. */
function caronOrBreve(cells: Cells, box: Box): string | undefined {
  const [foot, low, half] = [0, 0.25, 0.5].map((share) => spanAt(cells, box, share)) as [
    number,
    number,
    number,
  ];
  const bow = (span: number) => (span - foot) / Math.max(1, box.w - foot);
  if (bow(half) <= 0.66 || (bow(half) <= 0.72 && bow(low) <= 0.45)) return CARON;
  return bow(half) >= 0.7 && bow(low) >= 0.5 ? BREVE : undefined;
}

/** W-2202: the mark under a letter: a comma, a cedilla with its hook to the left, an ogonek. */
function markBelow(cells: Cells, on: boolean): string | undefined {
  const parts = pieces(cells, Math.max(6, 0.15 * cells.length));
  if (parts.length !== 1) return undefined;
  const [part] = parts as [Cells];
  const box = boxOf(part);
  if (box.h < 0.08 / FINE_EM || box.h > 0.3 / FINE_EM || box.w > 0.32 / FINE_EM) return undefined;
  const edge = Math.max(2, Math.round(0.2 * box.h));
  const low = mean(part.filter((c) => c[1] < box.y0 + edge).map((c) => c[0]));
  // the way the hook opens: the side where its middle rows are white
  const middle = part.filter((c) => Math.abs(c[1] - (box.y0 + box.y1) / 2) <= 0.15 * box.h);
  const side = low - mean(middle.map((c) => c[0]));
  if (!on) {
    const tall = box.h >= 1.2 * box.w && !isTallDot(part, box);
    return side < 0 || lean(part, box) > 0 || tall ? COMMA : undefined;
  }
  if (side <= -0.02 * box.w) return CEDILLA;
  return side >= 0.05 * box.w ? OGONEK : undefined;
}

export interface AccentRead {
  text: string;
  /** How well the letter fits, 0 to 1. */
  score: number;
}

/** W-2202: the share of the letter that must be there, and the most ink that isn't its or a mark's. */
const COVERED_MIN = 0.95;
const AMONG_MAX = 0.06;
const FINE_EM = CELL_EM / FINER;
/** W-2202: a mark has at least this much ink (fine cells) and reaches this far (cells); it is no larger than this (em). */
const MARK_MIN = 24;
const MARK_PAST_MIN = 3;
const MARK_HEIGHT_MAX = 0.3 / FINE_EM;
const MARK_WIDTH_MAX = 0.5 / FINE_EM;

/** A glyph's ink on both grids, kept while later letters may still tell it. */
interface Drawn {
  ink: Ink;
  fat: Uint8Array;
  fine?: { ink: Ink; fat: Uint8Array };
}

/** W-2202: the accented letters an outline draws, by the face's bare letters. */
export function readAccented(
  path: Path | undefined,
  letters: Iterable<BareLetter>,
  kept: { drawn?: Drawn } = {},
): AccentRead[] {
  if (!kept.drawn) {
    const whole = inkOf(path);
    if (!whole) return [];
    kept.drawn = { ink: whole, fat: fatter(whole) };
  }
  const { drawn } = kept;
  const { ink, fat } = drawn;
  const out: AccentRead[] = [];
  for (const letter of letters) {
    const { ink: own } = letter;
    if (own.count * COVERED_MIN > ink.count || ink.columns > own.columns + 24) continue;
    if (own.high > ink.high + 1 || own.low < ink.low - 1) continue;
    // a mark over or under the letter reaches past it; only strokes and a "ď" may not
    const past = Math.max(ink.high - own.high, own.low - ink.low);
    if (past < MARK_PAST_MIN && !STRUCK[letter.text] && letter.text !== "d") continue;
    const rough = fit(ink, fat, own, letter.fat, letter.text in STRUCK);
    if (!rough) continue;
    // a mark across the letter is among its ink; any other leaves little there
    if (
      rough.among.length > AMONG_MAX * own.count &&
      !STRUCK[letter.text] &&
      !/[dltL]/.test(letter.text)
    )
      continue;
    if (!drawn.fine) {
      const whole = inkOf(path, FINER) as Ink;
      drawn.fine = { ink: whole, fat: fatter(whole) };
    }
    const { fine } = drawn;
    const own2 = letter.fine();
    const f = own2 && fit(fine.ink, fine.fat, own2.ink, own2.fat, letter.text in STRUCK, FINER);
    if (!f) continue;
    const among = f.among.length / own2.ink.count;
    const text = readMark(letter.text, f, own2.ink, fine.ink, among);
    if (text && ACCENTED_LETTERS.has(text)) out.push({ text, score: f.covered - among });
  }
  // of two that fit alike ("Í" and "ĺ" of a face without serifs), the one more languages have
  const rank = (r: AccentRead) => r.score + (r.text < "Ā" ? 0.05 : 0);
  return out.sort((a, b) => rank(b) - rank(a));
}

/** The accented letter a bare letter and the rest of the glyph's ink make. */
function readMark(letter: string, f: Fit, own: Ink, ink: Ink, among: number): string | undefined {
  const base = letter === "ı" ? "i" : letter === "ȷ" ? "j" : letter;
  if (letter in STRUCK && f.among.length >= MARK_MIN) {
    const stroke = pieces([...f.among, ...f.above, ...f.below], MARK_MIN / 3).flat();
    if (stroke.length >= MARK_MIN && struck(stroke, letter, own)) return STRUCK[letter];
  }
  const [above, below] = [f.above.length >= MARK_MIN, f.below.length >= MARK_MIN];
  let [x0, x1] = [own.columns, 0];
  for (let c = 0; c < own.columns; c++)
    for (let r = own.low; r <= own.high; r++)
      if (own.cells[c * own.rows + r]) {
        x0 = Math.min(x0, c);
        x1 = Math.max(x1, c);
      }
  const width = x1 - x0 + 1;
  const middle = (x0 + x1) / 2 + f.shift;
  const composed = (mark: string) => (base + mark).normalize("NFC");
  if (/^[dltL]$/.test(letter) && !below) {
    const text = quoteCaron(f, own, letter);
    if (text) return text;
  }
  if (above && !below && among <= AMONG_MAX) {
    if (letter === "i" || letter === "j") return undefined;
    const box = boxOf(f.above);
    if (box.h > MARK_HEIGHT_MAX || box.w > MARK_WIDTH_MAX) return undefined;
    const mark = markAbove(f.above);
    // under its accent the letter leaves white, but for a ring or a letter with a pointed top
    let touch = 0;
    for (const [c, r] of f.above)
      if (r === own.high + 1 || r === own.high + 2) touch += ink.cells[c * ink.rows + r - 2] ?? 0;
    const comma = letter === "g" && !mark && box.h > 1.5 * box.w;
    if (touch > (mark === RING || comma ? 1 : 0.1) * box.w) return undefined;
    // over its letter, and to the right of it where letters lean
    const at = (box.x0 + box.x1) / 2 - middle;
    const slack = Math.max(9, (/[bdhkl]/.test(letter) ? 0.6 : 0.4) * width);
    if (at < -slack || at > slack + 9) return undefined;
    // a "g" has its comma over it, turned
    if (letter === "g" && mark === DOT && !isDot(f.above, box))
      return spanAt(f.above, box, 0.9) <= 0.75 * spanAt(f.above, box, 0.3) ? "ģ" : undefined;
    if (letter === "g" && (mark === ACUTE || comma)) return "ģ";
    return mark && composed(mark);
  }
  if (below && !above && among <= AMONG_MAX) {
    const box = boxOf(f.below);
    // whether its ink goes on up into the letter's
    const on = f.below.some(([c, r]) => {
      if (r < own.low - 3) return false;
      for (let q = r; q <= own.low + 6 && ink.cells[c * ink.rows + q]; q++)
        if (own.cells[(c - f.shift) * own.rows + q]) return true;
      return false;
    });
    const mark = markBelow(f.below, on);
    const at = (box.x0 + box.x1) / 2 - middle;
    if (/^[AEIUaeiu]$/.test(letter)) return on && at > -0.35 * width ? composed(OGONEK) : undefined;
    // under its letter's middle, and to the left of it where letters lean
    const slack = Math.max(10, 0.22 * width);
    if (!mark || at > slack || at < -slack - 9) return undefined;
    if (/^[GKLNRklnr]$/.test(letter)) return mark === COMMA ? composed(CEDILLA) : undefined;
    if (/^[Cc]$/.test(letter)) return composed(CEDILLA);
    return /^[STst]$/.test(letter) ? composed(mark) : undefined;
  }
  return undefined;
}

/** The caron of "ď", "ľ", "ť" and "Ľ", drawn as a comma to the right of the letter's top. */
function quoteCaron(f: Fit, own: Ink, letter: string): string | undefined {
  const parts = pieces([...f.above, ...f.among], MARK_MIN);
  if (parts.length !== 1) return undefined;
  const [part] = parts as [Cells];
  const box = boxOf(part);
  const height = own.high - own.low;
  // heavy faces draw it large, by the letter's own measure
  if (box.w > 0.22 / FINE_EM || box.h < 0.1 / FINE_EM || box.h > 0.6 * height) return undefined;
  if (Math.abs(lean(part, box)) <= 0.12 * box.h && isDot(part, box)) return undefined;
  if (part.length < 0.75 * (f.above.length + f.among.length)) return undefined;
  // an acute stands over the letter
  if (box.y0 > own.high - 2) return undefined;
  if (box.y0 < own.low + 0.5 * height || box.y1 < own.high - 0.12 * height) return undefined;
  // right of all the letter's ink at that height
  for (let r = box.y0; r <= Math.min(box.y1, own.high); r++)
    for (let c = Math.max(0, box.x0 - f.shift); c < own.columns; c++)
      if (own.cells[c * own.rows + r]) return undefined;
  return (letter + CARON).normalize("NFC");
}

/** Whether the ink over a letter's own is one straight stroke through it. */
function struck(cells: Cells, letter: string, own: Ink): boolean {
  const box = boxOf(cells);
  const mx = mean(cells.map((c) => c[0]));
  const my = mean(cells.map((c) => c[1]));
  let [xx, xy, yy] = [0, 0, 0];
  for (const [x, y] of cells) {
    xx += (x - mx) ** 2;
    xy += (x - mx) * (y - my);
    yy += (y - my) ** 2;
  }
  // how far the cells lie from their own line, and its direction
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const off = Math.sqrt(
    mean(cells.map(([x, y]) => (-(x - mx) * Math.sin(angle) + (y - my) * Math.cos(angle)) ** 2)),
  );
  if (off > (Math.abs(xy) < 0.1 * xx ? 4.6 : 3.5)) return false;
  const slope = Math.tan(angle);
  const height = own.high - own.low + 1;
  const place = (my - own.low) / height;
  if (/[oO]/.test(letter))
    return slope > 0.6 && slope < 2.4 && place > 0.4 && place < 0.6 && box.h >= 0.6 * height;
  if (/[lL]/.test(letter))
    return slope > 0.2 && slope < 1.6 && place > 0.3 && place < 0.7 && box.w >= 0.18 * height;
  // a level bar: over a small letter's bowl, or through a capital's stem
  if (Math.abs(slope) > 0.12 || box.h > 0.15 / FINE_EM) return false;
  return /[dh]/.test(letter) ? place > 0.65 && place < 0.95 : place > 0.25 && place < 0.9;
}

/** W-2202: characters that no drawn letter can be: codes, white space, private or unassigned ones. */
const UNSOUND = /^[\p{C}\s\uFFFD]+$/u;
/** Whether a name can't be right for a glyph that draws a letter. */
const unsound = (text: string) => UNSOUND.test(text) || fromBytes(text) !== undefined;

/** The dot of an "i": one contour about as wide as high, and full. */
function isDotContour(c: {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  trace: Path2;
}): boolean {
  const [w, h] = [c.x1 - c.x0, c.y1 - c.y0];
  let area = 0;
  for (let i = 0; i < c.trace.length; i++) {
    const [x0, y0] = c.trace[i] as [number, number];
    const [x1, y1] = c.trace[(i + 1) % c.trace.length] as [number, number];
    area += (x0 * y1 - x1 * y0) / 2;
  }
  return w > 0 && h > 0 && w < 1.6 * h && h < 1.8 * w && Math.abs(area) >= 0.66 * w * h;
}
type Path2 = ReadonlyArray<[number, number]>;

/** W-2202: how far (em) under the baseline a sign turned upside down reaches at least. */
const TURNED_FOOT = 0.1;

/** The question or exclamation mark of a font, or undefined when it is turned or has no dot. */
function uprightSign(path: Path | undefined): Ink | undefined {
  const cs = contours(path);
  if (cs?.length !== 2 || cs.some((c) => c.y0 < -0.05)) return undefined;
  return inkOf(path);
}

/** The text of a glyph that draws one of the font's own signs upside down: "¿" or "¡". */
function turnedSign(path: Path | undefined, signs: ReadonlyMap<string, Ink>): string | undefined {
  if (!signs.size) return undefined;
  const cs = contours(path);
  if (cs?.length !== 2) return undefined;
  const [foot, dot] = [...cs].sort((a, b) => a.y0 - b.y0);
  if (!foot || !dot || foot.y0 > -TURNED_FOOT || dot.y0 <= foot.y1 || dot.y1 > 0.6)
    return undefined;
  const ink = inkOf(path);
  if (!ink) return undefined;
  const fat = fatter(ink);
  for (const [sign, own] of signs) {
    if (Math.abs(own.high - own.low - (ink.high - ink.low)) > 1) continue;
    if (Math.abs(own.columns - ink.columns) > 1) continue;
    const lies = (dc: number, dr: number) => {
      let hit = 0;
      for (let c = 0; c < own.columns; c++)
        for (let q = own.low; q <= own.high; q++) {
          if (!own.cells[c * own.rows + q]) continue;
          const [k, t] = [own.columns - 1 - c + dc, ink.low + own.high - q + dr];
          if (k >= 0 && k < ink.columns && t >= 0 && fat[k * ink.rows + t]) hit++;
        }
      return hit / own.count;
    };
    if (Math.abs(own.count - ink.count) > 0.15 * own.count) continue;
    for (const dc of [0, -1, 1])
      for (const dr of [0, -1, 1]) if (lies(dc, dr) >= 0.96) return sign === "?" ? "¿" : "¡";
  }
  return undefined;
}

/** W-2202: no letter with an accent is lower than this (em), and none stands on less. */
const LETTER_MIN_EM = 0.35;

/** A plain letter, or the letters that a table spells out for a ligature. */
const PLAIN = /^(?:[A-Za-z]+|[\uFB00-\uFB06])$/;

/**
 * Whether an outline may be an accented letter's, from its boxes alone: whether it has anything
 * over, under or beside a bare letter's. What crosses a letter shows only beside the letter
 * itself, so it isn't seen here.
 */
export function mayBeAccented(text: string, path: Path | undefined): boolean {
  const cs = contours(path);
  if (!cs?.length) return false;
  const top = Math.max(...cs.map((c) => c.y1));
  const foot = Math.min(...cs.map((c) => c.y0));
  if (top - foot < LETTER_MIN_EM) return false;
  const plain = PLAIN.test(text);
  if (!plain && !/^[:;?!]$/.test(text)) return true;
  if (top > 0.8 || (foot < -0.1 && !/[gjpqyQJf]/.test(text))) return true;
  // the parts that stand clear over the rest
  const up = [...cs].sort((a, b) => a.y0 - b.y0);
  let head = Number.NEGATIVE_INFINITY;
  const split = up.findIndex((c, i) => {
    const clear = i > 0 && c.y0 > head;
    if (!clear) head = Math.max(head, c.y1);
    return clear;
  });
  if (split < 0) return false;
  if (!plain) return head - foot >= LETTER_MIN_EM;
  const over = up.slice(split);
  return (
    !/[ij\uFB01\uFB03]/.test(text) ||
    over.length > 1 ||
    !isDotContour(over[0] as (typeof cs)[number])
  );
}

/** The bytes of the characters that Windows-1252 has where Latin-1 has none. */
const WINDOWS: ReadonlyMap<string, number> = new Map(
  Array.from("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ").map((c, i) => [
    c,
    [...Array(32).keys()].filter((k) => ![1, 13, 15, 16, 29].includes(k))[i] as number,
  ]),
);

/** The letter or sign whose UTF-8 bytes one glyph's text is, each read as a character ("Ã¦"). */
export function fromBytes(text: string): string | undefined {
  if (text.length !== 2 && text.length !== 3) return undefined;
  const bytes = [...text].map((c) => (WINDOWS.get(c) ?? c.charCodeAt(0) - 128) + 128);
  if (bytes.some((b) => b < 128 || b > 255)) return undefined;
  try {
    const c = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
    return c.length === 1 && /^[\p{Script=Latin}¡¿«»]$/u.test(c) ? c : undefined;
  } catch {
    return undefined;
  }
}

/** One font's glyph on a page: its code, its text as read so far, and its outline. */
export interface AccentGlyph {
  code: number;
  text: string;
  path: () => Path | undefined;
}
export interface AccentFont {
  id: string;
  name: string;
  glyphs: readonly AccentGlyph[];
}

interface Known {
  /** The bare letters the font's glyphs are judged by, in the order they came. */
  letters: BareLetter[];
  /** Bare letters seen whose outlines nothing has needed yet. */
  waiting: Array<{ text: string; path: () => Path | undefined }>;
  /** The texts they stand for, and how many of them are the font's own. */
  bare: Set<string>;
  own: number;
  /** The codes looked at already. */
  seen: Set<number>;
  /** Each code whose name can't be right: the text it draws, and by how many letters and signs. */
  codes: Map<number, { text?: string; by: number; signs: number; drawn?: Drawn }>;
  /** Its codes stand for other characters than its text says (W-2078). */
  moved: boolean;
  /** Its own "?" and "!", upright. */
  signs: Map<string, Ink>;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: the codes of a font without a table.
const MOVED_SPACE = /^[\u0001-\u0008\u000e-\u001f]$/;

/** W-2202: with fewer bare letters of its own, a font is judged by those of its face's others. */
const OWN_LETTERS_MIN = 8;
/** W-2202: the share of a font's nameless letters that must be read for any to be named. */
const READ_MIN = 0.5;

/** A face's name without its subset tag and the numbers of its parts. */
const faceOf = (name: string) =>
  name
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/(?:\+\d+)+(?=$|,)/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * W-2202: reads the letters of a document's fonts whose names can't be right, page by page. What
 * a page shows of a font is kept for the next, so each glyph is judged once, and again only by
 * letters that come later. A name that a letter could have always stands.
 */
export function accentReader() {
  const fonts = new Map<string, Known>();
  const faces = new Map<string, Known[]>();
  const open = (font: AccentFont): Known => {
    let known = fonts.get(font.id);
    if (known) return known;
    known = {
      letters: [],
      waiting: [],
      bare: new Set(),
      own: 0,
      seen: new Set(),
      codes: new Map(),
      signs: new Map(),
      moved: false,
    };
    fonts.set(font.id, known);
    const face = faceOf(font.name);
    const list = faces.get(face);
    if (list) list.push(known);
    else faces.set(face, [known]);
    return known;
  };
  const learn = (known: Known, { code, text, path }: AccentGlyph) => {
    if (known.seen.has(code)) return;
    known.seen.add(code);
    if (unsound(text)) {
      if (mayBeAccented(text, path())) known.codes.set(code, { by: 0, signs: 0 });
    } else if ((text === "?" || text === "!") && !known.signs.has(text)) {
      const sign = uprightSign(path());
      if (sign) known.signs.set(text, sign);
    } else if (/^[A-Za-zı]$/.test(text) && !known.bare.has(text)) {
      if (!path()?.length || mayBeAccented(text, path())) return;
      known.waiting.push({ text, path });
      known.bare.add(text);
      known.own++;
    }
  };
  /** The letters of a font, their outlines drawn when a glyph is first held against them. */
  const drawn = (known: Known): BareLetter[] => {
    for (const { text, path } of known.waiting) known.letters.push(...bareLetters(text, path()));
    known.waiting = [];
    return known.letters;
  };
  const borrow = (known: Known, face: string) => {
    if (!face || known.own >= OWN_LETTERS_MIN) return;
    for (const other of faces.get(face) ?? []) {
      if (other === known) continue;
      for (const [sign, ink] of other.signs) if (!known.signs.has(sign)) known.signs.set(sign, ink);
      const had = new Set(known.bare);
      for (const letter of drawn(other)) {
        const bare = letter.text === "ı" ? "i" : letter.text === "ȷ" ? "j" : letter.text;
        if (had.has(bare)) continue;
        known.letters.push(letter);
        known.bare.add(bare);
      }
    }
  };
  return {
    /** The codes of each font whose names can't be right, with the text their outlines draw. */
    read(page: readonly AccentFont[]): Map<string, Map<number, string>> {
      for (const font of page) {
        const known = open(font);
        // a font whose space is a control code has all its codes moved, and its letters misnamed
        known.moved ||= font.glyphs.some((g) => MOVED_SPACE.test(g.text) && !g.path()?.length);
        if (!known.moved) for (const glyph of font.glyphs) learn(known, glyph);
      }
      const out = new Map<string, Map<number, string>>();
      for (const font of page) {
        const known = open(font);
        if (known.moved || !known.codes.size) continue;
        const letters = drawn(known);
        borrow(known, faceOf(font.name));
        for (const { code, text, path } of font.glyphs) {
          const judged = known.codes.get(code);
          if (!judged || judged.text !== undefined) continue;
          judged.text = fromBytes(text);
          if (judged.text === undefined && judged.signs < known.signs.size) {
            judged.signs = known.signs.size;
            judged.text = turnedSign(path(), known.signs);
          }
          if (judged.text === undefined && judged.by < letters.length) {
            judged.text = readAccented(path(), letters.slice(judged.by), judged)[0]?.text;
            judged.by = letters.length;
          }
          if (judged.text !== undefined) judged.drawn = undefined;
        }
        // where most stay unread the font's glyphs are signs or another script's letters
        const all = [...known.codes.values()];
        const some = all.filter((c) => c.text !== undefined).length >= READ_MIN * all.length;
        const found = new Map<number, string>();
        for (const { code, text } of font.glyphs) {
          const read = fromBytes(text) ?? (some ? known.codes.get(code)?.text : undefined);
          if (read !== undefined && unsound(text)) found.set(code, read);
        }
        if (found.size) out.set(font.id, found);
      }
      return out;
    },
  };
}
