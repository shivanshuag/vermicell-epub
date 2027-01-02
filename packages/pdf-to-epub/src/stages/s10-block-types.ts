// S10 Block types (W-42…W-46, W-62…W-70, W-77, W-81, W-27): one page's paragraphs (S9) →
// typed blocks: heading candidates, lists, scene breaks, captions, code, tables, contents
// entries, index lines and asides. Text is styled by S11 here. Heading levels and chapter starts
// are decided later for the whole book (S14); this stage only marks candidates and their cues.

import {
  BACKGROUND_AREA,
  CAPTION_MAX_GAP_LP,
  CONTENTS_PROSE_WORDS,
  DISPLAY_TYPE_RATIO,
  HEADING_MAX_LINES,
  HEADING_MAX_WORDS,
  HEADING_SIZE_RATIO,
  MATHS_STATEMENTS_MIN,
  MIN_IMAGE_AREA,
  MIN_IMAGE_PX,
  ORNAMENT_MAX_EM,
  ORPHAN_LINES,
  RULE_ASPECT,
  SAME_LEFT_TOL,
  SAME_SIZE_TOL,
  SCENE_GAP_PP,
  TABLE_ALIGN_TOL,
  TABLE_LABEL_MAX_WORDS,
  TABLE_MAX_PROSE_FRACTION,
  TABLE_MIN_ROWS,
  TOC_MIN_ENTRIES,
  TOC_MIN_FRACTION,
  VERSE_INDENT_STEP_EM,
  VERSE_MAX_INDENT,
} from "../constants.ts";
import type {
  Block,
  BlockFlow,
  BookStats,
  Box,
  ContentsEntry,
  FontInfo,
  HeadingCandidate,
  Inline,
  Line,
  LineRun,
  ListBlock,
  ListItem,
  PageBlocks,
  PageZones,
  Paragraph,
  ParagraphBlock,
  PdfLink,
  RawImage,
  Region,
} from "../types.ts";
import { CODE_ALIGNED_MAX_CHARS, CODE_COLUMN_GAP } from "./s6-listings.ts";
import { INDEX_TURNOVER_END } from "./s6-reading-order.ts";
import {
  allBold,
  contentsEntry,
  fontFamily,
  leadIn,
  pageMargins,
  regionFrame,
  sceneSymbol,
  sectionHead,
} from "./s9-paragraphs.ts";
import { inlineContent, inlineRows, inlineText } from "./s11-inline-styles.ts";
import { alphabeticalIndex, INDEX_BACK_SHARE, isScriptContentsTitle } from "./s16-contents.ts";
import { CAPTION_OPENS } from "./s16-floats.ts";
import { isAllCaps, isScriptChapter, isScriptLabel, wordCount } from "./scripts.ts";

export interface BlockContext {
  pageCount: number;
  width: number;
  height: number;
  images?: RawImage[];
  links?: PdfLink[];
  fonts?: Record<string, FontInfo>;
  /** W-42(e): the previous page was short (W-45). */
  previousShort?: boolean;
  /** W-42 veto: the previous page ended mid-sentence (W-46). */
  previousMidSentence?: boolean;
  /** W-77: the previous page was a contents page, so this one may continue it. */
  previousContentsPage?: boolean;
  /** W-114: the page's float regions; the space they take is not a gap (W-70). */
  floats?: Box[];
}

// ---------------------------------------------------------------------------------------------
// Patterns (W-43)

const NUMBER_WORDS =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
const NUMBER_WORD = `(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ]?(?:one|two|three|four|five|six|seven|eight|nine)|${NUMBER_WORDS})`;
const ROMAN = "(?=[ivxlcdm]+\\b)m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})";
const NUMBERING = `(?:\\d{1,3}|${ROMAN}|${NUMBER_WORD})`;
const CHAPTER_WORDS =
  "chapter|part|book|volume|section|act|canto|kapitel|chapitre|capítulo|capitulo|capitolo|hoofdstuk|глава|teil|partie|parte";
const FRONT_BACK =
  "prologue|epilogue|preface|foreword|introduction|afterword|acknowledge?ments|dedication|interlude|appendix|glossary|bibliography|notes|index|contents|table of contents|about the author";
const CHAPTER_RE = new RegExp(
  `^(?:${CHAPTER_WORDS})\\s*${NUMBERING}\\.?(?:\\s*(?:[:.—–-])\\s*\\S.*)?$`,
  "iu",
);
/** W-841: a chapter word alone, its number not printed. */
const BARE_CHAPTER_RE = new RegExp(`^(?:${CHAPTER_WORDS})$`, "iu");
const FRONT_BACK_RE = new RegExp(`^(?:${FRONT_BACK})$`, "iu");
const NUMBER_RE = new RegExp(`^${NUMBERING}\\.?$`, "iu");
const CONTENTS_TITLE =
  /^(table of contents|contents|inhalt|inhaltsverzeichnis|table des matières|sommaire|índice|indice|contenido|sommario|inhoud|содержание|оглавление)$/iu;

/** Collapse letter-spaced capitals ("S E C T I O N  I", "CON TEN TS") for pattern tests. */
function patternText(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  const tokens = t.split(" ");
  const letters = t.replace(/[^\p{L}]/gu, "");
  const caps = isAllCaps(letters);
  const avg = letters.length / tokens.length;
  return caps && tokens.length > 2 && avg <= 3 ? [t, t.replace(/ /g, "")] : [t];
}

export function headingPattern(text: string): HeadingCandidate["pattern"] {
  for (const t of patternText(text)) {
    if (CHAPTER_RE.test(t) || isScriptChapter(t)) return "chapter";
    if (FRONT_BACK_RE.test(t)) return "front-back";
    if (NUMBER_RE.test(t)) return "number";
  }
  return undefined;
}

// W-1122 (changed in WP-BE): or a contents title in another script.
const isContentsTitle = (text: string) =>
  patternText(text).some((t) => CONTENTS_TITLE.test(t)) || isScriptContentsTitle(text);

/**
 * W-362: a paragraph that titles a contents page: a contents word ("Contents", "Indice") set at
 * body size or larger. In small type the same word is a label (a chart's unit, "Indice" = index
 * number), not a page title.
 */
const isContentsTitlePara = (p: Paragraph, bodySize: number) =>
  isContentsTitle(linesText(p.lines)) && Math.max(...p.lines.map((l) => l.size)) >= 0.95 * bodySize;

// ---------------------------------------------------------------------------------------------

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const linesText = (lines: Line[]) => lines.map((l) => l.text.trim()).join(" ");
const bottomOf = (b: Box) => b.y + b.height;

function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width));
  const b = Math.max(...boxes.map(bottomOf));
  return { x, y, width: r - x, height: b - y };
}

function flowOf(p: Paragraph): BlockFlow {
  const flow: BlockFlow = {
    region: p.region,
    endsSentence: p.endsSentence,
    lastLineSpare: p.lastLineSpare,
  };
  if (p.stepBefore !== undefined) flow.stepBefore = p.stepBefore;
  if (p.stepAfter !== undefined) flow.stepAfter = p.stepAfter;
  if (p.attrs.indented) flow.startsIndented = true;
  return flow;
}

/** W-1454: a sign only formulas use. */
const MATHS_SIGN = /[=≤≥≈≠∈∉⊂⊆→↦∑∏∫√]/u;
/** W-1454: an English word that never ends a title: the sentence goes on after it. */
const RUNS_ON_WORD = /\s(?:by|of|the|a|an|to|and|or|with|for|that|as|is|are|we|where|if|then)$/iu;

/**
 * W-2130: lines that are no title however they are set: two words joined by a drawn arrow
 * ("cause ------> effect"), and an Arabic table's title without a number ("a table that shows …").
 */
const NO_TITLE = /\p{L}.*-{3,}\s*[<>].*\p{L}|^(?:ال)?جدول\s+(?:يمثل|يبين|يوضح)\s/u;

