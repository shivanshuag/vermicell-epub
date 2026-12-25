// W-2075, W-2076, W-2078: letters of ordinary words that the PDF's own table of characters names wrongly,
// while the glyph drawn is right: "ff" named "↵", "fi" named "W" or "-", a hyphen named ",". The
// evidence is the glyph's own outline beside the outlines of the letters it is made of, never
// the words it would give.

import { RTL_LETTER } from "../script/number-order.ts";
import { contours, outlineSign } from "./math-fonts.ts";

/** A glyph's outline in em, as pdf.js draws it. */
type Path = ArrayLike<number>;

/** W-2075: the side of a square of the grid that outlines are compared on (em). */
const CELL_EM = 0.02;
/** The grid's lowest row, and how many rows it has: from under the descenders to over accents. */
const FOOT = -15;
const ROWS = 70;
/** W-2075: three letters joined are no wider than this (cells). */
const MAX_COLUMNS = 70;

/** The cells an outline fills, column by column from `left`, and its box in cells. */
export interface Ink {
  left: number;
  columns: number;
  low: number;
  high: number;
  cells: Uint8Array;
  count: number;
}

/** Where the ink ends on the right (em) in the rows from `low` to `high` (em), or undefined. */
export function inkEnd(ink: Ink, low: number, high: number): number | undefined {
  const [from, to] = [low, high].map((y) => Math.round(y / CELL_EM) - FOOT) as [number, number];
  for (let c = ink.columns - 1; c >= 0; c--)
    for (let r = from; r < to; r++)
      if (ink.cells[c * ROWS + r]) return (ink.left + c + 1) * CELL_EM;
  return undefined;
}

/** W-2075: the cells whose middle the outline's fill covers (non-zero winding). */
export function inkOf(path: Path | undefined): Ink | undefined {
  const cs = contours(path);
  if (!cs?.length) return undefined;
  const left = Math.floor(Math.min(...cs.map((c) => c.x0)) / CELL_EM);
  const right = Math.ceil(Math.max(...cs.map((c) => c.x1)) / CELL_EM);
  const columns = right - left;
  if (columns < 1 || columns > MAX_COLUMNS) return undefined;
  const cells = new Uint8Array(columns * ROWS);
  let low = ROWS;
  let high = -1;
  let count = 0;
  for (let row = 0; row < ROWS; row++) {
    const y = (FOOT + row + 0.5) * CELL_EM;
    const at: Array<[number, number]> = [];
    for (const { trace } of cs)
      for (let i = 0; i < trace.length; i++) {
        const [x0, y0] = trace[i] as [number, number];
        const [x1, y1] = trace[(i + 1) % trace.length] as [number, number];
        if (y0 <= y === y1 <= y) continue;
        at.push([x0 + ((y - y0) * (x1 - x0)) / (y1 - y0), y1 > y0 ? 1 : -1]);
      }
    if (!at.length) continue;
    at.sort((a, b) => a[0] - b[0]);
    let winding = 0;
    for (let i = 0; i + 1 < at.length; i++) {
      winding += (at[i] as [number, number])[1];
      if (!winding) continue;
      const from = Math.ceil((at[i] as [number, number])[0] / CELL_EM - 0.5) - left;
      const to = Math.ceil((at[i + 1] as [number, number])[0] / CELL_EM - 0.5) - left;
      for (let c = Math.max(0, from); c < Math.min(columns, to); c++) {
        if (cells[c * ROWS + row]) continue;
        cells[c * ROWS + row] = 1;
        count++;
        low = Math.min(low, row);
        high = Math.max(high, row);
      }
    }
  }
  return count ? { left, columns, low, high, cells, count } : undefined;
}

/** The ink one cell fatter every way, over the same columns. */
function fatter(ink: Ink): Uint8Array {
  const out = new Uint8Array(ink.cells.length);
  for (let c = 0; c < ink.columns; c++)
    for (let r = 0; r < ROWS; r++) {
      if (!ink.cells[c * ROWS + r]) continue;
      for (let k = Math.max(0, c - 1); k <= Math.min(ink.columns - 1, c + 1); k++)
        for (let q = Math.max(0, r - 1); q <= Math.min(ROWS - 1, r + 1); q++) out[k * ROWS + q] = 1;
    }
  return out;
}

