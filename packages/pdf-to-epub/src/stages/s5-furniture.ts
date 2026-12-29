import { sceneImage } from "./parallel-text.ts";
// S5 Page furniture (W-17…W-22, with the page-number mapping W-104 needs). Whole book: what
// repeats at the top and bottom of pages (running heads, page numbers), repeated images and
// watermarks. Lines are tagged one by one, never cut by a band (W-20).

import {
  CAPTION_MAX_GAP_LP,
  COLUMN_MIN_GUTTER_EM,
  COLUMN_MIN_ROWS,
  COLUMN_NARROW_GUTTER_EM,
  DISPLAY_TYPE_RATIO,
  FURNITURE_GAP_LP,
  FURNITURE_SCAN_LINES,
  GUTTER_MIN_EM,
  HEADING_MAX_LINES,
  HEADING_MAX_WORDS,
  HEADING_SIZE_RATIO,
  LINE_STEP_TOL,
  PAGENUM_MIN_FRACTION,
  PAGENUM_MIN_PAGES,
  REPEAT_IMAGE_MIN_FRACTION,
  REPEAT_IMAGE_POS_TOL,
  RUNNING_HEAD_MAX_WORDS,
  RUNNING_HEAD_MIN_REPEAT,
  RUNNING_HEAD_MIN_WINDOW,
  SAME_LEFT_TOL,
  SAME_SIZE_TOL,
  WATERMARK_MIN_FRACTION,
} from "../constants.ts";
import type {
  FurnitureKind,
  FurnitureResult,
  Line,
  LineRun,
  PageLayout,
  PageLines,
  PageNumbering,
  RawImage,
} from "../types.ts";
import { ADDRESS, CREDIT_SHAPE } from "./credit-text.ts";
import { lineText } from "./s2-characters.ts";
import { CAPTION_START, FIGURE_MIN_EM, KIND_OF_CAPTION } from "./s16-floats.ts";
import { letterScript } from "./s16-language.ts";
import { LEDGER_EDGE_SHARE } from "./s19-ledger.ts";
import { CJK_CHAR, UNSPACED_WORD_CHARS } from "./scripts.ts";

/** W-125: one token of letters and digits with no word of three letters in a row. */
const STAMP_TOKEN = /^(?!.*\p{L}{3})[\p{L}\d]{8,}$/u;

export interface FurnitureOptions {
  /** pdf.js page labels, one per page (W-18). */
  pageLabels?: string[];
  /** Book title and author, as the PDF or the caller gives them (W-19). */
  title?: string;
  author?: string;
  /** Every outline entry's title (W-19). */
  outlineTitles?: string[];
  /** Outline entries with the page they point at (W-19: the heading an entry names). */
  outlineTargets?: Array<{ title: string; pageIndex: number }>;
}

/** W-2206: a page of pictures has at most this many lines beside its credit (a title). */
const ALBUM_MAX_LINES = 2;
/** W-2206: …and a picture of at least this share of its width. */
const ALBUM_PICTURE_SHARE = 0.25;

/**
 * W-2206: the credit under the pictures of an album ("Photos: the authors"), printed again on each
 * of its pages: no running line, for it stands on pages of pictures only. Its first printing.
 */
function firstCredits(pages: PageLines[]): Set<Line> {
  const printed = new Map<string, Array<{ page: PageLines; line: Line }>>();
  for (const page of pages)
    for (const line of page.lines) {
      const text = line.text.trim();
      if (line.furniture || !CREDIT_SHAPE.test(text) || ADDRESS.test(text)) continue;
      printed.set(text, [...(printed.get(text) ?? []), { page, line }]);
    }
  const album = ({ page, line }: { page: PageLines; line: Line }) =>
    page.images.some(
      ({ box, mask }) =>
        !mask &&
        box.width >= ALBUM_PICTURE_SHARE * page.width &&
        box.y + box.height <= line.baseline,
    ) &&
    page.lines.filter((l) => l !== line && !l.furniture && /\p{L}/u.test(l.text)).length <=
      ALBUM_MAX_LINES;
  const first = new Set<Line>();
  for (const all of printed.values())
    if (all[0] && all.length > 1 && all.every(album)) first.add(all[0].line);
  return first;
}

/** W-403: words a piece needs before a closing full stop makes it a sentence. */
const NOTE_MIN_WORDS = 6;
/** W-2095: a run of characters of one of the scripts written without spaces between words. */
const UNSPACED_RUN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+|[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]+/gu;
/** W-2095: characters to a word in Chinese and Japanese. */
const CJK_WORD_CHARS = 2;
/** W-22: pieces whose baselines are this × their size apart, or less, stand on one row. */
const SAME_ROW_EM = 0.3;
/** W-1883: numbers under one another, or more, are a column of a list. */
const NUMBER_COLUMN_MIN = 3;
/** W-1883: and the next of them stands at most this × the size above or below. */
const NUMBER_STEP_MAX_EM = 6;
/** Our reading of "differs from the body in size" (W-17): more than this share apart. */
/** A running head in the same place, size and font as confirmed ones (our W-19 extension). */
const SLOT_BASELINE_TOL = 1;
/** Body tops and bottoms within this many points count as the same (W-17 mode). */
const BODY_EDGE_TOL = 2;
/** Pages with fewer rows say little about the usual body top and bottom. */
const BODY_EDGE_MIN_ROWS = 5;
/** W-05 (changed in WP-K): a boxed Artifact block kept as text is at least this share of B. */
const ARTIFACT_KEEP_MIN_SIZE = 0.8;
/** W-05 (changed in WP-K): the page's outer share, top and bottom, where Artifacts stay out. */
export const ARTIFACT_EDGE_SHARE = 0.1;
/** W-200: a one-page Artifact line at the edge with this many words is held, not dropped (the
 * drop audit's bar for one-off furniture, DROP_UNIQUE_MIN_WORDS: a phrase, not a label). */
const ONE_OFF_MIN_WORDS = 3;
/** W-19 (changed in WP-K): a line this many of its sizes over the next one wraps into it. */
const HEAD_WRAP_GAP = 1.5;
/** W-1760: copies of a mark this many points apart in height (half a small line) are level. */
const MARK_HEIGHT_TOL = 4;
/** W-1773: folios of a sequence before one's place on the page is judged by the others'. */
const FOLIO_PLACE_MIN = 4;
/** W-1773: folios this many of their sizes apart in height do not stand level. */
const FOLIO_PLACE_LINES = 3;
/** W-05 (WP-K2): an Artifact stack with fewer words with letters is a label, not a sentence. */
const ARTIFACT_SENTENCE_MIN_WORDS = 4;
/** W-05 (WP-K2): a stack this many words long reads as prose with no full stop. */
const ARTIFACT_SENTENCE_LONG_WORDS = 7;
/** W-2340: a block of Artifact lines at the page's edge is a letterhead's up to this many lines. */
const LETTERHEAD_MAX_LINES = 12;
/** W-2340: rules of one extent that make a table, and numbers in a list's column, at least. */
const TABLE_RULES = 4;
/** W-2340: a label stands at most this far from its drawing, in body sizes. */
const LABEL_GAP_EM = 2;
/** W-160 (WP-K2): fewer numbers down a margin than this are no line numbering. */
const LINE_NUMBER_MIN_RUN = 5;
/** W-160 (WP-K2): the most a margin line number rises from one to the next (every fifth line). */
const LINE_NUMBER_MAX_STEP = 5;
/** W-160 (WP-K2): the share of a column's numbers that sit on a text line's baseline. */
const LINE_NUMBER_ON_TEXT = 0.8;
/** W-160 (WP-K2): a margin line number stands this many ems clear of the text block. */
const LINE_NUMBER_GAP_EM = 0.5;

interface Row {
  lines: Line[];
  top: number;
  bottom: number;
  baseline: number;
  size: number;
  style: string;
}

interface Candidate {
  line: Line;
  page: number;
  edge: "top" | "bottom" | "side";
  /** W-1840: a bare number on a note's row: a page number (W-18) or the note's, never a head. */
  noteRow?: boolean;
}