/** W-42 heading candidate test, before the page-level veto. */
function headingCandidate(
  p: Paragraph,
  stats: BookStats,
  ctx: BlockContext,
  first: boolean,
  afterLabel = false,
): HeadingCandidate | undefined {
  // W-841 (WP-AP): a title in display type under a chapter label may run past
  // HEADING_MAX_LINES rows: the label says a title follows, and display type wraps a title of
  // a dozen words over four or five rows. HEADING_MAX_WORDS still holds.
  const displayTitle =
    afterLabel && p.lines.every((l) => l.size >= DISPLAY_TYPE_RATIO * stats.bodySize);
  // W-2112: a head keeps its rank when its first line comes back from the picture over it.
  const rows = p.lines.length - (p.lines[0]?.figureEdge ? 1 : 0);
  if (p.kind !== "prose" || (rows > HEADING_MAX_LINES && !displayTitle)) return undefined;
  const text = linesText(p.lines);
  if (NO_TITLE.test(text)) return undefined;
  // W-846 (WP-AP): a numbered section heading in bold and a larger size (W-845) is bounded by
  // HEADING_MAX_LINES alone: Spanish and Portuguese titles of three rows run past
  // HEADING_MAX_WORDS in their short words ("de la", "y los").
  if (wordCount(text) > HEADING_MAX_WORDS && !sectionHead(p.lines, stats.bodySize))
    return undefined;
  const pattern = headingPattern(text);
  // W-42 (changed in integration): a bare numbering token or chapter label may end with "."
  // ("IV.", "CHAPTER III."), and so may the title just below such a label (W-44).
  if (
    /[,;]$/.test(text) ||
    (/\.$/.test(text) && pattern !== "number" && pattern !== "chapter" && !afterLabel)
  )
    return undefined;
  const B = stats.bodySize;
  const sizeRatio = p.size / B;
  const visible = p.lines.flatMap((l) => l.runs.filter((r) => r.text.trim() && !r.script));
  const bodyBold = false;
  const bold = p.lines.every(allBold);
  const italic = visible.length > 0 && visible.every((r) => r.style.italic);
  const smallCaps = visible.length > 0 && visible.every((r) => r.style.smallCaps);
  const letters = text.replace(/[^\p{L}]/gu, "");
  // Our reading of W-42(b): a one-letter capital Roman numeral ("V.") is all caps too.
  // (Changed in language round) only cased letters can be capitals: Han, Devanagari and Arabic
  // text is never "all caps".
  // W-842 (WP-AP): a label's capitals with only figures after it ("ISBN: 978-3-…") are no
  // heading style: the line is a credit.
  const labelOnly = leadIn(text) && !/\p{L}/u.test(text.slice(text.indexOf(":") + 1));
  const allCaps =
    (letters.length >= 2 || (pattern === "number" && /^[IVXLCDM]$/u.test(letters))) &&
    isAllCaps(letters) &&
    !labelOnly;
  const centred = p.attrs.align === "center";
  const cues: HeadingCandidate["cues"] = [];
  if (sizeRatio >= HEADING_SIZE_RATIO) cues.push("size");
  if ((bold && !bodyBold) || smallCaps || allCaps) cues.push("style");
  const PP = stats.paraPitch;
  if (
    centred &&
    (p.stepBefore === undefined || p.stepBefore >= PP) &&
    (p.stepAfter === undefined || p.stepAfter >= PP)
  )
    cues.push("centred");
  // W-43: a bare number needs cue (a), (b) or (c).
  if (pattern && (pattern !== "number" || cues.length)) cues.push("pattern");
  // A page's place gives a bare number below the body's size no title either (a list's number
  // drawn apart from its text).
  const smallNumber = /^\d+$/.test(text) && sizeRatio < 1 - SAME_SIZE_TOL;
  if (first && ctx.previousShort && !smallNumber) cues.push("after-short-page");
  if (!cues.length) return undefined;
  // Mid-sentence veto: only weak cues on a page that continues a sentence. (Changed in X4
  // round) only for the page's first text, the block that carries the sentence on; a centred,
  // isolated line further down the page is judged on its own.
  if (
    first &&
    ctx.previousMidSentence &&
    cues.every((c) => c === "centred" || c === "after-short-page")
  )
    return undefined;
  // W-1454 (new in WP-DW): nor, on weak cues alone, a line of running text: one with a maths
  // sign in it ("For any z ∈ C, we define … by") or ending in a word that carries on ("by",
  // "of", "the"). A title is a name, not a clause leading into a formula.
  if (
    cues.every((c) => c === "centred" || c === "after-short-page") &&
    (MATHS_SIGN.test(text) || RUNS_ON_WORD.test(text.trimEnd()))
  )
    return undefined;
  const cand: HeadingCandidate = { cues, sizeRatio, bold, italic, allCaps, smallCaps, centred };
  if (pattern && cues.includes("pattern")) cand.pattern = pattern;
  return cand;
}

/** The items of a list, those of its inner lists too. */
const itemCount = (items: ListItem[]): number =>
  items.reduce((n, item) => n + 1 + itemCount(item.children?.items ?? []), 0);

/** A label alone ("Chapter 3", "IV.", "SECTION I") that may pair with a title (W-44). */
const isLabel = (c: HeadingCandidate, text: string) =>
  c.pattern === "number" ||
  // W-841 (WP-AP): a chapter word alone ("Chapter" over the title, its number not printed),
  // set as a heading (a cue of its own).
  (c.cues.length > 0 && BARE_CHAPTER_RE.test(text)) ||
  (c.pattern === "chapter" && isScriptLabel(text)) ||
  (c.pattern === "chapter" &&
    patternText(text).some((t) =>
      new RegExp(`^(?:${CHAPTER_WORDS})\\s*${NUMBERING}\\.?$`, "iu").test(t),
    ));

// ---------------------------------------------------------------------------------------------
// Images (W-69, W-79, W-81)

function usableImages(images: RawImage[], ctx: BlockContext): RawImage[] {
  const area = ctx.width * ctx.height;
  return images.filter((im) => {
    const a = im.box.width * im.box.height;
    if (a >= BACKGROUND_AREA * area) return false;
    if (im.box.width >= RULE_ASPECT * im.box.height || im.box.height >= RULE_ASPECT * im.box.width)
      return false;
    return true;
  });
}

const tinyImage = (im: RawImage, ctx: BlockContext) =>
  im.pixelWidth < MIN_IMAGE_PX ||
  im.pixelHeight < MIN_IMAGE_PX ||
  im.box.width * im.box.height < MIN_IMAGE_AREA * ctx.width * ctx.height;

// ---------------------------------------------------------------------------------------------
// Page flags

/**
 * W-843 (WP-AP): an index entry's page numbers that turn over onto the next line ("Africa, 9–10,
 * 13, 15," / "    37, 42–43, 45") continue the entry. L2 is in L1's size, sits just below it
 * (its top above L1's baseline plus two of L1's sizes) and not left of the entry's first line
 * by more than SAME_LEFT_TOL, and either
 * - L1 ends in a comma or a dash and L2 opens with figures (an entry never does after a comma);
 * - L1 ends in a letter (a heading word, "Afrikaner") and L2 is page numbers only; or
 * - L1 ends in a comma or a dash and L2 opens with a roman numeral, set in by a hanging indent
 *   (further right than the entry's first line by more than SAME_LEFT_TOL).
 * A line of page numbers alone higher up (the top of the next column), after an entry ending
 * in a comma, continues it too. W-67 kept each line a paragraph, and the turnover numbers read
 * as entries of their own.
 */
function indexTurnover(entry: Line, a: Line, b: Line, pageLines: Line[]): boolean {
  if (Math.abs(a.size - b.size) > SAME_SIZE_TOL * a.size) return false;
  if (!(b.baseline > a.baseline && b.box.y < a.baseline + 2 * a.size)) return false;
  if (b.box.x < entry.box.x - SAME_LEFT_TOL) return false;
  const end = a.text.trim();
  const start = b.text.trim();
  const comma = /[,–—-]$/u.test(end);
  if (comma && /^\d/u.test(start)) return true;
  if (/\p{L}$/u.test(end) && PAGE_LIST_LINE.test(start)) return true;
  const hangs = b.box.x > entry.box.x + SAME_LEFT_TOL;
  if (comma && /^[ivxlcdm]+(?=[,–-]|$)/u.test(start) && hangs) return true;
  // W-850 (WP-AP): an entry's words turned over at a hanging indent: L1 ends in a word and runs
  // to within an em of its column's right (the furthest right of the lines that start at the
  // entry's left). A head word over its sub-entries ends short of the column's edge.
  if (!hangs || !/\p{L}$/u.test(end) || !/^\p{L}/u.test(start)) return false;
  const right = (l: Line) => l.box.x + l.box.width;
  const column = pageLines.filter((l) => Math.abs(l.box.x - entry.box.x) <= SAME_LEFT_TOL);
  const edge = Math.max(...column.map(right));
  return right(a) >= edge - a.size;
}

/**
 * W-844 (WP-AP): a line of page numbers and ranges only ("124, 125, 126–129,"). The list's
 * commas have a space after them: "80,0" is a decimal (a chart's tick label), not two pages.
 */
const PAGE_LIST_LINE = /^\d+(?:\s*[–-]\s*\d+)?(?:,\s+\d+(?:\s*[–-]\s*\d+)?)*[,.]?$/u;

/** W-67: a back-third page whose lines are mostly short and end in page-number lists. */
function isIndexPage(
  paragraphs: Paragraph[],
  zones: PageZones,
  stats: BookStats,
  ctx: BlockContext,
) {
  if (zones.pageIndex < (2 / 3) * ctx.pageCount) return false;
  const lines = paragraphs.flatMap((p) => p.lines);
  if (lines.length < 5) return false;
  // W-844 (WP-AP): a line whose page-number list turns over counts too.
  const numbered = lines.filter(
    (l) =>
      /[\p{L})][.,]?\s+\d+(?:\s*[–-]\s*\d+)?(?:,\s*\d+(?:\s*[–-]\s*\d+)?)*\.?$|,\s*\d+(?:\s*[–-]\s*\d+)?(?:,\s*\d+(?:\s*[–-]\s*\d+)?)*\.?$/u.test(
        l.text.trim(),
      ) || INDEX_TURNOVER_END.test(l.text.trim()),
  ).length;
  if (numbered <= lines.length / 2) return false;
  // Each line's region is that of the first paragraph that holds it.
  const regionOf = new Map<Line, number>();
  for (const p of paragraphs)
    for (const l of p.lines) if (!regionOf.has(l)) regionOf.set(l, p.region);
  const widths = lineFrame(zones, stats).map((f) => f.right - f.left);
  const short = lines.filter(
    (l) =>
      // W-844 (WP-AP): a line that is all page numbers is an index's turnover, however long.
      l.box.width < 0.75 * (widths[regionOf.get(l) ?? 0] ?? 0) ||
      PAGE_LIST_LINE.test(l.text.trim()),
  ).length;
  return short > lines.length / 2;
}