/** W-2075: the ligatures that ordinary text faces draw as one glyph, longest first. */
export const JOINED = ["ffi", "ffl", "ff", "fi", "fl", "fj", "ft", "tt", "ti", "tf"] as const;
/** W-2075: the row (cells over the baseline) where each letter of a ligature is one stroke. */
const STROKE_ROW = 11 - FOOT;

/** W-2075: the rows over the small letters' height, where a tall letter and a "t" have a stem. */
const STEM_ROW = 26 - FOOT;
const TALL_ROW = 32 - FOOT;
const STEM_SHARE = 0.8;

/** An "i" or "j" without its dot, which the "f" before it often takes the place of. */
function undotted(ink: Ink): Ink {
  // the highest empty row under some ink
  const filled = (r: number) => {
    for (let c = 0; c < ink.columns; c++) if (ink.cells[c * ROWS + r]) return true;
    return false;
  };
  let r = ink.high;
  while (r > ink.low && filled(r)) r--;
  if (r <= ink.low) return ink;
  const cells = ink.cells.slice();
  let count = ink.count;
  for (let c = 0; c < ink.columns; c++)
    for (let q = r; q <= ink.high; q++)
      if (cells[c * ROWS + q]) {
        cells[c * ROWS + q] = 0;
        count--;
      }
  while (r > ink.low && !filled(r)) r--;
  return { ...ink, cells, count, high: r };
}

/** The strokes a row of the ink crosses: the first column of each and the one after its last. */
function strokes(ink: Ink, row = STROKE_ROW): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let c = 0; c < ink.columns; c++) {
    if (!ink.cells[c * ROWS + row]) continue;
    const last = out.at(-1);
    if (last && last[1] === c) last[1]++;
    else out.push([c, c + 1]);
  }
  return out;
}

export interface JoinedRead {
  text: string;
  /** How like its letter the least like part of the glyph is, 0 to 1. */
  score: number;
  /** The same for the whole glyph. */
  same: number;
}

/** W-2075: how like `letter` the glyph is over the columns `from` to `to`, its stroke at `at`. */
function likeness(
  ink: Ink,
  fat: Uint8Array,
  letter: { ink: Ink; fat: Uint8Array },
  at: number,
  [from, to]: [number, number],
  slant: number,
): number {
  const part = letter.ink;
  let on = 0;
  let all = 0;
  // the first and the last letter count whole, also where they reach past the glyph
  const first = Math.min(0, at);
  const end = Math.max(ink.columns, at + part.columns);
  for (let c = first; c < end; c++) {
    const k = c - at;
    const inside = k >= 0 && k < part.columns;
    const here = c >= 0 && c < ink.columns;
    for (let r = 0; r < ROWS; r++) {
      const lean = Math.round(slant * (r - STROKE_ROW));
      if ((from && c < from + lean) || (to < ink.columns && c >= to + lean)) continue;
      if (here && ink.cells[c * ROWS + r]) {
        all++;
        if (inside && letter.fat[k * ROWS + r]) on++;
      }
      if (inside && part.cells[k * ROWS + r]) {
        all++;
        if (here && fat[c * ROWS + r]) on++;
      }
    }
  }
  return all ? on / all : 0;
}

/**
 * W-2075: whether the glyph's stem at `at` ends as the letter's does: an "i" leaves a white row
 * under its dot (or under the hook that took the dot's place), a tall letter has its stem on up.
 */
function stemFits(
  ink: Ink,
  fat: Uint8Array,
  letter: { given: Ink; ink: Ink },
  at: number,
): boolean {
  const { given, ink: part } = letter;
  const filled = (cells: Uint8Array, columns: number, c: number, r: number) =>
    c >= 0 && c < columns && cells[c * ROWS + r] === 1;
  if (part.high < given.high) {
    // the middle of the dot, on the letter's slant
    let low = part.high + 1;
    const row = (r: number) => {
      const cs: number[] = [];
      for (let c = 0; c < given.columns; c++) if (given.cells[c * ROWS + r]) cs.push(c);
      return cs;
    };
    while (low < given.high && !row(low).length) low++;
    const dot = row(Math.round((low + given.high) / 2));
    const c = Math.round(((dot[0] ?? 0) + (dot.at(-1) ?? 0)) / 2) + at;
    for (let r = part.high + 1; r <= low + 1; r++)
      if (!filled(ink.cells, ink.columns, c, r)) return true;
    return false;
  }
  let on = 0;
  let all = 0;
  for (let r = STEM_ROW; r < Math.min(part.high, TALL_ROW - 2); r++)
    for (let c = 0; c < part.columns; c++) {
      if (!part.cells[c * ROWS + r]) continue;
      all++;
      if (filled(fat, ink.columns, c + at, r)) on++;
    }
  return on >= STEM_SHARE * all;
}

