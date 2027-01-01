// S13 Hyphenation (W-50…W-53), a whole-book pass after the cross-page joins (S12). S9 and S12
// leave a `{ kind: "join" }` marker at every line join that ends in a hyphen or a dash (see
// `Inline` in types.ts); this pass builds the book lexicon from the joined text and then decides
// each marker: join the word, keep the hyphen, or put the book's dash spacing.

import { HYPHEN_BOOK_WORD_EVIDENCE_MIN, HYPHEN_HALF_MIN_COUNT } from "../constants.ts";
import type { Block, Inline, Line } from "../types.ts";
import { inlineText } from "./s11-inline-styles.ts";
import { sameStyle, wordStyles } from "./s11-word-styles.ts";

export type JoinMarker = Extract<Inline, { kind: "join" }>;

const HYPHENS = new Set(["-", "‐", "­"]);
const SOFT_HYPHEN = "­";
const DASHES = new Set(["–", "—"]);
/** W-2395: a line that opens with a dash and a space after it. */
const SPACED_DASH_START = /^[–—]\s/;
/** W-52 step 4: common inflections tried after "ab". */
const INFLECTIONS = ["s", "es", "'s", "ed", "d", "ing", "er", "ly"];
/** Stands in for a join marker while the text is tokenised. */
const JOIN = "\uFFFF";

/**
 * W-40, W-50, W-53: the marker to put between two lines that S9 or S12 joins, or undefined for
 * an ordinary join (one space, which the caller adds). `endText` is L1's text and `startText`
 * L2's; the caller keeps L1's last character and puts no space either side of the marker.
 */
export function lineJoin(endText: string, startText: string): JoinMarker | undefined {
  const end = endText.trimEnd();
  const start = startText.trimStart();
  const last = end.at(-1) ?? "";
  if (DASHES.has(last) || end.endsWith("--") || DASHES.has(start[0] ?? "")) {
    return { kind: "join", mark: "dash" };
  }
  if (HYPHENS.has(last)) return { kind: "join", mark: "hyphen" };
  return undefined;
}

