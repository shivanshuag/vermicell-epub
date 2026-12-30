// S14 Headings, chapters and levels (W-54…W-58, with W-44's label + title merge and the nav
// targets and nesting of W-101). A whole-book pass over the joined block stream: heading
// candidates from S10 are `heading` blocks; this pass decides which of them are headings, at
// what level, where chapters start, and which block each nav entry points at.
//
// W-58 (behaviours we do not adopt) holds by omission: no chapter-count target, no forced
// breaks before short paragraphs, no nav built from link texts.

import {
  DISPLAY_TYPE_RATIO,
  FRONT_MATTER_PAGES,
  HEADING_MAX_LINES,
  HEADING_MAX_WORDS,
  HEADING_SIZE_RATIO,
  LINK_DEST_Y_TOL,
  MAX_HEADING_LEVELS,
  MIN_CHAPTERS,
  NAV_MAX_DEPTH,
  OUTLINE_MIN_ENTRIES,
  OUTLINE_TITLE_MATCH,
  SAME_LEFT_TOL,
  SAME_SIZE_TOL,
} from "../constants.ts";
import type {
  Block,
  BookStats,
  HeadingBlock,
  Inline,
  Line,
  ListBlock,
  ListItem,
  OutlineEntry,
  ParagraphBlock,
  VerseBlock,
} from "../types.ts";
import { allBold } from "./s9-paragraphs.ts";
import { boldTitle } from "./s10-block-types.ts";
import { bylines } from "./s14-bylines.ts";
import { chapterSeries, numberValue } from "./s14-chapter-series.ts";
import { leadSentences } from "./s14-lead-sentences.ts";
import { loneNumbers } from "./s14-lone-numbers.ts";
import { longTitle, sameWords } from "./s14-long-titles.ts";
import { missedHeads } from "./s14-missed-heads.ts";
import { outlineText } from "./s14-outline-text.ts";
import { evenSeries } from "./s14-series-levels.ts";
import { signatures } from "./s14-signatures.ts";
import { speakerLabels } from "./s14-speaker-labels.ts";
import { stressedPlaces } from "./s14-stress.ts";
import { isContentsTitle } from "./s16-contents.ts";
import { CAPTION_OPENS, CAPTION_START } from "./s16-floats.ts";
import { opensReferences, referenceTitle } from "./s16-references.ts";
import { isAllCaps, isScriptChapter, isScriptLabel, wordCount } from "./scripts.ts";

export interface HeadingsInput {
  /** The block stream after S12/S13, in reading order. */
  blocks: Block[];
  outline: OutlineEntry[];
  /** W-14 (S4). */
  outlineUsable: boolean;
  /** Tagged mode (W-15): `heading` blocks with source "tags" carry their levels. */
  tagged?: boolean;
  stats: Pick<BookStats, "bodySize" | "linePitch" | "paraPitch"> &
    Partial<Pick<BookStats, "odd" | "even">> & { bodyFont?: string };
  /** Pages that end with a W-45 soft break, for W-57's last resort. */
  shortPages?: ReadonlySet<number>;
  /** The book's title (caller's or the PDF's), to tell title-page text from chapters. */
  title?: string;
}

export interface NavEntry {
  label: string;
  /** The id of the block the entry points at: the heading itself, or W-54's anchor block. */
  target: string;
  /** Nav depth, 1-based, never skipping a level (W-101). */
  level: number;
  children: NavEntry[];
}

export interface HeadingsResult {
  blocks: Block[];
  nav: NavEntry[];
  /** Ids of the blocks where a chapter (and so a file, W-86) starts, in reading order. */
  chapterStarts: string[];
  /** W-2012: the headings the outline does not list. The printed contents may still level them. */
  unlisted: Set<string>;
  /** W-2010: running headers taken out, which said the title right below them. */
  twice: Block[];
  /** Which source gave the levels (W-54). */
  source: "tags" | "outline" | "style" | "none";
  rules: Record<string, number>;
  warnings: string[];
}

// ---------------------------------------------------------------------------------------------
// Text helpers

export function inlinesText(inlines: Inline[] | undefined): string {
  return (inlines ?? [])
    .map((i) => (i.kind === "text" ? i.text : i.kind === "break" ? " " : ""))
    .join("");
}

/**
 * W-54 (changed in WP-H3): the contents label for an entry matched to a heading. A bookmark
 * that gives only the start of the heading ("CHAPTER I" for "CHAPTER I JONATHAN HARKER'S
 * JOURNAL", "ANNEX A" for "ANNEX A Overview of …") takes the heading's words; otherwise the
 * bookmark's title stands.
 */
function extendedTitle(title: string, heading: string): string {
  const t = title.replace(/\s+/gu, " ").trim();
  const h = heading.replace(/\s+/gu, " ").trim();
  if (!t || h.split(" ").length > HEADING_MAX_WORDS) return t;
  // W-465 (WP-W2): also after a section number the bookmark leaves out ("Exemplo empírico"
  // for "2.3 Exemplo empírico: enquadramentos …"), when the bookmark has none of its own.
  // The whole head is tried first: a bookmark "C" names the head "C Common Gateway Interface".
  const num = NUMBERED_HEAD.test(t) ? "" : (NUMBERED_HEAD.exec(h)?.[0] ?? "");
  const extends_ = (rest: string) =>
    rest.toLowerCase().startsWith(t.toLowerCase()) &&
    /^[\s:.—–-]+\p{L}/u.test(rest.slice(t.length));
  return extends_(h) || (num && extends_(h.slice(num.length))) ? h : t;
}

function blockText(b: Block): string {
  if (b.kind === "heading") return `${inlinesText(b.label)} ${inlinesText(b.content)}`.trim();
  if (b.kind === "paragraph") return inlinesText(b.content).trim();
  return "";
}

const CHAPTER_WORDS =
  "chapter|part|book|volume|section|act|canto|kapitel|chapitre|capítulo|capitulo|capitolo|hoofdstuk|глава|teil|partie|parte";
const FRONT_BACK_WORDS =
  "prologue|epilogue|preface|foreword|introduction|afterword|acknowledge?ments|dedication|interlude|appendix|glossary|bibliography|notes|index|contents|about the author";
const NUMBER_WORDS =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
// Up to three digits: a year ("1890.") is not a chapter number (our reading of W-43).
const NUMBER = `(?:\\d{1,3}|[ivxlcdm]+|(?:${NUMBER_WORDS})(?:[- ](?:${NUMBER_WORDS}))?)`;
const CHAPTER_RE = new RegExp(
  `^(?:${CHAPTER_WORDS})\\s+${NUMBER}\\s*(?:[.:—–-]\\s*(?:\\S.*)?)?$`,
  "iu",
);
/** W-841: a chapter word alone. */
const BARE_CHAPTER = new RegExp(`^(?:${CHAPTER_WORDS})$`, "iu");
// W-667: a chapter word and its number opening a heading, the title after it or not.
export const CHAPTER_START = new RegExp(
  `^(?:${CHAPTER_WORDS})\\s+${NUMBER}(?![\\p{L}\\p{N}])`,
  "iu",
);
/** W-667: share of a style key's headings that open with a chapter label for it to rank first. */
const CHAPTER_KEY_SHARE = 0.5;
/** W-667: a chapter peer's title: one to three words, letters only ("Notes", "About the Author"). */
const PEER_TITLE = /^\p{L}[\p{L}'’-]*(?: \p{L}[\p{L}'’-]*){0,2}$/u;
/**
 * W-762 (WP-AL): a part label: a part word and its number ("Part II", "Teil 3"), or an ordinal
 * and a part word in either order ("Primera Parte", "Erster Teil", "Première partie",
 * "Part One").
 */
const PART_WORDS = "part|partie|parte|teil|deel|część";
const ORDINALS =
  "first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|primera|segunda|tercera|cuarta|quinta|sexta|séptima|septima|octava|novena|décima|decima|primeira|terceira|quarta|prima|seconda|terza|quinta|sesta|settima|ottava|nona|decima|première|premiere|deuxième|deuxieme|seconde|troisième|troisieme|quatrième|quatrieme|cinquième|cinquieme|erster|erste|zweiter|zweite|dritter|dritte|vierter|vierte|fünfter|fünfte";
export const PART_START = new RegExp(
  `^(?:(?:${PART_WORDS})\\s+(?:${NUMBER}|${ORDINALS})|(?:${ORDINALS})\\s+(?:${PART_WORDS}))(?![\\p{L}\\p{N}])`,
  "iu",
);
const LABEL_RE = new RegExp(`^(?:(?:${CHAPTER_WORDS})\\s+)?${NUMBER}[.:]?$`, "iu");
const FRONT_RE = new RegExp(`^(?:${FRONT_BACK_WORDS})[.:]?$`, "iu");
const BARE_NUMBER_RE = new RegExp(`^${NUMBER}[.:]?$`, "iu");

const SPACED_CHAPTER_RE = new RegExp(`^(${CHAPTER_WORDS})(${NUMBER}[.:]?)$`, "iu");
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const oneGrapheme = (x: string) => {
  const it = GRAPHEMES.segment(x)[Symbol.iterator]();
  return !it.next().done && it.next().done === true;
};

/**
 * Undoes letter-spacing that survived S2 ("C H A P T E R I", "PA RT I I", "P R E F A C E").
 * Changed in WP-M (was: 70 % of the pieces at most 2 characters, a value only one book needed):
 * the text is letter-spaced when its letters, spaces taken out, spell a chapter word and a number
 * or a front or back matter word (S2 may leave kerned pairs together, so the pieces' lengths say
 * nothing), or when every piece is one letter. Returns "CHAPTER I", the solid word, or the text.
 */
export function unspace(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  const tokens = t.split(" ");
  if (tokens.length < 3) return t;
  const solid = tokens.join("");
  const m = SPACED_CHAPTER_RE.exec(solid);
  if (m) return `${m[1]} ${m[2]}`;
  return FRONT_RE.test(solid) || tokens.every(oneGrapheme) ? solid : t;
}

/**
 * W-43: the whole text is a chapter pattern. A bare number needs cue (a), (b) or (c) of W-42,
 * which the caller says with `strongCue`.
 */
export function isChapterPattern(text: string, strongCue = true): boolean {
  const t = unspace(text).replace(/\s+/g, " ").trim();
  // (Changed in language round) 第一章, अध्याय १, الفصل الأول.
  if (CHAPTER_RE.test(t) || FRONT_RE.test(t) || isScriptChapter(t)) return true;
  return strongCue && BARE_NUMBER_RE.test(t);
}

/** A "Chapter 3" label that a W-44 title may follow: a chapter word and a number, or a number. */
export function isLabel(text: string): boolean {
  // W-463 (WP-W2): an ornament after the label (a dingbat, or a glyph with no Unicode that came
  // out as U+FFFD or private use) is no part of it: "SECTION I ❦".
  const t = unspace(text)
    .replace(/\s+/g, " ")
    .replace(/(?:\s*[�\p{Co}\p{So}])+$/u, "")
    .trim();
  return LABEL_RE.test(t) || isScriptLabel(t);
}

// W-502 (WP-Y): accents on Latin letters are no part of a title's words ("Declaration
// d'interets" names "Déclaration d’intérêts"); other scripts keep their marks (Devanagari's
// vowel signs are letters of the word).
const normTokens = (text: string): string[] =>
  unspace(text)
    .normalize("NFD")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[­]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter((t) => t !== "");

/** Remembers what `work` made of the texts seen last: a title is compared with many in turn. */
function remembered<T>(work: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    let made = known.get(text);
    if (made === undefined) {
      made = work(text);
      if (known.size >= 5000) known.clear();
      known.set(text, made);
    }
    return made;
  };
}

const wordsOfTitle = remembered((text): ReadonlySet<string> => new Set(normTokens(text)));

/** W-502: the shortest word that a one-letter slip still names. */
const SPELLING_MIN_LETTERS = 6;

/**
 * W-502 (WP-Y): two long words that differ by one letter put in, left out or changed are one
 * word spelt two ways ("Acknowledgements", "Acknowledgments"; a bookmark's typo).
 */
export function oneSlip(a: string, b: string): boolean {
  if (a.length < SPELLING_MIN_LETTERS || b.length < SPELLING_MIN_LETTERS) return false;
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return a.length - i - j <= 1 && b.length - i - j <= 1;
}

/** W-54: token-overlap (Dice) similarity, case- and punctuation-insensitive. */
export function titleSimilarity(a: string, b: string): number {
  const x = wordsOfTitle(a);
  const y = wordsOfTitle(b);
  if (x.size === 0 || y.size === 0) return 0;
  let both = 0;
  const rest: string[] = [];
  for (const t of x) {
    if (y.has(t)) both++;
    else rest.push(t);
  }
  // W-502: a word spelt another way still counts, once.
  if (rest.length && both < y.size) {
    const free = [...y].filter((t) => !x.has(t));
    for (const t of rest) {
      const k = free.findIndex((u) => oneSlip(t, u));
      if (k < 0) continue;
      both++;
      free.splice(k, 1);
    }
  }
  return (2 * both) / (x.size + y.size);
}

/**
 * W-101 label cleaning: soft hyphens, line breaks, leader dots and a trailing page number.
 * (Changed in WP-U, W-442) and a word processor's note reference glued to the last word: the
 * note's number and an "F" ("Community Lifelines4F", "Recommendations261F"; the bookmark names
 * the note field, so the number may be one off the printed mark).
 */
export function cleanNavLabel(title: string): string {
  return title
    .replace(/­/g, "")
    .replace(/\s+/g, " ")
    .replace(/(?:\s*(?:\.\s*){3,}|\s*…+|\s{2,})\s*\d+\s*$/u, "")
    .replace(/\s*\.{3,}\s*$/u, "")
    .replace(/(?<=\p{Ll}[.,;:!?)’”]?)\d{1,3}F$/u, "")
    .trim();
}

/** W-542: how far a page number that opens an entry may be from the page it points at. */
const ENTRY_PAGE_NUMBER_SLACK = 2;
/** W-542: entries that open with their page's number before the outline reads that way. */
const ENTRY_PAGE_NUMBERS_MIN = 3;

const ENTRY_PAGE_NUMBER = /^(\d{2,4})\s*[.:|·–—-]?\s+(?=\S*\p{L})(.+)$/u;

/** W-542: the entry's title without the number of the page it points at, if it opens with it. */
function pageNumberCut(title: string, pageIndex: number | undefined): string | undefined {
  const m = ENTRY_PAGE_NUMBER.exec(title);
  if (!m || pageIndex === undefined) return undefined;
  return Math.abs(Number(m[1]) - (pageIndex + 1)) <= ENTRY_PAGE_NUMBER_SLACK ? m[2] : undefined;
}

/**
 * W-542 (WP-AA): an outline whose entries open with the number of the page they point at ("036
 * NixieGraph" on the PDF's 36th page: a magazine's contents as bookmarks) names its articles by
 * the rest. Two digits or more (a section number "1" or "2" on the first pages is no page
 * number), within ENTRY_PAGE_NUMBER_SLACK of the page's place in the PDF (covers and inserts
 * move the printed numbers a little), and ENTRY_PAGE_NUMBERS_MIN entries or more that do so.
 */
export function pageNumbered(outline: OutlineEntry[]): boolean {
  let n = 0;
  const walk = (list: OutlineEntry[]) => {
    for (const e of list) {
      if (pageNumberCut(cleanNavLabel(e.title), e.target?.pageIndex) !== undefined) n++;
      walk(e.children);
    }
  };
  walk(outline);
  return n >= ENTRY_PAGE_NUMBERS_MIN;
}

export function pageNumberFree(title: string, pageIndex: number | undefined): string {
  return pageNumberCut(title, pageIndex) ?? title;
}

// ---------------------------------------------------------------------------------------------
// W-56 style keys

export interface StyleKey {
  /** Size ÷ B, rounded to 0.05. */
  ratio: number;
  bold: boolean;
  italic: boolean;
  caps: boolean;
  centred: boolean;
}

export const keyString = (k: StyleKey) =>
  `${k.ratio.toFixed(2)}${k.bold ? " bold" : ""}${k.caps ? " caps" : ""}${k.italic ? " italic" : ""}${k.centred ? " centred" : ""}`;

export function styleKey(b: Block, bodySize: number): StyleKey {
  const lines = b.lines ?? [];
  const size = lines.length > 0 ? Math.max(...lines.map((l) => l.size)) : bodySize;
  const runs = lines.flatMap((l) => l.runs).filter((r) => r.text.trim() !== "");
  const inlines = (b.kind === "heading" || b.kind === "paragraph" ? b.content : []).filter(
    (i): i is Extract<Inline, { kind: "text" }> => i.kind === "text" && i.text.trim() !== "",
  );
  const all = (
    run: (r: (typeof runs)[number]) => boolean,
    inl: (i: (typeof inlines)[number]) => boolean,
  ) => (runs.length > 0 ? runs.every(run) : inlines.length > 0 && inlines.every(inl));
  const text = blockText(b);
  const letters = text.replace(/[^\p{L}]/gu, "");
  const align = b.kind === "heading" || b.kind === "paragraph" ? b.align : undefined;
  return {
    ratio: Math.round(size / bodySize / 0.05) * 0.05,
    bold: all(
      (r) => r.style.bold || r.fakeBold === true,
      (i) => i.style?.bold === true,
    ),
    italic: all(
      (r) => r.style.italic,
      (i) => i.style?.italic === true,
    ),
    // A bare roman numeral ("I.", "IV.") says nothing about case, so it never counts as caps;
    // otherwise "I." and "II." would get different keys.
    caps: letters.length >= 2 && !/^[IVXLCDM]+$/.test(letters) && isAllCaps(letters),
    // Likewise a bare numbering label is too short for its centring to be measured reliably
    // in ragged text (verse), so "II." and a centred "VI." share a key (our reading of W-56).
    centred: align === "center" && !BARE_NUMBER_RE.test(text.trim()),
  };
}

// ---------------------------------------------------------------------------------------------
// The pass

const top = (b: Block) => b.lines?.[0]?.box.y ?? b.box?.y ?? 0;
const bottomOf = (b: Block) => {
  const l = b.lines?.at(-1);
  if (l) return l.box.y + l.box.height;
  return b.box ? b.box.y + b.box.height : top(b);
};

export function settleHeadings(input: HeadingsInput): HeadingsResult {
  const { stats } = input;
  const rules: Record<string, number> = {};
  const fire = (rule: string, n = 1) => {
    rules[rule] = (rules[rule] ?? 0) + n;
  };
  const warnings: string[] = [];
  const blocks = [...input.blocks];
  equationNumbers(blocks, stats.bodySize, fire);
  numberedHeads(blocks, stats, fire);
  const faces = faceHeads(blocks, stats, fire);
  // W-768: with a usable outline, W-54 finds verse titles by their entries (and cuts them).
  if (!input.outlineUsable) verseTitles(blocks, stats, fire);
  rightToLeftHeads(blocks, stats, fire);
  besideTitles(blocks, fire);
  respaceHeadings(blocks, fire);
  leadSentences(blocks, stats.linePitch, fire);

  // Style keys are taken before W-44 merges, so a merged heading keeps its label's key: the
  // label ("III.", "CHAPTER I.") is the part every chapter of a book shares.
  const keys = new Map<string, string>();
  const fullKeys = new Map<string, string>();
  for (const b of blocks) {
    if (b.kind === "heading" && b.label) {
      // S10 already paired this label with its title (W-44): the label's lines key it.
      const split = labelLines(b);
      const labelKey = keyString(
        styleKey({ ...b, lines: split.label, content: b.label, label: undefined }, stats.bodySize),
      );
      const titleKey = keyString(styleKey({ ...b, lines: split.title }, stats.bodySize));
      keys.set(b.id, labelKey);
      fullKeys.set(b.id, `${labelKey} + ${titleKey}`);
    } else if (b.kind === "heading" || b.kind === "paragraph") {
      const face = faces.get(b.id);
      const k = keyString(styleKey(b, stats.bodySize)) + (face ? ` face ${face}` : "");
      keys.set(b.id, k);
      fullKeys.set(b.id, k);
    }
  }
  // W-55 compares the whole heading, label and title: in "PART II. / SPACE." and
  // "CHAPTER III. / NON-EUCLIDEAN GEOMETRIES." the labels share a style but the titles do not.
  // W-766: how many heading blocks each joined title was, for W-56's one-off count.
  const pieces = new Map<string, number>();
  mergeLabels(
    blocks,
    stats,
    fire,
    (label, title) => fullKeys.set(label, `${keys.get(label) ?? ""} + ${keys.get(title) ?? ""}`),
    pieces,
    input.outlineUsable && !input.tagged ? input.outline : [],
  );
  bodyLabelKeys(blocks, stats, keys, fire);

  let source: HeadingsResult["source"];
  let navFlat: FlatNav[];
  const junk = { n: 0 };
  // W-2012: heads below the outline's levels, which start no page, and all the rule made.
  const inText = new Set<string>();
  const unlisted = new Set<string>();
  let twice: Block[] = [];
  const outline = seriesLift(
    junkFree(linkFree(input.outline, fire), fire, junk, stats.linePitch, printedIn(blocks)),
    fire,
  );
  const tagHeadings = blocks.filter((b) => b.kind === "heading" && b.source === "tags");
  if (input.tagged && tagHeadings.length > 0) {
    // W-54(1): tagged headings keep their levels; other candidates only look like headings.
    source = "tags";
    fire("W-54", tagHeadings.length);
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i] as Block;
      if (b.kind === "heading" && b.source !== "tags") blocks[i] = demote(b, "heading-like");
    }
    navFlat = headingNav(blocks);
  } else if (input.outlineUsable && outline.length > 0 && outlineNames(outline, fire, junk.n)) {
    source = "outline";
    navFlat = applyOutline(
      blocks,
      { ...input, outline },
      fullKeys,
      fire,
      warnings,
      inText,
      unlisted,
    );
    navFlat = outlineBylines(blocks, navFlat, fire, stats.bodySize);
    twice = titlesTwice(blocks, navFlat, fire);
    const chapters = chapterSeries(blocks, true);
    if (chapters.length) {
      fire("W-2129", chapters.length);
      const at = new Map(blocks.map((b, i) => [b.id, i]));
      const pos = (e: FlatNav) => at.get(e.target) ?? 0;
      const order = navFlat.length;
      navFlat = [
        ...navFlat,
        ...chapters.map((h, i) => ({
          label: h.navLabel,
          target: h.id,
          depth: h.level,
          order: order + i,
        })),
      ].sort((x, y) => pos(x) - pos(y) || x.order - y.order);
    }
    navFlat = namedTwice(blocks, navFlat, new Set(chapters.map((h) => h.id)), fire);
  } else {
    source = "style";
    // W-1671, W-1672: a centred panel caption or a title following a figure label
    // can have a heading face. Its own figure already claims the text.
    for (const [i, b] of blocks.entries()) {
      if (b.kind !== "heading" || !b.lines?.length) continue;
      const first = b.lines[0] as Line;
      if (!first.caption || !b.lines.every((l) => l.caption === first.caption)) continue;
      if (
        blocks[i - 1]?.lines?.at(-1)?.caption === first.caption ||
        /^[図圖图]\s*\d+\s+\S/u.test(first.text.trim())
      )
        blocks[i] = demote(b, undefined);
    }
    addressLines(blocks, keys, fire);
    markedNames(blocks, fire);
    styleProse(blocks, stats, fire);
    numberedSiblings(blocks, keys, stats.bodySize, fire);
    repeatedHeads(blocks, keys, fire);
    rankStyles(blocks, keys, fire, stats.bodySize, pieces);
    captionHeads(blocks, fire);
    numberedRunIns(blocks, fire);
    numberedWholeHeads(blocks, stats, fire);
    styledRunIns(blocks, fire);
    sectionLevels(blocks, stats.bodySize, fire);
    const chapters = chapterSeries(blocks, false).length;
    if (chapters) fire("W-2129", chapters);
    evenSeries(blocks, fire);
    navFlat = headingNav(blocks);
  }

  navFlat = speakerLabels(blocks, navFlat, fire);
  navFlat = loneNumbers(blocks, navFlat, stats.bodySize, fire);
  navFlat = signatures(blocks, navFlat, stats.bodySize, fire);
  navFlat = bylines(blocks, navFlat, fire);
  navFlat = outlineText(blocks, navFlat, stats.bodySize, fire);
  navFlat = referenceHeads(blocks, navFlat, stats.bodySize, fire);
  navFlat = numberGaps(blocks, navFlat, inText, fire);
  navFlat = missedHeads(
    blocks,
    navFlat,
    stats.bodySize,
    source === "outline" ? { inText, unlisted } : { inText },
    fire,
  );
  abstractUnquoted(blocks, fire);
  const chapterStarts = markChapters(
    blocks,
    source,
    navFlat,
    input.shortPages,
    input.blocks,
    inText,
    fire,
  );
  if (!blocks.some((b) => b.kind === "heading")) source = source === "outline" ? source : "none";
  return {
    blocks,
    nav: buildNav(navFlat, blocks, warnings),
    chapterStarts,
    unlisted,
    twice,
    source,
    rules,
    warnings,
  };
}

type Fire = (rule: string, n?: number) => void;

/**
 * W-2010: a chapter's title that its page prints twice in a row, first as the running header. The
 * heading is the second, and the first was left behind at the end of the chapter before. Where the
 * heading says all of it, but for a number of its own, the first goes; else (the number stands in
 * the first alone) it follows the heading. Returns the blocks taken out.
 */
function titlesTwice(blocks: Block[], nav: FlatNav[], fire: Fire): Block[] {
  const listed = new Set(nav.map((e) => e.target));
  const out: Block[] = [];
  const bare = (b: Block) => solid(blockText(b).replace(TITLE_NUMBER, ""));
  for (let i = blocks.length - 1; i > 0; i--) {
    const [above, b] = [blocks[i - 1] as Block, blocks[i] as Block];
    if (b.kind !== "heading" || !listed.has(b.id)) continue;
    if (above.kind !== "paragraph" || listed.has(above.id) || !above.lines?.length) continue;
    if (above.pageIndex !== b.pageIndex || sizeOf(above) >= sizeOf(b)) continue;
    const title = bare(b);
    const again = nearlySays(above, b);
    if (!title || (bare(above) !== title && !again)) continue;
    fire("W-2010.twice");
    if (again || solid(blockText(b)).endsWith(solid(blockText(above)))) {
      out.unshift(above);
      blocks.splice(i - 1, 1);
    } else blocks.splice(i - 1, 2, b, above);
  }
  return out;
}

/** W-2192: how an entry named after a file calls its chapter: "Smith Ch 1", "04_chapter 2 (1)". */
const CHAPTER_NAMED = new RegExp(
  `(?<!\\p{L})(${CHAPTER_WORDS}|ch|chap|kap|cap)[\\s._-]*(${NUMBER})(?![\\p{L}\\p{N}])`,
  "iu",
);
/** W-2192: a chapter's number with or without its word, spaces and punctuation taken out. */
const SOLID_LABEL = new RegExp(`^(?:(?:${CHAPTER_WORDS})?${NUMBER})?$`, "iu");

/**
 * W-2192: one chapter listed twice in a row, both entries at the same block: as the outline names
 * it and as the page prints it. `printed`: the headings that W-2129 found.
 */
export function namedTwice(
  blocks: Block[],
  nav: FlatNav[],
  printed: Set<string>,
  fire: Fire,
): FlatNav[] {
  const says = new Map(blocks.map((b) => [b.id, solid(blockText(b))]));
  const out: FlatNav[] = [];
  for (const e of nav) {
    const above = out.at(-1);
    const [a, b] = [solid(above?.label ?? ""), solid(e.label)];
    if (!above || above.target !== e.target || !a || !b) {
      out.push(e);
      continue;
    }
    const depth = Math.min(above.depth, e.depth);
    const [word, number] = CHAPTER_START.exec(e.label)?.[0].toLowerCase().split(/\s+/u) ?? [];
    const named = CHAPTER_NAMED.exec(above.label);
    const same =
      printed.has(e.target) &&
      word?.startsWith((named?.[1] ?? " ").toLowerCase()) &&
      numberValue(number ?? "") === numberValue(named?.[2] ?? "");
    if (a.endsWith(b) && SOLID_LABEL.test(a.slice(0, -b.length)))
      out.splice(-1, 1, { ...above, depth });
    else if (same) out.splice(-1, 1, { ...e, depth });
    // "Chapter 1" and "1.1 Aims": its first section, not its title.
    else if (SOLID_LABEL.test(a) && says.get(e.target) === a + b && !/^\d/u.test(e.label.trim()))
      out.splice(-1, 1, { ...above, label: `${above.label.trim()}: ${e.label.trim()}`, depth });
    else {
      out.push(e);
      continue;
    }
    fire("W-2192");
  }
  return out;
}

/** W-2140: a running header may differ from its heading by so many letters, in a title so long. */
const AGAIN_MAX_LETTERS = 2;
const AGAIN_MIN_LETTERS = 12;

/**
 * W-2140: whether a line says the heading below it once more, but for a letter or two that one of
 * them lacks: a letter raised within a name ("LaTeX") can stand on a line of its own in the larger
 * type. Both open with the same number, which no two headings in a row share.
 */