export function detectFurniture(
  input: PageLines[],
  options: FurnitureOptions = {},
): FurnitureResult {
  const rules: Record<string, number> = {};
  const fire = (rule: string) => {
    rules[rule] = (rules[rule] ?? 0) + 1;
  };
  // Copy the lines so tagging never touches the caller's pages.
  const pages = input.map((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l })) }));
  const tag = (line: Line, kind: FurnitureKind, rule: string) => {
    if (line.furniture) return;
    line.furniture = kind;
    line.furnitureRule = rule;
    fire(rule);
  };
  const giveBack = (line: Line, rule: string) => {
    const was = line.furnitureRule;
    if (was) rules[was] = (rules[was] ?? 1) - 1;
    if (was && !rules[was]) delete rules[was];
    delete line.furniture;
    delete line.furnitureRule;
    fire(rule);
  };

  // W-05/W-20: Artifact content is furniture outright.
  // (Changed in WP-J) except lines the producer marked as Artifact though they are set as the
  // body's prose (a boxed example, or a newsletter's every continued page, marked Artifact):
  // at the book's body size, printed on no other page, and either longer than any running head
  // (W-18) or stacked at the book's line pitch, in one column, more lines deep than furniture
  // ever is (FURNITURE_SCAN_LINES rows at a page edge, W-17). W-17…W-22 still test them.
  const shape = bookShape(pages);
  const isArtifact = (l: Line) => l.runs.length > 0 && l.runs.every((r) => r.artifact);
  const pagesOf = new Map<string, Set<number>>();
  for (const page of pages)
    for (const l of page.lines.filter(isArtifact)) {
      const key = normaliseHead(l.text);
      pagesOf.set(key, (pagesOf.get(key) ?? new Set<number>()).add(page.index));
    }
  const bodyLike = (l: Line) =>
    shape.size > 0 &&
    Math.abs(l.size - shape.size) <= SAME_SIZE_TOL * shape.size &&
    (pagesOf.get(normaliseHead(l.text))?.size ?? 0) <= 1;
  // (Changed in WP-K) also a block of Artifact lines in another size (a boxed summary, a
  // pull-out list in larger type): printed on no other page, at least ARTIFACT_KEEP_MIN_SIZE of
  // the body size, inside the page's middle (not the outer ARTIFACT_EDGE_SHARE at the top or
  // bottom, where letterheads and running heads sit), and stacked deeper than furniture ever
  // is. When in doubt, keep: a stray Artifact line is better than a lost paragraph.
  const boxed = (l: Line, page: PageLines) =>
    shape.size > 0 &&
    !bodyLike(l) &&
    l.size >= ARTIFACT_KEEP_MIN_SIZE * shape.size &&
    (pagesOf.get(normaliseHead(l.text))?.size ?? 0) <= 1 &&
    l.box.y >= ARTIFACT_EDGE_SHARE * page.height &&
    l.box.y + l.box.height <= (1 - ARTIFACT_EDGE_SHARE) * page.height;
  // W-191: printed on fewer pages than a running head repeats on, and on under half the pages.
  const pagesWithText = pages.filter((p) => p.lines.length > 0).length;
  const rare = (n: number) =>
    n <= 1 || (n < RUNNING_HEAD_MIN_REPEAT && n < WATERMARK_MIN_FRACTION * pagesWithText);
  const artifactLines = pages.flatMap((page) =>
    page.lines.filter(isArtifact).map((line) => ({ line, index: page.index })),
  );
  for (const page of pages) {
    const art = page.lines.filter(isArtifact);
    const prose = artifactProse(art.filter(bodyLike), shape.pitch);
    // (Changed in WP-K) the first page's display type (at least DISPLAY_TYPE_RATIO × B, printed
    // on no other page) is its title, Artifact or not: a cover set wholly as Artifact lost it.
    // (Changed in WP-K, second pass) so is any page's display type inside the page's middle
    // (a section's heading, "List of figures", set as Artifact with its decoration): not the
    // outer ARTIFACT_EDGE_SHARE, and with letters (a chart's big figures are its picture's).
    const first = page.index === pages[0]?.index;
    for (const l of art)
      if (
        shape.size > 0 &&
        l.size >= DISPLAY_TYPE_RATIO * shape.size &&
        (pagesOf.get(normaliseHead(l.text))?.size ?? 0) <= 1 &&
        (first ||
          ((l.text.match(/\p{L}/gu)?.length ?? 0) >= 2 &&
            l.box.y >= ARTIFACT_EDGE_SHARE * page.height &&
            l.box.y + l.box.height <= (1 - ARTIFACT_EDGE_SHARE) * page.height))
      )
        prose.add(l);
    const other = art.filter((l) => boxed(l, page));
    if (other.length) {
      const size = Math.max(...other.map((l) => l.size));
      for (const l of artifactProse(other, (shape.pitch * size) / shape.size, true)) prose.add(l);
    }
    // (Changed in WP-K2) a short stack of Artifact lines inside the page's middle that reads as
    // a sentence (an infographic's statement, a pull-out line in larger type): see
    // artifactSentences. A line that carries such a stack, or a kept one, on past the middle
    // band (its last line) goes with it. They stay furniture through S16's float search (a
    // chart's title is its picture's), which gives back the ones no picture took.
    const sentences = new Set(artifactSentences(art, prose, page, shape, pagesOf));
    // W-191 (new in WP-R): an Artifact line set at the body's size or larger, with two letters
    // or digits, inside the page's middle and printed on fewer pages than a running head
    // repeats on (a section heading, a box's title, a diagram's figures) is held the same way:
    // a picture that takes it keeps it, and S16 gives back the ones no picture took. Smaller
    // type (tick labels, notes) stays furniture.
    const held = (l: Line) =>
      shape.size > 0 &&
      l.size >= (1 - SAME_SIZE_TOL) * shape.size &&
      (l.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2 &&
      rare(pagesOf.get(normaliseHead(l.text))?.size ?? 0) &&
      l.box.y >= ARTIFACT_EDGE_SHARE * page.height &&
      l.box.y + l.box.height <= (1 - ARTIFACT_EDGE_SHARE) * page.height;
    // W-200 (new in WP-C): an Artifact line at the page's top or bottom edge (the outer
    // ARTIFACT_EDGE_SHARE) that is printed on this page only and holds ONE_OFF_MIN_WORDS words
    // (a repository stamp "Published in final edited form as: <citation>", a first page's
    // licence footer) is held too: furniture repeats, and a line printed once carries
    // information. A picture that takes it keeps it; otherwise S16 gives it back as text.
    // W-310 (new in WP-M): and so is such a line anywhere on the page, in any size (a footnote,
    // a chart's "Source: …" note, set as Artifact in small type), printed on fewer pages than a
    // running head repeats on: only what repeats is furniture. The lines it runs on into, in
    // its stack (a note's second line, "Civic Space"), go with it.
    const atEdge = (l: Line) =>
      l.box.y < ARTIFACT_EDGE_SHARE * page.height ||
      l.box.y + l.box.height > (1 - ARTIFACT_EDGE_SHARE) * page.height;
    const printedPages = (l: Line) => pagesOf.get(normaliseHead(l.text))?.size ?? 0;
    const oneOff = (l: Line) =>
      (atEdge(l) ? printedPages(l) <= 1 : rare(printedPages(l))) &&
      (l.text.match(/\p{L}{2,}/gu)?.length ?? 0) >= ONE_OFF_MIN_WORDS;
    const once = new Set(art.filter((l) => !prose.has(l) && oneOff(l)));
    if (once.size && shape.size > 0 && shape.pitch > 0) {
      const bySize = new Map<number, Line[]>();
      for (const l of art)
        if (!prose.has(l) && /\p{L}/u.test(l.text) && rare(printedPages(l))) {
          const k = Math.round(l.size * 2) / 2;
          bySize.set(k, [...(bySize.get(k) ?? []), l]);
        }
      for (const [size, lines] of bySize)
        for (const stack of artifactStacks(lines, (shape.pitch * size) / shape.size))
          if (stack.some((l) => once.has(l))) for (const l of stack) once.add(l);
    }
    // W-2353: the last words of a paragraph go with it, though a label elsewhere reads the same.
    const stays = (l: Line) => prose.has(l) || sentences.has(l) || held(l) || once.has(l);
    for (const l of art) {
      if (stays(l)) continue;
      const above = art.find((o) => endsSentenceOf(l, o) && stays(o));
      if (above) (prose.has(above) ? prose : once).add(l);
      if (above) fire("W-2353");
    }
    // W-2340: small figures, cells and formulas inside the page's middle, which do not repeat.
    const keeps = (l: Line) => prose.has(l) || sentences.has(l) || held(l) || once.has(l);
    const others = new Set(art.filter(keeps));
    const content = artifactContent(art, others, page, artifactLines, rare, shape);
    for (const l of content.text) prose.add(l);
    // A held line on the row of such a cell is a cell of the same table.
    const sameRow = (l: Line) =>
      content.text.some((o) => Math.abs(o.baseline - l.baseline) <= 0.3 * o.size);
    for (const l of art) if (others.has(l) && !prose.has(l) && sameRow(l)) prose.add(l);
    if (content.text.length || content.labels.size) fire("W-2340");
    for (const line of art)
      if (!prose.has(line)) {
        tag(line, "artifact", "W-05");
        if (sentences.has(line) || held(line) || once.has(line) || content.labels.has(line))
          line.artifactSentence = true;
      }
  }

  for (const line of artifactFeet(pages)) {
    delete line.artifactSentence;
    fire("W-2267");
  }

  // W-160 (new in WP-K2): line numbers printed down a margin beside the text (a manuscript's
  // or a preprint's 1, 2, 3 … on every line).
  for (const page of pages)
    for (const line of marginLineNumbers(page, shape.size)) tag(line, "line-number", "W-160");

  for (const line of typedRules(pages)) tag(line, "running-head", "W-1913");
  const loose: Line[][] = [];
  const candidates = findCandidates(pages, loose, options.pageLabels);

  // W-18: page numbers, by a constant offset between the printed number and the page index.
  // (Changed in WP-K) A folio is never display type: a cover's "Key stage 2" in 50 pt counted
  // as page 1's number.
  const display = (l: Line) => shape.size > 0 && l.size >= DISPLAY_TYPE_RATIO * shape.size;
  // W-18: a row of numbered labels can follow a regular page offset.
  // Check the original marker before pageNumbers strips punctuation.
  const itemNumber = (l: Line) => l.text.trim().match(/^#(\d+)\s+\p{L}/u)?.[1];
  const inventory = (c: Candidate) => {
    const n = itemNumber(c.line);
    if (!n) return false;
    return pages[c.page]?.lines.some((l) => {
      if (l.row !== c.line.row || l === c.line) return false;
      const other = itemNumber(l);
      return other !== undefined && other !== n;
    });
  };
  const sections = listedSections(pages, candidates, shape.size, options.pageLabels);
  const numbers = pageNumbers(
    [...candidates, ...sideFolios(pages, shape.size), ...edgeFolios(pages, candidates)].filter(
      (c) => !display(c.line) && !inventory(c) && !sections.has(c.line),
    ),
    pages.length,
    options.pageLabels,
  );
  const printed = new Map<number, { text: string; roman: boolean; value: number; key: string }>();
  // W-1773: a word and a number that no other folio of the sequence stands level with ("Level 1"
  // under a cover's credits, page 1) is the page's own text, whose number agrees by chance.
  const folios = [...numbers.keys()];
  const heightOf = (l: Line) => pages[l.pageIndex]?.height ?? 0;
  const ownText = (line: Line) =>
    folios.length >= FOLIO_PLACE_MIN &&
    /\p{L}{3,}/u.test(line.text) &&
    !folios.some(
      (o) =>
        o.pageIndex !== line.pageIndex &&
        Math.min(
          Math.abs(o.baseline - line.baseline),
          Math.abs(o.baseline - line.baseline - heightOf(o) + heightOf(line)),
        ) <=
          FOLIO_PLACE_LINES * line.size,
    );
  for (const line of folios.filter(ownText)) {
    numbers.delete(line);
    fire("W-1773");
  }
  // W-1843: a label whose word also stands with numbers that do not count with the pages
  // ("Figure 2" on page 5, "Figure 3" on page 9) is a caption's, not a folio.
  const labels = labelLines(pages, numbers);
  for (const line of [...numbers.keys()]) {
    if (!labels.has(line)) continue;
    numbers.delete(line);
    fire("W-1843");
  }
  for (const [line, n] of numbers) {
    tag(line, "page-number", "W-18");
    if (!printed.has(line.pageIndex)) printed.set(line.pageIndex, n);
  }

  // W-19: running heads, by repetition within a window or by matching the title, author or an
  // outline entry.
  const known = new Set<string>();
  for (const text of [options.title, options.author, ...(options.outlineTitles ?? [])]) {
    if (!text) continue;
    known.add(normaliseHead(text));
    known.add(normaliseHead(stripEnumerator(text)));
  }
  known.delete("");
  // (Changed in WP-F round) The heading an outline entry points at is not a running head, though
  // it sits at the top of its page in the place of one and its text is an outline title ("1.0
  // Introduction" opening a report's every chapter): on the entry's page, a candidate row whose
  // text is the entry's title is kept, unless the page's body has that title too (a chapter's
  // running head over its heading).
  const headingRows = outlineHeadings(pages, candidates, options.outlineTargets ?? []);
  // W-19: a refrain can occupy the entire text column next to a picture.
  // Do not count it as evidence for a head or its slot.
  const refrain = (c: Candidate) => {
    const p = pages[c.page],
      l = c.line;
    if (!p || c.edge !== "top" || p.width <= p.height || !/[.!?。！？]$/u.test(l.text.trim()))
      return false;
    return (
      p.images.some(
        ({ box: b, mask }) =>
          !mask &&
          b.height >= p.height / 3 &&
          b.width >= p.width / 3 &&
          Math.abs(b.y - l.box.y) < l.size &&
          (l.box.x >= b.x + b.width || l.box.x + l.box.width <= b.x),
      ) && p.lines.every((o) => o === l || o.furniture || !/\p{L}/u.test(o.text))
    );
  };
  const albumCredits = firstCredits(pages);
  // W-2362: W-22 leaves the labels of a form alone as well.
  const formLabels = fieldLabels(pages, candidates);
  for (const _ of formLabels) fire("W-2362");
  const open = candidates.filter(
    (c) =>
      !c.line.furniture &&
      !c.noteRow &&
      !labels.has(c.line) &&
      wordCount(c.line.text) > 0 &&
      !headingRows.has(c.line) &&
      !albumCredits.has(c.line) &&
      !formLabels.has(c.line) &&
      !refrain(c),
  );
  const byText = new Map<string, number[]>();
  for (const c of open) {
    const key = repeatKey(c.line.text);
    if (!key) continue;
    const list = byText.get(key) ?? [];
    if (list.at(-1) !== c.page) list.push(c.page);
    byText.set(key, list);
  }
  // (Changed in WP-K) A running head is one line. A top-edge line that runs on into the line
  // just below it, in its size and font (within HEAD_WRAP_GAP of its size, overlapping it
  // across), is the first line of a heading or title that wraps: a slide deck's titles
  // ("Slide 4. Weekly positivity (%) of confirmed" over "cases by region") repeat their first
  // line and sit in one slot, and lost that line as running heads.
  const wraps = (c: Candidate) => {
    if (c.edge !== "top") return false;
    const l = c.line;
    const font = l.runs[0]?.font;
    return (pages[c.page]?.lines ?? []).some(
      (o) =>
        o !== l &&
        !o.furniture &&
        o.baseline > l.baseline &&
        o.baseline - l.baseline <= HEAD_WRAP_GAP * l.size &&
        Math.abs(o.size - l.size) <= SAME_SIZE_TOL * l.size &&
        o.runs[0]?.font === font &&
        Math.min(o.box.x + o.box.width, l.box.x + l.box.width) - Math.max(o.box.x, l.box.x) > 0,
    );
  };
  const heads: Candidate[] = [];
  for (const c of open) {
    if (wordCount(c.line.text) > RUNNING_HEAD_MAX_WORDS || wraps(c)) continue;
    const key = repeatKey(c.line.text);
    if (!key) continue;
    // (Changed in WP-K) A running head repeats: a line that matches the title or an outline
    // entry but is printed on one page only is that page's heading, not its head.
    const seen = byText.get(key) ?? [];
    if ((known.has(key) && seen.length >= 2) || repeatsInWindow(seen)) {
      tag(c.line, "running-head", "W-19");
      heads.push(c);
    }
  }
  // Our extension of W-19: a candidate in the same slot (edge, baseline, size and font) as
  // RUNNING_HEAD_MIN_REPEAT confirmed heads is one too. This catches heads that change with
  // every short section ("Title — Letter 2" on two pages only). (Changed in WP-K) A running
  // head repeats: a line printed on one page only is that page's text (a code line at the top
  // of a listing's page sits in the heads' slot), whatever slot it is in.
  // Pages counted over every candidate, the outline's heading rows too (a two-page chapter's
  // head repeats its heading).
  const printedOn = new Map<string, Set<number>>();
  for (const c of candidates) {
    const key = repeatKey(c.line.text);
    if (key) printedOn.set(key, (printedOn.get(key) ?? new Set<number>()).add(c.page));
  }
  const slots = new Map<string, number>();
  for (const h of heads) slots.set(slotKey(h), (slots.get(slotKey(h)) ?? 0) + 1);
  // W-887 (WP-AR): a line that repeats within the window itself (RUNNING_HEAD_MIN_REPEAT pages
  // in RUNNING_HEAD_MIN_WINDOW) needs no word limit in a confirmed slot: a chapter's long title
  // set as its running head ("No reino de Gaza: …, romance histórico moçambicano de …").
  const repeats = (c: Candidate) => repeatsInWindow(byText.get(repeatKey(c.line.text)) ?? []);
  for (const c of open) {
    if (c.line.furniture || wraps(c)) continue;
    if (wordCount(c.line.text) > RUNNING_HEAD_MAX_WORDS && !repeats(c)) continue;
    if ((printedOn.get(repeatKey(c.line.text))?.size ?? 0) < 2) continue;
    const near = [-SLOT_BASELINE_TOL, 0, SLOT_BASELINE_TOL].some(
      (d) => (slots.get(slotKey(c, d)) ?? 0) >= RUNNING_HEAD_MIN_REPEAT,
    );
    if (near) tag(c.line, "running-head", "W-19");
  }
  // W-2323: a line longer than a running head that stands at one height at the foot of most pages, in
  // smaller type than the text and clear of it ("Journal, Vol. 87, Article 3. Publication date: …"),
  // is the running foot. On a page with a deep bottom margin W-402 read it as the page's own text.
  const footPages = new Map<string, Set<number>>();
  const footKey = (c: Candidate, d = 0) =>
    `${repeatKey(c.line.text)}|${Math.round(c.line.baseline) + d}`;
  for (const c of open)
    if (c.edge === "bottom")
      footPages.set(footKey(c), (footPages.get(footKey(c)) ?? new Set<number>()).add(c.page));
  for (const c of open) {
    const l = c.line;
    if (l.furniture || c.edge !== "bottom" || !repeatKey(l.text)) continue;
    if (!(l.size < (1 - SAME_SIZE_TOL) * shape.size)) continue;
    const on = [-SLOT_BASELINE_TOL, 0, SLOT_BASELINE_TOL].reduce(
      (n, d) => n + (footPages.get(footKey(c, d))?.size ?? 0),
      0,
    );
    if (on < Math.max(RUNNING_HEAD_MIN_REPEAT, WATERMARK_MIN_FRACTION * pagesWithText)) continue;
    if (!inParagraph(l, pages[c.page]?.lines ?? [])) tag(l, "running-head", "W-2323");
  }
  // W-2084: the sign between two parts of a running head ("Journal 12 • Spring 2025") goes with
  // them: left alone, it was a break in the scene, inside a sentence that goes on overleaf.
  for (const c of candidates) {
    const l = c.line;
    if (l.furniture || l.text.trim().length > 1 || /[\p{L}\p{N}]/u.test(l.text)) continue;
    const beside = (o: Line, gap: number) =>
      o.furniture === "running-head" &&
      Math.abs(o.baseline - l.baseline) <= SLOT_BASELINE_TOL &&
      gap >= 0 &&
      gap <= 2 * l.size;
    const row = pages[c.page]?.lines ?? [];
    if (
      row.some((o) => beside(o, l.box.x - o.box.x - o.box.width)) &&
      row.some((o) => beside(o, o.box.x - l.box.x - l.box.width))
    )
      tag(l, "running-head", "W-2084");
  }
  // W-2087 (new in WP-HR): a line at the top edge that says the heading under it in smaller type
  // ("2.6 Operators" at 10 pt over "2.6 Operators" at 14) is that section's running head, though
  // the section fills one page only and the head prints once.
  for (const c of candidates) {
    if (c.line.furniture || c.edge !== "top") continue;
    if (wordCount(c.line.text) > RUNNING_HEAD_MAX_WORDS && !repeats(c)) continue;
    if (saidBelow(c.line, pages[c.page]?.lines ?? [])) tag(c.line, "running-head", "W-2087");
  }
  // W-887: a running head set over two lines: a top-edge line that repeats within the window
  // and wraps into a running head just below it (its size and font, HEAD_WRAP_GAP) is that
  // head's first line.
  for (const c of open) {
    if (c.line.furniture || c.edge !== "top" || !repeats(c)) continue;
    const l = c.line;
    const font = l.runs[0]?.font;
    const below = (pages[c.page]?.lines ?? []).some(
      (o) =>
        o !== l &&
        o.furniture === "running-head" &&
        o.baseline > l.baseline &&
        o.baseline - l.baseline <= HEAD_WRAP_GAP * l.size &&
        Math.abs(o.size - l.size) <= SAME_SIZE_TOL * l.size &&
        o.runs[0]?.font === font,
    );
    if (below) tag(l, "running-head", "W-887");
  }
  // W-18 (changed in WP-R): a folio line, found on its own page with nothing to repeat
  // against (a one-page document, a page cut from a magazine): a row set apart at a page edge
  // (W-17), in a size other than the body's, of a bare number at one end and a short title
  // ("Journal Name, November 2013 ... 15"). Both pieces are furniture; left in, the title read
  // as the first line of the next column's paragraph.
  const rowsOnEdge = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const key = `${c.page}:${c.line.row}`;
    rowsOnEdge.set(key, [...(rowsOnEdge.get(key) ?? []), c]);
  }
  for (const row of rowsOnEdge.values()) {
    if (row.length < 2 || row.some((c) => c.line.furniture === "artifact")) continue;
    const pieces = row.map((c) => c.line).sort((a, b) => a.box.x - b.box.x);
    const ends = [pieces[0] as Line, pieces.at(-1) as Line];
    const folio = ends.find((l) => /^(\d{1,5}|[ivxlc]{1,6})$/i.test(l.text.trim()));
    if (!folio) continue;
    const rest = pieces.filter((l) => l !== folio);
    const size = Math.max(...pieces.map((l) => l.size));
    // Not a footnote ("⁷ https://…"): a folio is set in its line's size, a gutter away.
    const next = folio === ends[0] ? (pieces[1] as Line) : (pieces.at(-2) as Line);
    const gap =
      folio === ends[0]
        ? next.box.x - (folio.box.x + folio.box.width)
        : folio.box.x - (next.box.x + next.box.width);
    if (
      Math.abs(folio.size - next.size) > SAME_SIZE_TOL * next.size ||
      gap < COLUMN_MIN_GUTTER_EM * folio.size
    )
      continue;
    if (
      rest.some(
        (l) =>
          wordCount(l.text) > RUNNING_HEAD_MAX_WORDS || !/\p{L}/u.test(l.text) || noteLike(l.text),
      ) ||
      !(shape.size > 0 && shape.size - size > SAME_SIZE_TOL * shape.size)
    )
      continue;
    // W-311 (new in WP-M): beside a folio of the book's page-number sequence, the title is a
    // running head by its pattern (a section's head that changes every page, "OPTIONS :
    // Character protrusion"), though its text prints once; the rule says so to the drop ledger.
    const inSequence = folio.furniture === "page-number" && numbers.has(folio);
    tag(folio, "page-number", "W-18");
    for (const l of rest) tag(l, "running-head", inSequence ? "W-311" : "W-18");
  }

  // W-22: the same text anywhere on at least WATERMARK_MIN_FRACTION of the text pages.
  // (Changed in WP-E) A watermark is drawn once a page: text set at two or more places on most
  // of its pages is content repeated down the page (a rate table's "single" and "couple" rows).
  // A mark drawn twice at one place (overprinted) is one place.
  const textPages = pages.filter((p) => p.lines.length > 0).length;
  const anywhere = new Map<string, Map<number, Set<string>>>();
  for (const page of pages) {
    for (const line of page.lines) {
      const key = normaliseWatermark(line.text);
      if (!key) continue;
      const byPage = anywhere.get(key) ?? new Map<number, Set<string>>();
      const places = byPage.get(page.index) ?? new Set<string>();
      places.add(`${Math.round(line.box.x / 2)},${Math.round(line.baseline / 2)}`);
      byPage.set(page.index, places);
      anywhere.set(key, byPage);
    }
  }
  const watermarkMin = Math.max(RUNNING_HEAD_MIN_REPEAT, WATERMARK_MIN_FRACTION * textPages);
  const isWatermark = (key: string) => {
    const byPage = anywhere.get(key);
    if (!byPage || byPage.size < watermarkMin) return false;
    const repeated = [...byPage.values()].filter((s) => s.size > 1).length;
    return repeated <= byPage.size / 2;
  };
  // W-192 (new in WP-R): a watermark is drawn at one size; where its text is set at another size
  // (a title line that a running head repeats in small type) that line is not the mark.
  const sizesOf = new Map<string, number[]>();
  for (const page of pages)
    for (const line of page.lines) {
      const key = normaliseWatermark(line.text);
      if (key && isWatermark(key)) sizesOf.set(key, [...(sizesOf.get(key) ?? []), line.size]);
    }
  const markSizes = new Map<string, number>();
  const markSize = (key: string) => {
    const known = markSizes.get(key);
    if (known !== undefined) return known;
    const counts = new Map<number, number>();
    for (const s of sizesOf.get(key) ?? []) {
      const k = Math.round(s * 2) / 2;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let best = 0;
    let bestN = 0;
    for (const [s, n] of counts) if (n > bestN) [best, bestN] = [s, n];
    markSizes.set(key, best);
    return best;
  };
  // W-1760: judged once for a text, not once for each line that repeats it.
  const heights = new Map(pages.map((p) => [p.index, p.height]));
  const manyHeights = new Map<string, boolean>();
  const atManyHeights = (key: string) => {
    const known = manyHeights.get(key) ?? setAtManyHeights(anywhere.get(key), heights);
    manyHeights.set(key, known);
    return known;
  };
  // W-1842: a title's first line repeats while its next line changes from page to page.
  const titleStart = (line: Line, page: PageLines) =>
    line.size > (1 + SAME_SIZE_TOL) * shape.size &&
    page.lines.some(
      (o) =>
        o.baseline > line.baseline &&
        o.baseline - line.baseline <= HEAD_WRAP_GAP * line.size &&
        Math.abs(o.size - line.size) <= SAME_SIZE_TOL * line.size &&
        o.runs[0]?.font === line.runs[0]?.font &&
        o.box.x < line.box.x + line.box.width &&
        line.box.x < o.box.x + o.box.width &&
        wordCount(o.text) > 0 &&
        (anywhere.get(normaliseWatermark(o.text))?.size ?? 0) < watermarkMin,
    );
  for (const page of pages) {
    for (const line of page.lines) {
      const key = normaliseWatermark(line.text);
      if (
        key &&
        isWatermark(key) &&
        !albumCredits.has(line) &&
        !formLabels.has(line) &&
        !inTextRow(line, page.lines) &&
        !inTextFlow(line, page) &&
        !endsRepeatedText(line, page, (o) => isWatermark(normaliseWatermark(o.text))) &&
        !(inParagraph(line, page.lines) && atManyHeights(key)) &&
        !inNumberedRow(line, page.lines) &&
        !titleStart(line, page) &&
        // W-22: a numbered note can have the same wrapped ending on many pages.
        !page.lines.some(
          (prev) =>
            /^\s*\d+\s*\p{L}/u.test(prev.text) &&
            prev.runs[0]?.script === "sup" &&
            prev.baseline < line.baseline &&
            line.baseline - prev.baseline <= HEAD_WRAP_GAP * line.size &&
            Math.abs(prev.size - line.size) <= SAME_SIZE_TOL * line.size &&
            Math.abs(prev.box.x - line.box.x) <= SAME_SIZE_TOL * line.size &&
            prev.box.width > line.box.width &&
            /[:,;.]$/u.test(line.text.trim()),
        ) &&
        // (the sizes are counted to the half point)
        Math.abs(line.size - markSize(key)) <= SAME_SIZE_TOL * markSize(key) + 0.25
      ) {
        // W-2364: a small heading, though it stands on most pages.
        if (
          atManyHeights(key) &&
          headsText(line, page, (o) => isWatermark(normaliseWatermark(o.text)))
        ) {
          line.returned = true;
          fire("W-2364");
        } else tag(line, "watermark", "W-22");
      }
    }
  }

  // W-2363: the last lines of a paragraph at the page's foot whose first line is text after all (a
  // figure's note that comes with every figure of a series, at another height here and there).
  for (const c of candidates) {
    if (c.edge !== "bottom" || c.line.furnitureRule !== "W-19") continue;
    const stack = endOfParagraph(c.line, pages[c.page]?.lines ?? []);
    for (const l of stack ?? []) giveBack(l, "W-2363");
  }

  // W-125 (new in X4 round): a code-like token (letters and digits, no word, 8+ characters)
  // repeated down the page at one left edge, three or more times, is a stamp's hidden text (the
  // "a1111111111" column under a journal's update badge), not content.
  for (const page of pages) {
    const stacks = new Map<string, Line[]>();
    for (const line of page.lines) {
      const t = line.text.trim();
      if (line.furniture || !STAMP_TOKEN.test(t) || !/\p{L}/u.test(t) || !/\d/.test(t)) continue;
      const key = `${t}@${Math.round(line.box.x)}`;
      stacks.set(key, [...(stacks.get(key) ?? []), line]);
    }
    for (const list of stacks.values())
      if (list.length >= 3) for (const line of list) tag(line, "artifact", "W-125");
  }

  // W-260 (new in WP-I): an older edition's page markers ("{x}", "[195]") set in the margin
  // beside the text are cut out of their lines and made furniture.
  for (const { page, line, run } of oldPageMarkers(pages, shape.size)) {
    const k = page.lines.indexOf(line);
    if (k < 0) continue;
    if (!run) {
      tag(line, "page-number", "W-260");
      continue;
    }
    const piece = cutRun(line, run);
    page.lines.splice(k + 1, 0, piece);
    tag(piece, "page-number", "W-260");
  }

  for (const line of partCounts(pages)) tag(line, "page-number", "W-2373");

  const images = repeatedImages(pages);
  for (const ids of Object.values(images)) for (const _ of ids) fire("W-21");
  for (const { line, underTitle } of bandHeads(pages, images))
    if (underTitle) {
      line.returned = true;
      fire("W-2365");
    } else tag(line, "running-head", "W-823");

  joinNoteNumbers(pages, loose);

  let removed = 0;
  for (const page of pages) for (const line of page.lines) if (line.furniture) removed++;
  return {
    pages,
    numbering: numbering(pages.length, printed, options.pageLabels),
    images,
    removed,
    rules,
    notes: new Set(loose.flat()),
  };
}

/**
 * W-1840: the pages as the book's statistics (S7) read them. The notes kept at a page's foot do not
 * set the left edge of the text above them: where a region's most common left is mostly theirs and
 * further left (text in a box over notes at the margin), they are left out, or the box's lines
 * count as indented. Notes set further right than the text leave its edge alone.
 */
export function textEdges(layouts: PageLayout[], notes: ReadonlySet<Line>): PageLayout[] {
  if (!notes.size) return layouts;
  return layouts.map((layout) => {
    let changed = false;
    const regions = layout.regions.map((region) => {
      const text = region.lines.filter((l) => !notes.has(l));
      if (!text.length || text.length === region.lines.length) return region;
      const edge = commonLeft(region.lines);
      if (commonLeft(text) - edge <= SAME_LEFT_TOL) return region;
      // The text's own edge, which a few notes made the more common of two.
      const at = (lines: Line[]) => lines.filter((l) => Math.round(l.box.x) === edge).length;
      if (at(text) * 2 >= at(region.lines)) return region;
      changed = true;
      return { ...region, lines: text };
    });
    return changed ? { ...layout, regions } : layout;
  });
}

/** The left edge most lines start at, to the nearest unit; of two, the one further left. */
function commonLeft(lines: Line[]): number {
  const counts = new Map<number, number>();
  for (const l of lines) {
    const x = Math.round(l.box.x);
    counts.set(x, (counts.get(x) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
}

// ---------------------------------------------------------------------------------------------
// W-260 an older edition's page markers

/** W-260: a marker is an arabic or roman number in braces or brackets, alone. */
const OLD_PAGE_MARKER = /^[{[]\s*(\d{1,4}|[ivxlcdm]{1,8}|[IVXLCDM]{1,8})\s*[}\]]$/;
/** W-260: a marker drawn over its line is at most this share of the line's size. */
const MARKER_MAX_SIZE = 0.85;
/** W-260: a marker on its own stands this many ems clear of any other text on its row. */
const MARKER_CLEAR_EM = 3;
/** W-260: fewer markers than this in the book are no page sequence. */
const MARKER_MIN_COUNT = 5;
/** W-260: markers stand on at least this share of the book's text pages. */
const MARKER_PAGE_SHARE = 0.25;
/** W-260: the share of steps from one marker to the next (per kind) that rise. */
const MARKER_RISE_SHARE = 0.8;

interface MarkerAt {
  page: PageLines;
  line: Line;
  /** The run to cut out of the line; none when the line is the marker alone. */
  run?: LineRun;
  value: number;
  roman: boolean;
}

/**
 * W-260 (WP-I): the page markers of an older edition, kept by a reprint in the margin beside
 * the text: a number in braces or brackets ("{x}", "[195]"), set apart from the text by
 * place, never by wording. Either a run in smaller type (MARKER_MAX_SIZE of its line) drawn
 * over its line's other runs (a marker floated into the margin, inside the line's box), or a
 * line that is the marker alone, no bigger than the body, at the page's outer text edge (or
 * beyond it), MARKER_CLEAR_EM clear of any other line on its row. A footnote call follows its
 * word and overlaps nothing; a note's label sits a word space from its note. Read through the
 * book, the markers rise, arabic and roman each on their own (MARKER_RISE_SHARE of the steps),
 * there are at least MARKER_MIN_COUNT, and they stand on MARKER_PAGE_SHARE of the text pages
 * (a notes section's labels gather on a few); otherwise none is taken.
 */
export function oldPageMarkers(pages: PageLines[], bodySize: number): MarkerAt[] {
  if (bodySize <= 0) return [];
  const found: MarkerAt[] = [];
  const parse = (t: string) => {
    const m = OLD_PAGE_MARKER.exec(t.trim());
    if (!m) return undefined;
    const token = m[1] as string;
    const roman = /^[ivxlcdm]+$/i.test(token);
    if (roman && !isRoman(token)) return undefined;
    return { roman, value: roman ? romanValue(token) : Number(token) };
  };
  for (const page of pages) {
    const free = page.lines.filter((l) => !l.furniture);
    const text = free.filter((l) => /\p{L}{2}/u.test(l.text));
    if (!text.length) continue;
    const lefts = text.map((l) => l.box.x).sort((a, b) => a - b);
    const rights = text.map((l) => l.box.x + l.box.width).sort((a, b) => a - b);
    const textLeft = lefts[Math.floor(0.05 * lefts.length)] as number;
    const textRight = rights[Math.ceil(0.95 * rights.length) - 1] as number;
    for (const line of free) {
      const alone = parse(line.text);
      if (alone) {
        const em = bodySize;
        const atEdge = line.box.x <= textLeft + em || line.box.x + line.box.width >= textRight - em;
        const clear = free.every(
          (o) =>
            o === line ||
            Math.abs(o.baseline - line.baseline) > 0.5 * line.size ||
            o.box.x > line.box.x + line.box.width + MARKER_CLEAR_EM * em ||
            o.box.x + o.box.width < line.box.x - MARKER_CLEAR_EM * em,
        );
        if (line.size <= (1 - SAME_SIZE_TOL) * bodySize && atEdge && clear)
          found.push({ page, line, ...alone });
        continue;
      }
      if (line.runs.length < 2) continue;
      for (const run of line.runs) {
        const v = parse(run.text);
        if (!v || run.size > MARKER_MAX_SIZE * line.size) continue;
        const over = line.runs.some(
          (o) =>
            o !== run &&
            /\p{L}{2}/u.test(o.text) &&
            run.x >= o.x &&
            run.x + run.width <= o.x + o.width + 0.5 * run.size,
        );
        if (over) found.push({ page, line, run, ...v });
      }
    }
  }
  if (found.length < MARKER_MIN_COUNT) return [];
  // An old edition's pages run through the book; notes' labels gather on a few pages.
  const textPages = pages.filter((p) => p.lines.some((l) => !l.furniture)).length;
  if (new Set(found.map((f) => f.page.index)).size < MARKER_PAGE_SHARE * textPages) return [];
  for (const roman of [true, false]) {
    const values = found.filter((f) => f.roman === roman).map((f) => f.value);
    let rises = 0;
    for (let i = 1; i < values.length; i++)
      if ((values[i] as number) > (values[i - 1] as number)) rises++;
    if (values.length > 1 && rises < MARKER_RISE_SHARE * (values.length - 1)) return [];
  }
  return found;
}

/** W-260: takes a run out of its line; returns it as a line of its own on the same row. */
function cutRun(line: Line, run: LineRun): Line {
  const i = line.runs.indexOf(run);
  const next = line.runs[i + 1];
  const runs = line.runs.filter((r) => r !== run);
  if (next && run.gapBefore !== "none" && next.gapBefore === "none")
    line.runs = runs.map((r) => (r === next ? { ...r, gapBefore: run.gapBefore } : r));
  else line.runs = runs;
  line.text = lineText(line.runs);
  const x0 = Math.min(...line.runs.map((r) => r.x));
  const x1 = Math.max(...line.runs.map((r) => r.x + r.width));
  line.box = { ...line.box, x: x0, width: x1 - x0 };
  return {
    ...line,
    runs: [{ ...run, gapBefore: "none" }],
    text: run.text.trim(),
    box: { x: run.x, y: run.y, width: run.width, height: run.height },
    baseline: run.baseline,
    size: run.size,
    tabBefore: false,
  };
}

// ---------------------------------------------------------------------------------------------
// W-160 margin line numbers

/**
 * W-160 (WP-K2): a page's margin line numbers. Lines that are a number alone, no bigger than
 * the body type, lying wholly outside the page's text block (left of its left edge or right of
 * its right edge, LINE_NUMBER_GAP_EM clear), in one aligned column of at least
 * LINE_NUMBER_MIN_RUN; read down the page their numbers rise, by LINE_NUMBER_MAX_STEP at most
 * at a time, and nearly all (LINE_NUMBER_ON_TEXT) sit on a text line's baseline.
 */
export function marginLineNumbers(page: PageLines, bodySize: number): Line[] {
  if (bodySize <= 0) return [];
  const free = page.lines.filter((l) => !l.furniture);
  const nums = free.filter(
    // Set smaller than the text: a list's or a form's numbers are at the text's size.
    (l) => /^\d{1,5}$/.test(l.text.trim()) && l.size <= (1 - SAME_SIZE_TOL) * bodySize,
  );
  if (nums.length < LINE_NUMBER_MIN_RUN) return [];
  const text = free.filter((l) => wordCount(l.text) >= 2 && /\p{L}{2}/u.test(l.text));
  if (text.length < LINE_NUMBER_MIN_RUN) return [];
  const lefts = text.map((l) => l.box.x).sort((a, b) => a - b);
  const rights = text.map((l) => l.box.x + l.box.width).sort((a, b) => a - b);
  const textLeft = lefts[Math.floor(0.05 * lefts.length)] as number;
  const textRight = rights[Math.ceil(0.95 * lefts.length) - 1] as number;
  const gap = LINE_NUMBER_GAP_EM * bodySize;
  const out: Line[] = [];
  for (const side of ["left", "right"] as const) {
    const edge = (l: Line) => (side === "left" ? l.box.x + l.box.width : l.box.x);
    const outside = nums
      .filter((l) => (side === "left" ? edge(l) < textLeft - gap : edge(l) > textRight + gap))
      .sort((a, b) => edge(a) - edge(b));
    // Columns: numbers whose aligned edge (right on the left side, left on the right side)
    // is within half an em of the column's first.
    const cols: Line[][] = [];
    for (const l of outside) {
      const col = cols.find((c) => Math.abs(edge(c[0] as Line) - edge(l)) <= 0.5 * bodySize);
      if (col) col.push(l);
      else cols.push([l]);
    }
    for (const col of cols) {
      if (col.length < LINE_NUMBER_MIN_RUN) continue;
      col.sort((a, b) => a.baseline - b.baseline);
      const values = col.map((l) => Number(l.text.trim()));
      let rises = true;
      for (let i = 1; i < values.length; i++) {
        const step = (values[i] as number) - (values[i - 1] as number);
        if (step <= 0 || step > LINE_NUMBER_MAX_STEP) rises = false;
      }
      if (!rises) continue;
      const onText = col.filter((n) =>
        text.some((t) => Math.abs(t.baseline - n.baseline) <= 0.3 * bodySize),
      ).length;
      // A form numbers its items twice on a row (the label and the amount box): the same
      // number on the same baseline elsewhere on the page makes the column item labels.
      const twin = (n: Line) =>
        nums.some(
          (m) =>
            m !== n &&
            m.text.trim() === n.text.trim() &&
            Math.abs(m.baseline - n.baseline) <= 0.3 * bodySize &&
            Math.abs(m.box.x - n.box.x) > gap,
        );
      if (2 * col.filter(twin).length >= col.length) continue;
      // Line numbers count lines: from one number to the next, the value rises by the number
      // of text lines passed (a list's or a reference list's numbers rise by one per item).
      // (Changed in WP-GL) Numbers that rise by one stand at every line or at every item, so a line
      // of one word between two of them shows items: notes whose web address stands alone on its
      // line lost their numbers. Numbers at every fifth line go past glosses of one word.
      const every = values.every((v, i) => i === 0 || v === (values[i - 1] as number) + 1);
      const counts = every ? free.filter((l) => /\p{L}{2}/u.test(l.text)) : text;
      const baselines = [...new Set(counts.map((t) => Math.round(t.baseline / (0.3 * bodySize))))];
      // Weighted by the rise: a contents page's numbers that jump pages count against it.
      let counted = 0;
      const rise = (values[col.length - 1] as number) - (values[0] as number);
      for (let i = 1; i < col.length; i++) {
        const a = (col[i - 1] as Line).baseline;
        const b = (col[i] as Line).baseline;
        const passed = baselines.filter((k) => {
          const y = k * 0.3 * bodySize;
          return y > a + 0.5 * bodySize && y < b + 0.5 * bodySize;
        }).length;
        if (passed === (values[i] as number) - (values[i - 1] as number)) counted += passed;
      }
      if (counted < LINE_NUMBER_ON_TEXT * rise) continue;
      if (onText >= LINE_NUMBER_ON_TEXT * col.length) out.push(...col);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// W-17 candidates

/**
 * W-05 (WP-J): the body-like Artifact lines that are prose: longer than a running head, or in a
 * stack of more than FURNITURE_SCAN_LINES lines, each within the line pitch of the next and
 * overlapping it across the page.
 */
function artifactProse(lines: Line[], pitch: number, deepOnly = false): Set<Line> {
  const out = new Set<Line>();
  for (const stack of artifactStacks(lines, pitch))
    for (const l of stack)
      if (
        (!deepOnly && wordCount(l.text) > RUNNING_HEAD_MAX_WORDS) ||
        stack.length > FURNITURE_SCAN_LINES
      )
        out.add(l);
  return out;
}

/**
 * W-05 (changed in WP-K2): the Artifact lines that read as a sentence though their stack is
 * too short for artifactProse. A stack (lines of one size within its line pitch, overlapping
 * across the page) of Artifact lines, at least ARTIFACT_KEEP_MIN_SIZE of the body size and
 * under display type, with at least one line inside the page's middle (not the outer
 * ARTIFACT_EDGE_SHARE) and none in the outer share's far half, its text printed on no other
 * page, is kept when it reads as a sentence: ARTIFACT_SENTENCE_MIN_WORDS words or more with
 * letters, most of the cased ones starting in lower case (a chart's labels and legends are title
 * case or figures), and ending in a full stop or, in a cased script, running on to
 * ARTIFACT_SENTENCE_LONG_WORDS words.
 */
function artifactSentences(
  art: Line[],
  kept: Set<Line>,
  page: PageLines,
  shape: { size: number; pitch: number },
  pagesOf: Map<string, Set<number>>,
): Line[] {
  if (shape.size <= 0 || shape.pitch <= 0) return [];
  const edge = ARTIFACT_EDGE_SHARE * page.height;
  const inMiddle = (l: Line) => l.box.y >= edge && l.box.y + l.box.height <= page.height - edge;
  const nearMiddle = (l: Line) =>
    l.box.y >= edge / 2 && l.box.y + l.box.height <= page.height - edge / 2;
  const fits = (l: Line) =>
    l.size >= ARTIFACT_KEEP_MIN_SIZE * shape.size &&
    l.size < DISPLAY_TYPE_RATIO * shape.size &&
    (pagesOf.get(normaliseHead(l.text))?.size ?? 0) <= 1 &&
    nearMiddle(l);
  const bySize = new Map<number, Line[]>();
  for (const l of art.filter(fits)) {
    const k = Math.round(l.size * 2) / 2;
    bySize.set(k, [...(bySize.get(k) ?? []), l]);
  }
  const out: Line[] = [];
  for (const [size, lines] of bySize)
    for (const stack of artifactStacks(lines, (shape.pitch * size) / shape.size)) {
      if (stack.every((l) => kept.has(l))) continue;
      if (!stack.some(inMiddle)) continue;
      // A kept stack's last line, cut off by the middle band, goes with it.
      if (stack.some((l) => kept.has(l)) || sentenceLike(stack.map((l) => l.text).join(" ")))
        out.push(...stack);
    }
  return out;
}

/**
 * W-2353: does this line end the sentence of the line above it? It starts at the same edge a line
 * below, in the same size, is the shorter one and ends in a full stop; the line above is a line of
 * words that does not end in one.
 */
function endsSentenceOf(l: Line, above: Line): boolean {
  const stop = /[.!?…。！？][\p{Pe}\p{Pf}"']*$/u;
  const edge = Math.min(
    Math.abs(l.box.x - above.box.x),
    Math.abs(l.box.x + l.box.width - above.box.x - above.box.width),
  );
  const down = l.baseline - above.baseline;
  return (
    Math.abs(l.size - above.size) <= 0.5 &&
    edge <= 0.2 * l.size &&
    down > 0.8 * l.size &&
    down <= 1.8 * l.size &&
    l.box.width < above.box.width &&
    /\p{L}/u.test(l.text) &&
    stop.test(l.text.trim()) &&
    !stop.test(above.text.trim()) &&
    (above.text.match(/\p{L}{2,}/gu) ?? []).length >= ARTIFACT_SENTENCE_MIN_WORDS
  );
}

/** W-05 (WP-K2): text that reads as a sentence, not a label (see artifactSentences). */
export function sentenceLike(text: string): boolean {
  const words = text.split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length < ARTIFACT_SENTENCE_MIN_WORDS) return false;
  const cased = words.filter((w) => /^[^\p{L}]*[\p{Lu}\p{Ll}\p{Lt}]/u.test(w));
  const lower = cased.filter((w) => /^[^\p{L}]*\p{Ll}/u.test(w)).length;
  if (cased.length && lower * 2 <= cased.length) return false;
  const stop = /[.!?。！？]["'”’)]*$/u.test(text.trim());
  // Scripts with no case (Hebrew, Arabic, Chinese) say nothing by case: only a full stop.
  return stop || (cased.length * 2 > words.length && words.length >= ARTIFACT_SENTENCE_LONG_WORDS);
}

/**
 * W-2340: the Artifact lines that are the page's content though they are small or have few
 * letters: a table's numbers, a chart's values, a formula. Furniture stands at the page's edge or
 * repeats. So a line inside the page's middle is content, unless
 * - its words are printed on as many pages as a running head's (a line without letters: the same
 *   text at the same place, or a number that counts the pages);
 * - its letters are of a script the page's text does not have (a broken letter table);
 * - it is part of a short block that reaches into the outer ARTIFACT_EDGE_SHARE (a letterhead);
 *   the rows of a ruled table may.
 * A label beside a drawing or a picture is held, for S16 to give to the figure or back as text;
 * a table's cell, a number on a text line's row (a list's page number) and a formula are text.
 */
function artifactContent(
  art: Line[],
  kept: Set<Line>,
  page: PageLines,
  printed: Array<{ line: Line; index: number }>,
  rare: (pages: number) => boolean,
  shape: { size: number; pitch: number },
): { text: Line[]; labels: Set<Line> } {
  const none = { text: [], labels: new Set<Line>() };
  if (shape.size <= 0 || shape.pitch <= 0) return none;
  const edge = ARTIFACT_EDGE_SHARE * page.height;
  const inMiddle = (l: Line) => l.box.y >= edge && l.box.y + l.box.height <= page.height - edge;
  const samePlace = (a: Line, b: Line) =>
    Math.abs(a.baseline - b.baseline) <= a.size && Math.abs(a.box.x - b.box.x) <= a.size;
  const ownPages = (l: Line) => {
    const text = l.text.trim();
    const words = /\p{L}/u.test(text) ? normaliseHead(text) : "";
    const folio = /^\p{Nd}+$/u.test(text) ? Number(text) - page.index : undefined;
    return new Set(
      printed
        .filter(({ line: o, index }) => {
          if (words) return normaliseHead(o.text) === words;
          const t = o.text.trim();
          return samePlace(l, o) && (t === text || Number(t) - index === folio);
        })
        .map((o) => o.index),
    ).size;
  };
  const left = art.filter((l) => !kept.has(l) && /\S/u.test(l.text));
  if (!left.some(inMiddle)) return none;
  // Letters of a script the page's text never has come from a broken letter table: left out.
  const known = new Set([
    "common",
    "greek",
    ...page.lines.flatMap((l) =>
      art.includes(l) && !kept.has(l) ? [] : [...l.text].map(letterScript),
    ),
  ]);
  const legible = (l: Line) => {
    const letters = l.text.match(/\p{L}/gu) ?? [];
    return letters.filter((ch) => !known.has(letterScript(ch))).length <= letters.length / 2;
  };
  const right = (b: Line["box"]) => b.x + b.width;
  const isRule = (b: Line["box"]) => b.height <= 0.2 * shape.size && b.width > shape.size;
  const paths = page.paths ?? [];
  const rules = paths.filter((p) => isRule(p.box)).map((p) => p.box);
  // The rows of a ruled table: level rules of one extent over and under the line, TABLE_RULES or
  // more of them in the page's middle.
  // A shape across such a rule with two lines in it at most is a chart's bar or curve, and the
  // rules its grid.
  const crossing = paths.filter(
    (p) =>
      p.box.width > 0.2 * shape.size &&
      p.box.height > shape.size &&
      page.lines.filter(
        (l) =>
          l.box.x + l.box.width / 2 > p.box.x &&
          l.box.x + l.box.width / 2 < right(p.box) &&
          l.box.y + l.box.height / 2 > p.box.y &&
          l.box.y + l.box.height / 2 < p.box.y + p.box.height,
      ).length <= 2,
  );
  const isGrid = (rows: Array<Line["box"]>) =>
    crossing.some(({ box: b }) =>
      rows.some(
        (r) =>
          b.x < right(r) &&
          right(b) > r.x &&
          b.y < r.y - 0.2 * shape.size &&
          b.y + b.height > r.y + r.height + 0.2 * shape.size,
      ),
    );
  const inRuledRow = (l: Line) => {
    const y = l.box.y + l.box.height / 2;
    const over = rules.filter(
      (r) => r.y < y && y - r.y <= 2 * shape.pitch && r.x <= l.box.x && right(r) >= right(l.box),
    );
    return over.some((o) => {
      const same = rules.filter(
        (r) => Math.abs(r.x - o.x) <= shape.size && Math.abs(right(r) - right(o)) <= shape.size,
      );
      const rows = new Set(
        same.filter((r) => r.y >= edge && r.y <= page.height - edge).map((r) => Math.round(r.y)),
      );
      return (
        rows.size >= TABLE_RULES &&
        same.some((r) => r.y > y && r.y - y <= 2 * shape.pitch) &&
        !isGrid(same)
      );
    });
  };
  const ruled = new Set(left.filter(inRuledRow));
  const atEdge = new Set<Line>();
  for (const stack of artifactStacks(art, shape.pitch))
    if (stack.length <= LETTERHEAD_MAX_LINES && !stack.every(inMiddle))
      for (const l of stack) atEdge.add(l);
  const found = left.filter(
    (l) =>
      (ruled.has(l) || (inMiddle(l) && !atEdge.has(l) && /[\p{L}\p{N}]/u.test(l.text))) &&
      legible(l) &&
      rare(ownPages(l)),
  );
  // A column's heading printed again on each page of a long table stands over that column's cells,
  // TABLE_RULES or more, in the same rules.
  const cells = found.filter((l) => ruled.has(l));
  for (const l of left) {
    if (!ruled.has(l) || found.includes(l) || !inMiddle(l) || !legible(l)) continue;
    const under = cells.filter(
      (o) => o.box.y > l.box.y && o.box.x < right(l.box) && right(o.box) > l.box.x,
    );
    if (under.length >= TABLE_RULES) found.push(l);
  }
  // Numbers set in a column, each on the row of a text line: a list's page numbers.
  const text = page.lines.filter((l) => !art.includes(l) && !l.furniture && wordCount(l.text) >= 2);
  const onRow = (l: Line) =>
    text.some((t) => Math.abs(t.baseline - l.baseline) <= 0.3 * l.size && right(t.box) <= l.box.x);
  const inList = (l: Line) => {
    const column = found.filter((o) => Math.abs(right(o.box) - right(l.box)) <= 0.5 * l.size);
    return column.length >= TABLE_RULES && column.every(onRow);
  };
  // A frame around ordinary text (a boxed example) is no drawing.
  const frames = (b: Line["box"]) =>
    text.some(
      (t) =>
        t.box.x >= b.x && right(t.box) <= right(b) && t.box.y >= b.y && t.box.y <= b.y + b.height,
    );
  const shapes = [
    ...paths.filter((p) => !isRule(p.box)).map((p) => p.box),
    ...(page.images ?? []).map((im) => im.box),
  ].filter((b) => (b.width < 0.9 * page.width || b.height < 0.9 * page.height) && !frames(b));
  const gap = LABEL_GAP_EM * shape.size;
  const beside = (a: Line["box"], b: Line["box"], dy: number) =>
    a.x <= right(b) + gap &&
    b.x <= right(a) + gap &&
    a.y <= b.y + b.height + dy &&
    b.y <= a.y + a.height + dy;
  // A chart's tick label is level with a grid line.
  const byDrawing = (l: Line) =>
    shapes.some((b) => beside(l.box, b, gap)) || rules.some((r) => beside(l.box, r, 0));
  const labels = new Set(found.filter((l) => !ruled.has(l) && !inList(l) && byDrawing(l)));
  return { text: found.filter((l) => !labels.has(l)), labels };
}

/** W-05: lines in stacks, each within the line pitch of the next and overlapping it across. */
function artifactStacks(lines: Line[], pitch: number): Line[][] {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline);
  const group = sorted.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : root(group[i] as number));
  const step = (1 + LINE_STEP_TOL) * pitch;
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i] as Line;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j] as Line;
      if (b.baseline - a.baseline > step) break;
      if (b.baseline - a.baseline <= 0) continue;
      const overlap =
        Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x);
      if (overlap > 0) group[root(j)] = root(i);
    }
  }
  const stacks = new Map<number, Line[]>();
  sorted.forEach((l, i) => {
    stacks.set(root(i), [...(stacks.get(root(i)) ?? []), l]);
  });
  return [...stacks.values()];
}

/** W-1913: a rule typed as a row of one sign ("~~~~", "____"), at least this many of it. */
const TYPED_RULE = /^([~_=*.·-])\1{19,}$/u;

/**
 * W-1913: the typed rules under the running heads: at one height on as many pages as a running
 * head repeats on, and on half the pages. A form's lines to write on stand at many heights.
 */
function typedRules(pages: PageLines[]): Line[] {
  const heights = new Map<number, Map<number, Line>>();
  for (const page of pages)
    for (const line of page.lines) {
      if (line.furniture || !TYPED_RULE.test(line.text.replace(/\s+/g, ""))) continue;
      const at = Math.round(line.baseline);
      heights.set(at, (heights.get(at) ?? new Map<number, Line>()).set(page.index, line));
    }
  const withText = pages.filter((p) => p.lines.length > 0).length;
  return [...heights.values()].flatMap((lines) =>
    lines.size >= Math.max(RUNNING_HEAD_MIN_REPEAT, WATERMARK_MIN_FRACTION * withText)
      ? [...lines.values()]
      : [],
  );
}

/** `loose` takes the rows of the notes at each page's foot that W-1840 keeps. */
function findCandidates(pages: PageLines[], loose: Line[][], labels?: string[]): Candidate[] {
  const rowsByPage = pages.map((p) => rowsOf(p.lines.filter((l) => !l.furniture)));
  const book = bookShape(pages);
  const info = rowsByPage.map((rows, i) => pageShape(rows, pages[i] as PageLines, book));

  // The usual body top and bottom: the most common first and last body-row edges, odd and
  // even pages apart (page index 0 is page 1, odd).
  const usual = (edge: "top" | "bottom", parity: number) => {
    const values: number[] = [];
    info.forEach((s, i) => {
      if (i % 2 !== parity || s.rows.length < BODY_EDGE_MIN_ROWS) return;
      const v = edge === "top" ? s.bodyTop : s.bodyBottom;
      if (v !== undefined) values.push(v);
    });
    return modeWithin(values, BODY_EDGE_TOL, edge === "top" ? "low" : "high");
  };
  const tops = [usual("top", 0), usual("top", 1)];
  const bottoms = [usual("bottom", 0), usual("bottom", 1)];
  // A parity with no evidence borrows the other one's edge.
  const top = (i: number) => tops[i % 2] ?? tops[1 - (i % 2)];
  const bottom = (i: number) => bottoms[i % 2] ?? bottoms[1 - (i % 2)];

  const feet = countedFeet(rowsByPage, pages, labels);
  const out: Candidate[] = [];
  info.forEach((shape, i) => {
    const { rows } = shape;
    const bodyTop = top(i);
    const bodyBottom = bottom(i);
    const n = rows.length;
    const seen = new Set<Row>();
    const cited = citedMarks(pages[i] as PageLines);
    const notes = noteRows(rows, feet, cited, shape.size, pages.length);
    for (let k = 0; k < edgeRows(rows, "top"); k++) {
      const row = rows[k] as Row;
      if (bodyTop === undefined || row.baseline >= bodyTop) break;
      if (!separated(shape, k, "top")) continue;
      seen.add(row);
      for (const line of row.lines) out.push({ line, page: i, edge: "top" });
    }
    let lowest = -1;
    for (let k = n - 1; k >= n - edgeRows(rows, "bottom"); k--) {
      const row = rows[k] as Row;
      if (seen.has(row)) continue;
      if (bodyBottom === undefined || row.top <= bodyBottom) break;
      if (!separated(shape, k, "bottom")) continue;
      // A folio on a note's row is still one; the note is the page's text.
      const kept = notes.get(row);
      for (const line of row.lines)
        if (!kept?.has(line)) out.push({ line, page: i, edge: "bottom", noteRow: !!kept });
      if (kept) lowest = Math.max(lowest, k);
    }
    // The notes above a kept one, up to the page's text; the first is known by the number after it.
    let below: number | undefined;
    for (let k = lowest; k >= 0; k--) {
      const row = rows[k] as Row;
      const value = noteLead(row)?.value;
      const first = below !== undefined && value === below - 1;
      if (!notes.has(row) && !first) break;
      loose.push([...(notes.get(row) ?? row.lines)]);
      below = value ?? below;
    }
  });
  return out;
}

/**
 * W-2267 (new in WP-HR): the lowest rows that are a running foot and not a note, though the page
 * cites their number ("6 ⇥ Journal. 2020;14(6)" under a text that cites a source 6): a number
 * that counts with the pages, beside the same two words or more, on most pages of a stretch
 * (`onMostPages`; "Ibid." under the same number of notes a page, now and then, does not).
 * Notes with the same text on pages in a row ("223 Estimates based on Table 2", 224, 225) count with
 * the pages too. A foot's number is the page's own, so the row is kept as it was when its number is
 * raised or smaller than its text, when the pages print another number that counts with them, or
 * have other labels, and when each page cites the number of its own row. When in doubt it is kept:
 * a foot in the text is better than a lost note.
 */
function countedFeet(rowsByPage: Row[][], pages: PageLines[], labels?: string[]): Set<Row> {
  const found = new Map<string, Array<{ row: Row; page: number; number: number }>>();
  rowsByPage.forEach((rows, page) => {
    const row = rows.at(-1);
    if (!row || markLed(row)) return;
    const pieces = [...row.lines].sort((a, b) => a.box.x - b.box.x);
    const text = pieces.map((l) => l.text.trim()).join(" ");
    for (const ends of [/^(\d{1,5})\s+(.+)$/u, /^(.+?)\s+(\d{1,5})$/u]) {
      const m = ends.exec(text);
      if (!m) continue;
      const [number, words] = /^\d+$/.test(m[1] as string) ? [m[1], m[2]] : [m[2], m[1]];
      if (((words as string).match(/\p{L}{2,}/gu)?.length ?? 0) < 2) continue;
      const key = `${Number(number) - page} ${words}`;
      found.set(key, [...(found.get(key) ?? []), { row, page, number: Number(number) }]);
    }
  });
  const own = edgeNumbers(pages);
  const isFoot = (at: Array<{ row: Row; page: number; number: number }>) => {
    if (!onMostPages(at.map((a) => a.page))) return false;
    if (at.every((a) => citedMarks(pages[a.page] as PageLines).has(a.number))) return false;
    // Labels that only count the sheets say nothing of what is printed.
    const labelled = at.filter((a) => {
      const label = labels?.[a.page]?.trim() ?? "";
      return /^\d+$/.test(label) && Number(label) !== a.page + 1 && Number(label) !== a.number;
    });
    if (2 * labelled.length >= at.length) return false;
    const offset = (at[0]?.number ?? 0) - (at[0]?.page ?? 0);
    return ![...own].some(
      ([other, on]) => other !== offset && 2 * at.filter((a) => on.has(a.page)).length >= at.length,
    );
  };
  return new Set([...found.values()].flatMap((at) => (isFoot(at) ? at.map((a) => a.row) : [])));
}

/** W-2373: a page's number and the count of its document's pages, at the end of a row. */
const PART_COUNT = /^(?:(.*[^\p{L}\p{N}])\s?)?(\p{L}+)\s(\p{Nd}{1,4})\s(\p{L}+)\s(\p{Nd}{1,4})$/u;
/** W-2373: such a foot stands in this share of the page at its bottom. */
const PART_COUNT_SHARE = 0.2;
/** W-2373: and on this many pages or more. */
const PART_COUNT_PAGES = 3;

/**
 * W-2373 (new in WP-HR): the feet of a document bound into the book, which count its own pages
 * ("Page 3 of 8"): rows low on the page whose number goes up by one with each page while the count
 * after it stays. The words before the number are the same on each of those pages, or there are none.
 * A line under such a foot that says the same on half of the pages or more goes with it, but for its
 * first printing: a notice of rights is a paragraph once.
 */
function partCounts(pages: PageLines[]): Line[] {
  const found = new Map<string, Array<{ page: number; lines: Line[]; rest: string }>>();
  pages.forEach((page, i) => {
    const low = page.lines.filter((l) => l.box.y > (1 - PART_COUNT_SHARE) * page.height);
    const done = new Set<Line>();
    for (const l of low) {
      if (done.has(l)) continue;
      const lines = low
        .filter((o) => Math.abs(o.baseline - l.baseline) <= 0.3 * l.size)
        .sort((a, b) => a.box.x - b.box.x);
      for (const o of lines) done.add(o);
      const m = PART_COUNT.exec(lines.map((o) => o.text.trim()).join(" "));
      if (!m) continue;
      const [, rest = "", word = "", number = "", of = "", count = ""] = m;
      const n = digitsValue(number);
      if (n < 1 || n > digitsValue(count) || CAPTION_START.test(rest)) continue;
      const key = [word, of, digitsValue(count), n - i].join(" ");
      found.set(key, [...(found.get(key) ?? []), { page: i, lines, rest: rest.trim() }]);
    }
  });
  return [...found.values()].flatMap((at) => {
    const same = at.every((a) => a.rest === at[0]?.rest);
    const pagesOf = new Set(at.map((a) => a.page));
    if (!same || pagesOf.size < PART_COUNT_PAGES || pagesOf.size !== at.length) return [];
    const under = new Map<string, Line[]>();
    for (const a of at) {
      const foot = Math.max(...a.lines.map((l) => l.baseline + 0.5 * l.size));
      for (const l of pages[a.page]?.lines ?? [])
        if (l.baseline > foot && /\p{L}/u.test(l.text))
          under.set(l.text.trim(), [...(under.get(l.text.trim()) ?? []), l]);
    }
    const again = [...under.values()].filter(
      (l) => l.length >= PART_COUNT_PAGES && 2 * l.length >= at.length,
    );
    return [...at.flatMap((a) => a.lines), ...again.flatMap((l) => l.slice(1))];
  });
}

/** W-2267: a row that opens with a raised number, or one smaller than the text after it. */
function markLed(row: Row): boolean {
  const runs = [...row.lines]
    .sort((a, b) => a.box.x - b.box.x)
    .flatMap((l) => l.runs)
    .filter((r) => r.text.trim());
  const [mark, text] = runs;
  if (!mark || !NOTE_NUMBER.test(mark.text.trim())) return false;
  return mark.script === "sup" || (!!text && mark.size < (1 - SAME_SIZE_TOL) * text.size);
}

/**
 * W-2267: the numbers at one end of a line at the pages' top and bottom edges, Artifact or not, by
 * what they are ahead of the page's index, with the pages that print them.
 */
function edgeNumbers(pages: PageLines[]): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  pages.forEach((page, i) => {
    for (const l of page.lines) {
      const top = l.box.y < ARTIFACT_EDGE_SHARE * page.height;
      const bottom = l.box.y + l.box.height > (1 - ARTIFACT_EDGE_SHARE) * page.height;
      if (!top && !bottom) continue;
      const text = l.text.trim();
      for (const m of [/^(\d{1,5})(?!\S)/u.exec(text), /(?<!\S)(\d{1,5})$/u.exec(text)]) {
        if (!m) continue;
        const ahead = Number(m[1]) - i;
        out.set(ahead, (out.get(ahead) ?? new Set<number>()).add(i));
      }
    }
  });
  return out;
}