function lineFrame(zones: PageZones, stats: BookStats) {
  return zones.regions.map((r) => regionFrame(r, stats));
}

/**
 * W-360: the paragraphs of a contents page that are not its contents block, and so read as
 * normal text: with a printed title, those wholly above the title or below the last entry; and
 * any prose paragraph (three or more lines, none an entry, most of CONTENTS_PROSE_WORDS words
 * or more), such as an editorial sharing the page. S16 takes the same block (`contentsLines`).
 */
function contentsOtherText(
  paragraphs: Paragraph[],
  frames: ReturnType<typeof lineFrame>,
  bodySize: number,
): Set<Paragraph> {
  const out = new Set<Paragraph>();
  const title = paragraphs.find((p) => isContentsTitlePara(p, bodySize));
  const entryLines = paragraphs.flatMap((p) =>
    p.lines.filter((l) => contentsEntry(l, frames[p.region])),
  );
  const lastEntry = Math.max(...entryLines.map((l) => l.box.y + l.box.height));
  for (const p of paragraphs) {
    if (p === title) continue;
    const entries = p.lines.filter((l) => contentsEntry(l, frames[p.region])).length;
    if (entries) continue;
    const above = title && p.box.y + p.box.height <= title.box.y;
    const below = title && entryLines.length > 0 && p.box.y >= lastEntry;
    const wordy = p.lines.filter((l) => wordCount(l.text) >= CONTENTS_PROSE_WORDS).length;
    const prose = p.lines.length >= 3 && wordy * 2 >= p.lines.length;
    if (above || below || prose) out.add(p);
  }
  return out;
}

/**
 * W-400: a back-third page of leader-dot entries in alphabetical order is an index page set
 * like a contents page (S16 makes the same call in `findContentsPages`).
 */
function isLeaderIndexPage(
  paragraphs: Paragraph[],
  zones: PageZones,
  stats: BookStats,
  ctx: BlockContext,
) {
  if (zones.pageIndex < INDEX_BACK_SHARE * ctx.pageCount) return false;
  if (paragraphs.some((p) => isContentsTitlePara(p, stats.bodySize))) return false;
  const frames = lineFrame(zones, stats);
  const byRegion = new Map<number, { title: string; x: number; size: number }[]>();
  for (const p of paragraphs)
    for (const l of p.lines) {
      const e = contentsEntry(l, frames[p.region]);
      if (!e) continue;
      const col = byRegion.get(p.region) ?? [];
      col.push({ title: e.title, x: l.box.x, size: l.size });
      byRegion.set(p.region, col);
    }
  return alphabeticalIndex([...byRegion.values()]);
}

/** W-400: an index line's leader dots become the index's comma ("debug . . . . 55" → "debug, 55"). */
function dropLeaders(content: Inline[]): { content: Inline[]; dots: number } {
  let dots = 0;
  const out = content.map((c) => {
    if (c.kind !== "text") return c;
    const text = c.text.replace(/\s*(?:\.\s?){3,}\s*(?=\S)/gu, (m) => {
      dots += (m.match(/\./g) ?? []).length - 1;
      return ", ";
    });
    return { ...c, text };
  });
  return { content: out, dots };
}

