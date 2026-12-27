// Helpers shared by S15–S19 for working on block content: walking the inline lists of a block,
// plain text, which PDF pages a block spans, and turning line runs into inline content.

import type { Block, Inline, InlineStyle, Line } from "../types.ts";
import { asSpaces, spaceBefore } from "../word-gap.ts";
import { pieceStyle, scriptPieces } from "./s3-scripts.ts";
import { wordStyles } from "./s11-word-styles.ts";
import { lineJoin } from "./s13-hyphenation.ts";
import type { Drop } from "./s19-ledger.ts";
import { joinsWithoutSpaceInLine } from "./scripts.ts";

/** Every inline list a block holds, in reading order (paragraph text, verse rows, list items…). */
/** W-130 / W-103 (WP-K2): the cells and notes of a table written as text (not in inlineLists). */
export function gridLists(block: Block): Inline[][] {
  if (block.kind !== "figure" || !block.grid) return [];
  return [
    ...(block.grid.lead ? [block.grid.lead] : []),
    ...block.grid.rows.flatMap((row) => row.map((cell) => cell.content)),
    ...(block.grid.notes ? [block.grid.notes] : []),
  ];
}

export function inlineLists(block: Block): Inline[][] {
  switch (block.kind) {
    case "paragraph":
      return [block.content];
    case "heading":
      return block.label ? [block.label, block.content] : [block.content];
    case "verse":
      return block.rows;
    case "list":
      return block.items.flatMap((item) => [
        item.content,
        ...(item.children ? inlineLists(item.children) : []),
      ]);
    case "note":
      return [block.content, ...(block.more ?? [])];
    case "contents":
      return block.entries.flatMap((e) => (e.after ? [e.content, e.after] : [e.content]));
    case "figure":
      return [...(block.caption ? [block.caption] : []), ...(block.tail ? [block.tail] : [])];
    case "aside":
      return block.blocks.flatMap(inlineLists);
    default:
      return [];
  }
}

export function inlineText(inlines: Inline[]): string {
  let out = "";
  for (const i of inlines) {
    if (i.kind === "text") out += i.text;
    else if (i.kind === "noteref") out += i.marker;
    else if (i.kind === "break") out += " ";
  }
  return out;
}

/** The block's visible text, for statistics and checks. */
export function blockText(block: Block): string {
  switch (block.kind) {
    case "code":
      return block.text;
    case "table":
      return block.rows.map((r) => r.join(" ")).join(" ");
    case "figure":
      return [
        block.alt,
        block.tail ? inlineText(block.tail) : "",
        block.caption ? inlineText(block.caption) : "",
      ]
        .join(" ")
        .trim();
    case "scene-break":
      return block.symbol ?? "";
    case "note":
      return [block.marker, ...inlineLists(block).map(inlineText)].join(" ");
    default:
      return inlineLists(block).map(inlineText).join(" ");
  }
}

/** The first and last PDF page a block covers: its own page plus any page markers inside it. */
export function blockPages(block: Block): { first: number; last: number } {
  let last = block.pageIndex;
  for (const list of inlineLists(block))
    for (const i of list) if (i.kind === "page") last = Math.max(last, i.pageIndex);
  for (const m of block.pageMarkers ?? []) last = Math.max(last, m.pageIndex);
  return { first: block.pageIndex, last };
}

function sameStyle(a: InlineStyle | undefined, b: InlineStyle | undefined): boolean {
  const k = (s: InlineStyle | undefined) =>
    `${!!s?.bold}${!!s?.italic}${!!s?.mono}${!!s?.smallCaps}${!!s?.struck}${!!s?.sup}${!!s?.sub}${s?.inner}`;
  return k(a) === k(b);
}

function styleOf(run: Line["runs"][number]): InlineStyle | undefined {
  const s: InlineStyle = {};
  if (run.style.bold || run.fakeBold) s.bold = true;
  if (run.style.italic) s.italic = true;
  if (run.style.mono) s.mono = true;
  if (run.style.smallCaps) s.smallCaps = true;
  if (run.style.struck) s.struck = true;
  if (run.script === "sup") s.sup = true;
  if (run.script === "sub") s.sub = true;
  return Object.keys(s).length ? s : undefined;
}

/** Appends text, merging with the previous inline when the style matches. */
export function pushText(out: Inline[], text: string, style?: InlineStyle, href?: string) {
  if (text === "") return;
  const prev = out.at(-1);
  if (prev?.kind === "text" && prev.href === href && sameStyle(prev.style, style)) {
    prev.text += text;
    return;
  }
  const inline: Inline = { kind: "text", text };
  if (style) inline.style = style;
  if (href) inline.href = href;
  out.push(inline);
}