/** W-2267: PAGENUM_MIN_PAGES pages or more, and half or more of those from the first to the last. */
function onMostPages(pages: number[]): boolean {
  const n = new Set(pages).size;
  return n >= PAGENUM_MIN_PAGES && 2 * n >= Math.max(...pages) - Math.min(...pages) + 1;
}

/** W-2267: a running foot with its page's number, a sign between them ("16 | The title"). */
const FOOT_NUMBER_FIRST = /^(\d{1,5}|[ivxlcdm]{1,8})\s*[|•·–—]\s*(?=.*\p{L}{2})/iu;
/** W-2267: the same with the number last ("The title | 17"). */
const FOOT_NUMBER_LAST = /\p{L}{2}.*\s(\d{1,5}|[ivxlcdm]{1,8})$/iu;

/**
 * W-2267 (new in WP-HR): Artifact lines at a page's top or bottom edge that hold a title and a
 * number that counts with the pages, at one height and size on most pages of a stretch, are the
 * running foot, though the title changes with every section and so prints once or twice (W-200
 * held those, and S8 read "16 | The title" as note 16). The title's other lines go with it.
 */
function artifactFeet(pages: PageLines[]): Line[] {
  type Foot = { line: Line; page: PageLines; key: string; first: boolean };
  const feet: Foot[] = [];
  for (const page of pages)
    for (const line of page.lines) {
      if (line.furniture !== "artifact") continue;
      const top = line.box.y < ARTIFACT_EDGE_SHARE * page.height;
      const bottom = line.box.y + line.box.height > (1 - ARTIFACT_EDGE_SHARE) * page.height;
      if (!top && !bottom) continue;
      const text = line.text.trim();
      const lead = FOOT_NUMBER_FIRST.exec(text)?.[1];
      const token = lead ?? FOOT_NUMBER_LAST.exec(text)?.[1];
      if (!token) continue;
      const roman = !/^\d/.test(token);
      if (roman && !isRoman(token)) continue;
      const value = roman ? romanValue(token) : Number(token);
      const key = `${top ? "top" : "bottom"} ${roman ? "roman" : "arabic"} ${value - page.index}`;
      feet.push({ line, page, key, first: lead !== undefined });
    }
  const alike = (a: Line, b: Line) => Math.abs(a.size - b.size) <= SAME_SIZE_TOL * a.size;
  const out: Line[] = [];
  for (const { line, page, key, first } of feet) {
    const level = feet.filter(
      (o) =>
        o.key === key &&
        alike(line, o.line) &&
        Math.abs(o.line.baseline - line.baseline) <= HEAD_WRAP_GAP * line.size,
    );
    if (!onMostPages(level.map((o) => o.page.index))) continue;
    // The title's other lines: under a number that comes first, over one that comes last.
    for (let at: Line | undefined = line; at; ) {
      if (at.artifactSentence) out.push(at);
      const from: Line = at;
      at = page.lines.find((o) => {
        const step = first ? o.baseline - from.baseline : from.baseline - o.baseline;
        return (
          o.furniture === "artifact" &&
          alike(line, o) &&
          step > SLOT_BASELINE_TOL &&
          step <= HEAD_WRAP_GAP * line.size &&
          !noteLike(o.text) &&
          !/\d{4}|©/u.test(o.text)
        );
      });
    }
  }
  return out;
}

