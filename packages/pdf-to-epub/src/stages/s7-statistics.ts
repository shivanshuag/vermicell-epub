// S7 Book statistics (W-28…W-32): body size and font, line and paragraph pitch, margins and the
// first-line indent (odd and even pages apart), the right edge, and per-page overrides. Input is
// every page's regions in reading order (S6), furniture already left out.

import {
  BODY_GAP_MIN_FRACTION,
  FULL_LINE_FRACTION,
  INDENT_MAX_EM,
  INDENT_MIN_COUNT,
  INDENT_MIN_FRACTION,
  LOCAL_BOOK_MARGIN_LINES,
  LOCAL_STATS_MIN_DEVIATION,
  LOCAL_STATS_MIN_LINES,
  PARA_FACTOR,
  PARA_SPACE_MIN_FRACTION,
  RIGHT_EDGE_PERCENTILE,
  SAME_LEFT_TOL,
  SAME_SIZE_TOL,
  SPACED_MIN_FRACTION,
  SPACED_PARA_RATIO,
  SPACING_BAND_FRACTION,
  SPACING_BAND_TOL,
} from "../constants.ts";
import type { BookStats, Line, MarginStats, PageLayout, PageLines, Region } from "../types.ts";

/** Our reading of W-29 step 4's "frequent enough": at least this share of the main band. */
const SWAP_MIN_SHARE = 0.5;
/** …and the main band no wider apart from it than a spaced paragraph could be. */
const SWAP_MAX_RATIO = 2.5;
/** W-32 with few lines: the page's modal left needs this many lines of its own. */
const LOCAL_MODE_MIN = 3;
/** W-800: a region needs this many hanging pairs at an offset to be read as hanging there. */
const HANG_MIN_PAIRS = 2;
/**
 * W-800: W-30 step 2's cluster must hold this share of all line starts: an indented text
 * starts a paragraph at least once in 30 lines.
 */
const STEP2_MIN_SHARE = 1 / 30;

/**
 * W-1890, W-1892: the pages without the text of panels: its narrow lines and smaller type say
 * nothing of the book's margins and body type. A book mostly of panels keeps it.
 */
function withoutPanels(layouts: PageLayout[]): PageLayout[] {
  const lines = layouts.flatMap((l) => l.regions.flatMap((r) => r.lines));
  const own = lines.filter((l) => !l.panel).length;
  if (own === lines.length || own < 0.5 * lines.length) return layouts;
  return layouts.map((l) =>
    l.regions.some((r) => r.lines.some((x) => x.panel))
      ? {
          ...l,
          regions: l.regions
            .map((r) => ({ ...r, lines: r.lines.filter((x) => !x.panel) }))
            .filter((r) => r.lines.length),
        }
      : l,
  );
}

/**
 * W-31 (changed with W-2087): the pages as printed, with the heads W-2087 took out, so that taking
 * a head out changes the margins of no other page.
 */
export function printedHeads(
  pages: PageLines[],
  layouts: PageLayout[],
  order: (page: PageLines) => PageLayout,
): PageLayout[] {
  return pages.map((page, i) => {
    const lines = page.lines.map((l) =>
      l.furnitureRule === "W-2087" ? { ...l, furniture: undefined } : l,
    );
    return lines.some((l, k) => l !== page.lines[k])
      ? order({ ...page, lines })
      : (layouts[i] as PageLayout);
  });
}

