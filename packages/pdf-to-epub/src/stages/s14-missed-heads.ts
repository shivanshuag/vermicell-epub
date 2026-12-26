/**
 * W-2270 and W-2271 (new in WP-HX): headings that every other rule left as text.
 *
 * An outline or a tagged file often names a book's chapters and nothing below them, and W-56 ranks
 * no more than three styles. The heads below then stay text in bold. Two kinds say what they are by
 * their words alone: a section every article has ("Abstract", "Conclusion"), and a section number
 * in a run of such numbers ("2.1 …", "2.2 …").
 */

import { HEADING_MAX_LINES, HEADING_MAX_WORDS, NAV_MAX_DEPTH } from "../constants.ts";
import type { Block, HeadingBlock, ParagraphBlock } from "../types.ts";
import { inlinesText, keyString, promote, type StyleKey, styleKey } from "./s14-headings.ts";
import { REFERENCE_HEADING_ANY } from "./s16-references.ts";
import { isAllCaps } from "./scripts.ts";

export interface NavLine {
  label: string;
  target: string;
  depth: number;
  order: number;
}

/** W-2270: the names of an article's or a chapter's own sections. */
const SECTION_NAME = new RegExp(
  `^(?:${[
    "abstract|summary|introduction|conclusions?|concluding remarks|discussion|results|methods|methodology",
    "acknowledge?ments?|preface|foreword|afterword|notes|endnotes|appendix(?: [A-Z\\d]{1,2})?|appendices",
    "resumen|introducción|conclusi[oó]n(?:es)?|agradecimientos|metodología|resultados|discusión|notas",
    "resumo|introdução|conclus(?:ão|ões)|considerações finais|agradecimentos|metodologia|discussão",
    "résumé|avant-propos|remerciements|méthodologie",
    "riassunto|introduzione|conclusion[ei]|ringraziamenti|discussione|risultati",
    "einleitung|zusammenfassung|fazit|danksagung|vorwort",
    "введение|заключение|аннотация|выводы|благодарности",
  ].join("|")})\\s*\\.?$`,
  "iu",
);

export const isSectionName = (text: string): boolean =>
  SECTION_NAME.test(text) || REFERENCE_HEADING_ANY.test(text);
/** W-2270: the sections that end a chapter or an article, never a section of it. */
const END_NAME =
  /^(?:acknowledge?ments?|agra[dt]e[cs]imientos|agradecimentos|remerciements|ringraziamenti|danksagung|благодарности)\W*$/iu;
/** W-2270: a page number after leaders: a row of a list of tables or figures. */
const LEADERS = /(?:[.…·_]\s?){5}[^\p{L}]*$/u;
/** W-2270: words of the text under a head, and of the first reference under "References". */
const TEXT_MIN_WORDS = 12;
const ENTRY_MIN_WORDS = 5;
/** W-2270: a heading this much larger than a line, or more, stands over it. */
const LARGER = 1.04;
/** W-2271: the number a heading opens with. */
const HEAD_NUMBER = /^((?:\p{Lu}|\d{1,2})(?:\.\d{1,2}){0,3})\.?(?:\s|$)/u;
const numberOf = (h: HeadingBlock) => HEAD_NUMBER.exec(textOf(h))?.[1] ?? "";
/** W-2270: a named section that holds no other. */
const BESIDE =
  /^\W*\d{0,2}\W*(?:introduction|introducción|introdução|introduzione|einleitung|methods|discussion)$/iu;