/**
 * Lines → inline content with styles, joining lines with a space, or with nothing after a soft
 * hyphen or a line-end hyphen before a lowercase letter (a small-scale W-52: notes have too
 * little text for the lexicon test).
 *
 * W-700 (WP-AI): with `joins`, a line that ends in a hyphen or a dash gets S9's join marker
 * instead (`lineJoin`), and the caller has S13 decide it against the book's lexicon, as body
 * text is: a note's "make-" / "up" keeps its hyphen.
 */
export function linesToInlines(lines: Line[], skipRuns = 0, joins = false): Inline[] {
  const out: Inline[] = [];
  lines.forEach((line, li) => {
    const runs = li === 0 ? line.runs.slice(skipRuns) : line.runs;
    if (li > 0 && out.length) {
      const last = out.at(-1);
      const next = runs[0]?.text ?? "";
      // Only a word's hyphen: a line-end dash in a note keeps its spacing as it was.
      const join = joins && last?.kind === "text" ? lineJoin(last.text, next) : undefined;
      const marker =
        join?.mark === "hyphen" &&
        /\p{L}[-‐]$/u.test(last?.kind === "text" ? last.text.trimEnd() : "")
          ? join
          : undefined;
      if (marker && last?.kind === "text") {
        last.text = last.text.trimEnd();
        out.push({ ...marker });
      } else if (last?.kind === "text") {
        if (/­$/.test(last.text)) last.text = last.text.slice(0, -1);
        else if (/\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(next))
          last.text = last.text.slice(0, -1);
        // W-1120 (new in WP-BE): a cell's, note's or caption's lines join as W-40 joins a
        // paragraph's: no space between two CJK or Thai characters, or beside CJK punctuation.
        else if (!/\s$/.test(last.text) && !joinsWithoutSpaceInLine(last.text, next))
          pushText(out, " ", last.style);
      }
    }
    runs.forEach((run, ri) => {
      const gap = ri > 0 && run.gapBefore !== "none" ? spaceBefore(run) : "";
      pushText(out, gap, styleOf(run));
      // W-1381: a script held in the run's text between marks becomes a span of its own.
      for (const p of scriptPieces(run.text)) {
        const style = styleOf(run);
        pushText(out, p.text, p.script ? pieceStyle(style ?? {}, p) : style);
      }
    });
  });
  const first = out[0];
  if (first?.kind === "text") first.text = first.text.trimStart();
  const last = out.at(-1);
  if (last?.kind === "text") last.text = last.text.trimEnd();
  // W-60 (changed in WP-F): styles start and end at word edges. (Changed in WP-DV) The pieces
  // of a word that now share a style are one span again ("u" + "c", a bold maths letter
  // outvoted by the plain one after it), as S11 merges them.
  const merged: Inline[] = [];
  for (const x of wordStyles(out.filter((i) => i.kind !== "text" || i.text !== "")))
    if (x.kind === "text") pushText(merged, x.text, x.style, x.href);
    else merged.push(x);
  return merged;
}