/** `heads`: the pages with the heads W-2087 took out, for the margins (W-31). */
export function computeBookStats(pages: PageLayout[], heads = pages): BookStats {
  const layouts = withoutPanels(pages);
  const printed = heads === pages ? layouts : withoutPanels(heads);
  const { size, font, italic, smallSize } = bodyFont(layouts);
  const { linePitch, paraPitch, spaced } = pitches(layouts, size);
  const odd = margins(
    printed.filter((l) => l.pageIndex % 2 === 0),
    size,
    linePitch,
  );
  const even = margins(
    printed.filter((l) => l.pageIndex % 2 === 1),
    size,
    linePitch,
  );
  // A parity with no text borrows the other's.
  const oddStats = odd ?? even ?? { left: 0, right: 0, width: 0 };
  const evenStats = even ?? oddStats;
  const stats: BookStats = {
    bodySize: size,
    smallSize,
    bodyFont: font,
    bodyItalic: italic,
    linePitch,
    paraPitch,
    spaced,
    odd: oddStats,
    even: evenStats,
    pages: {},
    bodyTop: { odd: 0, even: 0 },
    bodyBottom: { odd: 0, even: 0 },
  };
  for (const layout of layouts) {
    const local = localOverride(layout, stats, linePitch);
    if (local) stats.pages[layout.pageIndex] = local;
  }
  const edges = (parity: number) => {
    const tops: number[] = [];
    const bottoms: number[] = [];
    for (const l of layouts) {
      if (l.pageIndex % 2 !== parity) continue;
      const lines = l.regions.flatMap((r) => r.lines);
      if (lines.length === 0) continue;
      tops.push(Math.min(...lines.map((x) => x.box.y)));
      bottoms.push(Math.max(...lines.map((x) => x.box.y + x.box.height)));
    }
    return { top: mode(tops), bottom: mode(bottoms) };
  };
  const o = edges(0);
  const e = edges(1);
  stats.bodyTop = { odd: o.top ?? e.top ?? 0, even: e.top ?? o.top ?? 0 };
  stats.bodyBottom = { odd: o.bottom ?? e.bottom ?? 0, even: e.bottom ?? o.bottom ?? 0 };
  return stats;
}

// ---------------------------------------------------------------------------------------------
// W-28

/** The size a run counts at: a small-caps run at its capitals' size (W-109). */
const runSize = (r: { size: number; capSize?: number }) => r.capSize ?? r.size;

/**
 * W-33, W-39 (WP-M; replaces NOTE_MAX_SIZE_RATIO 0.92 and SMALL_TEXT_RATIO 0.9): the largest size
 * that counts as smaller than body type, from the document's own size histogram (`sizes`: size →
 * characters). Body type is B and every size the document uses within SAME_SIZE_TOL below it; the
 * cut is halfway across the gap between the smallest of those and the next size the document uses.
 * With no smaller size, the cut is the edge of the same-size band.
 */
export function smallTypeCut(sizes: Iterable<[number, number]>, B: number): number {
  const edge = (1 - SAME_SIZE_TOL) * B;
  let low = B; // the smallest size in B's band
  let below = 0; // the largest size under it
  for (const [s, n] of sizes) {
    if (n <= 0 || s > B) continue;
    if (s >= edge) low = Math.min(low, s);
    else below = Math.max(below, s);
  }
  return below > 0 ? (below + low) / 2 : edge;
}

/** Whether a size is smaller than body type (see smallTypeCut). */
export const isSmallType = (size: number, stats: { bodySize: number; smallSize?: number }) =>
  size <= (stats.smallSize ?? (1 - SAME_SIZE_TOL) * stats.bodySize);

function bodyFont(layouts: PageLayout[]): {
  size: number;
  font: string;
  italic: boolean;
  smallSize: number;
} {
  const sizes = new Map<number, number>();
  const runs = layouts
    .flatMap((l) => l.regions.flatMap((r) => r.lines))
    .flatMap((line) =>
      // A drop cap is one huge letter; it is not body text (W-10).
      line.dropcap ? line.runs.slice(1) : line.runs,
    );
  for (const run of runs) {
    const key = Math.round(runSize(run) * 10) / 10;
    sizes.set(key, (sizes.get(key) ?? 0) + chars(run.text));
  }
  const size = argMax(sizes) ?? 10;
  const fonts = new Map<string, number>();
  const italic = new Map<string, boolean>();
  for (const run of runs) {
    if (Math.abs(runSize(run) - size) > 0.05) continue;
    fonts.set(run.font, (fonts.get(run.font) ?? 0) + chars(run.text));
    italic.set(run.font, run.style.italic);
  }
  const font = argMax(fonts) ?? "";
  return { size, font, italic: italic.get(font) ?? false, smallSize: smallTypeCut(sizes, size) };
}

