// W-115 reference lists (new in paper round): the entries after a "References" heading (or a
// run of numbered entries at the end with no heading) become one block per entry, written with
// a hanging indent, and keep no internal links on bare numbers inside them.
// W-1060 (WP-BB): every reference list of a book, under a heading in its own language.
// W-1061 (WP-BB): an entry run into the one above it at a hanging indent's margin is its own.
// W-1062 (WP-BB): a hanging-indent list S10 took for verse is read line by line.

import { REFERENCE_MIN_ENTRIES, SAME_SIZE_TOL } from "../constants.ts";
import type { Block, Inline, Line, ListBlock, ListItem, ParagraphBlock } from "../types.ts";
import { TURNOVER_MAX_EM } from "./s9-paragraphs.ts";
import { urlContinues } from "./s11-inline-styles.ts";
import { blockText, inlineText } from "./s18-inlines.ts";

export const REFERENCE_HEADING =
  /^(?:[\dIVX]+\.?\s*)?(references(?: and notes)?|bibliography|works cited|literature cited|cited literature|literatur|références|bibliografía)\s*$/i;
/**
 * W-1060 (WP-BB): a reference list's heading in the languages books are printed in, plurals
 * and long forms included ("Bibliographie", "Bibliografia", "Referências bibliográficas",
 * "Literaturverzeichnis", "Riferimenti bibliografici"). Used for the lists W-115's own test
 * does not find, and each such list must also look like one (`looksLikeList`).
 */
export const REFERENCE_HEADING_ANY =
  /^(?:[\dIVX]+\.?\s*)?(?:references?(?:\s+(?:and\s+notes|cited))?|bibliograph(?:y|ie)|bibliograf(?:ia|ie|ía)|works\s+cited|literature(?:\s+cited)?|cited\s+literature|literatur(?:verzeichnis)?|quellen(?:-?\s+und\s+literatur(?:verzeichnis)?)?|r[ée]f[ée]rences(?:\s+bibliographiques)?|referencias(?:\s+bibliogr[aá]ficas)?|refer[êe]ncias(?:\s+bibliogr[aá]ficas)?|riferimenti(?:\s+bibliografici)?|obras\s+citadas|sources(?:\s+and\s+references)?)\s*[:.]?\s*$/iu;
/**
 * An entry's printed label: "[12]", "[Smi09]", "12.", "(12)". (Changed in WP-H round) never a
 * year, 1500 to 2099: "(2016)." or "2019. Title" at a line start is the date of the entry above.
 */
export const ENTRY_MARKER =
  /^(?:\[[\w+.-]{1,12}\]|(?!(?:1[5-9]|20)\d\d\.)\d{1,4}\.(?=\s)|\((?!(?:1[5-9]|20)\d\d\))\d{1,4}\))/u;
/**
 * An author-year entry start: "Smith, J.", "Smith J,", "van der Berg, A.", "A. Smith".
 * (Changed in WP-BB, W-1060) also a full first name before the year: "Butler, Judith (2015)",
 * "Bishop, Claire Anne:".
 * W-1333 (WP-DQ): also a surname with an elided particle, "d’Ascoli, S.", "l’Huillier, A.".
 */
