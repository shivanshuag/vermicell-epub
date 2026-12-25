/**
 * W-2190 and W-2191 (new in WP-HX): one level for the titles of one series.
 *
 * W-56 ranks titles by their looks, and the titles of one series need not look alike: a chapter's
 * number stands on a line of its own once and beside its title the next time, or a long title is
 * set smaller. "Chapter Two" then stood among the sections of "Chapter One". The numbers say what
 * belongs together: titles of one form, each one number up.
 */

import { NAV_MAX_DEPTH } from "../constants.ts";
import type { Block, HeadingBlock } from "../types.ts";
import { CHAIN_GAP, CHAIN_MIN, numberValue, romanValue } from "./s14-chapter-series.ts";
import { CHAPTER_START, inlinesText } from "./s14-headings.ts";

/** W-2191: titles in a row, inside one member of another series, before they are its sections. */
const INNER_MIN = 2;

interface Member {
  /** Index among the headings. */
  i: number;
  form: string;
  n: number;
  text: string;
  h: HeadingBlock;
}

/** The form and the number a title opens with: "Chapter 3", "IV. …", "B. …", "II." alone. */
function memberOf(h: HeadingBlock, i: number): Member[] {
  const text = inlinesText([...(h.label ?? []), { kind: "text", text: " " }, ...h.content])
    .replace(/\s+/gu, " ")
    .trim();
  const chapter = CHAPTER_START.exec(text)?.[0].split(" ");
  if (chapter) {
    const n = numberValue(chapter[1] as string);
    return n ? [{ i, form: (chapter[0] as string).toLowerCase(), n, text, h }] : [];
  }
  const m = /^([IVXL]+|[A-Z])\.(\s+\S)?/u.exec(text);
  if (!m || (!m[2] && m[0] !== text)) return [];
  const roman = romanValue(m[1] as string);
  if (!m[2]) return roman ? [{ i, form: "bare", n: roman, text, h }] : [];
  if (roman) return [{ i, form: "roman", n: roman, text, h }];
  return [{ i, form: "letter", n: (m[1] as string).charCodeAt(0) - 64, text, h }];
}

/**
 * "II." alone between "I. Success" and "III. Rouge et Noir" is one of them, a poem without a title;
 * "II." and "III." before "II. The League" are parts of the first story.
 */
function untitled(members: Member[]): Member[] {
  return members.map((m, k) => {
    if (m.form !== "bare") return m;
    const before = members.slice(0, k).findLast((x) => x.form === "roman");
    const after = members.slice(k + 1).find((x) => x.form === "roman");
    return before && after && before.n < m.n && m.n < after.n ? { ...m, form: "roman" } : m;
  });
}

/**
 * The chains of titles in one form whose numbers go up, each title in the chain of its level first.
 * No chain runs on past a title of `outer`, a series that holds this one.
 */
function chainsOf(members: Member[], outer: Member[][]): Member[][] {
  const all: Member[][] = [];
  const parted = (a: Member, b: Member) => outer.some((s) => s.some((m) => m.i > a.i && m.i < b.i));
  for (const t of members) {
    const goesOn = all.filter((s) => {
      const last = s.at(-1) as Member;
      const gap = t.n - last.n - 1;
      // A chapter in parts names itself again: "Chapter VIII – Part II".
      if (gap === -1 ? t.text !== last.text : gap < 0 || gap > CHAIN_GAP) return false;
      return !parted(last, t);
    });
    const own = goesOn.findLast((s) => s.some((m) => m.h.level === t.h.level)) ?? goesOn.at(-1);
    if (own) own.push(t);
    else all.push([t]);
  }
  return all;
}

/** Forms from the outermost in; words ("Book", "Chapter") that start over more often lie inside. */
const RANKS = ["roman", "letter", "bare"];
function formsOf(members: Member[]): string[] {
  const rank = (f: string) => RANKS.indexOf(f);
  const starts = (f: string) =>
    chainsOf(
      members.filter((m) => m.form === f),
      [],
    ).length;
  const forms = [...new Set(members.map((m) => m.form))].map((f) => [f, starts(f)] as const);
  return forms.sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([f]) => f);
}