/**
 * W-1360 (new in WP-DK): the note numbers a page cites in its text, as superscripts ("… in the
 * local newspapers.⁹").
 */
function citedMarks(page: PageLines): Set<number> {
  const out = new Set<number>();
  for (const l of page.lines)
    for (const r of l.runs) {
      const t = r.text.trim();
      if (r.script === "sup" && NOTE_NUMBER.test(t)) out.add(digitsValue(t));
    }
  return out;
}

/** W-1360, W-1840: a note's number: up to four digits (a thesis numbers its notes to the end). */
const NOTE_NUMBER = /^\p{Nd}{1,4}$/u;
/** W-1840: a raised note mark at the start of a line: a number, a letter or a reference sign. */
const RAISED_MARK = /^[([]?(?:\p{Nd}{1,4}|\p{L}|[*∗†‡§¶‖#]{1,4})[)\].]?$/u;
/** W-1840: a number that opens a line, with or without a full stop or bracket, and its text. */
const NUMBER_LEAD = /^[([]?(\p{Nd}{1,4})([)\].:]?)(?:\s+(\S.*))?$/u;

/** W-1840: what follows a raised number that is a fraction's numerator ("⁷⁄₈"). */
const FRACTION_REST = /^\s*[\u2044\u2215/]\s*\p{N}/u;

/** W-1840: a number, a word and the number of the book's pages ("3 of 13"): a folio, not a note. */
const COUNTED_FOLIO = /^\s*\p{Nd}{1,4}\s+\p{L}+\s+(\p{Nd}{1,4})\s*$/u;

/** The value of a number in the digits of any script. */
function digitsValue(text: string): number {
  let value = 0;
  for (const c of text) {
    let zero = c.codePointAt(0) as number;
    let digit = 0;
    // Every script's digits run from 0 to 9 without a gap.
    if (zero >= 0x30 && zero <= 0x39) digit = zero - 0x30;
    else
      while (digit < 9 && /^\p{Nd}$/u.test(String.fromCodePoint(zero - 1))) {
        zero--;
        digit++;
      }
    value = 10 * value + digit;
  }
  return value;
}

/** W-1840: how a row opens a note: by a raised mark, or by a number in the note's own size. */
function noteLead(
  row: Row,
): { raised: boolean; apart: boolean; value?: number; words: number; line: Line } | undefined {
  const pieces = [...row.lines].sort((a, b) =>
    a.dir === "rtl" ? b.box.x + b.box.width - a.box.x - a.box.width : a.box.x - b.box.x,
  );
  const first = pieces[0] as Line;
  const after = pieces[1]?.text.trim() ?? "";
  const mark = first.runs[0];
  if (mark?.script === "sup" && RAISED_MARK.test(mark.text.trim())) {
    const t = mark.text.trim().replace(/[^\p{Nd}]/gu, "");
    const rest =
      first.runs.length > 1
        ? first.runs
            .slice(1)
            .map((r) => r.text)
            .join("")
        : after;
    if (!/[\p{L}\p{N}]/u.test(rest) || FRACTION_REST.test(rest)) return undefined;
    return {
      raised: true,
      apart: true,
      value: t ? digitsValue(t) : undefined,
      words: wordCount(rest),
      line: first,
    };
  }
  const m = NUMBER_LEAD.exec(first.text.trim());
  if (!m) return undefined;
  const rest = m[3] ?? after;
  if (!/^[^\p{L}\p{N}]{0,2}\p{L}/u.test(rest)) return undefined;
  const apart = m[3] === undefined || m[2] !== "";
  return {
    raised: false,
    apart,
    value: digitsValue(m[1] as string),
    words: wordCount(rest),
    line: first,
  };
}

/**
 * W-1360 (new in WP-DK, widened by W-1840): the rows of a page that are footnotes, with their
 * lines. A row opens a note when it starts with a raised mark and is set smaller than the body, or
 * with a number in its own size that the page's text cites as a superscript ("9 ⇥ This monograph
 * includes …"; one word after it is enough right under another small line, "13. Ibid.") or that
 * carries on, a line below, the number of the note above ("12. …", "13. Ibid."). A row in small
 * type a line below a note's row, in its size and without a number set apart (a running foot's),
 * is that note's next line. Such rows repeat from page to page
 * (bare numbers at one slot, a source cited again with other digits) and were dropped as folios
 * and running heads. Only bottom rows are asked: a folio a tab before the authors' names at the
 * top ("2 ⇥ A. AUTHOR AND B. AUTHOR") is a running head even on a page whose mathematics has an
 * exponent 2. A bare number at the far end of a note's row is not the note's.
 */
function noteRows(
  rows: Row[],
  feet: ReadonlySet<Row>,
  cited: Set<number>,
  bodySize: number,
  pageCount: number,
): Map<Row, Set<Line>> {
  const out = new Map<Row, Set<Line>>();
  let last: { row: Row; value?: number } | undefined;
  rows.forEach((row, k) => {
    // W-2267: a running foot is no note, but it stands under the page's last note (which, taken
    // for the page's last row, counted as its folio: notes 10, 11, 12 on three pages in a row).
    if (feet.has(row)) return;
    const alike = (o: Row) => Math.abs(o.size - row.size) <= SAME_SIZE_TOL * row.size;
    const above = rows[k - 1];
    const under =
      above !== undefined &&
      alike(above) &&
      row.baseline - above.baseline <= HEAD_WRAP_GAP * row.size;
    const small = row.size < (1 - SAME_SIZE_TOL) * bodySize;
    // "3 of 13" in a book of 13 pages counts them, though the page cites a note 3.
    const total = COUNTED_FOLIO.exec(row.lines.length === 1 ? (row.lines[0]?.text ?? "") : "")?.[1];
    const counted = total !== undefined && digitsValue(total) === pageCount;
    const lead = counted ? undefined : noteLead(row);
    const opens =
      lead !== undefined &&
      ((lead.raised && small) ||
        (lead.value !== undefined &&
          ((cited.has(lead.value) &&
            (((lead.apart || k < rows.length - 1) && lead.words >= 2) || (small && under))) ||
            (under &&
              last?.value !== undefined &&
              alike(last.row) &&
              lead.value === last.value + 1))));
    const number = (l: Line) => /^\p{Nd}{1,4}$/u.test(l.text.trim());
    if (opens || (small && lead?.value !== undefined)) last = { row, value: lead?.value };
    if (!opens && !(small && under && out.has(above) && !row.lines.some(number))) return;
    out.set(row, new Set(row.lines.filter((l) => l === lead?.line || !number(l))));
  });
  return out;
}

/** A kept note's row whose number is a line of its own: the number and the text beside it. */
function numberApart(row: Line[]): { number: Line; text: Line } | undefined {
  const [number, text] = [...row].sort((a, b) =>
    a.dir === "rtl" ? b.box.x + b.box.width - a.box.x - a.box.width : a.box.x - b.box.x,
  );
  if (!number || !text || number.runs.length !== 1 || !text.runs[0]) return undefined;
  if (number.furniture || text.furniture || !NOTE_NUMBER.test(number.text.trim())) return undefined;
  return { number, text };
}

/**
 * W-1840: a kept note's number that stands apart from its text ("110 ⇥ Draft Protocol …") goes on
 * the text's line on a page with enough of them for a column (`COLUMN_MIN_ROWS`). S6 read such a
 * column of numbers before the notes. Fewer make none, and are left as they were, as are the
 * numbers of notes set across the text's columns (`acrossColumns`).
 */
function joinNoteNumbers(pages: PageLines[], rows: Line[][]): void {
  const byPage = new Map<number, { number: Line; text: Line }[]>();
  for (const row of rows) {
    const apart = numberApart(row);
    if (!apart) continue;
    const page = apart.number.pageIndex;
    byPage.set(page, [...(byPage.get(page) ?? []), apart]);
  }
  for (const [page, found] of byPage)
    if (
      found.length >= COLUMN_MIN_ROWS &&
      !acrossColumns(
        pages[page]?.lines ?? [],
        found.flatMap((f) => [f.number, f.text]),
      )
    )
      for (const { number, text } of found) joinNoteNumber(pages, number, text);
}

/**
 * W-1840: a note runs across the gutter of a text set in columns: `COLUMN_MIN_ROWS` rows or more
 * have a line of three words on either side of a gap that the note covers. S6 cuts such notes into
 * bands, and S8 reads only the last of them, so a joined number would put them in the text.
 */
function acrossColumns(lines: Line[], notes: Line[]): boolean {
  const right = (l: Line) => l.box.x + l.box.width;
  const prose = lines.filter((l) => !l.furniture && !notes.includes(l) && wordCount(l.text) >= 3);
  const rows = prose.filter((a) =>
    prose.some(
      (b) =>
        Math.abs(a.baseline - b.baseline) < a.size &&
        right(a) < b.box.x &&
        notes.some((n) => n.box.x < right(a) && right(n) > b.box.x),
    ),
  );
  return rows.length >= COLUMN_MIN_ROWS;
}

function joinNoteNumber(pages: PageLines[], number: Line, text: Line): void {
  const mark = number.runs[0] as Line["runs"][number];
  const first = text.runs[0] as Line["runs"][number];
  const raised = mark.size < (1 - SAME_SIZE_TOL) * text.size && mark.baseline < text.baseline;
  text.runs = [
    raised ? { ...mark, script: "sup" } : mark,
    { ...first, gapBefore: "space" },
    ...text.runs.slice(1),
  ];
  text.text = `${number.text.trim()} ${text.text}`;
  const x = Math.min(number.box.x, text.box.x);
  const y = Math.min(number.box.y, text.box.y);
  text.box = {
    x,
    y,
    width: Math.max(number.box.x + number.box.width, text.box.x + text.box.width) - x,
    height: Math.max(number.box.y + number.box.height, text.box.y + text.box.height) - y,
  };
  text.tabBefore = number.tabBefore;
  const page = pages[number.pageIndex];
  if (page) page.lines = page.lines.filter((l) => l !== number);
}

/**
 * W-1101 (WP-BD): a folio set in the side margin, level with the text (a magazine's page number
 * half way down the outer edge): a bare number of at most five digits, no larger than the body,
 * with every line of prose on its page (SIDE_FOLIO_MIN_LINES or more, of three words or more)
 * wholly on one side of it, a body em clear. It is a W-18 candidate like a row at the top or
 * bottom edge, and W-18's constant offset across pages still decides. Left in, it cut the
 * paragraph beside it in two ("… teilweise in" / "7" / "mehreren Schichten").
 */
function sideFolios(pages: PageLines[], bodySize: number): Candidate[] {
  const out: Candidate[] = [];
  if (bodySize <= 0) return out;
  pages.forEach((page, i) => {
    const prose = page.lines.filter((l) => !l.furniture && l.text.trim().split(/\s+/).length >= 3);
    if (prose.length < SIDE_FOLIO_MIN_LINES) return;
    const left = Math.min(...prose.map((l) => l.box.x));
    const right = Math.max(...prose.map((l) => l.box.x + l.box.width));
    const side = page.lines.filter(
      (line) =>
        !line.furniture &&
        /^\d{1,5}$/.test(line.text.trim()) &&
        line.size <= (1 + SAME_SIZE_TOL) * bodySize &&
        (line.box.x >= right + bodySize || line.box.x + line.box.width <= left - bodySize),
    );
    // A folio stands alone in its margin; a column of numbers beside the text (an index's or
    // a table of cases' page references) is not one, even where a few happen to count.
    if (side.length === 1) out.push({ line: side[0] as Line, page: i, edge: "side" });
  });
  return out;
}
/**
 * W-18 (changed in WP-BM): a page's outermost row, top or bottom, that is a bare number alone is a
 * W-18 candidate even where W-17 does not set it apart. A folio in the body's size and style that
 * sits close under the last line on many pages sets the usual body bottom itself, and then no
 * page offered it ("1", "2", "3" kept as paragraphs, and made headings when centred). W-18's
 * constant offset across pages still decides, so a number heading inside the page, or one that
 * does not count with the pages, is not taken. It stands a line clear of the row next to it (a
 * baseline step of its own size or more): a number tucked against the last line is that line's.
 */
function edgeFolios(pages: PageLines[], seen: Candidate[]): Candidate[] {
  const taken = new Set(seen.map((c) => c.line));
  const out: Candidate[] = [];
  pages.forEach((page, i) => {
    const rows = rowsOf(page.lines.filter((l) => !l.furniture));
    if (rows.length < 2) return;
    const ends: Array<[Row | undefined, Row | undefined, "top" | "bottom"]> = [
      [rows[0], rows[1], "top"],
      [rows.at(-1), rows.at(-2), "bottom"],
    ];
    for (const [row, next, edge] of ends) {
      const line = row?.lines[0];
      if (!row || !next || !line || row.lines.length !== 1 || taken.has(line)) continue;
      if (!bareFolio(row) || Math.abs(row.baseline - next.baseline) < row.size) continue;
      out.push({ line, page: i, edge });
    }
  });
  return out;
}
/** W-1101: the lines of prose a page needs before a number beside them is in its margin. */
const SIDE_FOLIO_MIN_LINES = 5;

interface PageShape {
  rows: Row[];
  pitch: number;
  size: number;
  style: string;
  bodyTop?: number;
  bodyBottom?: number;
}

/**
 * The body's size and style are the book's (the ones carrying the most characters), since a
 * sparse page can be dominated by its own running head. The book's median line spacing backs
 * up the page's own (W-17).
 */
function bookShape(pages: PageLines[]): { size: number; style: string; pitch: number } {
  const sizes = new Map<number, number>();
  const styles = new Map<string, number>();
  const pitches: number[] = [];
  for (const page of pages) {
    for (const line of page.lines) {
      const chars = line.text.length;
      sizes.set(line.size, (sizes.get(line.size) ?? 0) + chars);
      const st = lineStyle(line);
      styles.set(st, (styles.get(st) ?? 0) + chars);
    }
    if (page.lines.length >= BODY_EDGE_MIN_ROWS) pitches.push(linePitch(page.lines));
  }
  pitches.sort((a, b) => a - b);
  return {
    size: argMax(sizes) ?? 0,
    style: argMax(styles) ?? "",
    pitch: pitches[Math.floor(pitches.length / 2)] ?? 0,
  };
}

function pageShape(
  rows: Row[],
  page: PageLines,
  book: { size: number; style: string; pitch: number },
): PageShape {
  // Our reading: the smaller of the page's and the book's spacing, so a widely spaced page
  // (a contents page) does not hide the gap under its running head.
  const own = rows.length >= BODY_EDGE_MIN_ROWS ? linePitch(page.lines) : 0;
  const pitch = own > 0 && book.pitch > 0 ? Math.min(own, book.pitch) : own || book.pitch;
  const shape: PageShape = { rows, pitch, size: book.size, style: book.style };
  // The first and last rows that are not set apart from the body (W-17) are the body's edges.
  const scanTop = edgeRows(rows, "top");
  for (let k = 0; k <= scanTop && k < rows.length; k++) {
    if (k === scanTop || !separated(shape, k, "top")) {
      shape.bodyTop = (rows[k] as Row).top;
      break;
    }
  }
  const scanBottom = edgeRows(rows, "bottom");
  for (let k = rows.length - 1, m = 0; k >= 0; k--, m++) {
    if (m === scanBottom || !separated(shape, k, "bottom")) {
      shape.bodyBottom = (rows[k] as Row).bottom;
      break;
    }
  }
  return shape;
}

/** W-805: rows whose baselines are closer than this share a scan slot (em of the smaller size). */
const SHARED_SLOT_EM = 0.5;
/** W-805: rows whose baselines are closer than this are pieces of one line (em of the smaller size). */
const SAME_BASELINE_EM = 0.1;

/**
 * W-805 (WP-AN): how many rows at a page edge W-17 looks at: FURNITURE_SCAN_LINES slots, where
 * the second row from the edge shares the edge row's slot when their heights overlap and their
 * baselines are SAME_BASELINE_EM to SHARED_SLOT_EM of the smaller size apart (a running head with
 * its date or number drawn a point off its baseline is one line of furniture, not two). Only the
 * edge row's slot is shared; rows on one baseline are pieces of one line and share nothing, and the
 * row that sharing brings into the scan is looked at only when it is a bare folio: a body line,
 * a repeated table head or a listing's line numbers further in stay out of the scan as before.
 * (Changed with W-18's five digits) A bare folio in a larger size than the row it stands beside (a
 * web address) shares that row's slot, on its baseline too: it is a row of its own, and in a foot of
 * two lines it was the third. The small line numbers beside a listing are not looked at.
 */
function edgeRows(rows: Row[], edge: "top" | "bottom"): number {
  const at = (k: number) => rows[edge === "top" ? k : rows.length - 1 - k] as Row;
  let slots = 0;
  let k = 0;
  for (; k < rows.length; k++) {
    const row = at(k);
    const prev = k > 0 ? at(k - 1) : undefined;
    const apart = prev ? Math.abs(row.baseline - prev.baseline) : 0;
    const em = prev ? Math.min(row.size, prev.size) : 0;
    const shared =
      prev !== undefined &&
      row.top < prev.bottom &&
      prev.top < row.bottom &&
      apart < SHARED_SLOT_EM * em &&
      ((k === 1 && apart >= SAME_BASELINE_EM * em) || (row.size > prev.size && bareFolio(row)));
    if (!shared) slots++;
    if (slots > FURNITURE_SCAN_LINES) break;
    if (k >= FURNITURE_SCAN_LINES && !bareFolio(row)) break;
  }
  return k;
}

/** W-805: a row that is a page number alone (arabic or roman digits, nothing else). */
function bareFolio(row: Row): boolean {
  const text = row.lines
    .map((l) => l.text)
    .join(" ")
    .trim();
  return /^\d{1,5}$/u.test(text) || isRoman(text);
}

/**
 * W-17: a row is set apart from the body when the next row towards the body is at least
 * FURNITURE_GAP_LP × LP away (baseline to baseline), or it differs in size or style. The page's
 * median line spacing stands in for LP, since book statistics are not known yet.
 */
function separated(shape: PageShape, k: number, edge: "top" | "bottom"): boolean {
  const row = shape.rows[k] as Row;
  const next = shape.rows[edge === "top" ? k + 1 : k - 1];
  if (!next) return true;
  const step = Math.abs(next.baseline - row.baseline);
  if (shape.pitch > 0 && step >= FURNITURE_GAP_LP * shape.pitch) return true;
  if (shape.size > 0 && Math.abs(row.size - shape.size) > SAME_SIZE_TOL * shape.size) return true;
  return row.style !== shape.style;
}

function rowsOf(lines: Line[]): Row[] {
  const byRow = new Map<number, Line[]>();
  for (const line of lines) {
    if (line.text === "") continue;
    byRow.set(line.row, [...(byRow.get(line.row) ?? []), line]);
  }
  const rows: Row[] = [];
  for (const group of byRow.values()) {
    const main = group.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    rows.push({
      lines: group,
      top: Math.min(...group.map((l) => l.box.y)),
      bottom: Math.max(...group.map((l) => l.box.y + l.box.height)),
      baseline: main.baseline,
      size: main.size,
      style: lineStyle(main),
    });
  }
  return rows.sort((a, b) => a.baseline - b.baseline || a.top - b.top);
}

function lineStyle(line: Line): string {
  const counts = new Map<string, number>();
  for (const r of line.runs) {
    const key = `${r.style.bold ? "b" : ""}${r.style.italic ? "i" : ""}${r.style.smallCaps ? "c" : ""}`;
    counts.set(key, (counts.get(key) ?? 0) + r.text.length);
  }
  return argMax(counts) ?? "";
}

/** The median baseline step from a line to the next line below that overlaps it horizontally. */
function linePitch(lines: Line[]): number {
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline);
  const steps: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i] as Line;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j] as Line;
      const step = b.baseline - a.baseline;
      if (step < 0.5 * Math.min(a.size, b.size)) continue;
      const overlap =
        Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x);
      if (overlap <= 0) continue;
      steps.push(step);
      break;
    }
  }
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)] ?? 0;
}

