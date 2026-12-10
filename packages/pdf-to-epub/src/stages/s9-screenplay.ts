// W-1230…W-1236: screenplays. A script typed to the screenplay convention (a fixed-pitch font,
// a few fixed left indents: action, dialogue, parentheticals and character cues; scene headings
// and transitions) is laid out by those indents, not as code or tables: scene headings become
// headings, action and dialogue reflow as paragraphs, cues and parentheticals keep their own
// lines, and the page furniture of the format (scene numbers or timecodes in the margins,
// "(MORE)" and the cue repeated after a page break, "CONTINUED") goes to the drop ledger.
//
// The detection reads only the document's own geometry: its indents are measured, never
// assumed, so a script set with a 1.5-inch or a 1-inch left margin, at 10 or 12 pitch, is the
// same to it. Pages that do not fit the measured indents go through the normal stages.

import type {
  Block,
  BookStats,
  HeadingBlock,
  Inline,
  Line,
  LineRun,
  PageBlocks,
  PageLines,
  ParagraphBlock,
} from "../types.ts";
import { inlineContent, inlineText } from "./s11-inline-styles.ts";
import type { NavEntry } from "./s14-headings.ts";

/** W-1230: the share of a page's characters in a fixed-pitch face, for a script page. */
export const SCRIPT_MONO_SHARE = 0.8;
/** W-1230: character cues (a capitals line over an indented line) a script shows at least. */
export const SCRIPT_MIN_CUES = 6;
/** W-1230: scene headings, scene numbers or transitions a script shows at least. */
export const SCRIPT_MIN_SCENES = 2;
/**
 * W-1238 (WP-BY): a script written without scene headings or transitions shows at
 * least this many cues for each of its fixed-pitch pages instead.
 */
export const SCRIPT_CUES_PER_PAGE = 3;
/** W-1230: the share of cues set at the one cue indent (the format puts them all there). */
export const SCRIPT_CUE_SHARE = 0.6;
/** W-1230: the share of a script's lines that start at one of its four indents. */
export const SCRIPT_FIT_SHARE = 0.8;
/** W-1230: the same for one page of the script (a page of song or a list fits less). */
export const SCRIPT_PAGE_FIT_SHARE = 0.6;
/** W-1230: an indent is matched within this many characters. */
export const SCRIPT_INDENT_TOL = 1.5;
/** W-1230: indents of dialogue and cue lie at least this many characters apart and from action. */
export const SCRIPT_INDENT_MIN_STEP = 3;
/** W-1231: a step of more than this many line pitches is a blank line (a new element). */
export const SCRIPT_GAP_PITCH = 1.5;
/**
 * W-1240 (WP-CA): a speech's lines step at most this many line pitches apart (double-spaced
 * dialogue steps two; three is a blank line between elements).
 */
export const SCRIPT_DOUBLE_MAX = 2.5;
/** W-1240 (WP-CA): speeches measured, at least, before their own step is used. */
export const SCRIPT_DOUBLE_MIN_SPEECHES = 6;
/**
 * W-1240 (WP-CA): speeches are single-spaced when this share of the measured steps is a line
 * pitch (a one-line speech followed by action at its indent measures an element gap).
 */
export const SCRIPT_SINGLE_SHARE = 0.25;
/** W-1230: a character cue is at most this many characters long. */
export const SCRIPT_CUE_MAX_CHARS = 50;
/** W-1236: a title page holds at most this many lines. */
export const SCRIPT_TITLE_MAX_ROWS = 30;
/** W-1236: title pages come among the first this many pages with text, before the script. */
export const SCRIPT_TITLE_MAX_PAGES = 3;
/** W-1230: a typewriter face advances 0.6 em a character (Courier and its kin). */
const TYPEWRITER_ADVANCE = 0.6;
const ADVANCE_TOL = 0.04;

/** The furniture rule ids (W-150 ledger). */
const RULE_MARGIN = "W-1232";
const RULE_BREAK = "W-1233";

/** W-1232: a scene number as scripts print it ("12", "12A", "A12", "12.", with a revision star). */
const SCENE_NUMBER = /^\*?[A-Z]{0,2}\d{1,4}[A-Z]{0,3}\.?\*?$/u;
/** W-1232: a timecode ("10:00:40", "01:02:03:04"). */
const TIMECODE = /^\d{1,2}:\d{2}(?::\d{2})?(?:[:;.]\d{2})?$/u;
/** W-1231: a scene heading. */
const SLUG =
  /^(?:INT|EXT|I\/E|E\/I|INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|INT\.?\s*-\s*EXT|INTERIOR|EXTERIOR)(?:[.\s/:–—-]|$)/u;
/** W-1231: a transition's opening word. */
const TRANSITION_START =
  /^(?:FADE|CUT|DISSOLVE|SMASH|MATCH|JUMP|WIPE|IRIS|INTERCUT|TIME CUT|HARD CUT|BACK TO)\b/u;
/** W-1237 (WP-BY): an omitted scene ("OMITTED", "SCENE 7 OMITTED", "SCENES 12-14 OMIT"). */
const OMITTED = /^(?:SCENES?\s+[\dA-Z,&\s-]*\s)?(?:OMIT|OMITTED|DELETED)\.?$/iu;
/** W-1240 (WP-CA): a revision mark, as scripts print them in the right margin. */
const REVISION_MARK = /^\*+$/u;
/** W-1233: "(MORE)" under a speech broken by the page. */
const MORE = /^\(\s*MORE\s*\)$/iu;
/** W-1233: "CONTINUED:", "(CONTINUED)", "CONTINUED: (2)" at a page's top or foot. */
const CONTINUED =
  /^(?:\(\s*CONTINUED\s*\)|CONTINUED:?(?:\s*\(\d+\))?|CONT(?:INUED)?\.{0,3}\s*\(\d+\))$/iu;
