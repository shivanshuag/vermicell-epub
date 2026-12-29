// S12 Cross-page joins (W-47…W-49, W-640, W-641, with the W-104 page-marker placement). A whole-book pass
// that turns the per-page block lists (S9/S10 output, in reading order) into one block stream:
// every page gets its page marker, and a paragraph that runs over a page or column break is
// joined back into one.
//
// Not done here: W-47's list-item continuation at the hanging indent (lists are kept apart).

import {
  DISPLAY_TYPE_RATIO,
  FIT_SLACK_EM,
  ORPHAN_LINES,
  SAME_LEFT_TOL,
  SAME_SIZE_TOL,
} from "../constants.ts";
import type {
  Block,
  BookStats,
  Box,
  Destination,
  Inline,
  Line,
  ListBlock,
  MarginStats,
  ParagraphBlock,
  VerseBlock,
} from "../types.ts";
import { AUTHORED, HAN_SECTION, isGlossary, TURNOVER_MAX_EM, YEAR } from "./s9-paragraphs.ts";
import { urlContinues } from "./s11-inline-styles.ts";
import { lineJoin } from "./s13-hyphenation.ts";
import { joinsWithoutSpace } from "./scripts.ts";

export interface JoinPage {
  index: number;
  /** The page label for its marker (W-104); the caller resolves labels and offsets. */
  label?: string;
  /** The page's blocks in reading order, columns one after the other. */
  blocks: Block[];
  /** The top of the page's note zone (S8), when it has one: the body ends above it. */
  noteTop?: number;
  /** W-80 (round A): the page's display equations (S16 float regions), page points. */
  equations?: Box[];
  /** W-47 (WP-J): the page's other float regions (figures, tables), caption included. */
  floats?: (Box & { headerless?: boolean; table?: boolean; caption?: Line[] })[];
  /** W-1901: the lines inside the page's float regions, which are in no block. */
  drawn?: Line[];
  /** W-641: the page holds a picture (a float region or a large image). */
  pictured?: boolean;
}

export interface CrossPageInput {
  pages: JoinPage[];
  stats: BookStats;
  /** Outline (and link) destinations; no join crosses one at the top of a page (W-49). */
  targets?: Destination[];
}

export interface CrossPageResult {
  blocks: Block[];
  /** Joins made, across pages and across columns. */
  joins: { crossPage: number; crossColumn: number };
  rules: Record<string, number>;
}

/** One column of one page, in reading order. */
interface Segment {
  /** All the blocks of its page (W-2252). */
  onPage?: Block[];
  page: number;
  noteTop?: number;
  equations?: Box[];
  floats?: JoinPage["floats"];
  floatText?: Set<Line>;
  blocks: Block[];
  /** The segment follows another column of the same page. */
  column: boolean;
  /** W-641: its page holds a picture. */
  pictured?: boolean;
  /** W-1901: the lines of its page's blocks of text, by block. */
  prose?: Line[][];
}

/** W-640: a paragraph whose continuation may come after blocks set apart from it. */
interface Held {
  p: ParagraphBlock;
  seg: Segment;
  /** Its type size. */
  size: number;
  /** The blocks after it in its segment, all set apart from it (or skippable). */
  after: Block[];
  /** The blocks of whole segments set apart from it that came since. */
  over?: Block[];
  /** W-2299: it stands over small print, so only a lower-case letter goes on with it. */
  overSmall?: boolean;
}

export function joinPages(input: CrossPageInput): CrossPageResult {
  const { stats } = input;
  const rules: Record<string, number> = {};
  const fire = (rule: string) => {
    rules[rule] = (rules[rule] ?? 0) + 1;
  };
  const joins = { crossPage: 0, crossColumn: 0 };

  // W-48 / W-104: page markers first, so a join carries them along inside the paragraph.
  placePageMarkers(input.pages);

  const segments = input.pages.flatMap((p) => {
    const floatText = captionAndNoteLines(p, stats.linePitch);
    const prose = p.blocks.flatMap((b) => ("lines" in b && b.lines?.length ? [b.lines] : []));
    // W-1901: a picture's box or a caption may have taken in the first line of the text below it.
    for (const l of p.drawn ?? []) prose.push([l]);
    for (const f of p.floats ?? []) for (const l of f.caption ?? []) prose.push([l]);
    return splitColumns(p.index, p.blocks, stats).map((s) => ({
      ...s,
      onPage: p.blocks,
      noteTop: p.noteTop,
      equations: p.equations,
      floats: p.floats,
      floatText,
      pictured: p.pictured || (p.floats?.length ?? 0) > 0,
      prose,
    }));
  });
  // `open` is the paragraph a later segment may continue, with the blocks that may sit between
  // it and its continuation (notes, full-page figures).
  let open: ParagraphBlock | undefined;
  let openVerse: VerseBlock | undefined;
  // W-1338: a list ending its segment, whose last item may run on at the top of the next.
  let openList: ListBlock | undefined;
  let openSegment: Segment | undefined;
  // W-640: the last paragraph followed only by blocks set apart from it (a pull quote, a
  // caption, a box in other type), which its continuation may come after.
  let held: Held | undefined;
  // W-2037: the paragraph held before text set apart from it was held in its place.
  let outer: Held | undefined;
  // W-1901: the held paragraph that this segment's text ended, for the next segment alone.
  let whole: Held | undefined;
  // W-1901: the paragraphs W-640 joined, with their type size and the blocks between their parts.
  const passed = new Map<ParagraphBlock, { size: number; over: Block[] }>();
  const counted = (seg: Segment) => {
    if (seg.column) joins.crossColumn++;
    else joins.crossPage++;
  };
  for (const seg of segments) {
    let first = seg.blocks.findIndex((b) => !skippable(b));
    // W-2037: text set apart is often a list of references or labels, which end in no stop, so
    // the sentence has to be seen running on.
    const setApart = outer !== undefined;
    const runsOnApart = (p: ParagraphBlock, n: ParagraphBlock) => !setApart || sentenceSeen(p, n);
    if (first < 0) {
      // Only notes or full-page figures: skip over them (W-47); an empty page breaks, unless
      // it holds a picture (W-641).
      if (seg.blocks.length === 0 && !seg.pictured) {
        open = undefined;
        openVerse = undefined;
        held = undefined;
        outer = undefined;
      }
      continue;
    }
    // W-2037: the text the first held paragraph is waiting for is back in this segment, maybe under
    // the end of the text set apart, which is joined first.
    const ended: Block[] = [];
    const back = outer ? seg.blocks.findIndex((b) => !apart(b, outer as Held, seg, stats)) : -1;
    if (outer && back >= 0) {
      const end = seg.blocks[first];
      if (
        back > first &&
        end?.kind === "paragraph" &&
        open &&
        openSegment &&
        runsOnApart(open, end) &&
        shouldJoin(open, openSegment, end, seg, stats, input.targets ?? []) === true
      ) {
        appendParagraph(open, end);
        // It still stands above the text on the page.
        ended.push(...seg.blocks.splice(first, 1));
        first = seg.blocks.findIndex((b) => !skippable(b));
        fire("W-47");
        counted(seg);
      }
      held = outer;
      outer = undefined;
    }
    // W-640: the first block of the segment not set apart from the held paragraph.
    const k = held ? seg.blocks.findIndex((b) => !apart(b, held as Held, seg, stats)) : -1;
    if (held && k < 0) {
      // The whole segment is set apart (a box, a pull quote, a caption): the held paragraph
      // may still go on after it.
      held.over = [...(held.over ?? []), ...seg.blocks];
      keepOpen(seg);
      // W-2037: the text set apart may be the one that runs on. One that stops in the middle of a
      // sentence is held in its turn, until a segment that ends whole gives the first one back.
      const own = heldIn(seg, stats);
      if (own && own.p === open && midSentence(own.p)) {
        outer = outer ?? held;
        held = own;
      }
      continue;
    }
    const m = seg.blocks[k];
    let joined: Held | undefined;
    // A quotation in small print under "… represents" is its rest, not the "Moreover" after it.
    const opensAnew =
      held?.overSmall &&
      m?.kind === "paragraph" &&
      !/^\p{Ll}/u.test(inlineText(m.content).trimStart()) &&
      !labelBelow(held);
    if (held && !opensAnew && m?.kind === "paragraph" && (k > first || held.p !== open)) {
      const verdict = shouldJoin(held.p, held.seg, m, seg, stats, input.targets ?? [], {
        after: held.after,
        before: [...ended, ...seg.blocks.slice(0, k)],
      });
      if (verdict === true) {
        appendParagraph(held.p, m);
        const over = [passed.get(held.p)?.over, held.after, held.over, seg.blocks.slice(0, k)];
        passed.set(held.p, { size: held.size, over: over.flatMap((bs) => bs ?? []) });
        seg.blocks.splice(k, 1);
        fire("W-640");
        counted(seg);
        // The joined paragraph now ends in this segment, followed by what came after N.
        joined = { p: held.p, seg, size: held.size, after: seg.blocks.slice(k) };
      }
    }
    const n = seg.blocks[first] as Block;
    let ranOn: ListBlock | undefined;
    // W-2299: the paragraph this segment's first text was joined to, no longer among its blocks.
    let ranIn: ParagraphBlock | undefined;
    if (joined) {
      // Done: the blocks set apart stay where they are, after the whole paragraph.
    } else if (
      openList &&
      openSegment &&
      n.kind === "paragraph" &&
      (itemRunsOn(openList, openSegment, n, seg, stats.bodySize) ||
        itemRunsOver(openList, openSegment, n, seg))
    ) {
      // W-1338 (WP-DQ): the list's last item runs on at the item's indent at the top of the
      // next column or page; a list of the same marks right after it goes on with the list.
      const list = openList;
      ranOn = list;
      const item = list.items.at(-1) as ListBlock["items"][number];
      const tail: ParagraphBlock = { ...n, content: item.content, lines: list.lines ?? [] };
      appendParagraph(tail, n);
      list.lines = tail.lines;
      // W-1930: the item's own lines too, by which its links find it.
      if (item.lines) item.lines = [...item.lines, ...(n.lines ?? [])];
      seg.blocks.splice(first, 1);
      fire("W-1338");
      counted(seg);
      const next = seg.blocks[first];
      if (next?.kind === "list" && sameMarks(list, next)) {
        list.items.push(...next.items);
        list.lines = [...(list.lines ?? []), ...(next.lines ?? [])];
        seg.blocks.splice(first, 1);
      }
    } else if (
      openList &&
      openSegment &&
      n.kind === "list" &&
      sameMarks(openList, n) &&
      listRunsOn(openList, openSegment, n, seg)
    ) {
      // W-1338 (WP-DQ): a list of the same marks at the same indent opening the next column or
      // page goes on with the list.
      ranOn = openList;
      openList.items.push(...n.items);
      openList.lines = [...(openList.lines ?? []), ...(n.lines ?? [])];
      seg.blocks.splice(first, 1);
      fire("W-1338");
      counted(seg);
    } else if (openVerse && openSegment && n.kind === "verse") {
      // W-47 for verse (changed after KOReader review): a stanza that runs over a full page
      // continues in the verse block at the top of the next page.
      if (verseContinues(openVerse, openSegment, n, seg, stats, input.targets ?? [])) {
        appendVerse(openVerse, n);
        seg.blocks.splice(first, 1);
        fire("W-47");
        counted(seg);
      }
    } else if (
      open &&
      openSegment &&
      n.kind === "paragraph" &&
      runsOnApart(open, n) &&
      // W-640: text set apart from the held paragraph (a pull quote, a box) does not run on
      // into text in the held paragraph's own type.
      !(
        held &&
        open !== held.p &&
        apart(open, held, openSegment, stats) &&
        !apart(n, held, seg, stats)
      ) &&
      // (Changed with W-1776) nor does the held paragraph run on into a capital in type set apart
      // from its own (a chart's title over the next page's text).
      !(
        held &&
        open === held.p &&
        apart(n, held, seg, stats) &&
        /^\p{Lu}/u.test(inlineText(n.content).trimStart())
      ) &&
      // W-1901: nor does text set apart under a paragraph that is whole now (a quotation closed by
      // a bracket) run on into a capital in that paragraph's own type.
      !(
        whole &&
        open !== whole.p &&
        apart(open, whole, openSegment, stats) &&
        !apart(n, whole, seg, stats) &&
        !/^\p{Ll}/u.test(inlineText(n.content).trimStart())
      )
    ) {
      const verdict = shouldJoin(open, openSegment, n, seg, stats, input.targets ?? []);
      if (verdict === true) {
        appendParagraph(open, n);
        seg.blocks.splice(first, 1);
        fire("W-47");
        ranIn = open;
        counted(seg);
      } else if (verdict) {
        fire(verdict);
      }
    }
    keepOpen(seg);
    // W-1901: a list that took in the whole segment may go on past its end too.
    if (ranOn && seg.blocks.every(skippable)) {
      openList = ranOn;
      openSegment = { ...seg, blocks: [n] };
    }
    // A paragraph W-640 joined that ends its segment is the one the next segment may continue.
    if (joined && m && joined.after.every(skippable)) {
      open = joined.p;
      openVerse = undefined;
      openList = undefined;
      openSegment = { ...seg, blocks: [...seg.blocks, m] };
    }
    // (Changed with W-1901) a paragraph that is whole now holds nothing back, nor does a
    // quotation when larger text stops mid-sentence after it: held on, it had the text of the
    // pages after it read as set apart from it.
    held =
      joined &&
      !endsSentence(inlineText(joined.p.content)) &&
      !textRunsOn(open, joined) &&
      joined.after.every((b) => apart(b, joined as Held, seg, stats))
        ? joined
        : (heldIn(seg, stats, ranIn) ?? throughout(seg));
    whole = joined && held !== joined ? joined : undefined;
    if (outer && !(held && midSentence(held.p))) {
      held = outer;
      outer = undefined;
    }
  }
  for (const [p, { size, over }] of passed) standNextToRest(p, size, over, segments);
  return { blocks: segments.flatMap((s) => s.blocks), joins, rules };

  /** (Changed with W-1776) a paragraph that filled the whole segment is held past its end too. */
  function throughout(seg: Segment): Held | undefined {
    const size = open && typeSize(open);
    if (!open || !openSegment || size === undefined || !seg.blocks.every(skippable)) return;
    return { p: open, seg: openSegment, size, after: seg.blocks };
  }

  /** The last body paragraph of this segment, followed only by skippable blocks, stays open. */
  function keepOpen(seg: Segment) {
    const lastBody = seg.blocks.findLastIndex((b) => !skippable(b));
    const last = seg.blocks[lastBody];
    openList = undefined;
    if (last?.kind === "paragraph") {
      open = last;
      openVerse = undefined;
      openSegment = seg;
    } else if (last?.kind === "verse") {
      open = undefined;
      openVerse = last;
      openSegment = seg;
    } else if (last) {
      open = undefined;
      openVerse = undefined;
      if (last.kind === "list") {
        openList = last;
        openSegment = seg;
      }
    }
  }
}

