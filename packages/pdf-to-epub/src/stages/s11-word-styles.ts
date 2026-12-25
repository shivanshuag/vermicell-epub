// W-60 (WP-F): styles start and end at word edges. Shared by S11 (paragraph inlines), S13 (after
// a line-end join) and S18's linesToInlines (notes, table cells, figure tails).

import type { InlineStyle } from "../types.ts";

export const KEYS = ["bold", "italic", "mono", "smallCaps", "struck", "sup", "sub"] as const;
export const sameStyle = (a: InlineStyle = {}, b: InlineStyle = {}) =>
  KEYS.every((k) => Boolean(a[k]) === Boolean(b[k])) &&
  a.inner === b.inner &&
  a.scriptStack === b.scriptStack;
export const hasStyle = (s: InlineStyle = {}) => KEYS.some((k) => s[k]);

/** A letter (or its mark) of a script written with spaces: CJK and Thai text has no words. */
const WORD_LETTER =
  /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])[\p{L}\p{M}]$/u;
const styleKeys = (s: InlineStyle = {}) => KEYS.filter((k) => s[k]).length;

/**
 * W-60 (changed in WP-F): a style starts and ends only at a word edge. A word (a run of
 * letters) drawn in pieces of several styles takes the style most of its letters have (on a
 * tie, the plainer one): a ligature or symbol drawn from a side font ("identi" + "fi" + "ed",
 * the side font flagged bold or fixed-pitch) is part of the word around it. A piece only
 * partly inside such a word is split at the word's edge. Superscripts, subscripts and items
 * with no text are word edges. Returns new items; the others are kept as they are.
 */
export function wordStyles<T extends object>(items: T[]): T[] {
  type S = { text?: string; style?: InlineStyle };
  const txt = (t: T) => (t as S).text;
  const sty = (t: T) => (t as S).style;
  type C = { item: number; ch: string };
  const chars: C[] = [];
  const edge = (t: T) => txt(t) === undefined || !!sty(t)?.sup || !!sty(t)?.sub;
  items.forEach((t, item) => {
    if (!edge(t)) for (const ch of txt(t) ?? "") chars.push({ item, ch });
    else chars.push({ item: -1, ch: " " });
  });
  // Per character, the style it ends up with.
  const assigned = new Map<number, InlineStyle | undefined>();
  for (let i = 0; i < chars.length; ) {
    if (!WORD_LETTER.test((chars[i] as C).ch)) {
      i++;
      continue;
    }
    let j = i;
    while (j < chars.length && WORD_LETTER.test((chars[j] as C).ch)) j++;
    // Letters per style (items with the same style vote together).
    const tally: Array<{ style: InlineStyle | undefined; n: number }> = [];
    for (let k = i; k < j; k++) {
      const it = items[(chars[k] as C).item];
      const st = it && sty(it);
      const row = tally.find((r) => sameStyle(r.style, st));
      if (row) row.n++;
      else tally.push({ style: st, n: 1 });
    }
    if (tally.length > 1) {
      tally.sort((a, b) => b.n - a.n || styleKeys(a.style) - styleKeys(b.style));
      const win = tally[0]?.style;
      for (let k = i; k < j; k++) assigned.set(k, win);
    }
    i = j;
  }
  if (!assigned.size) return items;
  const out: T[] = [];
  let c = 0;
  for (const t of items) {
    if (edge(t)) {
      c++;
      out.push(t);
      continue;
    }
    let cur: T | undefined;
    for (const ch of txt(t) ?? "") {
      const st = assigned.has(c) ? assigned.get(c) : sty(t);
      c++;
      if (cur && sameStyle(sty(cur), st)) (cur as S).text += ch;
      else {
        const { style: _s, ...rest } = t as S;
        // An item that always carries a style (an S11 piece) keeps one, empty when plain.
        const keep = hasStyle(st) || sty(t) !== undefined;
        cur = (keep ? { ...rest, text: ch, style: { ...st } } : { ...rest, text: ch }) as T;
        out.push(cur);
      }
    }
  }
  return out;
}
