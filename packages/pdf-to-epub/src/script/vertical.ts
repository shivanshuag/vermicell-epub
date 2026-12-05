// W-158 (WP-J): vertical writing (tategaki). Chinese and Japanese set in columns that run top to
// bottom, the columns read right to left. A page whose text is mostly such columns is turned a
// quarter turn before S1, so that each column becomes a line: the page's top-to-bottom becomes
// left-to-right and its right-to-left columns become top-to-bottom lines. Everything after S1
// then reads the page as horizontal text: lines, columns (a page in two tiers becomes two
// columns, the upper tier first), paragraphs and headings. Pictures stay upright: the renderer
// maps a turned box back to the page (turnedRenderer). Only the profiles that write vertically
// (`vertical` in profile.ts, the CJK ones) are looked at; a page without their letters in
// columns is never touched, so horizontal and Latin output is unchanged.

import { ROTATION_TOL } from "../constants.ts";
import { normaliseAngle, stackedGlyphs } from "../stages/s1-page-triage.ts";
import type { Box, ImageBytes, ItemsPage, PageRenderer, RawItem } from "../types.ts";
import { PROFILES } from "./registry.ts";

/** W-158: the share of a page's letters in vertical columns that turns the page. */
const VERTICAL_PAGE_SHARE = 0.5;
/** W-158: …and at least this many of them (a vertical title on a page is not a vertical page). */
const VERTICAL_PAGE_MIN_CHARS = 40;
/** W-158: ruby is at most this size, as a share of the column it glosses. */
const RUBY_MAX_SIZE = 0.7;
/** W-158: how far (× the column's size) a note marker set beside a column is raised on its line. */
const RAISE = 0.35;
/** W-723: how far (× its size) past the column block's ends a piece may lie and still be set in it. */
const BLOCK_GAP = 0.5;

const VERTICAL_LETTER = new RegExp(
  PROFILES.filter((p) => p.vertical)
    .map((p) => p.letter.source)
    .join("|"),
  "u",
);
/** A glyph of the vertical scripts or their punctuation and full-width forms. */
const CJK_GLYPH =
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}　-〿＀-￯︐-︙︰-﹏⺀-⿟ー]$/u;
/** Ruby (furigana) is kana, or the emphasis dots set beside a word. */
const RUBY_TEXT = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・﹅﹆、。]+$/u;

export interface TurnedPage {
  page: ItemsPage;
  /** The page's own size before the turn. */
  width: number;
  height: number;
  /** W-158: ruby left out (for the drop ledger). */
  ruby: Array<{ text: string; size: number }>;
}

const upright = (it: RawItem) => Math.abs(normaliseAngle(it.angle)) <= ROTATION_TOL;
const chars = (s: string) => [...s.replace(/\s/gu, "")].length;