/** W-2271: a section number of two parts or more, and the title after it. */
const SECTION_NUMBER = /^((?:\p{Lu}|[1-9]\d?)(?:\.[1-9]\d?){1,3})\.?\s+(?=[\p{Lu}\p{Lo}\d“"«¿¡])/u;

const tidy = (s: string) => s.replace(/\s+/gu, " ").trim();
const textOf = (b: Block | undefined): string =>
  tidy(
    b?.kind === "heading"
      ? `${inlinesText(b.label ?? [])} ${inlinesText(b.content)}`
      : b?.kind === "paragraph"
        ? inlinesText(b.content)
        : (b?.lines ?? []).map((l) => l.text).join(" "),
  );
const solid = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const words = (s: string) => (s ? s.split(" ").length : 0);
const sizeOf = (b: Block) => b.lines?.[0]?.size ?? 0;
const depthOf = (n: string) => n.split(".").length;
const parentOf = (n: string) => n.slice(0, n.lastIndexOf("."));
const lastOf = (n: string) => Number(n.slice(n.lastIndexOf(".") + 1));

/** Set apart from running text: marked as display text, or in a style of its own throughout. */
function setApart(b: ParagraphBlock, k: StyleKey): boolean {
  if (b.className === "heading-like" || b.className === "bold") return true;
  return k.bold || k.italic || k.caps || k.ratio >= 1.05;
}

/** A line that may be a head: a short paragraph of its own, no reference, caption or title page. */
function lineOf(b: Block | undefined): ParagraphBlock | undefined {
  if (b?.kind !== "paragraph" || b.blockquote || b.role || !b.lines?.length) return undefined;
  if (b.className && b.className !== "heading-like" && b.className !== "bold") return undefined;
  if (b.lines.length > HEADING_MAX_LINES || b.lines.some((l) => l.caption)) return undefined;
  return b;
}

/** Text right under a head: a list, or a paragraph of `least` words or more that begins there. */
function textBelow(b: Block | undefined, least: number): boolean {
  if (b?.kind === "list") return true;
  if (b?.kind !== "paragraph" || b.className === "heading-like" || b.className === "title-page")
    return false;
  if (b.lines?.some((l) => l.caption)) return false;
  const text = textOf(b);
  return words(text) >= least && !LEADERS.test(text) && !/^\p{Ll}+\s/u.test(text);
}

/** The headings open over a place, outermost first. */
const opened = (over: HeadingBlock[], h: HeadingBlock) => [
  ...over.filter((x) => x.level < h.level),
  h,
];

/**
 * The heading a line set like `b` stands under: the innermost of a larger size, else none. A
 * heading set just like it is its sibling.
 */
function placeOf(b: Block, over: HeadingBlock[], inside: HeadingBlock[], bodySize: number) {
  const k = styleKey(b, bodySize);
  const sibling = [...over, ...inside].findLast((h) => {
    const o = styleKey(h, bodySize);
    return (
      o.bold === k.bold &&
      o.italic === k.italic &&
      o.caps === k.caps &&
      Math.abs(o.ratio - k.ratio) < 0.06
    );
  });
  const parent = over.findLast((h) => sizeOf(h) >= LARGER * sizeOf(b));
  return { sibling, parent };
}

export function missedHeads(
  blocks: Block[],
  nav: NavLine[],
  bodySize: number,
  marks: { inText: Set<string>; unlisted?: Set<string> },
  fire: (rule: string, n?: number) => void,
): NavLine[] {
  const added = new Map<string, NavLine>();
  const make = (i: number, level: number, rule: string) => {
    const text = blocks[i] as ParagraphBlock;
    const head = promote(text, Math.min(6, level), "pattern");
    if (text.className !== "heading-like") head.wasText = true;
    head.navLabel = textOf(head).replace(/\s*[.:]$/u, "");
    blocks[i] = head;
    marks.inText.add(head.id);
    marks.unlisted?.add(head.id);
    added.set(head.id, { label: head.navLabel, target: head.id, depth: head.level, order: 0 });
    fire(rule);
    return head;
  };
  const moved = new Set<string>();
  const before = [...blocks];
  shownLevels(blocks);
  const move = (i: number, level: number) => {
    const head = { ...(blocks[i] as HeadingBlock), level: Math.min(6, level) };
    blocks[i] = head;
    moved.add(head.id);
    return head;
  };
  namedSections(blocks, bodySize, make, move);
  capitalSections(blocks, bodySize, make);
  numberedSections(blocks, bodySize, make);
  if (!added.size) {
    blocks.splice(0, blocks.length, ...before);
    return nav;
  }
  numberedBelow(blocks, new Set(added.keys()), move);

  // Each new entry stands one below the entry of the heading over it, or beside its sibling's.
  const depth = new Map(shownDepths(nav).map((e) => [e.target, e.depth]));
  const at = new Map(blocks.map((b, i) => [b.id, i]));
  let over: HeadingBlock[] = [];
  const out = shownDepths(nav);
  for (const b of blocks) {
    if (b.kind !== "heading") continue;
    over = opened(over, b);
    // The head of a paragraph goes one below a section found here, not beside it.
    const under = b.className === "run-in" && added.has(over.at(-2)?.id ?? "");
    const own = moved.has(b.id) || under ? out.find((e) => e.target === b.id) : undefined;
    if (own) out.splice(out.indexOf(own), 1);
    const e = added.get(b.id) ?? (own && { ...own });
    if (!e) continue;
    const up = over.at(-2);
    const above = up && depth.get(up.id);
    depth.delete(b.id);
    if (up && above === undefined) continue;
    e.depth = up ? (above as number) + 1 : e.depth;
    if (e.depth > NAV_MAX_DEPTH) continue;
    depth.set(b.id, e.depth);
    out.push(e);
  }
  // A heading set at another level starts a page no more than it did.
  const old = new Map(before.flatMap((b) => (b.kind === "heading" ? [[b.id, b.level]] : [])));
  ownLevels(blocks, old, moved);
  for (const id of moved) if (old.has(id)) marks.inText.add(id);
  const pos = (e: NavLine) => at.get(e.target) ?? 0;
  return out
    .map((e, i) => ({ e, i }))
    .sort((x, y) => pos(x.e) - pos(y.e) || x.i - y.i)
    .map(({ e }, i) => ({ ...e, order: i }));
}

/**
 * Each heading's level as a reader sees it, never two below the heading over it: a book whose
 * second level is found here would else show its third and fourth one deeper than before.
 */
function shownLevels(blocks: Block[]): void {
  const over: number[] = [];
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading" || b.className === "run-in") continue;
    while (over.length && (over.at(-1) as number) >= b.level) over.pop();
    over.push(b.level);
    const level = Math.min(6, over.length);
    if (b.level !== level) blocks[i] = { ...b, level };
  }
}

/**
 * The levels the book had, back from the shown ones: later rules read them (the printed contents
 * place an entry by the levels round it). A heading made or moved here takes the level of the
 * nearest one that shows beside it under the same heading, or stands one below that heading.
 */
function ownLevels(blocks: Block[], old: Map<string, number>, moved: Set<string>): void {
  interface Shown {
    b: HeadingBlock;
    i: number;
    shown: number;
    up?: Shown;
    level?: number;
  }
  const heads: Shown[] = [];
  let over: Shown[] = [];
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading") continue;
    over = over.filter((h) => h.shown < b.level);
    const h: Shown = { b, i, shown: b.level, up: over.at(-1) };
    if (!moved.has(b.id)) h.level = old.get(b.id);
    heads.push(h);
    over.push(h);
  }
  const beside = new Map<Shown | undefined, Shown[]>();
  for (const h of heads)
    if (h.level !== undefined) beside.set(h.up, [...(beside.get(h.up) ?? []), h]);
  for (const h of heads) {
    if (h.level === undefined) {
      const least = (h.up?.level ?? 0) + 1;
      const near = (beside.get(h.up) ?? [])
        .filter((o) => o.shown === h.shown && (o.level as number) >= least)
        .sort((x, y) => Math.abs(x.i - h.i) - Math.abs(y.i - h.i))[0];
      h.level = Math.min(6, near?.level ?? least);
    }
    if (h.b.level !== h.level) blocks[h.i] = { ...h.b, level: h.level };
  }
}