function nearlySays(above: Block, b: Block): boolean {
  const number = TITLE_NUMBER.exec(blockText(b))?.[0].trim();
  if (!number || TITLE_NUMBER.exec(blockText(above))?.[0].trim() !== number) return false;
  if (above.pageIndex !== b.pageIndex || sizeOf(above) >= sizeOf(b)) return false;
  const [short, long] = [solid(blockText(above)), solid(blockText(b))].sort(
    (x, y) => x.length - y.length,
  ) as [string, string];
  if (short.length < AGAIN_MIN_LETTERS || long.length - short.length > AGAIN_MAX_LETTERS)
    return false;
  let at = 0;
  for (const c of long) if (c === short[at]) at++;
  return at === short.length;
}

/** W-2135: a display's number on a line of its own: "(12)", "(2.3)", "(A.1)", "(4b)". */
const EQUATION_NUMBER = /^\(\s*(?:[A-Z]\.?)?\d+(?:\.\d+)*[a-z]?\s*\)$/u;

/**
 * W-2135: a line that is only a display's number, set at the body's size and ending where the
 * column's text ends, is no heading: its display went to a picture or a paragraph of its own and
 * left the number on its line. A number set larger than the body (a series part beside its
 * title) or standing in the column's middle (a numbered essay or list part) keeps its heading.
 */
function equationNumbers(blocks: Block[], bodySize: number, fire: Fire): void {
  const rightOf = (b: Block | undefined, page: number) =>
    b && (b.kind === "paragraph" || b.kind === "heading") && b.pageIndex === page && b.lines?.length
      ? {
          left: Math.min(...b.lines.map((l) => l.box.x)),
          right: Math.max(...b.lines.map((l) => l.box.x + l.box.width)),
        }
      : undefined;
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading" || b.source === "tags" || b.label || b.lines?.length !== 1) continue;
    const l = b.lines[0] as Line;
    if (!EQUATION_NUMBER.test(l.text.trim()) || l.size > bodySize * 1.1) continue;
    const end = l.box.x + l.box.width;
    const near = [rightOf(blocks[i - 1], b.pageIndex), rightOf(blocks[i + 1], b.pageIndex)].filter(
      (x) => x !== undefined,
    );
    if (!near.some((n) => l.box.x > (n.left + n.right) / 2 && Math.abs(n.right - end) <= l.size))
      continue;
    blocks[i] = demote(b, undefined);
    fire("W-2135");
  }
}

/** W-2010: the number a title opens with, and what parts them ("3 | ", "2.1 ", "IV. "). */
const TITLE_NUMBER = /^\s*(?:\d+(?:\.\d+)*[.)]?|[IVXLC]+\.?)(?:\s*[|:–—-]\s*|\s+)(?=\S)/u;

/** W-1796: a figure's or table's own number, in the languages S16 knows; not "Plate 3", "Scheme 1". */
const FIGURE_OR_TABLE =
  /^(?:(?:extended data|supplement(?:ary|al)) )?(?:fig|tab|abb|graphi|gr[aá]fi|cuadro|quadro)/iu;

/**
 * W-1796: a head that is a figure's or table's own numbered caption ("Table 2 – ...", its lines
 * S16's caption lines, in any language S16 knows) is no section. Judged after W-56 gave the levels: no other head moves.
 * (Changed in WP-IC.) Nor is one whose figure S16 did not find, in a text that has more heads of
 * other kinds: a book of tables keeps their names in its contents.
 */
function captionHeads(blocks: Block[], fire: Fire): void {
  const loose: number[] = [];
  let others = 0;
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading") continue;
    const id = b.lines?.[0]?.caption;
    const text = (b.lines?.[0]?.text ?? "").trim();
    if (id && b.lines?.every((l) => l.caption === id)) {
      if (!FLOAT_ENTRY.test(text) && !CAPTION_START.test(text)) continue;
      blocks[i] = demote(b, undefined);
      fire("W-1796");
    } else if (b.lines?.some((l) => l.caption)) {
      // S16 took a part of it: out of the heads, its lines would stand in two places.
      others++;
    } else if (FIGURE_OR_TABLE.test(text) && CAPTION_OPENS.test(text)) loose.push(i);
    else others++;
  }
  if (loose.length >= others) return;
  for (const i of loose) blocks[i] = demote(blocks[i] as HeadingBlock, undefined);
  if (loose.length) fire("W-1796", loose.length);
}

/** W-1770: lines set in one stack start at most this many of their sizes below one another. */
const STACK_PITCH_EM = 1.8;
const MAIL_ADDRESS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/u;

/**
 * W-1770: a web address on a line of its own, or a line with a mail address, names no section, and
 * neither do the lines stacked right over or under it in its style: a first page's dates and
 * licence, centred in italic, one sentence a line, the last of them the licence's address.
 */
function addressLines(blocks: Block[], keys: Map<string, string>, fire: Fire): void {
  const bare = (b: HeadingBlock) =>
    inlinesText(b.content)
      .trim()
      .replace(/^[(<[]\s*|\s*[)>\]][.]?$/gu, "");
  const address = (b: HeadingBlock) => MAIL_ADDRESS.test(bare(b)) || ADDRESS_ENTRY.test(bare(b));
  const stacked = (a: Block, b: Block) => {
    const end = a.lines?.at(-1);
    const start = b.lines?.[0];
    if (!end || !start || a.pageIndex !== b.pageIndex || keys.get(a.id) !== keys.get(b.id))
      return false;
    const step = start.baseline - end.baseline;
    return step > 0 && step <= STACK_PITCH_EM * Math.max(end.size, start.size);
  };
  for (const at of blocks.keys()) {
    const b = blocks[at] as Block;
    if (b.kind !== "heading" || !address(b)) continue;
    let from = at;
    let to = at;
    while (
      from > 0 &&
      blocks[from - 1]?.kind === "heading" &&
      stacked(blocks[from - 1] as Block, blocks[from] as Block)
    )
      from--;
    while (
      blocks[to + 1]?.kind === "heading" &&
      stacked(blocks[to] as Block, blocks[to + 1] as Block)
    )
      to++;
    // A title on its own may name a mailbox ("Contact team@example.org").
    if (from === to && !ADDRESS_ENTRY.test(bare(b)) && bare(b).replace(MAIL_ADDRESS, "")) continue;
    for (let i = from; i <= to; i++) blocks[i] = demote(blocks[i] as HeadingBlock, undefined);
    fire("W-1770", to - from + 1);
  }
}

/** W-1777: note marks printed after names: "1", "1,2", "a", "*", "†". */
const NAME_MARKS = /^[\s,]*(?:\d{1,2}|[a-z]|[*∗†‡§¶])(?:[\s,]*(?:\d{1,2}|[a-z]|[*∗†‡§¶]))*[\s,]*$/u;

/**
 * W-1777: a line of names, two or more of them with raised note marks ("A. Hill¹,², B. Lake¹"),
 * names the authors, no section, even set larger than the text.
 */
function markedNames(blocks: Block[], fire: Fire): void {
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading" || b.source !== "style" || b.label) continue;
    let marked = 0;
    const plain = b.content
      .map((x, j) => {
        if (x.kind !== "text") return "";
        if (!x.style?.sup || !NAME_MARKS.test(x.text)) return x.text;
        const before = b.content[j - 1];
        if (before?.kind === "text" && !before.style?.sup && /\p{L}$/u.test(before.text.trimEnd()))
          marked++;
        // A mark set with its comma ends the name it follows.
        return x.text.includes(",") ? ", " : "";
      })
      .join("");
    if (marked < 2 || !isByline(plain.replace(/^[\s,]+|[\s,]+$/gu, ""))) continue;
    blocks[i] = demote(b, undefined);
    fire("W-1777");
  }
}

/** W-1450: an abstract's heading, in the languages S16's title rules know. */
const ABSTRACT_HEAD =
  /^\s*(?:abstract|summary|résumé|resumen|resumo|zusammenfassung|sommario|riassunto)\s*[.:]?\s*$/iu;

/**
 * W-1450 (new in WP-DW): the paragraphs under an abstract's heading, up to the next heading,
 * are no quotation: a paper sets its abstract inset from both sides of the column (W-32 made
 * it a blockquote), and an e-reader showed the paper's own summary as a quote.
 */
function abstractUnquoted(blocks: Block[], fire: Fire): void {
  let inside = false;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "heading") {
      inside = ABSTRACT_HEAD.test(b.navLabel || inlinesText(b.content));
      continue;
    }
    if (!inside || b.kind !== "paragraph" || !b.blockquote) continue;
    blocks[i] = { ...b, blockquote: false };
    fire("W-1450");
  }
}

/** W-1771: a title with no number, set flush on two lines or more, fills this share of the measure. */
const FLUSH_TITLE_SHARE = 0.5;

/** The next line's first word would have fitted after this one, within the widest line. */
export function hasRoomFor(l: Line, next: Line | undefined, right: number): boolean {
  const word = next?.text.trim().split(/\s+/u)[0];
  if (!next || !word) return false;
  const share = (next.box.width * (word.length + 1)) / next.text.trim().length;
  return l.box.x + l.box.width + share < right;
}

/** W-1746: each of the two titles fills less than this share of the measure. */
const SHORT_TITLE_SHARE = 0.5;

/** W-1746: a line whose letters all read from right to left. */
const readsLeftwards = (l: Line) =>
  l.runs.some((r) => r.dir === "rtl") &&
  l.runs.every((r) => r.dir === "rtl" || !/\p{L}/u.test(r.text));

/** W-1746: a line that opens with a number or letter of its own ("1-2 ", "4.א. ", "א. "). */
const OWN_NUMBER = /^(?:(?:\p{N}+|\p{L})[.)-])*(?:\p{N}+[.)\s-]|\p{L}[.)-])\s*\p{L}/u;

/**
 * W-1746: a section's title over its first subsection's in right-to-left text ("מתודולוגיה"
 * over "אוכלוסיית המחקר"): two bold lines, not smaller than the body, that start at one right
 * edge, each shorter than half the measure (so none was wrapped), in the style of headings of the
 * book. S9 reads them as verse. They are two headings when the second has a number of its own or
 * the pair opens its page with the shorter line first (a title that broke fills its first line);
 * elsewhere two such lines can be verse, or one title set on two lines.
 * W-768 looks at left edges, which tell nothing here.
 */
function rightToLeftHeads(blocks: Block[], stats: HeadingsInput["stats"], fire: Fire): void {
  const headingKeys = new Set(
    blocks
      .filter((b) => b.kind === "heading" && !b.label)
      .map((b) => keyString(styleKey(b, stats.bodySize))),
  );
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind !== "verse" || b.lines?.length !== b.rows.length) continue;
    const lines = b.lines;
    if (lines.length !== 2 || !lines.every((l) => readsLeftwards(l) && allBold(l))) continue;
    const starts = lines.map((l) => l.box.x + l.box.width);
    if (Math.max(...starts) - Math.min(...starts) > SAME_LEFT_TOL) continue;
    const opensPage = blocks[i - 1]?.pageIndex !== b.pageIndex;
    const [title, sub] = lines as [Line, Line];
    const over = opensPage && title.box.width < sub.box.width;
    if (!over && !OWN_NUMBER.test(sub.text.trim())) continue;
    const measure = Math.min(stats.odd?.width ?? 0, stats.even?.width ?? 0);
    if (!lines.every((l) => l.box.width < SHORT_TITLE_SHARE * measure)) continue;
    const heads = lines.map((line, j): HeadingBlock => {
      const content = b.rows[j] as Inline[];
      return {
        kind: "heading",
        id: j ? `${b.id}-${j + 1}` : b.id,
        pageIndex: b.pageIndex,
        box: line.box,
        lines: [line],
        level: 1,
        content,
        navLabel: inlinesText(content).trim(),
        chapterStart: false,
        source: "style",
      };
    });
    const heading = (h: HeadingBlock) => {
      const key = styleKey(h, stats.bodySize);
      const words = h.navLabel.split(/\s+/u).length;
      return (
        key.ratio >= 1 &&
        headingKeys.has(keyString(key)) &&
        words <= HEADING_MAX_WORDS &&
        /\p{L}{2}/u.test(h.navLabel) &&
        !/[.;:؛۔]$/u.test(h.navLabel)
      );
    };
    if (!heads.every(heading)) continue;
    blocks.splice(i, 1, ...heads);
    i += heads.length - 1;
    fire("W-1746", heads.length);
  }
}

/**
 * W-768 (WP-AL): a title of two or more centred lines can read as a verse block to S9. A verse
 * block set larger than the body (HEADING_SIZE_RATIO), of at most HEADING_MAX_LINES rows and
 * HEADING_MAX_WORDS words, ending in no stop, in the style key of a heading candidate of the
 * book, is a heading candidate too: the chapter titles that broke over lines, beside those that
 * did not.
 */
function verseTitles(blocks: Block[], stats: HeadingsInput["stats"], fire: Fire): void {
  const headingKeys = new Set(
    blocks
      .filter((b) => b.kind === "heading" && !b.label)
      .map((b) => keyString(styleKey(b, stats.bodySize))),
  );
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind !== "verse" || !b.lines?.length) continue;
    const content = titleContent(b) as Inline[];
    const text = inlinesText(content).replace(/\s+/gu, " ").trim();
    // (Changed with W-1771) a section number opens a head, on however many lines of a narrow column.
    if (b.rows.length > HEADING_MAX_LINES && !NUMBERED_TITLE.test(text)) continue;
    if (!text || text.split(" ").length > HEADING_MAX_WORDS || /[.;]$/u.test(text)) continue;
    // Its rows are centred (S9 made it verse for that): keyed as the centred heading it is.
    // (Changed with W-1771) rows that all start at one x may be a head set flush.
    const left = b.lines.map((l) => l.box.x);
    const flush = Math.max(...left) - Math.min(...left) <= SAME_LEFT_TOL;
    const h: HeadingBlock = {
      kind: "heading",
      id: b.id,
      pageIndex: b.pageIndex,
      box: b.box,
      lines: b.lines,
      level: 1,
      content,
      navLabel: text,
      chapterStart: false,
      source: "style",
      align: "center",
    };
    let key = styleKey(h, stats.bodySize);
    if (flush && !headingKeys.has(keyString(key))) {
      // A line with room for the next one's first word was ended there: two heads, not one wrapped.
      const right = Math.max(...b.lines.map((l) => l.box.x + l.box.width));
      const lines = b.lines;
      if (lines.some((l, j) => hasRoomFor(l, lines[j + 1], right))) continue;
      // A web address under a title is the title of what it links to (W-1770), no section's.
      if (lines.some((l) => ADDRESS_ENTRY.test(l.text.trim()))) continue;
      // A line under its own section number is the next head ("3 Results" over "3.1 Methods").
      if (lines.slice(1).some((l) => NUMBERED_TITLE.test(l.text.trim()))) continue;
      // With no number, short lines one under another are labels, not a title that filled its lines.
      const measure = Math.min(stats.odd?.width ?? 0, stats.even?.width ?? 0);
      if (!NUMBERED_TITLE.test(text) && right - Math.min(...left) < FLUSH_TITLE_SHARE * measure)
        continue;
      delete h.align;
      key = styleKey(h, stats.bodySize);
    }
    if (key.ratio < HEADING_SIZE_RATIO || !headingKeys.has(keyString(key))) continue;
    blocks[i] = h;
    fire("W-768");
  }
}

// ---------------------------------------------------------------------------------------------
// W-118: numbered section headings set as list items

/** "1", "2.1.", "A.1", "IV." — a section number as papers print it. */
const SECTION_NUMBER = /^(?:\d{1,2}(?:\.\d{1,2}){0,3}|[A-Z](?:\.\d{1,2}){0,3}|[IVXL]{1,6})\.?$/u;

/** W-1771: a title that opens with its section number ("5. METHODS AND"). */
const NUMBERED_TITLE = /^\d{1,2}(?:\.\d{1,2}){0,3}\.?\s+\p{Lu}/u;

/**
 * W-118 (paper round): "1. Introduction", "A. Local Differential Privacy" and "IV. RESULTS"
 * read as one-item lists to S9/S10. A one-item list whose marker is a section number and whose
 * text is short, does not end a sentence, and is set apart (all bold or italic, or larger than
 * the body) is a heading candidate, with the number as part of its text.
 */
function numberedHeads(blocks: Block[], stats: Pick<BookStats, "bodySize">, fire: Fire): void {
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind !== "list" || b.items.length !== 1) continue;
    // (Changed in WP-H3) A section head straight above its first subsection head ("III. DIRAC
    // …" over "A. Setup") reads as one item holding a nested one-item list: a chain of
    // one-item lists whose every item is a head is that many headings.
    const chain: ListItem[] = [];
    for (let l: ListBlock | undefined = b; l; l = chain.at(-1)?.children) {
      if (l.items.length !== 1) break;
      chain.push(l.items[0] as ListItem);
    }
    if (chain.at(-1)?.children) continue;
    const lines = itemLines(b.lines ?? [], chain);
    if (!lines) continue;
    const heads: HeadingBlock[] = [];
    for (const [k, item] of chain.entries()) {
      const head = numberedHead(b, item, lines[k] ?? [], k, chain.length > 1, stats);
      if (!head) break;
      heads.push(head);
    }
    if (heads.length !== chain.length) continue;
    blocks.splice(i, 1, ...heads);
    i += heads.length - 1;
    fire("W-118", heads.length);
  }
}

/** Each chained item's lines: an item starts at the line that opens with its marker. */
function itemLines(lines: Line[], chain: ListItem[]): Line[][] | undefined {
  if (chain.length === 1) return [lines];
  const out: Line[][] = [];
  for (const l of lines) {
    const next = chain[out.length];
    if (next && l.text.trimStart().startsWith(next.marker.trim())) out.push([]);
    const own = out.at(-1);
    if (!own) return undefined;
    own.push(l);
  }
  return out.length === chain.length ? out : undefined;
}

/** Square ornaments some journals set before their section heads. */
const SQUARE_MARK = /^[■▪◼◾]$/u;
/** Pointer ornaments some reports set before their chapter heads (also bullet markers). */
const POINTER_MARK = /^[►▶▸➤➢]$/u;

/** W-118: a list item as a heading, when it reads as a numbered section head. */
function numberedHead(
  b: ListBlock,
  item: ListItem,
  lines: Line[],
  k: number,
  chained: boolean,
  stats: Pick<BookStats, "bodySize">,
): HeadingBlock | undefined {
  const marker = item.marker.trim();
  // (WP-H3) or a square ornament before a head in capitals or bold ("■ RESULTS AND
  // DISCUSSION"): the ornament is dropped.
  const square = !chained && SQUARE_MARK.test(marker);
  // (WP-CH) or a pointer ornament before a head set larger than the body ("► Introduction"):
  // the pointer is a bullet too, so size, not bold, is the evidence.
  const pointer = !chained && POINTER_MARK.test(marker);
  // W-118: a bold lowercase subheading under a numbered heading.
  const sub =
    chained && k > 0 && /^[a-z]\.$/u.test(marker) && lines.length > 0 && lines.every(allBold);
  if (!SECTION_NUMBER.test(marker) && !sub && !square && !pointer) return undefined;
  const text = inlinesText(item.content).trim();
  const words = text.split(/\s+/).length;
  const large = lines.some((l) => l.size >= HEADING_SIZE_RATIO * stats.bodySize);
  if (!text || words > HEADING_MAX_WORDS || /[.!?:;,]$/u.test(text)) {
    // W-1771: a head may ask ("2. Which licence?"): set larger than the body, it is no question
    // of a list.
    if (!(large && words <= HEADING_MAX_WORDS && /\p{L}\s*\?$/u.test(text))) return undefined;
  }
  if (Math.max(lines.length, 1) > HEADING_MAX_LINES) return undefined;
  const runs = item.content.filter(
    (x): x is Extract<Inline, { kind: "text" }> => x.kind === "text" && x.text.trim() !== "",
  );
  const letters = text.replace(/[^\p{L}]/gu, "");
  const styled =
    runs.length > 0 &&
    (runs.every((x) => x.style?.bold) ||
      runs.every((x) => x.style?.italic || x.style?.smallCaps) ||
      // (WP-H3) its lines all bold (S11 leaves an all-bold block's inlines
      // plain), or a chained head in capitals ("III. DIRAC LEPTOGENESIS …")
      (lines.length > 0 && lines.every(allBold)) ||
      (chained && letters.length >= 2 && isAllCaps(letters)));
  if (pointer && !(large && letters.length >= 2)) return undefined;
  if (!styled && !large && !(square && letters.length >= 2 && isAllCaps(letters))) return undefined;
  if (square || pointer)
    return {
      kind: "heading",
      id: b.id,
      pageIndex: b.pageIndex,
      box: b.box,
      lines: b.lines,
      level: 1,
      content: item.content,
      navLabel: text,
      chapterStart: false,
      source: "pattern",
    };
  return {
    kind: "heading",
    id: k === 0 ? b.id : `${b.id}-h${k}`,
    pageIndex: b.pageIndex,
    box: chained && lines.length ? lineBox(lines) : b.box,
    lines: chained ? lines : b.lines,
    level: 1,
    content: [{ kind: "text", text: `${marker} `, style: runs[0]?.style }, ...item.content],
    navLabel: `${marker} ${text}`,
    chapterStart: false,
    source: "pattern",
  };
}

// ---------------------------------------------------------------------------------------------
// W-138 (new in WP-H2): numbered run-in heads under numbered headings

/** "2.1. Study Protocol. Thirty-five …": a subsection number, a capital, the head's words. */
const RUN_IN_NUMBER = /^\s*(\d{1,2}(?:\.\d{1,2}){1,3})\.?\s+(?=\p{Lu})/u;
/** A heading's section number ("2.", "2", "2.1"). */
const HEAD_NUMBER = /^\s*(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+\S/u;

/**
 * W-138 (new in WP-H2). With no outline, a paragraph that opens with a subsection number and a
 * short styled head ending in a full stop or colon ("2.1. Study Protocol. Thirty-five rats …",
 * the head bold or italic) is a run-in subsection head when a heading with its parent number
 * ("2. Materials and Methods") comes before it: it becomes a heading one level below that
 * parent, and the rest stays its paragraph. Papers' answer keys and their outlines (W-54's
 * run-in case) list these heads as sections. It takes two or more in the document; theorem
 * labels ("Theorem 2.1.") open with a word, not a number, so they never match.
 */
function numberedRunIns(blocks: Block[], fire: Fire): void {
  const found: Array<{ i: number; head: Inline[]; tail: Inline[]; level: number }> = [];
  const levels = new Map<string, number>();
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "heading") {
      const n = HEAD_NUMBER.exec(b.navLabel || inlinesText(b.content))?.[1];
      if (n) levels.set(n, b.level);
      continue;
    }
    if (b.kind !== "paragraph" || b.className) continue;
    const text = inlinesText(b.content);
    const num = RUN_IN_NUMBER.exec(text);
    if (!num) continue;
    const parent = levels.get((num[1] as string).replace(/\.\d{1,2}$/u, ""));
    if (parent === undefined) continue;
    const stop = /[.:](?=\s+\S)/u.exec(text.slice(num[0].length));
    if (!stop) continue;
    const end = num[0].length + stop.index;
    const words = text.slice(num[0].length, end).trim().split(/\s+/u);
    if (words.length > HEADING_MAX_WORDS) continue;
    const [head] = splitInlines(b.content, end + 1);
    const [, tail] = splitInlines(b.content, end + 1);
    // The head's words are set apart: every text piece after the number bold or italic.
    const [, words1] = splitInlines(head, num[0].length);
    const styled = words1.filter(
      (x): x is Extract<Inline, { kind: "text" }> => x.kind === "text" && x.text.trim() !== "",
    );
    const all = (k: "bold" | "italic") => styled.every((x) => x.style?.[k]);
    if (!styled.length || !(all("bold") || all("italic"))) continue;
    if (!inlinesText(tail).trim()) continue;
    const level = Math.min(parent + 1, 6);
    // W-923 (WP-AU): a head whose text after the colon is set in the head's own style, within
    // a heading's words and lines, is a title and its subtitle ("2.2 The state of monitoring:
    // where we stand", both bold): one heading, not a run-in head over a paragraph.
    const k = all("bold") ? "bold" : "italic";
    const tailText = tail.filter(
      (x): x is Extract<Inline, { kind: "text" }> => x.kind === "text" && x.text.trim() !== "",
    );
    if (
      text.charAt(end) === ":" &&
      tailText.every((x) => x.style?.[k]) &&
      text.trim().split(/\s+/u).length <= HEADING_MAX_WORDS &&
      (b.lines?.length ?? 1) <= HEADING_MAX_LINES
    ) {
      levels.set(num[1] as string, level);
      found.push({ i, head: b.content, tail: [], level });
      continue;
    }
    const first = tail[0];
    if (first?.kind === "text") tail[0] = { ...first, text: first.text.trimStart() };
    levels.set(num[1] as string, level);
    found.push({ i, head, tail, level });
  }
  if (found.length < 2) return;
  for (const f of found.reverse()) {
    const b = blocks[f.i] as ParagraphBlock;
    const whole = !f.tail.length;
    const heading = promote({ ...b, content: f.head }, f.level, "pattern");
    if (!whole) heading.lines = undefined;
    // W-1305 (new in WP-DO): a head cut off its paragraph is shown run into it.
    if (!whole) heading.className = "run-in";
    heading.navLabel = inlinesText(f.head).replace(/\s+/gu, " ").trim().replace(/[.:]$/u, "");
    if (whole) blocks.splice(f.i, 1, heading);
    else blocks.splice(f.i, 1, heading, { ...b, id: `${b.id}-r`, content: f.tail });
    fire(whole ? "W-923" : "W-138");
  }
}

// ---------------------------------------------------------------------------------------------
// W-1446 (new in WP-DW): numbered subsection heads set as a paragraph of their own

/** "2.1. Bias-Variance Decomposition.", "C.3.4. AVERAGE LOSS:": a number of two or more parts. */
const WHOLE_HEAD_NUMBER = /^\s*((?:\p{Lu}|\d{1,2})(?:\.\d{1,2}){1,3})\.?\s+(?=[\p{Lu}\d])/u;
/** A heading's section number, a lettered one too ("2.", "A.1", "C.3"). */
const ANY_HEAD_NUMBER = /^\s*((?:\p{Lu}|\d{1,2})(?:\.\d{1,2}){0,3})\.?\s+\S/u;

/**
 * W-1446 (new in WP-DW). With no outline, a paragraph that is only a subsection number of two
 * or more parts ("2.1.", "C.3.4.") and a short title, on at most HEADING_MAX_LINES lines and in
 * HEADING_MAX_WORDS words, ending in no stop or in a full stop or colon, set apart from the body
 * (bold, italic or small capitals throughout, or in capitals), is a heading when a heading with
 * its parent number ("2. Setup", "C.3 Ridge") or a sibling's number ("B.1 …" for "B.2 …") comes
 * before it: one level below the parent, or the sibling's level. W-138 wants a paragraph after
 * the head; W-56.4 turns heads of a fourth style into bold text; S10 rejects a whole line ending
 * in a full stop. Numbered list items are not set apart in a head's style, theorem labels open
 * with a word, and an unknown parent number makes nothing.
 */
function numberedWholeHeads(blocks: Block[], stats: HeadingsInput["stats"], fire: Fire): void {
  const levels = new Map<string, number>();
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "heading") {
      const n = ANY_HEAD_NUMBER.exec(b.navLabel || inlinesText(b.content))?.[1];
      if (n) levels.set(n, b.level);
      continue;
    }
    if (b.kind !== "paragraph" || (b.className && b.className !== "bold")) continue;
    const text = inlinesText(b.content).replace(/\s+/gu, " ").trim();
    const num = WHOLE_HEAD_NUMBER.exec(text);
    if (!num) continue;
    const n = num[1] as string;
    const title = text.slice(num[0].length).replace(/[.:]$/u, "");
    if (!title || /[.!?;]$/u.test(title) || /[.:]\s/u.test(title)) continue;
    if (title.split(" ").length > HEADING_MAX_WORDS) continue;
    if ((b.lines?.length ?? 1) > HEADING_MAX_LINES) continue;
    if (b.lines?.some((l) => l.size > stats.bodySize * HEADING_SIZE_RATIO * 2)) continue;
    // The pieces with words: a maths letter in the title ("λ̃", "Aλ") is set in its own face.
    const runs = b.content.filter(
      (x): x is Extract<Inline, { kind: "text" }> =>
        x.kind === "text" && /\p{Script=Latin}{2}/u.test(x.text),
    );
    // Capitals are read in Latin letters: a maths symbol in the title ("λ-RF") is lower case.
    const letters = title.replace(/[^\p{Script=Latin}]/gu, "");
    const styled =
      b.className === "bold" ||
      (b.lines?.length ? b.lines.every(allBold) : false) ||
      (runs.length > 0 &&
        (runs.every((x) => x.style?.bold) ||
          runs.every((x) => x.style?.italic) ||
          runs.every((x) => x.style?.smallCaps))) ||
      (letters.length >= 4 && isAllCaps(letters));
    if (!styled) continue;
    const parentNumber = n.replace(/\.\d{1,2}$/u, "");
    const parent = levels.get(parentNumber);
    const depth = n.split(".").length;
    const sibling = [...levels].find(
      ([k]) =>
        k !== n && k.split(".").length === depth && k.replace(/\.\d{1,2}$/u, "") === parentNumber,
    )?.[1];
    const level = parent !== undefined ? Math.min(parent + 1, 6) : sibling;
    if (level === undefined) continue;
    const heading = promote(b, level, "pattern");
    heading.navLabel = text.replace(/[.:]$/u, "");
    heading.className = undefined;
    blocks[i] = heading;
    levels.set(n, level);
    fire("W-1446");
  }
}

