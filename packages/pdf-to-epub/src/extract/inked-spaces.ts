// W-2306: some files say "space" of glyphs that draw letters and digits. A true space has no glyph
// in the font pdf.js loads (its outline is empty, so it is left out); one that is loaded and draws
// something is a character whose text is lost. It is read by its shape, and where that shape is
// more than one character's, by the order of the font's glyphs.

import { distance, pictureBox, references } from "./glyph-pictures.ts";

/** The characters pdf.js gives the glyphs it loaded; one the font lacks keeps its bare code, under
 * which another glyph's outline, or the font's "no such glyph" box, may be found. */
const LOADED = /^[-\u{100000}-\u{10fffd}]$/u;

/** Whether pdf.js loaded a glyph under this character. */
export const isLoaded = (drawn: string | undefined): boolean =>
  drawn !== undefined && LOADED.test(drawn);

/** Whether a glyph the file calls white space is in the loaded font, so that it draws something. */
export const inkedSpace = (text: string, drawn: string | undefined): boolean =>
  text !== "" && !text.trim() && isLoaded(drawn);

/** A picture this near a character's reference is that character's. */
const NEAR = 12;
/** It may be this far where the font's order says the same character. */
const LOOSELY = 40;
/** Other characters are told apart if they lie this many times farther. */
const APART = 1.6;
const FLOOR = 1;
/** Characters of one shape: the order of the font's glyphs, or their size, tells them apart. */
const ONE_SHAPE = ["0Oo", "1lI|", "cC", "kK", "pP", "sS", "uU", "vV", "wW", "xX", "yY", "zZ"];
/** The marks read by their shape and height; nothing else is drawn like them. */
const MARKS = "%&()/:.,-‐";
/** The box fonts draw for a character they lack says nothing. */
const BOXES = "□■▯▮";
/** A mark on the line starts within this of it (em). */
const ON_LINE = 0.03;
/** A bar wider than this is a dash or a minus, not a hyphen (em). */
const HYPHEN = 0.4;
/** Glyphs numbered as ASCII is, from any start: a font has that order once this many of its glyphs
 * are what it says and none is another. */
const ASCII_ORDER = 5;
/** Drawn this far from every drawing of a character, it is not that one. */
const FAR = 60;
/** This many of a font's glyphs have to stand in the order of the digits or the alphabet. */
const IN_ORDER = 3;

const PLAIN = [..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"];
const RUNS = [/[0-9]/, /[A-Z]/, /[a-z]/];
const runOf = (c: string) => RUNS.findIndex((r) => r.test(c));

export interface InkedGlyph {
  code: number;
  picture: Float32Array;
  /** What the same outline is where the file says it. */
  known?: string;
}

/** A glyph whose text is certain. */
export interface NamedCode {
  code: number;
  c: string;
}

type Box = ReturnType<typeof pictureBox>;

/** What a glyph may be by its shape alone. */
interface Shape {
  /** The plain letters and digits it may be. */
  all: string[];
  /** Whether it is as near to them as one drawing of a character is to another. */
  sure: boolean;
  mark?: string;
  known?: string;
  /** It draws nothing that can be read. */
  blank?: boolean;
}

function candidates(picture: Float32Array): Shape {
  const refs = references();
  const near = new Map<string, number>();
  let best = LOOSELY;
  let nearest = "";
  for (let i = 0; i < refs.count; i++) {
    const d = distance(picture, refs, i, LOOSELY);
    if (d >= LOOSELY) continue;
    const c = refs.text[i] as string;
    near.set(c, Math.min(d, near.get(c) ?? d));
    if (d >= best) continue;
    best = d;
    nearest = c;
  }
  // a letter with its accent is not the plain one
  if (nearest.normalize("NFD").length > 1) return { all: [], sure: false };
  if (nearest && BOXES.includes(nearest)) return { all: [], sure: false, blank: true };
  const reach = APART * Math.max(best, FLOOR);
  const mark = [...MARKS].find((c) => (near.get(c) ?? LOOSELY) <= reach);
  if (mark) return { all: [], sure: best <= NEAR, mark };
  const all = PLAIN.filter((c) => (near.get(c) ?? LOOSELY) <= reach);
  const like = ONE_SHAPE.filter((group) => all.some((c) => group.includes(c)));
  for (const c of like.join("")) if (c !== "|" && !all.includes(c)) all.push(c);
  // the nearest of all may be a sign or a letter of another alphabet
  const plain = Math.min(...PLAIN.map((c) => near.get(c) ?? LOOSELY));
  return { all, sure: best <= NEAR && plain <= best };
}

/** One embedded font's glyphs that the file calls spaces, as the pages show them. */
export class InkedSpaces {
  #seen = new Map<number, Shape & { box: Box; picture: Float32Array }>();

  /** Whether a glyph is only the box of a character the font lacks. */
  blank = (code: number): boolean => this.#seen.get(code)?.blank === true;

  /** Adds a page's glyphs; what each of them is, where that is settled. `named` are the font's
   * glyphs that have their right text; a `foreign` face also writes Greek or Cyrillic, whose "А"
   * is drawn as the Latin one: only the order of its glyphs tells them apart. */
  read(
    glyphs: Iterable<InkedGlyph>,
    named: readonly NamedCode[] = [],
    foreign = false,
  ): Map<number, string> {
    for (const { code, picture, known } of glyphs) {
      const seen = this.#seen.get(code) ?? {
        ...candidates(picture),
        box: pictureBox(picture),
        picture,
      };
      this.#seen.set(code, { ...seen, known: known ?? seen.known });
    }
    const out = new Map<number, string>();
    const sure = named.filter(({ c }) => PLAIN.includes(c));
    for (const [code, { all, sure: certain, known }] of this.#seen) {
      const c = known ?? (certain && all.length === 1 ? all[0] : undefined);
      if (c && PLAIN.includes(c)) sure.push({ code, c });
    }
    const start = asciiStart(sure);
    for (const [code, g] of this.#seen) {
      if (g.blank) continue;
      if (g.known !== undefined) out.set(code, g.known);
      else if (start !== undefined && code - start > 0x20 && code - start < 0x7f) {
        const c = String.fromCharCode(code - start);
        if (drawnLike(g.picture, c)) out.set(code, c);
      } else {
        const c = this.#alone(code, g, sure, foreign);
        if (c !== undefined) out.set(code, c);
      }
    }
    return out;
  }

  #alone(
    code: number,
    g: Shape & { box: Box },
    sure: readonly NamedCode[],
    foreign: boolean,
  ): string | undefined {
    if (g.mark) {
      if (!g.sure || !markFits(g.mark, g.box)) return undefined;
      return g.mark === "‐" ? "-" : g.mark;
    }
    const others = sure.filter((s) => s.code !== code);
    const inOrder = g.all.filter((c) => ordered(c, code, others) || this.#counted(c, code, others));
    if (inOrder.length) return inOrder.length === 1 ? inOrder[0] : undefined;
    const c = !foreign && g.sure && g.all.length === 1 ? g.all[0] : undefined;
    return c !== undefined && !misplaced(c, code, others) ? c : undefined;
  }

  /** Whether a digit stands at its place among the font's digits: two of them are certain, and
   * each of the others has a shape that fits its own place. */
  #counted(c: string, code: number, others: readonly NamedCode[]): boolean {
    if (runOf(c) !== 0) return false;
    const zero = code - Number(c);
    const digits = others.filter((o) => runOf(o.c) === 0);
    if (digits.length < IN_ORDER - 1 || digits.some((o) => o.code - Number(o.c) !== zero))
      return false;
    let fit = 0;
    for (let n = 0; n < 10; n++) {
      if (zero + n === code) continue;
      if (digits.some((o) => o.code === zero + n)) fit++;
      const other = this.#seen.get(zero + n);
      if (!other || digits.some((o) => o.code === zero + n)) continue;
      if (!other.all.includes(String(n))) return false;
      fit++;
    }
    return fit >= IN_ORDER;
  }
}

