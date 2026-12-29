// S9 Paragraphs (W-34…W-41): the body lines of each region → paragraphs, verse blocks and code
// blocks, with their alignment attributes. Also the line measurements S8, S10 and S12 share:
// the region frame, spare room (W-34) and sentence ends (W-35).

import {
  BLOCKQUOTE_MIN_EM,
  BULLET_MAX_CHARS,
  CENTER_TOL,
  DISPLAY_TYPE_RATIO,
  FIT_SLACK_EM,
  FLOAT_PROSE_MIN_WORDS,
  FULL_LINE_FRACTION,
  HANGING_INDENT_TOL,
  HEADING_MAX_LINES,
  HEADING_SIZE_RATIO,
  JUSTIFY_EDGE_TOL_EM,
  JUSTIFY_EDGE_TOL_PT,
  LINE_STEP_TOL,
  RIGHT_ALIGN_RATIO,
  RIGHT_EDGE_PERCENTILE,
  SAME_LEFT_TOL,
  SAME_SIZE_TOL,
  SCENE_SYMBOL_MAX,
  SIZE_CHANGE_RATIO,
  VERSE_DELIBERATE_FRACTION,
  VERSE_MIN_LINES,
} from "../constants.ts";
import type {
  BookStats,
  Box,
  ItemMarker,
  Line,
  LineRun,
  MarginStats,
  PageLayout,
  PageZones,
  Paragraph,
  ParagraphAttrs,
  Region,
} from "../types.ts";
import { baseFontName, fontStyle } from "./fonts.ts";
import { hangs } from "./s3-lines.ts";
import { isSmallType } from "./s7-statistics.ts";
import { hangsUnder, speechOpening } from "./s9-speech.ts";
import { isUnspaced, joinsWithoutSpace, UNSPACED_CHAR } from "./scripts.ts";

// W-36: Chinese columns and headings.
const HAN_PITCH_BIN_PT = 0.5;

/** W-36 (a) (round A): a region pitch this many times the book's is paragraph spacing. */
const REGION_PITCH_MAX_RATIO = 1.6;
/** W-36 (a) (WP-J): share of a region's wraps at a wide in-sentence step for it to be its pitch. */
const WIDE_PITCH_MIN_SHARE = 0.8;
/** W-2450: full lines that go on in lower case at a wide step, for it to be a line step. */
const WIDE_LINES_MIN = 3;
/** W-2035: a baseline step under this (em of the region's main size) stays on the row. */
const SAME_ROW_EM = 0.5;
/** W-34 (round A): lines in a row ending at one right edge that make a narrower measure. */
const WRAP_RUN_MIN = 4;
/** W-783 (WP-AM): other lines of a segment, at L1's left, that set its own measure. */
const OWN_MEASURE_LINES = 2;
/** W-809 (WP-AN): how far from L1, in lines, W-783's own measure is taken. */
const OWN_MEASURE_REACH = 3;
/** W-802 (WP-AN): wraps at one left (no room, the sentence runs on) that make a segment prose. */
const VERSE_WRAPS_MIN = 3;

// ---------------------------------------------------------------------------------------------
// Shared measurements

/** The edges S9 measures a region's lines against. */
export interface Frame {
  left: number;
  /** The first-line indent position, when the book or page is indented (W-30). */
  indent?: number;
  right: number;
  /** W-37. */
  justified: boolean;
  /** Tolerance for "reaches the edge" (JUSTIFY_EDGE_TOL). */
  edgeTol: number;
  bodySize: number;
}

export function pageMargins(stats: BookStats, pageIndex: number): MarginStats {
  return stats.pages[pageIndex] ?? (pageIndex % 2 === 0 ? stats.odd : stats.even);
}

const lineRight = (l: Line) => l.box.x + l.box.width;

/**
 * W-460 (WP-W2): hanging punctuation. Optical margin alignment sets a line-end hyphen, stop,
 * comma or quotation mark (wholly or in part) past the measure, so a justified line ending in
 * one sits up to a hyphen's width past the lines that end in a letter. The width of the line's
 * trailing punctuation, at its run's average character width.
 */