/**
 * W-2075: the ligature a glyph draws, by the outlines of the letters `f`, `i`, `l`, `t`, `j` of the
 * same face: as many upright strokes as letters, and round each stroke the shape of its letter.
 * With `slant` (columns a row) the letters' parts are cut along the face's slant (W-2201).
 */
export function readJoined(
  ink: Ink,
  letters: ReadonlyMap<string, Ink>,
  slant = 0,
): JoinedRead | undefined {
  const at = strokes(ink);
  if (at.length < 2 || at.length > 3) return undefined;
  const fat = fatter(ink);
  const refs = new Map<
    string,
    { given: Ink; ink: Ink; fat: Uint8Array; stroke: [number, number] }
  >();
  for (const [ch, given] of letters) {
    const part = ch === "i" || ch === "j" ? undotted(given) : given;
    const [stroke, other] = strokes(part);
    if (stroke && !other) refs.set(ch, { given, ink: part, fat: fatter(part), stroke });
  }
  const middle = ([a, b]: [number, number]) => (a + b) / 2;
  const window = (k: number): [number, number] => [
    k
      ? Math.round((middle(at[k - 1] as [number, number]) + middle(at[k] as [number, number])) / 2)
      : 0,
    k + 1 < at.length
      ? Math.round((middle(at[k] as [number, number]) + middle(at[k + 1] as [number, number])) / 2)
      : ink.columns,
  ];
  const memo = new Map<string, number>();
  const like = (ch: string, k: number): number => {
    const key = `${ch}${k}`;
    let share = memo.get(key);
    if (share === undefined) {
      const ref = refs.get(ch);
      share = 0;
      if (ref) {
        const to = Math.round(middle(at[k] as [number, number]) - middle(ref.stroke));
        if (stemFits(ink, fat, ref, to))
          share = Math.max(
            ...[-1, 0, 1].map((d) => likeness(ink, fat, ref, to + d, window(k), slant)),
          );
      }
      memo.set(key, share);
    }
    return share;
  };
  let best: JoinedRead | undefined;
  for (const text of JOINED) {
    if (text.length !== at.length) continue;
    const shares = [...text].map((ch, k) => like(ch, k));
    const score = Math.min(...shares);
    const same = shares.reduce((a, b) => a + b, 0) / shares.length;
    if (score && (!best || same > best.same)) best = { text, score, same };
  }
  return best;
}

/** W-2075: how like the letters every part of a glyph must be for it to be read as a ligature. */
const JOINED_MIN = 0.87;
/** W-2075: a font of ligatures alone has no more codes than this on a page. */
const MAX_LIGATURE_CODES = 8;
/** W-2076: a hyphen is a level bar no longer than this (em), clear of the baseline. */
const HYPHEN_MAX_EM = 0.45;
const HYPHEN_MIN_FOOT_EM = 0.12;
/** W-2076: a hyphen's outline has few corners, so longer paths aren't looked at (numbers). */
const HYPHEN_MAX_PATH = 64;

/** A font's glyph on a page: its text, code and outline, and how often it follows a small letter. */
export interface WordGlyph {
  code: number;
  text: string;
  path: () => Path | undefined;
  uses: number;
  /** Uses right after a lower-case letter, no space between. */
  after: number;
  /** Uses with a lower-case letter right before or right after. */
  beside: number;
}

/** One font of a page that writes words. */
export interface WordFont {
  /** The font's id in the document, for what `WordMemory` keeps of it. */
  id?: string;
  name: string;
  /** Whether it draws words itself (a font of ligatures alone draws none). */
  words: boolean;
  glyphs: WordGlyph[];
}