/**
 * W-1901: W-640 joined P over blocks set apart from it, which now stand after it. When P still stops
 * in mid-sentence (after a letter, a comma or a hyphen) and text of its own type comes later, that may be its rest, and those blocks would
 * stand between the two; they go before P (where P began a new page, after its mark). Only
 * blocks on the page P began on: a block of a later page would come before that page's mark.
 */
function standNextToRest(p: ParagraphBlock, size: number, over: Block[], segments: Segment[]) {
  // Not "… nobody else reports it.)12": a note's number may close the sentence.
  if (!/[\p{L}\p{M},\-‐]$/u.test(inlineText(p.content).trimEnd())) return;
  const home = segments.find((s) => s.blocks.includes(p));
  if (!home) return;
  const later = segments
    .slice(segments.indexOf(home))
    .flatMap((seg) => seg.blocks.map((b) => ({ b, seg })));
  later.splice(0, later.findIndex((x) => x.b === p) + 1);
  const rest = later.findIndex(({ b }) => {
    const own = typeSize(b);
    return (
      b.kind === "paragraph" &&
      !skippable(b) &&
      !over.includes(b) &&
      own !== undefined &&
      sameSize(own, size)
    );
  });
  const moved = later
    .slice(0, Math.max(rest, 0))
    .filter(({ b }) => over.includes(b) && !skippable(b));
  if (!moved.length || moved.some((x) => x.seg.page !== home.page)) return;
  const mark = p.content[0];
  if (mark?.kind === "page") {
    const top = markerHome((moved[0] as { b: Block }).b);
    if (!top) return;
    p.content = p.content.slice(1);
    top.unshift(mark);
  }
  for (const { b, seg } of moved) seg.blocks.splice(seg.blocks.indexOf(b), 1);
  home.blocks.splice(home.blocks.indexOf(p), 0, ...moved.map((x) => x.b));
}

/** W-2037: running text of two lines or more that stops in the middle of a sentence. */
function midSentence(p: ParagraphBlock): boolean {
  return (p.lines?.length ?? 0) > 1 && !endsSentence(inlineText(p.content));
}

/**
 * W-2037: the sentence is seen to run on from P into N: N opens in lower case, or both sides of the
 * break are letters of a script without case. A lone letter that stands before a capital twice or more
 * in N ("y Your house y Some clay") is a list's bullet, not a word.
 */
function sentenceSeen(p: ParagraphBlock, n: ParagraphBlock): boolean {
  const pText = inlineText(p.content).trimEnd();
  const nText = inlineText(n.content).trimStart();
  if (endsSentence(pText)) return false;
  if (/^\p{Lo}/u.test(nText)) return /[\p{Lo}\p{M}\p{Lm}、，,]$/u.test(pText);
  if (!/^\p{Ll}/u.test(nText)) return false;
  const bullet = /^(\p{Ll})\s+\p{Lu}/u.exec(nText)?.[1];
  return (
    !bullet || (` ${nText}`.match(new RegExp(`\\s${bullet}\\s+\\p{Lu}`, "gu")) ?? []).length < 2
  );
}

/** W-38 (changed in WP-HI): a table's list of abbreviations that ends in a stop: nothing follows. */
function completeGlossary(p: ParagraphBlock): boolean {
  const text = inlineText(p.content);
  return endsSentence(text) && isGlossary(text);
}

/**
 * `open` is running text that stops mid-sentence, set larger than the held paragraph (a quotation)
 * but not as display type. Which of the two sizes is the book's own is not asked: in a book of
 * interviews it is the quotations'.
 */
function textRunsOn(open: ParagraphBlock | undefined, h: Held): boolean {
  if (!open || open === h.p || (open.lines?.length ?? 0) < 2) return false;
  const size = typeSize(open);
  return (
    size !== undefined &&
    size > h.size &&
    !sameSize(size, h.size) &&
    size < DISPLAY_TYPE_RATIO * h.size &&
    !endsSentence(inlineText(open.content))
  );
}