/** The contents entries' depths as they nest. */
function shownDepths(nav: NavLine[]): NavLine[] {
  const over: number[] = [];
  return nav.map((e) => {
    while (over.length && (over.at(-1) as number) >= e.depth) over.pop();
    over.push(e.depth);
    return { ...e, depth: over.length };
  });
}

/**
 * W-2270: a line set apart that is only the name of a section every article has, over its text, is
 * a heading, wherever a heading stands before it. It is one below the innermost larger heading over
 * it, or beside the heading set just like it; a name that comes again belongs to each chapter and
 * is never a chapter. The chapter's own name once more (its running header) is none.
 */
function namedSections(
  blocks: Block[],
  bodySize: number,
  make: (i: number, level: number, rule: string) => HeadingBlock,
  move: (i: number, level: number) => HeadingBlock,
): void {
  // "Conclusions" in one chapter is "Conclusion" in the next.
  const nameOf = (text: string) =>
    solid(text)
      .replace(/^concludingremarks$/u, "conclusion")
      .replace(/s$/u, "");
  const times = new Map<string, number>();
  const looks = new Map<string, number>();
  for (const b of blocks) {
    const text = lineOf(b) || b.kind === "heading" ? textOf(b) : "";
    if (text && isSectionName(text)) times.set(nameOf(text), (times.get(nameOf(text)) ?? 0) + 1);
  }
  if (!times.size) return;
  let over: HeadingBlock[] = [];
  // The headings of the innermost chapter so far, and the level of its named sections made here.
  let inside: HeadingBlock[] = [];
  let beside: number | undefined;
  for (let i = 0; i < blocks.length; i++) {
    let b = blocks[i] as Block;
    if (b.kind === "heading") {
      if (b.className === "run-in") continue;
      if (beside !== undefined && b.level > beside && REFERENCE_HEADING_ANY.test(textOf(b)))
        b = move(i, beside);
      if (beside === undefined || b.level < beside) {
        inside = [];
        beside = undefined;
      }
      over = opened(over, b);
      inside.push(b);
      continue;
    }
    const line = lineOf(b);
    if (!line || !over.length) continue;
    const text = textOf(line);
    if (!isSectionName(text) || !setApart(line, styleKey(line, bodySize))) continue;
    if (over.some((h) => solid(textOf(h)) === solid(text))) continue;
    const least = REFERENCE_HEADING_ANY.test(text) ? ENTRY_MIN_WORDS : TEXT_MIN_WORDS;
    if (!textBelow(blocks[i + 1], least)) continue;
    const [first] = over as [HeadingBlock];
    // References and thanks end the chapter, not the section "3.4.2" they follow; and a named
    // section stands beside another one ("Introduction"), save under "Abstract" or an appendix.
    const ends = REFERENCE_HEADING_ANY.test(text) || END_NAME.test(text);
    const open = ends ? over.filter((h) => !numberOf(h).includes(".")) : over;
    const place = placeOf(line, open.length ? open : [first], inside, bodySize);
    const { parent } = place;
    const next = parent && parent !== first && BESIDE.test(textOf(parent)) ? parent : undefined;
    const sibling =
      place.sibling && ends && numberOf(place.sibling).includes(".")
        ? undefined
        : (place.sibling ?? next);
    let level = sibling?.level ?? beside ?? (parent ? parent.level + 1 : first.level);
    // As deep as the last one set like it in another chapter, if a heading there allows it.
    const look = keyString(styleKey(line, bodySize));
    const last = looks.get(look);
    if (!sibling && beside === undefined && last !== undefined)
      level = Math.min(last, (over.at(-1) as HeadingBlock).level + 1);
    if ((times.get(nameOf(text)) ?? 0) > 1) level = Math.max(level, first.level + 1);
    const head = make(i, level, "W-2270");
    looks.set(look, head.level);
    over = opened(over, head);
    inside.push(head);
    beside = Math.min(beside ?? 6, head.level);
  }
}