/** W-2180: a heading up to this many times as large as another may be its sibling, or in its face. */
const SIBLING_SIZE = 1.1;
const SIBLING_FACE_SIZE = 1.25;

/**
 * W-2180: the line "References" right over a list of references is that list's heading, whatever
 * kept it from being one: a single line in its style, a first page's rules, an outline without it,
 * or its first entry read with it as lines of verse. It takes the level of a heading set like it,
 * but for a little of its size, else of the nearest in size that is not larger, else the one under
 * the smallest.
 */
function referenceHeads(blocks: Block[], nav: FlatNav[], bodySize: number, fire: Fire): FlatNav[] {
  const added = new Map<string, FlatNav>();
  for (let i = 0; i < blocks.length; i++) {
    let b = blocks[i] as Block;
    if (b.kind === "verse" && b.lines?.length === b.rows.length && b.rows.length > 1) {
      if (!referenceTitle(inlinesText(b.rows[0]))) continue;
      const parts = firstRowApart(b);
      if (!opensReferences([...parts, ...blocks.slice(i + 1)], 1)) continue;
      const [, entry] = parts;
      const below = blocks[i + 1];
      if (entry.kind === "paragraph" && below?.kind === "paragraph" && below.small)
        if (Math.abs(sizeOf(entry) - sizeOf(below)) <= SAME_SIZE_TOL) entry.small = true;
      blocks.splice(i, 1, ...parts);
      b = parts[0];
    }
    if (b.kind !== "paragraph" || b.lines?.length !== 1) continue;
    const text = blockText(b);
    const title = referenceTitle(text);
    if (!title || !opensReferences(blocks, i + 1)) continue;
    const heads = blocks.filter(
      (h): h is HeadingBlock => h.kind === "heading" && h.className !== "run-in",
    );
    const own = styleKey(b, bodySize);
    const like = heads.filter((h) => {
      const k = styleKey(h, bodySize);
      const face = k.bold === own.bold && k.italic === own.italic && k.caps === own.caps;
      const by = Math.max(k.ratio, own.ratio) / Math.min(k.ratio, own.ratio);
      return face && by <= SIBLING_FACE_SIZE;
    });
    const size = sizeOf(b);
    const off = (h: Block) => Math.abs(sizeOf(h) - size);
    const smaller = heads.filter((h) => sizeOf(h) <= SIBLING_SIZE * size);
    const near = (like.length ? like : smaller).sort((x, y) => off(x) - off(y))[0];
    const level =
      near?.level ?? Math.min(6, heads.length ? 1 + Math.max(...heads.map((h) => h.level)) : 1);
    const head = promote(b, level, "style");
    if (title !== text.replace(/\s+/gu, " ").trim()) {
      head.content = [{ kind: "text", text: title }];
      head.navLabel = title;
    }
    blocks[i] = head;
    const depth = nav.find((e) => e.target === near?.id)?.depth ?? level;
    added.set(b.id, { label: head.navLabel, target: b.id, depth, order: 0 });
    fire("W-2180");
  }
  if (!added.size) return nav;
  const at = new Map(blocks.map((b, i) => [b.id, i]));
  const out = [...nav];
  for (const e of added.values()) {
    const place = at.get(e.target) as number;
    const next = out.findIndex((x) => (at.get(x.target) ?? -1) > place);
    out.splice(next < 0 ? out.length : next, 0, e);
  }
  return out;
}

/** W-2180: a verse block's first row as a paragraph of its own, and the rest. */
function firstRowApart(b: VerseBlock): [ParagraphBlock, Block] {
  const lines = b.lines as Line[];
  const one = (row: Inline[], line: Line, id: string): ParagraphBlock => ({
    kind: "paragraph",
    id,
    pageIndex: line.pageIndex,
    box: line.box,
    lines: [line],
    content: row,
  });
  const first = one(b.rows[0] as Inline[], lines[0] as Line, b.id);
  if (b.pageMarkers) first.pageMarkers = b.pageMarkers;
  const id = `${b.id}-l`;
  if (b.rows.length === 2) return [first, one(b.rows[1] as Inline[], lines[1] as Line, id)];
  const { pageMarkers: _first, ...rest } = b;
  return [
    first,
    {
      ...rest,
      id,
      box: undefined,
      lines: lines.slice(1),
      rows: b.rows.slice(1),
      indents: b.indents?.slice(1),
      rowLanguages: b.rowLanguages?.slice(1),
    },
  ];
}

/** W-2013: most numbers in a row that may be missing between two heads. */
const GAP_MAX_NUMBERS = 3;

/**
 * W-2013 (new in WP-HD): headings numbered 2 and 4 with a line "3. Copying in quantity" between
 * them, set as they are: the 3 is a heading too, though it read as a list of one item, as a
 * paragraph or as other display text. It takes its sibling's level. The line is whole (at most
 * HEADING_MAX_LINES lines), is the only one between the two that opens with the number, ends in
 * no stop its sibling does not end in, and text or a heading follows it.
 */
function numberGaps(blocks: Block[], nav: FlatNav[], inText: Set<string>, fire: Fire): FlatNav[] {
  const numberOf = (text: string) =>
    /^\s*([1-9]\d?(?:\.\d{1,2}){0,3})\.?\s+(?=\S)/u.exec(text)?.[1];
  const look = (b: Block) => {
    const r = b.lines?.flatMap((l) => l.runs).find((x) => /\p{L}/u.test(x.text) && !x.script);
    return r && { font: r.font, size: b.lines?.[0]?.size ?? 0 };
  };
  const textOf = (b: Block | undefined) => (b ? wordsOf(b).trim() : "");
  const at = new Map(blocks.map((b, i) => [b.id, i]));
  const heads = blocks.flatMap((b) => {
    const n = b.kind === "heading" && b.className !== "run-in" ? numberOf(blockText(b)) : undefined;
    return n ? [{ b: b as HeadingBlock, n, i: at.get(b.id) as number }] : [];
  });
  const found = new Map<string, HeadingBlock>();
  const added: FlatNav[] = [];
  for (const [k, z] of heads.entries()) {
    const parts = z.n.split(".");
    const last = Number(parts.pop());
    const prefix = parts.join(".");
    const nth = (n: number) => [...parts, String(n)].join(".");
    let from = 1;
    let start = -1;
    for (let j = k - 1; j >= 0; j--) {
      const a = heads[j] as (typeof heads)[number];
      const cut = a.n.lastIndexOf(".");
      if (a.n === prefix) start = a.i;
      else if ((cut < 0 ? "" : a.n.slice(0, cut)) === prefix) {
        from = Number(a.n.slice(cut + 1)) + 1;
        start = a.i;
      } else if (Number.parseInt(a.n, 10) < Number.parseInt(z.n, 10)) start = a.i;
      else continue;
      break;
    }
    if (start < 0 && (prefix || last !== 2)) continue;
    if (from >= last || last - from > GAP_MAX_NUMBERS) continue;
    const want = look(z.b);
    const stops = /[.:]\s*$/u.test(blockText(z.b));
    for (let n = from; n < last; n++) {
      const fits = blocks.slice(start + 1, z.i).flatMap((b, j) => {
        const c = b.kind === "heading" ? undefined : candidateOf(b, true);
        const text = c ? blockText(c).trim() : "";
        return c && numberOf(text) === nth(n) ? [{ c, text, i: start + 1 + j }] : [];
      });
      const [one] = fits;
      if (!one || fits.length > 1) continue;
      // The next number right below it: lines of a list or a talk, not heads over text.
      const below = textOf(blocks[one.i + 1]);
      if (new RegExp(`^${nth(n + 1).replaceAll(".", "\\.")}(?![\\d.]*\\d)`, "u").test(below))
        continue;
      const own = look(one.c);
      if (!own || !want || own.font !== want.font || Math.abs(own.size - want.size) > 0.5) continue;
      if (!(stops ? /[^,;]$/u : /[^.,:;]$/u).test(one.text)) continue;
      if ((one.c.lines?.length ?? 0) > HEADING_MAX_LINES) continue;
      // Two heads read as one block ("2 Results" over "2.1 Methods") are no single title.
      if (one.c.lines?.slice(1).some((l) => numberOf(l.text))) continue;
      if (one.text.split(/\s+/u).length > HEADING_MAX_WORDS) continue;
      if (!["paragraph", "heading", "list"].includes(blocks[one.i + 1]?.kind ?? "")) continue;
      const head = promote({ ...one.c, className: undefined }, z.b.level, "pattern");
      found.set(one.c.id, head);
      if (inText.has(z.b.id)) inText.add(head.id);
      start = one.i;
      const depth = nav.find((e) => e.target === z.b.id)?.depth;
      if (depth !== undefined)
        added.push({
          label: head.navLabel,
          target: head.id,
          depth,
          order: nav.length + added.length,
        });
      fire("W-2013");
    }
  }
  if (!found.size) return nav;
  for (const [i, b] of blocks.entries()) blocks[i] = found.get(b.id) ?? b;
  const pos = (e: FlatNav) => at.get(e.target) ?? 0;
  return [...nav, ...added].sort((x, y) => pos(x) - pos(y) || x.order - y.order);
}

/**
 * W-141: a bold lead-in that labels a statement or a figure, not a section. (Changed with W-2130)
 * "Keywords" in French, Spanish, Portuguese, German, Italian, Arabic and Persian too.
 */
const STATEMENT_HEAD =
  /^(?:theorem|lemma|proof|definition|corollary|proposition|remark|example|claim|conjecture|exercise|problem|solution|step|case|note|notes|figure|fig|table|key\s*words?|abbreviations?)\b|^(?:mots[\s-]*cl[eé]s?|palabras\s+clave|palavras[\s-]*chave|parole\s+chiave|schl[uü]sselw[oö]rter|(?:ال)?كلمات\s+(?:ال)?(?:مفتاحية|مفاتيح|دالة)|کلمات\s+کلیدی|کلیدواژه)/iu;

/** W-2277: a head of so many words is as long as a sentence. */
const EMPHASIS_MIN_WORDS = 8;
/** W-2277: so many paragraphs with bold words within a sentence show how the text stresses. */
const EMPHASIS_MIN_PLACES = 3;

/**
 * W-141 (new in WP-H3). With no outline, a paragraph that opens with a bold head of at most
 * HEADING_MAX_WORDS words ending in a full stop or colon, then text not in bold ("Study
 * selection. We screened …", "Dados clínicos: paciente …"), is a run-in head when a heading
 * comes before it: it becomes a heading one level below the last heading that is not itself
 * run in, and the rest stays its paragraph. Papers' answer keys list these heads as sections.
 * It takes two or more in the document, and never when they are most of its paragraphs after
 * the first heading (a glossary of bold terms). A head that opens with a statement word
 * ("Theorem 2.", "Proof.", "Note:", "Keywords:") or a figure label stays text.
 */
function styledRunIns(blocks: Block[], fire: Fire): void {
  const found: Array<{ i: number; head: Inline[]; tail: Inline[]; level: number; words: number }> =
    [];
  let parent: number | undefined;
  let firstPage: number | undefined;
  let paragraphs = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "heading") {
      // (Changed with W-2130) The contents' own title is no section that later text stands in.
      if (parent === undefined && isContentsTitle(blockText(b))) continue;
      parent = b.level;
      firstPage ??= b.pageIndex;
      continue;
    }
    // Methods sections in small print too (a small paragraph is no note: notes are apart).
    if (b.kind !== "paragraph" || b.className || parent === undefined) continue;
    paragraphs++;
    // The bold (or italic) pieces at the paragraph's start.
    const leadOf = (k: "bold" | "italic") => {
      let end = 0;
      for (const x of b.content) {
        if (x.kind !== "text") break;
        if (x.text.trim() && !x.style?.[k]) break;
        end += x.text.length;
      }
      return end;
    };
    const bold = leadOf("bold");
    const text = inlinesText(b.content);
    // Or a head in capitals up to a colon, the text after it not ("OBJECTIVES: To identify").
    const caps = /^([^.:]+):\s+(?=\S*\p{Ll})/u.exec(text);
    const capsLead =
      caps &&
      isAllCaps((caps[1] as string).replace(/[^\p{L}]/gu, "")) &&
      /\p{L}{2}/u.test(caps[1] as string)
        ? (caps[1] as string).length + 1
        : 0;
    const end = bold || leadOf("italic") || capsLead;
    if (!end) continue;
    const lead = text.slice(0, end);
    let stop = lead.trimEnd().length;
    if (!/[.:]$/u.test(lead.trimEnd())) {
      // The stop may be set in the body face just after the head.
      const p = /^[.:]/u.exec(text.slice(end));
      if (!p) continue;
      stop = end + 1;
    }
    const head = text.slice(0, stop).trim();
    const words = head.split(/\s+/u);
    if (words.length > HEADING_MAX_WORDS || !/^\p{L}/u.test(head) || STATEMENT_HEAD.test(head))
      continue;
    // An italic head has two words or more: one italic word is a name ("Drosophila.").
    if (/^\p{Ll}/u.test(head) || (!bold && !capsLead && words.length < 2)) continue;
    const rest = text.slice(stop);
    // The rest is a paragraph of prose, longer than a heading: a short value after a label is
    // a field ("Received: January 25, 2024", "Conceptualization: A. Author.").
    if (!/^\s+\S/u.test(rest) || !/\p{L}/u.test(rest)) continue;
    if (rest.trim().split(/\s+/u).length <= HEADING_MAX_WORDS) continue;
    // A paragraph on the first heading's page in small print is the front matter's side
    // column ("Citation: …", "Copyright: …"), not a section's text.
    if (b.pageIndex === firstPage && b.small) continue;
    // (Changed with W-1901) Nor is one alone in small print right after text in the body's size: a
    // picture's caption ("Graphics gallery. This illustrates …"). Small sections follow one another.
    const [above, below] = [blocks[i - 1], blocks[i + 1]];
    if (
      b.small &&
      above?.kind === "paragraph" &&
      !above.small &&
      !(below?.kind === "paragraph" && below.small)
    )
      continue;
    const [h] = splitInlines(b.content, stop);
    const [, tail] = splitInlines(b.content, stop);
    const first = tail[0];
    if (first?.kind === "text") tail[0] = { ...first, text: first.text.trimStart() };
    found.push({ i, head: h, tail, level: Math.min(parent + 1, 6), words: words.length });
  }
  if (found.length < 2 || 2 * found.length > paragraphs) return;
  // W-2277 (new in WP-HX): a text that sets words within its sentences in bold sets sentences so
  // too. Where most of its heads are that long, those are the first sentences of paragraphs.
  const long = found.filter((f) => f.words >= EMPHASIS_MIN_WORDS);
  if (2 * long.length >= found.length && stressedPlaces(blocks) >= EMPHASIS_MIN_PLACES) {
    fire("W-2277", long.length);
    for (const f of long) found.splice(found.indexOf(f), 1);
  }
  for (const f of found.reverse()) {
    const b = blocks[f.i] as ParagraphBlock;
    const heading = promote({ ...b, content: f.head }, f.level, "pattern");
    heading.lines = undefined;
    // W-1305 (new in WP-DO): the head is shown run into its paragraph, as printed.
    heading.className = "run-in";
    heading.navLabel = inlinesText(f.head).trim().replace(/[.:]$/u, "");
    blocks.splice(f.i, 1, heading, { ...b, id: `${b.id}-r`, content: f.tail });
    fire("W-141");
  }
}

// ---------------------------------------------------------------------------------------------
// W-42 face cue (new in WP-G): headings set in a face of their own

/**
 * W-42 face cue (new in WP-G). Many journals set their headings in a face of their own at
 * about body size ("AdvP41461E" over an "AdvP49811" body, "Univers" over "Times", an italic
 * cut used for nothing else), and the font name does not say bold, so W-42(b) misses them.
 * The cue is learnt from the document: a face other than the body face is a heading face when
 * most of the paragraphs set wholly in it (at least two) are heading-shaped — short (W-42's
 * line and word limits), not ending in sentence punctuation, and followed by a paragraph in
 * another face, the text the heading introduces. Inline use (emphasis, names) is not counted.
 * Those heading-shaped paragraphs become candidates; their style key carries the face, so
 * W-56 ranks two such faces apart. Returns the face of each promoted block.
 */
function faceHeads(
  blocks: Block[],
  stats: { bodySize: number; bodyFont?: string },
  fire: Fire,
): Map<string, string> {
  const out = new Map<string, string>();
  if (!stats.bodyFont) return out;
  const faceOf = (b: Block): string | undefined => {
    if (b.kind !== "paragraph" || b.className || b.small) return undefined;
    const runs = (b.lines ?? []).flatMap((l) => l.runs).filter((r) => r.text.trim() && !r.script);
    const f = runs[0]?.font;
    return f && runs.every((r) => r.font === f) ? f : undefined;
  };
  const shaped = new Map<string, number[]>();
  const whole = new Map<string, number>();
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    const f = faceOf(b);
    if (!f || f === stats.bodyFont || b.kind !== "paragraph") continue;
    whole.set(f, (whole.get(f) ?? 0) + 1);
    const text = inlinesText(b.content).trim();
    const next = blocks[i + 1];
    // W-1448 (WP-DW): a paragraph after a statement's wide gap is read as after a break, as
    // when the gap was one: no text the line introduces.
    const nextRuns =
      next?.kind === "paragraph" && !next.statementGap
        ? (next.lines ?? []).flatMap((l) => l.runs)
        : [];
    if (
      (b.lines?.length ?? 0) > HEADING_MAX_LINES ||
      !/\p{L}/u.test(text) ||
      text.split(/\s+/).length > HEADING_MAX_WORDS ||
      /[.!?:;,]$/u.test(text) ||
      !nextRuns.some((r) => r.text.trim() && r.font !== f)
    )
      continue;
    shaped.set(f, [...(shaped.get(f) ?? []), i]);
  }
  for (const [f, list] of shaped) {
    if (list.length < 2 || 2 * list.length <= (whole.get(f) ?? 0)) continue;
    for (const i of list) {
      const b = blocks[i] as ParagraphBlock;
      blocks[i] = promote(b, 1, "style");
      out.set(b.id, f);
    }
    fire("W-42.face", list.length);
  }
  return out;
}

/** A heading's leading lines that hold its W-44 label, and the rest (the title). */
function labelLines(b: HeadingBlock): { label: Line[]; title: Line[] } {
  const lines = b.lines ?? [];
  const want = inlinesText(b.label ?? []).replace(/\s+/g, "").length;
  let have = 0;
  let k = 0;
  while (k < lines.length - 1 && have < want) {
    have += (lines[k] as Line).text.replace(/\s+/g, "").length;
    k++;
  }
  if (k === 0) return { label: lines, title: lines };
  return { label: lines.slice(0, k), title: lines.slice(k) };
}

export function demote(b: HeadingBlock, className: ParagraphBlock["className"]): ParagraphBlock {
  const content: Inline[] = b.label ? [...b.label, { kind: "break" }, ...b.content] : b.content;
  return {
    kind: "paragraph",
    id: b.id,
    pageIndex: b.pageIndex,
    box: b.box,
    lines: b.lines,
    content,
    className,
    align: b.align,
  };
}

/** A heading made from a candidate or a short paragraph. */
export function promote(
  b: HeadingBlock | ParagraphBlock,
  level: number,
  source: HeadingBlock["source"],
): HeadingBlock {
  if (b.kind === "heading") return { ...b, level, source };
  return {
    kind: "heading",
    id: b.id,
    pageIndex: b.pageIndex,
    box: b.box,
    lines: b.lines,
    level,
    content: b.content,
    navLabel: inlinesText(b.content).trim(),
    chapterStart: false,
    source,
    align: b.align === "left" ? undefined : b.align,
  };
}

/** The W-44 nav label: "Chapter 3: The Storm". */
export function labelled(label: string, title: string): string {
  const l = unspace(label).replace(/[.:]\s*$/, "");
  // W-841 (WP-AP): a chapter word alone ("Chapter", its number not printed) adds nothing to the
  // contents entry: the title alone.
  if (title && BARE_CHAPTER.test(l)) return title;
  return title ? `${l}: ${title}` : l;
}

// ---------------------------------------------------------------------------------------------
// W-44: label + title

/**
 * W-703 (WP-AI): a chapter word label ("Capítulo 1.", "Chapter 3") set at body size over a
 * larger title ranks by its title's style: the label's key is a body-size key that sections in
 * a bold face outranked, so the chapters fell under their own sections.
 */
function bodyLabelKeys(
  blocks: Block[],
  stats: HeadingsInput["stats"],
  keys: Map<string, string>,
  fire: Fire,
) {
  for (const b of blocks) {
    if (b.kind !== "heading" || !b.label) continue;
    if (!CHAPTER_START.test(unspace(inlinesText(b.label).trim()))) continue;
    const split = labelLines(b);
    if (split.label === split.title || split.title.length === 0) continue;
    const label = styleKey(
      { ...b, lines: split.label, content: b.label, label: undefined },
      stats.bodySize,
    );
    const title = styleKey({ ...b, lines: split.title, label: undefined }, stats.bodySize);
    if (label.ratio >= HEADING_SIZE_RATIO || title.ratio < HEADING_SIZE_RATIO) continue;
    keys.set(b.id, keyString(title));
    fire("W-703");
  }
}

/** W-702: a verse block's rows or a paragraph's text, as a heading's content. */
function titleContent(b: Block): Inline[] | undefined {
  if (b.kind === "verse")
    return b.rows.flatMap((r, i) => (i ? [{ kind: "text" as const, text: " " }, ...r] : r));
  if (b.kind === "paragraph" && !b.className) return b.content;
  return undefined;
}

/**
 * W-702 (WP-AI): a chapter label heading ("Capítulo 1", "Chapter 3", "Part II", a chapter word
 * and its number, nothing else) takes the block right below it on its page as its title when
 * that block is display text S9 or S10 did not make a heading: a verse block or a paragraph of
 * at most HEADING_MAX_WORDS words, ending in no stop, comma, colon or semicolon, set in capitals, bold or larger than the body, and within reach:
 * from the label's baseline to the title's top at most 2 × the largest of PP, LP, the title's
 * size and the label's size (white space around display type grows with it). (Changed in WP-AL,
 * W-764: no reach, the block right below on the page is the title; up to LABEL_TITLE_MAX_WORDS.)
 */
function displayTitle(a: HeadingBlock, b: Block, stats: HeadingsInput["stats"]): boolean {
  const aText = inlinesText(a.content).trim();
  // W-884 (WP-AR): a kicker, one lower-case word in display type over the title ("review",
  // "briefing"), names the kind of piece as a chapter word does: the title below is its title.
  const kicker = /^\p{Ll}[\p{Ll}-]*$/u.test(aText);
  if (!kicker && (!CHAPTER_START.test(aText) || !isLabel(aText))) return false;
  if (b.pageIndex !== a.pageIndex) return false;
  const content = titleContent(b);
  if (!content) return false;
  const text = inlinesText(content).replace(/\s+/g, " ").trim();
  if (!text || text.split(" ").length > LABEL_TITLE_MAX_WORDS) return false;
  if (/[.,;:]$/.test(text)) return false;
  if (isLabel(text) || isChapterPattern(text)) return false;
  // W-884: a numbered head under a kicker is a section of its own.
  if (kicker && /^\p{N}/u.test(text)) return false;
  const key = styleKey(b, stats.bodySize);
  if (!key.caps && !key.bold && key.ratio < HEADING_SIZE_RATIO) return false;
  const al = a.lines?.at(-1);
  const bl = b.lines?.[0];
  if (!al || !bl) return false;
  // W-764 (WP-AL): the block right below the label on its page, whatever the white space
  // between them (nothing else stands there): a title set far down the page under its label.
  return bl.baseline > al.baseline;
}

/**
 * W-764 (WP-AL): the most words of a title under a chapter label. The label says a title
 * follows, so a long one (a thesis-like chapter title) is still the title: twice the words a
 * heading may have alone.
 */
const LABEL_TITLE_MAX_WORDS = 2 * HEADING_MAX_WORDS;

/**
 * W-706 (WP-AI): a chapter label heading's title runs on into the heading below it on its page
 * when S6 cut the title's lines into two regions: the title does not end a sentence, the next
 * heading's first line is in the size of the title's last line (within SAME_SIZE_TOL) and one
 * line pitch of it (its baseline at most 1.5 × that size below), and the label opens with a
 * chapter word ("Capítulo 6", "Chapter 3") or is a number over a title confirmed by the outline.
 */
function titleRunsOn(a: HeadingBlock, b: HeadingBlock, outline: OutlineEntry[]): boolean {
  if (b.pageIndex !== a.pageIndex) return false;
  const label = unspace(inlinesText(a.label ?? []).trim());
  if (!CHAPTER_START.test(label)) {
    // W-706: a bare number is enough only if the outline confirms the two halves of the title.
    const first = inlinesText(a.content).trim();
    if (!BARE_NUMBER_RE.test(label) || !first.endsWith(":")) return false;
    const second = inlinesText(b.content);
    const names = (text: string) => {
      const match = (e: OutlineEntry): boolean =>
        (e.target?.pageIndex === a.pageIndex && sameWords(e.title, text)) || e.children.some(match);
      return outline.some(match);
    };
    if (!names(first + second) || names(second)) return false;
  }
  if (/[.!?]$/.test(inlinesText(a.content).trim())) return false;
  const al = a.lines?.at(-1);
  const bl = b.lines?.[0];
  if (!al || !bl || (a.lines?.length ?? 0) < 2) return false;
  if (Math.abs(al.size - bl.size) > SAME_SIZE_TOL * al.size) return false;
  const step = bl.baseline - al.baseline;
  return step > 0 && step <= TITLE_RUN_ON_PITCH * al.size;
}

/** W-706: the largest baseline step, in the title's size, between two lines of one title. */
const TITLE_RUN_ON_PITCH = 1.5;

/**
 * W-766 (WP-AL): a title set in two heading blocks (S6 or S9 cut it at a wider line step): the
 * heading right below another on its page, in the same size (within SAME_SIZE_TOL) and within
 * 2 x the largest of PP, LP and that size, with LABEL_TITLE_MAX_WORDS words in all, continues it
 * when the first breaks off mid-title (it
 * ends in a colon, a comma or a dash) or the second opens in lower case ("Un trilemma
 * nell'Antigone di Sofocle:" / "deridere, punire o mortificare?"). Neither is a label.
 */
function titleContinues(a: HeadingBlock, b: HeadingBlock, stats: HeadingsInput["stats"]): boolean {
  if (b.pageIndex !== a.pageIndex) return false;
  const aText = inlinesText(a.content).replace(/\s+/gu, " ").trim();
  const bText = inlinesText(b.content).replace(/\s+/gu, " ").trim();
  if (!aText || !bText || isLabel(aText) || isLabel(bText)) return false;
  if (isChapterPattern(bText) || /^\d/u.test(bText)) return false;
  // (Changed with W-1766) nor under its own letter ("a. Results" under "5. FINDINGS").
  if (/^\p{Ll}[.)]\s/u.test(bText)) return false;
  if (isByline(aText) && isByline(bText)) return false;
  // A title's second half ends the title; one that ends with a colon too is the next key of a
  // column of terms ("ANC:", "ARNHE:", \u2026), not a continuation.
  if (/:$/u.test(bText)) return false;
  const al = a.lines?.at(-1);
  const bl = b.lines?.[0];
  if (!al || !bl) return false;
  // W-849 (WP-AP): a title stacked in display capitals of several sizes ("TEORIA" / "DOS ATOS"
  // / "DE FALA"): both headings all capitals, every line in display type (DISPLAY_TYPE_RATIO
  // times the body size or more), the step under 2 x the larger size. A size change cut it.
  const display = (h: HeadingBlock) =>
    (h.lines ?? []).every((l) => l.size >= DISPLAY_TYPE_RATIO * stats.bodySize) &&
    isAllCaps(inlinesText(h.content).replace(/[^\p{L}]/gu, ""));
  const stacked = display(a) && display(b) && !/[.!?]$/u.test(aText);
  if (!stacked && !/[:,\u2013\u2014-]$/u.test(aText) && !/^\p{Ll}/u.test(bText)) return false;
  const words = `${aText} ${bText}`.split(" ").length;
  if (words > LABEL_TITLE_MAX_WORDS) return false;
  const step = bl.baseline - al.baseline;
  if (stacked) return step > 0 && step <= 2 * Math.max(al.size, bl.size);
  if (Math.abs(al.size - bl.size) > SAME_SIZE_TOL * al.size) return false;
  return step > 0 && step <= 2 * Math.max(stats.paraPitch, stats.linePitch, al.size);
}

/**
 * W-2111: a list of terms, each bold with its description in regular type under it ("**Url: Uniform
 * Resource Locator**" / "stringa che inseriamo nella barra …"), twice or more on one page. The
 * description opens in lower case like a title's second half (W-766), but a title does not lose its
 * weight half way time after time: it is a paragraph, and no part of its term.
 */