// ---------------------------------------------------------------------------------------------
// W-29

interface Band {
  values: number[];
  count: number;
  peak: number;
  top: number;
}

function pitches(
  layouts: PageLayout[],
  B: number,
): { linePitch: number; paraPitch: number; spaced: boolean } {
  const all: number[] = [];
  const body: number[] = [];
  for (const layout of layouts) {
    for (const region of layout.regions) {
      const lines = [...region.lines].sort((a, b) => a.baseline - b.baseline);
      for (let i = 1; i < lines.length; i++) {
        const a = lines[i - 1] as Line;
        const b = lines[i] as Line;
        const step = b.baseline - a.baseline;
        const height = Math.max(a.box.height, a.size);
        if (step <= 0 || step > 3 * height) continue;
        all.push(step);
        if (Math.abs(a.size - B) < 0.5 && Math.abs(b.size - B) < 0.5) body.push(step);
      }
    }
  }
  const steps = body.length >= BODY_GAP_MIN_FRACTION * all.length ? body : all;
  const fallback = 1.2 * B;
  if (steps.length === 0) return { linePitch: fallback, paraPitch: fallback, spaced: false };
  const hist = new Map<number, number>();
  for (const s of steps) {
    const k = Math.round(s * 2) / 2;
    hist.set(k, (hist.get(k) ?? 0) + 1);
  }
  const bands = spacingBands(hist);
  let main = bands[0] as Band;
  let para = bands
    .slice(1)
    .filter(
      (b) => b.peak > main.top && b.count >= Math.max(3, PARA_SPACE_MIN_FRACTION * main.count),
    )
    .sort((a, b) => b.count - a.count)[0];
  // Step 4 (the one-line swap): mostly one-line paragraphs make the paragraph step the most common.
  const other = bands[1];
  if (
    other &&
    other.peak < main.peak &&
    other.count >= SWAP_MIN_SHARE * main.count &&
    main.peak <= SWAP_MAX_RATIO * other.top
  ) {
    para = main;
    main = other;
  }
  const linePitch = main.top;
  const paraPitch = para ? Math.min(para.peak, PARA_FACTOR * linePitch) : linePitch;
  // Step 5: blank space between paragraphs.
  const inPara = para ? para.count : 0;
  const spaced =
    paraPitch >= SPACED_PARA_RATIO * linePitch && inPara >= SPACED_MIN_FRACTION * steps.length;
  return { linePitch, paraPitch, spaced };
}

/**
 * Splits a 0.5 pt histogram into bands, most common first: each band is the most common step
 * left, widened by neighbours within SPACING_BAND_TOL whose count is at least
 * SPACING_BAND_FRACTION of its own.
 */
function spacingBands(hist: Map<number, number>): Band[] {
  const left = new Map(hist);
  const bands: Band[] = [];
  while (left.size > 0) {
    const peak = argMax(left) as number;
    const peakCount = left.get(peak) as number;
    const values = [...left.keys()].filter(
      (v) =>
        v === peak ||
        (Math.abs(v - peak) <= SPACING_BAND_TOL &&
          (left.get(v) as number) >= SPACING_BAND_FRACTION * peakCount),
    );
    let count = 0;
    for (const v of values) {
      count += left.get(v) as number;
      left.delete(v);
    }
    bands.push({ values, count, peak, top: Math.max(...values) });
  }
  return bands;
}

// ---------------------------------------------------------------------------------------------
// W-30, W-31

/**
 * Margins over a set of pages. Lefts and indents are measured against each region's own left
 * (so columns count alike), then placed on the full-width or first-column left.
 */