/** W-158: the page turned a quarter turn, when most of its text is set in vertical columns. */
export function turnVerticalPage(page: ItemsPage): TurnedPage | undefined {
  const items = page.items;
  if (!items.some((it) => VERTICAL_LETTER.test(it.text))) return undefined;
  const stacked = stackedGlyphs(items);
  const vertical = new Set<number>();
  let total = 0;
  let inColumns = 0;
  items.forEach((it, i) => {
    const n = chars(it.text);
    total += n;
    if (it.dir === "ttb" || stacked.has(i) || (upright(it) && loneGlyph(items, i))) {
      vertical.add(i);
      if (VERTICAL_LETTER.test(it.text)) inColumns += n;
    }
  });
  if (inColumns < VERTICAL_PAGE_MIN_CHARS || inColumns < VERTICAL_PAGE_SHARE * total)
    return undefined;

  const W = page.width;
  const H = page.height;
  const cx = (it: RawItem) => it.x + (it.dir === "ttb" ? it.size : it.width) / 2;
  const across = (it: RawItem) => (it.dir === "ttb" ? it.size : it.width);
  const columns = [...vertical].map((i) => items[i] as RawItem);
  // Ruby: small kana right beside a larger column, within its length.
  const rubyOf = (it: RawItem) =>
    RUBY_TEXT.test(it.text.trim()) &&
    columns.some(
      (c) =>
        c !== it &&
        it.size <= RUBY_MAX_SIZE * c.size &&
        it.x >= c.x + across(c) - 0.3 * it.size &&
        it.x <= c.x + across(c) + 0.6 * c.size &&
        it.y + it.height > c.y - c.size &&
        it.y < c.y + c.height + c.size,
    );
  // Upright pieces set inside a column (numbers set across, Latin letters).
  const inColumn = (it: RawItem) =>
    columns.some(
      (c) =>
        c !== it &&
        Math.abs(cx(c) - (it.x + it.width / 2)) <= 0.5 * c.size &&
        it.y < c.y + c.height + 1.5 * c.size &&
        it.y + it.height > c.y - 1.5 * c.size,
    );
  // W-723 (WP-AJ): the ends of the page's column block, from the columns' letters. A piece
  // without such a letter wholly past them (a page number under the columns' common foot) is
  // not set in a column, even when it stands in a column's line. Two kinds are: a piece set in
  // the columns' own full-width forms, cell by cell (note numbers in full-width figures, past
  // a blank cell; a stop hung below a column's foot), and one that runs on from a letter along
  // its own column, through pieces of other glyphs that touch (half-width note numbers set
  // across between half-width brackets). A full-width piece passes no such run on: a page
  // number set just under a hung stop stays out.
  const lettered = columns.filter((c) => VERTICAL_LETTER.test(c.text));
  const blockTop = Math.min(...lettered.map((c) => c.y));
  const blockFoot = Math.max(...lettered.map((c) => c.y + c.height));
  const fullWidth = (it: RawItem) =>
    [...it.text.replace(/\s/gu, "")].every((ch) => CJK_GLYPH.test(ch));
  const pieces = items.filter(
    (it, i) =>
      !VERTICAL_LETTER.test(it.text) &&
      !fullWidth(it) &&
      (vertical.has(i) || (upright(it) && inColumn(it))),
  );
  const touches = (p: RawItem, q: RawItem) =>
    p !== q &&
    Math.abs(cx(p) - cx(q)) <= 0.5 * Math.max(p.size, q.size) &&
    Math.max(p.y - (q.y + q.height), q.y - (p.y + p.height)) <= BLOCK_GAP * p.size;
  const joined = new Set<RawItem>(lettered);
  for (const queue = [...lettered]; queue.length; ) {
    const q = queue.pop() as RawItem;
    for (const p of pieces) {
      if (joined.has(p) || !touches(p, q)) continue;
      joined.add(p);
      queue.push(p);
    }
  }
  // …and a piece with column pieces touching it on both sides (half-width figures between
  // full-width brackets).
  const around = [...columns, ...pieces];
  for (const p of pieces) {
    if (joined.has(p)) continue;
    const above = around.some((c) => c.y < p.y && touches(p, c));
    if (above && around.some((c) => c.y > p.y && touches(p, c))) joined.add(p);
  }
  const pastBlock = (it: RawItem) =>
    upright(it) &&
    !VERTICAL_LETTER.test(it.text) &&
    !fullWidth(it) &&
    !joined.has(it) &&
    (it.y > blockFoot + BLOCK_GAP * it.size || it.y + it.height < blockTop - BLOCK_GAP * it.size);
  // Pieces set small right beside a column (note markers): raised on the column's line.
  const besideOf = (it: RawItem): RawItem | undefined => {
    const mid = cx(it);
    let best: RawItem | undefined;
    for (const c of columns) {
      if (c === it || it.size > RUBY_MAX_SIZE * c.size) continue;
      const right = c.x + across(c);
      if (mid < right - 0.3 * it.size || mid > right + 0.75 * c.size) continue;
      if (it.y >= c.y + c.height + 0.5 * c.size || it.y + it.height <= c.y - 0.5 * c.size) continue;
      // The nearest column; along it, the glyph the marker overlaps most.
      const near = !best || right > best.x + across(best) + 0.5 * it.size;
      const same = best && Math.abs(right - (best.x + across(best))) <= 0.5 * it.size;
      if (near || (same && best && overlap(it, c) > overlap(it, best))) best = c;
    }
    return best;
  };
  const overlap = (a: RawItem, b: RawItem) =>
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);

  const ruby: TurnedPage["ruby"] = [];
  const out: RawItem[] = [];
  items.forEach((it, i) => {
    if (it.text.trim() && rubyOf(it)) {
      ruby.push({ text: it.text.trim(), size: it.size });
      return;
    }
    const past = pastBlock(it);
    const base = !past && (it.dir === "ttb" || upright(it)) ? besideOf(it) : undefined;
    if (!past && (base || vertical.has(i) || (upright(it) && inColumn(it)))) {
      // A column piece: its length runs along x, its column across y.
      const length = it.dir === "ttb" ? it.height : Math.min(it.width, it.height);
      const baseline = base
        ? W - cx(base) + (0.88 - 0.5 - RAISE) * base.size
        : W - cx(it) + (0.88 - 0.5) * it.size;
      // A marker beside one glyph follows that glyph, in its own drawing order.
      const x =
        base && base.dir !== "ttb"
          ? base.y +
            Math.min(base.width, base.height) -
            0.25 * it.size +
            0.01 * (it.y - base.y + base.size)
          : it.y;
      out.push({
        ...it,
        x,
        y: baseline - 0.88 * it.size,
        width: length,
        height: it.size,
        baseline,
        angle: 0,
        dir: "ltr",
      });
      return;
    }
    if (!upright(it)) {
      // Text drawn turned (Latin set along a column) turns upright with the page.
      const baseline = W - it.x;
      out.push({
        ...it,
        x: it.baseline,
        y: baseline - (it.baseline - it.y),
        baseline,
        angle: normaliseAngle(it.angle + 90),
      });
      return;
    }
    // Upright text outside the columns (running heads, page numbers) keeps its place.
    const y = (it.y * W) / H;
    out.push({ ...it, x: (it.x * H) / W, y, baseline: y + (it.baseline - it.y) });
  });

  const turn = (b: Box): Box => ({
    x: b.y,
    y: W - b.x - b.width,
    width: b.height,
    height: b.width,
  });
  return {
    page: {
      ...page,
      width: H,
      height: W,
      items: out,
      images: page.images.map((im) => ({
        ...im,
        box: turn(im.box),
        ...(im.placed ? { placed: turn(im.placed) } : {}),
      })),
      paths: page.paths?.map((p) => ({ ...p, box: turn(p.box) })),
      links: page.links.map((l) => ({ ...l, box: turn(l.box) })),
    },
    width: W,
    height: H,
    ruby,
  };
}