function describedTerms(blocks: Block[], stats: HeadingsInput["stats"], fire: Fire) {
  const byPage = new Map<number, number[]>();
  for (let i = 0; i < blocks.length - 1; i++) {
    const a = blocks[i] as Block;
    const b = blocks[i + 1] as Block;
    if (a.kind !== "heading" || b.kind !== "heading" || a.label || b.label) continue;
    if (!a.lines?.length || !a.lines.every(allBold) || !b.lines?.length) continue;
    if (b.lines.some((l) => l.runs.some((r) => /\S/u.test(r.text) && (r.style.bold || r.fakeBold))))
      continue;
    if (!/^\p{Ll}/u.test(inlinesText(b.content).trim()) || !titleContinues(a, b, stats)) continue;
    byPage.set(a.pageIndex, [...(byPage.get(a.pageIndex) ?? []), i + 1]);
  }
  for (const at of byPage.values()) {
    if (at.length < 2) continue;
    for (const i of at) {
      blocks[i] = demote(blocks[i] as HeadingBlock, undefined);
      fire("W-2111");
    }
  }
}

function mergeLabels(
  blocks: Block[],
  stats: HeadingsInput["stats"],
  fire: Fire,
  merged: (label: string, title: string) => void,
  pieces: Map<string, number>,
  outline: OutlineEntry[],
) {
  describedTerms(blocks, stats, fire);
  for (let i = 0; i < blocks.length - 1; i++) {
    const a = blocks[i] as Block;
    const b = blocks[i + 1] as Block;
    if (a.kind === "heading" && !a.label && b.kind !== "heading") {
      if (displayTitle(a, b, stats)) {
        const content = titleContent(b) as Inline[];
        blocks.splice(i + 1, 1);
        blocks[i] = {
          ...a,
          label: a.content,
          content,
          lines: [...(a.lines ?? []), ...(b.lines ?? [])],
          navLabel: labelled(inlinesText(a.content).trim(), inlinesText(content).trim()),
        };
        fire("W-702");
      }
      continue;
    }
    if (a.kind === "heading" && a.label && b.kind === "heading" && !b.label) {
      if (titleRunsOn(a, b, outline)) {
        blocks.splice(i + 1, 1);
        const content: Inline[] = [...a.content, { kind: "text", text: " " }, ...b.content];
        blocks[i] = {
          ...a,
          content,
          lines: [...(a.lines ?? []), ...(b.lines ?? [])],
          navLabel: labelled(
            inlinesText(a.label).trim(),
            inlinesText(content).replace(/\s+/g, " ").trim(),
          ),
        };
        merged(a.id, b.id);
        fire("W-706");
        i--;
      }
      continue;
    }
    if (a.kind !== "heading" || b.kind !== "heading" || a.label || b.label) continue;
    const aText = inlinesText(a.content).trim();
    const bText = inlinesText(b.content).trim();
    if (titleContinues(a, b, stats)) {
      blocks.splice(i + 1, 1);
      merged(a.id, b.id);
      blocks[i] = {
        ...a,
        content: [...a.content, { kind: "text", text: " " }, ...b.content],
        lines: [...(a.lines ?? []), ...(b.lines ?? [])],
        navLabel: `${a.navLabel.trim()} ${b.navLabel.trim()}`,
      };
      pieces.set(a.id, (pieces.get(a.id) ?? 1) + (pieces.get(b.id) ?? 1));
      fire("W-766");
      i--;
      continue;
    }
    // W-884 (WP-AR): a kicker over a heading is its label too, when the heading below is no
    // numbered head and the kicker is set larger.
    const kicker =
      /^\p{Ll}[\p{Ll}-]*$/u.test(aText) &&
      !/^\p{N}/u.test(bText) &&
      (a.lines?.[0]?.size ?? 0) > (b.lines?.[0]?.size ?? Number.POSITIVE_INFINITY);
    if ((!kicker && !isLabel(aText)) || isLabel(bText) || isChapterPattern(bText)) continue;
    if (a.pageIndex !== b.pageIndex) continue;
    // "within 2 × PP": from the label's baseline to the top of the title's first line
    // (W-44, changed after KOReader review: a large title no longer counts against the gap).
    const al = a.lines?.at(-1);
    const bl = b.lines?.[0];
    // W-702 (WP-AI): under a chapter word label the reach was display text's.
    // W-764 (WP-AL): under a chapter word label, the heading right below it on its page is its
    // title whatever the white space between them.
    const reach =
      CHAPTER_START.test(aText) && al && bl ? Number.POSITIVE_INFINITY : 2 * stats.paraPitch;
    if (al && bl && bl.baseline - bl.size - al.baseline > reach) continue;
    blocks.splice(i + 1, 1);
    merged(a.id, b.id);
    blocks[i] = {
      ...a,
      label: a.content,
      content: b.content,
      lines: [...(a.lines ?? []), ...(b.lines ?? [])],
      navLabel: labelled(aText, bText.replace(/[.:]\s*$/, "")),
    };
    fire("W-44");
  }
}

// ---------------------------------------------------------------------------------------------
// W-54 + W-55: the outline

/**
 * W-54 (WP-S): an entry naming a figure or a table ("Figure 3 Activation …", "TABLE_1").
 * W-704 (WP-AI): in the caption words of other languages too ("Figura 1.", "Tabla 2", "Cuadro 3",
 * "Abbildung 4", "Tableau 5", "Gráfico 6", "Ilustración 7", "Mapa 8");
 * in Hebrew, Arabic and Persian since W-2133 reads their bookmarks.
 */
const FLOAT_ENTRY =
  /^(?:fig(?:ure|ura)?|tab(?:le|la|ela|elle|leau|ella)?|abb(?:ildung)?|cuadro|quadro|gr[aá]fic[oa]|ilustra(?:ci[oó]n|[cç][aã]o)|illustration|mapa|scheme|plate|chart|תרשים|איור|טבלה|גרף|(?:ال)?(?:شكل|جدول)|شکل|نمودار)s?\.?[\s_]*\p{Nd}/iu;
/** W-230 (WP-F3): two entries of one title and page this many line pitches apart are two places. */
const OUTLINE_SAME_PLACE = 2;
/** W-54 (WP-F2): pages after an outline entry's target page searched for its heading. */
const OUTLINE_PAGES_AHEAD = 2;
/**
 * W-54 (WP-S): a generated id, not a title ("Section_4", "Anchor_18"). W-701 (WP-AI): a
 * lowercase word with a number glued on and nothing else ("ref28", "bm3") is a link target's name:
 * junk (W-159), its children move up.
 */
const ID_ENTRY = /^\p{L}+_\d+$/u;
const TARGET_ID_ENTRY = /^\p{Ll}+\d+$/u;

/**
 * W-54 (WP-H round): an entry that is a page or a link back, not a section: "Page 7",
 * "Pg. 2_GoBack", "Go back to TOC", "Go to pg. 5", "Back to top", "Return to contents", "TOC".
 * (Changed in WP-M) a numbered front or back page too ("Back page 1", a report's cover pages).
 * (Changed in WP-F2) a word processor's hidden bookmark: one word starting with an underscore
 * ("_Hlk225932304", "_Toc1234", "_heading=h.zddk2sof71xz").
 */
const LINK_ENTRY =
  /^(?:(?:(?:front|back)\s+)?(?:page|pg\.?)\s*\d+|.*_goback\b.*|(?:go\s+(?:back\s+)?to|back\s+to|return\s+to)\b.*|toc|_\S+)$/iu;

/**
 * W-54 (WP-H round): the outline without its page and link-back entries (their children move up
 * a level). Newsletters bookmark every page and every "back to contents" link; those entries
 * name no section, so they are neither headings nor evidence that the outline names sections.
 */
/** W-769: an entry's leading number, as the series it belongs to and its value. */
function seriesNumber(title: string): { series: string; n: number } | undefined {
  const m = /^\s*(?:([IVXLC]+)|(\d{1,3}))([.)]|\s)/u.exec(title);
  if (!m) return undefined;
  const after = m[3] === ")" || m[3] === "." ? m[3] : " ";
  if (m[2]) return { series: `arabic${after}`, n: Number(m[2]) };
  const roman = m[1] as string;
  const value: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  let n = 0;
  for (let i = 0; i < roman.length; i++) {
    const v = value[roman[i] as string] as number;
    const next = value[roman[i + 1] as string] ?? 0;
    n += v < next ? -v : v;
  }
  return { series: `roman${after}`, n };
}

/**
 * W-769 (WP-AL): an outline that nests a book's chapters under the first ("I." holding "II." to
 * "VII." and the bibliography): a child whose number continues its parent's series (the same
 * numerals and the same stop, one more) is the parent's next sibling, and every child after it
 * moves up with it. Applied at every depth.
 */
function seriesLift(outline: OutlineEntry[], fire: Fire): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  const queue = [...outline];
  while (queue.length) {
    const e = queue.shift() as OutlineEntry;
    const own = seriesNumber(e.title);
    const at = own
      ? e.children.findIndex((c) => {
          const n = seriesNumber(c.title);
          return n?.series === own.series && n.n === own.n + 1;
        })
      : -1;
    if (at >= 0) {
      queue.unshift(...e.children.slice(at));
      out.push({ ...e, children: seriesLift(e.children.slice(0, at), fire) });
      fire("W-769");
    } else out.push({ ...e, children: seriesLift(e.children, fire) });
  }
  return out;
}

function linkFree(outline: OutlineEntry[], fire: Fire): OutlineEntry[] {
  return outline.flatMap((e) => {
    const children = linkFree(e.children, fire);
    if (!LINK_ENTRY.test(cleanNavLabel(e.title))) return [{ ...e, children }];
    fire("W-54.link");
    return children;
  });
}

/**
 * W-159 (WP-J): a file's name ("Binder1.pdf", "Back pages.pdf", "190DC01A.JPG"), no path.
 * (Changed in WP-W2, W-462) Up to 255 characters, a file name's own limit: a merged file's
 * entries carry the long names of the files merged into it.
 */
const FILE_ENTRY =
  /^([^/\\]{1,251})\.(?:pdf|docx?|rtf|odt|pptx?|xlsx?|indd|idml|qxp|txt|html?|tiff?|jpe?g|png|gif|eps|ai|psd)$/iu;
/**
 * W-159 (WP-J): a code, not a title: one token of Latin letters and digits, with an underscore
 * and a digit ("OLE_LINK2", "rainbow_Page_001_Image_0001"), a hyphen and three digits
 * ("CIR8329-001"), or letters between digits ("HBA0841R001"). A word with a note number glued
 * on ("Recommendations261F") or a short hyphened name ("Covid-19") is no code.
 * W-665 (WP-AG): also a file's name with a date stamp in front, four digits or more glued to
 * four letters or more, with a hyphen or underscore after ("261123bookname-print",
 * "2023book_cover"); "1960s-style" is a word.
 */
const CODE_ENTRY =
  /^(?=[\w.()-]{8,}$)(?=(?:.*\p{L}){2})(?:.*_.*\d|(?=(?:\D*\d){3}).*-.*\d|.*\d\p{L}+\d|\d{4,}\p{L}{4,}.*[-_]).*$/u;
/**
 * W-159 (WP-J): a placeholder name a PDF maker gives an entry ("Bookmark 3", "Untitled",
 * "Blank Page", "Slide 12", the Acrobat tag tree's "Structure Bookmarks").
 */
const PLACEHOLDER_ENTRY =
  /^(?:(?:new\s+|structure\s+)?bookmarks?|untitled|blank\s+page|slide|投影片編號|スライド番号)\s*\d*$/iu;
/**
 * W-159 (changed in WP-R): a tag tree's element type standing as a title ("Document",
 * "Article", "Figure", "Story"): Acrobat's structure bookmarks name each element by its type.
 * Case and spelling exactly as the tag; types that are also section names ("Index", "Part",
 * "Table", "Section") are not taken.
 */
const STRUCT_TYPE_ENTRY =
  /^(?:Document|Art|Article|Sect|Div|Story|NonStruct|Private|Figure|Formula|Textbox|Span|Artifact|TOCI|LBody|Lbl|TR|TH|TD)$/u;
/**
 * W-440 (WP-U): a web or mail address standing as a title: a link's text made into a bookmark
 * (Acrobat's structure bookmarks take every Link element). An address names no section.
 */
const ADDRESS_ENTRY =
  /^(?:(?:https?|ftp):\/\/\S+|www\.\S+\.\S+|(?:mailto:)?[\w.+-]+@[\w-]+(?:\.[\w-]+)+)$/iu;
/**
 * W-440 (WP-U): an outline with this share of its entries web or mail addresses is the PDF's
 * links made into bookmarks (with the note numbers, cross-references and contents lines around
 * them), not its sections.
 */
const LINK_LAYER_SHARE = 0.2;
/** W-159 (WP-J): a sequence number glued to the title, with no space ("1作品集目次"). */
const GLUED_NUMBER = /^(\d+)(?=[\p{L}【「『（(])/u;

/**
 * W-2011 (new in WP-HD): names the software that made the PDF gives its own marks: a hidden
 * bookmark ("_GoBack", "_heading=h.30j0zll"), a link's target ("title_link", "result_box"), a
 * slide without a title ("Slide Number 11"), a list of a page's links ("Active Content List"),
 * the markup around a title ("&/title;&sec id="). They count only where the book prints no such
 * words: a manual has sections named "_exit" and "parse_datetime".
 */
const SOFTWARE_NAME =
  /^(?:_\S+|\p{Ll}+(?:_\p{Ll}+)+|slide\s+number\s+\d+|active\s+content\s+list|[&<]\/\p{Ll}+[;>].*)$/iu;

/** W-2011: whether the book prints a title's words. */
function printedIn(blocks: Block[]): (title: string) => boolean {
  let all: string | undefined;
  return (title) => {
    all ??= solid(blocks.map(wordsOf).join(" "));
    return all.includes(solid(title));
  };
}

/** W-159 (WP-J): a title that names no section: a file, a code or a placeholder. */
export function junkEntryTitle(title: string): boolean {
  const t = cleanNavLabel(title);
  return (
    FILE_ENTRY.test(t) ||
    CODE_ENTRY.test(t) ||
    PLACEHOLDER_ENTRY.test(t) ||
    TARGET_ID_ENTRY.test(t) ||
    STRUCT_TYPE_ENTRY.test(t) ||
    ADDRESS_ENTRY.test(t)
  );
}

/**
 * W-159 (WP-J): the outline without the entries the software that made the PDF left in it:
 * files, codes and placeholder names (their children move up a level), an entry repeating an
 * earlier one's title and page, and sequence numbers glued onto every sibling's title
 * ("1作品集目次", "2倉橋…"; stripped when they count 0 or 1, 2, 3 … over three siblings or more).
 */
function junkFree(
  outline: OutlineEntry[],
  fire: Fire,
  junk: { n: number },
  linePitch: number,
  printed: (title: string) => boolean,
): OutlineEntry[] {
  // W-159 (changed in WP-R): an outline with an entry named by a tag type ("Document",
  // "Article", "Figure") is the whole tag tree made into bookmarks, a paragraph an entry: no
  // contents at all. It goes whole, and the headings come from style (W-56).
  const all = (es: OutlineEntry[]): OutlineEntry[] => es.flatMap((e) => [e, ...all(e.children)]);
  const entries = all(outline);
  if (entries.some((e) => STRUCT_TYPE_ENTRY.test(cleanNavLabel(e.title)))) {
    fire("W-159.tag-tree");
    junk.n += entries.length;
    return [];
  }
  // W-440 (WP-U): an outline of the PDF's links (addresses, note numbers, "Section 4",
  // "Figure 3", each contents line) goes whole too: what is left of it names no sections.
  const addresses = entries.filter((e) => ADDRESS_ENTRY.test(cleanNavLabel(e.title))).length;
  if (addresses >= OUTLINE_MIN_ENTRIES && addresses >= LINK_LAYER_SHARE * entries.length) {
    fire("W-440");
    junk.n += entries.length;
    return [];
  }
  // W-462 (WP-W2): a file's name without its extension, where another entry names that file
  // ("Report 11-2021" beside "Report 11-2021.pdf"), is the same file.
  const stems = new Set(
    entries
      .map((e) => FILE_ENTRY.exec(cleanNavLabel(e.title))?.[1]?.trim())
      .filter((s): s is string => !!s),
  );
  // W-230 (WP-F3): the y and depth each title and page was seen at. An entry with the same
  // title and page at another depth and more than OUTLINE_SAME_PLACE line pitches away is
  // another place: a paper's abstract bookmarks its "Background" sub-head on the page of the
  // section "Background". At one depth it stays a repeat (a section bookmarked twice).
  const seen = new Map<string, { y?: number; depth: number }[]>();
  const repeats = (key: string, y: number | undefined, depth: number) =>
    (seen.get(key) ?? []).some(
      (s) =>
        s.depth === depth ||
        s.y === undefined ||
        y === undefined ||
        Math.abs(s.y - y) <= OUTLINE_SAME_PLACE * linePitch,
    );
  const walk = (entries: OutlineEntry[], depth = 0): OutlineEntry[] => {
    const nums = entries.map((e) => GLUED_NUMBER.exec(e.title.trim())?.[1]);
    const first = Number(nums[0]);
    const glued =
      entries.length >= OUTLINE_MIN_ENTRIES &&
      first <= 1 &&
      nums.every((n, i) => n !== undefined && Number(n) === first + i);
    return entries.flatMap((e) => {
      let title = e.title;
      if (glued) {
        title = title.trim().replace(GLUED_NUMBER, "");
        fire("W-159.number");
      }
      const children = walk(e.children, depth + 1);
      const label = cleanNavLabel(title);
      const key = e.target && label ? `${e.target.pageIndex} ${label}` : undefined;
      if (junkEntryTitle(label) || stems.has(label) || (key && repeats(key, e.target?.y, depth))) {
        fire("W-159");
        junk.n++;
        return children;
      }
      if (SOFTWARE_NAME.test(label) && !printed(label)) {
        fire("W-2011");
        junk.n++;
        return children;
      }
      if (key) seen.set(key, [...(seen.get(key) ?? []), { y: e.target?.y, depth }]);
      return [{ ...e, title, children }];
    });
  };
  return walk(outline);
}

/**
 * W-54 (WP-S): the outline's section entries. An entry naming a figure or a table is a list of
 * figures, not a section (its children stay, a level up). Only for judging the outline: a used
 * outline keeps its figure entries in the contents.
 */
function sectionOutline(outline: OutlineEntry[]): OutlineEntry[] {
  return outline.flatMap((e) =>
    FLOAT_ENTRY.test(e.title.trim())
      ? sectionOutline(e.children)
      : [{ ...e, children: sectionOutline(e.children) }],
  );
}

/**
 * W-54 (WP-S): the outline names the text's sections. It does not when, figures and tables
 * left out, fewer than OUTLINE_MIN_ENTRIES entries are left ("Title", "References"), when most of
 * its titles are generated ids ("Section_1" … "Section_30"), or when it names too few sections:
 * under OUTLINE_MIN_ENTRIES distinct names, and those not most of its titles (every entry the
 * paper's title). Then the levels come from style ranking (W-56).
 */
/** (Changed in WP-J) W-159's junk entries count as generated ids here. */
function outlineNames(full: OutlineEntry[], fire: Fire, junk = 0): boolean {
  const outline = sectionOutline(full);
  const titles: string[] = [];
  const walk = (es: OutlineEntry[]) => {
    for (const e of es) {
      titles.push(cleanNavLabel(e.title));
      walk(e.children);
    }
  };
  walk(outline);
  const seen = new Set<string>();
  let named = 0;
  let ids = junk;
  for (const t of titles) {
    const key = normTokens(t).join(" ");
    if (ID_ENTRY.test(t)) ids++;
    else if (key && !seen.has(key)) named++;
    seen.add(key);
  }
  const pruned = titles.length < flattenCount(full);
  const ok =
    (!pruned || titles.length >= OUTLINE_MIN_ENTRIES) &&
    2 * ids < titles.length + junk &&
    (named >= OUTLINE_MIN_ENTRIES || 2 * named > titles.length);
  if (!ok) fire("W-54.unnamed");
  return ok;
}

const flattenCount = (es: OutlineEntry[]): number =>
  es.reduce((n, e) => n + 1 + flattenCount(e.children), 0);

interface FlatNav {
  label: string;
  target: string;
  /** Nesting depth before W-101's no-skip rule. */
  depth: number;
  /** Position in the outline, for the reordering warning. */
  order: number;
  /** Points at title-page text: listed, but not a chapter start (W-56(6), W-78). */
  titlePage?: boolean;
}

/** W-1580: a repeated subordinate style in a section the outline names. */
function outlineSubheads(
  blocks: Block[],
  used: Set<string>,
  bodySize: number,
): Map<string, number> {
  const levels = new Map<string, number>();
  const groups = new Map<string, { level: number; heads: HeadingBlock[] }>();
  let parent: HeadingBlock | undefined;
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading") continue;
    const text = blockText(b).trim();
    if (used.has(b.id)) {
      parent =
        b.level < MAX_HEADING_LEVELS && /^(?:\d+(?:\.\d+)*|[IVX]+)\.?\s+/.test(text)
          ? b
          : undefined;
      continue;
    }
    if (
      !parent ||
      blocks[i + 1]?.kind !== "paragraph" ||
      !/^\p{Lu}/u.test(text) ||
      /[.!?:;,]$/.test(text) ||
      /^(?:fig(?:ure)?|tab(?:le)?)\.?\s*\d/i.test(text)
    )
      continue;
    const child = styleKey(b, bodySize);
    const section = styleKey(parent, bodySize);
    if (
      !section.bold ||
      !child.bold ||
      child.caps ||
      child.ratio < HEADING_SIZE_RATIO ||
      child.ratio > section.ratio ||
      (child.ratio === section.ratio && !section.caps)
    )
      continue;
    const key = `${parent.id} ${keyString(child)}`;
    const group = groups.get(key) ?? { level: parent.level + 1, heads: [] };
    group.heads.push(b);
    groups.set(key, group);
  }
  for (const { level, heads } of groups.values()) {
    if (new Set(heads.map(blockText)).size !== heads.length || heads.length < 2) continue;
    for (const h of heads) levels.set(h.id, level);
  }
  return levels;
}

/** W-2012: heads of one style before it reads as a level the outline leaves out. */
const UNLISTED_MIN_HEADS = 3;
/** W-2012: share of a style's heads with running text right below them, and with words of their own. */
const UNLISTED_SHARE = 0.75;

/** W-2012: running text: two lines or more of prose, or a list. */
function runningText(b: Block | undefined): boolean {
  if (b?.kind === "list") return true;
  if (b?.kind !== "paragraph" || b.className) return false;
  if (b.lines?.some((l) => l.caption) || FLOAT_ENTRY.test(inlinesText(b.content).trim()))
    return false;
  return (b.lines?.length ?? 0) >= 2 && wordCount(inlinesText(b.content)) >= UNLISTED_MIN_WORDS;
}

/** W-2012: letters of the shortest heading a contents page is told by. */
const CONTENTS_TITLE_LETTERS = 12;
/** W-2012: words of the shortest line that is looked for in the text beside it. */
const PULLED_MIN_WORDS = 5;
/** W-2012: words of the shortest running text. */
const UNLISTED_MIN_WORDS = 12;
/** W-2012: a gap this wide inside a line parts two cells or labels; text of its own starts this near. */
const CELL_GAP_EM = 1.5;
const CELL_TEXT_LINES = 2;
/** W-2012: so many pieces set alike side by side are a table's column heads. */
const TABLE_HEAD_CELLS = 3;

/** W-2012: a head's level, the matched heading over it, and whether its style is unlisted. */
interface Unlisted {
  level: number;
  parent: string;
  below: boolean;
}

/**
 * W-2012 (new in WP-HD): an outline often lists a book's chapters and sections and stops there.
 * The heads below them are printed in a style of their own, over running text, all through the
 * book, and they were left as text that only looks like a heading. Such a style is a level the
 * outline leaves out when its heads stand three times or more on two pages or more, nearly always
 * with words of their own and with running text right below. A chart's title stands over a picture
 * and repeats, a form's label over a blank, and words lifted out of the text stand in the text too. A head in a style whose heads the outline mostly
 * lists, three or more at one level, is one it forgot. Returns each head's level: its style's
 * where the outline gives one, else below the matched heading it follows, and below a larger
 * unlisted head that stands between them.
 */
function unlistedHeads(
  blocks: Block[],
  used: Set<string>,
  keys: Map<string, string>,
): Map<string, Unlisted> {
  type Style = { own: { b: HeadingBlock; at: number }[]; listed: Map<number, number> };
  const styles = new Map<string, Style>();
  // A heading's words once more (its running header) are no heading.
  const said = new Set(blocks.filter((b) => used.has(b.id)).map((b) => unspace(blockText(b))));
  // A page that prints three or more of the headings found on other pages lists them.
  const titles = blocks
    .filter((b) => used.has(b.id))
    .map((b) => ({ page: b.pageIndex, text: solid(blockText(b)) }))
    .filter((t) => t.text.length >= CONTENTS_TITLE_LETTERS);
  const lists = new Map<number, boolean>();
  const onPage = new Map<number, Block[]>();
  for (const b of blocks) onPage.set(b.pageIndex, [...(onPage.get(b.pageIndex) ?? []), b]);
  const contentsPage = (page: number) => {
    const known = lists.get(page);
    if (known !== undefined) return known;
    const text = solid((onPage.get(page) ?? []).map(wordsOf).join(" "));
    const n = titles.filter((t) => t.page !== page && text.includes(t.text)).length;
    lists.set(page, n >= UNLISTED_MIN_HEADS);
    return n >= UNLISTED_MIN_HEADS;
  };
  const pulled = (at: number) => {
    const b = blocks[at] as Block;
    const words = solid(blockText(b));
    return [-1, 0, 1].some((d) =>
      onPage.get(b.pageIndex + d)?.some((x) => runningText(x) && solid(wordsOf(x)).includes(words)),
    );
  };
  // A piece of a line or a title cut in two: the word before it is broken off, or the text goes on
  // below it in lower case (a numbered head is whole).
  const piece = (at: number) => {
    const next = blocks[at + 1];
    return (
      /\p{L}[-\u00ad\u2010]$/u.test(wordsOf(blocks[at - 1] ?? (blocks[at] as Block)).trim()) ||
      (next?.kind === "paragraph" &&
        /^\p{Ll}+\s/u.test(wordsOf(next)) &&
        !NUMBERED_HEAD.test(blockText(blocks[at] as Block)))
    );
  };
  const styleOf = (b: Block) =>
    `${(keys.get(b.id) ?? "").replace(/ face .*$/u, "")} ${headFace(b)}`;
  let begun = false;
  for (const [at, b] of blocks.entries()) {
    if (b.kind !== "heading") continue;
    const k = styleOf(b);
    const style: Style = styles.get(k) ?? { own: [], listed: new Map() };
    if (used.has(b.id)) {
      begun = true;
      style.listed.set(b.level, (style.listed.get(b.level) ?? 0) + 1);
    } else if (
      begun &&
      titleShaped(b) &&
      !piece(at) &&
      !said.has(unspace(blockText(b))) &&
      !contentsPage(b.pageIndex)
    )
      style.own.push({ b, at });
    styles.set(k, style);
  }
  const rank = new Map<string, { ratio: number; level?: number }>();
  for (const [k, { own, listed }] of styles) {
    const [top] = [...listed].sort((x, y) => y[1] - x[1]);
    const level = top && top[1] >= UNLISTED_MIN_HEADS && top[1] >= own.length ? top[0] : undefined;
    if (level === undefined) {
      if (own.length < UNLISTED_MIN_HEADS || new Set(own.map((x) => x.b.pageIndex)).size < 2)
        continue;
      const share = (n: number) => n >= UNLISTED_SHARE * own.length;
      if (!share(new Set(own.map((x) => unspace(blockText(x.b)))).size)) continue;
      // One label before a colon ("Source: …") on half of them: a field of each piece.
      const labels = new Map<string, number>();
      for (const { b } of own) {
        const label = /^([^:：]+)[:：]/u.exec(blockText(b))?.[1];
        if (label) labels.set(label, (labels.get(label) ?? 0) + 1);
      }
      if (2 * Math.max(0, ...labels.values()) >= own.length) continue;
      // Words lifted out of the text beside them, set large.
      const long = own.filter((x) => wordCount(blockText(x.b)) >= PULLED_MIN_WORDS);
      if (2 * long.filter((x) => pulled(x.at)).length >= Math.max(1, long.length)) continue;
      // A head right over another one says nothing either way.
      const next = own.map((x) => blocks[x.at + 1]).filter((b) => b?.kind !== "heading");
      if (2 * next.length < own.length) continue;
      if (next.filter(runningText).length < UNLISTED_SHARE * next.length) continue;
      // Set as the text below them is, they are lines of it.
      if (2 * own.filter((x) => plainLine(x.b, blocks[x.at + 1])).length > next.length) continue;
    }
    rank.set(k, { ratio: styleRatio(k), level });
  }
  const out = new Map<string, Unlisted>();
  // The matched headings over the block, outermost first.
  let over: HeadingBlock[] = [];
  let open: number[] = [];
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading") continue;
    if (used.has(b.id)) {
      over = [...over.filter((h) => h.level < b.level), b];
      open = [];
      continue;
    }
    let parent = over.at(-1);
    const style = rank.get(styleOf(b));
    if (
      !parent ||
      !style ||
      !titleShaped(b) ||
      piece(i) ||
      runsOnInto(b, blocks[i + 1]) ||
      (!NUMBERED_HEAD.test(blockText(b)) &&
        (FORMULA.test(blockText(b)) || cellLine(b, blocks[i + 1]))) ||
      besideOthers(b, onPage.get(b.pageIndex) ?? []) ||
      contentsPage(b.pageIndex) ||
      said.has(unspace(blockText(b))) ||
      (used.has(blocks[i + 1]?.id ?? "") && nearlySays(b, blocks[i + 1] as Block))
    )
      continue;
    if (style.level !== undefined) {
      const next = blocks[i + 1];
      if (next?.kind !== "paragraph" || !runningText(next) || plainLine(b, next)) continue;
      // Right below a head set like it: the rest of that title.
      const last = blocks[i - 1];
      if (
        last?.kind === "heading" &&
        last.pageIndex === b.pageIndex &&
        styleOf(last) === styleOf(b)
      )
        continue;
      const level = Math.min(style.level, parent.level + 1);
      out.set(b.id, { level, parent: parent.id, below: false });
      open = [];
      continue;
    }
    // A head larger than the matched one before it stands beside that one, not below it.
    const above = over.filter((h) => sizeOf(h) >= sizeOf(b) - 0.25);
    if (above.length && above.length < over.length) {
      over = above;
      parent = above.at(-1) as HeadingBlock;
      open = [];
    }
    open = open.filter((r) => r > style.ratio);
    const level = Math.min(parent.level + 1 + open.length, 6);
    out.set(b.id, { level, parent: parent.id, below: true });
    open.push(style.ratio);
  }
  return out;
}