/** W-77: detect a printed contents page. */
function isContentsPage(
  paragraphs: Paragraph[],
  zones: PageZones,
  stats: BookStats,
  ctx: BlockContext,
) {
  const frames = lineFrame(zones, stats);
  if (paragraphs.some((p) => isContentsTitlePara(p, stats.bodySize))) return true;
  if (isLeaderIndexPage(paragraphs, zones, stats, ctx)) return false;
  const lines = paragraphs.flatMap((p) => p.lines.map((l) => ({ l, f: frames[p.region] })));
  if (!lines.length) return false;
  const entries = lines.filter(({ l, f }) => contentsEntry(l, f)).length;
  if (entries >= TOC_MIN_ENTRIES && entries >= TOC_MIN_FRACTION * lines.length) return true;
  // Our reading of "a contents page can span several pages": a page after a contents page whose
  // lines are mostly entries or chapter-pattern lines continues it.
  if (ctx.previousContentsPage) {
    const like = lines.filter(({ l, f }) => contentsEntry(l, f) || headingPattern(l.text)).length;
    return like >= TOC_MIN_FRACTION * lines.length;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// S10

/** Two words or more, each opening with a capital, and no stop at the end. */
const inTitleCase = (text: string) =>
  /^\s*\p{Lu}[\p{L}’'-]*(?:\s+\p{Lu}[\p{L}’'-]*)+\s*$/u.test(text);

/** S10 for one page: S9's paragraphs → typed, styled blocks and the page's flags. */
export function classifyBlocks(
  zones: PageZones,
  paragraphs: Paragraph[],
  stats: BookStats,
  ctx: BlockContext,
): PageBlocks {
  const pageIndex = zones.pageIndex;
  let n = 0;
  const id = () => `p${pageIndex + 1}-b${++n}`;
  const frames = lineFrame(zones, stats);
  const contentsPage = isContentsPage(paragraphs, zones, stats, ctx);
  const otherText = contentsPage
    ? contentsOtherText(paragraphs, lineFrame(zones, stats), stats.bodySize)
    : new Set<Paragraph>();
  const leaderIndex = !contentsPage && isLeaderIndexPage(paragraphs, zones, stats, ctx);
  const indexPage = !contentsPage && (leaderIndex || isIndexPage(paragraphs, zones, stats, ctx));
  let leaderChars = 0;
  const blocks: Block[] = [];
  /** Heading candidate per block, before W-44 pairing. */
  const para = new Map<Block, Paragraph>();
  const push = (b: Block, p?: Paragraph) => {
    blocks.push(b);
    if (p) para.set(b, p);
  };

  const plain = (p: Paragraph, lines = p.lines, noJoin = false): ParagraphBlock => {
    const block: ParagraphBlock = {
      kind: "paragraph",
      id: id(),
      pageIndex,
      box: unionBox(lines.map((l) => l.box)),
      lines,
      content: inlineContent(lines, stats),
      flow: flowOf(p),
      ...p.attrs,
    };
    if (noJoin && block.flow) block.flow.noJoin = true;
    return block;
  };

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i] as Paragraph;
    const frame = frames[p.region];
    const text = linesText(p.lines);

    if (contentsPage && !isContentsTitle(text) && !otherText.has(p)) {
      // W-66/W-77: every line of a contents page is an entry (with or without a page number).
      const entries: ContentsEntry[] = [];
      for (const l of p.lines) {
        const e = contentsEntry(l, frame);
        const entry: ContentsEntry = {
          content: e ? [{ kind: "text", text: e.title }] : inlineContent([l], stats),
        };
        if (e) {
          entry.pageNumber = e.page;
          const chars = (t: string) => t.replace(/\s+/gu, "").length;
          entry.leaders = Math.max(0, chars(l.text) - chars(e.title) - chars(e.page));
        }
        entries.push(entry);
      }
      const last = blocks.at(-1);
      if (last?.kind === "contents" && last.flow?.region === p.region) {
        last.entries.push(...entries);
        last.lines = [...(last.lines ?? []), ...p.lines];
        last.box = unionBox([last.box as Box, p.box]);
      } else {
        push({
          kind: "contents",
          id: id(),
          pageIndex,
          box: p.box,
          lines: p.lines,
          entries,
          flow: { ...flowOf(p), noJoin: true },
        });
      }
      continue;
    }
    // W-844 (WP-AP): an index page's title in display type stays a paragraph that can head it.
    if (
      indexPage &&
      p.lines.some((l) => l.size >= DISPLAY_TYPE_RATIO * stats.bodySize) &&
      !/\d$/u.test(text.trim())
    ) {
      push(plain(p), p);
      continue;
    }
    if (indexPage) {
      const pageLines = paragraphs.flatMap((q) => q.lines);
      // W-67: one paragraph per line, never joined.
      for (const l of p.lines) {
        // W-843 (WP-AP): a turnover line of page numbers goes on its entry.
        const last = blocks.at(-1);
        const end = last?.kind === "paragraph" ? last.lines?.at(-1) : undefined;
        if (
          last?.kind === "paragraph" &&
          last.flow?.noJoin &&
          end &&
          ((last.flow.region === p.region &&
            indexTurnover(last.lines?.[0] as Line, end, l, pageLines)) ||
            (l.box.y < end.box.y &&
              /,$/u.test(end.text.trim()) &&
              PAGE_LIST_LINE.test(l.text.trim())))
        ) {
          last.lines = [...(last.lines ?? []), l];
          last.content = inlineContent(last.lines, stats);
          last.box = unionBox([last.box as Box, l.box]);
          if (leaderIndex) {
            const d = dropLeaders(last.content);
            last.content = d.content;
            leaderChars += d.dots;
          }
          continue;
        }
        const b = plain(p, [l], true);
        // W-400: a leader-dot index line reads "debug, 55".
        if (leaderIndex) {
          const d = dropLeaders(b.content);
          b.content = d.content;
          leaderChars += d.dots;
        }
        push(b, p);
      }
      continue;
    }
    // W-65: rows with two or more tab gaps, aligned, in a single-column region.
    const rows = tableRun(paragraphs, i, zones, stats);
    if (rows > 0) {
      const lines = paragraphs.slice(i, i + rows).flatMap((g) => g.lines);
      push({
        kind: "table",
        id: id(),
        pageIndex,
        box: unionBox(lines.map((l) => l.box)),
        lines,
        rows: lines.map(cells),
        flow: { ...flowOf(p), noJoin: true },
      });
      i += rows - 1;
      continue;
    }
    if (p.kind === "code") {
      push({
        kind: "code",
        id: id(),
        pageIndex,
        box: p.box,
        lines: p.lines,
        text: codeText(p.lines),
        flow: flowOf(p),
      });
      continue;
    }
    if (p.kind === "verse") {
      const v: Block = {
        kind: "verse",
        id: id(),
        pageIndex,
        box: p.box,
        lines: p.lines,
        rows: inlineRows(p.lines, stats),
        flow: flowOf(p),
      };
      if (p.attrs.align === "center") v.align = "center";
      else {
        const indents = verseIndents(p.lines, stats);
        if (indents) v.indents = indents;
      }
      push(v, p);
      continue;
    }
    const symbol = p.lines.length === 1 ? sceneSymbol(text) : undefined;
    if (symbol) {
      push({
        kind: "scene-break",
        id: id(),
        pageIndex,
        box: p.box,
        lines: p.lines,
        symbol,
        flow: flowOf(p),
      });
      continue;
    }
    // W-62…W-64: list items.
    if (p.item && !(p.lines.length === 1 && isolatedNumber(p, stats))) {
      const items = [p];
      while (sameList(items, paragraphs[i + items.length]))
        items.push(paragraphs[i + items.length] as Paragraph);
      if (
        (items.length > 1 || p.item.family !== "roman" || nextRoman(p, paragraphs[i - 1])) &&
        !(items.length === 1 && loneAmongParagraphs(p, paragraphs))
      ) {
        push(listBlock(items, id, pageIndex, stats));
        i += items.length - 1;
        continue;
      }
    }
    // W-66: contents entries outside a contents page are kept, never joined.
    if (p.lines.length === 1 && contentsEntry(p.lines[0] as Line, frame)) {
      push(plain(p, p.lines, true), p);
      continue;
    }
    push(plain(p), p);
  }

  // W-42/W-43: heading candidates (off on a contents page except its title).
  const firstText = blocks.find((b) => b.kind === "paragraph" || b.kind === "verse");
  // W-2161, W-1909: under a bulleted list, or an item that wraps, no line opens the page, though it
  // is the first set as a paragraph. A title in capitals and small letters ("Real Rates") may still
  // open it under a numbered item.
  const titled = firstText?.kind === "paragraph" && inTitleCase(inlineText(firstText.content));
  const underList = blocks
    .slice(0, firstText ? blocks.indexOf(firstText) : 0)
    .some(
      (b) =>
        b.kind === "list" &&
        (!b.ordered || (!titled && (b.lines?.length ?? 0) > itemCount(b.items))),
    );
  const pageCtx = underList ? { ...ctx, previousShort: false } : ctx;
  let previous: Block | undefined;
  for (const b of blocks) {
    const before = previous;
    previous = b;
    if (b.kind !== "paragraph") continue;
    const p = para.get(b);
    if (!p || b.flow?.noJoin) continue;
    if (contentsPage && !isContentsTitle(linesText(p.lines)) && !otherText.has(p)) continue;
    const ph = before?.kind === "paragraph" ? before.flow?.heading : undefined;
    const afterLabel =
      ph !== undefined &&
      before?.kind === "paragraph" &&
      isLabel(ph, inlineText(before.content).trim()) &&
      (before.flow?.stepAfter ?? Infinity) <= 2 * Math.max(stats.paraPitch, stats.linePitch);
    const cand = headingCandidate(p, stats, pageCtx, b === firstText, afterLabel);
    if (cand && b.flow) b.flow.heading = cand;
  }
  pairLabels(blocks, stats);
  const images = usableImages(ctx.images ?? [], ctx);
  captions(blocks, images, stats);
  ornaments(blocks, images, zones, stats, ctx, id);
  sceneGaps(blocks, zones, stats, id, ctx.floats ?? []);
  asides(blocks, stats, ctx, id);

  const body = blocks.filter((b) => b.kind !== "scene-gap");
  const last = body.at(-1);
  const bottom = pageIndex % 2 === 0 ? stats.bodyBottom.odd : stats.bodyBottom.even;
  // W-45: the last body block ends above (body bottom − ORPHAN_LINES × LP). The image exception
  // (the next page starts with a tall image) needs the next page and is left to S12/S14.
  // W-623 (WP-AE): the page's notes fill the space below its body: a last block that runs on
  // to within ORPHAN_LINES × LP of the note zone's top leaves no white space.
  const notesTop = zones.notes.length ? Math.min(...zones.notes.map((l) => l.box.y)) : undefined;
  const lastBottom = last?.box ? bottomOf(last.box) : undefined;
  const toNotes =
    notesTop !== undefined &&
    lastBottom !== undefined &&
    lastBottom <= notesTop &&
    lastBottom >= notesTop - ORPHAN_LINES * stats.linePitch;
  const short =
    !last ||
    (lastBottom !== undefined &&
      bottom > 0 &&
      lastBottom < bottom - ORPHAN_LINES * stats.linePitch &&
      !toNotes);
  return {
    pageIndex,
    blocks,
    notes: zones.notes,
    continuesNote: zones.continuesNote,
    contentsPage,
    indexPage,
    ...(leaderChars ? { leaderChars } : {}),
    short,
    endsMidSentence: midSentence(blocks, ctx.images ?? []),
  };
}

/** W-46: the last body text ends in a letter, ",", ";" or a hyphen, with no image below it. */
function midSentence(blocks: Block[], images: RawImage[]): boolean {
  const last = blocks.findLast((b) => b.lines?.length && b.kind !== "scene-gap");
  const line = last?.lines?.at(-1);
  if (!last || !line) return false;
  if (images.some((im) => im.box.y >= bottomOf(line.box))) return false;
  const t = line.text.trimEnd().replace(/\s*\d+$/, "");
  return /[\p{L},;\-‐­]$/u.test(t);
}

// Allow the small baseline drift of line positions rounded to device pixels.
const CODE_PITCH_TOL_PT = 1.5;
const CODE_GAP_TOL_CELLS = 0.2;
const CODE_GAP_MAX_CELLS = 16;

/** W-2146: a column wider than its characters by this share is one of a grid. */
const CODE_GRID_MIN_SHARE = 0.02;
const CODE_GRID_MIN_GAPS = 3;
/** The most of a column that is blank on one side of a word. */
const CODE_GRID_SIDE = 0.15;

/**
 * W-2146: the width of a column where the characters are spread over a grid of wider columns.
 * Each word stands in the middle of its columns, so the middles of two words with one space
 * between them are half of each word's columns and one more apart.
 */
function gridColumn(lines: Line[], width: number): number | undefined {
  const found: number[] = [];
  for (const l of lines)
    for (const [i, r] of l.runs.entries()) {
      const prev = l.runs[i - 1];
      if (!prev || r.gapBefore === "none") continue;
      const gap = r.x - prev.x - prev.width;
      if (gap < 0.5 * width || gap > 1.5 * width) continue;
      const columns = ([...prev.text].length + [...r.text].length) / 2 + 1;
      found.push((r.x + r.width / 2 - prev.x - prev.width / 2) / columns);
    }
  if (found.length < CODE_GRID_MIN_GAPS) return undefined;
  const column = found.sort((a, b) => a - b)[found.length >> 1] as number;
  return column >= (1 + CODE_GRID_MIN_SHARE) * width ? column : undefined;
}

/** W-2146: a run with the blank sides of its first and last column, or the run without a grid. */
const onGrid = (r: LineRun, column: number | undefined): LineRun => {
  if (!column) return r;
  const spare = ([...r.text].length * column - r.width) / 2;
  const side = Math.min(Math.max(0, spare), CODE_GRID_SIDE * column);
  return { ...r, x: r.x - side, width: r.width + 2 * side };
};