/** W-1233: a cue's "continued" extension. */
const CONTD = /\(\s*(?:CONT['’`]?D|CONT\.|CONTINUING|CONTINUED)\s*\)/iu;

export type ScriptRole =
  | "slug"
  | "shot"
  | "action"
  | "cue"
  | "paren"
  | "dialogue"
  | "trans"
  | "title"
  | "omit"
  | "note";

/** W-1230: the script's indents and measures, in points. */
export interface ScriptModel {
  action: number;
  dialogue: number;
  paren: number;
  cue: number;
  /** The right edge of the action lines (95th percentile). */
  right: number;
  /** Line pitch. */
  pitch: number;
  /** One character's advance. */
  char: number;
  /**
   * W-1240 (WP-CA): the step between the lines of one speech: the line pitch, or two of them
   * where dialogue is double-spaced (the multi-camera format).
   */
  dialoguePitch: number;
  /**
   * W-1241 (WP-CA): a script set at one speech indent, its cues over (or before) the speech at
   * the same indent, not at four indents. `cue`, `dialogue` and `paren` are then that indent.
   */
  speech?: boolean;
  /** W-1241 (WP-CA): pieces starting left of this x are a side column of notes and timecodes. */
  side?: number;
}

/** What a page ended on, for the speech carried over the page break (W-1233). */
interface PageEnd {
  cue?: string;
  inSpeech: boolean;
  more: boolean;
}

export interface Screenplay {
  model: ScriptModel;
  /** Pages laid out as script (the title pages included). */
  pages: Set<number>;
  titlePages: Set<number>;
  /** W-1236: the title-page title. */
  title?: string;
  /** W-1236 (WP-BY): the running head the script pages share, with draft words cut off. */
  runningTitle?: string;
  /** Ids of the blocks this module made (S14 leaves them alone). */
  ids: Set<string>;
  ends: Map<number, PageEnd>;
  cues: number;
}

interface Row {
  lines: Line[];
  x: number;
  right: number;
  baseline: number;
  size: number;
  text: string;
  /** A scene number or timecode was taken off its left or right end. */
  numbered: boolean;
}

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
};

const quantile = (xs: number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

const lettersOf = (t: string) => t.replace(/[^\p{L}]/gu, "");

/**
 * W-1240 (WP-CA): the step between the lines of a speech: the median of the steps measured
 * from a speech's first line to its second, when it is clearly more than the line pitch (the
 * multi-camera format double-spaces dialogue); else the line pitch.
 */
function dialoguePitchOf(steps: number[], pitch: number): number {
  if (steps.length < SCRIPT_DOUBLE_MIN_SPEECHES) return pitch;
  // (a step within a quarter pitch of the line pitch)
  const single = steps.filter((d) => d <= 1.25 * pitch);
  if (single.length >= SCRIPT_SINGLE_SHARE * steps.length) return pitch;
  const m = median(steps);
  return m > SCRIPT_GAP_PITCH * pitch ? m : pitch;
}

/** W-1230: a font is even (fixed-pitch) when this share of its short runs share one advance. */
export const SCRIPT_EVEN_SHARE = 0.9;
/** W-1230: runs this many fonts' runs at least are needed to call a font even. */
const EVEN_MIN_RUNS = 20;
/** W-1230: one advance within this share. */
const EVEN_TOL = 0.03;

/**
 * A run set in a fixed-pitch face: by its font's flag, by an advance of 0.6 em, or by a font
 * whose short runs all advance alike (`even`; a font whose size is not the type's size).
 */
function fixedRun(
  r: { text: string; width: number; size: number; font?: string; style: { mono?: boolean } },
  even?: Set<string>,
) {
  if (r.style.mono) return true;
  const n = [...r.text].length;
  if (n >= 6 && r.font !== undefined && even?.has(r.font)) return true;
  return n >= 6 && Math.abs(r.width / n / r.size - TYPEWRITER_ADVANCE) <= ADVANCE_TOL;
}

/**
 * Fonts whose runs of 6 to 15 characters (words, names, short phrases) advance alike within
 * `EVEN_TOL`: in a proportional face "illicit" and "MAXIMUM" differ by far more.
 */
function evenFonts(pages: PageLines[]): Set<string> {
  const by = new Map<string, number[]>();
  for (const p of pages)
    for (const l of p.lines)
      for (const r of l.runs) {
        const n = [...r.text].length;
        if (n < 6 || n > 15 || r.font === undefined || !(r.width > 0)) continue;
        const list = by.get(r.font);
        if (list) list.push(r.width / n);
        else by.set(r.font, [r.width / n]);
      }
  const out = new Set<string>();
  for (const [font, adv] of by) {
    if (adv.length < EVEN_MIN_RUNS) continue;
    const m = median(adv);
    if (adv.filter((a) => Math.abs(a - m) <= EVEN_TOL * m).length >= SCRIPT_EVEN_SHARE * adv.length)
      out.add(font);
  }
  return out;
}

function fixedShare(lines: Line[], even?: Set<string>): number {
  let all = 0;
  let fixed = 0;
  for (const l of lines)
    for (const r of l.runs) {
      const n = r.text.replace(/\s/gu, "").length;
      all += n;
      if (fixedRun(r, even)) fixed += n;
    }
  return all ? fixed / all : 0;
}

/** The page's body lines as rows (S3's pieces of one baseline), top to bottom. */
function pageRows(page: PageLines, keep?: Set<Line>): Line[][] {
  const by = new Map<number, Line[]>();
  for (const l of page.lines) {
    if ((l.furniture && !keep?.has(l)) || !l.text.trim()) continue;
    const list = by.get(l.row);
    if (list) list.push(l);
    else by.set(l.row, [l]);
  }
  return [...by.values()]
    .map((ls) => ls.sort((a, b) => a.box.x - b.box.x))
    .sort((a, b) => (a[0] as Line).baseline - (b[0] as Line).baseline);
}

/** Upper case only, outside parentheses ("EDWARD (V.O.)", "JOE (cont'd)"). */
export function capitalsLine(text: string): boolean {
  const t = text.trim();
  if (!t || [...t].length > SCRIPT_CUE_MAX_CHARS) return false;
  const bare = t.replace(/\([^)]*\)?/gu, "");
  const letters = lettersOf(bare);
  return letters.length >= 2 && !/\p{Ll}/u.test(bare) && /\p{Lu}/u.test(bare);
}

/** W-1231: a transition ("CUT TO:", "FADE IN:", "DISSOLVE TO:", "SMASH CUT TO BLACK."). */
export function transitionLine(text: string): boolean {
  const t = text.trim();
  if (!capitalsLine(t) || t.split(/\s+/u).length > 5) return false;
  return /\bTO:$/u.test(t) || (TRANSITION_START.test(t) && /[:.]$|\b(?:IN|OUT|BLACK)$/u.test(t));
}

const isNumberPiece = (t: string) => SCENE_NUMBER.test(t.trim()) || TIMECODE.test(t.trim());

/** The piece's x, right edge. */
const right = (l: Line) => l.box.x + l.box.width;

/** A line cut in two at a character of one run (a typewriter face: equal advances). */
function cutLine(line: Line, k: number, at: number, gap: number): [Line, Line] {
  const run = line.runs[k] as LineRun;
  const chars = [...run.text];
  const adv = run.width / Math.max(1, chars.length);
  const a: LineRun = { ...run, text: chars.slice(0, at).join(""), width: at * adv };
  const b: LineRun = {
    ...run,
    text: chars.slice(at + gap).join(""),
    x: run.x + (at + gap) * adv,
    width: run.width - (at + gap) * adv,
    gapBefore: "tab",
  };
  const make = (runs: LineRun[], tabBefore: boolean): Line => {
    const x = Math.min(...runs.map((r) => r.x));
    const r = Math.max(...runs.map((u) => u.x + u.width));
    return {
      ...line,
      runs,
      text: runs
        .map((u, i) => (i && u.gapBefore !== "none" ? " " : "") + u.text)
        .join("")
        .trim(),
      box: { ...line.box, x, width: r - x },
      tabBefore,
    };
  };
  return [
    make([...line.runs.slice(0, k), a], line.tabBefore),
    make([b, ...line.runs.slice(k + 1)], true),
  ];
}

/** A line cut in two before its run `k`. */
function splitRuns(line: Line, k: number): [Line, Line] {
  const make = (runs: LineRun[], tabBefore: boolean): Line => {
    const x = Math.min(...runs.map((r) => r.x));
    const r = Math.max(...runs.map((u) => u.x + u.width));
    return {
      ...line,
      runs: runs.map((u, i) => (i === 0 ? { ...u, gapBefore: "none" as const } : u)),
      text: runs
        .map((u, i) => (i && u.gapBefore !== "none" ? " " : "") + u.text)
        .join("")
        .trim(),
      box: { ...line.box, x, width: r - x },
      tabBefore,
    };
  };
  return [make(line.runs.slice(0, k), line.tabBefore), make(line.runs.slice(k), true)];
}

/**
 * W-1232: a scene number set close enough to its heading that S3 kept them in one piece. At
 * the left ("18A EXT. CAR PARK"): the piece starts left of the action indent and the text
 * after the number starts on it. At the right ("… - NIGHT 103"): the piece runs past the
 * action lines' right edge and ends in a number. The number becomes a piece of its own.
 */
function splitNumbers(row: Line[], m: ScriptModel | undefined): Line[] {
  if (!m) return row;
  let out = row;
  const first = out[0];
  const run0 = first?.runs[0];
  const run1 = first?.runs[1];
  if (
    first &&
    run0 &&
    run1 &&
    first.box.x < m.action - m.char &&
    isNumberPiece(run0.text) &&
    Math.abs(run1.x - m.action) <= SCRIPT_INDENT_TOL * m.char
  ) {
    // The number is a run of its own.
    out = [...splitRuns(first, 1), ...out.slice(1)];
  } else if (first && run0 && first.box.x < m.action - m.char) {
    const hit = /^(\S+)(\s+)\S/u.exec(run0.text);
    if (hit && isNumberPiece(hit[1] as string)) {
      const n = [...(hit[1] as string)].length;
      const g = [...(hit[2] as string)].length;
      const adv = run0.width / Math.max(1, [...run0.text].length);
      if (Math.abs(run0.x + (n + g) * adv - m.action) <= SCRIPT_INDENT_TOL * m.char)
        out = [...cutLine(first, 0, n, g), ...out.slice(1)];
    }
  }
  const last = out.at(-1);
  const k = (last?.runs.length ?? 0) - 1;
  const runZ = last?.runs[k];
  const runY = last?.runs[k - 1];
  if (last && runZ && runY && right(last) > m.right + m.char / 2 && isNumberPiece(runZ.text)) {
    if (runZ.x - (runY.x + runY.width) >= m.char)
      out = [...out.slice(0, -1), ...splitRuns(last, k)];
  } else if (last && runZ && right(last) > m.right + m.char / 2) {
    const hit = /^(.*\S)(\s+)(\S+)$/u.exec(runZ.text);
    if (hit && isNumberPiece(hit[3] as string)) {
      const at = [...(hit[1] as string)].length;
      const g = [...(hit[2] as string)].length;
      const adv = runZ.width / Math.max(1, [...runZ.text].length);
      if (runZ.x + (at + g) * adv >= m.action + (m.right - m.action) / 2)
        out = [...out.slice(0, -1), ...cutLine(last, k, at, g)];
    }
  }
  return out;
}

/** W-1232: the page's lines with scene numbers cut off their headings (for the ledger). */
function splitPageNumbers(page: PageLines, m: ScriptModel) {
  // The row's first line stands for the whole split row; its other lines go.
  const swap = new Map<Line, Line[]>();
  for (const row of pageRows(page)) {
    const split = splitNumbers(row, m);
    if (split.length === row.length) continue;
    row.forEach((l, i) => {
      swap.set(l, i === 0 ? split : []);
    });
  }
  if (!swap.size) return;
  page.lines = page.lines.flatMap((l) => swap.get(l) ?? [l]);
}

/** The right edge of a row's text, short of a margin note set a wide gap off (W-1232). */
function textRight(lines: Line[], char: number): number {
  let r = right(lines[0] as Line);
  for (const l of lines.slice(1)) {
    // A wide gap, or a mark of no word after a gap (a revision mark, a margin bar).
    if (l.box.x - r > 2.5 * char) break;
    if (l.box.x - r >= char && lettersOf(l.text).length < 2) break;
    r = right(l);
  }
  return r;
}

interface Cut {
  rows: Row[];
  /** Pieces taken off as margin furniture, with their rule. */
  margin: Line[];
}

/**
 * W-1232: the row's text pieces with the margins taken off: a scene number or timecode before
 * the text (left of the action indent, or set apart by a wide gap) and after it (a wide gap
 * away, right of the text's middle), and anything right of the action lines' right edge
 * (revision marks, margin notes of music or sound).
 */
function cutRows(rows: Line[][], m: ScriptModel | undefined, char: number): Cut {
  const margin: Line[] = [];
  const out: Row[] = [];
  for (const raw0 of rows) {
    const raw = splitNumbers(raw0, m);
    const ps = [...raw];
    let numbered = false;
    while (ps.length > 1) {
      const a = ps[0] as Line;
      const b = ps[1] as Line;
      const gap = b.box.x - right(a);
      // Two spaces apart, or half a character when the text after it starts on the action indent.
      const onAction = m !== undefined && Math.abs(b.box.x - m.action) <= SCRIPT_INDENT_TOL * char;
      if (!isNumberPiece(a.text) || gap < (onAction ? char / 2 : 2 * char)) break;
      if (m && a.box.x > m.action + SCRIPT_INDENT_TOL * char) break;
      margin.push(ps.shift() as Line);
      numbered = true;
    }
    if (m) {
      while (ps.length) {
        const z = ps.at(-1) as Line;
        const prev = ps.at(-2);
        // W-1240 (WP-CA): a revision mark ("*") set right of the text's middle.
        const beyond =
          z.box.x > m.right + char ||
          (REVISION_MARK.test(z.text.trim()) &&
            z.box.x >= m.action + (m.right - m.action) / 2 &&
            (!prev || z.box.x - right(prev) >= char / 2));
        const trailingNumber =
          prev !== undefined &&
          isNumberPiece(z.text) &&
          z.box.x - right(prev) >= 2 * char &&
          z.box.x >= m.action + (m.right - m.action) / 2;
        if (!beyond && !trailingNumber) break;
        if (trailingNumber && !beyond) numbered = true;
        margin.push(ps.pop() as Line);
      }
      // A lone margin piece (a scene number or a note on a row of its own).
      if (ps.length === 1 && raw.length === 1) {
        const z = ps[0] as Line;
        if (
          (isNumberPiece(z.text) && z.box.x < m.action - char) ||
          z.box.x > m.right + char ||
          (REVISION_MARK.test(z.text.trim()) && z.box.x >= m.action + (m.right - m.action) / 2) ||
          right(z) < m.action - char
        ) {
          margin.push(ps.pop() as Line);
        }
      }
    }
    if (!ps.length) continue;
    const first = ps[0] as Line;
    out.push({
      lines: ps,
      x: first.box.x,
      right: Math.max(...ps.map(right)),
      baseline: first.baseline,
      size: first.size,
      text: ps
        .map((l) => l.text.trim())
        .join(" ")
        .replace(/\s+/gu, " "),
      numbered,
    });
  }
  return { rows: out, margin };
}

/** Indent clusters of row starts: centres of runs of starts within `tol`, with their counts. */
function clusters(xs: number[], tol: number): Array<{ x: number; n: number }> {
  const s = [...xs].sort((a, b) => a - b);
  const out: Array<{ x: number; n: number; sum: number }> = [];
  for (const x of s) {
    const last = out.at(-1);
    if (last && x - last.sum / last.n <= tol) {
      last.n++;
      last.sum += x;
    } else out.push({ x, n: 1, sum: x });
  }
  return out.map((c) => ({ x: c.sum / c.n, n: c.n }));
}

const near = (x: number, at: number, m: ScriptModel) =>
  Math.abs(x - at) <= SCRIPT_INDENT_TOL * m.char;

/** A row that starts at one of the script's indents, or is a transition set right. */
function fits(r: Row, m: ScriptModel): boolean {
  return (
    near(r.x, m.action, m) ||
    near(r.x, m.dialogue, m) ||
    near(r.x, m.paren, m) ||
    near(r.x, m.cue, m) ||
    transitionLine(r.text) ||
    (r.x > m.dialogue && Math.abs(r.right - m.right) <= 3 * m.char)
  );
}

/**
 * W-1230: finds a screenplay. Its pages are mostly in a fixed-pitch face; it has character cues
 * (a line of capitals, set far right of the action, with an indented line under it) at one
 * indent; the lines under them share a dialogue indent between action and cue; it has scene
 * headings, scene numbers or transitions; and most of its lines start at those four indents.
 * Returns the pages to lay out as script, or undefined.
 */
export function findScreenplay(pages: PageLines[]): Screenplay | undefined {
  return findIndentScript(pages) ?? findSpeechScript(pages);
}

function findIndentScript(pages: PageLines[]): Screenplay | undefined {
  const candidates: Array<{ page: PageLines; rows: Line[][] }> = [];
  const even = evenFonts(pages);
  for (const page of pages) {
    if (page.triage.kind !== "text") continue;
    const rows = pageRows(page);
    if (!rows.length) continue;
    if (fixedShare(rows.flat(), even) < SCRIPT_MONO_SHARE) continue;
    candidates.push({ page, rows });
  }
  if (!candidates.length) return undefined;
  // One character's advance: the fixed runs' median.
  const advances: number[] = [];
  for (const c of candidates)
    for (const l of c.rows.flat())
      for (const r of l.runs) {
        const n = [...r.text].length;
        if (n >= 4 && fixedRun(r, even)) advances.push(r.width / n);
      }
  const char = median(advances);
  if (!(char > 0)) return undefined;
  // Line pitch: a baseline step between rows.
  const steps = new Map<number, number>();
  for (const c of candidates)
    for (let i = 1; i < c.rows.length; i++) {
      const d =
        ((c.rows[i] as Line[])[0] as Line).baseline -
        ((c.rows[i - 1] as Line[])[0] as Line).baseline;
      if (d <= 0) continue;
      const k = Math.round(d * 4) / 4;
      steps.set(k, (steps.get(k) ?? 0) + 1);
    }
  // The smallest common step: a script's blank lines can outnumber its line steps.
  const most = Math.max(0, ...steps.values());
  const pitch = Math.min(...[...steps].filter(([, n]) => n >= 0.25 * most).map(([k]) => k));
  if (!(pitch > 0)) return undefined;
  // Action: the leftmost indent many lines start at.
  const first = candidates.map((c) => ({ ...c, cut: cutRows(c.rows, undefined, char).rows }));
  const starts = first.flatMap((c) => c.cut.map((r) => r.x));
  const groups = clusters(starts, SCRIPT_INDENT_TOL * char).filter(
    (g) => g.n >= 0.05 * starts.length,
  );
  if (!groups.length) return undefined;
  const action = Math.min(...groups.map((g) => g.x));
  const actionRights = first
    .flatMap((c) => c.cut)
    .filter((r) => Math.abs(r.x - action) <= SCRIPT_INDENT_TOL * char && r.text.length >= 20)
    .map((r) => textRight(r.lines, char));
  if (!actionRights.length) return undefined;
  const partial: ScriptModel = {
    action,
    dialogue: 0,
    paren: 0,
    cue: 0,
    right: quantile(actionRights, 0.95),
    pitch,
    char,
    dialoguePitch: pitch,
  };
  // Cues and what follows them.
  const cueX: number[] = [];
  const speechSteps: number[] = [];
  const dialogueX: number[] = [];
  const parenX: number[] = [];
  const cut = first.map((c) => ({ page: c.page, rows: cutRows(c.rows, partial, char).rows }));
  for (const c of cut)
    for (let i = 0; i + 1 < c.rows.length; i++) {
      const r = c.rows[i] as Row;
      const n = c.rows[i + 1] as Row;
      if (r.lines.length > 1 || !capitalsLine(r.text) || transitionLine(r.text)) continue;
      if (r.x < action + 8 * char || n.baseline - r.baseline > SCRIPT_GAP_PITCH * pitch) continue;
      if (n.x < action + 2 * char || n.x > r.x - 2 * char) continue;
      cueX.push(r.x);
      (n.text.startsWith("(") ? parenX : dialogueX).push(n.x);
      // W-1240: the step from the speech's first line to its second.
      const n2 = c.rows[i + 2];
      if (
        n2 &&
        !n.text.startsWith("(") &&
        !n2.text.startsWith("(") &&
        Math.abs(n2.x - n.x) <= SCRIPT_INDENT_TOL * char &&
        n2.baseline - n.baseline <= SCRIPT_DOUBLE_MAX * pitch
      )
        speechSteps.push(n2.baseline - n.baseline);
    }
  if (cueX.length < SCRIPT_MIN_CUES || !dialogueX.length) return undefined;
  const cue = median(cueX);
  const atCue = cueX.filter((x) => Math.abs(x - cue) <= 3 * char).length;
  if (atCue < SCRIPT_CUE_SHARE * cueX.length) return undefined;
  const dialogue = median(dialogueX);
  const paren = parenX.length ? median(parenX) : dialogue;
  if (dialogue - action < SCRIPT_INDENT_MIN_STEP * char) return undefined;
  if (cue - Math.max(dialogue, paren) < SCRIPT_INDENT_MIN_STEP * char) return undefined;
  const model: ScriptModel = {
    ...partial,
    dialogue,
    paren,
    cue,
    dialoguePitch: dialoguePitchOf(speechSteps, pitch),
  };
  // Scenes, and how much of the text fits the indents.
  let scenes = 0;
  let rowsAll = 0;
  let fitAll = 0;
  const fitByPage = new Map<number, { rows: number; fit: number; script: boolean }>();
  for (const c of cut) {
    let fit = 0;
    let script = false;
    for (let i = 0; i < c.rows.length; i++) {
      const r = c.rows[i] as Row;
      if (fits(r, model)) fit++;
      const slug =
        near(r.x, action, model) &&
        !OMITTED.test(r.text.trim()) &&
        (SLUG.test(r.text) || (r.numbered && capitalsLine(r.text)));
      if (slug || transitionLine(r.text)) {
        scenes++;
        script = true;
      }
      const n = c.rows[i + 1];
      // W-1236 (changed in WP-BY): a cue with its speech set left of it, not a centred title
      // of two lines in capitals.
      if (
        n &&
        near(r.x, cue, model) &&
        capitalsLine(r.text) &&
        n.baseline - r.baseline <= SCRIPT_GAP_PITCH * pitch &&
        n.x < r.x - 2 * char
      )
        script = true;
    }
    rowsAll += c.rows.length;
    fitAll += fit;
    fitByPage.set(c.page.index, { rows: c.rows.length, fit, script });
  }
  // W-1238 (WP-BY): or, with no scene headings at all, cues on every page.
  const sceneless = cueX.length >= SCRIPT_CUES_PER_PAGE * candidates.length;
  if ((scenes < SCRIPT_MIN_SCENES && !sceneless) || fitAll < SCRIPT_FIT_SHARE * rowsAll)
    return undefined;
  const firstScript = cut.find((c) => fitByPage.get(c.page.index)?.script)?.page.index;
  if (firstScript === undefined) return undefined;
  const out = new Set<number>();
  for (const [i, f] of fitByPage)
    if (i >= firstScript && f.fit >= SCRIPT_PAGE_FIT_SHARE * f.rows) out.add(i);
  return finishScreenplay(pages, even, model, out, firstScript, cueX.length);
}

/**
 * W-1236: the script's title pages (the first few pages with text before the script, short,
 * typed), its title, and the running title.
 */
function finishScreenplay(
  pages: PageLines[],
  even: Set<string>,
  model: ScriptModel,
  out: Set<number>,
  firstScript: number,
  cues: number,
): Screenplay {
  // W-1236: title pages: the first few pages with text before the script, short, typed.
  const titlePages = new Set<number>();
  const textPages = pages.filter((p) => p.triage.kind === "text" && pageRows(p).length);
  for (const p of textPages.slice(0, SCRIPT_TITLE_MAX_PAGES)) {
    if (p.index >= firstScript) break;
    const rows = pageRows(p);
    // W-1236 (changed in WP-BY): the first page with text may be set in any face (a title
    // page set in a display face before a typed script); later ones are typed.
    if (
      rows.length > SCRIPT_TITLE_MAX_ROWS ||
      (p !== textPages[0] && fixedShare(rows.flat(), even) < SCRIPT_MONO_SHARE / 2)
    )
      continue;
    // A page that opens a scene is script, not a title page.
    if (
      rows.some((r) =>
        SLUG.test(
          r
            .map((l) => l.text)
            .join(" ")
            .trim(),
        ),
      )
    )
      continue;
    titlePages.add(p.index);
    out.add(p.index);
  }
  const titlePage = [...titlePages].sort((a, b) => a - b)[0];
  const tp = titlePage === undefined ? undefined : pages[titlePage];
  const title = tp ? titlePageTitle(titleRows(tp), tp)?.title : undefined;
  return {
    model,
    pages: out,
    titlePages,
    title,
    runningTitle: runningTitle(pages, out),
    ids: new Set(),
    ends: new Map(),
    cues,
  };
}

// W-1241…W-1243 (WP-CA): scripts set at one speech indent (the UK and multi-camera sitcom
// formats, post-production scripts, scripts typed in a word processor): the cue stands over its
// speech at the same indent ("JONNY:" over "Gaz, why…"), or before it on the same line
// ("GARY:<tab>I can't tell…"); action stands at the same or another indent, often in capitals.

/** W-1241 (WP-CA): the share of the text pages that carry a cue. */
export const SCRIPT_SPEECH_PAGE_SHARE = 0.5;
/** W-1241 (WP-CA): a speaker recurs when named over this many speeches at least. */
export const SCRIPT_NAME_REPEAT = 3;
/** W-1241 (WP-CA): the share of cues that name a recurring speaker. */
export const SCRIPT_NAME_REPEAT_SHARE = 0.6;
/** W-1241 (WP-CA): the share of one cue to the next where the speaker changes. */
export const SCRIPT_TURN_SHARE = 0.5;
/** W-1241 (WP-CA): a cue is a name of at most this many words (its parentheses aside). */
export const SCRIPT_CUE_MAX_WORDS = 4;
/** W-1243 (WP-CA): the share of the pieces left of the speech indent that end before it. */
export const SCRIPT_SIDE_SHARE = 0.75;
/** W-1241 (WP-CA): a page whose rows are split in columns beyond this share is not script. */
export const SCRIPT_SPLIT_ROW_SHARE = 0.1;

/** The line pitch: the smallest common baseline step between rows. */
function linePitchOf(rowLists: Line[][][]): number {
  const steps = new Map<number, number>();
  for (const rows of rowLists)
    for (let i = 1; i < rows.length; i++) {
      const d =
        ((rows[i] as Line[])[0] as Line).baseline - ((rows[i - 1] as Line[])[0] as Line).baseline;
      if (d <= 0) continue;
      const k = Math.round(d * 4) / 4;
      steps.set(k, (steps.get(k) ?? 0) + 1);
    }
  const most = Math.max(0, ...steps.values());
  return Math.min(...[...steps].filter(([, n]) => n >= 0.25 * most).map(([k]) => k));
}

/** A cue's text: capitals, a name of a few words, no heading, transition or furniture. */
function speechCueText(t: string): boolean {
  if (!capitalsLine(t) || transitionLine(t) || SLUG.test(t) || OMITTED.test(t)) return false;
  if (MORE.test(t) || CONTINUED.test(t) || isNumberPiece(t)) return false;
  const bare = t
    .replace(/\([^)]*\)?/gu, "")
    .replace(/[:.\s]+$/u, "")
    .trim();
  const words = bare.split(/\s+/u).filter(Boolean);
  return words.length >= 1 && words.length <= SCRIPT_CUE_MAX_WORDS;
}

/** Spoken text: it has lower-case letters, or opens with a parenthetical. */
const spoken = (t: string) => /\p{Ll}/u.test(t) || t.trim().startsWith("(");

/** The baseline step up to the nearest row above with a piece reaching right of `x`. */
function gapAbove(rows: Line[][], i: number, x: number): number {
  const b = ((rows[i] as Line[])[0] as Line).baseline;
  for (let j = i - 1; j >= 0; j--) {
    const r = rows[j] as Line[];
    if (r.some((l) => right(l) > x)) return b - (r[0] as Line).baseline;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * W-1241: the cue of piece `k` of row `i`: "stacked" (the row's last piece, set off by a blank
 * line above, with spoken text on the next line at its indent) or "inline" ("NAME:" with
 * spoken text after a tab gap on its row).
 */
function speechCueKind(
  rows: Line[][],
  i: number,
  k: number,
  pitch: number,
  char: number,
): "stacked" | "inline" | undefined {
  const row = rows[i] as Line[];
  const p = row[k] as Line;
  const t = p.text.trim();
  if (!speechCueText(t)) return undefined;
  if (gapAbove(rows, i, p.box.x) <= SCRIPT_GAP_PITCH * pitch) return undefined;
  const after = row[k + 1];
  if (after)
    return /:$/u.test(t) && spoken(after.text) && after.box.x - right(p) >= char
      ? "inline"
      : undefined;
  const next = rows[i + 1];
  if (!next || (next[0] as Line).baseline - p.baseline > SCRIPT_GAP_PITCH * pitch) return undefined;
  const q = next.find((l) => Math.abs(l.box.x - p.box.x) <= SCRIPT_INDENT_TOL * char);
  return q && spoken(q.text) ? "stacked" : undefined;
}

const allBold = (lines: Line[]) =>
  lines.every((l) => l.runs.every((r) => r.style.bold || !r.text.trim()));

/** W-1242: a scene heading at one speech indent: INT./EXT., or a bold line naming INT or EXT. */
function speechSlug(text: string, lines: Line[]): boolean {
  const t = text.trim();
  if (SLUG.test(t)) return true;
  return allBold(lines) && /\b(?:INT|EXT)\b/u.test(t);
}

/** A row's pieces with a leading scene number cut off (into `margin`). */
function dropLeadingNumber(ps: Line[], char: number, margin: Line[]): Line[] {
  const a = ps[0];
  const b = ps[1];
  if (a && b && isNumberPiece(a.text) && b.box.x - right(a) >= 2 * char) {
    margin.push(a);
    return ps.slice(1);
  }
  return ps;
}

/**
 * W-1241 (WP-CA): finds a script set at one speech indent. Its cues (stacked or inline, see
 * `speechCueKind`) stand at one indent on half of its pages at least, three for each such
 * page; most of them name a few recurring speakers, and the speaker changes from one cue to the
 * next more often than not; it has scene headings or transitions (W-1242); and its rows start
 * at the speech indent or one action indent. A narrow column left of the speech indent (times,
 * music, captions) is a side column (W-1243).
 */
/**
 * W-1241: a line that opens with an inline cue ("NAME:") a tab before its speech, which S3 kept
 * in one piece, cut in two at the tab.
 */
function splitInlineCue(l: Line, char: number): Line[] {
  let text = "";
  for (let k = 1; k < l.runs.length; k++) {
    const a = l.runs[k - 1] as LineRun;
    const b = l.runs[k] as LineRun;
    text += (k > 1 && a.gapBefore !== "none" ? " " : "") + a.text;
    if (b.x - (a.x + a.width) < char) continue;
    const t = text.trim();
    const rest = l.runs
      .slice(k)
      .map((u) => u.text)
      .join("");
    return /:$/u.test(t) && speechCueText(t) && spoken(rest) ? splitRuns(l, k) : [l];
  }
  return [l];
}

/** The page's rows with inline cues cut from their speeches (W-1241). */
const speechRows = (page: PageLines, char: number, keep?: Set<Line>) =>
  pageRows(page, keep).map((r) => r.flatMap((l) => splitInlineCue(l, char)));

function findSpeechScript(pages: PageLines[]): Screenplay | undefined {
  const text = pages
    .filter((p) => p.triage.kind === "text")
    .map((page) => ({ page, rows: pageRows(page) }))
    .filter((c) => c.rows.length);
  if (!text.length) return undefined;
  const adv: number[] = [];
  for (const c of text)
    for (const l of c.rows.flat())
      for (const r of l.runs) {
        const n = [...r.text].length;
        if (n >= 4 && r.width > 0) adv.push(r.width / n);
      }
  const char = median(adv);
  for (const c of text) c.rows = speechRows(c.page, char);
  const pitch = linePitchOf(text.map((c) => c.rows));
  if (!(char > 0) || !(pitch > 0) || !Number.isFinite(pitch)) return undefined;
  const tol = SCRIPT_INDENT_TOL * char;
  const cues: Array<{ page: number; x: number; name: string; next?: Line[] }> = [];
  const speechSteps: number[] = [];
  for (const c of text)
    for (let i = 0; i < c.rows.length; i++) {
      const row = c.rows[i] as Line[];
      for (let k = 0; k < row.length; k++) {
        const kind = speechCueKind(c.rows, i, k, pitch, char);
        if (!kind) continue;
        const p = row[k] as Line;
        cues.push({ page: c.page.index, x: p.box.x, name: cueName(p.text.replace(/:\s*$/u, "")) });
        if (kind === "stacked") {
          // W-1240: the step from the speech's first line to its second.
          const n1 = c.rows[i + 1]?.find((l) => Math.abs(l.box.x - p.box.x) <= tol);
          const n2 = c.rows[i + 2]?.find((l) => Math.abs(l.box.x - p.box.x) <= tol);
          if (n1 && n2 && spoken(n2.text) && !speechCueText(n2.text.trim())) {
            const d = n2.baseline - n1.baseline;
            if (d > 0 && d <= SCRIPT_DOUBLE_MAX * pitch) speechSteps.push(d);
          }
        }
        break;
      }
    }
  if (cues.length < SCRIPT_MIN_CUES) return undefined;
  const speechX = median(cues.map((c) => c.x));
  const at = cues.filter((c) => Math.abs(c.x - speechX) <= 3 * char);
  if (at.length < SCRIPT_CUE_SHARE * cues.length) return undefined;
  // Recurring speakers, taking turns.
  const names = new Map<string, number>();
  for (const c of at) names.set(c.name, (names.get(c.name) ?? 0) + 1);
  const recurring = [...names.values()].filter((n) => n >= SCRIPT_NAME_REPEAT);
  if (
    recurring.length < 2 ||
    recurring.reduce((s, n) => s + n, 0) < SCRIPT_NAME_REPEAT_SHARE * at.length
  )
    return undefined;
  let turns = 0;
  for (let i = 1; i < at.length; i++) if (at[i]?.name !== at[i - 1]?.name) turns++;
  if (turns < SCRIPT_TURN_SHARE * (at.length - 1)) return undefined;
  const speechPages = new Set(at.map((c) => c.page));
  if (speechPages.size < SCRIPT_SPEECH_PAGE_SHARE * text.length) return undefined;
  if (at.length < SCRIPT_CUES_PER_PAGE * speechPages.size) return undefined;
  const onSpeech = text.filter((c) => speechPages.has(c.page.index));
  // W-1243: a side column: what starts left of the speech indent ends before it.
  const leftPieces = onSpeech
    .flatMap((c) => c.rows.flat())
    .filter((l) => l.box.x < speechX - 3 * char);
  const side =
    leftPieces.length &&
    leftPieces.filter((l) => right(l) <= speechX).length >= SCRIPT_SIDE_SHARE * leftPieces.length
      ? speechX - 3 * char
      : undefined;
  const mainOf = (r: Line[]) => (side === undefined ? r : r.filter((l) => l.box.x >= side));
  // The action indent: the commonest start of a row other than the speech indent.
  const starts = onSpeech.flatMap((c) =>
    c.rows.flatMap((r) => {
      const ps = dropLeadingNumber(mainOf(r), char, []);
      return ps.length ? [(ps[0] as Line).box.x] : [];
    }),
  );
  const other = clusters(starts, tol)
    .filter((g) => g.n >= 0.05 * starts.length && Math.abs(g.x - speechX) > 3 * char)
    .sort((a, b) => b.n - a.n)[0];
  const action = other?.x ?? speechX;
  // Running heads that are the script's own lines (a scene heading or a cue at a page's top
  // that S5 took for a running head): on fewer than half the script's pages, at its indents.
  const headPages = new Map<string, Set<number>>();
  for (const c of text)
    for (const l of c.page.lines)
      if (l.furniture === "running-head") {
        const k = l.text.trim();
        if (!headPages.has(k)) headPages.set(k, new Set());
        headPages.get(k)?.add(c.page.index);
      }
  const restore = new Set<Line>();
  for (const c of onSpeech)
    for (const l of c.page.lines)
      if (
        l.furniture === "running-head" &&
        (headPages.get(l.text.trim())?.size ?? 0) < speechPages.size / 2 &&
        (Math.abs(l.box.x - speechX) <= tol || Math.abs(l.box.x - action) <= tol)
      )
        restore.add(l);
  // Scenes, and how much of each page fits.
  let scenes = 0;
  let rowsAll = 0;
  let fitAll = 0;
  const fitByPage = new Map<number, boolean>();
  for (const c of text) {
    const rows = speechRows(c.page, char, restore);
    let fit = 0;
    let split = 0;
    for (const r of rows) {
      const ps = dropLeadingNumber(mainOf(r), char, []);
      if (!ps.length) continue;
      const t = ps.map((l) => l.text.trim()).join(" ");
      const x = (ps[0] as Line).box.x;
      if (speechSlug(t, ps) || transitionLine(t)) scenes++;
      if (Math.abs(x - speechX) <= tol || Math.abs(x - action) <= tol || transitionLine(t)) fit++;
      const inline = ps.length >= 2 && /:$/u.test((ps[0] as Line).text.trim());
      if (ps.length >= 2 && !inline && (ps[1] as Line).box.x - right(ps[0] as Line) >= 4 * char)
        split++;
    }
    if (speechPages.has(c.page.index)) {
      rowsAll += rows.length;
      fitAll += fit;
    }
    fitByPage.set(
      c.page.index,
      fit >= SCRIPT_PAGE_FIT_SHARE * rows.length && split <= SCRIPT_SPLIT_ROW_SHARE * rows.length,
    );
  }
  if (scenes < SCRIPT_MIN_SCENES || fitAll < SCRIPT_FIT_SHARE * rowsAll) return undefined;
  const firstScript = Math.min(...speechPages);
  const out = new Set<number>();
  for (const [i, ok] of fitByPage) if (i >= firstScript && ok) out.add(i);
  for (const l of restore)
    if (out.has(pageOfLine(pages, l))) {
      l.furniture = undefined;
      l.furnitureRule = undefined;
    }
  const mainRights = onSpeech.flatMap((c) =>
    c.rows.map((r) => Math.max(...mainOf(r).map(right), 0)),
  );
  const model: ScriptModel = {
    action,
    dialogue: speechX,
    paren: speechX,
    cue: speechX,
    right: quantile(mainRights, 0.95),
    pitch,
    char,
    dialoguePitch: dialoguePitchOf(speechSteps, pitch),
    speech: true,
    side,
  };
  return finishScreenplay(pages, new Set(), model, out, firstScript, at.length);
}

function pageOfLine(pages: PageLines[], line: Line): number {
  for (const p of pages) if (p.lines.includes(line)) return p.index;
  return -1;
}

/**
 * W-1241…W-1243 (WP-CA): one page of a one-indent script → elements. A stacked cue, or the
 * "NAME:" of an inline one, is the cue; the lines after it at the speech indent, down to a
 * blank line (by the speech's own step, W-1240), its speech; a line wholly in parentheses
 * after a cue, a parenthetical; scene headings (W-1242) and transitions as in W-1231; other
 * lines action. A side column's timecodes and scene numbers go to the ledger (W-1232); its
 * other lines (music, captions) are kept as small notes before the element they stand beside.
 */
function speechElements(
  page: PageLines,
  m: ScriptModel,
  fire: (rule: string, n?: number) => void,
  end: PageEnd,
): Element[] {
  const tol = SCRIPT_INDENT_TOL * m.char;
  const margin: Line[] = [];
  const notes: Array<{ lines: Line[]; at: number; baseline: number }> = [];
  const rows: Row[] = [];
  // A side line run into the speech column (S3 kept them in one piece) is cut where a run
  // starts in the column.
  // Inline cues are cut from their speeches (W-1241), as when the script was found.
  const side = m.side;
  page.lines = page.lines.flatMap((l) => {
    if (l.furniture) return [l];
    if (side === undefined || l.box.x >= side || right(l) <= m.cue)
      return splitInlineCue(l, m.char);
    const k = l.runs.findIndex((u, j) => j > 0 && u.x >= side);
    return k > 0 ? splitRuns(l, k) : [l];
  });
  const raw = pageRows(page);
  for (const r of raw) {
    const sideP = m.side === undefined ? [] : r.filter((l) => l.box.x < (m.side as number));
    let main = r.filter((l) => !sideP.includes(l));
    for (const l of sideP) {
      if (isNumberPiece(l.text)) {
        margin.push(l);
        continue;
      }
      // Side lines one line pitch apart are one note.
      const last = notes.at(-1);
      if (last && l.baseline - last.baseline <= SCRIPT_GAP_PITCH * m.pitch) {
        last.lines.push(l);
        last.baseline = l.baseline;
      } else notes.push({ lines: [l], at: rows.length, baseline: l.baseline });
    }
    main = dropLeadingNumber(main, m.char, margin);
    while (main.length && REVISION_MARK.test((main.at(-1) as Line).text.trim()))
      margin.push(main.pop() as Line);
    if (!main.length) continue;
    const first = main[0] as Line;
    rows.push({
      lines: main,
      x: first.box.x,
      right: Math.max(...main.map(right)),
      baseline: first.baseline,
      size: first.size,
      text: main
        .map((l) => l.text.trim())
        .join(" ")
        .replace(/\s+/gu, " "),
      numbered: false,
    });
  }
  if (margin.length) {
    markFurniture(margin, RULE_MARGIN);
    fire(RULE_MARGIN, margin.length);
  }
  const elements: Array<Element & { at: number }> = [];
  let speaking = false;
  let prev: Row | undefined;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as Row;
    const next = rows[i + 1];
    const t = r.text.trim();
    if (MORE.test(t) || CONTINUED.test(t)) {
      markFurniture(r.lines, RULE_BREAK);
      fire(RULE_BREAK);
      if (MORE.test(t)) end.more = true;
      continue;
    }
    const gap = prev ? r.baseline - prev.baseline : Number.POSITIVE_INFINITY;
    const blank = gap > SCRIPT_GAP_PITCH * m.pitch;
    const last = elements.at(-1);
    const atSpeech = Math.abs(r.x - m.cue) <= tol;
    const head = r.lines[0] as Line;
    let role: ScriptRole;
    if (transitionLine(t)) role = "trans";
    else if (OMITTED.test(t)) role = "omit";
    else if (
      speechSlug(t, r.lines) ||
      // A bold heading broken over two lines, INT or EXT on the second.
      (blank &&
        allBold(r.lines) &&
        next !== undefined &&
        next.baseline - r.baseline <= SCRIPT_GAP_PITCH * m.pitch &&
        speechSlug(next.text, next.lines))
    )
      role = "slug";
    else if (last?.role === "slug" && !blank && (capitalsLine(t) || allBold(r.lines)))
      role = "slug";
    else if (
      r.lines.length >= 2 &&
      blank &&
      speechCueText(head.text.trim()) &&
      /:$/u.test(head.text.trim()) &&
      spoken((r.lines[1] as Line).text) &&
      (r.lines[1] as Line).box.x - right(head) >= m.char
    ) {
      // An inline cue: the name, then its speech.
      elements.push({ role: "cue", lines: [head], text: head.text.trim(), at: i });
      const rest = r.lines.slice(1);
      elements.push({
        role: "dialogue",
        lines: rest,
        text: rest.map((l) => l.text.trim()).join(" "),
        at: i,
      });
      speaking = true;
      prev = r;
      continue;
    } else if (
      r.lines.length === 1 &&
      blank &&
      speechCueText(t) &&
      next !== undefined &&
      next.baseline - r.baseline <= SCRIPT_GAP_PITCH * m.pitch &&
      Math.abs(next.x - r.x) <= tol &&
      spoken(next.text)
    )
      role = "cue";
    else if (speaking && atSpeech && gap <= SCRIPT_GAP_PITCH * m.dialoguePitch)
      role = last?.role === "cue" && /^\(.*\)$/u.test(t) ? "paren" : "dialogue";
    else role = "action";
    speaking = role === "cue" || role === "dialogue" || role === "paren";
    const joins =
      last !== undefined &&
      last.role === role &&
      ((role === "dialogue" && gap <= SCRIPT_GAP_PITCH * m.dialoguePitch) ||
        (!blank &&
          (role === "slug" ||
            (role === "action" && Math.abs(r.x - (last.lines[0] as Line).box.x) <= tol))));
    if (joins) {
      last.lines.push(...r.lines);
      last.text += ` ${t}`;
    } else elements.push({ role, lines: [...r.lines], text: t, at: i });
    prev = r;
  }
  // Notes go before the element their first line stands beside, or the next one.
  const out: Element[] = [];
  let n = 0;
  for (const e of elements) {
    while (n < notes.length && (notes[n] as { at: number }).at <= e.at) {
      const note = notes[n++] as { lines: Line[] };
      out.push({ role: "note", lines: note.lines, text: note.lines.map((l) => l.text).join(" ") });
    }
    out.push(e);
  }
  for (; n < notes.length; n++) {
    const note = notes[n] as { lines: Line[] };
    out.push({ role: "note", lines: note.lines, text: note.lines.map((l) => l.text).join(" ") });
  }
  if (notes.length) fire("W-1243", notes.length);
  return out;
}

/** W-1236: a title page's lines in groups set apart by blank space. */
function titleGroups(page: PageLines): Array<{ rows: Line[][]; lines: Line[]; text: string }> {
  const rows = pageRows(page);
  const groups: Line[][][] = [];
  let prev: Line | undefined;
  for (const r of rows) {
    const l = r[0] as Line;
    const gap = prev ? l.baseline - prev.baseline : 0;
    if (!prev || gap > SCRIPT_GAP_PITCH * 1.2 * Math.max(l.size, prev.size)) groups.push([r]);
    else groups.at(-1)?.push(r);
    prev = l;
  }
  return groups.map((g) => ({
    rows: g,
    lines: g.flat(),
    text: g
      .map((r) =>
        r
          .map((l) => l.text.trim())
          .join(" ")
          .trim(),
      )
      .join(" ")
      .replace(/\s+/gu, " "),
  }));
}

/** W-1236 (WP-BY): a title-page row is centred when its middle is this share of the width off. */
export const SCRIPT_TITLE_CENTRE_SHARE = 0.05;

const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** W-1236 (WP-BY): a date ("5.31.22", "19/01/2023", "8th June 2018", "March 3, 1998"). */
const DATE = new RegExp(
  `\\d{1,4}[./-]\\d{1,2}[./-]\\d{2,4}|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+\\d{4}\\b|\\b${MONTH}\\.?\\s+(?:\\d{1,2},?\\s+)?\\d{4}\\b`,
  "iu",
);
/** W-1236 (WP-BY): the words of a draft's state, its format and its revision. */
const DRAFT_WORD =
  /^(?:drafts?|revisions?|revised|amend(?:s|ed|ments?)?|versions?|rolling|shooting|non-shooting|scripts?|screenplay|teleplay|final|conform(?:ed)?|post-production|pages)$/iu;
/** The coloured revision pages ("BLUE AMENDS", "WHITE draft", "Pink Revisions"). */
const PAGE_COLOUR =
  /^(?:white|blue|pink|yellow|green|goldenrod|buff|salmon|cherry|tan|grey|gray|ivory|orange)$/iu;
/** A word that follows a page colour in a revision's name. */
const COLOUR_NEXT = /^(?:drafts?|amend(?:s|ed|ments?)?|revisions?|revised|rev|pages|versions?)$/iu;
/** A file name's extension, as a screenwriting program saves it. */
const FILE_EXT = /\.(?:fdx|fdr|fadein|celtx|fountain|pdf|docx?|rtf|txt|wps|scw|mmsw)\b/iu;
/** W-1236 (WP-BY): a credit line ("Written by", "by", "Screenplay by", "Based on …"). */
const CREDIT =
  /^(?:by|(?:original\s+)?(?:story|screenplay|teleplay|written|created|adapted|developed|directed)\b.*\bby|based\s+on\b.*|from\s+the\s+(?:novel|book|play)\b.*)$/iu;
/** W-1236 (WP-BY): contacts, companies and rights lines. */
const CONTACT =
  /@|©|\bp\.?\s?o\.?\s+box\b|\bwga\w*\b|\(c\)|\bcopyright\b|all rights reserved|\b(?:tel|phone|fax|e-?mail)\b|\+?\d[\d ()-]{8,}\d|\b\d+[a-z]?\s+(?:[\p{L}.'-]+\s+){0,3}(?:st|street|rd|road|ave|avenue|dr|drive|lane|ln|blvd|boulevard|way|place|pl|square|sq)\b\.?|\b[A-Z]{1,2}\d{1,2}[A-Z]?\s+\d[A-Z]{2}\b|\b[A-Z]{2}\s+\d{5}\b|\b(?:ltd|llc|inc|productions?|pictures|films|studios|entertainment|agency|management|literary)\b\.?/iu;
/** W-1236 (WP-BY): an episode line ("Episode 1:", "EP.1", "PILOT EPISODE", "Episode One"). */
const EPISODE =
  /^(?:(?:episode|ep\.?)\s*[\p{L}\p{N}]+|pilot(?:\s+episode)?|[\p{L}\p{N}]+\s+episode):?$/iu;

const strip = (w: string) => w.replace(/^[("'“‘[-]+|[)"'”’\]:,.;-]+$/gu, "");

/**
 * W-1236 (WP-BY): a title cut short of its draft words: "Go - Final Shooting Script" → "Go",
 * "A STUDY IN PINK MASTERgreen22.04.10 Script" → "A STUDY IN PINK". The cut is at the first
 * word of a draft's state or format, a date, a file name's extension, a page colour named
 * before such a word, or "by" after a full stop or a dash. `clean` when nothing was cut.
 */
export function scriptTitleText(text: string | undefined): { title?: string; clean: boolean } {
  if (!text?.trim()) return { clean: false };
  const words = text.trim().split(/\s+/u);
  let cut = words.length;
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as string;
    const bare = strip(w);
    const next = strip(words[i + 1] ?? "");
    const prev = words[i - 1] ?? "";
    if (
      DRAFT_WORD.test(bare) ||
      DATE.test(w) ||
      FILE_EXT.test(w) ||
      (PAGE_COLOUR.test(bare) &&
        (COLOUR_NEXT.test(next) || (/^\d/u.test(next) && DATE.test(next)))) ||
      (/^by$/iu.test(bare) && /[.–—-]$/u.test(prev))
    ) {
      cut = i;
      break;
    }
  }
  const title = words
    .slice(0, cut)
    .join(" ")
    .replace(/[\s\-–—:;,.(@/|]+$/u, "")
    .replace(/^["“'‘](.*)["”'’]$/u, "$1")
    .trim();
  return { title: lettersOf(title).length ? title : undefined, clean: cut === words.length };
}

type TitleKind = "text" | "episode" | "credit" | "small";

interface TitleRow {
  lines: Line[];
  text: string;
  size: number;
  strong: boolean;
  kind: TitleKind;
  /** The first row of a group set apart by blank space. */
  starts: boolean;
}

/** W-1236 (WP-BY): a title page's rows, each with what it is. */
function titleRows(page: PageLines): TitleRow[] {
  const rows: TitleRow[] = [];
  // After a credit that ends in "by", the names under it, down to the next blank line.
  let names = false;
  for (const g of titleGroups(page)) {
    let first = true;
    for (const r of g.rows) {
      const text = r
        .map((l) => l.text.trim())
        .join(" ")
        .replace(/\s+/gu, " ")
        .trim();
      const size = Math.max(...r.map((l) => l.size));
      const strong = r.some((l) => l.runs.some((u) => u.style.bold));
      const bare = text.replace(/^[-–—\s]+|[-–—\s]+$/gu, "");
      const prev = rows.at(-1);
      const afterBy = prev?.kind === "credit" && /\bby$/iu.test(prev.text);
      if (first && !afterBy) names = false;
      let kind: TitleKind = "text";
      if (CREDIT.test(bare) || afterBy || names) kind = "credit";
      else if (EPISODE.test(bare)) kind = "episode";
      else if (
        DATE.test(bare) ||
        CONTACT.test(bare) ||
        FILE_EXT.test(bare) ||
        transitionLine(bare) ||
        !scriptTitleText(bare).clean
      )
        kind = "small";
      if (afterBy) names = true;
      rows.push({ lines: r, text, size, strong, kind, starts: first });
      first = false;
    }
    // A group holding an address or a rights line is a contact block: its other lines (a
    // name, a town) are small too.
    const block = rows.slice(rows.length - g.rows.length);
    if (block.some((r) => CONTACT.test(r.text)))
      for (const r of block) if (r.kind === "text") r.kind = "small";
  }
  return rows;
}

/**
 * W-1236 (changed in WP-BY): the title page's title: its most prominent row (the largest type,
 * then bold, then capitals, then centred, then the topmost) that is no draft,
 * date, credit, contact or episode line, with the rows under it set alike; and the episode
 * line, when there is one, after it ("BODYGUARD – Episode 1").
 */
function titlePageTitle(
  rows: TitleRow[],
  page: PageLines,
): { rows: Set<TitleRow>; title: string } | undefined {
  const mid = page.width / 2;
  const centred = (r: TitleRow) => {
    const b = boxOf(r.lines);
    return Math.abs(b.x + b.width / 2 - mid) <= SCRIPT_TITLE_CENTRE_SHARE * page.width;
  };
  const score = (r: TitleRow): number[] => [
    Math.round(r.size * 2),
    r.strong ? 1 : 0,
    capitalsLine(r.text) ? 1 : 0,
    centred(r) ? 1 : 0,
  ];
  let best: TitleRow | undefined;
  for (const r of rows) {
    if (r.kind !== "text" || !lettersOf(r.text).length) continue;
    if (!best) {
      best = r;
      continue;
    }
    const a = score(r);
    const b = score(best);
    const k = a.findIndex((v, i) => v !== b[i]);
    if (k >= 0 && (a[k] as number) > (b[k] as number)) best = r;
  }
  if (!best) return undefined;
  const chosen = new Set<TitleRow>([best]);
  for (let i = rows.indexOf(best) + 1; i < rows.length; i++) {
    const r = rows[i] as TitleRow;
    if (r.starts || r.kind !== "text" || Math.abs(r.size - best.size) > 0.5) break;
    if (r.strong !== best.strong) break;
    chosen.add(r);
  }
  let title = scriptTitleText([...chosen].map((r) => r.text).join(" ")).title;
  if (!title) return undefined;
  const ep = rows.find((r) => r.kind === "episode");
  if (ep) title += ` – ${ep.text.replace(/:$/u, "")}`;
  return { rows: chosen, title };
}

/**
 * W-1236 (WP-BY): the running head the script's pages share (on half of them at least), cut
 * short of its draft words: a title for a script with no title page.
 */
function runningTitle(pages: PageLines[], script: Set<number>): string | undefined {
  const count = new Map<string, number>();
  for (const i of script) {
    const page = pages[i];
    if (!page) continue;
    const byRow = new Map<number, Line[]>();
    // A head set right of the middle is a revision's label ("Pink Rev.", a draft's name).
    for (const l of page.lines)
      if (l.furniture === "running-head" && l.box.x < page.width / 2)
        byRow.set(l.row, [...(byRow.get(l.row) ?? []), l]);
    const seen = new Set<string>();
    for (const ls of byRow.values()) {
      const text = ls
        .sort((a, b) => a.box.x - b.box.x)
        .map((l) => l.text.trim())
        .join(" ")
        .replace(/\s+/gu, " ");
      if (seen.has(text) || CONTINUED.test(text) || MORE.test(text)) continue;
      seen.add(text);
      count.set(text, (count.get(text) ?? 0) + 1);
    }
  }
  const [text, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (n < script.size / 2) return undefined;
  return scriptTitleText(text).title;
}

/** Lines with the fixed-pitch style taken off: in a script it is the page's type, not code. */
const unmono = (lines: Line[]): Line[] =>
  lines.map((l) => ({
    ...l,
    runs: l.runs.map((r) => (r.style.mono ? { ...r, style: { ...r.style, mono: false } } : r)),
  }));

/** The cue's name without its extensions: "EDWARD (V.O.) (cont'd)" → "EDWARD". */
export function cueName(text: string): string {
  return text
    .replace(/\([^)]*\)?/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toUpperCase();
}

const boxOf = (lines: Line[]) => {
  const x = Math.min(...lines.map((l) => l.box.x));
  const y = Math.min(...lines.map((l) => l.box.y));
  const r = Math.max(...lines.map(right));
  const b = Math.max(...lines.map((l) => l.box.y + l.box.height));
  return { x, y, width: r - x, height: b - y };
};

interface Element {
  role: ScriptRole;
  lines: Line[];
  text: string;
}

const markFurniture = (lines: Line[], rule: string) => {
  for (const l of lines) {
    l.furniture = "screenplay";
    l.furnitureRule = rule;
  }
};

/** W-1239 (WP-BY): a name: up to three words, each opening with a capital, no full stop. */
function nameLine(text: string): boolean {
  const bare = text.replace(/\([^)]*\)?/gu, "").trim();
  const words = bare.split(/\s+/u);
  return (
    bare.length > 0 &&
    [...text].length <= SCRIPT_CUE_MAX_CHARS &&
    words.length <= 3 &&
    words.every((w) => /^\p{Lu}/u.test(w)) &&
    !/[.!?,;:]["'”’]?$/u.test(bare)
  );
}

/** W-1231: a row's role by its indent and text. */
function roleOf(r: Row, next: Row | undefined, m: ScriptModel, openParen: boolean): ScriptRole {
  const t = r.text;
  if (transitionLine(t)) return "trans";
  // W-1237 (WP-BY): an omitted scene is a line of the text, not a heading.
  if (OMITTED.test(t.trim())) return "omit";
  const atAction = r.x < (m.action + m.dialogue) / 2;
  if (atAction && (SLUG.test(t) || (r.numbered && capitalsLine(t)))) return "slug";
  const cueCut = (Math.max(m.dialogue, m.paren) + m.cue) / 2;
  const followed =
    next !== undefined &&
    next.baseline - r.baseline <= SCRIPT_GAP_PITCH * m.pitch &&
    next.x < r.x - 2 * m.char &&
    next.x > (m.action + m.dialogue) / 2;
  if (r.x >= cueCut - m.char && capitalsLine(t) && followed) return "cue";
  // W-1239 (WP-BY): a cue typed in mixed case ("Jaggu", "SarFARAZ (V.O.)"): a name
  // of three words at most on the cue indent, with its speech on the next line at the
  // dialogue or parenthetical indent.
  if (
    followed &&
    near(r.x, m.cue, m) &&
    nameLine(t) &&
    next !== undefined &&
    (near(next.x, m.dialogue, m) || near(next.x, m.paren, m))
  )
    return "cue";
  if (openParen && !atAction) return "paren";
  if (!atAction && r.x < cueCut + m.char) return t.startsWith("(") ? "paren" : "dialogue";
  if (atAction) return "action";
  return t.startsWith("(") ? "paren" : "action";
}

/** W-1231: a row on the action indent in capitals, alone between blank lines: a shot. */
function shotLine(t: string): boolean {
  return capitalsLine(t) && t.split(/\s+/u).length <= 8 && !/[.!?]["'”’]?$/u.test(t);
}

/**
 * W-1231…W-1233: one script page → blocks. Margin numbers, "(MORE)" and "CONTINUED" become
 * furniture (the ledger); rows get roles by indent; rows of one role joined by a line pitch
 * make one paragraph.
 */
export function screenplayBlocks(
  page: PageLines,
  sp: Screenplay,
  stats: BookStats,
): { blocks: PageBlocks; rules: Record<string, number> } {
  const m = sp.model;
  const rules: Record<string, number> = {};
  const fire = (r: string, n = 1) => {
    rules[r] = (rules[r] ?? 0) + n;
  };
  let n = 0;
  const id = () => {
    const v = `s${page.index + 1}-b${++n}`;
    sp.ids.add(v);
    return v;
  };
  const blocks: Block[] = [];
  const end: PageEnd = { inSpeech: false, more: false };
  if (sp.titlePages.has(page.index)) {
    titleBlocks(page, sp, stats, id, blocks);
    fire("W-1236");
    sp.ends.set(page.index, end);
    return { blocks: pageBlocksOf(page.index, blocks), rules };
  }
  const elements: Element[] = [];
  if (m.speech) elements.push(...speechElements(page, m, fire, end));
  else {
    splitPageNumbers(page, m);
    const { rows, margin } = cutRows(pageRows(page), m, m.char);
    if (margin.length) {
      markFurniture(margin, RULE_MARGIN);
      fire(RULE_MARGIN, margin.length);
    }
    let openParen = false;
    let prev: Row | undefined;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Row;
      const next = rows[i + 1];
      if (MORE.test(r.text) || CONTINUED.test(r.text)) {
        markFurniture(r.lines, RULE_BREAK);
        fire(RULE_BREAK);
        if (MORE.test(r.text)) end.more = true;
        continue;
      }
      // W-1234: two speeches side by side (dual dialogue): left one, then right one.
      const dual = dualRows(rows, i, m);
      if (dual) {
        for (const side of dual.sides) elements.push(...side);
        i = dual.last;
        prev = rows[i];
        openParen = false;
        fire("W-1234");
        continue;
      }
      let role = roleOf(r, next, m, openParen);
      const gapBefore = prev ? r.baseline - prev.baseline : Number.POSITIVE_INFINITY;
      const gapAfter = next ? next.baseline - r.baseline : Number.POSITIVE_INFINITY;
      const blankBefore = gapBefore > SCRIPT_GAP_PITCH * m.pitch;
      const last = elements.at(-1);
      if (
        role === "action" &&
        shotLine(r.text) &&
        blankBefore &&
        gapAfter > SCRIPT_GAP_PITCH * m.pitch
      )
        role = "shot";
      // A scene heading broken over two lines.
      if (
        last?.role === "slug" &&
        !blankBefore &&
        role !== "cue" &&
        role !== "omit" &&
        r.x < (m.action + m.dialogue) / 2 &&
        capitalsLine(r.text)
      )
        role = "slug";
      if (role === "paren") openParen = !/\)\s*$/u.test(r.text);
      else openParen = false;
      // W-1240 (WP-CA): double-spaced dialogue is one speech.
      const blankInSpeech =
        role === "dialogue" ? gapBefore > SCRIPT_GAP_PITCH * m.dialoguePitch : blankBefore;
      const joins =
        last !== undefined &&
        !blankInSpeech &&
        last.role === role &&
        (role === "action" ||
          role === "dialogue" ||
          role === "slug" ||
          (role === "paren" && !/\)\s*$/u.test(last.text)));
      if (joins) {
        last.lines.push(...r.lines);
        last.text += ` ${r.text}`;
      } else elements.push({ role, lines: [...r.lines], text: r.text });
      prev = r;
    }
  }
  // Blocks.
  const plain = (lines: Line[]) => inlineContent(unmono(lines), stats);
  let cue: string | undefined;
  for (const e of elements) {
    const content = plain(e.lines);
    if (e.role === "slug") {
      const text = inlineText(content).replace(/\s+/gu, " ").trim();
      const h: HeadingBlock = {
        kind: "heading",
        id: id(),
        pageIndex: page.index,
        box: boxOf(e.lines),
        lines: e.lines,
        level: 2,
        content,
        navLabel: text,
        chapterStart: false,
        source: "pattern",
        className: "script-slug",
      };
      blocks.push(h);
      fire("W-1231");
      continue;
    }
    if (e.role === "cue") cue = e.text;
    blocks.push(paragraph(page.index, id(), e.lines, content, `script-${e.role}`));
  }
  const lastRole = elements.at(-1)?.role;
  end.cue = cue;
  end.inSpeech = lastRole === "dialogue" || lastRole === "paren";
  sp.ends.set(page.index, end);
  return { blocks: pageBlocksOf(page.index, blocks), rules };
}

function paragraph(
  pageIndex: number,
  id: string,
  lines: Line[],
  content: Inline[],
  className: ParagraphBlock["className"],
): ParagraphBlock {
  return {
    kind: "paragraph",
    id,
    pageIndex,
    box: boxOf(lines),
    lines,
    content,
    className,
    flow: { region: 0, endsSentence: true, lastLineSpare: 0, noJoin: true },
  };
}

function pageBlocksOf(pageIndex: number, blocks: Block[]): PageBlocks {
  return {
    pageIndex,
    blocks,
    notes: [],
    continuesNote: false,
    contentsPage: false,
    indexPage: false,
    short: false,
    endsMidSentence: false,
  };
}

/**
 * W-1236 (changed in WP-BY): the title page as text: its title first (a centred h1), then its
 * other rows in page order, centred, the draft, date and contact lines in small type. Nothing
 * on it is dropped.
 */
function titleBlocks(
  page: PageLines,
  sp: Screenplay,
  stats: BookStats,
  id: () => string,
  blocks: Block[],
) {
  const rows = titleRows(page);
  const picked = titlePageTitle(rows, page);
  const first = sp.titlePages.size > 0 && page.index === Math.min(...sp.titlePages);
  const head = first && picked ? rows.filter((r) => picked.rows.has(r) && r.kind === "text") : [];
  if (head.length) {
    const lines = head.flatMap((r) => r.lines);
    blocks.push({
      kind: "heading",
      id: id(),
      pageIndex: page.index,
      box: boxOf(lines),
      lines,
      level: 1,
      content: inlineContent(unmono(lines), stats),
      navLabel: picked?.title ?? head.map((r) => r.text).join(" "),
      chapterStart: false,
      source: "pattern",
      align: "center",
      className: "script-title",
    });
  }
  for (const r of rows) {
    if (head.includes(r)) continue;
    const content = inlineContent(unmono(r.lines), stats);
    blocks.push(
      paragraph(
        page.index,
        id(),
        r.lines,
        content,
        r.kind === "small" ? "script-title-small" : "script-title",
      ),
    );
  }
}

/**
 * W-1234: dual dialogue: a row of two cues side by side, then the rows under them down to the
 * next blank line, each row's pieces split at the middle between the cues. Returns the two
 * speeches (left, then right) and the index of the block's last row.
 */
function dualRows(
  rows: Row[],
  at: number,
  m: ScriptModel,
): { sides: Element[][]; last: number } | undefined {
  const r = rows[at] as Row;
  if (r.lines.length !== 2) return undefined;
  const [a, b] = r.lines as [Line, Line];
  if (!capitalsLine(a.text) || !capitalsLine(b.text) || transitionLine(a.text)) return undefined;
  if (b.box.x - right(a) < 4 * m.char || a.box.x < m.action + 2 * m.char) return undefined;
  const next = rows[at + 1];
  if (!next || next.baseline - r.baseline > SCRIPT_GAP_PITCH * m.pitch) return undefined;
  const split = (a.box.x + b.box.x) / 2;
  let last = at;
  while (
    last + 1 < rows.length &&
    (rows[last + 1] as Row).baseline - (rows[last] as Row).baseline <= SCRIPT_GAP_PITCH * m.pitch
  )
    last++;
  const sides: Element[][] = [[], []];
  for (let i = at; i <= last; i++) {
    for (const l of (rows[i] as Row).lines) {
      const side = sides[l.box.x >= split ? 1 : 0] as Element[];
      const t = l.text.trim();
      const prevEl = side.at(-1);
      const role: ScriptRole =
        i === at
          ? "cue"
          : t.startsWith("(") || (prevEl?.role === "paren" && !/\)\s*$/u.test(prevEl.text))
            ? "paren"
            : "dialogue";
      if (prevEl && prevEl.role === role && role !== "cue" && i !== at) {
        if (role === "paren" && /\)\s*$/u.test(prevEl.text)) {
          side.push({ role, lines: [l], text: t });
          continue;
        }
        prevEl.lines.push(l);
        prevEl.text += ` ${t}`;
      } else side.push({ role, lines: [l], text: t });
    }
  }
  if (!sides[0]?.length || !sides[1]?.length) return undefined;
  return { sides, last };
}

/**
 * W-1233: a speech broken by the page reads as one: on a script page that opens with the cue of
 * the speaker the page before ended on ("NAME (CONT'D)", or the bare name after "(MORE)"), the
 * repeated cue goes to the ledger and the dialogue joins the paragraph it continues.
 */
export function joinSpeeches(
  pageBlocks: PageBlocks[],
  sp: Screenplay,
  label: (pageIndex: number) => string,
): Record<string, number> {
  let joined = 0;
  let cues = 0;
  for (let k = 1; k < pageBlocks.length; k++) {
    const pb = pageBlocks[k] as PageBlocks;
    const before = pageBlocks[k - 1] as PageBlocks;
    if (!sp.pages.has(pb.pageIndex) || !sp.pages.has(before.pageIndex)) continue;
    const end = sp.ends.get(before.pageIndex);
    if (!end?.inSpeech || !end.cue) continue;
    const head = pb.blocks[0];
    if (head?.kind !== "paragraph" || head.className !== "script-cue") continue;
    const text = inlineText(head.content);
    if (cueName(text) !== cueName(end.cue) || !(end.more || CONTD.test(text))) continue;
    markFurniture(head.lines ?? [], RULE_BREAK);
    pb.blocks.shift();
    cues++;
    const last = before.blocks.at(-1);
    const nextBlock = pb.blocks[0];
    if (
      last?.kind === "paragraph" &&
      last.className === "script-dialogue" &&
      nextBlock?.kind === "paragraph" &&
      nextBlock.className === "script-dialogue"
    ) {
      last.content.push(
        { kind: "text", text: " " },
        { kind: "page", pageIndex: pb.pageIndex, label: label(pb.pageIndex) },
        ...nextBlock.content,
      );
      last.lines = [...(last.lines ?? []), ...(nextBlock.lines ?? [])];
      pb.blocks.shift();
      joined++;
    }
  }
  const out: Record<string, number> = {};
  if (cues) out[RULE_BREAK] = cues;
  if (joined) out["W-1235"] = joined;
  return out;
}

/**
 * W-1236: S14 settles the other blocks' headings; the script's own (its title and scene
 * headings) are put back in page order and listed in the nav at the top level, in order with
 * the entries S14 made.
 */
export function mergeScriptBlocks(
  others: Block[],
  script: Block[],
  nav: NavEntry[],
): { blocks: Block[]; nav: NavEntry[] } {
  const blocks: Block[] = [];
  let i = 0;
  let j = 0;
  while (i < others.length || j < script.length) {
    const a = others[i];
    const b = script[j];
    if (a && (!b || a.pageIndex <= b.pageIndex)) {
      blocks.push(a);
      i++;
    } else if (b) {
      blocks.push(b);
      j++;
    }
  }
  const scriptIds = new Set(script.map((b) => b.id));
  const byTarget = new Map(nav.map((e) => [e.target, e]));
  const out: NavEntry[] = [];
  const used = new Set<NavEntry>();
  // The scene headings sit under the script's title (so they are written as h2).
  let title: NavEntry | undefined;
  for (const b of blocks) {
    const e = byTarget.get(b.id);
    if (e) {
      out.push(e);
      used.add(e);
      title = undefined;
    } else if (scriptIds.has(b.id) && b.kind === "heading") {
      const entry: NavEntry = { label: b.navLabel, target: b.id, level: 1, children: [] };
      if (b.className === "script-title") {
        title = entry;
        out.push(entry);
      } else if (title) title.children.push({ ...entry, level: 2 });
      else out.push(entry);
    }
  }
  for (const e of nav) if (!used.has(e)) out.push(e);
  return { blocks, nav: out };
}

/** W-1231: the look of a script's parts. Written only into books that have them. */
export const SCRIPT_CSS = `h1.script-title { text-align: center; }
h1.script-slug, h2.script-slug { font-size: 1em; font-weight: bold; text-align: left; margin: 1.2em 0 0.5em; page-break-after: avoid; }
p.script-action { text-indent: 0; text-align: left; margin: 0.6em 0; }
p.script-shot { text-indent: 0; text-align: left; font-weight: bold; margin: 0.9em 0 0.4em; page-break-after: avoid; }
p.script-cue { text-indent: 0; text-align: left; font-weight: bold; margin: 0.9em 0 0 1.2em; page-break-after: avoid; }
p.script-paren { text-indent: 0; text-align: left; font-style: italic; margin: 0 0 0 1.2em; page-break-after: avoid; }
p.script-dialogue { text-indent: 0; text-align: left; margin: 0 0 0 1.2em; }
p.script-trans { text-indent: 0; text-align: right; font-size: 0.85em; margin: 0.6em 0; }
p.script-title { text-indent: 0; text-align: center; margin: 0.3em 0; }
p.script-title-small { text-indent: 0; text-align: center; font-size: 0.8em; margin: 0.2em 0; }
p.script-omit { text-indent: 0; text-align: left; font-size: 0.8em; margin: 0.6em 0; }
p.script-note { text-indent: 0; text-align: left; font-size: 0.8em; font-style: italic; margin: 0.4em 0; }
`;

/** Whether a block list holds script blocks (for the stylesheet). */
export function hasScriptBlocks(blocks: Block[]): boolean {
  return blocks.some(
    (b) => (b.kind === "paragraph" || b.kind === "heading") && b.className?.startsWith("script-"),
  );
}