const AUTHOR_START =
  /^(?:(?:van|von|de|der|del|da|di|le|la)\s+)*(?:[dl]['’])?\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?,?\s+(?:\p{Lu}\.|\p{Lu}[\p{L}'’-]+[,.])|^\p{Lu}\.(?:\s?\p{Lu}\.)*\s+\p{Lu}|^\p{Lu}[\p{L}'’-]+,\s+\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]*\.?)?\s*[(:]/u;
/**
 * W-1060: reference headings that can also head prose ("Literature", "Sources"); a list under
 * one needs a third of its paragraphs to read as entries, under the others a fifth (archive
 * sources, laws and wrapped lines carry no author and year).
 */
const WEAK_HEADING = /^(?:[\dIVX]+\.?\s*)?(?:literature|literatur|sources|quellen)\s*[:.]?\s*$/iu;
/** W-1060: an entry's year ("2019", "2019a", "(1987)"), or "n.d.", "s.d.", "o.J.". */
const ENTRY_YEAR = /(?:^|\D)(?:1[5-9]|20)\d\d[a-z]?(?!\d)|\b(?:n\.d|s\.d|o\.J)\./u;
/** W-2014: an entry's surname and a comma, whatever the style of the first name after it. */
const SURNAME_START =
  /^(?:(?:van|von|de|der|del|da|di|le|la)\s+)*(?:[dl]['’])?\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?,\s+\p{Lu}/u;
/**
 * W-2182: an entry's authors or body and its year: "Hill, Anna, and Bea Lake. 2008.", "Agency
 * (2023).", "National Agency (NA). 2005."; a long dash stands for the authors above.
 */
const DATED_START =
  /^(?:\p{Lu}[^()]*(?:\(\p{Lu}[^()\d]{0,20}\)[^()]*)?[\p{L}.)]|[—–]{2,3}[.,]?)\s(?:\((?:1[5-9]|20)\d\d[a-z]?[^()]{0,12}\)|(?:1[5-9]|20)\d\d[a-z]?\.\s)/u;
/**
 * W-2369: an entry of any author, a body too, by its year in brackets and the title after it:
 * "Teaching Office, A University (2018). Lesson plans", "A Board. (n.d.). Checklist for …". A
 * running title has a volume and a page there, or nothing.
 */
const BODY_ENTRY =
  /^\p{Lu}[^()]{2,120}\s\((?:(?:1[5-9]|20)\d\d[a-z]?|n\.\s?d\.|s\.\s?d\.)[^()]{0,16}\)[.,:]?\s+["“‘]?\p{Lu}[\p{L}'’-]+\s+[^\d\s]/u;
/** W-2182: a long dash for the authors above, and the year. */
const SAME_AUTHORS = /^[—–]{2,3}[.,]?\s\(?(?:1[5-9]|20)\d\d/u;
/** W-2182: a dash for the authors above, then the title. The year can come last. */
const SAME_AUTHORS_TITLE = /^—{2,3}[.,]?\s*["“‘']?\p{Lu}\p{L}/u;
/** W-2182: how many lines of an entry its authors and year may take. */
const DATED_LINES = 4;
/** W-1061: how far into a line, in characters, a flush list's entry gives its year. */
const ENTRY_HEAD = 80;
/** W-1061 (changed in WP-HX): a journal and its volume at a line start, no author ("Clinical Notes, v. 40"). */
const JOURNAL_START = /^\p{Lu}[^.\d]{0,80},\s*(?:v|[Vv]ol|Bd|t)\.\s?\d{1,3}(?!\d)/u;
/** W-1061: the text before an entry's end: a stop, a closing bracket, a page or a URL. */
const ENTRY_END = /(?:[.)\]]|\d|\/\S*)\s*$/u;

export interface ReferencesResult {
  blocks: Block[];
  /** Entries found (W-115), 0 when the book has no reference list. */
  entries: number;
  /** Fragments merged back into their entry. */
  merged: number;
  rules: Record<string, number>;
}

type Para = ParagraphBlock;
const isPara = (b: Block | undefined): b is Para =>
  b?.kind === "paragraph" && b.className !== "title-page";
const isHeadingLike = (b: Block): boolean =>
  (b.kind === "heading" && !b.wasText) || (isPara(b) && b.className === "heading-like");

/**
 * W-2014 (new in WP-HD): where the part of a reference list under the deeper heading at `at`
 * ends ("Laws", "Chapter 2"), or undefined where no list goes on there: a third of the paragraphs
 * under it (the rest are wrapped lines) open with a surname before a comma and carry a year, or,
 * for a part of laws or archives, those under the part after it do.
 */
function partEnd(blocks: Block[], at: number, level: number): number | undefined {
  const next = (i: number) => {
    let j = i + 1;
    while (j < blocks.length && blocks[j]?.kind !== "heading") j++;
    return j;
  };
  const listed = (from: number, to: number) => {
    const texts = blocks.slice(from, to).flatMap((b) => (isPara(b) ? [blockText(b).trim()] : []));
    const n = texts.filter((t) => SURNAME_START.test(t) && ENTRY_YEAR.test(t)).length;
    return n >= REFERENCE_MIN_ENTRIES && 3 * n >= texts.length;
  };
  const end = next(at);
  if (listed(at + 1, end)) return end;
  const after = blocks[end];
  return after?.kind === "heading" && after.level > level && listed(end + 1, next(end))
    ? end
    : undefined;
}

/** Where a list that starts at `start` under a heading of `level` ends (W-115). */
function listEnd(blocks: Block[], start: number, level: number): number {
  let end = start;
  while (end < blocks.length) {
    const b = blocks[end] as Block;
    if (b.kind === "heading" && b.level <= level) break;
    // An appendix after the list starts with a heading, even a deeper one, that is not an entry.
    if (b.kind === "heading" && !ENTRY_MARKER.test(blockText(b))) {
      const next = partEnd(blocks, end, level);
      if (next === undefined) break;
      end = next;
      continue;
    }
    end++;
  }
  return end;
}

/** The [start, end) block range of the reference list, or undefined. */
export function referenceRange(blocks: Block[]): [number, number] | undefined {
  let start = -1;
  let level = 9;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i] as Block;
    if (isHeadingLike(b) && REFERENCE_HEADING.test(blockText(b).trim())) {
      start = i + 1;
      level = b.kind === "heading" ? b.level : 9;
      break;
    }
  }
  if (start >= 0) {
    const end = listEnd(blocks, start, level);
    return end > start ? [start, end] : undefined;
  }
  // No heading: a run of numbered entries "[1] … [2] …" in the back half of the book.
  for (let i = Math.floor(blocks.length / 2); i < blocks.length; i++) {
    let n = 0;
    let j = i;
    while (j < blocks.length) {
      const b = blocks[j] as Block;
      if (!isPara(b)) break;
      if (/^\[\d+\]/.test(blockText(b).trim())) n++;
      else if (n === 0) break;
      j++;
    }
    if (n >= REFERENCE_MIN_ENTRIES * 2) return [i, j];
    if (j > i) i = j;
  }
  return undefined;
}

/**
 * W-1060 (WP-BB): blocks [start, end) read as a reference list: of its paragraphs (and list
 * items) that open with a capital, a quote, a bracket or a digit, at least
 * REFERENCE_MIN_ENTRIES, and of them a share (`share`) open with an entry's start (an author or
 * a label) and carry a year. Prose under a "Literature" or "Sources" heading does not.
 * With `labels`, the number a list item is set with is such a label too (W-2180).
 */
function looksLikeList(
  blocks: Block[],
  start: number,
  end: number,
  share: number,
  labels = false,
): boolean {
  let heads = 0;
  let entries = 0;
  const count = (t: string) => {
    if (!/^[\p{Lu}\p{Lt}"“‘([\d]/u.test(t)) return;
    heads++;
    if ((AUTHOR_START.test(t) || ENTRY_MARKER.test(t)) && ENTRY_YEAR.test(t)) entries++;
  };
  for (let i = start; i < end; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "list")
      for (const it of b.items)
        count(`${labels ? `${it.marker} ` : ""}${inlineText(it.content).trim()}`);
    else if (b.kind === "verse") {
      // W-1062: a hanging-indent list read as verse counts by its rows at the margin.
      const rows = verseRows(b) ?? [];
      const left = Math.min(...rows.map((r) => r.box?.x ?? 0));
      for (const r of rows) if ((r.box?.x ?? 0) <= left + 1) count(inlineText(r.content).trim());
    } else if (isPara(b) && b.className !== "heading-like") count(inlineText(b.content).trim());
  }
  return heads >= REFERENCE_MIN_ENTRIES && entries >= share * heads;
}

/**
 * W-115 and W-1060 (WP-BB): every reference list of the book. W-115's own list
 * (`referenceRange`) as before, and each other list under a heading `REFERENCE_HEADING_ANY`
 * matches that `looksLikeList`: an edited volume or a textbook prints one list per chapter.
 */
export function referenceRanges(blocks: Block[], onCut?: () => void): Array<[number, number]> {
  const own = referenceRange(blocks);
  const out: Array<[number, number]> = own ? [own] : [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (!isHeadingLike(b) || !REFERENCE_HEADING_ANY.test(blockText(b).trim())) continue;
    const start = i + 1;
    const end = listEnd(blocks, start, b.kind === "heading" ? b.level : 9);
    if (own && start < own[1] && end > own[0]) continue;
    // A heading that can name prose ("Literature", "Sources") asks for more entries.
    const share = WEAK_HEADING.test(blockText(b).trim()) ? 1 / 3 : 1 / 5;
    if (end > start && looksLikeList(blocks, start, end, share)) {
      const cut = pageEnd(blocks, start, end);
      if (cut < end) onCut?.();
      out.push([start, cut]);
      i = cut - 1;
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** W-2180: letters drawn apart ("R E F E R E N C E S", "r ef erenC e s"): this many pieces or more. */
const APART_PIECES = 4;

/**
 * W-2180: a line that is a reference list's heading and nothing else, as a book would write it, or
 * undefined. Letters drawn apart are closed up, and small capitals ("r ef erenC e s") read as a word.
 */
export function referenceTitle(line: string): string | undefined {
  const text = line.replace(/\s+/gu, " ").trim();
  if (WEAK_HEADING.test(text)) return undefined;
  if (REFERENCE_HEADING_ANY.test(text)) return text;
  const pieces = text.split(" ");
  if (pieces.length < APART_PIECES || pieces.some((p) => [...p].length > 6)) return undefined;
  const word = pieces.join("");
  if (WEAK_HEADING.test(word) || !REFERENCE_HEADING_ANY.test(word)) return undefined;
  return word === word.toUpperCase()
    ? word
    : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** W-2180: whether the blocks from `start` on, up to the next heading, are a list of references. */
export function opensReferences(blocks: Block[], start: number): boolean {
  const end = listEnd(blocks, start, 9);
  // The rest of a sentence from the page before: the title was read ahead of the column above it.
  const first = blocks.slice(start, end).find((b) => blockText(b).trim());
  if (first && /^\p{Ll}/u.test(blockText(first).trim()) && !entryLike(first)) return false;
  return end > start && looksLikeList(blocks, start, end, 1 / 3, true);
}

/** Whether a block's text opens like a reference entry: an author, a label, or an early year. */
function entryLike(b: Block): boolean {
  const texts =
    b.kind === "list"
      ? b.items.map((it) => inlineText(it.content))
      : b.kind === "verse"
        ? b.rows.map((r) => inlineText(r))
        : isPara(b)
          ? [inlineText(b.content)]
          : [];
  return texts.some((s) => {
    const t = s.trim();
    return AUTHOR_START.test(t) || ENTRY_MARKER.test(t) || ENTRY_YEAR.test(t.slice(0, ENTRY_HEAD));
  });
}

/**
 * W-1064 (WP-BB): a W-1060 list ends before the first later page whose text holds no block that
 * opens like an entry: the next chapter whose title is no heading, a back cover, authors' notes.
 */
function pageEnd(blocks: Block[], start: number, end: number): number {
  const first = (blocks[start] as Block).pageIndex;
  let i = start;
  while (i < end) {
    const page = (blocks[i] as Block).pageIndex;
    let j = i;
    let text = false;
    let entry = false;
    for (; j < end && (blocks[j] as Block).pageIndex === page; j++) {
      const b = blocks[j] as Block;
      if (b.kind === "list" || b.kind === "verse" || isPara(b)) text = true;
      if (entryLike(b)) entry = true;
    }
    if (page !== first && text && !entry) return i;
    i = j;
  }
  return end;
}

/** Whether `next` carries on the entry `prev` started (W-115). */
function continues(prev: Para, next: Para, bodySize: number): boolean {
  const text = inlineText(next.content).trim();
  const before = inlineText(prev.content).trim();
  if (!text) return true;
  // W-2263: a copyright notice at the foot of the list's last page is nobody's turnover.
  if (text.startsWith("©")) return false;
  const p0 = prev.lines?.[0];
  const n0 = next.lines?.[0];
  const sameColumn =
    !!p0 &&
    !!n0 &&
    p0.pageIndex === n0.pageIndex &&
    Math.min(p0.box.x + p0.box.width, n0.box.x + n0.box.width) - Math.max(p0.box.x, n0.box.x) > 0;
  const dx = p0 && n0 ? n0.box.x - p0.box.x : 0;
  const hang = sameColumn && dx > 0.4 * bodySize;
  const sameLeft = sameColumn && Math.abs(dx) <= 0.4 * bodySize;
  // W-115 (changed in WP-BI): entries numbered with a bare number and no stop ("52 Cody D
  // Murray …", "21Rezayi, T.") follow on: a part whose number is the entry's own plus one is
  // the next entry, on the same page or over a column or page turn.
  const own = BARE_NUMBER.exec(before);
  const its = BARE_NUMBER.exec(text);
  if (own && its && Number(its[1]) === Number(own[1]) + 1) return false;
  if (ENTRY_MARKER.test(text)) {
    // W-115 (changed in WP-BI): a date or number opening a turnover at the hanging indent
    // ("… in Kraft seit dem" / "1. 1. 2003, AS 2003 415") of an entry with no marker of its own,
    // whose line stopped in a word, is no entry marker.
    return hang && !ENTRY_MARKER.test(before) && /\p{L}$/u.test(before);
  }
  // A hanging indent: the entry's first line sticks out; its other lines are indented.
  // W-2370: some lists set a few entries with their first line indented: a part with an author, a
  // year and a title of its own, below an entry that has a year, is one of them.
  if (hang) return !(ENTRY_YEAR.test(before) && BODY_ENTRY.test(text));
  // W-2320: below an entry that came over from the column before, the next one opens to the left of
  // its last line.
  const end = prev.lines?.at(-1);
  const under = !!end && !!n0 && end !== p0 && end.pageIndex === n0.pageIndex && !sameColumn;
  const inward = under ? end.box.x - n0.box.x : 0;
  const backAtMargin = inward > 0.4 * bodySize && inward < TURNOVER_MAX_EM * bodySize;
  if (backAtMargin && AUTHOR_START.test(text)) return false;
  // W-2182: a repeated author can return to the margin after a page turn too.
  if (
    (sameLeft || backAtMargin) &&
    SAME_AUTHORS_TITLE.test(text) &&
    ENTRY_END.test(before) &&
    !ENTRY_MARKER.test(before)
  )
    return false;
  if (sameLeft && (AUTHOR_START.test(text) || SAME_AUTHORS.test(text))) return false;
  // W-115 (changed in WP-BI): on one page, a part at the entry's own left that opens with a
  // number ("9’71 Vormundschaftsprotokolle …", a shelf mark, a year in a chronology) after an
  // entry that closed (a stop, a bracket or a number) is the next entry: a turnover at that
  // left would have filled the line before it, and S9 cut there only because that line had room.
  // A year opening the part is the entry's date when the entry has none yet ("Smith, J." /
  // "2017. Title …", W-115's date line).
  if (
    sameLeft &&
    /^\p{N}/u.test(text) &&
    /[.)\]\p{N}]$/u.test(before) &&
    !(YEAR_START.test(text) && !YEAR_IN.test(before))
  )
    return false;
  // Across a column or page turn: a line that cannot start an entry.
  if (/^[\p{Ll}\d(–—,;:./]/u.test(text)) return true;
  // W-2320: a whole address may end in a "/": an author and a year after it open the next entry.
  if (/:\/\/\S*\/$/u.test(before) && AUTHOR_START.test(text) && ENTRY_YEAR.test(text)) return false;
  if (/[-‐,/]$|\b(?:and|in|of|the|for|on|to|with|&)$/u.test(before)) return true;
  if (/^https?:|^doi:/i.test(text)) return true;
  return false;
}

/** W-115 (WP-BI): a bare entry number (one to three digits) before a capital, with no stop. */
const BARE_NUMBER = /^(\d{1,3})\s*(?=\p{Lu})/u;
/** W-115 (WP-BI): a year (1500 to 2099) opening a part, and one anywhere in an entry. */
const YEAR_START = /^(?:1[5-9]|20)\d\d\b/u;
const YEAR_IN = /\b(?:1[5-9]|20)\d\d\b/u;

function glue(a: Inline[], b: Inline[]): Inline[] {
  const out = a.slice();
  const lastIndex = out.map((i) => i.kind).lastIndexOf("text");
  const last = out[lastIndex] as (Inline & { kind: "text" }) | undefined;
  const first = b.find((i) => i.kind === "text") as (Inline & { kind: "text" }) | undefined;
  const end = last?.text ?? "";
  const start = first?.text.trimStart() ?? "";
  if (last && /\p{Ll}[-‐]$/u.test(end) && /^\p{Ll}/u.test(start)) {
    // "Computa-" + "tional": a line-end hyphen inside a word (W-50 reading, decided here).
    out[lastIndex] = { ...last, text: end.replace(/[-‐]$/, "") };
  } else if (last && (end.endsWith("/") || urlContinues(end, start))) {
    // An address broken at its line's end runs on with no space (W-1445, W-2311).
  } else out.push({ kind: "text", text: " " });
  return [...out, ...b];
}

/** Characters an inline adds to `inlineText`. */
function inlineLength(i: Inline): number {
  if (i.kind === "text") return i.text.length;
  if (i.kind === "noteref") return i.marker.length;
  if (i.kind === "break") return 1;
  return 0;
}

/** Inlines cut at a character offset of their `inlineText`; the space at the cut is dropped. */
export function splitInlines(list: Inline[], offset: number): [Inline[], Inline[]] {
  const a: Inline[] = [];
  const b: Inline[] = [];
  let pos = 0;
  for (const i of list) {
    const n = inlineLength(i);
    if (pos + n <= offset && !(n === 0 && pos === offset)) a.push(i);
    else if (pos >= offset) b.push(i);
    else if (i.kind === "text") {
      a.push({ ...i, text: i.text.slice(0, offset - pos) });
      b.push({ ...i, text: i.text.slice(offset - pos) });
    } else b.push(i);
    pos += n;
  }
  const trim = (l: Inline[], end: boolean) => {
    const k = end
      ? l.map((x) => x.kind).lastIndexOf("text")
      : l.findIndex((x) => x.kind === "text");
    const t = l[k] as (Inline & { kind: "text" }) | undefined;
    if (!t) return;
    const text = end ? t.text.trimEnd() : t.text.trimStart();
    if (text) l[k] = { ...t, text };
    else l.splice(k, 1);
  };
  trim(a, true);
  trim(b, false);
  return [a, b];
}

const sameColumn = (a: Line, b: Line) =>
  a.pageIndex === b.pageIndex &&
  Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x) > 0;

/**
 * W-1061 (WP-BB): the lines of `p` at which a new entry starts. In a list set with a hanging
 * indent (some lines of the paragraph, in one column, sit at least 0.4 em right of others), a
 * later line back at the list's margin (within 0.4 em of the leftmost line of its column),
 * after a line that ends an entry (a stop, a bracket, a number or a URL, no hyphen or comma),
 * whose text opens with an author or a label, starts an entry of its own. In a list with no
 * indent at all, the line must also end a sentence before it and carry the entry's year near
 * its start (`ENTRY_HEAD` characters): "… Suhrkamp." then "Buber, Martin (1995): …".
 * After an entry with a label ("2. Smith J, …") only a line with a label starts one: a journal's
 * name at the margin ("Surgery Rep. 2019; …") reads like an author.
 * W-2182: the first lines may be the indented ones, and the others stand at the margin: then a
 * line set in as the paragraph's first line, which opens an entry too, right after one at the
 * margin or an entry of one line, is such a start. With either indent, a start may also be authors with full first names,
 * or a body, before their year.
 */
function entryStarts(p: Para, bodySize: number): number[] {
  const lines = p.lines ?? [];
  const tol = 0.4 * bodySize;
  const out: number[] = [];
  const marked = ENTRY_MARKER.test(lines[0]?.text.trim() ?? "");
  const leftOf = (l: Line) =>
    Math.min(...lines.filter((m) => sameColumn(m, l)).map((m) => m.box.x));
  const first = lines[0];
  const next = lines[1];
  const inset = first ? first.box.x - leftOf(first) : 0;
  const opens = (k: number) => {
    const text = (lines[k] as Line).text.trim();
    if (ENTRY_MARKER.test(text)) return true;
    if (marked || JOURNAL_START.test(text)) return false;
    if (AUTHOR_START.test(text) || SAME_AUTHORS_TITLE.test(text)) return true;
    const more = lines.slice(k, k + DATED_LINES).map((m) => m.text.trim());
    return DATED_START.test(more.join(" "));
  };
  // An entry that fits on its first line has no line at the margin.
  const whole = (k: number) => opens(k) && ENTRY_YEAR.test((lines[k] as Line).text);
  // Most lines set in open an entry there, more than lines at the margin do ("J. Things 12, 1–9."
  // may seem to); in a list that hangs, the first may be a turnover.
  const starts = (k: number) => opens(k) && ENTRY_END.test((lines[k - 1] as Line).text.trim());
  const setIn = lines.flatMap((l, k) => (k && l.box.x > leftOf(l) + tol ? [k] : []));
  const indented =
    inset > tol &&
    !!next &&
    opens(0) &&
    (next.box.x <= leftOf(next) + tol || whole(0)) &&
    setIn.filter(starts).length > setIn.length / 2 &&
    setIn.filter(starts).length >=
      lines.filter((_, k) => k > 0 && !setIn.includes(k) && starts(k)).length;
  // A paragraph whose first line alone is set in, and opens an entry, is that one entry: its
  // other lines stand at the margin, whatever they open with ("Sleep Med. 1 (1). … 2015.").
  if (inset > tol && !setIn.length && opens(0)) return out;
  for (let k = 1; k < lines.length; k++) {
    const l = lines[k] as Line;
    const prev = lines[k - 1] as Line;
    if (!sameColumn(prev, l)) continue;
    const left = leftOf(l);
    const hung = lines.some((m) => sameColumn(m, l) && m.box.x > left + tol);
    if (indented) {
      if (Math.abs(l.box.x - left - inset) > tol / 2) continue;
      if (prev.box.x > left + tol && !whole(k - 1)) continue;
    } else if (l.box.x > left + tol) continue;
    const text = l.text.trim();
    const before = prev.text.trim();
    if (!opens(k) || !(hung || AUTHOR_START.test(text) || ENTRY_MARKER.test(text))) continue;
    if (!ENTRY_END.test(before) || /[-‐,]\s*$/u.test(before)) continue;
    if (!hung && !(/[.)]$/u.test(before) && ENTRY_YEAR.test(text.slice(0, ENTRY_HEAD)))) continue;
    // An entry's last line, a publisher and the year: "Harbour Press, 2007".
    if (!hung && k === lines.length - 1 && /^[^\d]*(?:1[5-9]|20)\d\d[.)]*$/u.test(text)) continue;
    out.push(k);
  }
  return out;
}

/** W-1061: `p` cut before each line `entryStarts` gives; undefined when a line is not found. */
function splitEntries(p: Para, bodySize: number): Para[] | undefined {
  const starts = entryStarts(p, bodySize);
  if (!starts.length) return undefined;
  const lines = p.lines ?? [];
  const text = inlineText(p.content);
  const squash = (s: string) => s.replace(/\s+/g, " ").trim();
  const offsets: number[] = [];
  // W-2182: past the first entry's own start, which the next one may repeat (the same authors).
  let cursor = 1;
  for (const k of starts) {
    // The line's first words, found after the previous cut.
    const head = squash((lines[k] as Line).text)
      .split(" ")
      .slice(0, 3)
      .join(" ");
    const at = text.indexOf(head, cursor);
    if (head.length < 6 || at < cursor) return undefined;
    offsets.push(at);
    cursor = at + head.length;
  }
  const out: Para[] = [];
  let rest = p.content;
  let done = 0;
  let from = 0;
  offsets.forEach((off, n) => {
    const [a, b] = splitInlines(rest, off - done);
    const k = starts[n] as number;
    out.push({
      ...p,
      ...(n ? { id: `${p.id}-e${n}` } : {}),
      content: a,
      lines: lines.slice(from, k),
    });
    rest = b;
    done = off;
    from = k;
  });
  out.push({ ...p, id: `${p.id}-e${offsets.length}`, content: rest, lines: lines.slice(from) });
  for (const q of out.slice(1)) delete q.pageMarkers;
  return out;
}

/** W-115 over the book (W-1060: every list). `bodySize` is B (S7), `doi` the document's own. */
export function markReferences(blocks: Block[], bodySize: number, doi?: string): ReferencesResult {
  const result: ReferencesResult = { blocks, entries: 0, merged: 0, rules: {} };
  const ranges = referenceRanges(blocks, () => {
    result.rules["W-1064"] = (result.rules["W-1064"] ?? 0) + 1;
  });
  if (!ranges.length) return result;
  const own = referenceRange(blocks);
  // An entry printed again outside the lists, and the rest of it below, is no page matter.
  const cites = (b: Block | undefined) => {
    const text = isPara(b) ? inlineText(b.content).trim() : "";
    return (AUTHOR_START.test(text) && ENTRY_YEAR.test(text)) || BODY_ENTRY.test(text);
  };
  const outside = new Set(
    blocks.flatMap((b, i) =>
      (b.kind === "paragraph" || b.kind === "heading") &&
      !ranges.some(([s, e]) => i >= s && i < e) &&
      !cites(b) &&
      !cites(blocks[i - 1])
        ? [inlineText(b.content).trim()]
        : [],
    ),
  );
  const out: Block[] = [];
  // Where each list starts and ends in `out`; W-115's own list runs on to the book's end, as
  // it always did, for the joining of lists below.
  const spans: Array<[number, number | undefined]> = [];
  let from = 0;
  for (const [start, end] of ranges) {
    out.push(...blocks.slice(from, start));
    const before = result.entries;
    const listStart = out.length;
    markRange(blocks.slice(start, end), out, result, bodySize, outside, doi);
    const isOwn = own !== undefined && own[0] === start;
    spans.push([listStart, isOwn ? undefined : out.length]);
    if (!isOwn) result.rules["W-1060"] = (result.rules["W-1060"] ?? 0) + result.entries - before;
    from = end;
  }
  out.push(...blocks.slice(from));
  // Lists split by a column turn are one list again (from the last list back, so the indices
  // of the earlier ones hold).
  for (const [s, e] of spans.reverse()) {
    let stop = e ?? out.length;
    for (let i = s; i < stop - 1; i++) {
      const a = out[i] as Block;
      const b = out[i + 1] as Block;
      if (a.kind === "list" && b.kind === "list" && a.ordered === b.ordered) {
        out[i] = { ...a, items: [...a.items, ...b.items] } as ListBlock;
        out.splice(i + 1, 1);
        stop--;
        i--;
      }
    }
  }
  result.blocks = out;
  if (result.entries) result.rules["W-115"] = result.entries;
  return result;
}

/**
 * W-1062 (WP-BB): a reference list set with a hanging indent that S10 took for verse (one row
 * per printed line, rows indented) is read as one paragraph per line, so W-115 rejoins each
 * entry from its lines. Only a left-aligned block whose rows match its lines.
 */
function verseRows(b: Block): Para[] | undefined {
  if (b.kind !== "verse" || b.align === "center") return undefined;
  const lines = b.lines ?? [];
  if (lines.length < 2 || lines.length !== b.rows.length) return undefined;
  return b.rows.map((content, k) => {
    const line = lines[k] as Line;
    const p: Para = {
      kind: "paragraph",
      id: k ? `${b.id}-r${k}` : b.id,
      pageIndex: line.pageIndex,
      box: line.box,
      lines: [line],
      content,
    };
    if (b.flow) p.flow = b.flow;
    if (!k && b.pageMarkers) p.pageMarkers = b.pageMarkers;
    return p;
  });
}

/** The number a label prints: "[12]", "12.", "(12)", "12". */
function markerNumber(marker: string | undefined): number | undefined {
  const m = /^[[(]?(\d{1,4})[.)\]]?$/u.exec(marker?.trim() ?? "");
  return m ? Number(m[1]) : undefined;
}

/**
 * W-2188 (new in WP-HR): the block at `at` is the rest of the numbered entry above it, cut off at a
 * column or page turn: it has no number, the next numbered entry carries the number after `number`,
 * and it brings what the entry above lacks. That entry has no year yet and the block has one, or
 * it stops mid-phrase and the block holds a year or a page range. A running title or a licence
 * between two entries brings neither, or stands in type of another size.
 */
function restOfEntry(
  entry: string,
  number: number | undefined,
  lines: Line[] | undefined,
  range: Block[],
  at: number,
): boolean {
  const b = range[at];
  if (number === undefined || !isPara(b) || b.className === "heading-like") return false;
  const text = inlineText(b.content).trim();
  if (ENTRY_MARKER.test(text) || text.length > REST_MAX || b.lines?.some((l) => l.caption))
    return false;
  const [one, two] = [lines?.at(-1)?.size, b.lines?.[0]?.size];
  if (one && two && Math.abs(one - two) > 0.05 * one) return false;
  const dated = ENTRY_YEAR.test(text);
  const open = !/[.)\]\d”"]\s*$/u.test(entry);
  if (!(dated && !ENTRY_YEAR.test(entry)) && !(open && (dated || /\d[-–]\d/u.test(text))))
    return false;
  for (let j = at + 1; j < range.length && j <= at + 2; j++) {
    const n = range[j] as Block;
    if (n.kind === "list") return markerNumber(n.items[0]?.marker) === number + 1;
    if (!isPara(n)) return false;
    const marker = ENTRY_MARKER.exec(inlineText(n.content).trim())?.[0];
    if (marker) return markerNumber(marker) === number + 1;
  }
  return false;
}
/** W-2188: the rest of an entry, in characters: a few lines. */
const REST_MAX = 500;

/** W-2182: type sizes further apart than this share are not one entry's. */
const ENTRY_SIZE_SHARE = 0.05;
const LINK = /https?:|\bdoi:/i;

/**
 * W-2268 (new in WP-HR): a part that is the document's own DOI and nothing else ("doi:10.…" under
 * the last entry of an article) is a line of the article's own details, not the entry's link.
 */
function ownLink(part: Para, doi: string | undefined): boolean {
  if (!doi) return false;
  const text = inlineText(part.content)
    .trim()
    .replace(/[.,;]$/, "");
  const link = text.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:?\s*)/iu, "");
  return link !== text && link.toLowerCase() === doi.toLowerCase();
}