// ---------------------------------------------------------------------------------------------
// W-18 page numbers

interface Folio {
  text: string;
  roman: boolean;
  value: number;
  key: string;
}

/** W-18: a section number without a stop can count with the pages. The
 * printed contents pairs the heading with the actual folio at the foot. */
function listedSections(
  pages: PageLines[],
  candidates: Candidate[],
  body: number,
  labels: string[] | undefined,
): Set<Line> {
  const heads = new Map<string, Candidate[]>();
  const foot = new Map<number, string>();
  const keep = new Set<Line>();
  if (!(body > 0)) return keep;
  for (const c of candidates) {
    const text = c.line.text.trim();
    // More than one bare number at the foot leaves the folio uncertain.
    if (c.edge === "bottom" && /^\d{1,5}$/u.test(text))
      foot.set(c.page, foot.has(c.page) ? "" : text);
    if (
      c.edge !== "top" ||
      c.line.size < HEADING_SIZE_RATIO * body ||
      !/^\d{1,3}\s+\p{L}/u.test(text) ||
      !c.line.runs.every((r) => r.style.bold || !r.text.trim())
    )
      continue;
    // Preserve an exact PDF page label before testing an inferred footer.
    const label = labels?.[c.page];
    const tokens = text.split(/\s+/u).map(stripPunctuation).filter(Boolean);
    if (label && (tokens[0] === label || tokens.at(-1) === label)) continue;
    const list = heads.get(text) ?? [];
    list.push(c);
    heads.set(text, list);
  }
  if (!heads.size || !foot.size) return keep;
  for (const [i, p] of pages.entries())
    for (const l of p.lines) {
      const found = heads.get(l.text.trim());
      if (!found) continue;
      const n = p.lines
        .find(
          (o) =>
            o.row === l.row && o.box.x >= l.box.x + l.box.width && /^\d{1,5}$/u.test(o.text.trim()),
        )
        ?.text.trim();
      if (!n || n === l.text.trim().split(/\s+/u)[0]) continue;
      for (const c of found) if (c.page > i && foot.get(c.page) === n) keep.add(c.line);
    }
  return keep;
}