/** A face's name without its subset tag, and without the "Expert" of its set of extra glyphs. */
const faceOf = (name: string) =>
  name
    .replace(/^[A-Z]{6}\+/, "")
    .toLowerCase()
    .replace(/expert|[^a-z0-9]/g, "");

/** W-2075: what a ligature is misread as: a capital, a digit or a sign, never a small letter. */
const NOT_SMALL = /^[^\p{Ll}\p{M}\p{Z}\p{C}]$/u;

function lettersOf(font: WordFont): Map<string, Ink> {
  const out = new Map<string, Ink>();
  for (const g of font.glyphs) {
    if (!/^[filtj]$/.test(g.text) || out.has(g.text)) continue;
    const ink = inkOf(g.path());
    if (ink) out.set(g.text, ink);
  }
  return out;
}

/** W-2075: the ligature a glyph's outline is, by the letters of its face. */
function joinedText(
  g: WordGlyph,
  letters: ReadonlyMap<string, Ink>,
  slant = 0,
): string | undefined {
  const ink = inkOf(g.path());
  const read = ink && readJoined(ink, letters, slant);
  return read && read.score >= JOINED_MIN ? read.text : undefined;
}

/**
 * W-2075: a page's glyphs whose text is a capital, a digit or a sign and whose outline is a
 * ligature of the same face's own letters. The outline alone is not enough: "H" and "U" are near
 * two "l"s in some faces. So either the font gives that text to another code too, of another
 * shape, and this one stands mostly after small letters; or the font has no small letter, each
 * of its codes is a different ligature by the letters of its sister font, and they stand by
 * small letters, one of them after one.
 */
function readLigatures(font: WordFont, fonts: readonly WordFont[]): Map<number, string> {
  const out = new Map<number, string>();
  const texts = new Map<string, number>();
  for (const g of font.glyphs) texts.set(g.text, (texts.get(g.text) ?? 0) + 1);
  const twice = font.glyphs.filter(
    (g) => (texts.get(g.text) as number) > 1 && NOT_SMALL.test(g.text) && 2 * g.after > g.uses,
  );
  if (font.words && twice.length) {
    const letters = lettersOf(font);
    if (letters.size > 1)
      for (const g of twice) {
        const text = joinedText(g, letters);
        if (text) out.set(g.code, text);
      }
    if (out.size) return out;
  }
  if (
    font.glyphs.length > MAX_LIGATURE_CODES ||
    !font.glyphs.every((g) => NOT_SMALL.test(g.text) && 2 * g.beside > g.uses) ||
    !font.glyphs.some((g) => g.after)
  )
    return out;
  const face = faceOf(font.name);
  for (const sister of fonts) {
    if (sister === font || !face || faceOf(sister.name) !== face) continue;
    const letters = lettersOf(sister);
    if (!letters.has("f")) continue;
    const reads = font.glyphs.map((g) => joinedText(g, letters));
    if (reads.every((t) => t) && new Set(reads).size === reads.length) {
      for (const [i, g] of font.glyphs.entries()) out.set(g.code, reads[i] as string);
      break;
    }
  }
  return out;
}

/** W-2078: a font's codes are read by its sister font when this many of its outlines are there. */
const SAME_SHAPES_MIN = 6;
// biome-ignore lint/suspicious/noControlCharactersInRegex: codes without a table come as they are.
const CONTROL = /^[\u0000-\u001f]$/;

/**
 * W-2078: the standard strings of the Compact Font Format after "~" (from the 96th, "¡"). A font
 * whose glyphs are numbered in that order from the space has every ASCII letter 32 from its code.
 */
const STANDARD_STEP = 32;
const STANDARD_AFTER_ASCII = "¡¢£⁄¥ƒ§¤'“«‹›ﬁﬂ–†‡·¶•‚„”»…‰¿";

/** W-2078: the character `step` from `code`. */
function stepped(code: number, step: number): string | undefined {
  const to = code + step;
  if (to >= 0x20 && to <= 0x7e) {
    if (step === STANDARD_STEP && (to === 0x27 || to === 0x60)) return to === 0x27 ? "’" : "‘";
    return String.fromCodePoint(to);
  }
  return step === STANDARD_STEP && to > 0x7e ? [...STANDARD_AFTER_ASCII][to - 0x7f] : undefined;
}