/** W-41: lineText normalises gaps to one space. In code a gap spanning
 * whole character cells keeps columns aligned. Only restore spaces, never
 * overwrite text that a later stage changed. */
function codeRow(line: Line, width: number, tol: number): string {
  if (line.dir !== "ltr" || !(width > 0) || !line.runs.length) return line.text;
  let row = "";
  for (const [i, r] of line.runs.entries()) {
    const prev = line.runs[i - 1];
    if (prev && r.gapBefore !== "none") {
      const cells = (r.x - prev.x - prev.width) / width;
      const n = Math.round(cells);
      // Two standard tab stops cover ordinary alignment. A much wider
      // gap may separate columns on the page.
      row += " ".repeat(n >= 2 && n <= CODE_GAP_MAX_CELLS && Math.abs(cells - n) <= tol ? n : 1);
    }
    row += r.text;
  }
  row = row.trim();
  return row.replace(/\s+/gu, " ") === line.text ? row : line.text;
}

/** W-41: keep a blank row when the baseline gap doubles a repeated line pitch. */
function codePitch(lines: Line[]) {
  const steps: number[] = [];
  for (const [i, l] of lines.entries()) {
    const prev = lines[i - 1];
    if (!prev) continue;
    const step = l.baseline - prev.baseline;
    if (step >= l.size && step <= 2 * l.size) steps.push(step);
  }
  const shortest = steps.reduce((a, b) => Math.min(a, b), Infinity);
  const ordinary = steps.filter((step) => step <= shortest + CODE_PITCH_TOL_PT);
  if (ordinary.length >= 2) return ordinary.reduce((sum, n) => sum + n, 0) / ordinary.length;
}

/**
 * W-2068: a listing's rows with their columns in line, where a gap too wide to keep stands
 * before a column (another row starts a piece at the same place). The blank space
 * that runs down the whole listing there is narrowed; undefined when there is no such column, or
 * when the rows don't fit a small screen even so.
 */
function columnRows(lines: Line[], indents: number[], width: number, tol: number) {
  const wide: [number, number][] = [];
  const starts = new Map<number, number>();
  const rows: string[] = [];
  for (const [i, l] of lines.entries()) {
    if (l.dir !== "ltr" || !(width > 0) || !l.runs.length) return;
    let row = " ".repeat(indents[i] as number);
    for (const [k, r] of l.runs.entries()) {
      const prev = l.runs[k - 1];
      if (prev && r.gapBefore !== "none") {
        const cells = (r.x - prev.x - prev.width) / width;
        const n = Math.round(cells);
        const fits = Math.abs(cells - n) <= tol;
        if (n > CODE_GAP_MAX_CELLS) {
          if (!fits) return;
          wide.push([row.length, row.length + n]);
        }
        if (fits && n > 1) starts.set(row.length + n, (starts.get(row.length + n) ?? 0) + 1);
        row += " ".repeat(fits ? Math.max(1, n) : 1);
      }
      row += r.text;
    }
    if (row.trim().replace(/\s+/gu, " ") !== l.text) return;
    rows.push(row.trimEnd());
  }
  if (!wide.some(([, at]) => (starts.get(at) as number) >= 2)) return;
  const longest = Math.max(...rows.map((row) => row.length));
  const blank = (at: number) => rows.every((row) => (row[at] ?? " ") === " ");
  const keep: number[] = [];
  let run = 0;
  for (let at = 0; at < longest; at++) {
    run = blank(at) && wide.some(([a, b]) => at >= a && at < b) ? run + 1 : 0;
    if (run <= CODE_COLUMN_GAP) keep.push(at);
  }
  if (keep.length > CODE_ALIGNED_MAX_CHARS) return;
  return rows.map((row) =>
    keep
      .map((at) => row[at] ?? "")
      .join("")
      .trimEnd(),
  );
}

/** W-41: each line keeps its leading spaces, from its left over the mono character width. */
function codeText(lines: Line[]): string {
  const charWidth =
    lines.flatMap((l) => l.runs).reduce((w, r) => w + r.width, 0) /
    Math.max(
      1,
      lines.flatMap((l) => l.runs).reduce((c, r) => c + [...r.text].length, 0),
    );
  const pitch = codePitch(lines);
  const column = gridColumn(lines, charWidth);
  const seated = column
    ? lines.map((l) => ({ ...l, runs: l.runs.map((r) => onGrid(r, column)) }))
    : lines;
  const start = (l: Line) => (column && l.runs[0] ? l.runs[0].x : l.box.x);
  const left = Math.min(...seated.map(start));
  const cell = column ?? charWidth;
  // W-2146: with the column known, every gap is a count of columns.
  const tol = column ? 0.5 : CODE_GAP_TOL_CELLS;
  const indents = seated.map((l) => Math.max(0, Math.round((start(l) - left) / (cell || 1))));
  const rows =
    columnRows(seated, indents, cell, tol) ??
    seated.map((l, i) => " ".repeat(indents[i] as number) + codeRow(l, cell, tol));
  return lines
    .map((l, i) => {
      const previous = lines[i - 1];
      const blank =
        previous &&
        pitch &&
        Math.abs(l.baseline - previous.baseline - 2 * pitch) <= CODE_PITCH_TOL_PT;
      return (blank ? "\n" : "") + rows[i];
    })
    .join("\n");
}

// --- Tables (W-65) ---------------------------------------------------------------------------

const tabXs = (l: Line) => l.runs.filter((r) => r.gapBefore === "tab").map((r) => r.x);

function cells(l: Line): string[] {
  const out: string[] = [];
  for (const r of l.runs) {
    if (!out.length || r.gapBefore === "tab") out.push(r.text);
    else out[out.length - 1] += (r.gapBefore === "space" ? " " : "") + r.text;
  }
  return out.map((c) => c.trim());
}

/**
 * The number of paragraphs from i whose lines form a table, or 0: every line has two or more
 * tab gaps aligned with the first row's (W-65). S9 may have grouped the rows as one verse or
 * prose block, so lines are counted, not paragraphs.
 */
function tableRun(paragraphs: Paragraph[], i: number, zones: PageZones, stats: BookStats): number {
  const p = paragraphs[i] as Paragraph;
  const region = zones.regions[p.region];
  if (!region || !singleColumn(region, zones.regions)) return 0;
  const tol = TABLE_ALIGN_TOL * stats.bodySize;
  const firstXs = tabXs(p.lines[0] as Line);
  if (firstXs.length < 2) return 0;
  // W-65 (changed in round A): a row lines up with any row already in the table, not only the
  // first: a header of merged cells ("Stand count (plants/plot)") sits over columns the data
  // rows split further, and the table was cut after its header.
  const known = [...firstXs];
  const isRow = (l: Line) => {
    const xs = tabXs(l);
    return (
      xs.length >= 2 && xs.filter((x) => known.some((f) => Math.abs(f - x) <= tol)).length >= 2
    );
  };
  // W-65 (changed in round A): a short label line with no cells ("Planting method", "Country")
  // in the row-header column between rows heads a group of rows, and stays in the table when rows follow it; it cut a
  // full-page table into pieces, each too short to be one, read as loose lines.
  // It sits in the row-header column: it ends before the first cell of the rows.
  const isLabel = (l: Line) =>
    tabXs(l).length === 0 &&
    words(l.text) <= TABLE_LABEL_MAX_WORDS &&
    l.box.x + l.box.width <= Math.min(...known) + tol;
  // A paragraph is rows, with label lines among them, but never ends on a label unless rows
  // follow in the next one (S9 may group a label with the rows under it, or keep it alone).
  const rowsOf = (q: Paragraph | undefined): boolean =>
    !!q &&
    q.region === p.region &&
    q.lines.some(isRow) &&
    q.lines.every((l) => isRow(l) || isLabel(l));
  let k = i;
  let rows = 0;
  let prose = 0;
  while (k < paragraphs.length) {
    const q = paragraphs[k] as Paragraph;
    if (q.region !== p.region) break;
    const labelsOnly = k > i && q.lines.length <= 2 && q.lines.every(isLabel);
    if (labelsOnly) {
      if (!rowsOf(paragraphs[k + 1])) break;
      k++;
      continue;
    }
    if (!rowsOf(q)) break;
    if (isLabel(q.lines.at(-1) as Line) && !rowsOf(paragraphs[k + 1])) break;
    const data = q.lines.filter(isRow);
    for (const l of data) known.push(...tabXs(l));
    rows += data.length;
    // Our reading of "mostly not prose": a row with a cell of eight or more words is prose.
    prose += q.lines.filter((l) => cells(l).some((c) => words(c) >= 8)).length;
    k++;
  }
  return rows >= TABLE_MIN_ROWS && prose <= TABLE_MAX_PROSE_FRACTION * rows ? k - i : 0;
}

function singleColumn(region: Region, regions: Region[]): boolean {
  return regions.filter((r) => r.band === region.band).length === 1;
}

// --- Lists (W-62…W-64) -----------------------------------------------------------------------