function pageNumbers(
  candidates: Candidate[],
  pageCount: number,
  labels: string[] | undefined,
): Map<Line, Folio> {
  const found: Array<{ line: Line; page: number; folios: Folio[] }> = [];
  const occurrences = new Map<string, Set<number>>();
  const pagesByKey = new Map<string, Set<number>>();
  for (const c of candidates) {
    if (wordCount(c.line.text) > RUNNING_HEAD_MAX_WORDS) continue;
    const tokens = c.line.text.split(/\s+/).map(stripPunctuation).filter(Boolean);
    if (tokens.length === 0) continue;
    // W-18 (changed in WP-H round): a first number with a full stop and words after it ("1.
    // Introduction", "2. How understanding has advanced since 2021") is a section number, not a
    // folio: a report with a section a page counts up like one. Its last token still may be.
    const enumerated =
      tokens.length > 1 && /^\d{1,3}\.$/.test(c.line.text.trim().split(/\s+/)[0] ?? "");
    const ends =
      tokens.length === 1
        ? [tokens[0] as string]
        : enumerated
          ? [tokens.at(-1) as string]
          : [tokens[0], tokens.at(-1)];
    const folios: Folio[] = [];
    for (const token of ends as string[]) {
      const label = labels?.[c.page];
      if (label && token === label) {
        folios.push({ text: token, roman: isRoman(token), value: 0, key: "label" });
      }
      if (/^\d{1,5}$/.test(token)) {
        const value = Number(token);
        folios.push({ text: token, roman: false, value, key: `arabic:${value - c.page}` });
      } else if (isRoman(token)) {
        const value = romanValue(token);
        folios.push({ text: token, roman: true, value, key: `roman:${value - c.page}` });
      }
    }
    if (folios.length === 0) continue;
    found.push({ line: c.line, page: c.page, folios });
    if (tokens.length > 1) {
      const text = c.line.text.trim();
      const pages = occurrences.get(text) ?? new Set<number>();
      pages.add(c.page);
      occurrences.set(text, pages);
    }
  }
  // W-18: the year in a fixed running head can count up from a date in a table.
  // Compare the complete text, digits included, so a changing folio still counts.
  const fixed = new Set<string>();
  for (const [text, pages] of occurrences) {
    if (pages.size >= RUNNING_HEAD_MIN_REPEAT && repeatsInWindow([...pages].sort((a, b) => a - b)))
      fixed.add(text);
  }
  for (const { line, page, folios } of found) {
    for (const f of folios) {
      if (f.key !== "label" && fixed.has(line.text.trim())) continue;
      const set = pagesByKey.get(f.key) ?? new Set<number>();
      set.add(page);
      pagesByKey.set(f.key, set);
    }
  }
  // Our reading of "at least PAGENUM_MIN_PAGES pages or PAGENUM_MIN_FRACTION of pages": either
  // is enough, but never fewer than two pages, so a lone number on a short document is kept.
  const min = Math.min(PAGENUM_MIN_PAGES, Math.max(2, Math.ceil(PAGENUM_MIN_FRACTION * pageCount)));
  const out = new Map<Line, Folio>();
  for (const { line, folios } of found) {
    const ok = folios.find((f) => (pagesByKey.get(f.key)?.size ?? 0) >= min);
    if (ok) out.set(line, ok);
  }
  return out;
}

/** W-1843: the word of a line that is one word and a number ("Figure 2"), in lower case. */
function labelWord(line: Line): string | undefined {
  return /^(\p{L}{3,})\.?\s+\p{Nd}{1,4}[.:]?$/u.exec(line.text.trim())?.[1]?.toLowerCase();
}

/**
 * W-1843: the lines that label numbers of their own: the label is printed on one page only (a
 * chapter's running head, "Chapter 2", is on several), and on at least as many pages as set its
 * word with a page number, the word stands with a number that is not one.
 */
function labelLines(pages: PageLines[], numbers: ReadonlyMap<Line, Folio>): Set<Line> {
  const byWord = new Map<string, Line[]>();
  const pagesOf = new Map<string, Set<number>>();
  for (const page of pages)
    for (const line of page.lines) {
      const word = labelWord(line);
      if (!word) continue;
      const lines = byWord.get(word);
      if (lines) lines.push(line);
      else byWord.set(word, [line]);
      const key = repeatedLabel(line);
      pagesOf.set(key, (pagesOf.get(key) ?? new Set<number>()).add(page.index));
    }
  const out = new Set<Line>();
  for (const lines of byWord.values()) {
    const folios = lines.filter((l) => numbers.has(l));
    const folio = new Set(folios.map((l) => l.pageIndex));
    // A folio's number is its page's place or above ("Page 3" on the third page); "Table 1" there
    // is below it, and may count on with the pages for a while.
    const counts = new Set(folios.map(labelOffset).filter((d) => d >= 1));
    const own = new Set(
      lines.filter((l) => !numbers.has(l) && !counts.has(labelOffset(l))).map((l) => l.pageIndex),
    );
    if (folio.size === 0 || own.size < folio.size) continue;
    for (const l of lines) if (pagesOf.get(repeatedLabel(l))?.size === 1) out.add(l);
  }
  return out;
}

/** W-1843: a label's number less its page's index: one distance for all of a book's folios. */
function labelOffset(line: Line): number {
  const digits = /\p{Nd}+(?=[.:]?$)/u.exec(line.text.trim())?.[0] ?? "";
  return digitsValue(digits) - line.pageIndex;
}

/** W-1843: a label's text, to tell whether it is printed again. */
function repeatedLabel(line: Line): string {
  return line.text.trim().toLowerCase().replace(/[.:]/g, "");
}