/** An outline as a key: the same drawing in two subsets of one face gives the same numbers. */
function shapeOf(path: Path | undefined): string | undefined {
  return path?.length ? Array.from(path, (v) => Math.round(v * 1000)).join() : undefined;
}

/** W-2201: what the pages looked at tell of the fonts without a table and of their sister fonts. */
export interface WordMemory {
  /** For each face, the text of each outline that its fonts with a table draw. */
  shapes: Map<string, Map<string, string>>;
  /** For each face, the outlines of the letters its ligatures are made of. */
  letters: Map<string, Map<string, Ink>>;
  /** The text of the codes read in each font without a table, and how many of them by outline. */
  read: Map<string, { face: string; codes: Map<number, string>; same: number }>;
  /** Each font without a table, with the codes that draw something and are not read yet. */
  unread: Map<string, Set<number>>;
  /** Those of them that draw a space: they write words, as a font of large brackets does not. */
  spaced: Set<string>;
  /** The sister fonts' glyphs already looked at. */
  seen: Set<string>;
}
export const wordMemory = (): WordMemory => ({
  shapes: new Map(),
  letters: new Map(),
  read: new Map(),
  unread: new Map(),
  spaced: new Set(),
  seen: new Set(),
});

/** W-2078: a font whose codes pdf.js gives as they are, control codes among them. */
const isUntabled = (font: WordFont) =>
  font.glyphs.some((g) => CONTROL.test(g.text)) &&
  font.glyphs.every((g) => g.text === String.fromCodePoint(g.code));

/** W-2201: a sign's outline turned half round: "?" is "¿" turned, in the faces that have both. */
const TURNED: Readonly<Record<string, string>> = { "¿": "?", "?": "¿", "¡": "!", "!": "¡" };
const TURNED_MIN = 0.9;

function turned(ink: Ink): Ink {
  const { columns, low, high } = ink;
  const cells = new Uint8Array(ink.cells.length);
  for (let c = 0; c < columns; c++)
    for (let r = low; r <= high; r++)
      if (ink.cells[c * ROWS + r]) cells[(columns - 1 - c) * ROWS + low + high - r] = 1;
  return { ...ink, cells };
}

/** W-2201: how far a face's letters lean (columns a row), by the stem of its "l". */
function slantOf(letters: ReadonlyMap<string, Ink>): number {
  const l = letters.get("l");
  if (!l) return 0;
  const [low, second] = strokes(l);
  const [high, other] = strokes(l, STEM_ROW);
  if (!low || !high || second || other) return 0;
  return (high[0] + high[1] - low[0] - low[1]) / 2 / (STEM_ROW - STROKE_ROW);
}

/** W-2201: how much of two outlines' ink is the other's too, each laid on the other's box. */
function alike(a: Ink, b: Ink): number {
  if (Math.abs(a.columns - b.columns) > 1 || Math.abs(a.high - a.low - b.high + b.low) > 1)
    return 0;
  const lift = b.low - a.low;
  const share = (x: Ink, y: Ink, dy: number) => {
    const fat = fatter(y);
    let on = 0;
    for (let c = 0; c < Math.min(x.columns, y.columns); c++)
      for (let r = x.low; r <= x.high; r++)
        if (x.cells[c * ROWS + r] && fat[c * ROWS + r + dy]) on++;
    return on / x.count;
  };
  return Math.min(share(a, b, lift), share(b, a, -lift));
}

/** W-2201: a face's family: its name up to the style ("Text-Italic" is of "Text"). */
const familyOf = (face: string) =>
  face.replace(/(?:regular|roman|italic|oblique|bold|medium)+$/, "");

/** W-2201: how many codes two styles must have alike, and in what share, for one to read the other. */
const SAME_NUMBERS_MIN = 12;
const SAME_NUMBERS_SHARE = 0.9;

/**
 * W-2201: a code's text by a font without a table of another style of the family. The styles of a
 * family may number their glyphs alike in long stretches: where the two agree in nearly all the
 * codes that both have read, and in the nearest ones before and after this code, the code between
 * them is the same too. A subset with numbers of its own differs in most.
 */