/** W-2278: headings in one style of capitals that a line set just like them joins. */
const CAPITAL_MIN_HEADS = 3;

/**
 * W-2278: a line wholly in capitals, over its own text, is a heading beside the headings in
 * capitals that are set just like it: the same font, size and weight. Three of them show that the
 * style is one for headings. A line that comes twice is a label, or a running header.
 */
function capitalSections(
  blocks: Block[],
  bodySize: number,
  make: (i: number, level: number, rule: string) => HeadingBlock,
): void {
  const lookOf = (b: Block) => {
    const runs = (b.lines ?? []).flatMap((l) => l.runs).filter((r) => /\p{L}/u.test(r.text));
    const [first] = runs;
    if (!first || !isAllCaps(textOf(b)) || runs.some((r) => r.font !== first.font)) return "";
    return `${keyString(styleKey(b, bodySize))} ${first.font} ${sizeOf(b).toFixed(1)}`;
  };
  const times = new Map<string, number>();
  const heads = new Map<string, { i: number; b: HeadingBlock }[]>();
  for (const [i, b] of blocks.entries()) {
    const text = solid(textOf(b));
    if (text) times.set(text, (times.get(text) ?? 0) + 1);
    if (b.kind !== "heading" || b.className === "run-in") continue;
    const look = lookOf(b);
    if (look) heads.set(look, [...(heads.get(look) ?? []), { i, b }]);
  }
  let over: HeadingBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "heading" && b.className !== "run-in") over = opened(over, b);
    const open = over.at(-1);
    const line = open && lineOf(b);
    if (!line || !setApart(line, styleKey(line, bodySize))) continue;
    const text = textOf(line);
    const like = heads.get(lookOf(line)) ?? [];
    if (like.length < CAPITAL_MIN_HEADS || times.get(solid(text)) !== 1) continue;
    if (words(text) > HEADING_MAX_WORDS || solid(text).length < 3) continue;
    if (/^[^\p{L}\p{N}¿¡]|[,;:]$/u.test(text) || !textBelow(blocks[i + 1], TEXT_MIN_WORDS))
      continue;
    // The parts of a bibliography would cut its list of references in two.
    if (over.some((h) => REFERENCE_HEADING_ANY.test(textOf(h)))) continue;
    // Right below a line set like it, it is the rest of that title.
    const above = blocks[i - 1];
    if (above?.pageIndex === b.pageIndex && lookOf(above) === lookOf(line)) continue;
    const near = like.findLast((h) => h.i < i) ?? (like[0] as { b: HeadingBlock });
    over = opened(over, make(i, Math.min(near.b.level, open.level + 1), "W-2278"));
  }
}