const ROMAN = /^(?=[ivxlcdm]+$)m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;

function isRoman(token: string): boolean {
  const lower = token.toLowerCase();
  // All one case, as printed folios are.
  if (token !== lower && token !== token.toUpperCase()) return false;
  return lower !== "" && ROMAN.test(lower);
}

function romanValue(token: string): number {
  const values: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  const s = token.toLowerCase();
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = values[s[i] as string] ?? 0;
    const next = values[s[i + 1] as string] ?? 0;
    total += v < next ? -v : v;
  }
  return total;
}

function toRoman(value: number): string {
  const table: Array<[number, string]> = [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ];
  let out = "";
  let n = value;
  for (const [v, s] of table) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}

/**
 * W-104 labels: the PDF's page label, else the printed number, else that number's offset
 * carried to pages where the folio is missing (chapter openings), else the physical index.
 */
function numbering(
  pageCount: number,
  printed: Map<number, Folio>,
  labels: string[] | undefined,
): PageNumbering[] {
  const numbered = [...printed.entries()]
    .filter(([, f]) => f.key !== "label")
    .sort((a, b) => a[0] - b[0]);
  const out: PageNumbering[] = [];
  for (let i = 0; i < pageCount; i++) {
    const folio = printed.get(i);
    const label = labels?.[i];
    if (label) {
      out.push({
        pageIndex: i,
        label,
        printed: folio?.text,
        source: "pdf-label",
        roman: isRoman(label),
      });
      continue;
    }
    if (folio) {
      out.push({
        pageIndex: i,
        label: folio.text,
        printed: folio.text,
        source: "printed",
        roman: folio.roman,
      });
      continue;
    }
    // The nearest numbered page lends its offset (the one before on a tie), except that the
    // page just before a switch from Roman to Arabic folios belongs to the new sequence when
    // the next page's number reaches back to it (the main matter's unnumbered first page).
    const before = numbered.findLast(([p]) => p < i);
    const after = numbered.find(([p]) => p > i);
    let near = before ?? after;
    if (before && after) {
      const db = i - before[0];
      const da = after[0] - i;
      const switches = before[1].roman !== after[1].roman;
      if (da < db || (switches && da <= db && after[1].value - da >= 1)) near = after;
    }
    if (near) {
      const [p, f] = near;
      const value = f.value + (i - p);
      if (value >= 1) {
        const upper = f.text === f.text.toUpperCase() && f.roman;
        const text = f.roman
          ? upper
            ? toRoman(value).toUpperCase()
            : toRoman(value)
          : String(value);
        out.push({ pageIndex: i, label: text, source: "offset", roman: f.roman });
        continue;
      }
    }
    out.push({ pageIndex: i, label: String(i + 1), source: "index", roman: false });
  }
  unlistRepeats(out);
  return out;
}

/**
 * W-104 (changed in check round): no number appears twice in the page list. Of the pages that
 * share a number (Roman numerals compared by value, so a licence's "II" repeats the preface's
 * "ii"), the list keeps the one whose number is surest (the PDF label, then a printed folio,
 * then an offset, then the bare index), the first on a tie; the others keep their markers.
 */
export function unlistRepeats(out: PageNumbering[]): void {
  const rank = { "pdf-label": 0, printed: 1, offset: 2, index: 3 } as const;
  const key = (n: PageNumbering) =>
    n.roman && isRoman(n.label) ? `r${romanValue(n.label)}` : n.label.trim().toLowerCase();
  const best = new Map<string, PageNumbering>();
  for (const n of out) {
    const b = best.get(key(n));
    if (!b || rank[n.source] < rank[b.source]) best.set(key(n), n);
  }
  for (const n of out) n.listed = best.get(key(n)) === n;
}

// ---------------------------------------------------------------------------------------------
/**
 * W-22 (changed in WP-G): a piece of a row of text set in its size, nearer the next piece
 * than a column gutter (`GUTTER_MIN_EM` × size): a word of a justified line that S3 cut at a wide
 * gap ("superhydrophobic" on every page of a paper about it), not a mark drawn over the page.
 */
function inTextRow(line: Line, lines: Line[]): boolean {
  const size = line.size;
  return lines.some(
    (o) =>
      o !== line &&
      o.row === line.row &&
      !o.furniture &&
      Math.abs(o.size - size) <= SAME_SIZE_TOL * size &&
      Math.abs(o.baseline - line.baseline) <= SAME_ROW_EM * size &&
      Math.max(o.box.x - (line.box.x + line.box.width), line.box.x - (o.box.x + o.box.width)) <=
        GUTTER_MIN_EM * size,
  );
}

/**
 * W-402: a line that reads as text, not a field label: at least ARTIFACT_SENTENCE_MIN_WORDS
 * words that end in a full stop, or ARTIFACT_SENTENCE_LONG_WORDS words (a line from inside a
 * paragraph). Case is not asked: German sets its nouns, and so most of a source line, in capitals.
 */
function readsAsText(text: string): boolean {
  const words = proseWords(text, /\p{L}/u);
  if (words < ARTIFACT_SENTENCE_MIN_WORDS) return false;
  return /[.!?。！？]["'”’)]*$/u.test(text.trim()) || words >= ARTIFACT_SENTENCE_LONG_WORDS;
}

/** Letters and digits only, lowercased. */
function alnum(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * W-402 (new in WP-S2): a line repeated on most pages that sits in the page's body (clear of the
 * outer `LEDGER_EDGE_SHARE` top and bottom, where stamps such as "Downloaded from …" go) and is
 * drawn over no other line is the document's own text set again on each page (a fact-sheet
 * series' shared opening paragraph, a chart's "Source: …" under each figure), not a mark laid
 * over the page. A mark in the body is drawn across the text. Only a line that reads as text
 * (`readsAsText`) is kept so: a form copied on several pages repeats its short field
 * labels, which stay with W-22. A line whose text the page
 * prints again in another line (a label drawn twice, once as a copy) is left to W-22 as before.
 */
function inTextFlow(line: Line, page: PageLines): boolean {
  const { box } = line;
  const h = page.height;
  if (!(h > 0) || !readsAsText(line.text)) return false;
  if (box.y < LEDGER_EDGE_SHARE * h || box.y + box.height > (1 - LEDGER_EDGE_SHARE) * h)
    return false;
  const key = alnum(line.text);
  if (key && page.lines.some((o) => o !== line && alnum(o.text).includes(key))) return false;
  return !page.lines.some(
    (o) =>
      o !== line &&
      o.text.trim() !== "" &&
      o.box.x < box.x + box.width &&
      box.x < o.box.x + o.box.width &&
      o.box.y < box.y + box.height &&
      box.y < o.box.y + o.box.height,
  );
}

/**
 * W-2096: the short last line of a paragraph that is printed again on other pages. The line right
 * above it is repeated too, stays because it reads as text (`inTextFlow`), is of the same size,
 * starts where this one does (or further in, a first line) and runs further to the right. No line
 * is drawn over this one.
 */
function endsRepeatedText(line: Line, page: PageLines, repeats: (o: Line) => boolean): boolean {
  const { box, size } = line;
  const end = (l: Line) => l.box.x + l.box.width;
  const others = page.lines.filter(
    (o) => o !== line && o.text.trim() !== "" && o.box.x < end(line) && box.x < end(o),
  );
  if (others.some((o) => Math.abs(o.baseline - line.baseline) < 0.5 * size)) return false;
  let above: Line | undefined;
  for (const o of others)
    if (o.baseline < line.baseline && o.baseline > (above?.baseline ?? -Infinity)) above = o;
  return (
    above !== undefined &&
    line.baseline - above.baseline <= HEAD_WRAP_GAP * size &&
    Math.abs(above.size - size) <= SAME_SIZE_TOL * size &&
    above.box.x >= box.x - SAME_SIZE_TOL * size &&
    end(above) > end(line) &&
    repeats(above) &&
    inTextFlow(above, page)
  );
}

/**
 * W-1760: whether a text repeated from page to page has no height of its own: at most half of its
 * pages set it at one distance from the top (or from the bottom) of the page. A mark is laid at
 * the same height on every page, on the left or the right.
 */
function setAtManyHeights(
  byPage: Map<number, Set<string>> | undefined,
  heights: ReadonlyMap<number, number>,
): boolean {
  if (!byPage) return false;
  const share = (up: boolean) => {
    const at: { page: number; y: number }[] = [];
    for (const [page, places] of byPage)
      for (const place of places) {
        const y = 2 * Number(place.split(",")[1]);
        at.push({ page, y: up ? (heights.get(page) ?? 0) - y : y });
      }
    at.sort((a, b) => a.y - b.y);
    // The copies within the tolerance of each one, top to bottom: a window that only moves on.
    const held = new Map<number, number>();
    let most = 0;
    let from = 0;
    let to = 0;
    for (const a of at) {
      for (let n = at[to]; n && n.y - a.y <= MARK_HEIGHT_TOL; n = at[++to])
        held.set(n.page, (held.get(n.page) ?? 0) + 1);
      for (let n = at[from]; n && a.y - n.y > MARK_HEIGHT_TOL; n = at[++from]) {
        const left = (held.get(n.page) ?? 0) - 1;
        if (left > 0) held.set(n.page, left);
        else held.delete(n.page);
      }
      most = Math.max(most, held.size);
    }
    return most;
  };
  return Math.max(share(false), share(true)) <= byPage.size / 2;
}

/**
 * W-1760: a line of a paragraph: the next line above or below is text of its size at a
 * paragraph's distance, starts or ends within `COLUMN_NARROW_GUTTER_EM` of where it does, and no line is
 * drawn over it.
 */
function inParagraph(line: Line, lines: Line[]): boolean {
  const size = line.size;
  const crosses = (o: Line) =>
    o.box.x < line.box.x + line.box.width && line.box.x < o.box.x + o.box.width;
  const others = lines.filter((o) => o !== line && o.text.trim() !== "" && crosses(o));
  if (others.some((o) => Math.abs(o.baseline - line.baseline) < 0.5 * size)) return false;
  return others.some(
    (o) =>
      !o.furniture &&
      Math.abs(o.size - size) <= SAME_SIZE_TOL * size &&
      Math.abs(o.baseline - line.baseline) <= HEAD_WRAP_GAP * size &&
      (Math.abs(o.box.x - line.box.x) <= COLUMN_NARROW_GUTTER_EM * size ||
        Math.abs(o.box.x + o.box.width - line.box.x - line.box.width) <=
          COLUMN_NARROW_GUTTER_EM * size) &&
      wordCount(o.text) >= ARTIFACT_SENTENCE_MIN_WORDS,
  );
}

/**
 * W-2364: a short heading that comes again and again down the pages ("Example", "Poem"): it stands
 * clear of the outer `LEDGER_EDGE_SHARE` at the top and bottom, on a row of its own, with the text
 * it heads close below it and a wider gap above, and it is larger than that text, bold, or starts
 * at its left edge (a small advertisement mark or a licence sign does none of these). Asked of a
 * text with no height of its own (W-1760), which a mark has.
 */
function headsText(line: Line, page: PageLines, repeats: (l: Line) => boolean): boolean {
  const { box, size } = line;
  const h = page.height;
  if (!(h > 0) || box.y < LEDGER_EDGE_SHARE * h) return false;
  if (box.y + box.height > (1 - LEDGER_EDGE_SHARE) * h) return false;
  const others = page.lines.filter((o) => o !== line && !o.furniture && o.text.trim() !== "");
  if (others.some((o) => Math.abs(o.baseline - line.baseline) < 0.5 * size)) return false;
  const crossing = others.filter(
    (o) => o.box.x < box.x + box.width && box.x < o.box.x + o.box.width,
  );
  const above = crossing.filter((o) => o.baseline < line.baseline).map((o) => o.baseline);
  const next = crossing
    .filter((o) => o.baseline > line.baseline)
    .sort((a, b) => a.baseline - b.baseline)[0];
  if (!next) return false;
  const tol = SAME_SIZE_TOL * size;
  // The first line of a label of two lines ("May have an attic / or basement") heads nothing.
  if (Math.abs(next.size - size) <= tol && repeats(next)) return false;
  const heads =
    size > next.size + tol ||
    Math.abs(next.box.x - box.x) <= tol ||
    (size >= next.size - tol && line.runs.every((r) => r.style.bold || !r.text.trim()));
  if (!heads) return false;
  const under = next.baseline - line.baseline;
  const over = above.length ? line.baseline - Math.max(...above) : Number.POSITIVE_INFINITY;
  return under <= 3 * size && over > under;
}

/**
 * W-2362: the labels of a form at a page edge ("Site:", "Programme:"): a short line that ends in a
 * colon, with its value beside it or on the line under it, and values that differ from page to
 * page. A running head says one thing; the first line of a two-line head that ends in a
 * colon ("Reading maps:" over the same subtitle on each page) has the same line under it.
 */
function fieldLabels(pages: PageLines[], candidates: Candidate[]): Set<Line> {
  const found = new Map<string, Array<{ line: Line; value: string }>>();
  for (const { line: l, page } of candidates) {
    if (l.furniture || !/\p{L}.*[:：]$/u.test(l.text.trim())) continue;
    const near = (pages[page]?.lines ?? []).filter(
      (o) =>
        o !== l && /\p{L}/u.test(o.text) && Math.abs(o.size - l.size) <= SAME_SIZE_TOL * l.size,
    );
    const beside = near
      .filter((o) => Math.abs(o.baseline - l.baseline) <= SAME_ROW_EM * l.size && o.box.x > l.box.x)
      .sort((a, b) => a.box.x - b.box.x)[0];
    const under = near
      .filter(
        (o) =>
          o.baseline > l.baseline + 0.5 * l.size &&
          o.baseline - l.baseline <= HEAD_WRAP_GAP * l.size &&
          Math.abs(o.box.x - l.box.x) <= SAME_SIZE_TOL * l.size,
      )
      .sort((a, b) => a.baseline - b.baseline)[0];
    const value = beside ?? under;
    const key = repeatKey(l.text);
    if (key)
      found.set(key, [
        ...(found.get(key) ?? []),
        { line: l, value: value ? alnum(value.text) : "" },
      ]);
  }
  const out = new Set<Line>();
  for (const list of found.values()) {
    const values = new Set(list.map((o) => o.value).filter(Boolean));
    if (values.size >= RUNNING_HEAD_MIN_REPEAT) for (const o of list) out.add(o.line);
  }
  return out;
}

/**
 * W-2363: the lines of the paragraph that ends at this repeated line: the furniture lines above it
 * and itself, when the paragraph starts with a line that is not furniture. The lines are of one
 * size, no further apart than a paragraph's lines, and start at one left edge (the first may be
 * set further in); each line above holds at least `ARTIFACT_SENTENCE_MIN_WORDS` words. A line with
 * the page's number on its row is a running foot, however close to the text it stands.
 */
function endOfParagraph(line: Line, lines: Line[]): Line[] | undefined {
  const folio = lines.some(
    (o) =>
      o.furniture === "page-number" &&
      Math.abs(o.baseline - line.baseline) <= SAME_ROW_EM * line.size,
  );
  if (folio) return undefined;
  const stack: Line[] = [];
  for (let l = line; ; ) {
    if (!l.furniture) return stack;
    if (l.furniture !== "running-head") return undefined;
    stack.push(l);
    let above: Line | undefined;
    for (const o of lines)
      if (
        o.text.trim() !== "" &&
        o.baseline < l.baseline - 0.5 * l.size &&
        o.box.x < l.box.x + l.box.width &&
        l.box.x < o.box.x + o.box.width &&
        o.baseline > (above?.baseline ?? Number.NEGATIVE_INFINITY)
      )
        above = o;
    if (
      !above ||
      l.baseline - above.baseline > HEAD_WRAP_GAP * l.size ||
      Math.abs(above.size - l.size) > SAME_SIZE_TOL * l.size ||
      above.box.x < l.box.x - SAME_SIZE_TOL * l.size ||
      wordCount(above.text) < ARTIFACT_SENTENCE_MIN_WORDS
    )
      return undefined;
    l = above;
  }
}

/**
 * W-2095: the words of a text that hold a character `of` the kind asked for, whatever its script.
 * Chinese, Japanese, Thai, Lao, Khmer, Burmese and Tibetan put no space between words, so a line
 * of one of them is one piece between spaces: a run of theirs counts a word for every
 * `CJK_WORD_CHARS` or `UNSPACED_WORD_CHARS` characters.
 */
function proseWords(text: string, of: RegExp): number {
  let words = 0;
  const spaced = text.replace(UNSPACED_RUN, (run) => {
    words += Math.ceil(
      [...run].length / (CJK_CHAR.test(run) ? CJK_WORD_CHARS : UNSPACED_WORD_CHARS),
    );
    return " ";
  });
  return words + spaced.split(/\s+/).filter((w) => of.test(w)).length;
}

/**
 * W-1883: an entry of a list set in columns: level with it, clear of it on the left or the right,
 * stands a piece that is a number and nothing else (the entry's own, or the page it is on), in a
 * column of `NUMBER_COLUMN_MIN` such pieces, the next at most `NUMBER_STEP_MAX_EM` away (a page
 * number beside a running head is far from the numbers of the page's formulas), with no other text
 * nearer to it, and no line is drawn over it. A mark laid over the page has no number of its own.
 */
