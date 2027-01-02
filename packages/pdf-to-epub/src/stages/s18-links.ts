// W-103 PDF link annotations, placed on the block stream. Internal links become `#<block id>`
// hrefs (or `#page-N` when the target page has no block), which S18 rewrites to
// `file.xhtml#id` after the file splits (W-86). Web links become `<a href>` around the anchor
// text; other schemes are dropped and their text kept.

import { LINK_DEST_Y_TOL, LINK_RECT_OVERLAP } from "../constants.ts";
import type { Block, Box, Destination, FloatRegion, Inline, Line, PdfLink } from "../types.ts";
import { cutsPictureMark, PICTURE_MARK, pictureMarksAsText } from "./s3-inline-pictures.ts";
import { namesAddress, openableUrl, repairAddresses } from "./s18-addresses.ts";
import { blockPages, blockText, gridLists, inlineLists, inlineText } from "./s18-inlines.ts";

// W-103: a rounded PDF destination can miss the note's first glyph by a few points.
const NOTE_TARGET_EM = 0.5;

export interface LinkPage {
  index: number;
  /** Body lines; furniture lines are skipped, so links on furniture go with it (W-103). */
  lines: Line[];
  links: PdfLink[];
  /** W-103 (changed in WP-K2): floats written as text tables (W-130): their lines are linked too. */
  textFloats?: Set<string>;
  /** W-103: original cell and note positions, for links within one table. */
  floats?: FloatRegion[];
  panelLines?: Line[];
}

export interface PlaceLinksInput {
  blocks: Block[];
  pages: LinkPage[];
  /** LP, for the destination tolerance. */
  linePitch?: number;
  /** Links another rule already used (note pairs, contents entries). */
  skip?: Set<PdfLink>;
}

export interface PlaceLinksResult {
  blocks: Block[];
  internal: number;
  external: number;
  dropped: number;
  /** W-1933: repaired printed address spelling. */
  addresses: number;
  /** W-2572: retargeted printed DOIs. */
  doiTargets: number;
  warnings: string[];
}

const area = (b: Box) => b.width * b.height;

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * (Speed round) Where destinations land, worked out once for a book's blocks: each page's own
 * blocks (notes left out), and the first block carrying each page's marker.
 */
export interface DestinationIndex {
  onPage: Map<number, Block[]>;
  carrying: Map<number, Block>;
}

export function destinationIndex(blocks: Block[]): DestinationIndex {
  const onPage = new Map<number, Block[]>();
  const carrying = new Map<number, Block>();
  for (const b of blocks) {
    if (b.kind !== "note") {
      const list = onPage.get(b.pageIndex);
      if (list) list.push(b);
      else onPage.set(b.pageIndex, [b]);
    }
    for (const l of inlineLists(b))
      for (const i of l)
        if (i.kind === "page" && !carrying.has(i.pageIndex)) carrying.set(i.pageIndex, b);
  }
  return { onPage, carrying };
}

/** W-103: the block an internal destination lands on, as a `#id` href. */
export function destinationHref(
  blocks: Block[],
  dest: Destination,
  linePitch = 14,
  index: DestinationIndex = destinationIndex(blocks),
  texts: string[] = [],
): string {
  const onPage = index.onPage.get(dest.pageIndex) ?? [];
  if (dest.y !== undefined) {
    const y = dest.y;
    // W-1330 (WP-DQ): with the destination's x (XYZ), a block across that x first: in two
    // columns the other column's paragraph spans the same y.
    const x = dest.x;
    // (A picture set in from its column's edge still counts: up to a quarter of its width.)
    const across = (b: Block) =>
      x !== undefined &&
      !!b.box &&
      x >= b.box.x - Math.max(linePitch, b.box.width / 4) &&
      x <= b.box.x + b.box.width;
    // Side by side: level in height and apart across (an equation's picture under a paragraph
    // overlapping it is not a column, and its number at the margin is no column's x).
    const beside = (a: Block, b: Block) =>
      !!a.box &&
      !!b.box &&
      a.box.y < b.box.y + b.box.height &&
      b.box.y < a.box.y + a.box.height &&
      (a.box.x >= b.box.x + b.box.width || b.box.x >= a.box.x + a.box.width);
    // A block with none beside it (a figure across both columns, centred) is in every column.
    const alone = (b: Block) => !onPage.some((o) => o !== b && beside(o, b));
    // Only where a block left out sits beside one kept (columns): on a one-column page a
    // centred title off the destination's x still counts.
    const kept = x === undefined ? [] : onPage.filter((b) => across(b) || alone(b));
    const column = onPage.some((b) => !kept.includes(b) && kept.some((k) => beside(b, k)))
      ? kept
      : [];
    let found: Block | undefined;
    for (const list of column.length ? [column, onPage] : [onPage]) {
      const inside = list.find((b) => b.box && y >= b.box.y && y <= b.box.y + b.box.height);
      // Else the nearest block starting below (in columns, reading order runs down one column
      // and then the next, so the first in order may be far below).
      found = inside;
      if (!found)
        for (const b of list)
          if (b.box && b.box.y >= y - LINK_DEST_Y_TOL * linePitch)
            if (!found?.box || b.box.y < found.box.y) found = b;
      if (found) break;
    }
    // W-1330: a destination with no x (FitH) on a page of columns names a height, and every
    // column has a block there; the link's own text ("Advani & Saxe", "2017", "3.1", "[12]")
    // picks the one it names.
    const named = texts.length ? namedBlock(onPage, y, linePitch, dest.x, texts, found) : undefined;
    if (named) return `#${named.id}`;
    if (found) return `#${found.id}`;
  }
  // The page's first block: one that carries the page's marker, else the first starting on it.
  const carrying = index.carrying.get(dest.pageIndex);
  if (carrying && carrying.pageIndex !== dest.pageIndex) return `#page-${dest.pageIndex + 1}`;
  const first = onPage[0] ?? carrying;
  return first ? `#${first.id}` : `#page-${dest.pageIndex + 1}`;
}

/** W-1932: one place a destination can land on: a text block, or an item of a list. */
interface Entry {
  block: Block;
  /** The index of a list's item. */
  item?: number;
  /** Its lines on one page. */
  lines: Line[];
  text: string;
  /** The item's printed number ("12" of "[12]"). */
  number?: string;
}

interface Landed extends Entry {
  /** Where the box test alone would have gone. */
  from: string | undefined;
}

/** W-1932: the entries on each page, from their own source lines. */
function entryIndex(blocks: Block[]): Map<number, Entry[]> {
  const out = new Map<number, Entry[]>();
  const add = (entry: Omit<Entry, "lines">, lines: Line[] | undefined) => {
    const byPage = new Map<number, Line[]>();
    for (const l of lines ?? []) {
      const list = byPage.get(l.pageIndex);
      if (list) list.push(l);
      else byPage.set(l.pageIndex, [l]);
    }
    for (const [page, own] of byPage) {
      const list = out.get(page);
      const e = { ...entry, lines: own };
      if (list) list.push(e);
      else out.set(page, [e]);
    }
  };
  for (const block of blocks) {
    if (block.kind === "paragraph" || block.kind === "heading")
      add({ block, text: blockText(block) }, block.lines);
    else if (block.kind === "list")
      block.items.forEach((it, item) => {
        const number = /^\[?(\d+)[.)\]]?$/u.exec(it.marker.trim())?.[1];
        add({ block, item, text: `${it.marker} ${inlineText(it.content)}`, number }, it.lines);
      });
  }
  return out;
}

/** W-2092: how far right of a destination, in LP, the text of an entry it names may start. */
const INSET_LP = 3;

/**
 * W-1932: the entry whose printed line starts nearest the destination's height. A block's box
 * can't tell: the entries cut from one paragraph all keep that paragraph's box, a list is one
 * block, and a list or paragraph begun on an earlier page has no box on this one. Only where the
 * box test found running text or nothing but the page; a figure or a heading it found stays.
 * Undefined when the box test's answer stands.
 */
