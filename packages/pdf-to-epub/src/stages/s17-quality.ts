// S17 quality gate: text retention (W-83), join health (W-84), structure health (W-85), and the
// link check over the written files (W-110).

import {
  FLOAT_PROSE_MIN_WORDS,
  GUTTER_MIN_EM,
  MAX_BROKEN_JOIN_FRACTION,
  MIN_RETENTION,
  ORDER_MAX_BROKEN_FRACTION,
  ORDER_PAGE_MIN_BROKEN,
  ORDER_PAGE_SCRAMBLED_FRACTION,
  ORDER_PAGE_SERIOUS_BROKEN,
  ORDER_SCRAMBLED_FRACTION,
  STRUCTURE_MIN_PAGES,
} from "../constants.ts";
import { entryData, type ZipEntry } from "../epub/zip.ts";
import type { Block, GiveUp, Line, PageLines, ParagraphBlock } from "../types.ts";
import { blockText, inlineText } from "./s18-inlines.ts";

const nonSpace = (text: string) => text.replace(/\s+/g, "").length;

/** W-190 (WP-R): the share of the book's words the text must hold when figures hold the rest. */
export const PICTURED_TEXT_MIN_SHARE = 0.3;

/** Words of two letters or more. */
const letterWords = (text: string) => (text.match(/\p{L}{2,}/gu) ?? []).length;

/**
 * W-190 (WP-R): the book is its pictures. When the text outside them holds under
 * `PICTURED_TEXT_MIN_SHARE` of the words and figure regions hold the rest as their own lines
 * (a page of prose drawn in boxes taken whole as a figure), the EPUB is a title over a picture
 * of the page: the PDF reads better. A book with more text than its figures' labels is kept.
 * Only prose lines in a figure count (`FLOAT_PROSE_MIN_WORDS` words or more): a chart or a
 * schedule drawn as a picture holds labels and cells, and its picture is the content.
 */
export function textInPictures(blocks: Block[], pages: PageLines[]): GiveUp | undefined {
  const kept = blocks.reduce((n, b) => n + letterWords(keptText(b)), 0);
  let pictured = 0;
  for (const p of pages) {
    const figures = new Set((p.floats ?? []).filter((f) => f.kind === "figure").map((f) => f.id));
    for (const l of p.lines) {
      if (!l.float || !figures.has(l.float)) continue;
      const n = letterWords(l.text);
      if (n >= FLOAT_PROSE_MIN_WORDS) pictured += n;
    }
  }
  if (pictured === 0 || kept >= PICTURED_TEXT_MIN_SHARE * (kept + pictured)) return undefined;
  return {
    code: "no-text",
    rule: "W-190",
    message: "The book's text is almost all inside pictures of its pages; the PDF reads better.",
  };
}

/**
 * W-190 (changed in WP-H): the text a block keeps as text. A table written as an HTML table
 * (W-130, a figure block with a `grid`) is text the reader can read and search, not a picture,
 * so its cells count; a figure's alt text and a note do not.
 */
function keptText(b: Block): string {
  if (b.kind === "note") return "";
  if (b.kind !== "figure") return blockText(b);
  if (!b.grid) return "";
  const cells = b.grid.rows.flatMap((r) => r.map((c) => inlineText(c.content)));
  return [
    b.grid.lead ? inlineText(b.grid.lead) : "",
    ...cells,
    b.grid.notes ? inlineText(b.grid.notes) : "",
  ].join(" ");
}

export interface Retention {
  extracted: number;
  kept: number;
  retention: number;
}

/**
 * W-83: characters in the output blocks against the characters extracted minus furniture.
 * `extracted` is the body text the extractor gave (furniture lines left out); `removedOnPurpose`
 * counts what rules deliberately dropped (a typographic cover, dropped contents pages,
 * leader dots and page numbers), which does not count as a loss.
 */
export function retention(
  blocks: Block[],
  extracted: number,
  removedOnPurpose = 0,
  unproven = 0,
): Retention {
  const kept = blocks.reduce((n, b) => n + nonSpace(blockText(b)) + markerChars(b), -unproven);
  const base = Math.max(1, extracted - removedOnPurpose);
  return { extracted, kept, retention: Math.min(1, kept / base) };
}

/**
 * W-83 (changed in WP-G): a list item's label ("1.", "a.", "IV.") leaves the text for the
 * list's own numbering, which the reader still shows; it is kept, not lost.
 */