function romanValue(s: string): number {
  const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let total = 0;
  const t = s.toLowerCase();
  for (let i = 0; i < t.length; i++) {
    const a = v[t[i] as string] ?? 0;
    const b = v[t[i + 1] as string] ?? 0;
    total += a < b ? -a : a;
  }
  return total;
}

const markerCore = (m: string) => m.replace(/[().[\]]/g, "");

/**
 * W-1451 (new in WP-DW): a numbered item alone ("(3) Using the bound …") whose neighbour number
 * ("(2)", "(4)") opens a paragraph on the page that is no list item stays a paragraph like it:
 * the points of a proof typeset as paragraphs, of which the one-line ones S9 took for items and
 * each made a list of one.
 */
function loneAmongParagraphs(p: Paragraph, paragraphs: Paragraph[]): boolean {
  const item = p.item;
  if (item?.family !== "digit") return false;
  const m = /^(\D*)(\d{1,3})(\D*)$/u.exec(item.marker.trim());
  if (!m) return false;
  const n = Number(m[2]);
  const forms = [n - 1, n + 1].filter((k) => k > 0).map((k) => `${m[1]}${k}${m[3]}`);
  return paragraphs.some(
    (q) =>
      q !== p &&
      !q.item &&
      forms.some((f) => {
        const t = (q.lines[0]?.text ?? "").trimStart();
        return t.startsWith(f) && /^\s/u.test(t.slice(f.length));
      }),
  );
}

/**
 * W-1906: a roman item alone in its list ("iii)") goes on the count of the item right above it at
 * its left ("ii)"), which stands in the list before as a second level: an item, no paragraph.
 */
function nextRoman(p: Paragraph, above: Paragraph | undefined): boolean {
  if (!p.item || above?.item?.family !== "roman" || above.region !== p.region) return false;
  return (
    Math.abs(above.item.left - p.item.left) <= SAME_LEFT_TOL &&
    romanValue(markerCore(p.item.marker)) === romanValue(markerCore(above.item.marker)) + 1
  );
}

function sameList(items: Paragraph[], next: Paragraph | undefined): boolean {
  const first = items[0] as Paragraph;
  const prev = items.at(-1) as Paragraph;
  if (!next?.item || !first.item || next.region !== first.region || next.kind !== "prose")
    return false;
  // (Changed in check round) Items share the list's type size: "3. Experiments and Results" in
  // a larger size after items "1. …" and "2. …" is a section heading.
  if (Math.abs(next.size - prev.size) > 0.1 * prev.size) return false;
  // W-290 (WP-F4): a centred one-line item clear of the list's left edge, ending in no
  // sentence stop, never continues a list set flush ("III. CLASSES AND …" centred under a
  // bullet list): list items share their list's left edge; such a line is a section head
  // (W-64 judges it alone). Full or justified items S9 also calls centred stay in the list.
  if (centredHead(next, first)) return false;
  if (next.item.family !== first.item.family) {
    // A nested list of another family sits deeper than the item above.
    return next.item.left >= (prev.item?.left ?? 0) + 0.9 * next.size;
  }
  if (first.item.family === "roman") {
    return (
      romanValue(markerCore(next.item.marker)) ===
      romanValue(markerCore(prev.item?.marker ?? "")) + 1
    );
  }
  return true;
}

/** W-290: a centred head starts at least this many ems right of its list's left edge. */
const CENTRED_HEAD_INSET_EM = 2;

/** W-290: a centred one-line item set well in from a flush list's left edge, with no stop. */
function centredHead(next: Paragraph, first: Paragraph): boolean {
  if (next.attrs.align !== "center" || first.attrs.align === "center") return false;
  if (next.lines.length !== 1 || /[.!?;:,]$/u.test(linesText(next.lines))) return false;
  return (next.item?.left ?? 0) >= (first.item?.left ?? 0) + CENTRED_HEAD_INSET_EM * next.size;
}

/** W-64: a numbered one-item "list" that is centred or isolated is a heading candidate. */
function isolatedNumber(p: Paragraph, stats: BookStats): boolean {
  if (!p.item || p.item.family === "bullet") return false;
  const text = linesText(p.lines);
  if (p.attrs.align === "center") return true;
  // W-1896: nor a heading when it ends as an item in a sentence ("1. Assess;"), as in W-42.
  if (/[;,]$/u.test(text)) return false;
  const iso =
    (p.stepBefore ?? Infinity) >= stats.paraPitch && (p.stepAfter ?? Infinity) >= stats.paraPitch;
  return iso && words(text) <= 3;
}

function listBlock(
  items: Paragraph[],
  id: () => string,
  pageIndex: number,
  stats: BookStats,
): ListBlock {
  const ordered = (f: string) => f !== "bullet";
  const root: ListBlock = {
    kind: "list",
    id: id(),
    pageIndex,
    ordered: ordered(items[0]?.item?.family ?? "bullet"),
    items: [],
    box: unionBox(items.map((p) => p.box)),
    lines: items.flatMap((p) => p.lines),
    flow: flowOf(items.at(-1) as Paragraph),
  };
  // Nesting: an item at least 1 em deeper than the item above nests inside it, up to 3 levels.
  const stack: Array<{ list: ListBlock; left: number }> = [
    { list: root, left: items[0]?.item?.left ?? 0 },
  ];
  for (const p of items) {
    const marker = p.item?.marker ?? "";
    const left = p.item?.left ?? 0;
    const em = p.size || stats.bodySize;
    while (stack.length > 1 && left < (stack.at(-1) as { left: number }).left - 0.5 * em)
      stack.pop();
    let top = stack.at(-1) as { list: ListBlock; left: number };
    const parent = top.list.items.at(-1);
    if (parent && left >= top.left + em && stack.length < 3) {
      // W-2116: an item less deep than the one before, but still under the same parent, goes on
      // with the parent's list. A second list in its place would drop the first one's text.
      const child: ListBlock = parent.children ?? {
        kind: "list",
        id: id(),
        pageIndex,
        ordered: ordered(p.item?.family ?? "bullet"),
        items: [],
      };
      parent.children = child;
      stack.push({ list: child, left });
      top = stack.at(-1) as { list: ListBlock; left: number };
    }
    top.list.items.push({
      marker,
      content: itemContent(p, stats),
      lines: p.lines,
    } satisfies ListItem);
  }
  return root;
}

/** The item's text without its marker. */
function itemContent(p: Paragraph, stats: BookStats): Inline[] {
  const content = inlineContent(p.lines, stats);
  const marker = p.item?.marker ?? "";
  // W-1917: the marker's letters can stand in more than one run ("25" bold, its full stop plain).
  let left = marker;
  let k = 0;
  for (; left && k < content.length; k++) {
    const run = content[k];
    if (run?.kind !== "text") return content;
    const text = run.text;
    if (text.startsWith(left)) {
      const rest = text.slice(left.length).trimStart();
      if (rest) content[k] = { ...run, text: rest };
      content.splice(0, rest ? k : k + 1);
      return content;
    }
    if (!text || !left.startsWith(text)) return content;
    left = left.slice(text.length);
  }
  return content;
}

// --- W-38 verse indents -----------------------------------------------------------------------

/**
 * W-38 (changed after KOReader review): each verse row's indent from the block's left, in steps
 * of VERSE_INDENT_STEP_EM (at most VERSE_MAX_INDENT steps), so alternating and hanging indents
 * survive. Undefined when every row starts at the same left.
 */
export function verseIndents(lines: Line[], stats: BookStats): number[] | undefined {
  if (lines.length === 0) return undefined;
  const left = Math.min(...lines.map((l) => l.box.x));
  const step = VERSE_INDENT_STEP_EM * stats.bodySize;
  const indents = lines.map((l) => {
    const off = l.box.x - left;
    if (off <= SAME_LEFT_TOL) return 0;
    return Math.min(VERSE_MAX_INDENT, Math.max(1, Math.round(off / step)));
  });
  return indents.some((n) => n > 0) ? indents : undefined;
}

// --- W-44 label + title ------------------------------------------------------------------------