interface Numbered {
  i: number;
  n: string;
  text: string;
  plain: boolean;
}

/** W-2271: "2.1.1 …" stands below "2.1 …" once that is a heading, and what follows it with it. */
function numberedBelow(
  blocks: Block[],
  made: Set<string>,
  move: (i: number, level: number) => HeadingBlock,
): void {
  let over: { n: string; level: number; made: boolean; shift: number }[] = [];
  // The level of the sections made here under one number, in this chapter, and the last of them.
  let beside = new Map<string, number>();
  const last = new Map<string, number>();
  // The sections that moved last: what stands among them without a number moves with them.
  let row = { parent: "", last: 0, from: 0, shift: 0 };
  const goesOn = (i: number) => {
    for (const b of blocks.slice(i + 1)) {
      if (b.kind !== "heading" || b.className === "run-in") continue;
      const n = HEAD_NUMBER.exec(textOf(b))?.[1] ?? "";
      if (n && parentOf(n) === row.parent) return lastOf(n) === row.last + 1;
      if (n ? !n.startsWith(`${row.parent}.`) : b.level < row.from) return false;
    }
    return false;
  };
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading" || b.className === "run-in") continue;
    const n = HEAD_NUMBER.exec(textOf(b))?.[1] ?? "";
    const among = !n && row.shift > 0 && b.level === row.from && goesOn(i) ? row.shift : 0;
    over = over.filter((x) => (n ? n.startsWith(`${x.n}.`) : x.level - x.shift < b.level + among));
    const up = over.at(-1);
    let level = b.level;
    if (!n.includes("."))
      beside = new Map([...beside].filter(([, l]) => !n && l <= b.level + among));
    // "1.1" after "1.13" is another chapter's.
    if (n.includes(".")) {
      if (lastOf(n) < (last.get(parentOf(n)) ?? 0)) beside.delete(parentOf(n));
      last.set(parentOf(n), lastOf(n));
    }
    const same = n.includes(".") ? beside.get(parentOf(n)) : undefined;
    if (among) level += among;
    else if (same !== undefined && !made.has(b.id)) level = same;
    else if (n && up?.made && level <= up.level) level = up.level + 1;
    else if (!n && up?.shift) level += up.shift;
    if (level !== b.level) move(i, level);
    if (n.includes(".") && made.has(b.id)) beside.set(parentOf(n), level);
    const shift = level - b.level;
    if (n && shift > 0) row = { parent: parentOf(n), last: lastOf(n), from: b.level, shift };
    else if (n && parentOf(n) === row.parent) row.last = lastOf(n);
    if (n) over.push({ n, level, made: made.has(b.id) || shift > 0 || !!up?.made, shift });
  }
}

/**
 * W-2271: a line that is a section number of two parts or more and a short title, over its text.
 * One set apart is a heading below the heading with its parent's number, beside one with its
 * sibling's, or, in a run of two such numbers or more, below the chapter it stands in; a line in
 * the body's own style needs both a heading and a run. Where most paragraphs that open with such
 * a number are long, the numbers count paragraphs.
 */