/** W-2012: a line set as the text below it is: the same face, no larger, not in capitals. */
function plainLine(b: Block, text: Block | undefined): boolean {
  if (!text || headFace(b) !== headFace(text)) return false;
  const [own, below] = [styleKey(b, 1), styleKey(text, 1)];
  if ((["bold", "italic", "caps"] as const).some((k) => own[k] && !below[k])) return false;
  return sizeOf(b) < HEADING_SIZE_RATIO * sizeOf(text);
}

/**
 * W-2012: `b` ends where its line was full (the first word below had no room left on it) and the
 * line below begins in its font and size, then turns to another: the start of a bold sentence that
 * opens its paragraph, not a head.
 */
function runsOnInto(b: Block, text: Block | undefined): boolean {
  if (text?.kind !== "paragraph" || b.pageIndex !== text.pageIndex) return false;
  if (NUMBERED_HEAD.test(blockText(b))) return false;
  const last = b.lines?.at(-1);
  const lines = text.lines ?? [];
  const lead = lines[0]?.runs.filter((r) => r.text.trim()) ?? [];
  const [first] = lead;
  if (!last || !first || first.font !== headFace(b)) return false;
  if (Math.abs(first.size - sizeOf(b)) > 0.25 || lead.every((r) => r.font === first.font))
    return false;
  // The columns of a table's row are no paragraph under it.
  if (lines.some((l) => Math.abs(l.box.x - last.box.x) > 2 * first.size)) return false;
  const words = first.text.trim();
  const word = (first.width * (words.split(/\s/u)[0]?.length ?? 0)) / words.length;
  const right = Math.max(...lines.map((l) => l.box.x + l.box.width));
  return right - (last.box.x + last.box.width) < word + 0.2 * first.size;
}

/** W-2012: an equals sign between two terms: a formula, also in the font of the text. */
const FORMULA = /[\p{L}\p{M}\p{N})\]]\s*=\s*\S/u;

/** W-2012: where the words of a line start again after a gap as wide as between two columns. */
function cellStarts(l: Line): number[] {
  return l.runs.flatMap((r, i) => {
    const last = l.runs[i - 1];
    return last && r.x - (last.x + last.width) > CELL_GAP_EM * l.size ? [r.x] : [];
  });
}

/**
 * W-2012: a line of `b` has words set far apart, and no text of its own starts right below: the
 * column heads of a table that is read as text, or the labels of a drawing.
 */