function landedEntry(
  entries: Map<number, Entry[]>,
  dest: Destination,
  linePitch: number,
  texts: string[],
  byId: Map<string, Block>,
  from: string | undefined,
): Landed | undefined {
  const { x, y } = dest;
  if (y === undefined) return undefined;
  const old = from ? byId.get(from.slice(1)) : undefined;
  // W-2092: a heading stands under the entry when the page opens with the end of the list or
  // over it when the entry is the first: an entry that the link names is meant, not the heading.
  const heading = old?.kind === "heading" ? old : undefined;
  if (
    !heading &&
    (old ? old.kind !== "paragraph" && old.kind !== "list" : !from?.startsWith("#page-"))
  )
    return undefined;
  const names = linkNames(texts);
  const score = (e: Entry) => nameScore(e.text, names);
  const near: { entry: Entry; line: Line; off: number }[] = [];
  const look = (entry: Entry, left: number) => {
    let best: Line | undefined;
    let off = linePitch;
    for (const l of entry.lines) {
      if (x !== undefined && (x < l.box.x - left || x > l.box.x + l.box.width)) continue;
      const d = Math.abs(l.box.y - y);
      if (d < off || (d === off && !best)) {
        best = l;
        off = d;
      }
    }
    if (best) near.push({ entry, line: best, off });
  };
  const own = entries.get(dest.pageIndex) ?? [];
  for (const entry of own) look(entry, linePitch);
  // W-2092: a destination at the page's margin, with the list's text set in from it.
  if (!near.length)
    for (const entry of own) if (score(entry) > 0) look(entry, INSET_LP * linePitch);
  // A destination often lies above its entry, on the end of the one before, and in some files
  // further down the page the more: the item of that list with the link's own number is meant.
  const cited = /^[[(]?(\d+)[\])]?$/u.exec(texts[0]?.trim() ?? "")?.[1];
  const numbered = own.filter(
    (e) =>
      cited !== undefined &&
      e.number === cited &&
      (e.block.id === old?.id || Math.abs((e.lines[0]?.box.y ?? Number.NaN) - y) <= 2 * linePitch),
  );
  if (heading) {
    const headed = nameScore(blockText(heading), names);
    const named = near
      .filter((n) => n.entry.block.kind !== "heading" && score(n.entry) > headed)
      .sort((a, b) => score(b.entry) - score(a.entry) || a.off - b.off)[0];
    return headed || !named ? undefined : { ...named.entry, from };
  }
  if (numbered.length === 1 && numbered[0]) return { ...numbered[0], from };
  if (!near.length) return undefined;
  near.sort((a, b) => a.off - b.off);
  let pick = near[0] as (typeof near)[number];
  // With no x to go by, each column has a line at that height: the link's words must choose.
  const columns = near.some((n) => {
    const a = n.line.box;
    const b = pick.line.box;
    return a.x >= b.x + b.width || b.x >= a.x + a.width;
  });
  const ranked = near
    .map((n) => ({ ...n, score: score(n.entry) }))
    .sort((a, b) => b.score - a.score);
  const [top, second] = ranked;
  if (top && top.score > 0 && top.score > (second?.score ?? 0) && top.score > score(pick.entry))
    pick = top;
  else if (columns && x === undefined && !(top && top.score > (second?.score ?? 0)))
    return undefined;
  const { entry } = pick;
  // What the box test found is this entry, or names the link better.
  if (old && entry.block.id === old.id && !entry.item) return undefined;
  if (old && old.kind !== "list" && nameScore(blockText(old), names) > score(entry))
    return undefined;
  return { ...entry, from };
}

/** W-1330: words in link text that never name an entry: "et al.", "and", "Section", "Fig.". */
const NAMELESS = new Set(
  (
    "et al and und et the see cf eg ie also in of on to pp fig figs figure figures sec sect " +
    "section sections eq eqs equation equations tab table tables app appendix appendices ch " +
    "chap chapter chapters part lemma theorem thm proposition prop corollary cor definition " +
    "def remark algorithm alg example ex note notes ref refs reference references page is as at " +
    "by an or we it be for with from our this that are was"
  ).split(" "),
);

