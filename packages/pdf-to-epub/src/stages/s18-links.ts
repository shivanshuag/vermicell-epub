// W-103 PDF link annotations, placed on the block stream. Internal links become `#<block id>`
// hrefs (or `#page-N` when the target page has no block), which S18 rewrites to
// `file.xhtml#id` after the file splits (W-86). Web links become `<a href>` around the anchor
// text; other schemes are dropped and their text kept.

import { LINK_DEST_Y_TOL, LINK_RECT_OVERLAP } from "../constants.ts";
import type { Block, Box, Destination, Inline, Line, PdfLink } from "../types.ts";
import { blockPages, gridLists, inlineLists } from "./s18-inlines.ts";

export interface LinkPage {
  index: number;
  /** Body lines; furniture lines are skipped, so links on furniture go with it (W-103). */
  lines: Line[];
  links: PdfLink[];
  /** W-103 (changed in WP-K2): floats written as text tables (W-130): their lines are linked too. */
  textFloats?: Set<string>;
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
): string {
  const onPage = index.onPage.get(dest.pageIndex) ?? [];
  if (dest.y !== undefined) {
    const y = dest.y;
    const inside = onPage.find((b) => b.box && y >= b.box.y && y <= b.box.y + b.box.height);
    if (inside) return `#${inside.id}`;
    const below = onPage.find((b) => b.box && b.box.y >= y - LINK_DEST_Y_TOL * linePitch);
    if (below) return `#${below.id}`;
  }
  // The page's first block: one that carries the page's marker, else the first starting on it.
  const carrying = index.carrying.get(dest.pageIndex);
  if (carrying && carrying.pageIndex !== dest.pageIndex) return `#page-${dest.pageIndex + 1}`;
  const first = onPage[0] ?? carrying;
  return first ? `#${first.id}` : `#page-${dest.pageIndex + 1}`;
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
}

/**
 * W-103 (link round): the anchor text under a link rectangle. Each overlapped line's characters
 * are placed by weighted widths (charWeight); those the rectangle covers by at least
 * LINK_RECT_OVERLAP are picked. Each piece is then snapped: stray punctuation at the edges is
 * dropped, a lone bracket takes its partner from beside the link or is dropped, and a cut word
 * or number is made whole. So "[2|9]," never links "9]," and "(1|3)" never links "3)".
 */
/** The rectangle covers enough of the run's height (W-103). */
function onRows(run: Line["runs"][number], box: Box): boolean {
  const top = Math.max(run.y, box.y);
  const bottom = Math.min(run.y + run.height, box.y + box.height);
  return bottom - top >= LINK_RECT_OVERLAP * run.height;
}

export function anchorInBox(lines: Line[], box: Box): Anchor | undefined {
  const pieces: Array<{ text: string; before: string }> = [];
  for (const line of lines) {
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
      pieces.push({ text: str.slice(snapped[0], snapped[1]), before: str.slice(0, snapped[0]) });
  }
  if (!pieces.length) return undefined;
  return { text: pieces.map((p) => p.text).join(" "), before: pieces[0]?.before ?? "" };
}

/** W-103 (link round): [start, end) of `s` grown or shrunk to whole words and balanced brackets. */
export function snapAnchor(s: string, start: number, end: number): [number, number] | undefined {
  let a = start;
  let b = end;
  const trim = () => {
    while (a < b && /[\s,.;:]/.test(s[a] as string)) a++;
    // (Changed in check round) a full stop ends the sentence, not the link, unless it ends a
    // short abbreviation ("et al.", "Fig.", "p."): "Attention is all you need." and
    // "https://x.org/a." lose it, "6d." too.
    while (
      a < b &&
      (/[\s,;:]/.test(s[b - 1] as string) ||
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

  for (const { page, link } of all) {
    let href: string | undefined;
    if (link.url) {
      if (/^(https?:|mailto:)/i.test(link.url)) href = link.url;
      else {
        dropped++;
        continue;
      }
    } else if (link.target)
      href = destinationHref(input.blocks, link.target, input.linePitch, destinations);
    if (!href) {
      dropped++;
      continue;
    }
    // W-92: a citation kept as text after an equation's picture is linked like body text.
    let lines = bodyLines.get(page);
    if (!lines) {
      lines = page.lines.filter(
        (l) => !l.furniture || l.floatTail || (l.float && page.textFloats?.has(l.float)),
      );
      bodyLines.set(page, lines);
    }
    const anchor = anchorInBox(lines, link.box);
    // W-103 (changed in fix round): a link whose text is an equation's number ("(5)") goes to
    // that equation on the destination's page, wherever the destination's point says (a
    // publisher's re-set page moves its equations, not its destinations).
    const eq = anchor && link.target ? /^\(?\s*(\d+[a-z]?)\s*\)?$/.exec(anchor.text.trim()) : null;
    if (eq && link.target) {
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
    let placed = false;
    if (anchor) placed = wrapText(blocks, onPage(page.index), cloned, page.index, anchor, href);
    else {
      // A link over no text wraps the image under it.
      const fig = blocks.findIndex(
        (b) =>
          b.kind === "figure" && b.pageIndex === page.index && b.box && overlaps(b.box, link.box),
      );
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
    for (let p = span.first; p <= span.last; p++) {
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
  const contexts = [
    ...new Set([before, before.slice(-24), before.slice(-12), before.slice(-6), ""]),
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
    const lists = linkLists(block);
    for (let l = 0; l < lists.length; l++) {
      const list = lists[l] as Inline[];
      // Map each kept character to (inline, offset), only for text on `page`.
      const chars: Array<{ i: number; o: number; c: string; space: boolean }> = [];
      let space = true;
      let current = block.pageIndex;
      list.forEach((inline, i) => {
        if (inline.kind === "page") current = inline.pageIndex;
        if (inline.kind !== "text" || current !== page) return;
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
        if (range.some((x) => x.kind === "text" && x.href)) continue;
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