function cellLine(b: Block, below: Block | undefined): boolean {
  const own = (b.lines ?? []).flatMap(cellStarts);
  if (!own.length) return false;
  // The row under column heads opens its cells where they do.
  const row = b.pageIndex === below?.pageIndex ? (below.lines ?? []).flatMap(cellStarts) : [];
  if (own.every((x) => row.some((r) => Math.abs(r - x) < sizeOf(b)))) return true;
  if (below?.kind === "heading" && titleShaped(below)) return false;
  const [last, first] = [b.lines?.at(-1), below?.lines?.[0]];
  if (!last || !first || b.pageIndex !== below?.pageIndex) return true;
  if (first.caption || FLOAT_ENTRY.test(first.text.trim())) return true;
  // A line that is no title and ends in no stop: one more label.
  if (below.kind === "heading" && !/[.:!?]["'”’»)]*$/u.test(blockText(below).trim())) return true;
  return first.box.y - (last.box.y + last.box.height) > CELL_TEXT_LINES * last.size;
}

/** W-2012: one of three or more pieces set alike side by side: the column heads of a table. */
function besideOthers(b: Block, page: Block[]): boolean {
  const own = b.lines?.[0];
  if (!own) return false;
  const face = headFace(b);
  const row = [own.box];
  for (const x of page) {
    if (x === b || headFace(x) !== face || Math.abs(sizeOf(x) - sizeOf(b)) > 0.25) continue;
    const line = x.lines?.find(
      ({ box }) => box.y < own.box.y + own.box.height && own.box.y < box.y + box.height,
    );
    if (line && row.every((c) => line.box.x >= c.x + c.width || c.x >= line.box.x + line.box.width))
      row.push(line.box);
  }
  return row.length >= TABLE_HEAD_CELLS;
}

/** W-2010, W-2012: the words of any block that prints some. */
function wordsOf(b: Block): string {
  if (b.kind === "list")
    return b.items.map((x) => `${x.marker} ${inlinesText(x.content)}`).join(" ");
  return b.lines?.length ? b.lines.map((l) => l.text).join(" ") : blockText(b);
}

/** W-2012: the font of a head's first words. */
const headFace = (b: Block) =>
  b.lines?.flatMap((l) => l.runs).find((r) => r.text.trim() && !r.script)?.font ?? "";

/** W-2012: reads as a title: letters, a capital or a number first, no stop at the end, no name or address. */
function titleShaped(b: HeadingBlock): boolean {
  // Without its raised and lowered signs: a formula's letters, the note marks of a byline.
  const runs = b.lines?.flatMap((l) => l.runs) ?? [];
  const plain = runs.some((r) => r.script)
    ? runs.map((r) => (r.script ? " " : r.text)).join("")
    : blockText(b);
  const text = blockText(b).trim();
  return (
    /\p{L}{2}/u.test(plain) &&
    /^["'“‘«„»¿¡([]*[\p{Lu}\p{Lo}\p{N}]/u.test(text) &&
    !/[.,;:。，；：、\u00ad\u2010-]$/u.test(text) &&
    !(text.includes("=") && runs.some((r) => r.style.math)) &&
    // A name in code or an address.
    !/\p{L}_\p{L}|\S\/\S*\/|\b10\.\d{4,}\//u.test(text) &&
    // All of it in brackets, or the end of a bracket or a quotation that opened before it.
    !/^[^“]*”$/u.test(text) &&
    !/^[([]?[^([]*[)\]]$/u.test(text) &&
    !b.lines?.some((l) => l.caption) &&
    !FLOAT_ENTRY.test(text) &&
    !MAIL_ADDRESS.test(text) &&
    !isByline(plain) &&
    !lettersOnly(text)
  );
}

function applyOutline(
  blocks: Block[],
  input: HeadingsInput,
  keys: Map<string, string>,
  fire: Fire,
  warnings: string[],
  inText: Set<string>,
  made: Set<string>,
): FlatNav[] {
  const { stats } = input;
  const used = new Set<string>();
  const nav: FlatNav[] = [];
  const byPage = new Map<number, number[]>();
  const index = () => {
    byPage.clear();
    blocks.forEach((b, i) => {
      const list = byPage.get(b.pageIndex) ?? [];
      list.push(i);
      byPage.set(b.pageIndex, list);
    });
  };
  index();
  // Style key → heading levels seen at it (W-55), and heading level → outline depth.
  const keyLevels = new Map<string, Map<number, number>>();
  const levelDepth = new Map<number, number>();
  const tails = new Map<string, ParagraphBlock>();
  let order = 0;
  // W-56(6) + W-78: an outline entry on the first pages made only of the book title's words
  // ("Frankenstein;" then "or, the Modern Prometheus", split over two pages) points at the
  // title page. It stays front matter: a title-page paragraph, never a chapter heading.
  const titleWords = new Set(normTokens(input.title ?? ""));
  // (WP-S) A page that carries body text, a paragraph longer than two headings, is no title
  // page: a paper's title above its abstract is the article's heading.
  const textPages = new Set(
    blocks
      .filter(
        (b) =>
          b.kind === "paragraph" &&
          inlinesText(b.content).trim().split(/\s+/).length > 2 * HEADING_MAX_WORDS,
      )
      .map((b) => b.pageIndex),
  );
  const isTitleText = (title: string, pageIndex: number) => {
    const words = normTokens(title);
    return (
      pageIndex < FRONT_MATTER_PAGES &&
      !textPages.has(pageIndex) &&
      words.length > 0 &&
      words.every((w) => titleWords.has(w)) &&
      !isChapterPattern(title, false)
    );
  };

  // W-230 (WP-F3): every entry's own target, for the search: a heading that another entry
  // points at more closely (on its own later page, or lower on the same page, at or above the
  // heading) is that entry's, not one pointing short of it (an abstract's "Methods" sub-entry
  // took the section "Methods" a page on, and the section's own entry landed on body text).
  const claims: { entry: OutlineEntry; page: number; y?: number; title: string }[] = [];
  const numbered = pageNumbered(input.outline);
  if (numbered) fire("W-542");
  const gather = (entries: OutlineEntry[]) => {
    for (const e of entries) {
      if (e.target)
        claims.push({
          entry: e,
          page: e.target.pageIndex,
          y: e.target.y,
          title: numbered
            ? pageNumberFree(cleanNavLabel(e.title), e.target.pageIndex)
            : cleanNavLabel(e.title),
        });
      gather(e.children);
    }
  };
  gather(input.outline);
  const tol = LINK_DEST_Y_TOL * stats.linePitch;
  const claimed =
    (entry: OutlineEntry) =>
    (b: HeadingBlock | ParagraphBlock, from: number, y: number | undefined) =>
      claims.some((c) => {
        if (c.entry === entry || c.page > b.pageIndex || c.page < from) return false;
        if (c.page === from) {
          // Same page: only an entry pointing lower than this one, and not below the heading.
          if (b.pageIndex !== from || c.y === undefined || (y !== undefined && c.y <= y + tol))
            return false;
          if (c.y > bottomOf(b) + tol) return false;
        }
        return similarity(b, c.title) >= OUTLINE_TITLE_MATCH;
      });

  // W-1267 (new in WP-CR): an entry that names a float's caption (its lines are S16's caption
  // lines) by its title alone, without "Table 3" or "Figure 2" ("2. Mean values of …" in a
  // list of tables), is a float entry too: as a heading it cut the caption off its table.
  const namesCaption = (title: string, page: number) =>
    (byPage.get(page) ?? []).some((i) => {
      const b = blocks[i] as Block;
      if (b.kind !== "paragraph" && b.kind !== "heading") return false;
      if (!b.lines?.length || !b.lines.every((l) => l.caption)) return false;
      return similarity(b, title) >= OUTLINE_TITLE_MATCH;
    });
  const walk = (entries: OutlineEntry[], entryDepth: number, matchedAbove: number) => {
    for (const entry of entries) {
      let depth = entryDepth;
      let level = Math.min(matchedAbove + 1, 6);
      let matched = false;
      const target = entry.target;
      const title = numbered
        ? pageNumberFree(cleanNavLabel(entry.title), target?.pageIndex)
        : cleanNavLabel(entry.title);
      if (target && (FLOAT_ENTRY.test(title) || namesCaption(title, target.pageIndex))) {
        // W-54 (changed in WP-H3): an entry naming a figure or a table ("Figure 3 …", "Tab1")
        // is no section: no heading, no contents entry (it landed on the text beside the
        // float, or promoted a caption).
        fire("W-54.float");
      } else if (target) {
        let hit = findMatch(
          blocks,
          byPage,
          used,
          title,
          target.pageIndex,
          target.y,
          stats,
          claimed(entry),
        );
        // (WP-S) A heading S9/S10 set in pieces or inside another block: cut it out, then match.
        if (
          hit === undefined &&
          title &&
          cutHeading(blocks, byPage, used, title, target.pageIndex, target.y, stats, fire)
        ) {
          index();
          hit = findMatch(
            blocks,
            byPage,
            used,
            title,
            target.pageIndex,
            target.y,
            stats,
            claimed(entry),
          );
        }
        // W-464 (WP-W2): last, a short verse block the entry names whole; never over a label
        // the entry points at (W-341 joins its title) nor a run-in head.
        if (hit === undefined && title) {
          const a = anchorAt(blocks, byPage, target.pageIndex, target.y, stats, target.x);
          const there = a === undefined ? undefined : blocks.find((x) => x.id === a);
          const label =
            there?.kind === "heading" && !used.has(there.id) && isLabel(blockText(there));
          if (!label && !findRunIn(blocks, byPage, used, title, target.pageIndex, target.y, stats))
            hit = findMatch(
              blocks,
              byPage,
              used,
              title,
              target.pageIndex,
              target.y,
              stats,
              claimed(entry),
              true,
            );
        }
        // W-540 (WP-AA): last, a head candidate on the target page that opens with the title:
        // the rest is the title under a label the outline gives as its own entry, or an aside
        // set on the head's line.
        // A run-in head (W-54's `findRunIn`) is cut off its paragraph further on: that wins.
        let opening = false;
        if (
          hit === undefined &&
          title &&
          !findRunIn(blocks, byPage, used, title, target.pageIndex, target.y, stats)
        ) {
          hit = findOpening(
            blocks,
            byPage,
            used,
            title,
            target.pageIndex,
            target.y,
            stats,
            claimed(entry),
          );
          opening = hit !== undefined;
          if (opening) fire("W-540");
          if (hit !== undefined && cutNumberedRest(blocks, hit, title)) {
            fire("W-540.cut");
            index();
          }
        }
        // W-2279: a title too long for a heading, printed on the page word for word. It comes before
        // a line that only holds the title among other words ("How to cite this chapter: …").
        const held = hit === undefined ? "" : blockText(blocks[hit] as Block);
        const long =
          title && !isLabel(held) && !sameWords(held, title)
            ? longTitle(blocks, byPage.get(target.pageIndex) ?? [], used, title, stats.bodySize)
            : undefined;
        if (long !== undefined) {
          hit = long;
          fire("W-2279");
        }
        if (hit === undefined && title) {
          hit = findElsewhere(blocks, used, title, target.pageIndex, claims, entry);
          if (hit !== undefined) {
            fire("W-2010");
            // Its place in the outline is no better than its page: set as two or more headings
            // of a higher level, it is one of them.
            const same = keyLevels.get(keys.get((blocks[hit] as Block).id) ?? "") ?? [];
            const over = [...same].find(([l, n]) => n >= 2 && l < level)?.[0];
            if (over !== undefined) {
              level = over;
              depth = levelDepth.get(over) ?? over;
            }
          }
        }
        const found = (i: number) =>
          (long === undefined ? candidateOf(blocks[i] as Block, true) : blocks[i]) as
            | HeadingBlock
            | ParagraphBlock;
        // (Changed in check round) Never after a real heading matched, nor on a numbered
        // section ("3.1 Pretraining" in a paper titled "… Pretraining …").
        const front =
          hit !== undefined &&
          !nav.some((n) => !n.titlePage) &&
          !/^\s*\d+(\.\d+)*\.?\s/.test(blockText(blocks[hit] as Block)) &&
          isTitleText(title, target.pageIndex);
        if (hit !== undefined && front) {
          const b = found(hit);
          blocks[hit] =
            b.kind === "heading" ? demote(b, "title-page") : { ...b, className: "title-page" };
          used.add(b.id);
          fire("W-56.6");
          // W-101 (changed in X4 round): a title the outline gives in parts ("Frankenstein;",
          // "or, the Modern Prometheus") is one contents entry, at its first part.
          const prev = nav.at(-1);
          if (prev?.titlePage && prev.order === order - 1 && prev.depth === depth)
            prev.label = `${prev.label} ${title}`.trim();
          else nav.push({ label: title, target: b.id, depth, order: order++, titlePage: true });
        } else if (hit !== undefined) {
          const b = found(hit);
          const heading = promote(b, level, "outline");
          // W-540: an opening match keeps the bookmark's words, unless they are a label alone.
          heading.navLabel =
            (opening && !isLabel(title) ? title : extendedTitle(title, blockText(heading))) ||
            heading.navLabel;
          blocks[hit] = heading;
          used.add(b.id);
          matched = true;
          fire("W-54");
          let navTarget = b.id;
          let navLabel = heading.navLabel;
          // W-341 (WP-P): the entry matched a lone label; its title is the block below.
          if (
            (isLabel(inlinesText(heading.content)) || labelByline(heading)) &&
            joinLabelTitle(blocks, hit, title)
          ) {
            fire("W-341");
            index();
          } else {
            // W-502 (WP-Y): the entry matched the title under its lone label ("4" over
            // "SAME, SAME BUT DIFFERENT"): the label joins it, as when the entry lands on it.
            const above = blocks[hit - 1];
            if (
              above?.kind === "heading" &&
              !used.has(above.id) &&
              above.pageIndex === heading.pageIndex &&
              // W-770 (WP-AL): or a label S10 paired with its byline.
              ((!above.label && isLabel(blockText(above))) || labelByline(above))
            ) {
              blocks[hit - 1] = promote(above, level, "outline");
              if (joinLabelTitle(blocks, hit - 1, title)) {
                used.add(above.id);
                navTarget = above.id;
                navLabel = title;
                fire("W-341");
                index();
              } else blocks[hit - 1] = above;
            }
          }
          const key = keys.get(b.id);
          if (key) {
            const levels = keyLevels.get(key) ?? new Map<number, number>();
            levels.set(level, (levels.get(level) ?? 0) + 1);
            keyLevels.set(key, levels);
          }
          levelDepth.set(level, levelDepth.get(level) ?? depth);
          nav.push({ label: navLabel, target: navTarget, depth, order: order++ });
        } else {
          // No heading: anchor at the target y, or at the page's first block (W-54).
          const anchor = anchorAt(blocks, byPage, target.pageIndex, target.y, stats, target.x);
          const at = anchor === undefined ? -1 : blocks.findIndex((x) => x.id === anchor);
          const there = blocks[at];
          const runIn = findRunIn(blocks, byPage, used, title, target.pageIndex, target.y, stats);
          const numbered =
            // (WP-H3) or a candidate S10 already took for a head ("S1.1 Proof of Prop. 1")
            (there?.kind === "paragraph" || there?.kind === "heading") &&
            !used.has(there.id) &&
            eligible(there) &&
            NUMBERED_HEAD.test(blockText(there)) &&
            similarity(there, title) >= OUTLINE_NUMBERED_MATCH;
          if (runIn || numbered) {
            // (Changed in check round) A run-in head ("2.1. Deterministic estimates. We first
            // recall …") is cut off its paragraph; a numbered one-line head whose wording the
            // outline shortens ("4.3.2 WHERE ARE a(q, ε) …" for "Where are a_p … computed?")
            // is still the heading the entry points at.
            const [idx, rest] = runIn ?? [at, undefined];
            const b = blocks[idx] as ParagraphBlock | HeadingBlock;
            const heading = promote(rest ? { ...b, content: rest.head } : b, level, "outline");
            if (rest) {
              heading.lines = undefined;
              // W-1305 (new in WP-DO): a head cut off its paragraph is shown run into it.
              heading.className = "run-in";
              heading.navLabel = inlinesText(rest.head).trim();
              tails.set(b.id, { ...(b as ParagraphBlock), id: `${b.id}-r`, content: rest.tail });
            }
            heading.navLabel = title || heading.navLabel;
            blocks[idx] = heading;
            used.add(b.id);
            matched = true;
            fire("W-54");
            levelDepth.set(level, levelDepth.get(level) ?? depth);
            nav.push({ label: heading.navLabel, target: b.id, depth, order: order++ });
          } else if (
            there?.kind === "heading" &&
            !used.has(there.id) &&
            isLabel(blockText(there))
          ) {
            // The entry points straight at a label candidate ("CHAPTER IV.") whose title S10
            // left as a paragraph: that candidate is the heading (our reading of W-54).
            blocks[at] = promote(there, level, "outline");
            used.add(there.id);
            matched = true;
            fire("W-54");
            if (joinLabelTitle(blocks, at, title)) {
              fire("W-341");
              index();
            }
            const key = keys.get(there.id);
            if (key) {
              const levels = keyLevels.get(key) ?? new Map<number, number>();
              levels.set(level, (levels.get(level) ?? 0) + 1);
              keyLevels.set(key, levels);
            }
            levelDepth.set(level, levelDepth.get(level) ?? depth);
            nav.push({ label: title || there.navLabel, target: there.id, depth, order: order++ });
          } else if (anchor && namesBody(there, title)) {
            // W-54 (WP-H round): the entry bookmarks body text, not a section: no contents entry.
            fire("W-54.body");
          } else if (anchor) {
            fire("W-54-anchor");
            nav.push({ label: title || "Section", target: anchor, depth, order: order++ });
          }
        }
      }
      walk(entry.children, depth + 1, matched ? level : matchedAbove);
    }
  };
  walk(input.outline, 1, 0);
  const outlineEntries = order;
  // The paragraphs that run-in heads were cut from follow their heads.
  for (let i = blocks.length - 1; i >= 0; i--) {
    const tail = tails.get((blocks[i] as Block).id);
    if (tail) blocks.splice(i + 1, 0, tail);
  }

  // W-55: candidates in a style the outline used are headings at that level; the rest only
  // look like headings. Title-page text stays title-page text (our reading of W-56(6) here).
  const keyCounts = new Map<string, number>();
  for (const b of blocks) {
    if (b.kind === "heading" && !used.has(b.id)) {
      const k = keys.get(b.id) ?? "";
      keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
    }
  }
  // (Changed in WP-S) The top level is the shallowest with two or more matches: under one
  // matched paper title, its sections.
  const perLevel = new Map<number, number>();
  for (const m of keyLevels.values())
    for (const [l, n] of m) perLevel.set(l, (perLevel.get(l) ?? 0) + n);
  const multi = [...perLevel].filter(([, n]) => n >= 2).map(([l]) => l);
  const topLevel = multi.length ? Math.min(...multi) : 1;
  const outlinePages = new Map<number, { first: number; level: number }>();
  blocks.forEach((b, i) => {
    if (b.kind !== "heading" || !used.has(b.id)) return;
    const previous = outlinePages.get(b.pageIndex);
    outlinePages.set(b.pageIndex, {
      first: previous?.first ?? i,
      level: Math.min(previous?.level ?? b.level, b.level),
    });
  });
  const subheads = outlineSubheads(blocks, used, stats.bodySize);
  const unlisted = unlistedHeads(blocks, used, keys);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind !== "heading" || used.has(b.id)) continue;
    // Only the style of top-level matches counts ("depth-1 entries"); wrapper entries that
    // match no heading are not counted, so in Front/Main Matter > Part > Chapter that is Part.
    // A key needs two such matches: one front-matter heading (a transcriber's note, say) is
    // not evidence that every block in its style is a chapter (our reading).
    const level =
      (keyLevels.get(keys.get(b.id) ?? "")?.get(topLevel) ?? 0) >= 2 ? topLevel : undefined;
    // W-840 (WP-AP): past the front matter also on an early page that carries body text, once a
    // heading the outline matched came before: a short chapter or paper whose outline names
    // only its title and abstract had its sections on pages 2 to 6 left as heading-like text,
    // and those after page 6 in the nav.
    const pastFront =
      b.pageIndex >= FRONT_MATTER_PAGES ||
      (textPages.has(b.pageIndex) &&
        blocks.slice(0, i).some((x) => x.kind === "heading" && used.has(x.id)));
    // W-55: a numbered top-level chapter can precede outlined subsections on its page.
    const outline = outlinePages.get(b.pageIndex);
    const missingChapter =
      !outline ||
      (topLevel === 1 &&
        outline.level > 1 &&
        i < outline.first &&
        CHAPTER_START.test(blockText(b)));
    const child = subheads.get(b.id);
    if (child !== undefined && !keyLevels.has(keys.get(b.id) ?? "")) {
      blocks[i] = promote(b, child, "style");
      fire("W-1580");
      const depth = (levelDepth.get(child - 1) ?? child - 1) + 1;
      nav.push({ label: b.navLabel || blockText(b), target: b.id, depth, order: order++ });
    } else if (level !== undefined && pastFront && missingChapter) {
      blocks[i] = promote(b, level, "style");
      fire("W-55");
      const depth = levelDepth.get(level) ?? level;
      nav.push({ label: b.navLabel || blockText(b), target: b.id, depth, order: order++ });
    } else if (unlisted.has(b.id)) {
      const { level: own, parent, below } = unlisted.get(b.id) as Unlisted;
      blocks[i] = promote(b, own, "style");
      if (below) inText.add(b.id);
      made.add(b.id);
      fire("W-2012");
      const over = nav.find((e) => e.target === parent)?.depth ?? 1;
      const up = (blocks.find((x) => x.id === parent) as HeadingBlock).level;
      const depth = over + own - up;
      if (depth <= NAV_MAX_DEPTH)
        nav.push({ label: b.navLabel || blockText(b), target: b.id, depth, order: order++ });
    } else {
      // (Changed in language round) only before the first heading the outline matched: text
      // after a chapter's title belongs to that chapter.
      const titlePage =
        b.pageIndex < FRONT_MATTER_PAGES &&
        !isChapterPattern(blockText(b), false) &&
        !blocks.slice(0, i).some((x) => x.kind === "heading" && used.has(x.id));
      blocks[i] = demote(b, titlePage ? "title-page" : "heading-like");
      fire(titlePage ? "W-56.6" : "W-55-heading-like");
    }
  }
  // Reading order (W-101): an entry that points backwards moves to its place in the text.
  const pos = new Map(blocks.map((b, i) => [b.id, i]));
  const sorted = [...nav].sort(
    (x, y) => (pos.get(x.target) ?? 0) - (pos.get(y.target) ?? 0) || x.order - y.order,
  );
  const fromOutline = sorted.filter((e) => e.order < outlineEntries).map((e) => e.order);
  if (fromOutline.some((o, i) => i > 0 && o < (fromOutline[i - 1] as number))) {
    warnings.push("nav-reordered: an outline entry pointed backwards; moved to its place.");
  }
  return sorted;
}

/**
 * W-341 (WP-P): an outline entry that lands on a lone label ("1", "PART I") names the label and
 * the title after it ("1 · Introduction: …"). When the block right below the label, on its page,
 * is that title (a verse block of short lines, a paragraph or a heading, at most
 * HEADING_MAX_WORDS words, matching the rest of the entry's title as W-54 matches titles), it
 * joins the heading as its title; otherwise the entry lands on "1" and the title reads as body
 * text. Returns whether it joined.
 */
export function joinLabelTitle(blocks: Block[], at: number, title: string): boolean {
  const found = blocks[at];
  if (found?.kind !== "heading") return false;
  let h: HeadingBlock = found;
  // W-770 (WP-AL): a label S10 paired with the byline under it ("3" + "Ana Souza") is the
  // label alone, its byline a paragraph.
  const bylines: Block[] = [];
  if (labelByline(h)) {
    const split = labelLines(h);
    bylines.push({
      kind: "paragraph",
      id: `${h.id}-byline`,
      pageIndex: h.pageIndex,
      box: h.box,
      lines: split.title,
      content: h.content,
    });
    h = { ...h, content: h.label ?? [], label: undefined, lines: split.label };
  }
  if (h.label) return false;
  const page = h.pageIndex;
  const label = normTokens(inlinesText(h.content));
  const t = normTokens(title);
  if (!label.length || label.length >= t.length || !label.every((w, i) => t[i] === w)) return false;
  const restWords = t.slice(label.length);
  const rest = restWords.join(" ");
  // W-770: bylines between the label and its title stay, after the heading. (Changed in WP-AT)
  // as many as the page sets there: each must be a byline, and the run ends at the page's end.
  let j = at + 1;
  for (; ; j++) {
    const b = blocks[j];
    if (!b || b.pageIndex !== page || !(b.kind === "heading" || b.kind === "paragraph")) break;
    if (b.kind === "heading" && b.label) break;
    const text = blockText(b);
    const names =
      isByline(text) || (!!b.lines && b.lines.length > 1 && b.lines.every((l) => isByline(l.text)));
    if (!names || titleScore(text, rest) >= OUTLINE_TITLE_MATCH) break;
    bylines.push(b.kind === "heading" ? demote(b, undefined) : b);
  }
  // W-770: the title may be set in more than one block (a line in capitals, then the rest):
  // blocks in a row on the page, while they match the entry's title. (Changed in WP-AT) no count
  // of blocks: the title's word limit below ends the run.
  let content: Inline[] = [];
  let lines: Line[] = [];
  for (let k = 0; ; k++) {
    const next = blocks[j + k];
    if (!next || next.pageIndex !== page) return false;
    let own: Inline[];
    if (next.kind === "verse")
      own = next.rows.flatMap((r, i) => (i ? [{ kind: "text" as const, text: " " }, ...r] : r));
    else if (next.kind === "paragraph" || (next.kind === "heading" && !next.label))
      own = next.content;
    else return false;
    content = k ? [...content, { kind: "text", text: " " }, ...own] : own;
    lines = [...lines, ...(next.lines ?? [])];
    const text = inlinesText(content).trim();
    const limit = k || bylines.length ? LABEL_TITLE_MAX_WORDS : HEADING_MAX_WORDS;
    if (!text || text.split(/\s+/).length > limit) return false;
    // W-770: or the entry shortens the title: its words, three or more, open the title.
    const tokens = normTokens(text);
    const opens = restWords.length >= 3 && restWords.every((w, i) => tokens[i] === w);
    if (!opens && titleScore(text, rest) < OUTLINE_TITLE_MATCH) continue;
    blocks.splice(
      at,
      j + k + 1 - at,
      {
        ...h,
        label: h.content,
        content,
        lines: [...(h.lines ?? []), ...lines],
        navLabel: title,
      },
      ...bylines,
    );
    return true;
  }
}

/** W-770: a heading S10 made of a label and the byline under it. */
function labelByline(h: HeadingBlock): boolean {
  if (!h.label) return false;
  if (isByline(inlinesText(h.content))) return true;
  const lines = labelLines(h).title;
  return lines.length > 1 && lines.every((l) => isByline(l.text));
}

/** W-54 (WP-H round): a bullet item's marker. */
// W-1081 (WP-BC): with the dingbat bullets of W-62.
const BULLET_MARKER = /^[•◦‣▪●○■□⁃∙❧☞➢➤►▸–—*\-❍❑❒❖◻◆❏✓]$/u;

/**
 * W-54 (WP-H round): an outline entry that no heading matched bookmarks body text when its title
 * names nothing (no letter or digit, "/"), is longer than any heading (over HEADING_MAX_WORDS
 * words: a paragraph copied into the outline), or opens the block it lands on:
 * - a printed contents page ("1. Introduction 17" on the contents list);
 * - a body paragraph (too long to be a heading) that starts with the title's words, three or
 *   more of them (a one- or two-word head run into its paragraph is W-54's run-in case);
 * - a bullet item, or a list item longer than a heading, that starts with them.
 * A figure or table entry ("Figure 3 …") is kept: W-54 lists those on purpose. Producers that
 * bookmark every paragraph and list item (Word's "every structure element") make such outlines;
 * their entries are not sections, so they get no contents entry.
 */
function namesBody(b: Block | undefined, title: string): boolean {
  if (FLOAT_ENTRY.test(title.trim())) return false;
  const t = normTokens(title);
  if (!t.length || t.length > HEADING_MAX_WORDS) return true;
  if (!b) return false;
  if (b.kind === "contents") return true;
  const opens = (text: string, min: number) => {
    const x = normTokens(text);
    const k = Math.min(x.length, t.length);
    return k >= min && t.slice(0, k).every((w, i) => x[i] === w);
  };
  if (b.kind === "paragraph") {
    const text = inlinesText(b.content);
    return !eligible(b) && opens(text, 3);
  }
  if (b.kind === "list")
    return b.items.some((item) => {
      const text = inlinesText(item.content);
      const long = text.trim().split(/\s+/).length > HEADING_MAX_WORDS;
      return (BULLET_MARKER.test(item.marker.trim()) || long) && opens(text, 1);
    });
  return false;
}

/** A printed section number: "3.1", "2.1.", "A.", "A.2.", "IV.". */
const NUMBERED_HEAD = /^\s*(?:(?:[A-Z]|[A-Z]?\d+)(?:\.\d+)*\.?|[IVXLC]+\.)\s+(?=\S)/u;
/** A numbered one-line head the outline names in other words still matches this well. */
const OUTLINE_NUMBERED_MATCH = 0.5;

/**
 * A run-in head the outline names: a paragraph on the target page (after its y first) whose
 * text starts with a section number and the title, then a full stop or colon. Returns its
 * index and the paragraph cut in two.
 */
function findRunIn(
  blocks: Block[],
  byPage: Map<number, number[]>,
  used: Set<string>,
  title: string,
  page: number,
  y: number | undefined,
  stats: HeadingsInput["stats"],
): [number, { head: Inline[]; tail: Inline[] }] | undefined {
  const tol = LINK_DEST_Y_TOL * stats.linePitch;
  const onPage = byPage.get(page) ?? [];
  const order = [
    ...onPage.filter((i) => y === undefined || bottomOf(blocks[i] as Block) >= y - tol),
    ...onPage.filter((i) => y !== undefined && bottomOf(blocks[i] as Block) < y - tol),
  ];
  for (const i of order) {
    const b = blocks[i] as Block;
    if (b.kind !== "paragraph" || used.has(b.id)) continue;
    const text = inlinesText(b.content);
    const cut = leadingTitle(text, title, b.lines);
    if (cut) {
      const [head] = splitInlines(b.content, cut[0]);
      const [, tail] = splitInlines(b.content, cut[1]);
      const first = tail[0];
      if (first?.kind === "text") tail[0] = { ...first, text: first.text.trimStart() };
      return [i, { head, tail }];
    }
    const num = NUMBERED_HEAD.exec(text);
    if (!num) continue;
    for (const m of text.slice(0, 160).matchAll(/[.:](?=\s+\S)/gu)) {
      const end = m.index as number;
      if (end <= num[0].length) continue;
      const words = text.slice(num[0].length, end);
      const named = Math.max(
        titleSimilarity(words, title),
        titleSimilarity(words, title.replace(NUMBERED_HEAD, "")),
      );
      if (named < OUTLINE_TITLE_MATCH) continue;
      const [head] = splitInlines(b.content, end);
      const [, tail] = splitInlines(b.content, end + 1);
      const first = tail[0];
      if (first?.kind === "text") tail[0] = { ...first, text: first.text.trimStart() };
      return [i, { head, tail }];
    }
  }
  return undefined;
}

/**
 * (Changed in WP-F round) An unnumbered run-in head the outline names word for word: the
 * paragraph opens with the entry's title, then a full stop or colon ("Results: We have …",
 * "Disk kernels. Let D …"), or a capital ("Background At the turn …", the head set apart
 * only by its font). Returns where the head ends and where the rest starts.
 */
function leadingTitle(text: string, title: string, lines?: Line[]): [number, number] | undefined {
  const t = title.trim().replace(/\s*[.:]$/u, "");
  if (!t || t.split(/\s+/).length > HEADING_MAX_WORDS) return undefined;
  const fold = (s: string) => s.replace(/\s+/gu, " ").toLowerCase();
  const start = text.length - text.trimStart().length;
  // (WP-H3) The title is the paragraph's whole first line, and text follows on the next: S9
  // ran a head on its own line into the paragraph below (in scripts without capitals or
  // spaces too: "“辛亥观”的演变" over "因此后人的…"; the join may drop the title's space).
  const first = lines && lines.length > 1 ? (lines[0] as Line).text : "";
  if (first && solid(first).length >= 2 && solid(first) === solid(t)) {
    const n = first.replace(/\s+/gu, "").length;
    let seen = 0;
    let end = start;
    while (end < text.length && seen < n) if (!/\s/u.test(text[end++] as string)) seen++;
    if (seen === n && text.slice(end).trim()) return [end, end];
  }
  if (fold(text.slice(start, start + t.length)) !== fold(t)) return undefined;
  const end = start + t.length;
  const after = text.slice(end);
  const punct = /^\s*[.:](?=\s+\S)/u.exec(after);
  if (punct) return [end, end + punct[0].length];
  // W-447 (WP-U): or a quotation that opens the paragraph ("PROCESS «The new building …").
  if (/^\s+[«»“„"‘‚‹›]?\p{Lu}/u.test(after)) return [end, end];
  return undefined;
}

/** Splits inlines at a character offset of their text. */
export function splitInlines(list: Inline[], offset: number): [Inline[], Inline[]] {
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

/** W-291: "(1)", "2)", "(b)", "(iv)" — a bracketed item number. */
const BRACKET_NUMBER = /^\(?(?:\d{1,2}|[a-zA-Z]|[ivxIVX]{1,4})\)$/u;

/**
 * A block that may become an outline heading: a candidate, or a paragraph of at most
 * `HEADING_MAX_LINES` lines or at most `HEADING_MAX_WORDS` words (a title in a narrow column).
 */
function eligible(b: Block): b is HeadingBlock | ParagraphBlock {
  if (b.kind === "heading") return true;
  if (b.kind !== "paragraph") return false;
  const lines = b.lines?.length;
  if (lines !== undefined && lines <= HEADING_MAX_LINES) return true;
  // (WP-S) Or a short text over more lines: a large title set in a narrow column.
  return inlinesText(b.content).trim().split(/\s+/).length <= HEADING_MAX_WORDS;
}

/**
 * (Changed in WP-F round) An outline heading candidate: an eligible block, or a one-item list
 * numbered like a section ("4. Materials and Methods") that W-118 left a list for want of bold
 * or size: the outline naming it is the evidence. The number stays part of its text.
 */
function candidateOf(b: Block, verse = false): HeadingBlock | ParagraphBlock | undefined {
  if (eligible(b)) return b;
  // W-464 (WP-W2): or, when asked (the last try for an entry, after W-54's cut), a verse block
  // (W-38) of at most HEADING_MAX_WORDS words: a title S9 kept line by line (a four-line title
  // in capitals under display size). The outline naming it is the evidence; its rows, joined,
  // are the heading.
  if (verse && b.kind === "verse") {
    const content = b.rows.flatMap((r, i) =>
      i ? [{ kind: "text" as const, text: " " }, ...r] : r,
    );
    const words = inlinesText(content).trim().split(/\s+/).filter(Boolean).length;
    if (!words || words > HEADING_MAX_WORDS) return undefined;
    return {
      kind: "paragraph",
      id: b.id,
      pageIndex: b.pageIndex,
      box: b.box,
      lines: b.lines,
      pageMarkers: b.pageMarkers,
      flow: b.flow,
      content,
    };
  }
  if (b.kind !== "list" || b.items.length !== 1) return undefined;
  const item = b.items[0] as ListBlock["items"][number];
  const marker = item.marker.trim();
  // W-291 (WP-F4): or a bracketed number ("(1)", "2)", "(b)"): the outline names the item
  // with its number, which is the evidence; such a head sat a one-item list (W-62).
  if (item.children || !(SECTION_NUMBER.test(marker) || BRACKET_NUMBER.test(marker)))
    return undefined;
  const text = inlinesText(item.content).trim();
  if (!text || text.split(/\s+/).length > HEADING_MAX_WORDS) return undefined;
  if ((b.lines?.length ?? 1) > HEADING_MAX_LINES) return undefined;
  const style = item.content.find((x) => x.kind === "text")?.style;
  return {
    kind: "paragraph",
    id: b.id,
    pageIndex: b.pageIndex,
    box: b.box,
    lines: b.lines,
    pageMarkers: b.pageMarkers,
    flow: b.flow,
    content: [{ kind: "text", text: `${marker} `, style }, ...item.content],
  };
}

/**
 * (WP-H round, W-54) A printed label before a title that an outline entry may leave out or word
 * otherwise: "Appendix A:", "Supplementary B.", "III.A", "S1.1", "3.1.", "A.2".
 */
const LEAD_LABEL =
  /^\s*((?:[Aa]ppendix|APPENDIX|[Aa]nnex|ANNEX|[Ss]upplement(?:ary)?|SUPPLEMENT(?:ARY)?)\s+[\p{Lu}\d]{1,3}(?:\.\d{1,2})*|[IVXLC]{1,6}\.[A-Z\d]{1,2}(?:\.\d{1,2})*|[A-Z]{0,2}\d{1,2}(?:\.\d{1,2})*|[A-Z](?:\.\d{1,2})+)\s*[.:—–|-]?\s+(?=\S)/u;

/** Letters and digits only, folded: letter-spacing ("C ON F L I C T") and spacing do not count. */
const solid = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
const solidTitle = remembered(solid);

/**
 * W-54 title match (changed in WP-H round): the token overlap, or 1 when both read the same with
 * spaces and punctuation taken out ("CON CERNING HEREDI TARY" for "CONCERNING HEREDITARY",
 * "1 | I NTRO D U C TI O N" for "1|INTRODUCTION": a heading S2 could not close up).
 */
function titleScore(text: string, title: string): number {
  const a = solidTitle(text);
  if (a.length >= 4 && a === solidTitle(title)) return 1;
  return titleSimilarity(text, title);
}

/** Greek letters, maths signs and arrows: what a bookmark leaves out of a heading's maths. */
const MATH_SIGNS = /[\p{Script=Greek}\p{Sm}←-⇿]/u;
const MATH_SIGNS_ALL = /[\p{Script=Greek}\p{Sm}←-⇿]/gu;

function similarity(b: HeadingBlock | ParagraphBlock, title: string): number {
  const parts = [blockText(b), inlinesText(b.content)];
  if (b.kind === "heading" && b.label) parts.push(inlinesText(b.label));
  // (WP-H round) Without a note marker glued to its end ("Antisemitic incidents22").
  // Against the whole title only: "CHAPTER XII.¹" is the label of "Chapter XII: Optics", not it.
  const pairs: [string, string][] = [];
  const unmarked = b.content.filter((i) => !(i.kind === "text" && i.style?.sup));
  if (unmarked.length < b.content.length) pairs.push([inlinesText(unmarked), title]);
  // (WP-H round) A label the entry leaves out ("Appendix A: Training details" for "Training
  // details") or a label the heading leaves out ("Origins" for "3.1. Origins"); never two
  // different labels ("3.1 Origins" is not "4.1 Origins").
  const tl = LEAD_LABEL.exec(title);
  const titleBare = tl ? title.slice(tl[0].length) : title;
  for (const p of parts) {
    const pl = LEAD_LABEL.exec(p);
    if (pl && (!tl || solid(pl[1] ?? "") === solid(tl[1] ?? "")))
      pairs.push([p.slice(pl[0].length), titleBare]);
    else if (!pl && tl) pairs.push([p, titleBare]);
  }
  // Our reading of W-54: a printed section number the outline title leaves out ("2.1. Array
  // Signal Model" for "Array Signal Model") does not count against the match.
  for (const p of [...parts]) {
    // (Changed in check round) also a lettered one ("A.2. Contamination Analysis").
    const bare = p.replace(NUMBERED_HEAD, "");
    if (bare !== p) parts.push(bare);
  }
  // W-445 (WP-U): a head with a subtitle after a colon that the outline names by its first
  // part ("Exemplo empírico" for "2.3 Exemplo empírico: enquadramentos variáveis …").
  // W-467 (WP-W2): only for a head-sized text: a paragraph that opens with a run-in head
  // ("Purpose: Adolescents 360 is …") is W-54's run-in, cut there, not a heading whole.
  const headSized = blockText(b).trim().split(/\s+/).length <= HEADING_MAX_WORDS;
  for (const p of headSized ? [...parts] : []) {
    const head = /^(\S.*?)\s*:\s+\S/u.exec(p.trim())?.[1];
    if (head && head.length >= 3) parts.push(head);
  }
  // (WP-H3) A bookmark drops a heading's maths ("Without 6 term" for "2. Without Φ6 term",
  // "ALP contribution to e" for "1. ALP contribution to μ → eγ"): Greek letters and maths
  // signs the title has none of do not count against the match.
  if (!MATH_SIGNS.test(title)) {
    for (const p of [...parts]) {
      const plain = p.replace(MATH_SIGNS_ALL, "").replace(/\s+/g, " ").trim();
      if (plain !== p.trim() && plain) parts.push(plain);
    }
  }
  // An entry "Chapter XII: Optics and Electricity" also matches its title or its label alone,
  // for when S10 kept the two apart (our reading of W-54's "matching title").
  const titles = [title];
  const m = /^(.*?)\s*[:.—–-]\s+(\S.*)$/u.exec(title);
  if (m?.[1] && m[2] && isLabel(m[1])) titles.push(m[1], m[2]);
  // W-541 (WP-AA): or a label and the title after a space alone ("第１章 死因究明等に係る…",
  // "Chapter 3 The Study"), when the page prints the two apart.
  else {
    const s = /^(\S+(?:\s+\S+)?)\s+(\S.*)$/u.exec(title.trim());
    const one = /^(\S+)\s+(\S.*)$/u.exec(title.trim());
    for (const x of [one, s])
      if (x?.[1] && x[2] && isLabel(x[1]) && !isLabel(x[2])) {
        titles.push(x[2]);
        break;
      }
  }
  // W-446 (WP-U): a bilingual entry, "Editions / Edições", matches either side alone (the page
  // prints one), and an entry "Author: Title of the Book" matches its title of two words or
  // more when the part before the colon reads as a name (two to four capitalised words: the
  // outline names the chapter by its author too; a title's own subtitle is no match).
  const sides = title.split(/\s+\/\s+/u).filter((t) => t.trim());
  if (sides.length === 2) titles.push(...sides);
  const author = /^\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*){1,3}$/u;
  if (
    m?.[1] &&
    m[2] &&
    author.test(m[1].trim()) &&
    /:/.test(title) &&
    m[2].trim().split(/\s+/).length >= 2
  )
    titles.push(m[2]);
  return Math.max(
    ...parts.flatMap((p) => titles.map((t) => titleScore(p, t))),
    ...pairs.map(([p, t]) => titleScore(p, t)),
  );
}

const sizeOf = (b: Block) => b.lines?.[0]?.size ?? 0;

function findMatch(
  blocks: Block[],
  byPage: Map<number, number[]>,
  used: Set<string>,
  title: string,
  page: number,
  y: number | undefined,
  stats: HeadingsInput["stats"],
  claimed?: (b: HeadingBlock | ParagraphBlock, from: number, y: number | undefined) => boolean,
  verse = false,
): number | undefined {
  const tol = LINK_DEST_Y_TOL * stats.linePitch;
  // (Changed in WP-F2) Up to OUTLINE_PAGES_AHEAD pages on, each page a group after the last:
  // an outline made before pages were put in front of the text (a cover, a notice) points one
  // or two pages short of its headings.
  const groups: number[][] = Array.from({ length: OUTLINE_PAGES_AHEAD + 2 }, () => []);
  for (let p = page; p <= page + OUTLINE_PAGES_AHEAD; p++) {
    for (const i of byPage.get(p) ?? []) {
      const b = candidateOf(blocks[i] as Block, verse);
      if (!b || used.has(b.id)) continue;
      // W-230 (WP-F3): never a heading another entry points at more closely.
      if (claimed?.(b, page, y)) continue;
      const after = p === page && (y === undefined || bottomOf(b) >= y - tol);
      (groups[p === page ? (after ? 0 : 1) : p - page + 1] as number[]).push(i);
    }
  }
  for (const group of groups) {
    let best: number | undefined;
    let bestScore = -1;
    for (const i of group) {
      const score = similarity(
        candidateOf(blocks[i] as Block, verse) as HeadingBlock | ParagraphBlock,
        title,
      );
      // W-2010: of two that match alike on the page, the one set in larger type: the other is
      // the page's running header.
      const larger =
        best !== undefined &&
        score === bestScore &&
        blocks[i]?.pageIndex === blocks[best]?.pageIndex &&
        sizeOf(blocks[best] as Block) < stats.bodySize &&
        sizeOf(blocks[i] as Block) >= HEADING_SIZE_RATIO * stats.bodySize;
      if (score >= OUTLINE_TITLE_MATCH && (score > bestScore || larger)) {
        best = i;
        bestScore = score;
      }
    }
    if (best !== undefined) return best;
  }
  return undefined;
}

/**
 * W-2010 (new in WP-HD): an entry whose target page does not hold its title, though one head
 * candidate elsewhere in the book is exactly that title: the outline's page is wrong (a section
 * moved after the outline was made, a part of the paper bound in later), and the entry opened on
 * unrelated text. Only where the title is printed once as a head, at two words or more or one long
 * one, no other entry names it, and the page the entry points at does not print it at all.
 */
function findElsewhere(
  blocks: Block[],
  used: Set<string>,
  title: string,
  page: number,
  claims: { entry: OutlineEntry; title: string }[],
  entry: OutlineEntry,
): number | undefined {
  const want = solid(title);
  if (want.length < ELSEWHERE_MIN_LETTERS || isLabel(title)) return undefined;
  if (claims.some((c) => c.entry !== entry && solid(c.title) === want)) return undefined;
  const same: number[] = [];
  let here = "";
  for (const [i, b] of blocks.entries()) {
    if (b.pageIndex === page) here += solid(wordsOf(b));
    if (b.kind !== "heading") continue;
    // Of the title's length, but for a number: the rest need no closer look.
    const words = blockText(b);
    if (2 * words.length < want.length || words.length > 3 * want.length + 12) continue;
    if (solid(words) !== want && solid(words.replace(NUMBERED_HEAD, "")) !== want) continue;
    if (used.has(b.id)) return undefined;
    same.push(i);
  }
  return same.length === 1 && !here.includes(want) ? same[0] : undefined;
}

/** W-2010: letters of the shortest title that is looked for away from the entry's own page. */
const ELSEWHERE_MIN_LETTERS = 8;

/**
 * W-540 (WP-AA): whether a head's text opens with the title's words, whole, and goes on: "Chapter
 * 3 The Study" for "Chapter 3" (the outline gives the title as an entry of its own), "3.3 Font
 * expansion pdfTEX 0.14f" for "Font expansion" (an aside set on the head's line). A printed
 * section number or label the title leaves out does not count.
 */
export function opensWithTitle(text: string, title: string): boolean {
  const t = normTokens(title);
  if (!t.length || solid(title).length < 2) return false;
  const opens = (s: string) => {
    const x = normTokens(s);
    return x.length > t.length && t.every((w, i) => x[i] === w);
  };
  if (opens(text)) return true;
  if (NUMBERED_HEAD.test(title) || LEAD_LABEL.test(title)) return false;
  const bare = text.replace(LEAD_LABEL, "");
  if (bare !== text && opens(bare)) return true;
  const unnumbered = text.replace(NUMBERED_HEAD, "");
  return unnumbered !== text && opens(unnumbered);
}

/**
 * W-540 (WP-AA): a head candidate (S10's, so already set apart as a head) on the target page,
 * after the entry's y first, whose text opens with the title (`opensWithTitle`) and is no longer
 * than a heading. Not one another entry points at more closely (W-230).
 */
function findOpening(
  blocks: Block[],
  byPage: Map<number, number[]>,
  used: Set<string>,
  title: string,
  page: number,
  y: number | undefined,
  stats: HeadingsInput["stats"],
  claimed: (b: HeadingBlock | ParagraphBlock, from: number, y: number | undefined) => boolean,
): number | undefined {
  const tol = LINK_DEST_Y_TOL * stats.linePitch;
  const on = byPage.get(page) ?? [];
  const after = (i: number) => y === undefined || bottomOf(blocks[i] as Block) >= y - tol;
  for (const i of [...on.filter(after), ...on.filter((i) => !after(i))]) {
    const b = blocks[i] as Block;
    // Or a paragraph set in heading type (a display head S10 kept as text for its length).
    const display =
      b.kind === "paragraph" &&
      eligible(b) &&
      !!b.lines?.length &&
      b.lines.every((l) => l.size >= HEADING_SIZE_RATIO * stats.bodySize);
    if ((b.kind !== "heading" && !display) || used.has(b.id)) continue;
    // A head another entry points at more closely only when its rest is that entry's (the cut).
    if (
      claimed(b as HeadingBlock | ParagraphBlock, page, y) &&
      !cutNumberedRest(blocks, i, title, true)
    )
      continue;
    const text = blockText(b);
    if (text.split(/\s+/).length > HEADING_MAX_WORDS) continue;
    if (opensWithTitle(text, title)) return i;
  }
  return undefined;
}

/**
 * W-540 (WP-AA): a head candidate whose first lines are the entry's title and whose next line
 * opens with a section number ("Chapter 6" over "6.1 Quadrant C": S9 ran a chapter head into
 * its first section's) is cut there: the lines after become a paragraph of their own, which a
 * later entry may take as its heading. Returns whether it cut.
 */
function cutNumberedRest(blocks: Block[], at: number, title: string, test = false): boolean {
  const b = blocks[at] as Block;
  if (b.kind !== "heading" || b.label || !b.lines || b.lines.length < 2) return false;
  const want = solid(title);
  let k = 0;
  let have = "";
  while (k < b.lines.length - 1 && have.length < want.length)
    have += solid((b.lines[k++] as Line).text);
  if (have !== want || !NUMBERED_HEAD.test((b.lines[k] as Line).text)) return false;
  // The content's offset after the first k lines' letters.
  const text = inlinesText(b.content);
  let seen = 0;
  let end = 0;
  while (end < text.length && seen < have.length)
    if (solid(text[end++] as string)) seen += solid(text[end - 1] as string).length;
  if (seen !== have.length || !solid(text.slice(end))) return false;
  if (test) return true;
  const [head, rest] = splitInlines(b.content, end);
  const tail = rest.filter((x, j) => !(j === 0 && x.kind === "text" && !x.text.trim()));
  const first = tail[0];
  if (first?.kind === "text") tail[0] = { ...first, text: first.text.trimStart() };
  const lines = b.lines;
  blocks.splice(
    at,
    1,
    { ...b, content: head, lines: lines.slice(0, k), box: lineBox(lines.slice(0, k)) },
    asParagraph(b, `${b.id}-s`, tail, lines.slice(k)),
  );
  return true;
}

/** Share of a piece's words that are words of the title. */
function within(piece: string, title: string): number {
  const t = new Set(normTokens(title));
  const p = normTokens(piece);
  return p.length ? p.filter((w) => t.has(w)).length / p.length : 0;
}

const asParagraph = (
  from: Block,
  id: string,
  content: Inline[],
  lines: Line[] | undefined,
): ParagraphBlock => ({
  kind: "paragraph",
  id,
  pageIndex: from.pageIndex,
  box: lines?.length ? lineBox(lines) : from.box,
  lines,
  content,
});

function lineBox(lines: Line[]) {
  const x = Math.min(...lines.map((l) => l.box.x));
  const y = Math.min(...lines.map((l) => l.box.y));
  const r = Math.max(...lines.map((l) => l.box.x + l.box.width));
  const b = Math.max(...lines.map((l) => l.box.y + l.box.height));
  return { x, y, width: r - x, height: b - y };
}

/**
 * (WP-S, W-54) The outline names a heading that S9/S10 did not set as one block, so no single
 * block matches its title. Two shapes, both on the target page (the next
 * only when the entry points below its last text):
 * - **Rows of a verse block:** one to HEADING_MAX_LINES consecutive rows of a verse block (short
 *   lines read as verse: "Methods / Study design", a section heading over its first subsection,
 *   or "Competing interest / The authors declare …") whose text matches the title. The rows
 *   become a paragraph of their own, the rows before and after stay verse.
 * - **A heading in pieces:** up to three consecutive candidate blocks, each set close below the
 *   one before (within 2 × line pitch) and each made mostly (OUTLINE_TITLE_MATCH) of the
 *   title's words, which together match the title ("OBJECTIVE CHANGE AND SUBJECTIVE" over
 *   "CHANGE FROM THE PERSPECTIVE …"). They become one paragraph.
 * The caller then matches the title again. Returns whether a block was cut or joined.
 */
function cutHeading(
  blocks: Block[],
  byPage: Map<number, number[]>,
  used: Set<string>,
  title: string,
  page: number,
  y: number | undefined,
  stats: HeadingsInput["stats"],
  fire: Fire,
): boolean {
  const tol = LINK_DEST_Y_TOL * stats.linePitch;
  const order: number[] = [];
  const on = byPage.get(page) ?? [];
  const after = (i: number) => y === undefined || bottomOf(blocks[i] as Block) >= y - tol;
  order.push(...on.filter(after), ...on.filter((i) => !after(i)));
  // The next page only for an entry that points below the target page's last text.
  if (!on.some(after)) order.push(...(byPage.get(page + 1) ?? []));
  const score = (text: string) =>
    Math.max(titleScore(text, title), titleSimilarity(text.replace(NUMBERED_HEAD, ""), title));
  for (const i of order) {
    const b = blocks[i] as Block;
    if (used.has(b.id)) continue;
    if (b.kind === "verse") {
      // W-230 (WP-F3): or the verse's last rows and the candidate set just below them: a
      // heading over three lines whose first two S9 read as verse ("Change in Basic Properties
      // of / Spontaneous Inhibitory Signaling in" over "GAD67+/GFP Mice With PS").
      const after = i + 1 < blocks.length ? candidateOf(blocks[i + 1] as Block) : undefined;
      const next =
        after &&
        !used.has(after.id) &&
        after.pageIndex === b.pageIndex &&
        (after.lines?.length ?? 1) === 1 &&
        Math.abs(top(after) - bottomOf(b)) <= 2 * stats.linePitch
          ? after
          : undefined;
      let best: [number, number, number, boolean] | undefined;
      // W-464 (WP-W2): a verse block of at most HEADING_MAX_WORDS words may be cut whole,
      // over more than HEADING_MAX_LINES rows (a title set in four short lines).
      const short =
        b.rows
          .map((r) => inlinesText(r).trim())
          .join(" ")
          .split(/\s+/)
          .filter(Boolean).length <= HEADING_MAX_WORDS;
      const reach = short ? Math.max(HEADING_MAX_LINES, b.rows.length) : HEADING_MAX_LINES;
      for (let a = 0; a < b.rows.length; a++) {
        for (let e = a + 1; e <= Math.min(b.rows.length, a + reach); e++) {
          const text = b.rows
            .slice(a, e)
            .map((r) => inlinesText(r).trim())
            .join(" ");
          if (text.split(/\s+/).length > HEADING_MAX_WORDS) break;
          const s = score(text);
          if (s >= OUTLINE_TITLE_MATCH && (!best || s > best[2])) best = [a, e, s, false];
          if (next && e === b.rows.length && e - a < HEADING_MAX_LINES) {
            const joined = score(`${text} ${blockText(next)}`);
            if (joined >= OUTLINE_TITLE_MATCH && (!best || joined > best[2]))
              best = [a, e, joined, true];
          }
        }
      }
      if (!best) continue;
      const [a, e, , withNext] = best;
      const rowLines = b.lines?.length === b.rows.length ? b.lines : undefined;
      const part = (from: number, to: number, id: string): VerseBlock => ({
        ...b,
        id,
        rows: b.rows.slice(from, to),
        indents: b.indents?.slice(from, to),
        lines: rowLines?.slice(from, to),
        box: rowLines ? lineBox(rowLines.slice(from, to)) : b.box,
      });
      const content: Inline[] = b.rows
        .slice(a, e)
        .flatMap((r, k) => (k > 0 ? [{ kind: "text", text: " " } as Inline, ...r] : r));
      let headLines = rowLines?.slice(a, e);
      if (withNext && next) {
        content.push({ kind: "text", text: " " }, ...next.content);
        headLines = headLines && next.lines ? [...headLines, ...next.lines] : undefined;
      }
      const out: Block[] = [];
      if (a > 0) out.push(part(0, a, b.id));
      out.push(asParagraph(b, a > 0 ? `${b.id}-h${a}` : b.id, content, headLines));
      if (e < b.rows.length) out.push(part(e, b.rows.length, `${b.id}-v${e}`));
      blocks.splice(i, withNext ? 2 : 1, ...out);
      fire("W-54.cut");
      return true;
    }
    const first = candidateOf(b);
    if (!first) continue;
    const firstText = blockText(first);
    if (within(firstText, title) < OUTLINE_TITLE_MATCH || score(firstText) >= OUTLINE_TITLE_MATCH)
      continue;
    const pieces = [first];
    // W-230 (WP-F3): up to three rows, not three blocks: a piece set beside the one before
    // (a superscript "+/GFP" that S3 left a line of its own) adds no row.
    let rows = 1;
    // The next piece and whether it sits beside the one before, or undefined.
    const fit = (k: number, prev: Block): [HeadingBlock | ParagraphBlock, boolean] | undefined => {
      const next = candidateOf(blocks[k] as Block);
      if (!next || used.has(next.id) || next.pageIndex !== b.pageIndex) return undefined;
      const gap = top(next) - bottomOf(prev);
      const beside =
        (next.lines?.length ?? 1) === 1 &&
        gap < 0 &&
        bottomOf(next) > top(prev) + stats.linePitch / 4;
      if (!beside && (gap > 2 * stats.linePitch || gap < -stats.linePitch)) return undefined;
      if (within(blockText(next), title) < OUTLINE_TITLE_MATCH) return undefined;
      return [next, beside];
    };
    for (let k = i + 1; k < blocks.length && rows <= 3; k++) {
      const got = fit(k, pieces.at(-1) as Block);
      if (!got) break;
      const [next, beside] = got;
      if (!beside && ++rows > 3) break;
      pieces.push(next);
      const text = pieces.map(blockText).join(" ");
      const s = score(text);
      if (s < OUTLINE_TITLE_MATCH) continue;
      // W-230 (WP-F3): matched; one more piece that matches better is the heading's too.
      const more = k + 1 < blocks.length ? fit(k + 1, next) : undefined;
      if (more && (more[1] || rows < 3) && score(`${text} ${blockText(more[0])}`) > s) continue;
      const content = pieces.flatMap((p, n) => [
        ...(n > 0 ? [{ kind: "text", text: " " } as Inline] : []),
        ...(p.kind === "heading" && p.label
          ? [...p.label, { kind: "text", text: " " } as Inline]
          : []),
        ...p.content,
      ]);
      const lines = pieces.flatMap((p) => p.lines ?? []);
      blocks.splice(
        i,
        pieces.length,
        asParagraph(b, b.id, content, lines.length ? lines : undefined),
      );
      fire("W-54.join");
      return true;
    }
  }
  return false;
}

function isBreak(b: Block): boolean {
  return b.kind === "scene-break" || b.kind === "scene-gap";
}

/** W-54 / W-103: the block holding y on the page, else the first below it, else the first. */
function anchorAt(
  blocks: Block[],
  byPage: Map<number, number[]>,
  page: number,
  y: number | undefined,
  stats: HeadingsInput["stats"],
  x?: number,
): string | undefined {
  const onPage = byPage.get(page) ?? [];
  if (onPage.length === 0) {
    // A page with no blocks (blank, or its text joined to an earlier page): the next block.
    const next = blocks.find((b) => b.pageIndex > page);
    return next?.id;
  }
  // (Changed in WP-F round) Never a rule or a gap: the entry names the text after it.
  const text = onPage.filter((i) => !isBreak(blocks[i] as Block));
  if (y !== undefined) {
    const tol = LINK_DEST_Y_TOL * stats.linePitch;
    // (Changed in WP-H2) With the destination's x, only a block across that x: in two columns
    // the left column's paragraph spans the y of an entry in the right one (an unprinted
    // "Acknowledgments" or "References" landed on the other column's text).
    const across = (b: Block) =>
      x === undefined || !b.box || (x >= b.box.x - stats.bodySize && x <= b.box.x + b.box.width);
    const spans = text.filter((i) => across(blocks[i] as Block));
    // Only where a block left out sits beside one kept (columns): on a one-column page a
    // centred title or part head off the destination's x still comes first.
    const beside = (i: number, j: number) => {
      const a = (blocks[i] as Block).box;
      const b = (blocks[j] as Block).box;
      return !!a && !!b && a.y < b.y + b.height && b.y < a.y + a.height;
    };
    const cols = text.some((i) => !spans.includes(i) && spans.some((j) => beside(i, j)))
      ? spans
      : [];
    // W-230 (WP-F3): failing the destination's column, any block at or below y (a box's x
    // off the text's, an indented abstract), before the page's first block.
    for (const list of cols.length ? [cols, text] : [text]) {
      for (const i of list) {
        const b = blocks[i] as Block;
        if (top(b) - tol <= y && y <= bottomOf(b)) return b.id;
      }
      for (const i of list) {
        const b = blocks[i] as Block;
        if (top(b) >= y - tol) return b.id;
      }
    }
  }
  return blocks[(text[0] ?? onPage[0]) as number]?.id;
}

// ---------------------------------------------------------------------------------------------
// W-56: style ranking without an outline

// W-56: contact details and short descriptions may use the section face.
// Only adjust style inference. An explicit outline or tagged heading wins.
function styleProse(blocks: Block[], stats: HeadingsInput["stats"], fire: Fire) {
  const examples = new Map<string, { label: string; width: number }[]>();
  const descriptions: { i: number; key: string; label: string; width: number }[] = [];
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading" && b.kind !== "paragraph") continue;
    if (b.kind === "heading" && (b.source !== "style" || b.label)) continue;
    const first = b.lines?.[0];
    if (!first || Math.abs(first.size - stats.bodySize) > SAME_SIZE_TOL * stats.bodySize) continue;
    if (b.kind === "heading" && /^[^\s@]+@[^\s@]+\.\p{L}+$/u.test(blockText(b))) {
      blocks[i] = demote(b, undefined);
      fire("W-56.contact");
      continue;
    }
    // Require a body paragraph as evidence from another member of the
    // series. A second bold heading alone could be a real subsection.
    const h = blocks[i - 1];
    if (
      h?.kind !== "heading" ||
      h.pageIndex !== b.pageIndex ||
      h.lines?.length !== 1 ||
      !b.lines ||
      b.lines.length < 2 ||
      !b.lines.every(allBold)
    )
      continue;
    const lead = h.lines[0];
    const label = blockText(h);
    const series = /^(\p{L}[\p{L}\p{M}-]*)\s+(?:\p{Lu}|\d+)$/u.exec(label);
    if (
      !lead ||
      !series ||
      !allBold(lead) ||
      lead.runs[0]?.font !== first.runs[0]?.font ||
      Math.abs(lead.size - first.size) > SAME_SIZE_TOL * first.size ||
      Math.abs(lead.box.x - first.box.x) > first.size / 2 ||
      first.baseline <= lead.baseline ||
      first.baseline - lead.baseline > 1.5 * stats.linePitch
    )
      continue;
    const key = `${series[1]}|${first.runs[0]?.font}`;
    const width = first.box.width;
    if (b.kind === "paragraph") {
      const peers = examples.get(key) ?? [];
      peers.push({ label, width });
      examples.set(key, peers);
    } else descriptions.push({ i, key, label, width });
  }
  for (const { i, key, label, width } of descriptions) {
    if (
      !examples
        .get(key)
        ?.some((p) => p.label !== label && Math.abs(p.width - width) <= stats.bodySize)
    )
      continue;
    blocks[i] = demote(blocks[i] as HeadingBlock, undefined);
    fire("W-56.description");
  }
}

/** W-2333: a chapter word and its number open the title ("BOOK TWO THE EARTH …"). */
const NUMBERED_OPENING = new RegExp(`^(?:${CHAPTER_WORDS})\\s+${NUMBER}(?![\\p{L}\\p{N}])`, "iu");

/**
 * W-2333: a title that opens with a chapter word and its number, bold, clearly larger than the text
 * and set as a heading that opens so too, is a heading like it. Its full stop made it a paragraph.
 */
function numberedSiblings(
  blocks: Block[],
  keys: ReadonlyMap<string, string>,
  bodySize: number,
  fire: Fire,
) {
  const faces = new Set(
    blocks
      .filter((b) => b.kind === "heading" && NUMBERED_OPENING.test(blockText(b)))
      .map((b) => keys.get(b.id)),
  );
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "paragraph" || !b.lines?.length || !faces.has(keys.get(b.id))) continue;
    if (!boldTitle(b.lines, bodySize) || !NUMBERED_OPENING.test(blockText(b))) continue;
    blocks[i] = promote(b, 1, "style");
    fire("W-2333");
  }
}

/**
 * (WP-S) Text of letters only, one letter a word or under three in all: "A", "A B", "WT". Only
 * letters with case: in a script without (Chinese, Hebrew, Devanagari) one sign is a word.
 */
function lettersOnly(text: string): boolean {
  if (/[\p{N}\p{Lo}\p{Lm}]/u.test(text)) return false;
  const words = text.split(/[^\p{L}]+/u).filter(Boolean);
  return (
    words.length > 0 &&
    (words.every((w) => GRAPHEMES.segment(w)[Symbol.iterator]().next().value?.segment === w) ||
      words.join("").length < 3)
  );
}

/**
 * W-56 (WP-S): candidates that are no section level. (a) Figure lettering: in a style key whose
 * letters-only candidates ("A", "B", "A B", "WT") include one that is not a Roman numeral, those
 * candidates are labels drawn on a figure. (b) The opening page's display text: a key used only
 * on the first page with candidates, above that page's first body paragraph, that would rank
 * above a key used later on (a paper's title, its authors, its affiliations). Returns the
 * figure lettering and the display text apart.
 */
function displayKeys(
  candidates: HeadingBlock[],
  blocks: Block[],
  keys: Map<string, string>,
  pieces = new Map<string, number>(),
): { lettering: Set<string>; front: Set<string> } {
  const lettering = new Set<string>();
  const byKey = new Map<string, HeadingBlock[]>();
  for (const b of candidates) {
    const k = keys.get(b.id) ?? "";
    byKey.set(k, [...(byKey.get(k) ?? []), b]);
  }
  for (const list of byKey.values()) {
    const letters = list.filter((b) => lettersOnly(blockText(b)));
    if (letters.some((b) => !/^[IVXLCDM]+$/iu.test(blockText(b).replace(/[^\p{L}]/gu, ""))))
      for (const b of letters) lettering.add(b.id);
  }
  // W-201 (new in WP-C): a key set smaller than the body whose candidates all stand in one
  // stack, one after another with nothing between them, heads no text: it is a list (a
  // paper's authors, one name a line), not a section level. It stays plain text.
  const at = new Map(blocks.map((b, i) => [b.id, i]));
  for (const [k, list] of byKey) {
    if (list.length < 2 || !(styleRatio(k) < 1 - SAME_SIZE_TOL)) continue;
    const idx = list.map((b) => at.get(b.id) ?? -1).sort((a, b) => a - b);
    if (idx.some((i, j) => i < 0 || (j > 0 && i !== (idx[j - 1] as number) + 1))) continue;
    for (const b of list) lettering.add(b.id);
  }
  const front = new Set<string>();
  const rest = candidates.filter((b) => !lettering.has(b.id));
  if (rest.length === 0) return { lettering, front };
  const first = Math.min(...rest.map((b) => b.pageIndex));
  if (first >= FRONT_MATTER_PAGES) return { lettering, front };
  const pos = new Map(blocks.map((b, i) => [b.id, i]));
  const bodyAt = blocks.findIndex(
    (b) =>
      b.pageIndex === first &&
      b.kind === "paragraph" &&
      inlinesText(b.content).trim().split(/\s+/).length > 2 * HEADING_MAX_WORDS,
  );
  const later = new Map<string, number>();
  for (const b of rest) {
    const k = keys.get(b.id) ?? "";
    if (b.pageIndex > first) later.set(k, styleRatio(k));
  }
  const laterLow = Math.min(Infinity, ...later.values());
  for (const [k, list] of byKey) {
    const own = list.filter((b) => !lettering.has(b.id));
    const n = own.reduce((sum, b) => sum + (pieces.get(b.id) ?? 1), 0);
    if (n < 2 || later.has(k) || !(styleRatio(k) > laterLow)) continue;
    if (own.some((b) => isChapterPattern(blockText(b)))) continue;
    if (bodyAt >= 0 && own.some((b) => (pos.get(b.id) ?? 0) > bodyAt)) continue;
    for (const b of own) front.add(b.id);
  }
  return { lettering, front };
}

/** W-767: a name particle, set in lower case inside a person's name. */
const NAME_PARTICLE =
  "de|da|di|do|dos|das|del|della|dello|degli|van|von|der|den|du|la|le|y|e|bin|ibn|al|el|ten|ter|zu";
/** W-767: a word of a name: an initial ("J.") or a capital and a lower-case letter on. */
const NAME_WORD = "(?:\\p{Lu}\\.|\\p{Lu}(?:['’]\\p{Lu}?)?\\p{Ll}[\\p{L}'’-]*)";
/** W-767: a person's name: two to five capitalised words, particles between, a note mark after. */
const PERSON_NAME = new RegExp(
  `^${NAME_WORD}(?: (?:(?:${NAME_PARTICLE}) )*${NAME_WORD}){1,4}(?: ?[*†‡]+)?$`,
  "u",
);
/** W-767: words that join names in a byline. */
const NAME_JOIN = /\s*(?:,|&|\band\b|\bund\b|\bet\b|\be\b|\by\b)\s*/u;

/** W-767: a line of person names ("Carmela Covato e Chiara Meta", "Paola De Vivo*"). */
export function isByline(text: string): boolean {
  // A note number glued to the last name ("Chiara Meta1") is a note mark.
  const t = text
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/(?<=\p{Ll})\d{1,2}$/u, "");
  if (!t || /\d|[.:;!?]$/u.test(t)) return false;
  const names = t.split(NAME_JOIN).filter((x) => x !== "");
  return names.length > 0 && names.every((n) => PERSON_NAME.test(n));
}

/** W-1063: an affiliation or note mark beside a name: "a", "a,b", "c*", "*", "1". */
const AFFILIATION_MARK = /^(?:[a-d](?:,[a-d])*\*?|[*†‡]+|\d{1,2})$/u;
const NAME_RUN = new RegExp(`^${NAME_WORD}(?: (?:(?:${NAME_PARTICLE}) )*${NAME_WORD})+$`, "u");

/**
 * W-1063 (WP-BB): a line of authors as the outline of an edited volume names it: person names
 * (`NAME_WORD`, particles between) joined by commas or "and", with affiliation marks
 * ("Wojciech Starosta a*, Jianwei Ren b") and with the space between two names lost
 * ("Lídia Maria Veras Pereira Cristiano Carvalho").
 */
export function isAuthorLine(text: string): boolean {
  const t = text.replace(/\s+/gu, " ").trim();
  if (!t || /[.:;!?]$/u.test(t)) return false;
  const pieces = t
    .split(/\s*[,&]\s*|\s+(?:and|und|et|e|y)\s+/u)
    .map((p) =>
      p
        .replace(/(?<=\p{Ll})\d{1,2}(?=\s|$)/gu, "")
        .split(" ")
        .filter((w) => w && !AFFILIATION_MARK.test(w))
        .join(" "),
    )
    .filter((p) => p !== "");
  return pieces.length > 0 && pieces.every((p) => NAME_RUN.test(p));
}

/**
 * W-1063 (WP-BB): an outline entry that names a chapter's authors (an edited volume's
 * bookmarks often do) is the byline under the title, not a heading. A heading the outline
 * made whose text is an author line (`isAuthorLine`), set on its page right after a heading,
 * a short paragraph (the title or its translation), a scene gap or another byline, and
 * not followed there by running text (a section's own first paragraph), becomes a plain
 * paragraph and leaves the contents. When no heading precedes it on its page, a short
 * paragraph just above it with no stop at its end (the printed title the outline did not
 * name) takes its place as the heading and in the contents.
 */
function outlineBylines(blocks: Block[], nav: FlatNav[], fire: Fire, bodySize: number): FlatNav[] {
  const words = (b: Block | undefined) =>
    b && (b.kind === "paragraph" || b.kind === "heading")
      ? inlinesText(b.content).trim().split(/\s+/u).length
      : 0;
  const passable = (b: Block) =>
    b.kind === "scene-gap" || (b.kind === "paragraph" && isAuthorLine(inlinesText(b.content)));
  // The words the book's text sets in lower case: a line whose capitalised words are half of
  // them common words ("Ein Erfahrungsbericht", a subtitle) names no one.
  let common: Set<string> | undefined;
  const plain = (t: string) => {
    if (!common) {
      common = new Set();
      for (const b of blocks)
        if (b.kind === "paragraph")
          for (const w of inlinesText(b.content).split(/[^\p{L}'’-]+/u))
            if (/^\p{Ll}/u.test(w)) common.add(w);
    }
    const caps = t.split(/[^\p{L}'’-]+/u).filter((w) => /^\p{Lu}/u.test(w));
    const set = common;
    return (
      caps.length > 0 && 2 * caps.filter((w) => set.has(w.toLowerCase())).length >= caps.length
    );
  };
  let out = nav;
  let bylines = 0;
  for (let i = 0; i < blocks.length; i++) {
    const h = blocks[i] as Block;
    if (h.kind !== "heading" || h.source !== "outline" || h.label) continue;
    if (!isAuthorLine(inlinesText(h.content)) || plain(inlinesText(h.content))) continue;
    // A byline is set at about the text's size; a larger line is a section's head.
    if ((h.lines ?? []).some((l) => l.size >= HEADING_SIZE_RATIO * bodySize)) continue;
    // What sits before it on its page, past scene gaps and other bylines.
    let k = i - 1;
    while (k >= 0 && (blocks[k] as Block).pageIndex === h.pageIndex && passable(blocks[k] as Block))
      k--;
    const prev = blocks[k];
    const samePage = prev !== undefined && prev.pageIndex === h.pageIndex;
    // Right below the title: a heading, or a title the outline did not name (a few words, no
    // stop at the end), on the same page.
    const titleLike = (b: Block) =>
      b.kind === "paragraph" &&
      words(b) <= RUNNING_TEXT_WORDS &&
      !/[.;:,!?]$/u.test(inlinesText(b.content).trim());
    if (!samePage || !(prev.kind === "heading" || titleLike(prev))) continue;
    let n = i + 1;
    while (n < blocks.length && (blocks[n] as Block).kind === "scene-gap") n++;
    const next = blocks[n];
    if (
      next?.pageIndex === h.pageIndex &&
      next.kind === "paragraph" &&
      !next.className &&
      words(next) > RUNNING_TEXT_WORDS
    )
      continue;
    blocks[i] = { ...demote(h, undefined), role: "byline" };
    fire("W-1063");
    bylines++;
    const entry = out.find((e) => e.target === h.id);
    if (!entry) continue;
    // A heading above it on the page keeps the chapter's entry; else the title just above.
    let headed = false;
    for (let j = i - 1; j >= 0 && (blocks[j] as Block).pageIndex === h.pageIndex; j--)
      if ((blocks[j] as Block).kind === "heading") headed = true;
    const title = samePage && prev.kind === "paragraph" ? prev : undefined;
    const t = title ? inlinesText(title.content).trim() : "";
    if (
      !headed &&
      title &&
      (!title.className || title.className === "heading-like") &&
      t &&
      words(title) <= HEADING_MAX_WORDS &&
      !/[.;:,]$/u.test(t)
    ) {
      blocks[k] = { ...promote(title, h.level, "outline"), chapterStart: h.chapterStart };
      out = out.map((e) => (e === entry ? { ...e, label: cleanNavLabel(t), target: title.id } : e));
      fire("W-1063.title");
    } else out = out.filter((e) => e !== entry);
  }
  // The other entries that name authors found no block of theirs and point at a title that
  // does not hold their words: once the outline is seen to name authors, they leave the
  // contents too.
  if (!bylines) return out;
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const before = out.length;
  out = out.filter((e) => {
    const b = byId.get(e.target);
    if (!isAuthorLine(e.label) || plain(e.label) || !b || !("content" in b)) return true;
    const head = e.label.trim().split(/\s+/u).slice(0, 2).join(" ").toLowerCase();
    return inlinesText(b.content).replace(/\s+/gu, " ").toLowerCase().includes(head);
  });
  if (out.length < before) fire("W-1063", before - out.length);
  return out;
}

/**
 * W-767 (WP-AL): a style key of bylines: two or more headings, each a line of person names
 * (`isByline`) on two pages or more, at least half of them right below a heading of another key on their page
 * (nothing between). They are the chapters' authors, not their sections: plain text.
 */
function bylineHeads(
  candidates: HeadingBlock[],
  blocks: Block[],
  keys: Map<string, string>,
): string[] {
  const at = new Map(blocks.map((b, i) => [b.id, i]));
  const byKey = new Map<string, HeadingBlock[]>();
  for (const b of candidates) {
    const k = keys.get(b.id) ?? "";
    byKey.set(k, [...(byKey.get(k) ?? []), b]);
  }
  const out: string[] = [];
  // Headings before the contents page are the front matter's (W-765), not the chapters'.
  const from = contentsPage(blocks) ?? -1;
  for (const [k, all] of byKey) {
    const list = all.filter((b) => b.pageIndex > from);
    // Chapters' bylines: on two pages or more.
    if (new Set(list.map((b) => b.pageIndex)).size < 2) continue;
    if (!list.every((b) => isByline(blockText(b)))) continue;
    const below = list.filter((b) => {
      const prev = blocks[(at.get(b.id) ?? 0) - 1];
      return prev?.kind === "heading" && prev.pageIndex === b.pageIndex && keys.get(prev.id) !== k;
    });
    if (2 * below.length >= list.length) out.push(...list.map((b) => b.id));
  }
  return out;
}

/** W-765 (WP-AL): share of the book's pages within which its contents page counts as front. */
const CONTENTS_FRONT_SHARE = 0.1;
/** W-765: words of a paragraph that is running text (as W-56's opening-page body paragraph). */
const RUNNING_TEXT_WORDS = 2 * HEADING_MAX_WORDS;

/** W-765: the page index of the book's contents page, when it has one in its front. */
function contentsPage(blocks: Block[]): number | undefined {
  const pages = Math.max(0, ...blocks.map((b) => b.pageIndex)) + 1;
  const bound = Math.max(FRONT_MATTER_PAGES, CONTENTS_FRONT_SHARE * pages);
  return blocks.find(
    (b) =>
      b.pageIndex < bound &&
      (b.kind === "heading" || b.kind === "paragraph") &&
      isContentsTitle(blockText(b)),
  )?.pageIndex;
}

/**
 * W-765 (WP-AL): the pages before a book's contents page that hold no running text are its
 * title pages (half title, series page, title page, imprint): their display lines ("Edited by
 * ...", the series name, the title again, the ISBN) are title-page text, never headings. The
 * contents page is the first page with a contents title ("Contents", "Índice", "Indice"), within
 * the first FRONT_MATTER_PAGES pages or CONTENTS_FRONT_SHARE of the book; running text is a
 * paragraph of more than RUNNING_TEXT_WORDS words. A heading that is a contents title or a
 * chapter pattern keeps its place.
 */
function titlePageHeads(candidates: HeadingBlock[], blocks: Block[]): string[] {
  const contents = contentsPage(blocks);
  if (contents === undefined) return [];
  // The printed contents run on onto the pages after it while most of a page's paragraphs (two or more)
  // end in leader dots and a page number: its chapter labels set in bold are contents lines.
  const entries = new Set<number>();
  for (let p = contents + 1; ; p++) {
    const paras = blocks.filter((b) => b.pageIndex === p && b.kind === "paragraph");
    const led = paras.filter((b) => LEADER_ENTRY.test(blockText(b).trim())).length;
    if (led < 2 || 2 * led < paras.length) break;
    entries.add(p);
  }
  const running = new Set(
    blocks
      .filter(
        (b) =>
          b.kind === "paragraph" &&
          // W-765 (changed in WP-BE): Chinese and Japanese words by wordCount, not by spaces.
          wordCount(inlinesText(b.content)) > RUNNING_TEXT_WORDS,
      )
      .map((b) => b.pageIndex),
  );
  return candidates
    .filter(
      (b) =>
        !isContentsTitle(blockText(b)) &&
        (entries.has(b.pageIndex) ||
          (b.pageIndex < contents && !running.has(b.pageIndex) && !isChapterPattern(blockText(b)))),
    )
    .map((b) => b.id);
}

/** W-765: a contents line: leader dots (four or more) and a page number at its end. */
const LEADER_ENTRY = /(?:\.\s?){4,}\s*\d{1,4}$/u;

/**
 * W-1795: a head repeated in the same words and the same type is one style, wherever its line
 * stands: "Further reading" over a full-width text on one page and in the middle of a short list
 * on the next. The copies that stand centred take the key of the others. As a style of its own,
 * one such copy adds a level, and the level under it falls past the last one. A centred style with
 * any head of its own words ("3 Methods" beside a chapter's "References") is a level, and stays.
 */
function repeatedHeads(blocks: Block[], keys: Map<string, string>, fire: Fire): void {
  const heads = blocks.filter((b): b is HeadingBlock => b.kind === "heading");
  const words = (b: HeadingBlock) => unspace(blockText(b));
  const said = new Map<string, Set<string>>();
  const times = new Map<string, number>();
  for (const b of heads) {
    const k = keys.get(b.id) ?? "";
    times.set(k, (times.get(k) ?? 0) + 1);
    said.set(k, (said.get(k) ?? new Set()).add(words(b)));
  }
  for (const [k, own] of said) {
    const other = k.replace(" centred", "");
    const plain = other === k ? undefined : said.get(other);
    // Two lines with nothing else in either style make no head: a style the copies join is one already.
    if (!plain || (times.get(other) ?? 0) < 2 || [...own].some((w) => !plain.has(w))) continue;
    for (const b of heads) if (keys.get(b.id) === k) keys.set(b.id, other);
    fire("W-1795");
  }
}

/** W-56.6. A flush abstract label belongs to the paragraph below it. */
function abstractLabel(b: HeadingBlock, next: Block | undefined, bodySize: number): boolean {
  if (
    b.pageIndex !== 0 ||
    b.align === "center" ||
    b.align === "right" ||
    b.lines?.length !== 1 ||
    !ABSTRACT_HEAD.test(blockText(b)) ||
    next?.kind !== "paragraph" ||
    next.pageIndex !== b.pageIndex ||
    !runningText(next)
  )
    return false;
  const label = b.lines[0] as Line;
  const first = next.lines?.[0];
  return (
    label.size <= bodySize &&
    label.runs.every((r) => !r.text.trim() || r.style.bold) &&
    first?.box.x === label.box.x &&
    first.box.y > label.box.y
  );
}

/**
 * W-2141: block I stands at the left, not on the first page, with a heading that stays before it and
 * running text above it on its own page.
 */
function underText(blocks: Block[], i: number, keep: Set<string>): boolean {
  const b = blocks[i] as HeadingBlock;
  const page = b.pageIndex;
  const before = blocks.slice(0, i);
  const set = b.align === "center" || b.align === "right";
  return (
    page > 0 &&
    !set &&
    before.some((x) => x.kind === "heading" && keep.has(x.id)) &&
    before.some(
      (x) =>
        x.kind === "paragraph" &&
        x.pageIndex === page &&
        inlinesText(x.content).trim().split(/\s+/).length > 2 * HEADING_MAX_WORDS,
    )
  );
}

/** W-2451: a written word: letters and their marks only, inside its punctuation. */
const HEAD_WORD = /^\p{P}*[\p{L}\p{M}]{3,}\p{P}*$/u;

const styleRatio = (k: string) => Number.parseFloat(k) || 0;

function rankStyles(
  blocks: Block[],
  keys: Map<string, string>,
  fire: Fire,
  bodySize: number,
  pieces = new Map<string, number>(),
) {
  const all = blocks.filter((b): b is HeadingBlock => b.kind === "heading");
  const { lettering, front } = displayKeys(all, blocks, keys, pieces);
  for (const id of bylineHeads(all, blocks, keys)) {
    if (!lettering.has(id)) fire("W-767");
    lettering.add(id);
  }
  for (const id of titlePageHeads(all, blocks)) {
    if (!front.has(id)) fire("W-765");
    front.add(id);
  }
  const candidates = all.filter((b) => !lettering.has(b.id) && !front.has(b.id));
  const count = new Map<string, number>();
  // W-766 (same round): a title joined from several heading blocks counts as many, as it did
  // before the join; the join mends the text and leaves the ranking as it was.
  for (const b of candidates) {
    const k = keys.get(b.id) ?? "";
    count.set(k, (count.get(k) ?? 0) + (pieces.get(b.id) ?? 1));
  }
  // 2. A one-off style is display text, unless it is a chapter pattern.
  const keep = new Set<string>();
  for (const b of candidates) {
    const k = keys.get(b.id) ?? "";
    if ((count.get(k) ?? 0) > 1 || isChapterPattern(blockText(b))) keep.add(b.id);
  }
  // 3. Rank the kept keys: size, then bold before caps before italic.
  const kept = [
    ...new Set(candidates.filter((b) => keep.has(b.id)).map((b) => keys.get(b.id) ?? "")),
  ];
  const parse = (k: string) => ({
    ratio: Number.parseFloat(k),
    bold: k.includes(" bold"),
    caps: k.includes(" caps"),
    italic: k.includes(" italic"),
    centred: k.includes(" centred"),
  });
  // W-667 (WP-AG): at one size, a key whose headings mostly open with a chapter label
  // ("Chapitre II", "Chapter 3 Methods") is the chapter level, whatever the faces say: a book
  // that sets its chapter titles in italic and its sections in bold, both at one size, had its
  // chapters ranked under the sections and pushed past the last level.
  const labelled = new Set(
    kept.filter((k) => {
      const list = candidates.filter((b) => keep.has(b.id) && keys.get(b.id) === k);
      const n = list.filter((b) => CHAPTER_START.test(unspace(blockText(b)))).length;
      return n >= 2 && n >= CHAPTER_KEY_SHARE * list.length;
    }),
  );
  // W-762 (WP-AL): a key whose headings mostly open with a part label ("Primera Parte",
  // "Part II") is the part level: at one size it ranks above the chapter key, and it is never
  // the chapter key itself.
  const parts = new Set(
    kept.filter((k) => {
      const list = candidates.filter((b) => keep.has(b.id) && keys.get(b.id) === k);
      const n = list.filter((b) => PART_START.test(unspace(blockText(b)))).length;
      return n >= 1 && n >= CHAPTER_KEY_SHARE * list.length;
    }),
  );
  // W-763 (WP-AL): a heading that opens with a chapter label, the only one in its key to do so,
  // and set no smaller than the chapter key ("Capítulo 13" set larger than the twelve before
  // it) is one more chapter: it takes the chapter key (the largest labelled key, no part key).
  const to = [...labelled]
    .filter((k) => !parts.has(k))
    .sort((x, y) => parse(y).ratio - parse(x).ratio)[0];
  if (to !== undefined) {
    const opens = (b: HeadingBlock) => {
      const t = unspace(blockText(b));
      return CHAPTER_START.test(t) && !PART_START.test(t);
    };
    for (const b of candidates) {
      const k = keys.get(b.id) ?? "";
      if (k === to || labelled.has(k) || parts.has(k) || !keep.has(b.id) || !opens(b)) continue;
      if (candidates.filter((x) => keep.has(x.id) && keys.get(x.id) === k && opens(x)).length > 1)
        continue;
      if (parse(keyString(styleKey(b, bodySize))).ratio < parse(to).ratio) continue;
      keys.set(b.id, to);
      count.set(to, (count.get(to) ?? 0) + 1);
      const left = (count.get(k) ?? 1) - 1;
      count.set(k, left);
      if (left === 0) kept.splice(kept.indexOf(k), 1);
      fire("W-763");
    }
  }
  kept.sort((x, y) => {
    const a = parse(x);
    const b = parse(y);
    return (
      b.ratio - a.ratio ||
      Number(parts.has(y)) - Number(parts.has(x)) ||
      Number(labelled.has(y)) - Number(labelled.has(x)) ||
      Number(b.bold) - Number(a.bold) ||
      Number(b.caps) - Number(a.caps) ||
      Number(b.italic) - Number(a.italic) ||
      Number(b.centred) - Number(a.centred) ||
      // W-42 face cue (WP-G): two faces alike in all else; the rarer is the higher level
      // (a paper's sections are fewer than their subsections).
      (count.get(x) ?? 0) - (count.get(y) ?? 0) ||
      (x < y ? -1 : 1)
    );
  });
  // W-667: above the chapter level, a key whose headings are all a few words with no number
  // ("Preface", "Introduction", "Table des matières", "Index", in any language) is the
  // chapters' peer, not their parent: it moves to just above them and shares their level.
  // Only when every key above the chapters is such a peer: a key of longer titles above them
  // (sections set larger than the chapter labels) leaves the order as it was.
  const peers = new Set<string>();
  const chapterKey =
    kept.find((k) => labelled.has(k) && !parts.has(k)) ?? kept.find((k) => labelled.has(k));
  if (chapterKey !== undefined) {
    const at = kept.indexOf(chapterKey);
    // W-761 (WP-AL): the run of the book's chapters, from the first chapter-labelled heading of
    // the chapter key to the last. A key above it whose headings all stand outside that run
    // (front and back matter: "Prólogo", "Acerca de los autores"), none of them a chapter or
    // part label, is the chapters' peer too, whatever the length of its titles.
    const order = new Map(blocks.map((b, i) => [b.id, i]));
    const run = candidates
      .filter((b) => keys.get(b.id) === chapterKey && CHAPTER_START.test(unspace(blockText(b))))
      .map((b) => order.get(b.id) as number);
    const first = Math.min(...run);
    const last = Math.max(...run);
    for (const k of kept.slice(0, at)) {
      if (parts.has(k)) continue;
      const list = candidates.filter((b) => keep.has(b.id) && keys.get(b.id) === k);
      if (list.every((b) => PEER_TITLE.test(blockText(b).trim().replace(/\s+/gu, " "))))
        peers.add(k);
      else if (
        list.every((b) => {
          const i = order.get(b.id) as number;
          const t = unspace(blockText(b));
          return (i < first || i > last) && !CHAPTER_START.test(t) && !PART_START.test(t);
        })
      ) {
        peers.add(k);
        fire("W-761");
      }
    }
    // W-762: part keys above the chapters stay where they are.
    if (peers.size + kept.slice(0, at).filter((k) => parts.has(k)).length < at) peers.clear();
    if (peers.size) {
      const rest = kept.filter((k) => !peers.has(k));
      rest.splice(rest.indexOf(chapterKey), 0, ...kept.filter((k) => peers.has(k)));
      kept.splice(0, kept.length, ...rest);
      fire("W-667");
    }
  }
  const order = new Map(kept.map((k, i) => [k, i]));
  // W-56 (changed in WP-H2): a key none of whose headings has a deeper-ranked heading after it
  // (before the next heading of its rank or above) nests nothing. Above a key that does, it
  // takes no level of its own but shares the next key's: back-matter heads ("Acknowledgments",
  // "References") in a bolder face took h1 and pushed the subsections past the last level.
  const nests = new Set<string>();
  const ranked = blocks.filter(
    (b): b is HeadingBlock =>
      b.kind === "heading" && keep.has(b.id) && order.has(keys.get(b.id) ?? ""),
  );
  for (let i = 0; i + 1 < ranked.length; i++) {
    const k = keys.get((ranked[i] as HeadingBlock).id) ?? "";
    const next = keys.get((ranked[i + 1] as HeadingBlock).id) ?? "";
    // W-667: a heading followed by a chapter peer ("Preface") nests nothing by it.
    if (!peers.has(next) && (order.get(next) as number) > (order.get(k) as number)) nests.add(k);
  }
  const at = new Map(blocks.map((b, i) => [b.id, i]));
  // W-2451: a style of its own marks, no smaller than the text (a face alone is no mark), whose
  // heads hold words, not formulas, and stand right over running text. None stands right over
  // another heading: that one heads nothing (a name on an appendix's title page).
  const introducesText = (k: string) => {
    const { ratio, bold, caps, italic, centred } = parse(k);
    if (ratio < 1 || k.includes(" face")) return false;
    if (!(ratio > 1 || bold || caps || italic || centred)) return false;
    const heads = candidates.filter((b) => keep.has(b.id) && keys.get(b.id) === k);
    const under = (b: HeadingBlock) => blocks[(at.get(b.id) as number) + 1];
    if (heads.some((b) => under(b)?.kind === "heading")) return false;
    const over = heads.filter((b) => {
      const words = blockText(b).split(/\s+/u);
      return words.some((w) => HEAD_WORD.test(w)) && runningText(under(b));
    });
    return over.length >= UNLISTED_SHARE * heads.length;
  };
  const rank = new Map<string, number>();
  let level = 0;
  for (let i = 0; i < kept.length; i++) {
    const k = kept[i] as string;
    rank.set(k, level);
    if (peers.has(k)) continue;
    const below = kept.slice(i + 1).some((x) => nests.has(x));
    // W-2451: past the last level, a style whose heads stand over running text shares the last
    // level when no style there has a heading under it: none of them is its parent.
    if (level >= MAX_HEADING_LEVELS && !nests.has(k) && introducesText(k)) {
      const last = [...rank].filter(([, r]) => r === MAX_HEADING_LEVELS - 1).map(([x]) => x);
      if (last.length > 0 && !last.some((x) => nests.has(x) || peers.has(x))) {
        rank.set(k, MAX_HEADING_LEVELS - 1);
        fire("W-2451");
        continue;
      }
    }
    if (nests.has(k) || !below) level++;
  }
  if (level < kept.length) fire("W-56.leaf");
  const keyFreq = (k: string | undefined) =>
    candidates.filter((b) => keep.has(b.id) && keys.get(b.id) === k).length;
  // 5. A rare top rank over a frequent next rank is the Part level.
  if (keyFreq(kept[0]) < MIN_CHAPTERS && keyFreq(kept[1]) >= MIN_CHAPTERS) fire("W-56.5");
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind !== "heading") continue;
    const r = keep.has(b.id) ? rank.get(keys.get(b.id) ?? "") : undefined;
    if (lettering.has(b.id) || front.has(b.id)) {
      // Lettering stays plain text where the figure's words are (as a deeper rank was).
      blocks[i] = demote(b, front.has(b.id) ? "title-page" : undefined);
      fire(front.has(b.id) ? "W-56.front" : "W-56.lettering");
    } else if (r === undefined && !abstractLabel(b, blocks[i + 1], bodySize)) {
      // 6. One-off display text on the first pages is title-page text, but (W-2141) not under a
      // heading that stays and body text on its own page.
      const early = b.pageIndex < FRONT_MATTER_PAGES;
      const inside = early && underText(blocks, i, keep);
      if (inside) fire("W-2141");
      blocks[i] = demote(b, early && !inside ? "title-page" : "heading-like");
      fire(early && !inside ? "W-56.6" : "W-56.2");
    } else if (r !== undefined && r < MAX_HEADING_LEVELS) {
      // 4. h1, h2, … by rank.
      blocks[i] = { ...b, level: r + 1, source: b.source === "pattern" ? "pattern" : "style" };
      fire("W-56");
    } else {
      // Deeper ranks and a lone abstract label are bold paragraphs.
      const p = demote(b, undefined);
      p.content = p.content.map((x) =>
        x.kind === "text" ? { ...x, style: { ...x.style, bold: true } } : x,
      );
      blocks[i] = p;
      fire(r === undefined ? "W-56.6" : "W-56.4");
    }
  }
}

/** Whether section number `a` comes after `b`: "5.2" and "6" after "5.1". */
function laterNumber(a: string, b: string): boolean {
  const [x, y] = [a, b].map((n) => n.split(".").map(Number)) as [number[], number[]];
  const i = x.findIndex((v, k) => v !== (y[k] ?? 0));
  return i >= 0 && (x[i] as number) > (y[i] ?? 0);
}

// W-1630: correct the style ranking before both chapter placement and navigation.
function sectionLevels(blocks: Block[], bodySize: number, fire: Fire) {
  const number = (text: string) =>
    /^([1-9]\d?(?:\.\d{1,2}){0,3})\.?\s+(?=\p{L})/u.exec(text.trim())?.[1];
  const title = (h: HeadingBlock) => h.navLabel || blockText(h);

  // A section title and its first subtitle can look like two short verse lines.
  // Require an independently recognised second sibling in the same section.
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b?.kind !== "verse" || b.rows.length !== 2 || b.lines?.length !== 2) continue;
    const n = number(inlinesText(b.rows[0] ?? []));
    if (!n || number(inlinesText(b.rows[1] ?? [])) !== `${n}.1`) continue;
    const next = blocks.slice(i + 1).find((h) => h.kind === "heading");
    if (!next || number(title(next)) !== `${n}.2`) continue;
    const pair = b.rows.map((content, j) =>
      promote(
        {
          kind: "paragraph",
          id: j ? `${b.id}-sub` : b.id,
          content,
          pageIndex: b.pageIndex,
          box: b.lines?.[j]?.box,
          lines: b.lines?.slice(j, j + 1),
        },
        Math.min(6, next.level + j),
        "pattern",
      ),
    );
    blocks.splice(i, 1, ...pair);
    fire("W-1630");
  }
  const active: HeadingBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b?.kind !== "heading") continue;
    const text = title(b);
    // Compact maths has no prose word and carries either indices,
    // a maths font or a horizontal sequence of isolated digits.
    const indexed = b.content.some((c) => c.kind === "text" && c.style?.sub);
    const words = b.lines?.some((l) =>
      l.runs.some((r) => !r.script && !r.style?.math && /\p{L}{3}/u.test(r.text)),
    );
    if (
      (b.align === "center" || indexed) &&
      b.source === "style" &&
      b.lines?.length === 1 &&
      (b.lines[0]?.size ?? Infinity) <= bodySize &&
      !words &&
      (/^\d(?:\s+\d)+\s+\p{L}$/u.test(text) ||
        indexed ||
        b.lines.some((l) => l.runs.some((r) => r.style?.math)))
    ) {
      blocks[i] = demote(b, undefined);
      fire("W-1630");
      continue;
    }
    const n = number(text);
    if (!n) {
      // A new peer closes the numbered section. Numbered figure and table
      // labels within it do not start a new section.
      if (!/^\p{L}+\s*\d+/u.test(text)) {
        const closed = active.findIndex((h) => h && h.level >= b.level);
        if (closed >= 0) active.length = closed;
      }
      continue;
    }
    const depth = n.split(".").length;
    active.length = depth - 1;
    const parent = active[depth - 2];
    if (
      parent &&
      number(title(parent)) === n.slice(0, n.lastIndexOf(".")) &&
      b.level !== Math.min(6, parent.level + 1)
    ) {
      const was = b.level;
      b.level = Math.min(6, parent.level + 1);
      // W-2038: the heads that stood under it go down with it, or they would stand above it.
      for (let j = i + 1; b.level > was && j < blocks.length; j++) {
        const h = blocks[j] as Block;
        if (h.kind !== "heading") continue;
        const m = number(title(h));
        // A later number that is not its own ("5.2", "6." after "5.1") starts another section.
        const next = m && !m.startsWith(`${n}.`) && laterNumber(m, n);
        if (h.level <= was || next) break;
        h.level = Math.min(6, h.level + b.level - was);
      }
      fire("W-1630");
    }
    active.push(b);
  }
  // An inset sequence of unnumbered titles in its own face between
  // matching section headings. Same size and weight can hide the change.
  const face = (h: HeadingBlock) => h.lines?.[0]?.runs[0]?.font;
  const main = blocks.filter((h): h is HeadingBlock => h.kind === "heading" && h.level === 1);
  if (main.some((h) => h.source !== "style" || number(title(h)))) return;
  for (let i = 1; i < main.length - 2; i++) {
    const parent = main[i - 1] as HeadingBlock;
    const child = main[i] as HeadingBlock;
    const f = face(child);
    if (!f || !face(parent) || f === face(parent) || !child.lines?.[0]?.runs[0]?.style?.bold)
      continue;
    let j = i + 1;
    while (j < main.length && face(main[j] as HeadingBlock) === f) j++;
    if (j - i < 2 || j === main.length || face(main[j] as HeadingBlock) !== face(parent)) continue;
    if (
      main.filter((h) => face(h) === f).length !== j - i ||
      main.filter((h) => face(h) === face(parent)).length <= j - i
    )
      continue;
    for (const h of main.slice(i, j)) h.level = 2;
    fire("W-1630", j - i);
    i = j - 1;
  }
}