/**
 * W-2182: a part that opens no entry and has no line in a size of the entry before it, or
 * stands word for word outside the lists too (a running title).
 */
function otherMatter(entry: Line[], part: Para, outside: Set<string>): boolean {
  const text = inlineText(part.content).trim();
  const lines = part.lines ?? [];
  const sized = lines.some((l) =>
    entry.some((m) => Math.abs(l.size - m.size) <= ENTRY_SIZE_SHARE * Math.max(l.size, m.size)),
  );
  const only = text.search(LINK) === 0 && !entry.some((l) => LINK.test(l.text));
  if (outside.has(text) && !(only && sized)) return true;
  // An entry's one link may have a size of its own; so may some lines of an entry.
  if (!entry.length || !lines.length || only) return false;
  if (AUTHOR_START.test(text) || ENTRY_MARKER.test(text) || DATED_START.test(text)) return false;
  return !sized;
}

function markRange(
  range: Block[],
  out: Block[],
  result: ReferencesResult,
  bodySize: number,
  outside: Set<string>,
  doi: string | undefined,
) {
  let entry: Para | undefined;
  let numbered = false;
  let apart = false;
  let other: Block | undefined;
  const counted = range.some((b) => b.kind === "list" && b.ordered && b.items.length > 1);
  const sizes = range.flatMap((b) => (isPara(b) && b.small ? (b.lines ?? []).slice(0, 1) : []));
  for (let i = 0; i < range.length; i++) {
    const b = range[i] as Block;
    const rows = verseRows(b);
    // W-1062 (changed in WP-ID): a row in the size of the list's small entries is small too.
    for (const row of rows ?? [])
      if (sizes.some((l) => Math.abs(l.size - (row.lines?.[0]?.size ?? 0)) <= SAME_SIZE_TOL))
        row.small = true;
    if (rows) result.rules["W-1062"] = (result.rules["W-1062"] ?? 0) + 1;
    if (rows || (isPara(b) && b.className !== "heading-like")) {
      // W-1061 (WP-BB): entries run together at the hanging indent's margin come apart first.
      // W-1907: after an item of a list numbered in brackets, no line without a number opens an
      // entry: "Comm." / "Pure Appl. Math. 48 (1995) …" is the rest of the item.
      const above = out.at(-1);
      const rest =
        i > 0 &&
        above?.kind === "list" &&
        /^\[\d+\]$/.test(above.items.at(-1)?.marker.trim() ?? "");
      const parts = rows ?? (rest ? undefined : splitEntries(b as Para, bodySize)) ?? [b as Para];
      if (!rows && parts.length > 1)
        result.rules["W-1061"] = (result.rules["W-1061"] ?? 0) + parts.length - 1;
      for (const part of parts) {
        // W-2182: a page's other matter below or beside a list (a licence, the authors' addresses,
        // a running foot) is no entry and no part of one: it is set in another size, or it
        // follows a blank in a list whose entries are numbered and has no number.
        const marked = ENTRY_MARKER.test(inlineText(part.content).trim());
        if (marked) numbered = true;
        apart = numbered && !marked && (apart || range[i - 1]?.kind === "scene-gap");
        const link = inlineText(part.content).trim().search(LINK) === 0;
        const own = ownLink(part, doi);
        if (own) result.rules["W-2268"] = (result.rules["W-2268"] ?? 0) + 1;
        if (
          own ||
          apart ||
          (link && other !== undefined && out.at(-1) === other) ||
          (entry && otherMatter(entry.lines ?? [], part, outside))
        ) {
          other = part;
          out.push(part);
          if (apart) entry = undefined;
          continue;
        }
        const number =
          entry && markerNumber(ENTRY_MARKER.exec(inlineText(entry.content).trim())?.[0]);
        const rest =
          entry &&
          parts.length === 1 &&
          restOfEntry(inlineText(entry.content), number, entry.lines, range, i);
        if (rest) result.rules["W-2188"] = (result.rules["W-2188"] ?? 0) + 1;
        const whole = part.listed || (entry?.listed && entryLike(part));
        if (entry && !whole && (rest || continues(entry, part, bodySize))) {
          entry.content = glue(entry.content, part.content);
          entry.lines = [...(entry.lines ?? []), ...(part.lines ?? [])];
          if (part.pageMarkers)
            entry.pageMarkers = [...(entry.pageMarkers ?? []), ...part.pageMarkers];
          result.merged++;
          continue;
        }
        entry = { ...part, className: "reference" };
        delete entry.indented;
        out.push(entry);
        result.entries++;
      }
      continue;
    }
    // W-1334 (WP-DQ): a one-item numbered "list" right after an author-year entry is that
    // entry's turnover opening with a number ("1083. URL http://…", a page or an issue number):
    // the entry has no number of its own, so the next entry would not have one either.
    const only = b.kind === "list" && b.items.length === 1 ? b.items[0] : undefined;
    if (
      entry &&
      only &&
      b.kind === "list" &&
      b.ordered &&
      !only.children &&
      !counted &&
      /^\d{1,5}[.)]?$/.test(only.marker.trim()) &&
      AUTHOR_START.test(inlineText(entry.content).trim()) &&
      !ENTRY_MARKER.test(inlineText(entry.content).trim())
    ) {
      entry.content = glue(entry.content, [
        { kind: "text", text: `${only.marker.trim()} ` },
        ...only.content,
      ]);
      result.merged++;
      result.rules["W-1334"] = (result.rules["W-1334"] ?? 0) + 1;
      continue;
    }
    if (b.kind === "list") {
      // A marked list (W-62) already has one entry per item; a fragment after it joins the last.
      result.entries += b.items.length;
      out.push(b);
      entry = undefined;
      const last = b.items[b.items.length - 1];
      const matter = (k: number) => {
        const n = range[k];
        return isPara(n) && (ownLink(n, doi) || otherMatter(b.lines ?? [], n, outside));
      };
      const rest = (item: ListItem, k: number) => {
        const number = markerNumber(item.marker);
        if (!restOfEntry(inlineText(item.content), number, item.lines, range, k)) return false;
        result.rules["W-2188"] = (result.rules["W-2188"] ?? 0) + 1;
        return true;
      };
      // W-2188: a page's other matter (W-2182) may stand between an entry and its rest.
      const at = matter(i + 1) && !matter(i + 2) ? i + 2 : i + 1;
      const next = range[at];
      if (
        last &&
        isPara(next) &&
        !matter(at) &&
        !ENTRY_MARKER.test(inlineText(next.content).trim()) &&
        ((at === i + 1 && /^[\p{Ll}\d(]/u.test(inlineText(next.content).trim())) || rest(last, at))
      ) {
        last.content = glue(last.content, next.content);
        result.merged++;
        out.push(...range.slice(i + 1, at));
        i = at;
      }
      continue;
    }
    entry = undefined;
    out.push(b);
  }
}

/**
 * W-115: inside a reference entry, an internal link on a bare number ("5", "2019") is a
 * citation link that landed on the wrong text; it is removed. Links to the web stay.
 * (Changed in WP-BB: in every list W-1060 finds.)
 */
export function unlinkReferenceNumbers(blocks: Block[]): { blocks: Block[]; removed: number } {
  const ranges = referenceRanges(blocks);
  let removed = 0;
  if (!ranges.length) return { blocks, removed };
  const strip = (list: Inline[]): Inline[] =>
    list.map((i) => {
      if (i.kind !== "text" || !i.href || /^(https?:|mailto:)/i.test(i.href)) return i;
      if (!/^[\s\d.,;:()[\]–-]*$/.test(i.text)) return i;
      removed++;
      const { href: _drop, ...rest } = i;
      return rest;
    });
  const inside = (k: number) => ranges.some(([s, e]) => k >= s && k < e);
  const out = blocks.map((b, k) => {
    if (!inside(k)) return b;
    if (b.kind === "paragraph") return { ...b, content: strip(b.content) };
    if (b.kind === "list")
      return { ...b, items: b.items.map((it) => ({ ...it, content: strip(it.content) })) };
    return b;
  });
  return { blocks: out, removed };
}
