/**
 * W-2129 (new in WP-HX): chapter titles told by their numbers alone.
 *
 * A book set in one type, with titles in the size and face of the text ("II. The Machine",
 * "XXXII The Treasure-hunt", "CHAPTER THREE / LITERATURE REVIEW" in centred lines), gives W-42 no
 * cue but the numbers. One such line may be anything; a chain of them, each one number up with a
 * chapter's text between, is the book's chapters. They become headings, and a title that S9 ran
 * into its chapter's first paragraph is cut off it.
 */

import { HEADING_MAX_LINES, HEADING_MAX_WORDS } from "../constants.ts";
import type { Block, HeadingBlock, Inline, Line, ListBlock, ParagraphBlock } from "../types.ts";
import { allBold } from "./s9-paragraphs.ts";
import {
  CHAPTER_START,
  hasRoomFor,
  inlinesText,
  PART_START,
  splitInlines,
} from "./s14-headings.ts";
import { isAllCaps } from "./scripts.ts";

/** W-2129: chapters in a row before their numbers tell them. */
export const CHAIN_MIN = 4;
/** W-2129: numbers in a row that a chain may lack. */
export const CHAIN_GAP = 2;
/** W-2129: characters between two titles at least, and in the middle one of the chain's chapters. */
const APART_MIN_CHARS = 200;
const CHAPTER_MIN_CHARS = 1500;