function margins(layouts: PageLayout[], B: number, LP: number): MarginStats | undefined {
  const regions = layouts.flatMap((l) => l.regions).filter((r) => r.lines.length > 0);
  if (regions.length === 0) return undefined;
  // The page's left margin: lines of full-width or first-column regions.
  const firstCol = regions.filter((r) => r.column === 0 && r.kind === "column");
  const lefts = firstCol.flatMap((r) => r.lines.map((l) => l.box.x));
  const left = modeLeft(lefts) ?? 0;
  const right = percentile(
    firstCol.flatMap((r) => r.lines.map((l) => l.box.x + l.box.width)),
    RIGHT_EDGE_PERCENTILE,
  );
  const offset = indentOffset(regions, B, LP);
  const stats: MarginStats = { left, right, width: right - left };
  if (offset !== undefined) stats.indent = left + offset;
  return stats;
}

/** W-30: the first-line indent as an offset from the region's left, or none. */
function indentOffset(regions: Region[], B: number, LP: number): number | undefined {
  const firsts: number[] = [];
  const starts: number[] = [];
  for (const region of regions) {
    const lines = region.lines;
    const rl = modeLeft(lines.map((l) => l.box.x));
    if (rl === undefined) continue;
    const rr = percentile(
      lines.map((l) => l.box.x + l.box.width),
      RIGHT_EDGE_PERCENTILE,
    );
    const width = rr - rl;
    const ownFirsts: number[] = [];
    const ownStarts: number[] = [];
    // W-800: hanging pairs, a full line at the region's left followed by a line further right
    // (an endnote's number line and its wrapped continuation).
    const hangs: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      const a = lines[i] as Line;
      // A line beside a drop cap is indented by the cap, not by the paragraph (W-107).
      if (a.besideDropcap || a.dropcap) continue;
      ownStarts.push(round(a.box.x - rl));
      const b = lines[i + 1];
      if (!b || b.besideDropcap) continue;
      const reaches = a.box.x + a.box.width - rl >= FULL_LINE_FRACTION * width;
      if (!reaches || b.baseline - a.baseline > 2 * LP) continue;
      if (b.box.x < a.box.x - SAME_LEFT_TOL) ownFirsts.push(round(a.box.x - rl));
      else if (a.box.x - rl <= SAME_LEFT_TOL && b.box.x - rl > SAME_LEFT_TOL) {
        hangs.push(round(b.box.x - rl));
      }
    }
    // W-800: in a block set with hanging indents (endnotes, references), each continuation
    // line that fills the measure is followed by the next item's first line further left, so
    // it passes for a first-line pair. Where the region's hanging pairs at an offset are at
    // least as many as its first-line pairs there, that offset is the hanging indent: neither
    // its pairs nor its starts count as evidence of a first-line indent.
    const near = (o: number) => (v: number) => Math.abs(v - o) <= SAME_LEFT_TOL;
    const hanging = (o: number) => {
      const h = hangs.filter(near(o)).length;
      return h >= HANG_MIN_PAIRS && h >= ownFirsts.filter(near(o)).length;
    };
    for (const f of ownFirsts) if (!hanging(f)) firsts.push(f);
    for (const s of ownStarts) if (s <= SAME_LEFT_TOL || !hanging(s)) starts.push(s);
  }
  const qualifies = (offset: number) => offset > SAME_LEFT_TOL && offset <= INDENT_MAX_EM * B;
  // Step 1: first-line pairs.
  const counts = new Map<number, number>();
  for (const f of firsts) if (f > SAME_LEFT_TOL) counts.set(f, (counts.get(f) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  if (best) {
    const [offset] = best;
    const near = (v: number) => Math.abs(v - offset) <= SAME_LEFT_TOL;
    const count = firsts.filter(near).length;
    const startingThere = starts.filter(near).length;
    if (count >= INDENT_MIN_COUNT && count >= INDENT_MIN_FRACTION * startingThere) {
      return qualifies(offset) ? offset : undefined; // step 3
    }
  }
  // Step 2: the second most common left cluster. Our guard: it must hold INDENT_MIN_COUNT
  // lines, or every left-hand quote and list would make an unindented book look indented.
  const clusters = new Map<number, number>();
  for (const s of starts) if (s > SAME_LEFT_TOL) clusters.set(s, (clusters.get(s) ?? 0) + 1);
  const second = [...clusters].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  if (!second || second[1] < INDENT_MIN_COUNT) return undefined;
  // W-800 (WP-AN): nor a cluster too thin to start the paragraphs of an indented text: once a
  // hanging block's continuation lines no longer count, the next cluster can be a few pull
  // quotes' hanging quote marks among a thousand lines.
  if (second[1] < STEP2_MIN_SHARE * starts.length) return undefined;
  return qualifies(second[0]) ? second[0] : undefined;
}

// ---------------------------------------------------------------------------------------------
// W-32

function localOverride(layout: PageLayout, stats: BookStats, LP: number): MarginStats | undefined {
  const lines = layout.regions
    .filter((r) => r.column === 0 && r.kind === "column")
    .flatMap((r) => r.lines)
    // W-32 (changed in X4 round): a figure caption is often set out into the margin (some
    // journals hang it left of the text block); it never sets the page's left.
    .filter((l) => !l.caption);
  if (lines.length < LOCAL_STATS_MIN_LINES) return undefined;
  const book = layout.pageIndex % 2 === 0 ? stats.odd : stats.even;
  const lefts = lines.map((l) => l.box.x);
  const modal = modeLeft(lefts, LOCAL_MODE_MIN);
  if (modal === undefined) return undefined;
  // W-32 (changed after KOReader review): text never starts left of a margin. A page set
  // mostly as indented verse has its modal left at the verse indent while its prose starts
  // further left, so the page's left is the leftmost x that LOCAL_BOOK_MARGIN_LINES lines share.
  const left = Math.min(modal, leftmostShared(lefts, LOCAL_BOOK_MARGIN_LINES) ?? modal);
  const right = percentile(
    lines.map((l) => l.box.x + l.box.width),
    RIGHT_EDGE_PERCENTILE,
  );
  const limit = LOCAL_STATS_MIN_DEVIATION * stats.bodySize;
  if (Math.abs(left - book.left) <= limit && Math.abs(right - left - book.width) <= limit) {
    return undefined;
  }
  const own: MarginStats = { left, right, width: right - left };
  const offset = indentOffset(layout.regions, stats.bodySize, LP);
  if (offset !== undefined) own.indent = left + offset;
  return own;
}

// ---------------------------------------------------------------------------------------------

const round = (v: number) => Math.round(v);

function chars(text: string): number {
  return text.replace(/\s/g, "").length;
}

function argMax<K>(m: Map<K, number>): K | undefined {
  let best: K | undefined;
  let n = Number.NEGATIVE_INFINITY;
  for (const [k, v] of m) {
    if (v > n) {
      n = v;
      best = k;
    }
  }
  return best;
}

function mode(values: number[]): number | undefined {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(Math.round(v), (counts.get(Math.round(v)) ?? 0) + 1);
  return argMax(counts);
}

/** W-32: the smallest left that at least `min` lines start at (within SAME_LEFT_TOL). */
function leftmostShared(lefts: number[], min: number): number | undefined {
  const sorted = [...lefts].sort((a, b) => a - b);
  for (const x of sorted) {
    if (sorted.filter((y) => Math.abs(y - x) <= SAME_LEFT_TOL).length >= min) return x;
  }
  return undefined;
}

/** W-30: the most common left, taken at the smallest left within SAME_LEFT_TOL of it. */
function modeLeft(lefts: number[], minCount = 1): number | undefined {
  const counts = new Map<number, number>();
  for (const x of lefts) counts.set(Math.round(x), (counts.get(Math.round(x)) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  if (!best || best[1] < minCount) return undefined;
  const near = lefts.filter((x) => Math.abs(x - best[0]) <= SAME_LEFT_TOL);
  return Math.min(...near);
}

/** W-31: a percentile, not the maximum, so one stray line does not move the edge. */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}