function headingNav(blocks: Block[]): FlatNav[] {
  let order = 0;
  return blocks.flatMap((b) =>
    b.kind === "heading"
      ? [{ label: b.navLabel || blockText(b), target: b.id, depth: b.level, order: order++ }]
      : [],
  );
}

// ---------------------------------------------------------------------------------------------
// W-57: chapter starts

function markChapters(
  blocks: Block[],
  source: HeadingsResult["source"],
  nav: FlatNav[],
  shortPages: ReadonlySet<number> | undefined,
  original: Block[],
  inText: ReadonlySet<string>,
  fire: Fire,
): string[] {
  const starts = new Set<string>();
  const headings = blocks.filter((b): b is HeadingBlock => b.kind === "heading");
  if (source === "outline") {
    // Every outline entry at depth 1 or 2 (as levels: wrappers that matched no heading do not
    // count, see applyOutline), and every heading at those levels.
    for (const h of headings) if (h.level <= 2 && !inText.has(h.id)) starts.add(h.id);
    const levelOf = new Map(headings.map((h) => [h.id, h.level]));
    for (const e of nav)
      if (!levelOf.has(e.target) && e.depth <= 2 && !e.titlePage) starts.add(e.target);
  } else if (headings.length > 0) {
    const own = headings.filter((h) => h.level === 1 || !inText.has(h.id));
    const count = (l: number) => own.filter((h) => h.level === l).length;
    const chapterLevel = count(1) < MIN_CHAPTERS && count(2) >= MIN_CHAPTERS ? 2 : 1;
    for (const h of own) if (h.level <= chapterLevel) starts.add(h.id);
  } else if (shortPages) {
    // Last resort: a short-page break followed by a heading candidate.
    const wasCandidate = new Set(original.filter((b) => b.kind === "heading").map((b) => b.id));
    let prevPage = -1;
    for (const b of blocks) {
      if (b.pageIndex !== prevPage && shortPages.has(prevPage) && wasCandidate.has(b.id)) {
        starts.add(b.id);
      }
      prevPage = b.pageIndex;
    }
  }
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "heading" && starts.has(b.id) && !b.chapterStart)
      blocks[i] = { ...b, chapterStart: true };
  }
  fire("W-57", starts.size);
  return blocks.filter((b) => starts.has(b.id)).map((b) => b.id);
}