/** W-1934: whether the text ends in a web address or a DOI. */
export function endsInAddress(text: string): boolean {
  return /(?:https?:\/\/|www\.)\S*$|(?:^|[\s:([])10\.\d{4,9}\/\S*$/i.test(text);
}

/**
 * W-1934: whether the hyphen at an address's line end stands between two words of the book, which
 * does not write them as one: then it is the address's own ("favela-" / "protagoniza"). A break
 * inside a word leaves a half that is no word ("cerve-" / "ceria").
 */
function betweenWords(before: string, after: string, lexicon: Lexicon): boolean {
  const a = fold(before.split(/[-‐]/).at(-1) ?? "");
  const b = fold(after.split(/[-‐]/)[0] ?? "");
  return lexicon.words.has(a) && lexicon.words.has(b) && !lexicon.words.has(a + b);
}

// ---------------------------------------------------------------------------------------------
// The book lexicon (W-51)

export interface Lexicon {
  /** Whole word tokens, case-folded and NFC, excluding the halves of line-end hyphens. */
  words: Map<string, number>;
  /** Hyphenated compounds that occur mid-line. */
  compounds: Map<string, number>;
  /** Whole digit-bearing compounds for the local W-1200 comparison. */
  exactCompounds?: Map<string, number>;
  /** Mid-line dashes with a space on both sides, and with none (W-53). */
  dashes: { spaced: number; unspaced: number };
  /** W-707: words seen starting in lower case (folded), when counted. */
  lower?: Map<string, number>;
  /** W-1220: words the book writes mid-line with a hyphen and then a space ("wh- in situ"), with
   * the words that follow them there. */
  suspended?: Map<string, Set<string>>;
}

const fold = (s: string) => s.normalize("NFC").toLowerCase().replace(/’/g, "'");
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

/** Calls `visit` with every inline list in the blocks: paragraphs, headings, verse, lists… */
export function forEachInlines(blocks: Block[], visit: (inlines: Inline[]) => void): void {
  for (const b of blocks) {
    switch (b.kind) {
      case "paragraph":
        visit(b.content);
        break;
      case "note":
        visit(b.content);
        // W-700 (WP-AI): a note's further paragraphs carry join markers too.
        for (const more of b.more ?? []) visit(more);
        break;
      case "heading":
        if (b.label) visit(b.label);
        visit(b.content);
        break;
      case "verse":
        for (const row of b.rows) visit(row);
        break;
      case "list":
        visitList(b, visit);
        break;
      case "contents":
        for (const e of b.entries) visit(e.content);
        break;
      case "figure":
        if (b.caption) visit(b.caption);
        break;
      case "aside":
        forEachInlines(b.blocks, visit);
        break;
      default:
        break;
    }
  }
}

function visitList(list: Extract<Block, { kind: "list" }>, visit: (inlines: Inline[]) => void) {
  for (const item of list.items) {
    visit(item.content);
    if (item.children) visitList(item.children, visit);
  }
}

/** The text of an inline list with each join marker as `JOIN` and other inlines as nothing. */
function flatText(inlines: Inline[]): string {
  let s = "";
  for (const i of inlines) {
    if (i.kind === "text") s += i.text;
    else if (i.kind === "join") s += JOIN;
    else if (i.kind === "break") s += "\n";
  }
  return s;
}

const TOKEN = /[\p{L}\p{M}\p{N}'’\-‐\uFFFF]+/gu;

/** Count real spellings separately from W-51's spelling and dash heuristics. */
function countExactCompounds(inlines: Inline[], out: Map<string, number>): void {
  let text = "";
  let previous: TextInline | undefined;
  for (const inline of inlines) {
    if (inline.kind === "text") {
      if (previous && previous.href !== inline.href) text += " ";
      text += inline.text;
      previous = inline;
    } else if (inline.kind === "join") {
      text += JOIN;
    } else if (inline.kind !== "page") {
      text += " ";
      previous = undefined;
    }
  }
  for (const [match] of text.matchAll(TOKEN)) {
    if (match.includes(JOIN) || !/\p{Nd}/u.test(match)) continue;
    const token = match.replace(/^['\-‐]+|['\-‐]+$/g, "");
    if (/[-‐]/u.test(token)) bump(out, fold(token.replaceAll("‐", "-")));
  }
}

/** W-51: count whole tokens and mid-line compounds once per book, after S12. */
export function buildLexicon(blocks: Block[]): Lexicon {
  const words = new Map<string, number>();
  const compounds = new Map<string, number>();
  const exactCompounds = new Map<string, number>();
  const lower = new Map<string, number>();
  const suspended = new Map<string, Set<string>>();
  const dashes = { spaced: 0, unspaced: 0 };
  forEachInlines(blocks, (inlines) => {
    const text = flatText(inlines);
    if (/\p{Nd}/u.test(text) && /[-‐]/u.test(text)) countExactCompounds(inlines, exactCompounds);
    for (const m of text.matchAll(TOKEN)) {
      // The halves of a line-end-hyphenated word are not evidence for themselves (W-51).
      if (m[0].includes(JOIN)) continue;
      const raw = m[0].replace(/^['\-‐]+|['\-‐]+$/g, "");
      const token = fold(raw);
      if (!/\p{L}/u.test(token)) continue;
      const parts = token.split(/[-‐]+/).filter((p) => p !== "");
      if (parts.length > 1) bump(compounds, parts.join("-"));
      for (const p of parts) bump(words, p);
      for (const p of raw.split(/[-‐]+/)) if (/^\p{Ll}/u.test(p)) bump(lower, fold(p));
      // W-1220: a hyphen with a space after it and a word after that, mid-line.
      const end = (m.index ?? 0) + m[0].length;
      const follower = /\p{L}[-‐]$/u.test(m[0])
        ? /^[^\S\n]+([\p{L}\p{M}]+)/u.exec(text.slice(end, end + 64))
        : null;
      if (follower) {
        const seen = suspended.get(token) ?? new Set<string>();
        seen.add(fold(follower[1] as string));
        suspended.set(token, seen);
      }
    }
    // W-53: mid-line dash style. Em dashes (or "--") decide; en dashes only when there are none.
    countDashes(text, dashes);
  });
  return { words, compounds, exactCompounds, dashes, lower, suspended };
}

function countDashes(text: string, out: { spaced: number; unspaced: number }) {
  for (const m of text.matchAll(/(\S?)(\s?)(—|--)(\s?)(\S?)/gu)) {
    const [, before, s1, , s2, after] = m;
    if (!before || !after || before === JOIN || after === JOIN) continue;
    if (s1 && s2) out.spaced++;
    else if (!s1 && !s2) out.unspaced++;
  }
}

// ---------------------------------------------------------------------------------------------
// Deciding one line-end hyphen (W-52)

const UNHYPHENATED =
  /[\u0590-\u08FF\u0900-\u0DFF\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

export type HyphenStep =
  | "soft"
  | "capital-digit"
  | "compound"
  | "word"
  | "suspended"
  | "no-evidence";

export interface HyphenDecision {
  join: boolean;
  /** W-1220: the hyphen is kept with a space after it ("wh- pelas", "pre- and"). */
  spaced?: boolean;
  /** Which W-52 step decided. */
  step: HyphenStep;
}

/**
 * W-52 for the line-end word `before` + hyphen + `after`. `before` is the whole line-end token
 * without its hyphen ("single-channel", "conver"), `after` the next line's first token without
 * trailing punctuation ("sations", "to-Ambisonics").
 */
export function decideHyphen(
  before: string,
  after: string,
  lexicon: Lexicon,
  soft = false,
  /** W-52 "book that does not hyphenate": step 5 keeps every hyphen. */
  unhyphenated = false,
  /** W-52.2: the words stand in a line set in capitals, mostly a heading. */
  capitals = false,
): HyphenDecision {
  // 1. A soft hyphen is a typesetting break.
  if (soft) return { join: true, step: "soft" };
  const a = before.split(/[-‐]/).at(-1) ?? before;
  const b = after.split(/[-‐]/)[0] ?? after;
  // 2. "Anglo-Saxon", "COVID-19".
  // (Changed in language round) Indic, Arabic, Hebrew and CJK text is not hyphenated in print,
  // so a hyphen there is part of the text ("हाथी-घोड़ों").
  // In a line set in capitals the capital says nothing: the book's own words decide, or the hyphen
  // stays.
  if (capitals && /^\p{Lu}{2,}$/u.test(a) && /^\p{Lu}{2,}$/u.test(b)) {
    const joined = lexicon.words.get(fold(`${before}${b}`)) ?? 0;
    const apart = lexicon.compounds.get(fold(`${before}-${b}`)) ?? 0;
    if (joined > apart) return { join: true, step: "word" };
  }
  if (
    /^\p{Lu}/u.test(b) ||
    // W-2309: a Greek letter names a kind ("β-" / "mercaptoethanol")
    (/^\p{Script=Greek}$/u.test(a) && /^\p{Script=Latin}/u.test(b)) ||
    // A formula's letter ("pseudo-" / "𝑅²") is no part of a broken word.
    /^[\u{1D400}-\u{1D7FF}]/u.test(b) ||
    /\p{N}/u.test(a) ||
    /\p{N}/u.test(b) ||
    UNHYPHENATED.test(a.slice(-2)) ||
    UNHYPHENATED.test(b.slice(0, 2))
  ) {
    return { join: false, step: "capital-digit" };
  }
  const words = (w: string) => lexicon.words.get(fold(w)) ?? 0;
  const ab = `${before}${after.split(/[-‐]/)[0]}`;
  const abCount = words(ab);
  // 3. The book writes the compound mid-line more often than the joined word.
  const compound = fold(`${before}-${b}`);
  const fullCompound = fold(`${before}-${after}`);
  const compoundCount = Math.max(
    lexicon.compounds.get(compound) ?? 0,
    lexicon.compounds.get(fullCompound) ?? 0,
  );
  if (compoundCount > abCount) return { join: false, step: "compound" };
  // 4. The joined word, or an inflection of it, is a word of this book.
  if (abCount > 0 || INFLECTIONS.some((s) => words(ab + s) > 0)) {
    return { join: true, step: "word" };
  }
  // 5. No evidence: two frequent words stay a compound ("self-aware"), anything else joins.
  // W-707 (WP-AI): the second half must be a word the book writes in lower case: a noun the
  // book only capitalises ("Wirtschaft") is no compound's free half ("Welt-" / "wirtschaft").
  const lowerB = lexicon.lower ? (lexicon.lower.get(fold(b)) ?? 0) > 0 : true;
  const keep = words(a) >= HYPHEN_HALF_MIN_COUNT && words(b) >= HYPHEN_HALF_MIN_COUNT && lowerB;
  if (unhyphenated) return { join: false, step: "no-evidence" };
  // W-1220 (WP-BW): the book writes these very two words mid-line as "a- b" ("pre- and").
  const followers = [...(lexicon.suspended?.get(fold(before)) ?? [])];
  if (followers.includes(fold(b)) && words(b) >= HYPHEN_HALF_MIN_COUNT) {
    return { join: false, spaced: true, step: "suspended" };
  }
  if (keep && [...a].length >= 3) return { join: false, step: "no-evidence" };
  // W-1220 (WP-BW): where step 5 would join, the book writing "a-" mid-line with a space after
  // it, followed there by two or more different words it also writes elsewhere ("wh- in situ",
  // "wh- de sujeito"), makes it a prefix or a suspended compound: kept with its hyphen and the
  // space. A word broken and left mid-line ("com- bustors") is followed by the rest of itself,
  // seen nowhere else; a one-off "low- and high-" is too little to override step 5.
  if (followers.filter((f) => words(f) >= HYPHEN_HALF_MIN_COUNT).length >= HYPHEN_HALF_MIN_COUNT) {
    return { join: false, spaced: true, step: "suspended" };
  }
  return { join: true, step: "no-evidence" };
}

// ---------------------------------------------------------------------------------------------
// The pass

export interface HyphenationResult {
  joined: number;
  kept: number;
  /** Dash joins resolved (W-53). */
  dashes: number;
  /** How often each step fired, by rule id ("W-52.4": 812). */
  rules: Record<string, number>;
  /** Every in-scope line-end hyphen and what was decided, for reports and tests. */
  decisions: Array<{ before: string; after: string; join: boolean; step: HyphenStep }>;
  /** W-52: the book was set without word breaks (step 5 keeps every hyphen). */
  unhyphenated: boolean;
}

/**
 * S13: resolves every join marker in the blocks in place (W-50…W-53) and returns the counts.
 * Pass the lexicon to reuse one; by default it is built from these blocks.
 */
export function resolveHyphens(
  blocks: Block[],
  lexicon: Lexicon = buildLexicon(blocks),
  /** W-700: the body's own "does not hyphenate" verdict, for the notes decided after S15. */
  bookUnhyphenated?: boolean,
  /** W-2260: the lines of references that looked like notes. Like notes, they have no say in the
   * book's verdict, which is about its text. */
  listed: ReadonlySet<Line> = new Set(),
): HyphenationResult {
  const result: HyphenationResult = {
    joined: 0,
    kept: 0,
    dashes: 0,
    rules: {},
    decisions: [],
    unhyphenated: false,
  };
  const fire = (rule: string) => {
    result.rules[rule] = (result.rules[rule] ?? 0) + 1;
  };
  // W-53: the book's own dash style; unspaced unless spaced dashes are the majority.
  const spacedDashes = lexicon.dashes.spaced > lexicon.dashes.unspaced;
  const text = listed.size ? withoutLines(blocks, listed) : blocks;
  const unhyphenated =
    bookUnhyphenated ?? doesNotHyphenate(text, listed.size ? buildLexicon(text) : lexicon);
  result.unhyphenated = unhyphenated;
  if (unhyphenated && bookUnhyphenated === undefined) fire("W-52.no-hyphenation");
  const titles = new Map(
    blocks.flatMap((b) => (b.kind === "heading" ? [[b.content, b] as const] : [])),
  );
  forEachInlines(blocks, (inlines) => {
    let joins = 0;
    let capitals: boolean | undefined;
    for (let i = inlines.length - 1; i >= 0; i--) {
      const marker = inlines[i];
      if (marker?.kind !== "join") continue;
      joins++;
      inlines.splice(i, 1);
      const prev = textBefore(inlines, i);
      const next = textAfter(inlines, i);
      if (!prev) continue;
      const prevText = prev.text.trimEnd();
      prev.text = prevText;
      const nextText = next ? next.text.trimStart() : "";
      if (next) next.text = nextText;
      // W-1200: a hyphen set in a style of its own reads with the word before it.
      const endText = wordBefore(inlines, prev, prevText) + prevText;
      const last = endText.at(-1) ?? "";
      const charBefore = [...endText].at(-2) ?? "";
      const isDash =
        marker.mark === "dash" ||
        (HYPHENS.has(last) && (charBefore === "" || /\s/.test(charBefore)));
      if (isDash) {
        // W-53, also for a hyphen standing alone at a line end (a dash typed as "-").
        fire("W-53");
        result.dashes++;
        // A dash printed with a space before it keeps a space after it, whatever the book does; and
        // one that opens a line with a space after it has one before it (W-2395).
        const spacedHere =
          (/\s/.test(charBefore) && (HYPHENS.has(last) || DASHES.has(last))) ||
          SPACED_DASH_START.test(nextText);
        if ((spacedDashes || spacedHere) && nextText !== "") prev.text += " ";
        continue;
      }
      const words = hyphenWords(endText, nextText);
      // W-50 scope: a hyphen after a letter, before a letter. Anything else keeps its hyphen.
      if (!words) {
        // W-708 (WP-AI): the hyphen repeated at the next line's start ("bem-" / "-sucedida", the
        // Portuguese and Polish convention) is one hyphen.
        if (
          next &&
          HYPHENS.has(last) &&
          /[\p{L}\p{M}]/u.test(charBefore) &&
          HYPHENS.has(nextText[0] ?? "") &&
          /^\p{L}/u.test(nextText.slice(1))
        ) {
          next.text = nextText.slice(1);
          fire("W-708");
          continue;
        }
        fire("W-50");
        continue;
      }
      const { before, after } = words;
      capitals ??= !/\p{Ll}/u.test(inlineText(inlines));
      let decision = decideHyphen(
        before,
        after,
        lexicon,
        last === SOFT_HYPHEN,
        unhyphenated,
        capitals,
      );
      if (
        decision.join &&
        last !== SOFT_HYPHEN &&
        next &&
        hasSubscriptCompound(inlines, prev, next, prevText, after, lexicon)
      ) {
        decision = { join: false, step: "compound" };
      }
      if (
        decision.join &&
        decision.step === "no-evidence" &&
        endsInAddress(endText) &&
        betweenWords(before, after, lexicon)
      ) {
        fire("W-1934");
        result.kept++;
        continue;
      }
      fire(decision.step === "suspended" ? "W-1220" : `W-52.${stepNumber[decision.step]}`);
      result.decisions.push({ before, after, ...decision });
      if (decision.join) {
        prev.text = prevText.slice(0, -1);
        result.joined++;
        // The menu's name for a heading was read off its lines, before this pass.
        const title = capitals && titles.get(inlines);
        if (title)
          title.navLabel = title.navLabel.replace(`${before}${last}${after}`, `${before}${after}`);
      } else {
        if (decision.spaced && nextText !== "") prev.text += " ";
        result.kept++;
      }
    }
    // A join can leave empty text inlines behind.
    for (let i = inlines.length - 1; i >= 0; i--) {
      const x = inlines[i];
      if (x?.kind === "text" && x.text === "" && !x.href) inlines.splice(i, 1);
    }
    // W-60 (changed in WP-F): a word joined across the line end takes one style, and the
    // pieces on either side of a join merge when their styles match.
    if (joins) inlines.splice(0, inlines.length, ...mergeTexts(wordStyles(inlines)));
  });
  return result;
}

/** Neighbouring text inlines with the same style and link become one. */
function mergeTexts(inlines: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const x of inlines) {
    const last = out.at(-1);
    if (
      x.kind === "text" &&
      last?.kind === "text" &&
      last.href === x.href &&
      sameStyle(last.style, x.style)
    ) {
      out[out.length - 1] = { ...last, text: last.text + x.text };
    } else out.push(x);
  }
  return out;
}

/** W-50: the two halves of an in-scope line-end hyphen, or undefined when out of scope. */
function hyphenWords(
  prevText: string,
  nextText: string,
): { before: string; after: string } | undefined {
  const last = prevText.at(-1) ?? "";
  const charBefore = [...prevText].at(-2) ?? "";
  if (!HYPHENS.has(last) || !/[\p{L}\p{M}]/u.test(charBefore) || !/^\p{L}/u.test(nextText)) {
    return undefined;
  }
  const before = (/[\p{L}\p{M}\p{N}'’\-‐]+$/u.exec(prevText.slice(0, -1))?.[0] ?? "").replace(
    /^['’\-‐]+/,
    "",
  );
  const after = (/^[\p{L}\p{M}\p{N}'’\-‐]+/u.exec(nextText)?.[0] ?? "").replace(/['’\-‐]+$/, "");
  return { before, after };
}

/** The blocks, and the items of the lists in them, that are not made of these lines alone. */
function withoutLines(blocks: Block[], lines: ReadonlySet<Line>): Block[] {
  const kept = (own?: Line[]) => !own?.length || own.some((l) => !lines.has(l));
  return blocks
    .filter((b) => kept(b.lines))
    .map((b) => (b.kind === "list" ? { ...b, items: b.items.filter((i) => kept(i.lines)) } : b));
}

/**
 * W-52 "book that does not hyphenate": of the line-end hyphens that reach steps 3–5, fewer than
 * HYPHEN_BOOK_WORD_EVIDENCE_MIN are joined by word evidence (step 4). Needs at least 10.
 */
function doesNotHyphenate(blocks: Block[], lexicon: Lexicon): boolean {
  let reached = 0;
  let byWord = 0;
  forEachInlines(blocks, (inlines) => {
    inlines.forEach((marker, i) => {
      if (marker.kind !== "join" || marker.mark !== "hyphen") return;
      const prevInline = textBefore(inlines, i);
      const prevText = prevInline?.text.trimEnd() ?? "";
      const prev = prevInline ? wordBefore(inlines, prevInline, prevText) + prevText : "";
      const next = textAfter(inlines, i + 1)?.text.trimStart() ?? "";
      const last = prev.at(-1) ?? "";
      if (last === SOFT_HYPHEN) return;
      const charBefore = [...prev].at(-2) ?? "";
      if (charBefore === "" || /\s/.test(charBefore)) return; // a dash (W-53)
      const words = hyphenWords(prev, next);
      if (!words) return;
      const d = decideHyphen(words.before, words.after, lexicon);
      if (d.step === "capital-digit") return;
      reached++;
      if (d.step === "word") byWord++;
    });
  });
  return reached >= 10 && byWord < HYPHEN_BOOK_WORD_EVIDENCE_MIN * reached;
}

/**
 * W-1200: when a line-end hyphen is the whole of its text inline (set in another style than the
 * word it breaks: an italic word with an upright hyphen), the text of the inline before it, so
 * that the hyphen is read after its word and not as a dash standing alone. Raised text (a
 * charge's minus, a note's marker) and code are never read this way.
 */
function wordBefore(inlines: Inline[], prev: TextInline, prevText: string): string {
  const index = inlines.indexOf(prev);
  if ([...prevText].length !== 1 || !HYPHENS.has(prevText) || raised(prev)) return "";
  const before = textBefore(inlines, index);
  return before && !raised(before) && !before.style?.mono ? before.text : "";
}

/** W-1200: exact compound evidence can keep this break without entering the book's vote. */
function hasSubscriptCompound(
  inlines: Inline[],
  prev: TextInline,
  next: TextInline,
  prevText: string,
  after: string,
  lexicon: Lexicon,
): boolean {
  if (
    !/^[-‐][\p{L}\p{M}\p{N}\-‐]+$/u.test(prevText) ||
    raised(prev) ||
    raised(next) ||
    prev.style?.mono ||
    next.style?.mono ||
    prev.href !== next.href
  )
    return false;

  // A style boundary inside the right half can leave W-50 with only part of the token.
  const continuation =
    next.text.slice(after.length) || textAfter(inlines, inlines.indexOf(next) + 1)?.text || "";
  if (/^[\p{L}\p{M}\p{N}'’\-‐]/u.test(continuation)) return false;

  const index = inlines.indexOf(prev);
  const prior = inlines[index - 1];
  if (prior?.kind !== "text" || !prior.style?.sub || !/^\p{Nd}+$/u.test(prior.text)) return false;

  let prefix = "";
  for (let k = index - 1; k >= 0; k--) {
    const x = inlines[k];
    if (x?.kind !== "text") break;
    if (x.href !== prev.href || x.style?.mono || x.style?.sup) return false;
    if (x.style?.sub && !/^\p{Nd}+$/u.test(x.text)) return false;
    const suffix = /[\p{L}\p{M}\p{N}'’\-‐]+$/u.exec(x.text)?.[0] ?? "";
    prefix = suffix + prefix;
    if (suffix !== x.text) break;
  }
  if (!/^\p{L}/u.test(prefix)) return false;

  const stem = fold((prefix + prevText.slice(0, -1)).replaceAll("‐", "-"));
  const tail = fold(after.replaceAll("‐", "-"));
  const apart = lexicon.exactCompounds?.get(`${stem}-${tail}`) ?? 0;
  // The suffix starts with a hyphen, so both spellings still contain at least one hyphen.
  const together = lexicon.exactCompounds?.get(stem + tail) ?? 0;
  return apart > together;
}

const raised = (x: TextInline) => !!x.style?.sup || !!x.style?.sub;

const stepNumber: Record<Exclude<HyphenStep, "suspended">, number> = {
  soft: 1,
  "capital-digit": 2,
  compound: 3,
  word: 4,
  "no-evidence": 5,
};

type TextInline = Extract<Inline, { kind: "text" }>;

/** The text inline that ends before position `i`, skipping page markers (W-104). */
function textBefore(inlines: Inline[], i: number): TextInline | undefined {
  for (let k = i - 1; k >= 0; k--) {
    const x = inlines[k];
    if (x?.kind === "text") {
      if (x.text === "") continue;
      return x;
    }
    if (x?.kind !== "page") return undefined;
  }
  return undefined;
}

function textAfter(inlines: Inline[], i: number): TextInline | undefined {
  for (let k = i; k < inlines.length; k++) {
    const x = inlines[k];
    if (x?.kind === "text") {
      if (x.text === "") continue;
      return x;
    }
    if (x?.kind !== "page") return undefined;
  }
  return undefined;
}