/** Moves title `i` to `level`, and with it the titles that stand under it. */
function move(heads: HeadingBlock[], settled: Set<number>, i: number, level: number): void {
  const h = heads[i] as HeadingBlock;
  const [was, by] = [h.level, level - h.level];
  h.level = level;
  for (let k = i + 1; by && k < heads.length; k++) {
    const under = heads[k] as HeadingBlock;
    if (under.level <= was || settled.has(k)) return;
    // No title leaves the contents list for it.
    under.level = Math.min(under.level + by, Math.max(under.level, NAV_MAX_DEPTH));
  }
}

/** W-2190: the level of a series: the most of its titles', or a higher one that no parts explain. */
function levelOf(s: Member[], heads: HeadingBlock[], inner: Set<number>): number {
  const count = new Map<number, number>();
  for (const { h } of s) count.set(h.level, (count.get(h.level) ?? 0) + 1);
  const top = Math.min(...count.keys());
  const [most] = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] as [number, number];
  // Titles over the series, fewer than its members: the parts of the book, which hold them.
  const own = new Set(s.map((m) => m.i));
  const [from, to] = [(s[0] as Member).i, (s.at(-1) as Member).i];
  const over = heads.filter(
    (h, i) => i > from && i < to && h.level < most && !own.has(i) && !inner.has(i),
  ).length;
  return over && over < s.length ? most : top;
}

/** W-2191: the title of another series that holds the whole of `s`, if `s` is not under it yet. */
function holderOf(s: Member[], outer: Member[][], heads: HeadingBlock[]): Member | undefined {
  const [first, last] = [s[0] as Member, s.at(-1) as Member];
  // The nearest title before it.
  let holder: Member | undefined;
  for (const o of outer) {
    const k = o.findLastIndex((m) => m.i < first.i);
    const next = o[k + 1];
    const m = o[k];
    if (m && next && next.i > last.i && m.i > (holder?.i ?? -1)) holder = m;
  }
  if (!holder || !s.some((m) => m.h.level <= (holder as Member).h.level)) return undefined;
  // What stands between them on the chapter's level ("References") ends the chapter.
  const { i, h } = holder;
  return heads.slice(i + 1, first.i).some((x) => x.level <= h.level) ? undefined : holder;
}

/** Evens the levels of the headings in `blocks`, in place. */
export function evenSeries(blocks: Block[], fire: (rule: string, n?: number) => void): void {
  const at = blocks.flatMap((b, i) => (b.kind === "heading" ? [i] : []));
  const heads = at.map((i) => ({ ...(blocks[i] as HeadingBlock) }));
  const members = untitled(heads.flatMap(memberOf));
  const forms = formsOf(members);
  const outer: Member[][] = [];
  const settled = new Set<number>();
  for (const [f, form] of forms.entries()) {
    const chains = chainsOf(
      members.filter((m) => m.form === form),
      outer,
    );
    for (const m of members) if (m.form === form) settled.add(m.i);
    const inner = new Set(members.filter((m) => forms.indexOf(m.form) > f).map((m) => m.i));
    for (const s of chains) {
      if (s.length < CHAIN_MIN || form === "letter" || form === "bare") continue;
      const level = levelOf(s, heads, inner);
      const off = s.filter((m) => m.h.level !== level);
      for (const m of off) move(heads, settled, m.i, level);
      if (off.length) fire("W-2190", off.length);
    }
    // One chapter with sections A and B tells what the lone "A." of another one is.
    if (chains.some((s) => s.length >= INNER_MIN && holderOf(s, outer, heads)))
      for (const s of chains) {
        const level = (holderOf(s, outer, heads)?.h.level ?? NAV_MAX_DEPTH) + 1;
        if (level > NAV_MAX_DEPTH) continue;
        for (const m of s) move(heads, settled, m.i, level);
        fire("W-2191", s.length);
      }
    outer.push(...chains.filter((s) => s.length >= CHAIN_MIN));
  }
  for (const [k, i] of at.entries()) blocks[i] = heads[k] as HeadingBlock;
}