/** A box's edges where its lines start and end; from the right, negated, in right-to-left text. */
const startOf = (b: Box, rtl: boolean): number => (rtl ? -(b.x + b.width) : b.x);
const endOf = (b: Box, rtl: boolean): number => (rtl ? -b.x : b.x + b.width);

/**
 * The boxes of a segment's text in the column of `own`. A page's columns are segments of their own
 * (`splitColumns`) only where they follow from left to right, so from the right they are told apart
 * by their place.
 */
function columnBoxes(seg: Segment, own: Box | undefined, rtl: boolean): Box[] {
  const boxes = seg.blocks.flatMap((b) => (b.box && !skippable(b) ? [b.box] : []));
  if (!rtl || !own) return boxes;
  return boxes.filter((b) => b.x < own.x + own.width && b.x + b.width > own.x);
}

/** The edge a segment's text starts at, in the column of `own`: its blocks' outermost start. */
function blocksStart(seg: Segment, own: Box | undefined, rtl: boolean): number | undefined {
  const xs = columnBoxes(seg, own, rtl).map((b) => startOf(b, rtl));
  return xs.length ? Math.min(...xs) : undefined;
}

/** Whether most of a block's lines run from the right. */
const fromRight = (b: Block): boolean =>
  2 * (b.lines ?? []).filter((l) => l.dir === "rtl").length > (b.lines?.length ?? 0);

/**
 * W-1338: N, opening the next segment in lower case, continues the open list's last item: the
 * item stops short of a sentence's end, the item's later lines sit indented past its mark, and
 * N's lines all start at that same indent from their own column's left. (Changed with W-2086) In
 * a list set as paragraphs the later lines, and N's, start at the margin instead, and after a full
 * line N may open with a capital or a number. (Changed with W-2130) Right-to-left lists are
 * measured from the right. Hebrew and Arabic letters have no lower case, so there the item's last
 * line has to be full.
 */