/** W-1330: folded for matching: no accents, lower case. */
function fold(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

const YEAR = /^(1[5-9]|20)\d\d[a-z]?$/;
/** A label at a block's start: "3.1.", "C.2.", "[12]", "Figure 3:", "Lemma C.4.". */
const LEADING = /^[^\p{L}\p{N}]*(?:\p{L}+\.?\s+)?(\p{L}?\.?\d+(?:\.\d+)*\p{L}?)/u;

/**
 * W-1330 (WP-DQ): the names a link's texts carry. Surnames (words of two letters or more, but
 * not "et al.", "and" or a kind word like "Section"), years, and labels ("3.1", "C.2", "12",
 * "2b").
 */
export function linkNames(texts: string[]): { words: Set<string>; labels: Set<string> } {
  const words = new Set<string>();
  const labels = new Set<string>();
  for (const t of texts) {
    const f = fold(t);
    for (const m of f.matchAll(/\p{L}[\p{L}'’-]*/gu))
      if (m[0].length >= 2 && !NAMELESS.has(m[0])) words.add(m[0]);
    for (const m of f.matchAll(/(?:\p{L}\.)?\d+(?:\.\d+)*\p{L}?/gu)) labels.add(m[0]);
  }
  return { words, labels };
}

/** W-1330: how well a block's start matches a link's names; 0 is not at all. */
export function nameScore(text: string, names: ReturnType<typeof linkNames>): number {
  const head = fold(text).slice(0, NAME_HEAD_CHARS);
  const own = new Set(head.match(/\p{L}[\p{L}'’-]*/gu) ?? []);
  const nums = new Set(head.match(/\d+[a-z]?/g) ?? []);
  let score = 0;
  for (const w of names.words) if (own.has(w)) score += 2;
  for (const l of names.labels) if (YEAR.test(l) && nums.has(l)) score++;
  const lead = LEADING.exec(head)?.[1];
  if (lead && names.labels.has(lead)) score += 3;
  return score;
}

/** W-1330: characters of a block's start searched for a link's names (an entry's authors and year). */
const NAME_HEAD_CHARS = 300;
/** W-1330: how far below a destination's y a block it names may start, in LP. */
const NAME_BELOW_LP = 3;

/**
 * W-1330 (WP-DQ): among the blocks at a destination's height (one per column, and those starting
 * up to NAME_BELOW_LP below it), the one the link's texts name, when it names it better than the
 * block the height alone picked. Undefined when none does.
 */
function namedBlock(
  onPage: Block[],
  y: number,
  linePitch: number,
  x: number | undefined,
  texts: string[],
  found: Block | undefined,
): Block | undefined {
  const names = linkNames(texts);
  if (!names.words.size && !names.labels.size) return undefined;
  const tol = LINK_DEST_Y_TOL * linePitch;
  const near = onPage.filter(
    (b) =>
      b.box &&
      b.kind !== "scene-break" &&
      b.kind !== "scene-gap" &&
      b.box.y - tol <= y + NAME_BELOW_LP * linePitch &&
      y <= b.box.y + b.box.height &&
      (x === undefined ||
        (x >= b.box.x - Math.max(linePitch, b.box.width / 4) && x <= b.box.x + b.box.width)),
  );
  const base = found ? nameScore(blockText(found), names) : 0;
  let best: Block | undefined;
  let bestScore = base;
  let tie = false;
  for (const b of near) {
    if (b === found) continue;
    const s = nameScore(blockText(b), names);
    if (s > bestScore) {
      best = b;
      bestScore = s;
      tie = false;
    } else if (s === bestScore && best) tie = true;
  }
  return best && !tie ? best : undefined;
}

/** Characters that never count when matching anchor text: spaces and (soft) hyphens. */
const IGNORED = /[\s­-]/u;

const WORD = /[\p{L}\p{N}\p{M}]/u;
const OPENER: Record<string, string> = { "]": "[", ")": "(", "}": "{" };
const CLOSER: Record<string, string> = { "[": "]", "(": ")", "{": "}" };

/**
 * W-103 (link round): a character's advance as a share of an average one, so a link rectangle
 * picks the right characters out of a run whose glyph widths we don't have. Brackets, commas
 * and spaces are narrow; digits and most letters are wide.
 */
export function charWeight(c: string): number {
  if (/\s/.test(c)) return 0.5;
  if (/[.,;:'’!|]/.test(c)) return 0.5;
  if (/[()[\]{}\-–]/.test(c)) return 0.6;
  if (/[iljtfr]/.test(c)) return 0.6;
  if (/[mwMW—]/.test(c)) return 1.6;
  if (/[A-Z]/.test(c)) return 1.3;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c)) return 2;
  return 1;
}

/** W-2027: the pieces of a run's text a link takes whole: a picture's mark, or a character. */
const PIECES = new RegExp(`${PICTURE_MARK.source}|[\\s\\S]`, "gu");
const pieceWeight = (piece: string) =>
  piece.startsWith("\uFFF9") && piece.length > 1
    ? [...pictureMarksAsText(piece)].reduce((a, c) => a + charWeight(c), 0)
    : charWeight(piece);

export interface Anchor {
  /** The link's text, snapped to whole words and balanced brackets. */
  text: string;
  /** The text of the anchor's first line before it, to find the right occurrence. */
  before: string;
  /** W-1458: that line's own text before it, when `before` took the line above too. */
  own?: string;
  /** W-1930: the anchor's first line, and the part of it the link covers. */
  line?: Line;
  at?: Box;
}

/**
 * W-103 (link round): the anchor text under a link rectangle. Each overlapped line's characters
 * are placed by weighted widths (charWeight); those the rectangle covers by at least
 * LINK_RECT_OVERLAP are picked. Each piece is then snapped: stray punctuation at the edges is
 * dropped, a lone bracket takes its partner from beside the link or is dropped, and a cut word
 * or number is made whole. So "[2|9]," never links "9]," and "(1|3)" never links "3)".
 */
/** W-1331: a link with fewer characters than this before it on its line takes the line before too. */
const LINE_START_CONTEXT = 6;

/** The rectangle covers enough of the run's height (W-103). */
function onRows(run: Line["runs"][number], box: Box): boolean {
  const top = Math.max(run.y, box.y);
  const bottom = Math.min(run.y + run.height, box.y + box.height);
  return bottom - top >= LINK_RECT_OVERLAP * run.height;
}

/** W-1331: the nearest line above `lines[at]` in its column (lines overlapping it across). */
function lineAbove(lines: Line[], at: number): Line | undefined {
  const line = lines[at];
  if (!line) return undefined;
  const b = line.box;
  let best: Line | undefined;
  for (const l of lines) {
    const o = l.box;
    if (l === line || o.y + o.height / 2 >= b.y) continue;
    if (o.x >= b.x + b.width || b.x >= o.x + o.width) continue;
    if (!best || o.y > best.box.y) best = l;
  }
  return best;
}

export function anchorInBox(lines: Line[], box: Box): Anchor | undefined {
  const pieces: Array<{ text: string; before: string; line: number }> = [];
  for (const [index, line] of lines.entries()) {
    // (Speed round) A line none of whose runs the rectangle overlaps gives nothing below.
    if (!line.runs.some((run) => onRows(run, box))) continue;
    let str = "";
    const xs: Array<[number, number]> = [];
    for (const run of line.runs) {
      const onLine = onRows(run, box);
      if (str && run.gapBefore !== "none") {
        str += " ";
        xs.push([Number.NaN, Number.NaN]);
      }
      // W-2027: a picture's mark is one piece: a rectangle takes all of it or none.
      const chars = run.text.match(PIECES) ?? [];
      const total = chars.reduce((a, c) => a + pieceWeight(c), 0) || 1;
      let x = run.x;
      for (const c of chars) {
        const w = (run.width * pieceWeight(c)) / total;
        str += c;
        // One entry per UTF-16 unit, so indices into `str` index `xs`.
        for (let u = 0; u < c.length; u++) xs.push(onLine ? [x, x + w] : [Number.NaN, Number.NaN]);
        x += w;
      }
    }
    let i0 = -1;
    let i1 = -1;
    xs.forEach(([a, b], i) => {
      if (Number.isNaN(a)) return;
      const covered = Math.min(b, box.x + box.width) - Math.max(a, box.x);
      if (covered >= LINK_RECT_OVERLAP * (b - a)) {
        if (i0 < 0) i0 = i;
        i1 = i;
      }
    });
    if (i0 < 0) continue;
    const snapped = snapAnchor(str, i0, i1 + 1);
    if (snapped)
      pieces.push({
        text: str.slice(snapped[0], snapped[1]),
        before: str.slice(0, snapped[0]),
        line: index,
      });
  }
  const first = pieces[0];
  if (!first) return undefined;
  // W-1331 (WP-DQ): a link at the start of its line takes the end of the line before as its
  // context, so "Belkin et al." opening a line is told from the same words on the line above.
  let before = first.before;
  const previous = lineAbove(lines, first.line);
  if (before.trim().length < LINE_START_CONTEXT && previous) before = `${previous.text} ${before}`;
  // W-1444 (new in WP-DW): a reference's number does not take the small word after it ("4.1
  // is"): a rectangle a little wider than its number reaches the next word's first letters.
  let text = pieces.map((p) => p.text).join(" ");
  const tail = REF_NUMBER_TAIL.exec(text);
  if (tail && (OTHER_KIND_WORD.test(before) || floatWord(before))) text = tail[1] as string;
  const line = lines[first.line] as Line;
  const x = Math.max(line.box.x, box.x);
  const at = {
    ...line.box,
    x,
    width: Math.max(0, Math.min(line.box.x + line.box.width, box.x + box.width) - x),
  };
  return before === first.before
    ? { text, before, line, at }
    : { text, before, own: first.before, line, at };
}

/** W-1444: a reference number ("4.1", "C.16", "3b") with a short lower-case word after it. */
const REF_NUMBER_TAIL = /^([A-Z]?\d+(?:\.\d+)*[a-z]?)\s+\p{Ll}{1,3}$/u;

/** W-103 (link round): [start, end) of `s` grown or shrunk to whole words and balanced brackets. */
export function snapAnchor(s: string, start: number, end: number): [number, number] | undefined {
  let a = start;
  let b = end;
  const trim = () => {
    // W-1460: a leading closer or trailing opener belongs to the neighbouring text.
    while (a < b && (OPENER[s[a] as string] || /[\s,.;:]/.test(s[a] as string))) a++;
    // (Changed in check round) a full stop ends the sentence, not the link, unless it ends a
    // short abbreviation ("et al.", "Fig.", "p."): "Attention is all you need." and
    // "https://x.org/a." lose it, "6d." too.
    while (
      a < b &&
      (CLOSER[s[b - 1] as string] ||
        /[\s,;:]/.test(s[b - 1] as string) ||
        (s[b - 1] === "." && !/(?:^|[^\p{L}\p{N}])\p{L}{1,3}$/u.test(s.slice(a, b - 1))))
    )
      b--;
  };
  trim();
  // Brackets: a closer with no opener inside takes the opener just before, else is dropped.
  for (let pass = 0; pass < 2 && a < b; pass++) {
    const t = s.slice(a, b);
    const last = t[t.length - 1] as string;
    const first = t[0] as string;
    const count = (o: string, c: string) =>
      [...t].reduce((n, ch) => n + (ch === o ? 1 : ch === c ? -1 : 0), 0);
    if (OPENER[last] && count(OPENER[last] as string, last) < 0) {
      if (s[a - 1] === OPENER[last]) a--;
      else b--;
    } else if (CLOSER[first] && count(first, CLOSER[first] as string) > 0) {
      if (s[b] === CLOSER[first]) b++;
      else a++;
    }
    trim();
  }
  if (a >= b) return undefined;
  while (a > 0 && WORD.test(s[a - 1] as string) && WORD.test(s[a] as string)) a--;
  while (b < s.length && WORD.test(s[b] as string) && WORD.test(s[b - 1] as string)) b++;
  return [a, b];
}

function writableBlock(blocks: Block[], b: number, cloned: Set<number>): Block {
  if (!cloned.has(b)) {
    const { lines, ...rest } = blocks[b] as Block;
    blocks[b] = { ...structuredClone(rest), lines } as Block;
    cloned.add(b);
  }
  return blocks[b] as Block;
}

/** W-103: a mark can point to a note inside its own table. W-1443 still
 * suppresses links to the enclosing figure. Match the cell by position:
 * several measurements, including their marks, can be identical. */
function linkTableNote(
  blocks: Block[],
  cloned: Set<number>,
  page: LinkPage,
  anchor: Anchor,
  dest: Destination,
  href: string,
): boolean {
  const mark = anchor.text.trim();
  const id = anchor.line?.float;
  if (
    !id ||
    href !== `#${id}` ||
    !/^[*†‡§¶‖∗]$/u.test(mark) ||
    !anchor.at ||
    dest.pageIndex !== page.index ||
    dest.y === undefined ||
    dest.x === undefined
  )
    return false;
  const source = page.floats?.find((f) => f.id === id)?.grid;
  const note = source?.notes?.[0];
  if (
    !source ||
    !note?.text.trimStart().startsWith(mark) ||
    Math.abs(dest.y - note.box.y) > NOTE_TARGET_EM * note.size ||
    Math.abs(dest.x - note.box.x) > NOTE_TARGET_EM * note.size
  )
    return false;
  const at = anchor.at;
  let hit: { row: number; column: number } | undefined;
  for (const [row, cells] of source.rows.entries())
    for (const [column, cell] of cells.entries()) {
      if (!cell.lines.some((l) => overlaps(l.box, at))) continue;
      if (hit) return false;
      hit = { row, column };
    }
  if (!hit) return false;
  const b = blocks.findIndex((x) => x.id === id);
  const block = blocks[b];
  if (block?.kind !== "figure" || !block.grid?.notes?.length) return false;
  const content = block.grid.rows[hit.row]?.[hit.column]?.content;
  const text = content && inlineText(content);
  const last = content?.at(-1);
  if (
    !text ||
    last?.kind !== "text" ||
    last.href ||
    !last.text.endsWith(mark) ||
    keepText(text) !== keepText(anchor.line?.text ?? "") ||
    text.indexOf(mark) !== text.length - 1 ||
    !inlineText(block.grid.notes).trimStart().startsWith(`${mark} `)
  )
    return false;
  const copy = writableBlock(blocks, b, cloned);
  if (copy.kind !== "figure" || !copy.grid) return false;
  const grid = copy.grid;
  const target = grid.rows[hit.row]?.[hit.column]?.content;
  if (!target) return false;
  grid.noteId = `${id}-note`;
  const pos = { i: target.length - 1, o: [...last.text].length - 1 };
  splitAndLink(target, pos, pos, `#${grid.noteId}`);

  return true;
}

export function placeLinks(input: PlaceLinksInput): PlaceLinksResult {
  const blocks = input.blocks.map((b) => b);
  const cloned = new Set<number>();
  const warnings: string[] = [];
  let internal = 0;
  let external = 0;
  let dropped = 0;

  const all = input.pages.flatMap((page) =>
    page.links.filter((l) => !input.skip?.has(l)).map((link) => ({ page, link })),
  );
  // Never nest: when links overlap, the one with the smaller rectangle wins (placed first).
  all.sort((a, b) => area(a.link.box) - area(b.link.box) || a.page.index - b.page.index);
  // (Speed round) Built once, not per link: where destinations land, each page's body lines,
  // and the blocks each page's text is in (a clone keeps its page markers, so they hold).
  const destinations = destinationIndex(input.blocks);
  const bodyLines = new Map<PlaceLinksInput["pages"][number], Line[]>();
  const onPage = pageBlocks(blocks);
  const notesOn = pageBlocks(blocks, true);

  // W-1330: each link's anchor text, and the texts of all links naming each destination.
  const lineLists = (page: LinkPage) => {
    let lines = bodyLines.get(page);
    if (!lines) {
      // W-92: a citation kept as text after an equation's picture is linked like body text.
      lines = page.lines.filter(
        (l) => !l.furniture || l.floatTail || (l.float && page.textFloats?.has(l.float)),
      );
      bodyLines.set(page, lines);
    }
    return lines;
  };
  const byId = new Map(input.blocks.map((b) => [b.id, b]));
  const anchors = new Map<PdfLink, Anchor | undefined>();
  const pooled = new Map<string, string[]>();
  for (const { page, link } of all) {
    const anchor = anchorInBox(lineLists(page), link.box);
    anchors.set(link, anchor);
    if (link.target && anchor) {
      const key = destinationKey(link.target);
      const list = pooled.get(key);
      if (list) list.push(anchor.text);
      else pooled.set(key, [anchor.text]);
    }
  }

  // W-1660: list labels aren't text inlines. Locate their source and destination
  // separately, so a marker cannot borrow matching digits from a caption or DOI.
  const markers = new Map<number, { b: number; item: number; line: Line; number: string }[]>();
  blocks.forEach((block, b) => {
    if (block.kind !== "list") return;
    block.items.forEach((it, item) => {
      const number = /^\[?(\d+)[.)\]]?$/u.exec(it.marker.trim())?.[1];
      const line = it.lines?.[0];
      if (!number || !line) return;
      const list = markers.get(line.pageIndex) ?? [];
      list.push({ b, item, line, number });
      markers.set(line.pageIndex, list);
    });
  });
  let entries: Map<number, Entry[]> | undefined;
  const marked = new Set<number>();
  const mark = (b: number, item: number, attrs: { anchorId?: string; markerHref?: string }) => {
    let block = blocks[b];
    if (block?.kind !== "list") return;
    if (!marked.has(b)) {
      block = { ...block, items: block.items.slice() };
      blocks[b] = block;
      marked.add(b);
    }
    const original = block.items[item];
    if (original) block.items[item] = { ...original, ...attrs };
  };
  // W-1661: distinct named resources on separate rows of the same image.
  const handled = new Set<PdfLink>();
  // A short handout may have a self-contained vertical resource list.
  // Tables, sidebars and printed web pages also have linked cells. Avoid
  // duplicating their entire contents as a caption.
  const page = input.pages.length === 1 ? input.pages[0] : undefined;
  for (const [i, b] of blocks.entries()) {
    if (!page || page.links.length < 2) break;
    if (b.kind !== "figure" || !b.float || b.caption || b.grid || b.float === "equation") continue;
    if (page.index !== b.pageIndex) continue;
    const lines = page.panelLines?.filter((l) => l.float === b.id && l.text.trim()) ?? [];
    if (lines.length < 2 || lines.some((l) => /https?:\/\//iu.test(l.text))) continue;
    if (
      lines.some((l, n) => {
        const prev = lines[n - 1];
        return prev && l.box.y < prev.box.y + prev.box.height / 2;
      })
    )
      continue;
    const labels = new Map<Line, PdfLink>();
    for (const link of page.links) {
      if (!link.url || !/^https?:/iu.test(link.url) || input.skip?.has(link)) continue;
      const hits = lines.filter((l) => overlaps(l.box, link.box));
      if (
        hits.length === 1 &&
        hits[0] &&
        anchorInBox(hits, link.box)?.text.trim() === hits[0].text.trim()
      )
        labels.set(hits[0], link);
    }
    if (new Set([...labels.values()].map((l) => l.url)).size < 2) continue;
    const firstLabel = lines.findIndex((l) => labels.has(l));
    // At most one introductory row, then a contiguous majority of labels.
    if (
      firstLabel > 1 ||
      labels.size * 2 <= lines.length ||
      lines.slice(firstLabel, firstLabel + labels.size).some((l) => !labels.has(l))
    )
      continue;
    const caption: Inline[] = [];
    for (const line of lines) {
      if (caption.length) caption.push({ kind: "break" });
      const link = labels.get(line);
      if (link) handled.add(link);
      caption.push({ kind: "text", text: line.text, href: link?.url });
    }
    blocks[i] = { ...b, caption };
  }

  for (const { page, link } of all) {
    if (handled.has(link)) {
      external++;
      continue;
    }
    let href: string | undefined;
    // W-1932: the entry the destination's height names, when it isn't what the box test found.
    let landed: Landed | undefined;
    if (link.url) {
      if (/^(https?:|mailto:)/i.test(link.url)) href = openableUrl(link.url);
      if (!href) {
        dropped++;
        continue;
      }
    } else if (link.target) {
      const texts = pooled.get(destinationKey(link.target)) ?? [];
      href = destinationHref(input.blocks, link.target, input.linePitch, destinations, texts);
      // (A number after "Eq." or "Fig." names no entry: the rules below know those.)
      const kind = anchors.get(link)?.before ?? "";
      if (!EQUATION_WORD.test(kind) && !floatWord(kind)) {
        entries ??= entryIndex(input.blocks);
        landed = landedEntry(entries, link.target, input.linePitch ?? 14, texts, byId, href);
      }
      if (landed && landed.item === undefined) href = `#${landed.block.id}`;
    }
    if (!href) {
      dropped++;
      continue;
    }
    const anchor = anchors.get(link);
    // W-103 (changed in fix round): a link whose text is an equation's number ("(5)") goes to
    // that equation on the destination's page, wherever the destination's point says (a
    // publisher's re-set page moves its equations, not its destinations).
    const eq = anchor && link.target ? /^\(?\s*(\d+[a-z]?)\s*\)?$/.exec(anchor.text.trim()) : null;
    // W-1332 (WP-DQ): a number after "Figure" or "Table" names a float, never an equation: it
    // goes to the float whose caption carries that number on the destination's page (a sub-figure
    // "Figure (2b)" to the whole figure, not to the "(a)" label under it).
    const kind = anchor ? floatWord(anchor.before) : undefined;
    // W-1332. Once a caption moves into its figure, the nearest paragraph
    // can be the reference itself. Require a unique, exact dotted caption.
    if (
      anchor &&
      kind &&
      link.target?.pageIndex === page.index &&
      href.startsWith("#") &&
      /^\d+(?:\.\d+)+$/u.test(anchor.text.trim())
    ) {
      const source = byId.get(href.slice(1));
      if (
        source?.kind === "paragraph" &&
        source.pageIndex === page.index &&
        source.box &&
        overlaps(source.box, link.box)
      ) {
        const word = /^fig/i.test(kind) ? "fig(?:ure)?" : "tab(?:le)?";
        const number = anchor.text.trim().replaceAll(".", "\\.");
        const head = new RegExp(`^\\s*${word}\\.?\\s*${number}(?![a-z0-9]|\\.\\d)`, "i");
        const hits = blocks.filter(
          (b) =>
            b.pageIndex === page.index &&
            b.kind === "figure" &&
            b.float !== "equation" &&
            b.caption &&
            head.test(inlineText(b.caption)),
        );
        if (hits.length === 1 && hits[0]) href = `#${hits[0].id}`;
      }
    }
    if (eq && kind && link.target) {
      // W-1332. An attached caption can contradict the kind or the number.
      // Keep a panel target when the evidence for another picture is ambiguous.
      const landed = href?.startsWith("#") ? byId.get(href.slice(1)) : undefined;
      const onFloat = landed?.kind === "figure" && landed.float !== "equation";
      const label = onFloat && landed.caption ? inlineText(landed.caption) : "";
      const conflicts = /^fig/i.test(kind)
        ? /^\s*tab(?:le|\.)?\s*\d/i.test(label)
        : /^\s*fig(?:ure|\.)?\s*\d/i.test(label);
      const hit =
        onFloat && !conflicts
          ? numberedAlternative(blocks, link.target.pageIndex, kind, eq[1] as string, label)
          : captionedFloat(
              blocks,
              link.target.pageIndex,
              kind,
              eq[1] as string,
              link.target.pageIndex === page.index ? link.box : undefined,
              onFloat,
            );
      if (hit) href = `#${hit.id}`;
    } else if (
      eq &&
      link.target &&
      landed?.number !== eq[1] &&
      !namesOther(anchor as Anchor, eq[1] as string, href, byId)
    ) {
      const pageIndex = link.target.pageIndex;
      const hit = blocks.find(
        (b) =>
          b.kind === "figure" &&
          b.float === "equation" &&
          b.number === eq[1] &&
          b.pageIndex === pageIndex,
      );
      if (hit) href = `#${hit.id}`;
    }
    // A rectangle can include the kind word as well as the equation number.
    const named = anchor && /^(?:eqn?|equation)\.?\s*\((\d+[a-z]?)\)$/iu.exec(anchor.text.trim());
    if (named && link.target) {
      const hits = blocks.filter(
        (b) =>
          b.kind === "figure" &&
          b.float === "equation" &&
          b.number === named[1] &&
          b.pageIndex === link.target?.pageIndex,
      );
      if (hits.length === 1 && hits[0]) href = `#${hits[0].id}`;
    }
    const whole =
      anchor && /^(fig(?:ure)?s?|tab(?:le)?s?)\.?\s*(\d+[a-z]?)$/iu.exec(anchor.text.trim());
    if (whole && link.target) {
      const hit = captionedFloat(
        blocks,
        link.target.pageIndex,
        whole[1] as string,
        whole[2] as string,
        link.target.pageIndex === page.index ? link.box : undefined,
      );
      if (hit?.kind === "figure" || hit?.kind === "verse") href = `#${hit.id}`;
    }
    // W-1908: "Fig. 2(b)" whose destination found no float (a paragraph near it, even the one the
    // link stands in) goes to the figure of that number on the destination's page.
    const panel = anchor && FLOAT_PANEL.exec(anchor.text.trim());
    if (panel && link.target && href?.startsWith("#")) {
      const to = byId.get(href.slice(1));
      const hit =
        to?.kind === "figure"
          ? undefined
          : captionedFloat(
              blocks,
              link.target.pageIndex,
              panel[1] as string,
              panel[2] as string,
              link.target.pageIndex === page.index ? link.box : undefined,
            );
      if (hit?.kind === "figure") href = `#${hit.id}`;
    }
    if (eq && !kind && link.target) {
      const number = eq[1];
      const source = markers
        .get(page.index)
        ?.find(
          (m) =>
            m.number === number &&
            overlaps(m.line.box, link.box) &&
            Math.abs(m.line.box.x - link.box.x) <= m.line.size,
        );
      if (source) {
        mark(source.b, source.item, { markerHref: href });
        internal++;
        continue;
      }
      const y = link.target.y;
      const hits = markers
        .get(link.target.pageIndex)
        ?.filter(
          (m) =>
            m.number === number && y !== undefined && Math.abs(m.line.box.y - y) <= m.line.size,
        );
      if (hits?.length === 1 && hits[0]) {
        const { b, item } = hits[0];
        const anchorId = `${blocks[b]?.id}-item-${item + 1}`;
        mark(b, item, { anchorId });
        href = `#${anchorId}`;
      }
    }
    // W-1932: a list's own item, when no rule above found something better.
    if (landed?.item !== undefined && href === landed.from) {
      const b = blocks.findIndex((x) => x.id === landed?.block.id);
      const anchorId = `${landed.block.id}-item-${landed.item + 1}`;
      mark(b, landed.item, { anchorId });
      href = `#${anchorId}`;
    }
    if (anchor && link.target && linkTableNote(blocks, cloned, page, anchor, link.target, href)) {
      internal++;
      continue;
    }
    let placed = false;
    if (anchor)
      placed = wrapText(
        blocks,
        onPage(page.index),
        cloned,
        page.index,
        anchor,
        href,
        notesOn(page.index),
      );
    else {
      // A link over no text wraps the image under it.
      const fig = blocks.findIndex(
        (b) =>
          b.kind === "figure" && b.pageIndex === page.index && b.box && overlaps(b.box, link.box),
      );
      // W-1661: ISO 27729 identifiers are sometimes printed as an icon by the name.
      if (fig < 0 && link.url && /^https?:\/\/[^/]+\/(?:\d{4}-){3}\d{3}[\dX]$/iu.test(link.url)) {
        const l = page.lines.find(
          (l) =>
            overlaps(l.box, link.box) &&
            Math.abs(l.box.x + l.box.width - link.box.x) < l.size &&
            /^\p{Lu}[\p{L}\p{M} .’-]+$/u.test(l.text),
        );
        if (l) {
          const matches = onPage(page.index).filter((i) => {
            const block = blocks[i];
            return (
              block?.kind === "paragraph" &&
              block.box &&
              overlaps(block.box, l.box) &&
              block.lines?.some((o) => o.baseline === l.baseline)
            );
          });
          if (matches.length === 1)
            placed = wrapText(
              blocks,
              matches,
              cloned,
              page.index,
              { text: l.text, before: "", line: l, at: l.box },
              href,
            );
        }
      }
      if (fig >= 0) {
        const b = blocks[fig] as Block & { kind: "figure" };
        if (!b.href) {
          blocks[fig] = { ...b, href };
          placed = true;
        }
      }
    }
    if (!placed) {
      dropped++;
      continue;
    }
    if (link.url) external++;
    else internal++;
  }
  if (dropped) warnings.push(`link-dropped: ${dropped} PDF links were not kept`);
  // W-1933: only blocks that took a link here, which are copies.
  let addresses = 0;
  let doiTargets = 0;
  if (external) {
    const pagesByIndex = new Map(input.pages.map((page) => [page.index, page]));
    for (const b of cloned) {
      const block = blocks[b] as Block;
      // A table's cells keep their words: an address made whole is one long word, and the
      // table would no longer fit the screen as it did (W-135).
      const cells = new Set(
        block.kind === "figure" ? block.grid?.rows.flatMap((r) => r.map((c) => c.content)) : [],
      );
      const lists = linkLists(block);
      // A link can belong to a later source page even when its list has no page marker.
      // Check all plausible pages for another occurrence and abstain if any is unavailable.
      const pageIndices = new Set([
        block.pageIndex,
        ...(block.lines ?? []).map((l) => l.pageIndex),
      ]);
      for (const list of lists)
        for (const inline of list) if (inline.kind === "page") pageIndices.add(inline.pageIndex);
      const sourcePages = [...pageIndices].map((index) => pagesByIndex.get(index));
      const sourceLines = sourcePages.every((page) => page !== undefined)
        ? sourcePages.flatMap(lineLists)
        : null;
      for (const list of lists) {
        const counts = repairAddresses(list, cells.has(list), sourceLines);
        addresses += counts.addresses;
        doiTargets += counts.doiTargets;
      }
    }
  }
  return { blocks, internal, external, dropped, addresses, doiTargets, warnings };
}

/**
 * W-1412: a kind word other than an equation's just before a link ("Section ", "Theorem ",
 * "Appendix "): its number names that, not an equation.
 */
const OTHER_KIND_WORD =
  /(?:§|\b(?:sec(?:t(?:ion)?)?s?|chap(?:ter)?s?|ch|parts?|app(?:endix|endices)?|theorems?|thm|lemmas?|propositions?|prop|corollar(?:y|ies)|cor|definitions?|def|remarks?|examples?|ex|assumptions?|conditions?|claims?|conjectures?|hypothes[ie]s|problems?|exercises?|questions?|algorithms?|alg|steps?|lines?|pages?|pp?|footnotes?|notes?|items?|cases?|stages?|phases?|rules?|axioms?|properties|property|observations?|facts?|tasks?|experiments?|setting))\.?\s*$/iu;

/**
 * W-1412 (new in this round): a bare number links to an equation only when nothing says it names
 * something else. Not when a kind word other than an equation's comes just before it ("Section
 * 2"), nor when the link's own destination lands on a block that is not an equation and opens
 * with that number as its label (the heading "2. Setup", "Theorem 2."): the destination names it.
 */
function namesOther(
  anchor: Anchor,
  number: string,
  href: string | undefined,
  byId: Map<string, Block>,
): boolean {
  if (/^\(/.test(anchor.text.trim())) return false;
  if (EQUATION_WORD.test(anchor.before)) return false;
  if (OTHER_KIND_WORD.test(anchor.before)) return true;
  const landed = href?.startsWith("#") ? byId.get(href.slice(1)) : undefined;
  if (!landed || (landed.kind === "figure" && landed.float === "equation")) return false;
  const lead = LEADING.exec(fold(blockText(landed)).slice(0, NAME_HEAD_CHARS))?.[1];
  return lead === number.toLowerCase();
}

/** W-1412: an equation's kind word just before a link ("Eq. ", "equation ", "Formula "). */
const EQUATION_WORD = /\b(?:eqn?s?|equations?|formulae?|formulas)\.?\s*$/iu;

/** W-1332: a float's kind word just before a link ("Figure ", "Fig. ", "Table "). */
const FLOAT_WORD = /\b(fig(?:ure)?s?|tab(?:le)?s?)\.?\s*$/i;

// A second linked number in "Figures 2–4" has the same kind as the
// first. A singular label or a hyphen may indicate a chapter number.
const FLOAT_RANGE = /\b(fig(?:ure)?s|tab(?:le)?s)\.?\s*\d+\s*–\s*$/iu;
const floatWord = (before: string) => (FLOAT_WORD.exec(before) ?? FLOAT_RANGE.exec(before))?.[1];

/** W-1332. Only compare simple numbers. "Figure 3a" and "Figure 3.1" can name panels. */
function numberedAlternative(
  blocks: Block[],
  page: number,
  kind: string,
  number: string,
  landed: string,
): Block | undefined {
  if (!/^\d+$/.test(number)) return undefined;
  const head = /^fig/i.test(kind)
    ? /^\s*fig(?:ure|\.)?\s*(\d+)(?=[.:]?(?:\s|$))/i
    : /^\s*tab(?:le|\.)?\s*(\d+)(?=[.:]?(?:\s|$))/i;
  const current = head.exec(landed)?.[1];
  if (!current || current === number) return undefined;
  let match: Block | undefined;
  for (const b of blocks) {
    if (b.pageIndex !== page || b.kind !== "figure" || !b.caption || b.float === "equation")
      continue;
    if (head.exec(inlineText(b.caption))?.[1] !== number) continue;
    if (match) return undefined;
    match = b;
  }
  return match;
}

/**
 * W-1332: the float on `page` whose caption starts "Figure N" (or "Fig. N", "Table N"); a caption
 * set as its own paragraph names the float just before it on the page.
 */
function captionedFloat(
  blocks: Block[],
  page: number,
  kind: string,
  label: string,
  source?: Box,
  attachedOnly = false,
): Block | undefined {
  const number = /^\d+/.exec(label)?.[0];
  if (!number) return undefined;
  const word = /^fig/i.test(kind) ? "fig(?:ure|\\.)?" : "tab(?:le|\\.)?";
  const head = new RegExp(`^\\s*${word}\\s*${number}(?!\\d|\\.\\d)`, "i");
  const onPage = blocks.filter((b) => b.pageIndex === page);
  const isFloat = (b: Block) =>
    (b.kind === "figure" && b.float !== "equation") || b.kind === "table";
  // A mention ("Figure 2 shows…") can precede the actual figure on the same page.
  for (const b of onPage)
    if (b.kind === "figure" && b.caption && head.test(inlineText(b.caption))) return b;
  if (attachedOnly) return undefined;
  for (const [i, b] of onPage.entries()) {
    if (b.kind === "verse" && head.test(blockText(b))) return b;
    if (b.kind !== "paragraph" || !head.test(blockText(b))) continue;
    if (source && b.box && overlaps(b.box, source)) continue;
    // A figure's caption sits under it, a table's over it; failing that, the other side.
    const before = onPage.slice(0, i).reverse().find(isFloat);
    const after = onPage.slice(i + 1).find(isFloat);
    const figure = /^fig/i.test(kind);
    const neighbour = figure ? (before ?? after) : (after ?? before);
    // A picture above the caption can be a grid misclassified as a table, or vice versa.
    // A different printed label is stronger evidence than the shape of the picture.
    if (neighbour?.kind === "table" && figure) return b;
    if (neighbour?.kind === "figure") {
      if (!neighbour.caption && neighbour === before) return neighbour;
      if (
        neighbour.caption &&
        /^\s*(?:fig(?:ure)?|tab(?:le)?)\.?\s*(?:\d|[ivxlcdm]+\b)/i.test(
          inlineText(neighbour.caption),
        )
      )
        return b;
      if (figure && (neighbour.table || neighbour.float === "table")) return b;
      if (!figure && neighbour.float === "figure") return b;
    }
    return neighbour ?? b;
  }
  return undefined;
}

/** W-1330: one key per destination: its name, else its page and point. */
function destinationKey(d: Destination): string {
  return d.name !== undefined
    ? `n:${d.name}`
    : `p:${d.pageIndex}:${Math.round(d.y ?? -1)}:${Math.round(d.x ?? -1)}`;
}

/** Finds `anchor` in a block on `page` and sets `href` on the matching text (W-103). */
/**
 * (Speed round) For each page, the indices (in order) of the blocks whose span covers it and
 * that are not notes: the only blocks wrapAt looks in. `notes`: the notes instead (W-1935).
 */
function pageBlocks(blocks: Block[], notes = false): (page: number) => number[] {
  const byPage = new Map<number, number[]>();
  blocks.forEach((block, b) => {
    if ((block.kind === "note") !== notes) return;
    const span = blockPages(block);
    const pages = new Set<number>();
    for (let p = span.first; p <= span.last; p++) pages.add(p);
    // W-1442: and the pages its source lines are on (a paragraph run on past a figure at the
    // next page's top, whose page marker went with the figure).
    for (const l of block.lines ?? []) pages.add(l.pageIndex);
    for (const p of pages) {
      const list = byPage.get(p);
      if (list) list.push(b);
      else byPage.set(p, [b]);
    }
  });
  return (page) => byPage.get(page) ?? [];
}

/** W-1908: a float named with its panels: "Fig. 2(b)", "Figure 5 (g)", "Fig. 1(a–c)". */
const FLOAT_PANEL =
  /^[[(]?(fig(?:ure)?|tab(?:le)?)\.?\s*(\d+)\s*\([a-z](?:\s*[,–-]\s*[a-z])*\)?[\])]?$/iu;

/** W-1930: characters of a link's line text that tell its place on the page on their own. */
const OWN_CONTEXT = 12;

/** W-1930: the start of an address, the same in every entry of a reference list. */
const ADDRESS_START = /(?:https?:|www\.|10\.\d{4}).*$/iu;

function wrapText(
  blocks: Block[],
  candidates: number[],
  cloned: Set<number>,
  page: number,
  anchor: Anchor,
  href: string,
  /** W-1935: the page's notes, for a link that lies on a note's own line. */
  notes: number[] = [],
): boolean {
  const target = keepText(anchor.text);
  const before = keepText(anchor.before);
  if (!target) return false;
  // W-103 (link round): the occurrence the link is on is the one after the same line text;
  // with less and less of that text, then none (only at a word edge), as a fallback.
  // W-1458 (new in WP-DW): then the words of the link's own line alone ("Fig. " opening a
  // paragraph, whose line above ends the paragraph before), before none.
  const own = keepText(anchor.own ?? "");
  const contexts = [
    ...new Set([before, before.slice(-24), before.slice(-12), before.slice(-6), own, ""]),
  ];
  // W-1930: first in the text that was read from the link's own line, at the place nearest to
  // where the link lies in it. There even a word on its own is safe.
  const near = notes.length ? [...candidates, ...notes] : candidates;
  const homes = homeLists(blocks, near, page, anchor);
  if (homes.size) {
    const state = { already: false, hyphen: anchor.line?.readHyphen };
    for (const ctx of contexts)
      if (wrapAt(blocks, near, cloned, page, ctx, target, href, homes, state)) return true;
      // An address linked twice over is one link; with less context it would go to a title
      // that reads the same.
      else if (state.already) return true;
  }
  // Elsewhere only after enough of its line's text. Where the words stand alone ("https://doi."),
  // text whose own lines are known, and are not the link's, is not the place.
  const address = ADDRESS_START.exec(before)?.[0].length ?? 0;
  const named = namesAddress(anchor.text, href);
  for (const ctx of contexts) {
    const words = ctx.length - address;
    const weak =
      words < OWN_CONTEXT && !named && !standsAlone(blocks, near, ctx, target, words, href);
    if (weak && homes.size) continue;
    if (wrapAt(blocks, candidates, cloned, page, ctx, target, href, weak ? "unknown" : undefined))
      return true;
  }
  const rest = pastMarker(blocks, near, anchor);
  return !!rest && wrapText(blocks, candidates, cloned, page, rest, href, notes);
}

/**
 * W-1905: a link that takes in the number of the list item it opens ("III. Of the …" in a list of
 * chapters) is on the item's words: the number is the item's marker now, no longer in its text.
 */
function pastMarker(blocks: Block[], near: number[], anchor: Anchor): Anchor | undefined {
  const { line, text } = anchor;
  if (!line || (anchor.own ?? anchor.before).trim()) return undefined;
  const marker = (block: Block | undefined): string | undefined => {
    if (block?.kind !== "list") return undefined;
    for (const item of block.items) {
      const first = item.lines?.[0];
      if (first?.pageIndex === line.pageIndex && first.text === line.text)
        if (Math.abs(first.baseline - line.baseline) < 1) return item.marker;
      const inner = marker(item.children);
      if (inner !== undefined) return inner;
    }
    return undefined;
  };
  for (const b of near) {
    const m = marker(blocks[b])?.trim();
    if (!m || !text.startsWith(m)) continue;
    const rest = text.slice(m.length).trimStart();
    return rest && rest !== text ? { ...anchor, text: rest } : undefined;
  }
  return undefined;
}

/**
 * W-1930: words that are long enough and stand once on the page show their place themselves: a
 * title set in rows, whose words the citation beside it repeats in one piece, or a line whose
 * neighbour above was read wrong. The start of an address counts only when it is the link's own.
 */
function standsAlone(
  blocks: Block[],
  near: number[],
  ctx: string,
  target: string,
  /** The characters of `ctx` that count. */
  words: number,
  href: string,
): boolean {
  const start = ADDRESS_START.exec(target);
  if (start && !namesAddress(start[0], href)) return false;
  if (Math.max(0, words) + target.length < OWN_CONTEXT) return false;
  const whole = ctx + target;
  let found = 0;
  for (const b of near)
    for (const list of linkLists(blocks[b] as Block)) {
      const text = keepText(list.map((i) => (i.kind === "text" ? i.text : "")).join(""));
      for (let k = text.indexOf(whole); k >= 0; k = text.indexOf(whole, k + 1))
        if (++found > 1) return false;
    }
  return found === 1;
}

/** The characters that count when matching anchor text. */
function keepText(t: string): string {
  return [...t].filter((c) => !IGNORED.test(c)).join("");
}

/** W-1930: the source lines of each of `linkLists`' lists, where they are known. */
function listLines(block: Block): (Line[] | undefined)[] {
  switch (block.kind) {
    case "heading":
      return block.label ? [block.lines, block.lines] : [block.lines];
    case "verse":
      return block.rows.map((_, i) =>
        block.lines?.length === block.rows.length ? [block.lines[i] as Line] : block.lines,
      );
    case "list":
      return block.items.flatMap((item) => [
        item.lines,
        ...(item.children ? listLines(item.children) : []),
      ]);
    case "aside":
      return block.blocks.flatMap(listLines);
    case "paragraph":
      return [block.lines];
    case "note":
      return [block.lines, ...(block.more ?? []).map(() => block.lines)];
    default:
      return [];
  }
}

/** W-1930: a line's place in one list: the characters expected before the link, and the slack. */
interface Home {
  expected: number;
  /** The same counted from the block's start on an earlier page, for a block read whole. */
  whole: number;
  slack: number;
}

/** W-1930: the lists read from the line a link lies on, keyed "block:list". */
function homeLists(
  blocks: Block[],
  candidates: number[],
  page: number,
  anchor: Anchor,
): Map<string, Home> {
  const homes = new Map<string, Home>();
  const { at, line } = anchor;
  if (!at || !line) return homes;
  const middle = at.y + at.height / 2;
  const right = at.x + at.width;
  for (const b of candidates)
    for (const [l, lines] of listLines(blocks[b] as Block).entries()) {
      let before = 0;
      let earlier = 0;
      for (const own of lines ?? []) {
        if (own.pageIndex !== page) {
          if (own.pageIndex < page) earlier += keepText(own.text).length;
          continue;
        }
        const { x, y, width, height } = own.box;
        if (middle > y && middle < y + height && at.x < x + width && x < right) {
          const head = keepText(anchor.own ?? anchor.before).length;
          homes.set(`${b}:${l}`, {
            expected: before + head,
            whole: earlier + before + head,
            slack: 2 * keepText(line.text).length,
          });
          // A run-in heading cut from the paragraph's start keeps no lines: the line is its too.
          const cut = blocks[b - 1];
          if (cut?.kind === "heading" && !cut.lines?.length && cut.pageIndex === page) {
            const [title, text] = [keepText(blockText(cut)), keepText(line.text)];
            if (title && (text.startsWith(title) || title.includes(text.slice(0, OWN_CONTEXT))))
              for (const k of inlineLists(cut).keys())
                homes.set(`${b - 1}:${k}`, { expected: head, whole: head, slack: 0 });
          }
          break;
        }
        before += keepText(own.text).length;
      }
    }
  return homes;
}

/** W-103 (changed in WP-K2): the text a link may wrap, a text table's cells too (W-130). */
function linkLists(block: Block): Inline[][] {
  return [...inlineLists(block), ...gridLists(block)];
}

function wrapAt(
  blocks: Block[],
  candidates: number[],
  cloned: Set<number>,
  page: number,
  ctx: string,
  target: string,
  href: string,
  /** W-1930: only these lists, each at the place nearest the one expected; or only the lists
   * whose source lines aren't known. */
  only?: Map<string, Home> | "unknown",
  /** `hyphen`: a hyphen of the link's line was read from its outline (W-2076). */
  state?: { already: boolean; hyphen?: boolean },
): boolean {
  const web = /^https?:/i.test(href);
  for (const b of candidates) {
    const block = blocks[b] as Block;
    // W-1443 (new in WP-DW): a float's caption never links to the float itself. Found there
    // after its line text, the link wraps nothing, so that it is not set on the same number in
    // the text around ("§3.4" taking the link of "Figure 3"); by its words alone, the caption is
    // passed over for the body's mention ("see Figure 3").
    const self = block.kind === "figure" && href === `#${block.id}`;
    if (self && !ctx) continue;
    const lists = linkLists(block);
    // W-1442 (new in WP-DW): a block with source lines on the page but no marker of it (the
    // marker went with a float placed after the block) is read whole, and only after the
    // link's own line text, never by the number alone.
    const loose =
      block.pageIndex !== page &&
      !lists.some((list) => list.some((i) => i.kind === "page" && i.pageIndex === page)) &&
      (block.lines ?? []).some((l) => l.pageIndex === page);
    if (loose && !ctx) continue;
    // W-1442 (new in WP-DW): the page runs on from one list to the next (a list's items, a
    // table's cells): an item after the page turn has no marker of its own, the turn being in
    // an item before it. Read from the block's first page, its links were never found.
    let current = block.pageIndex;
    for (let l = 0; l < lists.length; l++) {
      const list = lists[l] as Inline[];
      // Map each kept character to (inline, offset), only for text on `page`.
      const chars: Array<{ i: number; o: number; c: string; space: boolean }> = [];
      let space = true;
      list.forEach((inline, i) => {
        if (inline.kind === "page") current = inline.pageIndex;
        if (inline.kind !== "text" || (!loose && current !== page)) return;
        // One entry per UTF-16 unit, so that indices into `flat` (a UTF-16 string) index
        // `chars` too: a maths letter such as U+1D465 is two units (a past crash).
        [...inline.text].forEach((c, o) => {
          if (IGNORED.test(c)) {
            if (/\s/.test(c)) space = true;
            return;
          }
          for (let u = 0; u < c.length; u++) chars.push({ i, o, c: u === 0 ? c : "", space });
          space = false;
        });
      });
      const home = only instanceof Map ? only.get(`${b}:${l}`) : undefined;
      if (only instanceof Map ? !home : only && listLines(block)[l]?.length) continue;
      const flat = chars.map((c) => c.c).join("");
      const places: number[] = [];
      for (let k = flat.indexOf(ctx + target); k >= 0; k = flat.indexOf(ctx + target, k + 1))
        places.push(k + ctx.length);
      if (home) {
        const off = (k: number) => Math.abs(k - (loose ? home.whole : home.expected));
        places.sort((x, y) => off(x) - off(y));
        if (places.length > 1 && ctx.length < OWN_CONTEXT)
          while (places.length && off(places.at(-1) as number) > home.slack) places.pop();
      }
      for (const at of places) {
        // Without context, never inside a word: "1" is not the 1 of "COVID-19".
        const edge = (k: number) => {
          const c = chars[k];
          const p = chars[k - 1];
          if (!c || !p || c.space || !WORD.test(c.c || "x") || !WORD.test(p.c || "x")) return true;
          // W-2076: a link on "Figure 4" of "Figure 4-3" ends at the hyphen, though hyphens
          // don't count here, as it did at the comma the hyphen's text was.
          const part = state?.hyphen && p.i === c.i ? list[c.i] : undefined;
          return (
            part?.kind === "text" && /^\d-\d$/.test([...part.text].slice(p.o, c.o + 1).join(""))
          );
        };
        if (!ctx && (!edge(at) || !edge(at + target.length))) continue;
        // W-1930: nor inside a longer number after a word or less: "7" after "6" is not in "5679".
        const cuts = (k: number) => {
          const [p, c] = [chars[k - 1], chars[k]];
          return p?.i === c?.i && p?.o === (c?.o ?? 0) - 1 && /^\d\d$/.test(`${p?.c}${c?.c}`);
        };
        if (ctx.length < OWN_CONTEXT && (cuts(at) || cuts(at + target.length))) continue;
        // W-103 (changed in check round): the link takes the whole word in the block, as the
        // anchor did on its line: a word joined across a line-end hyphen ("Edit-" + "ing"), or
        // a year's letter on the next line ("2024" + "b"), is not cut by the link's edge.
        let s0 = at;
        let s1 = at + target.length;
        while (s0 > 0 && !edge(s0)) s0--;
        while (s1 < chars.length && !edge(s1)) s1++;
        if (cutsPictureMark(flat, s0, s1)) continue;
        const start = chars[s0] as { i: number; o: number };
        const end = chars[s1 - 1] as { i: number; o: number };
        const range = list.slice(start.i, end.i + 1);
        // W-1930: a PDF can lay several links over one address, each longer than the last: they
        // fill up what the shorter ones left.
        const others = range.some((x) => x.kind === "text" && x.href && x.href !== href);
        const linked = range.some((x) => x.kind === "text" && x.href);
        const open = range.some((x) => x.kind === "text" && !x.href);
        if (linked && !others && web && !open) {
          if (state) state.already = true;
          continue;
        }
        if (linked && (others || !web)) {
          // W-1460: reordered brackets can give adjacent citations overlapping
          // labels ("2" and "2[]1"). Complete the group only for the same target.
          if (
            !ctx ||
            !/^\p{Nd}+(?:\[\]\p{Nd}+)+$/u.test(target) ||
            range.some((x) => x.kind === "text" && x.href && x.href !== href) ||
            !chars.slice(s0, s1).some(({ i, c }) => {
              const part = list[i];
              return part?.kind === "text" && !part.href && /\p{Nd}/u.test(c);
            })
          )
            continue;
        }
        if (self) return true;
        const fresh = linkLists(writableBlock(blocks, b, cloned))[l] as Inline[];
        splitAndLink(fresh, start, end, href);
        return true;
      }
    }
  }
  return false;
}

function splitAndLink(
  list: Inline[],
  start: { i: number; o: number },
  end: { i: number; o: number },
  href: string,
) {
  const out: Inline[] = [];
  list.forEach((inline, i) => {
    if (i < start.i || i > end.i || inline.kind !== "text") {
      out.push(inline);
      return;
    }
    const chars = [...inline.text];
    const s = i === start.i ? start.o : 0;
    const e = i === end.i ? end.o + 1 : chars.length;
    const before = chars.slice(0, s).join("");
    const mid = chars.slice(s, e).join("");
    const after = chars.slice(e).join("");
    if (before) out.push({ ...inline, text: before });
    if (mid) out.push({ ...inline, text: mid, href });
    if (after) out.push({ ...inline, text: after });
  });
  list.splice(0, list.length, ...out);
}