const ROMAN = /^(?:X{0,3}(?:IX|IV|V?I{0,3})|XL(?:IX|IV|V?I{0,3})|LX{0,3}(?:IX|IV|V?I{0,3}))$/u;
const ROMAN_TITLE = /^([IVXL]+)(\.?)\s+(?=["“”'‘’«¿¡(]*[\p{Lu}\d])/u;
const NUMBER_WORDS =
  "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " ",
  );

export function romanValue(text: string): number | undefined {
  if (!text || !ROMAN.test(text)) return undefined;
  const v = { I: 1, V: 5, X: 10, L: 50 } as Record<string, number>;
  const d = [...text].map((c) => v[c] as number);
  return d.reduce((n, x, i) => n + (x < (d[i + 1] ?? 0) ? -x : x), 0);
}

/** A number in figures, in Roman figures or in a word up to twenty. */
export function numberValue(text: string): number | undefined {
  const word = NUMBER_WORDS.indexOf(text.toLowerCase()) + 1;
  return romanValue(text.toUpperCase()) ?? (word || Number(text) || undefined);
}

/** A line of a contents list: dots or a rule and a page number close it. */
const CONTENTS_LINE = /(?:[.…·_–—-]\s?){3,}\s*[\p{L}\d]{0,4}(?:[-–.]\d+)?$/u;

/** A title's number and the form it is printed in; the forms of one chain are alike. */
function numberOf(line: string): { n: number; form: string } | undefined {
  const text = line.replace(/\s+/gu, " ").trim();
  if (text.split(" ").length > HEADING_MAX_WORDS || /[.,:;]["”’»]?$/u.test(text)) return undefined;
  if (CONTENTS_LINE.test(text)) return undefined;
  const chapter = CHAPTER_START.exec(text)?.[0].split(" ");
  if (chapter) {
    const [word, number] = chapter as [string, string];
    const n = numberValue(number);
    // "Section 3 of the Act …": words that go on in small letters are a sentence.
    const rest = text.slice(chapter.join(" ").length);
    if (!n || !/^(?:[.:—–-]*\s*(?:["“”'‘’«¿¡(]*[\p{Lu}\d].*)?)$/u.test(rest)) return undefined;
    return { n, form: word.toLowerCase() };
  }
  const m = ROMAN_TITLE.exec(text);
  const n = m && romanValue(m[1] as string);
  return n ? { n, form: `roman${m[2]}` } : undefined;
}

interface Member {
  i: number;
  n: number;
  form: string;
  /** Characters of text before the block. */
  at: number;
}

const charsOf = (b: Block) => b.lines?.reduce((n, l) => n + l.text.length, 0) ?? 0;

/** The letters and digits of a title's block, up to the end of its first lines. */
const wordsOf = (b: Block) =>
  (b.lines ?? [])
    .slice(0, HEADING_MAX_LINES)
    .map((l) => l.text)
    .join("")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

/** The text of a list of one item, with its marker. */
function itemContent(b: ListBlock): Inline[] | undefined {
  const item = b.items[0];
  if (b.items.length !== 1 || !item || item.children) return undefined;
  const style = item.content.find((x) => x.kind === "text")?.style;
  return [{ kind: "text", text: `${item.marker.trim()} `, style }, ...item.content];
}

/** A paragraph, a list of one item or a few centred rows that open with a chapter's title. */
function titleOf(b: Block): { n: number; form: string } | undefined {
  if (b.kind === "heading") return numberOf(inlinesText(b.label?.length ? b.label : b.content));
  if (b.kind === "verse") {
    const [label, ...title] = b.rows.map((r) => inlinesText(r).trim());
    if (!label || !title.length) return undefined;
    // A title over a chapter whose first lines S9 set one by one.
    if (CHAPTER_START.exec(label)?.[0] !== label) return numberOf(label);
    // The label on a row of its own, the title under it.
    if (title.length > HEADING_MAX_LINES) return undefined;
    const words = title.join(" ");
    if (words.split(/\s+/u).length > HEADING_MAX_WORDS || /[.,;:]$/u.test(words)) return undefined;
    // "CHAPTER 1 / Introduction ...... 1-1": two lines of a contents list.
    if (CONTENTS_LINE.test(words)) return undefined;
    return numberOf(label);
  }
  if (b.kind !== "list" && (b.kind !== "paragraph" || b.className)) return undefined;
  if (b.kind === "list" && !itemContent(b)) return undefined;
  const [first, second] = b.lines ?? [];
  if (!first) return undefined;
  const right = Math.max(...(b.lines as Line[]).map((l) => l.box.x + l.box.width));
  if (second && !hasRoomFor(first, second, right)) return undefined;
  return numberOf(first.text);
}

const span = (chain: Member[]) => (chain.at(-1)?.at ?? 0) - (chain[0]?.at ?? 0);

/** The longest chain of titles (of two, the one over more text) each one number up, a chapter's text apart. */
function chainOf(members: Member[]): Member[] {
  let best: Member[] = [];
  for (const start of members) {
    if (start.n > 2) continue;
    const chain = [start];
    for (const m of members) {
      const last = chain.at(-1) as Member;
      if (m.form !== start.form || m.at - last.at < APART_MIN_CHARS) continue;
      const gap = m.n - last.n - 1;
      if (gap < 0 || gap > CHAIN_GAP) continue;
      // A number misprinted or missing: with the title that stands for it, if there is one.
      const between = members.filter((x) => x.form === m.form && x.i > last.i && x.i < m.i);
      chain.push(...(gap && between.length <= gap ? between : []), m);
    }
    // The contents list names chapter 1 too: its title is the last before chapter 2.
    for (let k = chain.length - 2; k >= 0; k--) {
      const next = chain[k + 1] as Member;
      const later = members.filter(
        (x) =>
          x.form === next.form &&
          x.n === chain[k]?.n &&
          x.i < next.i &&
          next.at - x.at >= APART_MIN_CHARS,
      );
      chain[k] = later.at(-1) ?? (chain[k] as Member);
    }
    if (chain.length > best.length || (chain.length === best.length && span(chain) > span(best)))
      best = chain;
  }
  if (best.length < CHAIN_MIN) return [];
  const apart = best.slice(1).map((m, k) => m.at - (best[k] as Member).at);
  apart.sort((a, b) => a - b);
  return (apart[apart.length >> 1] as number) >= CHAPTER_MIN_CHARS ? best : [];
}

/** The heading, and what is left of the block it was cut from. */
function cut(b: Block, level: number): Block[] {
  const base = { id: b.id, pageIndex: b.pageIndex };
  const head = (content: Inline[], lines: Line[], label?: Inline[]): HeadingBlock => {
    const title = inlinesText(content).replace(/\s+/gu, " ").trim();
    return {
      ...base,
      kind: "heading",
      box: lines[0]?.box ?? b.box,
      lines,
      level,
      content,
      ...(label && { label }),
      navLabel: label ? `${inlinesText(label).trim()}: ${title}` : title,
      chapterStart: false,
      source: "pattern",
    };
  };
  const lines = b.lines ?? [];
  if (b.kind === "verse") {
    const row = b.rows[0] as Inline[];
    if (CHAPTER_START.exec(inlinesText(row).trim())?.[0] !== inlinesText(row).trim()) {
      const own = lines.length === b.rows.length ? lines : [];
      const rest = { ...b, id: `${b.id}-r`, lines: own.slice(1), rows: b.rows.slice(1) };
      const left: Block =
        rest.rows.length > 1
          ? { ...rest, indents: b.indents?.slice(1) }
          : {
              ...base,
              kind: "paragraph",
              id: rest.id,
              box: own[1]?.box ?? b.box,
              lines: rest.lines,
              content: rest.rows[0] as Inline[],
            };
      return [head(row, own.slice(0, 1)), left];
    }
    const title = b.rows
      .slice(1)
      .flatMap((r, k) => (k ? [{ kind: "text", text: " " } as Inline, ...r] : r));
    return [{ ...head(title, lines, b.rows[0]), box: b.box, align: "center" }];
  }
  const content = b.kind === "list" ? itemContent(b) : (b as ParagraphBlock).content;
  if (!content) return [b];
  if (lines.length === 1) return [{ ...head(content, lines), box: b.box }];
  // The title is the first line: its letters, however S11 spaced them.
  const text = inlinesText(content);
  const want = (lines[0] as Line).text.replace(/\s/gu, "").length;
  let end = 0;
  for (let seen = 0; end < text.length && seen < want; end++)
    if (/\S/u.test(text[end] as string)) seen++;
  const [title, tail] = splitInlines(content, end);
  // A block that no longer opens with its first line (a title joined to it since) stays whole.
  const solid = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  if (solid(inlinesText(title)) !== solid((lines[0] as Line).text)) return [b];
  // A break between them goes: the heading or the paragraph ends the line.
  while (tail[0]?.kind === "break") tail.shift();
  const first = tail[0];
  if (first?.kind === "text") tail[0] = { ...first, text: first.text.trimStart() };
  const under = inlinesText(tail).trim();
  if (!under) return [b];
  // "Chapter 1" on a line of its own, and under it only the title: both are the heading.
  if (
    CHAPTER_START.exec(inlinesText(title).trim())?.[0] === inlinesText(title).trim() &&
    lines.length <= HEADING_MAX_LINES + 1 &&
    under.split(/\s+/u).length <= HEADING_MAX_WORDS &&
    !/[.,;:]$/u.test(under)
  )
    return [{ ...head(tail, lines, title), box: b.box }];
  const rest: ParagraphBlock = {
    ...(b.kind === "paragraph" ? b : base),
    kind: "paragraph",
    id: `${b.id}-r`,
    box: b.box,
    lines: lines.slice(1),
    content: tail,
  } as ParagraphBlock;
  return [head(title, lines.slice(0, 1)), rest];
}

/** Whether line `b`, right under title line `a`, is the title's second line. */
function goesOn(a: Line, b: Line, right: number): boolean {
  const text = `${a.text} ${b.text}`.replace(/\s+/gu, " ").trim();
  if (b.baseline - a.baseline > 3 * a.box.height || b.baseline <= a.baseline) return false;
  if (/[.,;:]["”’»]?$/u.test(b.text.trim()) || /^[\d\p{Pd}•]/u.test(b.text.trim())) return false;
  if (text.split(" ").length > HEADING_MAX_WORDS || numberOf(b.text)) return false;
  if (allBold(a) !== allBold(b)) return false;
  // Set in capitals, or broken because the next word had no room.
  return (isAllCaps(a.text) && isAllCaps(b.text)) || !hasRoomFor(a, b, right);
}

/** The second line of a title whose first line `blocks[i]` is: a row or a block of its own. */
function joinSecondLine(blocks: Block[], i: number, head: HeadingBlock): void {
  const [first, more] = head.lines ?? [];
  const next = blocks[i + 1];
  const second = next?.lines?.[0];
  if (!first || more || !next || !second || next.pageIndex !== head.pageIndex) return;
  let title: Inline[];
  let rest: Block[] = [];
  if (next.kind === "verse" && next.lines?.length === next.rows.length) {
    title = next.rows[0] as Inline[];
    const base = { id: next.id, pageIndex: next.pageIndex, box: next.box };
    const lines = next.lines.slice(1);
    if (next.rows.length > 2)
      rest = [{ ...next, lines, rows: next.rows.slice(1), indents: next.indents?.slice(1) }];
    else if (next.rows[1]) rest = [{ ...base, kind: "paragraph", lines, content: next.rows[1] }];
  } else if ((next.kind === "paragraph" || next.kind === "heading") && next.lines?.length === 1)
    title = next.content;
  else return;
  const page = blocks.filter((b) => b.pageIndex === head.pageIndex);
  const edges = page.flatMap((b) => (b.lines ?? []).map((l) => l.box.x + l.box.width));
  if (!goesOn(first, second, Math.max(...edges))) return;
  head.content = [...head.content, { kind: "text", text: " " }, ...title];
  head.lines = [first, second];
  head.navLabel = `${head.navLabel} ${inlinesText(title).trim()}`;
  blocks.splice(i + 1, 1, ...rest);
}

/**
 * W-2129, on the blocks in place; returns the titles it made. With an `outline` that names only
 * the parts of the book, the chapters go under what it names.
 */
export function chapterSeries(blocks: Block[], outline: boolean): HeadingBlock[] {
  let at = 0;
  let members: Member[] = [];
  for (const [i, b] of blocks.entries()) {
    const t = titleOf(b);
    if (t) members.push({ ...t, i, at });
    at += charsOf(b);
  }
  const made = new Map<number, number>();
  for (;;) {
    const chain = chainOf(members);
    const [from, to] = [chain[0]?.i, chain.at(-1)?.i];
    if (from === undefined || to === undefined) break;
    const known = chain.flatMap((m) => {
      const b = blocks[m.i] as Block;
      return b.kind === "heading" ? [b.level] : [];
    });
    // Parts at the first level hold the chapters.
    const parts = blocks.slice(from, to).filter((b) => {
      if (b.kind !== "heading" || b.level > 1) return false;
      return outline || PART_START.test(inlinesText(b.content));
    });
    known.sort((a, b) => a - b);
    const level = known[known.length >> 1] ?? (parts.length ? 2 : 1);
    for (const m of chain) if (blocks[m.i]?.kind !== "heading") made.set(m.i, level);
    // What names the same chapters again is a contents list or a summary.
    const taken = new Set(chain.map((m) => wordsOf(blocks[m.i] as Block)));
    members = members.filter(
      (m) => !chain.includes(m) && !taken.has(wordsOf(blocks[m.i] as Block)),
    );
  }
  const heads: HeadingBlock[] = [];
  for (const [i, level] of [...made].sort((a, b) => b[0] - a[0])) {
    const [head, ...rest] = cut(blocks[i] as Block, level);
    if (head?.kind !== "heading") continue;
    blocks.splice(i, 1, head, ...rest);
    if (!head.label) joinSecondLine(blocks, i, head);
    heads.unshift(head);
  }
  return heads;
}