// ---------------------------------------------------------------------------------------------
// W-101: nesting

/**
 * W-1447 (new in WP-DW): a nav entry one level below NAV_MAX_DEPTH stays when its label opens
 * with a section number of three or more parts ("C.3.1.", "2.4.1"): a paper's numbered
 * subsubsections, which its own contents lists, are found by their numbers. Unnumbered heads
 * at that depth (run-in heads, a fourth style) stay out.
 */
export function deepSectionEntry(label: string): boolean {
  return /^\s*(?:\p{Lu}|\d{1,2})(?:\.\d{1,2}){2,3}\.?\s+\S/u.test(label);
}

function buildNav(flat: FlatNav[], blocks: Block[], warnings: string[]): NavEntry[] {
  const ids = new Set(blocks.map((b) => b.id));
  const roots: NavEntry[] = [];
  const stack: NavEntry[] = [];
  let unnamed = 0;
  let dropped = 0;
  for (const e of flat) {
    if (!ids.has(e.target)) continue;
    // Levels never skip; an entry deeper than its parent + 1 moves up.
    while (stack.length > 0 && (stack.at(-1) as NavEntry).level >= e.depth) stack.pop();
    const level = stack.length + 1;
    if (level > NAV_MAX_DEPTH && !(level === NAV_MAX_DEPTH + 1 && deepSectionEntry(e.label))) {
      dropped++;
      continue;
    }
    const label = e.label.trim() || `Section ${++unnamed}`;
    const node: NavEntry = { label, target: e.target, level, children: [] };
    (stack.at(-1)?.children ?? roots).push(node);
    // Keep the outline depth on the stack so that siblings compare correctly.
    stack.push({ ...node, level: e.depth, children: node.children });
  }
  if (dropped > 0)
    warnings.push(
      `nav-depth: ${dropped} entries deeper than ${NAV_MAX_DEPTH} levels left out of the nav.`,
    );
  return roots;
}

/**
 * W-882 (WP-AR): a paragraph set wholly in a bold face other than the body's keeps its bold
 * look. S11 marks bold only where it differs from its paragraph (a wholly bold heading carries
 * no <b>), so a wholly bold paragraph left as text (an index's letter heads between its
 * entries, a bold lead-in line) came out in plain type. It is written as bold text, out of
 * the nav (W-901: class "bold", and only within HEADING_MAX_LINES and HEADING_MAX_WORDS).
 */
export function keepBoldLook(
  blocks: Block[],
  stats: { bodyFont?: string },
): { blocks: Block[]; count: number } {
  let count = 0;
  const out = blocks.map((b) => {
    if (b.kind !== "paragraph" || b.className || b.role || b.dropcap) return b;
    const runs = (b.lines ?? [])
      .flatMap((l) => l.runs)
      .filter((r) => /\p{L}/u.test(r.text) && !r.script);
    if (!runs.length || !runs.every((r) => r.style.bold && r.font !== stats.bodyFont)) return b;
    // W-901 (WP-AS): only within a heading's length; a long paragraph set wholly bold (a
    // standfirst, a summary box) reads heavy in bold on a small screen, and stays plain.
    const words = inlinesText(b.content)
      .split(/\s+/u)
      .filter((w) => /\p{L}/u.test(w)).length;
    if ((b.lines?.length ?? 0) > HEADING_MAX_LINES || words > HEADING_MAX_WORDS) return b;
    count++;
    return { ...b, className: "bold" as const };
  });
  return { blocks: out, count };
}

/**
 * W-883 (WP-AR): a heading that is only a number ("7", "IV.") takes as its title the display
 * text set beside it, on its baseline and to its right, in its size (within SAME_SIZE_TOL), on
 * its page: a chapter number hung in the margin with its title in the text column. S6 may read
 * the title column as a block of its own (a heading, a paragraph, or a side box S10 placed
 * after the first paragraph), so the number stood alone and the title sat out of the nav.
 */
function besideTitles(blocks: Block[], fire: Fire) {
  const bare = (t: string) => /^(?:\d{1,3}|[IVXLCDM]+)[.:]?$/u.test(t);
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i] as Block;
    if (a.kind !== "heading" || a.label || a.lines?.length !== 1) continue;
    if (!bare(inlinesText(a.content).trim())) continue;
    const al = a.lines[0] as Line;
    let found = -1;
    let content: Inline[] | undefined;
    let lines: Line[] | undefined;
    for (let j = 0; j < blocks.length; j++) {
      const c = blocks[j] as Block;
      if (j === i || c.pageIndex !== a.pageIndex) continue;
      const inner = c.kind === "aside" && c.blocks.length === 1 ? (c.blocks[0] as Block) : c;
      if (inner.kind !== "heading" && inner.kind !== "paragraph") continue;
      if (inner.kind === "heading" && inner.label) continue;
      if (inner.kind === "paragraph" && inner.className) continue;
      const first = inner.lines?.[0];
      if (!first) continue;
      if (Math.abs(first.baseline - al.baseline) > SAME_SIZE_TOL * al.size) continue;
      if (Math.abs(first.size - al.size) > SAME_SIZE_TOL * al.size) continue;
      if (first.box.x <= al.box.x + al.box.width) continue;
      if (!/\p{L}/u.test(inlinesText(inner.content))) continue;
      found = j;
      content = inner.content;
      lines = inner.lines;
      break;
    }
    if (found < 0 || !content || !lines) continue;
    const title = inlinesText(content).replace(/\s+/g, " ").trim();
    blocks[i] = {
      ...a,
      label: a.content,
      content,
      lines: [...a.lines, ...lines],
      navLabel: labelled(inlinesText(a.content).trim(), title),
    };
    blocks.splice(found, 1);
    if (found < i) i--;
    fire("W-883");
  }
}

/**
 * W-886 (WP-AR): a display line whose word spaces are lost is read back into words from the
 * book's own vocabulary. Two shapes: tracked so wide that the extractor gave one space between
 * every pair of letters ("I L P R O B L E M A S O V R A", word spaces no wider than the rest;
 * pieces of two or three letters count as letters, kerned pairs "ATO"), or closed up into one
 * long word of capitals no text of the book uses ("ILPRINCIPIODELMASSIMO"). The letters are cut
 * into the fewest words the book's text uses elsewhere (ties: the more common words); a line
 * no such cut covers stays as it was. Headings and one-line paragraphs (candidates S14 may
 * still promote) are read.
 */
export function respaceHeadings(blocks: Block[], fire: Fire): void {
  const counts = new Map<string, number>();
  for (const b of blocks) {
    if (b.kind !== "paragraph" && b.kind !== "heading") continue;
    for (const w of inlinesText(b.content)
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [])
      counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const known = (w: string) => ([...w].length >= 2 || /^[aeiouy]$/u.test(w)) && counts.has(w);
  const tracked = (t: string) => {
    const tokens = t.trim().split(/\s+/);
    if (tokens.length < SPACED_MIN_LETTERS) return false;
    const single = tokens.filter((x) => /^\p{L}$/u.test(x)).length;
    const piece = (x: string) => /^\p{L}{1,3}[.,:;!?–—-]?$/u.test(x) || /^[–—-]$/u.test(x);
    return tokens.every(piece) && single >= 0.75 * tokens.length;
  };
  const closed = (t: string) => {
    const w = t.trim();
    return (
      /^\p{Lu}+$/u.test(w) &&
      [...w].length >= CLOSED_MIN_LETTERS &&
      (counts.get(w.toLowerCase()) ?? 0) <= 1
    );
  };
  for (const b of blocks) {
    if (b.kind !== "heading" && b.kind !== "paragraph") continue;
    if (b.kind === "paragraph" && (b.lines?.length ?? 0) !== 1) continue;
    const text = inlinesText(b.content).trim();
    if (!tracked(text) && !closed(text)) continue;
    const chars = [...text.replace(/\s+/g, "")];
    const plain = chars.map((c) => c.toLowerCase());
    const n = plain.length;
    // best[i]: the cost of the cheapest cut of letters [0, i) (a word costs 1, less a little
    // for a common one); from[i]: where its last word starts (-2: a punctuation mark).
    const best: number[] = new Array(n + 1).fill(Number.POSITIVE_INFINITY);
    const from: number[] = new Array(n + 1).fill(-1);
    best[0] = 0;
    for (let i = 0; i < n; i++) {
      const at = best[i] as number;
      if (!Number.isFinite(at)) continue;
      if (!/\p{L}/u.test(plain[i] as string)) {
        if (at < (best[i + 1] as number)) {
          best[i + 1] = at;
          from[i + 1] = -2;
        }
        continue;
      }
      for (let j = i + 1; j <= n && j - i <= RESPACE_MAX_WORD; j++) {
        if (!/\p{L}/u.test(plain[j - 1] as string)) break;
        const w = plain.slice(i, j).join("");
        if (!known(w)) continue;
        const cost = at + 1 - 0.01 * Math.log1p(counts.get(w) ?? 0);
        if (cost < (best[j] as number)) {
          best[j] = cost;
          from[j] = i;
        }
      }
    }
    if (!Number.isFinite(best[n] as number)) continue;
    const words: string[] = [];
    let tail = "";
    for (let i = n; i > 0; ) {
      if (from[i] === -2) {
        tail = (chars[i - 1] as string) + tail;
        i--;
        continue;
      }
      const start = from[i] as number;
      words.unshift(chars.slice(start, i).join("") + tail);
      tail = "";
      i = start;
    }
    if (words.length < 2) continue;
    // A hyphen or dash between names closes up ("ALEXANDROV-BAKELMAN-PUCCI").
    const joined = words.join(" ").replace(/([-–—]) (?=\p{L})/gu, "$1");
    b.content = [{ kind: "text", text: joined }];
    if (b.kind === "heading") b.navLabel = joined;
    fire("W-886");
  }
}
/** W-886: the fewest letters a tracked line needs to be read back. */
const SPACED_MIN_LETTERS = 6;
/** W-886: the fewest capitals of a closed-up line (longer than nearly every word). */
const CLOSED_MIN_LETTERS = 20;
/** W-886: the longest word looked up, in letters. */
const RESPACE_MAX_WORD = 30;
