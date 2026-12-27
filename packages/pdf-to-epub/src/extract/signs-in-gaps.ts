// W-2308: a sign of another font, drawn in a gap that a run of text leaves for it.
//
// Some typesetters draw a formula's signs first and its letters after them: "=" and "." from a
// symbol font, then "0", a move over the point's place, and "012, which is". pdf.js makes one item
// of the second run ("0 012, which is"), and lines are put in order item by item, so the point came
// after the whole of it. The run is divided where the sign stands.
//
// Not beside a fraction bar: a formula with a fraction is set on more than one line and shown as a
// picture, which S16 finds by its pieces.

import type { Box } from "../types.ts";
import type { EqGlyph } from "./math-glyphs.ts";

type Matrix = [number, number, number, number, number, number];
interface TextItem {
  str: string;
  transform: number[];
  width: number;
  fontName: string;
  hasEOL?: boolean;
}

/** Signs of sentences, maths and money only: no letter, digit or accent, no key or ornament. */
const SIGNS = /^\s*[\p{P}\p{Sm}\p{Sc}][\p{P}\p{Sm}\p{Sc}\s]*$/u;
/** How far apart two baselines, and an item's start and its glyph, may be (em). */
const SAME_PLACE_EM = 0.03;
/** How far the sign may reach over the letters beside it (em). */
const OVER_EM = 0.05;
/** The least of the sign's width that the run leaves free for it. */
const FREE_SHARE = 0.8;
/** How much the sizes of the sign and the run may differ. */
const SIZE_SHARE = 0.15;
/** A line no thicker than this is a bar (em). */
const BAR_THICK_EM = 0.1;
/** How far over or under a run a fraction's bar may lie (em). */
const BAR_OFF_EM = 1.2;
/** How far beside a run the fraction of its formula may stand (em). */
const BAR_BESIDE_EM = 15;

interface Placed {
  x0: number;
  x1: number;
  y: number;
  size: number;
}

/** Where an upright item stands on the page. */
function placeOf(e: TextItem, vt: Matrix): Placed | undefined {
  const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = e.transform;
  const size = Math.abs(d * vt[3]);
  const x0 = vt[0] * x + vt[2] * y + vt[4];
  const upright = a > 0 && vt[0] > 0 && Math.abs(vt[1]) + Math.abs(vt[2]) < 1e-6;
  if (!upright || Math.abs(b) + Math.abs(c) > 1e-6 * a || size <= 0 || e.width <= 0)
    return undefined;
  return { x0, x1: x0 + e.width * vt[0], y: vt[1] * x + vt[3] * y + vt[5], size };
}

/**
 * The items that share their place with one of another font, with those: on one line, in one size,
 * and one of the two of signs only.
 */
function overlaid(items: readonly TextItem[], vt: Matrix): Map<number, number[]> {
  const found = new Map<number, number[]>();
  const placed = items.map((e) => (e.str.trim() ? placeOf(e, vt) : undefined));
  // The runs of signs on each line, by whole points down the page.
  const signs = new Map<number, number[]>();
  items.forEach((e, n) => {
    const at = placed[n];
    if (!at || !SIGNS.test(e.str)) return;
    const y = Math.round(at.y);
    signs.set(y, [...(signs.get(y) ?? []), n]);
  });
  if (!signs.size) return found;
  const add = (n: number, other: number) => {
    const list = found.get(n);
    if (!list) found.set(n, [other]);
    else if (!list.includes(other)) list.push(other);
  };
  items.forEach((e, n) => {
    const run = placed[n];
    if (!run) return;
    const y = Math.round(run.y);
    for (const k of [y - 1, y, y + 1].flatMap((line) => signs.get(line) ?? [])) {
      const at = placed[k] as Placed;
      if (
        (items[k] as TextItem).fontName !== e.fontName &&
        Math.abs(at.y - run.y) <= SAME_PLACE_EM * run.size &&
        Math.abs(at.size - run.size) <= SIZE_SHARE * run.size &&
        Math.min(at.x1, run.x1) - Math.max(at.x0, run.x0) > OVER_EM * run.size
      ) {
        add(n, k);
        add(k, n);
      }
    }
  });
  return found;
}

/**
 * The items, those with a sign in a gap divided there, and runs of signs where the letters stand
 * between them. `glyphs` gives the page's glyphs in the order drawn, and is asked only where a sign
 * stands over an item; an item whose letters are not the glyphs' own is left as it is. `vt` takes
 * the items' places to the glyphs'.
 */