function pairLabels(blocks: Block[], stats: BookStats) {
  for (let i = 0; i + 1 < blocks.length; i++) {
    const a = blocks[i] as Block;
    const b = blocks[i + 1] as Block;
    if (a.kind !== "paragraph" || b.kind !== "paragraph") continue;
    const cb = b.flow?.heading;
    // W-44 asks only that the title be in a heading style: a lone label line ("I.") with no
    // cue of its own still pairs with the title below it (our reading).
    const aText = inlineText(a.content).trim();
    const ca =
      a.flow?.heading ??
      ((a.lines?.length ?? 0) === 1 && headingPattern(aText) === "number"
        ? ({
            cues: [],
            sizeRatio: 1,
            bold: false,
            italic: false,
            allCaps: false,
            smallCaps: false,
            centred: false,
            pattern: "number",
          } satisfies HeadingCandidate)
        : undefined);
    if (!ca || !cb || a.flow?.region !== b.flow?.region) continue;
    if (!isLabel(ca, aText) || cb.pattern === "number" || cb.pattern === "chapter") continue;
    // W-44 (changed after KOReader review): "within 2 × PP" is measured from the label's
    // baseline to the top of the title's first line, so a large title below a small label
    // ("CHAPTER I" at 10 pt over a 17 pt title) is not pushed out of reach by its own size.
    const titleSize = b.lines?.[0]?.size ?? 0;
    // (Changed in WP-F3) or of the title's own line pitch (its baseline step, or its size for
    // one line): the white space above a display title grows with its size (a 15 pt
    // "CHAPTER 2" 62 pt above the top of a 28 pt title set on a 33 pt pitch).
    const [t0, t1] = b.lines ?? [];
    const titlePitch = t0 && t1 ? Math.max(t1.baseline - t0.baseline, 0) : titleSize;
    const reach = 2 * Math.max(stats.paraPitch, stats.linePitch, titlePitch);
    if ((a.flow?.stepAfter ?? Infinity) - titleSize > reach) continue;
    if (!cb.cues.includes("size") && !cb.cues.includes("style")) continue;
    cb.label = a.content;
    b.lines = [...(a.lines ?? []), ...(b.lines ?? [])];
    b.box = unionBox([a.box as Box, b.box as Box]);
    if (b.flow && a.flow) {
      if (a.flow.stepBefore === undefined) delete b.flow.stepBefore;
      else b.flow.stepBefore = a.flow.stepBefore;
    }
    if (a.align === "center") b.align = "center";
    blocks.splice(i, 1);
  }
}

// --- W-81 captions -----------------------------------------------------------------------------

function captions(blocks: Block[], images: RawImage[], stats: BookStats) {
  const reach = CAPTION_MAX_GAP_LP * stats.linePitch;
  const CAPTION_WORD = /^(figure|fig\.|plate|table|map|illustration)\b/i;
  for (const im of images) {
    const below = blocks.find(
      (b) =>
        b.kind === "paragraph" &&
        b.box &&
        b.box.y >= bottomOf(im.box) - 1 &&
        b.box.y - bottomOf(im.box) <= reach &&
        b.box.x < im.box.x + im.box.width &&
        b.box.x + b.box.width > im.box.x,
    ) as ParagraphBlock | undefined;
    const above = blocks.findLast(
      (b) =>
        b.kind === "paragraph" &&
        b.box &&
        bottomOf(b.box) <= im.box.y + 1 &&
        im.box.y - bottomOf(b.box) <= reach,
    ) as ParagraphBlock | undefined;
    const fits = (b: ParagraphBlock, requireWord: boolean) => {
      const text = inlineText(b.content);
      const box = b.box as Box;
      const word = CAPTION_WORD.test(text);
      if (requireWord) return /^table\b/i.test(text);
      const centredUnder =
        box.x >= im.box.x - 1 &&
        box.x + box.width <= im.box.x + im.box.width + 1 &&
        Math.abs(box.x + box.width / 2 - (im.box.x + im.box.width / 2)) <= 0.1 * im.box.width;
      const smaller = (b.lines?.[0]?.size ?? stats.bodySize) < stats.bodySize;
      return word || smaller || centredUnder;
    };
    const cap =
      below && fits(below, false) ? below : above && fits(above, true) ? above : undefined;
    if (cap?.flow && !cap.flow.captionOf) {
      cap.flow.captionOf = im.id;
      cap.flow.noJoin = true;
      delete cap.flow.heading;
    }
  }
}

// --- W-68…W-70 scene breaks --------------------------------------------------------------------

// W-69: in the closing credits of translated picture books a badge and
// the terms printed below it can link to the same destination. Leave
// the badge to S16, even when its link covers only part of the picture.
function linkedCreditBadge(box: Box, zones: PageZones, ctx: BlockContext) {
  const links = ctx.links;
  if (!links?.length || zones.pageIndex !== ctx.pageCount - 1 || ctx.width <= ctx.height)
    return false;
  const covers = (b: Box, link: PdfLink) => {
    const x = link.box.x + link.box.width / 2,
      y = link.box.y + link.box.height / 2;
    return x >= b.x && x <= b.x + b.width && y >= b.y && y <= bottomOf(b);
  };
  const badge = links.find((link) => link.url && covers(box, link));
  if (!badge) return false;
  const lines = zones.regions.flatMap((r) => r.lines);
  return (
    lines.some((l) => l.baseline < box.y && /\btranslated by\b/iu.test(l.text)) &&
    links.some(
      (link) =>
        link !== badge &&
        link.url === badge.url &&
        lines.some((l) => l.baseline > bottomOf(box) && covers(l.box, link)),
    )
  );
}

// W-69. PDF rules and chart fills can be made of thousands of tiny images.
// Sort them by row and edge so each one only has to check its neighbour.
function tiledImages(ctx: BlockContext): Set<RawImage> {
  const row = (im: RawImage) => Math.round(im.box.y + im.box.height / 2);
  const pieces = (ctx.images ?? []).filter((im) => tinyImage(im, ctx));
  pieces.sort((a, b) => row(a) - row(b) || a.box.x - b.box.x);
  const tiled = new Set<RawImage>();
  for (const [i, piece] of pieces.entries()) {
    const next = pieces[i + 1];
    if (!next || row(piece) !== row(next)) continue;
    if (next.box.x - (piece.box.x + piece.box.width) < 1) {
      tiled.add(piece);
      tiled.add(next);
    }
  }
  return tiled;
}

function ornaments(
  blocks: Block[],
  images: RawImage[],
  zones: PageZones,
  stats: BookStats,
  ctx: BlockContext,
  id: () => string,
) {
  const max = ORNAMENT_MAX_EM * stats.bodySize;
  const m = pageMargins(stats, zones.pageIndex);
  const tiled = tiledImages(ctx);
  const usable = new Set(images);
  for (const im of ctx.images ?? []) {
    if (tiled.has(im) || (!usable.has(im) && !tinyImage(im, ctx))) continue;
    if (im.box.width > max || im.box.height > max) continue;
    const centre = im.box.x + im.box.width / 2;
    const textCentre = m.left + m.width / 2;
    if (Math.abs(centre - textCentre) > 0.1 * m.width) continue;
    // A symbol inside a captured chart belongs to the chart (W-69).
    if (
      ctx.floats?.some(
        (f) =>
          f.x <= im.box.x &&
          f.y <= im.box.y &&
          f.x + f.width >= im.box.x + im.box.width &&
          bottomOf(f) >= bottomOf(im.box),
      )
    )
      continue;
    // Alone: no text line beside it.
    const beside = zones.regions.some((r) =>
      r.lines.some((l) => l.box.y < bottomOf(im.box) && bottomOf(l.box) > im.box.y),
    );
    if (beside || linkedCreditBadge(im.box, zones, ctx)) continue;
    const at = blocks.findIndex((b) => b.box && b.box.y >= bottomOf(im.box));
    if (at <= 0) continue; // between paragraphs only
    const prev = blocks[at - 1] as Block;
    blocks.splice(at, 0, {
      kind: "scene-break",
      id: id(),
      pageIndex: zones.pageIndex,
      box: im.box,
      imageId: im.id,
      flow: { region: prev.flow?.region ?? 0, endsSentence: true, lastLineSpare: 0, noJoin: true },
    });
  }
}