function byNumber(
  code: number,
  own: ReadonlyMap<number, string>,
  other: ReadonlyMap<number, string>,
) {
  const text = other.get(code);
  if (!text?.trim()) return undefined;
  let shared = 0;
  let same = 0;
  let before = -1;
  let after = Number.POSITIVE_INFINITY;
  for (const [at, its] of own) {
    const there = other.get(at);
    if (there === undefined || !its.trim()) continue;
    shared++;
    if (there === its) same++;
    if (at < code) before = Math.max(before, at);
    else after = Math.min(after, at);
  }
  const alike = (at: number) => own.has(at) && own.get(at) === other.get(at);
  return same >= SAME_NUMBERS_MIN &&
    same >= shared * SAME_NUMBERS_SHARE &&
    alike(before) &&
    alike(after)
    ? text
    : undefined;
}

/** W-2078, W-2201: keeps the outlines that a page's sister fonts of `face` draw, with their text. */
function learnFace(face: string, fonts: readonly WordFont[], memory: WordMemory) {
  const shapes = memory.shapes.get(face) ?? new Map<string, string>();
  const letters = memory.letters.get(face) ?? new Map<string, Ink>();
  memory.shapes.set(face, shapes);
  memory.letters.set(face, letters);
  for (const sister of fonts) {
    if (faceOf(sister.name) !== face || memory.unread.has(sister.id ?? "")) continue;
    if (sister.glyphs.some((g) => CONTROL.test(g.text))) continue;
    for (const g of sister.glyphs) {
      const key = `${sister.id}:${g.code}`;
      if (sister.id !== undefined && memory.seen.has(key)) continue;
      const shape = shapeOf(g.path());
      if (!shape) continue;
      memory.seen.add(key);
      if (g.text.trim() && !shapes.has(shape)) shapes.set(shape, g.text);
    }
    for (const [ch, ink] of lettersOf(sister)) if (!letters.has(ch)) letters.set(ch, ink);
  }
  return { shapes, letters };
}

/**
 * W-2078: a font with no table of characters, whose codes pdf.js gives as they are ("$O\0NOT"
 * for "Do not"), read by a sister font of the same face that has one. The glyphs drawn in both,
 * point for point, give their text; when their ASCII letters all stand one step from their codes,
 * the step reads the font's other codes in that range. What is left is read by its own outline
 * (W-2201). A glyph that nothing reads keeps its text. Without `whole` only the page's own sister
 * fonts read it, as they do for a face of right-to-left letters.
 */
function readUntabled(
  font: WordFont,
  fonts: readonly WordFont[],
  memory: WordMemory,
  whole = true,
): Map<number, string> {
  const face = faceOf(font.name);
  // W-2201: a page that uses few codes may have no control code among them
  const before = font.id === undefined ? undefined : memory.read.get(font.id);
  const out = new Map(before?.codes);
  const known = before !== undefined || memory.unread.has(font.id ?? "");
  if (!face || (!known && !isUntabled(font))) return out;
  const unread = memory.unread.get(font.id ?? "") ?? new Set<number>();
  if (font.id !== undefined) memory.unread.set(font.id, unread);
  const { shapes, letters } = learnFace(face, fonts, memory);
  // such lines still come out with their figures and words in the wrong order
  if (whole && [...shapes.values()].some((t) => RTL_LETTER.test(t))) {
    unread.clear();
    memory.read.delete(font.id ?? "");
    return readUntabled(font, fonts, wordMemory(), false);
  }
  for (const g of font.glyphs)
    if (!g.path()?.length) memory.spaced.add(font.id ?? "");
    else if (!out.has(g.code)) unread.add(g.code);
  if (!shapes.size) return out;
  let same = before?.same ?? 0;
  let right = 0;
  for (const g of font.glyphs) {
    const text = out.has(g.code) ? undefined : shapes.get(shapeOf(g.path()) ?? "");
    if (text === undefined) continue;
    same++;
    if (text === g.text) right++;
    out.set(g.code, text);
  }
  if (same < SAME_SHAPES_MIN || (right && !before)) return new Map();
  // a code that draws nothing is a space
  for (const g of font.glyphs)
    if (!out.has(g.code) && !g.path()?.length && (whole || CONTROL.test(g.text)))
      out.set(g.code, " ");
  const steps = new Set<number>();
  for (const [code, text] of out)
    if (/^[A-Za-z]$/.test(text)) steps.add((text.codePointAt(0) as number) - code);
  const [step] = steps;
  if (steps.size === 1 && step)
    for (const g of font.glyphs) {
      const text = out.has(g.code) ? undefined : stepped(g.code, step);
      // the space draws nothing, and every other character something
      if (text && (text === " ") === !g.path()?.length) out.set(g.code, text);
    }
  if (whole) readRest(font, out, letters, memory);
  for (const code of out.keys()) unread.delete(code);
  if (font.id !== undefined) memory.read.set(font.id, { face, codes: out, same });
  return out;
}