/** Normalises text for fuzzy title matching: case, accents, punctuation and spacing. */
export function normalizeTitle(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[­]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The words of the titles compared last: each is compared with many others in turn. */
const titleWordsKept = new Map<string, string[]>();
function titleWords(text: string): string[] {
  let words = titleWordsKept.get(text);
  if (!words) {
    words = normalizeTitle(text).split(" ").filter(Boolean);
    if (titleWordsKept.size >= 20000) titleWordsKept.clear();
    titleWordsKept.set(text, words);
  }
  return words;
}

/** Token-overlap similarity (Dice coefficient on word tokens), 0–1 (the W-54 matcher). */
export function titleSimilarity(a: string, b: string): number {
  const ta = titleWords(a);
  const tb = titleWords(b);
  if (!ta.length || !tb.length) return 0;
  const counts = new Map<string, number>();
  for (const t of tb) counts.set(t, (counts.get(t) ?? 0) + 1);
  let shared = 0;
  for (const t of ta) {
    const n = counts.get(t) ?? 0;
    if (n > 0) {
      shared++;
      counts.set(t, n - 1);
    }
  }
  return (2 * shared) / (ta.length + tb.length);
}

/** The pieces a tall bracket, brace or integral is built from (U+239B–23AE, ⌠ ⌡). */
const PIECE_RUN = /[⎛-⎮⌠⌡](?:[  ]*[⎛-⎮⌠⌡])*( ?)/gu;
const HAS_PIECE = /[⎛-⎮⌠⌡]/u;
/** The piece that stands for the whole sign: an opener's top, a closer's bottom. */
const WHOLE_SIGN: Record<string, string> = {
  "⎛": "(",
  "⎡": "[",
  "⎧": "{",
  "⎠": ")",
  "⎦": "]",
  "⎭": "}",
  "⌠": "∫",
};

/**
 * W-1247 (new in WP-CH): a tall sign drawn from pieces (a brace over several lines of a case
 * analysis, a bracket round a matrix) reaches the text as its pieces, scattered over the lines
 * they sit beside ("⎧⎪⎪⎨", "⎪⎪⎪⎬"): read aloud as a column of bars. Each piece that stands for
 * the whole sign (an opener's top piece, a closer's bottom one, an integral's top) becomes the
 * sign itself, once; the other pieces (middles, extensions, the other end) go, with a space
 * beside them where they stood alone. A text with no pieces is untouched. Returns how many
 * pieces went or were replaced.
 */
export function joinSignPieces(blocks: Block[]): number {
  let n = 0;
  const fix = (text: string) =>
    text.replace(PIECE_RUN, (m: string, tail: string, at: number, all: string) => {
      const pieces = [...m.replace(/[  ]/g, "")];
      n += pieces.length;
      const kept = pieces.map((p) => WHOLE_SIGN[p] ?? "").join("");
      if (kept) return kept + tail;
      // Nothing left: one space stays between the words either side, and none is added.
      if (at === 0 || /\s/.test(all[at - 1] as string)) return "";
      const end = at + m.length >= all.length || /\s/.test(all[at + m.length] as string);
      return tail || (end ? "" : " ");
    });
  const walk = (v: unknown) => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.kind === "text" && typeof o.text === "string" && HAS_PIECE.test(o.text))
        o.text = fix(o.text);
      for (const [k, x] of Object.entries(o)) if (k !== "lines" && k !== "box") walk(x);
    }
  };
  walk(blocks);
  return n;
}

// W-1480: the font mapped a vowel or tone sign in pieces. The placeholder
// follows the complete mark, or separates two copies of the same Hebrew point.
const MARK_PIECE =
  /(?<!\S)([\p{Script=Devanagari}\p{Script=Thai}]+[ \u1680][\p{Script=Devanagari}\p{Script=Thai}]+[\u093e-\u094c\u0962\u0963\u0e31\u0e34-\u0e39\u0e47-\u0e4c])�(?=[\s\p{P}])/gu;

// W-1480: a final consonant may be missing. Require the preceding word and
// the complete word together elsewhere. Look ahead so overlapping pairs count.
function intactPairs(blocks: Block[]): Set<string> {
  const pairs = new Set<string>();
  const pair =
    /(?<!\S)(?=([\p{Script=Devanagari}\p{Script=Thai}]+ [\p{Script=Devanagari}\p{Script=Thai}]+)(?=[\s\p{P}]|$))/gu;
  for (const block of blocks) {
    for (const list of [...inlineLists(block), ...gridLists(block)]) {
      for (const m of asSpaces(inlineText(list)).matchAll(pair)) pairs.add(m[1] as string);
    }
  }
  // Both the shorter word and a form with one extra character occur. The
  // damaged text cannot distinguish them.
  for (const phrase of [...pairs]) pairs.delete(phrase.replace(/.$/u, ""));
  return pairs;
}

const POINT_PIECE = /(?<=((?=\p{M})\p{Script=Hebrew}))� \1(?=[א-ת])/gu;

/** W-1480: only after runs have been joined in reading order are the pieces together. */
export function repairMarkPieces(blocks: Block[]): Drop[] {
  const drops: Drop[] = [];
  let intact: Set<string> | undefined;
  for (const block of blocks) {
    let pageIndex = block.pageIndex;
    const record = (text: string) => {
      drops.push({ rule: "W-1480", kind: "mark-piece", pageIndex, text });
      return "";
    };
    for (const list of [...inlineLists(block), ...gridLists(block)]) {
      for (const [index, span] of list.entries()) {
        if (span.kind === "page") pageIndex = span.pageIndex;
        if (span.kind !== "text" || !span.text.includes("�")) continue;
        span.text = span.text
          .replace(MARK_PIECE, (raw, phrase: string, at: number) => {
            const previous = list[index - 1];
            if (at === 0 && previous && (previous.kind !== "text" || !/\s$/u.test(previous.text)))
              return raw;
            intact ??= intactPairs(blocks);
            if (!intact.has(asSpaces(phrase))) return raw;
            record("�");
            return phrase;
          })
          .replace(POINT_PIECE, record);
      }
    }
  }
  return drops;
}