function itemRunsOn(
  list: ListBlock,
  listSeg: Segment,
  n: ParagraphBlock,
  seg: Segment,
  B: number,
): boolean {
  const item = list.items.at(-1);
  if (!item || item.children || n.align === "center" || !n.lines?.length || !list.lines?.length)
    return false;
  if (/[.!?:;؟؛۔]["”’)»]*\s*$/u.test(inlineText(item.content))) return false;
  const rtl = fromRight(list);
  if (rtl !== fromRight(n)) return false;
  const opening = inlineText(n.content).trimStart();
  const starts = list.lines.map((l) => startOf(l.box, rtl));
  const markX = Math.min(...starts);
  const textX = Math.max(...starts);
  const listLeft = blocksStart(listSeg, list.box, rtl);
  const nLeft = blocksStart(seg, n.box, rtl);
  if (listLeft === undefined || nLeft === undefined) return false;
  const ends = rtl
    ? columnBoxes(listSeg, list.box, rtl)
    : listSeg.blocks.flatMap((b) => (b.box ? [b.box] : []));
  const right = Math.max(...ends.map((b) => endOf(b, rtl)));
  const full = right - endOf((list.lines.at(-1) as Line).box, rtl) <= B;
  const lower =
    /^\p{Ll}/u.test(opening) ||
    (rtl && full && /^[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(opening));
  // W-2086: a list whose items are set as paragraphs goes back to the margin, and so does N.
  // There a full last line runs on into a capital or a number too ("the full … / License."), but
  // not into a rule set as "____".
  if (setAsParagraphs(list, listLeft, rtl) && /[\p{L}\p{N}]/u.test(inlineText(n.content))) {
    if (
      (lower || full) &&
      n.lines.every((l) => Math.abs(startOf(l.box, rtl) - nLeft) <= SAME_LEFT_TOL)
    )
      return true;
  }
  if (!lower) return false;
  if (textX - markX < 0.5 * B) return false;
  const indent = textX - listLeft;
  return n.lines.every((l) => Math.abs(startOf(l.box, rtl) - nLeft - indent) <= SAME_LEFT_TOL);
}

/** W-2086: marks set in from the margin, and every later line of an item at the margin. */
function setAsParagraphs(list: ListBlock, left: number, rtl: boolean): boolean {
  const near = (l: Line) => Math.abs(startOf(l.box, rtl) - left) <= SAME_LEFT_TOL;
  const later = list.items.flatMap((i) => i.lines?.slice(1) ?? []);
  return (
    later.length > 0 &&
    later.every(near) &&
    list.items.every((i) => i.lines?.[0] && !near(i.lines[0]))
  );
}

/**
 * W-1901 for a list's last item: its sentence visibly runs over (see `runsOver`) into N, set as far
 * in as the item's last line. The item's later lines may stand at the margin, left of its mark (a
 * line of dialogue opened by a dash; see W-1902).
 */
function itemRunsOver(list: ListBlock, listSeg: Segment, n: ParagraphBlock, seg: Segment): boolean {
  const item = list.items.at(-1);
  const pl = item?.lines?.at(-1);
  const nl = firstLine(n);
  if (!item?.lines || !pl || !nl || item.children) return false;
  if (n.align || n.className || n.flow?.noJoin) return false;
  // Only text with lower case runs over (see `runsOver`), and that reads from the left.
  const listLeft = blocksStart(listSeg, list.box, false);
  const nLeft = blocksStart(seg, n.box, false);
  if (listLeft === undefined || nLeft === undefined) return false;
  if (Math.abs(nl.box.x - nLeft - (pl.box.x - listLeft)) > SAME_LEFT_TOL) return false;
  const p: ParagraphBlock = {
    kind: "paragraph",
    id: list.id,
    pageIndex: pl.pageIndex,
    content: item.content,
    lines: item.lines,
  };
  return runsOver(p, pl, listSeg, n, nl, seg);
}

/** W-1338: the next list's marks sit at the open list's indent from their own column's left. */
function listRunsOn(list: ListBlock, listSeg: Segment, n: ListBlock, seg: Segment): boolean {
  const a = blocksStart(listSeg, list.box, false);
  const b = blocksStart(seg, n.box, false);
  if (a === undefined || b === undefined || !list.box || !n.box) return false;
  // (Changed in WP-HR) A number that falls back ("26." then "9.") is a title's, set after the list,
  // and the next page's "10." is the next title.
  const numbers = list.items.map((i) => Number(/^\d+(?=\.?$)/.exec(i.marker.trim())?.[0] ?? NaN));
  const last = numbers.at(-1) as number;
  if (last > 1 && last < (numbers.at(-2) ?? 0)) return false;
  // (Changed with W-1890) a panel's list ends with the panel: the next page's "► Introduction" in
  // larger type is a heading with the same mark.
  const ls = typeSize(list);
  const ns = typeSize(n);
  const own = list.lines?.some((l) => l.panel) && !n.lines?.some((l) => l.panel);
  if (own && ls !== undefined && ns !== undefined && !sameSize(ls, ns)) return false;
  return Math.abs(list.box.x - a - (n.box.x - b)) <= SAME_LEFT_TOL;
}

/** Two lists of the same kind of mark: bullets alike, or both numbered. */
function sameMarks(a: ListBlock, b: ListBlock): boolean {
  const kind = (l: ListBlock) => {
    const m = l.items[0]?.marker.trim() ?? "";
    return /\p{N}/u.test(m) ? "n" : m;
  };
  return a.ordered === b.ordered && kind(a) === kind(b);
}

/** Blocks that a join skips over (W-47): notes, full-page figures, a page's foot (W-1768). */
function skippable(b: Block): boolean {
  if (b.kind === "paragraph" && b.lines?.length && b.lines.every((l) => l.pageFoot)) return true;
  return b.kind === "note" || (b.kind === "figure" && b.fullPage === true);
}

// ---------------------------------------------------------------------------------------------
// W-640: blocks set apart from the text

/** The type size most of a block's lines carry (the median), or undefined with no lines. */
function typeSize(b: Block): number | undefined {
  const sizes = (b.lines ?? []).map((l) => l.size).sort((x, y) => x - y);
  return sizes.length ? sizes[Math.floor(sizes.length / 2)] : undefined;
}

const sameSize = (a: number, b: number) => Math.abs(a - b) <= SAME_SIZE_TOL * Math.max(a, b);

/** W-960: a block set in type larger than the body's (a title, a heading, a pull quote). */
function displayType(b: Block, stats: BookStats): boolean {
  const size = typeSize(b);
  return size !== undefined && size > stats.bodySize && !sameSize(size, stats.bodySize);
}

/** W-640: a caption below the picture can fall outside its box. Table
 * notes may also use the very same type as the surrounding paragraph.
 * Follow a contiguous stack of marked notes under the table, stopping
 * at the first unmarked block or change of column. */
function captionAndNoteLines(p: JoinPage, pitch: number) {
  if (!p.floats?.length) return;
  const lines = new Set<Line>();
  for (const f of p.floats) {
    for (const l of f.caption ?? []) lines.add(l);
    if (!f.table || !f.caption?.length) continue;
    let edge = f.y + f.height;
    for (const b of p.blocks) {
      const first = firstLine(b),
        last = lastLine(b);
      if (
        !first ||
        !last ||
        first.box.y < edge - pitch / 4 ||
        first.box.x < f.x - SAME_LEFT_TOL ||
        first.box.x > f.x + f.width
      )
        continue;
      const mark = first.runs[0];
      if (
        (b.kind !== "paragraph" && b.kind !== "verse") ||
        first.box.y > edge + pitch / 2 ||
        mark?.script !== "sup" ||
        mark.size >= first.size ||
        !/^[\p{L}\d*†‡]$/u.test(mark.text.trim()) ||
        first.text.trim() === mark.text.trim() ||
        !b.lines?.every(
          (l) =>
            l.box.x >= f.x - SAME_LEFT_TOL &&
            l.box.x + l.box.width <= f.x + f.width + SAME_LEFT_TOL,
        )
      )
        break;
      for (const l of b.lines) lines.add(l);
      edge = bottom(last);
    }
  }
  return lines;
}

/** Every line of the block lies inside one of the segment's float regions (its caption). */
function inFloat(b: Block, seg: Segment): boolean {
  const ls = b.lines ?? [];
  if (!ls.length || !seg.floats?.length) return false;
  if (seg.floatText && ls.every((l) => seg.floatText?.has(l))) return true;
  return (seg.floats ?? []).some((f) =>
    ls.every((l) => {
      const cx = l.box.x + l.box.width / 2;
      const cy = l.box.y + l.box.height / 2;
      return cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height;
    }),
  );
}

/**
 * W-640: a block set apart from the held paragraph's text, which a sentence may run past: a
 * note or full-page figure (W-47), a figure, table or blank gap, a caption, or text in another
 * type size (a pull quote, a box, an advert, a credit line). A block in the book's body type
 * is never set apart from text in another size: that text is the box, not the block.
 */
function apart(b: Block, h: Held, seg: Segment, stats: BookStats): boolean {
  if (skippable(b)) return true;
  if (b.kind === "figure" || b.kind === "table" || b.kind === "scene-gap") return true;
  if (b.kind === "contents" || b.kind === "scene-break" || b.kind === "aside") return false;
  if (b.flow?.captionOf || inFloat(b, seg)) return true;
  const size = typeSize(b);
  if (size === undefined || sameSize(size, h.size)) return false;
  return sameSize(h.size, stats.bodySize) || !sameSize(size, stats.bodySize);
}

/**
 * W-640: the paragraph of a segment that a later one may continue past blocks set apart from
 * it: the earliest paragraph after which every block is skippable or set apart from it.
 * W-2324: the blocks set apart may be more than one of a size (a copyright line over a licence, the
 * authors' addresses at a page's foot). Whole ones hold nothing back from the text above them, in
 * the book's own size, that stops in the middle of a sentence.
 */
function heldIn(seg: Segment, stats: BookStats, ranIn?: ParagraphBlock): Held | undefined {
  let found: Held | undefined;
  let past = false;
  for (let j = seg.blocks.length - 1; j >= 0; j--) {
    const p = seg.blocks[j] as Block;
    if (p.kind !== "paragraph" || completeGlossary(p)) continue;
    const size = typeSize(p);
    if (size === undefined) continue;
    const h: Held = { p, seg, size, after: seg.blocks.slice(j + 1) };
    if (!h.after.every((b) => apart(b, h, seg, stats))) {
      if (found && (sameSize(found.size, stats.bodySize) || midSentence(found.p))) break;
      past ||= found !== undefined;
      continue;
    }
    const running = (p.lines?.length ?? 0) > 1 && sameSize(size, stats.bodySize);
    if (past && !(running && midSentence(p))) break;
    // as over small print (W-2299): what stands between may be a quotation that ends the sentence
    if (past) h.overSmall = true;
    found = h;
  }
  return found && (overSmallPrint(found, seg, stats, ranIn) ?? found);
}

/**
 * W-2299: two or more blocks of small print at the foot of a column (the rows of a table, an address
 * and a licence) are set apart from the body text above them, not from each other. The body text
 * right above them is the one held when it stops in mid-sentence.
 */
function overSmallPrint(
  foot: Held,
  seg: Segment,
  stats: BookStats,
  ranIn: ParagraphBlock | undefined,
): Held | undefined {
  const small = (b: Block) => {
    const size = typeSize(b);
    return size === undefined || (size < stats.bodySize && !sameSize(size, stats.bodySize));
  };
  if (!small(foot.p)) return undefined;
  const j = seg.blocks.findLastIndex((b) => !skippable(b) && !small(b));
  const p = j < 0 ? ranIn : seg.blocks[j];
  const size = p && typeSize(p);
  if (p?.kind !== "paragraph" || size === undefined || !sameSize(size, stats.bodySize))
    return undefined;
  const h: Held = { p, seg, size, after: seg.blocks.slice(j + 1), overSmall: true };
  return midSentence(p) && h.after.every((b) => apart(b, h, seg, stats)) ? h : undefined;
}

/**
 * W-2371: the first thing under the paragraph is one short line without a stop, the label of a
 * chart. A quotation that ends the paragraph's sentence would stand there, and would fill its first
 * line or end in a stop.
 */
function labelBelow(h: Held): boolean {
  const below = h.after.find((b) => !skippable(b));
  const last = lastLine(h.p);
  return (
    last !== undefined &&
    below?.kind === "paragraph" &&
    below.lines?.length === 1 &&
    2 * (below.lines[0] as Line).box.width < last.box.width &&
    !endsSentence(inlineText(below.content)) &&
    ENDS_IN_WORD.test(inlineText(h.p.content).trimEnd())
  );
}

// ---------------------------------------------------------------------------------------------
// W-48, W-104: page markers

/** The inline list a page marker goes into, for blocks that hold flow text. */
function markerHome(b: Block, trailing = false): Inline[] | undefined {
  switch (b.kind) {
    case "paragraph":
      return b.content;
    case "heading":
      return trailing ? b.content : (b.label ?? b.content);
    case "verse":
      return b.rows.at(trailing ? -1 : 0);
    case "list":
      return b.items.at(trailing ? -1 : 0)?.content;
    case "contents":
      return b.entries.at(trailing ? -1 : 0)?.content;
    default:
      return undefined;
  }
}

/**
 * W-104: a marker at the start of each page's first flow block. A page with no flow text (a
 * blank page, a plate, a dropped contents page) puts its marker just before the next page's.
 */
function placePageMarkers(pages: JoinPage[]) {
  let pending: Inline[] = [];
  let lastHome: Inline[] | undefined;
  for (const page of pages) {
    const homes = page.blocks.map((b) => markerHome(b)).filter((h) => h !== undefined);
    const own = homes.find((h) => h.some((i) => i.kind === "page" && i.pageIndex === page.index));
    const marker: Inline = {
      kind: "page",
      pageIndex: page.index,
      label: page.label ?? String(page.index + 1),
    };
    if (own) {
      // Placed already (by S9): earlier empty pages go just before it.
      own.splice(
        own.findIndex((i) => i.kind === "page" && i.pageIndex === page.index),
        0,
        ...pending,
      );
      pending = [];
    } else if (homes[0]) {
      homes[0].unshift(...pending, marker);
      pending = [];
    } else {
      pending.push(marker);
    }
    // W-104. A trailing blank page begins after the final row, not
    // between the first two rows where it would displace the last link.
    if (homes.length) {
      const last = page.blocks.findLast((b) => markerHome(b) !== undefined);
      if (last) lastHome = markerHome(last, true);
    }
  }
  // Pages at the very end with no text: their markers follow the last text of the book.
  if (pending.length > 0 && lastHome) lastHome.push(...pending);
}

// ---------------------------------------------------------------------------------------------
// Columns

const firstLine = (b: Block): Line | undefined => b.lines?.[0];
const lastLine = (b: Block): Line | undefined => b.lines?.at(-1);
const bottom = (l: Line) => l.box.y + l.box.height;

/**
 * Splits a page's block list where reading order jumps back up the page into a further column
 * (W-47 joins the last column of one page and the first of the next, and columns within a page).
 */
function splitColumns(page: number, blocks: Block[], stats: BookStats): Segment[] {
  const out: Segment[] = [{ page, blocks: [], column: false }];
  let prev: Line | undefined;
  for (const b of blocks) {
    const top = firstLine(b);
    const seg = out.at(-1) as Segment;
    if (
      prev &&
      top &&
      b.kind !== "note" &&
      top.box.y < prev.box.y - stats.linePitch / 2 &&
      top.box.x > prev.box.x + stats.bodySize
    ) {
      out.push({ page, blocks: [b], column: true });
    } else {
      seg.blocks.push(b);
    }
    if (b.kind !== "note") prev = lastLine(b) ?? prev;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The W-47 / W-49 test

/**
 * W-80 (round A): a display equation lies below `last` in the column of `seg`: its top is below
 * the line's middle, and it overlaps the column's span across the page.
 */
export function equationBelow(last: Line, seg: { blocks: Block[]; equations?: Box[] }): boolean {
  const eqs = seg.equations ?? [];
  if (!eqs.length) return false;
  const boxes = seg.blocks.flatMap((b) =>
    b.kind === "note" ? [] : (b.lines ?? []).map((l) => l.box),
  );
  if (!boxes.length) return false;
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const mid = last.box.y + last.box.height / 2;
  return eqs.some((e) => e.y > mid && e.x < right && e.x + e.width > left);
}

/** W-2298: the widest blank between a display and the text that goes on under it, in line steps. */
const EQUATION_ABOVE_GAP_LP = 2;

/** A display with the pieces beside it in its rows, closer than `gap`: one display cut up. */
function wholeDisplay(piece: Box, eqs: Box[], gap: number): Box {
  let whole = piece;
  let rest = eqs.filter((e) => e !== piece);
  for (;;) {
    const { x, y, width, height } = whole;
    const beside = rest.filter(
      (e) =>
        e.y < y + height && e.y + e.height > y && e.x < x + width + gap && e.x + e.width > x - gap,
    );
    if (!beside.length) return whole;
    const all = [whole, ...beside];
    const left = Math.min(...all.map((e) => e.x));
    const top = Math.min(...all.map((e) => e.y));
    whole = {
      x: left,
      y: top,
      width: Math.max(...all.map((e) => e.x + e.width)) - left,
      height: Math.max(...all.map((e) => e.y + e.height)) - top,
    };
    rest = rest.filter((e) => !beside.includes(e));
  }
}

/**
 * W-2298: a display equation stands right above `first` in the column of `seg`, no wider than the
 * column, with no other text between the two. Nor is there a wide blank: an ornament in the page's
 * head is no equation of the column.
 */
export function equationAbove(
  first: Line,
  seg: { blocks: Block[]; onPage?: Block[]; equations?: Box[] },
  linePitch: number,
): boolean {
  const eqs = seg.equations ?? [];
  if (!eqs.length) return false;
  const boxesOf = (blocks: Block[]) =>
    blocks.flatMap((b) =>
      b.kind === "note"
        ? []
        : (b.lines ?? []).filter((l) => l.pageIndex === first.pageIndex).map((l) => l.box),
    );
  const own = [first.box, ...boxesOf(seg.blocks)];
  const left = Math.min(...own.map((b) => b.x)) - first.size;
  const right = Math.max(...own.map((b) => b.x + b.width)) + first.size;
  const mid = (b: Box) => b.y + b.height / 2;
  const all = boxesOf(seg.onPage ?? seg.blocks);
  const isInColumn = (e: Box) => e.x >= left && e.x + e.width <= right;
  return eqs.some(
    (e) =>
      isInColumn(e) &&
      isInColumn(wholeDisplay(e, eqs, first.size)) &&
      first.box.y - (e.y + e.height) <= EQUATION_ABOVE_GAP_LP * linePitch &&
      mid(e) < first.box.y &&
      !all.some(
        (b) => mid(b) > mid(e) && mid(b) < first.box.y && b.x < right && b.x + b.width > left,
      ),
  );
}

/**
 * W-47 (WP-J): the first float region below `last` that overlaps its column's span
 * across the page, or undefined.
 */
function floatBelow(last: Line, seg: Segment) {
  const fs = seg.floats ?? [];
  if (!fs.length) return undefined;
  const boxes = seg.blocks.flatMap((b) =>
    b.kind === "note" ? [] : (b.lines ?? []).map((l) => l.box),
  );
  if (!boxes.length) return undefined;
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const mid = last.box.y + last.box.height / 2;
  return fs
    .filter((f) => f.y > mid && f.x < right && f.x + f.width > left)
    .sort((a, b) => a.y - b.y)[0];
}

function margins(stats: BookStats, pageIndex: number): MarginStats {
  return stats.pages[pageIndex] ?? (pageIndex % 2 === 0 ? stats.odd : stats.even);
}

const parity = (pageIndex: number) => (pageIndex % 2 === 0 ? "odd" : "even");

/** W-35: the text ends a sentence. */
export function endsSentence(text: string): boolean {
  // W-624 (WP-AE): also the German closing quotes “ and ‘ („…“, ‚…‘).
  const t = text.trimEnd().replace(/[”’“‘"'»)\]}]+$/u, "");
  return /[.!?…:;—]$/u.test(t);
}

const CLOSING_QUOTE = /[”’"»]$/u;
const OPENING_QUOTE = /^[“‘"«]/u;

/** The content without the raised text at its end (a note's number). */
function withoutNoteMark(content: Inline[]): Inline[] {
  let end = content.length;
  for (; end > 0; end--) {
    const x = content[end - 1] as Inline;
    if (x.kind !== "text" || (x.text.trim() && !x.style?.sup)) break;
  }
  return content.slice(0, end);
}

/** The plain text of an inline list. */
export function inlineText(inlines: Inline[]): string {
  return inlines.map((i) => (i.kind === "text" ? i.text : "")).join("");
}

/** The right edge of the text in a segment: the page's, or the column's when it is narrower. */
function segmentRight(seg: Segment, m: MarginStats): number {
  const rights = seg.blocks
    .flatMap((b) => (b.kind === "paragraph" ? (b.lines ?? []) : []))
    .map((l) => l.box.x + l.box.width)
    .sort((a, b) => a - b);
  if (rights.length < 3) return m.right;
  return Math.min(m.right, rights[rights.length - 1] as number);
}

function segmentLeft(seg: Segment, m: MarginStats, first?: Line): number {
  if (!seg.column) return m.left;
  // W-47 (changed in WP-J): the column's own lines only. The segment runs on in reading order
  // past a figure into the band below, whose first column, and any page-wide caption, start
  // further left; a line of N's column starts no further left of N's first line than the
  // book's first-line indent.
  const reach = (m.indent === undefined ? 0 : m.indent - m.left) + SAME_LEFT_TOL;
  const lefts = seg.blocks.flatMap((b) =>
    (b.lines ?? []).map((l) => l.box.x).filter((x) => !first || x >= first.box.x - reach),
  );
  return lefts.length > 0 ? Math.min(...lefts) : m.left;
}

/** W-34 between P's last line and N's first word. */
function hadRoom(p: Line, n: Line, right: number, bodySize: number): boolean {
  const spare = right - (p.box.x + p.box.width);
  const chars = [...n.text].length || 1;
  const word = /^\S+/u.exec(n.text.trimStart())?.[0] ?? "";
  const nextWord = (n.box.width * ([...word].length + 1)) / chars;
  return nextWord + FIT_SLACK_EM * bodySize <= spare;
}

/**
 * W-47 + W-49. True to join; otherwise the rule that vetoed it ("W-49"), or undefined when
 * the ordinary W-47 conditions failed.
 */
function shouldJoin(
  p: ParagraphBlock,
  pSeg: Segment,
  n: ParagraphBlock,
  nSeg: Segment,
  stats: BookStats,
  targets: Destination[],
  /** W-640: the blocks set apart that lie between P and N (after P, before N). */
  cross?: { after: Block[]; before: Block[] },
): true | "W-49" | "W-80" | "W-2298" | undefined {
  const pl = lastLine(p);
  const nl = firstLine(n);
  if (!pl || !nl) return undefined;
  const lp = stats.linePitch;
  // W-2320: the edges of a list of references tell the rest of an entry from the next one.
  const rest = n.className || p.className ? undefined : entryRest(p, pSeg, n, nSeg);
  if (rest !== undefined) return rest || undefined;
  if (cross) {
    // W-640: the sentence visibly runs on (N starts lower-case) in the same type.
    const ps = typeSize(p);
    const ns = typeSize(n);
    // W-960 (WP-AW): or into a capital, when P stops in a word or a comma and N is set flush
    // in a book that indents its paragraphs.
    const nStart = inlineText(n.content).trimStart();
    // Not past display type (a title, a heading, a pull quote): a new article may open there.
    if (
      !/^\p{Ll}/u.test(nStart) &&
      !(
        (capitalRunsOn(p, n, nSeg, stats) ||
          (fullLineRunsOn(p, pSeg, n, stats) && !cross.before.some(mayRunOn))) &&
        ![...cross.after, ...cross.before].some((b) => displayType(b, stats))
      )
    )
      return undefined;
    if (ps === undefined || ns === undefined || !sameSize(ps, ns)) return undefined;
    // P is running text that stops mid-sentence: not a one-line title or label over a chart,
    // and no full stop (the "no room" reading of W-34 is too weak past other blocks).
    if (endsSentence(inlineText(p.content))) return undefined;
    if ((p.lines?.length ?? 0) < 2 && !fullLine(p, pSeg, n, stats)) return undefined;
  }
  // W-80 (changed in round A): a display equation below the paragraph's last line, in its
  // column, comes between it and the next column; the text after the equation starts anew.
  if (equationBelow(pl, pSeg)) return "W-80";
  // W-2298: so does one at the top of the next column, right above N.
  if (equationAbove(nl, nSeg, lp)) return "W-2298";
  // The earlier page or column is full; a short page is a chapter boundary (W-49, W-45).
  // Our reading: S7 measures the body bottom before S8 takes the notes out, so on a page with
  // notes the body ends at the note zone's top.
  const bookBottom = stats.bodyBottom[parity(pl.pageIndex)];
  const noteBottom =
    pSeg.noteTop === undefined ? bookBottom : Math.min(bookBottom, pSeg.noteTop - lp);
  // W-47 (changed in WP-J): a figure or table below the paragraph, in its column, ends the
  // column there: a column that runs down to a float set across the foot of the page (or of
  // its band) is full, and its text goes on at the top of the next column.
  const below = floatBelow(pl, pSeg);
  let bodyBottom = Math.min(noteBottom, below?.y ?? noteBottom);
  // W-640: a block set apart right below the paragraph, in its column, ends the column there.
  if (cross) bodyBottom = Math.min(bodyBottom, apartBelow(pl, p, cross.after) ?? bodyBottom);
  // W-2252: later text on the page (a heading over page-wide text) that stands under the
  // paragraph ends the column there, when the sentence is seen to run on.
  // Not a line at the text's own step, with which the column goes on; and P is running text, not
  // a chart's number or a table's row: a line alone must end in a word.
  const running = (p.lines?.length ?? 0) > 1 || ENDS_IN_WORD.test(inlineText(p.content).trimEnd());
  // The number of a note after the stop does not hide it ("… so it can grow”.81").
  const stops = endsSentence(inlineText(withoutNoteMark(p.content)));
  // W-2321: a comma says as much as a word in lower case, for a list of names or of duties.
  const listed =
    pl.pageIndex === nl.pageIndex && /,$/u.test(pl.text.trimEnd()) && likeText(p, n, nSeg);
  if (nSeg.column && running && !stops && (listed || lowerRunsOn(p, n))) {
    const foot = apartBelow(pl, p, nSeg.onPage ?? []);
    if (foot !== undefined && foot > pl.box.y + 1.5 * lp) bodyBottom = Math.min(bodyBottom, foot);
  }
  // W-1901: not when P's sentence visibly runs over into N.
  const over = runsOver(p, pl, pSeg, n, nl, nSeg);
  // W-2084: columns that end level over an empty foot are both full, when the sentence goes on.
  const full = over || endsLevel(p, pl, n, nl, nSeg, lp);
  if (!full && bottom(pl) < bodyBottom - ORPHAN_LINES * lp) return "W-49";
  // A heading, or an outline target at the top of the next page, is a boundary (W-49).
  if (n.className || p.className) return "W-49";
  // S10 marks contents entries, index lines, captions and the like as never joined.
  if (p.flow?.noJoin || n.flow?.noJoin) return undefined;
  // W-920 (WP-AU): not when the sentence visibly runs on over the page break (P stops
  // mid-sentence, N starts in lower case): a chapter never starts that way, so the target
  // marks the page, not a new start.
  // W-960 (WP-AW): or P stops in a word or a comma and N, set flush in a book that indents its
  // paragraphs, opens with a capital, a number or a quote (a name, "I", a year).
  const lower = lowerRunsOn(p, n);
  // W-1590: joining a row label to the next caption strands the intervening data after it.
  if (below?.headerless && !lower) return undefined;
  const runsOn = lower || capitalRunsOn(p, n, nSeg, stats);
  if (
    !nSeg.column &&
    !runsOn &&
    !numberRunsOn(
      p,
      n,
      hadRoom(pl, nl, segmentRight(pSeg, margins(stats, pl.pageIndex)), stats.bodySize),
    ) &&
    targets.some((t) => t.pageIndex === nl.pageIndex && (t.y === undefined || t.y <= nl.box.y + lp))
  ) {
    return "W-49";
  }
  // Plain text on both sides, neither centred (W-47).
  if (p.align || n.align) return undefined;
  const pm = margins(stats, pl.pageIndex);
  const nm = margins(stats, nl.pageIndex);
  const pText = inlineText(p.content);
  const nText = inlineText(n.content).trimStart();
  // W-47: a source note ending with an ideographic stop is complete. The
  // next column or page can open with a numbered section in Chinese.
  if (pText.trimEnd().endsWith("。") && HAN_SECTION.test(nText)) return undefined;
  const room = hadRoom(pl, nl, segmentRight(pSeg, pm), stats.bodySize);
  const small = /^\p{Ll}/u.test(nText);
  // W-1899: a shape after a full stop ends an article where the next text is set in another size
  // or stands on the same page. Overleaf, in the same size, it may be the sign to turn the page.
  const ps = typeSize(p);
  const ns = typeSize(n);
  const marked =
    pl.pageIndex === nl.pageIndex || (ps !== undefined && ns !== undefined && !sameSize(ps, ns));
  if (endsSentence(marked ? pText.replace(END_MARK, "") : pText) && !(small && !room)) {
    return undefined;
  }
  // W-2310: a full last line under a full stop says little: the text beside a caption or under a
  // page-wide note may open in lower case too. The two sides are then of one size and one width.
  if (endsSentence(pText) && !likeText(p, n, nSeg)) return undefined;
  // W-38 (changed in WP-HI): a table's list of abbreviations that ends in a stop is complete.
  if (completeGlossary(p)) return undefined;
  // N is not indented, in an indented book, and starts at the margin.
  const left = segmentLeft(nSeg, nm, nl);
  if (!over && indentedStart(n, nl, nSeg, nm)) return undefined;
  // W-921 (WP-AU): S7 sets the margin at the leftmost line of its modal cluster (lines up to
  // SAME_LEFT_TOL left of the mode: optical margin alignment hangs "T", "W" and quotes out), so
  // a plain line may start up to SAME_LEFT_TOL right of the mode, twice that from the margin,
  // when the sentence visibly runs on (a caption or a box's title set a little in does not).
  // W-960 (WP-AW): or into a capital under W-960's evidence (no label, same size, set flush in
  // an indented book).
  const rightTol = runsOn ? 2 * SAME_LEFT_TOL : SAME_LEFT_TOL;
  if (!over && (nl.box.x - left > rightTol || left - nl.box.x > SAME_LEFT_TOL)) return undefined;
  // W-640: blocks set apart above N, in its column (a figure, a caption, a pull quote), start
  // the page's text in its place.
  const top = apartAbove(nl, n, cross?.before ?? [], nSeg.floats ?? []) ?? nl.box.y;
  if (!over && !nSeg.column && top > stats.bodyTop[parity(nl.pageIndex)] + lp) return undefined;
  // W-36(g): a dialogue boundary.
  if (CLOSING_QUOTE.test(pText.trimEnd()) && OPENING_QUOTE.test(nText) && room) return undefined;
  // W-47 (changed in WP-BI): nor when P's last line had room and N opens as a numbered head or
  // item ("4.102 Witness evidence …", "444 Bratzler, D. W.", "3 Recommendation 5"): P ended
  // short where a note mark or a closing bracket hid its stop, and N starts the next item.
  if (room && NUMBERED_START.test(nText)) return undefined;
  // Nor, room or not, when P opens with a number and N with the next one: two entries of a list,
  // the first of which ends in a web address and so shows no stop.
  if (nextNumber(pText, nText)) return undefined;
  return true;
}

/**
 * W-2320: whether N, at the top of a column or a page, is the rest of P, an entry of a list of
 * references by author and year with a hanging indent (true), or the next entry (false). The
 * column's left edge tells: the rest stands in from it by the list's own indent, the next entry at
 * it, opening with a name. Undefined where P is no such entry or N stands at neither.
 */
function entryRest(
  p: ParagraphBlock,
  pSeg: Segment,
  n: ParagraphBlock,
  nSeg: Segment,
): boolean | undefined {
  const authored = (b: Block): b is ParagraphBlock =>
    b.kind === "paragraph" && AUTHORED.test(b.lines?.[0]?.text ?? "");
  if (!authored(p) || !YEAR.test(inlineText(p.content))) return undefined;
  // The list's indent: that of the entries in P's column, which agree on it.
  const hangs = pSeg.blocks.filter(authored).flatMap((b) => {
    const [first, ...more] = b.lines ?? [];
    const own = more.filter((l) => l.pageIndex === first?.pageIndex && l.box.y > first.box.y);
    return first && own.length ? [Math.min(...own.map((l) => l.box.x)) - first.box.x] : [];
  });
  const hang = hangs[0];
  const size = typeSize(p) ?? 0;
  if (hang === undefined || hang <= SAME_LEFT_TOL || hang > TURNOVER_MAX_EM * size)
    return undefined;
  if (hangs.length < 2 || !hangs.every((h) => Math.abs(h - hang) <= SAME_LEFT_TOL))
    return undefined;
  const ns = typeSize(n);
  if (ns === undefined || !sameSize(size, ns)) return undefined;
  const lines = n.lines ?? [];
  const edge = Math.min(...nSeg.blocks.flatMap((b) => (b.lines ?? []).map((l) => l.box.x)));
  const at = (x: number) => lines.every((l) => Math.abs(l.box.x - edge - x) <= SAME_LEFT_TOL);
  // An address cut at a hyphen is put together with the list's entries (S16), as a link.
  if (at(hang)) return /:\/\/\S*-$/u.test(inlineText(p.content).trimEnd()) ? undefined : true;
  const [first, ...more] = lines;
  // An entry stops at a full stop, a number or an address, not at a word ("…, Sage" / "Publications, …").
  const stops = !/\s\p{L}+$/u.test(inlineText(p.content).trimEnd());
  const opens = stops && first && Math.abs(first.box.x - edge) <= SAME_LEFT_TOL && authored(n);
  return opens && more.every((l) => Math.abs(l.box.x - edge - hang) <= SAME_LEFT_TOL)
    ? false
    : undefined;
}

/** P opens with a number and a capital ("14 New Civil Engineer …"), and N with the next number. */
function nextNumber(p: string, n: string): boolean {
  const of = (text: string) => Number(/^\s*(\d{1,3})\.?\s+\p{Lu}/u.exec(text)?.[1] ?? Number.NaN);
  return of(n) === of(p) + 1;
}

/**
 * W-2084: P stops in the middle of a sentence at the end of its column, N opens the next column of
 * the same page in lower case, and that column ends level with P: the page is short, not P.
 * It holds after a number or a bracket too, where `runsOver` does not.
 */
function endsLevel(
  p: ParagraphBlock,
  pl: Line,
  n: ParagraphBlock,
  nl: Line,
  nSeg: Segment,
  lp: number,
): boolean {
  if (!nSeg.column || pl.pageIndex !== nl.pageIndex || !midSentence(p)) return false;
  if (!/^\p{Ll}/u.test(inlineText(n.content).trimStart())) return false;
  const ends = nSeg.blocks.flatMap((b) => (b.lines ?? []).map(bottom));
  return Math.abs(Math.max(bottom(nl), ...ends) - bottom(pl)) <= lp;
}

/** W-2310: P and N are of one type size, and P is no wider than N's column on the same page. */
function likeText(p: ParagraphBlock, n: ParagraphBlock, nSeg: Segment): boolean {
  const [ps, ns] = [typeSize(p), typeSize(n)];
  if (ps !== undefined && ns !== undefined && !sameSize(ps, ns)) return false;
  if (lastLine(p)?.pageIndex !== firstLine(n)?.pageIndex) return true;
  const widest = (blocks: Block[]) =>
    Math.max(...blocks.flatMap((b) => (b.lines ?? []).map((l) => l.box.width)));
  return widest([p]) <= 1.25 * widest(nSeg.blocks);
}

/** The text's last word is a lower-case one, with others before it. */
const ENDS_IN_WORD = /\s\p{Ll}[\p{L}\p{M}]*,?$/u;

/** P stops in the middle of a sentence and N starts in lower case. */
function lowerRunsOn(p: ParagraphBlock, n: ParagraphBlock): boolean {
  return !endsSentence(inlineText(p.content)) && /^\p{Ll}/u.test(inlineText(n.content).trimStart());
}

/**
 * W-1901: P's sentence visibly runs over into N, wherever on their pages the two lines stand: P,
 * of two lines or more, stops in a word, a comma or a broken word on a line that ran to its
 * paragraph's own measure, and N opens in lower case, in the same type, at the left of its own
 * lines, with no display equation above it. Nor does the page offer another way to read on (see
 * `rival`): the reading order may be wrong there. A column that ends early (over notes S8 left in the
 * text, a box, or white space) or starts low (under a picture nothing marks) is no boundary then.
 */
function runsOver(
  p: ParagraphBlock,
  pl: Line,
  pSeg: Segment,
  n: ParagraphBlock,
  nl: Line,
  nSeg: Segment,
): boolean {
  const pText = inlineText(p.content).trimEnd();
  const nText = inlineText(n.content).trimStart();
  // A page of pictures or an advertisement may stand between, no more.
  if (nl.pageIndex - pl.pageIndex > 2) return false;
  if (!/[\p{L}\p{M},-]$/u.test(pText)) return false;
  if (!/^\p{Ll}[\p{L}\p{M}]*(?:[\s,;:.!?…’'”»)—–-]|$)/u.test(nText)) return false;
  // An address ("www.…", "http://…") is no word of the sentence.
  if (/^\p{Ll}[\p{L}\d-]*(?:\.[\p{L}\d]|:\/\/)/u.test(nText)) return false;
  // "a) …", "b. …", "i) …": an item, not a word.
  if (/^\p{Ll}{1,3}[.)]\s/u.test(nText)) return false;
  const ps = typeSize(p);
  const ns = typeSize(n);
  if (ps === undefined || ns === undefined || !sameSize(ps, ns)) return false;
  const own = (p.lines ?? []).filter((l) => l.pageIndex === pl.pageIndex);
  if ((p.lines?.length ?? 0) < 2) return false;
  const right = Math.max(
    ...own.map((l) => l.box.x + l.box.width),
    own.length > 1 ? 0 : segmentRightOf(pSeg, pl),
  );
  const theirs = (n.lines ?? []).filter((l) => l.pageIndex === nl.pageIndex);
  if (hadRoom(pl, nl, right, pl.size)) return false;
  // The line above it fills half the measure too: a number over a chart's label is no running text.
  const before = own[own.indexOf(pl) - 1];
  if (before && before.box.width < (right - before.box.x) / 2) return false;
  if (nl.box.x > Math.min(...theirs.map((l) => l.box.x)) + SAME_LEFT_TOL) return false;
  if (rival(p, pl, pSeg, n, nl, nSeg)) return false;
  if (pl.pageIndex === nl.pageIndex ? headBetween(own, theirs, nSeg) : restAtLeft(n, nl, nSeg))
    return false;
  return !(nSeg.equations ?? []).some(
    (e) =>
      e.y + e.height / 2 < nl.box.y && e.x < nl.box.x + nl.box.width && e.x + e.width > nl.box.x,
  );
}

/** Two lines this many ems apart or less are one line step apart. */
const NEXT_STEP_EM = 1.6;

/**
 * W-1901: the text next below P in its column, in its size, opens as a sentence going on, or the
 * text next above N in its column stops in the middle of one: either may be P's or N's own other
 * half, so P and N may not belong together. So does any text of that size one line step below P, and
 * a single line stopping so one step above N (a cell of a table, a line S9 left alone, a
 * line that the box of a picture or a caption took in); farther
 * away only a paragraph of two lines or more counts.
 */
function rival(
  p: ParagraphBlock,
  pl: Line,
  pSeg: Segment,
  n: ParagraphBlock,
  nl: Line,
  nSeg: Segment,
): boolean {
  const near = (seg: Segment, b: ParagraphBlock, at: Line, way: 1 | -1) => {
    const [left, right] = spanOn(b, at);
    const step = (l: Line) => way * (l.box.y - at.box.y);
    const line = (seg.prose ?? [])
      .flatMap((lines) =>
        lines.length > 1 ? lines : lines.filter((l) => step(l) <= NEXT_STEP_EM * at.size),
      )
      .filter(
        (l) =>
          !b.lines?.includes(l) &&
          sameSize(l.size, at.size) &&
          l.box.x < right &&
          l.box.x + l.box.width > left &&
          step(l) > 0.5 * at.size,
      )
      .sort((a, c) => step(a) - step(c))[0];
    return line && { line, next: step(line) <= NEXT_STEP_EM * at.size };
  };
  const below = near(pSeg, p, pl, 1);
  if (below && below.line !== nl && (below.next || /^\p{Ll}/u.test(below.line.text.trimStart())))
    return true;
  const above = near(nSeg, n, nl, -1);
  return (
    above !== undefined && above.line !== pl && /[\p{L}\p{M},-]$/u.test(above.line.text.trimEnd())
  );
}

/**
 * W-1901: a head in larger type above P that reaches over N's column too, with N wholly above it: it
 * opens the text of both columns below it, so N ends another article.
 */
function headBetween(p: Line[], n: Line[], seg: Segment): boolean {
  const top = Math.min(...p.map((l) => l.box.y));
  const foot = Math.max(...n.map((l) => l.box.y));
  const [first, next] = [p[0], n[0]];
  if (!first || !next || next.box.x <= first.box.x + first.box.width) return false;
  return (seg.onPage ?? []).some((b) =>
    (b.lines ?? []).some(
      (l) =>
        l.size > first.size &&
        !sameSize(l.size, first.size) &&
        l.box.y > foot &&
        l.box.y < top &&
        l.box.x < first.box.x + first.box.width &&
        l.box.x + l.box.width > next.box.x,
    ),
  );
}

/**
 * W-1901: after N comes a paragraph in N's size that stands in a column further left and opens in
 * lower case. A page is read from the left, so that is P's rest, and N was read too early (a figure
 * over the left column makes the page begin on the right).
 */
function restAtLeft(n: ParagraphBlock, nl: Line, seg: Segment): boolean {
  const page = seg.onPage ?? [];
  const [left] = spanOn(n, nl);
  return page.slice(page.indexOf(n) + 1).some((b) => {
    const lines = b.kind === "paragraph" ? (b.lines ?? []) : [];
    return (
      lines.length > 1 &&
      /^\p{Ll}/u.test(lines[0]?.text.trimStart() ?? "") &&
      lines.every((l) => sameSize(l.size, nl.size) && l.box.x + l.box.width <= left)
    );
  });
}

/** The right edge of the lines of a segment that overlap a line across the page. */
function segmentRightOf(seg: Segment, at: Line): number {
  return Math.max(
    ...linesIn(seg.blocks, at, [at.box.x, at.box.x + at.box.width]).map(
      (l) => l.box.x + l.box.width,
    ),
    at.box.x + at.box.width,
  );
}

/** W-36(b): N's first line starts at the first-line indent of an indented book. */
function indentedStart(n: ParagraphBlock, nl: Line, nSeg: Segment, nm: MarginStats): boolean {
  if (nm.indent === undefined) return false;
  const indentAt = segmentLeft(nSeg, nm, nl) + nm.indent - nm.left;
  return n.indented ?? Math.abs(nl.box.x - indentAt) <= SAME_LEFT_TOL;
}

/**
 * W-2176: a paragraph of one line is running text when the line is full and stops in a word with a
 * small first letter, which a title or a label over a chart does not.
 */
function fullLine(p: ParagraphBlock, pSeg: Segment, n: ParagraphBlock, stats: BookStats): boolean {
  const [pl, nl] = [lastLine(p), firstLine(n)];
  if (!pl || !nl || !ENDS_IN_WORD.test(inlineText(p.content).trimEnd())) return false;
  // Full to the page's margin: a title is the widest line over a chart's labels. A column's own
  // margin is not known from a page that holds one line of text in it.
  return !pSeg.column && !hadRoom(pl, nl, margins(stats, pl.pageIndex).right, stats.bodySize);
}

/**
 * W-2176: in a book that does not indent its paragraphs, the full last line is the evidence that
 * the sentence runs on into a capital, when N is running text too (more than one line, no label).
 */
function fullLineRunsOn(
  p: ParagraphBlock,
  pSeg: Segment,
  n: ParagraphBlock,
  stats: BookStats,
): boolean {
  const nl = firstLine(n);
  if (!nl || margins(stats, nl.pageIndex).indent !== undefined) return false;
  const nText = inlineText(n.content).trimStart();
  if (!/^[“‘"«„‚(]?[\p{Lu}\p{N}]/u.test(nText) || NUMBERED_START.test(nText)) return false;
  return (n.lines?.length ?? 0) > 1 && !n.dropcap && fullLine(p, pSeg, n, stats);
}

/**
 * W-2176: text of more than one line that is no caption: the sentence may go on there, set in a
 * slightly different size, and not in the paragraph after it. (Changed with W-2310) So may it in
 * text under a picture taken for its caption, when that opens in lower case.
 */
function mayRunOn(b: Block): boolean {
  if (b.kind !== "paragraph" || (b.lines?.length ?? 0) < 2) return false;
  if (/^\p{Ll}/u.test(inlineText(b.content).trimStart())) return true;
  return !b.className && !b.flow?.captionOf && !b.flow?.noJoin;
}

/**
 * W-960: a numbered head or item ("2.1 Methods", "3) Results") or a label with its number
 * ("Figure 3", "Abb.: 5", "Table 2"), not a number or a name in a sentence.
 */
const NUMBERED_START = /^(?:\p{N}+(?:[.)]\p{N}*)*[.)]?\s+\p{Lu}|\p{Lu}\p{L}*\.?:?\s*\p{N})/u;

/**
 * W-960 (WP-AW): the sentence visibly runs on into a capital. P stops mid-sentence in a word or
 * a comma (no stop, colon or closing bracket), N opens with a capital, a number or a quote (a
 * name, "I", a year, a quotation), and N's first line is set flush in a book that indents its
 * paragraphs, in the same type. Capitals alone prove nothing; with no indent in the book there
 * is no evidence.
 */
function capitalRunsOn(
  p: ParagraphBlock,
  n: ParagraphBlock,
  nSeg: Segment,
  stats: BookStats,
): boolean {
  const pText = inlineText(p.content).trimEnd();
  const nText = inlineText(n.content).trimStart();
  if (!/[\p{L},]$/u.test(pText) || endsSentence(pText)) return false;
  if (!/^[“‘"«„‚(]?[\p{Lu}\p{N}]/u.test(nText) || NUMBERED_START.test(nText)) return false;
  // A drop cap opens a chapter or an article.
  if (n.dropcap) return false;
  // In the same type: a caption or a box's title at the page top is set in its own.
  const ps = typeSize(p);
  const ns = typeSize(n);
  if (ps === undefined || ns === undefined || !sameSize(ps, ns)) return false;
  const nl = firstLine(n);
  if (!nl) return false;
  const nm = margins(stats, nl.pageIndex);
  return nm.indent !== undefined && !indentedStart(n, nl, nSeg, nm);
}

/** W-1899: a sign that magazines and journals set after the last sentence of an article or page. */
const END_MARK = /\s*[■□▪▫◆◇●]\s*$/u;

/**
 * W-1898: the sentence visibly runs on into a number, in a book with no indent to tell by. P's
 * last line is full and stops in a word or a comma, and N, in the same type, opens with a number
 * and a word in lower case ("…between 2010/11 and" / "2023/24, with the most…"). A numbered
 * item has a stop or a bracket after its number, and a numbered head a capital.
 */
function numberRunsOn(p: ParagraphBlock, n: ParagraphBlock, room: boolean): boolean {
  const pText = inlineText(p.content).trimEnd();
  if (room || !/[\p{L},]$/u.test(pText) || endsSentence(pText)) return false;
  if (!/^\p{Nd}+(?:[./–-]\p{Nd}+)*,?\s+\p{Ll}/u.test(inlineText(n.content).trimStart()))
    return false;
  const ps = typeSize(p);
  const ns = typeSize(n);
  return ps !== undefined && ns !== undefined && sameSize(ps, ns);
}

/** The x span of a paragraph's lines on the page of `at`. */
function spanOn(b: Block, at: Line): [number, number] {
  const ls = (b.lines ?? []).filter((l) => l.pageIndex === at.pageIndex);
  const own = ls.length ? ls : [at];
  return [Math.min(...own.map((l) => l.box.x)), Math.max(...own.map((l) => l.box.x + l.box.width))];
}

/** Lines of the blocks that overlap the span across the page, on the same page. */
function linesIn(blocks: Block[], at: Line, [left, right]: [number, number]): Line[] {
  return blocks.flatMap((b) =>
    (b.lines ?? []).filter(
      (l) => l.pageIndex === at.pageIndex && l.box.x < right && l.box.x + l.box.width > left,
    ),
  );
}

/** W-640: the top of the first set-apart line below P's last line, in P's column. */
function apartBelow(pl: Line, p: Block, after: Block[]): number | undefined {
  const ys = linesIn(after, pl, spanOn(p, pl))
    .map((l) => l.box.y)
    .filter((y) => y > pl.box.y + pl.box.height / 2);
  return ys.length ? Math.min(...ys) : undefined;
}

/** W-640: the top of the set-apart lines and float regions above N's first line, in N's column. */
function apartAbove(nl: Line, n: Block, before: Block[], floats: Box[]): number | undefined {
  const span = spanOn(n, nl);
  const ys = [
    ...linesIn(before, nl, span).map((l) => l.box.y),
    ...floats.filter((f) => f.x < span[1] && f.x + f.width > span[0]).map((f) => f.y),
  ].filter((y) => y < nl.box.y);
  return ys.length ? Math.min(...ys) : undefined;
}

/**
 * W-47 for verse: the earlier page or column is full, the next verse block starts at the top
 * of the body, and no chapter boundary (W-49) lies between. A page break that falls exactly
 * at a stanza break cannot be told apart, so the stanzas merge (our reading).
 */
function verseContinues(
  p: VerseBlock,
  pSeg: Segment,
  n: VerseBlock,
  nSeg: Segment,
  stats: BookStats,
  targets: Destination[],
): boolean {
  const pl = lastLine(p);
  const nl = firstLine(n);
  if (!pl || !nl || p.align !== n.align) return false;
  const lp = stats.linePitch;
  const bookBottom = stats.bodyBottom[parity(pl.pageIndex)];
  const bodyBottom =
    pSeg.noteTop === undefined ? bookBottom : Math.min(bookBottom, pSeg.noteTop - lp);
  if (bottom(pl) < bodyBottom - ORPHAN_LINES * lp) return false;
  if (nSeg.column) return true;
  if (nl.box.y > stats.bodyTop[parity(nl.pageIndex)] + lp) return false;
  return !targets.some(
    (t) => t.pageIndex === nl.pageIndex && (t.y === undefined || t.y <= nl.box.y + lp),
  );
}

function appendVerse(p: VerseBlock, n: VerseBlock) {
  const before = p.rows.length;
  p.rows.push(...n.rows);
  if (p.indents || n.indents) {
    p.indents = [
      ...(p.indents ?? new Array<number>(before).fill(0)),
      ...(n.indents ?? new Array<number>(n.rows.length).fill(0)),
    ];
  }
  p.lines = [...(p.lines ?? []), ...(n.lines ?? [])];
}

// ---------------------------------------------------------------------------------------------
// Joining

/** Appends N to P with the W-40 join, moving a page marker before a split word (W-104). */
export function appendParagraph(p: ParagraphBlock, n: ParagraphBlock) {
  const pText = inlineText(p.content);
  const nText = inlineText(n.content);
  const join = lineJoin(pText, nText.trimStart());
  const rest = [...n.content];
  // N's leading page markers, before its first text.
  const markers: Inline[] = [];
  while (rest[0]?.kind === "page") {
    markers.push(rest.shift() as Inline);
  }
  if (rest[0]?.kind === "text") rest[0] = { ...rest[0], text: rest[0].text.trimStart() };
  if (join?.mark === "hyphen") {
    // W-104: the page starts in the middle of a word, so its marker goes before that word.
    insertBeforeLastWord(p.content, markers);
    p.content.push(join, ...rest);
  } else {
    const lastText = p.content.findLast((i) => i.kind === "text");
    if (lastText?.kind === "text") lastText.text = lastText.text.trimEnd();
    if (join) p.content.push(join);
    else if (
      !(pText.trimEnd().endsWith("/") && /^\S+[._/~=?%]\S/u.test(nText.trimStart())) &&
      !(!pText.trimEnd().endsWith("/") && urlContinues(pText, nText.trimStart())) &&
      !(/:\/\/\S*\.$/u.test(pText.trimEnd()) && /^[\p{Ll}\p{N}]/u.test(nText.trimStart())) &&
      !joinsWithoutSpace(pText, nText)
    ) {
      // W-40: one space, except after a line-final "/" in what looks like a URL, and (changed
      // in language round) between two CJK characters across a page, and (W-2320) after the dot of
      // an address that goes on in lower case or a number ("Annual_report_2020" after a "/").
      p.content.push({ kind: "text", text: " " });
    }
    p.content.push(...markers, ...rest);
  }
  p.lines = [...(p.lines ?? []), ...(n.lines ?? [])];
}

function insertBeforeLastWord(content: Inline[], markers: Inline[]) {
  if (markers.length === 0) return;
  const k = content.findLastIndex((i) => i.kind === "text" && i.text.trim() !== "");
  const t = content[k];
  if (t?.kind !== "text") {
    content.push(...markers);
    return;
  }
  const text = t.text.trimEnd();
  const start = text.search(/\S+$/u);
  if (start <= 0) {
    // The word starts this inline; it may still continue an inline before it (a style change),
    // which is close enough.
    t.text = text;
    content.splice(k, 0, ...markers);
    return;
  }
  content.splice(k, 1, { ...t, text: text.slice(0, start) }, ...markers, {
    ...t,
    text: text.slice(start),
  });
}