/** W-2201: the glyphs that no sister font draws, read by the letters and signs read already. */
function readRest(
  font: WordFont,
  out: Map<number, string>,
  sisters: ReadonlyMap<string, Ink>,
  memory: WordMemory,
) {
  const rest = () => font.glyphs.filter((g) => !out.has(g.code));
  if (!rest().length) return;
  const had = new Set(out.values());
  const read = (g: WordGlyph, text: string | undefined) => {
    if (!text || had.has(text)) return;
    had.add(text);
    out.set(g.code, text);
  };
  const texts = font.glyphs.map((g) => ({ ...g, text: out.get(g.code) ?? "" }));
  const letters = new Map([...sisters, ...lettersOf({ ...font, glyphs: texts })]);
  if (letters.has("f")) for (const g of rest()) read(g, joinedText(g, letters, slantOf(letters)));
  for (const { text, path } of texts) {
    const other = TURNED[text];
    const ink = other && !had.has(other) ? inkOf(path()) : undefined;
    if (!other || !ink) continue;
    const half = turned(ink);
    for (const g of rest()) {
      const its = inkOf(g.path());
      if (its && alike(half, its) >= TURNED_MIN) read(g, other);
    }
  }
  const face = faceOf(font.name);
  for (const [id, other] of memory.read) {
    // another subset of the same face would have shown the glyph's own outline
    if (id === font.id || other.face === face || familyOf(other.face) !== familyOf(face)) continue;
    for (const g of rest()) read(g, byNumber(g.code, out, other.codes));
  }
}

/**
 * W-2201: takes in fonts before their page's turn. Whether the pages to come may read more: a
 * font without a table that writes words has a code unread.
 */
export function learnWordFonts(fonts: readonly WordFont[], memory: WordMemory): boolean {
  for (const font of fonts) readUntabled(font, fonts, memory);
  for (const face of new Set([...memory.read.values()].map((r) => r.face)))
    learnFace(face, fonts, memory);
  return [...memory.unread].some(([id, codes]) => codes.size > 0 && memory.spaced.has(id));
}

/** W-2076: whether an outline is a hyphen: one short level bar at the middle of small letters. */
function isHyphen(path: Path | undefined): boolean {
  if (!path || path.length > HYPHEN_MAX_PATH || outlineSign(path) !== "−") return false;
  const [bar] = contours(path) ?? [];
  return bar !== undefined && bar.x1 - bar.x0 <= HYPHEN_MAX_EM && bar.y0 >= HYPHEN_MIN_FOOT_EM;
}

/**
 * W-2075, W-2076, W-2078: the codes of each font of a page whose text its outlines prove false, with the text they draw.
 */
export function readWordGlyphs(
  fonts: readonly WordFont[],
  memory: WordMemory = wordMemory(),
): Map<number, string>[] {
  return fonts.map((font) => {
    const untabled = readUntabled(font, fonts, memory);
    if (untabled.size) return untabled;
    const out = readLigatures(font, fonts);
    if (!font.words) return out;
    for (const g of font.glyphs)
      if (/^[A-Za-z0-9,.;:!?]$/.test(g.text) && isHyphen(g.path())) out.set(g.code, "-");
    return out;
  });
}

/** Whether a glyph's text is of small letters, for `WordGlyph.after`. */
export const isSmall = (text: string) => /^\p{Ll}+$/u.test(text);