function inNumberedRow(line: Line, lines: Line[]): boolean {
  const { box, size } = line;
  const end = (l: Line) => l.box.x + l.box.width;
  const others = lines.filter((o) => o !== line && o.text.trim() !== "");
  const level = (o: Line) => Math.abs(o.baseline - line.baseline) <= SAME_ROW_EM * size;
  const row = others.filter(level);
  if (row.some((o) => o.box.x < end(line) && box.x < end(o))) return false;
  const gap = (a: Line, b: Line) => Math.max(b.box.x - end(a), a.box.x - end(b));
  const numbers = others.filter(
    (o) => !o.furniture && /^[(（]?(?:\p{Nd}+|[ivxlcdm]+)[)）.．]?$/iu.test(o.text.trim()),
  );
  return numbers.some((n) => {
    if (!level(n)) return false;
    // "3. A sentence" beside a mark: the number is the sentence's.
    if (!row.every((o) => numbers.includes(o) || gap(o, n) >= gap(line, n))) return false;
    const column = numbers.filter(
      (o) =>
        Math.abs(o.box.x - n.box.x) <= SAME_ROW_EM * size ||
        Math.abs(end(o) - end(n)) <= SAME_ROW_EM * size,
    );
    return (
      column.length >= NUMBER_COLUMN_MIN &&
      column.some((o) => o !== n && Math.abs(o.baseline - n.baseline) <= NUMBER_STEP_MAX_EM * size)
    );
  });
}

/**
 * W-403 (new in WP-S2): a sentence is no running title. A piece that holds a web address, or
 * that runs to `NOTE_MIN_WORDS` words and ends in a full stop after a word, is a footnote or a
 * body line that happens to share a row with the page number ("See the company's website, 7
 * April 2026, https://….  18"), not the title beside a folio.
 */
export function noteLike(text: string): boolean {
  const t = text.trim();
  if (/\bhttps?:\/\/|\bwww\.\p{L}/iu.test(t)) return true;
  return wordCount(t) >= NOTE_MIN_WORDS && /\p{L}{2,}\.$/u.test(t);
}

// W-19 running heads, W-22 watermarks

/** W-19: lowercase, digits to "#", punctuation and spaces stripped. */
export function normaliseHead(text: string): string {
  return text
    .toLowerCase()
    .replace(/\p{Nd}+/gu, "#")
    .replace(/[^\p{L}#]/gu, "");
}

/**
 * W-19's key for repetition. (Changed in WP-E) A line of several numbers and nothing else keeps
 * its digits: folded, every changelog version heading at the top of its page ("3.9.4 2.34.0
 * (2026-05-11)") is the same key, and repeats by its count of numbers, not by its text. One
 * number alone ("1.0" before a head's title) still folds.
 */
function repeatKey(text: string): string {
  const key = normaliseHead(text);
  if (!key || /\p{L}/u.test(key) || wordCount(text) < 2) return key;
  return text.replace(/\s+/g, "");
}

/** W-22 keeps the digits: "Licensed to x@y.z" is the same line everywhere. */
function normaliseWatermark(text: string): string {
  const key = text.toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");
  return (key.match(/\p{L}/gu)?.length ?? 0) >= 3 ? key : "";
}

/** "I Down the Rabbit-Hole", "Chapter 3: Title" → the title, for matching running heads. */
function stripEnumerator(text: string): string {
  return text
    .trim()
    .replace(/^(?:(?:chapter|part|book|letter|section)\s+)?(?:\d+|[ivxlcdm]+)\b[.:)]?\s+/i, "");
}

/**
 * W-2087 (new in WP-HR): a heading lower on the page, in type at least HEADING_SIZE_RATIO times
 * this line's, says the same words. The heading may wrap (HEADING_MAX_LINES), and one of the two
 * may leave out the section's number, but two different numbers are two sections.
 */
function saidBelow(head: Line, lines: Line[]): boolean {
  const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const want = plain(head.text);
  const bare = plain(stripEnumerator(head.text));
  if (!/\p{L}{3}/u.test(bare)) return false;
  const below = lines.filter(
    (l) => !l.furniture && l.baseline > head.baseline && l.size >= HEADING_SIZE_RATIO * head.size,
  );
  return below.some((l, k) => {
    let text = "";
    for (let n = 0; n < HEADING_MAX_LINES; n++) {
      const next = below[k + n];
      const last = below[k + n - 1];
      if (!next) break;
      if (last && next.baseline - last.baseline > HEAD_WRAP_GAP * next.size) break;
      if (Math.abs(next.size - l.size) > SAME_SIZE_TOL * l.size) break;
      text += `${text ? " " : ""}${next.text}`;
      const got = plain(text);
      if (got === want || got === bare || plain(stripEnumerator(text)) === want) return true;
    }
    return false;
  });
}

/**
 * W-2087: the heading under the head may turn out to be a picture's own lettering (S16), and is not
 * in the text then. The head is the only text that names the section, and comes back.
 */
export function giveBackHeads(pages: PageLines[]): void {
  for (const page of pages) {
    const text = page.lines.filter((l) => !l.float);
    for (const l of page.lines) {
      if (l.furnitureRule !== "W-2087" || saidBelow(l, text)) continue;
      l.furniture = undefined;
      l.furnitureRule = undefined;
    }
  }
}

/** W-2133: a title without its spaces and signs; unlike `normaliseHead`, its numbers count. */
const headTitle = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");

/**
 * W-2133: the titles that the outline gives to page after page (at most two pages apart, a left or
 * right page's head). Such an outline names the running heads, not the headings. Titles that differ
 * in a number only ("Psalm 82", "Psalm 94") are different titles.
 */
function headTitles(targets: Array<{ title: string; pageIndex: number }>): Set<string> {
  const pagesOf = new Map<string, Set<number>>();
  for (const t of targets) {
    const key = headTitle(t.title);
    pagesOf.set(key, (pagesOf.get(key) ?? new Set<number>()).add(t.pageIndex));
  }
  const span = 2 * (RUNNING_HEAD_MIN_REPEAT - 1);
  const every = (pages: number[]) =>
    pages.some((p, i) => (pages[i + RUNNING_HEAD_MIN_REPEAT - 1] ?? Infinity) - p <= span);
  return new Set(
    [...pagesOf].filter(([, p]) => every([...p].sort((a, b) => a - b))).map(([key]) => key),
  );
}

/** W-19 (WP-F round): the candidate lines that are the heading an outline entry points at. */
function outlineHeadings(
  pages: PageLines[],
  candidates: Candidate[],
  targets: Array<{ title: string; pageIndex: number }>,
): Set<Line> {
  const out = new Set<Line>();
  if (!targets.length) return out;
  const byPage = new Map<number, Candidate[]>();
  for (const c of candidates) byPage.set(c.page, [...(byPage.get(c.page) ?? []), c]);
  // A page's rows, by baseline (a numbered head comes as "1.0" and "Introduction").
  const rowsOf = (lines: Line[]) => {
    const rows: Line[][] = [];
    for (const l of [...lines].sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x)) {
      const row = rows.find((r) => Math.abs((r[0] as Line).baseline - l.baseline) <= 1);
      if (row) row.push(l);
      else rows.push([l]);
    }
    return rows;
  };
  const keyOf = (row: Line[]) =>
    normaliseHead(
      row
        .slice()
        .sort((a, b) => a.box.x - b.box.x)
        .map((l) => l.text)
        .join(" "),
    );
  const repeated = headTitles(targets);
  for (const t of targets) {
    if (repeated.has(headTitle(t.title))) continue;
    const keys = new Set([normaliseHead(t.title), normaliseHead(stripEnumerator(t.title))]);
    keys.delete("");
    const page = pages[t.pageIndex];
    const cands = byPage.get(t.pageIndex) ?? [];
    if (!page || !keys.size || !cands.length) continue;
    const mine = new Set(cands.map((c) => c.line));
    const body = page.lines.filter((l) => !mine.has(l) && !l.furniture);
    if (rowsOf(body).some((r) => keys.has(keyOf(r)))) continue;
    for (const row of rowsOf(cands.map((c) => c.line)))
      if (keys.has(keyOf(row))) for (const l of row) out.add(l);
  }
  return out;
}

function repeatsInWindow(pages: number[]): boolean {
  for (let i = 0; i + RUNNING_HEAD_MIN_REPEAT - 1 < pages.length; i++) {
    const last = pages[i + RUNNING_HEAD_MIN_REPEAT - 1] as number;
    if (last - (pages[i] as number) < RUNNING_HEAD_MIN_WINDOW) return true;
  }
  return false;
}

function slotKey(c: Candidate, shift = 0): string {
  const run = c.line.runs[0];
  return `${c.edge}|${Math.round(c.line.baseline) + shift}|${Math.round(c.line.size * 4)}|${run?.font ?? ""}`;
}

// ---------------------------------------------------------------------------------------------
// W-21 repeated images

function repeatedImages(pages: PageLines[]): Record<number, string[]> {
  interface Group {
    box: RawImage["box"];
    px: string;
    pages: Set<number>;
    members: Array<{ page: number; image: RawImage }>;
  }
  const groups: Group[] = [];
  const close = (a: RawImage["box"], b: RawImage["box"]) =>
    Math.abs(a.x - b.x) <= REPEAT_IMAGE_POS_TOL &&
    Math.abs(a.y - b.y) <= REPEAT_IMAGE_POS_TOL &&
    Math.abs(a.width - b.width) <= REPEAT_IMAGE_POS_TOL &&
    Math.abs(a.height - b.height) <= REPEAT_IMAGE_POS_TOL;
  // The groups by size in pixels and place, in cells as wide as the tolerance: a book of
  // thousands of image pieces compares each with its neighbours only.
  const cells = new Map<string, number[]>();
  const cell = (at: number) => Math.floor(at / REPEAT_IMAGE_POS_TOL);
  for (const page of pages) {
    for (const image of page.images) {
      const px = `${image.pixelWidth}x${image.pixelHeight}`;
      const [cx, cy] = [cell(image.box.x), cell(image.box.y)];
      let first = Number.POSITIVE_INFINITY;
      for (let x = cx - 1; x <= cx + 1; x++)
        for (let y = cy - 1; y <= cy + 1; y++)
          for (const i of cells.get(`${px}|${x}|${y}`) ?? [])
            if (i < first && close((groups[i] as Group).box, image.box)) first = i;
      let group = groups[first];
      if (!group) {
        group = { box: image.box, px, pages: new Set(), members: [] };
        const key = `${px}|${cx}|${cy}`;
        cells.set(key, [...(cells.get(key) ?? []), groups.length]);
        groups.push(group);
      }
      group.pages.add(page.index);
      group.members.push({ page: page.index, image });
    }
  }
  const min = Math.max(2, REPEAT_IMAGE_MIN_FRACTION * pages.length);
  const out: Record<number, string[]> = {};
  for (const g of groups) {
    if (g.pages.size < min) continue;
    // W-1833: charts of one size at one place, each with its own number, are figures. A banner
    // has a figure's caption beside it on a page or two, not on most.
    const labels = g.members.map((o) => figureLabel(o.image, pages[o.page] as PageLines));
    const own = labels.map((l) => l !== undefined && labels.filter((o) => o === l).length === 1);
    const charts = 2 * own.filter(Boolean).length > own.length;
    for (const [i, { page, image }] of g.members.entries()) {
      if (charts && own[i]) continue;
      if (isOrnament(image, pages[page] as PageLines)) continue;
      // W-1620: scene illustrations share a frame and resolution, not their contents.
      if (sceneImage(pages[page] as PageLines) === image) continue;
      out[page] = [...(out[page] ?? []), image.id];
    }
  }
  return out;
}

/**
 * W-1833: the label ("Figure 3") of the numbered figure caption that starts just under or over an
 * image, when it is large enough to be a figure. Images are compared by place and pixel size
 * alone, which charts exported by one program share; a logo or a background has no number.
 */
function figureLabel(image: RawImage, page: PageLines): string | undefined {
  const { box, mask } = image;
  if (mask) return undefined;
  for (const l of page.lines) {
    const label = CAPTION_START.exec(l.text.trim())?.[0];
    if (!label || KIND_OF_CAPTION(label) !== "figure") continue;
    if (Math.min(box.width, box.height) < FIGURE_MIN_EM * l.size) continue;
    const gap = Math.max(l.box.y - (box.y + box.height), box.y - (l.box.y + l.box.height));
    if (gap < -l.size || gap > (CAPTION_MAX_GAP_LP + 1) * l.size) continue;
    // A label on a line of its own stands at the left of the caption's text under it.
    const right = Math.max(
      ...page.lines
        .filter(
          (o) =>
            Math.abs(o.box.x - l.box.x) <= 1 && Math.abs(o.baseline - l.baseline) <= 2 * l.size,
        )
        .map((o) => o.box.x + o.box.width),
    );
    if (Math.min(right, box.x + box.width) > Math.max(l.box.x, box.x))
      return label.toLowerCase().replace(/[^\p{L}\p{N}.]|\.$/gu, "");
  }
  return undefined;
}

/**
 * W-823 (WP-AO): the text printed on a repeated band (W-21: a coloured strip across a page's
 * edge with the section's name on it) is a running head when the same words stand on such a
 * band on another page too. A line counts as on the band when its box lies inside the image's;
 * the image covers under half the page's height (a band, not a page's background, whose text is
 * the page's own), and the line has letters (a folio on the band stays W-18's). The section's
 * own heading, set in the body, is not on a band and stays.
 */
function bandHeads(
  pages: PageLines[],
  repeated: Record<number, string[]>,
): Array<{ line: Line; underTitle: boolean }> {
  const inside = (l: Line, b: RawImage["box"]) =>
    l.box.x >= b.x - REPEAT_IMAGE_POS_TOL &&
    l.box.y >= b.y - REPEAT_IMAGE_POS_TOL &&
    l.box.x + l.box.width <= b.x + b.width + REPEAT_IMAGE_POS_TOL &&
    l.box.y + l.box.height <= b.y + b.height + REPEAT_IMAGE_POS_TOL;
  const on: Array<{ line: Line; key: string; page: number; band: string }> = [];
  for (const page of pages) {
    const ids = new Set(repeated[page.index] ?? []);
    if (!ids.size) continue;
    const bands = page.images.filter((im) => ids.has(im.id) && im.box.height < page.height / 2);
    for (const line of page.lines) {
      const band = line.furniture ? undefined : bands.find((im) => inside(line, im.box));
      if (!band) continue;
      const key = repeatKey(line.text);
      if (key && /\p{L}/u.test(key)) on.push({ line, key, page: page.index, band: band.id });
    }
  }
  const pagesOf = new Map<string, Set<number>>();
  for (const o of on) pagesOf.set(o.key, (pagesOf.get(o.key) ?? new Set<number>()).add(o.page));
  const repeats = on.filter((o) => (pagesOf.get(o.key)?.size ?? 0) >= 2);
  // W-900 (WP-AS): a band's repeated text is a head only within a heading's length; a notice
  // set on a band at every page's foot (a cookie banner on a printed web page) is a paragraph.
  const perBand = new Map<string, Line[]>();
  for (const o of repeats) {
    const k = `${o.page}:${o.band}`;
    perBand.set(k, [...(perBand.get(k) ?? []), o.line]);
  }
  const headLength = (ls: Line[]) =>
    ls.length <= HEADING_MAX_LINES &&
    ls.reduce((n, l) => n + wordCount(l.text), 0) <= HEADING_MAX_WORDS;
  // W-2365: a band that holds a line of the page's own over the repeated one is the page's title
  // block: what stands under its title ("1. Aims" under each plan's name) is text. A box laid over
  // the text (a web page's pop-up or notice bar) is none: a line of the text crosses its edge.
  const overText = ({ page, band }: (typeof on)[number]) => {
    const p = pages.find((q) => q.index === page);
    const box = p?.images.find((im) => im.id === band)?.box;
    if (!p || !box) return false;
    return p.lines.some((l) => {
      const mid = l.box.y + l.box.height / 2;
      return (
        mid > box.y &&
        mid < box.y + box.height &&
        l.box.x < box.x + box.width &&
        l.box.x + l.box.width > box.x &&
        !inside(l, box)
      );
    });
  };
  const underTitle = (o: (typeof on)[number]) =>
    !overText(o) &&
    on.some(
      (t) =>
        t.page === o.page &&
        t.band === o.band &&
        (pagesOf.get(t.key)?.size ?? 0) < 2 &&
        t.line.baseline < o.line.baseline - 0.5 * o.line.size,
    );
  return repeats
    .filter((o) => headLength(perBand.get(`${o.page}:${o.band}`) ?? []))
    .map((o) => ({ line: o.line, underTitle: underTitle(o) }));
}

/**
 * W-21's exception: a small image centred on the text with text above and below it is a
 * scene-break ornament (W-69), not furniture.
 */
function isOrnament(image: RawImage, page: PageLines): boolean {
  const body = page.lines.filter((l) => !l.furniture);
  if (body.length === 0) return false;
  const left = Math.min(...body.map((l) => l.box.x));
  const right = Math.max(...body.map((l) => l.box.x + l.box.width));
  const centre = image.box.x + image.box.width / 2;
  const size = body.map((l) => l.size).sort((a, b) => a - b)[Math.floor(body.length / 2)] ?? 10;
  const small = image.box.width <= 6 * size && image.box.height <= 3 * size;
  const centred = Math.abs(centre - (left + right) / 2) <= size;
  const above = body.some((l) => l.box.y + l.box.height <= image.box.y);
  const below = body.some((l) => l.box.y >= image.box.y + image.box.height);
  return small && centred && above && below;
}

// ---------------------------------------------------------------------------------------------

function stripPunctuation(token: string): string {
  return token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

function argMax<K>(counts: Map<K, number>): K | undefined {
  let best: K | undefined;
  let bestCount = -1;
  for (const [k, c] of counts) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

/** The value with the most others within `tol`; ties go to the lower or higher value. */
function modeWithin(values: number[], tol: number, prefer: "low" | "high"): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  let best: number | undefined;
  let bestCount = -1;
  let lo = 0;
  let hi = 0;
  for (const v of sorted) {
    while ((sorted[lo] as number) < v - tol) lo++;
    while (hi < sorted.length && (sorted[hi] as number) <= v + tol) hi++;
    const count = hi - lo;
    if (count > bestCount || (count === bestCount && prefer === "high")) {
      best = v;
      bestCount = count;
    }
  }
  return best;
}