function markerChars(b: Block): number {
  if (b.kind !== "list") return 0;
  return b.items.reduce(
    (n, i) => n + nonSpace(i.marker) + (i.children ? markerChars(i.children) : 0),
    0,
  );
}

export interface JoinHealth {
  paragraphs: number;
  broken: number;
  brokenFraction: number;
  medianWords: number;
  /** The counted pairs, as indices into the blocks (for the development scripts). */
  pairs: Array<[number, number]>;
}

const SENTENCE_END = /[.!?…:;”’"')\]»—–]\s*$/u;

/** W-84, over body-chapter paragraphs in reading order. */
/** W-84 (round A): a piece of a web address: a slash, a query, an escape, "www.", a host. */
const URL_PIECE = /[/%=&?#]|^www\.|https?:|\.(?:com|org|net|gov|edu|html?)\b/;

/** W-84 (WP-G): words made only of letters (trailing punctuation allowed), two or more long. */
const proseWords = (s: string) =>
  s.split(/\s+/).filter((w) => /^\p{L}{2,}[.,;:!?…)\]’”"']*$/u.test(w)).length;
/** W-84 (WP-G): a side the sentence runs around (an equation, a code name), not a number. */
const displayLike = (s: string) => proseWords(s) < 2 && !/^[\d\s.,]+$/u.test(s);
/** W-84 (WP-G): a one-letter label (not the words "a" or "i") before a capitalised word. */
const LABEL_START = /^(?![ai]\s)\p{Ll}\s?\p{Lu}\p{Ll}/u;

/**
 * W-84 (WP-J): both texts open on the same word, in lower case: entries of a list. A sentence
 * split across paragraphs has its first part open as a sentence does, not on the word its
 * second part opens on.
 */
function sameLead(a: string, b: string): boolean {
  const first = (s: string) => s.split(/\s+/)[0] ?? "";
  const w = first(a);
  return /^\p{Ll}/u.test(w) && w === first(b);
}

export function joinHealth(blocks: Block[]): JoinHealth {
  const paras = blocks.filter((b) => b.kind === "paragraph" && !b.className);
  let broken = 0;
  const pairs: Array<[number, number]> = [];
  const words: number[] = [];
  paras.forEach((p, i) => {
    const text = inlineText((p as Block & { kind: "paragraph" }).content).trim();
    words.push(text.split(/\s+/).filter(Boolean).length);
    const next = paras[i + 1] as (Block & { kind: "paragraph" }) | undefined;
    if (!next || !text) return;
    // Only neighbours in the stream count: a heading or figure between them is a real break.
    if (blocks.indexOf(next) !== blocks.indexOf(p) + 1) return;
    // W-84 (changed in paper round): small type (captions, table notes, URLs under a figure)
    // is not body prose; a split there says nothing about the reading order.
    if ((p as ParagraphBlock).small || next.small) return;
    const nextText = inlineText(next.content).trim();
    // W-84 (changed in round A): a split inside a web address (a reference list printed from
    // the web, "…/http" over "s://…") is a split inside a reference entry, not in the prose,
    // and says nothing about the reading order either.
    if (
      URL_PIECE.test(text.split(/\s+/).at(-1) ?? "") ||
      URL_PIECE.test(nextText.split(/\s+/)[0] ?? "")
    )
      return;
    // W-84 (changed in WP-G): only a split that breaks the reading order counts.
    // - A side that is not prose (fewer than two words of letters: an equation, an API
    //   signature, an image's name, an e-mail line) is a display the sentence runs around.
    //   A bare number is not: it is a page number left in the text, and still counts.
    // - A paragraph opening on a one-letter label before a capitalised word ("b Breast Center",
    //   "cStructural Genomics…") is an affiliation or list entry, not the sentence going on.
    if (displayLike(text) || displayLike(nextText)) return;
    if (LABEL_START.test(nextText)) return;
    // W-84 (changed in WP-J): two more kinds of pair are the source's own breaks, not ours.
    // - The second paragraph starts at the printed first-line indent (W-36 b): the printer
    //   began a paragraph there (a tercet set as a paragraph, "…viver grame," / "questa mi
    //   porse…"), however the sentence runs.
    // - Both open on the same word, in lower case: entries of a list ("instructor's solutions
    //   manual for …" on every line of a catalogue), not a sentence going on.
    if (next.indented) return;
    if (sameLead(text, nextText)) return;
    if (!SENTENCE_END.test(text) && /^\p{Ll}/u.test(nextText)) {
      broken++;
      pairs.push([blocks.indexOf(p), blocks.indexOf(next)]);
    }
  });
  words.sort((a, b) => a - b);
  const medianWords = words.length ? (words[Math.floor(words.length / 2)] as number) : 0;
  return {
    paragraphs: paras.length,
    broken,
    brokenFraction: paras.length ? broken / paras.length : 0,
    medianWords,
    pairs,
  };
}

export interface OrderHealth {
  /** Pairs of lines that follow on in the PDF (next in drawing order, just below, same column). */
  joins: number;
  /** Of those, the pairs whose second line is not the next line in the book. */
  broken: number;
  /** The most broken pairs on one page. */
  worst: number;
  /** A few broken pairs, for the development scripts. */
  examples: string[];
  /**
   * Per page with any follow-on pair: its pairs and how many of them are broken; and, for
   * W-450, its pairs of prose lines (`proseJoins`) and how many of those the book does not read
   * on (`proseBroken`).
   */
  perPage: Array<{
    pageIndex: number;
    joins: number;
    broken: number;
    proseJoins: number;
    proseBroken: number;
  }>;
}

/** W-84 (WP-G): a follow-on line sits at most this many of its size below the line before. */
const FOLLOW_ON_MAX_STEP = 2.5;
/** W-84 (WP-G): the two lines' sizes differ by at most this share. */
const FOLLOW_ON_SIZE_TOL = 0.15;
/** W-84 (WP-G): two pieces of one row sit on baselines this close (× size). */
const ROW_BASELINE_TOL = 0.3;

/** W-450 (WP-V): a line of prose has at least this many words (letters, two or more). */
const PROSE_LINE_WORDS = 4;
const proseLine = (l: Line) =>
  (l.text.match(/\p{L}[\p{L}\p{M}]+/gu)?.length ?? 0) >= PROSE_LINE_WORDS;

/** A run by page and drawing order: unique, and kept when later stages merge or copy lines. */
const runKey = (pageIndex: number, order: number) => `${pageIndex}:${order}`;
const drawOrder = (l: Line) =>
  l.runs.reduce((m, r) => Math.min(m, r.order), Number.POSITIVE_INFINITY);
const lastDrawn = (l: Line) =>
  l.runs.reduce((m, r) => Math.max(m, r.order), Number.NEGATIVE_INFINITY);

/**
 * W-84 (WP-G): the reading order the book keeps. Two body lines follow on in the PDF when
 * the second is drawn next, sits just below the first (within `FOLLOW_ON_MAX_STEP` × its
 * size), overlaps it across and has its size. Such a pair is broken when the book does not
 * put the second line right after the first: interleaved columns break every one; a moved
 * float or footnote breaks one.
 */
export function orderHealth(pages: PageLines[], blocks: Block[]): OrderHealth {
  const pos = new Map<string, number>();
  let n = 0;
  for (const b of blocks)
    for (const l of b.lines ?? [])
      for (const r of l.runs) pos.set(runKey(l.pageIndex, r.order), n++);
  // W-450: the same, leaving notes out. A note placed after its paragraph (W-15) breaks the
  // pairs at its edges, and a page with many notes is no scrambled page.
  const textPos = new Map<string, number>();
  let m = 0;
  for (const b of blocks)
    if (b.kind !== "note")
      for (const l of b.lines ?? [])
        for (const r of l.runs) textPos.set(runKey(l.pageIndex, r.order), m++);
  let joins = 0;
  let broken = 0;
  let worst = 0;
  const examples: string[] = [];
  const perPage: OrderHealth["perPage"] = [];
  for (const page of pages) {
    const joinsBefore = joins;
    const body = page.lines
      .filter((l) => !l.furniture && l.runs.length)
      .sort((a, b) => drawOrder(a) - drawOrder(b));
    let bad = 0;
    let proseJoins = 0;
    let proseBroken = 0;
    for (let i = 0; i + 1 < body.length; i++) {
      const a = body[i] as Line;
      const b = body[i + 1] as Line;
      const size = Math.max(a.size, b.size);
      if (Math.abs(a.size - b.size) > FOLLOW_ON_SIZE_TOL * size) continue;
      // The next piece of the same row, a word gap to the right (S3 cuts a justified line at
      // a wide gap), or the next line down in the same column.
      const sameRow =
        Math.abs(b.baseline - a.baseline) <= ROW_BASELINE_TOL * size &&
        b.box.x > a.box.x &&
        b.box.x - (a.box.x + a.box.width) <= GUTTER_MIN_EM * size;
      const below =
        b.baseline > a.baseline &&
        b.baseline - a.baseline <= FOLLOW_ON_MAX_STEP * size &&
        Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x) > 0;
      if (!sameRow && !below) continue;
      if (a.dir === "rtl" || b.dir === "rtl") continue;
      // The book has both lines when it has a's last run and b's first; b follows on when its
      // first run comes next after a's last.
      const pa = pos.get(runKey(page.index, lastDrawn(a)));
      const pb = pos.get(runKey(page.index, drawOrder(b)));
      if (pa === undefined || pb === undefined) continue;
      joins++;
      // W-450 (WP-V): between two lines of prose outside notes, the book reads on when the
      // first of b's runs in the book comes right after the last of a's, whatever order each
      // line drew its runs in (superscripts, inline maths and note marks are often drawn after
      // their line).
      const at = (l: Line) =>
        l.runs.map((r) => textPos.get(runKey(page.index, r.order))).filter((x) => x !== undefined);
      const ta = at(a);
      const tb = at(b);
      if (ta.length && tb.length && proseLine(a) && proseLine(b)) {
        proseJoins++;
        if (Math.min(...tb) !== Math.max(...ta) + 1) proseBroken++;
      }
      if (pb === pa + 1) continue;
      broken++;
      bad++;
      if (examples.length < 40)
        examples.push(`p${page.index + 1}: ${a.text.slice(-30)} / ${b.text.slice(0, 30)}`);
    }
    worst = Math.max(worst, bad);
    if (joins > joinsBefore)
      perPage.push({
        pageIndex: page.index,
        joins: joins - joinsBefore,
        broken: bad,
        proseJoins,
        proseBroken,
      });
  }
  return { joins, broken, worst, examples, perPage };
}

/**
 * W-450 (new in WP-V): a page the book reads out of order. Of its follow-on pairs of prose lines
 * (W-84's `orderHealth`, lines of `PROSE_LINE_WORDS` words or more), at least
 * `ORDER_PAGE_MIN_BROKEN` are broken and they are more than `ORDER_PAGE_SCRAMBLED_FRACTION` of the
 * page's prose pairs: interleaved columns or lines, where a moved float or footnote breaks one or
 * two pairs at its edges. Pairs of maths or table pieces are left out: their runs come in any
 * order, and a reader reads no sentence across them.
 *
 * In a book W-84 gives up on (`givingUp`), the alternative is the whole book as the PDF: there a
 * page is scrambled with `ORDER_PAGE_SERIOUS_BROKEN` broken prose pairs, whatever their share.
 */
export function scrambledPages(order: Pick<OrderHealth, "perPage">, givingUp = false): number[] {
  return order.perPage
    .filter((p) =>
      givingUp
        ? p.proseBroken >= ORDER_PAGE_SERIOUS_BROKEN
        : p.proseBroken >= ORDER_PAGE_MIN_BROKEN &&
          p.proseBroken > ORDER_PAGE_SCRAMBLED_FRACTION * p.proseJoins,
    )
    .map((p) => p.pageIndex);
}

export interface QualityInput {
  blocks: Block[];
  extractedChars: number;
  removedOnPurpose?: number;
  /** W-1882: characters in the blocks that do not count as kept. */
  unproven?: number;
  pages: number;
  /** An outline was usable, or tagged headings or chapter starts were found (W-85). */
  hasStructure: boolean;
  /** The PDF's lines (furniture tagged), for the reading-order test of W-84. */
  lines?: PageLines[];
}

export interface QualityResult {
  retention: Retention;
  joins: JoinHealth;
  order?: Omit<OrderHealth, "examples" | "perPage">;
  /** W-450 (WP-V): the pages the book reads out of order (`scrambledPages`). */
  scrambledPages: number[];
  lowStructure: boolean;
  giveUp?: GiveUp;
}

/** W-83…W-85. Low structure is a flag only (Q-09: ship with size-only splits). */
export function qualityGate(input: QualityInput): QualityResult {
  const ret = retention(input.blocks, input.extractedChars, input.removedOnPurpose, input.unproven);
  const joins = joinHealth(input.blocks);
  const lowStructure = input.pages > STRUCTURE_MIN_PAGES && !input.hasStructure;
  const order = input.lines ? orderHealth(input.lines, input.blocks) : undefined;
  const result: QualityResult = {
    retention: ret,
    joins,
    lowStructure,
    scrambledPages: [],
  };
  if (order) result.order = { joins: order.joins, broken: order.broken, worst: order.worst };
  // W-84 (changed in WP-G round 2): split sentences are the harm only when the book's line
  // order breaks the PDF's too; a paragraph break the joiner missed keeps every word in order.
  const reordered = !order || order.broken > ORDER_MAX_BROKEN_FRACTION * order.joins;
  // W-251 (new in WP-H): a book that reads out of order more often than in order needs only
  // half the split sentences: the two signals both say its reading order is lost.
  const scrambled = !!order && order.broken > ORDER_SCRAMBLED_FRACTION * order.joins;
  const maxSplit = scrambled ? MAX_BROKEN_JOIN_FRACTION / 2 : MAX_BROKEN_JOIN_FRACTION;
  if (input.extractedChars > 0 && ret.retention < MIN_RETENTION) {
    result.giveUp = {
      code: "quality-retention",
      rule: "W-83",
      message: `Only ${Math.round(ret.retention * 1000) / 10}% of the text made it into the book.`,
    };
  } else if (joins.brokenFraction > maxSplit && reordered) {
    result.giveUp = {
      code: "quality-joins",
      rule: joins.brokenFraction > MAX_BROKEN_JOIN_FRACTION ? "W-84" : "W-251",
      message: `${joins.broken} paragraphs look split in the middle of a sentence.`,
    };
  }
  if (order) result.scrambledPages = scrambledPages(order, result.giveUp?.code === "quality-joins");
  return result;
}

// ---------------------------------------------------------------------------------------------
// W-110 link check over the written files

export interface DeadLink {
  file: string;
  href: string;
}

export interface LinkCheck {
  files: number;
  links: number;
  dead: DeadLink[];
  duplicateIds: Array<{ file: string; id: string }>;
}

const decoder = new TextDecoder();
const TEXT = /\.(xhtml|ncx|opf|html)$/;

function dirOf(path: string) {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i + 1);
}