export function divideAtSigns<T extends object>(
  items: T[],
  glyphs: () => readonly EqGlyph[],
  vt: Matrix,
  drawings: readonly Box[] = [],
): T[] {
  const words = items.filter((e): e is T & TextItem => "str" in e);
  const over = overlaid(words, vt);
  if (!over.size) return items;
  const drawn = glyphs();
  const own = new Map<number, Own[] | undefined>();
  const glyphsOf = (n: number) => {
    if (!own.has(n)) {
      const e = words[n] as TextItem;
      own.set(n, ownGlyphs(e, placeOf(e, vt) as Placed, drawn));
    }
    return own.get(n);
  };
  const pieces = new Map<object, TextItem[]>();
  for (const [n, others] of over) {
    const e = words[n] as TextItem;
    const run = placeOf(e, vt) as Placed;
    if (drawings.some((box) => fractionBar(box, run))) continue;
    const letters = glyphsOf(n);
    if (!letters || letters.length < 2) continue;
    const cuts = gaps(
      letters,
      run,
      others.flatMap((k) => glyphsOf(k) ?? []),
    );
    if (cuts.length) pieces.set(e, cutAt(e, run, cuts, vt[0]));
  }
  return pieces.size ? items.flatMap((e) => (pieces.get(e) as T[] | undefined) ?? [e]) : items;
}

/** Whether a drawing is a bar over or under the run, or one level with it in its formula. */
function fractionBar(box: Box, { x0, x1, y, size }: Placed): boolean {
  if (box.height > BAR_THICK_EM * size || box.width < size / 2) return false;
  // from the middle of the run's letters
  const off = Math.abs(box.y + box.height / 2 - (y - 0.3 * size));
  const beside = Math.max(box.x - x1, x0 - (box.x + box.width));
  return off <= BAR_OFF_EM * size && beside <= (off <= 0.3 * size ? BAR_BESIDE_EM * size : 0);
}

/** A glyph of an item, and how many of the item's letters are read before it. */
interface Own {
  glyph: EqGlyph;
  from: number;
}

/** The glyphs of an item, from the place it starts at. */
function ownGlyphs(e: TextItem, run: Placed, drawn: readonly EqGlyph[]): Own[] | undefined {
  const letters = e.str.normalize("NFKC").replace(/\s+/gu, "");
  // One character has the item's own place, whatever its glyph is called.
  if ([...letters].length === 1) {
    const { x0, x1, y: baseline, size } = run;
    return [{ glyph: { text: letters, x0, x1, baseline, size, font: e.fontName }, from: 0 }];
  }
  const near = SAME_PLACE_EM * run.size;
  for (let i = 0; i < drawn.length; i++) {
    const first = drawn[i] as EqGlyph;
    if (Math.abs(first.x0 - run.x0) > near || Math.abs(first.baseline - run.y) > near) continue;
    const own: Own[] = [];
    let read = "";
    for (let k = i; k < drawn.length && read.length < letters.length; k++) {
      const glyph = drawn[k] as EqGlyph;
      own.push({ glyph, from: read.length });
      read += glyph.text.normalize("NFKC").replace(/\s+/gu, "");
    }
    if (read === letters) return own;
  }
  return undefined;
}

/** The gaps between an item's glyphs that hold a glyph of the others. */
function gaps(own: Own[], run: Placed, others: Own[]) {
  const over = OVER_EM * run.size;
  const cuts: Array<{ from: number; end: number; start: number }> = [];
  for (let k = 1; k < own.length; k++) {
    const a = (own[k - 1] as Own).glyph;
    const { glyph: b, from } = own[k] as Own;
    const holds = others.some(({ glyph: g }) => {
      const free = FREE_SHARE * (g.x1 - g.x0);
      if (b.x0 - a.x1 < free) return false;
      const isInside = g.x0 >= a.x1 - over && g.x1 <= b.x0 + over;
      // a bracket set close can reach farther over a stop, and most of it is still in the gap
      return isInside || Math.min(g.x1, b.x0) - Math.max(g.x0, a.x1) >= free;
    });
    if (holds) cuts.push({ from, end: a.x1, start: b.x0 });
  }
  return cuts;
}

/** The item divided before the letters `from`, without the spaces read in those gaps. */
function cutAt(
  e: TextItem,
  run: Placed,
  cuts: Array<{ from: number; end: number; start: number }>,
  scale: number,
): TextItem[] {
  const texts = [""];
  let units = 0;
  for (const c of e.str) {
    if (!/\s/u.test(c)) {
      if (units && units === cuts[texts.length - 1]?.from) texts.push("");
      units += c.normalize("NFKC").replace(/\s+/gu, "").length;
    }
    texts[texts.length - 1] += c;
  }
  return texts.map((text, k) => {
    const x0 = k ? (cuts[k - 1] as { start: number }).start : run.x0;
    const last = k === texts.length - 1;
    const x1 = last ? run.x1 : (cuts[k] as { end: number }).end;
    const transform = [...e.transform];
    transform[4] = (e.transform[4] ?? 0) + (x0 - run.x0) / scale;
    const str = last ? text : text.trimEnd();
    return { ...e, str, transform, width: (x1 - x0) / scale, hasEOL: last && !!e.hasEOL };
  });
}