/** The number of a font's glyph for code 0 of ASCII, where its glyphs are in that order. */
function asciiStart(sure: readonly NamedCode[]): number | undefined {
  const starts = new Set(sure.map((s) => s.code - s.c.charCodeAt(0)));
  if (starts.size !== 1 || new Set(sure.map((s) => s.c)).size < ASCII_ORDER) return undefined;
  return [...starts][0];
}

function drawnLike(picture: Float32Array, c: string): boolean {
  const refs = references();
  return (refs.of.get(c) ?? []).some((i) => distance(picture, refs, i, FAR) < FAR);
}

function markFits(mark: string, { width, height, low }: Box): boolean {
  if (mark === ".") return Math.abs(low) <= ON_LINE && Math.abs(width - height) <= 0.2 * height;
  if (mark === ",") return low < -ON_LINE;
  if (mark === "-" || mark === "‐") return width <= HYPHEN && width >= 2 * height;
  if (mark === ":") return Math.abs(low) <= ON_LINE && height > 2 * width;
  return true;
}

/** Whether a glyph's number is a character's among the numbers of the font's other glyphs: digits
 * follow each other one by one, letters stand between their neighbours in the alphabet. */
function ordered(c: string, code: number, others: readonly NamedCode[]) {
  const run = runOf(c);
  const same = others.filter((o) => runOf(o.c) === run);
  if (same.length < IN_ORDER) return false;
  const step = (o: NamedCode) => o.code - o.c.charCodeAt(0);
  const place = code - c.charCodeAt(0);
  if (same.every((o) => step(o) === place)) return true;
  if (run === 0) return false;
  const kept = same.every((a) => same.every((b) => a.c < b.c === a.code < b.code || a.c === b.c));
  const before = same.filter((o) => o.c < c);
  const after = same.filter((o) => o.c > c);
  return (
    kept &&
    before.length > 0 &&
    after.length > 0 &&
    before.every((o) => o.code < code) &&
    after.every((o) => o.code > code)
  );
}

/** Whether the font's other digits follow each other and this one has another one's number. */
function misplaced(c: string, code: number, others: readonly NamedCode[]) {
  if (runOf(c) !== 0) return false;
  const bases = new Set(others.filter((o) => runOf(o.c) === 0).map((o) => o.code - Number(o.c)));
  const digits = others.filter((o) => runOf(o.c) === 0).length;
  return digits >= IN_ORDER && bases.size === 1 && !bases.has(code - Number(c));
}
