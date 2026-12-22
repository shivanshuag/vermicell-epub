// W-103 PDF link annotations, placed on the block stream. Internal links become `#<block id>`
// hrefs (or `#page-N` when the target page has no block), which S18 rewrites to
// `file.xhtml#id` after the file splits (W-86). Web links become `<a href>` around the anchor
// text; other schemes are dropped and their text kept.

import { LINK_DEST_Y_TOL, LINK_RECT_OVERLAP } from "../constants.ts";
import type { Block, Box, Destination, Inline, Line, PdfLink } from "../types.ts";
import { blockPages, blockText, gridLists, inlineLists, inlineText } from "./s18-inlines.ts";

export interface LinkPage {
  index: number;
  /** Body lines; furniture lines are skipped, so links on furniture go with it (W-103). */
  lines: Line[];
  links: PdfLink[];
  /** W-103 (changed in WP-K2): floats written as text tables (W-130): their lines are linked too. */
  textFloats?: Set<string>;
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

export interface Anchor {
  /** The link's text, snapped to whole words and balanced brackets. */
  text: string;
  /** The text of the anchor's first line before it, to find the right occurrence. */
  before: string;
  /** W-1458: that line's own text before it, when `before` took the line above too. */
  own?: string;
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
      const chars = [...run.text];
      const total = chars.reduce((a, c) => a + charWeight(c), 0) || 1;
      let x = run.x;
      for (const c of chars) {
        const w = (run.width * charWeight(c)) / total;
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
  if (tail && (OTHER_KIND_WORD.test(before) || FLOAT_WORD.test(before))) text = tail[1] as string;
  return before === first.before ? { text, before } : { text, before, own: first.before };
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
    if (link.url) {
      if (/^(https?:|mailto:)/i.test(link.url)) href = link.url;
      else {
        dropped++;
        continue;
      }
    } else if (link.target)
      href = destinationHref(
        input.blocks,
        link.target,
        input.linePitch,
        destinations,
        pooled.get(destinationKey(link.target)),
      );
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
    const kind = anchor ? FLOAT_WORD.exec(anchor.before)?.[1] : undefined;
    if (eq && kind && link.target) {
      // Keep a panel target unless its caption explicitly names the other
      // kind of float and the named picture has its own caption on this page.
      const landed = href?.startsWith("#") ? byId.get(href.slice(1)) : undefined;
      const onFloat = landed?.kind === "figure" && landed.float !== "equation";
      const label = onFloat && landed.caption ? inlineText(landed.caption) : "";
      const conflicts = /^fig/i.test(kind)
        ? /^\s*tab(?:le|\.)?\s*\d/i.test(label)
        : /^\s*fig(?:ure|\.)?\s*\d/i.test(label);
      const hit =
        onFloat && !conflicts
          ? undefined
          : captionedFloat(
              blocks,
              link.target.pageIndex,
              kind,
              eq[1] as string,
              link.target.pageIndex === page.index ? link.box : undefined,
              onFloat,
            );
      if (hit) href = `#${hit.id}`;
    } else if (eq && link.target && !namesOther(anchor as Anchor, eq[1] as string, href, byId)) {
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
      anchor && /^(fig(?:ure)?|tab(?:le)?)\.?\s*(\d+[a-z]?)$/iu.exec(anchor.text.trim());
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
    let placed = false;
    if (anchor) placed = wrapText(blocks, onPage(page.index), cloned, page.index, anchor, href);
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
              { text: l.text, before: "" },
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
  return { blocks, internal, external, dropped, warnings };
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
 * that are not notes: the only blocks wrapAt looks in.
 */
function pageBlocks(blocks: Block[]): (page: number) => number[] {
  const byPage = new Map<number, number[]>();
  blocks.forEach((block, b) => {
    if (block.kind === "note") return;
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

function wrapText(
  blocks: Block[],
  candidates: number[],
  cloned: Set<number>,
  page: number,
  anchor: Anchor,
  href: string,
): boolean {
  const keep = (t: string) => [...t].filter((c) => !IGNORED.test(c)).join("");
  const target = keep(anchor.text);
  const before = keep(anchor.before);
  if (!target) return false;
  // W-103 (link round): the occurrence the link is on is the one after the same line text;
  // with less and less of that text, then none (only at a word edge), as a fallback.
  // W-1458 (new in WP-DW): then the words of the link's own line alone ("Fig. " opening a
  // paragraph, whose line above ends the paragraph before), before none.
  const own = keep(anchor.own ?? "");
  const contexts = [
    ...new Set([before, before.slice(-24), before.slice(-12), before.slice(-6), own, ""]),
  ];
  for (const ctx of contexts)
    if (wrapAt(blocks, candidates, cloned, page, ctx, target, href)) return true;
  return false;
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
): boolean {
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
      const flat = chars.map((c) => c.c).join("");
      let from = 0;
      for (;;) {
        const found = flat.indexOf(ctx + target, from);
        if (found < 0) break;
        from = found + 1;
        const at = found + ctx.length;
        // Without context, never inside a word: "1" is not the 1 of "COVID-19".
        const edge = (k: number) => {
          const c = chars[k];
          const p = chars[k - 1];
          return !c || !p || c.space || !WORD.test(c.c || "x") || !WORD.test(p.c || "x");
        };
        if (!ctx && (!edge(at) || !edge(at + target.length))) continue;
        // W-103 (changed in check round): the link takes the whole word in the block, as the
        // anchor did on its line: a word joined across a line-end hyphen ("Edit-" + "ing"), or
        // a year's letter on the next line ("2024" + "b"), is not cut by the link's edge.
        let s0 = at;
        let s1 = at + target.length;
        while (s0 > 0 && !edge(s0)) s0--;
        while (s1 < chars.length && !edge(s1)) s1++;
        const start = chars[s0] as { i: number; o: number };
        const end = chars[s1 - 1] as { i: number; o: number };
        const range = list.slice(start.i, end.i + 1);
        if (range.some((x) => x.kind === "text" && x.href)) {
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
        if (!cloned.has(b)) {
          const { lines, ...rest } = block;
          blocks[b] = { ...structuredClone(rest), lines } as Block;
          cloned.add(b);
        }
        const fresh = linkLists(blocks[b] as Block)[l] as Inline[];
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