/** W-1448: a statement's or a proof's label opening a paragraph ("Theorem 2.1.", "Proof."). */
const STATEMENT_OPENER =
  /^\s*(?:(?:theorem|lemma|proposition|corollary|definition|remark|assumption|claim|conjecture|example)\s+(?:\p{Lu}|\d{1,2})(?:\.\d{1,2}){0,3}\b|proof\b\s*[.:(])/iu;

/**
 * W-1448 (new in WP-DW): a gap between two blocks is no scene break when the text runs on
 * across it or it sets a part apart: the block before ends mid-sentence ("Thus,", a display's
 * lead-in), the block after opens in lower case ("where …"), either is a list, a verse block, a
 * centred line or small type (a caption, a display set as text), or the block after opens with
 * a statement's label ("Theorem 2.", "Proof."). A paper's space around its displays, lists and
 * statements was read as a story's break.
 */
function gapInStatement(a: Block, b: Block): boolean {
  if (a.flow?.endsSentence === false) return true;
  const start = b.lines?.[0]?.text ?? "";
  if (/^\s*\p{Ll}/u.test(start)) return true;
  if (STATEMENT_OPENER.test(start)) return true;
  const apart = (x: Block) =>
    x.kind === "list" ||
    x.kind === "verse" ||
    (x.kind === "paragraph" &&
      (x.small === true || (x.align === "center" && (x.lines?.length ?? 0) <= 1)));
  return apart(a) || apart(b);
}

/**
 * W-1449 (new in WP-DW): in a book of statements and proofs (MATHS_STATEMENTS_MIN numbered
 * statement labels or more, and a proof), a gap is the space a paper sets around its parts,
 * never a story's scene break: each gap becomes the next paragraph's space before.
 */
export function statementBookGaps(pages: Array<{ blocks: Block[] }>): number {
  let labels = 0;
  let proofs = 0;
  for (const p of pages)
    for (const b of p.blocks) {
      if (b.kind !== "paragraph") continue;
      const start = b.lines?.[0]?.text ?? "";
      if (!STATEMENT_OPENER.test(start)) continue;
      if (/^\s*proof\b/iu.test(start)) proofs++;
      else labels++;
    }
  if (labels < MATHS_STATEMENTS_MIN || proofs === 0) return 0;
  let n = 0;
  for (const p of pages) {
    const out: Block[] = [];
    for (let i = 0; i < p.blocks.length; i++) {
      const b = p.blocks[i] as Block;
      if (b.kind !== "scene-gap") {
        out.push(b);
        continue;
      }
      const next = p.blocks[i + 1];
      if (next?.kind === "paragraph") {
        next.gapBefore = true;
        next.statementGap = true;
      }
      n++;
    }
    p.blocks = out;
  }
  return n;
}

function sceneGaps(
  blocks: Block[],
  zones: PageZones,
  stats: BookStats,
  id: () => string,
  floats: Box[],
) {
  const LP = stats.linePitch;
  const PP = stats.paraPitch;
  const sceneStep = Math.max(SCENE_GAP_PP * PP, 2 * LP);
  const markStep = 1.2 * Math.max(PP, LP);
  const isHeading = (b: Block | undefined) =>
    !b ||
    (b.kind === "paragraph" && b.flow?.heading !== undefined) ||
    b.kind === "figure" ||
    b.kind === "scene-break";
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    const a = blocks[i - 1] as Block;
    const step = b.flow?.stepBefore;
    if (step === undefined || a.flow?.region !== b.flow?.region) continue;
    if (isHeading(a) || isHeading(b)) continue;
    // W-70 (changed in X4 round): the space a float (a display equation, a figure) took out of
    // the text is the float's, not a scene break.
    if (a.box && b.box) {
      const top = bottomOf(a.box);
      const end = b.box.y;
      const left = Math.min(a.box.x, b.box.x);
      const right = Math.max(a.box.x + a.box.width, b.box.x + b.box.width);
      const across = (f: Box) => f.x < right && f.x + f.width > left;
      if (floats.some((f) => f.y < end && f.y + f.height > top && across(f))) continue;
    }
    // The note zone counts as touching only for the page's last block, which is never between.
    const wide = step > sceneStep && i < blocks.length - 1 + (zones.notes.length ? 0 : 1);
    const scene = wide && !gapInStatement(a, b);
    // W-1448: the gap kept no break, but S14 still reads the paragraph as after one (W-42).
    if (wide && !scene && b.kind === "paragraph") b.statementGap = true;
    if (scene) {
      blocks.splice(i, 0, {
        kind: "scene-gap",
        id: id(),
        pageIndex: zones.pageIndex,
        box: {
          x: a.box?.x ?? 0,
          y: bottomOf(a.box as Box),
          width: 0,
          height: (b.box?.y ?? 0) - bottomOf(a.box as Box),
        },
        flow: { region: b.flow?.region ?? 0, endsSentence: true, lastLineSpare: 0, noJoin: true },
      });
      i++;
    } else if (step > markStep && b.kind === "paragraph") {
      b.gapBefore = true;
    }
  }
}

// --- W-27 asides -------------------------------------------------------------------------------

/** W-2333: a bold group of lines this many times the body's size is a title. */
const ASIDE_TITLE_SIZE = 1.4;
/** W-1776: a cut paragraph's lines, save its last, reach this share of the widest one. */
const CUT_LINE_SHARE = 0.8;

/** W-1776: only the paragraph number projects beyond the margin of the running text. */
function hangingNumber(lines: Line[], other: Block): boolean {
  const [first, ...more] = other.lines ?? [];
  const [label, body] = first?.runs ?? [];
  if (!label || !body?.text.trim() || !/^\d+(?:\.\d+)+$/u.test(label.text.trim())) return false;
  return [...lines, ...more].every(
    (line) =>
      Math.abs(line.box.x - body.x) <= SAME_LEFT_TOL &&
      line.runs[0]?.font === body.font &&
      Math.abs(line.size - body.size) <= SAME_SIZE_TOL * body.size,
  );
}

/**
 * W-1776: a page's last or first block, in filled lines, that the page's edge cuts in the middle
 * of a sentence. A caption that ends the page is not cut: it has no full stop of its own.
 */
function cutByPage(b: Block, blocks: Block[]): "running" | "numbered" | undefined {
  const lines = b.lines ?? [];
  const text = lines[0]?.text.trim() ?? "";
  const cut =
    (b.flow?.stepAfter === undefined && !b.flow?.endsSentence) ||
    (b.flow?.stepBefore === undefined && /^\P{L}*\p{Ll}/u.test(text));
  const width = Math.max(...lines.map((l) => l.box.width));
  if (!cut || CAPTION_OPENS.test(text)) return undefined;
  if (lines.slice(0, -1).some((l) => l.box.width < CUT_LINE_SHARE * width)) return undefined;
  // Set in from the text round it, it is an example or a definition that runs over the page.
  // A hanging number alone makes the following paragraph look wider than its preceding text.
  let numbered = false;
  for (const o of blocks) {
    if (o === b || o.kind !== "paragraph" || !o.box || !b.box) continue;
    const right = o.box.x + o.box.width - (b.box.x + b.box.width);
    if (b.box.x - o.box.x <= SAME_LEFT_TOL || right <= -SAME_LEFT_TOL) continue;
    if (blocks[0] !== b || !/^\p{Ll}/u.test(text) || !hangingNumber(lines, o)) return undefined;
    numbered = true;
  }
  return numbered ? "numbered" : "running";
}

/** W-2333: a title in a few bold lines clearly larger than the text is no sidebar. */
export function boldTitle(lines: Line[], bodySize: number): boolean {
  return (
    lines.length <= HEADING_MAX_LINES &&
    lines.every(
      (l) =>
        l.size >= ASIDE_TITLE_SIZE * bodySize &&
        l.runs.every((r) => !r.text.trim() || r.style.bold),
    )
  );
}

function asides(blocks: Block[], stats: BookStats, ctx: BlockContext, id: () => string) {
  if (!ctx.fonts) return;
  const fonts = ctx.fonts;
  const bodyFamily = fontFamily(stats.bodyFont);
  const PP = stats.paraPitch;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    // Our reading of W-27's "group of lines": at least two. A lone display line ("PREFACE.")
    // in another face is a title, not a sidebar.
    if (
      b.kind !== "paragraph" ||
      !b.lines ||
      b.lines.length < 2 ||
      b.flow?.heading ||
      (b.lines[0]?.caption && b.lines.every((l) => l.caption === b.lines?.[0]?.caption)) ||
      b.flow?.captionOf
    )
      continue;
    const m = pageMargins(stats, b.pageIndex);
    const box = b.box as Box;
    const inset = 2 * stats.bodySize;
    if (box.x - m.left < inset || m.right - (box.x + box.width) < inset) continue;
    const runs = b.lines.flatMap((l) => l.runs).filter((r) => r.text.trim());
    const families = new Set(runs.map((r) => fontFamily(fonts[r.font]?.name ?? "")));
    // Our reading: a different family is required (a smaller inset size alone is a block quote).
    if (!bodyFamily || families.has(bodyFamily)) continue;
    if ((b.flow?.stepBefore ?? Infinity) < PP || (b.flow?.stepAfter ?? Infinity) < PP) continue;
    // W-1776: text that the page's edge cuts in the middle of a sentence is running text.
    const cut = cutByPage(b, blocks);
    if (cut) {
      // S9 saw the same apparent indent. A continuation at the text margin is plain prose.
      if (cut === "numbered") b.blockquote = undefined;
      continue;
    }
    if (boldTitle(b.lines, stats.bodySize)) continue;
    const aside: Block = {
      kind: "aside",
      id: id(),
      pageIndex: b.pageIndex,
      box,
      lines: b.lines,
      blocks: [b],
      flow: b.flow,
    };
    const prev = blocks[i - 1];
    const next = blocks[i + 1];
    // Placed after the paragraph it interrupts: the two halves are rejoined around it.
    if (
      prev?.kind === "paragraph" &&
      next?.kind === "paragraph" &&
      !prev.flow?.endsSentence &&
      !prev.flow?.heading &&
      !next.flow?.heading &&
      !next.indented &&
      // W-466 (WP-W2): the second half is body text; a line in the inset's own face after it
      // (a quotation's "(Author 2002, 141)") is no part of the paragraph.
      (next.lines ?? [])
        .flatMap((l) => l.runs)
        .some((r) => r.text.trim() && fontFamily(fonts[r.font]?.name ?? "") === bodyFamily)
    ) {
      prev.content = [...prev.content, { kind: "text", text: " " }, ...next.content];
      prev.lines = [...(prev.lines ?? []), ...(next.lines ?? [])];
      if (prev.flow && next.flow) {
        prev.flow.endsSentence = next.flow.endsSentence;
        prev.flow.lastLineSpare = next.flow.lastLineSpare;
      }
      blocks.splice(i, 2, aside);
    } else blocks[i] = aside;
  }
}