function numberedSections(
  blocks: Block[],
  bodySize: number,
  make: (i: number, level: number, rule: string) => HeadingBlock,
): void {
  const lines = new Map<number, Numbered>();
  const said = new Set<string>();
  const again = new Map<string, number>();
  const counts = new Map<number, { titles: number; prose: number }>();
  for (const [i, b] of blocks.entries()) {
    if (b.kind === "heading") said.add(solid(textOf(b)));
    if (b.kind !== "paragraph") continue;
    const text = textOf(b);
    const n = SECTION_NUMBER.exec(text)?.[1];
    if (!n) continue;
    const count = counts.get(depthOf(n)) ?? { titles: 0, prose: 0 };
    counts.set(depthOf(n), count);
    const line = lineOf(b);
    const title = text.slice((SECTION_NUMBER.exec(text)?.[0] ?? "").length);
    const apart = !!line && setApart(line, styleKey(line, bodySize));
    const shaped =
      line &&
      // Arabic text may come with the parts of its numbers in either order.
      !/\p{Script=Arabic}/u.test(title) &&
      /\p{L}{2}/u.test(title) &&
      words(title) <= HEADING_MAX_WORDS &&
      !/[!;,،؛]$|[\p{L})]\.\s+\p{Lu}/u.test(title) &&
      !(apart ? /[-‐]$/u : /[.:‐-]$/u).test(title) &&
      !/(?:\s\.){3}|\.{4}|…|\s\d{1,3}$/u.test(title);
    if (!shaped) {
      count.prose++;
      continue;
    }
    count.titles++;
    again.set(solid(text), (again.get(solid(text)) ?? 0) + 1);
    lines.set(i, { i, n, text, plain: !apart });
  }
  if (!lines.size) return;
  const below = (i: number, n: string) => {
    const next = lines.get(i + 1);
    if (next) return next.n.startsWith(`${n}.`);
    const b = blocks[i + 1];
    if (b?.kind === "heading") return textOf(b).startsWith(`${n}.`);
    return textBelow(b, TEXT_MIN_WORDS) && !SECTION_NUMBER.test(textOf(b));
  };
  // A heading's words once more, alone or read together with the lines beside them.
  const heard = (text: string) => {
    const own = solid(text);
    return [...said].some((s) => own.startsWith(s) && /^\p{L}?\d+\p{L}{4}/u.test(s));
  };
  const good = [...lines.values()].filter(({ i, n, text }) => {
    const { titles, prose } = counts.get(depthOf(n)) as { titles: number; prose: number };
    if (prose >= titles || heard(text) || (again.get(solid(text)) ?? 0) > 1) return false;
    return below(i, n);
  });
  const inRun = (at: number, x: Numbered) =>
    [good[at - 1], good[at + 1], ...good.slice(Math.max(0, at - 9), at + 10)].some(
      (y) =>
        y &&
        y !== x &&
        y.plain === x.plain &&
        depthOf(y.n) === depthOf(x.n) &&
        parentOf(y.n) === parentOf(x.n) &&
        Math.abs(lastOf(y.n) - lastOf(x.n)) === 1 &&
        lastOf(y.n) > lastOf(x.n) === y.i > x.i,
    );
  const goodAt = new Map(good.map((x, k) => [x.i, { x, run: inRun(k, x) }]));
  // The level of the sections under each number of two parts or more, in this chapter; and of the
  // last one of so many parts anywhere, for a chapter without a number.
  let kin = new Map<string, number>();
  const parts = new Map<number, number>();
  let over: HeadingBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (b.kind === "heading") {
      if (b.className === "run-in") continue;
      const n = numberOf(b);
      // "2.1.13" goes beside the "2.1.12" made here, though it was a heading at another level.
      const own = kin.get(parentOf(n));
      const h = own !== undefined && b.level < own ? { ...b, level: own } : b;
      over = opened(over, h);
      kin = new Map([...kin].filter(([k, l]) => l <= h.level && (!n || n.startsWith(`${k}.`))));
      if (n.includes(".")) kin.set(parentOf(n), h.level);
      continue;
    }
    const found = goodAt.get(i);
    if (!found || !over.length) continue;
    const { x, run } = found;
    const parent = over.findLast((h) => numberOf(h) === parentOf(x.n))?.level;
    const known = kin.get(parentOf(x.n)) ?? (parent === undefined ? undefined : parent + 1);
    if (x.plain ? known === undefined || !run : known === undefined && !run) continue;
    // Without a numbered heading over it: right below its chapter, a subsection two below.
    // Another section's number is no chapter's.
    const chapter =
      over.findLast((h) => sizeOf(h) >= LARGER * sizeOf(b) && !numberOf(h).includes(".")) ??
      (over[0] as HeadingBlock);
    const last = parts.get(depthOf(x.n));
    const free = last && Math.min(last, (over.at(-1) as HeadingBlock).level + 1);
    const h = make(i, known ?? free ?? chapter.level + depthOf(x.n) - 1, "W-2271");
    over = opened(over, h);
    kin = new Map([...kin].filter(([k]) => x.n.startsWith(`${k}.`)));
    kin.set(parentOf(x.n), h.level);
    parts.set(depthOf(x.n), h.level);
  }
}
