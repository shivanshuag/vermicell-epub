// W-114 float regions (changed in paper round), with the W-92 display-equation clause: the
// parts of a page that are output as a picture of the page instead of as text. Runs per page
// after S5 (furniture) and before S6, on the S3 lines, the extractor's images and its vector
// paths. It finds:
//   - figures: a cluster of painted paths and/or pictures, with the small text drawn inside it
//     (tick labels, legends) and next to it (axis titles);
//   - tables: a stack of rules (booktabs) or a ruled grid, or the rows of short cells under or
//     over a "Table N" caption;
//   - algorithm and listing boxes: a stack of rules with an "Algorithm N" caption;
//   - display equations (W-92): an inset line (or a few close lines) mostly in maths fonts, with
//     its printed number "(1.2)" at the margin kept as text.
// The lines inside a region are marked `furniture: "float"` so no later stage reads them as
// body text; the caption stays body text and S16 (s16-images.ts) attaches it to the picture.

import { SIX_INCH_CHARS } from "@vermicell/epub-narrow/fit";
import {
  CAPTION_MAX_GAP_LP,
  DISPLAY_TYPE_RATIO,
  EQUATION_JOIN_LP,
  EQUATION_MATH_FRACTION,
  EQUATION_MIN_INSET_EM,
  FLOAT_AXIS_REACH_EM,
  FLOAT_CLUSTER_GAP_EM,
  FLOAT_EDGE_RULE_APART_LP,
  FLOAT_GRID_EVEN_RATIO,
  FLOAT_GRID_MIN_LINES,
  FLOAT_LABEL_REACH_LP,
  FLOAT_MAX_RENDER_PX,
  FLOAT_MIN_HEIGHT_EM,
  FLOAT_MIN_PATHS,
  FLOAT_MIN_WIDTH_EM,
  FLOAT_PAD_PT,
  FLOAT_PROSE_MIN_WORDS,
  FLOAT_RENDER_SCALE,
  FLOAT_TINT_THIN_EM,
  FLOAT_ZOOM_MAX_AREA,
  FLOAT_ZOOM_PX,
  HEADING_SIZE_RATIO,
  INLINE_PIECE_GAP_EM,
  MATH_CHAR_PAGE_FRACTION,
  MAX_PATHS_PER_PAGE,
  REPEAT_IMAGE_POS_TOL,
  REPEAT_RULE_EDGE_SHARE,
  REPEAT_RULE_MIN_PAGES,
  RULE_MAX_THICK_PT,
  RUN_ON_LEFT_EM,
  RUN_ON_PITCH_LP,
  RUN_ON_RIGHT_EM,
  SPACE_MIN_EM,
  SUPSUB_SIZE_RATIO,
  TAB_GAP_EM,
  TABLE_ALIGN_TOL,
  TABLE_MIN_CELL_ROWS,
  TABLE_MIN_ROWS,
  TEXT_PANEL_MIN_SIZE,
} from "../constants.ts";
import type { EpubImage } from "../epub/model.ts";
import { encodePng } from "../epub/png.ts";
import type {
  Block,
  BookStats,
  Box,
  FigureBlock,
  FloatRegion,
  Inline,
  Line,
  LineRun,
  ListBlock,
  PageLines,
  PageRenderer,
  Paragraph,
  ParagraphBlock,
  PathBox,
  Run,
  TableGrid,
  VerseBlock,
} from "../types.ts";
import { baseFontName, isFallbackSymbolFont } from "./fonts.ts";
import { lineText } from "./s2-characters.ts";
import { PICTURE_MARK } from "./s3-inline-pictures.ts";
import { hangs as hangingSign, hasStrayPrime } from "./s3-lines.ts";
import { mathReading, plainScripts, termText } from "./s3-scripts.ts";
import { ARTIFACT_EDGE_SHARE } from "./s5-furniture.ts";
import { runsOn } from "./s6-flow.ts";
import { type ColumnGrid, columnGrid, orderPage } from "./s6-reading-order.ts";
import { computeBookStats, isSmallType, printedHeads, smallTypeCut } from "./s7-statistics.ts";
import { allMono, buildParagraphs } from "./s9-paragraphs.ts";
import { speechDashes } from "./s9-speech.ts";
import { appendParagraph } from "./s12-joins.ts";
import { buildLexicon, resolveHyphens } from "./s13-hyphenation.ts";
import {
  boxDiagrams,
  closedGrid,
  closedRows,
  GRID_MIN_ROWS,
  inRuledCell,
  textGrid,
  writes,
} from "./s16-diagrams.ts";
import { edgeText } from "./s16-figure-edges.ts";
import { floatAlt, repairEquationAlt } from "./s16-float-alt.ts";
import { encodeImage } from "./s16-images.ts";
import { labelWords } from "./s16-label-words.ts";
import { letteredPanels, placeLetteredPanels } from "./s16-lettered-panels.ts";
import { photoTable } from "./s16-photo-tables.ts";
import { ruledRtlTables } from "./s16-ruled-rtl.ts";
import { sideCaptions } from "./s16-side-captions.ts";
import {
  contentPictures,
  cutStackedFigure,
  labelledPicture,
  placePictures,
} from "./s16-table-pictures.ts";
import { COLUMN_GAP_EM, cellInlines, joinedBorders, seriesGrid, tableGrid } from "./s16-tables.ts";
import { inlineText, linesToInlines } from "./s18-inlines.ts";
import { CJK_CHAR } from "./scripts.ts";

export interface FloatMetrics {
  /** B: the most common text size (by characters). */
  bodySize: number;
  /** LP: the most common baseline step of body-size lines. */
  linePitch: number;
  /** The largest size smaller than body type (smallTypeCut in S7). */
  smallSize?: number;
  /** W-2065: the book's body type is a typewriter face (a typescript). */
  monoBody?: boolean;
  /** W-1890, W-1892: the book's columns as S6 will find them, made when first asked for. */
  grid?: () => ColumnGrid;
}

export interface FloatsResult {
  pages: PageLines[];
  floats: FloatRegion[];
  /**
   * W-92 (changed in paper round): pages still maths-heavy with display equations taken out;
   * (changed in WP-Q) counting only maths outside sentences (strayMathChars).
   */
  mathPages: number;
  textPages: number;
  /** W-181 (WP-P): stray maths characters over the book's body characters on text pages. */
  strayShare: number;
  rules: Record<string, number>;
}

// W-140: Chinese columns and headings.
const TABLE_PREFIX_LINES = 2;
const COLUMN_SIZE_TOL_PT = 1;
const COLUMN_END_TOL_EM = 2;

/** W-1854: the minimum width of a standalone horizontal rule, in body em. */
const RULE_MIN_LENGTH_EM = 3;
/** W-1854: allowance for rounding at the joins and the edge of a final column. */
const TAIL_JOIN_PT = 1;
/** W-1854: space for a single character between the edges and between rules. */
const TAIL_MIN_EM = 1;
/** W-1854: a header and at least three values. */
const TAIL_MIN_LINES = 4;
/** W-1854: rows must agree to less than half a body em. */
const TAIL_ROW_EM = 0.4;

// W-2560: complete frames, each with one title above its own steps.
const ALGORITHM_FRAME_RULES = 3;
const ALGORITHM_MIN_FRAMES = 2;
const ALGORITHM_TITLE_LINES = 1;
const ALGORITHM_TITLE_MAX_LP = 2;
const ALGORITHM_TITLE_INSET_EM = 1;
const ALGORITHM_BODY_MIN_LP = 2;
const ALGORITHM_BODY_MIN_LINES = 2;

/** W-1337: two panels side by side this close (× B) may be one figure. */
const FIGURE_PAIR_GAP_EM = 5;
/** W-1337: sideways text this close (× B) beside a figure is its labels. */
const ROTATED_LABEL_REACH_EM = 2;
/** W-1411: an axis title's word drawn as outlines is at most this share of its figure's width. */
const AXIS_TITLE_MAX_SHARE = 0.5;
/** W-1337: a panel label under a figure is at most this many lines. */
const PANEL_LABEL_LINES = 2;
/** W-1336: blocks starting this close (points) share a column start. */
const COLUMN_START_TOL = 2;
/** W-940: a caption's next line within this many body line pitches (LP) is on the body's grid. */
const CAPTION_GRID_SLACK = 1.05;
/** W-1457: a caption's run-on line (lower case after a mid-sentence end) within this many sizes. */
const CAPTION_RUN_ON_STEP = 2;
/** W-2166: a hanging caption's lines start within this many ems of the text after its label. */
const CAPTION_HANG_EM = 0.5;
/** W-2168: a caption's part in the next column starts its row within this share of a size. */
const CAPTION_COLUMN_LEVEL_EM = 0.25;
/** W-2168: full lines of a caption's columns are of one width, within this share. */
const CAPTION_COLUMN_WIDTH_TOL = 0.05;
/** W-2168: past a caption's columns, the next line is this many of the caption's steps away. */
const CAPTION_COLUMN_BLANK = 1.2;
/** W-940: only a caption in type at most this share of the body size runs on at the body's pitch. */
const CAPTION_GRID_SMALL = 0.9;
/** W-941: tiled cell fills cover at least this share of their grid's area. */
const CELL_TILE_SHARE = 0.95;
/** W-2372: the next line of a paragraph is at most this many of its size below the last. */
const CAPTION_POINTER_STEP = 1.6;
/** W-980: a label's title lies within this many of the larger size below the label's baseline. */
const LABEL_TITLE_STEP = 2.2;
/** W-981: a legend key is at most this many body sizes wide (a swatch, a line sample). */
const LEGEND_KEY_MAX_EM = 3;
/** W-981: keys in a column follow on within this many line pitches of the last. */
const LEGEND_KEY_STEP_LP = 3;
/** W-1268 (WP-CT): steps in a row from a row to the next where both columns run on. */
const COLUMN_FLOW_ROWS = 2;

/**
 * The caption words. W-861 (new in WP-AQ): those of other languages too ("Figura", "Abbildung",
 * "Abb.", "Graphique", "Gráfico", "Grafik", "Schaubild", "Diagramm", "Tabla", "Tabelle",
 * "Tableau", "Tabella", "Tabela", "Cuadro", "Quadro", "Ilustración", "Mapa", "Karte", "Carte").
 */
const CAPTION_WORD =
  "fig(?:ure|ura|ur)?s?\\.?|tables?|tab\\.|algorithms?|alg\\.|listings?|scheme|chart|exhibit|plate|tab(?:la|ela|elle|leau|ella)s?|abb(?:ildung)?\\.?|graphiques?|gr[aá]fic[oa]s?|grafiken?|schaubild|diagramm|cuadros?|quadros?|ilustraci[oó]n|ilustra[cç][aã]o|illustration|mapa|karte|carte";
const CAPTION_NUMBER = "(?:[A-Z]?\\.?\\d+[a-z]?(?:[.-]\\d+)*|[IVXLC]+)";
/** "Figure 3:", "Fig. 3.", "Fig 3." (some journals), "Table 2:", "TABLE IV", "Algorithm 1", "Listing 2". */
export const CAPTION_START = new RegExp(
  `^(${CAPTION_WORD})\\s*${CAPTION_NUMBER}\\s*(?:[.:|—–-]|$)`,
  "iu",
);
/**
 * W-1146: a caption word and its number at the start, whatever follows or comes between
 * ("Tab.: 8 Messmodell", "Abb. 3"), for lists of figures and tables.
 */
export const CAPTION_OPENS = new RegExp(`^(${CAPTION_WORD})[\\s.:]*${CAPTION_NUMBER}\\b`, "iu");
/**
 * W-2076: a caption word and a number with a hyphen in it at the start ("Figure 4-3"), in which
 * CAPTION_START takes the hyphen for the mark after "4".
 */
const HYPHEN_NUMBER = new RegExp(`^(?:${CAPTION_WORD})\\s*\\d+(?:-\\d+)+(?=\\s)`, "iu");
/**
 * W-2076: a line that opens a running sentence with a float's name ("Figure 4-3 reveals that the
 * models ..."): a small letter after the number, body type, a sentence's words. Asked only where
 * the hyphen was read from its outline: before that the line was no caption either.
 */
function opensSentence(l: Line, m: FloatMetrics): boolean {
  if (!l.readHyphen) return false;
  const text = l.text.trim();
  const number = HYPHEN_NUMBER.exec(text)?.[0];
  return (
    number !== undefined &&
    /^\s+\p{Ll}/u.test(text.slice(number.length)) &&
    Math.abs(l.size - m.bodySize) < 0.5 &&
    !boldLine(l) &&
    words(text) >= FLOAT_PROSE_MIN_WORDS
  );
}
/**
 * W-2372: a line that holds a float's name alone ("Figure 3.") is the end of a sentence that points
 * to it when the line right above, at the same start and in the same size, is a sentence's words,
 * has no stop and had no room for the next one ("… and the farthest point of the section. See").
 */
function endsPointer(l: Line, lines: Line[]): boolean {
  if (!CAPTION_LABEL.test(l.text.trim().replace(/[.:]$/, "")) || boldLine(l)) return false;
  const above = lines.findLast(
    (o) => o.baseline < l.baseline - 0.5 * l.size && xOverlap(o.box, l.box) > 0,
  );
  return (
    above !== undefined &&
    l.baseline - above.baseline <= CAPTION_POINTER_STEP * l.size &&
    Math.abs(above.box.x - l.box.x) < 0.5 * l.size &&
    Math.abs(above.size - l.size) < 0.5 &&
    words(above.text) >= FLOAT_PROSE_MIN_WORDS &&
    wrapsInto(above, l, lines)
  );
}
/** "Figure 3", "Table 1" with nothing after the number: the label part of CAPTION_START. */
export const CAPTION_LABEL = new RegExp(`^(${CAPTION_WORD})\\s*${CAPTION_NUMBER}$`, "iu");
/**
 * W-114 (changed in WP-E): a caption whose label is set apart by its face alone, with no
 * colon or stop after the number ("**Table 1** Conventional breast cancer ..."): the bold runs
 * that start the line are the whole label, and plain text follows on the line. Prose that
 * names a table ("Table 1 shows") is not set in bold.
 */
function boldLabel(l: Line): boolean {
  const runs = l.runs.filter((r) => r.text.trim());
  const k = runs.findIndex((r) => !r.style.bold);
  if (k < 1) return false;
  const label = runs
    .slice(0, k)
    .map((r) => r.text.trim())
    .join(" ");
  return (
    CAPTION_LABEL.test(label) &&
    /\p{L}/u.test(
      runs
        .slice(k)
        .map((r) => r.text)
        .join(""),
    )
  );
}
/**
 * W-1765: a caption set in the table's own top band: a line that opens in bold with a caption
 * word, its number and a title, and the lines under it at the same start, alone in a filled band
 * that runs past their ends. Returns the band's lines, top to bottom.
 */
function bandCaption(
  l: Line,
  lines: Line[],
  bands: Box[],
): { lines: Line[]; band: Box } | undefined {
  const opens = l.runs.find((r) => r.text.trim());
  if (!opens?.style.bold || !CAPTION_OPENS.test(opens.text.trim())) return undefined;
  if (words(opens.text) < BAND_CAPTION_MIN_WORDS) return undefined;
  for (const b of bands) {
    if (!centreIn(l.box, b)) continue;
    const held = lines.filter((o) => centreIn(o.box, b)).sort((o, p) => o.baseline - p.baseline);
    if (
      held[0] === l &&
      b.height <= (held.length + BAND_PAD_LINES) * l.size * BAND_LEADING &&
      held.every(
        (o, i) =>
          b.x <= o.box.x &&
          right(b) >= right(o.box) &&
          Math.abs(o.box.x - l.box.x) < 0.5 * l.size &&
          (i === 0 || o.baseline - (held[i - 1] as Line).baseline > 0.5 * l.size),
      )
    )
      return { lines: held, band: b };
  }
  return undefined;
}
/** W-1765: the page's filled bands: fills of one extent, each starting where the last ends, are one. */
function fillBands(paths: PathBox[], B: number): Box[] {
  const fills = paths
    .filter((p) => p.fill && p.box.height > RULE_MAX_THICK_PT && p.box.width > p.box.height)
    .map((p) => p.box)
    .sort((a, b) => a.y - b.y);
  const out: Box[] = [];
  for (const f of fills) {
    const at = out.findIndex(
      (o) =>
        Math.abs(o.x - f.x) <= 1 &&
        Math.abs(right(o) - right(f)) <= 1 &&
        Math.abs(bottom(o) - f.y) <= 1,
    );
    if (at >= 0) out[at] = union([out[at] as Box, f]);
    else out.push(f);
  }
  return out.filter((b) => b.height > B);
}
export const KIND_OF_CAPTION = (text: string): FloatRegion["kind"] =>
  /^(tab|cuadro|quadro)/i.test(text) ? "table" : /^(alg|list)/i.test(text) ? "algorithm" : "figure";

/** Maths fonts (W-03) plus the MathType and Word equation fonts the garble test also knows. */
const MATH_FONT =
  /CMMI|CMSY|CMEX|CMBSY|MSAM|MSBM|EUFM|EUSM|rsfs|Symbol|STIX.*Math|Cambria ?Math|Math|MTMI|MTSY|MTEX|MT ?Extra|Euclid|LMMath|TeXGyre.*Math|NewCM.*Math|txsy|txex|pxsy|pxex|esint|wasy|stmary|bbm|dsrom/i;
const MATH_SYMBOL = /[∀-⋿⟀-⟯⦀-⧿⨀-⫿\u{1d400}-\u{1d7ff}±×÷=<>^|∼≈≤≥∑∏∫√∂∇]/u;
const GREEK = /[Ͱ-Ͽ]/u;
/** W-2297: how far a column's line and an equation number may differ at the column's edge. */
const NUMBER_EDGE_EM = 0.5;
/** An equation number at the margin: "(1)", "(1.2)", "(A.3)", "(2a)", "(*)". */
// MathType's private encoding draws the brackets as "ð" and "Þ" (W-92 garble, paper round).
const EQ_NUMBER = /^[(ð]\s*((?:[A-Z]\.?)?\d+(?:\.\d+)*[a-z]?|[ivx]+|\*+|[A-Z])\s*[)Þ]$/;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const words = (t: string) => t.match(/\S+/g)?.length ?? 0;
/**
 * W-92 (changed in WP-HC, W-2139): the words of a maths row, a word that starts with a symbol
 * and its combining mark ("e⃗)dτ", "x̃") counted with the word before it, as the row read
 * before W-2139 gave that word its space back.
 */
export const mathWords = (t: string) => words(t) - (t.match(/(?<=\S\s+)\S\p{M}/gu)?.length ?? 0);
/** W-140 (WP-T3): a short table cell has at most this many words. */
const TABLE_CELL_MAX_WORDS = 3;
/** W-300: prose words a panel's caption holds after its label ("(a) Joint density …"). */
const PANEL_CAPTION_MIN_WORDS = 2;
/** W-302: a display row's pieces share its baseline within this × their size. */
const ROW_MATE_BASELINE_EM = 0.15;
/** W-262: a paragraph's first line starts this many ems (of the caption's size) right of the
 * line under it; a caption's own lines start flush or hang the other way. */
const CAPTION_INDENT_EM = 0.5;
/** W-361: the width a drawn data line needs before a stack of rules reads as a chart. */
const CHART_LINE_MIN_EM = 4;
/** W-361: how near a stroke's edge must sit to a rule to be on it (a cell's frame). */
const RULE_ON_TOL_PT = 1.5;
/** W-822: a block of running text inside a figure has at least this many lines. */
const SIDE_TEXT_MIN_LINES = 4;
/** W-822: its lines' baselines are under this × their size apart (set solid to loose leading). */
const SIDE_TEXT_PITCH = 1.6;
/** W-822: its inner lines hold at least this many words of letters (a label holds fewer). */
const SIDE_TEXT_LINE_WORDS = 3;
/** W-1162: a paragraph space, in the line's size, a block's next paragraph sits within. */
const SIDE_TEXT_PARA_GAP = 2.5;
/** W-1161: a line pitch, in its size, within which a line carries on the one above. */
const FLOW_PITCH = 1.6;

interface Cell {
  x0: number;
  x1: number;
  words: number;
}

/** W-140 (WP-T3): a line's cells, its runs split at gaps of TAB_GAP_EM or more. */
function cellsOf(l: Line): Cell[] {
  const out: Cell[] = [];
  const runs = [...l.runs].sort((a, b) => a.x - b.x);
  for (const u of runs) {
    const last = out.at(-1);
    const gap = last ? u.x - last.x1 : Number.POSITIVE_INFINITY;
    // Runs that touch are one word ("0", ".", "85").
    const own = words(u.text) - (gap < SPACE_MIN_EM * l.size && /^\S/.test(u.text) ? 1 : 0);
    if (last && gap < TAB_GAP_EM * l.size) {
      last.x1 = Math.max(last.x1, u.x + u.width);
      last.words += own;
    } else out.push({ x0: u.x, x1: u.x + u.width, words: words(u.text) });
  }
  return out;
}
/**
 * The text's length without white space, as `t.replace(/\s/g, "").length` (speed round: no new
 * string). Every character `\s` matches is one UTF-16 unit.
 */
export function nonSpace(t: string): number {
  let n = 0;
  for (let i = 0; i < t.length; i++) if (!isSpaceUnit(t.charCodeAt(i))) n++;
  return n;
}
function isSpaceUnit(c: number): boolean {
  return (
    c === 0x20 ||
    (c >= 0x09 && c <= 0x0d) ||
    (c >= 0x80 &&
      (c === 0xa0 ||
        c === 0x1680 ||
        (c >= 0x2000 && c <= 0x200a) ||
        c === 0x2028 ||
        c === 0x2029 ||
        c === 0x202f ||
        c === 0x205f ||
        c === 0x3000 ||
        c === 0xfeff))
  );
}

export function union(boxes: Box[]): Box {
  let x = Number.POSITIVE_INFINITY;
  let y = Number.POSITIVE_INFINITY;
  let r = Number.NEGATIVE_INFINITY;
  let b = Number.NEGATIVE_INFINITY;
  for (const box of boxes) {
    x = Math.min(x, box.x);
    y = Math.min(y, box.y);
    r = Math.max(r, right(box));
    b = Math.max(b, bottom(box));
  }
  return { x, y, width: r - x, height: b - y };
}

function near(a: Box, b: Box, gx: number, gy = gx): boolean {
  return (
    a.x - gx <= right(b) && b.x - gx <= right(a) && a.y - gy <= bottom(b) && b.y - gy <= bottom(a)
  );
}

const centreIn = (l: Box, b: Box, tol = 1) => {
  const cx = l.x + l.width / 2;
  const cy = l.y + l.height / 2;
  return cx >= b.x - tol && cx <= right(b) + tol && cy >= b.y - tol && cy <= bottom(b) + tol;
};

/** `a` holds `b` whole (within a point). */
const holdsBox = (a: Box, b: Box) =>
  a.x <= b.x + 1 && a.y <= b.y + 1 && right(a) >= right(b) - 1 && bottom(a) >= bottom(b) - 1;
const xOverlap = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
const yOverlap = (a: Box, b: Box) => Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);

/** B and LP from the whole book, before S7 exists. */
export function floatMetrics(pages: PageLines[]): FloatMetrics {
  const sizes = new Map<number, number>();
  const fine = new Map<number, number>();
  const mono = new Map<number, number>();
  for (const p of pages)
    for (const l of p.lines) {
      if (l.furniture) continue;
      const k = Math.round(l.size * 2) / 2;
      sizes.set(k, (sizes.get(k) ?? 0) + nonSpace(l.text));
      if (allMono(l)) mono.set(k, (mono.get(k) ?? 0) + nonSpace(l.text));
      const f = Math.round(l.size * 10) / 10;
      fine.set(f, (fine.get(f) ?? 0) + nonSpace(l.text));
    }
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 10;
  const steps: number[] = [];
  for (const p of pages) {
    const body = p.lines
      .filter((l) => !l.furniture && Math.abs(l.size - bodySize) < 0.6 && !l.tabBefore)
      .sort((a, b) => a.baseline - b.baseline);
    for (let i = 1; i < body.length; i++) {
      const a = body[i - 1] as Line;
      const b = body[i] as Line;
      const step = b.baseline - a.baseline;
      if (xOverlap(a.box, b.box) > 0 && step > 0.9 * bodySize && step < 2.5 * bodySize)
        steps.push(Math.round(step * 4) / 4);
    }
  }
  steps.sort((a, b) => a - b);
  const linePitch = steps[Math.floor(steps.length / 2)] ?? bodySize * 1.2;
  const monoBody = 2 * (mono.get(bodySize) ?? 0) > (sizes.get(bodySize) ?? 0);
  return { bodySize, linePitch, smallSize: smallTypeCut(fine, bodySize), monoBody };
}

function isMathRun(r: Run, fonts: PageLines["fonts"]): boolean {
  if (r.style.math) return true;
  const name = baseFontName(fonts[r.font]?.name ?? "");
  // W-1881: words and figures in a system's symbol font are no maths; signs alone still count.
  return MATH_FONT.test(name) && !(isFallbackSymbolFont(name) && /[\p{L}\p{Nd}]/u.test(r.text));
}

/** W-1916: a list's bullet with nothing beside it. */
const LONE_BULLET = /^[•‣▪●■◦]$/u;

/** W-03's maths-block characters, for the page count. */
const MATH_BLOCK = /[∀-⋿⟀-⟯⦀-⧿⨀-⫿\u{1d400}-\u{1d7ff}]/u;

/** W-92: how far apart two rows of maths are with a line of prose between them, in line pitches. */
const PARTED_PITCHES = 1.8;
/** W-2367: how much of a frame's width a rule or fill of the frame spans. */
const FRAME_PIECE_MIN = 0.9;
/** W-2367: how far a drawn bullet stands before its line, × the body size. */
const BULLET_GAP_MAX_EM = 3;
/** W-2367: the mark of a list's item, alone or before its text. */
const LIST_MARK = /^\s*(?:[•●○◦▪■–—*\uF0B7]|\(?\p{Nd}{1,2}[.)])(?:\s|$)/u;
/** A letter of the mathematical alphabets. */
const MATHS_ALPHABET = /[\u{1d400}-\u{1d7ff}]/u;
/** W-2300: the bar of a drawn root, whose pieces read as one ligature after another. */
const ROOT_BAR = /(?:ffi|\uFB03){3,}/gu;

/**
 * Characters of a line in maths fonts or maths symbols (W-03, W-92). `strict` counts W-03's
 * signals only; otherwise Greek letters and operators such as = < > count too (displays).
 */
export function mathChars(line: Line, fonts: PageLines["fonts"], strict = false): number {
  let n = 0;
  // W-1861: on a line with prose words beside its inline pictures (W-1782), each picture is one
  // sign, whatever its alt text says: the formula is drawn in the sentence, and its alt must
  // not make the sentence a display. A row of pictures and signs alone keeps their alt.
  const pictures = line.text.includes("\uFFF9");
  const words =
    (line.text.replace(PICTURE_MARK, " ").match(/(?<!\p{L})\p{Ll}{3,}(?!\p{L})/gu) ?? []).length >=
    2;
  const prose = pictures && words;
  for (const r of line.runs) {
    const m = isMathRun(r, fonts);
    let text = r.text;
    if (prose && text.includes("\uFFF9")) {
      n += (text.match(PICTURE_MARK) ?? []).length;
      text = text.replace(PICTURE_MARK, "");
    }
    // W-2290: a letter nobody can read among maths letters is one of theirs.
    const unread = !strict && MATHS_ALPHABET.test(text);
    // W-2300 (new in WP-IG): the bar of a drawn root is maths, though its font names each piece
    // of it as a ligature of letters: no word repeats one.
    if (!strict && !m) {
      const bars = text.match(ROOT_BAR);
      if (bars) {
        n += bars.join("").length;
        text = text.replace(ROOT_BAR, "");
      }
    }
    for (const ch of text) {
      if (/\s/.test(ch)) continue;
      if (unread && ch === "\uFFFD") {
        n++;
        continue;
      }
      // W-2136: on a line with prose words, an accent over a symbol is that symbol's, not a sign
      // of its own: a sentence with vector arrows on its letters ("we write x⃗ = (x1, …, xn)")
      // counted its maths twice. A row of maths alone still counts its accents.
      if (words && /\p{M}/u.test(ch)) continue;
      if (m || (strict ? MATH_BLOCK.test(ch) : MATH_SYMBOL.test(ch) || GREEK.test(ch))) n++;
    }
  }
  return n;
}

/** Column frames from the page's prose lines (long, body-size): [left, right] intervals. */
export function frames(lines: Line[], m: FloatMetrics, tabs = false): Box[] {
  // W-1265: `tabs` counts lines after a tab gap too (a column whose baselines S3 joined to
  // the column beside it starts every line after a tab).
  // W-1387 (new in WP-DS): a display row with a big sign hanging in it (a sum over limits set
  // in script type) is no line of a column, however wide: since W-1385 it stands at body size
  // on its own baseline, and three centred sums made a frame of their own, the displays'
  // inset measured from it.
  const prose = lines.filter(
    (l) =>
      Math.abs(l.size - m.bodySize) < 1 &&
      l.box.width >= 12 * m.bodySize &&
      (tabs || !l.tabBefore) &&
      !displayRow(l),
  );
  const out: Array<{ box: Box; n: number; ls: Line[] }> = [];
  for (const l of prose) {
    const f = out.find(
      (o) =>
        Math.abs(o.box.x - l.box.x) < 2 * m.bodySize &&
        Math.abs(right(o.box) - right(l.box)) < 2 * m.bodySize,
    );
    if (f) {
      f.n++;
      f.box = union([f.box, l.box]);
      f.ls.push(l);
    } else out.push({ box: { ...l.box }, n: 1, ls: [l] });
  }
  // A column is many lines with one left and one right; paragraph-end lines are not.
  const min = Math.max(3, 0.08 * prose.length);
  const kept = out.filter((o) => o.n >= min);
  // W-2297: a frame of paragraph ends or long displays stops short of its column. Where a line
  // from its left edge ends level with an equation number set past its right edge, and no
  // prose starts there, the column reaches to the number.
  for (const f of kept)
    for (const n of lines)
      if (
        n.box.x > right(f.box) - m.bodySize &&
        EQ_NUMBER.test(n.text.trim()) &&
        lines.some(
          (l) =>
            Math.abs(l.box.x - f.box.x) <= NUMBER_EDGE_EM * m.bodySize &&
            Math.abs(right(l.box) - right(n.box)) <= NUMBER_EDGE_EM * m.bodySize,
        ) &&
        !prose.some((l) => l.box.x > right(f.box) - m.bodySize)
      )
        f.box = { ...f.box, width: right(n.box) - f.box.x };
  // A narrower frame inside a fuller one is a run of short lines (list items, paragraph
  // ends), not a column, unless a sibling column stands beside it.
  // W-1306: beside it means level with it: some line of the one shares its height with a line
  // of the other. Paragraph ends at the left margin and a stack of display rows set in the
  // middle lie on rows of their own, one under another, and are no two columns.
  const level = (a: Line[], b: Line[]) =>
    a.some((x) =>
      b.some(
        (y) =>
          Math.min(bottom(x.box), bottom(y.box)) - Math.max(x.box.y, y.box.y) >
          0.5 * Math.min(x.box.height, y.box.height),
      ),
    );
  return kept
    .filter(
      (f) =>
        !kept.some(
          (g) => g !== f && g.n > f.n && g.box.x <= f.box.x + 2 && right(g.box) >= right(f.box) - 2,
        ) || kept.some((h) => h !== f && xOverlap(h.box, f.box) <= 0 && level(h.ls, f.ls)),
    )
    .map((o) => o.box);
}

/** W-1387: a row holding a hanging big sign and fewer than three words of prose. */
function displayRow(l: Line): boolean {
  if (!l.runs.some((r) => hangingSign(r) || hangsByBox(r))) return false;
  return (l.text.match(/(?:^|\s)[(“"‘']?\p{Ll}{3,}[)”"’',.;:]*(?=\s|$)/gu) ?? []).length < 3;
}

/** The narrowest frame (column) holding x; else the page's text extent. */
function frameAt(x: number, fs: Box[], lines: Line[]): { left: number; right: number } {
  const holding = fs.filter((f) => x >= f.x - 2 && x <= right(f) + 2);
  holding.sort((a, b) => a.width - b.width);
  const f = holding[0];
  if (f) return { left: f.x, right: right(f) };
  const text = lines.length ? union(lines.map((l) => l.box)) : { x: 0, y: 0, width: 0, height: 0 };
  return { left: text.x, right: right(text) };
}

/** W-270: the narrowest frame holding the whole box (± 2 pt); else the page's text extent. */
function frameAround(box: Box, fs: Box[], lines: Line[]): { left: number; right: number } | null {
  const holding = fs.filter((f) => box.x >= f.x - 2 && right(box) <= right(f) + 2);
  holding.sort((a, b) => a.width - b.width);
  const f = holding[0];
  if (f) return { left: f.x, right: right(f) };
  if (!lines.length) return null;
  const text = union(lines.map((l) => l.box));
  return { left: text.x, right: right(text) };
}

// ---------------------------------------------------------------------------------------------
// Captions

interface Caption {
  lines: Line[];
  box: Box;
  kind: FloatRegion["kind"];
  used?: boolean;
  /** W-1765: the filled band it is set in. */
  band?: Box;
  /** W-2168: its first column, when it goes on in the next. */
  column?: Box;
  /** W-2083: "Table I" in a cell, a pointer to another table. */
  cell?: boolean;
}

/** W-262: a line ends a sentence (a stop, maybe a closing quote or bracket after it). */
const sentenceEnd = (t: string) => /[.!?]["')\]’”]?$/.test(t.trim());

/**
 * W-262 (WP-I): `n` is a paragraph's first line: the next line down at the same size and pitch,
 * in its column, starts CAPTION_INDENT_EM or more left of it.
 */
function paragraphIndent(n: Line, sorted: Line[], size: number): boolean {
  const under = sorted.find(
    (o) =>
      o !== n &&
      o.baseline > n.baseline &&
      o.baseline - n.baseline <= 1.6 * Math.max(n.size, o.size) &&
      Math.abs(o.size - n.size) <= 0.6 &&
      xOverlap(o.box, n.box) >= 0.5 * Math.min(o.box.width, n.box.width),
  );
  return under !== undefined && n.box.x - under.box.x >= CAPTION_INDENT_EM * size;
}

/**
 * W-114 (changed in fix round): a rule between two lines (a table's top rule under its caption,
 * at least as wide as the lines) parts them: the line under it is the table's ("IC SWE").
 */
function ruleBetween(a: Line, b: Line, rules: Box[]): boolean {
  return rules.some(
    (r) =>
      r.y > a.baseline &&
      r.y < b.box.y + 0.5 * b.box.height &&
      xOverlap(r, b.box) > 0 &&
      // A rule across the lines, not a link's underline under a word.
      r.width >= 0.8 * Math.max(b.box.width, a.box.width),
  );
}

/**
 * W-980 (new in WP-AX): the title under a caption label set alone on its line. A report sets
 * "Graphique 3.8" in small type and the chart's title under it in a larger one (or bold), a
 * little more than a line apart, so the run-on's same-size test left the label a caption on its
 * own and the title loose text (or pixels in the chart). The title is the first line below the
 * label in its column: within LABEL_TITLE_STEP × the larger size, flush with the label or centred
 * on it, in another size or weight, with words, no rule between, and no cell beside it on its row (a
 * piece of TABLE_CELL_MAX_WORDS words or fewer within 4 em: a table's head row under a bare
 * label is the table's; a column of prose beside the title is not its cell). Not when the label
 * has a piece on its own line just right of it, and not a body-size plain line of running text.
 */
function labelTitle(l: Line, sorted: Line[], rules: Box[], B: number): Line | undefined {
  // Alone on its line: nothing on its baseline just right of it ("Figure 10:" with its title
  // set after a tab is no lone label).
  if (
    sorted.some(
      (o) =>
        o !== l &&
        Math.abs(o.baseline - l.baseline) < 0.25 * l.size &&
        o.box.x >= right(l.box) - 1 &&
        o.box.x - right(l.box) < 4 * l.size,
    )
  )
    return undefined;
  const n = sorted.find(
    (o) => o !== l && o.baseline > l.baseline + 0.5 * l.size && xOverlap(o.box, l.box) > 0,
  );
  if (!n) return undefined;
  const em = Math.max(l.size, n.size);
  const t = n.text.trim();
  const centre = (b: Box) => b.x + b.width / 2;
  if (
    n.baseline - l.baseline > LABEL_TITLE_STEP * em ||
    (Math.abs(n.box.x - l.box.x) > em && Math.abs(centre(n.box) - centre(l.box)) > em) ||
    (Math.abs(n.size - l.size) <= 0.6 && boldLine(n) === boldLine(l)) ||
    !/\p{L}{2}/u.test(t) ||
    CAPTION_START.test(t) ||
    ruleBetween(l, n, rules) ||
    // nor a line of running text: body size, plain, FLOAT_PROSE_MIN_WORDS words or more
    (Math.abs(n.size - B) < 0.5 && !boldLine(n) && words(t) >= FLOAT_PROSE_MIN_WORDS)
  )
    return undefined;
  const mate = sorted.some(
    (o) =>
      o !== n &&
      o.row === n.row &&
      Math.abs(o.baseline - n.baseline) < 0.25 * n.size &&
      words(o.text) <= TABLE_CELL_MAX_WORDS &&
      ((o.box.x >= right(n.box) && o.box.x - right(n.box) < 4 * em) ||
        (right(o.box) <= n.box.x && n.box.x - right(o.box) < 4 * em)),
  );
  return mate ? undefined : n;
}

const boldLine = (l: Line) => l.runs.some((r) => r.text.trim() && r.style.bold);

/** W-2166: where the text after a caption's label starts, when a run of its own starts there. */
function labelHang(l: Line): number | undefined {
  const label = l.text.trimStart().match(CAPTION_START)?.[0].replace(/\s/g, "").length;
  if (!label) return undefined;
  let seen = 0;
  for (const r of l.runs) {
    if (!r.text.trim()) continue;
    if (seen >= label) return seen === label ? r.x : undefined;
    seen += r.text.replace(/\s/g, "").length;
  }
  return undefined;
}

/**
 * W-2166: `last` runs on into `n`: it ends no sentence, there was no room in its column for the
 * first word of `n`, and `n` is alone on its row (a table's header has cells beside it).
 */
function wrapsInto(last: Line, n: Line, lines: Line[]): boolean {
  if (sentenceEnd(last.text)) return false;
  const text = n.text.trim();
  const word = (n.box.width * (text.split(/\s+/)[0] ?? "").length) / Math.max(1, text.length);
  const others = lines.filter((o) => o !== n);
  const edge = Math.max(
    ...others.filter((o) => xOverlap(o.box, last.box) > 0).map((o) => right(o.box)),
  );
  return (
    right(last.box) + word > edge - 0.5 * last.size &&
    !others.some(
      (o) => Math.abs(o.baseline - n.baseline) < 0.5 * n.size && xOverlap(o.box, last.box) > 0,
    )
  );
}

/** W-2166: `b` is a mark drawn in a gap of the line, as large as a letter: the text has no word of it. */
function drawnMark(l: Line, b: Box): boolean {
  const x = b.x + b.width / 2;
  const letter = (side: number) => side > 0.4 * l.size && side < 1.2 * l.size;
  return (
    letter(b.width) &&
    letter(b.height) &&
    centreIn(b, l.box, 0) &&
    !l.runs.some((r) => r.text.trim() && x > r.x && x < r.x + r.width)
  );
}

/**
 * W-2168: a caption set in columns of its own under a figure as wide as the page: the lines beside
 * it that carry it on. The caption stops in the middle of a sentence; level with its first line,
 * across a gutter, starts a block of its size and width with as many lines, or one fewer, a
 * line on each of its rows, and blank above and below.
 */
function captionColumn(part: Line[], lines: Line[]): Line[] {
  const [first, second] = part;
  const last = part.at(-1);
  if (!first || !second || !last || sentenceEnd(last.text)) return [];
  const size = second.size;
  const box = union(part.map((l) => l.box));
  const pitch = (last.baseline - first.baseline) / (part.length - 1);
  if (!(pitch > 0)) return [];
  const level = (a: Line, b: Line) =>
    Math.abs(a.baseline - b.baseline) <= CAPTION_COLUMN_LEVEL_EM * size;
  const head = lines
    .filter((o) => !part.includes(o) && level(o, first) && o.box.x >= right(box) + 0.5 * size)
    .sort((a, b) => a.box.x - b.box.x)[0];
  if (!head || CAPTION_START.test(head.text.trim()) || boldLabel(head)) return [];
  const inColumn = lines
    .filter((o) => !part.includes(o) && xOverlap(o.box, head.box) > 0)
    .sort((a, b) => a.baseline - b.baseline);
  const at = inColumn.indexOf(head);
  const block = [head];
  for (const o of inColumn.slice(at + 1)) {
    if (o.baseline - (block.at(-1) as Line).baseline > CAPTION_COLUMN_BLANK * pitch) break;
    block.push(o);
  }
  if (block.length < 2 || block.length > part.length || block.length < part.length - 1) return [];
  const above = inColumn[at - 1];
  if (above && head.baseline - above.baseline <= CAPTION_COLUMN_BLANK * pitch) return [];
  const same = block.every(
    (o, i) =>
      level(o, part[i] as Line) &&
      Math.abs(o.size - size) <= 0.3 &&
      Math.abs(o.box.x - head.box.x) <= 0.5 * size,
  );
  const wide = union(block.map((o) => o.box)).width;
  return same && Math.abs(wide - box.width) <= CAPTION_COLUMN_WIDTH_TOL * box.width ? block : [];
}

/**
 * W-2168: `part`, a paragraph of its own, is the rest of `caption`: lines of it that stand under its
 * first line, or in a next column (`nextColumns`), whose lines end the caption. A line there with
 * lines of the first column after it was taken with the row beside it, and is another caption's.
 */
export function restOfCaption(part: Line[], caption: Line[]): boolean {
  const [first] = caption;
  if (!first || !part.length || !part.every((l) => l !== first && caption.includes(l)))
    return false;
  const at = caption.findIndex((l) => xOverlap(l.box, first.box) <= 0);
  const beside = at < 0 ? [] : caption.slice(at);
  const column = beside.length > 1 && beside.every((l) => xOverlap(l.box, first.box) <= 0);
  return part.every((l) => column || xOverlap(l.box, first.box) > 0);
}

/** W-2168: the words of `b` that are a caption's, and what is left of it without them. */
interface CaptionPiece {
  block: Block;
  content: Inline[];
  left?: ParagraphBlock;
}

/**
 * W-2168: `b` as a piece of the caption whose missing lines are `rest`: a paragraph, or a list ("B) or
 * with ..." at the start of a line), that holds nothing else, or the rows of a stanza that are its.
 */
function captionPiece(b: Block | undefined, rest: Line[]): CaptionPiece | undefined {
  const lines = b?.lines ?? [];
  if (b?.kind === "verse") {
    if (b.rows.length !== lines.length) return undefined;
    const mine = (at: number) => rest.includes(lines[at] as Line);
    const other = {
      ...b,
      rows: b.rows.filter((_, i) => !mine(i)),
      lines: lines.filter((_, i) => !mine(i)),
    };
    const own = { ...b, pageMarkers: [], rows: b.rows.filter((_, i) => mine(i)) };
    return {
      block: b,
      content: verseAsParagraph(own).content,
      ...(other.rows.length ? { left: verseAsParagraph(other) } : {}),
    };
  }
  if (!b || !lines.length || !lines.every((l) => rest.includes(l))) return undefined;
  if (b.kind === "paragraph") return { block: b, content: b.content };
  return b.kind === "list" ? { block: b, content: linesToInlines(lines) } : undefined;
}

/**
 * W-2168: the pieces that hold the rest of `caption`, in reading order: all that stands between
 * its first line and its last, or nothing. `have` holds the lines the figure's caption has by now. A
 * loose line inside the caption's columns that was not known as its line ("of Leish-" at the end
 * of a row, after a gap) is a piece of it too. Where one cannot go in (a raised letter or a sum's
 * limit, a block with other text), or belongs before what the caption has, no piece is joined: the
 * caption would skip words.
 */
export function restOfCaptionBlocks(
  blocks: Block[],
  caption: Line[],
  have: Set<Line>,
): CaptionPiece[] {
  const [first] = caption;
  const known = blocks.some((b) => b.kind === "paragraph" && restOfCaption(b.lines ?? [], caption));
  if (!first || !known) return [];
  // Its columns: the first, with what stands in its rows, and those W-2168 found beside it.
  const inFirst = caption.filter((l) => xOverlap(l.box, first.box) > 0);
  const beside = caption.filter((l) => !inFirst.includes(l));
  const apart = beside.length > 1 && caption.slice(-beside.length).every((l, i) => l === beside[i]);
  const columns: Line[][] = [apart ? inFirst : [...caption]];
  for (const l of apart ? beside : []) {
    const last = columns.at(-1) as Line[];
    if (columns.length > 1 && xOverlap(l.box, union(last.map((o) => o.box))) > 0) last.push(l);
    else columns.push([l]);
  }
  const step = CAPTION_COLUMN_LEVEL_EM * first.size;
  const boxes = columns.map((c) => union(c.map((l) => l.box)));
  const columnOf = (l: Line) => {
    const at = columns.findIndex((c) => c.includes(l));
    if (at >= 0 || l.pageIndex !== first.pageIndex) return at;
    const x = l.box.x + l.box.width / 2;
    return boxes.findIndex(
      (b, i) =>
        x >= b.x &&
        x <= right(b) &&
        columns[i]?.some((o) => l.baseline >= o.baseline - step) &&
        columns[i]?.some((o) => l.baseline <= o.baseline + step),
    );
  };
  const holder = new Map<Line, Block>();
  for (const b of blocks) for (const l of b.lines ?? []) if (columnOf(l) >= 0) holder.set(l, b);
  const lines = [...new Set([...caption, ...have, ...holder.keys()])].sort(
    (a, b) =>
      columnOf(a) - columnOf(b) ||
      (Math.abs(a.baseline - b.baseline) <= step ? a.box.x - b.box.x : a.baseline - b.baseline),
  );
  const rest = lines.slice(lines.findLastIndex((l) => have.has(l)) + 1);
  if (lines.length - rest.length !== have.size) return [];
  const out: CaptionPiece[] = [];
  for (const [i, l] of rest.entries()) {
    const piece = captionPiece(holder.get(l), rest);
    const next = rest[i + 1];
    if (
      !piece ||
      Math.abs(l.size - first.size) > 0.3 ||
      // Two pieces printed over each other have no order.
      (next && Math.abs(next.baseline - l.baseline) <= step && xOverlap(l.box, next.box) > 1)
    )
      return [];
    if (out.at(-1)?.block === piece.block) continue;
    if (out.some((o) => o.block === piece.block)) return [];
    out.push(piece);
  }
  return out;
}

/** W-2168: a caption and its next part; a word broken over the two is joined as W-52 decides. */
export function runTogether(caption: Inline[], part: Inline[], blocks: Block[]): Inline[] {
  const broken = /\p{L}[-‐]$/u.test(inlineText(caption).trimEnd());
  const content: Inline[] = [
    ...caption,
    broken ? { kind: "join", mark: "hyphen" } : { kind: "text", text: " " },
    ...part.filter((i) => i.kind !== "page"),
  ];
  if (broken)
    resolveHyphens(
      [{ kind: "paragraph", id: "", pageIndex: 0, content }],
      buildLexicon(blocks),
      false,
    );
  return content;
}

/** W-2168: the lines of every further column of a caption, now taken. */
function nextColumns(caption: Line[], lines: Line[], taken: Set<Line>): Line[] {
  const out: Line[] = [];
  let part = captionColumn(caption, lines);
  while (part.length && !part.some((o) => taken.has(o))) {
    for (const o of part) taken.add(o);
    out.push(...part);
    part = captionColumn(part, lines);
  }
  return out;
}

function findCaptions(
  lines: Line[],
  m: FloatMetrics,
  rules: Box[] = [],
  bands: Box[] = [],
  fills: Box[] = [],
): Caption[] {
  const out: Caption[] = [];
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x);
  const taken = new Set<Line>();
  let borders: Box[] | undefined;
  for (const l of sorted) {
    if (taken.has(l)) continue;
    const text = l.text.trim();
    const inBand = bandCaption(l, lines, bands);
    if (!CAPTION_START.test(text) && !boldLabel(l) && !inBand) continue;
    if (opensSentence(l, m) || endsPointer(l, sorted)) continue;
    // The caption starts its row within its column: nothing just to its left on the row.
    // (Changed in WP-O2) On its baseline: a column of text beside a figure's caption, its
    // lines at their own pitch, may share the caption's S3 row without sharing its baseline.
    const leftOf = lines.some(
      (o) =>
        o !== l &&
        o.row === l.row &&
        Math.abs(o.baseline - l.baseline) < 0.5 * l.size &&
        right(o.box) <= l.box.x + 1 &&
        l.box.x - right(o.box) < 1.5 * m.bodySize,
    );
    if (leftOf) continue;
    const caption = [l];
    taken.add(l);
    let last = l;
    // W-980 (new in WP-AX): a label alone on its line ("Graphique 3.8", "Abbildung 4") is set
    // over the caption's title in a type of its own; the title's lines are the caption's.
    let ref = l;
    const title = CAPTION_LABEL.test(text.replace(/[.:]$/, ""))
      ? labelTitle(l, sorted, rules, m.bodySize)
      : undefined;
    if (title) {
      caption.push(title);
      taken.add(title);
      last = ref = title;
    }
    const hang = labelHang(l);
    for (const n of inBand?.lines ?? []) if (n !== l) caption.push(n);
    for (const n of inBand?.lines ?? []) taken.add(n);
    for (const n of inBand ? [] : sorted) {
      if (taken.has(n) || n.baseline <= last.baseline) continue;
      const step = n.baseline - last.baseline;
      // W-940 (new in WP-AV): or within the body's line pitch: a small caption set on the
      // body's grid (9 pt lines 15 pt apart beside 12 pt text) is one caption, not its first
      // line alone with the rest woven into the text beside it. Only in type smaller than the
      // body's (CAPTION_GRID_SMALL × B): a "caption" in body type may be a paragraph that starts
      // with "Table 3 lists", and in double-spaced text it would run on through the paragraph.
      const grid =
        Math.max(last.size, n.size) <= CAPTION_GRID_SMALL * m.bodySize
          ? CAPTION_GRID_SLACK * m.linePitch
          : 0;
      // W-1457 (new in WP-DW): a caption line that stops mid-sentence and a next line that opens
      // in lower case, at the same start, are one sentence pushed apart by a raised or lowered
      // piece of maths (a fraction, a subscript): it reaches CAPTION_RUN_ON_STEP sizes.
      const runOn =
        !sentenceEnd(last.text) &&
        /^\p{Ll}/u.test(n.text.trim()) &&
        Math.abs(n.box.x - ref.box.x) < 0.5 * ref.size
          ? CAPTION_RUN_ON_STEP * Math.max(last.size, n.size)
          : 0;
      // W-2166: a caption set with its lines hanging from the text after its label, and widely
      // spaced: a line that starts there, under a line that is full, is the caption's next.
      const hanging =
        hang !== undefined &&
        hang - l.box.x > ref.size &&
        Math.abs(n.box.x - hang) <= CAPTION_HANG_EM * ref.size &&
        wrapsInto(last, n, sorted) &&
        !fills.some((b) => drawnMark(n, b))
          ? CAPTION_RUN_ON_STEP * Math.max(last.size, n.size)
          : 0;
      if (step > Math.max(1.6 * Math.max(last.size, n.size), grid, runOn, hanging)) break;
      if (
        Math.abs(n.size - ref.size) > 0.6 ||
        xOverlap(n.box, ref.box) < 0.3 * Math.min(n.box.width, ref.box.width)
      )
        continue;
      if (CAPTION_START.test(n.text.trim())) break;
      // W-262 (WP-I): a paragraph starts after a sentence's end: the next line is indented
      // from the one under it (a first-line indent), so the column's text resumes there.
      if (sentenceEnd(last.text) && paragraphIndent(n, sorted, ref.size)) break;
      // W-114 (changed in fix round): a rule between them (a table's top rule under its
      // caption, at least as wide as the lines) ends the caption: the line under it is the
      // table's ("IC SWE").
      if (ruleBetween(last, n, rules)) break;
      // W-1650: each cell may draw its own segment of the same border.
      if (KIND_OF_CAPTION(text) === "table") {
        borders ??= joinedBorders(rules);
        if (ruleBetween(last, n, borders)) break;
      }
      caption.push(n);
      taken.add(n);
      last = n;
    }
    // W-2168: its text goes on in the next column, and the one after. Looked for before its rows
    // are completed (below), which would take the next column's lines one by one over a narrow
    // gutter, and after, when a row of its own is in pieces.
    const figure = KIND_OF_CAPTION(text) === "figure";
    let beside = figure ? nextColumns(caption, lines, taken) : [];
    // W-114 (changed in WP-E): pieces of the caption's rows that sit right after it (a tab gap
    // inside the caption: "TABLE 4 | Univariate ..."). The reach is the one that keeps a
    // caption from starting just right of other text above (1.5 em), so the two agree.
    for (let k = 0; k < caption.length; k++) {
      let at = caption[k] as Line;
      for (;;) {
        const next = lines
          .filter(
            (o) =>
              !taken.has(o) &&
              o.row === at.row &&
              o.box.x >= right(at.box) - 1 &&
              o.box.x - right(at.box) < 1.5 * m.bodySize &&
              // (Changed in WP-R.) Not the next column's own caption, set beside this one
              // across a gutter under 1.5 em ("Table III. …" | "Table IV. …").
              !CAPTION_START.test(o.text.trim()) &&
              // (Changed in WP-B.) A piece whose size S3 took from a script ("2+1⟩−⟨σ" sized
              // as its subscript "2+1") is the row's when some run of it is the row's size.
              // (Changed in WP-O2.) A piece in the caption's own size is on its baseline
              // (within a quarter em, as W-24's shared baselines): the column of text beside a
              // figure's caption, at its own pitch, shares its S3 rows but not its baselines.
              ((Math.abs(o.size - at.size) <= 0.6 &&
                Math.abs(o.baseline - at.baseline) < 0.25 * at.size) ||
                (Math.abs(o.size - at.size) > 0.6 &&
                  o.runs.some((r) => Math.abs(r.size - at.size) <= 0.6))),
          )
          .sort((a, b) => a.box.x - b.box.x)[0];
        if (!next) break;
        caption.splice(++k, 0, next);
        taken.add(next);
        at = next;
      }
    }
    const column = union(caption.map((c) => c.box));
    if (figure && !beside.length) beside = nextColumns(caption, lines, taken);
    caption.push(...beside);
    out.push({
      lines: caption,
      box: union(caption.map((c) => c.box)),
      kind: KIND_OF_CAPTION(text),
      ...(inBand ? { band: inBand.band } : {}),
      ...(beside.length ? { column } : {}),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rules and graphics

const isHRule = (p: PathBox, m: FloatMetrics) =>
  p.box.height <= RULE_MAX_THICK_PT && p.box.width >= RULE_MIN_LENGTH_EM * m.bodySize;
const isVRule = (p: PathBox, m: FloatMetrics) =>
  p.box.width <= RULE_MAX_THICK_PT && p.box.height >= m.bodySize;

/** W-1761: a picture between two rules is at least this tall; less is a mark or an icon. */
export const FIGURE_MIN_EM = 4;
/** W-1765: a caption in a band has this many words; a cell "Table 7" alone is a cell. */
const BAND_CAPTION_MIN_WORDS = 4;
/** W-1765: a caption's band is as tall as its lines and this much padding, in lines. */
const BAND_PAD_LINES = 1.5;
const BAND_LEADING = 1.2;
const PANEL_CENTRE_EM = 2;
const AXIS_LABEL_EM = 3;
const TICK_ROWS = 3;
const INSET_IMAGE_SHARE = 0.8;

/** W-1670…1674: follow explicit caption geometry after graphics clustering. */
function captionedGraphics(
  page: PageLines,
  lines: Line[],
  cands: Candidate[],
  m: FloatMetrics,
  captionLines: Set<Line>,
  repeated: ReadonlySet<string>,
) {
  const B = m.bodySize;
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline);
  const named = (l: Line) =>
    CAPTION_START.test(l.text.trim()) && KIND_OF_CAPTION(l.text.trim()) === "figure";
  const cap = (rows: Line[]): Caption => ({
    kind: "figure",
    box: union(rows.map((l) => l.box)),
    lines: rows,
  });
  const mark = (rows: Line[]) => {
    for (const l of rows) captionLines.add(l);
  };
  const within = (l: Line, b: Box) => l.box.x >= b.x - 1 && right(l.box) <= right(b) + 1;

  // Independent, aligned captions are stronger evidence than a narrow gap between photos.
  for (const c of [...cands]) {
    if (c.kind !== "figure" || !c.raster) continue;
    const pics = page.images
      .filter((i) => holdsBox(c.box, i.box))
      .sort((a, b) => a.box.x - b.box.x);
    const [a, b] = pics;
    if (pics.length !== 2 || !a || !b || right(a.box) > b.box.x || Math.abs(a.box.y - b.box.y) > B)
      continue;
    const captions = pics.map(({ box }) => {
      const under = sorted.filter((l) => within(l, box) && l.box.y >= bottom(box) - 1);
      const head = under[0];
      if (!head || !named(head) || head.box.y - bottom(c.box) > CAPTION_MAX_GAP_LP * m.linePitch)
        return [];
      const rows = [head];
      for (const next of under.slice(1)) {
        const prev = rows.at(-1) as Line;
        if (
          sentenceEnd(prev.text) ||
          next.baseline - prev.baseline > m.linePitch + B ||
          next.size !== head.size ||
          Math.abs(next.box.x - head.box.x) > B ||
          named(next)
        )
          break;
        rows.push(next);
      }
      return rows;
    });
    if (captions.some((rows) => !rows.length)) continue;
    const [left, rightCap] = captions.map((rows) => rows[0] as Line);
    if (
      !left ||
      !rightCap ||
      Math.abs(left.baseline - rightCap.baseline) > B ||
      left.text.match(CAPTION_START)?.[0] === rightCap.text.match(CAPTION_START)?.[0]
    )
      continue;
    if (c.caption?.lines.some((l) => !captions.flat().includes(l))) continue;
    const replacements = pics.map(({ box }, i) => {
      const rows = captions[i] as Line[];
      mark(rows);
      return { ...c, box, caption: cap(rows) };
    });
    cands.splice(cands.indexOf(c), 1, ...replacements);
  }
  // A shared centred caption. Legend outlines in the gaps belong to this same picture.
  for (const label of lines.filter((l) => /^[図圖图]\s*\d+\s+\S/u.test(l.text.trim()))) {
    const panels = cands.filter(
      (c) =>
        c.drawn &&
        c.kind === "figure" &&
        !c.raster &&
        !c.caption &&
        label.box.y >= bottom(c.box) - 1 &&
        label.box.y - bottom(c.box) <= CAPTION_MAX_GAP_LP * m.linePitch,
    );
    if (panels.length < 2) continue;
    const box = union(panels.map((p) => p.box));
    const mid = (b: Box) => b.x + b.width / 2;
    if (
      Math.abs(mid(box) - mid(label.box)) > PANEL_CENTRE_EM * B ||
      panels.some((p) => box.height - p.box.height > B)
    )
      continue;
    const column = sorted.find(
      (l) =>
        Math.abs(mid(l.box) - mid(label.box)) <= B &&
        l.box.x <= box.x &&
        right(l.box) >= right(box) &&
        box.x - l.box.x <= FIGURE_PAIR_GAP_EM * B &&
        right(l.box) - right(box) <= FIGURE_PAIR_GAP_EM * B,
    );
    const whole = column ? { ...box, x: column.box.x, width: column.box.width } : box;
    if (
      lines.some((l) => centreIn(l.box, whole)) ||
      cands.some((c) => !panels.includes(c) && near(c.box, whole, 0))
    )
      continue;
    for (const panel of panels) cands.splice(cands.indexOf(panel), 1);
    mark([label]);
    cands.push({ kind: "figure", drawn: true, box: whole, caption: cap([label]) });
  }
  // A standalone label, bold title, and a plotted path over an axis with numeric ticks.
  const paths = (page.paths ?? []).filter((p) => p.stroke && !p.furniture);
  for (const label of sorted.filter((l) => named(l) && CAPTION_LABEL.test(l.text.trim()))) {
    const aligned = sorted.filter(
      (l) => l.baseline > label.baseline && Math.abs(l.box.x - label.box.x) <= B,
    );
    const title: Line[] = [];
    for (const l of aligned) {
      if (!boldLine(l) || l.baseline - (title.at(-1) ?? label).baseline > m.linePitch + B) break;
      title.push(l);
    }
    if (!title.length) continue;
    const header = cap([label, ...title]);
    const ticks: Line[] = [];
    for (const l of aligned.slice(title.length)) {
      if (l.size >= label.size || words(l.text) > 1) break;
      if (/^\d+(?:[.,]\d+)?%?$/.test(l.text.trim())) ticks.push(l);
    }
    if (ticks.length < TICK_ROWS) continue;
    const last = ticks.at(-1) as Line;
    const axis = paths.find(
      (p) =>
        isHRule(p, m) &&
        Math.abs(p.box.y - last.baseline) < B &&
        p.box.x > label.box.x &&
        p.box.x < right(label.box) &&
        p.box.width > header.box.width / 2,
    )?.box;
    if (!axis) continue;
    if (
      !paths.some(
        ({ box: b }) =>
          b.y > bottom(header.box) &&
          bottom(b) <= axis.y + B &&
          b.height > B &&
          xOverlap(axis, b) > axis.width / 2,
      )
    )
      continue;
    const width = Math.max(header.box.width, right(axis) - label.box.x);
    const column = { ...header.box, width };
    const labels = lines.filter(
      (l) =>
        l.box.x >= label.box.x - 1 &&
        right(l.box) <= right(column) + AXIS_LABEL_EM * B &&
        l.box.y >= bottom(header.box) - 1 &&
        l.box.y <= axis.y + AXIS_LABEL_EM * B &&
        l.size < label.size &&
        (l.box.y <= axis.y || !/\p{L}{3}/u.test(l.text)),
    );
    const box = union([axis, ...labels.map((l) => l.box)]);
    if (lines.some((l) => !labels.includes(l) && centreIn(l.box, box))) continue;
    const overlap = cands.filter((c) => near(c.box, box, 0));
    if (overlap.some((c) => c.kind !== "figure" || (c.caption && !c.caption.lines.includes(label))))
      continue;
    for (const old of overlap) cands.splice(cands.indexOf(old), 1);
    mark(header.lines);
    cands.push({ kind: "figure", drawn: true, box, caption: header });
  }
  // W-1674: the page may draw a diagram in two passes over exactly the same area.
  // Neither stencil alone is a picture. W-79 would otherwise discard both.
  for (const [i, paper] of page.images.entries()) {
    if (paper.maskFill !== "#ffffff" || repeated.has(paper.id)) continue;
    const ink = page.images[i + 1];
    const box = paper.box;
    if (
      !ink?.maskFill ||
      ink.maskFill === paper.maskFill ||
      repeated.has(ink.id) ||
      ink.pixelWidth !== paper.pixelWidth ||
      ink.pixelHeight !== paper.pixelHeight ||
      !sameBox(ink.box, box) ||
      Math.min(box.width, box.height) < FIGURE_MIN_EM * B ||
      !lines.length ||
      page.lines.some((l) => near(l.box, box, 0)) ||
      cands.some((c) => near(c.box, box, 0)) ||
      page.images.some((im) => im !== paper && im !== ink && near(im.box, box, 0))
    )
      continue;
    cands.push({ kind: "figure", drawn: true, stencil: true, box });
  }
  // W-1674: the inner layer and its border are one visible graphic.
  for (const { box, mask } of page.images) {
    if (mask || cands.some((c) => near(c.box, box, 0))) continue;
    const nested = page.images.filter((i) => i.box !== box && !i.mask && holdsBox(box, i.box));
    const inner = nested[0]?.box;
    if (
      nested.length !== 1 ||
      !inner ||
      inner.width < INSET_IMAGE_SHARE * box.width ||
      inner.height < INSET_IMAGE_SHARE * box.height ||
      inner.width >= box.width ||
      inner.height >= box.height
    )
      continue;
    if (
      lines.some((l) => centreIn(l.box, box)) ||
      page.images.some((i) => i.box !== box && i.box !== inner && centreIn(i.box, box))
    )
      continue;
    cands.push({ kind: "figure", drawn: true, box });
  }
  // W-1673: a numbered title above a diagram. Exclude images with another caption.
  for (const image of page.images) {
    const box = image.box;
    if (image.mask || cands.some((c) => near(c.box, box, 0))) continue;
    const over = sorted.filter(
      (l) =>
        within(l, box) &&
        bottom(l.box) <= box.y &&
        box.y - bottom(l.box) <= CAPTION_MAX_GAP_LP * m.linePitch &&
        Math.abs(l.box.x + l.box.width / 2 - box.x - box.width / 2) < B,
    );
    if (!over[0] || !/^Gambar\s+\d+(?:\.\d+)*[.:]\s/iu.test(over[0].text)) continue;
    mark(over);
    cands.push({ kind: "figure", drawn: true, raster: true, box, caption: cap(over) });
  }
}

interface Candidate {
  /** W-2560: steps in their own ruled frame, below the title. */
  steps?: true;
  /** W-2342: preserve the words drawn over a stencil in W-1894. */
  labelledStencil?: boolean;
  kind: FloatRegion["kind"];
  box: Box;
  caption?: Caption;
  /** Found from drawn rules or graphics (true), or only from text (false). */
  drawn: boolean;
  raster?: boolean;
  stencil?: boolean;
  /** Its kind was guessed from its look (a ruled grid read as a table), not given by a caption. */
  guessed?: boolean;
  /** W-139: found by its geometry alone (no caption, no rules). */
  geometric?: boolean;
  /** W-601: closed by rules on every side of every cell: `closedRows` found its last row. */
  whole?: boolean;
  /** W-872: rules over rows of text cells with nothing of a chart's among them. */
  plain?: boolean;
  /** W-1590: the verified cell grid of a compact unruled table. */
  compactGrid?: TableGrid;
  /** W-1892: a picture out of a side panel, which may be a logo of one line's height. */
  side?: true;
  /** W-2349: a drawing out of a box that frames text. */
  framed?: boolean;
}

/**
 * W-361: the drawn data lines among a stack of rules: stroked paths inside it, neither level nor
 * upright rules, at least CHART_LINE_MIN_EM wide and the stack's smallest rule gap tall. A
 * stroke whose top and bottom both sit on the stack's rules is a cell's or the table's frame.
 */
export function chartLines(page: PageLines, box: Box, rules: Box[], m: FloatMetrics): number {
  const ys = [...new Set(rules.map((r) => r.y))].sort((a, b) => a - b);
  let gap = Number.POSITIVE_INFINITY;
  for (let i = 1; i < ys.length; i++)
    gap = Math.min(gap, (ys[i] as number) - (ys[i - 1] as number));
  if (!Number.isFinite(gap)) return 0;
  const onRule = (y: number) => rules.some((r) => Math.abs(r.y - y) <= RULE_ON_TOL_PT);
  return (page.paths ?? []).filter(
    (p) =>
      p.stroke &&
      !p.fill &&
      !isHRule(p, m) &&
      !isVRule(p, m) &&
      p.box.width >= CHART_LINE_MIN_EM * m.bodySize &&
      p.box.height >= gap &&
      centreIn(p.box, box) &&
      !(onRule(p.box.y) && onRule(bottom(p.box))),
  ).length;
}

/** W-2351: a bar of a chart is at most this share of its gridlines' width. */
const BAR_MAX_SHARE = 0.3;

/**
 * W-2351: do bars stand on the lowest of these rules? Two or more painted boxes side by side, of
 * two heights or more, with their foot on it, no text in them, and one or more of them crossing
 * another rule: a chart's bars before its gridlines. A table's shaded cells hold its text, or are
 * all as tall as their row.
 */
function barsStand(page: PageLines, box: Box, rules: Box[], lines: Line[], m: FloatMetrics) {
  const base = Math.max(...rules.map((r) => r.y));
  const bars = (page.paths ?? []).filter(
    (p) =>
      p.fill &&
      !isVRule(p, m) &&
      Math.abs(bottom(p.box) - base) <= RULE_ON_TOL_PT &&
      p.box.height >= 0.5 * m.bodySize &&
      p.box.width <= BAR_MAX_SHARE * box.width &&
      centreIn(p.box, box) &&
      !lines.some((l) => centreIn(l.box, p.box, 0)),
  );
  const beside = bars.some((a) => bars.some((b) => xOverlap(a.box, b.box) <= 0));
  const heights = bars.map((p) => p.box.height);
  const uneven = Math.max(...heights) - Math.min(...heights) > 1;
  const crosses = bars.some((p) =>
    rules.some((r) => r.y < base - 1 && r.y > p.box.y + 1 && xOverlap(r, p.box) > 0),
  );
  return beside && uneven && crosses;
}

/**
 * W-2352: is this rule a chart's base line? An upright line, its value axis, stands on one of its
 * ends and starts below `from`. The sides of a table's frame or cells start at a rule above.
 */
function axisStands(page: PageLines, rule: Box, from: number, m: FloatMetrics): boolean {
  return (page.paths ?? []).some(
    (p) =>
      isVRule(p, m) &&
      p.box.height >= FIGURE_MIN_EM * m.bodySize &&
      p.box.y > from &&
      Math.abs(bottom(p.box) - rule.y) <= RULE_ON_TOL_PT &&
      (Math.abs(p.box.x - rule.x) <= m.bodySize / 2 ||
        Math.abs(right(p.box) - right(rule)) <= m.bodySize / 2),
  );
}

/** Rows (S3 `row`) that have two or more pieces, i.e. cells. */
function cellRows(lines: Line[]): number {
  const counts = new Map<number, number>();
  for (const l of lines) counts.set(l.row, (counts.get(l.row) ?? 0) + 1);
  return [...counts.values()].filter((n) => n >= 2).length;
}

function proseLines(lines: Line[], width: number, m: FloatMetrics): Line[] {
  return lines.filter(
    (l) =>
      Math.abs(l.size - m.bodySize) < 0.8 &&
      l.box.width >= 0.6 * width &&
      words(l.text) >= FLOAT_PROSE_MIN_WORDS &&
      cellGaps(l) < 2,
  );
}

/**
 * W-2367 (new in WP-HR): a frame round text: nothing is drawn but the frame's own pieces (rules and
 * fills that run across it, and rules at its two sides), and the text in it runs in lines one under
 * the other, each a piece of a sentence or a list, not cells side by side and not a formula.
 */
function framedText(page: PageLines, c: Cluster, m: FloatMetrics): boolean {
  if (c.images || c.side || c.paths.length === 0) return false;
  const thin = FLOAT_TINT_THIN_EM * m.bodySize;
  const text = page.lines.filter(
    (l) => !l.furniture && l.text.trim() !== "" && centreIn(l.box, c.box),
  );
  // A bullet drawn as a dot stands before a line of the text.
  const bullet = (b: Box) =>
    Math.max(b.width, b.height) <= 0.5 * m.bodySize &&
    text.some(
      (l) =>
        l.box.x >= right(b) &&
        l.box.x - right(b) <= BULLET_GAP_MAX_EM * m.bodySize &&
        b.y >= l.box.y &&
        bottom(b) <= bottom(l.box),
    );
  const frame = c.paths.every(
    ({ box: b }) =>
      b.width >= FRAME_PIECE_MIN * c.box.width ||
      bullet(b) ||
      (b.width <= thin && (b.x - c.box.x <= thin || right(c.box) - right(b) <= thin)),
  );
  if (!frame) return false;
  const count = text.reduce((n, l) => n + words(l.text), 0);
  if (text.length < 2 || count < FLOAT_PROSE_MIN_WORDS) return false;
  const listed = text.some((l) => LIST_MARK.test(l.text));
  if (!listed && !text.some((l) => words(l.text) >= FLOAT_PROSE_MIN_WORDS)) return false;
  const mark = (l: Line) => l.text.trim().replace(LIST_MARK, "") === "";
  const beside = (l: Line) =>
    !mark(l) &&
    text.some((o) => o !== l && !mark(o) && Math.abs(o.baseline - l.baseline) <= 0.5 * m.bodySize);
  const cells = text.filter((l) => cellGaps(l) >= 2 || beside(l));
  if (cells.length > 0.1 * text.length) return false;
  const maths = text.reduce((n, l) => n + mathChars(l, page.fonts), 0);
  return maths <= 0.1 * text.reduce((n, l) => n + nonSpace(l.text), 0);
}

/**
 * W-114 (changed in WP-F3): a line in display type, at least DISPLAY_TYPE_RATIO × the body
 * size, with a word of three letters and more letters than digits (not a big figure or a
 * percentage in an infographic).
 */
export function isDisplayType(l: Line, bodySize: number): boolean {
  if (l.size < DISPLAY_TYPE_RATIO * bodySize) return false;
  const letters = (l.text.match(/\p{L}/gu) ?? []).length;
  const digits = (l.text.match(/\p{N}/gu) ?? []).length;
  return /\p{L}{3}/u.test(l.text) && letters > digits;
}

/**
 * W-114 (changed in fix round): the gaps of more than 1.5 em between a line's runs. A line
 * with two or more is a row of cells ("8.0%   15.9%   23.9%   176"), never prose, however
 * wide it is.
 */
function cellGaps(l: Line): number {
  let n = 0;
  for (let i = 1; i < l.runs.length; i++) {
    const a = l.runs[i - 1] as Line["runs"][number];
    const b = l.runs[i] as Line["runs"][number];
    if (b.x - (a.x + a.width) > 1.5 * l.size) n++;
  }
  return n;
}

/**
 * W-1761: the rules of a stack that each close a figure: between the rule before and this one
 * stand a picture and, under it, its figure caption, with nothing but the rule after it. One such
 * gap can be a framed figure; two or more are figures one above the other, a rule after each.
 */
function figureGaps(
  page: PageLines,
  stack: Box[],
  captions: Caption[],
  m: FloatMetrics,
  repeated: ReadonlySet<string>,
): Set<Box> {
  const closing = new Set<Box>();
  if (stack.length < 3) return closing;
  const drawn = [
    ...page.images.filter((i) => !i.mask && !repeated.has(i.id)).map((i) => i.box),
    ...(page.paths ?? []).filter((p) => !p.furniture).map((p) => p.box),
  ].filter((b) => b.height >= FIGURE_MIN_EM * m.bodySize);
  for (let i = 1; i < stack.length; i++) {
    const top = bottom(stack[i - 1] as Box);
    const rule = stack[i] as Box;
    const held = captions.filter((c) => c.box.y >= top && bottom(c.box) <= rule.y + 1);
    const c = held[0];
    if (held.length !== 1 || c?.kind !== "figure") continue;
    if (rule.y - bottom(c.box) > CAPTION_MAX_GAP_LP * m.linePitch) continue;
    const inGap = drawn.filter((b) => b.y >= top - 1 && bottom(b) <= rule.y);
    if (inGap.length && inGap.every((b) => bottom(b) <= c.box.y + 1)) closing.add(rule);
  }
  return closing.size > 1 ? closing : new Set();
}

/** W-1762: an underline is drawn this near under its words' baseline. */
const UNDERLINE_EM = 0.3;

/**
 * W-1762: a rule that underlines words: close under a line, within it, ending where the line does
 * (an address in a list, broken over two lines).
 */
const underlines = (rule: Box, lines: Line[]) =>
  lines.some(
    (l) =>
      rule.y >= l.baseline &&
      rule.y - l.baseline < UNDERLINE_EM * l.size &&
      rule.x >= l.box.x - 1 &&
      Math.abs(right(rule) - right(l.box)) <= 1,
  );

/**
 * W-1762: a cell of a table of two columns or more: a line set as most of the lines between two
 * rules are, two of them or more.
 */
function tableType(l: Line, between: Line[]): boolean {
  const same = between.filter((o) => Math.abs(o.size - l.size) < 0.5).length;
  // W-2039: where no line has a cell beside it, the lines are paragraphs, not rows.
  const paired = between.some((o) =>
    between.some(
      (q) => Math.abs(q.baseline - o.baseline) < 0.5 * o.size && xOverlap(q.box, o.box) <= 0,
    ),
  );
  return paired && same > 2 && 2 * same > between.length;
}

/** W-2080: this many small fills among rules are a plot's, not a table's. */
const PLOT_MIN_FILLS = 200;

// W-2560: keep consecutive characters of a power or index together. In
// plain line text 2 raised to k−1 would read as a product minus one.
function algorithmReading(l: Line) {
  return plainScripts(
    lineText(
      l.runs.map((r, i, rs) => {
        const script = r.script;
        const start =
          script && rs[i - 1]?.script !== script ? (script === "sup" ? "^(" : "_(") : "";
        const end = script && rs[i + 1]?.script !== script ? ")" : "";
        return { ...r, text: start + mathReading(r) + end };
      }),
    ),
  );
}

/** W-114 step 1: stacks of rules with the same extent (booktabs tables, algorithm boxes). */
function ruleStacks(
  page: PageLines,
  lines: Line[],
  captions: Caption[],
  m: FloatMetrics,
  repeated: ReadonlySet<string>,
) {
  // A figure caption directly under a photograph precedes the next ruled frame.
  // Let the image cluster claim it, even when the frame starts just below it.
  const underPhoto = (c: Caption) =>
    c.kind === "figure" &&
    page.images.some(
      ({ id, box, mask }) =>
        !mask &&
        !repeated.has(id) &&
        box.height >= 4 * m.bodySize &&
        box.width >= 6 * m.bodySize &&
        bottom(box) <= c.box.y &&
        c.box.y - bottom(box) <= 1.5 * m.linePitch &&
        xOverlap(box, c.box) >= 0.5 * c.box.width &&
        // A diagram with text over the drawing needs its own label handling.
        !lines.some((l) => centreIn(l.box, box, 0) && words(l.text) > 1) &&
        !lines.some(
          (l) => l.box.y >= bottom(box) && bottom(l.box) <= c.box.y && xOverlap(l.box, box) > 0,
        ),
    );
  // A rule under a running head or over a footer belongs to the page furniture (W-17).
  const furniture = page.lines.filter((l) => l.furniture && l.furniture !== "float");
  const rules = (page.paths ?? [])
    .filter((p) => isHRule(p, m))
    // W-114. A thick stroke painted behind a table label is its background.
    // Two labels one above the other used to make a spurious narrow table.
    .filter(
      (p) =>
        !captions.some(({ kind, lines }) => {
          const label = lines[0];
          if (kind !== "table" || !label || (p.strokeWidth ?? 0) < label.size) return false;
          return (
            p.box.y >= label.box.y &&
            p.box.y <= bottom(label.box) &&
            Math.abs(p.box.x - label.box.x) <= label.size &&
            Math.abs(right(p.box) - right(label.box)) <= label.size
          );
        }),
    )
    .filter((p) => !furniture.some((f) => near(f.box, p.box, m.bodySize, 0.8 * m.linePitch)))
    .map((p) => p.box);
  // WP-E: a rule drawn in pieces, one under each column, end to end on one height, is one rule
  // across the table: each piece alone would stack into a table one column wide.
  rules.sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i + 1 < rules.length; i++) {
    const a = rules[i] as Box;
    const b = rules[i + 1] as Box;
    if (Math.abs(b.y - a.y) <= 1 && b.x >= a.x && b.x - right(a) <= 1) {
      rules.splice(i, 2, union([a, b]));
      i--;
    }
  }
  const used = new Set<Box>();
  const out: Candidate[] = [];
  const tol = 3;
  const fs = frames(lines, m);
  for (const r of rules) {
    if (used.has(r)) continue;
    const stack = rules.filter(
      (o) => !used.has(o) && Math.abs(o.x - r.x) <= tol && Math.abs(right(o) - right(r)) <= tol,
    );
    // W-2560: each ruled algorithm starts with a short title strip. Its steps can resemble
    // prose and contain no paths at all, so W-875 alone can split off the wrong body.
    if (
      stack.length >= ALGORITHM_MIN_FRAMES * ALGORITHM_FRAME_RULES &&
      stack.length % ALGORITHM_FRAME_RULES === 0 &&
      captions.some((c) => c.kind === "algorithm")
    ) {
      const algorithms: Candidate[] = [];
      for (let i = 0; i < stack.length; i += ALGORITHM_FRAME_RULES) {
        const top = stack[i] as Box;
        const middle = stack[i + 1] as Box;
        const end = stack[i + 2] as Box;
        if (
          middle.y - top.y > ALGORITHM_TITLE_MAX_LP * m.linePitch ||
          end.y - middle.y < ALGORITHM_BODY_MIN_LP * m.linePitch
        )
          break;
        const title = union([top, middle]);
        const cap = captions.find(
          (c) =>
            !c.used &&
            c.kind === "algorithm" &&
            c.lines.length === ALGORITHM_TITLE_LINES &&
            /^Algorithm\s+\d+\b/i.test(c.lines[0]?.text ?? "") &&
            Math.abs(c.box.x - top.x) <= ALGORITHM_TITLE_INSET_EM * m.bodySize &&
            centreIn(c.box, title, 0),
        );
        if (!cap || lines.some((l) => !cap.lines.includes(l) && centreIn(l.box, title, 0))) break;
        const box = union([middle, end]);
        if (
          lines.filter((l) => centreIn(l.box, box, 0)).length < ALGORITHM_BODY_MIN_LINES ||
          captions.some((c) => centreIn(c.box, box, 0))
        )
          break;
        algorithms.push({ kind: "algorithm", drawn: true, box, caption: cap, steps: true });
      }
      if (algorithms.length * ALGORITHM_FRAME_RULES === stack.length) {
        for (const a of algorithms) if (a.caption) a.caption.used = true;
        for (const g of stack) used.add(g);
        out.push(...algorithms);
        continue;
      }
    }
    // W-1761: rules that each close a figure (its picture, its caption, a rule) are no frame.
    const closed = figureGaps(page, stack, captions, m, repeated);
    // Split the stack where prose runs between two rules.
    let group: Box[] = [];
    const flush = () => {
      if (group.length >= 2) {
        const box = union(group);
        const inside = lines.filter((l) => centreIn(l.box, box, 0.5));
        const close = captions.filter(
          (c) =>
            !c.used &&
            xOverlap(c.box, box) > 0.3 * Math.min(c.box.width, box.width) &&
            // W-1765: a caption in its band is the table's under it.
            !(c.band && c.box.y >= bottom(box)) &&
            !(
              (bottom(c.box) <= box.y || inside.every((l) => c.lines.includes(l))) &&
              underPhoto(c)
            ) &&
            (centreIn(c.lines[0]?.box ?? c.box, box) ||
              Math.abs(c.box.y - bottom(box)) < CAPTION_MAX_GAP_LP * m.linePitch ||
              Math.abs(box.y - bottom(c.box)) < CAPTION_MAX_GAP_LP * m.linePitch),
        );
        // W-2083: "Table I" in a cell of a row, with a caption that has words of its own by the
        // table, points to another table: as this one's caption it left the real one free, and
        // the search for that one's table took the chart in the next column.
        const cell = (c: Caption) =>
          words(c.lines[0]?.text ?? "") <= 2 &&
          inside.some((l) => l !== c.lines[0] && l.row === c.lines[0]?.row);
        const cap = close.find((c) => !cell(c)) ?? close[0];
        if (cap && !cell(cap)) for (const c of close) if (cell(c)) c.cell = true;
        const tableLike = cellRows(inside) >= TABLE_MIN_CELL_ROWS;
        // Without a caption it takes three rules (top, head, foot) and no more than most of a
        // page: two lone rules are a text frame's top and bottom.
        const bare = !cap && (group.length < 3 || box.height > 0.6 * page.height);
        // W-361: uncaptioned rules with a drawn data line among them (a stroke neither level
        // nor upright, over a rule gap tall and CHART_LINE_MIN_EM wide) are a chart's
        // gridlines, not a table's: the graphics clusters take each chart, with its tick labels.
        // W-2080: so are those over PLOT_MIN_FILLS small painted pieces (a map, a field of colours) on a page
        // past the path cap.
        const pieces = (p: PathBox) =>
          p.fill && centreIn(p.box, box, 0) && Math.max(p.box.width, p.box.height) < m.bodySize;
        const past = (page.paths?.length ?? 0) > MAX_PATHS_PER_PAGE;
        const plot = !cap && past && (page.paths ?? []).filter(pieces).length >= PLOT_MIN_FILLS;
        // W-2351: and so are those behind a chart's bars.
        // W-2352: and the base lines of charts under each other, each with its value axis.
        const axes = group.filter((g, k) =>
          axisStands(page, g, k ? (group[k - 1] as Box).y + m.bodySize : 0, m),
        );
        const chart =
          plot ||
          (!cap &&
            (chartLines(page, box, group, m) > 0 ||
              barsStand(page, box, group, lines, m) ||
              axes.length >= 2));
        // W-2039: rules round a photograph and its own caption, with no other line, are its
        // frame: as a table's they took the caption of the table under them.
        const photoFrame = captions.some(
          (c) => underPhoto(c) && inside.length > 0 && inside.every((l) => c.lines.includes(l)),
        );
        if (inside.length && (cap || tableLike) && !bare && !chart && !photoFrame) {
          // A rule stack with an "Algorithm" caption inside its first gap is an algorithm box.
          // W-872 (new in WP-AQ): rules over rows of text cells are a table whatever its caption
          // calls it (a report may number its tables among its figures), when nothing drawn
          // among them is a chart's: no data line, and no fill but bands across the rules (a
          // shaded row, or its cells side by side), never a bar or a legend key. As a figure its
          // cells were a picture.
          const fills = (page.paths ?? []).filter((p) => p.fill && centreIn(p.box, box, 0));
          const rowWidth = (p: PathBox) =>
            fills
              .filter(
                (o) => Math.abs(o.box.y - p.box.y) < 1 && Math.abs(o.box.height - p.box.height) < 1,
              )
              .reduce((w, o) => w + o.box.width, 0);
          const plain =
            tableLike &&
            chartLines(page, box, group, m) === 0 &&
            fills.every((p) => rowWidth(p) >= 0.9 * box.width);
          let kind: FloatRegion["kind"] = cap && !plain ? cap.kind : "table";
          if (!cap && /^(algorithm|listing)\b/i.test(inside[0]?.text.trim() ?? ""))
            kind = "algorithm";
          out.push({
            kind,
            box,
            caption: cap,
            drawn: true,
            ...(cap ? {} : { guessed: true }),
            ...(plain ? { plain } : {}),
          });
          if (cap) cap.used = true;
        }
        for (const g of group) used.add(g);
      }
      group = [];
    };
    for (const o of stack) {
      const prev = group[group.length - 1];
      if (prev) {
        const between = lines.filter(
          (l) => l.box.y >= prev.y - 1 && bottom(l.box) <= o.y + 1 && xOverlap(l.box, r) > 0,
        );
        // W-114 (changed in WP-H2): prose is measured against its own column, not the rule:
        // two columns of body text between the full-width rules of two tables (one at the
        // top of the page, one at the foot) split the stack, so the text between them and
        // its headings are not drawn into one page-high table.
        // (Changed in WP-O) A line with a cell beside it on its row (a figure, a word or two)
        // is a table's label, however much of its frame it fills: a ruled table's wrapped
        // labels and sentences beside its figures do not split the stack into rows.
        // The cell is measured against the label's frame: in two columns, the other column's
        // lines may find no frame of their own and would be measured against the whole page.
        const frameWidth = (l: Line) => {
          const f = frameAt(l.box.x + l.box.width / 2, fs, lines);
          return Math.min(r.width, f.right - f.left);
        };
        const proseIn = (l: Line, width: number) => proseLines([l], width, m).length > 0;
        const proseOf = (l: Line) => proseIn(l, frameWidth(l));
        // (Changed in WP-O2) A short line that starts where prose starts, on its size, is a
        // column's line (a paragraph's last line, a heading), not a cell: two columns of text
        // between two tables still split the stack.
        const columnLine = (o: Line, l: Line) =>
          between.some(
            (q) =>
              q !== o &&
              Math.abs(q.box.x - o.box.x) < 0.5 * o.size &&
              Math.abs(q.size - o.size) < 0.5 &&
              xOverlap(q.box, l.box) <= 0 &&
              proseIn(q, Math.min(frameWidth(q), frameWidth(l))),
          );
        const prose = between.filter(
          (l) =>
            proseOf(l) &&
            !between.some(
              (o) =>
                o !== l &&
                Math.abs(o.baseline - l.baseline) < 0.5 * l.size &&
                xOverlap(o.box, l.box) <= 0 &&
                !proseIn(o, Math.min(frameWidth(o), frameWidth(l))) &&
                !columnLine(o, l),
            ),
        );
        // W-444 (WP-U): so does a head: a line in heading type (HEADING_SIZE_RATIO × the body
        // or more), alone on its row and set flush with the rules' left edge, between two
        // tables ruled to one width is the next section's title, not a row of one long table.
        // A centred title between rules is left alone: it is as often a table's own title.
        const head = between.some(
          (l) =>
            l.size >= HEADING_SIZE_RATIO * m.bodySize &&
            Math.abs(l.box.x - r.x) <= l.size &&
            /\p{L}{2}/u.test(l.text) &&
            !between.some((o) => o !== l && Math.abs(o.baseline - l.baseline) < 0.5 * l.size) &&
            // W-1762: a table set larger than the book's body has rows in that size, not heads.
            (!tableType(l, between) || underlines(o, lines)),
        );
        // W-875 (new in WP-AQ): and so does a caption's first line between the two rules: the
        // rules on each side are two floats' (charts stacked in a column, each with a rule under
        // its title), not one table's. As one stack they took the middle chart's caption and
        // joined all of them into one picture whose crop kept only that chart.
        // (Changed in WP-AQ, later.) Only when something is drawn under the rule below the
        // caption before the first line of prose there: the caption heads that drawing. A rule
        // with prose straight under it closes a ruled float's frame (its table, its caption, a
        // closing rule), and the caption is that float's own. A boxed table's side edges may
        // stand off the rule's ends by the stack's tolerance.
        const proseBelow = lines
          .filter((l) => l.box.y > o.y && xOverlap(l.box, r) > 0 && proseOf(l))
          .reduce((y, l) => Math.min(y, l.box.y), page.height);
        const follows = (page.paths ?? []).some(
          (p) =>
            p.box.y > o.y + 1 &&
            p.box.y < proseBelow &&
            p.box.x <= right(r) + tol &&
            right(p.box) >= r.x - tol,
        );
        // W-2352: or when the two rules are the base lines of two charts of one width, each with
        // its value axis standing on it. As one frame round the caption they gave it the chart
        // below, and the chart above was in no picture.
        const charts = axisStands(page, prev, 0, m) && axisStands(page, o, prev.y + m.bodySize, m);
        const caption =
          (follows || charts) &&
          captions.some((c) => {
            const f = c.lines[0];
            return (
              // W-1765: a caption in its band is inside its own table's frame.
              !!f &&
              !c.band &&
              f.box.y >= prev.y - 1 &&
              bottom(f.box) <= o.y + 1 &&
              xOverlap(f.box, r) > 0
            );
          });
        if (prose.length >= 2 || head || caption || closed.has(o)) flush();
        // W-1765: a caption's band opens a table: a rule on its top edge is that table's.
        else if (captions.some((c) => c.band && Math.abs(c.band.y - o.y) <= RULE_MAX_THICK_PT))
          flush();
      }
      group.push(o);
    }
    flush();
  }
  return out;
}

/**
 * W-152 (new in WP-V): the Artifact lines S5 made furniture (W-05) that sit inside the page's
 * middle, away from the outer ARTIFACT_EDGE_SHARE where running heads and letterheads are.
 * Producers tag a drawn chart's tick labels, legend and axis titles as Artifact; these are
 * the lines that can be such labels. Only a graphic cluster takes them, into its picture.
 */
function chartLabels(page: PageLines): Line[] {
  return page.lines.filter(
    (l) =>
      l.furniture === "artifact" &&
      l.furnitureRule === "W-05" &&
      l.box.y >= ARTIFACT_EDGE_SHARE * page.height &&
      bottom(l.box) <= (1 - ARTIFACT_EDGE_SHARE) * page.height,
  );
}

/** W-2341: a chart's grid has this many numbers down its side or more. */
const GRID_TICKS = 3;

/**
 * W-2341: a chart's box with its whole grid: GRID_TICKS or more Artifact numbers (`labels`) in a
 * column beside it, each level with a rule of the box's own extent. The bars may reach only part
 * of the grid's height, so its upper numbers stood outside. The box takes no line of text in.
 */
function withGridTicks(
  page: PageLines,
  box: Box,
  lines: Line[],
  labels: Line[],
  bodySize: number,
): Box {
  const grid = (page.paths ?? [])
    .map((p) => p.box)
    .filter(
      (r) =>
        r.height <= 0.2 * bodySize &&
        Math.abs(r.x - box.x) <= bodySize &&
        Math.abs(right(r) - right(box)) <= bodySize,
    );
  if (grid.length < GRID_TICKS) return box;
  const level = (l: Line, r: Box) =>
    Math.abs(l.box.y + l.box.height / 2 - r.y) <= 0.5 * l.size &&
    (Math.abs(r.x - right(l.box)) <= 2 * bodySize || Math.abs(l.box.x - right(r)) <= 2 * bodySize);
  const ticks = labels.flatMap((l) => {
    const r = /\p{Nd}/u.test(l.text) && !/\p{L}{3}/u.test(l.text) && grid.find((g) => level(l, g));
    return r ? [{ l, r }] : [];
  });
  const column = ticks.filter(
    (t) =>
      ticks.filter((o) => Math.abs(right(o.l.box) - right(t.l.box)) <= 0.5 * t.l.size).length >=
      GRID_TICKS,
  );
  // One chart's grid: from one rule to the next no further than half the box's height.
  const step = box.height / 2;
  let [top, foot] = [box.y, bottom(box)];
  const joined = (t: { r: Box }) => t.r.y >= top - step && t.r.y <= foot + step;
  for (let pass = 0; pass < column.length; pass++)
    for (const t of column.filter(joined)) {
      top = Math.min(top, t.r.y);
      foot = Math.max(foot, t.r.y);
    }
  const own = column.filter(joined);
  if (own.length < GRID_TICKS) return box;
  const grown = union([box, ...own.flatMap((t) => [t.l.box, t.r])]);
  return lines.some((l) => centreIn(l.box, grown) && !centreIn(l.box, box)) ? box : grown;
}

/**
 * W-864: the indexes of the level rules that make one chart grid each: FLOAT_GRID_MIN_LINES or
 * more thin rules of one left edge and width, evenly spaced (the largest gap at most
 * FLOAT_GRID_EVEN_RATIO times the smallest).
 */
export function chartGrids(paths: Array<PathBox | undefined>): number[][] {
  const tol = REPEAT_IMAGE_POS_TOL;
  const rules = paths.flatMap((p, i) =>
    p && p.box.height <= 1.5 && p.box.width > 10 * Math.max(p.box.height, 1) ? [i] : [],
  );
  const out: number[][] = [];
  const used = new Set<number>();
  for (const i of rules) {
    if (used.has(i)) continue;
    const a = (paths[i] as PathBox).box;
    const same = rules
      .filter((k) => {
        const b = (paths[k] as PathBox).box;
        return Math.abs(b.x - a.x) <= tol && Math.abs(b.width - a.width) <= tol;
      })
      .sort((x, y) => (paths[x] as PathBox).box.y - (paths[y] as PathBox).box.y);
    for (const k of same) used.add(k);
    if (same.length < FLOAT_GRID_MIN_LINES) continue;
    const ys = same.map((k) => (paths[k] as PathBox).box.y);
    const gaps = ys.slice(1).map((y, k) => y - (ys[k] as number));
    const lo = Math.min(...gaps);
    if (lo <= tol || Math.max(...gaps) > FLOAT_GRID_EVEN_RATIO * lo) continue;
    out.push(same);
  }
  return out;
}

/**
 * W-941 (new in WP-AV): fills that tile a grid of cells: each fill (thicker than `thin` both
 * ways) starts on one of a few column edges and row edges shared by all and ends where the next
 * starts (or at the grid's edge), there are two columns and GRID_MIN_ROWS rows cut at every
 * column edge or more, and the fills cover the whole grid
 * (CELL_TILE_SHARE of its area): a table drawn as shaded cell blocks. Shapes of a diagram stand
 * apart, or in one row or column.
 */
export function tiledCells(paths: PathBox[], thin: number): boolean {
  const fills = paths.filter((p) => p.fill && p.box.width > thin && p.box.height > thin);
  const edges = (vs: number[]) => {
    const out: number[] = [];
    for (const v of vs.sort((a, b) => a - b))
      if (!out.some((o) => Math.abs(o - v) <= 1)) out.push(v);
    return out;
  };
  const xs = edges(fills.map((p) => p.box.x));
  const ys = edges(fills.map((p) => p.box.y));
  if (xs.length < 2 || ys.length < GRID_MIN_ROWS) return false;
  // GRID_MIN_ROWS rows or more are cut at every column edge.
  const full = ys.filter((y) =>
    xs.every((x) => fills.some((p) => Math.abs(p.box.y - y) <= 1 && Math.abs(p.box.x - x) <= 1)),
  );
  if (full.length < GRID_MIN_ROWS) return false;
  const all = union(fills.map((p) => p.box));
  // Each cell meets the next one, or the grid's edge: the boxes of a diagram keep a gap.
  const meets = (v: number, starts: number[], end: number) =>
    Math.abs(v - end) <= 1 || starts.some((o) => Math.abs(o - v) <= 1);
  if (
    !fills.every(
      (p) => meets(right(p.box), xs, right(all)) && meets(p.box.y + p.box.height, ys, bottom(all)),
    )
  )
    return false;
  const area = fills.reduce((s, p) => s + p.box.width * p.box.height, 0);
  // Cells do not overlap: their areas add up to the grid's, no more and not much less.
  return area <= 1.02 * all.width * all.height && area >= CELL_TILE_SHARE * all.width * all.height;
}

/**
 * W-862: marks the header and footer rules: a thin level rule a third of the page wide or
 * more, in the page's outer REPEAT_RULE_EDGE_SHARE, at the same margins and the same distance
 * from its edge (within REPEAT_IMAGE_POS_TOL) on REPEAT_RULE_MIN_PAGES pages or more.
 */
export function markRepeatedRules(pages: PageLines[]): number {
  return repeatedRules(pages, false) + repeatedRules(pages, true);
}

/**
 * W-873 (new in WP-AQ): with `upright`, the same test turned a quarter: a thin upright rule a
 * third of the page tall or more, in the page's outer REPEAT_RULE_EDGE_SHARE of its width, at
 * the same top and bottom margins and distance from its side on REPEAT_RULE_MIN_PAGES pages
 * or more, is a side of a border drawn round every page.
 */
function repeatedRules(pages: PageLines[], upright: boolean): number {
  const tol = REPEAT_IMAGE_POS_TOL;
  type R = { page: number; p: PathBox; l: number; r: number; d: number; top: boolean };
  const rs: R[] = [];
  for (const page of pages)
    for (const p of page.paths ?? []) {
      // Upright, x and y swap: "level" reads "upright", "top" reads "left".
      const b = p.box;
      const [x, y, w, h, pw, ph] = upright
        ? [b.y, b.x, b.height, b.width, page.height, page.width]
        : [b.x, b.y, b.width, b.height, page.width, page.height];
      if (h > 1.5 || w < pw / 3) continue;
      const top = y < REPEAT_RULE_EDGE_SHARE * ph;
      if (!top && y + h <= (1 - REPEAT_RULE_EDGE_SHARE) * ph) continue;
      rs.push({ page: page.index, p, l: x, r: pw - (x + w), d: top ? y : ph - (y + h), top });
    }
  if (rs.length > 4000) return 0;
  let n = 0;
  for (const a of rs) {
    const on = new Set<number>();
    for (const b of rs)
      if (
        b.top === a.top &&
        Math.abs(b.l - a.l) <= tol &&
        Math.abs(b.r - a.r) <= tol &&
        Math.abs(b.d - a.d) <= tol
      )
        on.add(b.page);
    if (on.size >= REPEAT_RULE_MIN_PAGES) {
      a.p.furniture = true;
      n++;
    }
  }
  return n;
}

/** W-114 step 2: clusters of painted paths and pictures. */
function graphicClusters(
  page: PageLines,
  m: FloatMetrics,
  lines: Line[],
  captionLines: Set<Line>,
  panels: Set<PathBox>,
  grounds: Set<PathBox>,
  repeated: ReadonlySet<string> = new Set(),
): Cluster[] {
  // W-152: an Artifact line inside the page's middle is not a running head; it may be a
  // chart's label, and a chart's paths are not furniture for being beside it.
  const labels = new Set(chartLabels(page));
  const furniture = page.lines.filter(
    (l) => l.furniture && l.furniture !== "float" && !labels.has(l),
  );
  const gap = FLOAT_CLUSTER_GAP_EM * m.bodySize;
  type El = { box: Box; path?: PathBox; image?: boolean; grid?: number };
  const els: El[] = [];
  const tints = textTints(page, m, lines);
  for (const p of grounds) tints.add(p);
  const tintThin = FLOAT_TINT_THIN_EM * m.bodySize;
  // W-869: page-wide bands that touch make one section; it is a backdrop when text of the body's
  // size (a caption, a title, a paragraph) sits on one of its bands. A section with only a
  // chart's small type on it is the chart's own panel, which holds its pieces together.
  const pageBands = (page.paths ?? []).filter(
    (p) =>
      p.fill &&
      p.box.width > page.width * 0.98 &&
      p.box.height > tintThin &&
      p.box.height <= page.height * 0.98,
  );
  const backdrop = new Set<PathBox>();
  const seen = new Set<PathBox>();
  for (const b of pageBands) {
    if (seen.has(b)) continue;
    const group = [b];
    seen.add(b);
    for (const g of group)
      for (const o of pageBands)
        if (!seen.has(o) && o.box.y <= bottom(g.box) + 1 && bottom(o.box) >= g.box.y - 1) {
          group.push(o);
          seen.add(o);
        }
    const text = lines.some(
      (l) => Math.abs(l.size - m.bodySize) < 0.8 && group.some((g) => centreIn(l.box, g.box, 0)),
    );
    if (text) for (const g of group) backdrop.add(g);
  }
  // W-874 (new in WP-AQ): on a page set on a photo that fills it (left out below), a shading
  // is a light effect on the photo (a glow, a haze, a shadow), never a figure's piece.
  const onPhoto = page.images.some(
    (im) => im.box.width * im.box.height > 0.9 * page.width * page.height,
  );
  const cards = textCards(page, m, lines);
  for (const p of page.paths ?? []) {
    if (tints.has(p)) continue;
    if (onPhoto && p.shading) continue;
    // W-862 (new in WP-AQ): a header or footer rule repeated through the document.
    if (p.furniture) continue;
    // A rule beside a running head belongs to the page furniture (W-17).
    if (furniture.some((f) => near(f.box, p.box, m.bodySize, 0.6 * m.linePitch))) continue;
    if (p.box.width > page.width * 0.98 && p.box.height > page.height * 0.98) continue;
    // W-869 (new in WP-AQ): a fill across the whole page's width is a backdrop band (a tinted
    // section the text and a chart sit on), never a figure's piece: with it, the chart took
    // the band's paragraphs and notes and was read as a sidebar, and its bars were lost.
    if (backdrop.has(p)) continue;
    if (cards.has(p)) continue;
    els.push({ box: p.box, path: p });
  }
  for (const im of page.images) {
    if (im.box.width < 4 || im.box.height < 4) continue;
    if (im.box.width * im.box.height > 0.9 * page.width * page.height) continue;
    // W-820 (new in WP-AO): an image S5 found repeated on many pages at one place (W-21: a
    // running band, a logo) is the page's furniture, never part of a figure, so a caption
    // near it is not given to it.
    if (repeated.has(im.id)) continue;
    els.push({ box: im.box, image: true });
  }
  // Union-find over boxes that come within `gap` of each other (a sweep in y).
  const parent = els.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  const order = els.map((_, i) => i).sort((a, b) => (els[a] as El).box.y - (els[b] as El).box.y);
  const active: number[] = [];
  for (const i of order) {
    const a = (els[i] as El).box;
    for (let k = active.length - 1; k >= 0; k--) {
      const j = active[k] as number;
      const b = (els[j] as El).box;
      if (bottom(b) + gap < a.y) {
        active.splice(k, 1);
        continue;
      }
      if (near(a, b, gap)) parent[find(i)] = find(j);
    }
    active.push(i);
  }
  // W-864 (new in WP-AQ): a chart's grid is one piece. Rules of one extent, evenly spaced,
  // join the cluster that holds any of them with a mark of its own: the outer grid lines, past
  // the plotted marks by more than the gap, held the top and bottom ticks' labels.
  // (Changed in WP-AQ.) The mark is an image or a piece that is no thin level rule (a bar, a
  // plotted line, an axis): a contents page's link underlines, evenly spaced, are rules only.
  for (const grid of chartGrids(els.map((e) => e.path))) {
    const roots = new Set(grid.map((k) => find(k)));
    const marked = [...roots].some((r) =>
      els.some(
        (e, i) =>
          find(i) === r &&
          !grid.includes(i) &&
          (e.image || (e.path && e.box.height > Math.min(tintThin, e.box.width))),
      ),
    );
    if (!marked) continue;
    // (Changed in WP-AQ, later.) No caption's line between the grid's first and last rule:
    // rules evenly spaced with captions between them are the title rules of charts stacked in
    // a column, one under each caption, and as one grid they joined every chart in it.
    const span = union(grid.map((k) => (els[k] as El).box));
    const captioned = [...captionLines].some(
      (l) => l.box.y > span.y && bottom(l.box) < bottom(span) && xOverlap(l.box, span) > 0,
    );
    if (captioned) continue;
    for (const k of grid) parent[find(k)] = find(grid[0] as number);
    for (const k of grid) (els[k] as El).grid = grid[0] as number;
  }
  const groups = new Map<number, El[]>();
  els.forEach((e, i) => {
    const r = find(i);
    const g = groups.get(r) ?? [];
    g.push(e);
    groups.set(r, g);
  });
  const cluster = (g: El[], panel = false) => ({
    box: union(g.map((e) => e.box)),
    paths: g.flatMap((e) => (e.path ? [e.path] : [])),
    images: g.filter((e) => e.image).length,
    els: g,
    panel,
  });
  // Pieces within the gap of each other, or overlapping, or of one chart grid, as groups.
  const regroup = (list: El[]): El[][] => {
    const g = [...list].sort((a, b) => a.box.y - b.box.y);
    const up = g.map((_, i) => i);
    const root = (i: number): number => {
      while (up[i] !== i) {
        up[i] = up[up[i] as number] as number;
        i = up[i] as number;
      }
      return i;
    };
    const grids = new Map<number, number>();
    for (let i = 0; i < g.length; i++) {
      const a = g[i] as El;
      if (a.grid !== undefined) {
        const k = grids.get(a.grid);
        if (k === undefined) grids.set(a.grid, i);
        else up[root(i)] = root(k);
      }
      for (let j = i + 1; j < g.length; j++) {
        const b = g[j] as El;
        if (b.box.y > bottom(a.box) + gap) break;
        if (near(a.box, b.box, gap)) up[root(i)] = root(j);
      }
    }
    const out = new Map<number, El[]>();
    g.forEach((e, i) => {
      const r = root(i);
      const group = out.get(r);
      if (group) group.push(e);
      else out.set(r, [e]);
    });
    return [...out.values()];
  };
  let clusters = [...groups.values()].map((g) => cluster(g));
  // Clusters whose boxes overlap are one figure (a frame drawn around a plot's parts).
  for (let changed = true; changed; ) {
    changed = false;
    outer: for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const a = clusters[i] as (typeof clusters)[number];
        const b = clusters[j] as (typeof clusters)[number];
        if (near(a.box, b.box, 0)) {
          clusters[i] = cluster([...a.els, ...b.els]);
          clusters.splice(j, 1);
          changed = true;
          break outer;
        }
      }
  }
  // W-681 (new in WP-AH): a figure does not grow over a filled panel of the page's own text
  // (running text, or a row of table cells, at TEXT_PANEL_MIN_SIZE × B or more) beside it.
  // The panel and its pieces leave the cluster and are judged as a cluster of their own, as
  // they were with no figure beside them; the figure keeps its small labels.
  if (panels.size)
    clusters = clusters.flatMap((c) => {
      const out = c.els.filter((e) => e.path && panels.has(e.path));
      const rest = c.els.filter((e) => !(e.path && panels.has(e.path)));
      const restPaths = rest.filter((e) => e.path).length;
      if (!out.length || (!rest.some((e) => e.image) && restPaths < FLOAT_MIN_PATHS)) return [c];
      return [cluster(rest), cluster(out, true)];
    });
  // A cluster with running prose across it (a figure, then text, then a table, all close)
  // is cut at each prose line into bands, and each band is judged on its own.
  clusters = clusters.flatMap((c) => {
    // W-601 (new in WP-AD): a ruled grid of cells is a table whose cells may hold sentences;
    // it is neither an aside's frame nor cut at its description lines, when its cells can be
    // written as text. The test is step 2's, on the same lines (no captions, no picture), so
    // a cluster kept whole here is a table there.
    // W-1781: nor is a framed table with a photo in each row.
    if (
      (c.images ? photoTable : textGrid)(
        page,
        c.paths,
        lines.filter((l) => centreIn(l.box, c.box) && !captionLines.has(l)),
        c.box,
        tintThin,
        m.bodySize,
      )
    )
      return [c];
    // W-27 (changed in WP-B): a frame of thin pieces only (a rounded box drawn as corner arcs
    // and short side strokes) around prose is an aside as a whole. Cut into bands first, its
    // top band (the corners and the first strokes) held the box's first lines as a "figure".
    // A frame has upright and level pieces; level rules alone (a form's answer lines) are not one.
    if (
      !c.images &&
      c.els.every((e) => slight(e.box, tintThin)) &&
      c.els.some((e) => e.box.height > e.box.width) &&
      c.els.some((e) => e.box.width > e.box.height)
    ) {
      const inside = lines.filter((l) => centreIn(l.box, c.box));
      const prose = proseLines(inside, c.box.width, m);
      if (prose.length >= 2 && prose.length >= 0.4 * inside.length) return [];
    }
    const within = lines.filter((l) => centreIn(l.box, c.box));
    // W-210 (new in WP-D): a line of words in display type (a title) that touches none of the
    // cluster's pieces cuts it too, as prose does: badges above a title and a rule under it
    // made one "figure" whose picture held the title's lines.
    const headings = within.filter(
      (l) =>
        isDisplayType(l, m.bodySize) &&
        words(l.text) >= 2 &&
        !c.els.some((e) => near(e.box, l.box, 0)),
    );
    // A heading cuts at its top: a piece beside it (a logo level with the title) is below the cut.
    const prose = [
      ...proseLines(within, Math.min(c.box.width, 30 * m.bodySize), m).map(
        (l) => l.box.y + l.box.height / 2,
      ),
      ...headings.map((l) => l.box.y),
    ];
    if (!prose.length) return [c];
    const bands = new Map<number, El[]>();
    for (const e of c.els) {
      const k = prose.filter((y) => y < e.box.y + e.box.height / 2).length;
      const g = bands.get(k) ?? [];
      g.push(e);
      bands.set(k, g);
    }
    // W-1160 (new in WP-BH): a band is split again into the pieces that still come within the
    // gap of each other. A piece the cut moved to another band (a page-tall decorative stroke,
    // a frame) had chained unrelated pieces into one cluster: a portrait beside a title and a
    // photo a column away made one "figure", and its picture held the title, the deck and the
    // byline between them. Pieces of one chart grid (W-864) stay together. Only pictures are
    // split apart so: a band is split when two or more of its groups hold an image of two em or more, and a
    // drawing inside a frame of thin pieces stays with the frame.
    if (bands.size < 2) return [c];
    return [...bands.values()].flatMap((g) => {
      const parts = regroup(g);
      // An image under two em (an icon, a broken picture's placeholder) is no picture here.
      const pictures = parts.filter((h) =>
        h.some((e) => e.image && Math.max(e.box.width, e.box.height) >= 2 * m.bodySize),
      ).length;
      return (pictures >= 2 ? parts : [g]).map((h) => cluster(h, c.panel));
    });
  });
  // W-863 (new in WP-AQ): a rule at a figure's top or bottom edge, apart from the rest of it
  // and wider than it, is the page's (a rule over the notes or source lines), not the figure's.
  clusters = clusters.map((c) => {
    let els = c.els;
    for (const top of [true, false]) {
      if (els.length < 2) break;
      const edge = top
        ? Math.min(...els.map((e) => e.box.y))
        : Math.max(...els.map((e) => bottom(e.box)));
      const rule = els.find(
        (e) =>
          e.path && e.box.height <= tintThin && (top ? e.box.y === edge : bottom(e.box) === edge),
      );
      if (!rule) continue;
      const rest = els.filter((e) => e !== rule);
      const r = union(rest.map((e) => e.box));
      const apart = top ? r.y - bottom(rule.box) : rule.box.y - bottom(r);
      const wider = Math.max(r.x - rule.box.x, right(rule.box) - right(r));
      if (apart >= FLOAT_EDGE_RULE_APART_LP * m.linePitch && wider >= m.bodySize) els = rest;
    }
    return els === c.els ? c : cluster(els, c.panel);
  });
  const large = clusters.filter(
    (c) =>
      (c.paths.length >= FLOAT_MIN_PATHS || c.images > 0) &&
      ((c.box.width >= FLOAT_MIN_WIDTH_EM * m.bodySize &&
        c.box.height >= FLOAT_MIN_HEIGHT_EM * m.bodySize) ||
        namedParts(c, lines, captionLines, m.bodySize)),
  );
  return clusters.filter((c) => large.includes(c) || lowTerm(c, large, lines, m.bodySize));
}

/**
 * W-1780: a tinted band is a drawn table's header row, not a tint behind prose, when a column
 * rule parts the words on it and the same rule carries on below the band, down to a row rule
 * that crosses it. A two-column table has only two pieces on its header row, so W-114 took the
 * band and the rules around it away and the table lost its first rows.
 */
function headRowOf(band: Box, on: Line[], paths: PathBox[], thin: number): boolean {
  const upright = (b: Box) => b.width <= thin && b.height > thin;
  const meets = (a: number, b: number) => Math.abs(a - b) <= thin;
  return paths.some(({ box: r }) => {
    if (!upright(r) || r.y > bottom(band) - 0.5 * band.height) return false;
    if (r.y < band.y - thin || r.x <= band.x + thin || r.x >= right(band) - thin) return false;
    const x = r.x + r.width / 2;
    if (!on.some((l) => right(l.box) <= x + thin) || !on.some((l) => l.box.x >= x - thin))
      return false;
    // The rule's end below the band: its own, or that of the next piece drawn on from it.
    let end = bottom(r);
    for (const { box: q } of paths)
      if (upright(q) && meets(q.x, r.x) && meets(q.y, bottom(band))) end = Math.max(end, bottom(q));
    if (end < bottom(band) + band.height) return false;
    return paths.some(
      ({ box: q }) =>
        q.height <= thin &&
        q.width > thin &&
        meets(q.y, end) &&
        right(q) >= x - thin &&
        q.x <= x + thin,
    );
  });
}

/**
 * W-114 (changed in WP-B): a tint behind text (a banner behind "Research article", a shaded
 * heading bar, a shaded box of prose) is not a picture's part. It is a filled path at least a
 * prose line wide (12 em, as `frames`) with text lines of words centred on it, no row of cells
 * among them (a table's header row keeps its tint), and nothing else on it but thin pieces
 * (its border, corner marks: under FLOAT_TINT_THIN_EM thick). The tint and those pieces leave
 * the clusters; before, they joined a logo or a panel near them into a "figure" whose box
 * took in the text lines between them (a title's first line, a box's first item).
 * These stay as they were (each seen to harm when dropped): a fill banded with another of the
 * same edges just above or below (a table's shaded rows: a journal paper's tables became body
 * text and its body size dropped, so its columns merged); one with three or more pieces on one
 * baseline (a table's header row); one an image touches (a photo's name bar); one bled off the
 * page; one with text level with it outside it (a shaded sidebar beside the columns).
 */
function textTints(page: PageLines, m: FloatMetrics, lines: Line[]): Set<PathBox> {
  const out = new Set<PathBox>();
  const paths = page.paths ?? [];
  const thin = FLOAT_TINT_THIN_EM * m.bodySize;
  const isThin = (b: Box) => slight(b, thin);
  // A band bled off the page edge is page design, left as it was (W-114's off-page test).
  const onPage = (b: Box) =>
    b.x >= -2 && b.y >= -2 && right(b) <= page.width + 2 && bottom(b) <= page.height + 2;
  for (const p of paths) {
    if (!p.fill || p.box.width < 12 * m.bodySize || isThin(p.box) || !onPage(p.box)) continue;
    const on = lines.filter((l) => centreIn(l.box, p.box, 0));
    if (!on.length) continue;
    if (!on.some((l) => words(l.text) >= 1) || on.some((l) => cellGaps(l) >= 2)) continue;
    // Three or more separate pieces on one baseline: a table's header row.
    const row = (l: Line) => on.filter((o) => Math.abs(o.baseline - l.baseline) < 0.5 * m.bodySize);
    if (on.some((l) => row(l).length >= 3)) continue;
    const pieces = paths.filter((q) => q !== p && centreIn(q.box, p.box, 0));
    if (pieces.some((q) => !isThin(q.box) && !sameBox(q.box, p.box))) continue;
    // An image on it or touching it: the fill is a picture's label bar or backdrop.
    if (page.images.some((im) => centreIn(im.box, p.box, 0) || near(im.box, p.box, 1, 1))) continue;
    if (paths.some((q) => q !== p && stripeOf(q, p, thin, m.linePitch))) continue;
    // Text level with it outside it: a shaded sidebar beside the columns, whose lines would
    // mix with theirs if read as text, stays as it was.
    const level = (l: Line) => {
      const cy = l.box.y + l.box.height / 2;
      return (
        cy > p.box.y && cy < bottom(p.box) && (right(l.box) < p.box.x || l.box.x > right(p.box))
      );
    };
    if (lines.some(level)) continue;
    if (headRowOf(p.box, on, paths, thin)) continue;
    out.add(p);
    for (const q of pieces) out.add(q);
  }
  // Its border may lie just outside it (a frame drawn around the fill).
  if (out.size)
    for (const q of paths)
      if (!out.has(q) && isThin(q.box))
        for (const t of out)
          if (t.fill && !isThin(t.box) && near(q.box, t.box, thin, thin)) {
            out.add(q);
            break;
          }
  return out;
}

/** W-1890: fills this close touch: they are drawn edge to edge, up to rounding. */
const GROUND_TOUCH_PT = 1;

/** W-1890: a number this many times the body's size is a poster's count, not running text. */
const POSTER_NUMBER_EM = 2;

/** W-1890: the letters and digits that make a piece of text a cell: no bullet or list number. */
const LIST_LABEL = /^(?:[^\p{L}\p{N}]*|[([]?(?:\d{1,2}|\p{L})[.)\]]?)$/u;

/**
 * W-1890: a shading painted in pieces under running text. Word and page-layout programs paint one
 * tint as many fills that touch: a strip per line, a block per column, a border in short bars.
 * Each fill looked like a table's row or a drawing's piece (`textTints` takes a tint one fill at
 * a time), so the box was a "figure" and its text was in the picture. Fills at least a prose
 * line wide (12 B) that touch are one ground. It is text's when the lines on it, clear of any
 * picture or drawing, are running text and not rows of cells. Its pieces, borders and thin rules
 * leave the clusters; the pictures on it stay and are judged on their own. Its lines are no cells
 * of a table with no rules (W-139, W-240): narrow columns side by side looked like one.
 */
export function textGrounds(
  page: PageLines,
  m: FloatMetrics,
  lines: Line[],
  captionLines: ReadonlySet<Line> = new Set(),
) {
  const out = { paths: new Set<PathBox>(), lines: new Set<Line>() };
  const paths = page.paths ?? [];
  const thin = FLOAT_TINT_THIN_EM * m.bodySize;
  const onPage = (b: Box) =>
    b.x >= -2 && b.y >= -2 && right(b) <= page.width + 2 && bottom(b) <= page.height + 2;
  const pieces = paths.filter(
    (p) =>
      p.fill &&
      !p.shading &&
      p.box.width >= 12 * m.bodySize &&
      onPage(p.box) &&
      !(p.box.width > 0.98 * page.width && p.box.height > 0.98 * page.height),
  );
  if (pieces.length < 2) return out;
  const decoration = chartLabels(page);
  const seen = new Set<PathBox>();
  const found: (Panel & { paths: PathBox[]; text: Line[] })[] = [];
  for (const first of pieces) {
    if (seen.has(first)) continue;
    const ground = [first];
    seen.add(first);
    for (const g of ground)
      for (const o of pieces)
        if (!seen.has(o) && near(o.box, g.box, GROUND_TOUCH_PT)) {
          ground.push(o);
          seen.add(o);
        }
    const tints = ground.filter((g) => !slight(g.box, thin));
    // Painted in pieces: two fills side by side, not a panel with a box on it.
    const apart = (a: Box, b: Box) =>
      !sameBox(a, b) && !(holdsBox(a, b) && a !== b) && !(holdsBox(b, a) && a !== b);
    if (!tints.some((g) => tints.some((o) => apart(g.box, o.box)))) continue;
    const on = lines.filter((l) => !l.furniture && ground.some((g) => centreIn(l.box, g.box, 0)));
    // A band that holds only a caption is the picture's, and shares its border with the frame.
    // W-2364: nor does a line that stays though it repeats say what the ground is.
    const text = on.filter(
      (l) => !captionLines.has(l) && !l.returned && !LIST_LABEL.test(l.text.trim()),
    );
    if (!text.length) continue;
    // An infographic: a count set large on it, or a title the file marks as decoration, which
    // the picture shows and the text would lose.
    const poster =
      on.some((l) => l.size >= POSTER_NUMBER_EM * m.bodySize && /\d/.test(l.text)) ||
      decoration.some((l) => ground.some((g) => centreIn(l.box, g.box, 0)));
    if (poster) continue;
    // Other ink on it: a picture, a bar, a drawing. The words over it are its labels.
    const box = union(ground.map((g) => g.box));
    // The band under a figure that holds its legend: without it the drawing falls into pieces.
    if (on[0] && captionLines.has(on[0]) && underDrawing(page, box, on, lines, ground, m)) continue;
    const ink = [
      ...paths.filter((q) => !ground.includes(q) && !slight(q.box, thin)).map((q) => q.box),
      ...page.images.map((im) => im.box),
    ].filter((b) => centreIn(b, box, 0) && !holdsBox(b, box));
    const free = text.filter(
      (l) => !ink.some((b) => xOverlap(b, l.box) > 0.5 && yOverlap(b, l.box) > 0.5),
    );
    const count = (ls: Line[]) => ls.reduce((n, l) => n + words(l.text), 0);
    const total = count(free);
    if (total < 2 * FLOAT_PROSE_MIN_WORDS || total < 0.6 * count(text)) continue;
    const running = free.filter((l) => words(l.text) >= SIDE_TEXT_LINE_WORDS);
    if (running.length < 2 || running.length < 0.6 * free.length) continue;
    // Three columns of a few lines each: too short for S6 to tell their gutters, and text in the
    // wrong order is worse than a picture in the right one.
    const columns: Line[][] = [];
    // Shortest first: a title across the columns joins none.
    for (const l of [...running].sort((q, r) => q.box.width - r.box.width)) {
      const own = columns.filter((c) => c.some((o) => xOverlap(o.box, l.box) > 0));
      if (!own.length) columns.push([l]);
      else if (own.length === 1) own[0]?.push(l);
    }
    if (columns.length > 2 && columns.some((c) => c.length < SIDE_PANEL_MIN_LINES)) continue;
    // Two pieces level with each other on one fill are cells of a row.
    const under = (l: Line) =>
      ground
        .filter((g) => centreIn(l.box, g.box, 0))
        .reduce((a, g) => (a.box.width <= g.box.width ? a : g));
    const cells = text.filter(
      (l) =>
        cellGaps(l) >= 2 ||
        text.some(
          (o) =>
            o !== l &&
            Math.abs(o.baseline - l.baseline) < 0.5 * m.bodySize &&
            xOverlap(o.box, l.box) < -m.bodySize &&
            under(o) === under(l),
        ),
    );
    if (cells.length > 0.2 * text.length) continue;
    // Nor the shaded label column of a table: numbers, or words on a fill of their own, stand
    // level with its lines beside it.
    const fills = paths.filter(
      (q) => q.fill && !slight(q.box, thin) && !ground.includes(q) && !holdsBox(q.box, box),
    );
    const beside = lines.filter(
      (o) =>
        !on.includes(o) &&
        o.box.y < bottom(box) &&
        bottom(o.box) > box.y &&
        (NUMERIC_CELL.test(o.text.trim()) || fills.some((q) => centreIn(o.box, q.box, 0))),
    );
    const rows = text.filter((l) =>
      beside.some((o) => Math.abs(o.baseline - l.baseline) < 0.5 * m.bodySize),
    );
    if (rows.length > 0.2 * text.length) continue;
    // Nor a table's column of shaded cells: two pieces or more each have a fill with words on it
    // beside them, as tall and at the same height.
    const level = (g: Box, q: Box) =>
      Math.abs(g.y - q.y) <= thin && Math.abs(bottom(g) - bottom(q)) <= thin;
    const cellRow = tints.filter((g) =>
      fills.some((q) => level(g.box, q.box) && beside.some((o) => centreIn(o.box, q.box, 0))),
    );
    if (cellRow.length >= 2) continue;
    // Nor a row of a drawn table: a column rule inside its edges runs on past it, or parts its
    // running text from cells. A rule between two columns of running text is a gutter.
    const column = paths.some(
      ({ box: q }) =>
        q.width <= thin &&
        q.height >= m.bodySize &&
        q.x > box.x + m.bodySize &&
        right(q) < right(box) - m.bodySize &&
        q.y <= bottom(box) + thin &&
        bottom(q) >= box.y - thin &&
        !(
          q.y >= box.y - thin &&
          bottom(q) <= bottom(box) + thin &&
          running.filter((l) => right(l.box) <= q.x + 1 && yOverlap(l.box, q) > 0).length > 1 &&
          running.filter((l) => l.box.x >= right(q) - 1 && yOverlap(l.box, q) > 0).length > 1
        ),
    );
    if (column) continue;
    const grid = paths.filter((q) => near(q.box, box, 1));
    if (textGrid(page, grid, on, box, thin, m.bodySize)) continue;
    const edges = paths.filter(
      (q) => slight(q.box, thin) && ground.some((g) => near(q.box, g.box, thin)),
    );
    const read = on.filter((l) => !cells.includes(l));
    found.push({ box, own: on, paths: [...ground, ...edges], text: read });
  }
  // Two panels beside one column: the text of either parts it, so each is tried while the
  // others that are not read yet are pictures.
  const read = new Set<Panel>();
  for (const f of found) {
    const others = found.filter((o) => o !== f);
    if (cutsParagraph(page, f, m, others, read)) continue;
    read.add(f);
    for (const q of f.paths) out.paths.add(q);
    for (const l of f.text) out.lines.add(l);
  }
  return out;
}

/** W-1890: a drawing over a band has this many strokes and fills at least, or a picture. */
const DRAWING_MIN_PATHS = 3;

/** W-1890: a picture or a drawing stands right over the band, no running text between the two. */
function underDrawing(
  page: PageLines,
  band: Box,
  own: Line[],
  lines: Line[],
  ground: PathBox[],
  m: FloatMetrics,
): boolean {
  const over = (b: Box) => bottom(b) <= band.y + m.linePitch && xOverlap(b, band) > 0;
  const top = lines
    .filter((l) => !own.includes(l) && over(l.box) && words(l.text) >= FLOAT_PROSE_MIN_WORDS)
    .reduce((y, l) => Math.max(y, bottom(l.box)), 0);
  const between = (b: Box) => over(b) && b.y >= top - 1 && b.y < band.y - m.linePitch;
  return (
    page.images.some((im) => between(im.box)) ||
    (page.paths ?? []).filter((p) => !ground.includes(p) && between(p.box)).length >=
      DRAWING_MIN_PATHS
  );
}

/** W-1890, W-1892: a panel that may be read as text: its box, the lines in it, and the pictures
 * that stay pictures when it is read. */
type Panel = { box: Box; own: Line[]; pictures?: Box[] };
/** W-1890, W-1892: a line step within a paragraph, at most, as a multiple of the page's pitch. */
const PARAGRAPH_STEP = 1.25;
/** W-1890, W-1892: a line that starts a list's item; the item's next line starts at its text. */
const LIST_ITEM = /^\s*(?:[^\p{L}\p{N}\s]|[([]?(?:\d{1,3}|\p{L})[.)\]])\s/u;

/**
 * W-1890, W-1892: reading the box's text would cut a paragraph outside it. Text beside a panel is
 * narrower than the text over and under it. While the panel is a picture S6 reads them as one
 * region; with the panel's lines on the page it parts them, and the panel's text comes between
 * the two halves of a sentence. Both layouts are made and compared: two lines that follow each
 * other in one paragraph or item (one size, one line step, one left edge) must still do so.
 * S6 joins an item's mark and its text into a new line, so a line is known by its first run.
 */
export function cutsParagraph(
  page: PageLines,
  panel: Panel,
  m: FloatMetrics,
  others: Panel[] = [],
  read: ReadonlySet<Panel> = new Set(),
): boolean {
  const next = (pictures: Panel[], kept: Box[] = []) => {
    const held = new Set(pictures.flatMap((p) => p.own));
    const inKept = (l: Line) => kept.some((b) => centreIn(l.box, b));
    const lines = page.lines.filter((l) => !held.has(l) && !inKept(l));
    const floats = [...pictures.map((p) => p.box), ...kept].map(
      (box) => ({ id: "", pageIndex: page.index, kind: "figure", box }) as FloatRegion,
    );
    return nextLines({ ...page, lines, floats }, m);
  };
  const asText = next(
    others.filter((o) => !read.has(o)),
    panel.pictures,
  );
  return parts(next([panel, ...others]), asText, m).size > 0;
}

/** A line, the one read after it, and the room its region leaves behind it. */
type NextLine = { line: Line; next: Line; room: number };
type NextLines = Map<string, NextLine>;

/** A run by its place and text: S6 makes new lines when it joins the pieces of a row. */
export const runKey = (r: LineRun | undefined) =>
  r ? `${r.x.toFixed(1)} ${r.baseline.toFixed(1)} ${r.text}` : "";

/** Each line of a page, by each of its runs, and the one read after it in its region. */
export function nextLines(page: PageLines, m: FloatMetrics): NextLines {
  const { regions } = orderPage(page, { nested: true, grid: m.grid?.() });
  const after: NextLines = new Map();
  for (const r of regions) {
    const edge = Math.max(...r.lines.map((l) => right(l.box)));
    const left = Math.min(...r.lines.map((l) => l.box.x));
    r.lines.forEach((l, i) => {
      const n = r.lines[i + 1];
      if (!n) return;
      const room = l.dir === "rtl" ? l.box.x - left : edge - right(l.box);
      const pair = { line: l, next: n, room };
      for (const run of l.runs) after.set(runKey(run), pair);
    });
  }
  return after;
}

/** The line itself, or behind its own mark or letter. */
const holds = (l: Line, was: Line) =>
  l.text.endsWith(was.text) && l.text.length <= was.text.length + 4;

/** The room the first word of a line takes, with the space before it. */
const firstWord = (l: Line) =>
  (((l.text.trim().split(/\s+/)[0]?.length ?? 0) + 1) * l.box.width) / Math.max(1, l.text.length);

/** W-1890: two lines of one paragraph or list item that follow each other in `was` and not in `now`. */
export function parts(was: NextLines, now: NextLines, m: FloatMetrics): Set<NextLine> {
  const out = new Set<NextLine>();
  for (const pair of new Set(was.values())) {
    const { line: a, next: b, room } = pair;
    const after = now.get(runKey(a.runs[0]));
    const step = b.baseline - a.baseline;
    const inset = a.dir === "rtl" ? right(a.box) - right(b.box) : b.box.x - a.box.x;
    const follows = after && holds(after.line, a) && holds(after.next, b);
    // A full line that wider text in its region makes a short one ends its paragraph (S9).
    const shortened = after && room < firstWord(b) && after.room >= firstWord(b);
    if (
      (!follows || shortened) &&
      Math.abs(a.size - b.size) <= 0.5 &&
      inset >= -2 &&
      inset <= (LIST_ITEM.test(a.text) ? 3 * a.size : 2) &&
      step > 0.5 * a.size &&
      step <= PARAGRAPH_STEP * m.linePitch * Math.max(1, a.size / m.bodySize) &&
      words(a.text) >= 2
    )
      out.add(pair);
  }
  return out;
}

/** W-1890, W-1892: whether panels may be read as text, and whether any was. */
interface GivenPanels {
  read: boolean;
  any: boolean;
}

/** Puts a page back as it is now: its lines, each with its fields, and its floats. */
function restorer(page: PageLines): () => void {
  const lines = page.lines.map((l) => [l, { ...l, runs: [...l.runs] }] as const);
  const { floats } = page;
  const side = new Set(page.lines.filter((l) => SIDE_LINES.has(l)));
  return () => {
    for (const [l, was] of lines) {
      if (side.has(l)) SIDE_LINES.add(l);
      else SIDE_LINES.delete(l);
      for (const k of Object.keys(l)) if (!(k in was)) delete l[k as keyof Line];
      Object.assign(l, was, { runs: [...was.runs] });
    }
    page.lines = lines.map(([l]) => l);
    page.floats = floats;
  };
}

/** W-1890, W-1892: a page whose panels may be text: both readings of it, each put in place by its
 * function. The page is left with its panels as pictures until `settlePanels` has judged it. */
interface PanelChoice {
  page: PageLines;
  regions: FloatRegion[];
  text: () => void;
  pictures: () => void;
}

/**
 * W-1890, W-1892: the page's regions; where a panel became text, the finished page is laid out
 * with its panels as text and as pictures, and when a paragraph parts they stay pictures.
 * `cutsParagraph` tries one panel before the page's other regions are known.
 */
function floatsUncut(
  page: PageLines,
  m: FloatMetrics,
  repeated: ReadonlySet<string>,
): { regions: FloatRegion[]; choice?: PanelChoice } {
  const start = restorer(page);
  const given: GivenPanels = { read: true, any: false };
  // W-2080: the second look on a page past the path cap goes with the first, both ways.
  const detect = (g: GivenPanels) => [
    ...detectPageFloats(page, m, repeated, g),
    ...earlyDrawings(page, m, repeated, g),
  ];
  const regions = detect(given);
  if (!given.any) return { regions };
  const laidOut = () =>
    nextLines({ ...page, lines: page.lines.filter((l) => !l.furniture && !l.caption) }, m);
  const asText = laidOut();
  const finish = restorer(page);
  start();
  const pictures = detect({ read: false, any: false });
  for (const { line, next } of parts(laidOut(), asText, m)) {
    // Two lines that each end a sentence cut none; one that ends one is judged by S9 where it
    // is still followed by the same line.
    const after = asText.get(runKey(line.runs[0]));
    const follows = after && holds(after.next, next);
    if (!sentenceEnd(line.text) || (!follows && !sentenceEnd(next.text)))
      return { regions: pictures };
  }
  const drawn = page.lines.filter((l) => l.furniture);
  const back = restorer(page);
  const text = () => {
    finish();
    // Only the lines that a picture would hold: S7 measures the book by the others, as before.
    for (const l of drawn) if (!l.furniture) l.panel = true;
  };
  return { regions: pictures, choice: { page, regions, text, pictures: back } };
}

/** W-1890: a square that marks an article's end. */
const ARTICLE_END = /[■□▪▫◆◇●]\s*$/u;
/** The line after each line of a paragraph, as S9 builds it, by each of the line's runs. */
export type Flow = Map<string, { line: Line; next?: Line; kind: Paragraph["kind"] }>;

/**
 * W-1890, W-1892: the pages whose panels are read as text. S9 builds the paragraphs of the page
 * both ways, with the statistics of the book as it is with its pictures: a paragraph outside the
 * panels that was whole must stay whole, and prose must not become verse.
 */
function settlePanels(pages: PageLines[], choices: PanelChoice[]): Map<PageLines, FloatRegion[]> {
  const read = new Map<PageLines, FloatRegion[]>();
  if (!choices.length) return read;
  const grid = columnGrid(pages);
  const layout = (p: PageLines) => orderPage(p, { grid, back: p.index >= (2 / 3) * pages.length });
  const layouts = pages.map(layout);
  const stats = computeBookStats(layouts, printedHeads(pages, layouts, layout));
  if (speechDashes(layouts, stats)) stats.speech = true;
  const flow = (page: PageLines): Flow => {
    const { regions } = layout(page);
    const zones = { pageIndex: page.index, regions, notes: [], continuesNote: false };
    const obstacles = [...(page.floats ?? []), ...page.images].map((o) => o.box);
    const after: Flow = new Map();
    for (const { lines, kind } of buildParagraphs(zones, stats, obstacles))
      lines.forEach((line, i) => {
        for (const run of line.runs) after.set(runKey(run), { line, next: lines[i + 1], kind });
      });
    return after;
  };
  for (const choice of choices) {
    const was = flow(choice.page);
    choice.text();
    if (paragraphsPart(was, flow(choice.page), stats.linePitch)) choice.pictures();
    else read.set(choice.page, choice.regions);
  }
  return read;
}

/** W-1890: two lines of one paragraph in `was` are not in one in `now`, or read as verse; or a
 * line of the text is in a picture or a table now. */
export function paragraphsPart(was: Flow, now: Flow, pitch: number): boolean {
  for (const { line: a, next: b, kind } of new Set(was.values())) {
    if (kind !== "prose") continue;
    const after = now.get(runKey(a.runs[0]));
    if (after?.kind === "verse" || (!after && a.furniture)) return true;
    if (!b) continue;
    const step = b.baseline - a.baseline;
    if (
      Math.abs(a.size - b.size) > 0.5 ||
      step <= 0.5 * a.size ||
      step > PARAGRAPH_STEP * Math.max(pitch, 1.2 * a.size) ||
      xOverlap(a.box, b.box) <= 0 ||
      LIST_ITEM.test(b.text) ||
      ARTICLE_END.test(a.text) ||
      (sentenceEnd(a.text) && sentenceEnd(b.text))
    )
      continue;
    if (!after?.next || !holds(after.line, a) || !holds(after.next, b)) return true;
  }
  return false;
}

/** W-1892: a side panel has this many lines of text at least, of SIDE_PANEL_LINE_WORDS on average. */
const SIDE_PANEL_MIN_LINES = 8;
const SIDE_PANEL_LINE_WORDS = 2;
/** W-1892: the share of a side panel's lines that its frame holds, and that start or end level. */
const SIDE_PANEL_SHARE = 0.7;

/** W-1892: the least picture in a side panel (a logo): as tall as a line, and this long (ems). */
const SIDE_PICTURE_EM = 3;
const sidePicture = (b: Box, m: FloatMetrics) =>
  Math.min(b.width, b.height) >= m.bodySize &&
  Math.max(b.width, b.height) >= SIDE_PICTURE_EM * m.bodySize;

type Cluster = {
  box: Box;
  paths: PathBox[];
  images: number;
  panel: boolean;
  /** W-1892: a drawing out of a side panel. */
  side?: boolean;
  /** W-2349: a drawing out of a box that frames text. */
  framed?: boolean;
};

/**
 * W-1892: the pictures and the text of a side panel, or undefined when the cluster is no side
 * panel. A panel
 * (key points, a paper's dates and addresses) is one frame or tint, thin rules between its items
 * and often a logo. Its column is narrow, so no line holds the words of prose (W-868) and the
 * whole panel was a figure. It is text when a frame holds its lines, they are set in one column
 * and start or end level, they are words and not numbers, and no rule or drawing meets them.
 */
function sidePanelArt(
  page: PageLines,
  c: Cluster,
  inside: Line[],
  m: FloatMetrics,
): { pictures: Cluster[]; text: Line[] } | undefined {
  if (inside.length < SIDE_PANEL_MIN_LINES) return undefined;
  const thin = FLOAT_TINT_THIN_EM * m.bodySize;
  const holds = (b: Box) =>
    inside.filter((l) => centreIn(l.box, b, 0)).length >= SIDE_PANEL_SHARE * inside.length;
  // Thin rules that run along the panel are its border or part its items; short ones are a
  // drawing's (a grid of squares to answer in).
  const thins = c.paths.filter((p) => slight(p.box, thin));
  const rules = thins.filter(
    ({ box: b }) => b.width >= 0.5 * c.box.width || b.height >= 0.5 * c.box.height,
  );
  const frames = c.paths.filter((p) => !slight(p.box, thin) && holds(p.box));
  // A frame may be drawn as four rules, or as a rule down its side.
  const sides = rules.filter(
    (p) => p.box.height > p.box.width && p.box.height >= SIDE_PANEL_SHARE * c.box.height,
  );
  if (!frames.length && !sides.length) return undefined;
  const drawn = [
    ...c.paths
      .filter((p) => !rules.includes(p) && !frames.includes(p))
      .map((path) => ({ box: path.box, path: path as PathBox | undefined })),
    ...page.images
      .filter((im) => centreIn(im.box, c.box, 1) && !holds(im.box))
      .map((im) => ({ box: im.box, path: undefined })),
  ];
  if (page.images.some((im) => centreIn(im.box, c.box, 1) && holds(im.box))) return undefined;
  const groups: Array<{ box: Box; els: typeof drawn }> = [];
  for (const d of drawn) {
    const met = groups.filter((g) => near(g.box, d.box, m.bodySize));
    const g = {
      box: union([d.box, ...met.map((o) => o.box)]),
      els: [d, ...met.flatMap((o) => o.els)],
    };
    for (const o of met) groups.splice(groups.indexOf(o), 1);
    groups.push(g);
  }
  // Short rules that make nothing of a picture's size are dashes and underlines.
  for (const g of [...groups])
    if (g.els.every((e) => e.path && thins.includes(e.path)) && !sidePicture(g.box, m)) {
      groups.splice(groups.indexOf(g), 1);
      rules.push(...g.els.flatMap((e) => (e.path ? [e.path] : [])));
    }
  const text = inside.filter((l) => !groups.some((g) => centreIn(l.box, g.box, 0)));
  const count = (ls: Line[]) => ls.reduce((n, l) => n + words(l.text), 0);
  const total = count(text);
  if (text.length < SIDE_PANEL_MIN_LINES || text.length < SIDE_PANEL_SHARE * inside.length)
    return undefined;
  if (total < 2 * FLOAT_PROSE_MIN_WORDS || total < SIDE_PANEL_LINE_WORDS * text.length)
    return undefined;
  const level = (edge: (b: Box) => number) =>
    Math.max(
      ...text.map((l) => text.filter((o) => Math.abs(edge(o.box) - edge(l.box)) <= 2).length),
    );
  if (
    Math.max(
      level((b) => b.x),
      level(right),
    ) <
    SIDE_PANEL_SHARE * text.length
  )
    return undefined;
  const row = (l: Line) =>
    cellGaps(l) >= 2 ||
    text.some((o) => o !== l && Math.abs(o.baseline - l.baseline) < 0.5 * l.size);
  if (text.filter(row).length > (1 - SIDE_PANEL_SHARE) * text.length) return undefined;
  if (text.filter((l) => NUMERIC_CELL.test(l.text.trim())).length > 0.1 * text.length)
    return undefined;
  // A rule or a drawing that meets a line is a drawing of its words.
  const mid = (l: Line): Box => ({
    ...l.box,
    y: l.box.y + l.box.height / 4,
    height: l.box.height / 2,
  });
  if (rules.some((p) => text.some((l) => near(p.box, mid(l), 0)))) return undefined;
  if (groups.some((g) => text.some((l) => near(g.box, mid(l), 0)))) return undefined;
  // A line the file marks as decoration is in the picture only: as text it would be lost.
  if (
    chartLabels(page).some(
      (l) => centreIn(l.box, c.box, 0) && !groups.some((g) => centreIn(l.box, g.box, 0)),
    )
  )
    return undefined;
  const pictures = groups.map((g) => ({
    box: g.box,
    paths: g.els.flatMap((e) => (e.path ? [e.path] : [])),
    images: g.els.filter((e) => !e.path).length,
    panel: false,
    side: true,
  }));
  return { pictures, text };
}

/**
 * W-681 (new in WP-AH): filled panels of the page's own text. A panel is a fill at least a
 * prose line wide (12 B, as `textTints`), on the page, with no picture on or touching it,
 * whose lines of words at TEXT_PANEL_MIN_SIZE × B or more are either text of its own (three or
 * more such lines holding FLOAT_PROSE_MIN_WORDS words or more: running text, or a list of
 * names and roles) or a row of table cells (three or more such pieces on one baseline). Nothing else lies on it but thin pieces (borders,
 * cell rules) and fills that carry its own lines (a header row) or run across it as bars no
 * taller than 1.5 LP (a label bar). A plot's
 * backdrop holds its marks and a legend its swatches, so neither is a panel. Returns the
 * panels with those pieces.
 */
function textPanels(page: PageLines, m: FloatMetrics, lines: Line[]): Set<PathBox> {
  const out = new Set<PathBox>();
  const paths = page.paths ?? [];
  const thin = FLOAT_TINT_THIN_EM * m.bodySize;
  const minSize = TEXT_PANEL_MIN_SIZE * m.bodySize;
  const onPage = (b: Box) =>
    b.x >= -2 && b.y >= -2 && right(b) <= page.width + 2 && bottom(b) <= page.height + 2;
  for (const p of paths) {
    if (!p.fill || p.box.width < 12 * m.bodySize || slight(p.box, thin) || !onPage(p.box)) continue;
    const on = lines.filter((l) => centreIn(l.box, p.box, 0));
    const text = on.filter((l) => l.size >= minSize && words(l.text) >= 1);
    if (!text.length) continue;
    const cells = text.filter((l) => /\p{L}/u.test(l.text));
    const running =
      cells.length >= 3 && cells.reduce((n, l) => n + words(l.text), 0) >= FLOAT_PROSE_MIN_WORDS;
    const row = cells.some(
      (l) => cells.filter((o) => Math.abs(o.baseline - l.baseline) < 0.5 * m.bodySize).length >= 3,
    );
    if (!running && !row) continue;
    if (page.images.some((im) => centreIn(im.box, p.box, 0) || near(im.box, p.box, 1, 1))) continue;
    const pieces = paths.filter((q) => q !== p && centreIn(q.box, p.box, 0));
    const own = (q: PathBox) =>
      slight(q.box, thin) ||
      sameBox(q.box, p.box) ||
      (q.fill === true &&
        (on.some((l) => centreIn(l.box, q.box, 0)) ||
          // a label bar across the panel, its label set a little off it
          (q.box.height <= 1.5 * m.linePitch &&
            Math.abs(q.box.x - p.box.x) < m.bodySize &&
            Math.abs(right(q.box) - right(p.box)) < m.bodySize)));
    if (!pieces.every(own)) continue;
    out.add(p);
    for (const q of pieces) out.add(q);
  }
  return out;
}

/**
 * W-1163 (new in WP-BH): a card that holds both a photo and running text (a tinted box with
 * a photo and paragraphs beside or under it, a row of portraits over their quotes) is a
 * backdrop, not the picture's piece. A card is a fill at least a prose line wide (12 B, as
 * `textTints`), on the page and not the page itself, with an image on it, and running text of
 * its own on it: SIDE_TEXT_MIN_LINES lines or more at TEXT_PANEL_MIN_SIZE × B or more, of
 * FLOAT_PROSE_MIN_WORDS × 2 words in all, over no image and no other fill or drawing (only the
 * card under them). It is a box among the page's text, not the page's backdrop: as much
 * running text lies off it as on it. Its outline and the long rules on it go with it. With
 * the card, the photos and the text between them were one "figure" whose picture held the
 * paragraphs.
 */
function textCards(page: PageLines, m: FloatMetrics, lines: Line[]): Set<PathBox> {
  const out = new Set<PathBox>();
  const paths = page.paths ?? [];
  const thin = FLOAT_TINT_THIN_EM * m.bodySize;
  const minSize = TEXT_PANEL_MIN_SIZE * m.bodySize;
  const onPage = (b: Box) =>
    b.x >= -2 && b.y >= -2 && right(b) <= page.width + 2 && bottom(b) <= page.height + 2;
  const letters = (l: Line) => (l.text.match(/\p{L}{2,}/gu) ?? []).length;
  // The lines at `min` points or more on fill `p` over none of its ink (its images, its other
  // fills and drawings), when it holds an image; null when it holds none.
  const freeOn = (p: PathBox, min: number): Line[] | null => {
    // A fill the card lies on (a box around it) is no ink on it, even with its centre on it.
    const others = paths.filter(
      (q) =>
        q !== p &&
        !slight(q.box, thin) &&
        !sameBox(q.box, p.box) &&
        !holdsBox(q.box, p.box) &&
        centreIn(q.box, p.box, 0),
    );
    const pics = page.images.filter((im) => centreIn(im.box, p.box, 0));
    if (!pics.length) return null;
    const ink = [...others.map((q) => q.box), ...pics.map((im) => im.box)];
    return lines.filter(
      (l) =>
        !l.furniture &&
        l.size >= min &&
        letters(l) >= 2 &&
        centreIn(l.box, p.box, 0) &&
        !ink.some((b) => xOverlap(b, l.box) > 0.5 && yOverlap(b, l.box) > 0.5),
    );
  };
  for (const p of paths) {
    if (!p.fill || p.box.width < 12 * m.bodySize || slight(p.box, thin) || !onPage(p.box)) continue;
    if (p.box.width > 0.98 * page.width && p.box.height > 0.98 * page.height) continue;
    const free = freeOn(p, minSize);
    if (!free) continue;
    const total = free.reduce((n, l) => n + letters(l), 0);
    if (free.length < SIDE_TEXT_MIN_LINES || total < 2 * FLOAT_PROSE_MIN_WORDS) continue;
    // The lines must be running text, not a chart's labels: most hold three words or more.
    if (free.filter((l) => letters(l) >= SIDE_TEXT_LINE_WORDS).length < 0.6 * free.length) continue;
    // A box among the page's text, not the page's own backdrop: as much running text lies
    // off it as on it (a tint under a whole article keeps to W-27 and W-80).
    const off = lines.filter(
      (l) =>
        !l.furniture &&
        l.size >= minSize &&
        letters(l) >= SIDE_TEXT_LINE_WORDS &&
        !centreIn(l.box, p.box, 0),
    );
    if (off.reduce((n, l) => n + letters(l), 0) < total) {
      // W-1163: a titled inset can occupy most of the page. Its title
      // bar and several long lines clear of the graphics distinguish
      // it from a background tint or the labels of a diagram.
      const bar = paths.find(
        (q) =>
          q.fill &&
          q !== p &&
          q.box.height < 3 * m.linePitch &&
          Math.abs(q.box.y - p.box.y) < 2 &&
          Math.abs(q.box.x - p.box.x) < 2 &&
          Math.abs(right(q.box) - right(p.box)) < 2 &&
          lines.some((l) => centreIn(l.box, q.box, 0) && letters(l) >= 2),
      );
      if (
        !bar ||
        free.filter(
          (l) =>
            l.box.y >= bottom(bar.box) &&
            l.box.width >= 0.7 * p.box.width &&
            letters(l) >= FLOAT_PROSE_MIN_WORDS,
        ).length < SIDE_TEXT_MIN_LINES
      )
        continue;
      out.add(bar);
    }
    out.add(p);
    // Its outline, and a rule on it over half its height or width (an edge, a timeline beside
    // its steps), drawn as paths of their own, go with it.
    const b = p.box;
    const edge = (q: Box) =>
      sameBox(q, b) ||
      (holdsBox(b, q) && slight(q, thin) && (q.height > 0.5 * b.height || q.width > 0.5 * b.width));
    for (const q of paths) if (q !== p && edge(q.box)) out.add(q);
    // A card on it that holds a photo and a line of running text of its own, in any size (a
    // dark panel with photos over their small caption, a slide's thumbnail over its title),
    // goes with it too: left alone, it and its photos were the new "figure", and its picture
    // held that text.
    for (const q of paths) {
      if (q === p || out.has(q) || !q.fill || slight(q.box, thin) || !holdsBox(b, q.box)) continue;
      const own = freeOn(q, 0);
      if (own?.some((l) => letters(l) >= SIDE_TEXT_LINE_WORDS)) out.add(q);
    }
  }
  return out;
}

/**
 * Another fill with the same left and right edges just above or below (within the taller
 * one's height and a line pitch): `p` is one of a table's banded rows, not a text tint.
 */
const stripeOf = (q: PathBox, p: PathBox, thin: number, lp: number) =>
  q.fill === true &&
  !slight(q.box, thin) &&
  !sameBox(q.box, p.box) &&
  Math.abs(q.box.x - p.box.x) < 2 &&
  Math.abs(q.box.x + q.box.width - (p.box.x + p.box.width)) < 2 &&
  Math.max(q.box.y - (p.box.y + p.box.height), p.box.y - (q.box.y + q.box.height)) <=
    Math.max(q.box.height, p.box.height) + lp;

/** A border stroke (under `thin` thick) or a corner arc (under twice that both ways). */
const slight = (b: Box, thin: number) =>
  Math.min(b.width, b.height) <= thin || Math.max(b.width, b.height) <= 2 * thin;

const sameBox = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5;

/** W-865: a source or notes line, in the languages of the caption words (W-861). */
const SOURCE_LINE =
  /^(?:sources?|notes?|fuentes?|notas?|fontes?|quellen?|anmerkungen?|anm\.|fonti|remarques?)\s*:/iu;

/** W-2082: this many names of a drawing's parts, of this many characters each at most. */
const NAMED_PARTS_MIN = 2;
const PART_NAME_MAX_CHARS = 5;

/** W-867: a tick label: a number alone ("25.0", "1,5", "−10", "40%"). */
const TICK_LABEL = /^[-−–+]?[$€£¥]?\d[\d.,\s]*%?$/u;

/** W-2081: a tick label with its unit ("£150bn", "20 km", "30€"). */
const UNIT_TICK = /^[-−–+]?[$€£¥]?\d[\d.,\s]*(?:%|[$€£¥]|\p{L}{1,3})?$/u;

/** W-2081: a word of an axis's row of years or amounts ("2015-", "2024/25", "40%"). */
const AXIS_WORD = /^[-−–+]?[$€£¥]?\d[\d.,]*(?:[-–/]\d*|%)?$/u;

/** W-2080: how far over a plot past the path cap its title can stand, in line pitches. */
const PLOT_TITLE_REACH_LP = 3;

/** W-2080: a panel's letter, then its title. */
const PANEL_TITLE = /^\(?[a-h]\)?\s+\p{Lu}\p{L}/u;

/** W-2081: a line of FLOAT_GRID_MIN_LINES such words or more: the labels under a chart's axis. */
function axisRow(l: Line): boolean {
  const w = l.text.trim().split(/\s+/);
  return w.length >= FLOAT_GRID_MIN_LINES && w.every((t) => AXIS_WORD.test(t));
}

/**
 * W-867 (new in WP-AQ): a chart's value axis. A column of FLOAT_GRID_MIN_LINES or more tick
 * labels (numbers alone, one size), lined up on one edge, evenly spaced (W-864's ratio), beside
 * the box within FLOAT_AXIS_REACH_EM × B and level with it, is the chart's: the box takes the
 * whole column, unless prose would come inside. The labels sat further from the plot than a
 * label's reach, and stayed as a run of loose numbers after the picture.
 */
function axisColumn(box: Box, lines: Line[], captionLines: Set<Line>, m: FloatMetrics): Box {
  const reach = FLOAT_AXIS_REACH_EM * m.bodySize;
  let b = box;
  for (const left of [true, false]) {
    const ticks = lines.filter(
      (l) =>
        !captionLines.has(l) &&
        !centreIn(l.box, b) &&
        UNIT_TICK.test(l.text.trim()) &&
        (left
          ? right(l.box) <= b.x + 1 && b.x - right(l.box) <= reach
          : l.box.x >= right(b) - 1 && l.box.x - right(b) <= reach),
    );
    const edge = (l: Line) => (left ? right(l.box) : l.box.x);
    for (const t of ticks) {
      const col = ticks
        .filter((o) => Math.abs(edge(o) - edge(t)) <= 2 && Math.abs(o.size - t.size) < 0.5)
        .sort((x, y) => x.baseline - y.baseline);
      if (col.length < FLOAT_GRID_MIN_LINES || col[0] !== t) continue;
      const gaps = col.slice(1).map((o, k) => o.baseline - (col[k] as Line).baseline);
      const lo = Math.min(...gaps);
      if (lo < 0.8 * t.size || Math.max(...gaps) > FLOAT_GRID_EVEN_RATIO * lo) continue;
      if (!col.some((o) => o.box.y < bottom(b) && bottom(o.box) > b.y)) continue;
      const grown = union([b, ...col.map((o) => o.box)]);
      const newly = lines.filter(
        (o) => !col.includes(o) && centreIn(o.box, grown) && !centreIn(o.box, b),
      );
      if (proseLines(newly, grown.width, m).length) continue;
      b = grown;
      break;
    }
  }
  return b;
}

/** W-1164: a line in display type that carries on a title's line outside the picture. */
function endsTitle(l: Line, lines: Line[], inside: Line[], B: number): boolean {
  if (!isDisplayType(l, B)) return false;
  return lines.some(
    (o) =>
      !inside.includes(o) &&
      Math.abs(o.size - l.size) < 0.5 &&
      o.baseline < l.baseline &&
      l.baseline - o.baseline <= 1.6 * l.size &&
      xOverlap(o.box, l.box) > 0 &&
      words(o.text) > 4,
  );
}

/** Grows a figure's box over the small labels just outside it (axis titles, legends). */
/** W-1830: a line that opens with a table's number stands just over the box, or in its first row. */
function ownTitle(box: Box, lines: Line[], m: FloatMetrics): boolean {
  return lines.some((l) => {
    const t = l.text.trim();
    return (
      CAPTION_OPENS.test(t) &&
      KIND_OF_CAPTION(t) === "table" &&
      l.box.y < box.y + m.bodySize &&
      box.y - bottom(l.box) <= m.linePitch + m.bodySize &&
      xOverlap(l.box, box) >= 0.5 * l.box.width
    );
  });
}

/** W-2039: a line that opens with one small letter, the raised label of a note. */
const raisedLabel = (l: Line) => {
  const first = l.runs[0];
  return !!first && first.size < 0.85 * l.size && /^\s*\p{L}\s*$/u.test(first.text);
};

/** W-2039: a line that opens a note of its own: a number, a sign or a raised letter, then words. */
const opensNote = (l: Line) =>
  /^\s*(?:\d{1,3}\s*\p{L}|[*†‡§¶#]+\s?\p{L}{2})/u.test(l.text) || raisedLabel(l);

function growOverLabels(
  box: Box,
  lines: Line[],
  captionLines: Set<Line>,
  m: FloatMetrics,
  notes = false,
  pastCap = false,
): Box {
  let b = notes ? box : axisColumn(box, lines, captionLines, m);
  for (let pass = 0; pass < 4; pass++) {
    const reachY = FLOAT_LABEL_REACH_LP * m.linePitch;
    const add = lines.filter((l) => {
      if (captionLines.has(l) || centreIn(l.box, b)) return false;
      // WP-E: a drawn table takes in only its notes: small type set under its last rule (the
      // source line "https://doi.org/…", "Abbreviations: …").
      if (notes && (l.size >= 0.95 * m.bodySize || l.box.y < bottom(b) - 1)) return false;
      // W-865 (new in WP-AQ): a figure's source or note line ("Source: …", "Fuente: …") is
      // set below it as text: grown into the picture, its words were pixels only.
      if (!notes && SOURCE_LINE.test(l.text)) return false;
      const label =
        l.size < 0.95 * m.bodySize ||
        words(l.text) <= 4 ||
        l.box.width < 0.35 * b.width ||
        // W-2080: a panel's letter and title ("a Change in humidity") over a plot found past the cap.
        (pastCap && PANEL_TITLE.test(l.text) && bottom(l.box) <= b.y + 1) ||
        // W-2081: a row of years or amounts is an axis's, in any size.
        axisRow(l);
      if (!label || l.box.width > 1.05 * b.width) return false;
      // W-866 (new in WP-AQ): nor is the last line of a title or sentence that is no label: a
      // line of its size and face just above, outside the figure, carries on into it (a chart
      // title over two lines kept its first line as text and its second as pixels).
      // (Changed in WP-AV, W-942.) Not under a row of numbers alone.
      if (
        lines.some(
          (o) =>
            o !== l &&
            !captionLines.has(o) &&
            !centreIn(o.box, b) &&
            Math.abs(o.size - l.size) < 0.5 &&
            o.baseline < l.baseline &&
            l.baseline - o.baseline <= 1.6 * l.size &&
            xOverlap(o.box, l.box) > 0 &&
            o.size >= 0.95 * m.bodySize &&
            words(o.text) > 4 &&
            // W-942 (new in WP-AV): a row of numbers alone (an axis's tick labels) is a chart's
            // labels, not a title's line: the axis title under it is a label too.
            !o.text
              .trim()
              .split(/\s+/)
              .every((w) => TICK_LABEL.test(w)) &&
            o.box.width >= 0.35 * b.width &&
            o.runs.some((r) => r.text.trim() && r.style.bold) ===
              l.runs.some((r) => r.text.trim() && r.style.bold),
        )
      )
        return false;
      // W-441 (WP-U): nor is a head: a line in heading type (HEADING_SIZE_RATIO × the body or
      // more, or all bold at body size) with a line of prose under it, within two line
      // pitches and at its left edge, is the title of that prose ("Purpose" under a boxed
      // callout), not a label of the figure above it.
      const bold = l.runs.every((r) => !r.text.trim() || r.style.bold);
      if (
        (l.size >= HEADING_SIZE_RATIO * m.bodySize || (bold && l.size >= 0.95 * m.bodySize)) &&
        lines.some(
          (o) =>
            o !== l &&
            !captionLines.has(o) &&
            !centreIn(o.box, b) &&
            o.baseline > l.baseline &&
            o.baseline - l.baseline <= 2 * m.linePitch + l.size &&
            Math.abs(o.box.x - l.box.x) < m.bodySize &&
            proseLines([o], 0, m).length > 0,
        ) &&
        // A display line the figure already holds, just above at the same left, carries on
        // into this one (a two-line title set over a photo): they go together.
        !lines.some(
          (q) =>
            q !== l &&
            centreIn(q.box, b) &&
            q.size >= HEADING_SIZE_RATIO * m.bodySize &&
            q.baseline < l.baseline &&
            l.baseline - q.baseline <= 1.5 * Math.max(q.size, l.size) &&
            Math.abs(q.box.x - l.box.x) < m.bodySize,
        )
      )
        return false;
      // (Changed in WP-O2) Nor is a paragraph's last line: a short line under a line of a
      // column (12 em wide, as `frames`), at its left edge and a line pitch down.
      if (
        lines.some(
          (o) =>
            o !== l &&
            !captionLines.has(o) &&
            Math.abs(o.box.x - l.box.x) < 1 &&
            Math.abs(o.size - l.size) < 0.5 &&
            o.baseline < l.baseline &&
            l.baseline - o.baseline <= 1.6 * m.linePitch &&
            o.box.width >= 12 * m.bodySize,
        )
      )
        return false;
      // W-2039: a table's note of several lines stays whole, as text under the table: the lines
      // after its first are refused above, so the first would be cut from its sentence. The first
      // may be set in from the others, and it runs on: it is as wide as the next. One that opens
      // with a number is left alone: it may be the page's footnote.
      const under = (o: Line, x: number, from: Line) =>
        !opensNote(o) &&
        !captionLines.has(o) &&
        !centreIn(o.box, b) &&
        Math.abs(o.box.x - x) < 1 &&
        Math.abs(o.size - from.size) < 0.5 &&
        o.baseline > from.baseline &&
        o.baseline - from.baseline <= 1.6 * m.linePitch;
      if (
        notes &&
        l.box.width >= 12 * m.bodySize &&
        !/^\s*\d{1,3}\s*\p{L}/u.test(l.text) &&
        !raisedLabel(l) &&
        // Nor from the middle of a note: the line above it is the same note's.
        !lines.some((o) => under(l, raisedLabel(o) ? l.box.x : o.box.x, o)) &&
        // A cell beside the table, over the note's end: the table is as wide as its note, which
        // draws that column in.
        !lines.some(
          (o) =>
            o.box.x > right(b) &&
            right(o.box) <= right(l.box) + l.size &&
            o.box.y >= b.y &&
            bottom(o.box) <= bottom(b),
        ) &&
        lines.some(
          (o) =>
            right(l.box) >= right(o.box) - 3 * l.size &&
            (under(o, l.box.x, l) ||
              (l.box.x > o.box.x &&
                l.box.x - o.box.x <= 3 * l.size &&
                under(o, o.box.x, l) &&
                lines.some((q) => under(q, o.box.x, o)))),
        )
      )
        return false;
      // W-2080: a plot's title in the type of its labels, over its middle, stands further off when
      // the plot is a surface seen from the side.
      const title =
        pastCap &&
        l.size < 0.8 * m.bodySize &&
        Math.abs(l.box.x + l.box.width / 2 - b.x - b.width / 2) < m.bodySize &&
        l.box.width < b.width &&
        near(l.box, b, 0, PLOT_TITLE_REACH_LP * m.linePitch) &&
        bottom(l.box) <= b.y;
      const vertical =
        title || (xOverlap(l.box, b) > 0.5 * l.box.width && near(l.box, b, 0, reachY));
      const side =
        !notes && l.box.y < bottom(b) && bottom(l.box) > b.y && near(l.box, b, 0.8 * m.bodySize, 0);
      if (!(vertical || side)) return false;
      // WP-E: a label never stretches the box onto prose (a figure set beside the text, an
      // equation above it reaching into the next column): the prose would go into the picture.
      const grown = union([b, l.box]);
      return !lines.some(
        (o) =>
          o !== l &&
          !captionLines.has(o) &&
          !centreIn(o.box, b) &&
          xOverlap(o.box, grown) > 0 &&
          yOverlap(o.box, grown) > 0 &&
          proseLines([o], 0, m).length > 0,
      );
    });
    if (!add.length) break;
    b = union([b, ...add.map((l) => l.box)]);
  }
  return b;
}

/**
 * W-981 (new in WP-AX): a chart's legend comes whole. A key is a small drawn mark (at most
 * LEGEND_KEY_MAX_EM × B wide and 1.5 × B tall: a colour swatch, a line sample) with a line of
 * words starting just right of it (within 1.5 × B), level with it. When the figure holds a key,
 * the keys of the same size in its column (one left edge) or its row (one level) that follow on
 * from it outside the figure, each within LEGEND_KEY_STEP_LP line pitches of the last (in a
 * row: within 3 × B of the last one's words), are the figure's too, with their lines, unless a
 * line of prose or a caption would come inside. The label reach took a legend's first entry, or
 * the entries level with the plot, and left the rest as loose lines after the picture.
 */
function legendKeys(
  page: PageLines,
  box: Box,
  lines: Line[],
  captionLines: Set<Line>,
  m: FloatMetrics,
): Box {
  const B = m.bodySize;
  const cy = (b: Box) => b.y + b.height / 2;
  const words = (k: Box) =>
    lines.find(
      (l) =>
        !captionLines.has(l) &&
        l.box.x >= right(k) - 1 &&
        l.box.x - right(k) <= 1.5 * B &&
        Math.abs(cy(l.box) - cy(k)) <= 0.6 * l.size &&
        /\p{L}{2}/u.test(l.text),
    );
  const keys = (page.paths ?? [])
    .filter(
      (p) =>
        !p.furniture &&
        p.box.width <= LEGEND_KEY_MAX_EM * B &&
        p.box.height <= 1.5 * B &&
        Math.max(p.box.width, p.box.height) >= 0.2 * B &&
        // (Changed in WP-AX) a swatch or a line key, never a sliver taller than it is wide:
        // that is a table's column rule beside a cell's first word.
        (p.box.width >= 0.2 * B || p.box.height <= p.box.width),
    )
    .flatMap((p) => {
      const l = words(p.box);
      return l ? [{ box: p.box, line: l }] : [];
    });
  const seeds = keys.filter((k) => centreIn(k.box, box));
  if (!seeds.length) return box;
  const same = (a: Box, b: Box) =>
    Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
  const add = new Set<(typeof keys)[number]>();
  for (const seed of seeds) {
    const kin = keys.filter((k) => k !== seed && same(k.box, seed.box) && !centreIn(k.box, box));
    // A column: one left edge, chained down and up from the seed.
    for (const dir of [1, -1]) {
      let at = seed;
      for (;;) {
        const next = kin
          .filter(
            (k) =>
              Math.abs(k.box.x - at.box.x) <= 1 &&
              dir * (k.box.y - at.box.y) > 0.5 * at.box.height &&
              dir * (k.box.y - at.box.y) <= LEGEND_KEY_STEP_LP * m.linePitch,
          )
          .sort((a, b) => dir * (a.box.y - b.box.y))[0];
        if (!next || add.has(next)) break;
        add.add(next);
        at = next;
      }
    }
    // A row: one level, chained right and left from the seed.
    for (const dir of [1, -1]) {
      let at = seed;
      for (;;) {
        const next = kin
          .filter(
            (k) =>
              Math.abs(cy(k.box) - cy(at.box)) <= 1 &&
              (dir > 0
                ? k.box.x > right(at.line.box) - 1 && k.box.x - right(at.line.box) <= 3 * B
                : right(k.line.box) < at.box.x + 1 && at.box.x - right(k.line.box) <= 3 * B),
          )
          .sort((a, b) => dir * (a.box.x - b.box.x))[0];
        if (!next || add.has(next)) break;
        add.add(next);
        at = next;
      }
    }
  }
  if (!add.size) return box;
  const grown = union([box, ...[...add].flatMap((k) => [k.box, k.line.box])]);
  const blocked = lines.some(
    (o) =>
      !centreIn(o.box, box) &&
      centreIn(o.box, grown) &&
      (captionLines.has(o) || proseLines([o], 0, m).length > 0),
  );
  return blocked ? box : grown;
}

/**
 * W-1161 (new in WP-BH): a figure's lines that carry on the column's running text. A seed is
 * a prose line outside the figure (FLOAT_PROSE_MIN_WORDS words or more, body size, not set
 * aside by an earlier stage); a figure line joins when it is within half a point of the size
 * of the line it follows, as bold or not, its baseline under FLOW_PITCH × its size from that
 * line's, the two overlapping across half the narrower one's width or more, with no other line between them in that span, and it
 * has words (two of two letters or more, a tick row or numbers alone never), and it runs out
 * past the figure's ink (its drawn pieces' box) by half an em on one side, as a line wrapped
 * round a drawing does (a line inside a frame does not). The walk goes
 * both ways from each seed, line by line, and on through the column's other lines outside
 * the figure (a short line, a paragraph's last), which carry it but seed nothing.
 */
function flowLines(inside: Line[], page: PageLines, B: number, drawn: Box): Line[] {
  const letters = (l: Line) => (l.text.match(/\p{L}{2,}/gu) ?? []).length;
  const bold = (l: Line) => l.runs.some((r) => r.text.trim() && r.style.bold);
  const body = (l: Line) => Math.abs(l.size - B) < 0.8;
  // Wrapped round the drawing: the line runs out past its ink on one side.
  const pastInk = (l: Line) => l.box.x < drawn.x - 0.5 * B || right(l.box) > right(drawn) + 0.5 * B;
  const cand = inside.filter((l) => !l.furniture && body(l) && letters(l) >= 2 && pastInk(l));
  if (!cand.length) return [];
  const all = page.lines.filter((l) => !l.furniture || inside.includes(l));
  const seeds = page.lines.filter(
    (l) =>
      !l.furniture &&
      !inside.includes(l) &&
      body(l) &&
      words(l.text) >= FLOAT_PROSE_MIN_WORDS &&
      letters(l) >= FLOAT_PROSE_MIN_WORDS - 2,
  );
  // The column's other text lines outside the figure carry the walk on (a short line, a
  // paragraph's last), though they are no seeds.
  const outside = page.lines.filter(
    (l) => !l.furniture && !inside.includes(l) && body(l) && letters(l) >= 1,
  );
  const out = new Set<Line>();
  const seen = new Set<Line>(seeds);
  const follows = (a: Line, o: Line) => {
    const [hi, lo] = a.baseline < o.baseline ? [a, o] : [o, a];
    const step = lo.baseline - hi.baseline;
    if (step <= 0.5 * a.size || step > FLOW_PITCH * a.size) return false;
    if (Math.abs(a.size - o.size) > 0.5 || bold(a) !== bold(o)) return false;
    // Over the narrower line's width: a line of the next column (or a table row reaching
    // under it) that only touches it at an edge carries nothing on.
    if (xOverlap(a.box, o.box) < 0.5 * Math.min(a.box.width, o.box.width)) return false;
    const span = union([a.box, o.box]);
    return !all.some(
      (q) =>
        q !== a &&
        q !== o &&
        q.baseline > hi.baseline + 0.5 &&
        q.baseline < lo.baseline - 0.5 &&
        xOverlap(q.box, span) > 0,
    );
  };
  for (const seed of seeds) {
    const queue = [seed];
    while (queue.length) {
      const a = queue.pop() as Line;
      for (const o of cand) {
        if (out.has(o) || !follows(a, o)) continue;
        out.add(o);
        queue.push(o);
      }
      for (const o of outside) {
        if (seen.has(o) || !follows(a, o)) continue;
        seen.add(o);
        queue.push(o);
      }
    }
  }
  return [...out];
}

/**
 * W-822 (new in WP-AO): the lines of a figure that are running text, not labels: a block of
 * SIDE_TEXT_MIN_LINES or more lines in one size, most flush at one left edge (the others
 * paragraphs' first lines, indented up to 2 em), a steady line apart (under SIDE_TEXT_PITCH ×
 * their size between baselines), every line but the first and last (a label, a paragraph's
 * short end) with SIDE_TEXT_LINE_WORDS words or more unless the next line is indented, and
 * FLOAT_PROSE_MIN_WORDS × 2 words in all, over which nothing is drawn: no
 * path or image of the page crosses the block, other than one that holds the whole block or
 * the whole figure (a panel or tint the text and drawing sit on).
 */
const SIDE_LINES = new WeakSet<Line>();

function sideText(inside: Line[], page: PageLines, area: Box, overPictures = false): Line[] {
  const out: Line[] = [];
  const ink = [
    ...(page.paths ?? []).map((p) => p.box),
    ...(overPictures ? [] : page.images.map((im) => im.box)),
  ];
  const holds = holdsBox;
  // W-1778: a cell of a ruled table is the table's, however much it reads like running text.
  const drawnBoxes = (page.paths ?? []).map((p) => p.box);
  const ups = drawnBoxes.filter((b) => b.width <= RULE_MAX_THICK_PT && b.height > b.width);
  const levels = drawnBoxes.filter((b) => b.height <= RULE_MAX_THICK_PT && b.width > b.height);
  const cell = (block: Box, own: Line[]) =>
    ups.length > 1 &&
    levels.length > 1 &&
    inRuledCell(
      block,
      inside.filter((q) => !own.includes(q)).map((q) => q.box),
      ups,
      levels,
      drawnBoxes,
    );
  const letters = (l: Line) => (l.text.match(/\p{L}{2,}/gu) ?? []).length;
  const left = new Set<Line>();
  // Only lines that are still the page's text: one an earlier stage marked (furniture) would
  // be dropped, not read, once out of the figure.
  const sorted = inside.filter((l) => !l.furniture).sort((a, b) => a.baseline - b.baseline);
  for (const l of sorted) {
    if (left.has(l)) continue;
    const run = [l];
    left.add(l);
    // The column's left edge; a paragraph's first line may be indented up to 2 em from it.
    let edge = l.box.x;
    for (const o of sorted) {
      const last = run[run.length - 1] as Line;
      if (left.has(o) || o.baseline <= last.baseline) continue;
      if (Math.abs(o.box.x - edge) > 2 * l.size || Math.abs(o.size - l.size) > 0.5) continue;
      if (o.baseline - last.baseline > SIDE_TEXT_PITCH * l.size) break;
      // a line between the two in the same column ends the run
      if (
        inside.some(
          (q) =>
            q !== o &&
            q !== last &&
            q.baseline > last.baseline &&
            q.baseline < o.baseline &&
            xOverlap(q.box, union([o.box, last.box])) > 0,
        )
      )
        break;
      run.push(o);
      left.add(o);
      edge = Math.min(edge, o.box.x);
    }
    if (run.length < SIDE_TEXT_MIN_LINES) continue;
    // A listing in a monospaced face is code shown in a panel, not running text: W-114 keeps it.
    if (run.filter((x) => x.runs.every((r) => r.style?.mono)).length * 2 > run.length) continue;
    // Flush: most lines start at the edge (the rest are paragraphs' indented first lines).
    if (run.filter((x) => x.box.x - edge <= 1).length < 0.5 * run.length) continue;
    const total = run.reduce((n, x) => n + letters(x), 0);
    // A short line inside the block ends a paragraph: the next line is indented.
    const short = run.some(
      (x, i) =>
        i > 0 &&
        i < run.length - 1 &&
        letters(x) < SIDE_TEXT_LINE_WORDS &&
        (run[i + 1] as Line).box.x - edge <= 0.5 * x.size,
    );
    if (short || total < 2 * FLOAT_PROSE_MIN_WORDS) continue;
    const block = union(run.map((x) => x.box));
    const drawn = ink.some(
      (b) =>
        xOverlap(b, block) > 0.5 && yOverlap(b, block) > 0.5 && !holds(b, block) && !holds(b, area),
    );
    // Nor may another of the figure's lines lie over it (a big quote mark): the mask could
    // not white the text out under the glyphs the picture keeps.
    const overlaid = inside.some(
      (q) => !run.includes(q) && xOverlap(q.box, block) > 0.5 && yOverlap(q.box, block) > 0.5,
    );
    if (!drawn && !overlaid && !cell(block, run)) out.push(...run);
  }
  // W-1162 (new in WP-BH): a block's next paragraph, too short to be a block itself (two
  // lines after a paragraph space), carries on the block: a line of the block's size at its
  // left edge, under SIDE_TEXT_PARA_GAP × its size below the block's last line, with words,
  // no line between and nothing drawn over it, is running text too.
  for (let grew = out.length > 0; grew; ) {
    grew = false;
    for (const o of sorted) {
      if (out.includes(o) || letters(o) < 2) continue;
      const prev = out.find(
        (l) =>
          Math.abs(l.size - o.size) <= 0.5 &&
          Math.abs(l.box.x - o.box.x) <= 1 &&
          o.baseline > l.baseline &&
          o.baseline - l.baseline <= SIDE_TEXT_PARA_GAP * l.size &&
          !inside.some(
            (q) =>
              q !== o &&
              q !== l &&
              q.baseline > l.baseline + 0.5 &&
              q.baseline < o.baseline - 0.5 &&
              xOverlap(q.box, union([o.box, l.box])) > 0,
          ),
      );
      if (!prev) continue;
      const drawn = ink.some(
        (b) =>
          xOverlap(b, o.box) > 0.5 &&
          yOverlap(b, o.box) > 0.5 &&
          !holds(b, o.box) &&
          !holds(b, area),
      );
      const overlaid = inside.some(
        (q) => q !== o && xOverlap(q.box, o.box) > 0.5 && yOverlap(q.box, o.box) > 0.5,
      );
      if (drawn || overlaid || cell(o.box, [o])) continue;
      out.push(o);
      grew = true;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// W-92: display equations

interface Segment {
  pieces: Line[];
  box: Box;
  /** The pieces without the equation number. */
  body: Line[];
  number?: Line;
  math: number;
  chars: number;
}

function segments(lines: Line[], fs: Box[], all: Line[]): Segment[] {
  const byRow = new Map<string, Line[]>();
  for (const l of lines) {
    const f = frameAt(l.box.x + l.box.width / 2, fs, all);
    const k = `${l.row}:${Math.round(f.left)}:${Math.round(f.right)}`;
    const g = byRow.get(k) ?? [];
    g.push(l);
    byRow.set(k, g);
  }
  const out: Segment[] = [];
  for (const pieces of byRow.values()) {
    pieces.sort((a, b) => a.box.x - b.box.x);
    out.push({ pieces, box: union(pieces.map((p) => p.box)), body: pieces, math: 0, chars: 0 });
  }
  return out;
}

/** W-1349: TeX sets a display fraction's numerator about 0.4 em over its bar (its box's foot). */
const BAR_REACH_EM = 0.5;
/** W-1352 (changed): the least height, × its size, of a lone glyph taken for a big sign. */
const HANG_BOX_EM = 1.5;
/** W-1358: the most room, × B, between a paragraph's last line and the full line over it. */
const PARAGRAPH_END_GAP_EM = 0.3;
/** W-1422: how far past its font box a neighbouring line's ink may reach, × its size. */
const NEIGHBOUR_REACH_EM = 0.3;
/** W-1422: the room drawn under an equation holding a hanging big sign, × B. */
const HANG_PAD_EM = 1.2;
/** W-1420: the least room, × the line pitch, between a set-off maths row and the text by it. */
const SET_OFF_LP = 1.35;
/** W-1420: the least share of a set-off row's characters in maths fonts or signs. */
const SET_OFF_MATH_SHARE = 0.5;
/** W-2280: the least room, × B, between a flush numbered display and its number. */
const FLUSH_NUMBER_GAP_EM = 2;
/** W-2280: a word with a letter of the Mathematical Alphanumeric Symbols block. */
const MATH_ALPHANUMERIC_WORD = /\S*[\u{1D400}-\u{1D7FF}]\S*/gu;
/** W-1420: the fewest characters of a set-off row (shorter ones are W-92's to judge). */
const SET_OFF_MIN_CHARS = 8;
/**
 * W-1420 (changed in WP-DV): the standard EPUB's text column in em of body text, the 6-inch
 * screen's characters per line at half an em each; a picture wider than this is shrunk to fit.
 */
const STANDARD_COLUMN_EM = SIX_INCH_CHARS * 0.5;
/** W-1420 (changed in WP-DV): the least scale, × body size, of a picture holding W-1420 rows. */
const SET_OFF_LEGIBLE_SCALE = 0.7;

type EqDisplay = { box: Box; lines: Line[]; number?: string; numberLine?: Line; reading?: string };

/** W-1644: unambiguous single-level fractions in an equation picture. */
function displayReading(page: PageLines, body: Line[]) {
  if (body.length < 2 || !body.some((l) => l.text.includes("="))) return;
  const runs = body.flatMap((l) => l.runs).filter((r) => r.text.trim());
  const box = union(body.map((l) => l.box));
  const bars = (page.paths ?? [])
    .filter(
      (p) =>
        p.stroke && !p.furniture && p.box.height === 0 && p.box.width > 0 && holdsBox(box, p.box),
    )
    .map((p) => p.box);
  const axis = bars[0]?.y;
  if (axis === undefined || bars.some((b) => b.y !== axis)) return;
  const size = Math.max(...runs.map((r) => r.size));
  const parts = runs.map((r) => {
    const text = r.text.trim();
    const sub =
      r.script === "sub" && r.size <= size * SUPSUB_SIZE_RATIO && /^[\p{L}\d]+$/u.test(text);
    return { x: r.x, text: sub ? `_(${text})` : text, run: r };
  });
  const terms: { x: number; text: string }[] = [];
  for (const bar of bars) {
    const inside = parts.filter(
      ({ run: r }) => r.x + r.width / 2 >= bar.x && r.x + r.width / 2 <= right(bar),
    );
    const above = inside.filter(({ run: r }) => r.baseline < bar.y);
    const below = inside.filter(({ run: r }) => r.baseline > bar.y && r.y >= bar.y - 0.25 * r.size);
    if (!above.length || !below.length || above.length + below.length !== inside.length) return;
    // Scripts from S3 are relative to the display's main line. A raised
    // power in the denominator can still sit below that line. Measure each
    // term against its own baseline before serialising it for alt text.
    const read = (items: typeof parts) =>
      plainScripts(termText(items.map(({ run }) => ({ ...run, text: mathReading(run) }))));
    let numerator = read(above);
    let denominator = read(below);
    // Large operators and nested script groups can have several competing
    // baselines. Keep the original linear reading on both sides in that case.
    const pair = numerator + denominator;
    if (/[∑∏∫]/u.test(pair) && /[₍₎⁽⁾]/u.test(pair)) {
      const linear = (items: typeof parts) =>
        items
          .sort((a, b) => a.x - b.x)
          .map((i) => i.text)
          .join("");
      numerator = linear(above);
      denominator = linear(below);
    }
    terms.push({ x: bar.x, text: `(${numerator})/(${denominator})` });
    for (const item of inside) parts.splice(parts.indexOf(item), 1);
  }
  if (
    !parts.some((p) => p.text.includes("=")) ||
    parts.some(({ run: r }) => !r.script && (r.y > axis || r.y + r.height < axis))
  )
    return;
  return [...parts, ...terms]
    .sort((a, b) => a.x - b.x)
    .map((p) => p.text)
    .join(" ");
}

/** W-1644: recover a labelled equation whose closing delimiter touches the number. */
function labelledFractions(page: PageLines, eqs: EqDisplay[], lines: Line[], B: number) {
  if (!page.paths?.length) return;
  const labels = lines.filter((l) => EQ_NUMBER.test(l.text.trim()));
  if (!labels.length) return;
  for (const line of lines) {
    if (!/:.*=/u.test(line.text) || line.float || eqs.some((e) => e.lines.includes(line))) continue;
    // The printed number can be on the same line or on a separate closing run.
    const end = lines.find(
      (l) =>
        l.box.x >= line.box.x &&
        Math.abs(l.baseline - line.baseline) <= B &&
        /\)\s*$/.test(l.text) &&
        labels.some((n) => Math.abs(right(n.box) - right(l.box)) < B),
    );
    if (!end) continue;
    const cut = cutTrailing(end, "(");
    if (!cut || !labels.some((n) => Math.abs(n.box.x - cut.right.box.x) < B)) continue;
    const near = lines.filter(
      (l) =>
        l.box.x >= line.box.x &&
        right(l.box) <= right(end.box) + B &&
        Math.abs(l.baseline - line.baseline) <= B,
    );
    if (near.some((l) => eqs.some((e) => e.lines.includes(l)))) continue;
    const digits = near.filter(
      (l) => l !== end && /^\d+$/.test(l.text.trim()) && centreIn(l.box, cut.right.box),
    );
    const numberLine = cut.right;
    numberLine.runs.push(...digits.flatMap((l) => l.runs));
    numberLine.runs.sort((a, b) => a.x - b.x);
    numberLine.text = numberLine.runs.map((r) => r.text.trim()).join("");
    const number = EQ_NUMBER.exec(numberLine.text)?.[1];
    if (!number) continue;
    const body = near.filter((l) => l !== end && !digits.includes(l)).concat(cut.left);
    if (!displayReading(page, body) || !near.every((l) => page.lines.includes(l))) continue;
    // Only the actual member objects can be replaced. The original lines array can be stale.
    page.lines = page.lines.flatMap((l) =>
      l === end ? [cut.left, numberLine] : digits.includes(l) ? [] : [l],
    );
    eqs.push({
      box: union(body.map((l) => l.box)),
      lines: [...body, numberLine],
      number,
      numberLine,
    });
  }
}

/** W-1643: a brace drawn separately can leave no text glyph. Require a
 * sequence of complete equalities with a fraction and raised powers, plus
 * a detached equation number on the following baseline. Keep the exponents
 * in the linear reading, which must fit without W-124 truncation. */
function taggedSystemReading(rows: Line[], B: number) {
  if (
    rows.length < 3 ||
    !rows.some((l) => l.text.includes("/")) ||
    !rows.some((l) => l.runs.some((r) => r.script === "sup"))
  )
    return;
  const parts: string[] = [];
  for (const [i, l] of rows.entries()) {
    const prev = rows[i - 1];
    if (prev && (l.baseline - prev.baseline < B / 2 || l.baseline - prev.baseline > 2 * B)) return;
    if (!/^[^=]+=[^=]+$/u.test(l.text)) return;
    let text = "";
    for (const r of l.runs) {
      const t = r.text.trim();
      if (!t) continue;
      if (r.script) {
        if (!/^\d+(?:\.\d+)?$/u.test(t)) return;
        text += r.script === "sup" ? `^(${t})` : `_(${t})`;
      } else text += (text && !/^[.,]/u.test(t) ? " " : "") + t;
    }
    parts.push(text);
  }
  return parts.join(" ");
}

/** The upper part and waist of a built-up brace beside the equalities
 * of a single marked system. A table may also contain separate equations. */
function bracedSystem(lines: Line[]) {
  const tag = lines[0]?.runs[0]?.mcid;
  if (!tag || !lines.every((l) => l.runs.every((r) => r.mcid === tag))) return false;
  const top = lines.find((l) => l.text.includes("⎧"));
  return (
    !!top &&
    lines.some(
      (l) =>
        l.text.includes("⎨") &&
        l.baseline > top.baseline &&
        Math.abs(l.box.x - top.box.x) < 0.3 * top.size,
    ) &&
    lines.filter((l) => l.text.includes("=")).length >= 2
  );
}

/** An unnumbered piecewise definition. The values between the brace
 * and aligned interval conditions must cover both sides of its baseline. */
function piecewiseDefinition(rows: Line[], B: number) {
  const lead = rows.find((l) => /=\s*\{$/u.test(l.text.trim()));
  if (
    !lead ||
    rows.some((l) => l.box.x < lead.box.x || Math.abs(l.baseline - lead.baseline) > 3 * B)
  )
    return false;
  const cases = rows.filter((l) => l.box.x > right(lead.box) && /∈\s*[([]/u.test(l.text));
  const first = cases[0];
  if (!first || cases.length < 2 || !cases.every((l) => Math.abs(l.box.x - first.box.x) < 0.5 * B))
    return false;
  const values = rows.filter(
    (l) => l.box.x >= right(lead.box) - 0.2 * B && right(l.box) < first.box.x,
  );
  return (
    cases.some((l) => l.baseline < lead.baseline) &&
    cases.some((l) => l.baseline > lead.baseline) &&
    cases.every((l) => values.some((v) => Math.abs(v.baseline - l.baseline) < 0.3 * B))
  );
}

/** An indexed left operand can sit outside the first recognised row of
 * a derivation. Require the relation immediately to its right and at least
 * one more row beneath it in the same marked-content sequence. */
function indexedOperand(rows: Line[], B: number) {
  if (rows.length < 3) return;
  const left = rows.reduce((a, b) => (a.box.x < b.box.x ? a : b));
  if (
    !/^\p{L}$/u.test(left.runs[0]?.text ?? "") ||
    left.runs.length < 2 ||
    !left.runs.slice(1).every((r) => r.script) ||
    !rows.some((l) => l.baseline > left.baseline + B) ||
    rows.some((l) => l.baseline < left.baseline - 2 * B)
  )
    return;
  if (
    rows.some(
      (l) =>
        /^[=≤≥]/u.test(l.text.trim()) &&
        l.box.x >= right(left.box) &&
        l.box.x - right(left.box) < 1.5 * B &&
        Math.abs(l.baseline - left.baseline) < 0.2 * B,
    )
  )
    return left;
}

/** W-1643: one marked-content sequence can bind a system to its side conditions.
 * Leaving one behind makes that line a neighbour that cuts through the crop. */
function completeSystems(eqs: EqDisplay[], lines: Line[], B: number) {
  const byTag = new Map<string, Line[]>();
  for (const line of lines) {
    const tag = line.runs[0]?.mcid;
    if (!tag || line.runs.some((r) => r.mcid !== tag)) continue;
    const rows = byTag.get(tag) ?? [];
    rows.push(line);
    byTag.set(tag, rows);
  }
  for (const rows of byTag.values()) {
    if (rows.some((l) => /\p{Ll}{2,}\s+\p{Ll}{2,}/u.test(l.text))) continue;
    const cases = piecewiseDefinition(rows, B);
    const operand = indexedOperand(rows, B);
    const system = rows.filter((l) => l.text.includes("=")).length >= 2;
    if (!cases && !operand && !system) continue;
    const box = union(rows.map((l) => l.box));
    const reading = taggedSystemReading(rows, B);
    const numbers = lines.filter(
      (l) =>
        l.box.x >= right(box) &&
        l.baseline >= box.y &&
        l.baseline <= bottom(box) + (reading ? 1.5 : 1) * B &&
        EQ_NUMBER.test(l.text.trim()),
    );
    const numberLine = numbers[0];
    if (numbers.length > 1 || (!numberLine && !cases && !operand)) continue;
    const members = new Set(numberLine ? [...rows, numberLine] : rows);
    const touched = eqs.filter((e) => e.lines.some((l) => members.has(l)));
    if (touched.some((e) => e.lines.some((l) => !members.has(l)))) continue;
    if (touched.length === 1 && touched[0]?.lines.length === members.size) continue;
    // Without a single number tying the fragments together, only extend
    // one recognised derivation back to its missing left operand.
    if (
      operand &&
      !cases &&
      !numberLine &&
      (touched.length !== 1 || touched[0]?.lines.includes(operand))
    )
      continue;
    const number = numberLine && EQ_NUMBER.exec(numberLine.text.trim())?.[1];
    if (numberLine && !number) continue;
    const detached =
      numberLine &&
      reading &&
      numberLine.box.y >= bottom(box) &&
      numberLine.box.x >= right(box) + B &&
      floatAlt({ kind: "equation", text: reading, number }).endsWith(reading);
    if (numberLine && !detached && numberLine.baseline > bottom(box) + B) continue;
    if (!touched.length && !detached && !rows.some((l) => /[{⎧]/u.test(l.text))) continue;
    // Leave the drawn brace one line of room above and below its rows.
    const extent = detached ? { ...box, y: box.y - B, height: box.height + 2 * B } : box;
    if (lines.some((l) => !members.has(l) && centreIn(l.box, extent))) continue;
    for (const e of touched) eqs.splice(eqs.indexOf(e), 1);
    eqs.push({
      box: extent,
      lines: [...members],
      numberLine,
      number,
      reading: detached ? reading : undefined,
    });
  }
}

function equations(
  page: PageLines,
  lines: Line[],
  m: FloatMetrics,
  taken: Set<Line>,
  sideBySide: (a: EqDisplay, b: EqDisplay) => boolean = () => false,
): EqDisplay[] {
  const B = m.bodySize;
  const free = lines.filter((l) => !taken.has(l));
  const fs = frames(lines, m);
  const segs = segments(free, fs, lines);
  for (const s of segs) {
    const last = s.pieces[s.pieces.length - 1] as Line;
    const first = s.pieces[0] as Line;
    if (s.pieces.length > 1 && EQ_NUMBER.test(last.text.trim())) {
      s.number = last;
      s.body = s.pieces.slice(0, -1);
    } else if (s.pieces.length > 1 && EQ_NUMBER.test(first.text.trim())) {
      s.number = first;
      s.body = s.pieces.slice(1);
    }
    s.chars = s.body.reduce((n, l) => n + nonSpace(l.text), 0);
    s.math = s.body.reduce((n, l) => n + mathChars(l, page.fonts), 0);
  }
  const first = (s: Segment) => s.pieces[0] as Line;
  // W-1358 (new in WP-DR): a short maths-rich line that opens with a prose word and starts
  // where the prose line just over it starts, a line pitch under it, while that line runs to
  // the column's right, is the end of that line's paragraph ("ensure λ̃(λ) = λ∗." closing a
  // list item set in from the column), not a display: a display sits off the text before it,
  // by a display skip above and an inset or centring across.
  const paragraphEnd = (l: Line, frameRight: number) => {
    const head = l.text.trim().split(/\s+/u)[0] ?? "";
    if (!/^\p{Ll}{3,}$/u.test(head) || MATH_WORDS.test(head)) return false;
    const over = lines
      .filter(
        (o) =>
          o !== l &&
          bottom(o.box) <= l.box.y + 0.3 * B &&
          Math.abs(o.box.x - l.box.x) <= 0.2 * B &&
          xOverlap(o.box, l.box) > 0,
      )
      .sort((a, b) => bottom(b.box) - bottom(a.box))[0];
    if (!over || l.box.y - bottom(over.box) > PARAGRAPH_END_GAP_EM * B) return false;
    if (right(over.box) < frameRight - B) return false;
    return over.text.split(/\s+/u).filter((w) => /^\p{Ll}{2,}[,.;:]?$/u.test(w)).length >= 3;
  };
  // W-92: a word as prose writes it, lower case after at most a capital ("RiRm" is maths), and
  // not in Greek letters ("ρi" is a variable).
  const plainWords = (l: Line, least = 2) => plainWordCount(l.text, least);
  // W-2290: a line that starts and ends level with the line a line pitch over or under it, that
  // one being prose or another such line, is a line of their paragraph however much of it is
  // maths ("2026; M ± SD = 26.0 ± 4.3 y; 24 women) participated after").
  const amidProse = (l: Line, seen = new Set<Line>()): boolean => {
    seen.add(l);
    return lines.some((o) => {
      const off = Math.abs(o.baseline - l.baseline);
      return (
        !seen.has(o) &&
        off > 0.8 * B &&
        off <= m.linePitch + 0.1 * B &&
        Math.abs(o.box.x - l.box.x) <= 0.2 * B &&
        Math.abs(right(o.box) - right(l.box)) <= 0.2 * B &&
        (plainWords(o, 3) >= 2 || amidProse(o, seen))
      );
    });
  };
  // W-1420 (new in WP-DV): a row of maths set off from the text over and under it is a
  // display, however wide and however many symbols it has: TeX sets a display a display skip
  // (about half a line or more) away from its paragraph, and a long formula fills the column or
  // nearly so, flush or barely inset, where W-92's inset and width tests miss it. The row is one
  // baseline, at least half maths, has a relation or operator sign, no word of prose (three
  // letters or more, not a maths word such as Var or log), stays within its column, and the
  // lines just over and under it in that column are each at least SET_OFF_LP line pitches away
  // by baseline (a column's last line needs only the room over it).
  // Rows that are displays only since WP-DV (W-1420): set off, or W-92's only against the frame
  // they stick out of on one side.
  const newRows = new Set<Segment>();
  const setOffRow = (s: Segment, f: { left: number; right: number }) => {
    if (s.number || s.chars < SET_OFF_MIN_CHARS || s.math < SET_OFF_MATH_SHARE * s.chars)
      return false;
    const text = s.body.map((l) => l.text).join(" ");
    if (!/[=<>≤≥≈∼≡∈⊂⊆→+−×∑∏∫]/u.test(text)) return false;
    // A row that opens with a list label ("d)", "ii.", "3.") is an item of a list, not a display.
    if (/^\s*(?:\(?[a-z]\)|\(?[ivx]{1,4}[.)]|\d{1,2}[.)])\s/u.test(text)) return false;
    if (s.body.some((l) => plainWords(l, 3) > 0)) return false;
    const box = union(s.body.map((l) => l.box));
    if (box.x < f.left - B || right(box) > f.right + B) return false;
    const base = Math.max(...s.body.map((l) => l.baseline));
    const top = Math.min(...s.body.map((l) => l.baseline));
    if (base - top > 0.5 * B) return false;
    const column = lines.filter(
      (o) =>
        !s.pieces.includes(o) &&
        nonSpace(o.text) > 0 &&
        xOverlap(o.box, box) > 0 &&
        o.box.x >= f.left - B &&
        right(o.box) <= f.right + B,
    );
    // Measured to the nearest lines of text (body size, a word of prose): a display's own
    // scripts and limits, or the pieces of the display before it, bring the text no nearer.
    const text2 = column
      .filter((o) => Math.abs(o.size - B) < 1 && plainWords(o, 2) > 0)
      .sort((a, b) => a.baseline - b.baseline);
    const above = text2.filter((o) => o.baseline < top - 0.5 * B).at(-1);
    const below = text2.find((o) => o.baseline > base + 0.5 * B);
    // The column's own line pitch here (the median step between its lines of text that follow
    // one another), else the book's: two-column and one-column pages of a paper differ.
    const steps = text2
      .slice(1)
      .map((o, i) => o.baseline - (text2[i] as Line).baseline)
      .filter((d) => d > 0.8 * B && d < 1.8 * B)
      .sort((x, y) => x - y);
    const pitch = steps.length >= 3 ? (steps[Math.floor(steps.length / 2)] as number) : m.linePitch;
    if (!above || top - above.baseline < SET_OFF_LP * pitch) return false;
    return !below || below.baseline - base >= SET_OFF_LP * pitch;
  };
  const display = (s: Segment) => {
    if (!s.body.length || s.chars === 0) return false;
    // W-1916: a list's bullet standing apart from its text (at the right of a right-to-left
    // line) is no formula, though its font is one of signs.
    if (s.body.every((l) => LONE_BULLET.test(l.text.trim()))) return false;
    // W-2302: a prime under the line belongs to a letter that was not found; as text the formula
    // would say something else, so the row stays a picture.
    if (s.body.some(hasStrayPrime)) return true;
    const box = union(s.body.map((l) => l.box));
    // W-270: a row that sticks out of the frame at its middle is not in that frame (a stack of
    // displays of body size can make a frame of its own); it is measured against the narrowest
    // frame that holds it whole. (Changed in WP-DV, W-1420: on either side, not both.)
    const at = frameAt(box.x + box.width / 2, fs, lines);
    const out = box.x < at.left - B || right(box) > at.right + B;
    const f = out ? (frameAround(box, fs, lines) ?? at) : at;
    // W-1867 (new in WP-GJ): a row with a limit stacked under or over a big sign (S3's
    // `stackedLimit`: "x" under a sum) and no word of prose is a display, kept whole as a
    // picture: only display style stacks limits, and as text the limit becomes an index beside
    // the sign. The maths share tests below miss such a row when a glyph drawn as a picture
    // carries it ("H(χ)" with its letter unread) or a letter at a Latin code reads as Latin.
    if (
      s.body.some((l) => l.runs.some((r) => r.stackedLimit)) &&
      s.body.every((l) => plainWords(l, 3) === 0) &&
      box.x >= f.left - B &&
      right(box) <= f.right + B
    )
      return true;
    // W-2280 (new in WP-HC): a numbered row set flush with its column's left edge, as some
    // journals set their displays, is a display when it is mostly maths with no word of prose
    // and its number stands apart from it by more than two ems: a justified line of prose never
    // leaves such a gap before a number at its end. A word in the maths alphabets ("𝛾𝑝𝑎") is no
    // word of prose.
    const flushNumbered = (seg: Segment, b: Box, share: number) =>
      !!seg.number &&
      share >= SET_OFF_MATH_SHARE &&
      seg.body.every((l) => plainWordCount(l.text.replace(MATH_ALPHANUMERIC_WORD, ""), 3) === 0) &&
      seg.number.box.x - right(b) > FLUSH_NUMBER_GAP_EM * B;
    const byW92 = (f: { left: number; right: number }) => {
      const width = f.right - f.left;
      if (width <= 0) return false;
      const inset = box.x >= f.left + EQUATION_MIN_INSET_EM * B;
      const narrow = box.width <= 0.9 * width;
      const share = s.math / s.chars;
      if (!narrow) return false;
      // W-92 (changed in fix round): a number on its own row level with the display (beside a
      // fraction, "ð14Þ" a few points under "fsw < fr < 5fsw/6") counts as its number here too.
      const numbered =
        s.number ||
        free.some(
          (l) =>
            EQ_NUMBER.test(l.text.trim()) &&
            l.row !== first(s).row &&
            l.box.x > right(box) + B &&
            right(l.box) <= f.right + B &&
            l.box.y + l.box.height / 2 >= box.y - 0.5 * B &&
            l.box.y + l.box.height / 2 <= bottom(box) + 0.5 * B,
        );
      if (numbered && (share >= 0.1 || /[=<>≤≥∈]/.test(s.body.map((l) => l.text).join(" "))))
        return inset || box.x >= f.left + 0.5 * B || flushNumbered(s, box, share);
      if (s.body.length === 1 && paragraphEnd(s.body[0] as Line, f.right)) return false;
      if (s.body.length === 1 && amidProse(s.body[0] as Line)) return false;
      return (
        inset && share > EQUATION_MATH_FRACTION && words(s.body.map((l) => l.text).join(" ")) <= 25
      );
    };
    // Rows a display only since WP-DV (W-1420: set off, or measured against the frame it
    // sticks out of on one side) are marked for the legibility test below.
    if (byW92(out && box.x < at.left - B && right(box) > at.right + B ? f : at)) return true;
    if (f.right - f.left <= 0 || (!(out && byW92(f)) && !setOffRow(s, f))) return false;
    newRows.add(s);
    return true;
  };
  const displays = segs.filter(display);
  // W-92 (changed in X4 round): words of running text ("is the limit of"), or a piece of a row
  // that runs on as prose, are never drawn into a display's picture; nor is a tall inline sign
  // (an integral in the line "for any K, where ∫ :u²: dx is …") that stands in a prose row.
  const proseWords = (l: Line) => {
    const ws = l.text.split(/\s+/u).filter(Boolean).length;
    const plain = plainWords(l);
    return ws >= 3 && plain >= 2 && plain >= 0.5 * ws;
  };
  // W-92 (changed in X4 round, third pass): the row is followed through its neighbours, so an
  // inline formula in the middle of a sentence ("such that E|F| < ∞ and E|e^F| < ∞ for some p,
  // q. Then,") counts as prose even where the words are a few pieces away.
  // Rows are compared by their main baselines (a big bracket's line box spans three rows), and
  // with the line the row starts from, so a stack of brace pieces does not climb the page.
  // A lone big sign (an inline integral; not a letter, nor a bracket or bar that may span
  // rows) stands in the row whose baseline its middle holds.
  const holds = (s: Line, l: Line) =>
    l.baseline > s.box.y + 0.2 * s.box.height &&
    l.baseline < bottom(s.box) - 0.2 * s.box.height &&
    loneSign(s);
  const level = (o: Line, l: Line) => {
    if (holds(o, l) || holds(l, o)) return true;
    const top = Math.max(o.baseline - 0.75 * o.size, l.baseline - 0.75 * l.size);
    const low = Math.min(o.baseline + 0.2 * o.size, l.baseline + 0.2 * l.size);
    return low - top >= 0.5 * 0.95 * Math.min(o.size, l.size);
  };
  // W-92 (changed in WP-Q): a row runs on within its own column only. A display's number at
  // its column's right edge, a gutter (under 1.5 B) from the next column's text, is not in
  // that text's row; nor is the display.
  // Both lie inside one of their frames (± 1 B): frames found from a piece's centre differ
  // inside one column (a binomial in "into (n−2 k−1) w(G), we obtain"), so equal frames are
  // not asked for.
  const sameColumn = (o: Line, l: Line) => {
    const u = union([o.box, l.box]);
    return [o, l].some((x) => {
      const f = frameAt(x.box.x + x.box.width / 2, fs, lines);
      return u.x >= f.left - B && right(u) <= f.right + B;
    });
  };
  const adjoins = (o: Line, l: Line) =>
    Math.max(o.box.x - right(l.box), l.box.x - right(o.box)) <= 1.5 * B && sameColumn(o, l);
  const inProseRow = (l: Line, group: Line[]) => {
    if (hasStrayPrime(l)) return false; // W-2302
    const row = [l];
    for (let i = 0; i < row.length; i++)
      for (const o of free)
        if (!row.includes(o) && !group.includes(o) && level(o, l) && adjoins(o, row[i] as Line)) {
          if (proseWords(o)) return true;
          row.push(o);
        }
    // A row that starts within an em of its column's left edge and has two words of prose (three letters
    // or more: "mi" is a variable) between its formulas is a line of text, however much of it
    // is maths.
    const f = frameAt(l.box.x, fs, lines);
    const startsLeft = row.some((o) => o.box.x <= f.left + B);
    // W-92 (changed in X4 round, fourth pass): and the text runs on past the formula (words to
    // its right, or the row fills the column); the words themselves are text. A short row that
    // ends in the formula ("3: Compute
    // L2 norm: N2(∆) ← ‖∆i‖2", a step of an algorithm) keeps its formula as a picture.
    const runsOn =
      plainWords(l, 3) > 0 ||
      row.some((o) => o.box.x >= right(l.box) - 0.2 * B && plainWords(o, 3) > 0) ||
      Math.max(...row.map((o) => right(o.box))) >= f.right - B;
    // W-2290: in a row with a relation sign, a word in the maths alphabets ("𝐷𝑖𝑟𝑒𝑐𝑡 × 𝑅𝑎𝑡𝑖𝑜")
    // is a quantity's name, not a word of prose.
    const relation = row.some((o) => /[=<>≤≥≈∼≡]/u.test(o.text));
    const inProse = (o: Line) =>
      relation ? plainWordCount(o.text.replace(MATH_ALPHANUMERIC_WORD, ""), 3) : plainWords(o, 3);
    return startsLeft && runsOn && row.reduce((n, o) => n + inProse(o), 0) >= 2;
  };
  // W-92 (changed in X4 round, fourth pass): a piece of a row of text a full row under or over
  // the display's rows (the end of a footnote's line, "taking the value λ.", that S4 put in the
  // display's segment) leaves the display: it does not make the whole display a line of text.
  for (const s of displays) {
    const strays = s.body.filter((p) => {
      const rest = s.body.filter((o) => o !== p).map((o) => o.baseline);
      if (!rest.length) return false;
      const off = p.baseline > Math.max(...rest) + B || p.baseline < Math.min(...rest) - B;
      return off && inProseRow(p, s.pieces);
    });
    if (!strays.length || strays.length === s.body.length) continue;
    s.pieces = s.pieces.filter((p) => !strays.includes(p));
    s.body = s.body.filter((p) => !strays.includes(p));
    s.box = union(s.pieces.map((p) => p.box));
    s.chars = s.body.reduce((n, l) => n + nonSpace(l.text), 0);
    s.math = s.body.reduce((n, l) => n + mathChars(l, page.fonts), 0);
  }
  // The displays' pictures from the rows taken as displays (`dry`: S3's scripts are not yet
  // put back on their lines).
  // W-1867 (changed in WP-HC): a line that runs on from a display's column across the gutter
  // into prose of the next column (S3 joined a row of the display to the other column's line
  // level with it) is a line of text. Taken in, the display reached over both columns and took
  // that column's line, and the lines beside it, along. Measured against the column the
  // display's own rows stand in (`f`), so a display set across both columns, whose column is
  // the page, is not cut.
  const acrossGutter = (l: Line, f: { left: number; right: number }) =>
    plainWords(
      {
        ...l,
        text: l.runs
          .filter((r) => r.x >= f.right || r.x + r.width <= f.left)
          .map((r) => r.text)
          .join(" "),
      },
      3,
    ) >= 2;
  const columnOf = (b: Box) => frameAt(b.x + b.width / 2, fs, lines);
  const build = (shown: Segment[], dry: boolean) => {
    const cand = shown.filter(
      (s) => !s.pieces.some((p) => inProseRow(p, s.pieces) || acrossGutter(p, columnOf(s.box))),
    );
    const small = (s: Segment) =>
      !cand.includes(s) &&
      !s.pieces.some((p) => inProseRow(p, s.pieces)) &&
      s.chars > 0 &&
      s.chars <= 24 &&
      (s.box.height < 0.95 * B ||
        s.math / s.chars >= 0.5 ||
        s.pieces.every((p) => p.size < 0.9 * B));
    const joinGap = (EQUATION_JOIN_LP - 1) * m.linePitch + 0.35 * B;
    const vGap = (a: Box, b: Box) => Math.max(a.y - bottom(b), b.y - bottom(a));
    // W-92 (changed in X4 round, fourth pass): a numbered row flush with the column, a short
    // left-hand side ("PairAcc(p, S)  (1)"), directly over a display that opens with a relation
    // ("= 1/|S| Σ …") starts that display: its number and its left-hand side go with the picture.
    for (const s of segs) {
      if (!s.number || cand.includes(s) || s.chars > 24) continue;
      if (s.body.some((p) => plainWords(p, 3) > 0)) continue;
      const opens = cand.some((c) => {
        if (c.number || c.box.y < bottom(s.box) - 0.2 * B || c.box.y - bottom(s.box) > joinGap)
          return false;
        // Its first piece: the leftmost one level with it (the "=" may sit on the fraction bar,
        // below the numerator's row).
        const lead = free
          .filter((l) => {
            const cy = l.box.y + l.box.height / 2;
            return cy >= c.box.y && cy <= bottom(c.box) + 1.5 * B && xOverlap(l.box, c.box) > -B;
          })
          .sort((a, b) => a.box.x - b.box.x)[0];
        return !!lead && lead.box.x > s.box.x && /^[=<>≤≥≈∼≡]/u.test(lead.text.trim());
      });
      if (opens) cand.push(s);
    }
    // W-92 (changed in X4 round): a row of short maths fragments between two display rows (a
    // MathType numerator, "1 b1 1  Li þ Lg  2Migþ Ls", above the bar of eq. 13) is not "small"
    // by size or font, yet belongs to the display: inset, narrow, a few words and no prose word,
    // and touching another display row the group has not reached yet.
    const bridge = (o: Segment, g: Segment[]) => {
      if (o.chars === 0 || o.number) return false;
      const text = o.body.map((l) => l.text).join(" ");
      if (words(text) > 12 || /\p{Ll}{5,}/u.test(text)) return false;
      const f = frameAt(o.box.x + o.box.width / 2, fs, lines);
      if (o.box.x < f.left + EQUATION_MIN_INSET_EM * B || o.box.width > 0.9 * (f.right - f.left))
        return false;
      return cand.some(
        (c) =>
          !g.includes(c) && c !== o && vGap(c.box, o.box) <= joinGap && xOverlap(c.box, o.box) > 0,
      );
    };
    // W-92 (changed in X4 round, third pass): a maths row next to a display, even one set in less
    // than the display inset (the rows of a multi-line derivation start at the "=" sign), is part
    // of it: mostly maths, no prose word, off the column's left and narrower than the column
    // (or reached into by the display's rows: then it may fill the column, flush left).
    const mathRow = (o: Segment, box: Box, g: Segment[]) => {
      if (o.chars === 0 || o.number || o.math / o.chars <= EQUATION_MATH_FRACTION) return false;
      if (o.pieces.some((p) => proseWords(p) || inProseRow(p, o.pieces))) return false;
      if (mathWords(o.body.map((l) => l.text).join(" ")) > 25) return false;
      const f = frameAt(o.box.x + o.box.width / 2, fs, lines);
      // A row the display's own rows reach into (its limits, its fractions) may fill the column.
      // (Changed in X4 round, fourth pass: measured against each row of the group, not their
      // union, which a left-hand side over the display made taller.)
      const into = [box, ...g.map((x) => x.box)].some(
        (b) =>
          Math.min(bottom(o.box), bottom(b)) - Math.max(o.box.y, b.y) >=
          0.3 * Math.min(o.box.height, b.height),
      );
      if (into) return true;
      return o.box.x >= f.left + 0.5 * B && o.box.width <= 0.9 * (f.right - f.left);
    };
    // Group display rows with the limits, fraction parts and continuation rows next to them.
    // W-1349: a group's box takes in the fraction bars drawn just under or over it, so the row on
    // the bar's other side (a denominator under a long numerator) is measured from the bar.
    const rules = (page.paths ?? []).filter(
      (p) => !(p.box.height > RULE_MAX_THICK_PT * 2 && p.box.width > RULE_MAX_THICK_PT * 2),
    );
    const withBars = (box: Box) => {
      let out = box;
      for (const p of rules)
        if (near(p.box, box, 0, BAR_REACH_EM * B) && xOverlap(p.box, box) > 0.5 * p.box.width)
          out = union([out, p.box]);
      return out;
    };
    // W-1420 (new in WP-DV): a word of prose alone at its column's left edge ("and" between two
    // displays) is a line of text that leads into the next display, never a piece of one: it
    // stays text, however short.
    const leadInLine = (l: Line) => {
      if (plainWords(l, 3) === 0 || words(l.text) > 2) return false;
      const f = frameAt(l.box.x + l.box.width / 2, fs, lines);
      return l.box.x <= f.left + 0.5 * B;
    };
    const leadIn = (o: Segment) =>
      !o.number && o.body.length === 1 && leadInLine(o.body[0] as Line);
    const endsWithPlus = (a: Segment) =>
      !a.number &&
      a.math > 0 &&
      a.body.at(-1)?.text.trimEnd().endsWith("+") &&
      a.body.every((l) => !proseWords(l));
    const RELATION_START = /^[=<>≤≥≈∼≡≲≳≪≫≺≻⪯⪰]/u;
    const BRACKET_PIECES = /^[⎛⎜⎝⎞⎟⎠⎡⎢⎣⎤⎥⎦⎧⎨⎩⎪⎫⎬⎭\s]+$/u;
    // W-92 (changed in WP-IG): a line of prose at its column's left edge ("with" alone too),
    // between a display and the row under or over it, parts the two. Fonts that claim very tall
    // letters make the rows' boxes meet across the prose, and one picture of all of them showed only
    // one. Rows nearer than `PARTED_PITCHES` are a fraction's, in the row of the prose.
    const proseBetween = (o: Segment, g: Segment[]) => {
      const held = g.flatMap((x) => x.body.map((l) => l.baseline));
      const own = o.body.map((l) => l.baseline);
      if (!held.length || !own.length) return false;
      const under = Math.min(...own) > Math.max(...held);
      if (!under && Math.max(...own) >= Math.min(...held)) return false;
      const from = under ? Math.max(...held) : Math.max(...own);
      const to = under ? Math.min(...own) : Math.min(...held);
      if (to - from < PARTED_PITCHES * m.linePitch) return false;
      const half = 0.5 * m.linePitch;
      const f = columnOf(o.box);
      return free.some(
        (l) =>
          l.baseline > from + half &&
          l.baseline < to - half &&
          Math.abs(l.box.x - f.left) <= 2 * B &&
          (plainWords(l, 3) >= 2 || leadInLine(l)) &&
          !g.some((x) => x.pieces.includes(l)) &&
          !o.pieces.includes(l),
      );
    };
    const groups: Segment[][] = [];
    const used = new Set<Segment>();
    // W-1351: the row supplying the number must still be free to join the sum.
    const newEquality = (s: Segment) => s.body.some((l) => l.text.includes("="));
    const sorted = [...cand].sort((a, b) => a.box.y - b.box.y);
    for (const s of sorted) {
      if (used.has(s)) continue;
      const g = [s];
      used.add(s);
      let box = withBars(s.box);
      for (let grew = true; grew; ) {
        grew = false;
        for (const o of segs) {
          if (used.has(o)) continue;
          // A short piece under or over the display, within its width (a denominator, a limit).
          const gapV = Math.max(o.box.y - bottom(box), box.y - bottom(o.box));
          // W-92 (changed in X4 round, third pass): or a longer one touching it (a numerator in a
          // text font, "ig(s)  a2s2 + 1"), when it has no word of prose.
          const tucked =
            o.chars > 0 &&
            (o.chars <= 6 ||
              (gapV <= 0.2 * B &&
                words(o.body.map((l) => l.text).join(" ")) <= 6 &&
                o.pieces.every((p) => plainWords(p, 3) === 0))) &&
            o.box.x >= box.x - B &&
            right(o.box) <= right(box) + B &&
            !o.pieces.some((p) => inProseRow(p, o.pieces));
          // W-1351: a display row that opens with a relation ("≤ K (…)²", the next step of an
          // aligned derivation) under the group, starting within it, continues it across up to a
          // line pitch: tall sums and brackets in both rows leave a wide gap between their boxes.
          const continues =
            cand.includes(o) &&
            o.box.y > box.y &&
            gapV <= m.linePitch &&
            o.box.x >= box.x - B &&
            RELATION_START.test(
              ([...o.body].sort((x, y) => x.box.x - y.box.x)[0]?.text ?? "").trim(),
            );
          // W-1351: so does a row of nothing but a built-up bracket's pieces ("⎡ ⎤" over the rows
          // the bracket holds), within a line pitch. (Changed in WP-IG: never a row of prose,
          // which the narrow bracket is always within the width of.)
          const piecesOnly = (x: Segment[]) =>
            BRACKET_PIECES.test(x.flatMap((t) => t.body.map((l) => l.text)).join(""));
          const within = (a: Box, b: Box) => a.x >= b.x - B && right(a) <= right(b) + B;
          const pieces =
            gapV <= m.linePitch &&
            !o.pieces.some((p) => inProseRow(p, o.pieces)) &&
            ((piecesOnly([o]) && within(o.box, box)) ||
              // A source URL can span the brace too. Joining it links the equation to the source.
              (piecesOnly(g) &&
                within(box, o.box) &&
                !(o.pieces.length === 1 && /^https?:\/\/\S+$/iu.test(first(o).text.trim()))));
          // W-1351: a plus at the end of a row also signals a continuation.
          // Require a numbered finish, aligned with any intervening addend.
          const addition =
            gapV <= m.linePitch &&
            o.box.y >= bottom(box) &&
            !g.some((p) => p.number) &&
            !newEquality(o) &&
            g.some(
              (p) =>
                endsWithPlus(p) &&
                o.box.y - bottom(p.box) <= m.linePitch &&
                xOverlap(p.box, o.box) > 0,
            ) &&
            (o.number
              ? cand.includes(o)
              : endsWithPlus(o) &&
                !o.pieces.some((p) => inProseRow(p, o.pieces)) &&
                cand.some(
                  (n) =>
                    n.number &&
                    !used.has(n) &&
                    !newEquality(n) &&
                    n.box.y >= bottom(o.box) &&
                    n.box.y - bottom(o.box) <= m.linePitch &&
                    Math.abs(n.box.x - o.box.x) <= COLUMN_START_TOL,
                ));
          // W-1349: a long denominator in a text font spans its bar even
          // when too few of its letters count as mathematical symbols.
          const denominator =
            gapV <= joinGap &&
            o.box.y >= box.y &&
            o.body.length === 1 &&
            !o.number &&
            o.math > 0 &&
            g.some((p) => p.number) &&
            rules.some(
              ({ box: b }) =>
                b.width >= B &&
                b.height <= RULE_MAX_THICK_PT &&
                Math.abs(b.x - o.box.x) <= RULE_ON_TOL_PT &&
                Math.abs(right(b) - right(o.box)) <= RULE_ON_TOL_PT &&
                o.box.y > bottom(b) &&
                o.box.y - bottom(b) <= B &&
                g.some(
                  (p) =>
                    !p.number &&
                    xOverlap(p.box, b) > 0 &&
                    Math.abs(bottom(p.box) - b.y) <= BAR_REACH_EM * B,
                ),
            ) &&
            !o.pieces.some((p) => proseWords(p) || inProseRow(p, o.pieces));
          if (gapV > joinGap && !continues && !addition && !pieces) continue;
          if (leadIn(o)) continue;
          if (proseBetween(o, g)) continue;
          if (o.pieces.some((p) => acrossGutter(p, columnOf(s.box)))) continue;
          if (
            !(
              cand.includes(o) ||
              small(o) ||
              tucked ||
              addition ||
              denominator ||
              pieces ||
              bridge(o, g) ||
              mathRow(o, box, g)
            )
          )
            continue;
          if (xOverlap(o.box, box) <= 0) continue;
          g.push(o);
          used.add(o);
          box = withBars(union([box, o.box]));
          grew = true;
        }
      }
      groups.push(g);
    }
    const out: Array<{ box: Box; lines: Line[]; number?: string; numberLine?: Line }> = [];
    // Lines a display already holds (W-92, changed in WP-E: one may reach into the next group).
    const claimed = new Set<Line>();
    const marks: Line[][] = [];
    for (const g of groups) {
      g.sort((a, b) => a.box.y - b.box.y);
      const numbered = g.filter((s) => s.number);
      const parts: Segment[][] =
        numbered.length <= 1
          ? [g]
          : numbered.map((n) =>
              g.filter((s) => {
                const cy = s.box.y + s.box.height / 2;
                const dist = (x: Segment) => Math.abs(x.box.y + x.box.height / 2 - cy);
                return numbered.reduce((best, x) => (dist(x) < dist(best) ? x : best)) === n;
              }),
            );
      for (const part of parts) {
        const body = part.flatMap((s) => s.body).filter((l) => !claimed.has(l));
        if (!body.length) {
          // W-1391 (new in WP-DS): a numbered row whose pieces an earlier display already took
          // (the last row "= δ.  (42)", taken by the row above it as the next piece of that row)
          // gives that display its number, which would otherwise be left as a line of text.
          const n = part.find((s) => s.number)?.number;
          const host =
            n &&
            out.find(
              (e) => !e.numberLine && part.some((s) => s.body.some((l) => e.lines.includes(l))),
            );
          if (n && host && !claimed.has(n)) {
            host.lines.push(n);
            host.number = EQ_NUMBER.exec(n.text.trim())?.[1];
            host.numberLine = n;
            claimed.add(n);
          }
          continue;
        }
        let box = union(body.map((l) => l.box));
        const own = frameAt(box.x + box.width / 2, fs, lines);
        // Fraction bars and big delimiters drawn as paths inside the display.
        for (const p of page.paths ?? []) {
          if (p.box.height > RULE_MAX_THICK_PT * 2 && p.box.width > RULE_MAX_THICK_PT * 2) continue;
          if (near(p.box, box, 0, 0.3 * B) && xOverlap(p.box, box) > 0.5 * p.box.width)
            box = union([box, p.box]);
        }
        let num = part.find((s) => s.number)?.number;
        // A number set on its own baseline beside a fraction ("(1)" level with the bar) is the
        // display's number too: alone on its row, to the right, level with the display.
        // W-1866: a row of maths with no word of prose that starts left of the display's right
        // edge (the fraction's other row, a hat set apart) leaves the number alone on its row.
        if (!num) {
          const f = frameAt(box.x + box.width / 2, fs, lines);
          num = free.find(
            (l) =>
              EQ_NUMBER.test(l.text.trim()) &&
              l.box.x > right(box) + B &&
              right(l.box) <= f.right + B &&
              l.box.y + l.box.height / 2 >= box.y - 0.3 * B &&
              l.box.y + l.box.height / 2 <= bottom(box) + 0.3 * B &&
              !free.some(
                (o) =>
                  o !== l &&
                  o.row === l.row &&
                  o.box.x < f.right &&
                  right(o.box) > f.left &&
                  !centreIn(o.box, box, 0.5) &&
                  (o.box.x >= right(box) || plainWords(o, 3) > 0),
              ),
          );
        }
        // Every other piece drawn inside the display (big brackets, limits) is part of it.
        // W-92 (changed in X4 round): so is a lone sign just beside it, level with it (a big
        // integral S3 kept apart).
        const beside = (l: Line) =>
          nonSpace(l.text) <= 2 &&
          !/\p{L}{2}/u.test(l.text) &&
          Math.min(bottom(l.box), bottom(box)) - Math.max(l.box.y, box.y) >= 0.5 * l.box.height &&
          l.box.x < box.x &&
          box.x - right(l.box) <= 1.5 * B;
        // And a last row that hangs half out of it (the denominator under the bottom row).
        const hangs = (l: Line) =>
          l.box.x >= box.x - 0.5 * B &&
          right(l.box) <= right(box) + 0.5 * B &&
          l.box.y > box.y &&
          l.box.y < bottom(box) - 0.2 * l.box.height;
        // W-92 (changed in X4 round, third pass): punctuation set right after a line of text
        // outside the display (the full stop of "for any N ≥ M.") ends that line.
        const closes = (l: Line, own: Line[]) =>
          /^\p{P}+$/u.test(l.text.trim()) &&
          free.some(
            (o) =>
              o !== l &&
              !own.includes(o) &&
              !centreIn(o.box, box, 0.5) &&
              Math.abs(o.baseline - l.baseline) < 0.2 * B &&
              Math.abs(l.box.x - right(o.box)) < 0.3 * B,
          );
        for (const l of free)
          if (
            !body.includes(l) &&
            l !== num &&
            (centreIn(l.box, box, 0.5) || beside(l) || hangs(l)) &&
            !EQ_NUMBER.test(l.text.trim()) &&
            !proseWords(l) &&
            !leadInLine(l) &&
            !inProseRow(l, body) &&
            !closes(l, body)
          )
            body.push(l);
        if (body.length) box = union([box, ...body.map((l) => l.box)]);
        // W-92 (changed in WP-E): a line whose ink overlaps the display's own ink (the glyph boxes
        // the crop clips by, 0.76 em above to 0.22 em below each run's baseline) is drawn with it.
        // A piece with no text in it is the display's: a row S4 cut in three ("(1.3) mdt + …",
        // the display, "∂Ω x × …") is one picture, not a picture cut off at a neighbour's middle.
        // A line of text there means the "display" is the scripts of an inline formula (a
        // subscript "q,R" under "∥F∥" in "where 1 < q < ∞ and that ∥F∥"): without a number it
        // stays text, as no crop can show it without the words.
        // W-92 (changed in WP-M): for a line of text (`text`), the display's hanging signs (W-11:
        // a big bracket or operator, whose ink is not where 0.76 em over its baseline puts it)
        // are left out: such a sign is the display's own, never an inline formula's script.
        // Before WP-M S5 took most of them for marks, and they joined the picture after this test.
        // W-1347 (new in WP-DR): so are the line of text's own: a tall bar drawn in pieces and
        // made one sign (W-1345) hangs from its top piece's baseline, and 0.76 em over that is
        // above its ink.
        // W-1352 (changed in WP-DR, later the same round): so is a big sign known by its box
        // (hangsByBox).
        // W-92 (changed in WP-HC): a candidate row with a number beside it (level with it, or
        // under it within an em: a cases brace's rows round its number) counts its
        // hanging signs from the top of their box (W-1422's inkBox), not 0.76 em over their
        // baseline: a big bracket in the row under a numbered display hangs from a baseline most
        // of an em over that row's, and 0.76 em over it reached the display's ink, so the row
        // joined the display's picture and left its number. A row without a number keeps the
        // reach (the last row of a long sum run on under the one above stays in its picture),
        // and so do the display's own signs (an integral's or a brace's foot is under the inkBox
        // foot), so a matrix or a cases brace stays one picture.
        const hanging = (r: LineRun) => hangingSign(r) || hangsByBox(r);
        const ownNumber = (l: Line) =>
          free.some(
            (n) =>
              n !== num &&
              n !== l &&
              EQ_NUMBER.test(n.text.trim()) &&
              n.baseline > l.box.y &&
              n.baseline < bottom(l.box) + l.size &&
              (n.box.x >= right(l.box) || right(n.box) <= l.box.x),
          );
        const touches = (l: Line, own: Line[], row = false, text = false) => {
          const a = [
            text
              ? union(
                  l.runs.map((r) =>
                    hanging(r)
                      ? { x: r.x, y: r.y, width: r.width, height: r.height }
                      : {
                          x: r.x,
                          y: r.baseline - 0.76 * r.size,
                          width: r.width,
                          height: 0.98 * r.size,
                        },
                  ),
                )
              : ownNumber(l)
                ? inkBox(l)
                : tightBox(l, 0.76, 0.22),
          ];
          const hair = 0.05 * l.size;
          return own.some(
            (o) =>
              // The next piece of the same row, within a space of 1 em (the row went on past a
              // big sign S3 set on a baseline of its own).
              (row &&
                Math.max(l.box.x - right(o.box), o.box.x - right(l.box)) < l.size &&
                (Math.abs(o.baseline - l.baseline) < 0.3 * l.size ||
                  // W-1388 (new in WP-DS): or on the baseline of the piece's scripts: the start
                  // of a sum's lower limit ("p ∈ P₂(2k):") that S3 left off the sum's line, now
                  // that the line stands on the sum's baseline (W-1385).
                  o.runs.some(
                    (r) =>
                      r.script !== undefined && Math.abs(r.baseline - l.baseline) < 0.3 * l.size,
                  ))) ||
              o.runs.some((r) => {
                if (text && hanging(r)) return false;
                const b = tightBox({ ...o, runs: [r] }, 0.76, 0.22);
                return a.some((c) => xOverlap(b, c) > hair && yOverlap(b, c) > hair);
              }),
          );
        };
        const isText = (l: Line) =>
          proseWords(l) || inProseRow(l, body) || closes(l, body) || acrossGutter(l, own);
        for (let grew = true; grew; ) {
          grew = false;
          for (const l of free) {
            if (body.includes(l) || l === num || claimed.has(l)) continue;
            if (EQ_NUMBER.test(l.text.trim()) || isText(l) || leadInLine(l)) continue;
            if (!touches(l, body, true) && !rowMate(l, body, box, B)) continue;
            body.push(l);
            box = union([box, l.box]);
            grew = true;
          }
        }
        const words3 = (l: Line) =>
          !l.furniture && !lines.includes(l) && !taken.has(l) && plainWords(l, 3) >= 2;
        if (
          !num &&
          [...free, ...page.lines.filter(words3)].some(
            (l) =>
              !body.includes(l) &&
              !claimed.has(l) &&
              (words3(l) || isText(l)) &&
              touches(l, body, false, true),
          )
        ) {
          // WP-E: its scripts set on lines of their own (the "2" of ∆i², over the ∆i piece) go
          // back onto the line they sit on, so the text keeps them in place.
          if (!dry) attachScripts(page, body, m);
          continue;
        }
        // A lone small mark (a footnote's superscript, a stray symbol) is not a display.
        if (!num && box.width < 2 * B && box.height < 1.5 * B) {
          if (body.every((l) => !/[\p{L}\p{N}]/u.test(l.text))) marks.push(body);
          continue;
        }
        // W-92 (changed in X4 round, third pass): nor is a sliver of scripts alone (the exponents
        // over a footnote's line, a limit whose operator stayed in the text): it stays text.
        // (Changed in WP-M: was 0.8 × B.) Scripts are smaller than body type.
        if (!num && box.height < B && body.every((l) => isSmallType(l.size, m))) continue;
        // Pieces S5 took for marks (a big integral read as a watermark) belong in the picture.
        for (const w of page.lines)
          if (
            w.furniture === "watermark" &&
            near(w.box, box, 0.5 * B, 0) &&
            w.box.width < 4 * B &&
            // W-92 (changed in X4 round): level with this display, not the one below it.
            w.box.y + w.box.height / 2 >= box.y - 0.5 * B &&
            w.box.y + w.box.height / 2 <= bottom(box) + 0.5 * B
          ) {
            box = union([box, w.box]);
            // (Changed in X4 round, third pass.) It is drawn by this display: another display's
            // picture masks it out.
            body.push(w);
          }
        const numText = num ? EQ_NUMBER.exec(num.text.trim())?.[1] : undefined;
        for (const l of body) claimed.add(l);
        out.push({
          box,
          lines: [...body, ...(num ? [num] : [])],
          number: numText,
          numberLine: num,
        });
      }
    }
    // W-1421 (new in WP-DV): a lone mark with no letter or digit (the ")∣" that closes a row of a
    // tall display, set just past the row's last piece) that W-92 does not take as a display of
    // its own goes with the display it stands beside: level with it (its middle inside the
    // display's height) and within an em of its left or right edge. Else it stays text.
    for (const mk of marks) {
      const mb = union(mk.map((l) => l.box));
      const cy = mb.y + mb.height / 2;
      const host = out.find(
        (e) =>
          cy > e.box.y &&
          cy < bottom(e.box) &&
          Math.max(mb.x - right(e.box), e.box.x - right(mb)) <= B &&
          mk.every((l) => !claimed.has(l)),
      );
      if (!host) continue;
      host.lines.push(...mk);
      host.box = union([host.box, mb]);
      for (const l of mk) claimed.add(l);
    }
    return out;
  };
  // W-1420 (changed in WP-DV): rows that are displays only since WP-DV never go into a picture
  // that the standard column would shrink below a legible size; they stay text, which wraps at
  // the reader's size. Measured on the whole picture: an aligned derivation's rows, each narrow
  // enough, can be too wide together, as can a row and the display beside it. Such rows are
  // no longer displays and the pictures are made again (what W-92 takes in, as a display's
  // piece or a line its picture reaches, it still takes, as it did before WP-DV).
  let shown = displays;
  for (let pass = 0; newRows.size && pass < 3; pass++) {
    const fresh = new Set([...newRows].filter((x) => shown.includes(x)).flatMap((x) => x.pieces));
    const dry = build(shown, true);
    // A picture is as wide as the display it is joined to side by side, too (W-92, WP-Q), and
    // is cut with FLOAT_PAD_PT round its ink.
    const width = (e: EqDisplay) =>
      2 * FLOAT_PAD_PT +
      Math.max(
        e.box.width,
        ...dry.filter((o) => o !== e && sideBySide(e, o)).map((o) => union([e.box, o.box]).width),
      );
    const wide = dry.filter(
      (e) =>
        e.lines.some((l) => fresh.has(l)) &&
        STANDARD_COLUMN_EM / (width(e) / B) < SET_OFF_LEGIBLE_SCALE,
    );
    if (!wide.length) break;
    shown = shown.filter(
      (x) => !newRows.has(x) || !x.pieces.some((p) => wide.some((e) => e.lines.includes(p))),
    );
  }
  return build(shown, false);
}

// ---------------------------------------------------------------------------------------------
// The page

/**
 * W-92 (changed in X4 round): a display set on one line with its number ("… Wk−1.   (2)") is
 * one S3 line. When the line ends in an equation number at least an em after the maths, the
 * number becomes a line of its own, so the display can keep it as text beside its picture.
 */
export function splitEquationNumbers(page: PageLines, B: number): void {
  const out: Line[] = [];
  for (const l of page.lines) out.push(...splitNumber(l, page.fonts, B));
  if (out.length !== page.lines.length) page.lines = out;
}

function splitNumber(l: Line, fonts: PageLines["fonts"], B: number): Line[] {
  if (l.furniture || l.runs.length === 0 || !/\)\s*$/.test(l.text)) return [l];
  const cut = cutTrailing(l, "(");
  if (!cut || !EQ_NUMBER.test(cut.right.text)) return [l];
  const { left: body, right: number } = cut;
  const leftEnd = Math.max(...body.runs.filter((x) => x.text.trim()).map((x) => x.x + x.width));
  if (number.box.x - leftEnd < B) return [l];
  // Only a line that reads as maths: a few words, some of them maths.
  const math = mathChars(body, fonts);
  if (math < 0.1 * nonSpace(body.text) && !/[=<>≤≥∈∑∫]/u.test(body.text)) return [l];
  if (words(body.text) > 25) return [l];
  return [body, number];
}

/**
 * Cuts a line before the last `open` character: the left part keeps the line's runs up to it,
 * the right part the rest (positions inside a run are shared out evenly by character).
 */
function cutTrailing(l: Line, open: string): { left: Line; right: Line } | undefined {
  let r = l.runs.length - 1;
  while (r >= 0 && !(l.runs[r] as LineRun).text.includes(open)) r--;
  if (r < 0) return undefined;
  const run = l.runs[r] as LineRun;
  const at = run.text.lastIndexOf(open);
  const cw = run.text.length ? run.width / run.text.length : 0;
  const head = run.text.slice(0, at).trimEnd();
  const leftRuns: LineRun[] = l.runs.slice(0, r);
  if (head.trim()) leftRuns.push({ ...run, text: head, width: cw * head.length });
  const rightRuns: LineRun[] = [
    { ...run, text: run.text.slice(at), x: run.x + cw * at, width: run.width - cw * at },
    ...l.runs.slice(r + 1),
  ];
  if (!leftRuns.some((x) => x.text.trim())) return undefined;
  const textAt = l.text.lastIndexOf(open);
  if (textAt < 0) return undefined;
  return {
    left: { ...l, runs: leftRuns, text: l.text.slice(0, textAt).trimEnd(), box: runsBox(leftRuns) },
    right: {
      ...l,
      runs: rightRuns,
      text: l.text.slice(textAt).trim(),
      box: runsBox(rightRuns),
      tabBefore: true,
    },
  };
}

/** W-92: words as prose writes them, lower case after at most a capital ("RiRm" is maths), and
 * not in Greek letters ("ρi" is a variable). */
function plainWordCount(text: string, least = 2): number {
  return text
    .split(/\s+/u)
    .filter(
      (w) =>
        new RegExp(`^[(“"‘']?\\p{Lu}?\\p{Ll}{${least},}[)”"’',.;:]*$`, "u").test(w) &&
        !/\p{Script=Greek}/u.test(w) &&
        !MATH_WORDS.test(w.replace(/[^\p{L}]/gu, "")),
    ).length;
}

/** W-1867: how far (em) from the next column's left edge its line cut from a display starts. */
const GUTTER_EDGE_EM = 0.5;

/**
 * W-1867 (changed in WP-HC): a row of maths that S3 joined to the line of the next column level
 * with it ("= − ∑k pk log qk))." | "Huang is supported by the …") is cut at the gutter, before
 * the first run past the edge of its first run's column that opens with a letter. The runs
 * before it stay one line, the display's row (its closing brackets may overhang the edge); the
 * runs from it on, with two words of prose or more, become a line of their own in the other
 * column, read there after the line above them. Only a row whose part in its column reads as
 * maths, with at most one word of prose, is cut, and only where the other part starts after a
 * gap within `GUTTER_EDGE_EM` of the left edge of a column to the right.
 */
function splitAcrossGutter(page: PageLines, m: FloatMetrics): void {
  const lines = page.lines.filter((l) => !l.furniture);
  const fs = frames(lines, m);
  if (fs.length < 2) return;
  const text = (runs: LineRun[]) =>
    runs.map((r, i) => (i && r.gapBefore !== "none" ? " " : "") + r.text).join("");
  const out: Line[] = [];
  for (const l of page.lines) {
    const lead = l.runs[0];
    if (l.furniture || !lead || l.runs.length < 2) {
      out.push(l);
      continue;
    }
    const f = frameAt(lead.x + lead.width / 2, fs, lines);
    // The other column's line starts at the first run past the column's edge that opens with a
    // letter: the display's closing brackets and stop may overhang the edge a little.
    const cut = l.runs.findIndex((r) => r.x >= f.right && /^\s*\p{L}/u.test(r.text));
    const inside = cut > 0 ? l.runs.slice(0, cut) : [];
    const past = cut > 0 ? l.runs.slice(cut) : [];
    const body = { ...l, runs: inside, text: text(inside).trim(), box: runsBox(inside) };
    // The other column's line starts at that column's left edge, after a gap (a word cut in two
    // at the edge is one line), and the part in the display's column has at most one word.
    const first = past[0];
    const size = lead.size || m.bodySize;
    if (
      !inside.length ||
      !first ||
      first.gapBefore === "none" ||
      !fs.some((g) => g.x >= f.right - 2 && Math.abs(g.x - first.x) <= GUTTER_EDGE_EM * size) ||
      plainWordCount(body.text, 3) > 1 ||
      past.some((r) => r.x < f.right) ||
      plainWordCount(text(past), 3) < 2 ||
      (mathChars(body, page.fonts) < 0.1 * nonSpace(body.text) && !/[=<>≤≥∈∑∫]/u.test(body.text))
    ) {
      out.push(l);
      continue;
    }
    const rest = past.map((r, i) => (i ? r : { ...r, gapBefore: "none" as const }));
    out.push(body, {
      ...l,
      runs: rest,
      text: text(rest).trim(),
      box: runsBox(rest),
      tabBefore: false,
    });
  }
  if (out.length !== page.lines.length) page.lines = out;
}

/** Short lower-case words that are maths, not prose ("dx", "log", "lim"). */
const MATH_WORDS =
  /^(?:d[a-z]|log|ln|lg|exp|sin|cos|tan|sinh|cosh|tanh|min|max|lim|liminf|limsup|inf|sup|det|mod|arg|argmin|argmax|ker|dim|deg|gcd|lcm|hom|tr|div|grad|curl|sgn|Pr|Var|Cov|diag|rank|span|supp)$/u;

/** A citation that closes a sentence ("[14].", "[3, 7]"). */
const CITATION_TAIL = /^\[\s*\d+(?:\s*[,–-]\s*\d+)*\s*\][.,;:]?$/u;

/**
 * W-92 (changed in X4 round): an equation's last line ending in a citation ("… Wk [14].")
 * gives the citation back as a line of its own, kept as text after the picture.
 */
function splitCitation(page: PageLines, e: { lines: Line[]; numberLine?: Line }): Line[] {
  const tails: Line[] = [];
  for (const l of e.lines.slice()) {
    if (l === e.numberLine || !/\][.,;:]?\s*$/.test(l.text)) continue;
    const cut = cutTrailing(l, "[");
    if (!cut || !CITATION_TAIL.test(cut.right.text)) continue;
    // W-1643: an interval following a membership symbol is part of the display.
    if (/[∈∉]\s*$/u.test(cut.left.text)) continue;
    // Only the rightmost piece of the display.
    if (e.lines.some((o) => o !== l && o !== e.numberLine && o.box.x > l.box.x)) continue;
    e.lines.splice(e.lines.indexOf(l), 1, cut.left);
    page.lines.splice(page.lines.indexOf(l), 1, cut.left, cut.right);
    tails.push(cut.right);
  }
  return tails;
}

/**
 * W-1352 (changed in WP-DR, later the same round): a big sign from a font with no Unicode
 * map, which no pattern names: one character, no letter or digit, at least `HANG_BOX_EM` em
 * tall, its box hanging under its baseline (an integral read as "ˆ", its limit made one line
 * with it). A modifier letter ("ˆ", "ˇ") is a spacing mark, not a letter.
 */
export function hangsByBox(r: LineRun): boolean {
  return (
    [...r.text.trim()].length === 1 &&
    !/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{N}]/u.test(r.text) &&
    r.height >= HANG_BOX_EM * r.size &&
    r.y + r.height - r.baseline > 0.75 * r.height
  );
}

/**
 * W-1352 (changed in WP-DR, later the same round): a piece two displays both hold (a big sign
 * S5 took for a mark, reached from the row above and the row below) is drawn by the one whose
 * other lines lie nearest its middle; the other display's box shrinks back to its own lines,
 * so it is not read before the display that sign opens.
 */
export function shareOutPieces(eqs: { box: Box; lines: Line[]; numberLine?: Line }[]): void {
  for (const a of eqs)
    for (const l of [...a.lines]) {
      if (l === a.numberLine) continue;
      const holders = eqs.filter((e) => e.lines.includes(l));
      if (holders.length < 2) continue;
      const mid = l.box.y + l.box.height / 2;
      const reach = (e: (typeof eqs)[number]) => {
        const own = e.lines.filter((o) => o !== l && o !== e.numberLine);
        if (!own.length) return Number.POSITIVE_INFINITY;
        const u = union(own.map((o) => o.box));
        return Math.max(0, u.y - mid, mid - bottom(u));
      };
      const keep = [...holders].sort((x, y) => reach(x) - reach(y))[0];
      for (const e of holders) {
        if (e === keep) continue;
        e.lines = e.lines.filter((o) => o !== l);
        const own = e.lines.filter((o) => o !== e.numberLine);
        if (own.length) e.box = union(own.map((o) => o.box));
      }
    }
}

/**
 * W-92 (new in WP-Q): a short wordless maths piece inside the display's box or touching its top
 * or bottom within its width ± 1 B (a limit "k ≥ 1", a script "i" or "N" past a sum the row grouping
 * left out) is the display's: left as text, it read as a stray glyph beside the picture. Not a
 * piece on a line of words outside the display (within 1 B of it, sharing over half its height):
 * that is inline maths of the sentence under the display, an integral "∫ ... dx" in a maths paper.
 */
function takeStrays(e: { box: Box; lines: Line[] }, free: Line[], B: number) {
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of free) {
      if (e.lines.includes(l) || l.furniture) continue;
      if (nonSpace(l.text) > 4) continue;
      if (l.runs.some((r) => !r.style.math && /\p{L}{2,}/u.test(r.text))) continue;
      if (!(l.size < 0.9 * B || l.runs.every((r) => r.style.math || !/\p{L}/u.test(r.text))))
        continue;
      if (l.box.x < e.box.x - B || right(l.box) > right(e.box) + B) continue;
      if (l.box.y >= bottom(e.box) + 0.3 * B || bottom(l.box) <= e.box.y - 0.3 * B) continue;
      const onSentence = free.some(
        (o) =>
          o !== l &&
          !o.furniture &&
          !e.lines.includes(o) &&
          /\p{L}{2,}/u.test(o.text) &&
          Math.min(bottom(o.box), bottom(l.box)) - Math.max(o.box.y, l.box.y) >
            0.5 * Math.min(o.box.height, l.box.height) &&
          Math.max(o.box.x - right(l.box), l.box.x - right(o.box)) < B,
      );
      if (onSentence) continue;
      e.lines.push(l);
      e.box = union([e.box, l.box]);
      grew = true;
    }
  }
}

/**
 * W-92 (changed in X4 round): an accent or script drawn on the display's first letter but read
 * into the prose line beside it (the tilde and the "k" of "B̃k" at the end of "… boundary matrix
 * ˜ k") goes back into the display: the short runs at that line's end that reach the display.
 * (Changed in WP-IG: the line's ink must be level with the display's, not with the font's box of a
 * tall brace, which hangs over the next line of prose and took the end of its formula.)
 */
function pullMarks(page: PageLines, e: { box: Box; lines: Line[] }, free: Line[], B: number) {
  const ink = union(e.lines.map(inkBox));
  for (const l of free) {
    if (e.lines.includes(l) || l.furniture) continue;
    const ov = Math.min(bottom(l.box), bottom(e.box)) - Math.max(l.box.y, e.box.y);
    if (ov < 0.5 * Math.min(l.box.height, e.box.height)) continue;
    if (yOverlap(inkBox(l), ink) <= 0) continue;
    if (right(l.box) < e.box.x - 0.3 * B || l.box.x >= e.box.x) continue;
    let k = l.runs.length;
    while (k > 0) {
      const r = l.runs[k - 1] as LineRun;
      const t = r.text.trim();
      if (t.length > 2 || r.x + r.width < e.box.x - 0.5 * B) break;
      if (t && !/^[\p{M}\p{Sk}~˜ˆ^¯´`'′″·.\p{L}\p{N}*]+$/u.test(t)) break;
      k--;
    }
    const marks = l.runs.slice(k);
    // An accent drawn as the last character of a word run ("… matrix ˜") is split off it.
    const last = l.runs[k - 1] as LineRun | undefined;
    const accent = last ? /\s([\p{Sk}\p{M}~]+)$/u.exec(last.text) : null;
    if (last && accent && last.x + last.width > e.box.x) {
      const n = (accent[1] as string).length;
      const cw = last.width / Math.max(1, last.text.length);
      const keep = last.text.slice(0, accent.index).trimEnd();
      const from = last.x + last.width - cw * n;
      l.runs = [
        ...l.runs.slice(0, k - 1),
        { ...last, text: keep, width: Math.max(0, from - last.x - cw) },
        { ...last, text: accent[1] as string, x: from, width: cw * n, gapBefore: last.gapBefore },
        ...marks,
      ];
      k = l.runs.length - marks.length - 1;
      marks.unshift(l.runs[k] as LineRun);
    }
    if (k === 0 || !marks.some((r) => r.text.trim())) continue;
    // A letter or digit pulled back must be a script or a maths letter, never a word's end.
    if (
      marks.some(
        (r) =>
          /\p{L}|\p{N}/u.test(r.text) &&
          !r.script &&
          !r.style.math &&
          !/[\u{1D400}-\u{1D7FF}]/u.test(r.text),
      )
    )
      continue;
    const head = l.runs.slice(0, k);
    const headText = head
      .map((r) => r.text)
      .join("")
      .trimEnd();
    const markText = marks
      .map((r) => r.text)
      .join("")
      .trim();
    const left: Line = { ...l, runs: head, text: headText, box: runsBox(head) };
    const piece: Line = { ...l, runs: marks, text: markText, box: runsBox(marks) };
    page.lines.splice(page.lines.indexOf(l), 1, left, piece);
    free.splice(free.indexOf(l), 1, left);
    e.lines.push(piece);
    e.box = union([e.box, piece.box]);
  }
}

/**
 * W-92 (changed in X4 round): the area drawn for a region is its box with FLOAT_PAD_PT around
 * it, but the padding stops at the nearest line of prose (or caption) above, below and beside,
 * so a picture never shows part of the text around it.
 */
/** A line's box from its baselines (a run's own box is its font's full height). */
export function tightBox(l: Line, up = 0.85, down = 0.25): Box {
  return union(
    l.runs.map((r) => ({
      // W-1410: a limit S3 set at its sign's end for reading order is drawn under or over it.
      x: r.drawnX ?? r.x,
      y: r.baseline - up * r.size,
      width: r.width,
      height: (up + down) * r.size,
    })),
  );
}

/**
 * W-1422: a line's ink: tightBox (0.76 em up, 0.22 down), and a hanging big sign from the top
 * of its box. Its foot is not known (its font's box is as tall as the tallest variant, 4 em for
 * an inline "\big[" too), so it is taken a descender's depth under the line's baseline.
 */
function inkBox(l: Line): Box {
  return union(
    l.runs.map((r) => {
      const tight = tightBox({ ...l, runs: [r] }, 0.76, 0.22);
      if (!hangingSign(r) && !hangsByBox(r)) return tight;
      const foot = Math.min(
        r.y + r.height,
        Math.max(bottom(tight), l.baseline + 0.22 * l.size, r.y),
      );
      return { x: r.drawnX ?? r.x, y: r.y, width: r.width, height: foot - r.y };
    }),
  );
}

/**
 * W-92 (X4 round, third pass): a lone big sign, an integral S3 kept apart: a character or two,
 * its line box far taller than its size, not a letter, nor a bracket or bar (those may span
 * rows).
 */
function loneSign(l: Line): boolean {
  return (
    l.box.height > 1.6 * l.size &&
    nonSpace(l.text) <= 2 &&
    !/[\p{L}\p{N}\p{Ps}\p{Pe}|∣‖⎛-⎿]/u.test(l.text)
  );
}

/**
 * W-1422 (new in WP-DV): the strips of an equation's crop over its own first row and under its
 * last, where a neighbouring line of text reaches in. TeX sets a display's rows close to the
 * text around it, and a descender, a subscript, a stacked fraction or a big bracket's foot of
 * the line over or under it reaches past the 0.22 em under its baseline that the crop stops at
 * (W-92), leaving a speck at the picture's edge. The display's own ink runs over its own runs'
 * boxes (a rebuilt fraction's ink too) and the rules drawn within reach of those (an overline,
 * a fraction bar); a neighbour's reaches over its line box and its runs' ink, and
 * NEIGHBOUR_REACH_EM of its size past them (a script or a big sign's foot). The strip from the
 * crop's edge to where the neighbour's reach ends, outside the display's own ink, is masked;
 * a strip no neighbour reaches into is left alone, and so is all the display's own ink.
 */
export function neighbourBands(f: FloatRegion, crop: Box, page: PageLines, B: number): Box[] {
  const own = page.lines.filter((l) => l.float === f.id && !isOwnNumber(f, l));
  if (!own.length) return [];
  const runInk = (r: Run): Box => {
    const top = Math.min(r.y, r.ink?.top ?? r.y);
    const low = Math.max(r.y + r.height, r.ink?.bottom ?? r.y);
    return { x: r.drawnX ?? r.x, y: top, width: r.width, height: low - top };
  };
  let ink = union(own.flatMap((l) => l.runs.map(runInk)));
  // Rules (bars, overlines) within reach of the display's ink are its own.
  const rules = (page.paths ?? []).filter(
    (p) => !p.furniture && xOverlap(p.box, crop) > 0 && yOverlap(p.box, crop) >= 0,
  );
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of rules) {
      const b = p.box;
      if (b.y >= ink.y && bottom(b) <= bottom(ink)) continue;
      if (xOverlap(b, ink) <= 0) continue;
      if (b.y > bottom(ink) + 0.15 * B || bottom(b) < ink.y - 0.15 * B) continue;
      ink = union([ink, b]);
      grew = true;
    }
  }
  // A path's box is its centre line: its stroke, and the edge pixels' blend, lie by it.
  ink = { x: ink.x, y: ink.y - 0.1 * B, width: ink.width, height: ink.height + 0.2 * B };
  let over = crop.y;
  let under = bottom(crop);
  for (const l of page.lines) {
    if (l.float === f.id || own.includes(l) || nonSpace(l.text) === 0) continue;
    // (A big bracket S5 took for a mark and another display took back is that display's.)
    if (l.furniture && l.float === undefined) continue;
    if (xOverlap(l.box, crop) <= 0) continue;
    const reach = NEIGHBOUR_REACH_EM * l.size;
    const box = union([l.box, ...l.runs.map(runInk)]);
    if (l.baseline < ink.y) over = Math.max(over, Math.min(ink.y, bottom(box) + reach));
    else if (l.baseline - 0.6 * l.size > bottom(ink))
      under = Math.min(under, Math.max(bottom(ink), box.y - reach));
  }
  const out: Box[] = [];
  if (over > crop.y) out.push({ x: crop.x, y: crop.y, width: crop.width, height: over - crop.y });
  if (under < bottom(crop))
    out.push({ x: crop.x, y: under, width: crop.width, height: bottom(crop) - under });
  // Under a display holding a hanging sign cropBox draws HANG_PAD_EM, not 0.6 em, so the
  // sign's foot is kept; across the rest of the display that strip is left out as before (a
  // proof's square drawn under the display's right end is not the display's).
  const hangs = own.flatMap((l) => l.runs.filter((r) => hangingSign(r)));
  const strip = hangs.length ? bottom(f.box) + 0.6 * B : bottom(crop);
  if (strip < bottom(crop)) {
    const cols = hangs
      .map((r) => [(r.drawnX ?? r.x) - 0.5 * B, (r.drawnX ?? r.x) + r.width + 0.5 * B] as const)
      .sort((a, b) => a[0] - b[0]);
    let x = crop.x;
    for (const [x0, x1] of [...cols, [right(crop), right(crop)] as const]) {
      if (x0 > x)
        out.push({
          x,
          y: strip,
          width: Math.min(x0, right(crop)) - x,
          height: bottom(crop) - strip,
        });
      x = Math.max(x, x1);
      if (x >= right(crop)) break;
    }
  }
  return out;
}

/** A box widened by `d` each side (a slanted big sign overhangs its advance). */
function padX(b: Box, d: number): Box {
  return { ...b, x: b.x - d, width: b.width + 2 * d };
}

/**
 * W-92: the parts of prose lines (and kept-as-text citations) inside a region's crop, and
 * (changed in X4 round, third pass) of other regions' lines: the top of the next display's
 * integral is not this display's ink. Their big signs reach past the usual ink box, so theirs
 * is taken generously; a lone big sign's (in prose too) is its whole line box.
 */
function isOwnNumber(f: FloatRegion, l: Line): boolean {
  return (
    f.kind === "equation" &&
    f.number !== undefined &&
    l.float === f.id &&
    EQ_NUMBER.exec(l.text.trim())?.[1] === f.number
  );
}

export function proseInside(f: FloatRegion, c: Box, page: PageLines): Box[] {
  const out: Box[] = [];
  for (const l of page.lines) {
    const other = l.float !== undefined && l.float !== f.id;
    // W-92 (changed in check round): the display's own number, when the crop could not cut it
    // off (it sits over the display's width, level with its first row), is masked: it is
    // shown once, as text beside the picture.
    const ownNumber = isOwnNumber(f, l);
    if (l.furniture && !l.floatTail && !other && !ownNumber) continue;
    // A lone big sign (an integral S3 kept apart) is drawn over its whole line box.
    const sign = l.box.height > 1.6 * l.size && nonSpace(l.text) <= 2;
    // Another display's big operator reaches well past its em, whatever its box says.
    const big = other && /[∫∑∏∮⋃⋂]/u.test(l.text);
    const b = sign
      ? union([l.box, tightBox(l)])
      : big
        ? padX(tightBox(l, 1.6, 0.7), 0.5 * l.size)
        : other
          ? tightBox(l, 1.1, 0.45)
          : tightBox(l);
    const x = Math.max(b.x, c.x);
    const y = Math.max(b.y, c.y);
    const w = Math.min(right(b), right(c)) - x;
    const h = Math.min(bottom(b), bottom(c)) - y;
    if (w > 0.5 && h > 0.5) out.push({ x, y, width: w, height: h });
  }
  return out;
}

/** W-1355: a pixel this dark (0-255 grey) is ink; one this light is paper. */
const STROKE_INK = 128;
const STROKE_PAPER = 192;

/**
 * W-1355: draws every level stroke one pixel thick (a minus, the bars of "=" and "≤", a fraction
 * bar) two pixels thick, copying it onto the pixel under it. A reader that shrinks a wide equation
 * picks rows of pixels; a one-pixel stroke falls between them and is lost, a two-pixel one is
 * kept at any scale from one half up. Changes the pixels in place; returns how many it darkened.
 */
export function thickenHairlines(px: RgbaPixels): number {
  const { data, width, height } = px;
  // A clear pixel is paper whatever its colour.
  const grey = (i: number) =>
    (data[i + 3] as number) <= 16
      ? 255
      : ((data[i] as number) * 299 +
          (data[i + 1] as number) * 587 +
          (data[i + 2] as number) * 114) /
        1000;
  const marks: number[] = [];
  for (let y = 1; y + 1 < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (grey(i) >= STROKE_INK) continue;
      if (grey(i - width * 4) < STROKE_PAPER || grey(i + width * 4) < STROKE_PAPER) continue;
      marks.push(i);
    }
  }
  for (const i of marks) {
    const j = i + width * 4;
    for (let c = 0; c < 3; c++)
      data[j + c] = Math.min(data[j + c] as number, data[i + c] as number);
    data[j + 3] = Math.max(data[j + 3] as number, data[i + 3] as number);
  }
  return marks.length;
}

/**
 * W-92: cuts a picture down to its ink (anything not near-white) plus `pad` points, and returns
 * the box in page points that the cut shows. A blank picture is returned as it is.
 */
export function trimWhite(px: RgbaPixels, area: Box, pad: number): { px: RgbaPixels; box: Box } {
  const { width: w, height: h, data } = px;
  const ink = (i: number) =>
    (data[i + 3] as number) > 16 &&
    ((data[i] as number) < 235 || (data[i + 1] as number) < 235 || (data[i + 2] as number) < 235);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (ink((y * w + x) * 4)) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return { px, box: area };
  const sx = w / area.width;
  const sy = h / area.height;
  x0 = Math.max(0, x0 - Math.round(pad * sx));
  y0 = Math.max(0, y0 - Math.round(pad * sy));
  x1 = Math.min(w - 1, x1 + Math.round(pad * sx));
  y1 = Math.min(h - 1, y1 + Math.round(pad * sy));
  const box: Box = {
    x: area.x + x0 / sx,
    y: area.y + y0 / sy,
    width: (x1 - x0 + 1) / sx,
    height: (y1 - y0 + 1) / sy,
  };
  const cut = crop(px, area, box);
  return cut ? { px: cut, box } : { px, box: area };
}

/**
 * W-92: paints the masked parts of a region's picture (never its own lines' boxes). W-870 (new
 * in WP-AQ): in the colour around each masked box, not white: the commonest colour on a ring
 * two pixels outside it, as drawn before any box is painted. Text freed from a tinted panel in
 * a diagram (W-822) left white bars on the panel.
 */
export function applyMask(px: RgbaPixels, area: Box, mask: Box[], keep: Box[]): void {
  const sx = px.width / area.width;
  const sy = px.height / area.height;
  const span = (m: Box) => ({
    x0: Math.max(0, Math.floor((m.x - area.x) * sx)),
    x1: Math.min(px.width, Math.ceil((right(m) - area.x) * sx)),
    y0: Math.max(0, Math.floor((m.y - area.y) * sy)),
    y1: Math.min(px.height, Math.ceil((bottom(m) - area.y) * sy)),
  });
  const ground = mask.map((m) => {
    const { x0, x1, y0, y1 } = span(m);
    const seen = new Map<number, number>();
    const at = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= px.width || y >= px.height) return;
      const i = (y * px.width + x) * 4;
      const k =
        ((px.data[i] as number) << 16) |
        ((px.data[i + 1] as number) << 8) |
        (px.data[i + 2] as number);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    };
    for (let x = x0 - 2; x <= x1 + 1; x++) {
      at(x, y0 - 2);
      at(x, y1 + 1);
    }
    for (let y = y0 - 2; y <= y1 + 1; y++) {
      at(x0 - 2, y);
      at(x1 + 1, y);
    }
    let best = 0xffffff;
    let most = 0;
    for (const [k, n] of seen) if (n > most) [best, most] = [k, n];
    return best;
  });
  mask.forEach((m, j) => {
    const { x0, x1, y0, y1 } = span(m);
    const c = ground[j] as number;
    for (let y = y0; y < y1; y++) {
      const py = area.y + (y + 0.5) / sy;
      for (let x = x0; x < x1; x++) {
        const qx = area.x + (x + 0.5) / sx;
        if (keep.some((k) => qx >= k.x && qx <= right(k) && py >= k.y && py <= bottom(k))) continue;
        const i = (y * px.width + x) * 4;
        px.data[i] = (c >> 16) & 255;
        px.data[i + 1] = (c >> 8) & 255;
        px.data[i + 2] = c & 255;
        px.data[i + 3] = 255;
      }
    }
  });
}

/**
 * W-1046: the crop cut short of the region's lines that lie wholly under (or over) all it
 * draws, from the first of them that is prose (FLOAT_PROSE_MIN_WORDS words of letters or
 * more) on, away from the drawing. Nothing
 * drawn (a picture of words alone) or a drawing under every line: the crop as it was.
 */
export function cutProseOff(f: FloatRegion, crop: Box, page: PageLines): Box {
  const ink = [
    ...(page.paths ?? []).filter((p) => !p.furniture).map((p) => p.box),
    ...page.images.map((im) => im.box),
  ]
    .filter((b) => xOverlap(b, crop) > 0 && yOverlap(b, crop) > 0)
    .map((b) => {
      const y = Math.max(b.y, crop.y);
      return { ...b, y, height: Math.min(bottom(b), bottom(crop)) - y };
    });
  if (!ink.length) return crop;
  const inkTop = Math.min(...ink.map((b) => b.y));
  const inkEnd = Math.max(...ink.map(bottom));
  const mine = page.lines.filter((l) => l.float === f.id && centreIn(l.box, crop, 0));
  const prose = (l: Line) => (l.text.match(/\p{L}{2,}/gu) ?? []).length >= FLOAT_PROSE_MIN_WORDS;
  const under = mine.filter((l) => tightBox(l).y >= inkEnd);
  const over = mine.filter((l) => bottom(tightBox(l)) <= inkTop);
  let { y, height } = crop;
  let end = bottom(crop);
  // From the first prose line on (an axis title between it and the drawing stays drawn).
  const firstUnder = under.filter(prose).map((l) => tightBox(l).y);
  const lastOver = over.filter(prose).map((l) => bottom(tightBox(l)));
  if (firstUnder.length) end = Math.max(inkEnd, Math.min(...firstUnder) - 0.5);
  if (lastOver.length) y = Math.min(inkTop, Math.max(...lastOver) + 0.5);
  height = end - y;
  return height > 0 ? { ...crop, y, height } : crop;
}

/** W-1044: the lines of words a region took whose centre its crop leaves out. */
const meets = (a: Box, b: Box) =>
  Math.min(right(a), right(b)) > Math.max(a.x, b.x) &&
  Math.min(bottom(a), bottom(b)) > Math.max(a.y, b.y);

export function outsideCrop(f: FloatRegion, page: PageLines): Line[] {
  // Not an equation's: its crop is cut to its ink later, and a big bracket's pieces (their
  // boxes the font's full height) have their centres outside it while drawn inside.
  if (f.kind === "equation") return [];
  const crop = f.crop ?? f.box;
  return page.lines.filter(
    (l) =>
      l.float === f.id &&
      !centreIn(l.box, crop, 0) &&
      // nor a line whose letters the crop still cuts into (a badge's top line over a photo's
      // edge): drawn in the picture, it was printed twice (bleed); it is the picture's
      !meets(tightBox(l), crop) &&
      /[\p{L}\p{N}]/u.test(l.text) &&
      // nor a scrap of two characters or fewer (a symbol S3 set apart from its caption line):
      // alone it is no paragraph, and written as one it cut the caption it belongs to in two
      nonSpace(l.text) > 2 &&
      // a display's number is set beside the crop on purpose: the EPUB prints it as text
      !(f.number && l.text.replace(/[\s()[\]]/g, "") === f.number),
  );
}

export function cropBox(f: FloatRegion, page: PageLines, B = 0): Box {
  // An equation is cut to its ink afterwards, so it is drawn with room around it: a big
  // bracket or a closing parenthesis drawn as a path can stand outside its lines' boxes.
  // Its own glyphs' extent (line boxes are as tall as the font's tallest glyph, and the
  // displays of one stack overlap by them): how far a neighbour may cut in.
  const mine = page.lines.filter((l) => l.float === f.id);
  // W-1422 (new in WP-DV): a big sign hanging from its baseline (W-11) has a box no taller
  // than one line, while it draws down to its last row's feet and past: a display holding one
  // is drawn with HANG_PAD_EM under its box, not 0.6 em, so its brackets keep their feet.
  const hangs = mine.some((l) => l.runs.some((r) => hangingSign(r)));
  const under = (hangs ? HANG_PAD_EM : 0.6) * B;
  const own =
    f.kind === "equation" && B > 0
      ? {
          x: f.box.x - 1.5 * B,
          y: f.box.y - 0.6 * B,
          width: f.box.width + 3 * B,
          height: f.box.height + 0.6 * B + under,
        }
      : padBox(f.box);
  const ink = f.kind === "equation" && mine.length ? union(mine.map((l) => tightBox(l))) : f.box;
  let top = own.y;
  let bot = bottom(own);
  let left = own.x;
  let rt = right(own);
  for (const l of page.lines) {
    // Prose, captions, citations kept as text, and the region's own number beside it.
    const number = l.float === f.id && !centreIn(l.box, f.box) && EQ_NUMBER.test(l.text.trim());
    // Another region's lines stop the padding only, never cut into this region's own box.
    const other = l.float !== undefined && l.float !== f.id;
    if (l.furniture && !l.floatTail && !number && !other) {
      // W-92 (changed in WP-IG): a running head or foot clear of an equation's own ink is not
      // drawn with it (a maths font's tall line box reaches down to the page's foot).
      const b = inkBox(l);
      if (f.kind !== "equation" || !/[\p{L}\p{N}]/u.test(l.text)) continue;
      if (Math.min(right(b), rt) <= Math.max(b.x, left)) continue;
      if (b.y >= bottom(ink) + 0.5 * l.size) bot = Math.min(bot, b.y);
      else if (bottom(b) <= ink.y - 0.5 * l.size) top = Math.max(top, bottom(b));
      continue;
    }
    // A stray scrap (a lone script letter S3 left over) is masked, not a reason to cut.
    if (!number && !other && nonSpace(l.text) <= 2) continue;
    // W-822: nor is running text set in the figure's own area with nothing drawn under it.
    if (SIDE_LINES.has(l)) continue;
    // From the baseline (a line's box is as tall as its font's tallest glyph): capitals and
    // ascenders reach about 0.75 em above it, descenders 0.22 em below.
    // W-1422 (new in WP-DV): a big sign that hangs from its baseline (a radical, a bracket or
    // a sum from TeX's extension font, W-11) draws below that baseline, inside its own box:
    // measured from its baseline, the next line's big radical reached up into the display
    // over it and cut its brackets' feet off.
    const b = inkBox(l);
    const xo = Math.min(right(b), rt) - Math.max(b.x, left);
    const yo = Math.min(bottom(b), bot) - Math.max(b.y, top);
    if (xo <= 0 || yo <= 0) continue;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const fy = f.box.y + f.box.height / 2;
    if (other) {
      if (cx < ink.x) left = Math.max(left, Math.min(right(b), ink.x));
      else if (cx > right(ink)) rt = Math.min(rt, Math.max(b.x, right(ink)));
      else if (cy < fy) top = Math.max(top, Math.min(bottom(b), ink.y));
      else bot = Math.min(bot, Math.max(b.y, bottom(ink)));
      continue;
    }
    // Beside the region (sharing its rows): clip left or right; else above or below.
    if (cx < f.box.x || cx > right(f.box)) {
      // (Changed in X4 round, third pass) or level with one of its own rows: a tall display's
      // first-row number is beside it too.
      const level = mine.some((o) => o !== l && Math.abs(o.baseline - l.baseline) < 0.3 * l.size);
      if (
        (number && b.x >= right(f.box)) ||
        level ||
        (b.y < bottom(f.box) - 0.2 * f.box.height && bottom(b) > f.box.y + 0.2 * f.box.height)
      ) {
        // A little past the last glyph too: its anti-aliased edge (and italic overhang).
        const pad = 0.12 * l.size;
        if (cx < f.box.x) left = Math.max(left, Math.min(right(b) + pad, f.box.x));
        else rt = Math.min(rt, Math.max(b.x - pad, right(f.box)));
        continue;
      }
    }
    // A little past the line's box: anti-aliased ascenders and descenders reach its edge.
    const inset = 0.05 * b.height;
    if (cy < fy) top = Math.max(top, Math.min(bottom(b) + inset, fy));
    else bot = Math.min(bot, Math.max(b.y - inset, fy));
  }
  return { x: left, y: top, width: Math.max(1, rt - left), height: Math.max(1, bot - top) };
}

function runsBox(runs: LineRun[]): Box {
  return union(runs.map((x) => ({ x: x.x, y: x.y, width: x.width, height: x.height })));
}

/**
 * W-92 (changed in WP-E): an inline formula left as text keeps its scripts. Each small-type
 * line among its pieces, alone on its baseline, joins the full-size piece it rides on (over or
 * under that piece's end, less than its size from its baseline) as a superscript or subscript.
 */
export function attachScripts(page: PageLines, pieces: Line[], m: FloatMetrics): void {
  for (const s of pieces) {
    if (!isSmallType(s.size, m) || s.furniture) continue;
    const host = pieces.find(
      (h) =>
        h !== s &&
        !h.furniture &&
        !isSmallType(h.size, m) &&
        Math.abs(h.baseline - s.baseline) < h.size &&
        Math.abs(h.baseline - s.baseline) > 0.15 * h.size &&
        s.box.x >= h.box.x &&
        s.box.x <= right(h.box) + 0.5 * h.size,
    );
    if (!host) continue;
    const script = s.baseline < host.baseline ? ("sup" as const) : ("sub" as const);
    // W-212 (new in WP-D): the script's runs stay together, after the host's run its centre is
    // under: a limit wider than its "max" no longer splits around it ("[u,v max]∈P").
    const runs = s.runs.map((r, i) => ({
      ...r,
      script,
      gapBefore: i ? r.gapBefore : ("none" as const),
    }));
    // Only when a host run starts inside the script's span (by more than a point of position
    // noise: a script and its host can start at the same x); otherwise the runs keep x order,
    // which later steps (W-92's split of a line holding two displays) rely on.
    const split = host.runs.some((r) => r.x > s.box.x + 1 && r.x < s.box.x + s.box.width - 1);
    const at = host.runs.filter((r) => r.x <= s.box.x + s.box.width / 2).length;
    host.runs = split
      ? [...host.runs.slice(0, at), ...runs, ...host.runs.slice(at)]
      : [...host.runs, ...runs].sort((a, b) => a.x - b.x);
    host.text = lineText(host.runs);
    host.box = union([host.box, s.box]);
    page.lines = page.lines.filter((l) => l !== s);
  }
}

/**
 * W-212 (new in WP-D): a formula's scripts left as a line of their own in the text (the
 * "[u,v]∈P" under an inline "max", the limits of a sum set in a sentence) go back onto the line
 * they ride on, as attachScripts does for a formula's pieces. A loose script is small type,
 * alone on its row, with no word of three letters and a maths sign or a digit in it.
 */
function looseScripts(page: PageLines, m: FloatMetrics): void {
  const text = page.lines.filter((l) => !l.furniture);
  const loose = text.filter(
    (l) =>
      isSmallType(l.size, m) &&
      !/\p{L}{3}/u.test(l.text) &&
      /[=<>≤≥∈∉⊂⊆→∞+−\-\d]/u.test(l.text) &&
      !text.some((o) => o !== l && o.row === l.row),
  );
  if (!loose.length) return;
  attachScripts(page, [...loose, ...text.filter((l) => !isSmallType(l.size, m))], m);
}

/**
 * W-92 (changed in X4 round, third pass): a line S5 took for a mark may hold the pieces of two
 * displays (one display's big integral, the next one's limit): its runs on different baselines
 * become lines of their own, so each joins the display it is level with.
 */
function splitMarks(page: PageLines): void {
  if (!page.lines.some((l) => l.furniture === "watermark" && l.runs.length > 1)) return;
  page.lines = page.lines.flatMap((l) => {
    if (l.furniture !== "watermark" || l.runs.length < 2) return [l];
    if (l.runs.every((r) => Math.abs(r.baseline - l.baseline) < 0.3 * l.size)) return [l];
    return l.runs.map((r) => ({
      ...l,
      runs: [r],
      text: r.text,
      box: runsBox([r]),
      baseline: r.baseline,
      size: r.size,
    }));
  });
}

/** W-1897: this many rows of a name and its numbers are a table; a system of equations has none. */
const NAMED_ROWS_MIN = 6;

/**
 * W-1897: the rows of a region that open with a word and go on with numbers in cells of their own.
 * A sign in a table's head ("x̄ ± s") starts a display, which then grows over all its rows.
 */
export function namedRows(lines: Line[], id: string): number {
  const rows = new Map<number, Line[]>();
  for (const l of lines) if (l.float === id) rows.set(l.row, [...(rows.get(l.row) ?? []), l]);
  return [...rows.values()].filter((r) => {
    const [name, ...cells] = r.sort((a, b) => a.box.x - b.box.x);
    return (
      /^\p{L}{2}/u.test(name?.text.trim() ?? "") &&
      cells.some((c) => /\d/.test(c.text) && !/[\p{L}=]/u.test(c.text))
    );
  }).length;
}

/**
 * W-2082: a small drawing whose parts are named round its edge (a molecule's atoms, a sketch's
 * letters): NAMED_PARTS_MIN lines or more in type under the body's, each a word of
 * PART_NAME_MAX_CHARS characters with a letter in it, stand within half the body size of its
 * ink, with no other text beside them, and its strokes meet. A formula's term and a form's cells
 * are none. No ornament has such names; dropped as
 * one, it left them as one-letter paragraphs.
 */
function namedParts(
  c: { box: Box; paths: PathBox[] },
  lines: Line[],
  captionLines: Set<Line>,
  B: number,
): boolean {
  if (c.box.width >= 10 * B || c.box.height >= 6 * B) return false;
  const name = (l: Line) => l.size < 0.95 * B && l.text.trim().length <= PART_NAME_MAX_CHARS;
  const names = lines.filter(
    (l) =>
      !captionLines.has(l) &&
      name(l) &&
      /^\S*\p{L}\S*$/u.test(l.text.trim()) &&
      near(l.box, c.box, 0.5 * B) &&
      !lines.some(
        (o) => o !== l && !name(o) && yOverlap(o.box, l.box) > 0 && near(o.box, l.box, 0.5 * B, 0),
      ),
  );
  if (names.length < NAMED_PARTS_MIN) return false;
  // A term of a formula: the row goes on beside it with a sign, and is the formula's to draw.
  if (lines.some((l) => yOverlap(l.box, c.box) > 0 && /^[=+−×]/u.test(l.text.trim()))) return false;
  // Cells: level and upright rules, and fills as wide or as tall as a rule.
  const thin = (p: PathBox) => Math.min(p.box.width, p.box.height) < 1;
  const cell = (p: PathBox) =>
    c.paths.some(
      (q) =>
        (q.box.height < 1 && Math.abs(q.box.width - p.box.width) < 1) ||
        (q.box.width < 1 && Math.abs(q.box.height - p.box.height) < 1),
    );
  if (c.paths.every((p) => thin(p) || cell(p))) return false;
  // One drawing, whose strokes meet: not a legend's keys or a form's boxes beside their words.
  const joined = new Set(c.paths.slice(0, 1));
  for (const p of joined) for (const q of c.paths) if (near(p.box, q.box, 1)) joined.add(q);
  if (joined.size < Math.max(FLOAT_MIN_PATHS, 0.8 * c.paths.length)) return false;
  const ink = union([...joined].map((p) => p.box));
  return Math.max(ink.width, ink.height) >= 2 * B;
}

/** Words of two letters or more on a line. */
const longWords = (l: Line) => (l.text.match(/\p{L}{2,}/gu) ?? []).length;

/**
 * W-2342: a picture stored in the file whose axis numbers, codes or legend are printed as text on
 * it or close around it: SIDE_TEXT_MIN_LINES lines or more of under two words each, no larger
 * than the body's type, and they are half the lines there or more. For a stencil, callers
 * can restrict the lines to those inside the drawing and allow larger type.
 */
function chartPicture(
  box: Box,
  lines: Line[],
  captionLines: Set<Line>,
  B: number,
  stencil = false,
): boolean {
  const on = lines.filter((l) => !captionLines.has(l) && near(l.box, box, B));
  const labels = on.filter((l) => (stencil || l.size <= 1.1 * B) && longWords(l) < 2);
  return labels.length >= SIDE_TEXT_MIN_LINES && 2 * labels.length >= on.length;
}

/** W-2343: a drawing stands on the row of an equation, in it or next to it. */
const onRowOf = (drawing: Box, eq: Box, B: number) =>
  yOverlap(drawing, eq) >= 0.5 * Math.min(drawing.height, eq.height) &&
  drawing.x <= right(eq) + B &&
  eq.x <= right(drawing) + B;

/**
 * W-2348: a drawing lower than FLOAT_MIN_HEIGHT_EM that is a term of a formula of drawings: as
 * wide as one of the `others` on its row, or nearly, with a formula's sign beside it.
 */
function lowTerm(c: Cluster, others: Cluster[], lines: Line[], B: number): boolean {
  if (c.images || c.paths.length < FLOAT_MIN_PATHS || c.box.height < B) return false;
  const row = others.some(
    (o) =>
      !o.images &&
      c.box.y >= o.box.y &&
      bottom(c.box) <= bottom(o.box) &&
      c.box.width >= 0.8 * o.box.width &&
      c.box.width <= 1.25 * o.box.width,
  );
  const sign = (l: Line) =>
    FORMULA_SIGN.test(l.text) &&
    !/\p{L}{4}/u.test(l.text) &&
    yOverlap(l.box, c.box) > 0 &&
    near(l.box, c.box, B, 0);
  return row && lines.some(sign);
}

/** W-2343: a sign that ties what stands beside it into a formula. */
const FORMULA_SIGN = /[=≡≅≃≈∝→←↔⇌⟶⟵+−×⊗⊕∘(){}[\]]/u;
/** W-2343: an equation's number. */
const EQUATION_NUMBER = /^\(\p{L}?[\p{Nd}.]{1,7}\p{Ll}?\)$/u;

/** W-2349: the page's sentences marked as decoration that reach over 0.3 of a box's width. */
const markedSentences = (page: PageLines, box: Box) =>
  chartLabels(page).filter((l) => l.artifactSentence && l.box.width >= 0.3 * box.width);

/**
 * W-2349: the drawings in a box that is a frame around text: its pieces without the frame's, in
 * groups that stand together, none of them holding a line of `text`. The white ground of a label
 * may reach over the half of a line above or under the drawing: the drawing ends at that line.
 */
function withoutFrame(c: Cluster, text: Line[], B: number): Cluster[] {
  // A side may be drawn in pieces, one beside each paragraph.
  const thin = FLOAT_TINT_THIN_EM * B;
  const side = ({ box: p }: PathBox) =>
    p.width >= 0.9 * c.box.width ||
    p.height >= 0.9 * c.box.height ||
    (p.width <= thin && (p.x - c.box.x <= thin || right(c.box) - right(p) <= thin)) ||
    (p.height <= thin && (p.y - c.box.y <= thin || bottom(c.box) - bottom(p) <= thin));
  const groups: PathBox[][] = [];
  for (const p of c.paths.filter((q) => !side(q))) {
    const met = groups.filter((g) => g.some((q) => near(q.box, p.box, FLOAT_CLUSTER_GAP_EM * B)));
    for (const g of met) groups.splice(groups.indexOf(g), 1);
    groups.push([p, ...met.flat()]);
  }
  return groups.flatMap((g) => {
    const box = { ...union(g.map((p) => p.box)) };
    for (const { box: l } of text.filter((t) => xOverlap(t.box, box) > 0)) {
      const foot = bottom(box);
      if (l.y < box.y && bottom(l) > box.y) {
        box.y = bottom(l);
        box.height = foot - box.y;
      } else if (l.y < foot && bottom(l) > foot) box.height = l.y - box.y;
    }
    const large = box.width >= FLOAT_MIN_WIDTH_EM * B && box.height >= FLOAT_MIN_HEIGHT_EM * B;
    if (!large || g.length < FLOAT_MIN_PATHS || text.some((l) => centreIn(l.box, box))) return [];
    return [{ box, paths: g, images: 0, panel: false, framed: true }];
  });
}

/**
 * W-2347: one of the bars of a pictogram: a drawing as wide as a larger one beside it that is a
 * figure, on the same foot. Left out, its label and its value stood in the text beside it.
 */
function barBeside(c: Cluster, drawings: Cluster[], B: number): boolean {
  return drawings.some(
    (o) =>
      o !== c &&
      !o.panel &&
      o.paths.length >= FLOAT_MIN_PATHS &&
      o.box.height >= 6 * B &&
      Math.abs(o.box.width - c.box.width) <= 0.05 * B &&
      Math.abs(bottom(o.box) - bottom(c.box)) <= 0.05 * B &&
      near(o.box, c.box, FIGURE_PAIR_GAP_EM * B, 0),
  );
}

/** W-2343: a displayed fraction drawn as outlines has no text sign or equation number.
 * Require a line introducing the display and two rows of glyph-sized fills
 * spanning the same thin fraction bar. The whole cluster includes any result.
 */
function drawnFraction(c: { box: Box; paths: PathBox[] }, lines: Line[], B: number): boolean {
  if (c.paths.length < 5) return false; // the bar and at least two glyphs on each side
  const bar = c.paths.find(
    (p) =>
      p.box.width >= 2 * B &&
      p.box.height <= 0.15 * B &&
      p.box.y - c.box.y >= 0.5 * B &&
      bottom(c.box) - bottom(p.box) >= 0.5 * B,
  )?.box;
  if (!bar) return false;
  const mid = c.box.x + c.box.width / 2;
  if (
    !lines.some(
      (l) =>
        /[:：]$/u.test(l.text.trimEnd()) &&
        l.box.x <= mid &&
        right(l.box) >= mid &&
        bottom(l.box) <= c.box.y &&
        c.box.y - bottom(l.box) <= 1.5 * B,
    )
  )
    return false;
  const letters = c.paths
    .filter(
      (p) =>
        p.fill &&
        p.box.width >= 0.2 * B &&
        p.box.width <= B &&
        p.box.height >= 0.5 * B &&
        p.box.height <= 1.5 * B &&
        p.box.x >= bar.x &&
        right(p.box) <= right(bar),
    )
    .map((p) => p.box);
  const row = (boxes: Box[]) =>
    boxes.length >= 2 &&
    union(boxes).width >= 0.5 * bar.width &&
    Math.max(...boxes.map(bottom)) - Math.min(...boxes.map(bottom)) <= 0.3 * B;
  return (
    row(letters.filter((b) => bottom(b) <= bar.y && bar.y - bottom(b) <= 0.5 * B)) &&
    row(letters.filter((b) => b.y >= bottom(bar) && b.y - bottom(bar) <= 0.5 * B))
  );
}

/**
 * W-2343: a small drawing the text or a figure around it uses, so no ornament. Beside it stands
 * - a mark in the body's type or smaller: a letter, an index, a short name of an atom, a formula
 *   that goes on from it with a sign, or two numbers or more (an axis);
 * - or an equation's number on its row;
 * - or, on a page with a caption, another drawing of FLOAT_MIN_PATHS strokes, FIGURE_PAIR_GAP_EM
 *   away at most (`drawings`).
 * A logo, a licence's badge and a chapter's ornament stand alone, beside words or, on a cover,
 * with other logos.
 */
function inContext(
  c: { box: Box; paths: PathBox[] },
  drawings: Array<{ box: Box; paths: PathBox[]; panel?: unknown }>,
  lines: Line[],
  labels: Line[],
  B: number,
): boolean {
  if (drawnFraction(c, lines, B)) return true;
  const middle = c.box.y + c.box.height / 2;
  const marks = [...lines, ...labels].filter(
    (l) =>
      l.size <= 1.1 * B &&
      !/\p{L}{4}/u.test(l.text) &&
      near(l.box, c.box, B) &&
      !LONE_BULLET.test(l.text.trim()),
  );
  const named = marks.some((l) => {
    const t = l.text.trim();
    return FORMULA_SIGN.test(t) || (/\p{L}/u.test(t) && [...t].length <= 8);
  });
  if (named || marks.filter((l) => /\p{Nd}/u.test(l.text)).length >= 2) return true;
  if (
    lines.some(
      (l) => EQUATION_NUMBER.test(l.text.trim()) && Math.abs(l.baseline - middle) <= c.box.height,
    )
  )
    return true;
  return drawings.some((o) => {
    if (o === c || o.panel || o.paths.length < FLOAT_MIN_PATHS) return false;
    if (centreIn(c.box, o.box) || centreIn(o.box, c.box)) return false;
    return near(o.box, c.box, FIGURE_PAIR_GAP_EM * B);
  });
}

/**
 * W-2080: on a page past the path cap, what its first paths alone still draw where nothing was
 * found. With all its dots a map can reach across the page, which makes it the page's ground.
 */
export function earlyDrawings(
  page: PageLines,
  m: FloatMetrics,
  repeated: ReadonlySet<string>,
  given?: GivenPanels,
): FloatRegion[] {
  const all = page.paths ?? [];
  if (all.length <= MAX_PATHS_PER_PAGE) return [];
  const found = page.floats ?? [];
  const free = (b: Box) => !found.some((f) => near(f.box, b, 0));
  const paths = all.slice(0, MAX_PATHS_PER_PAGE).filter((p) => free(p.box));
  const view = { ...page, paths, images: page.images.filter((i) => free(i.box)) };
  const more = detectPageFloats(view, m, repeated, given, "early");
  page.floats = [...found, ...more];
  return more;
}

/** W-114 on one page. Marks the lines inside regions and returns the regions. */
export function detectPageFloats(
  page: PageLines,
  m: FloatMetrics,
  repeated: ReadonlySet<string> = new Set(),
  given: GivenPanels = { read: true, any: false },
  tag = "",
): FloatRegion[] {
  splitEquationNumbers(page, m.bodySize);
  splitMarks(page);
  splitAcrossGutter(page, m);
  // W-862 (new in WP-AQ): the lines between a header or footer rule and the page's edge (a
  // running foot S5 did not know, the section's name) are no figure's labels.
  const edgeRules = (page.paths ?? []).filter((p) => p.furniture && p.box.width > p.box.height);
  const lines = page.lines.filter(
    (l) =>
      !l.furniture &&
      !edgeRules.some((p) =>
        p.box.y < page.height / 2 ? bottom(l.box) <= p.box.y + 1 : l.box.y >= bottom(p.box) - 1,
      ),
  );
  if (!lines.length && !(page.paths?.length || page.images.length)) return [];
  const B = m.bodySize;
  const captions = findCaptions(
    lines,
    m,
    (page.paths ?? []).filter((p) => isHRule(p, m)).map((p) => p.box),
    fillBands(page.paths ?? [], m.bodySize),
    (page.paths ?? []).filter((p) => p.fill && !p.furniture).map((p) => p.box),
  );
  const captionLines = new Set(captions.flatMap((c) => c.lines));
  const cands: Candidate[] = ruleStacks(page, lines, captions, m, repeated);
  // W-2083: a table's cell that points to another table is that table's text, no caption.
  for (const c of captions.filter((x) => x.cell)) {
    captions.splice(captions.indexOf(c), 1);
    for (const l of c.lines) captionLines.delete(l);
  }

  // Step 2: graphics clusters (figures, and ruled grids).
  const stacks = new Set(cands);
  const panels = textPanels(page, m, lines);
  const grounds = given.read
    ? textGrounds(page, m, lines, captionLines)
    : { paths: new Set<PathBox>(), lines: new Set<Line>() };
  if (grounds.lines.size) given.any = true;
  const clusters = graphicClusters(page, m, lines, captionLines, panels, grounds.paths, repeated);
  const panelText = new Set<Line>();
  const terms: Box[] = [];
  let displays: Box[] | undefined;
  for (const c of clusters) {
    // W-681: a text panel taken off a figure is the page's text, never a picture of it.
    if (c.panel) continue;
    const inside = lines.filter((l) => centreIn(l.box, c.box) && !captionLines.has(l));
    // W-601: a ruled grid's cells may hold sentences; it is a table all the same. It knows its
    // own edges: a table's rule stack from step 1 (which may run on into the next table or
    // the notes under it) gives way to it, and hands it its caption.
    const thinRule = FLOAT_TINT_THIN_EM * m.bodySize;
    const photoGrid = c.images ? photoTable(page, c.paths, inside, c.box, thinRule, B) : undefined;
    const grid =
      photoGrid !== undefined || (!c.images && textGrid(page, c.paths, inside, c.box, thinRule, B));
    const covers = (o: Candidate) =>
      near(o.box, c.box, 0) && xOverlap(o.box, c.box) > 0.5 * c.box.width;
    let held: Caption | undefined;
    if (grid)
      for (const o of cands.filter((x) => stacks.has(x) && x.kind === "table" && covers(x))) {
        held ??= o.caption;
        cands.splice(cands.indexOf(o), 1);
      }
    if (cands.some(covers)) {
      // Part of a rule stack already found: widen it.
      const o = cands.find((x) => near(x.box, c.box, 0)) as Candidate;
      o.box = union([o.box, c.box]);
      continue;
    }
    const prose = proseLines(inside, c.box.width, m);
    // W-2342: an empty path list can be a stencil with labels, not a row of rules.
    // Only count labels inside this drawing when they exceed the body size.
    const labelledStencil =
      !c.paths.length &&
      c.images === 1 &&
      page.images.some((im) => im.mask && sameBox(im.box, c.box)) &&
      chartPicture(c.box, inside, captionLines, B, true);
    const onlyRules = !labelledStencil && c.paths.every((p) => isHRule(p, m) || isVRule(p, m));
    const hasV = c.paths.some((p) => isVRule(p, m));
    // A box or tint behind prose is an aside, not a picture (W-27).
    if (!grid && prose.length >= 2 && prose.length >= 0.4 * inside.length) continue;
    // W-2349: nor one whose drawing brought in labels (W-2340): the drawing stands alone.
    const own = inside.filter((l) => !l.runs.every((r) => r.artifact));
    if (!grid && !c.images && prose.length >= 2 && prose.length >= 0.4 * own.length) {
      const said = markedSentences(page, c.box).filter((l) => centreIn(l.box, c.box));
      clusters.push(...withoutFrame(c, [...prose, ...said], B));
      continue;
    }
    const cap = held ?? nearestCaption(c.box, captions, m);
    // Uncaptioned, a cluster full of words is a sidebar or a boxed note, which reads as text.
    // W-868 (new in WP-AQ): only when some of its lines run across it, in any size, or it holds a
    // picture; words in short labels on the drawn shapes of a diagram (none a line of the
    // cluster's measure) are its labels.
    // W-941 (new in WP-AV): nor when its fills tile it as a grid of cells: a table drawn as
    // shaded cell blocks has no line across it either, and as a "diagram" it became a picture
    // (or a strip of one column, the other columns loose text).
    const insideWords = inside.reduce((n, l) => n + words(l.text), 0);
    const across =
      tiledCells(c.paths, FLOAT_TINT_THIN_EM * m.bodySize) ||
      inside.some(
        (l) =>
          l.box.width >= 0.6 * c.box.width &&
          words(l.text) >= FLOAT_PROSE_MIN_WORDS &&
          cellGaps(l) < 2,
      );
    // W-2367: a frame round text set as text is no picture of it. In the reading of the page with its
    // panels as pictures, a shading that the other reading takes for text (W-1890) stays one.
    const ownCaption = !cap || cap.lines.every((l) => centreIn(l.box, c.box));
    const shading = () => {
      if (given.read) return false;
      const ground = textGrounds(page, m, lines, captionLines).lines;
      return inside.some((l) => ground.has(l));
    };
    // Nor is it the label of a figure beside it, which would take its lines in.
    if (!grid && ownCaption && framedText(page, c, m) && !shading()) {
      for (const l of inside) panelText.add(l);
      continue;
    }
    // W-1892: names set over a side panel's banner stay text; S16 places the image itself (W-80).
    if (c.side && c.images > 0 && inside.length) continue;
    // W-1892: a side panel's text is text; the pictures in it are judged on their own.
    // A drawing with words in it, or of thin rules alone, is one only where the panel would be a
    // picture: a panel that is text already keeps its words (a cell of a drawn table, letters on
    // tiles), and its rules are a table's.
    const found =
      given.read && !grid && !cap && !c.side ? sidePanelArt(page, c, inside, m) : undefined;
    const pictures = found?.pictures.map((p) => p.box);
    const side: Panel = { box: c.box, own: inside, pictures };
    const art = found && !cutsParagraph(page, side, m) ? found : undefined;
    const doubtful = (p: Cluster) =>
      inside.some((l) => centreIn(l.box, p.box)) ||
      (!p.images && p.paths.every((q) => slight(q.box, thinRule)));
    if (art) {
      given.any = true;
      clusters.push(...art.pictures.filter((p) => !doubtful(p)));
      for (const l of art.text) panelText.add(l);
    }
    if (
      !grid &&
      !cap &&
      (across || c.images > 0) &&
      insideWords > 60 &&
      insideWords > 4 * Math.max(1, c.paths.length + c.images)
    )
      continue;
    // W-1164 (new in WP-BH): photos with running text set over them or between them (a
    // caption block laid on a photo, a quote on a picture banner, a feature's text over a
    // full-bleed photo), and no drawing among them: when blocks of running text (W-822's, over
    // the pictures as well) hold half its words or more, and FLOAT_PROSE_MIN_WORDS × 2 words in
    // all, the cluster is not made. The text stays text, and S16 places the images themselves
    // (W-80), which hold none of it; a crop could not mask the words out of a photo, and held
    // them only as pixels. Not on a scan, whose text layer is hidden and drawn in its image.
    const drawsText = (page.triage?.kind ?? "text") === "text" && page.triage?.drawnText !== false;
    if (!grid && !cap && c.images > 0 && inside.length && drawsText) {
      const thin = FLOAT_TINT_THIN_EM * B;
      const pics = page.images.filter((im) => centreIn(im.box, c.box, 1)).map((im) => im.box);
      const drawing = c.paths.some(
        (p) =>
          !slight(p.box, thin) &&
          !pics.some((b) => sameBox(b, p.box) || holdsBox(p.box, b) || holdsBox(b, p.box)),
      );
      // (Changed in WP-HY) Nor when a title starts over the photo and ends on it: a crop held the
      // title's second line as pixels, its first stayed text.
      if (!drawing && inside.every((l) => endsTitle(l, lines, inside, B))) continue;
      if (!drawing) {
        const runs = sideText(inside, page, c.box, true);
        const runWords = runs.reduce((n, l) => n + words(l.text), 0);
        // A picture with labels on it (a map's names, a diagram's step numbers and codes, a
        // chart's panel titles) is no photo with text laid over it: SIDE_TEXT_MIN_LINES lines
        // or more over the pictures, outside the running text, hold under two words each, and
        // they are half the lines there or more.
        const over = inside.filter(
          (l) => !runs.includes(l) && pics.some((b) => centreIn(l.box, b, 0)),
        );
        const labels = over.filter((l) => (l.text.match(/\p{L}{2,}/gu) ?? []).length < 2);
        const labelled = labels.length >= SIDE_TEXT_MIN_LINES && 2 * labels.length >= over.length;
        if (!labelled && runWords >= 2 * FLOAT_PROSE_MIN_WORDS && runWords >= 0.5 * insideWords)
          continue;
      }
    }
    if (!cap && (c.box.x < -2 || right(c.box) > page.width + 2)) continue; // bleeds off the page
    // Loose rules: separators, underlines. (W-2342) Not a stored picture with a chart's labels.
    if (onlyRules && !hasV && !cap && !(c.images && chartPicture(c.box, lines, captionLines, B)))
      continue;
    if (
      !cap &&
      c.images === 0 &&
      inside.length === 0 &&
      !(c.side && sidePicture(c.box, m)) &&
      c.box.width < 10 * B &&
      c.box.height < 6 * B &&
      !namedParts(c, lines, captionLines, B)
    ) {
      // A small vector ornament stays out (W-69). W-2343: a term of a display equation is in
      // that equation's picture; another drawing in its context is a figure.
      if (
        !barBeside(c, clusters, B) &&
        !inContext(c, captions.length ? clusters : [], lines, chartLabels(page), B)
      )
        continue;
      displays ??= equations(
        page,
        lines.filter((l) => !captionLines.has(l)),
        m,
        new Set(),
      ).map((e) => e.box);
      if (displays.some((e) => onRowOf(c.box, e, B))) {
        terms.push(c.box);
        continue;
      }
    }
    if (!cap && c.images > 0 && inside.length === 0 && c.paths.length < FLOAT_MIN_PATHS) continue; // a plain picture: S16 places the image itself (W-80)
    if (art) {
      clusters.push(...art.pictures.filter(doubtful));
      continue;
    }
    let kind: FloatRegion["kind"] = photoGrid ? "table" : cap ? cap.kind : "figure";
    let guessed = false;
    // W-601 (changed in WP-HF): a head row over one row of cells, all closed by rules, is a table too.
    const seen = grid || (onlyRules && cellRows(inside) >= TABLE_MIN_CELL_ROWS);
    const whole =
      !cap && !seen && onlyRules && closedGrid(c.paths, inside, c.box, thinRule)
        ? closedRows(page.paths ?? [], c.box, thinRule)
        : undefined;
    const closed =
      whole !== undefined &&
      writes(
        page,
        lines.filter((l) => !captionLines.has(l) && centreIn(l.box, whole)),
        whole,
        B,
      );
    if (!cap && (seen || closed)) {
      kind = "table";
      guessed = true;
    }
    cands.push({
      kind,
      box: closed ? whole : c.box,
      caption: cap,
      drawn: true,
      raster: c.images > 0,
      ...(labelledStencil ? { labelledStencil } : {}),
      ...(c.side ? { side: true as const } : {}),
      ...(c.framed ? { framed: true } : {}),
      ...(photoGrid ? { compactGrid: photoGrid } : {}),
      ...(guessed ? { guessed } : {}),
      ...(closed ? { whole: true } : {}),
    });
    if (cap) cap.used = true;
  }

  // W-600 (new in WP-AD): a diagram of text boxes (a flow chart) is a figure, though its boxes
  // are text tints that step 2 leaves out of its clusters.
  for (const box of boxDiagrams(page, lines, B)) {
    const cap = nearestCaption(box, captions, m);
    cands.push({ kind: "figure", box, caption: cap, drawn: true });
    if (cap) cap.used = true;
  }

  // Figures take in their labels; captions that ended up inside a box are not.
  // W-152: a drawn figure's labels may be Artifact lines (S5's furniture): it takes them too.
  const artLabels = chartLabels(page);
  const withLabels = artLabels.length ? [...lines, ...artLabels] : lines;
  // W-681 (new in WP-AH): nor the lines of a text panel beside it; those it already holds stay.
  const panelBoxes = [...panels].filter((p) => p.fill).map((p) => p.box);
  // W-1892: nor a side panel's text, which is no label of the logo in it.
  const pastCap = (page.paths?.length ?? 0) > MAX_PATHS_PER_PAGE;
  const onPanel = (l: Line) => panelText.has(l) || panelBoxes.some((p) => centreIn(l.box, p, 0));
  for (const c of cands)
    if (c.kind === "figure") {
      const all = c.drawn ? withLabels : lines;
      const from =
        panelBoxes.length || panelText.size
          ? all.filter((l) => !onPanel(l) || centreIn(l.box, c.box))
          : all;
      c.box = growOverLabels(c.box, from, captionLines, m, false, pastCap);
      if (c.drawn && artLabels.length) c.box = withGridTicks(page, c.box, lines, artLabels, B);
      // W-981 (new in WP-AX): and the rest of a legend it holds a key of.
      if (c.drawn) {
        const keyed = legendKeys(page, c.box, from, captionLines, m);
        if (keyed !== c.box) {
          const before = c.box;
          c.box = growOverLabels(keyed, from, captionLines, m);
          // W-1000 (new in WP-AY): the lines the legend brought in still count for the column
          // grid (W-117): a legend set in a column shows where that column runs.
          for (const l of from)
            if (!captionLines.has(l) && centreIn(l.box, c.box) && !centreIn(l.box, before))
              l.legend = true;
        }
      }
    } else if (c.kind === "table" && c.caption)
      c.box = growOverLabels(c.box, lines, captionLines, m, true);

  // Step 3: tables with no rules, under or over their caption.
  for (const cap of captions) {
    if (cap.used || cap.kind !== "table") continue;
    const t = cellTable(cap, lines, captionLines, m);
    if (t) {
      cands.push({ kind: "table", box: t, caption: cap, drawn: false });
      cap.used = true;
    }
  }

  // W-2080: a second look for drawings finds no table in the words the first look left: a
  // chart's loose ticks and the caption beside them made one, and the caption was a picture.
  const loose = tag ? [] : lines.filter((l) => !captionLines.has(l) && !grounds.lines.has(l));
  // W-139 (new in WP-T): tables found by their geometry alone.
  for (const box of geometricTables(
    loose,
    cands.map((c) => c.box),
    m,
    [...captionLines],
  ))
    cands.push({ kind: "table", box, drawn: false, guessed: true, geometric: true });
  // W-240 (new in WP-G2): and tables of wrapped cells, found by how their rows start.
  for (const box of wrappedTables(
    loose,
    cands.map((c) => c.box),
    m,
    [...captionLines],
  ))
    cands.push({ kind: "table", box, drawn: false, guessed: true, geometric: true });

  // Overlapping candidates merge (the larger kind wins: table over figure).
  merge(
    cands,
    lines.filter((l) => !captionLines.has(l)),
    m,
  );

  // Leftover captions attach to the nearest region of their kind.
  for (const c of cands) {
    if (c.caption) continue;
    let cap = nearestCaption(c.box, captions, m);
    // W-114 (changed in fix round): a grid only guessed to be a table (a chart's gridlines)
    // reaches its figure caption past its own labels (axis title, "(d) …"): it is that figure.
    // W-872: not a plain table of cells, which a figure caption near it does not make a chart.
    // W-1830: nor a grid under a table title of its own, whatever figure stands above it.
    if (!cap && c.kind === "table" && c.guessed && !c.plain && !ownTitle(c.box, lines, m)) {
      const grown = growOverLabels(c.box, lines, captionLines, m);
      const fig = nearestCaption(grown, captions, m);
      if (fig?.kind === "figure") {
        cap = fig;
        c.kind = "figure";
        c.box = grown;
      }
    }
    // W-1440 (new in WP-DW): a figure reaches its caption past its panels' labels ("(a) …"
    // under each plot) too: the labels put a caption that sits a line under them out of reach.
    // The box stays as it was; the labels go to the caption (W-1337).
    if (!cap && c.kind === "figure") {
      const under = panelLabelsUnder(c.box, lines, captionLines, m);
      const fig = under.length
        ? nearestCaption(union([c.box, ...under.map((l) => l.box)]), captions, m)
        : undefined;
      if (fig?.kind === "figure") cap = fig;
    }
    if (cap) {
      c.caption = cap;
      cap.used = true;
      if (cap.kind !== "figure") c.kind = cap.kind;
    }
  }

  // Sub-figures: an uncaptioned figure beside or above a captioned one is one figure with it
  // (panels "(a)" and "(b)" share the caption under them), unless prose sits between them.
  // W-114 (changed in fix round): so is a panel whose grid lines made it look like a table
  // (a chart's gridlines), when nothing but its look said so; the whole figure then takes in
  // the panels' labels (axis numbers, "(c) …" under a panel).
  for (let changed = true; changed; ) {
    changed = false;
    for (const c of cands) {
      if (c.caption || !(c.kind === "figure" || (c.kind === "table" && c.guessed))) continue;
      // W-1440 (new in WP-DW): a row of panel labels ("(a) …") under the panel does not part
      // it from the panel below: the labels are the panels', as in the row above.
      const labels = c.kind === "figure" ? panelLabelsUnder(c.box, lines, captionLines, m) : [];
      const reachBox = union([c.box, ...labels.map((l) => l.box)]);
      const d = cands.find(
        (o) => o !== c && o.kind === "figure" && near(o.box, reachBox, 3 * B, 1.5 * m.linePitch),
      );
      if (!d) continue;
      const box = union([c.box, d.box]);
      const between = lines.filter(
        (l) =>
          centreIn(l.box, box) &&
          !centreIn(l.box, c.box) &&
          !centreIn(l.box, d.box) &&
          !captionLines.has(l) &&
          !labels.includes(l),
      );
      if (proseLines(between, box.width / 2, m).length) continue;
      // W-2349: nor, for drawings out of a frame, over a sentence marked as decoration.
      const held = (l: Line) => centreIn(l.box, c.box) || centreIn(l.box, d.box);
      const said = c.framed && d.framed ? markedSentences(page, box) : [];
      if (said.some((l) => centreIn(l.box, box) && !held(l))) continue;
      d.box = c.kind === "figure" ? box : growOverLabels(box, lines, captionLines, m);
      d.raster = d.raster || c.raster;
      cands.splice(cands.indexOf(c), 1);
      changed = true;
      break;
    }
  }

  // W-140 (new in WP-T): a table takes in the rest of its rows.
  for (const c of cands) if (c.kind === "table" && !c.whole) growTable(c, lines, captionLines, m);
  merge(
    cands,
    lines.filter((l) => !captionLines.has(l)),
    m,
  );

  // W-1590: compact tables have a verified grid and exact bounds, so do not grow them.
  for (const { box, grid } of compactTables(
    page,
    lines.filter((l) => !captionLines.has(l)),
    cands.map((c) => c.box),
    m,
  ))
    cands.push({ kind: "table", box, drawn: false, compactGrid: grid });

  captionedGraphics(page, lines, cands, m, captionLines, repeated);
  // W-1830: a figure stacked under or over a table is a region of its own.
  for (const c of [...cands]) {
    if (c.kind !== "table" || c.compactGrid) continue;
    const free = lines.filter((l) => !captionLines.has(l));
    const own = captions.filter((k) => !cands.some((o) => o !== c && o.caption === k));
    const parts = cutStackedFigure(page, free, c, own, repeated, m);
    if (!parts) continue;
    const { caption: _, raster: __, ...rest } = c;
    if (parts.table.caption) parts.table.caption.used = true;
    parts.figure.caption.used = true;
    cands.splice(
      cands.indexOf(c),
      1,
      { ...rest, ...parts.table },
      { kind: "figure", drawn: true, raster: true, ...parts.figure },
    );
  }
  const taken = new Set<Line>();
  // W-821: what each taken line was before (an Artifact label keeps its kind if let go).
  const was = new Map<Line, Line["furniture"]>();
  const regions: FloatRegion[] = [];
  const stepIds = new Set<string>();
  const labelled = new Set<FloatRegion>();
  const geometricIds = new Set<string>();
  const sideIds = new Set<string>();
  const make = (
    kind: FloatRegion["kind"],
    box: Box,
    inside: Line[],
    extra: Partial<FloatRegion> = {},
  ) => {
    const id = `float-p${page.index + 1}-${tag}${regions.length + 1}`;
    for (const l of inside) {
      was.set(l, l.furniture);
      l.furniture = "float";
      l.float = id;
      taken.add(l);
    }
    const text = regionText(inside);
    const fsAll = frames(lines, m);
    const spanning =
      fsAll.length > 1 &&
      fsAll.some((f) => f.width < 0.7 * union(fsAll).width && right(f) < box.x + box.width / 2) &&
      box.width > 0.7 * union(fsAll).width;
    const region: FloatRegion = { id, pageIndex: page.index, kind, box, text, ...extra };
    for (const l of extra.caption ?? []) l.caption = id;
    if (spanning) region.spanning = true;
    regions.push(region);
  };
  for (const c of cands) {
    // W-1650: the figure above a table can have a caption of its own. Prefer
    // the table caption touching the top of the frame to that earlier caption.
    if (c.kind === "table" && c.caption?.kind === "figure") {
      const own = captions.find(
        (cap) =>
          cap.kind === "table" &&
          !cands.some((other) => other.caption === cap) &&
          bottom(cap.box) > bottom(c.caption?.box ?? c.box) &&
          Math.abs(bottom(cap.box) - c.box.y) <= B &&
          xOverlap(cap.box, c.box) > 0,
      );
      if (own) {
        c.caption = own;
        own.used = true;
      }
    }
    let inside = (c.kind === "figure" && c.drawn ? withLabels : lines).filter(
      (l) => !taken.has(l) && !captionLines.has(l) && centreIn(l.box, c.box, 1),
    );
    // (Changed in check round) A numbered bold section head at the region's top edge
    // ("A.6. Task Curation Criteria" above a figure) is the text's, not the picture's.
    const head = inside.reduce<Line | undefined>(
      (a, l) => (!a || l.baseline < a.baseline ? l : a),
      undefined,
    );
    if (
      head &&
      head.box.y - c.box.y < m.linePitch &&
      SECTION_HEAD.test(head.text) &&
      head.runs.every((r) => r.style.bold || !r.text.trim()) &&
      !inside.some((l) => l !== head && Math.abs(l.baseline - head.baseline) < 0.5 * B)
    ) {
      inside = inside.filter((l) => l !== head);
      const top = bottom(head.box);
      c.box = { ...c.box, y: top, height: bottom(c.box) - top };
    }
    // W-114 (changed in WP-F3): display type over a backdrop. In an uncaptioned figure, a
    // line of words set at DISPLAY_TYPE_RATIO × B or more is a heading laid over a banner,
    // a tint or a photo (a chapter opener), not one of the picture's labels: it stays text.
    // A figure left with no text and no picture is only that backdrop, and is not made.
    // Otherwise the heading must sit above all the picture's labels, and the figure starts
    // below it, so its crop neither holds nor cuts the heading; a photo under the heading
    // (a raster) or a heading among the labels keeps the old reading, all of it pictured.
    if (c.kind === "figure" && !c.caption) {
      const display = inside.filter((l) => isDisplayType(l, B));
      const rest = inside.filter((l) => !display.includes(l));
      if (display.length && !rest.length && !c.raster) continue;
      const low = Math.max(...display.map((l) => bottom(l.box)));
      if (display.length && !c.raster && rest.every((l) => l.box.y >= low) && bottom(c.box) > low) {
        inside = rest;
        c.box = {
          ...c.box,
          y: Math.max(c.box.y, low),
          height: bottom(c.box) - Math.max(c.box.y, low),
        };
      }
    }
    // W-262 (WP-I): a figure whose caption sits under it ends at that caption: prose lines
    // below the caption (the column's text resuming) stay text, and the picture stops there.
    if (c.kind === "figure" && c.caption && c.caption.box.y > c.box.y) {
      const capEnd = bottom(c.caption.box);
      const after = inside.filter(
        (l) =>
          l.box.y >= capEnd - 1 &&
          Math.abs(l.size - B) < 0.8 &&
          words(l.text) >= FLOAT_PROSE_MIN_WORDS,
      );
      if (after.length) {
        const top = Math.min(...after.map((l) => l.box.y));
        inside = inside.filter((l) => l.box.y + l.box.height <= top);
        c.box = { ...c.box, height: Math.max(0, Math.min(bottom(c.box), top) - c.box.y) };
      }
    }
    // W-300 (WP-L): a panel's own caption on the figure's bottom row ("(a) Joint density … for
    // the first model.") is text the reader must be able to read, not a label of the picture:
    // the row stays text and the picture ends above it.
    if (c.kind === "figure") {
      const row = panelCaptionRow(inside, page, B);
      if (row.length) {
        const top = Math.min(...row.map((l) => l.box.y));
        if (top - c.box.y > 2 * B) {
          inside = inside.filter((l) => !row.includes(l));
          c.box = { ...c.box, height: Math.min(bottom(c.box), top) - c.box.y };
        }
      }
    }
    // W-871 (new in WP-AQ): a notes or source block at the figure's foot ("Notes: …",
    // "Source: …" and the lines after it), with no drawing under it but a frame or tint that
    // holds it whole, is text: the picture ends above it, as W-300 does for a panel caption.
    if (c.kind === "figure") {
      const sorted = [...inside].sort((a, b) => a.baseline - b.baseline);
      const first = sorted.find((l) => SOURCE_LINE.test(l.text));
      if (first) {
        const block = sorted.filter((l) => l.baseline >= first.baseline);
        const sb = union(block.map((l) => l.box));
        const holds = (a: Box, b: Box) =>
          a.x <= b.x + 1 &&
          a.y <= b.y + 1 &&
          right(a) >= right(b) - 1 &&
          bottom(a) >= bottom(b) - 1;
        const ink = [...(page.paths ?? []).map((p) => p.box), ...page.images.map((im) => im.box)];
        const clear = ink.every(
          (b) => xOverlap(b, sb) <= 0.5 || yOverlap(b, sb) <= 0.5 || holds(b, sb),
        );
        if (clear && sb.y - c.box.y > 2 * B && block.every((l) => l.size <= first.size + 0.5)) {
          inside = inside.filter((l) => !block.includes(l));
          c.box = { ...c.box, height: Math.min(bottom(c.box), sb.y) - c.box.y };
        }
      }
    }
    // W-822 (new in WP-AO): a block of running text set in the figure's area with no drawing
    // under it (a side caption, an explainer beside a diagram) is the page's text: it stays
    // text, and the picture masks it out rather than holding the words only as pixels.
    if (c.kind === "figure") {
      const side = sideText(inside, page, c.box);
      for (const l of side) SIDE_LINES.add(l);
      if (side.length) inside = inside.filter((l) => !side.includes(l));
      // All its lines were running text and all its drawing lies under them (a tint or
      // highlight behind the text): there is no picture left, only the text.
      if (side.length && !inside.length) {
        const sb = union(side.map((l) => l.box));
        const crosses = (b: Box, o: Box) => xOverlap(b, o) > 0.5 && yOverlap(b, o) > 0.5;
        const ink = [...(page.paths ?? []).map((p) => p.box), ...page.images.map((im) => im.box)];
        if (ink.every((b) => !crosses(b, c.box) || crosses(b, sb))) continue;
      }
    }
    // W-1161 (new in WP-BH): the column's running text wrapped around a drawing (a round
    // illustration set into the column, the lines ragged along its edge) is the page's text.
    // A line in the figure carries on a prose line outside it when it is of that line's size
    // and face weight, a line pitch above or below it and over its width; the lines it reaches
    // so, one after another, leave the figure: they stay text, the picture ends at its own
    // ink and masks out any of them its crop still holds (as W-822's: they do not cut it).
    if (c.kind === "figure" && !c.caption && !c.raster) {
      const ink = [
        ...(page.paths ?? []).map((p) => p.box),
        ...page.images.map((im) => im.box),
      ].filter((b) => centreIn(b, c.box));
      const flow = ink.length ? flowLines(inside, page, B, union(ink)) : [];
      if (flow.length) {
        for (const l of flow) SIDE_LINES.add(l);
        inside = inside.filter((l) => !flow.includes(l));
        // All its ink is its lines' own marks (a list's bullets, its links' underlines): no
        // picture is left, only text.
        const lined = page.lines.filter(
          (l) => !l.furniture && xOverlap(l.box, c.box) > 0 && yOverlap(l.box, c.box) > 0,
        );
        const mark = (b: Box) =>
          lined.some(
            (l) =>
              (b.height <= 0.2 * l.size &&
                xOverlap(b, l.box) >= 0.9 * b.width &&
                b.y >= l.baseline - 0.2 * l.size &&
                b.y <= l.baseline + 0.5 * l.size) ||
              (b.width <= 0.5 * l.size &&
                b.height <= 0.5 * l.size &&
                right(b) <= l.box.x + 0.5 &&
                l.box.x - right(b) <= 1.5 * l.size &&
                b.y + b.height / 2 > l.box.y &&
                b.y + b.height / 2 < l.baseline),
          );
        const pics = page.images.some((im) => centreIn(im.box, c.box));
        if (!pics && ink.every(mark)) continue;
        const own = [...ink, ...inside.map((l) => l.box)];
        if (!own.length) continue;
        const u = union(own);
        const x = Math.max(c.box.x, u.x);
        const y = Math.max(c.box.y, u.y);
        c.box = {
          x,
          y,
          width: Math.min(right(c.box), right(u)) - x,
          height: Math.min(bottom(c.box), bottom(u)) - y,
        };
      }
    }
    // W-2112: the lines at its edges that carry on a paragraph outside it are that paragraph's.
    if (c.kind === "figure") {
      const beside = lines.filter(
        (l) =>
          !l.furniture &&
          !captionLines.has(l) &&
          !inside.includes(l) &&
          !cands.some((o) => o !== c && centreIn(l.box, o.box, 0)),
      );
      const edge = edgeText(inside, beside, page, c.box, B, c.raster);
      if (edge) {
        inside = inside.filter((l) => !edge.lines.includes(l));
        for (const l of edge.lines) l.figureEdge = true;
        if (!edge.box) continue;
        for (const l of edge.masked) SIDE_LINES.add(l);
        c.box = edge.box;
      }
    }
    // W-1643: aligned equation terms can look like cells. A guessed
    // table discarded after W-92 would strand the system as loose text.
    if (c.geometric && !c.caption && bracedSystem(inside)) continue;
    const box = union([c.box, ...inside.map((l) => l.box)]);
    make(c.kind, box, inside, {
      ...(c.caption ? { caption: c.caption.lines } : {}),
      ...(c.raster ? { raster: true } : {}),
      ...(c.stencil ? { stencil: true } : {}),
      ...(c.compactGrid ? { grid: c.compactGrid } : {}),
    });
    if (c.labelledStencil && c.kind === "figure") labelled.add(regions.at(-1) as FloatRegion);
    if (c.geometric && !c.caption) geometricIds.add(regions.at(-1)?.id as string);
    if (c.steps && c.kind === "algorithm") stepIds.add(regions.at(-1)?.id as string);
    if (c.side) sideIds.add(regions.at(-1)?.id as string);
  }

  // Step 4 (W-92): display equations among the lines left.
  const eqLines = lines.filter((l) => !taken.has(l) && !captionLines.has(l));
  const made = new Map<string, { lines: Line[]; numberLine?: Line }>();
  // W-92 (new in WP-Q): two displays side by side, sharing a row (overlapping over half the
  // shorter's height) in one column with under 1.5 B between them, are one display: a
  // left-hand side ("m(Fk(G)) =") found apart from the binomial and fraction on its right
  // was drawn as its own picture, under the other one, so the equation read backwards. Two
  // numbered displays stay apart.
  const eqFrames = frames(lines, m);
  const sameCol = (a: Box, b: Box) => {
    const u = union([a, b]);
    return [a, b].some((x) => {
      const f = frameAt(x.x + x.width / 2, eqFrames, lines);
      return u.x >= f.left - B && right(u) <= f.right + B;
    });
  };
  const sideBySide = (a: EqDisplay, b: EqDisplay) => {
    if (a.number && b.number) return false;
    const overlap = Math.min(bottom(a.box), bottom(b.box)) - Math.max(a.box.y, b.box.y);
    if (overlap < 0.5 * Math.min(a.box.height, b.box.height)) return false;
    if (Math.max(a.box.x - right(b.box), b.box.x - right(a.box)) > 1.5 * B) return false;
    return sameCol(a.box, b.box);
  };
  // W-2065: lines all in typewriter type, in a book that isn't, are a program's lines, whatever
  // signs they hold ("k > 0) || p == 0) &&"): they are no display, and stay text.
  const eqs = equations(page, eqLines, m, taken, sideBySide).filter(
    (e) => m.monoBody || !e.lines.every(allMono),
  );
  // W-92 (X4 round, third pass): a limit or subscript hanging below a display's last row (its
  // top above that display's bottom, under its extent) is that display's, not the next one's.
  for (const a of eqs)
    for (const b of eqs) {
      if (a === b || b.box.y <= a.box.y) continue;
      const rows = (e: typeof a) =>
        e.lines.filter((l) => l !== e.numberLine && l.size >= 0.8 * B).map((l) => l.baseline);
      const aBase = Math.max(...rows(a));
      const bBase = Math.min(...rows(b));
      if (!Number.isFinite(aBase) || !Number.isFinite(bBase) || bBase <= aBase) continue;
      const hangs = b.lines.filter(
        (l) =>
          l !== b.numberLine &&
          l.size < 0.8 * B &&
          l.box.y < Math.max(bottom(a.box), aBase + 0.5 * B) &&
          l.baseline > aBase &&
          l.baseline - aBase < bBase - l.baseline &&
          l.box.x >= a.box.x - B &&
          right(l.box) <= right(a.box) + B,
      );
      if (!hangs.length || b.lines.every((l) => hangs.includes(l) || l === b.numberLine)) continue;
      b.lines = b.lines.filter((l) => !hangs.includes(l));
      a.lines.push(...hangs);
      a.box = union([a.box, ...hangs.map((l) => l.box)]);
      b.box = union(b.lines.filter((l) => l !== b.numberLine).map((l) => l.box));
    }
  // W-92 (new in WP-Q): displays side by side are one (`sideBySide` above).
  for (let i = 0; i < eqs.length; i++)
    for (let j = eqs.length - 1; j > i; j--) {
      const a = eqs[i] as (typeof eqs)[number];
      const b = eqs[j] as (typeof eqs)[number];
      if (!sideBySide(a, b)) continue;
      a.lines.push(...b.lines);
      a.box = union([a.box, b.box]);
      if (b.number) {
        a.number = b.number;
        a.numberLine = b.numberLine;
      }
      eqs.splice(j, 1);
    }
  shareOutPieces(eqs);
  completeSystems(eqs, eqLines, B);
  labelledFractions(page, eqs, eqLines, B);
  for (const e of eqs) {
    // A box narrower than two em holds a stray mark, not a display: its lines stay text.
    if (e.box.width < 2 * m.bodySize) continue;
    // W-1866: only the whole display establishes its margins. A single
    // letter in brackets inside its other rows is part of the formula.
    if (
      e.numberLine &&
      e.number &&
      /^[A-Zivx]$/.test(e.number) &&
      e.numberLine.box.x > e.box.x + B &&
      right(e.numberLine.box) < right(e.box) &&
      holdsBox(e.box, e.numberLine.box)
    ) {
      const column = frameAt(e.box.x + e.box.width / 2, eqFrames, lines);
      const labels = eqLines.filter(
        (l) =>
          /\d/.test(l.text) &&
          EQ_NUMBER.test(l.text.trim()) &&
          Math.abs(right(l.box) - column.right) <= NUMBER_EDGE_EM * B &&
          !eqs.some((other) => other !== e && other.lines.includes(l)) &&
          (e.lines.includes(l)
            ? // A long formula can push its number onto the following row.
              e.lines.every((o) => o === l || bottom(o.box) <= l.box.y)
            : l.box.x > right(e.box) + B &&
              centreIn(l.box, { ...e.box, width: column.right - e.box.x }) &&
              !eqLines.some(
                (o) =>
                  o !== l &&
                  o.row === l.row &&
                  !e.lines.includes(o) &&
                  right(o.box) > column.left &&
                  o.box.x < column.right,
              )),
      );
      const label = labels.length === 1 ? labels[0] : undefined;
      if (label && e.lines.includes(label))
        e.box = union(e.lines.filter((l) => l !== label).map((l) => l.box));
      else if (label) e.lines.push(label);
      e.numberLine = label;
      e.number = label && EQ_NUMBER.exec(label.text.trim())?.[1];
    }
    const tail = splitCitation(page, e);
    const body = e.lines.filter((l) => l !== e.numberLine);
    if (tail.length) e.box = union(body.map((l) => l.box));
    // W-2343: its drawn terms are whole in its picture, where no other line stands in the way.
    for (const t of terms.filter((b) => onRowOf(b, e.box, B))) {
      const whole = union([e.box, t]);
      const others = page.lines.some(
        (l) => l !== e.numberLine && !e.lines.includes(l) && centreIn(l.box, whole),
      );
      if (!others) e.box = whole;
    }
    const free = lines.filter((l) => !taken.has(l) && !e.lines.includes(l));
    takeStrays(e, free, B);
    pullMarks(page, e, free, B);
    make("equation", e.box, e.lines, {
      ...(e.number ? { number: e.number } : {}),
      ...(tail.length ? { tail } : {}),
    });
    // W-1644: alternative text follows the bars rather than the PDF paint order.
    const region = regions.at(-1) as FloatRegion;
    const reading = e.reading ?? (e.number && displayReading(page, body));
    if (reading) region.text = reading;
    const id = region.id;
    made.set(id, { lines: e.lines, numberLine: e.numberLine });
    for (const t of tail) {
      t.furniture = "float";
      t.floatTail = id;
    }
    // The number is kept as text by S16 beside the picture, so it is not drawn into it.
  }
  // W-92 (X4 round, third pass): a display whose every line a later, overlapping display took
  // is no display: an empty picture is never made. What it kept (its number) goes with
  // its lines to the display that took them.
  for (const [id, e] of made) {
    if (e.lines.some((l) => l.float === id && l !== e.numberLine)) continue;
    const thief = regions.find((r) => r.id !== id && e.lines.some((l) => l.float === r.id));
    for (const l of e.lines) {
      if (l.float !== id) continue;
      if (thief) {
        l.float = thief.id;
        thief.box = union([thief.box, l.box]);
      } else {
        l.furniture = undefined;
        l.float = undefined;
      }
    }
    regions.splice(
      regions.findIndex((r) => r.id === id),
      1,
    );
  }
  // W-2343: a term no equation's picture came to hold is a picture of its own.
  for (const t of terms)
    if (!regions.some((r) => xOverlap(t, r.box) > 0 && yOverlap(t, r.box) > 0))
      make("figure", t, []);
  looseScripts(page, m);
  panelsTogether(page, regions, B);
  // Not in W-2080's second look, which does not see the figure the first one left whole.
  if (!tag) letteredPanels(page, regions, B);
  const divided = dividedTables(page, regions, m);
  for (const f of [...regions]) {
    // W-130: a table of real text keeps its cells.
    if (f.kind === "table") {
      let read = f.grid ?? seriesGrid(page, f, B) ?? tableGrid(page, f.id, f.box, B);
      if (
        !f.grid &&
        f !== divided &&
        f.caption?.[0] &&
        KIND_OF_CAPTION(f.caption[0].text) === "table"
      )
        read = lastColumn(page, f, read, B) ?? read;
      // W-2108: columns read across the divider would name the wrong side's figures.
      const grid = f === divided && read?.head ? undefined : read;
      const pictures = grid ? contentPictures(page, f.box, repeated, B) : [];
      const figureCaption = !!f.caption?.[0] && KIND_OF_CAPTION(f.caption[0].text) === "figure";
      if (grid && labelledPicture(page, f, figureCaption, pictures)) {
        // W-1832: the words on a picture are drawn with it.
        f.grid = undefined;
        f.kind = "figure";
        labelled.add(f);
      } else if (grid) {
        f.grid = grid;
        // W-1831: a table written as cells shows the pictures that stand in them.
        const marks = contentPictures(page, f.box, repeated, B, true);
        if (pictures.length || marks.length) placePictures(page, grid, f.box, pictures, marks);
      }
      // W-139 (new in WP-T): a table found by its geometry alone whose cells do not make a
      // grid is drawn only when most of its pieces are numbers; words (a grid of teasers in
      // narrow columns, set with no word spaces) stay text rather than become a picture.
      else if (geometricIds.has(f.id)) {
        const mine = page.lines.filter((l) => l.float === f.id);
        if (mine.filter((l) => NUMERIC_CELL.test(l.text.trim())).length <= 0.5 * mine.length) {
          for (const l of mine) {
            l.furniture = undefined;
            l.float = undefined;
          }
          regions.splice(regions.indexOf(f), 1);
          continue;
        }
      }
    }
    // W-1897: a display that is a table by its rows; the picture carries its words.
    if (f.kind === "equation" && !f.number && namedRows(page.lines, f.id) >= NAMED_ROWS_MIN) {
      f.kind = "table";
      labelled.add(f);
    }
    f.crop = cropBox(f, page, B);
    if (f.kind === "equation") {
      const rows = page.lines.filter((l) => l.float === f.id);
      const top = Math.min(...rows.map(typeTop));
      if (rows.length && top > f.box.y + B) f.rowsTop = top;
    }
    // W-1046 (new in WP-BA): lines of prose wholly under (or over) everything the picture
    // draws (a chart's notes, a source line under a photo) are cut off its crop: W-1044 gives
    // them back to the text.
    // Not below a figure's least size: W-821 would drop the drawing with the words.
    if (f.kind !== "equation" && !f.grid) {
      const cut = cutProseOff(f, f.crop, page);
      if (cut.width >= FLOAT_MIN_WIDTH_EM * B && cut.height >= FLOAT_MIN_HEIGHT_EM * B)
        f.crop = cut;
    }
    // W-821 (new in WP-AO): a figure whose crop the page's text cuts down to less than a
    // figure's least size (FLOAT_MIN_WIDTH_EM × B wide, FLOAT_MIN_HEIGHT_EM × B tall) lies
    // behind that text (a photo the column is set over): its picture would be a strip of
    // backdrop, and the words it took a picture of nothing. It is not made; its lines and
    // caption are the page's text again.
    if (
      f.kind === "figure" &&
      !(sideIds.has(f.id) && sidePicture(f.crop, m)) &&
      (f.crop.width < FLOAT_MIN_WIDTH_EM * B || f.crop.height < FLOAT_MIN_HEIGHT_EM * B)
    ) {
      for (const l of page.lines) {
        if (l.float === f.id) {
          l.furniture = was.get(l);
          l.float = undefined;
        }
        if (l.caption === f.id) l.caption = undefined;
      }
      regions.splice(regions.indexOf(f), 1);
      continue;
    }
    // W-1044 (new in WP-BA): a line the region took that its crop leaves out (the page's text
    // or a caption between it and the rest cut the crop short: a table's rows and notes above
    // a chart's caption, in one box with the chart) is in no picture and was in no text: it is
    // the page's text again. A table written as cells keeps its lines; they are its cells.
    if (!f.grid)
      for (const l of outsideCrop(f, page)) {
        l.furniture = was.get(l);
        l.float = undefined;
      }
    if (labelled.has(f)) f.labels = labelWords(page, f);
    if (stepIds.has(f.id)) {
      const steps = page.lines
        .filter((l) => l.float === f.id)
        .sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x)
        .map(algorithmReading)
        .join(" ")
        .trim();
      // W-1330 scores the start of the description. Keep the identifying
      // number before the steps, or a paragraph discussing this procedure
      // can take its links. The full title remains in the caption.
      const label = /^Algorithm\s+\d+\b/i.exec(f.caption?.[0]?.text ?? "")?.[0];
      if (label && steps && !/[\uFFFD\p{Co}]/u.test(steps)) f.labels = `${label}: ${steps}`;
    }
    floatHints(f, page);
    const mask = proseInside(f, f.crop, page);
    // W-1422: the neighbours' strays over and under an equation's own rows.
    const strays = f.kind === "equation" ? neighbourBands(f, f.crop, page, B) : [];
    mask.push(...strays);
    if (mask.length) {
      f.mask = mask;
      // A run's box is its font's full height (40 pt for a big delimiter's font); what it
      // draws inside a prose line's box is kept only near its own baseline.
      // (Changed in X4 round, third pass.) Run by run, so the gaps between a line's runs are
      // not kept.
      // A lone big sign of its own (an integral S3 kept apart) is kept whole.
      f.keep = page.lines
        .filter((l) => l.float === f.id && !isOwnNumber(f, l))
        .flatMap((l) => (loneSign(l) ? [l.box] : l.runs.map((r) => tightBox({ ...l, runs: [r] }))));
    }
  }
  // W-1560: complete ruled forms inside a single page-sized table.
  if (regions.length === 1 && regions[0]) {
    const tables = ruledRtlTables(page, regions[0], B);
    if (tables) regions.splice(0, 1, ...tables);
  }
  const plots = tag ? undefined : stackedPlots(page, regions, B);
  page.floats = plots ?? regions;
  return page.floats;
}

// W-2612: Two independently numbered plots can be closer to each other than to their captions.
// Prefer the printed frames and scales to a graphics cluster spanning both plots.
function stackedPlots(
  page: PageLines,
  regions: FloatRegion[],
  em: number,
): FloatRegion[] | undefined {
  if (
    !regions.length ||
    regions.length > 2 ||
    regions.some((f) => f.kind !== "figure") ||
    page.rotated.length < 2
  )
    return;
  const lines = page.lines.filter((l) => !l.furniture || l.furniture === "float");
  const labels = lines.filter(
    (l) => CAPTION_START.test(l.text.trim()) && KIND_OF_CAPTION(l.text) === "figure",
  );
  if (labels.length < 2) return;
  const plots: { b: Box; axis: PageLines["rotated"]; caption: Line[]; first: Line }[] = [];
  for (const path of page.paths ?? []) {
    const b = path.box;
    if (
      !path.stroke ||
      path.furniture ||
      b.width < page.width / 2 ||
      b.height < FLOAT_MIN_HEIGHT_EM * em
    )
      continue;
    const axis = page.rotated.filter(
      (r) => r.x < b.x && r.x >= b.x - 6 * em && r.y >= b.y && r.y <= bottom(b),
    );
    if (!axis.length) continue;
    const ticks = lines.filter(
      (l) =>
        right(l.box) <= b.x + 1 &&
        right(l.box) >= b.x - em &&
        l.baseline >= b.y &&
        l.baseline <= bottom(b) + em &&
        /^[-−+]?\d+([.,]\d+)?%?$/.test(l.text.trim()),
    );
    if (ticks.length < 3) continue;
    const side = labels.filter(
      (l) =>
        l.box.x > right(b) &&
        l.box.x < right(b) + 3 * em &&
        l.baseline >= b.y &&
        l.baseline <= bottom(b),
    );
    const below = labels.filter(
      (l) =>
        l.box.x >= b.x - em &&
        l.box.x < right(b) &&
        l.box.y >= bottom(b) &&
        l.box.y < bottom(b) + 6 * em,
    );
    if (side.length + below.length !== 1) continue;
    const first = side[0] ?? below[0];
    if (!first) continue;
    const caption = lines
      .filter(
        (l) =>
          l.row === first.row &&
          l.box.x >= first.box.x &&
          l.box.x <= right(first.box) + 2 * em &&
          Math.abs(l.size - first.size) < 0.5,
      )
      .sort((a, b) => a.box.x - b.box.x);
    for (const l of lines) {
      const last = caption.at(-1);
      if (
        last &&
        l.baseline > last.baseline + first.size / 2 &&
        l.baseline - last.baseline < 1.6 * first.size &&
        Math.abs(l.box.x - first.box.x) < first.size / 2 &&
        Math.abs(l.size - first.size) < 0.5 &&
        !labels.includes(l)
      )
        caption.push(l);
    }
    if (caption.length < 2 || caption[0] !== first) continue;
    plots.push({ b, axis, caption, first });
  }
  plots.sort((a, b) => a.b.y - b.b.y);
  const [upper, lower] = plots;
  if (
    plots.length !== 2 ||
    !upper ||
    !lower ||
    bottom(upper.b) >= lower.b.y ||
    upper.first.box.x < right(upper.b) ||
    CAPTION_OPENS.exec(upper.first.text)?.[0] === CAPTION_OPENS.exec(lower.first.text)?.[0]
  )
    return;
  // Never replace an unrelated region or treat a paragraph beneath an axis as ticks.
  if (regions.some((f) => !plots.some(({ b }) => centreIn(b, f.box)))) return;
  const result: FloatRegion[] = [];
  const owners = new Map<Line, string>();
  for (const { b, axis, caption, first } of plots) {
    const left = Math.min(...axis.map((r) => r.x - r.height));
    const limit = Math.min(
      bottom(b) + 4 * em,
      first.box.y > bottom(b) ? first.box.y : page.height,
      b === upper.b ? lower.b.y - em : page.height,
    );
    const inside = lines.filter(
      (l) =>
        l.box.x >= left &&
        l.baseline >= b.y &&
        l.box.y < limit &&
        right(l.box) <= right(b) + em &&
        !caption.includes(l),
    );
    if (inside.some((l) => l.box.y >= bottom(b) && l.text.trim().split(/\s+/).length > 4)) return;
    // A legend above a side caption has a stack of labels beside short line keys.
    const column = lines.filter(
      (l) =>
        l.box.x >= first.box.x &&
        l.box.y >= b.y &&
        bottom(l.box) < first.box.y &&
        first.box.x > right(b),
    );
    const keyed = column.filter((l) =>
      page.paths?.some(
        (p) =>
          p.stroke &&
          p.box.x > right(b) &&
          p.box.width <= LEGEND_KEY_MAX_EM * em &&
          p.box.width > em &&
          p.box.height < 1 &&
          right(p.box) <= l.box.x &&
          l.box.x - right(p.box) < em &&
          p.box.y >= l.box.y &&
          p.box.y <= bottom(l.box),
      ),
    );
    if (
      keyed.length >= 2 &&
      column.every((l) => keyed.includes(l) || (l === column[0] && l.text === l.text.toUpperCase()))
    )
      inside.push(...column);
    const span = union([b, ...inside.map((l) => l.box)]);
    const box = { ...span, x: left, width: right(span) - left };
    const crop = padBox(box);
    const mask =
      right(crop) > first.box.x && first.box.x > right(b)
        ? [padBox(union(caption.map((l) => l.box)))]
        : undefined;
    if (lines.some((l) => !inside.includes(l) && !caption.includes(l) && centreIn(l.box, crop)))
      return;
    const id = `float-p${page.index + 1}-${result.length + 1}`;
    for (const l of inside) owners.set(l, id);
    result.push({
      kind: "figure",
      pageIndex: page.index,
      id,
      box,
      crop,
      mask,
      caption,
      text: regionText(inside),
      chart: true,
      spanning: true,
    });
  }
  const [top, base] = result;
  if (!top?.crop || !base?.crop || bottom(top.crop) > base.crop.y) return;
  // Commit ownership only after both crops pass. A caption painted over inside
  // the plot stays in the rendered area, never in the reflowed text.
  for (const l of lines) {
    if (l.float) l.furniture = undefined;
    l.float = owners.get(l);
    if (l.float) l.furniture = "float";
    l.caption = result.find((f) => f.caption?.includes(l))?.id;
  }
  for (const f of result) {
    floatHints(f, page);
    // A tab between the number and description is not a page gutter.
    const [label, description] = f.caption ?? [];
    if (label && description && label.row === description.row && description.runs[0]) {
      label.runs = [
        ...label.runs,
        { ...description.runs[0], gapBefore: "space" },
        ...description.runs.slice(1),
      ];
      label.text = `${label.text} ${description.text}`;
      label.box = union([label.box, description.box]);
      f.caption?.splice(1, 1);
      page.lines = page.lines.filter((l) => l !== description);
    }
  }
  return result;
}

function regionText(lines: Line[]) {
  return lines
    .slice()
    .sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x)
    .map((l) => l.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * W-1854. A narrow final column can have all its rules below the length cutoff.
 * Only extend an already identified table across matching ends of three rules.
 * Joining these pieces before separating tables used to merge stacked tables.
 */
function lastColumn(page: PageLines, f: FloatRegion, old: TableGrid | undefined, B: number) {
  const edge = right(f.box);
  const ends = (page.paths ?? [])
    .map((p) => p.box)
    .filter(
      (b) =>
        b.height <= RULE_MAX_THICK_PT &&
        b.width < RULE_MIN_LENGTH_EM * B &&
        b.width >= TAIL_MIN_EM * B &&
        Math.abs(b.x - edge) <= TAIL_JOIN_PT &&
        b.y >= f.box.y - TAIL_JOIN_PT &&
        b.y <= bottom(f.box) + TAIL_JOIN_PT,
    )
    .sort((a, b) => a.y - b.y);
  const [top, middle, foot] = ends;
  if (
    !top ||
    !middle ||
    !foot ||
    ends.length !== 3 ||
    Math.abs(top.y - f.box.y) > TAIL_JOIN_PT ||
    middle.y < top.y + TAIL_MIN_EM * B ||
    foot.y < middle.y + TAIL_MIN_EM * B
  )
    return;
  for (const end of ends) {
    if (
      Math.abs(right(end) - right(top)) > TAIL_JOIN_PT ||
      !page.paths?.some(
        ({ box }) =>
          box.height <= RULE_MAX_THICK_PT &&
          Math.abs(box.y - end.y) <= TAIL_JOIN_PT &&
          Math.abs(right(box) - edge) <= TAIL_JOIN_PT,
      )
    )
      return;
  }
  const strip = union(ends);
  const extra = page.lines
    .filter((l) => centreIn(l.box, strip, 0))
    .sort((a, b) => a.baseline - b.baseline);
  if (
    extra.length < TAIL_MIN_LINES ||
    extra.some(
      (l, i) =>
        l.float ||
        l.furniture ||
        l.caption ||
        l.box.x < edge - TAIL_JOIN_PT ||
        right(l.box) > right(strip) + TAIL_JOIN_PT ||
        (i > 0 && !NUMERIC_CELL.test(l.text.trim())),
    )
  )
    return;
  const box = union([f.box, strip]);
  if (page.images.some((img) => centreIn(img.box, box, 0))) return;
  const own = page.lines.filter((l) => l.float === f.id);
  const trial = tableGrid(
    { ...page, lines: [...own, ...extra.map((l) => ({ ...l, float: f.id }))] },
    f.id,
    box,
    B,
  );
  if (!trial) return;
  const text = (ls: Line[]) =>
    ls
      .map((l) => l.text)
      .join("")
      .replace(/\s/g, "");
  // A single column of labels used to be a picture. Keep each full label in order.
  if (!old) {
    const labels = own.sort((a, b) => a.baseline - b.baseline);
    if (
      trial.rows.length + (trial.notes?.length ?? 0) !== labels.length ||
      text(labels.slice(trial.rows.length)) !== text(trial.notes ?? []) ||
      trial.rows.some(
        (row, i) => row.length !== 2 || text(row[0]?.lines ?? []) !== text(labels.slice(i, i + 1)),
      )
    )
      return;
  }
  // Keep all existing cells, and require each new entry in a row with a matching baseline.
  if (
    old &&
    (trial.rows.length !== old.rows.length ||
      trial.head !== old.head ||
      text(old.lead ?? []) !== text(trial.lead ?? []) ||
      text(old.notes ?? []) !== text(trial.notes ?? []) ||
      old.rows.some(
        (r, i) =>
          trial.rows[i]?.length !== r.length + 1 ||
          r.some((c, j) => text(c.lines) !== text(trial.rows[i]?.[j]?.lines ?? [])),
      ))
  )
    return;
  let i = 0;
  for (const row of trial.rows) {
    const cell = row.at(-1);
    if (!cell?.lines.length) continue;
    const value = extra[i++];
    if (
      !value ||
      text(cell.lines) !== text([value]) ||
      !row
        .slice(0, -1)
        .some((c) => c.lines.some((l) => Math.abs(l.baseline - value.baseline) < TAIL_ROW_EM * B))
    )
      return;
  }
  if (i !== extra.length) return;
  for (const l of extra) {
    l.float = f.id;
    l.furniture = "float";
  }
  f.box = box;
  f.text = regionText([...own, ...extra]);
  return trial;
}

/** W-2108: the least height of a page's divider, in lines of body text. */
const DIVIDER_MIN_EM = 12;
/** W-2108: the largest share of running text among the lines beside it. */
const DIVIDER_PROSE = 0.1;

/**
 * W-2108: one rule drawn down a page through two tables or more, crossed by no line and the only
 * one there, parts the page's tables into a left and a right column. Cut across it, the tables
 * mix the two: a row stands under the other column's heading. All that stands beside the rule is
 * one table, which is read side by side, or drawn as it is. Returns that table.
 */
export function dividedTables(
  page: PageLines,
  regions: FloatRegion[],
  m: FloatMetrics,
): FloatRegion | undefined {
  const B = m.bodySize;
  const rules = (page.paths ?? []).filter((p) => !p.furniture && isVRule(p, m)).map((p) => p.box);
  for (const rule of rules) {
    if (rule.height < DIVIDER_MIN_EM * B) continue;
    const beside = regions.filter((f) => yOverlap(f.box, rule) > B);
    const crossed = beside.filter((f) => f.box.x + B < rule.x && right(f.box) - B > rule.x);
    const first = beside[0];
    if (!first || beside.length < 2 || !crossed.length) continue;
    if (beside.some((f) => f.kind !== "table" || f.caption || f.grid)) continue;
    if (rules.some((r) => Math.abs(r.x - rule.x) > 2 && r.height > 3 * B && yOverlap(r, rule) > 0))
      continue;
    const ids = new Set(beside.map((f) => f.id));
    const area = union(beside.map((f) => f.box));
    const lines = page.lines.filter((l) => {
      if (l.float) return ids.has(l.float);
      const y = l.box.y + l.box.height / 2;
      return (
        !l.furniture &&
        !l.caption &&
        y > rule.y &&
        y < bottom(rule) &&
        l.box.x >= area.x - B &&
        right(l.box) <= right(area) + B
      );
    });
    const across = lines.some((l) => l.box.x < rule.x - 1 && right(l.box) > rule.x + 1);
    const prose = proseLines(lines, area.width / 2, m).length;
    if (across || prose > DIVIDER_PROSE * lines.length) continue;
    for (const l of lines) {
      l.furniture = "float";
      l.float = first.id;
    }
    first.box = union([area, ...lines.map((l) => l.box)]);
    first.text = lines
      .toSorted((a, b) => a.baseline - b.baseline || a.box.x - b.box.x)
      .map((l) => l.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    for (const f of beside.slice(1)) regions.splice(regions.indexOf(f), 1);
    return first;
  }
  return undefined;
}

/**
 * W-1337 (WP-DQ): a figure's panels stay together. Two figures side by side, level top and
 * bottom (within B), closer than FIGURE_PAIR_GAP_EM × B with no text between them, one with a
 * caption that runs under both and the other with none, are one figure. Then text set sideways
 * beside a figure, across its height and within ROTATED_LABEL_REACH_EM × B of its side (row
 * labels "λ = 10⁻¹"), is drawn into it: S2 sets such text aside, so outside the picture it was
 * lost.
 */
export function panelsTogether(page: PageLines, regions: FloatRegion[], B: number): void {
  const figures = () =>
    regions.filter((f) => f.kind === "figure" && !f.grid).sort((a, b) => a.box.x - b.box.x);
  for (let again = true; again; ) {
    again = false;
    const fs = figures();
    for (let i = 0; i + 1 < fs.length && !again; i++) {
      const a = fs[i] as FloatRegion;
      for (const b of fs.slice(i + 1)) {
        const gap = b.box.x - right(a.box);
        if (gap < 0 || gap > FIGURE_PAIR_GAP_EM * B) continue;
        if (Math.abs(a.box.y - b.box.y) > B || Math.abs(bottom(a.box) - bottom(b.box)) > B)
          continue;
        if (!!a.raster !== !!b.raster || !a.caption?.length === !b.caption?.length) continue;
        const cap = union(((a.caption ?? b.caption) as Line[]).map((l) => l.box));
        if (cap.x > a.box.x + B || right(cap) < right(b.box) - B || cap.y < bottom(a.box) - B)
          continue;
        const between = {
          x: right(a.box),
          y: Math.max(a.box.y, b.box.y),
          width: gap,
          height: Math.min(bottom(a.box), bottom(b.box)) - Math.max(a.box.y, b.box.y),
        };
        if (
          page.lines.some(
            (l) =>
              !l.float &&
              !l.furniture &&
              l.text.trim() &&
              xOverlap(l.box, between) > 0 &&
              Math.min(bottom(l.box), bottom(between)) > Math.max(l.box.y, between.y),
          )
        )
          continue;
        for (const l of page.lines) {
          if (l.float === b.id) l.float = a.id;
          if (l.caption === b.id) l.caption = a.id;
        }
        a.box = union([a.box, b.box]);
        a.caption = a.caption ?? b.caption;
        a.text = [a.text, b.text].filter(Boolean).join(" ");
        if (b.chart) a.chart = true;
        regions.splice(regions.indexOf(b), 1);
        again = true;
        break;
      }
    }
  }
  const all = figures();
  // W-1411: every float on the page, as it stood, competes for a hanging label (a table or a
  // grid chart above another chart keeps its own tick labels).
  const before = new Map(regions.map((f) => [f, { ...f.box }]));
  for (const f of all) {
    // A run set a quarter turn keeps its unturned size: across the page it is as wide as its
    // height, and its length runs down the page.
    // W-1411: where its angle is known, the box its glyphs are drawn in (turned about its
    // origin): read upwards, they stand left of the origin, not right.
    // Rotated publishing strips can be close enough to look like axis titles.
    // Require both an artifact tag and alignment with the outer page number.
    const side = page.rotated
      .map((r) => ({ ...turnedBox(r), text: r.text, artifact: r.artifact }))
      .filter((r) => {
        const mid = r.y + r.height / 2;
        const gap = Math.max(r.x - right(f.box), f.box.x - right(r));
        return (
          r.text.trim() !== "" &&
          r.height <= f.box.height &&
          !(
            r.artifact &&
            gap >= 0 &&
            page.lines.some(
              (l) =>
                (l.furniture === "artifact" || l.furniture === "page-number") &&
                /^\d+$/.test(l.text.trim()) &&
                (right(l.box) < 0.15 * page.width || l.box.x > 0.85 * page.width) &&
                (bottom(l.box) < 0.15 * page.height || l.box.y > 0.85 * page.height) &&
                Math.abs(l.box.x + l.box.width / 2 - r.x - r.width / 2) <= B,
            )
          ) &&
          mid > f.box.y &&
          mid < bottom(f.box) &&
          gap <= ROTATED_LABEL_REACH_EM * B
        );
      });
    // Labels drawn as shapes (glyph outlines) beside it, each smaller than a line, likewise.
    const shapes = (page.paths ?? []).filter((q) => {
      const b = q.box;
      const mid = b.y + b.height / 2;
      const gap = Math.max(b.x - right(f.box), f.box.x - right(b));
      return (
        !q.furniture &&
        q.fill &&
        !q.stroke &&
        b.width < 2 * B &&
        b.height < 2 * B &&
        mid > f.box.y &&
        mid < bottom(f.box) &&
        gap > 0 &&
        gap <= ROTATED_LABEL_REACH_EM * B &&
        !page.lines.some((l) => !l.float && xOverlap(l.box, b) > 0 && yOverlap(l.box, b) > 0)
      );
    });
    const titles = axisTitleShapes(page, f, B);
    const hanging = hangingLabels(page, f, before, B);
    if (side.length || shapes.length || titles.length || hanging.length)
      f.box = union([f.box, ...side, ...shapes.map((q) => q.box), ...titles, ...hanging]);
  }
}

/**
 * W-1411: tick labels set at a slant or upright under (or over) a figure's axis: turned runs
 * whose middle lies across the figure, reaching to within ROTATED_LABEL_REACH_EM × B of its
 * bottom (or top) edge or into it, with no text line between, and no other figure on the page
 * nearer. Their boxes, as drawn.
 */
function hangingLabels(
  page: PageLines,
  f: FloatRegion,
  boxes: Map<FloatRegion, Box>,
  B: number,
): Box[] {
  const reach = ROTATED_LABEL_REACH_EM * B;
  const own = boxes.get(f) ?? f.box;
  const gapTo = (g: Box, b: Box) => {
    const mid = b.x + b.width / 2;
    if (mid <= g.x || mid >= right(g)) return Number.POSITIVE_INFINITY;
    if (b.y >= g.y + g.height / 2) return b.y - bottom(g);
    if (bottom(b) <= g.y + g.height / 2) return g.y - bottom(b);
    return Number.POSITIVE_INFINITY;
  };
  const out: Box[] = [];
  for (const r of page.rotated) {
    if (r.angle === undefined || !r.text.trim()) continue;
    const b = turnedBox(r);
    const gap = gapTo(own, b);
    if (gap > reach) continue;
    const under = b.y >= own.y + own.height / 2;
    // Another float nearer takes it; one it hangs under, within reach, before one it sits over
    // (tick labels hang from their axis, and may reach into the top of the chart below).
    const hangsUnder = (g: Box) => b.y >= g.y + g.height / 2;
    const beats = (g: Box) => {
      const d = gapTo(g, b);
      if (d > reach) return false;
      if (hangsUnder(g) !== under) return hangsUnder(g);
      return d < gap;
    };
    if ([...boxes].some(([g, box]) => g !== f && beats(box))) continue;
    const between = under
      ? { x: b.x, y: bottom(own), width: b.width, height: b.y - bottom(own) }
      : { x: b.x, y: bottom(b), width: b.width, height: own.y - bottom(b) };
    const across = (l: Line, box: Box) => xOverlap(l.box, box) > 0 && yOverlap(l.box, box) > 0;
    if (
      page.lines.some(
        (l) =>
          l.float !== f.id &&
          l.text.trim() &&
          (across(l, b) || (between.height > 0 && across(l, between))),
      )
    )
      continue;
    out.push(b);
  }
  return out;
}

/**
 * W-1411: the page box of a run set aside as turned (W-04). Its box is the unturned one at its
 * origin (left end of the baseline), so it is turned about that point by its angle.
 */
export function turnedBox(r: Run): Box {
  if (r.angle === undefined) return { x: r.x, y: r.y, width: r.height, height: r.width };
  const t = (r.angle * Math.PI) / 180;
  const along = { x: Math.cos(t), y: -Math.sin(t) };
  const down = { x: Math.sin(t), y: Math.cos(t) };
  const xs: number[] = [];
  const ys: number[] = [];
  for (const u of [0, r.width])
    for (const v of [r.y - r.baseline, r.y + r.height - r.baseline]) {
      xs.push(r.x + u * along.x + v * down.x);
      ys.push(r.baseline + u * along.y + v * down.y);
    }
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/**
 * W-1411: a figure's axis titles drawn as glyph outlines in a row just under (or over) it: filled
 * shapes smaller than 2 B, across the figure's width, within ROTATED_LABEL_REACH_EM × B of its
 * edge, with no text between. Each word they make (glyphs closer than B) is narrower than
 * AXIS_TITLE_MAX_SHARE of the figure, and nothing more of the kind follows within B beyond
 * them: a caption or paragraph drawn as outlines is not a title.
 */
function axisTitleShapes(page: PageLines, f: FloatRegion, B: number): Box[] {
  const reach = ROTATED_LABEL_REACH_EM * B;
  const small = (q: PathBox) =>
    !q.furniture && q.fill && !q.stroke && q.box.width < 2 * B && q.box.height < 2 * B;
  const textAt = (b: Box) =>
    page.lines.some((l) => l.float !== f.id && xOverlap(l.box, b) > 0 && yOverlap(l.box, b) > 0);
  const out: Box[] = [];
  for (const under of [true, false]) {
    const gapOf = (b: Box) => (under ? b.y - bottom(f.box) : f.box.y - bottom(b));
    const across = (b: Box) => {
      const mid = b.x + b.width / 2;
      return mid > f.box.x && mid < right(f.box);
    };
    const row = (page.paths ?? []).filter(
      (q) => small(q) && across(q.box) && gapOf(q.box) > 0 && gapOf(q.box) <= reach,
    );
    if (!row.length) continue;
    const band = union(row.map((q) => q.box));
    const between = under
      ? { x: f.box.x, y: bottom(f.box), width: f.box.width, height: band.y - bottom(f.box) }
      : { x: f.box.x, y: bottom(band), width: f.box.width, height: f.box.y - bottom(band) };
    if (row.some((q) => textAt(q.box)) || (between.height > 0 && textAt(between))) continue;
    // Nothing more of the kind just beyond the row: outlined text runs on in lines.
    const beyond = (page.paths ?? []).some(
      (q) =>
        small(q) &&
        !row.includes(q) &&
        xOverlap(q.box, f.box) > 0 &&
        (under
          ? q.box.y >= bottom(band) - 0.1 * B && q.box.y < bottom(band) + B
          : bottom(q.box) <= band.y + 0.1 * B && bottom(q.box) > band.y - B),
    );
    if (beyond) continue;
    const sorted = [...row].sort((a, b) => a.box.x - b.box.x);
    let wide = false;
    let start = sorted[0]?.box.x ?? 0;
    let end = start;
    for (const q of sorted) {
      if (q.box.x > end + B) {
        start = q.box.x;
        end = right(q.box);
      } else end = Math.max(end, right(q.box));
      if (end - start > AXIS_TITLE_MAX_SHARE * f.box.width) wide = true;
    }
    if (!wide) out.push(...row.map((q) => q.box));
  }
  return out;
}

/**
 * W-131 (new in fix round): what a float's own text says about it, for the hints written on
 * its picture: the median size of its letters, whether it is a plot (three or more lines of
 * bare numbers), and for a display equation, where it may be split.
 */
function floatHints(f: FloatRegion, page: PageLines): void {
  const mine = page.lines.filter((l) => l.float === f.id && !isOwnNumber(f, l));
  const sizes = mine
    .flatMap((l) => l.runs.filter((r) => /\p{L}|\d/u.test(r.text) && !r.script).map((r) => r.size))
    .sort((a, b) => a - b);
  if (sizes.length)
    f.textPt = Math.round((sizes[Math.floor(sizes.length / 2)] as number) * 10) / 10;
  if (f.kind === "figure" && !f.raster) {
    const numeric = mine.filter((l) =>
      /^[-−+]?\d+([.,]\d+)?%?(\s+[-−+]?\d+([.,]\d+)?%?)*$/u.test(l.text.trim()),
    );
    if (numeric.length >= 3) f.chart = true;
  }
  if (f.kind === "equation") {
    f.breaks = equationBreaks(mine);
    if (f.text.includes("\uFFFD")) {
      const fonts = new Set(mine.flatMap((l) => l.runs.map((r) => r.font)));
      const words = [...fonts].flatMap((id) => page.fonts[id]?.equationWords ?? []);
      const description = repairEquationAlt(f.text, words);
      if (description !== f.text) f.equationDescription = description;
    }
  }
}

/**
 * W-131: the page x of each =, + or − set between terms on an equation's main line (its
 * widest), not inside brackets, a fraction or a script (no other line of it stacked over that
 * point), and not at either end.
 */
export function equationBreaks(lines: Line[]): number[] {
  const main = [...lines].sort((a, b) => b.box.width - a.box.width)[0];
  if (!main) return [];
  const others = lines.filter((l) => l !== main && l.row !== main.row);
  const out: number[] = [];
  // Inside brackets is not between terms ("(I − P)").
  let depth = 0;
  let prev = "(";
  for (const r of [...main.runs].sort((a, b) => a.x - b.x)) {
    const chars = [...r.text];
    chars.forEach((ch, i) => {
      if (/[([{⟨]/u.test(ch)) depth++;
      else if (/[)\]}⟩]/u.test(ch)) depth = Math.max(0, depth - 1);
      // A sign right after another (the minus in "= −1/N") is the term's own, not a break.
      const unary = /[=+−<>≤≥,(]/u.test(prev);
      if (ch.trim()) prev = ch;
      if (r.script || depth > 0 || unary || !/[=+−]/u.test(ch)) return;
      const x = r.x + (r.width * i) / Math.max(1, chars.length);
      if (x - main.box.x < 0.1 * main.box.width || right(main.box) - x < 0.1 * main.box.width)
        return;
      if (others.some((o) => o.box.x < x && right(o.box) > x)) return;
      out.push(Math.round(x * 10) / 10);
    });
  }
  return out;
}

function nearestCaption(box: Box, captions: Caption[], m: FloatMetrics): Caption | undefined {
  const reach = CAPTION_MAX_GAP_LP * m.linePitch + m.bodySize;
  let best: { c: Caption; d: number } | undefined;
  for (const c of captions) {
    if (c.used || (c.band && c.box.y >= bottom(box))) continue;
    if (xOverlap(c.box, box) < 0.3 * Math.min(c.box.width, box.width)) continue;
    const below = c.box.y - bottom(box);
    const above = box.y - bottom(c.box);
    // Figures read their caption below, tables above; either is accepted when close.
    let d = Number.POSITIVE_INFINITY;
    if (below >= -m.bodySize && below <= reach) d = below + (c.kind === "table" ? m.bodySize : 0);
    if (above >= -m.bodySize && above <= reach)
      d = Math.min(d, above + (c.kind === "figure" ? m.bodySize : 0));
    if (centreIn(c.lines[0]?.box ?? c.box, box)) d = 0;
    if (d < (best?.d ?? Number.POSITIVE_INFINITY)) best = { c, d };
  }
  return best?.c;
}

/** Rows of short cells right below (or above) a "Table N" caption. */
function cellTable(
  cap: Caption,
  lines: Line[],
  captionLines: Set<Line>,
  m: FloatMetrics,
): Box | undefined {
  const rowsOf = new Map<number, Line[]>();
  // W-139 (changed in WP-R): the next column's text on the table's rows is not a cell.
  const free = lines.filter((l) => !captionLines.has(l));
  const fs = frames(free, m);
  const beside = columnTextBeside(free, fs, m).lines;
  // W-1265 (new in WP-CR): a row whose two or more pieces each read as prose in their own
  // column, side by side columns, is the text resuming under a table set across them.
  const tabbed = frames(free, m, true);
  const cols = tabbed.filter((f) => tabbed.some((g) => g !== f && xOverlap(f, g) <= 0));
  // Once rows are taken, the columns are in another size than they are (as W-R's text beside a
  // table): a table whose cells are prose in body type, set in the columns' places, goes on.
  const sizeOf = (ls: Line[]) =>
    ls.map((l) => l.size).sort((a, b) => a - b)[ls.length >> 1] ?? m.bodySize;
  const columnProse = (r: Line[], got: Array<{ lines: Line[] }>) =>
    cols.length >= 2 &&
    r.length >= 2 &&
    (!got.length || Math.abs(sizeOf(r) - sizeOf(got.flatMap((g) => g.lines))) > 0.6) &&
    r.every(
      (l) =>
        cols.some((f) => l.box.x >= f.x - m.bodySize && right(l.box) <= right(f) + m.bodySize) &&
        proseInFrame(l, cols, free, m),
    );
  for (const l of lines) {
    if (captionLines.has(l) || beside.has(l)) continue;
    const g = rowsOf.get(l.row) ?? [];
    g.push(l);
    rowsOf.set(l.row, g);
  }
  const rows = [...rowsOf.values()].map((r) => ({ lines: r, box: union(r.map((l) => l.box)) }));
  // A row under the caption, or (WP-E) under the rows taken so far: a table wider than its
  // caption has rows whose only words sit right of the caption's end (a cell's third line).
  const under = (r: (typeof rows)[number], over: Box) =>
    xOverlap(r.box, over) > 0.3 * Math.min(r.box.width, over.width);
  const tryDir = (down: boolean): Box | undefined => {
    const ordered = rows
      .filter((r) => (down ? r.box.y > cap.box.y : bottom(r.box) < bottom(cap.box)))
      .sort((a, b) => (down ? a.box.y - b.box.y : b.box.y - a.box.y));
    const got: typeof rows = [];
    let edge = down ? bottom(cap.box) : cap.box.y;
    let over = cap.box;
    // W-1268 (new in WP-CT): rows taken so far whose two sides run on into the row after them.
    let flowing = 0;
    for (const r of ordered) {
      if (!under(r, cap.box) && !(got.length && under(r, over))) continue;
      const gap = down ? r.box.y - edge : edge - bottom(r.box);
      if (gap > (got.length ? 1.6 : CAPTION_MAX_GAP_LP) * m.linePitch) break;
      // W-1268: two columns of prose in the rows' own size, under or over a table set across
      // them: each side's line runs on into the same side's line in the next row. After
      // COLUMN_FLOW_ROWS such steps in a row the rows are columns, not cells; the walk stops
      // and gives back the rows of the flow. A table of prose cells has a third piece between
      // its columns, or cells that start afresh on each side.
      const prev = got.at(-1);
      if (prev && twoColumnFlow(down ? prev.lines : r.lines, down ? r.lines : prev.lines, cols)) {
        flowing++;
        if (flowing >= COLUMN_FLOW_ROWS) {
          got.splice(got.length - flowing);
          break;
        }
      } else flowing = 0;
      const cells = r.lines.length >= 2;
      const short = r.lines.every((l) => words(l.text) <= 6) && r.box.width < 0.8 * cap.box.width;
      const prose = r.lines.length === 1 && words(r.lines[0]?.text ?? "") >= FLOAT_PROSE_MIN_WORDS;
      // W-1265: a line of small print right by the caption (a units or source note) is the
      // table's head note, however long; prose is body type.
      const note =
        !got.length && r.lines.length === 1 && (r.lines[0]?.size ?? m.bodySize) <= m.bodySize - 0.8;
      if (
        (prose && !note) ||
        columnProse(r.lines, got) ||
        CAPTION_START.test(r.lines[0]?.text.trim() ?? "")
      )
        break;
      if (!cells && !short && !note) break;
      got.push(r);
      if (r.lines.length >= 2) over = union([over, r.box]);
      edge = down ? bottom(r.box) : r.box.y;
    }
    const withCells = got.filter((r) => r.lines.length >= 2).length;
    return withCells >= TABLE_MIN_CELL_ROWS ? union(got.map((r) => r.box)) : undefined;
  };
  return tryDir(true) ?? tryDir(false);
}

/**
 * W-1268 (WP-CT): two rows, one over the other, each one piece in each of two side-by-side
 * column frames (no third piece), and each piece of the upper row runs on into the piece of
 * the lower row in its frame.
 */
function twoColumnFlow(upper: Line[], lower: Line[], cols: Box[]): boolean {
  if (upper.length !== 2 || lower.length !== 2) return false;
  const colOf = (l: Line) =>
    cols.findIndex((f) => l.box.x >= f.x - l.size && right(l.box) <= right(f) + l.size);
  const sides = (r: Line[]) => [...r].sort((a, b) => a.box.x - b.box.x).map(colOf);
  const [ua, ub] = sides(upper);
  const [la, lb] = sides(lower);
  if (ua === undefined || ua < 0 || ub === undefined || ub < 0 || ua === ub) return false;
  if (la !== ua || lb !== ub) return false;
  const [u0, u1] = [...upper].sort((a, b) => a.box.x - b.box.x) as [Line, Line];
  const [l0, l1] = [...lower].sort((a, b) => a.box.x - b.box.x) as [Line, Line];
  return runsOn(u0.text, l0.text) && runsOn(u1.text, l1.text);
}

/**
 * W-139 (changed in WP-R): the text of one column that shares S3 rows with a table set in the
 * column beside it (a paragraph's last line, a heading, on the table's rows by chance). A piece
 * is that column's when the page has columns side by side, the piece lies in one of them while
 * the rest of its row lies wholly outside it, its size is not the size of the rest of the row,
 * and it sits within two line pitches of prose in its own column, or of another such piece
 * (a heading over a paragraph's first line). A table set across the columns keeps one size
 * in its rows and is not touched.
 */
export function columnTextBeside(
  lines: Line[],
  fs: Box[],
  m: FloatMetrics,
): { lines: Set<Line>; cols: Box[] } {
  const out = new Set<Line>();
  const cols = fs.filter((f) => fs.some((g) => g !== f && xOverlap(f, g) <= 0));
  if (cols.length < 2) return { lines: out, cols: [] };
  const B = m.bodySize;
  const colOf = (l: Line) => cols.find((f) => l.box.x >= f.x - B && right(l.box) <= right(f) + B);
  const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1] as number;
  const cand: Line[] = [];
  for (const r of rowsOf(lines)) {
    if (r.length < 2) continue;
    for (const f of new Set(r.map(colOf))) {
      if (!f) continue;
      const mine = r.filter((l) => colOf(l) === f);
      const rest = r.filter((l) => !mine.includes(l));
      if (!rest.length || rest.some((o) => xOverlap(o.box, f) > 0)) continue;
      const a = median(mine.map((l) => l.size));
      const b = median(rest.map((l) => l.size));
      if (Math.abs(a - b) <= 0.6) continue;
      cand.push(...mine);
    }
  }
  if (!cand.length) return { lines: out, cols: [] };
  const reach = 2 * m.linePitch;
  const prose = lines.filter((l) => !cand.includes(l) && proseInFrame(l, fs, lines, m));
  const close = (l: Line, o: Line) =>
    o !== l && colOf(o) === colOf(l) && Math.abs(o.baseline - l.baseline) <= reach;
  for (let changed = true; changed; ) {
    changed = false;
    for (const l of cand) {
      if (out.has(l)) continue;
      if (prose.some((o) => close(l, o)) || [...out].some((o) => close(l, o))) {
        out.add(l);
        changed = true;
      }
    }
  }
  return { lines: out, cols: cols.filter((f) => [...out].some((l) => colOf(l) === f)) };
}

/** S3 rows of the given lines, top to bottom, each row's pieces left to right. */
function rowsOf(lines: Line[]): Line[][] {
  const by = new Map<number, Line[]>();
  for (const l of lines) by.set(l.row, [...(by.get(l.row) ?? []), l]);
  return [...by.values()]
    .map((r) => r.sort((a, b) => a.box.x - b.box.x))
    .sort((a, b) => (a[0] as Line).baseline - (b[0] as Line).baseline);
}

/**
 * A line that reads as prose in its own column (W-114's measure, column by column; WP-T: at
 * any size).
 */
const ownFrames = new WeakMap<Line[], Map<number, Box[]>>();
function proseInFrame(l: Line, fs: Box[], lines: Line[], m: FloatMetrics): boolean {
  const f = frameAt(l.box.x + l.box.width / 2, fs, lines);
  if (proseLines([l], f.right - f.left, m).length > 0) return true;
  // Small print set in columns (references, notes) is prose too, measured against the
  // columns its own size makes.
  // A line that fills its own column (a justified line of a narrow column) is prose at
  // half that many words.
  const n = words(l.text);
  if (n < FLOAT_PROSE_MIN_WORDS / 2 || cellGaps(l) >= 2) return false;
  const bySize = ownFrames.get(lines) ?? new Map<number, Box[]>();
  ownFrames.set(lines, bySize);
  const own = bySize.get(l.size) ?? frames(lines, { ...m, bodySize: l.size });
  bySize.set(l.size, own);
  const g = frameAt(l.box.x + l.box.width / 2, own.length ? own : fs, lines);
  const w = Math.min(f.right - f.left, g.right - g.left);
  return l.box.width >= (n >= FLOAT_PROSE_MIN_WORDS ? 0.6 : 0.85) * w;
}

/** A cell of numbers: digits with only signs, stops, brackets and units around them. */
const NUMERIC_CELL = /^[-+−–±<>=≤≥~*()[\]$€£%.,:/\d\s]*\d[-+−–±<>=≤≥~*()[\]$€£%.,:/\d\s]*$/;
/** An index entry ("Darwin, 12, 45–47"): words, then a list of page numbers. */
const INDEX_ENTRY = /\p{L}.*,\s*\d+(?:\s*[-–]\s*\d+)?\s*$/u;

const PLAIN_CELL = /^[\p{L}\d][\p{L}\p{M}\d\s.'’–-]*$/u;
const SYMBOL_CELL = /^[\p{L}\p{M}][\p{L}\p{M}\p{N}]*$/u;
const FORMULA_CELL = /^[\p{L}\p{M}\p{N}()[\],. +*×/·−–-]+$/u;
const cellLabel = (text: string) => PLAIN_CELL.test(text) && /\p{L}{2}/u.test(text);
const cellFormula = (text: string) =>
  FORMULA_CELL.test(text) && /[\p{N}\p{Script=Greek}]/u.test(text);
const cellTextKey = (text: string) => text.replace(/\s/gu, "");

/** W-1590: look inside S3 lines for a compact grid, then verify it using W-130. */
function compactTables(
  page: PageLines,
  lines: Line[],
  taken: Box[],
  m: FloatMetrics,
): Array<{ box: Box; grid: TableGrid }> {
  const B = m.bodySize;
  const tol = TABLE_ALIGN_TOL * B;
  const rows = rowsOf(lines).map((row) => {
    const cells: LineRun[][] = [];
    const runs = row.flatMap((l) => l.runs.filter((r) => r.text.trim())).sort((a, b) => a.x - b.x);
    let prev: LineRun | undefined;
    for (const run of runs) {
      if (!prev || run.x - right(prev) >= COLUMN_GAP_EM * B) cells.push([]);
      cells.at(-1)?.push(run);
      prev = run;
    }
    return {
      lines: row,
      cells: cells.map((runs) => ({ box: union(runs), text: lineText(runs).trim() })),
    };
  });
  const out: Array<{ box: Box; grid: TableGrid }> = [];
  let i = 0;
  while (i < rows.length) {
    const first = rows[i++];
    if (!first || first.cells.length < TABLE_MIN_ROWS) continue;
    const hasHeading = first.cells.every(({ text }) => cellLabel(text));
    const isValue = (text: string) => NUMERIC_CELL.test(text) || (hasHeading && cellFormula(text));
    const plain = (row: typeof first) =>
      row.cells.every(
        ({ text }) => cellLabel(text) || isValue(text) || (hasHeading && SYMBOL_CELL.test(text)),
      );
    if (!plain(first)) continue;
    const group = [first];
    for (let j = i; j < rows.length; j++) {
      const row = rows[j] as typeof first;
      const last = group.at(-1) as typeof first;
      if (
        (row.lines[0]?.baseline ?? 0) - (last.lines[0]?.baseline ?? 0) > m.linePitch + B ||
        row.cells.length !== first.cells.length ||
        !plain(row) ||
        row.cells.some(({ box }, c) => {
          const col = first.cells[c]?.box as Box;
          return Math.abs(box.x - col.x) > tol && Math.abs(right(box) - right(col)) > tol;
        })
      )
        break;
      group.push(row);
    }
    if (group.length < TABLE_MIN_ROWS) continue;
    i += group.length - 1;
    const tight = group.some((row) =>
      row.cells.some(({ box }, col) => {
        const prev = row.cells[col - 1]?.box;
        return prev && box.x - right(prev) < INLINE_PIECE_GAP_EM * B;
      }),
    );
    if (!hasHeading && !tight && !group.some((row) => row.cells.length > row.lines.length))
      continue;
    const body = hasHeading ? group.slice(1) : group;
    const hasData = first.cells.some((_, c) =>
      body.every((row) => isValue(row.cells[c]?.text ?? "")),
    );
    const hasLabels =
      hasHeading ||
      first.cells.some((_, c) => body.every((row) => cellLabel(row.cells[c]?.text ?? "")));
    if (!hasData || !hasLabels) continue;
    // A headerless ascending page-number column is still a contents-page cue (W-139).
    if (!hasHeading && ascendingRowNumbers(group.map((row) => row.cells.at(-1)?.text ?? "")))
      continue;
    const own = group.flatMap((row) => row.lines);
    const box = union(own.map((l) => l.box));
    if (taken.some((b) => near(b, box, 0))) continue;
    if (
      page.paths?.some((p) => near(p.box, box, 0)) ||
      page.images.some((im) => near(im.box, box, 0))
    )
      continue;
    const gutters: number[] = [];
    type Cell = (typeof first.cells)[number];
    for (let col = 1; col < first.cells.length; col++) {
      const prevRight = Math.max(...group.map(({ cells }) => right((cells[col - 1] as Cell).box)));
      const nextLeft = Math.min(...group.map(({ cells }) => (cells[col] as Cell).box.x));
      if (nextLeft - prevRight >= COLUMN_GAP_EM * B) gutters.push((prevRight + nextLeft) / 2);
    }
    if (gutters.length !== first.cells.length - 1) continue;
    const grid = tableGrid(
      { ...page, lines: own.map((l) => ({ ...l, float: "" })) },
      "",
      box,
      B,
      gutters,
    );
    if (
      grid?.rows.length === group.length &&
      !grid.lead?.length &&
      !grid.notes?.length &&
      grid.rows.every(
        (row, y) =>
          row.length === first.cells.length &&
          row.every(
            (cell, x) =>
              cellTextKey(cell.lines.map((l) => l.text).join("")) ===
              cellTextKey(group[y]?.cells[x]?.text ?? ""),
          ),
      )
    )
      // W-1590: a grid accepted on row labels alone starts with data.
      out.push({ box, grid: hasHeading ? grid : { ...grid, head: 0 } });
  }
  return out;
}

function ascendingRowNumbers(lastColumn: string[]): boolean {
  if (!lastColumn.every((text) => /^\d+$/.test(text))) return false;
  const numbers = lastColumn.map(Number);
  return numbers.every((value, k) => k === 0 || value >= (numbers[k - 1] as number));
}

/**
 * W-139 (new in WP-T): a table with no caption and no rules, found by its geometry: at least
 * TABLE_MIN_ROWS rows in a run of three or more pieces each (S3 splits a row at its tab
 * gaps), none of them prose in its own column, whose edges line up (left or right, within
 * TABLE_ALIGN_TOL em) with edges that half the run's rows share, at least two per row. Rows
 * in between with fewer pieces (a group label, a cell's second line) stay in it when they
 * keep to the columns' extent; the run ends at a gap of more than twice the run's own row
 * pitch. Contents pages (a last column of ascending whole numbers) and index pages (most
 * pieces end in page numbers) are not tables.
 */
function geometricTables(
  lines: Line[],
  taken: Box[],
  m: FloatMetrics,
  captions: Line[] = [],
): Box[] {
  const B = m.bodySize;
  const fs = frames(lines, m);
  const beside = columnTextBeside(lines, fs, m);
  const free = lines.filter(
    (l) => !taken.some((b) => centreIn(l.box, b, 1)) && !beside.lines.has(l),
  );
  // A row wholly in such a column, clear of the run, is that column's text: the run goes on.
  const besideRow = (r: Line[], extent: Box) =>
    r.every(
      (l) =>
        xOverlap(l.box, extent) <= 0 &&
        beside.cols.some((f) => l.box.x >= f.x - B && right(l.box) <= right(f) + B),
    );
  const rows = rowsOf(free);
  const tol = TABLE_ALIGN_TOL * B;
  const cellRow = (r: Line[]) =>
    r.length >= 3 &&
    r.every((l) => !proseInFrame(l, fs, lines, m)) &&
    // Cells stand apart by a tab gap (1.5 em, W-114's cell gap), not the wider word space of a
    // justified line that S3 cut into pieces.
    r.every((l, i) => {
      const p = r[i - 1];
      return !p || l.box.x - right(p.box) >= 1.5 * Math.max(l.size, p.size);
    });
  const out: Box[] = [];
  let i = 0;
  while (i < rows.length) {
    if (!cellRow(rows[i] as Line[])) {
      i++;
      continue;
    }
    // Grow a run from this cell row.
    const run: Line[][] = [rows[i] as Line[]];
    let extent = union((rows[i] as Line[]).map((l) => l.box));
    let j = i + 1;
    let pending: Line[][] = [];
    for (; j < rows.length; j++) {
      const r = rows[j] as Line[];
      if (besideRow(r, extent)) continue;
      const last = (pending.at(-1) ?? run.at(-1)) as Line[];
      const step = (r[0] as Line).baseline - (last[0] as Line).baseline;
      const pitch = Math.max(...r.map((l) => l.size), ...last.map((l) => l.size));
      if (step > 2.5 * pitch) break;
      const lb = (last[0] as Line).baseline;
      const nb = (r[0] as Line).baseline;
      if (captions.some((l) => l.baseline > lb && l.baseline < nb)) break;
      if (cellRow(r)) {
        run.push(...pending, r);
        pending = [];
        extent = union([extent, ...r.map((l) => l.box)]);
        continue;
      }
      const inside = r.every(
        (l) => l.box.x >= extent.x - tol && right(l.box) <= right(extent) + tol,
      );
      if (!inside || r.some((l) => proseInFrame(l, fs, lines, m))) break;
      if (r.some((l) => CAPTION_START.test(l.text.trim()))) break;
      pending.push(r);
    }
    const cells = run.filter(cellRow);
    i = Math.max(j - pending.length, i + 1);
    if (cells.length < TABLE_MIN_ROWS) continue;
    // Column edges: left and right edges that half the cell rows share.
    const edges: number[] = cells.flatMap((r) => r.flatMap((l) => [l.box.x, right(l.box)]));
    const shared = (e: number) =>
      cells.filter((r) =>
        r.some((l) => Math.abs(l.box.x - e) <= tol || Math.abs(right(l.box) - e) <= tol),
      ).length >= Math.max(TABLE_MIN_ROWS, 0.5 * cells.length);
    const stops = edges.filter(shared);
    const aligned = cells.filter(
      (r) =>
        r.filter((l) =>
          stops.some((e) => Math.abs(l.box.x - e) <= tol || Math.abs(right(l.box) - e) <= tol),
        ).length >= 2,
    );
    if (aligned.length < TABLE_MIN_ROWS) continue;
    // (Changed in WP-T3.) Rows of a page's running columns: the row just above or below the
    // run, at the text's own pitch, holds full lines of words in two or more of the run's
    // columns (three columns of text the table test took on a few rows where no piece ran long
    // enough for the prose test).
    const first = run[0] as Line[];
    const lastRow = run.at(-1) as Line[];
    const runningOn = (r: Line[] | undefined, edge: Line[]) => {
      if (!r) return false;
      const size = Math.max(...edge.map((l) => l.size));
      if (Math.abs((r[0] as Line).baseline - (edge[0] as Line).baseline) > 1.5 * size) return false;
      // A column's measure: the widest piece of the run that starts at the line's left.
      const measure = (l: Line) =>
        Math.max(
          0,
          ...run
            .flat()
            .filter((k) => Math.abs(k.box.x - l.box.x) <= tol)
            .map((k) => k.box.width),
        );
      return (
        r.filter(
          (l) =>
            words(l.text) >= FLOAT_PROSE_MIN_WORDS / 2 &&
            measure(l) > 0 &&
            l.box.width >= 0.85 * measure(l),
        ).length >= 2
      );
    };
    const above = rows[rows.indexOf(first) - 1];
    const below = rows[rows.indexOf(lastRow) + 1];
    if (runningOn(above, first) || runningOn(below, lastRow)) continue;
    const all = run.flat();
    // An index page's columns: most pieces end in page numbers.
    if (all.filter((l) => INDEX_ENTRY.test(l.text.trim())).length > 0.5 * all.length) continue;
    // A contents page: the last pieces are whole numbers that go up.
    if (ascendingRowNumbers(cells.map((r) => (r.at(-1) as Line).text.trim()))) continue;
    const box = union(all.map((l) => l.box));
    // Rows reaching into a float already found (its unfound rows, or a table beside it) are
    // that float's to take in (W-140), never a second table merged into it.
    if (taken.some((b) => near(b, box, -1))) continue;
    out.push(box);
  }
  return out;
}

/** W-240: a cell starts after a blank this many times its column's own line step. */
const WRAP_START_STEP = 1.3;
/** W-240: at least this share of the rows between the first and last cell-start rows are short of cells. */
const WRAP_SHORT_ROW_SHARE = 0.25;

/**
 * W-240 (new in WP-G2): a table of wrapped cells with no rules and no caption. W-139's prose
 * test turns down its pieces (each cell's lines fill its column like a column of text), so it
 * is found by how its rows start instead: a run of S3 rows under a first row of three or more
 * pieces (a tab gap apart), whose lines keep to those pieces' columns (none crosses a column's
 * left edge unless a run of it starts there), in which at least TABLE_MIN_ROWS rows start a
 * cell in three or more columns at once. A piece starts a cell when its column has no line
 * just above it: the step from the line above is WRAP_START_STEP times the column's own step,
 * or the line above hangs an em right of it (an id column's wrapped lines). Columns of text
 * start a paragraph in three columns on one baseline only by chance; a table's rows do so on
 * every row. Its cells wrap to different depths, so WRAP_SHORT_ROW_SHARE of the rows in
 * between hold fewer pieces than the first row. A run ends at a blank of more than 2.5 line
 * steps, a line across a column edge, a caption, or a line of another size.
 */
export function wrappedTables(
  lines: Line[],
  taken: Box[],
  m: FloatMetrics,
  captions: Line[] = [],
): Box[] {
  const B = m.bodySize;
  const tol = TABLE_ALIGN_TOL * B;
  const free = lines.filter((l) => !taken.some((b) => centreIn(l.box, b, 1)));
  const rows = rowsOf(free);
  const spaced = (r: Line[]) =>
    r.length >= 3 &&
    r.every((l, i) => {
      const p = r[i - 1];
      return !p || l.box.x - right(p.box) >= 1.5 * Math.max(l.size, p.size);
    });
  const out: Box[] = [];
  let i = 0;
  while (i < rows.length) {
    const head = rows[i] as Line[];
    if (!spaced(head)) {
      i++;
      continue;
    }
    const size = Math.max(...head.map((l) => l.size));
    const edges = head.map((l) => l.box.x);
    const colOf = (x: number) => {
      let k = -1;
      for (let e = 0; e < edges.length; e++) if (x >= (edges[e] as number) - tol) k = e;
      return k;
    };
    const run: Line[][] = [head];
    let j = i + 1;
    for (; j < rows.length; j++) {
      const r = rows[j] as Line[];
      const prev = run.at(-1) as Line[];
      if ((r[0] as Line).baseline - (prev[0] as Line).baseline > 2.5 * size * 1.2) break;
      const lb = (prev[0] as Line).baseline;
      const nb = (r[0] as Line).baseline;
      if (captions.some((l) => l.baseline > lb && l.baseline < nb)) break;
      const fits = r.every(
        (l) =>
          Math.abs(l.size - size) <= 0.6 &&
          l.box.x >= (edges[0] as number) - tol &&
          !CAPTION_START.test(l.text.trim()) &&
          edges.every(
            (e, k) =>
              k === 0 ||
              !(l.box.x < e - tol && right(l.box) > e + tol) ||
              l.runs.some((u) => Math.abs(u.x - e) <= tol),
          ),
      );
      if (!fits) break;
      run.push(r);
    }
    // Each column's lines, top to bottom (a line goes to the column it starts in).
    const cols = edges.map(() => [] as Line[]);
    for (const l of run.flat()) cols[colOf(l.box.x)]?.push(l);
    const ownStep = cols.map((c) => {
      const steps = c
        .slice(1)
        .map((l, k) => l.baseline - (c[k] as Line).baseline)
        .filter((s) => s > 0.5 * size);
      return steps.length ? Math.min(...steps) : Infinity;
    });
    const startsCell = (l: Line) => {
      const k = colOf(l.box.x);
      const c = cols[k] as Line[];
      const above = c[c.indexOf(l) - 1];
      if (!above) return true;
      if (Math.abs(l.box.x - (edges[k] as number)) > tol) return false;
      return (
        l.baseline - above.baseline >= WRAP_START_STEP * (ownStep[k] as number) ||
        above.box.x >= l.box.x + l.size
      );
    };
    const starts = run.filter(
      (r) => new Set(r.filter(startsCell).map((l) => colOf(l.box.x))).size >= 3,
    );
    const first = run.indexOf(starts[0] as Line[]);
    const last = run.indexOf(starts.at(-1) as Line[]);
    const between = run.slice(first, last + 1);
    const short = between.filter((r) => r.length < head.length).length;
    const all = run.flat();
    const ok =
      starts.length >= TABLE_MIN_ROWS &&
      short >= WRAP_SHORT_ROW_SHARE * between.length &&
      // Not an index page's columns (pieces ending in page numbers).
      all.filter((l) => INDEX_ENTRY.test(l.text.trim())).length <= 0.5 * all.length;
    if (!ok) {
      i++;
      continue;
    }
    const box = union(all.map((l) => l.box));
    i = j;
    if (taken.some((b) => near(b, box, -1))) continue;
    out.push(box);
  }
  return out;
}

/**
 * W-140 (new in WP-T): a table region found from a caption, its rules or its geometry takes in
 * the rest of its rows: the pieces on an S3 row it holds a piece of (a row of numbers S3 kept
 * as one line, its centre outside a box that held only the row labels), and the rows that go
 * on just above or below it (within twice the table's own row pitch), within the extent of the
 * table and its caption, that are not prose in their own column and do not start a caption. A
 * row of one piece (a group label, a footnote) is taken only when a row of two or more follows.
 */
function growTable(c: Candidate, lines: Line[], captionLines: Set<Line>, m: FloatMetrics): void {
  const B = m.bodySize;
  const fs = frames(lines, m);
  const span = union([c.box, ...(c.caption ? [c.caption.column ?? c.caption.box] : [])]);
  // A header wider than its column's cells ("p-value" over "ns") still sits over the table.
  const within = (l: Line) => {
    const cx = l.box.x + l.box.width / 2;
    return (
      cx >= span.x - 2 * B &&
      cx <= right(span) + 2 * B &&
      l.box.x >= span.x - 3 * B &&
      right(l.box) <= right(span) + 3 * B
    );
  };
  const free = lines.filter((l) => !captionLines.has(l));
  const inBox = (l: Line) => centreIn(l.box, c.box, 1);
  const rows = rowsOf(free);
  const held = new Set(free.filter(inBox).map((l) => l.row));
  // (Changed in WP-T3.) Under its "Table N" caption, a box drawn round the header row alone
  // (between a top and a mid rule) is the table's start too.
  if (held.size < (c.caption ? 1 : TABLE_MIN_CELL_ROWS)) return;
  const mine = rows.filter((r) => held.has((r[0] as Line).row));
  const mates = mine.flat().filter((l) => {
    const cx = l.box.x + l.box.width / 2;
    return !inBox(l) && cx >= span.x && cx <= right(span) && !proseInFrame(l, fs, lines, m);
  });
  let box = union([c.box, ...mates.map((l) => l.box)]);
  const steps = mine
    .slice(1)
    .map((r, k) => (r[0] as Line).baseline - ((mine[k] as Line[])[0] as Line).baseline);
  const pitch = steps.length
    ? (steps.sort((a, b) => a - b)[steps.length >> 1] as number)
    : m.linePitch;
  const reach = 2 * Math.max(pitch, m.linePitch);
  const tol = TABLE_ALIGN_TOL * B;
  for (const dir of [1, -1]) {
    const order = dir > 0 ? rows : [...rows].reverse();
    let edge =
      dir > 0
        ? Math.max(...mine.flat().map((l) => l.baseline))
        : Math.min(...mine.flat().map((l) => l.baseline));
    const pending: Line[][] = [];
    // The cell edges of the rows held so far (W-140's row test, changed in WP-T3).
    const edgesOf = (ls: Line[]) => ls.flatMap(cellsOf).map((c) => [c.x0, c.x1] as const);
    const edges = edgesOf(mine.flat());
    for (const r of order) {
      const base = (r[0] as Line).baseline;
      if (dir > 0 ? base <= edge : base >= edge) continue;
      if (held.has((r[0] as Line).row)) continue;
      if (Math.abs(base - edge) > reach) break;
      // Never across another caption (the next table's).
      if (
        [...captionLines].some(
          (l) =>
            l.baseline > Math.min(edge, base) &&
            l.baseline < Math.max(edge, base) &&
            xOverlap(l.box, span) > 0,
        )
      )
        break;
      // Not past its own caption.
      if (
        c.caption &&
        (dir > 0
          ? base > c.caption.box.y && c.caption.box.y > c.box.y
          : base < bottom(c.caption.box) && c.caption.box.y < c.box.y)
      ) {
        // What lies between a table and its caption is the table's (a header line).
        box = union([box, ...pending.flat().map((l) => l.box)]);
        break;
      }
      // (Changed in WP-T3.) A row whose cells (split at tab gaps) are at least three, and half,
      // short and lined up with the table's own cells, is a table row: a wide cell (a
      // description) may fill a column like a line of prose.
      const cs = r.flatMap(cellsOf);
      const lined = (c: Cell) =>
        c.words <= TABLE_CELL_MAX_WORDS &&
        edges.some(([x0, x1]) => Math.abs(x0 - c.x0) <= tol || Math.abs(x1 - c.x1) <= tol);
      const n = cs.filter(lined).length;
      const cells = n >= 3 && 2 * n >= cs.length;
      // W-140: above a centred table title, two full lines in established text columns
      // can each be one whitespace-delimited "word". Keep the title and its small unit
      // line, but leave the two columns in reading order for S6.
      if (
        dir < 0 &&
        !cells &&
        r.length === 2 &&
        pending.length &&
        pending.length <= TABLE_PREFIX_LINES
      ) {
        const title = pending.at(-1)?.[0];
        const inColumn = (l: Line) =>
          Math.abs(l.size - B) < COLUMN_SIZE_TOL_PT &&
          [...l.text].filter((ch) => CJK_CHAR.test(ch)).length >= FLOAT_PROSE_MIN_WORDS &&
          fs.some(
            (f) =>
              f.y < l.box.y &&
              Math.abs(l.box.x - f.x) < B &&
              Math.abs(right(l.box) - right(f)) < COLUMN_END_TOL_EM * B,
          );
        if (
          title &&
          Math.abs(title.box.x + title.box.width / 2 - (span.x + span.width / 2)) < B &&
          pending.flat().every((l) => l === title || l.size < B) &&
          right((r[0] as Line).box) < (r[1] as Line).box.x &&
          r.every(inColumn)
        ) {
          box = union([box, ...pending.flat().map((l) => l.box)]);
          break;
        }
      }
      const ok =
        r.every(within) &&
        (cells || !r.some((l) => proseInFrame(l, fs, lines, m))) &&
        !r.some((l) => CAPTION_START.test(l.text.trim()));
      if (!ok) break;
      edge = base;
      edges.push(...edgesOf(r));
      if (r.length < 2) {
        pending.push(r);
        continue;
      }
      box = union([box, ...pending.flat().map((l) => l.box), ...r.map((l) => l.box)]);
      pending.length = 0;
    }
    if (c.caption && (dir > 0 ? c.caption.box.y > c.box.y : c.caption.box.y < c.box.y))
      box = union([box, ...pending.flat().map((l) => l.box)]);
  }
  c.box = box;
}

function merge(cands: Candidate[], lines: Line[] = [], m?: FloatMetrics) {
  const rank = { table: 3, algorithm: 3, figure: 2, equation: 1 } as const;
  // W-1165 (new in WP-BH): two figures that only overlap at an edge (photos set corner to
  // corner across a spread) stay apart when running text lies between them: two prose lines
  // or more (body size, FLOAT_PROSE_MIN_WORDS words or more) in the box of both and in
  // neither. As one, their picture held the columns of text around them.
  const apart = (a: Candidate, b: Candidate) => {
    if (!m || a.kind !== "figure" || b.kind !== "figure") return false;
    const u = union([a.box, b.box]);
    return (
      lines.filter(
        (l) =>
          centreIn(l.box, u) &&
          !centreIn(l.box, a.box) &&
          !centreIn(l.box, b.box) &&
          Math.abs(l.size - m.bodySize) < 0.8 &&
          words(l.text) >= FLOAT_PROSE_MIN_WORDS &&
          cellGaps(l) < 2,
      ).length >= 2
    );
  };
  for (let changed = true; changed; ) {
    changed = false;
    outer: for (let i = 0; i < cands.length; i++)
      for (let j = i + 1; j < cands.length; j++) {
        const a = cands[i] as Candidate;
        const b = cands[j] as Candidate;
        if (!near(a.box, b.box, -1)) continue;
        if (apart(a, b)) continue;
        // WP-E: a table only guessed from its rules takes in an uncaptioned figure on the terms
        // step 2 widens a rule stack by: the figure lies mostly over it. An encyclopedia infobox's
        // ruled rows met a cluster reaching across the page by the link underlines in the prose.
        const [t, f] = a.kind === "table" ? [a, b] : [b, a];
        if (
          t.kind === "table" &&
          t.guessed &&
          f.kind === "figure" &&
          !f.caption &&
          xOverlap(t.box, f.box) <= 0.5 * f.box.width
        )
          continue;
        // W-139 (new in WP-T): a table found by geometry alone over a figure is the figure's
        // labels (axis ticks in rows): the figure stays a figure.
        const geo = (x: Candidate, y: Candidate) => x.geometric && y.kind === "figure";
        const keep = geo(a, b) ? b : geo(b, a) ? a : rank[a.kind] >= rank[b.kind] ? a : b;
        const cap = a.caption ?? b.caption;
        cands[i] = {
          ...keep,
          box: union([a.box, b.box]),
          caption: cap,
          drawn: a.drawn || b.drawn,
          raster: a.raster || b.raster,
        };
        if (cap && !keep.caption) cands[i] = { ...(cands[i] as Candidate), kind: cap.kind };
        cands.splice(j, 1);
        changed = true;
        break outer;
      }
  }
}

/**
 * W-114 over the book: metrics first, then every page. Also recounts W-92's maths-heavy pages
 * with the display equations (now pictures) left out (changed in paper round), counting only
 * maths outside sentences (changed in WP-Q).
 */
export function detectFloats(
  pages: PageLines[],
  options: {
    render: boolean;
    repeated?: Record<number, string[]>;
    /** W-1230: pages laid out as a screenplay hold no floats. */
    skip?: Set<number>;
  },
): FloatsResult {
  const m = floatMetrics(pages);
  let grid: ColumnGrid | undefined;
  m.grid = () => {
    grid ??= columnGrid(pages);
    return grid;
  };
  const floats: FloatRegion[] = [];
  const rules: Record<string, number> = {};
  let mathPages = 0;
  let textPages = 0;
  let strayAll = 0;
  let charsAll = 0;
  // W-862 (new in WP-AQ): header and footer rules are no part of a figure.
  if (options.render) {
    const marked = markRepeatedRules(pages);
    if (marked) rules["W-862"] = marked;
  }
  const choices: PanelChoice[] = [];
  const found = new Map<PageLines, FloatRegion[]>();
  for (const page of pages) {
    // W-2076: for `opensSentence`, and for the links on such a line (S18).
    if (Object.values(page.fonts).some((f) => f.readHyphens))
      for (const l of page.lines)
        if (l.runs.some((r) => r.text.includes("-") && page.fonts[r.font]?.readHyphens))
          l.readHyphen = true;
    if (options.render && !options.skip?.has(page.index)) {
      try {
        const { regions, choice } = floatsUncut(
          page,
          m,
          new Set(options.repeated?.[page.index] ?? []),
        );
        found.set(page, regions);
        if (choice) choices.push(choice);
      } catch {
        page.floats = [];
      }
    }
  }
  for (const [page, regions] of settlePanels(pages, choices)) found.set(page, regions);
  for (const page of pages) {
    floats.push(...(found.get(page) ?? []));
    // W-05 (changed in WP-K2): the Artifact sentences S5 held as furniture that no float took,
    // nor sits inside, are the page's text.
    for (const l of page.lines)
      if (
        l.artifactSentence &&
        l.furniture === "artifact" &&
        !(page.floats ?? []).some((f) => centreIn(l.box, f.box))
      ) {
        l.furniture = undefined;
        l.furnitureRule = undefined;
      }
    // W-261 (WP-I): a short caption beside the text is tied to its picture.
    const sides = sideCaptions(page);
    if (sides) rules["W-261"] = (rules["W-261"] ?? 0) + sides;
    const body = page.lines.filter((l) => !l.furniture);
    const chars = body.reduce((n, l) => n + nonSpace(l.text), 0);
    if (page.triage.kind !== "text" || chars === 0) continue;
    textPages++;
    const stray = pageStrayMath(page, m);
    strayAll += stray;
    charsAll += chars;
    if (stray / chars > MATH_CHAR_PAGE_FRACTION) mathPages++;
  }
  for (const f of floats) {
    const k = f.kind === "equation" ? "W-92" : "W-114";
    rules[k] = (rules[k] ?? 0) + 1;
  }
  return {
    pages,
    floats,
    mathPages,
    textPages,
    strayShare: charsAll ? strayAll / charsAll : 0,
    rules,
  };
}

/** W-92 (WP-Q): a word of prose: letters only, two or more, trailing punctuation allowed. */
const PROSE_WORD = /^\p{L}{2,}[.,;:!?…)\]’”"']*$/u;

/**
 * W-92 (changed in WP-Q): the maths characters of a body line that is not a sentence, for the
 * maths-heavy page count once display equations are pictures. A line is a sentence when its
 * text-font runs (not maths fonts) hold at least two prose words: its inline maths reads well
 * enough as text, with scripts kept (S11). A line without them is maths left standing alone:
 * a display, or a piece of one (a sum's limits, an integral's bounds), the crop path missed.
 * W-03's strict signals are counted, as before.
 */
export function strayMathChars(line: Line, fonts: PageLines["fonts"]): number {
  const math = mathChars(line, fonts, true);
  if (!math) return 0;
  let prose = 0;
  for (const r of line.runs) {
    if (isMathRun(r, fonts)) continue;
    for (const w of r.text.split(/\s+/)) if (PROSE_WORD.test(w) && ++prose >= 2) return 0;
  }
  return math;
}

/**
 * W-92 (changed in WP-M): a page's stray maths characters (strayMathChars), leaving out lines
 * that run on in a paragraph. A line runs on when it fills its column frame, left edge within
 * RUN_ON_LEFT_EM and right edge within RUN_ON_RIGHT_EM of the frame's, and the body line just
 * above or below it in its column (within RUN_ON_PITCH_LP line pitches) is a sentence that
 * starts at the frame's left too. Such a line is inline
 * maths set in the flow of a justified paragraph ("space U = Hk(T3, R), Y0 = φ(·), …"), which
 * reads as text; a display stands apart, centred or indented, with space around it.
 */
export function pageStrayMath(page: PageLines, m: FloatMetrics): number {
  const body = page.lines.filter((l) => !l.furniture).sort((a, b) => a.baseline - b.baseline);
  const fs = frames(body, m);
  const B = m.bodySize;
  const stray = body.map((l) => strayMathChars(l, page.fonts));
  const sentence = (l: Line, i: number) => stray[i] === 0 && proseWords(l, page.fonts) >= 2;
  // W-180 (WP-P): a piece drawn inside a sentence's row (an accent or script of inline maths,
  // "b" over θ, set as a line of its own) is part of that sentence: its box meets the
  // sentence's box in height, and it lies on the sentence's span or within
  // INLINE_PIECE_GAP_EM of it, in the same column frame.
  const inSentenceRow = (l: Line, i: number) => {
    const fl = frameAt(l.box.x + l.box.width / 2, fs, body);
    return body.some((o, j) => {
      if (j === i || !sentence(o, j)) return false;
      const dy = Math.min(bottom(l.box), bottom(o.box)) - Math.max(l.box.y, o.box.y);
      if (dy <= 0) return false;
      const gap = Math.max(o.box.x - right(l.box), l.box.x - right(o.box));
      if (gap > INLINE_PIECE_GAP_EM * B) return false;
      const fo = frameAt(o.box.x + o.box.width / 2, fs, body);
      return Math.abs(fo.left - fl.left) < B && Math.abs(fo.right - fl.right) < B;
    });
  };
  let n = 0;
  for (const [i, l] of body.entries()) {
    const s = stray[i] ?? 0;
    if (!s) continue;
    const f = fs.find(
      (f) =>
        Math.abs(l.box.x - f.x) <= RUN_ON_LEFT_EM * B &&
        Math.abs(right(l.box) - right(f)) <= RUN_ON_RIGHT_EM * B,
    );
    // The sentence is set in the same frame: it starts at the frame's left (or its indent).
    const near = (j: number) => {
      const o = body[j];
      return (
        o !== undefined &&
        f !== undefined &&
        Math.abs(o.box.x - f.x) <= RUN_ON_LEFT_EM * B &&
        sentence(o, j)
      );
    };
    const inCol = (j: number, step: number) => {
      // The nearest body line above or below in the same column (two-column rows interleave).
      for (let k = j + step; k >= 0 && k < body.length; k += step) {
        const o = body[k] as Line;
        if (Math.abs(o.baseline - l.baseline) > RUN_ON_PITCH_LP * m.linePitch) return -1;
        if (xOverlap(o.box, l.box) > 0) return k;
      }
      return -1;
    };
    if (f && (near(inCol(i, -1)) || near(inCol(i, 1)))) continue;
    if (inSentenceRow(l, i)) continue;
    n += s;
  }
  return n;
}

function proseWords(line: Line, fonts: PageLines["fonts"]): number {
  let prose = 0;
  for (const r of line.runs) {
    if (isMathRun(r, fonts)) continue;
    for (const w of r.text.split(/\s+/)) if (PROSE_WORD.test(w)) prose++;
  }
  return prose;
}

// ---------------------------------------------------------------------------------------------
// S16 placement (W-114, W-81, W-92): each region becomes a picture in the stream.

export interface PlaceFloatsInput {
  blocks: Block[];
  floats: FloatRegion[];
  render?: PageRenderer;
  /** B, for widths in em. */
  bodySize: number;
  /** W-2115: the book's type, to style a panel's label as the text is. */
  stats?: BookStats;
  /** The width of the column holding a box (W-80). */
  columnWidth: (pageIndex: number, box: Box) => number;
  /** W-1283: true once the time cap is passed; the stage then stops (`stopped`). */
  overTime?: () => boolean;
}

export interface PlaceFloatsResult {
  blocks: Block[];
  /** W-2168: headings that were a caption's title and went into it: no contents entries. */
  captionTitles?: string[];
  images: Record<string, EpubImage>;
  placed: number;
  captions: number;
  /** W-1283: the stage stopped at the time cap before it had drawn every float. */
  stopped?: boolean;
  /** Bytes of the pictures, for the report. */
  bytes: number;
  warnings: string[];
}

export function padBox(b: Box, by = FLOAT_PAD_PT): Box {
  return { x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by };
}

/** Raw images inside a float are part of its picture; S16 does not place them again. */
export function outsideFloats<T extends { box: Box }>(
  images: T[],
  floats: FloatRegion[] | undefined,
): T[] {
  if (!floats?.length) return images;
  return images.filter((im) => !floats.some((f) => centreIn(im.box, padBox(f.box, 2))));
}

/** W-1831: the raw images inside a table written as cells that neither it nor what follows shows. */
export function unshownInTables(
  images: Array<{ id: string; box: Box }>,
  floats: FloatRegion[] | undefined,
): string[] {
  const inside = (im: { box: Box }, f: FloatRegion) => centreIn(im.box, padBox(f.box, 2));
  return images
    .filter((im) => {
      const own = (floats ?? []).filter((f) => inside(im, f));
      return (
        own.length > 0 &&
        own.every(({ grid }) => {
          if (!grid) return false;
          const shown = [
            ...(grid.after ?? []),
            ...grid.rows.flatMap((r) => r.flatMap((c) => c.photos ?? [])),
          ];
          return !shown.some((b) => centreIn(im.box, b));
        })
      );
    })
    .map((im) => im.id);
}

/** W-943: a verse block's rows as one paragraph, a space between rows. */
function verseAsParagraph(v: VerseBlock): ParagraphBlock {
  // Its page markers go in as inlines, where the caption's markers are looked for.
  const markers = (v.pageMarkers ?? []).map(
    (m): Inline => ({ kind: "page", pageIndex: m.pageIndex, label: m.label }) as Inline,
  );
  const content = v.rows.flatMap((r, k): Inline[] =>
    k ? [{ kind: "text", text: " " } as Inline, ...r] : r,
  );
  return {
    kind: "paragraph",
    id: v.id,
    pageIndex: v.pageIndex,
    box: v.box,
    lines: v.lines,
    content: [...markers, ...content],
  };
}

/**
 * W-1440: the panel labels set just under a figure: lines that open with "(a)", within the
 * figure's width, starting within CAPTION_MAX_GAP_LP line pitches of its foot, each within that
 * reach of the one above (a second row of labels).
 */
function panelLabelsUnder(
  box: Box,
  lines: Line[],
  captionLines: Set<Line>,
  m: FloatMetrics,
): Line[] {
  const reach = CAPTION_MAX_GAP_LP * m.linePitch;
  const out: Line[] = [];
  let foot = bottom(box);
  const sorted = lines
    .filter(
      (l) =>
        !captionLines.has(l) &&
        PANEL_LABEL.test(l.text) &&
        l.size <= m.bodySize + 0.5 &&
        xOverlap(l.box, box) > 0.5 * l.box.width,
    )
    .sort((a, b) => a.box.y - b.box.y);
  for (const l of sorted) {
    if (l.box.y < foot - 1) continue;
    if (l.box.y - foot > reach) break;
    out.push(l);
    foot = Math.max(foot, bottom(l.box));
  }
  return out;
}

/** W-1337: a short block under a float and above its caption's first line, across the float. */
export function panelLabel(b: Block, f: FloatRegion, captionTop: number): boolean {
  if (b.kind !== "paragraph" && b.kind !== "list") return false;
  if (b.kind === "list" && b.items.some((it) => it.children)) return false;
  if (b.pageIndex !== f.pageIndex || !b.box || (b.lines?.length ?? 0) > PANEL_LABEL_LINES)
    return false;
  const mid = b.box.y + b.box.height / 2;
  return (
    mid > f.box.y &&
    bottom(b.box) <= captionTop + 1 &&
    b.box.x >= f.box.x - 1 &&
    right(b.box) <= right(f.box) + 1
  );
}

function blockHoldsLine(b: Block, line: Line): boolean {
  // WP-E: each line's own page is checked, not the block's first page: a paragraph that
  // turned a page holds the next page's caption too.
  return b.lines?.some((l) => sameLine(l, line)) ?? false;
}

/** The same line, or S9's line built from the same row start (W-81). */
function sameLine(l: Line, line: Line): boolean {
  return (
    l === line ||
    (l.pageIndex === line.pageIndex &&
      Math.abs(l.box.y - line.box.y) < 0.5 &&
      Math.abs(l.box.x - line.box.x) < 0.5)
  );
}

/** The top of a line's box, or of its type where a maths font's box reaches far over it. */
const typeTop = (l: Line) => Math.max(l.box.y, l.baseline - 1.2 * l.size);

/** Column-aware W-80: before the first block of the page, in the float's column, below its top. */
export function insertAt(blocks: Block[], f: FloatRegion): number {
  // W-80 (changed in round A): a short line left of a centred equation ("and", "where"),
  // narrower than its gap to it, is in its column too when no column starts between them; by its box alone it was in none, and the
  // equations under it went to the page's end.
  // W-1336 (WP-DQ): a gap, a centred line or a lone line at a start no other block shares (a
  // display row S9 kept as text) starts no column.
  const starters = blocks.filter(
    (b) =>
      b.pageIndex === f.pageIndex &&
      b.box &&
      b.kind !== "note" &&
      b.kind !== "figure" &&
      b.kind !== "scene-gap" &&
      !(b.kind === "paragraph" && b.align === "center"),
  );
  const starts = starters
    .filter(
      (b) =>
        (b.lines?.length ?? 2) > 1 ||
        starters.some(
          (o) => o !== b && Math.abs((o.box as Box).x - (b.box as Box).x) <= COLUMN_START_TOL,
        ),
    )
    .map((b) => (b.box as Box).x);
  const inColumn = (b: Block) =>
    b.pageIndex === f.pageIndex &&
    b.kind !== "note" &&
    b.box !== undefined &&
    (xOverlap(b.box, f.box) > 0 ||
      (right(b.box) <= f.box.x &&
        // Short: narrower than its gap to the float; prose beside a float is not.
        // W-80 (changed in WP-Q): nor is a line wholly above or below it ("Then for all α > 0,"
        // under a centred display, ending left of it): it was in no column, so the display
        // went after it and the next paragraph, out of the sentence it belongs to.
        (b.box.width < f.box.x - right(b.box) ||
          // W-1674: a diagram already on this row comes before the stencil to its right.
          (f.stencil && b.kind === "figure" && b.float === "figure" && b.box.y <= f.box.y) ||
          b.box.y >= bottom(f.box) ||
          bottom(b.box) <= f.box.y) &&
        // W-1868: a column that starts where the float starts, within COLUMN_START_TOL (a
        // display flush with its column, its ink a hair left of the column's text), lies between.
        !starts.some((x) => x > right(b.box as Box) && x <= f.box.x + COLUMN_START_TOL)));
  // W-80 (changed in round A): a paragraph that turns the column (W-49) is measured by its lines
  // in the float's column, not its box: the box reached the next column's top, so an equation
  // under the turn's first half was read as above the paragraph and went to the page's end.
  const topIn = (b: Block): number => {
    // The block's lines on the page, cut where the reading goes back up (a column turn); the
    // part read in the float's column is the one that starts furthest right at or left of it.
    const parts: Line[][] = [];
    for (const l of b.lines ?? []) {
      if (l.pageIndex !== f.pageIndex) continue;
      const last = parts.at(-1)?.at(-1);
      if (!last || l.box.y < last.box.y - 1) parts.push([l]);
      else parts.at(-1)?.push(l);
    }
    if (parts.length < 2) {
      const lines = f.rowsTop === undefined ? [] : (parts[0] ?? []);
      return Math.max((b.box as Box).y, lines.length ? Math.min(...lines.map(typeTop)) : 0);
    }
    const left = (ls: Line[]) => Math.min(...ls.map((l) => l.box.x));
    const own = parts.filter((ls) => left(ls) <= f.box.x + 1).sort((a, c) => left(c) - left(a))[0];
    return own ? Math.min(...own.map((l) => l.box.y)) : (b.box as Box).y;
  };
  const below = blocks.findIndex((b) => inColumn(b) && topIn(b) > (f.rowsTop ?? f.box.y));
  if (below >= 0) {
    // A block on the same page that starts higher in an earlier column comes first already.
    return below;
  }
  // W-80 (changed in round A): nothing below it in its column (an equation at a column's
  // foot): it follows the column's last block, before the next column, not the page's end.
  // W-2176: a figure of an earlier page, set after a sentence that ends on this page, comes first.
  const pastEarlier = (i: number): number => {
    let to = i;
    while (blocks[to]?.kind === "figure" && (blocks[to] as Block).pageIndex < f.pageIndex) to++;
    return to;
  };
  const inCol = blocks.findLastIndex(inColumn);
  if (inCol >= 0) return pastEarlier(inCol + 1);
  let at = -1;
  blocks.forEach((b, i) => {
    if (b.pageIndex === f.pageIndex) at = i;
  });
  if (at >= 0) return pastEarlier(at + 1);
  let after = 0;
  blocks.forEach((b, i) => {
    if (b.pageIndex <= f.pageIndex) after = i + 1;
  });
  return after;
}

/**
 * W-1390 (new in WP-DS): a float set between two items of a list (a display that ends the
 * first item, "… lies in the Minkowski sum" over "−1/z[1, 1 − 1/γ] + (−R₊) which is …")
 * splits the list there, so it is read after the first item, not after the whole list and
 * the second item's opening words. Between means: the earlier item's last line on the page
 * ends above the float's middle and the later item's first line starts below it, level with
 * the float across.
 */
export function splitListAt(blocks: Block[], f: FloatRegion): Block[] {
  const mid = f.box.y + f.box.height / 2;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind !== "list" || b.pageIndex > f.pageIndex || b.items.length < 2) continue;
    const onPage = (it: ListBlock["items"][number]) =>
      (it.lines ?? []).filter((l) => l.pageIndex === f.pageIndex);
    for (let k = 1; k < b.items.length; k++) {
      const before = onPage(b.items[k - 1] as ListBlock["items"][number]);
      const after = onPage(b.items[k] as ListBlock["items"][number]);
      const last = before.at(-1);
      const first = after[0];
      if (!last || !first || after.length !== (b.items[k]?.lines ?? []).length) continue;
      if (bottom(last.box) > mid || first.box.y < mid) continue;
      if (xOverlap(first.box, f.box) <= 0) continue;
      if (xOverlap(last.box, f.box) <= 0) {
        // W-1390: a short ending ("We / write:") can fall left of a centred equation.
        // Check the line it wrapped from. For a single line, require a shared list margin
        // and a next line spanning the equation, or a later split can strand it.
        if (f.kind !== "equation" || right(last.box) > f.box.x) continue;
        const prev = before.at(-2);
        if (prev) {
          if (
            prev.box.y >= last.box.y ||
            xOverlap(prev.box, last.box) <= 0 ||
            xOverlap(prev.box, f.box) <= 0
          )
            continue;
        } else if (
          b.items[k - 1]?.lines?.length !== 1 ||
          Math.abs(last.box.x - first.box.x) > COLUMN_START_TOL ||
          right(first.box) < right(f.box)
        )
          continue;
      }
      const head = b.items.slice(0, k);
      const tail = b.items.slice(k);
      const linesOf = (its: typeof head) => its.flatMap((it) => it.lines ?? []);
      const boxOf = (its: typeof head) => {
        const ls = linesOf(its).filter((l) => l.pageIndex === b.pageIndex);
        return ls.length ? union(ls.map((l) => l.box)) : b.box;
      };
      const tailLines = linesOf(tail);
      const one: ListBlock = { ...b, items: head, lines: linesOf(head), box: boxOf(head) };
      const two: ListBlock = {
        ...b,
        id: `${b.id}-${k}`,
        pageIndex: f.pageIndex,
        items: tail,
        lines: tailLines,
        box: union(tailLines.filter((l) => l.pageIndex === f.pageIndex).map((l) => l.box)),
      };
      return [...blocks.slice(0, i), one, two, ...blocks.slice(i + 1)];
    }
  }
  return blocks;
}

// W-114: a panel letter can look like a list marker. Recover the original
// runs only when the complete list belongs to this caption. The list's
// synthetic marker may duplicate the original letter across styled runs.
export function panelContinuation(b: Block, rest: Line[]): Inline[] | undefined {
  if (
    b.kind !== "list" ||
    !b.lines?.length ||
    !b.lines.every((l) => rest.includes(l)) ||
    !b.items.every((item) => /^\([a-z]\)$/i.test(item.marker) && !item.children)
  )
    return undefined;
  return linesToInlines(b.lines, 0, true);
}

/** W-1781, W-1831: a picture of a table, drawn from the page. */
async function cellPhoto(input: PlaceFloatsInput, pageIndex: number, box: Box) {
  const scale = Math.min(
    (FLOAT_RENDER_SCALE * 2) / 3,
    FLOAT_MAX_RENDER_PX / Math.max(box.width, box.height, 1),
  );
  const rendered = await input
    .render?.(pageIndex, { box, scale, format: "jpeg" })
    .catch(() => undefined);
  return rendered && encodeImage(rendered, FLOAT_MAX_RENDER_PX);
}

export async function placeFloats(input: PlaceFloatsInput): Promise<PlaceFloatsResult> {
  const result: PlaceFloatsResult = {
    blocks: input.blocks,
    images: {},
    placed: 0,
    captions: 0,
    bytes: 0,
    warnings: [],
  };
  if (!input.render || !input.floats.length) return result;
  let blocks = input.blocks.slice();
  const B = Math.max(1, input.bodySize);
  const ordered = [...input.floats].sort(
    (a, b) => a.pageIndex - b.pageIndex || a.box.y - b.box.y || a.box.x - b.box.x,
  );
  // Several line-art floats on one page are cut out of one render of the area they share,
  // which costs one drawing of the page instead of one per float.
  const shared = new Map<number, { box: Box; scale: number; pixels?: RgbaPixels }>();
  const byPage = new Map<number, FloatRegion[]>();
  for (const f of ordered) {
    // W-1674: draw a stencil pair at its own scale. Enlarging the shared area for it
    // would change the pixel grid of unrelated equations on the same page.
    if (f.raster || f.stencil) continue;
    const g = byPage.get(f.pageIndex) ?? [];
    g.push(f);
    byPage.set(f.pageIndex, g);
  }
  for (const [pageIndex, group] of byPage) {
    if (group.length < 2) continue;
    const box = union(group.map((f) => f.crop ?? padBox(f.box)));
    const scale = Math.min(
      FLOAT_RENDER_SCALE,
      FLOAT_MAX_RENDER_PX / Math.max(box.width, box.height, 1),
    );
    shared.set(pageIndex, { box, scale });
  }
  for (const [n, f] of ordered.entries()) {
    // W-1283: the time cap, before each float's drawing.
    if (input.overTime?.()) {
      result.stopped = true;
      return result;
    }
    let box = f.crop ?? padBox(f.box);
    // W-130: a table read as a grid is written as a table, not drawn.
    let grid = f.grid
      ? {
          head: f.grid.head,
          ...(f.grid.notes?.length ? { notes: cellInlines(f.grid.notes) } : {}),
          ...(f.grid.lead?.length ? { lead: cellInlines(f.grid.lead) } : {}),
          rows: f.grid.rows.map((row) =>
            row.map((c) => ({
              content: cellInlines(c.lines),
              ...(c.span ? { span: c.span } : {}),
              ...(c.rowHeader ? { rowHeader: true } : {}),
            })),
          ),
        }
      : undefined;
    // W-1560: draw only the choice marks, keeping labels as selectable text.
    // If any crop fails, fall back to the table picture with all its marks.
    if (grid && f.grid) {
      const crops: Record<string, EpubImage> = {};
      for (const [r, row] of f.grid.rows.entries())
        for (const [j, cell] of row.entries()) {
          const target = grid?.rows[r]?.[j];
          // W-1781: a cell's photos, drawn from the page, after its words.
          for (const [k, photo] of (target ? (cell.photos ?? []) : []).entries()) {
            const encoded = await cellPhoto(input, f.pageIndex, photo);
            if (!encoded) {
              grid = undefined;
              break;
            }
            const imageId = `${f.id}-photo-${r}-${j}-${k}`;
            crops[imageId] = {
              href: `images/${imageId}.${encoded.mediaType === "image/png" ? "png" : "jpg"}`,
              mediaType: encoded.mediaType,
              bytes: encoded.bytes,
            };
            if (target?.content.length) target.content.push({ kind: "break" });
            target?.content.push({ kind: "image", imageId, alt: "", photo: true });
          }
          if (!target || !cell.choices) continue;
          const content: Inline[] = [];
          for (const [k, choice] of cell.choices.entries()) {
            const rendered = await input
              .render(f.pageIndex, {
                box: padBox(choice.box, RULE_MAX_THICK_PT),
                scale: FLOAT_RENDER_SCALE,
                format: "png",
              })
              .catch(() => undefined);
            const encoded = rendered && encodeImage(rendered, FLOAT_MAX_RENDER_PX);
            if (!encoded) {
              grid = undefined;
              break;
            }
            const imageId = `${f.id}-mark-${r}-${j}-${k}`;
            const extension = encoded.mediaType === "image/png" ? "png" : "jpg";
            crops[imageId] = {
              href: `images/${imageId}.${extension}`,
              mediaType: encoded.mediaType,
              bytes: encoded.bytes,
            };
            if (k) content.push({ kind: "break" });
            content.push(
              { kind: "image", imageId, alt: "" },
              { kind: "text", text: ` ${choice.label}` },
            );
          }
          target.content = content;
        }
      if (grid)
        for (const [id, image] of Object.entries(crops)) {
          result.images[id] = image;
          result.bytes += image.bytes.length;
        }
    }
    const side = Math.max(box.width, box.height, 1);
    // A photo gains nothing from the line-art scale: its pixels are the PDF's own (W-114).
    const base = FLOAT_RENDER_SCALE * (f.raster ? 2 / 3 : 1);
    // W-114 (changed in X4 round, fourth pass): a figure or table is drawn about twice as wide
    // as a reader shows it (FLOAT_ZOOM_PX for the full text width), so the reader's image zoom
    // shows its small labels legibly; a wide, thin diagram (a page-wide pipeline) at the base
    // scale was under 1000 px across. The long side stays capped.
    const shown = Math.min(1, box.width / Math.max(1, input.columnWidth(f.pageIndex, f.box)));
    // The extra pixels are bounded by area (FLOAT_ZOOM_MAX_AREA): a big plot is legible zoomed
    // at the base scale already, and doubling every figure doubled a paper's size.
    const zoom =
      f.kind === "figure" || f.kind === "table"
        ? Math.min(
            (FLOAT_ZOOM_PX * shown) / box.width,
            Math.sqrt(FLOAT_ZOOM_MAX_AREA / (box.width * box.height)),
          )
        : 0;
    const scale = Math.min(Math.max(base, zoom), FLOAT_MAX_RENDER_PX / side);
    // Line art and text are PNG (sharp edges); a float holding a photo is JPEG (W-114).
    const format = f.raster && f.kind === "figure" ? "jpeg" : "png";
    let encoded: ReturnType<typeof encodeImage>;
    const shared0 = f.raster || f.stencil ? undefined : shared.get(f.pageIndex);
    const area = !grid && shared0 && shared0.scale >= scale - 1e-6 ? shared0 : undefined;
    if (area) {
      if (!area.pixels) {
        const raw = await input
          .render(f.pageIndex, { box: area.box, scale: area.scale, raw: true })
          .catch(() => undefined);
        area.pixels = raw?.rgba ?? { data: new Uint8ClampedArray(0), width: 0, height: 0 };
      }
      let cut = crop(area.pixels, area.box, box);
      if (cut && f.mask) applyMask(cut, box, f.mask, f.keep ?? []);
      if (cut && f.kind === "equation") {
        ({ px: cut, box } = trimWhite(cut, box, FLOAT_PAD_PT));
        thickenHairlines(cut);
      }
      if (cut)
        encoded = {
          bytes: encodePng(cut.data, cut.width, cut.height),
          mediaType: "image/png",
          ...cut,
        };
    }
    // W-92 (changed in X4 round): an equation is drawn, its prose masked, and cut to its ink.
    if (!grid && !encoded && (f.mask || f.kind === "equation") && format === "png") {
      const raw = await input.render(f.pageIndex, { box, scale, raw: true }).catch(() => undefined);
      if (raw?.rgba?.width) {
        let px: RgbaPixels = raw.rgba;
        if (f.mask) applyMask(px, box, f.mask, f.keep ?? []);
        if (f.kind === "equation") {
          ({ px, box } = trimWhite(px, box, FLOAT_PAD_PT));
          thickenHairlines(px);
        }
        encoded = {
          bytes: encodePng(px.data, px.width, px.height),
          mediaType: "image/png",
          ...px,
        };
      }
    }
    if (!grid && !encoded) {
      const rendered: Awaited<ReturnType<typeof input.render>> | undefined = await input
        .render(f.pageIndex, { box, scale, format })
        .catch(() => undefined);
      encoded = rendered ? encodeImage(rendered, FLOAT_MAX_RENDER_PX) : undefined;
    }
    // (Speed round) The shared render is let go after the page's last float (floats are in page
    // order): kept for the whole book, a solution manual's renders held 2 GB.
    if (ordered[n + 1]?.pageIndex !== f.pageIndex) {
      const done = shared.get(f.pageIndex);
      if (done) done.pixels = undefined;
    }
    if (!grid && !encoded) {
      result.warnings.push(
        `float-unrendered: ${f.kind} on page ${f.pageIndex + 1} kept out (no picture)`,
      );
      continue;
    }
    const imageId = encoded ? f.id : "";
    if (encoded) {
      result.images[imageId] = {
        href: `images/${imageId}.${encoded.mediaType === "image/png" ? "png" : "jpg"}`,
        mediaType: encoded.mediaType,
        bytes: encoded.bytes,
      };
      result.bytes += encoded.bytes.length;
    }
    const column = Math.max(1, input.columnWidth(f.pageIndex, f.box));
    const share = Math.min(1, box.width / column);
    const figure: FigureBlock = {
      kind: "figure",
      id: f.id,
      pageIndex: f.pageIndex,
      box: f.box,
      imageId,
      // Figures keep their share of the column (W-80); text-like floats are sized in em so
      // their letters match the body text.
      width: share < 0.5 ? Math.max(0.05, share) : 1,
      // W-124: "Equation (n): …"; a caption, when there is one, replaces it below.
      alt: floatAlt({
        kind: f.kind,
        text: f.equationDescription ?? f.text,
        number: f.number,
        labels: f.labels,
      }),
      float: f.kind,
    };
    if (f.kind !== "figure") figure.widthEm = box.width / B;
    // W-131: hints for a later pass on the picture's markup.
    const pxPerPt = encoded ? encoded.width / Math.max(1, box.width) : undefined;
    const hintKind = grid
      ? ("table" as const)
      : f.kind === "equation"
        ? ("equation" as const)
        : f.kind === "table"
          ? ("table-image" as const)
          : f.raster && f.kind === "figure"
            ? undefined // a picture from the PDF: a photo or a plot, we cannot tell
            : f.chart
              ? ("chart" as const)
              : ("diagram" as const);
    const breaks =
      pxPerPt && f.breaks?.length
        ? f.breaks
            .map((x) => Math.round((x - box.x) * pxPerPt))
            .filter((x) => x > 0 && encoded && x < encoded.width)
        : [];
    figure.hints = {
      ...(hintKind ? { kind: hintKind } : {}),
      ...(f.textPt ? { textPt: f.textPt } : {}),
      ...(pxPerPt ? { pxPerPt: Math.round(pxPerPt * 100) / 100 } : {}),
      ...(breaks.length ? { breaks } : {}),
    };
    if (f.number) figure.number = f.number;
    if (f.tail?.length) figure.tail = linesToInlines(f.tail);
    if (f.kind === "table") figure.table = true;
    if (grid) figure.grid = grid;
    // W-81: the caption stays text; the block that holds it becomes the figure.
    let at = -1;
    const first = f.caption?.[0];
    if (first) {
      // W-943 (new in WP-AV): a caption S9 set as centred verse (short centred lines, "Figure 4 –
      // …" over "Source: …") is still the caption: its rows are read as one paragraph.
      const v = blocks.findIndex(
        (b) =>
          b.kind === "verse" &&
          blockHoldsLine(b, first) &&
          (b.lines ?? []).every((l) => (f.caption ?? []).some((c) => sameLine(l, c))),
      );
      if (v >= 0) blocks[v] = verseAsParagraph(blocks[v] as VerseBlock);
      at = blocks.findIndex((b) => b.kind === "paragraph" && blockHoldsLine(b, first));
      if (at >= 0) {
        // A paragraph that ran prose into the caption (a column turn, W-49) gives the caption
        // up and keeps the rest.
        const held = blocks[at] as ParagraphBlock;
        const have = new Set(held.lines?.filter((l) => f.caption?.includes(l)));
        const parts = cutCaption(held, f.caption ?? []);
        if (parts) {
          blocks.splice(at, 1, ...parts.keep);
          at = parts.at === "after" ? at + parts.keep.length : at;
          blocks.splice(at, 0, {
            ...held,
            id: `${f.id}-cap`,
            content: parts.caption,
            lines: f.caption,
          });
        }
        const cap = blocks[at] as ParagraphBlock;
        const markers: Array<{ pageIndex: number; label: string }> = [];
        for (const i of cap.content)
          if (i.kind === "page") markers.push({ pageIndex: i.pageIndex, label: i.label });
        if (markers.length) figure.pageMarkers = markers;
        figure.caption = cap.content.filter((i): i is Inline => i.kind !== "page");
        blocks.splice(at, 1);
        // A caption S9 cut in two (a size change, a column turn) goes in whole.
        const rest = (f.caption ?? []).slice(1);
        while (at < blocks.length) {
          const next = blocks[at] as Block;
          const continuation =
            next.kind === "paragraph" &&
            next.lines?.length &&
            next.lines.every((l) => rest.includes(l))
              ? next.content
              : panelContinuation(next, rest);
          if (!continuation) break;
          figure.caption = runTogether(figure.caption, continuation, blocks);
          for (const l of next.lines ?? []) have.add(l);
          blocks.splice(at, 1);
        }
        // W-2168: the part of it in the next column is read after this column's text.
        const own = cap.lines?.every((l) => f.caption?.includes(l));
        const pieces = own ? restOfCaptionBlocks(blocks, f.caption ?? [], have) : [];
        for (const { block: b, content, left } of pieces) {
          const i = blocks.indexOf(b);
          // Its title, in bold at the start of the line, may have become a heading by now.
          const before = blocks[i - 1];
          const title =
            before?.kind === "heading" &&
            !before.lines?.length &&
            b.lines?.[0]?.text.trim().startsWith(inlineText(before.content).trim())
              ? before
              : undefined;
          for (const part of title ? [title.content, content] : [content])
            figure.caption = runTogether(figure.caption, part, blocks);
          if (title) result.captionTitles = [...(result.captionTitles ?? []), title.id];
          const from = title ? i - 1 : i;
          const kept = left ? [left] : [];
          blocks.splice(from, i - from + 1, ...kept);
          if (from < at) at = Math.max(from, at - (i - from + 1) + kept.length);
        }
        // W-1894: a labelled picture keeps its words; the caption stands under it.
        if (!f.labels) figure.alt = floatAlt({ kind: f.kind, caption: inlineText(figure.caption) });
        result.captions++;
        // Tables read their caption above the picture; figures below. Place the picture where
        // the caption was in either case: the figcaption order is fixed by the CSS (W-81).
      }
    }
    let labels: Block[] = [];
    if (at < 0) {
      blocks = splitListAt(blocks, f);
      at = insertAt(blocks, f);
    } else if (first) {
      // W-1337 (WP-DQ): short blocks read just before the caption that sit under the picture and
      // above the caption ("(a) Ridgeless", "(b) Variance") are its panels' labels: they follow
      // the picture, row by row and left to right, not precede it out of order.
      let from = at;
      while (from > 0 && !f.panel && panelLabel(blocks[from - 1] as Block, f, first.box.y)) from--;
      labels = blocks
        .splice(from, at - from)
        .sort(
          (a, b) =>
            ((a.box as Box).y - (b.box as Box).y > B / 2 ? 1 : 0) -
              ((b.box as Box).y - (a.box as Box).y > B / 2 ? 1 : 0) ||
            (a.box as Box).x - (b.box as Box).x,
        );
      at = from;
      // They go into the caption, on a line of their own.
      if (labels.length && figure.caption) {
        const head: Inline[] = [];
        for (const l of labels) {
          const parts =
            l.kind === "list"
              ? l.items.flatMap((it): Inline[] => [
                  { kind: "text", text: `${it.marker} ` },
                  ...it.content,
                ])
              : l.kind === "paragraph"
                ? l.content
                : [];
          if (head.length) head.push({ kind: "text", text: "; " });
          head.push(...parts.filter((i) => i.kind !== "page"));
        }
        // W-1441 (new in WP-DW): after the caption's own words, so "Figure 3." opens it.
        figure.caption = [...figure.caption, { kind: "break" }, ...head];
        labels = [];
      }
    }
    // W-1831: the pictures of a table that stand in no cell follow it.
    const loose: FigureBlock[] = [];
    for (const [k, photo] of (grid ? (f.grid?.after ?? []) : []).entries()) {
      const image = await cellPhoto(input, f.pageIndex, photo);
      if (!image) {
        result.warnings.push(`float-unrendered: picture in a table on page ${f.pageIndex + 1}`);
        continue;
      }
      const id = `${f.id}-after-${k}`;
      result.images[id] = {
        href: `images/${id}.${image.mediaType === "image/png" ? "png" : "jpg"}`,
        mediaType: image.mediaType,
        bytes: image.bytes,
      };
      result.bytes += image.bytes.length;
      const part = Math.min(1, photo.width / column);
      loose.push({
        kind: "figure",
        id,
        pageIndex: f.pageIndex,
        box: photo,
        imageId: id,
        width: part < 0.5 ? Math.max(0.05, part) : 1,
        alt: "",
        float: "figure",
      });
    }
    blocks = [...blocks.slice(0, at), figure, ...loose, ...labels, ...blocks.slice(at)];
    result.placed++;
  }
  // W-1675: a credit and a short passage overlaid on a photo can end up in
  // different columns. Move both blocks intact so links still have targets.
  for (const credit of blocks.filter(
    (b) =>
      b.kind === "paragraph" &&
      b.box &&
      /^Photo(?:graph)?\s*:/iu.test(inlineText(b.content).trim()),
  )) {
    const photo = blocks.find(
      (b) =>
        b.pageIndex === credit.pageIndex &&
        b.kind === "figure" &&
        !b.float &&
        !b.caption &&
        b.box &&
        credit.box &&
        holdsBox(b.box, credit.box),
    );
    if (!photo?.box) continue;
    const box = photo.box;
    const overlays = blocks.filter(
      (b) =>
        b.pageIndex === photo.pageIndex && b.kind === "paragraph" && b.box && holdsBox(box, b.box),
    );
    if (overlays.length !== 2) continue;
    if (overlays.some((b) => b.kind === "paragraph" && b.content.some((i) => i.kind === "page")))
      continue;
    const inside = blocks.filter(
      (b) =>
        b.kind !== "heading" && b.pageIndex === photo.pageIndex && b.box && holdsBox(box, b.box),
    );
    if (inside.length !== overlays.length + 1) continue;
    blocks = blocks.filter((b) => !overlays.includes(b));
    blocks.splice(
      blocks.indexOf(photo) + 1,
      0,
      ...overlays.sort((a, b) => (a.box as Box).y - (b.box as Box).y),
    );
  }
  // W-1670: columns sometimes put the right caption first. Restore the numbered
  // order only for adjacent, aligned pictures whose printed numbers agree with it.
  for (let i = 1; i < blocks.length; i++) {
    const a = blocks[i - 1],
      b = blocks[i];
    if (
      a?.kind !== "figure" ||
      b?.kind !== "figure" ||
      a.pageIndex !== b.pageIndex ||
      !a.caption ||
      !b.caption ||
      !a.box ||
      !b.box ||
      a.pageMarkers ||
      b.pageMarkers
    )
      continue;
    if (right(b.box) > a.box.x || Math.abs(a.box.y - b.box.y) > B) continue;
    const n = (caption: Inline[]) =>
      Number(CAPTION_START.exec(inlineText(caption))?.[0].match(/\d+/)?.[0]);
    if (n(a.caption) === n(b.caption) + 1) {
      blocks[i - 1] = b;
      blocks[i] = a;
    }
  }
  blocks = placeLetteredPanels(blocks, input.floats, input.stats);
  blocks = floatsAfterSentence(joinRoundDrawings(blocks));
  // W-70 (changed in X4 round): a gap scene break next to a placed float was the float's space
  // (in this column or the one it was moved from), not a break in the story.
  const isFloat = (b: Block | undefined) => b?.kind === "figure" && b.float !== undefined;
  blocks = blocks.filter(
    (b, i) => b.kind !== "scene-gap" || !(isFloat(blocks[i - 1]) || isFloat(blocks[i + 1])),
  );
  result.blocks = blocks;
  return result;
}

/** W-2082: P's lines run beside the drawing in `box`, and its sentence goes on under it in N. */
export function cutByDrawing(p: Block, box: Box, n: Block): "before" | "after" | undefined {
  if (p.kind !== "paragraph" || n.kind !== "paragraph" || p.align || n.align) return undefined;
  if (p.className || n.className || p.flow?.noJoin || n.flow?.noJoin) return undefined;
  const [first] = p.lines ?? [];
  const [above, last] = p.lines?.slice(-2) ?? [];
  const next = n.lines?.[0];
  if (!first || !above || !last || !next) return undefined;
  if (Math.abs(last.size - next.size) > 0.5) return undefined;
  const text = inlineText(p.content).trim();
  if (/[.!?…:;][”“’"'»«)\]}]*$/u.test(text) || /[\u0590-\u08ff]/u.test(text)) return undefined;
  // The last line beside the drawing is full: the text's own measure ends there.
  const edge = Math.max(right(above.box), ...(n.lines ?? []).map((l) => right(l.box)));
  if (right(last.box) < edge - 4 * last.size) return undefined;
  const pitch = last.baseline - above.baseline;
  const step = next.baseline - last.baseline;
  if (pitch <= 0 || step <= 0 || step > 1.3 * pitch) return undefined;
  // The line under the drawing's foot can still keep clear of it.
  const beside = (l: Line) =>
    xOverlap(l.box, box) <= 0 && l.box.y < bottom(box) + pitch / 2 && bottom(l.box) > box.y;
  if (!beside(last) || xOverlap(next.box, box) <= 0) return undefined;
  return beside(first) ? "before" : "after";
}

/**
 * W-2082: a drawing without a caption, set into a paragraph's side, cuts it where the lines come
 * out under it. The sentence is whole again, and the drawing stands before the paragraph that
 * starts beside it, else after.
 */
export function joinRoundDrawings(blocks: Block[]): Block[] {
  const out = blocks.slice();
  for (let i = 1; i < out.length - 1; i++) {
    const [p, f, n] = out.slice(i - 1, i + 2) as [Block, Block, Block];
    if (f.kind !== "figure" || f.float !== "figure" || f.caption || !f.box) continue;
    if (p.kind !== "paragraph" || n.kind !== "paragraph") continue;
    if (p.pageIndex !== f.pageIndex || n.pageIndex !== f.pageIndex) continue;
    const place = cutByDrawing(p, f.box, n);
    if (!place) continue;
    const whole = { ...p, content: p.content.map((c) => ({ ...c })) };
    appendParagraph(whole, n);
    out.splice(i - 1, 3, ...(place === "before" ? [f, whole] : [whole, f]));
  }
  return out;
}

/** W-1456: the most blocks a float steps over to reach its sentence's end. */
const FLOAT_SENTENCE_MAX_BLOCKS = 3;

/**
 * W-1456 (new in WP-DW): a figure, table or algorithm placed right after running text that
 * stops mid-sentence ("… as in Geman et al. (1992)") cut the sentence in two: its rest (a
 * display, then "where …") came after the picture. The float moves on past the blocks that
 * carry on the sentence (a display equation, a centred display row, a paragraph that opens in
 * lower case) to the first that ends one, at most FLOAT_SENTENCE_MAX_BLOCKS of them.
 */
export function floatsAfterSentence(blocks: Block[]): Block[] {
  const out = blocks.slice();
  const text = (b: Block) => (b.kind === "paragraph" ? inlineText(b.content).trim() : "");
  const endsHere = (t: string) => /[.!?…:;]$/u.test(t.replace(/[”’"'»)\]}]+$/u, ""));
  for (let i = 1; i < out.length; i++) {
    const f = out[i] as Block;
    if (f.kind !== "figure" || !f.float || f.float === "equation" || f.fullPage) continue;
    const prev = out[i - 1] as Block;
    const t = text(prev);
    if (prev.kind !== "paragraph" || prev.align === "center" || (prev.lines?.length ?? 0) < 2)
      continue;
    if (!t || endsHere(t)) continue;
    let end = -1;
    for (let j = i + 1; j < out.length && j <= i + FLOAT_SENTENCE_MAX_BLOCKS; j++) {
      const b = out[j] as Block;
      const bt = text(b);
      const goesOn =
        (b.kind === "figure" && b.float === "equation") ||
        (b.kind === "paragraph" && (b.align === "center" || /^\p{Ll}/u.test(bt)));
      if (!goesOn) break;
      if (b.kind === "paragraph" && b.align !== "center" && endsHere(bt)) {
        end = j;
        break;
      }
    }
    if (end < 0) continue;
    out.splice(i, 1);
    out.splice(end, 0, f);
    i = end;
  }
  return out;
}

type RgbaPixels = { data: Uint8ClampedArray; width: number; height: number };

/** The pixels of `box` out of a render of `area` (both in page points). */
function crop(pixels: RgbaPixels, area: Box, box: Box): RgbaPixels | undefined {
  if (!pixels.width || !pixels.height) return undefined;
  const sx = pixels.width / area.width;
  const sy = pixels.height / area.height;
  const x0 = Math.max(0, Math.round((box.x - area.x) * sx));
  const y0 = Math.max(0, Math.round((box.y - area.y) * sy));
  const x1 = Math.min(pixels.width, Math.round((box.x + box.width - area.x) * sx));
  const y1 = Math.min(pixels.height, Math.round((box.y + box.height - area.y) * sy));
  const width = x1 - x0;
  const height = y1 - y0;
  if (width <= 0 || height <= 0) return undefined;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((y0 + y) * pixels.width + x0) * 4;
    data.set(pixels.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { data, width, height };
}

/** A numbered section head: "3.1 Results", "A.6. Task Curation Criteria". */
const SECTION_HEAD = /^\s*(?:[A-Z]|\d{1,2})(?:\.\d{1,2}){0,3}\.?\s+\p{Lu}/u;

/**
 * W-302 (WP-L): a piece set on the baseline of one of a display's body-size rows (within
 * ROW_MATE_BASELINE_EM of the size), inside the display's width give or take an em, is the rest
 * of that row however far along it sits: a long row's last term ("+ 12 (27/64)^k") a few ems
 * from the term before it. Left out, it stayed text inside the picture's crop.
 */
export function rowMate(l: Line, own: Line[], b: Box, B: number): boolean {
  // W-1386 (new in WP-DS): a piece with no letter in it (the brackets, exponent and comma that
  // close a row: ")²] ,") that starts within an em past the display's right edge, or ends
  // within an em before its left, is that row's end or start however far it reaches out.
  const inside = l.box.x >= b.x - B && right(l.box) <= right(b) + B;
  const edge =
    !/\p{L}/u.test(l.text) &&
    ((l.box.x >= right(b) - B && l.box.x <= right(b) + B) ||
      (right(l.box) <= b.x + B && right(l.box) >= b.x - B));
  return (
    (inside || edge) &&
    own.some(
      (o) =>
        o.size >= 0.8 * B &&
        Math.abs(o.baseline - l.baseline) <= ROW_MATE_BASELINE_EM * Math.max(o.size, l.size),
    )
  );
}

/** W-300: a panel label in brackets starting a line: "(a) ", "(iv) ". */
const PANEL_LABEL = /^\s*\((?:[a-z]|[ivx]{1,4})\)\s+\S/;

/**
 * W-300 (WP-L): the lines of a figure's bottom row when that row is a panel's own caption: a
 * line starting with a panel label, with PANEL_CAPTION_MIN_WORDS prose words or more after it,
 * every other line of the figure above it, set no larger than the body, and not drawn over a
 * picture (text on a photo or a chart's raster is the picture's own). The row is every line of
 * the figure that meets the caption line's height (its maths pieces, set on their own lines).
 */
export function panelCaptionRow(inside: Line[], page: PageLines, B: number): Line[] {
  const labels = inside.filter(
    (l) =>
      PANEL_LABEL.test(l.text) &&
      l.size <= B + 0.5 &&
      proseWords(l, page.fonts) >= PANEL_CAPTION_MIN_WORDS,
  );
  const low = labels.reduce<Line | undefined>(
    (a, l) => (!a || bottom(l.box) > bottom(a.box) ? l : a),
    undefined,
  );
  if (!low) return [];
  const row = inside.filter((l) => yOverlap(l.box, low.box) > 0);
  const rest = inside.filter((l) => !row.includes(l));
  if (rest.some((l) => l.box.y + l.box.height / 2 > low.box.y)) return [];
  const rowBox = union(row.map((l) => l.box));
  if (page.images.some((im) => xOverlap(im.box, rowBox) > 0 && yOverlap(im.box, rowBox) > 0))
    return [];
  return row;
}

/** Splits inlines at a character offset of their text. */
function splitInlines(list: Inline[], offset: number): [Inline[], Inline[]] {
  const a: Inline[] = [];
  const b: Inline[] = [];
  let pos = 0;
  for (const i of list) {
    if (i.kind !== "text") {
      (pos < offset ? a : b).push(i);
      continue;
    }
    const end = pos + i.text.length;
    if (end <= offset) a.push(i);
    else if (pos >= offset) b.push(i);
    else {
      a.push({ ...i, text: i.text.slice(0, offset - pos) });
      b.push({ ...i, text: i.text.slice(offset - pos) });
    }
    pos = end;
  }
  return [a, b];
}

/**
 * W-81: when a paragraph holds lines besides its float's caption, cut the caption's text out.
 * Returns the paragraph's remaining parts and the caption inlines, or undefined when the
 * paragraph is the caption alone (or the caption cannot be found in its text).
 */
function cutCaption(
  block: ParagraphBlock,
  caption: Line[],
): { keep: ParagraphBlock[]; caption: Inline[]; at: "before" | "after" } | undefined {
  const lines = block.lines ?? [];
  if (!lines.length || lines.every((l) => caption.some((c) => sameLine(l, c)))) return undefined;
  const text = block.content.map((i) => (i.kind === "text" ? i.text : "")).join("");
  const head = (caption[0]?.text ?? "").trim().slice(0, 24);
  const tail = (caption[caption.length - 1]?.text ?? "").trim().slice(-16);
  const start = head ? text.indexOf(head) : -1;
  if (start < 0) return undefined;
  const tailAt = tail ? text.indexOf(tail, start) : -1;
  const end = tailAt >= 0 ? tailAt + tail.length : text.length;
  const [before, rest] = splitInlines(block.content, start);
  const [middle, after] = splitInlines(rest, end - start);
  const keep: ParagraphBlock[] = [];
  const has = (l: Inline[]) => l.some((i) => i.kind === "text" && i.text.trim());
  if (has(before))
    keep.push({
      ...block,
      content: before,
      lines: lines.filter((l) => !caption.some((c) => sameLine(l, c))),
    });
  if (has(after)) {
    const joined = keep[0] ? (keep.pop() as ParagraphBlock) : undefined;
    if (joined) keep.push({ ...joined, content: [...joined.content, ...after] });
    else keep.push({ ...block, id: `${block.id}-r`, content: after });
  }
  return { keep, caption: middle, at: has(before) ? "after" : "before" };
}

/**
 * W-114 (changed in X4 round): a contents entry whose block is gone after S16 (a heading drawn
 * inside a float, a gap break W-70 dropped) points at the next block that is still there, in
 * the order before S16. An entry in `gone` is taken out.
 */
export function retargetNav<T extends { target: string; children: T[] }>(
  nav: T[],
  before: string[],
  after: Block[],
  gone: string[] = [],
): T[] {
  // Built once for the whole tree (WP-P): a set per entry made long contents slow.
  const kept = new Set(after.map((b) => b.id));
  const index = new Map<string, number>();
  before.forEach((id, i) => {
    if (!index.has(id)) index.set(id, i);
  });
  const next = (id: string) => {
    const i = index.get(id);
    if (i === undefined) return id;
    for (let j = i + 1; j < before.length; j++)
      if (kept.has(before[j] as string)) return before[j] as string;
    return id;
  };
  const walk = (list: T[]): T[] => {
    // W-2168: a title that went into its caption has no entry; what was under it moves up.
    const entries = gone.length
      ? list.flatMap((e) => (gone.includes(e.target) ? e.children : [e]))
      : list;
    return entries.map((e) => {
      const target = kept.has(e.target) ? e.target : next(e.target);
      const children = walk(e.children);
      return target === e.target &&
        children.length === e.children.length &&
        children.every((c, k) => c === e.children[k])
        ? e
        : { ...e, target, children };
    });
  };
  return walk(nav);
}