/**
 * W-2361: an icon drawn as a letter of its own font, with a link to the web ("Ann Lee¹�," with the
 * link to the author's page): the file has no text for it, so the link's whole text is one U+FFFD.
 * It goes. A letter lost out of a longer link, or with the rest of its word after it, stays.
 * Returns how many went.
 */
export function dropLinkIcons(blocks: Block[]): number {
  let n = 0;
  const isIcon = (list: unknown[], i: number): boolean => {
    const at = list[i] as Partial<Extract<Inline, { kind: "text" }>> | undefined;
    if (at?.kind !== "text" || at.text?.trim() !== "\uFFFD") return false;
    if (!/^https?:/iu.test(at.href ?? "")) return false;
    const before = list[i - 1] as typeof at;
    const after = list[i + 1] as typeof at;
    if (before?.href === at.href || after?.href === at.href) return false;
    return !/^[\p{L}\p{M}\uFFFD]/u.test(`${at.text.trimStart().slice(1)}${after?.text ?? ""}`);
  };
  const walk = (v: unknown) => {
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) {
        if (isIcon(v, i)) {
          v.splice(i, 1);
          n++;
        } else walk(v[i]);
      }
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) if (k !== "lines" && k !== "box") walk(x);
    }
  };
  walk(blocks);
  return n;
}

const LONE_ORNAMENT = /(^|\s)�{1,3}(?=\s|$)/gu;
/** W-1861: U+FFFD beside a relation or operator sign, as a formula's lost sign stands. */
const FORMULA_ORNAMENT = /[=<>≤≥±∓×÷−+≈∼≡∈]\s?�|�\s?[=<>≤≥±∓×÷−+≈∼≡∈]/u;

/**
 * W-705 (WP-AI): a glyph with no Unicode that the text layer gave as U+FFFD, standing alone as a
 * word of at most three ("Contents �", "SECTION I �", a table cell's "46 �"), is a dingbat: it
 * goes, with the space before it, when its block has no other U+FFFD. A block whose U+FFFDs are
 * not all such lone words (a run of undecodable text, a letter lost inside a word) keeps them
 * all: those are text the reader should see is missing. A paragraph of nothing else becomes a
 * section break. Returns how many went.
 */
export function dropLoneOrnaments(blocks: Block[]): number {
  let n = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    const texts: Array<{ text: string }> = [];
    const strings: Array<[Record<string, unknown>, string]> = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) for (const x of v) walk(x);
      else if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        if (o.kind === "text" && typeof o.text === "string") texts.push(o as { text: string });
        for (const [k, x] of Object.entries(o)) {
          if (k === "lines" || k === "box") continue;
          if (k === "navLabel" && typeof x === "string") strings.push([o, k]);
          else walk(x);
        }
      }
    };
    walk(b);
    const all = texts.reduce((s, t) => s + (t.text.match(/�/gu)?.length ?? 0), 0);
    if (!all) continue;
    const lone = texts.reduce(
      (s, t) => s + [...t.text.matchAll(LONE_ORNAMENT)].reduce((a, m) => a + m[0].trim().length, 0),
      0,
    );
    if (lone !== all) continue;
    // W-1861: a lone one beside a relation or operator sign ("scales � = ��") is a sign of a
    // formula that could not be drawn (W-1783), not a dingbat: it stays
    if (texts.some((t) => FORMULA_ORNAMENT.test(t.text))) continue;
    const left = texts.map((t) => t.text.replace(LONE_ORNAMENT, ""));
    if (!left.join("").trim()) {
      // A paragraph of ornaments alone is a section break; any other block keeps them.
      if (b.kind !== "paragraph") continue;
      blocks[i] = { kind: "scene-break", id: b.id, pageIndex: b.pageIndex, box: b.box };
      n += lone;
      continue;
    }
    texts.forEach((t, k) => {
      t.text = left[k] as string;
    });
    for (const [o, k] of strings) o[k] = (o[k] as string).replace(LONE_ORNAMENT, "").trim();
    n += lone;
  }
  return n;
}