const HANGING_END = /[-‐‑–.,:;'’"”»›)\]]+$/u;
const HANGING_CHAR = /[-‐‑–.,:;'’"”»›)\]]/u;
export function hangWidth(line: Line): number {
  const run = line.runs.filter((r) => r.text.trim()).at(-1);
  if (!run) return 0;
  const text = run.text.trimEnd();
  if (!HANGING_CHAR.test(text.at(-1) as string)) return 0;
  const m = HANGING_END.exec(text);
  if (!m) return 0;
  const chars = [...text].length;
  return chars ? Math.min(run.width, (run.width * [...m[0]].length) / chars) : 0;
}

/** W-460: the line ends at `edge`: the edge falls between its letters' end and its ink's end. */
export function reachesEdge(line: Line, edge: number, tol: number): boolean {
  const right = lineRight(line);
  return right + tol >= edge && right - hangWidth(line) - tol <= edge;
}

/**
 * W-460: the measure most of the lines end at. Each line ends at an interval (its letters' end
 * to its ink's end); the edge is the point inside the most intervals, given as the right of
 * those of its lines that end in no hanging punctuation (the true margin), or else as their
 * furthest right; `hi` is their furthest right; `plain` counts those lines.
 */
export function measureEdge(
  lines: Line[],
  tol: number,
): { right: number; hi: number; count: number; plain: number } {
  const ends = lines.map((l) => ({ right: lineRight(l), hang: hangWidth(l) }));
  let best = { right: 0, hi: 0, count: 0, plain: 0 };
  // An edge looked at before has the same lines again, no more than the best.
  const seen = new Set<number>();
  for (const e of ends) {
    for (const edge of [e.right, e.right - e.hang]) {
      if (seen.has(edge)) continue;
      seen.add(edge);
      const at = ends.filter((m) => m.right + tol >= edge && m.right - m.hang - tol <= edge);
      if (at.length <= best.count) continue;
      const plain = at.filter((m) => m.hang === 0);
      const hi = Math.max(...at.map((m) => m.right));
      best = {
        right: plain.length ? Math.max(...plain.map((m) => m.right)) : hi,
        hi,
        count: at.length,
        plain: plain.length,
      };
    }
  }
  return best;
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
};

/**
 * W-31: a region's right edge is a percentile of its line rights, never below the page's
 * statistics for a full-width region. Columns use their own most common left.
 */
export function regionFrame(region: Region, stats: BookStats, lines = region.lines): Frame {
  const m = pageMargins(stats, region.pageIndex);
  const B = stats.bodySize;
  const edgeTol = Math.max(JUSTIFY_EDGE_TOL_PT, JUSTIFY_EDGE_TOL_EM * B);
  const rights = lines.map(lineRight);
  // S7's margins are the first column's, so a later column as wide as it is not "full".
  const full =
    region.box.x <= m.left + SAME_LEFT_TOL ||
    (region.column === 0 && region.box.width >= 0.8 * m.width);
  let left: number;
  let indent: number | undefined;
  let right: number;
  // W-460 (WP-W2): the measure WRAP_RUN_MIN or more lines end at (hanging punctuation
  // allowed for). When at least half of the lines end there, it is the edge, also in a
  // full-width region: a caption or inset beside the column's foot that fell in the region
  // no longer sets it, nor do the page's margins when the column is narrower. When the
  // percentile falls on it, its true margin is the edge: hanging punctuation does not push
  // the edge out past the lines that end in a letter.
  if (full) {
    left = m.left;
    indent = m.indent;
  } else {
    left = modeLeft(lines) ?? region.box.x;
    indent = m.indent === undefined ? undefined : left + (m.indent - m.left);
  }
  let measure = measureEdge(lines, edgeTol);
  // W-621 (WP-AE): a measure that WRAP_RUN_MIN lines starting at the column's left (or its
  // indent) run past, to a wider measure of their own, is a wrap beside a figure: the wider
  // measure is the column's. A caption beside the column's foot starts elsewhere. The narrow
  // measure must itself hold WRAP_RUN_MIN lines at the column's left: text wrapped beside a
  // figure is body text, while a quotation inset from both sides starts further in.
  const narrow = measure;
  const atLeft = lines.filter(
    (l) =>
      near(l.box.x, left, edgeTol) &&
      lineRight(l) + edgeTol >= narrow.right &&
      lineRight(l) - hangWidth(l) - edgeTol <= narrow.right,
  ).length;
  const past = lines.filter(
    (l) =>
      lineRight(l) - hangWidth(l) > measure.hi + edgeTol &&
      (near(l.box.x, left, edgeTol) || near(l.box.x, indent, edgeTol)),
  );
  const wider =
    past.length >= WRAP_RUN_MIN && atLeft >= WRAP_RUN_MIN ? measureEdge(past, edgeTol) : undefined;
  if (wider && wider.count >= WRAP_RUN_MIN) measure = wider;
  const found = measure.count >= WRAP_RUN_MIN;
  const strong = found && 2 * measure.count >= lines.length && measure !== wider;
  const snap = (p95: number) =>
    found && p95 >= measure.right - edgeTol && p95 <= measure.hi + edgeTol ? measure.right : p95;
  const p95 = rights.length ? percentile(rights, RIGHT_EDGE_PERCENTILE) : undefined;
  if (full) right = strong ? measure.right : Math.max(m.right, p95 === undefined ? 0 : snap(p95));
  else right = strong ? measure.right : p95 === undefined ? region.box.x : snap(p95);
  // W-37: at least half of the lines reach both edges (W-460: hanging punctuation counts).
  const both = lines.filter(
    (l) => Math.abs(l.box.x - left) <= edgeTol && reachesEdge(l, right, edgeTol),
  ).length;
  const justified = lines.length >= 2 && both >= lines.length / 2;
  return { left, indent, right, justified, edgeTol, bodySize: B };
}

function modeLeft(lines: Line[]): number | undefined {
  const counts = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.box.x);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const best = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  if (best === undefined) return undefined;
  const near = lines.filter((l) => Math.abs(l.box.x - best) <= SAME_LEFT_TOL).map((l) => l.box.x);
  return Math.min(...near);
}

/** W-34 (changed in WP-IG): a quantity's one letter and the relation after it ("(𝑁 = 96"). */
const QUANTITY_START = /^\s*[([]?[\u{1D400}-\u{1D7FF}]\s*[=<>≤≥≈≠](?=\s*\S)/u;

/** W-34: the width of L2's first word plus one space, in proportion to its run's characters. */
export function nextWordWidth(line: Line): number {
  const word = firstWordWidth(line);
  const quantity = QUANTITY_START.exec(line.text);
  if (!quantity) return word;
  const share = [...quantity[0]].length / [...line.text].length;
  return Math.max(word, share * line.box.width);
}

function firstWordWidth(line: Line): number {
  let width = 0;
  for (const run of line.runs) {
    const chars = [...run.text];
    if (!chars.length) continue;
    const per = run.width / chars.length;
    if (width > 0 && run.gapBefore !== "none") break;
    let n = 0;
    // W-34 (changed in language round): in an unspaced script the next "word" is one character.
    if (width === 0 && isUnspaced(chars[0] as string)) return per;
    while (n < chars.length && !/\s/.test(chars[n] as string)) n++;
    width += per * n;
    if (n < chars.length) {
      return width + per; // the space after the word, at this run's spacing
    }
  }
  return width + 0.25 * line.size;
}

/** W-34: spare room between a line's right end and the region's right edge. */
export function spareRoom(line: Line, frame: Frame): number {
  return frame.right - lineRight(line);
}

/** W-34: would L2's first word have fitted at the end of L1? */
export function hadRoom(l1: Line, l2: Line, frame: Frame): boolean {
  const spare = spareRoom(l1, frame);
  return nextWordWidth(l2) + FIT_SLACK_EM * frame.bodySize <= spare;
}

// W-624 (WP-AE): German and Czech quotations close with “ and ‘ („…“, ‚…‘).
const CLOSERS = /[”’“‘"'»›)\]}）」』〉》】〕]+$/u;
/**
 * W-35 (changed in language round): sentence ends of other scripts: the ideographic and
 * full-width stops 。．！？；：, the CJK closing quotes 」』 (a closed quotation ends the
 * sentence in Chinese and Japanese dialogue), the Devanagari danda । ॥ and Arabic ؟ ؛ ۔.
 */
const SENTENCE_ENDS = ".!?…:;—。．！？；：」』।॥؟؛۔";
const LEADER_NUMBER = /(?:\.\s?){3,}\s*[\divxlcdm]+$|…+\s*[\divxlcdm]+$/iu;

/** A line's text without trailing superscripts (note markers) and spaces. */
export function textWithoutTrailingSup(line: Line): string {
  const runs = [...line.runs];
  while (runs.length > 1 && runs.at(-1)?.script === "sup") runs.pop();
  if (runs.length === line.runs.length) return line.text.trimEnd();
  let text = "";
  for (const r of runs)
    text +=
      (text && r.gapBefore !== "none" && !joinsWithoutSpace(text, r.text) ? " " : "") + r.text;
  return text.trimEnd();
}

/** W-35: the text ends a sentence (closing quotes and brackets may follow the mark). */
export function endsSentenceText(text: string): boolean {
  const t = text.trimEnd();
  if (LEADER_NUMBER.test(t)) return false; // W-66 contents entries
  if (/[」』]$/u.test(t)) return true;
  const core = t.replace(CLOSERS, "");
  const last = core.at(-1) ?? "";
  return SENTENCE_ENDS.includes(last) && last !== "";
}

export const endsSentence = (line: Line) => endsSentenceText(textWithoutTrailingSup(line));

// ---------------------------------------------------------------------------------------------
// Line classification shared with S10

// W-62 (changed in WP-BC): with W-1081's dingbat bullets (❍ ❑ ❒ ❖ ◻ ◆ ❏ ✓).
const BULLETS = "•◦‣▪●○■□⁃∙❧☞➢➤►▸–—*-❍❑❒❖◻◆❏✓";
/** W-2346: the text is a list mark and nothing else. */
export const isBullet = (text: string): boolean =>
  text.trim().length === 1 && BULLETS.includes(text.trim());
const ROMAN = /^(?=[ivxlcdm]+$)m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i;

// W-62: a marker is at most BULLET_MAX_CHARS characters (the patterns below say which).
const MARKER_AT_START = new RegExp(`^(\\S{1,${BULLET_MAX_CHARS}}?)(\\s+)(?=\\S)`, "u");
const MARKER_RUN = new RegExp(`^(\\S{1,${BULLET_MAX_CHARS}})()$`, "u");

/** W-62 (WP-H round): a four-digit number from 1500 to 2099, as a marker: a year. */
const YEAR_MARKER = /^[([]?(?:1[5-9]|20)\d\d[.)\]]$/;

/**
 * W-2089 (new in WP-HR): a person's initials and name ("L. T. Baranskaya", "E. B.-K. Smith") at a
 * line start: the first initial looks like the marker "L.". Under a line that ends no sentence the
 * name goes on a list of authors, or stands under a title. After a full stop it may open an entry
 * of a list of works, which hangs like an item and stays one, as its neighbours do.
 */
const INITIALS = /^\p{Lu}\.(?:[\s-]\p{Lu}\.)+\s(?:\p{Ll}+\s)?\p{Lu}\p{Ll}/u;

/**
 * W-62 (changed in WP-IG): "■ - cells with the protein" says what a chart's sign stands for. In a
 * caption such a key can fall at a line start; it opens no item.
 */
const CHART_KEY = /^[■□●○▪]\s+[-–—]\s/u;

/** W-62: a list marker at the start of the line, with the left of the text after it. */
export function listMarker(line: Line): ItemMarker | undefined {
  const first = line.runs[0];
  if (!first) return undefined;
  const text = line.text;
  const m =
    MARKER_AT_START.exec(text) ??
    (line.runs.length > 1 && line.runs[1]?.gapBefore !== "none"
      ? MARKER_RUN.exec(first.text)
      : null);
  if (!m) return undefined;
  const token = m[1] as string;
  let family: ItemMarker["family"] | undefined;
  if (CHART_KEY.test(text)) return undefined;
  if (token.length === 1 && BULLETS.includes(token)) family = "bullet";
  // W-62 (changed in WP-H round): a year ("(2022) offers …", "2019. Title") at a line start is
  // a citation's date, not an item number.
  else if (/^(\d{1,4}[.)]|\(\d{1,4}\)|\[\d{1,4}\])$/.test(token) && !YEAR_MARKER.test(token))
    family = "digit";
  else if (/^(\(?[ivxlcdm]+\)|[ivxlcdm]+\.|\(?[IVXLCDM]+\)|[IVXLCDM]+\.)$/.test(token)) {
    const core = token.replace(/[().]/g, "");
    if (ROMAN.test(core)) family = core.length === 1 && /[a-z]/i.test(core) ? "letter" : "roman";
  }
  if (!family && /^(\(?[A-Za-z]\)|[A-Za-z]\.|[a-z]{2}\))$/.test(token)) family = "letter";
  if (!family) return undefined;
  // The left of the text after the marker: proportional within the first run, or the next run.
  const chars = [...first.text];
  const after = [...m[0]].length;
  const hanging =
    after < chars.length
      ? first.x + (first.width * after) / chars.length
      : (line.runs[1]?.x ?? lineRight(line));
  return { marker: token, family, left: line.box.x, hangingIndent: hanging };
}

/**
 * W-1247 (new in WP-CH): pieces of a big bracket, brace or integral drawn from an extension
 * font (U+239B–23B3, U+23AF, U+23D0, "⎧", "⎪"), with nothing else in the paragraph. The pieces
 * stacked beside a display that S3 could not put on a row of it read as a paragraph of their
 * own, which said nothing but "⎪⎪⎪" (or, as private-use text, came out as a "* * *" scene
 * break); the drop ledger keeps them.
 */
const SIGN_PIECES = /^[\u239B-\u23B3\u23D0\u2320\u2321]+$/u;
export function signPiecesOnly(p: Paragraph): boolean {
  const t = p.lines
    .map((l) => l.text)
    .join("")
    .replace(/\s+/g, "");
  return t !== "" && SIGN_PIECES.test(t);
}

/**
 * W-1421 (new in WP-DV): a paragraph that is one sentence stop (".", ",", ";", ":") and nothing
 * else, two line pitches or more from any other line of its region and from every float, says
 * nothing: a stop no sentence and no display ends, left on a page by itself. It was a "." scene
 * break. The drop ledger keeps it. A stop next to text or to a display stays.
 */
export function loneStop(p: Paragraph, linePitch: number, obstacles: Box[]): boolean {
  if (p.lines.length !== 1) return false;
  if (!/^[.,;:]$/u.test((p.lines[0] as Line).text.trim())) return false;
  const far = (step: number | undefined) => step === undefined || step >= 2 * linePitch;
  if (!far(p.stepBefore) || !far(p.stepAfter)) return false;
  const reach = 2 * linePitch;
  return !obstacles.some(
    (o) =>
      p.box.x < o.x + o.width + reach &&
      o.x < p.box.x + p.box.width + reach &&
      p.box.y < o.y + o.height + reach &&
      o.y < p.box.y + p.box.height + reach,
  );
}

/** W-68: the line is only 1 to SCENE_SYMBOL_MAX repeats of one non-letter symbol. */
const CJK_LINE_PUNCT = /[、。，．！？；：」』）〉》】〕｝]/u;

export function sceneSymbol(text: string): string | undefined {
  const t = text.trim();
  const chars = [...t.replace(/\s+/g, "")];
  if (!chars.length || chars.length > SCENE_SYMBOL_MAX) return undefined;
  const c = chars[0] as string;
  if (/[\p{L}\p{N}]/u.test(c) || chars.some((x) => x !== c)) return undefined;
  // W-68 (changed in language round): sentence punctuation pushed onto a line of its own
  // ("。", "，", "」") ends the sentence above; it is not an ornament.
  if (CJK_LINE_PUNCT.test(c)) return undefined;
  return t;
}

/** W-2265: the runs, at most, of a page number and its label ("p", ".", "40"). */
const PAGE_CELL_RUNS = 3;
/** W-2265: what stands after a line's last tab: a page number, bare or with its label ("p. 11"). */
const PAGE_CELL = /^(?:pp?\.\s*)?(\d+|[ivxlcdm]+)$/iu;

/** W-66: a line ending in leader dots and a number, or a number at the right edge after a tab. */
export function contentsEntry(line: Line, frame?: Frame): { title: string; page: string } | null {
  const t = line.text.trim();
  const m = /^(.*?)\s*(?:(?:\.\s?){3,}|…+)\s*([\divxlcdm]+)$/iu.exec(t);
  if (m?.[1]) return { title: m[1].trim(), page: m[2] as string };
  const last = line.runs.at(-1);
  const tab = line.runs.findLastIndex((r, i) => i > 0 && r.gapBefore === "tab");
  if (frame && last && tab > 0 && line.runs.length - tab <= PAGE_CELL_RUNS) {
    const cell = line.runs.slice(tab).map((r) => (r.gapBefore === "none" ? r.text : ` ${r.text}`));
    const page = PAGE_CELL.exec(cell.join("").trim())?.[1];
    if (page && Math.abs(last.x + last.width - frame.right) <= 2 * frame.edgeTol) {
      const title = t
        .slice(0, -page.length)
        .replace(/\s+pp?\.\s*$/iu, "")
        .trim();
      if (title) return { title, page };
    }
  }
  return null;
}

const visible = (l: Line) => l.runs.filter((r) => r.text.trim());
export const allBold = (l: Line) => visible(l).every((r) => r.style.bold || r.fakeBold);

/** W-845 (WP-AP): a decimal section number opening a line ("2.2. La teoría", "3.1 Scope"). */
const SECTION_NUMBER = /^\d+(?:\.\d+)+\.?\s+\p{L}/u;

/**
 * W-845 (WP-AP): a numbered section heading set over lines: every line bold and not smaller
 * than the body (within SAME_SIZE_TOL), the first opening with a decimal section number
 * ("2.2. La Teoría Política y el Problema de la / Voluntad del Pueblo"). Its author broke it by
 * hand, so its lines had room, and W-38 read it as verse; S10 then saw no heading in it.
 */
export function sectionHead(lines: Line[], bodySize: number): boolean {
  return (
    lines.length > 0 &&
    SECTION_NUMBER.test((lines[0] as Line).text.trim()) &&
    lines.every(
      (l) => visible(l).length > 0 && allBold(l) && l.size >= (1 - SAME_SIZE_TOL) * bodySize,
    )
  );
}
/**
 * W-1080 (WP-BC): a lone mono line reads as code when it has more than one token, a mark that
 * prose rarely uses (a matched pair of brackets, an operator, an unspaced slash, a prompt, an
 * option sign, a straight quote, a dotted name), no e-mail address, and is not prose: FLOAT_PROSE_MIN_WORDS words of letters or more
 * (W-114's prose line) making most of its tokens.
 */
const ONE_TOKEN = /^\S+$/u;
const CODE_MARK =
  /[=|\\$#_~`*"'+%^@]|\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}|<[^<>]*>|\S\/|\/\S|^\w*>+ ?\S|(?:^|\s)--?\w|[A-Za-z_]\.[A-Za-z_]/u;
const EMAIL = /[^\s@]+@[^\s@]+\.\w+/u;
const PLAIN_WORD = /^\p{L}[\p{L}\p{N}’'-]*[,.;:!?”]?$/u;

export function codeLike(text: string): boolean {
  const t = text.trim();
  if (ONE_TOKEN.test(t) || !CODE_MARK.test(t) || EMAIL.test(t)) return false;
  const tokens = t.split(/\s+/u);
  const plain = tokens.filter((w) => PLAIN_WORD.test(w)).length;
  return plain < FLOAT_PROSE_MIN_WORDS || plain * 2 <= tokens.length;
}

export const allMono = (l: Line) => visible(l).length > 0 && visible(l).every((r) => r.style.mono);
export const allItalic = (l: Line) => visible(l).every((r) => r.style.italic);

/** The font family a run is set in: the base name without style words (W-27). */
export function fontFamily(font: string): string {
  return baseFontName(font)
    .replace(/[-,_ ]?(Bold|Italic|It|Oblique|Regular|Roman|Semibold|Medium|Light|Black)\b.*$/i, "")
    .replace(/(MT|PS|PSMT|Std|Pro)$/i, "")
    .toLowerCase();
}

// ---------------------------------------------------------------------------------------------
// S9

interface LineInfo {
  line: Line;
  /** The left used for shape tests: the margin for lines beside a drop cap (W-107). */
  left: number;
  right: number;
  item?: ItemMarker;
  /** W-2085: the line opens a paragraph of speech with a dash. */
  speech?: boolean;
  scene: boolean;
  contents: boolean;
  bold: boolean;
  mono: boolean;
  ends: boolean;
  /** W-34 (round A): the right edge of the narrower measure beside a float or picture. */
  wrapRight?: number;
  /** W-2185: where the second lines of the numbered items at this line's left stand. */
  turnover?: number;
  /** W-2186: this numbered item is an entry of a list of references. */
  entry?: boolean;
  /** W-2264: a piece of the line stands apart, at an edge it shares with other lines. */
  parted?: boolean;
  /** W-36 (h): index after the last mark on this row. */
  markedEnd?: number;
}

/**
 * S9 for a whole page: paragraphs of every body region, in reading order. `obstacles` are the
 * page's float regions and pictures, which text may wrap around (W-34, changed in round A).
 */
export function buildParagraphs(
  zones: PageZones,
  stats: BookStats,
  obstacles: Box[] = [],
): Paragraph[] {
  // W-808: the last body line of the region read before, for W-745 at a region's first line.
  let before: Line | undefined;
  const all: Paragraph[] = [];
  zones.regions.forEach((region, i) => {
    const out = regionParagraphs(region, i, stats, obstacles, before);
    const last = all.at(-1);
    const head = out[0];
    if (last && head && head.lines[0] === firstOf(region) && last.lines.at(-1) === before) {
      const joined = acrossRegions(last, head, stats);
      if (joined) {
        all.pop();
        out[0] = joined;
      }
    }
    all.push(...out);
    before = region.lines.filter((l) => !l.furniture && l.text.trim()).at(-1) ?? before;
  });
  return all;
}

/** A line of prose holds at least this many characters; a shorter one alone is a label or a cell. */
const PROSE_LINE_MIN = 40;
/** The deepest first-line indent, or hang of an item's text, in ems. */
const ITEM_HANG_MAX_EM = 5;
/**
 * A linguist's example: its word-by-word gloss joins the words of one meaning with a stop
 * ("the.acc man"), and a form nobody says opens with a star or a hash. Its lines are its own.
 */
const isGloss = (l: Line) =>
  /(?:^|\s)\p{L}+\.\p{L}+(?=\s|$)/u.test(l.text) || /^\s*\(?\p{L}[.)]\s*[*#?]/u.test(l.text);

const firstOf = (region: Region) => region.lines.find((l) => !l.furniture && l.text.trim());

/**
 * W-1900: a paragraph that S6's cut into regions went through (its last line stands short of
 * other blocks beside or below it, so the page was cut above that line). P ends one region and N
 * opens the next, the line step below P's last line, in the same type; P's last line ran to its
 * measure (no room for N's first word), ends no sentence, and N goes on at P's left in lower
 * case, or, when P's last two lines end at one right edge, in any letter that is no new head.
 */
function acrossRegions(p: Paragraph, n: Paragraph, stats: BookStats): Paragraph | undefined {
  if (p.kind !== "prose" || n.kind !== "prose" || n.item || p.attrs.align) return undefined;
  const a = p.lines.at(-1) as Line;
  const b = n.lines[0] as Line;
  if (a.dir !== b.dir || a.caption !== b.caption) return undefined;
  if (sizeChange(a.size, b.size) || Math.abs(a.size - b.size) > SAME_SIZE_TOL * a.size)
    return undefined;
  if (allBold(a) !== allBold(b) || allMono(a) !== allMono(b)) return undefined;
  // A title in bold or in display type over two regions is S14's to put together: it counts how
  // many blocks a title was, and one that came whole is a one-off style, no heading.
  if (allBold(b) && p.lines.every(allBold)) return undefined;
  if (a.size >= DISPLAY_TYPE_RATIO * stats.bodySize) return undefined;
  if (sceneSymbol(b.text) !== undefined || contentsEntry(b) || contentsEntry(a)) return undefined;
  // The line step: P's own when it has two lines, or else the book's, never above it for
  // type smaller than the body.
  const c = p.lines.at(-2);
  const own = c ? a.baseline - c.baseline : 0;
  const pitch = Math.min(1, a.size / stats.bodySize) * expectedStep(a, b, stats);
  const step = b.baseline - a.baseline;
  if (
    step <= 0.5 * a.size ||
    step > (1 + LINE_STEP_TOL) * Math.max(own <= 2 * a.size ? own : 0, pitch)
  )
    return undefined;
  if (STRONG_END.test(textWithoutTrailingSup(a).replace(CLOSERS, ""))) return undefined;
  if (isGloss(a) || isGloss(b)) return undefined;
  // One line alone is prose only at the length of one (not a label, a cell or an equation number).
  if (!c && a.text.trim().length < PROSE_LINE_MIN) return undefined;
  // Both on the measure of P and N together, read from the side the lines start at.
  const rtl = a.dir === "rtl";
  const lines = [...p.lines, ...n.lines];
  const starts = (l: Line) => (rtl ? -lineRight(l) : l.box.x);
  const ends = (l: Line) => (rtl ? -l.box.x : lineRight(l));
  const left = Math.min(...p.lines.map(starts));
  const right = Math.max(...lines.map(ends));
  if (right - ends(a) >= nextWordWidth(b) + FIT_SLACK_EM * a.size) return undefined;
  if (starts(b) > left + SAME_LEFT_TOL || starts(b) >= ends(a)) return undefined;
  if (starts(b) < left - ITEM_HANG_MAX_EM * a.size) return undefined;
  const text = b.text.trimStart();
  if (!/^\p{Ll}/u.test(text)) {
    // A capital or a script without case proves nothing by itself: P's text must stop in a word
    // and be set to a measure, and N must start where P's lines do. A number opens a table's row.
    if (!c || !/^[“‘"«„‚(]?\p{L}/u.test(text) || NUMBERED_START.test(text)) return undefined;
    if (!/[\p{L}\p{M},-]$/u.test(textWithoutTrailingSup(a))) return undefined;
    if (Math.abs(ends(c) - ends(a)) > SAME_LEFT_TOL || Math.abs(starts(b) - left) > SAME_LEFT_TOL)
      return undefined;
  }
  return {
    ...p,
    lines,
    box: unionBox(lines),
    size: referenceSize(lines),
    ...(n.stepAfter === undefined ? {} : { stepAfter: n.stepAfter }),
    endsSentence: n.endsSentence,
    lastLineSpare: n.lastLineSpare,
  };
}

export function regionParagraphs(
  region: Region,
  index: number,
  stats: BookStats,
  obstacles: Box[] = [],
  before?: Line,
): Paragraph[] {
  const lines = region.lines.filter((l) => !l.furniture && l.text.trim());
  if (!lines.length) return [];
  if (lines.filter((l) => l.dir === "rtl").length * 2 > lines.length) {
    return rtlParagraphs(region, index, stats, lines, obstacles);
  }
  const frame = regionFrame(region, stats, lines);
  return paragraphsOf(
    region,
    index,
    stats,
    lines,
    frame,
    wrapRights(lines, frame, obstacles),
    before,
    obstacles,
  );
}

/**
 * W-34 (changed in round A): text set around a float or a picture at the right (an encyclopedia
 * infobox, a figure in a report) runs to a narrower measure beside it, and measured against the
 * region's right edge every such line looks short: a paragraph end. A line beside an obstacle
 * (overlapping it vertically, ending left of it, the obstacle reaching into the region) is
 * measured against the measure of the lines beside the same obstacle: the furthest right of
 * them. Lines just above or below that end at the same right (a justified measure, the
 * obstacle's box a little shorter than the space it holds) are in the same measure.
 */
function wrapRights(
  lines: Line[],
  frame: Frame,
  obstacles: Box[],
  oneStart = false,
): Array<number | undefined> {
  const out: Array<number | undefined> = lines.map(() => undefined);
  for (const o of obstacles) {
    if (o.x >= frame.right - frame.edgeTol || o.x <= frame.left) continue;
    const beside = lines
      .map((l, k) => ({ l, k }))
      .filter(({ l }) => {
        const overlap = Math.min(l.box.y + l.box.height, o.y + o.height) - Math.max(l.box.y, o.y);
        return overlap > 0.5 * l.box.height && lineRight(l) <= o.x + frame.edgeTol;
      });
    if (beside.length < 2) continue;
    const right = Math.max(...beside.map(({ l }) => lineRight(l)));
    if (right >= frame.right - frame.edgeTol) continue;
    for (const { k } of beside) out[k] = right;
    // The same measure just past the obstacle's box, in either direction.
    for (const step of [-1, 1]) {
      let k = step < 0 ? (beside[0]?.k ?? 0) : (beside.at(-1)?.k ?? 0);
      for (k += step; k >= 0 && k < lines.length; k += step) {
        const l = lines[k] as Line;
        if (out[k] !== undefined || Math.abs(lineRight(l) - right) > frame.edgeTol) break;
        out[k] = right;
      }
    }
  }
  // A picture the extractor did not see (a web print's image drawn as a CSS background): a run
  // of WRAP_RUN_MIN lines in a row that end at one right edge, well short of the region's, is a
  // narrower measure too.
  // W-460 (WP-W2): the run's lines meet one edge with hanging punctuation allowed for (a
  // justified column beside a pull quote hangs its hyphens past the measure); the measure is
  // their furthest right.
  const half = frame.edgeTol / 2;
  let k = 0;
  while (k < lines.length) {
    const first = lines[k] as Line;
    let lo = lineRight(first) - hangWidth(first) - half;
    let hi = lineRight(first) + half;
    let r = lineRight(first);
    let j = k + 1;
    for (; j < lines.length; j++) {
      const l = lines[j] as Line;
      const nlo = Math.max(lo, lineRight(l) - hangWidth(l) - half);
      const nhi = Math.min(hi, lineRight(l) + half);
      if (nlo > nhi) break;
      [lo, hi, r] = [nlo, nhi, Math.max(r, lineRight(l))];
    }
    // W-34 (changed in WP-HY): lines set to their end's edge (a chart's legend at the left of a
    // right-to-left page) meet there too; lines of a paragraph also start at one edge.
    const run = lines.slice(k, j).map((l) => l.box.x);
    const start = Math.min(...run);
    const even = run.filter((x) => x - start <= frame.edgeTol).length * 2 >= run.length;
    if (j - k >= WRAP_RUN_MIN && r < frame.right - 4 * frame.edgeTol && (even || !oneStart)) {
      for (let m = k; m < j; m++) out[m] ??= r;
      // The run's paragraph may end on the next line, still in this measure.
      if (j < lines.length && lineRight(lines[j] as Line) < r) out[j] ??= r;
    }
    k = j;
  }
  return out;
}

/** The frame a line is measured against: the narrower measure beside an obstacle (round A). */
function frameAt(frame: Frame, info: LineInfo): Frame {
  return info.wrapRight === undefined ? frame : { ...frame, right: info.wrapRight };
}

/**
 * W-122 (new in language round): right-to-left regions. Lines start at the right edge and end
 * short of the left one, so W-30…W-39 run on the region mirrored left to right (the start of a
 * line becomes its left), with the frame measured on the mirrored lines themselves (the book's
 * margin statistics are measured on lefts). The paragraphs then get the original lines back.
 * A "right"-aligned paragraph in the mirror hugs the line's end, which needs no class.
 */
function rtlParagraphs(
  region: Region,
  index: number,
  stats: BookStats,
  lines: Line[],
  obstacles: Box[],
): Paragraph[] {
  const axis = 2 * region.box.x + region.box.width;
  const original = new Map<Line, Line>();
  const mirrored = lines.map((l) => {
    const m: Line = {
      ...l,
      box: { ...l.box, x: axis - l.box.x - l.box.width },
      runs: l.runs.map((r) => ({ ...r, x: axis - r.x - r.width })),
    };
    original.set(m, l);
    return m;
  });
  const frame = mirroredFrame(mirrored, stats);
  // W-34 (changed in WP-HY): beside a picture at the left, the measure of the lines there.
  const beside = obstacles.map((o) => ({ ...o, x: axis - o.x - o.width }));
  const wrap = wrapRights(mirrored, frame, beside, true);
  return paragraphsOf(region, index, stats, mirrored, frame, wrap).map((p) => {
    const back = p.lines.map((l) => original.get(l) ?? l);
    const attrs = { ...p.attrs };
    if (attrs.align === "right") delete attrs.align;
    return { ...p, lines: back, box: unionBox(back), attrs };
  });
}

/** W-31 and W-30 on mirrored lines: the most common left, its indent, the right percentile. */
function mirroredFrame(lines: Line[], stats: BookStats): Frame {
  const B = stats.bodySize;
  const edgeTol = Math.max(JUSTIFY_EDGE_TOL_PT, JUSTIFY_EDGE_TOL_EM * B);
  const left = modeLeft(lines) ?? Math.min(...lines.map((l) => l.box.x));
  const right = percentile(lines.map(lineRight), RIGHT_EDGE_PERCENTILE);
  const counts = new Map<number, number>();
  for (const l of lines) {
    const d = l.box.x - left;
    if (d > 0.5 * B && d <= 4 * B)
      counts.set(Math.round(l.box.x), (counts.get(Math.round(l.box.x)) ?? 0) + 1);
  }
  const best = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const indent = best && best[1] >= 2 ? best[0] : undefined;
  const both = lines.filter(
    (l) => Math.abs(l.box.x - left) <= edgeTol && Math.abs(lineRight(l) - right) <= edgeTol,
  ).length;
  const justified = lines.length >= 2 && both >= lines.length / 2;
  return { left, indent, right, justified, edgeTol, bodySize: B };
}

/** W-2067: the box stands between two lines, one under the other, in their column. */
function between(o: Box, a: Line | undefined, b: Line | undefined): boolean {
  if (!a || !b || a.pageIndex !== b.pageIndex) return false;
  const middle = (l: Line) => l.box.y + l.box.height / 2;
  const x = Math.min(a.box.x, b.box.x);
  const end = Math.max(lineRight(a), lineRight(b));
  return o.y >= middle(a) && o.y + o.height <= middle(b) && o.x < end && o.x + o.width > x;
}

/** W-36 (h): a form may set every cross as a line of its own. Keep
 * widely spaced marks beside their label when two consecutive labels
 * line up and at least one of the rows has several marks. */
function markRows(infos: LineInfo[]) {
  let previous: { start: LineInfo; end: number; mark: string; many: boolean } | undefined;
  for (let i = 0; i + 1 < infos.length; i++) {
    const first = (infos[i + 1] as LineInfo).line;
    if (!/^[X✓✔✗✘]$/u.test(first.text)) continue;
    const start = infos[i] as LineInfo;
    const label = start.line;
    if (
      start.mono ||
      start.item ||
      label.caption ||
      label.dir !== "ltr" ||
      !/\p{L}{2}/u.test(label.text)
    )
      continue;
    let end = i + 1;
    while (end < infos.length) {
      const { line, mono } = infos[end] as LineInfo;
      if (
        mono ||
        line.text !== first.text ||
        Math.abs(line.baseline - label.baseline) >= SAME_ROW_EM * label.size ||
        line.box.x - (infos[end - 1] as LineInfo).right < line.size
      )
        break;
      end++;
    }
    if (end === i + 1) continue;
    if (
      previous &&
      previous.end === i &&
      previous.mark === first.text &&
      near(previous.start.left, start.left) &&
      label.baseline - previous.start.line.baseline >= SAME_ROW_EM * label.size &&
      label.baseline - previous.start.line.baseline <= 2 * label.size &&
      (end > i + 2 || previous.many)
    ) {
      previous.start.markedEnd = i;
      start.markedEnd = end;
    }
    previous = { start, end, mark: first.text, many: end > i + 2 };
    i = end - 1;
  }
}

function paragraphsOf(
  region: Region,
  index: number,
  stats: BookStats,
  lines: Line[],
  frame: Frame,
  wrap: Array<number | undefined> = [],
  before?: Line,
  obstacles: Box[] = [],
): Paragraph[] {
  const bodyMono = fontStyle({ id: "", name: stats.bodyFont }).mono;
  const infos = describe(lines, frame, before);
  if (stats.speech) markSpeech(infos, frame);
  markTurnovers(infos, stats.bodySize);
  markAuthored(infos, stats.bodySize);
  // W-848 (WP-AP): a line in display type (DISPLAY_TYPE_RATIO times the body size or more) is
  // no code line: a title in big capitals of a few letters each ("TEORIA" / "DOS ATOS" / "DE
  // FALA") passes W-59's fixed-pitch test, and W-41 set it as a code block. Code is set near
  // the body size.
  for (const info of infos)
    if (info.mono && info.line.size >= DISPLAY_TYPE_RATIO * stats.bodySize) info.mono = false;
  infos.forEach((info, k) => {
    if (wrap[k] !== undefined) info.wrapRight = wrap[k];
  });
  const st = withWideLines(infos, withRegionPitch(infos, stats, frame), frame);

  const out: Paragraph[] = [];
  // W-2067: a table or a picture between two lines of a listing parts it, and is read there; a
  // part of one line is still code.
  const parted = (k: number) =>
    k >= 0 &&
    !!infos[k]?.mono &&
    !!infos[k + 1]?.mono &&
    obstacles.some((o) => between(o, infos[k]?.line, infos[k + 1]?.line));
  const codeAt = (k: number) =>
    !bodyMono && !!infos[k]?.mono && (!!infos[k + 1]?.mono || parted(k - 1));
  markRows(infos);
  // W-2128: where each segment ends, and those of a poem.
  const ends = new Map<number, number>();
  for (let k = 0, end = 0; k < infos.length; k = end) {
    end = codeAt(k) ? k + 1 : segmentEnd(infos, k, frame, st, bodyMono);
    if (!codeAt(k)) ends.set(k, end);
  }
  const poem = poemSegments(infos, ends, frame, !!stats.poems);
  let i = 0;
  while (i < infos.length) {
    const rowEnd = infos[i]?.markedEnd;
    if (rowEnd !== undefined) {
      out.push(paragraph(infos.slice(i, rowEnd), "prose", "h", region, index, frame, stats));
      i = rowEnd;
      continue;
    }
    // W-41: two or more mono lines in a book whose body is not mono are a code block.
    if (codeAt(i)) {
      let j = i;
      while (infos[j + 1]?.mono && !parted(j)) j++;
      out.push(paragraph(infos.slice(i, j + 1), "code", "code", region, index, frame, stats));
      i = j + 1;
      continue;
    }
    let end = ends.get(i) ?? segmentEnd(infos, i, frame, st, bodyMono);
    // W-1902: an item that wraps onto its second line is no verse, whatever the few lines look
    // like together; verse after it is not the item's.
    const wraps = !poem.has(i) && end > i + 1 && itemWrapsAtNewLeft(infos, i, frame);
    if (wraps) {
      const next = infos.findIndex((x, k) => k > i && k < end && x.item);
      if (next > 0) end = next;
    }
    if (wraps && isVerse(infos.slice(i + 2, end), frame)) end = i + 2;
    const segment = infos.slice(i, end);
    const signal = i === 0 ? "start" : boundarySignal(infos, i, frame, st);
    // W-38 (changed in WP-F3): a few lines all in display type are a title broken over
    // lines ("Holistic Perspectives on / Reform Spaces and Pathways"), never verse: verse is
    // set in the body size. Nor does W-38's single short line split it: it is one block.
    const display =
      segment.length <= HEADING_MAX_LINES &&
      (segment.every((s) => s.line.size >= DISPLAY_TYPE_RATIO * stats.bodySize) ||
        sectionHead(
          segment.map((s) => s.line),
          stats.bodySize,
        ));
    // W-2112: a line back from the picture beside it changes nothing of how the others are read.
    const seen = segment.filter((s) => !s.line.figureEdge);
    if (
      !display &&
      // W-2118: a numbered note and the short lines after it are no verse.
      !segment[0]?.line.entry &&
      !segment[0]?.entry &&
      !(segment.length > 1 && atTurnover(segment, 0, 1, frame)) &&
      !authorLines(segment) &&
      !wraps &&
      (poem.has(i) || isVerse(seen.length >= VERSE_MIN_LINES ? seen : segment, frame))
    ) {
      out.push(paragraph(segment, "verse", "verse", region, index, frame, stats));
    } else {
      // Inside a segment only the soft signals (e)–(h) and W-38's single line split prose.
      let start = 0;
      let sig: string = signal ?? "start";
      // An abbreviation at the end of a line has its meaning on the next.
      const glossed = glossary(segment);
      const whole = (k: number) =>
        display || (glossed && /,$/u.test(segment[k - 1]?.line.text.trimEnd() ?? ""));
      for (let k = 1; k <= segment.length; k++) {
        const s =
          k === segment.length ? "end" : whole(k) ? undefined : softBreak(segment, k, frame);
        if (!s) continue;
        const part = segment.slice(start, k);
        // W-1080 (WP-BC): a paragraph of one mono line, not wholly bold, in a book whose body
        // is not mono, is a one-line code block ("ls | xargs mv -t ../d --", a command's
        // synopsis). W-41 asks for two lines, so a lone command was prose, and S11 dropped its
        // mono as the paragraph's own style; S14 then read the short line as a heading. The
        // line must also read as code (`codeLike`): a URL, an address, an ISBN or a line of
        // prose set in mono is part of what is around it.
        const one = part[0] as LineInfo;
        const code =
          part.length === 1 &&
          !bodyMono &&
          !display &&
          one.mono &&
          !one.contents &&
          !one.scene &&
          !allBold(one.line) &&
          codeLike(one.line.text);
        const made = paragraph(
          part,
          code ? "code" : "prose",
          code ? "code" : sig,
          region,
          index,
          frame,
          stats,
        );
        // W-38 (changed in WP-BI): a part cut from a set-in block is set in like the block, not
        // centred or set right: a single line there stops wherever its words end.
        if ((sig === "inset" || s === "inset") && made.attrs.align) {
          made.attrs.align = undefined;
          made.attrs.blockquote = true;
        }
        out.push(made);
        start = k;
        sig = s;
      }
    }
    i = end;
  }
  // Steps above and below, within the region.
  for (let k = 0; k < out.length; k++) {
    const p = out[k] as Paragraph;
    const prev = out[k - 1];
    const next = out[k + 1];
    if (prev) p.stepBefore = (p.lines[0] as Line).baseline - (prev.lines.at(-1) as Line).baseline;
    if (next) p.stepAfter = (next.lines[0] as Line).baseline - (p.lines.at(-1) as Line).baseline;
  }
  return out;
}

/**
 * W-36 (a) (changed in round A, and in WP-M): the step a region's own lines are set at. A page printed from the web sets lines with a superscript
 * citation or an inline picture further apart (15.5 to 16.5 pt in one paragraph), and its
 * reference list closer, so the book's pitch can sit below every step of the running text and
 * each step read as a paragraph gap. The steps measured are only those inside a sentence (L1
 * ends no sentence, L2 starts in lower case), which no paragraph boundary is, between body-size
 * lines; their median is the region's pitch unless it is REGION_PITCH_MAX_RATIO times the book's
 * (then the steps are paragraph spacing). WP-M dropped the floor of 3 steps and the 1.05 ratio
 * under which the book's pitch was kept: a step inside a sentence is a line step by definition.
 */
function withRegionPitch(infos: LineInfo[], stats: BookStats, frame: Frame): RegionStats {
  const B = stats.bodySize;
  // W-36 (a) (changed in WP-J): measured on the region's own main size (the size carrying the
  // most characters) when that is larger than the body (an abstract set at 9 pt in a book whose
  // body measured 8 pt), and expressed at body size, as the expected step scales with size.
  const R = Math.max(B, referenceSize(infos.map((i) => i.line)));
  const scale = R / B;
  const body = (l: Line) => Math.abs(l.size - R) <= SAME_SIZE_TOL * R;
  const steps: number[] = [];
  const wraps: number[] = [];
  const caseless: number[] = [];
  let pairs = 0;
  // A line that came in pieces: which of them stands first is not known.
  let pieces = false;
  for (let k = 1; k < infos.length; k++) {
    const a = infos[k - 1] as LineInfo;
    const b = infos[k] as LineInfo;
    if (a.ends || !body(a.line) || !body(b.line)) continue;
    pairs++;
    if (Math.abs(b.line.baseline - a.line.baseline) < 0.5 * a.line.size) pieces = true;
    const start = b.line.text.trimStart();
    const noRoom = !hadRoom(a.line, b.line, frameAt(frame, a));
    const d = b.line.baseline - a.line.baseline;
    // W-2035: two pieces of one row (a formula cut in two, a subscript left on its own) are no
    // line step. On a page of formulas they outnumbered the text's steps, the region's pitch
    // came out near zero, and every line of its paragraphs stood alone.
    if (d < SAME_ROW_EM * R) continue;
    // W-1903: in a script without case, a line that ran out of room is inside a sentence.
    if (noRoom && caselessGoesOn(a, b, frame)) caseless.push(d);
    if (!/^\p{Ll}/u.test(start)) continue;
    steps.push(d);
    if (noRoom) wraps.push(d);
  }
  const lp = stats.linePitch;
  if (steps.length === 0) {
    // W-1903: only a step wider than the book's: the book's cuts nothing in a closer region. Most
    // lines run out of room in prose; in a list of titles or a contents page only the longest do.
    // One step alone is no measure: a title and the last line of its page are two lines as well.
    if (caseless.length < 2 || 2 * caseless.length <= pairs || pieces) return stats;
    const step = medianOf(caseless) / scale;
    if (step <= lp) return stats;
    if (step < REGION_PITCH_MAX_RATIO * lp) return { ...stats, caselessPitch: step };
    const wide = medianOf(caseless);
    return commonStep(infos, wide, body) && wideWraps(infos, wide, body, frame)
      ? { ...stats, caselessPitch: step }
      : stats;
  }
  let median = medianOf(steps) / scale;
  if (median >= REGION_PITCH_MAX_RATIO * lp) {
    // W-36 (a) (changed in WP-J): a wide in-sentence step is still the region's line step when
    // it is the region's common step (at least half of all its main-size steps within
    // LINE_STEP_TOL of it), measured over lines that wrapped (had no room for the next word):
    // a double-spaced manuscript in a book whose pitch was set by its single-spaced references
    // and tables. Paragraph spacing, or a spaced list of short entries, is never that.
    if (!wraps.length) return stats;
    const wide = medianOf(wraps);
    if (!commonStep(infos, wide, body) || !wideWraps(infos, wide, body, frame)) return stats;
    median = wide / scale;
  }
  // A region set at or above the book's paragraph pitch has no spacing between its paragraphs
  // to find at the midpoint of the two (W-36 a's spaced test).
  const spaced = stats.spaced && median < stats.paraPitch;
  return { ...stats, linePitch: median, spaced };
}

/** W-1903: the line step of a region without case; it holds only below a line that ran out of room. */
type RegionStats = BookStats & {
  caselessPitch?: number;
  /** W-2450: the lines that go on a line of double-spaced text, and the step they are set at. */
  wide?: { step: number; lines: Set<LineInfo> };
};

/**
 * W-2450: double-spaced text on a page with single-spaced quotations. Neither step is the region's
 * (`withRegionPitch` takes one), and the wide one read as a gap makes every line of the text a
 * paragraph. The wide step is a line step when full lines go on over it in lower case at least
 * `WIDE_LINES_MIN` times, and at least as often as they do not. It joins a line to a full one above
 * it, unless either of the two has its other neighbour at a closer step: that is a quotation's edge.
 */
function withWideLines(infos: LineInfo[], stats: RegionStats, frame: Frame): RegionStats {
  const size = Math.max(stats.bodySize, referenceSize(infos.map((i) => i.line)));
  const body = (l: Line) => Math.abs(l.size - size) <= SAME_SIZE_TOL * size;
  const least = (REGION_PITCH_MAX_RATIO * stats.linePitch * size) / stats.bodySize;
  const stepTo = (k: number) => {
    const [a, b] = [infos[k - 1]?.line, infos[k]?.line];
    return a && b && body(a) && body(b) ? b.baseline - a.baseline : undefined;
  };
  const full = (k: number) => {
    const a = infos[k - 1] as LineInfo;
    return !hadRoom(a.line, (infos[k] as LineInfo).line, frameAt(frame, a));
  };
  // Lines that open on the same word one after another are the entries of a list, not one sentence.
  const opening = (k: number) =>
    /[\p{L}\p{M}\p{N}]+/u.exec((infos[k] as LineInfo).line.text)?.[0].toLowerCase();
  const goesOn = (k: number) =>
    !(infos[k - 1] as LineInfo).ends &&
    /^\p{Ll}/u.test((infos[k] as LineInfo).line.text.trimStart()) &&
    opening(k) !== opening(k - 1);
  const wide = infos.flatMap((_, k) => {
    const d = stepTo(k);
    return d !== undefined && d >= least && full(k) && goesOn(k) ? [d] : [];
  });
  if (wide.length < WIDE_LINES_MIN) return stats;
  const step = medianOf(wide);
  const at = (d: number) => Math.abs(d - step) <= LINE_STEP_TOL * step;
  const closer = (d: number | undefined) =>
    d !== undefined && d > SAME_ROW_EM * size && d < (1 - LINE_STEP_TOL) * step;
  const wraps = infos.flatMap((_, k) => {
    const d = stepTo(k);
    return d !== undefined && at(d) && full(k) && !closer(stepTo(k - 1)) && !closer(stepTo(k + 1))
      ? [k]
      : [];
  });
  const on = wraps.filter(goesOn).length;
  if (on < WIDE_LINES_MIN || 2 * on < wraps.length) return stats;
  const lines = new Set(wraps.map((k) => infos[k] as LineInfo));
  return { ...stats, wide: { step: (step * stats.bodySize) / size, lines } };
}

/**
 * W-1903: line b opens with a letter of a script without case and may go on line a: it is no item
 * (nor one lettered in that script, "ב. …"), and it starts near a's start, not across the page
 * from it as prose does below half a line of verse. A line that starts past the middle of the
 * column was set to its far side (a name and an office under a letter) and did not run out of room.
 */
function caselessGoesOn(a: LineInfo, b: LineInfo, frame: Frame): boolean {
  if (a.left > (frame.left + frame.right) / 2) return false;
  const text = b.line.text.trimStart();
  if (b.item || !/^\p{Lo}/u.test(text) || /^\p{Lo}\p{M}*[.)]\s/u.test(text)) return false;
  return Math.abs(b.left - a.left) <= ITEM_HANG_MAX_EM * a.line.size;
}

/** The stats to read the gap between two lines with: W-1903's step where it holds. */
function gapStats(
  a: LineInfo,
  b: LineInfo,
  noRoom: boolean,
  frame: Frame,
  stats: RegionStats,
): BookStats {
  if (stats.wide?.lines.has(b)) return { ...stats, linePitch: stats.wide.step, spaced: false };
  const linePitch = stats.caselessPitch;
  if (linePitch === undefined || !noRoom || !caselessGoesOn(a, b, frame)) return stats;
  return { ...stats, linePitch, spaced: stats.spaced && linePitch < stats.paraPitch };
}

const medianOf = (xs: number[]) =>
  [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)] as number;

/**
 * W-36 (a) (WP-J): the region's lines wrap at the wide step: at least WIDE_PITCH_MIN_SHARE of
 * its main-size lines that had no room for the next word step down by about `step`. A spaced
 * list of long entries (a catalogue whose two-line entries wrap at the book's pitch) has many
 * wraps at the narrower step; a double-spaced manuscript has almost none.
 */
function wideWraps(
  infos: LineInfo[],
  step: number,
  body: (l: Line) => boolean,
  frame: Frame,
): boolean {
  let all = 0;
  let wide = 0;
  for (let k = 1; k < infos.length; k++) {
    const a = infos[k - 1] as LineInfo;
    const b = infos[k] as LineInfo;
    if (!body(a.line) || !body(b.line) || hadRoom(a.line, b.line, frameAt(frame, a))) continue;
    const d = b.line.baseline - a.line.baseline;
    if (d <= 0) continue;
    all++;
    if (Math.abs(d - step) <= LINE_STEP_TOL * step) wide++;
  }
  return all > 0 && wide >= WIDE_PITCH_MIN_SHARE * all;
}

/** W-36 (a) (WP-J): at least half of the region's main-size steps are within tolerance of `step`. */
function commonStep(infos: LineInfo[], step: number, body: (l: Line) => boolean): boolean {
  let all = 0;
  let near = 0;
  for (let k = 1; k < infos.length; k++) {
    const a = (infos[k - 1] as LineInfo).line;
    const b = (infos[k] as LineInfo).line;
    if (!body(a) || !body(b)) continue;
    const d = b.baseline - a.baseline;
    if (d <= 0) continue;
    all++;
    if (Math.abs(d - step) <= LINE_STEP_TOL * step) near++;
  }
  return all > 0 && near * 2 >= all;
}

function describe(lines: Line[], frame: Frame, before?: Line): LineInfo[] {
  // W-107 effects: lines beside a drop cap count as starting at the margin.
  let capBottom = Number.NEGATIVE_INFINITY;
  // W-662: the cap's own left edge. A chapter opening set in a narrower column than the frame
  // (text pushed right under a wide title) starts its cap there, not at the frame's margin;
  // taking the margin made the first line after the cap look indented and split the paragraph.
  let capLeft = frame.left;
  const infos = lines.map((line) => {
    let left = line.box.x;
    if (line.dropcap) {
      const cap = line.runs[0];
      capBottom = cap ? cap.baseline + 0.25 * line.size : capBottom;
      capLeft = cap ? Math.max(frame.left, Math.min(cap.x, line.box.x)) : frame.left;
      left = capLeft;
    } else if ((line.besideDropcap || line.baseline <= capBottom) && left > capLeft) {
      // S2 marks the lines beside a cap (W-107); the baseline test covers prebuilt lines.
      left = capLeft;
    }
    return {
      line,
      left,
      right: lineRight(line),
      item: listMarker(line),
      scene: sceneSymbol(line.text) !== undefined,
      contents: contentsEntry(line, frame) !== null,
      bold: allBold(line),
      mono: allMono(line),
      ends: endsSentence(line),
    };
  });
  // W-745 (WP-AK): a dash that opens a line mid-sentence is the sentence's own dash (an aside,
  // "… and fundamental analysis" / "— estimating a firm's value …"), not a list bullet: the
  // line above ends in no stop or colon and is no list entry, and a lower-case word follows.
  // W-808 (WP-AN): a hyphen standing for a dash ("cercata – e trovata" / "- dagli …") is such a
  // dash too, and at a region's first line the line above is the last line of the region read
  // before it (a column's sentence that runs on into the next column).
  const above = (k: number) =>
    k > 0
      ? (infos[k - 1] as LineInfo)
      : before
        ? { line: before, item: listMarker(before) }
        : undefined;
  for (let k = 0; k < infos.length; k++) {
    const a = above(k);
    const b = infos[k] as LineInfo;
    // W-2187: the next name of a list of authors.
    if (k > 0 && b.item && namesRunOn(a as LineInfo, b)) b.item = undefined;
    // W-2089: a person's initials.
    if (a && b.item && !endsSentence(a.line) && INITIALS.test(b.line.text)) b.item = undefined;
    if (!a || !b.item || !/^[-–—]$/u.test(b.item.marker) || a.item) continue;
    if (sizeChange(a.line.size, b.line.size)) continue;
    const end = textWithoutTrailingSup(a.line).replace(CLOSERS, "");
    const rest = b.line.text.trimStart().slice(b.item.marker.length).trimStart();
    // A hyphen also needs a word or a comma before it (not code's "x =" / "- y").
    if (b.item.marker === "-" && !/[\p{L}\p{N},]$/u.test(end)) continue;
    if (!STRONG_END.test(end) && /^\p{Ll}/u.test(rest)) b.item = undefined;
  }
  return infos;
}

/**
 * W-2085 (new in WP-HR): in a book that sets its speech with dashes (`speechDashes`), a line
 * that opens with a dash and a capital is no list item, unless its second line hangs under its
 * first word; nor is one that opens in lower case after a finished sentence, or inside one at
 * the margin of an indented book: a list follows a colon or another item. It opens a paragraph at the first-line indent,
 * and also, where the book or a block set further in indents no paragraph, when the line above
 * ended a sentence. In an indented book a dash at the margin is a second speaker inside the paragraph,
 * and its line goes on.
 */
function markSpeech(infos: LineInfo[], frame: Frame) {
  infos.forEach((b, k) => {
    const a = infos[k - 1];
    const next = infos[k + 1];
    const inside = frame.indent !== undefined && !near(b.left, frame.indent);
    const noList = a && !a.item && (a.ends || inside) && !/[:;]$/.test(a.line.text.trimEnd());
    if (!speechOpening(b.line) && !(b.item && DASH_MARKER.test(b.item.marker) && noList)) return;
    if (b.item && next && hangsUnder(b.line, next.line)) return;
    b.item = undefined;
    b.speech = (!a || a.ends) && (!inside || b.left > (frame.indent ?? 0) + SAME_LEFT_TOL);
  });
}
const DASH_MARKER = /^[-–—]$/u;

/**
 * W-2185: the numbered items at one left share a hanging indent, measured where the second lines of
 * two of them or more stand. The place of the text after one marker is worked out from the
 * marker's letters and can miss it, and then a second line that opens with a capital ("[17] T.
 * Mäkinen, … and" / "M. J. Alava, …") was cut from its item.
 * W-2186: the items are entries of a list of references when there are three or more of them and
 * most hold a year and a page range, a web address, a DOI, a volume or an "et al.", and
 * have a comma or a stop on their first line, which a title above numbered paragraphs lacks.
 * W-2266: entries numbered with no stop ("25 Mikulić, J., …") are marked too.
 */
function markTurnovers(infos: LineInfo[], bodySize: number) {
  const bare = bareSeries(infos);
  const items = infos.flatMap((b, k) => (b.item?.family === "digit" || bare.has(k) ? [k] : []));
  if (items.length < 2) return;
  markParted(infos);
  const done = new Set<number>();
  for (const k of items) {
    if (done.has(k)) continue;
    const at = (infos[k] as LineInfo).left;
    const list = items.filter((j) => near((infos[j] as LineInfo).left, at));
    for (const j of list) done.add(j);
    const seconds = list.flatMap((j) => {
      const next = infos[j + 1];
      const own = next && !next.item && !ownLine(infos[j] as LineInfo, infos[j] as LineInfo, next);
      const dx = own ? next.left - at : 0;
      return next && dx > SAME_LEFT_TOL && dx <= TURNOVER_MAX_EM * bodySize ? [next.left] : [];
    });
    const turnover = seconds.find(
      (x) => seconds.filter((y) => near(x, y)).length * 2 > seconds.length,
    );
    if (turnover === undefined || seconds.length < 2) continue;
    const dated = list.filter((j) => {
      let text = "";
      for (let m = j; m < infos.length && (m === j || !list.includes(m)); m++)
        text += ` ${(infos[m] as LineInfo).line.text}`;
      const opening = (infos[j] as LineInfo).line.text.trim().replace(/^\S+\s/u, "");
      return YEAR.test(text) && SOURCE.test(text) && /[,.:;]/u.test(opening);
    });
    const entry = list.length >= 3 && dated.length * 2 > list.length;
    for (const j of list)
      if (entry || !bare.has(j)) Object.assign(infos[j] as LineInfo, { turnover, entry });
    if (entry) for (const j of list) initialsRunOn(infos, j, turnover);
  }
}

/**
 * W-2269: marks the entries of a list of references by author and year, which have no numbers. Their
 * first lines share one left edge and the other lines another, further in (a hanging indent). Three
 * or more lines at the first edge, most of which open with a surname, a comma and a name, and most
 * with a year and a source up to the next, are entries. Lines further out would be the numbered
 * entries of another list, whose second lines may open with a place or a publisher ("Berlin, …").
 * W-2322: two entries will do, as at the foot of a column, where each is such an entry. And first
 * lines may be indented instead: the last entry of such a run is left alone, as text below
 * the list stands at the edge of its other lines.
 */
function markAuthored(infos: LineInfo[], bodySize: number) {
  for (let from = 0; from < infos.length; from++) {
    const first = infos[from] as LineInfo;
    if (first.item || !AUTHORED.test(first.line.text)) continue;
    const others = infos.slice(from).filter((b) => !near(b.left, first.left));
    const turnover = others.find(
      (x) => others.filter((y) => near(x.left, y.left)).length * 2 > others.length,
    )?.left;
    if (turnover === undefined) continue;
    if (Math.abs(turnover - first.left) > TURNOVER_MAX_EM * bodySize) continue;
    const numbered = (b: LineInfo) => b.item !== undefined || /^\s*\p{Nd}+\s/u.test(b.line.text);
    if (turnover < first.left && others.some((b) => near(b.left, turnover) && numbered(b)))
      continue;
    const top = restAtEdge(infos, from, turnover) ?? from;
    const { entries, end } = authoredRun(infos, top, turnover);
    const most = (test: (text: string) => boolean) =>
      entries.filter((k, n) =>
        test(
          infos
            .slice(k, entries[n + 1] ?? end)
            .map((b) => b.line.text)
            .join(" "),
        ),
      ).length *
        2 >
      entries.length;
    if (entries.length < 2 || !most((t) => AUTHORED.test(t))) continue;
    if (!most((t) => YEAR.test(t) && SOURCE.test(t))) continue;
    // Indented first lines open with a name one and all: the second lines of a hanging list do not.
    const named = entries.every((k) => AUTHORED.test((infos[k] as LineInfo).line.text));
    if (turnover < first.left && !named) continue;
    const marked =
      turnover < first.left
        ? entries.slice(0, -1)
        : [...entriesAbove(infos, top, turnover), ...entries];
    for (const k of marked) {
      Object.assign(infos[k] as LineInfo, { turnover, entry: true });
      initialsRunOn(infos, k, turnover);
    }
    from = end - 1;
  }
}

/**
 * W-2269: the first lines of the entries from the line at `from` on, and the line after the last. The
 * text above or below the list may stand at the entries' edge too: a line there that opens with no
 * name, has no year and is followed by another at that edge is such text, and ends the run.
 */
function authoredRun(infos: LineInfo[], from: number, turnover: number) {
  const at = (infos[from] as LineInfo).left;
  const entries: number[] = [];
  let end = from;
  for (; end < infos.length; end++) {
    const b = infos[end] as LineInfo;
    if (near(b.left, turnover)) continue;
    if (!near(b.left, at) || b.item) break;
    if (end > from && restAtEdge(infos, end, turnover) !== undefined) continue;
    const next = infos[end + 1];
    const text = b.line.text;
    if (!AUTHORED.test(text) && !YEAR.test(text) && !(next && near(next.left, turnover))) break;
    entries.push(end);
  }
  return { entries, end };
}

/**
 * W-2382: line k stands at the entries' first edge and is the last line of the entry above it all the
 * same, set with no hang: that entry has its year and stops at a comma, and this line has no year and
 * no second line. A publisher and its place ("Routledge, London.") read like a name. The first line
 * of that entry.
 */
function restAtEdge(infos: LineInfo[], k: number, turnover: number): number | undefined {
  const [b, next] = [infos[k] as LineInfo, infos[k + 1]];
  if (!/,\s*$/u.test(infos[k - 1]?.line.text ?? "")) return undefined;
  if (YEAR.test(b.line.text) || (next && near(next.left, turnover))) return undefined;
  let top = k - 1;
  while (top > 0 && near((infos[top] as LineInfo).left, turnover)) top--;
  const dated = infos.slice(top, k).some((x) => YEAR.test(x.line.text));
  return dated && near((infos[top] as LineInfo).left, b.left) ? top : undefined;
}

/**
 * W-2366: the first lines of the same list's entries above the line at `from`, whose names are
 * written otherwise: a Korean, Chinese or Japanese list sets its own language's authors first, with
 * no comma and first name after the surname. Each stands at the entries' two edges and holds a year
 * and a source, and opens with no small letter. The topmost has a second line: the last line of a
 * text above may hold them too.
 */
function entriesAbove(infos: LineInfo[], from: number, turnover: number): number[] {
  const at = (infos[from] as LineInfo).left;
  const found: number[] = [];
  let text = "";
  for (let k = from - 1; k >= 0; k--) {
    const b = infos[k] as LineInfo;
    text = `${b.line.text} ${text}`;
    if (near(b.left, turnover) && !b.item) continue;
    if (!near(b.left, at) || b.item || !YEAR.test(text) || !SOURCE.test(text)) break;
    if (/^\P{L}*\p{Ll}/u.test(b.line.text)) break;
    found.unshift(k);
    text = "";
  }
  while (found.length && !near((infos[(found[0] as number) + 1] as LineInfo).left, turnover))
    found.shift();
  return found;
}

/**
 * W-2269: a line that opens with a surname, a comma and a first name or an initial, or with a surname
 * and bare initials before the next name or the year ("Bates D, Maechler M", "Comstock RE. 1977").
 */
export const AUTHORED =
  /^\p{Lu}[\p{L}'’‐-]+(?: [\p{L}'’‐-]+){0,2}(?:, \p{Lu}(?:\.|\p{Ll}+[\s,.])| \p{Lu}{1,3}(?:, \p{Lu}|\.? \(?(?:1[5-9]|20)\d\d))/u;

/**
 * W-2266: in the entry at line j, a line at the turnover that opens with a letter and a stop under
 * a line that ends no sentence goes on with a name ("… & Kolesnichenko," / "A. (2025). The …").
 */
function initialsRunOn(infos: LineInfo[], j: number, turnover: number) {
  for (let k = j + 1; k < infos.length; k++) {
    const b = infos[k] as LineInfo;
    if (!near(b.left, turnover)) return;
    if (/^\p{L}+\.$/u.test(b.item?.marker ?? "") && !(infos[k - 1] as LineInfo).ends)
      b.item = undefined;
  }
}

/**
 * W-2266: the lines that open with a bare number ("25 Mikulić, J., …") one more or one less than
 * the bare number of the nearest such line at the same left.
 */
function bareSeries(infos: LineInfo[]): Set<number> {
  const found = new Set<number>();
  const last: Array<{ left: number; k: number; n: number }> = [];
  for (const [k, info] of infos.entries()) {
    const n = info.item ? undefined : bareNumber(info.line.text);
    if (n === undefined) continue;
    const at = last.find((l) => near(l.left, info.left));
    if (at?.n === n - 1) found.add(at.k).add(k);
    if (at) Object.assign(at, { k, n });
    else last.push({ left: info.left, k, n });
  }
  return found;
}

/**
 * W-2185: line k stands at the hanging indent of the item at `start` and goes on with it: the line
 * above had no room for its first word, or the item is an entry (W-2186). After a short line a line
 * there is another thing: the paragraph under a title, an example's gloss, a book's authors.
 */
function atTurnover(infos: LineInfo[], start: number, k: number, frame: Frame): boolean {
  const first = infos[start] as LineInfo;
  const a = infos[k - 1] as LineInfo;
  const b = infos[k] as LineInfo;
  if (first.turnover === undefined || b.item || DOTTED.test(b.line.text)) return false;
  if (ownLine(first, a, b)) return false;
  if (!near(b.left, first.turnover)) return false;
  return first.entry === true || !hadRoom(a.line, b.line, frameAt(frame, a));
}
/**
 * W-2264: line `b` under line `a` is no turnover of the numbered item `first`: both end in a
 * piece set apart (the page number of a contents entry, a line of the column beside the list), so
 * each is a line of its own, or `b` opens with a deeper number of the item ("2.1" under "2.").
 */
function ownLine(first: LineInfo, a: LineInfo, b: LineInfo): boolean {
  if (a.parted && b.parted) return true;
  const number = /\d+/.exec(first.item?.marker ?? "")?.[0];
  const deeper = /^\s*(\d+)\.\d+(?:\.\d+)*\.?\s/u.exec(b.line.text)?.[1];
  return number !== undefined && deeper === number;
}
/**
 * W-2264: marks the lines whose last piece, after a gap of an em or more, starts or ends where
 * that of PARTED_MIN lines does. The gap after an item's own number does not count, and the wide
 * spaces of a justified line fall where they like.
 */
function markParted(infos: LineInfo[]) {
  const pieces = infos.map((info) => {
    const runs = info.line.runs;
    const label = info.item && !/\s\S/u.test(runs[0]?.text.trim() ?? "") ? 1 : 0;
    for (let i = runs.length - 1; i > label; i--) {
      const [prev, run] = [runs[i - 1] as LineRun, runs[i] as LineRun];
      if (run.x - (prev.x + prev.width) < info.line.size) continue;
      const last = runs.at(-1) as LineRun;
      return [run.x, last.x + last.width] as const;
    }
    return undefined;
  });
  for (const [k, p] of pieces.entries()) {
    if (!p) continue;
    const shared = (e: 0 | 1) => pieces.filter((q) => q && near(p[e], q[e])).length;
    // Lines of running text end at one edge too: there the piece is short, a number.
    const end = shared(1) >= PARTED_MIN && p[1] - p[0] <= 3 * (infos[k] as LineInfo).line.size;
    if (shared(0) >= PARTED_MIN || end) (infos[k] as LineInfo).parted = true;
  }
}
/** W-2264: the lines, at least, that share the edge of what stands apart. */
const PARTED_MIN = 3;
/** W-2185: a line that opens with a dot of its own ("·Kim, Lee, eds."), under a book's title. */
const DOTTED = /^\s*[·・‧•]/u;
/** W-2185: how far in from its number an item's second line may stand, × the body size. */
export const TURNOVER_MAX_EM = 4;
/** W-2186: what a source has besides its year: numbered paragraphs of a report have years too. */
const SOURCE = /\d[-–]\d|https?:|\bdoi\b|\bet al\b|\bpp?\.\s?\d|\d\s?\(\d+\)|\bvol\./iu;
/** W-2186: a year, as an entry gives it. */
export const YEAR = /(?<!\p{N})(?:1[5-9]|20)\d\d(?!\p{N})/u;

/**
 * W-2187: L1 is a line of a list of authors (two names with initials or more, or one after an
 * item's number) that stops at a comma or an "and", and L2 opens with the initials and the name
 * of the next: "… T. L. Dowling," / "R. K. Shriver, …". The initials are no list marker, and the
 * room left on L1 says nothing: a name is not parted from its initials. Names set one to a line
 * have one on L1.
 */
export function namesRunOn(a: LineInfo, b: LineInfo): boolean {
  if (sizeChange(a.line.size, b.line.size)) return false;
  const text = a.line.text.trimEnd();
  if (!/(?:,|[,\s](?:and|&))$/u.test(text) || !NAME_AT_START.test(b.line.text.trimStart()))
    return false;
  return (text.match(NAMES)?.length ?? 0) >= (a.item?.family === "digit" ? 1 : 2);
}
/** W-2187: most lines of the segment run on so: a long list of authors, not a poem. */
function authorLines(segment: LineInfo[]): boolean {
  const on = segment.filter((b, k) => k > 0 && namesRunOn(segment[k - 1] as LineInfo, b)).length;
  return on * 2 > segment.length - 1;
}
const NAME = "(?:\\p{Lu}\\p{Ll}?\\.[\\s-]?)+(?:\\p{Ll}{1,3}\\s){0,2}\\p{Lu}[\\p{L}\\p{M}’'-]+";
const NAMES = new RegExp(`(?<!\\p{L})${NAME}`, "gu");
const NAME_AT_START = new RegExp(`^${NAME}(?=,|\\s(?:and|&)\\s|\\s*$)`, "u");

const near = (a: number, b: number | undefined, tol = SAME_LEFT_TOL) =>
  b !== undefined && Math.abs(a - b) <= tol;

/** Expected baseline step for two lines, scaled for lines larger than the body. */
function expectedStep(a: Line, b: Line, stats: BookStats): number {
  const scale = Math.max(1, Math.max(a.size, b.size) / stats.bodySize);
  return stats.linePitch * scale;
}

/** W-36 (a): a gap above L2. */
function gapAbove(
  l1: Line,
  l2: Line,
  stats: BookStats,
  midSentence = false,
  wrapped = false,
): boolean {
  const step = l2.baseline - l1.baseline;
  const lp = expectedStep(l1, l2, stats);
  const pp = (stats.paraPitch * lp) / stats.linePitch;
  const mid = (lp + pp) / 2;
  // W-36 (a) (changed in WP-J): a step inside a sentence (L1 ends no sentence, L2 starts in
  // lower case) that stays under the midpoint of LP and the book's paragraph pitch PP is a
  // line step: it is nearer the line pitch than the paragraph spacing (a printed web page
  // grows the line box of a line holding an inline element; a word processor grows the step
  // above and below a line holding a subscript or a maths glyph). When L1 also wrapped (had no
  // room for L2's first word), the step is a line step up to PP itself.
  // W-36 (a) (changed in WP-M): inside a sentence, the step is measured less the room the
  // lines' own tall ink took: how far L2's ink reaches over its baseline past L1's, and L1's
  // under its baseline past L2's. TeX opens the step around a line holding an integral with
  // limits ("λ ∫₀ᵈ cosh(ϕ)dx"); the gap between the lines' ink stays a line gap.
  let inked = step;
  if (midSentence) {
    const { over, under } = inkReach(l1, l2);
    inked = step - Math.max(0, over) - Math.max(0, under);
  }
  if (midSentence && pp > (1 + LINE_STEP_TOL) * lp) return inked > (wrapped ? pp : mid);
  if (inked > (1 + LINE_STEP_TOL) * lp) return true;
  return stats.spaced && inked > mid;
}

/**
 * W-1384: either line's ink reaches past the other's by more than `TALL_INK_EM` × its size,
 * over its baseline (L2) or under it (L1): the step between them was opened for it.
 */
function tallInk(l1: Line, l2: Line): boolean {
  const { over, under } = inkReach(l1, l2);
  return Math.max(over, under) > TALL_INK_EM * Math.min(l1.size, l2.size);
}
const TALL_INK_EM = 0.2;

/**
 * W-36 (a) (WP-M), W-1382: how far L2's ink reaches over its baseline past a plain line's, and
 * L1's under its baseline. A plain line's reach is that of the line's own letters at its size
 * (no script, no hanging sign, no stacked terms); with none, the other line's reach stands in
 * (WP-M's measure). Measured on each line's own letters, a step between two lines both tall
 * with maths (a fraction under L1's baseline, another over L2's) loses both reaches.
 */
function inkReach(l1: Line, l2: Line): { over: number; under: number } {
  const p1 = plainReach(l1);
  const p2 = plainReach(l2);
  const over = l2.baseline - topOf(l2) - (p2?.over ?? l1.baseline - topOf(l1));
  const under = bottomOf(l1) - l1.baseline - (p1?.under ?? bottomOf(l2) - l2.baseline);
  return { over, under };
}

function plainReach(l: Line): { over: number; under: number } | undefined {
  let over = Number.NEGATIVE_INFINITY;
  let under = Number.NEGATIVE_INFINITY;
  for (const r of l.runs) {
    if (r.script || r.ink || hangs(r) || Math.abs(r.size - l.size) > SAME_SIZE_TOL * l.size)
      continue;
    if (Math.abs(r.baseline - l.baseline) > 0.1 * l.size || !/\p{L}/u.test(r.text)) continue;
    over = Math.max(over, r.baseline - r.y);
    under = Math.max(under, r.y + r.height - r.baseline);
  }
  return Number.isFinite(over) ? { over, under } : undefined;
}

/** W-1382 (new in WP-DS): a line's ink reaches as far as its fractions' terms do. */
const topOf = (l: Line) => Math.min(l.box.y, ...l.runs.map((r) => r.ink?.top ?? r.y));
const bottomOf = (l: Line) =>
  Math.max(l.box.y + l.box.height, ...l.runs.map((r) => r.ink?.bottom ?? r.y + r.height));

/** W-1359: a line ending on a relation or operator sign, which ends no sentence. */
const OPEN_RELATION_END = /\s[=<>≤≥≈≠≡+−×]\s*$/u;

function sizeChange(a: number, b: number): boolean {
  return Math.abs(a - b) >= SIZE_CHANGE_RATIO * Math.min(a, b);
}

/** A line whose gaps to both edges match (W-39 centred, per line). */
function centredLine(info: LineInfo, frame: Frame): boolean {
  const lg = info.line.box.x - frame.left;
  const rg = frame.right - info.right;
  return Math.abs(lg - rg) <= Math.max(CENTER_TOL * Math.max(lg, rg), frame.edgeTol);
}

/** Heading-styled: larger than body, or all bold in a book whose body is not (for W-44). */
function headingStyled(info: LineInfo, stats: BookStats): boolean {
  return info.line.size >= HEADING_SIZE_RATIO * stats.bodySize || info.bold;
}

/**
 * W-36 (c) guard (WP-J): a bold paragraph whose line holds a word in another face (an italic
 * "n", a symbol font's "¼", a regular "et al."), or a bold lead sentence that runs on into
 * regular text, is not "entirely bold" on every line, yet reads on in the same weight. The
 * bold change does not break when L1 ends no sentence, L2 starts in lower case, and the last
 * word of L1 and the first of L2 are set in the same weight.
 * W-2110: nor when L1 had no room and ends in a word, and L2 opens with a number of four digits
 * or more in L1's weight ("opened after" / "**1983.** You must"): a year or an amount in the
 * sentence, which no list counts up to.
 * W-2374: nor when L1 had no room and ends in a comma, and L2 is the end of the sentence in L1's
 * weight ("See also **Span**, and **Line (Design),**" / "**Chord.**"): a reference in bold.
 */
function sameWeightAtJoin(first: LineInfo, a: LineInfo, b: LineInfo, noRoom: boolean): boolean {
  const runsOn =
    /\p{L}\s*$/u.test(a.line.text) && /^\d{4,}(?!\p{L})/u.test(b.line.text.trimStart());
  const endsList =
    !first.bold &&
    /\p{L}[\p{Pe}”’]*,\s*$/u.test(a.line.text) &&
    /^[^.,:;]+\.$/u.test(b.line.text.trim());
  if (!a.ends && noRoom && (runsOn || endsList)) {
    const [end, start] = [visible(a.line).at(-1), visible(b.line)[0]];
    if (end && start && boldRun(end) === boldRun(start)) return true;
  }
  if (a.ends || !/^\p{Ll}/u.test(b.line.text.trimStart())) return false;
  const lettered = (l: Line) => l.runs.filter((r) => /\p{L}/u.test(r.text));
  const end = lettered(a.line).at(-1);
  const start = lettered(b.line)[0];
  if (!end || !start) return false;
  return boldRun(end) === boldRun(start);
}

/**
 * W-2160: L2 hangs under the text of a bold item whose bullet alone is regular (the bullet comes
 * from another font, a symbol's or a typewriter's): the weight has not changed.
 */
function boldButBullet(first: LineInfo, b: LineInfo): boolean {
  if (first.bold || !b.bold || b.item || first.item?.family !== "bullet") return false;
  if (!near(b.left, first.item.hangingIndent, hangTol(b.line))) return false;
  const [mark, ...text] = visible(first.line);
  return mark?.text.trim() === first.item.marker && text.length > 0 && text.every(boldRun);
}

const boldRun = (r: Line["runs"][number]) => r.style.bold || !!r.fakeBold;

/** W-1335: most words in a run-in head ("Proposition 4.2 (Bounds)." is four). */
const RUN_IN_WORDS = 4;

/**
 * W-1335 (WP-DQ): the line opens with a bold run-in head: one to RUN_IN_WORDS bold words, the
 * first a capitalised word, ending in a full stop or colon, then regular text on the line.
 */
export function runInHead(line: Line): boolean {
  const runs = visible(line);
  const bold = (r: Line["runs"][number]) => r.style.bold || !!r.fakeBold;
  let n = 0;
  while (n < runs.length && bold(runs[n] as Line["runs"][number])) n++;
  if (n === 0 || n === runs.length) return false;
  const head = runs
    .slice(0, n)
    .map((r) => r.text)
    .join(" ")
    .trim();
  const words = head.split(/\s+/);
  return (
    words.length <= RUN_IN_WORDS &&
    /^\p{Lu}\p{Ll}+/u.test(head) &&
    /[.:]$/.test(head) &&
    /\p{L}/u.test(
      runs
        .slice(n)
        .map((r) => r.text)
        .join(""),
    )
  );
}

// W-36(c): a numbered Chinese heading can be just below heading size.
// Its larger type inflates the expected step, masking a real paragraph gap.
export const HAN_SECTION = /^（[一二三四五六七八九十百]+）\s*\p{Script=Han}/u;

/** The hard signal that starts a new segment at line k, or undefined to continue. */
function boundarySignal(
  infos: LineInfo[],
  k: number,
  frame: Frame,
  stats: RegionStats,
  segStart?: number,
): string | undefined {
  const a = infos[k - 1] as LineInfo;
  const b = infos[k] as LineInfo;
  const first = infos[segStart ?? k - 1] as LineInfo;
  // W-2118: an entry whose number had a column of its own starts at the number, and its lines
  // stand under its text, not at a paragraph's indent.
  if (b.line.entry) return "d";
  // (a) gap
  // W-1359 (new in WP-DR): so does a line ending on a relation or operator sign ("E[L(f̂)] ="),
  // whatever L2 starts with: the expression goes on in L2 ("L(f̂) + O(P⁻¹) as …").
  const noRoom = !hadRoom(a.line, b.line, frameAt(frame, a));
  // W-1384 (new in WP-DS): and so does a line that ran out of room, ending no sentence, when
  // the lines hold tall ink (a fraction, a sum's limits): the step is wide because of it, and
  // L2 opens with maths or a name ("… when the right hand side" / "(cK(x,x)‖y‖)/P is small").
  const inSentence =
    !a.ends &&
    (/^\p{Ll}/u.test(b.line.text.trimStart()) ||
      OPEN_RELATION_END.test(a.line.text) ||
      (noRoom && tallInk(a.line, b.line)));
  const wrapped = inSentence && noRoom;
  if (gapAbove(a.line, b.line, gapStats(a, b, noRoom, frame, stats), inSentence, wrapped))
    return "a";
  // W-81 (changed in paper round): a float's caption (W-114) is a paragraph of its own.
  if (a.line.caption !== b.line.caption) return "a";
  // W-2364: so is a small heading that S5 kept: the text beside it is read as it was without it.
  if (a.line.returned !== b.line.returned) return "a";
  // (c) size, bold or mono change against the paragraph.
  // W-2186: an entry of a list of references may set its journal, or its authors, in another weight.
  const inEntry = segStart !== undefined && entryRunsOn(infos, k, segStart);
  if (
    sizeChange(first.line.size, b.line.size) ||
    (first.bold !== b.bold &&
      !inEntry &&
      !sameWeightAtJoin(first, a, b, noRoom) &&
      !boldButBullet(first, b) &&
      // W-806 (WP-AN): nor where the sentence wraps (L1 had no room, ends no sentence, L2 goes
      // on in lower case, one size): an emphasis in bold that starts a line ("… réside
      // plutôt dans" / "**les retards du système …**") is no new paragraph.
      !(wrapped && !sizeChange(a.line.size, b.line.size)) &&
      // Once the paragraph has taken a line in L2's weight (by the guards above), the change
      // is behind it: "**60 Quadratmeter**" / "misst das Büro der" / "Bundestagspräsi-".
      !(a !== first && a.bold === b.bold)) ||
    first.mono !== b.mono
  )
    return "c";
  // W-1335 (WP-DQ): a bold run-in head ("Lemma C.2.", "Definition 3:", "Remark.") opening a
  // line after one that ended a sentence starts a paragraph, though the line before was full
  // (its last word set it out to the margin) and the text after the head is regular.
  if (a.ends && !b.bold && !first.bold && !inEntry && runInHead(b.line)) return "c";
  // W-36(c) (changed in X4 round): a paragraph in heading-sized type (a numbered section title
  // only a little larger than the body) ends where body-sized type starts, even when the change
  // is below SIZE_CHANGE_RATIO and the title ran too close to the edge to have had room.
  const B = stats.bodySize;
  if (
    first.line.size >= HEADING_SIZE_RATIO * B &&
    a.line.size >= HEADING_SIZE_RATIO * B &&
    b.line.size < first.line.size / HEADING_SIZE_RATIO &&
    Math.abs(b.line.size - B) <= SAME_SIZE_TOL * B
  )
    return "c";
  // S7 bins the line pitch to half points. A change of one bin may
  // otherwise hide the gap either side of a numbered section.
  if (
    b.line.baseline - a.line.baseline + HAN_PITCH_BIN_PT >
    (1 + LINE_STEP_TOL) * expectedStep(a.line, b.line, stats)
  ) {
    const body = (l: Line) => Math.abs(l.size - B) <= SAME_SIZE_TOL * B;
    const section = (l: Line) =>
      l.size > (1 + SAME_SIZE_TOL) * B && HAN_SECTION.test(l.text.trimStart());
    if (a.ends && body(a.line) && section(b.line)) return "c";
    if (
      body(b.line) &&
      /^\d+[.、]\s*\p{Script=Han}/u.test(b.line.text.trimStart()) &&
      a.line.size === first.line.size &&
      section(first.line)
    )
      return "c";
    // A short numbered subheading sits at the margin, the body indents.
    if (
      a === first &&
      spareRoom(a.line, frameAt(frame, a)) >= B &&
      body(a.line) &&
      body(b.line) &&
      b.left - a.left >= B &&
      /^\d+[.、]\s*\p{Script=Han}+$/u.test(a.line.text.trim()) &&
      /\p{Script=Han}/u.test(b.line.text)
    )
      return "a";
  }
  // W-2266: the next entry of a list of references numbered with no stop.
  if (b.entry && !b.item) return "d";
  // (d) a new list item, scene-break symbol or contents entry.
  // W-62 guard (changed in paper round): a number after a full line that does not end a
  // sentence continues it ("…(Touvron et al.," / "2023) do not…"); no item starts mid-sentence.
  const midSentence =
    b.item !== undefined &&
    b.item.family !== "bullet" &&
    !a.ends &&
    !hadRoom(a.line, b.line, frameAt(frame, a));
  if (b.item && !midSentence && !numberedParagraph(infos, k, frame)) return "d";
  if (b.speech) return "d";
  if (a.scene || b.scene || a.contents || b.contents) return "d";
  // W-620 (WP-AE): the next item of a series ("d." after "c.", "Zeile 8:" after "Zeile 7:")
  // starts a paragraph whatever the measure says of the line above.
  if (seriesNext(infos, k)) return "d";
  if (numberedIndentNext(infos, k)) return "d";
  // (b) indent, unless the previous line is a list item whose hanging indent sits there.
  const hanging = itemOf(infos, k - 1, segStart);
  if (
    near(b.left, frame.indent) &&
    // W-38/W-36 (changed in paper round): an inset block (an abstract set in from both sides)
    // has every line at the indent; L2 there continues an L1 there that ended no sentence.
    !(near(a.left, frame.indent) && !a.ends) &&
    !near(b.left, hanging?.hangingIndent, hangTol(b.line)) &&
    !(first.line.entry && near(b.left, first.line.runs[1]?.x, hangTol(b.line))) &&
    !(hanging && atTurnover(infos, segStart ?? k - 1, k, frame)) &&
    !inEntry &&
    !hangingIndent(infos, k, frame)
  )
    return "b";
  return undefined;
}

/**
 * W-36 (b) guard (changed in paper round): a block set with a hanging indent, such as an
 * unnumbered reference ("Yanai Elazar, … Abhi-" / "  lasha Ravichander, …"), puts its
 * second and later lines at the indent. L2 continues L1 there when L1 ran full without ending
 * a sentence (no paragraph ends so), when L1 is in small type and had no room for L2's first
 * word, or when L1 sits at the margin, L2 ran full and the line
 * after it is indented too (a first-line indent never indents two lines running, bar a
 * one-line paragraph, which has room).
 */
function hangingIndent(infos: LineInfo[], k: number, frame: Frame): boolean {
  const a = infos[k - 1] as LineInfo;
  const b = infos[k] as LineInfo;
  const c = infos[k + 1];
  // "Ran full": reached the right edge, as justified text does (not just short of room for
  // the next word, which a long verse line before an indented one can be).
  const full = (l: Line) => spareRoom(l, frame) <= frame.edgeTol;
  if (!a.ends && full(a.line)) return true;
  // In small type (a bibliography), L1 need not run full: no room and no sentence end will do.
  // Body-size verse in a narrow region looks the same, so not there.
  const small = a.line.size < 0.95 * frame.bodySize;
  if (small && !a.ends && !hadRoom(a.line, b.line, frame)) return true;
  if (near(a.left, frame.indent) || !near(a.left, frame.left)) return false;
  return !!c && near(c.left, b.left) && full(b.line);
}

const hangTol = (l: Line) => Math.max(SAME_LEFT_TOL, HANGING_INDENT_TOL * l.size);

/**
 * W-620 (WP-AE): a series marker at a line's start: an optional capitalised word ("Zeile",
 * "Step"), then a number of up to three digits, a letter or a roman numeral, closed by ".", ")"
 * or ":" (or wrapped in brackets), and a space. Its values: the number; the letter's place in
 * the alphabet; the roman numeral's value (a single "i", "v", "x" is either).
 */
const SERIES_MARKER =
  /^(?:(\p{Lu}\p{Ll}+)\s+)?([([]?)(\d{1,3}|[A-Za-z]|[ivxlcdm]{2,6}|[IVXLCDM]{2,6})([.):\]])(?=\s)/u;
interface SeriesMarker {
  shape: string;
  values: Array<[string, number]>;
}
export function seriesMarker(text: string): SeriesMarker | undefined {
  const m = SERIES_MARKER.exec(text.trimStart());
  if (!m) return undefined;
  const [, word = "", open = "", token = "", close = ""] = m;
  if ((open === "(" && close !== ")") || (open === "[" && close !== "]")) return undefined;
  if (!open && close === "]") return undefined;
  const values: Array<[string, number]> = [];
  if (/^\d+$/.test(token)) values.push(["n", Number(token)]);
  else {
    const lower = token === token.toLowerCase();
    if (token.length === 1)
      values.push([lower ? "a" : "A", token.toLowerCase().charCodeAt(0) - 96]);
    if (ROMAN.test(token)) values.push([lower ? "i" : "I", romanValue(token)]);
  }
  if (!values.length) return undefined;
  return { shape: `${word}|${open}|${close}`, values };
}

function romanValue(token: string): number {
  const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  const ds = [...token.toLowerCase()].map((c) => v[c] ?? 0);
  return ds.reduce((s, d, i) => s + ((ds[i + 1] ?? 0) > d ? -d : d), 0);
}

/** W-620: `b` carries the marker that follows `a`'s in one counting (same word and brackets). */
export function followsInSeries(a: SeriesMarker, b: SeriesMarker): boolean {
  return (
    a.shape === b.shape &&
    a.values.some(([kind, n]) => b.values.some(([k2, n2]) => k2 === kind && n2 === n + 1))
  );
}

/**
 * W-620 (WP-AE): line k opens the next item of a series. Walking back over the lines set
 * further in than line k (the previous item's turnover lines), the first line at k's left
 * carries the marker before k's: "c." then "d.", "Zeile 7:" then "Zeile 8:", "ii." then
 * "iii.". Both markers sit at one left, and the lines between them are indented under the
 * first: a list set one item per line, which no wrapped sentence is.
 */
function seriesNext(infos: LineInfo[], k: number): boolean {
  const b = infos[k] as LineInfo;
  const mb = seriesMarker(b.line.text);
  if (!mb) return false;
  for (let j = k - 1; j >= 0; j--) {
    const a = infos[j] as LineInfo;
    if (a.left > b.left + SAME_LEFT_TOL) continue;
    if (!near(a.left, b.left)) return false;
    const ma = seriesMarker(a.line.text);
    return !!ma && followsInSeries(ma, mb);
  }
  return false;
}

/**
 * W-2099 (new in WP-HT): line k opens the next of a run of paragraphs numbered "2.3.", "2.4.": the
 * last line above that starts as far in opens with the number before its own, and the lines between
 * them start further out, as the rest of a paragraph with a first-line indent does. The number says
 * it where the indent is not measured and the line above has no full stop, as in Thai.
 */
function numberedIndentNext(infos: LineInfo[], k: number): boolean {
  const b = infos[k] as LineInfo;
  const nb = SECTION_NUMBER.exec(b.line.text)?.[0];
  if (!nb || !((infos[k - 1] as LineInfo).left < b.left - SAME_LEFT_TOL)) return false;
  for (let j = k - 2; j >= 0; j--) {
    const a = infos[j] as LineInfo;
    if (a.left < b.left - SAME_LEFT_TOL) continue;
    if (!near(a.left, b.left)) return false;
    const na = SECTION_NUMBER.exec(a.line.text)?.[0];
    return !!na && nextSection(na, nb);
  }
  return false;
}

/** W-2099: "2.4." comes right after "2.3.": as many levels, the last one more. */
function nextSection(a: string, b: string): boolean {
  const [x, y] = [a, b].map((t) => (t.match(/\d+/g) ?? []).map(Number)) as [number[], number[]];
  return (
    x.length === y.length && x.every((n, i) => (i < x.length - 1 ? n === y[i] : n + 1 === y[i]))
  );
}

/**
 * W-801 (WP-AN): endnotes numbered with no stop ("136 Ahdoot, …" / "137 Climate-…") set with
 * a hanging indent. Inside a prose segment, L2 opens a new item when it starts with a bare
 * number one more than the bare number that opened the item above, at one left, with that
 * item's turnover lines set further in. Without a turnover the pair could be two rows of
 * figures; a soft break, so the segment (and its verse test) stays as it was.
 */
function bareSeriesNext(seg: LineInfo[], k: number): boolean {
  const b = seg[k] as LineInfo;
  const nb = bareNumber(b.line.text);
  if (nb === undefined) return false;
  let turnovers = 0;
  for (let j = k - 1; j >= 0; j--) {
    const a = seg[j] as LineInfo;
    if (a.left > b.left + SAME_LEFT_TOL) {
      turnovers++;
      continue;
    }
    if (!near(a.left, b.left)) return false;
    return turnovers > 0 && bareNumber(a.line.text) === nb - 1;
  }
  return false;
}

/** W-801: a bare number of one to four digits opening the line, then a space and no digit. */
function bareNumber(text: string): number | undefined {
  const m = /^(\d{1,4}) +[^\s\d]/u.exec(text.trimStart());
  return m ? Number(m[1]) : undefined;
}

function itemOf(infos: LineInfo[], k: number, segStart?: number): ItemMarker | undefined {
  const s = segStart ?? k;
  const head = infos[s];
  return head?.item;
}

/**
 * Our guard for W-62: "1. Moral philosophy…" set as a full line whose next line returns to
 * the margin is a numbered paragraph, not a list item (the continuation is not at the hanging
 * indent, W-63).
 */
function numberedParagraph(infos: LineInfo[], k: number, frame: Frame): boolean {
  const b = infos[k] as LineInfo;
  const next = infos[k + 1];
  if (!b.item || !next || b.item.family === "bullet") return false;
  if (hadRoom(b.line, next.line, frame)) return false;
  return next.left < b.item.hangingIndent - hangTol(next.line) && near(next.left, frame.left);
}

/** W-1902: the item at line i goes on at a left that is neither its marker's nor its text's. */
function itemWrapsAtNewLeft(infos: LineInfo[], i: number, frame: Frame): boolean {
  const a = infos[i] as LineInfo;
  const b = infos[i + 1] as LineInfo;
  const item = a.item && !numberedParagraph(infos, i, frame) ? a.item : undefined;
  if (!item || [a.left, item.hangingIndent].some((x) => near(b.left, x, hangTol(b.line))))
    return false;
  return itemWrapsOnto(infos, i, i + 1, item, frame);
}

/** The end (exclusive) of the segment that starts at line i. */
function segmentEnd(
  infos: LineInfo[],
  i: number,
  frame: Frame,
  stats: RegionStats,
  bodyMono: boolean,
): number {
  const first = infos[i] as LineInfo;
  if (first.markedEnd !== undefined) return first.markedEnd;
  const lefts: number[] = [first.left];
  const item = first.item && !numberedParagraph(infos, i, frame) ? first.item : undefined;
  if (item) lefts.push(item.hangingIndent);
  let k = i + 1;
  for (; k < infos.length; k++) {
    const a = infos[k - 1] as LineInfo;
    const b = infos[k] as LineInfo;
    if (b.markedEnd !== undefined) break;
    if (!bodyMono && b.mono && infos[k + 1]?.mono) break;
    if (boundarySignal(infos, k, frame, stats, i)) break;
    const tol = item ? hangTol(b.line) : SAME_LEFT_TOL;
    if (lefts.some((x) => near(b.left, x, tol))) continue;
    if (item && atTurnover(infos, i, k, frame)) {
      lefts.push(b.left);
      continue;
    }
    if (underRow(a, b, stats)) continue;
    // W-2138 (new in WP-HC): a centred formula (a relation between spaces, or ":=") over a line
    // back at the margin is a display and the text under it: the sentence goes on there
    // ("…, (3)" / "where F is …"), but in a paragraph of its own: the display is not text
    // wrapped onto the margin (W-740), nor its first line a second left (h). (Changed in
    // WP-HC fix) The display stands clear of the measure, two ems in on each side: a
    // paragraph's indented first line, or a full line, that holds a relation is centred within
    // the tolerance but is text, and its sentence runs on under it.
    if (
      !item &&
      displayInset(a, frame) &&
      centredLine(a, frame) &&
      CENTRED_FORMULA.test(a.line.text) &&
      near(b.left, frame.left)
    )
      break;
    // W-1383 (new in WP-DS): a line set a hair in from a left of the segment (TeX puts a null
    // delimiter's space, 1.2 pt, before a fraction opening the line) after a line that ran
    // out of room ending no sentence goes on: a paragraph's indent is an em or more.
    if (
      !a.ends &&
      !b.item &&
      !hadRoom(a.line, b.line, frameAt(frame, a)) &&
      lefts.some((x) => b.left > x && near(b.left, x, tol + NUDGE_EM * b.line.size))
    )
      continue;
    // W-740 (WP-AK): a sentence that wraps onto a new left goes on.
    if (wrapsOnto(a, b) || namesRunOn(a, b) || itemWrapsOnto(infos, i, k, item, frame)) {
      lefts.push(b.left);
      continue;
    }
    // W-44 and centred blocks: a wrapped line of a centred or heading-styled block continues
    // when it would not have fitted on the line above.
    const wrapped =
      !hadRoom(a.line, b.line, frame) &&
      centredLine(b, frame) &&
      (centredLine(a, frame) || headingStyled(a, stats));
    if (wrapped || flushRightWrap(a, b, frame, k - 2 >= i ? infos[k - 2] : undefined)) {
      lefts.push(b.left);
      continue;
    }
    // W-2086 (new in WP-HR): a bullet at the first-line indent whose sentence goes back to the
    // margin is an item set as a paragraph, and the lines at the margin are the rest of it.
    // A capital there may open the paragraph under a short item with no full stop.
    if (
      k === i + 1 &&
      item?.family === "bullet" &&
      !b.item &&
      !a.ends &&
      !/^\P{L}*\p{Lu}/u.test(b.line.text) &&
      !LETTER_BULLET.test(b.line.text) &&
      first.left > frame.left + SAME_LEFT_TOL &&
      near(b.left, frame.left) &&
      !hadRoom(a.line, b.line, frameAt(frame, a))
    ) {
      lefts.push(b.left);
      continue;
    }
    // (h) shape: a second left may be set by the segment's second line only (alternating
    // verse indents, an indented first line followed by margin lines).
    if (k === i + 1 && !item && lefts.length === 1) {
      lefts.push(b.left);
      continue;
    }
    break;
  }
  return k;
}

/** W-1383: how much further in than a left of its segment a wrapped line may start, × its size. */
const NUDGE_EM = 0.25;

/**
 * W-1902: "o Text": the hollow bullet of the level below, typed as a letter ("o" is a word in some
 * languages, but then a small letter follows it nearly always).
 */
const LETTER_BULLET = /^\s*o\s+(?!\p{Ll})/u;

/** W-740: marks that end a sentence or a clause before a new start (not a dash). */
const STRONG_END = /[.!?…:;。．！？；：」』।॥؟؛۔]$/u;

/**
 * W-740 (WP-AK): text set round an inset changes its left edge mid-paragraph: the lines beside
 * a drop cap drawn as a picture, a pull quote or a photo set into the column start further in
 * (or further out once past it), and a centred pull quote moves its left on every line. A new
 * left that is not the segment's second line used to end the segment, cutting the sentence.
 * L2 goes on L1's paragraph when L1 ends in neither a stop nor a colon (a dash may close an
 * aside mid-sentence) and L2 starts in lower case at the same size, with no list marker.
 */
function wrapsOnto(a: LineInfo, b: LineInfo): boolean {
  if (b.item || a.item || a.scene || b.scene || a.contents || b.contents) return false;
  if (sizeChange(a.line.size, b.line.size)) return false;
  const end = textWithoutTrailingSup(a.line).replace(CLOSERS, "");
  return !STRONG_END.test(end) && /^\p{Ll}/u.test(b.line.text.trimStart());
}

/**
 * W-1902: a list item whose second line starts neither under its marker nor under its text: the
 * marker stands at the first-line indent and the text returns to the margin, or the text wraps a
 * little further in than it starts. L2 goes on the item when W-740's test holds for the two lines.
 */
function itemWrapsOnto(
  infos: LineInfo[],
  i: number,
  k: number,
  item: ItemMarker | undefined,
  frame: Frame,
): boolean {
  if (!item || k !== i + 1) return false;
  const a = infos[i] as LineInfo;
  const b = infos[k] as LineInfo;
  if (!wrapsOnto({ ...a, item: undefined }, b)) return false;
  // L1 stops in a word, a comma or a hyphen: not in a number (an index entry) or a bracket.
  if (!/[\p{L}\p{M},-]$/u.test(textWithoutTrailingSup(a.line))) return false;
  if (isGloss(a.line) || isGloss(b.line)) return false;
  if (LETTER_BULLET.test(b.line.text)) return false;
  // Far to the right of the item stands a formula or another cell, not its second line.
  if (b.left - a.left > ITEM_HANG_MAX_EM * a.line.size) return false;
  // "(13) …": a linguist's numbered example, whose lines (the words, their gloss) are its own.
  if (/^\s*\(\d/u.test(a.line.text)) return false;
  // L1 ran to the measure of the lines after it: a head over its text ("III. RESULTS") did not.
  let j = k;
  while (j + 1 < infos.length && !infos[j + 1]?.item) j++;
  const right = Math.max(...infos.slice(i, j + 1).map((l) => l.right));
  if (hadRoom(a.line, b.line, { ...frame, right: Math.min(right, frame.right) })) return false;
  return true;
}

/**
 * W-383 (WP-R2): a block set flush right and ragged left (a timeline entry, a caption beside
 * a picture on its left) varies its left edge on every line, so each new left started a
 * paragraph and split its sentences. In a region that is not justified, L2 goes on L1's
 * paragraph when both end at the same right edge, L1 starts in from the region's left (it is
 * ragged, not a full line; the block's longest line may sit at the region's left when the
 * line before it in the segment is ragged and flush right too) and L1 ends no sentence.
 */
function flushRightWrap(
  a: LineInfo,
  b: LineInfo,
  frame: Frame,
  before: LineInfo | undefined,
): boolean {
  const ragged = (l: LineInfo) => !near(l.left, frame.left, frame.edgeTol);
  return (
    !frame.justified &&
    near(a.right, b.right) &&
    (ragged(a) || (!!before && ragged(before) && near(before.right, a.right) && !before.ends)) &&
    !a.ends &&
    !a.item &&
    !b.item
  );
}

/**
 * W-36 (h) guard (WP-M): a piece set under L1 closer than a line pitch, within L1's width and
 * with no word in it (the denominator "36" of "the probability is 11/36", which S3 left on a
 * line of its own) is part of L1's row, not a line of text: its left is no new left. Before
 * WP-M such a piece only stayed in its paragraph when it happened to be the segment's second
 * line.
 */
function underRow(a: LineInfo, b: LineInfo, stats: BookStats): boolean {
  const step = b.line.baseline - a.line.baseline;
  return (
    step > 0 &&
    step < (1 - LINE_STEP_TOL) * expectedStep(a.line, b.line, stats) &&
    b.line.box.x >= a.line.box.x &&
    b.right <= a.right &&
    !/\p{L}{2}/u.test(b.line.text)
  );
}

/**
 * W-2186: inside an entry of a list of references a line at the hanging indent goes on, though the
 * line above stops short at a full stop ("Matthews KA, Xu W, et al." / "Prevalence of …", ".. in
 * women." / "J Clin Epidemiol 2009; …"): an entry is one paragraph, its lines set ragged.
 */
function entryRunsOn(seg: LineInfo[], k: number, start = 0): boolean {
  const first = seg[start] as LineInfo;
  const b = seg[k] as LineInfo;
  if (!first.entry || b.item || DOTTED.test(b.line.text)) return false;
  if (ownLine(first, seg[k - 1] as LineInfo, b)) return false;
  if (sizeChange((seg[k - 1] as LineInfo).line.size, b.line.size)) return false;
  for (let j = start + 1; j <= k; j++)
    if (!near((seg[j] as LineInfo).left, first.turnover)) return false;
  return true;
}

/** The soft signals inside a segment: (e) sentence end with room, (f), (g), W-38 single line. */
function softBreak(seg: LineInfo[], k: number, region: Frame): string | undefined {
  const a = seg[k - 1] as LineInfo;
  const b = seg[k] as LineInfo;
  const frame = frameAt(region, a);
  const room = hadRoom(a.line, b.line, frame);
  // W-2186, W-2187: inside an entry of a list of references, or a list of authors.
  if (entryRunsOn(seg, k) || namesRunOn(a, b)) return undefined;
  if (a.ends && room) return "e";
  // (f) a justified region's line that stops short of the right edge.
  // W-36 (f) (changed in WP-J): not when L1 ends no sentence and had no room for L2's first
  // word: a ragged block inside a justified region (a caption, a ragged abstract) wraps
  // there, and no paragraph ends on a line that could not have taken the next word. A list
  // entry starting on L2 ("[9] …" after a reference ending in a DOI) still breaks.
  if (
    frame.justified &&
    frame.right - a.right > frame.edgeTol &&
    !centredLine(a, frame) &&
    (a.ends || room || b.item !== undefined) &&
    // W-741 (WP-AK): nor when the sentence runs on into L2 (W-740's test): a pull quote in
    // display type, or a column set narrower beside an inset, stops short mid-sentence, and a
    // word broken at the line's end ("be-" / "ing") ends no paragraph.
    !wrapsOnto(a, b)
  ) {
    if (near(a.left, frame.left, frame.edgeTol) || near(a.left, frame.indent, frame.edgeTol))
      return "f";
  }
  // (g) dialogue.
  if (room && /[”"’»]$/u.test(a.line.text.trimEnd()) && /^[“"‘«]/u.test(b.line.text.trimStart()))
    return "g";
  // W-622 (WP-AE): a term on a line of its own over its definition set further in ("‘70
  // (EX_SOFTWARE)’" / "    libopts had an internal …"): L1 sits at the segment's first left,
  // carries no list marker, had room, and L2 starts further in than a hanging indent's
  // tolerance. A paragraph's first line that had room for the next word ended on purpose.
  // It must have had room against L2's own right too: a hanging-indent reference's first line
  // wraps where its indented second line ends, however loose the region's measure.
  const first = seg[0] as LineInfo;
  if (
    room &&
    b.right - a.right >= nextWordWidth(b.line) + FIT_SLACK_EM * frame.bodySize &&
    !a.item &&
    near(a.left, first.left) &&
    b.left > a.left + hangTol(b.line) &&
    !centredLine(a, frame) &&
    !centredLine(b, frame)
  )
    return "term";
  // W-38: a single line that had room, followed by a line at the margin, ends a paragraph.
  // (Changed in integration.) Not when L2 starts in lowercase: that is a continuation.
  if (
    room &&
    near(b.left, frame.left) &&
    !/^\p{Ll}/u.test(b.line.text.trimStart()) &&
    !wrapsAtMeasure(seg, k) &&
    !repeatedAbbreviation(seg, k, frame) &&
    // W-810 (WP-AN): nor a list entry's first line, ending no sentence, over a line at the
    // text after its marker: the entry turns over to its hanging indent.
    !(a.item && !a.ends && near(b.left, a.item.hangingIndent, hangTol(b.line)))
  )
    return "w38";
  if (room && insetLineEnds(seg, k, frame)) return "inset";
  if (bareSeriesNext(seg, k)) return "series";
  if (creditLines(seg, k, room)) return "credit";
  if (outdentAfterTurnover(seg, k, frame)) return "outdent";
  // A new left that is not the segment's: (h) shape.
  return undefined;
}

/** A repeated abbreviation inside a sentence can be the only capital-led wrap in ragged prose. */
function repeatedAbbreviation(seg: LineInfo[], k: number, frame: Frame): boolean {
  const before = seg[k - 2];
  const a = seg[k - 1] as LineInfo;
  const b = seg[k] as LineInfo;
  const after = seg[k + 1];
  if (!before || !after || frame.justified || !near(a.left, b.left)) return false;
  const word = /^(\p{Lu}{2,})\s+\p{Ll}/u.exec(b.line.text.trimStart())?.[1];
  if (!word || !/\p{Ll}$/u.test(a.line.text.trimEnd())) return false;
  const width = frame.right - frame.left;
  return (
    a.right - a.left >= FULL_LINE_FRACTION * width &&
    b.right - b.left >= FULL_LINE_FRACTION * width &&
    wrapsOnto(before, a) &&
    capitalOnto(a, b) &&
    wrapsOnto(b, after) &&
    a.line.text.split(/[^\p{L}\p{M}\p{N}]+/u).includes(word)
  );
}

/**
 * W-38 (changed in WP-BI): W-38's single line in a block set in from the margin (a quoted law's
 * article title over its first clause, an archive's or a chronology's entries one to a line):
 * L1 had room, ends no sentence and carries no list marker, L2 opens with a digit or a capital at
 * L1's left, both set in from the region's margin, and L1 had room for L2's first word (or its
 * number and the word after it) against the widest line at that left in the segment, so the
 * block does not wrap there. W-38 asks L2 to start at the margin, which a set-in block never does.
 */
function insetLineEnds(seg: LineInfo[], k: number, frame: Frame): boolean {
  const a = seg[k - 1] as LineInfo;
  const b = seg[k] as LineInfo;
  if (a.item || b.item || a.contents || b.contents) return false;
  if (!near(a.left, b.left) || a.left <= frame.left + frame.edgeTol) return false;
  if (!/^[\p{Lu}\p{N}]/u.test(b.line.text.trimStart())) return false;
  if (sizeChange(a.line.size, b.line.size) || wrapsAtMeasure(seg, k)) return false;
  // In text type: display type (a deck, a pull quote) is set ragged by eye, not to a measure.
  if (a.line.size > frame.bodySize && sizeChange(a.line.size, frame.bodySize)) return false;
  const own = Math.max(...seg.filter((s) => near(s.left, a.left)).map((s) => s.right));
  const next = Math.max(nextWordWidth(b.line), tiedNumberWidth(b.line));
  return a.right + next + FIT_SLACK_EM * frame.bodySize <= own;
}

/**
 * W-842 (WP-AP): a "Label:" lead-in opening a line: one to LEAD_IN_MAX_WORDS words, the first
 * with a capital, then a colon and a space or the line's end ("Satz:", "Cover design:", "ISBN:").
 * Only the first word may hold a stop, as an abbreviation of up to ABBREVIATION_MAX_LETTERS
 * letters ("Dr.", "Abb.", "Hrsg."): "Vorwort zur Neuausgabe. In:" and "Linguística. In:" are
 * sentences before a cue, not labels.
 * A time ("10:30") or a web address ("https://") is none.
 */
const LEAD_IN_MAX_WORDS = 4;
const ABBREVIATION_MAX_LETTERS = 4;
const LEAD_IN = new RegExp(
  `^[“"‘(]?\\p{Lu}(?:\\p{L}{0,${ABBREVIATION_MAX_LETTERS - 1}}\\.|[\\p{L}\\p{M}'’&-]*)(?:\\s+[\\p{L}\\p{M}'’&-]+){0,${LEAD_IN_MAX_WORDS - 1}}:(?:\\s|$)`,
  "u",
);
export function leadIn(text: string): boolean {
  return LEAD_IN.test(text.trimStart());
}

/**
 * W-842 (WP-AP): credit and imprint lines ("Satz: …" / "Umschlaggestaltung: …" / "ISBN: …"),
 * each opening with a "Label:" lead-in at one left, are one line each. L2 starts a new paragraph
 * when it opens with a lead-in at L1's left, in L1's size, and either L1 had room for its first
 * word and a lead-in opens L1, the line after L2 or the segment's first line; or L1 opens with
 * a lead-in itself (two credits, the first running to the measure). Without a stop at L1's end,
 * neither (e) nor W-38 (whose margin is the book's, not the page's) ended the line, and a page's
 * credits ran together once W-802 no longer read them as verse.
 */
function creditLines(seg: LineInfo[], k: number, room: boolean): boolean {
  const a = seg[k - 1] as LineInfo;
  const b = seg[k] as LineInfo;
  if (!leadIn(b.line.text) || !near(a.left, b.left) || a.item || b.item) return false;
  if (sizeChange(a.line.size, b.line.size) || brokenWord(a.line, b.line)) return false;
  if (leadIn(a.line.text)) {
    // L1 opens a credit of its own only when it is the segment's first line or the line above it
    // opens with a lead-in too: "Less Is" / "More: Sparse …" is a title running on, and a
    // reference's "Disponível em: …" / "Acesso em: …" follow a line that is no credit.
    const z = seg[k - 2];
    if (z === undefined || leadIn(z.line.text)) return true;
  }
  if (!room) return false;
  const next = seg[k + 1];
  return (
    (next !== undefined && near(next.left, b.left) && leadIn(next.line.text)) ||
    leadIn((seg[0] as LineInfo).line.text)
  );
}

/**
 * W-783 (WP-AM): a ragged column whose region is measured to the page's margin (a left column
 * the page's one-column margins cover) has room on every line against that edge, so W-38 ended
 * a paragraph wherever the next line started with a capital or a figure ("young people in" /
 * "England aged …", "is almost" / "200,000 young people …"). The sentence runs on when L1 ends
 * in a word (no stop, colon or semicolon; a comma or a word), L1 and L2 are in one size, L2
 * opens no list entry, and L2's first word would not have fitted within the segment's own
 * measure: the widest of its other lines at L1's left, OWN_MEASURE_LINES of them or more.
 */
function wrapsAtMeasure(seg: LineInfo[], k: number): boolean {
  const a = seg[k - 1] as LineInfo;
  const b = seg[k] as LineInfo;
  if (a.item || b.item || a.scene || b.scene || a.contents || b.contents) return false;
  if (sizeChange(a.line.size, b.line.size)) return false;
  const end = textWithoutTrailingSup(a.line).replace(CLOSERS, "");
  if (STRONG_END.test(end) || !/[\p{L}\p{N},]$/u.test(end)) return false;
  // W-809 (WP-AN): the measure is the lines' near L1 (OWN_MEASURE_REACH lines either side): text
  // set round a round picture wraps at a measure that changes line by line.
  const others = seg.filter(
    (s, i) => i !== k - 1 && Math.abs(i - (k - 1)) <= OWN_MEASURE_REACH && near(s.left, a.left),
  );
  if (others.length < OWN_MEASURE_LINES) return false;
  const own = Math.max(...others.map((s) => s.right));
  return a.right + Math.max(nextWordWidth(b.line), tiedNumberWidth(b.line)) > own;
}

/**
 * W-804 (WP-AN): a number at a line's start is tied to the word after it ("1,9 miliardi",
 * "15 per cent"): typesetters keep the two on one line with a no-break space, which the text
 * layer often gives as a plain space. The width of both words and the space after them, at the
 * line's mean character width; 0 when the line opens with no number.
 */
function tiedNumberWidth(line: Line): number {
  const text = line.text.trimStart();
  const m = /^\p{N}[\p{N}.,]*\s+\p{L}+\s?/u.exec(text);
  if (!m || !text.length) return 0;
  return (m[0].length * line.box.width) / text.length;
}

/**
 * W-803 (WP-AN): an entry set with a hanging indent (a glossary term and its definition, a
 * reference) ends on a turnover line; the next entry starts back at the margin. L1 ends a
 * sentence, sits right of L2 by more than a hanging indent's tolerance and not at the first-line
 * indent, and is a turnover: the line above it ran on into it (ended no sentence) and sat at
 * L1's left or L2's. L2 is at the margin and starts with no lower-case letter. Without room
 * for L2's first word on L1, (e) and W-38 did not end the entry, and two entries ran together.
 */
function outdentAfterTurnover(seg: LineInfo[], k: number, frame: Frame): boolean {
  if (k < 2) return false;
  const p = seg[k - 2] as LineInfo;
  const a = seg[k - 1] as LineInfo;
  const b = seg[k] as LineInfo;
  if (!a.ends || p.ends || !near(b.left, frame.left)) return false;
  if (a.left <= b.left + hangTol(b.line) || near(a.left, frame.indent)) return false;
  if (!near(p.left, a.left) && !near(p.left, b.left)) return false;
  if (sizeChange(a.line.size, b.line.size)) return false;
  return !/^\p{Ll}/u.test(b.line.text.trimStart());
}

/** W-461: L1 ends in a letter and a hyphen, and L2 goes on in lower case. */
export function brokenWord(a: Line, b: Line): boolean {
  return /\p{L}[-‐­]$/u.test(a.text.trimEnd()) && /^\p{Ll}/u.test(b.text.trimStart());
}

/**
 * W-38: a segment is verse when enough of its line ends look deliberate (our reading, see
 * VERSE_DELIBERATE_FRACTION) and at least one line truly had room. A run in which every line
 * ends a sentence stays as separate paragraphs, which (e) gives anyway.
 */

/**
 * W-885 (WP-AR): W-34's room test for verse, where L2 opens with a one-letter word ("a",
 * "I", "o", "e", "y"): typesetters keep such a word off a line's end, so it moves down with the
 * word after it, and the room L1 needed is for both. A prose line that ends short for that
 * reason had no room by choice.
 */
function hadVerseRoom(l1: Line, l2: Line, frame: Frame): boolean {
  const text = l2.text.trimStart();
  const m = /^\p{L}\s+(\S+)/u.exec(text);
  if (!m || !/^\p{L}$/u.test(text[0] as string) || isUnspaced(text[0] as string))
    return hadRoom(l1, l2, frame);
  const per = l2.box.width / Math.max(1, [...l2.text].length);
  const width = per * [...m[0]].length + per;
  return width + FIT_SLACK_EM * frame.bodySize <= spareRoom(l1, frame);
}

/**
 * W-961 (WP-AW): room where a sentence runs on into L2. A ragged-right composer evens its rag
 * by breaking a line up to one word early, so a prose line that runs on may have had room for
 * L2's first word; it has not had room for its first two. A verse line broken by choice
 * usually has.
 */
function hadRaggedRoom(l1: Line, l2: Line, frame: Frame): boolean {
  const text = l2.text.trimStart();
  // A line set in tab columns (a term and its meaning) is no composer's rag.
  if (
    !text ||
    isUnspaced(text[0] as string) ||
    [l1, l2].some((l) => l.runs.some((r) => r.gapBefore === "tab")) ||
    // W-965: an item set under its parent ("a. …," / "v1. …") opens with its label.
    ITEM_LABEL.test(text) ||
    // W-966: a gloss under its line sets its words in that line's columns.
    alignedWords(l1, l2)
  )
    return hadVerseRoom(l1, l2, frame);
  const lead = /^\S+(?:\s+\S+)?/u.exec(text)?.[0] ?? "";
  const per = l2.box.width / Math.max(1, [...l2.text].length);
  return per * ([...lead].length + 1) + FIT_SLACK_EM * frame.bodySize <= spareRoom(l1, frame);
}

/** W-965 (WP-AW): a short item label opening a line ("a.", "v1.", "12)"). */
const ITEM_LABEL = /^(?:\p{L}?\p{N}{1,3}|\p{L})[.)]\s/u;

/**
 * W-966 (WP-AW): L2 sets its words in L1's columns, as an interlinear gloss does under the line
 * it glosses: at least three of L2's words after its first, and most of them, start where one
 * of L1's words starts (within SAME_LEFT_TOL). Running text never lines its words up so.
 */
function alignedWords(l1: Line, l2: Line): boolean {
  const starts = (l: Line) =>
    l.runs
      .slice(1)
      .filter((r) => r.gapBefore !== "none")
      .map((r) => r.x);
  const above = starts(l1);
  const below = starts(l2);
  const hits = below.filter((x) => above.some((y) => Math.abs(x - y) <= SAME_LEFT_TOL)).length;
  return hits >= 3 && hits > below.length / 2;
}

/** W-962: a numbered heading or item ("2.1 Methods", "3) Results"), not a number in a sentence. */
const NUMBERED_START = /^\p{N}+(?:[.)]\p{N}*)*[.)]?\s+\p{Lu}/u;

/**
 * W-962 (WP-AW): L1 stops in a word or a comma (no stop, colon or bracket) and L2 opens with a
 * capital, a number or a quote, under W-740's conditions (no item, scene or size change).
 */
function capitalOnto(a: LineInfo, b: LineInfo): boolean {
  if (b.item || a.item || a.scene || b.scene || a.contents || b.contents) return false;
  if (sizeChange(a.line.size, b.line.size)) return false;
  const end = textWithoutTrailingSup(a.line).trimEnd();
  if (!/[\p{L},]$/u.test(end) || STRONG_END.test(end)) return false;
  const next = b.line.text.trimStart();
  return /^[“‘"«„‚(]?[\p{Lu}\p{N}]/u.test(next) && !NUMBERED_START.test(next);
}

/** W-1453: a line that ends on a binary operator or a relation sign. */
const OPERATOR_END = /[+−\-×·=≤≥<>≈]\s*$/u;

/** W-1452: a relation sign between spaces, as a formula in running text sets it. */
const RELATION_IN_TEXT = /\s[=≤≥≈≠<>]\s/u;
/** W-1452: an English word that sentences carry and formulas do not. */
const PROSE_WORD =
  /(?:^|\s)(?:where|that|the|and|of|is|are|we|for|with|on|by|only|since|then|which|so|thus|hence)(?=\s|[,.;:]|$)/iu;

/** W-2128: how many sentences must run on from line to line before a poem is told by them. */
const POEM_MIN_PAIRS = 6;
/** W-2128: the least share of the lines that they are: a list's lines are sentences of their own. */
const POEM_PAIRS_SHARE = 0.3;
/** W-2128: how many phrase marks they must hold. */
const POEM_MIN_MARKS = 8;
/** W-2128: the least share of a poem's lines with room, of its marks at line ends, and their sum. */
const POEM_MIN_ROOM = 0.45;
const POEM_MIN_ENDS = 0.5;
const POEM_MIN_SCORE = 1.2;
/** W-2128: the share of the line ends that one right edge explains, at most (a paragraph's: all). */
const POEM_MAX_FIT = 0.7;
/** W-2128: how far a line may stop off the edge that explains it (em). */
const EDGE_TOL_EM = 0.15;
/** W-2128: so many marks, with this share at line ends, need no room (short metres of even lines). */
const POEM_ENDS_ALONE = 0.8;
const POEM_ENDS_MARKS = 20;
/** W-2128: a book of poems has this many poem pages, and this share of its pages. */
const POEM_BOOK_MIN_PAGES = 8;
const POEM_BOOK_SHARE = 0.1;
/** W-2128: in it, fewer lines tell a poem, by the sum of both shares. */
const POEM_BOOK_MIN_PAIRS = 3;
const POEM_BOOK_MIN_SCORE = 0.7;
/** W-2128: segments whose widths differ by more than this factor are not of one poem. */
const POEM_WIDTH_RATIO = 1.5;
/** W-2128: a mark that ends a phrase, and one at the end of a line. */
const PHRASE_MARK = /[,;:.!?](?=[^\p{L}\p{N}\s]*(?:\s|$))/gu;
const PHRASE_MARK_END = /[,;:.!?][^\p{L}\p{N}]*$/u;

/**
 * W-2128 (new in WP-HX): the segments, by their first line, of a poem that begins its lines with
 * small letters unless a sentence begins there (Italian, Finnish and Spanish verse, much modern
 * verse). One stanza of it looks like wrapped prose; many lines do not. Justified prose has no line
 * with room for the next word, and ragged prose has its marks anywhere: one in five falls on a
 * line's end; and one right edge explains where nearly all of its lines stop, each at the last word
 * that fits. A poem's lines end with their phrases, and the next word would often have fitted in
 * the poem's own width. Items of a list are never a poem. Measured over neighbouring segments of about one width, on the lines whose
 * sentence runs on into a small letter. Where many pages are poems, fewer lines tell one.
 */
function poemSegments(
  infos: LineInfo[],
  ends: Map<number, number>,
  frame: Frame,
  poemBook: boolean,
): Set<number> {
  const out = new Set<number>();
  let group: Array<[number, number]> = [];
  let width = 0;
  const close = () => {
    if (
      isPoem(
        group.map(([a, b]) => infos.slice(a, b)),
        frame,
        poemBook,
      )
    )
      for (const [a, b] of group) if (stanza(infos.slice(a, b))) out.add(a);
    group = [];
    width = 0;
  };
  for (const [a, b] of ends) {
    if (group.length && group.at(-1)?.[1] !== a) close();
    const seg = infos.slice(a, b);
    const w = Math.max(...seg.map((s) => s.right)) - Math.min(...seg.map((s) => s.left));
    if (seg.length > 1) {
      if (width && (w > POEM_WIDTH_RATIO * width || width > POEM_WIDTH_RATIO * w)) close();
      width = Math.max(width, w);
    }
    group.push([a, b]);
  }
  close();
  return out;
}

/** W-2128: a title's lines have no phrase mark and run on nowhere; a formula's need hold no word. */
function stanza(seg: LineInfo[]): boolean {
  if (seg.length < 2 || !seg.every((s) => /\p{L}{2}/u.test(s.line.text))) return false;
  return seg.some((s, k) => {
    const next = seg[k + 1];
    return PHRASE_MARK_END.test(s.line.text) || (!!next && wrapsOnto(s, next));
  });
}

function isPoem(segs: LineInfo[][], frame: Frame, poemBook: boolean): boolean {
  const count = lineEnds();
  if (!poemBook && segs.some((seg) => seg.some((s) => s.item))) return false;
  const own = Math.max(...segs.flat().map((s) => s.right));
  for (const seg of segs)
    for (let k = 0; k + 1 < seg.length; k++) {
      const a = seg[k] as LineInfo;
      const b = seg[k + 1] as LineInfo;
      const at = frameAt(frame, a);
      const measure = { ...at, right: Math.min(at.right, own) };
      if (!countLineEnd(count, a.line, b.line, wrapsOnto(a, b), measure)) return false;
    }
  return poemBook
    ? count.pairs >= POEM_BOOK_MIN_PAIRS && score(count).sum >= POEM_BOOK_MIN_SCORE
    : poemLines(count);
}

interface LineEnds {
  lines: number;
  /** Lines whose sentence runs on into a small letter, and those of them that had room. */
  pairs: number;
  room: number;
  /** Phrase marks, and those at a line's end. */
  marks: number;
  atEnd: number;
  /** For each line that runs on, the right edges a paragraph could have to stop it there. */
  edges: Array<[number, number]>;
}

const lineEnds = (): LineEnds => ({ lines: 0, pairs: 0, room: 0, marks: 0, atEnd: 0, edges: [] });

/** W-2128: counts the end of line `a`; false when a word is broken over it (prose). */
function countLineEnd(n: LineEnds, a: Line, b: Line, runsOn: boolean, frame: Frame): boolean {
  if (brokenWord(a, b)) return false;
  n.lines++;
  const text = a.text.trimEnd();
  n.marks += text.match(PHRASE_MARK)?.length ?? 0;
  if (PHRASE_MARK_END.test(text)) n.atEnd++;
  if (runsOn) {
    n.pairs++;
    if (hadRoom(a, b, frame)) n.room++;
    const right = lineRight(a);
    const tol = EDGE_TOL_EM * a.size;
    n.edges.push([right - tol, right + nextWordWidth(b) + tol]);
  }
  return true;
}

function score(n: LineEnds): { room: number; ends: number; sum: number } {
  const room = n.room / Math.max(1, n.pairs);
  const ends = n.atEnd / Math.max(1, n.marks);
  return { room, ends, sum: room + ends };
}

/** W-2128: the largest share of the lines that a paragraph of one width would end where they do. */
function edgeFit(edges: Array<[number, number]>): number {
  // The best edge is where one of the ranges begins.
  const at = ([edge]: [number, number]) => edges.filter(([l, h]) => l <= edge && edge <= h).length;
  return Math.max(0, ...edges.map(at)) / Math.max(1, edges.length);
}

/** W-2128: the lines tell a poem by themselves, in any book. */
function poemLines(n: LineEnds): boolean {
  if (n.pairs < POEM_MIN_PAIRS || n.pairs < POEM_PAIRS_SHARE * n.lines) return false;
  if (n.marks < POEM_MIN_MARKS) return false;
  const { room, ends, sum } = score(n);
  if (n.marks >= POEM_ENDS_MARKS && ends >= POEM_ENDS_ALONE) return true;
  if (room < POEM_MIN_ROOM || ends < POEM_MIN_ENDS || sum < POEM_MIN_SCORE) return false;
  return edgeFit(n.edges) <= POEM_MAX_FIT;
}

/** An abbreviation, a comma and its meaning in words, up to a semicolon ("PTH, parathyroid hormone;"). */
const GLOSSED =
  /(?<![\p{L}\p{N}])[\p{L}\p{N}()-]*\p{Lu}[\p{L}\p{N}()-]*\p{Lu}[\p{L}\p{N}()-]*, (?=[^;]*\p{Ll}{3})[^;]{3,80};/gu;
const GLOSSED_MIN = 3;

/** W-38 (changed in WP-HI): a list of abbreviations, each with its meaning: a table's note. */
export const isGlossary = (text: string) => (text.match(GLOSSED) ?? []).length >= GLOSSED_MIN;
const glossary = (seg: LineInfo[]) => isGlossary(seg.map((s) => s.line.text.trim()).join(" "));

/** W-2128: a book of poems: that many of its pages are a poem's by their own lines. */
export function isPoemBook(layouts: PageLayout[], stats: BookStats): boolean {
  let pages = 0;
  let poems = 0;
  for (const { regions } of layouts) {
    const n = lineEnds();
    let whole = true;
    for (const region of regions) {
      const lines = region.lines.filter((l) => !l.furniture && l.text.trim());
      if (!lines.length) continue;
      const right = Math.max(...lines.map(lineRight));
      const frame = { ...regionFrame(region, stats, lines), right };
      for (let k = 0; whole && k + 1 < lines.length; k++) {
        const a = lines[k] as Line;
        const b = lines[k + 1] as Line;
        const end = textWithoutTrailingSup(a).replace(CLOSERS, "");
        const runsOn = !STRONG_END.test(end) && /^\p{Ll}/u.test(b.text.trimStart());
        whole = countLineEnd(n, a, b, runsOn, frame);
      }
    }
    if (n.pairs || n.marks) pages++;
    if (whole && poemLines(n)) poems++;
  }
  return poems >= POEM_BOOK_MIN_PAGES && poems >= POEM_BOOK_SHARE * pages;
}

function isVerse(seg: LineInfo[], frame: Frame): boolean {
  if (seg.length < VERSE_MIN_LINES) return false;
  if (seg.every((s) => s.ends)) return false;
  if (glossary(seg)) return false;
  // W-1452 (new in WP-DW): text with formulas in it is prose: half its lines or more carry a
  // relation sign set between spaces ("where c̃ = ẽ1 + ẽ2 …"), which a poem's lines do not, and
  // its lines carry a sentence's small words ("where", "that", "on"). Equations set one to a
  // line, with no such word, keep their lines (W-1103).
  if (
    seg.filter((s) => RELATION_IN_TEXT.test(s.line.text)).length >= seg.length / 2 &&
    seg.some((s) => PROSE_WORD.test(s.line.text))
  )
    return false;
  // W-2081: nor are the notes and the source printed under a chart, whose first line fills the
  // measure and goes on in the next.
  const first = seg[0] as LineInfo;
  if (
    CHART_NOTE.test(first.line.text) &&
    !first.ends &&
    wordsOf(first.line.text) >= 2 * WRAP_MIN_WORDS &&
    seg.every((s) => s.right <= first.right)
  )
    return false;
  // W-461 (WP-W2): a word broken over a line end ("strik-" / "ing") is text wrapped to a
  // measure; verse sets its lines whole.
  if (seg.some((s, k) => k + 1 < seg.length && brokenWord(s.line, (seg[k + 1] as LineInfo).line)))
    return false;
  // W-810 (WP-AN): a numbered or lettered item whose turnover lines all start where its text
  // starts after the marker ("4. Ufficio parlamentare di bilancio" / "(2025), Rapporto …") is a
  // list entry set with a hanging indent. A poem's numbered stanza turns its long lines over to
  // an indent of its own, not to the text after the number.
  const head = seg[0] as LineInfo;
  if (
    head.item &&
    head.item.family !== "bullet" &&
    seg.slice(1).every((s) => near(s.left, head.item?.hangingIndent, hangTol(s.line)))
  )
    return false;
  // W-2161 (new in WP-IB): nor is a bulleted one, when its first turnover goes on in
  // mid-sentence, and each other one does or follows a sentence's end. Lines of their own are a
  // mail or web address under a name, a formula ("0/[j]/x" opens with a letter, not a word), and
  // an "o" by itself, a ring that starts an item.
  const goesOn = (s: LineInfo, k: number) =>
    !s.item &&
    near(s.left, head.item?.hangingIndent, hangTol(s.line)) &&
    !/^o\s/u.test(s.line.text.trimStart()) &&
    ((seg[k - 1] as LineInfo).ends
      ? k > 1
      : /^\P{L}*\p{Ll}[\p{L}\p{M}\s'’.-]/u.test(s.line.text) &&
        !/^\S*(?:@|:\/\/|www\.)/u.test(s.line.text.trimStart()));
  if (head.item?.family === "bullet" && seg.every((s, k) => k === 0 || goesOn(s, k))) return false;
  // Nor one with short lines of its own, two or more of which had no room for the next word.
  const hangs = (s: LineInfo) => !s.item && near(s.left, head.item?.hangingIndent, hangTol(s.line));
  const full = (s: LineInfo, k: number) =>
    k > 0 &&
    !hadRoom((seg[k - 1] as LineInfo).line, s.line, frameAt(frame, seg[k - 1] as LineInfo));
  if (head.item?.family === "bullet" && seg.slice(1).every(hangs) && seg.filter(full).length >= 2)
    return false;
  // W-810: nor notes numbered with no stop, two or more of them in W-801's series.
  let series = 0;
  for (let k = 1; k < seg.length && series < 2; k++) if (bareSeriesNext(seg, k)) series++;
  if (series >= 2) return false;
  let room = 0;
  let deliberate = 0;
  // W-963 (WP-AW): deliberate breaks after a line that ends no sentence.
  let openBreaks = 0;
  // W-802 (WP-AN): sentences that run on between two lines at one left where L1 had no room
  // (wrapped at the measure), and those where it had room (enjambed by choice).
  let wrapsAtLeft = 0;
  let roomRunsOn = 0;
  // W-802: of the wraps at one left, those where L1 had no room even against the region's edge.
  let wrapsAtEdge = 0;
  // W-744 (WP-AK): where the sentence runs on into L2 (W-740's test), room is measured to the
  // segment's own widest line as well as to the region's edge. A ragged box (an article's
  // standfirst, a caption, a sidebar) set narrower than its region wraps each line where the
  // next word would pass its own measure; against the region's edge every line had room, and
  // the box read as verse, one line to a line.
  const own = Math.max(...seg.map((s) => s.right));
  // W-961..W-963 (WP-AW) read prose set to a measure: the segment's widest line spans most of
  // its column (S7's full line), and its lines carry a prose line's words on average. A stanza
  // of short lines in a wide column, or of short phrases in a narrow one, keeps W-38's reading.
  const head0 = seg[0] as LineInfo;
  const words = seg.reduce((n, s) => n + s.line.text.trim().split(/\s+/u).length, 0);
  const fills =
    own - Math.min(...seg.map((s) => s.left)) >=
      FULL_LINE_FRACTION * (frameAt(frame, head0).right - frame.left) &&
    words >= FLOAT_PROSE_MIN_WORDS * seg.length &&
    // W-964 (WP-AW): a line with letters of an unspaced script (Chinese, Japanese, Thai) has no
    // count of words to read a measure or a rag from, so a segment with one (a poem over its
    // romanised reading) keeps W-38's reading.
    !seg.some((s) => UNSPACED_CHAR.test(s.line.text));
  // W-962 (WP-AW): a segment with a sentence that runs on into a lower-case line does not
  // capitalise its lines, so a capital after a line that stops in a word or a comma is the
  // sentence going on (a name, "I", a year), not a new line of verse. Only between lines at one
  // left, with a lower-case run-on there into a word (not an address: "Germany" / "name@site"):
  // centred lines (an author's name over an affiliation) keep W-38's reading.
  const lowerRunsOn =
    fills &&
    seg.some((s, k) => {
      const next = seg[k + 1];
      return (
        next !== undefined &&
        near(s.left, next.left) &&
        wrapsOnto(s, next) &&
        /^\p{Ll}[\p{L}\p{M}'’-]*[,;:.]?(?:\s|$)/u.test(next.line.text.trimStart())
      );
    });
  for (let k = 0; k + 1 < seg.length; k++) {
    const a = seg[k] as LineInfo;
    const b = seg[k + 1] as LineInfo;
    const at = frameAt(frame, a);
    const runsOn = wrapsOnto(a, b) || (lowerRunsOn && near(a.left, b.left) && capitalOnto(a, b));
    if (
      runsOn
        ? (!fills || !near(a.left, b.left) ? hadVerseRoom : hadRaggedRoom)(a.line, b.line, {
            ...at,
            right: Math.min(at.right, own),
          })
        : hadVerseRoom(a.line, b.line, at)
    ) {
      room++;
      deliberate++;
      if (!a.ends) openBreaks++;
      if (runsOn) roomRunsOn++;
    } else if (runsOn && near(a.left, b.left)) {
      wrapsAtLeft++;
      if (!hadRoom(a.line, b.line, at)) wrapsAtEdge++;
    } else if (
      !runsOn &&
      frameAt(frame, a).right - a.right > frame.edgeTol &&
      /^[“"‘'«(]?\p{Lu}/u.test(b.line.text.trimStart())
    ) {
      deliberate++;
      if (!a.ends) openBreaks++;
    }
  }
  if (frame.justified && seg.filter((s) => frame.right - s.right <= frame.edgeTol).length > 1)
    return false;
  // W-38 (changed in paper round): a block justified to its own narrower measure (an inset
  // abstract) is prose: most of its lines end at one right edge, which verse never does.
  // W-460 (WP-W2): flush allows for hanging punctuation, when two lines or more ending in a
  // letter mark the edge: a stanza's few lines that end in commas and stops all lie within a
  // hang of each other by chance.
  const measure = measureEdge(
    seg.map((s) => s.line),
    frame.edgeTol,
  );
  const ownRight = Math.max(...seg.map((s) => s.right));
  const flush =
    measure.plain >= 2
      ? measure.count
      : seg.filter((s) => ownRight - s.right <= frame.edgeTol).length;
  if (seg.length >= 4 && flush >= Math.max(3, 0.6 * seg.length)) return false;
  // W-802 (WP-AN): text wrapped to a measure, not set line by line: its sentences run on from a
  // line that had no room into a line at the same left (VERSE_WRAPS_MIN times or more), more
  // often than they run on from a line that had room. A verse line too long for the measure
  // turns over to an indent; a hanging-indent glossary or a ragged column wraps at one left.
  if (wrapsAtLeft >= VERSE_WRAPS_MIN && wrapsAtLeft > roomRunsOn) return false;
  // One wrap is enough where the line met the region's edge itself: a line of verse too long
  // for the column turns over to an indent, not to its own left.
  if (wrapsAtEdge >= 1 && wrapsAtEdge > roomRunsOn) return false;
  // W-963 (WP-AW): prose that wraps at its left and breaks with room only where a sentence
  // ends ("… for permission. / ADB cannot …") is a paragraph, or two: a verse line that runs on
  // turns over to an indent, and verse breaks lines in mid-sentence too.
  if (fills && wrapsAtLeft >= 1 && openBreaks === 0) return false;
  if (wrappedToOwnMeasure(seg, frame, own)) return false;
  return room >= 1 && deliberate >= VERSE_DELIBERATE_FRACTION * (seg.length - 1);
}

/**
 * W-1103 (WP-BD): a ragged box set narrower than its region (a magazine's deck, a caption, a
 * standfirst) is wrapped to its own measure: at every break where no sentence ends, the line
 * had no room against the box's own widest line for the next line's first two words (W-961's
 * ragged test), and a sentence runs on into a lower-case line at one left at least once. W-963
 * reads such prose only when it fills its column; measured against the region every line of a
 * narrow box had room, and it read as verse, one line to a paragraph. Verse breaks by choice
 * where it had room, or capitalises its lines (a stanza in blank verse keeps W-38's reading,
 * and so does one with a capital after a line that ends in a comma, semicolon or colon).
 */
function wrappedToOwnMeasure(seg: LineInfo[], frame: Frame, own: number): boolean {
  if (seg.some((s) => UNSPACED_CHAR.test(s.line.text))) return false;
  // Wrapped prose carries several words a line; a block of short lines (an address, index
  // entries, a display's symbols) has no measure to wrap to, however full its lines look.
  // W-1103 (changed in WP-BI): a web or mail address is one word, not the five its dots and
  // slashes cut it into.
  const words = seg.reduce((n, s) => n + wordsOf(s.line.text), 0);
  if (words < WRAP_MIN_WORDS * seg.length) return false;
  // Nor do equations set one to a line, whose letters and indices make many "words".
  if (seg.some((s) => DISPLAY_RELATION.test(s.line.text))) return false;
  let lower = 0;
  // W-1103 (changed in WP-BI): run-ons after a line that ends a clause (a comma, semicolon,
  // or colon) and those after a line that stops in a word.
  let clause = 0;
  for (let k = 0; k + 1 < seg.length; k++) {
    const a = seg[k] as LineInfo;
    const b = seg[k + 1] as LineInfo;
    if (a.ends) continue;
    const end = a.line.text.trimEnd().replace(CLOSERS, "");
    // A capital after a clause that ends at the line ("from You," / "Our father") is a line of
    // verse; prose carries a capital over a line end only for a name or a new sentence.
    if (/[,;:]$/u.test(end) && /^\p{Lu}/u.test(b.line.text.trimStart())) return false;
    const at = frameAt(frame, a);
    if (hadRaggedRoom(a.line, b.line, { ...at, right: Math.min(at.right, own) })) return false;
    if (near(a.left, b.left) && wrapsOnto(a, b)) {
      if (CLAUSE_END.test(end)) clause++;
      else lower++;
    }
  }
  // W-1103 (changed in WP-BI): a measure cuts a sentence wherever a word does not fit, so most
  // of its run-ons stop in a word; verse ends its lines on a clause ("in the shadows," / "even
  // while …", "Sehr geehrte Dekanin," / "liebe Studierende,"). Two or more run-ons that end a
  // clause, more than those that stop in a word, are verse; one is not evidence (a German
  // sentence runs on into capitalised nouns, which W-1103 does not count).
  if (clause >= 2 && clause > lower) return false;
  return lower + clause >= 1;
}
/** W-2081: what opens the notes under a chart or a table. */
const CHART_NOTE = /^(?:notes?|sources?)\s*:/iu;
/** W-1103 (WP-BI): a line that ends a clause: a comma, semicolon or colon. */
const CLAUSE_END = /[,;:]$/u;
/**
 * W-1103 (WP-BI): words of a line (runs of two letters or more), a web or mail address counting
 * as one.
 */
function wordsOf(text: string): number {
  return text
    .split(/\s+/u)
    .reduce(
      (n, w) => n + (/@|:\/\/|^www\./iu.test(w) ? 1 : (w.match(/\p{L}{2,}/gu)?.length ?? 0)),
      0,
    );
}
/** W-1339: a lone line wider than this share of its frame's measure is not set right. */
const RIGHT_LONE_SHARE = 2 / 3;
/** W-1103: the words (two letters or more) a line carries on average in wrapped prose. */
const WRAP_MIN_WORDS = 4;
/** W-1103: a relation sign set between spaces, as an equation has it ("y = a + b"). */
const DISPLAY_RELATION = /\s[=<>≤≥≈≠≡]\s/u;
/** W-2138: a relation between spaces, or a definition's ":=", as a displayed formula sets it. */
const CENTRED_FORMULA = /\s(?::=|[=<>≤≥≈≠≡])\s/u;

/** W-2138: how far in from each side of the measure a display stands, in ems of its size. */
const DISPLAY_INSET_EM = 2;

/** W-2138: the line stands clear of the measure on both sides, as a display does. */
function displayInset(a: LineInfo, frame: Frame): boolean {
  const inset = DISPLAY_INSET_EM * a.line.size;
  return a.left - frame.left >= inset && frame.right - a.right >= inset;
}

function unionBox(lines: Line[]): Box {
  const x = Math.min(...lines.map((l) => l.box.x));
  const y = Math.min(...lines.map((l) => l.box.y));
  const r = Math.max(...lines.map(lineRight));
  const b = Math.max(...lines.map((l) => l.box.y + l.box.height));
  return { x, y, width: r - x, height: b - y };
}

function paragraph(
  infos: LineInfo[],
  kind: Paragraph["kind"],
  signal: string,
  region: Region,
  index: number,
  frame: Frame,
  stats: BookStats,
): Paragraph {
  const lines = infos.map((i) => i.line);
  const last = infos.at(-1) as LineInfo;
  const size = referenceSize(lines);
  const first = infos[0] as LineInfo;
  const item = first.item && kind === "prose" && !numberedParagraph(infos, 0, frame);
  return {
    pageIndex: region.pageIndex,
    region: index,
    kind,
    lines,
    box: unionBox(lines),
    size,
    attrs: attributes(infos, kind, size, frame, stats),
    item: item ? first.item : undefined,
    endsSentence: last.ends,
    lastLineSpare: spareRoom(last.line, frame),
    signal,
  };
}

/** The size carrying the most characters. */
function referenceSize(lines: Line[]): number {
  const counts = new Map<number, number>();
  for (const l of lines) counts.set(l.size, (counts.get(l.size) ?? 0) + l.text.length);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

const MATHS_LETTER = /[\u{1D400}-\u{1D7FF}]/u;

/**
 * W-2290: a paragraph whose small type is its formulas': most of its letters outside the maths
 * alphabets are in body type or larger.
 */
function wordsLarger(infos: LineInfo[], stats: BookStats): boolean {
  const runs = infos.flatMap((i) => i.line.runs);
  if (!runs.some((r) => MATHS_LETTER.test(r.text))) return false;
  let larger = 0;
  for (const r of runs) {
    const letters = r.text.match(/(?![\u{1D400}-\u{1D7FF}])\p{L}/gu)?.length ?? 0;
    larger += isSmallType(r.size, stats) ? -letters : letters;
  }
  return larger > 0;
}

/** W-39 paragraph attributes. Text-indent, justification and font size are never emitted. */
function attributes(
  infos: LineInfo[],
  kind: Paragraph["kind"],
  size: number,
  frame: Frame,
  stats: BookStats,
): ParagraphAttrs {
  const B = stats.bodySize;
  const attrs: ParagraphAttrs = {};
  const first = infos[0] as LineInfo;
  const atMarginOrIndent = (x: number) => near(x, frame.left) || near(x, frame.indent);
  // Centred: every line's side gaps match, some line is clear of the margin, and the first
  // line is centred too (a full first line counts as centred).
  const centredIn = (f: Frame) =>
    infos.every((i) => centredLine(i, f)) &&
    infos.some(
      (i) =>
        !atMarginOrIndent(i.line.box.x) &&
        i.line.box.x - f.left > f.edgeTol &&
        // W-1339 (WP-DQ): clear of the right edge too: a full line set a little in (a sign
        // hanging into the margin) proves no centring.
        f.right - i.right > f.edgeTol,
    );
  // W-39 (changed in X4 round): in a full-width region, centred on either page parity's text
  // block also counts: a page whose own margins came out shifted (a short page set lower or
  // further in) still centres its title on the book's measure.
  const full = near(frame.left, pageMargins(stats, first.line.pageIndex).left);
  const centred =
    kind !== "code" &&
    (centredIn(frame) ||
      (full &&
        infos.length <= 2 &&
        [stats.odd, stats.even].some(
          (m) => m.width > 0 && centredIn({ ...frame, left: m.left, right: m.right }),
        )));
  if (centred) attrs.align = "center";
  else if (kind === "prose") {
    const lg = Math.min(...infos.map((i) => i.line.box.x)) - frame.left;
    const rg = frame.right - Math.max(...infos.map((i) => i.right));
    // W-39 (changed in WP-E): a right-aligned paragraph is ragged on the left. When the lines
    // after the first (two or more of them), or all its two or more lines, start at one left,
    // the block is inset (a BMC abstract set in from the page's margin), not right-aligned.
    const at = (xs: number[]) =>
      xs.length >= 2 && Math.max(...xs) - Math.min(...xs) <= frame.edgeTol;
    const xs = infos.map((i) => i.line.box.x);
    const oneLeft = at(xs) || at(xs.slice(1));
    // W-1339 (WP-DQ): a lone line over most of the measure is set in (a list item's run-on
    // after a display), not set right: lines set right are short.
    const longLone =
      infos.length === 1 &&
      lineRight(first.line) - first.line.box.x > RIGHT_LONE_SHARE * (frame.right - frame.left);
    if (
      !oneLeft &&
      !longLone &&
      lg > BLOCKQUOTE_MIN_EM * B &&
      lg > RIGHT_ALIGN_RATIO * Math.max(rg, frame.edgeTol)
    )
      attrs.align = "right";
    // Block quote: every line inset by BLOCKQUOTE_MIN_EM and the right edge inset or ragged.
    // A lone line at the paragraph indent is an ordinary short paragraph.
    else if (
      infos.every((i) => i.left - frame.left >= BLOCKQUOTE_MIN_EM * B) &&
      (rg > frame.edgeTol || !frame.justified) &&
      !(infos.length === 1 && near(first.left, frame.indent)) &&
      // W-1453 (new in WP-DW): nor a lone line that ends on an operator ("… y +"): a display's
      // first row, set in to its formula's place, goes on in the next block.
      !(infos.length === 1 && OPERATOR_END.test(first.line.text))
    )
      attrs.blockquote = true;
  }
  if (isSmallType(size, stats) && !wordsLarger(infos, stats)) attrs.small = true;
  if (near(first.left, frame.indent) && !near(first.left, frame.left)) attrs.indented = true;
  if (first.line.dropcap) attrs.dropcap = true;
  return attrs;
}