function resolve(base: string, href: string): string {
  const parts = (dirOf(base) + href).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return out.join("/");
}

function decodeEntities(s: string) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** W-110: every internal href and src resolves to a file and, with a fragment, to an id there. */
export function checkLinks(entries: ZipEntry[]): LinkCheck {
  const files = new Map<string, string>();
  const names = new Set(entries.map((e) => e.name));
  for (const e of entries) if (TEXT.test(e.name)) files.set(e.name, decoder.decode(entryData(e)));
  const ids = new Map<string, Set<string>>();
  const duplicateIds: LinkCheck["duplicateIds"] = [];
  const allIds = new Map<string, string>();
  for (const [name, text] of files) {
    const set = new Set<string>();
    for (const m of text.matchAll(/\sid="([^"]*)"/g)) {
      const id = m[1] as string;
      if (set.has(id)) duplicateIds.push({ file: name, id });
      set.add(id);
      // W-110: unique across the book (content documents only; the OPF and NCX have their own).
      if (/\.xhtml$/.test(name)) {
        const other = allIds.get(id);
        if (other && other !== name) duplicateIds.push({ file: name, id });
        allIds.set(id, name);
      }
    }
    ids.set(name, set);
  }
  const dead: DeadLink[] = [];
  let links = 0;
  for (const [name, text] of files) {
    const re = /\s(?:href|src)="([^"]*)"/g;
    for (const m of text.matchAll(re)) {
      const href = decodeEntities(m[1] as string);
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
      // The NCX/OPF namespace-free hrefs and stylesheet links resolve like the others.
      links++;
      const [path, fragment] = href.split("#") as [string, string | undefined];
      const target = path ? resolve(name, path) : name;
      if (!names.has(target)) {
        dead.push({ file: name, href });
        continue;
      }
      if (fragment !== undefined && fragment !== "" && !ids.get(target)?.has(fragment))
        dead.push({ file: name, href });
    }
    // The NCX uses <content src="…"/>, matched above; the OPF manifest uses href too.
  }
  return { files: files.size, links, dead, duplicateIds };
}