/**
 * A single CJK glyph drawn upright on its own that no glyph beside it on its baseline carries
 * on: on a vertical page, a column piece too short for W-03's chain (a two-glyph last line).
 */
function loneGlyph(items: RawItem[], i: number): boolean {
  const it = items[i] as RawItem;
  const text = it.text.trim();
  if ([...text].length !== 1 || !CJK_GLYPH.test(text)) return false;
  const beside = (o: RawItem | undefined) =>
    o !== undefined &&
    o.text.trim() !== "" &&
    Math.abs(o.baseline - it.baseline) <= 0.2 * it.size &&
    (Math.abs(o.x - (it.x + it.width)) <= 0.5 * it.size ||
      Math.abs(it.x - (o.x + o.width)) <= 0.5 * it.size);
  return !beside(items[i - 1]) && !beside(items[i + 1]);
}

/**
 * W-158: the renderer for a book with turned pages. A box on a turned page is mapped back to the
 * page, so a picture comes out upright. Raw pixels (which S16 measures against turned boxes) are
 * turned with the page.
 */
export function turnedRenderer(
  render: PageRenderer,
  turned: Map<number, { width: number; height: number }>,
): PageRenderer {
  return async (pageIndex, options) => {
    const size = turned.get(pageIndex);
    if (!size) return render(pageIndex, options);
    const b = options.box;
    const box = b && { x: size.width - b.y - b.height, y: b.x, width: b.height, height: b.width };
    const drawn = await render(pageIndex, { ...options, ...(box ? { box } : {}) });
    if (!options.raw || !drawn?.rgba) return drawn;
    return { rgba: turnPixels(drawn.rgba) } satisfies ImageBytes;
  };
}

/** RGBA pixels turned a quarter turn, as the page was: the right edge becomes the top. */
function turnPixels(img: { data: Uint8ClampedArray; width: number; height: number }) {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data.length);
  // Turned (x', y') shows the page at (x, y) = (w − 1 − y', x').
  for (let y2 = 0; y2 < w; y2++)
    for (let x2 = 0; x2 < h; x2++) {
      const from = (x2 * w + (w - 1 - y2)) * 4;
      const to = (y2 * h + x2) * 4;
      out[to] = data[from] as number;
      out[to + 1] = data[from + 1] as number;
      out[to + 2] = data[from + 2] as number;
      out[to + 3] = data[from + 3] as number;
    }
  return { data: out, width: h, height: w };
}
