// Checks that need no answer key. Each takes a parsed EPUB (and, for some, facts read from the
// PDF or the converter's own float decisions) and returns findings; an empty list means the
// check passed. Usable on html-to-epub output too: the PDF-side checks are simply not run
// without a PDF.

import { HEADING_MAX_WORDS } from "../../src/constants.ts";
import { junkEntryTitle } from "../../src/stages/s14-headings.ts";
import {
  BLOCK_TAGS,
  type Book,
  type Doc,
  flatten,
  headingLevel,
  headings,
  isExternal,
  key,
  type NavEntry,
  norm,
  orderOf,
  resolveHref,
  target,
} from "./epub.ts";
import type { PdfFacts, PdfLine, PdfPage } from "./pdf.ts";
import { ancestors, type El, findAll, local, type Node, textOf } from "./xml.ts";

export interface Finding {
  where: string;
  detail: string;
  /** How many occurrences this finding stands for (text conservation counts words). */
  count?: number;
}

export type CheckName =
  | "link-text"
  | "link-targets"
  | "text-missing"
  | "text-extra"
  | "content-lost"
  | "drop-suspicious"
  | "bleed"
  | "display-text"
  | "word-order"
  | "style-mid-word"
  | "replaced-glyph"
  | "centred"
  | "page-list"
  | "contents-order"
  | "spine-order"
  | "nav-on-heading"
  | "nav-nesting"
  | "heading-skips"
  | "headings-in-nav"
  | "printed-contents"
  | "landmarks"
  | "bookmarks"
  | "script"
  | "script-form"
  | "broken-text"
  | "blank-image";

const isBlock = (e: El) => BLOCK_TAGS.has(local(e.tag));
const blockOf = (e: El) => ancestors(e).find(isBlock);
const where = (book: Book, e: El) => {
  const d = book.docOf.get(e);
  const id = e.attrs.id ?? ancestors(e).find((a) => a.attrs.id)?.attrs.id;
  return `${d?.path ?? "?"}${id ? `#${id}` : ""}`;
};
const bodyDocs = (book: Book) => book.docs.filter((d) => d.path !== book.navPath);
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);

// ---------------------------------------------------------------------------------------------
// Links

const ALNUM = /[\p{L}\p{N}]/u;
/** A letter or digit of a script written with spaces (a link may start anywhere in CJK text). */
const WORDCHAR =
  /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}]$/u;
const OPEN = "([{";
const CLOSE = ")]}";

/** A piece of a block's text, and the link it is in (if any). */
interface Piece {
  text: string;
  link?: El;
  /** Inside sup/sub or a note reference: a marker, its own token. */
  marker: boolean;
}

/** A block's text in pieces; a `sup`/`sub` or block edge counts as a word break. */
function pieces(block: El): Piece[] {
  const out: Piece[] = [];
  const visit = (n: Node, link: El | undefined, marker: boolean) => {
    if (typeof n === "string") {
      out.push({ text: n, link, marker });
      return;
    }
    const tag = local(n.tag);
    if (tag === "br") {
      out.push({ text: " ", link, marker });
      return;
    }
    if (n !== block && isBlock(n)) {
      out.push({ text: " ", marker: false });
      for (const c of n.children) visit(c, undefined, false);
      out.push({ text: " ", marker: false });
      return;
    }
    const isLink = tag === "a" && n.attrs.href !== undefined;
    const sup = tag === "sup" || tag === "sub";
    const noteref = isLink && /noteref/.test(`${n.attrs["epub:type"] ?? ""} ${n.attrs.role ?? ""}`);
    if (sup) out.push({ text: " ", link, marker });
    for (const c of n.children) visit(c, isLink ? n : link, marker || sup || noteref);
    if (sup) out.push({ text: " ", link, marker });
  };
  visit(block, undefined, false);
  return out;
}

const balanced = (t: string) => {
  let depth = 0;
  for (const c of t) {
    if (OPEN.includes(c)) depth++;
    else if (CLOSE.includes(c)) {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
};

/**
 * Each link's text is one whole reference: it never splits a word or a number, its brackets
 * balance, and it does not start or end with stray punctuation. Neighbouring links with the
 * same href and only formatting or spaces between them count as one (the writer opens a new
 * `<a>` inside each `<i>` or `<b>`).
 */
export function checkLinkText(book: Book): Finding[] {
  const out: Finding[] = [];
  for (const d of bodyDocs(book)) {
    // Outermost blocks holding links, each looked at once.
    const blocks = new Set<El>();
    for (const a of findAll(d.body, (e) => local(e.tag) === "a" && !!e.attrs.href)) {
      const b = blockOf(a);
      if (b) blocks.add(b);
    }
    for (const block of blocks) {
      const ps = pieces(block).filter((p) => p.text);
      // Groups of pieces under links with one href.
      let i = 0;
      while (i < ps.length) {
        const p = ps[i] as Piece;
        if (!p.link) {
          i++;
          continue;
        }
        const href = p.link.attrs.href;
        let j = i + 1;
        let k = j;
        while (k < ps.length) {
          const q = ps[k] as Piece;
          if (q.link?.attrs.href === href) j = k + 1;
          else if (q.link || q.text.trim()) break;
          k++;
        }
        const group = ps.slice(i, j);
        const links = [...new Set(group.map((g) => g.link).filter((l): l is El => !!l))];
        const text = group.map((g) => g.text).join("");
        const before = ps
          .slice(0, i)
          .map((g) => g.text)
          .join("");
        const after = ps
          .slice(j)
          .map((g) => g.text)
          .join("");
        i = j;
        const t = text.trim();
        const first = links[0] as El;
        if (
          !t &&
          links.some(
            (l) => findAll(l, (e) => ["img", "svg", "image"].includes(local(e.tag))).length,
          )
        )
          continue;
        const marker = group.every((g) => g.marker || !g.text.trim());
        const prev = before.slice(-1);
        const next = after.slice(0, 1);
        const reasons: string[] = [];
        // A footnote's symbol ("*", "†") is a whole link (changed in check round).
        if (!ALNUM.test(t)) {
          if (!/^[*†‡§¶‖#]+$/u.test(t)) reasons.push("no letter or digit");
        } else {
          if (
            !marker &&
            WORDCHAR.test(prev) &&
            WORDCHAR.test(t[0] as string) &&
            !/\s/.test(text[0] ?? "")
          )
            reasons.push("starts inside a word");
          if (
            !marker &&
            WORDCHAR.test(next) &&
            WORDCHAR.test(t.slice(-1)) &&
            !/\s/.test(text.slice(-1))
          )
            reasons.push("ends inside a word");
          if (!balanced(t)) reasons.push("unbalanced brackets");
          if (/^[,.;:]/.test(t)) reasons.push("starts with punctuation");
          if (/[,;:]$/.test(t) || (/\.$/.test(t) && !/(\bal|\b\p{L}{1,3}|\d)\.$/u.test(t)))
            reasons.push("ends with punctuation");
        }
        if (reasons.length)
          out.push({
            where: where(book, first),
            detail: `${reasons.join(", ")}: …${before.slice(-12)}[${text}]${after.slice(0, 12)}… → ${href}`,
          });
      }
    }
  }
  return out;
}

/** Every internal link, note reference and nav entry lands on a file and id that exist. */
export function checkLinkTargets(book: Book): Finding[] {
  const out: Finding[] = [];
  const docs = book.navPath
    ? [
        ...book.docs.filter((d) => d.path !== book.navPath),
        ...book.docs.filter((d) => d.path === book.navPath),
      ]
    : book.docs;
  const seen = new Set<string>();
  const check = (from: string, href: string, w: string) => {
    if (!href || isExternal(href)) return;
    const r = resolveHref(from, href);
    const k = `${w}→${href}`;
    if (seen.has(k)) return;
    seen.add(k);
    if (!book.files.has(r.path)) out.push({ where: w, detail: `no file: ${href}` });
    else if (r.fragment && !book.ids.has(`${r.path}#${r.fragment}`))
      out.push({ where: w, detail: `no id: ${href}` });
  };
  for (const d of docs) {
    for (const a of findAll(d.root, (e) => local(e.tag) === "a" && e.attrs.href !== undefined))
      check(d.path, a.attrs.href ?? "", where(book, a));
  }
  if (book.navPath && !book.docs.some((d) => d.path === book.navPath)) {
    for (const e of [...flatten(book.toc), ...book.pageList, ...book.landmarks])
      check(book.navPath, e.href, `nav: ${e.label}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Text conservation

/** Scripts written without spaces: every character is its own token. */
const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;

/**
 * Scripts whose letters are shaped (joined, reordered, stacked into conjuncts): a PDF's text
 * layer gives their glyphs back in an order and grouping of its own, with marks split off or
 * moved and spaces where the glyphs part. Compared letter by letter, without marks, joiners
 * and the tatweel (changed in check round).
 */
const SHAPED =
  /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]/u;
/** One letter, several code points across Arabic and Persian fonts (yeh, kaf, heh). */
const FOLD: Record<string, string> = {
  "\u06CC": "\u064A",
  "\u0649": "\u064A",
  "\u06A9": "\u0643",
  "\u06C1": "\u0647",
  "\u06D5": "\u0647",
  // CJK Radicals Supplement characters that fonts map a shared ideograph glyph to (Unicode's
  // EquivalentUnifiedIdeograph; NFKC covers only two of the block).
  ...Object.fromEntries(
    Array.from(
      "\u2EA0民\u2EA3灬\u2EAA疋\u2EB2罒\u2EC3覀\u2EC4西\u2EC5见\u2EC6角\u2ECD辶\u2ECF阝\u2ED1長\u2ED3长\u2ED4门\u2ED8青\u2ED9韦\u2EDA页\u2EDB风\u2EDC飞\u2EDD食\u2EE2马\u2EE3骨\u2EE4鬼\u2EE5鱼\u2EE6鸟\u2EE8麦\u2EE9黄\u2EEC齐\u2EEE齿\u2EF0龙".match(
        /../gu,
      ) ?? [],
      (p) => [...p],
    ),
  ),
};

/** Spacing accents a PDF draws as glyphs of their own beside the letter ("Fern´andez"). */
const LOOSE_ACCENT = /[\u00B4\u02DC\u02C6\u00A8\u0060\u02C7\u02D8\u00AF\u02D9\u02DA]/gu;

export function tokens(text: string): string[] {
  const out: string[] = [];
  // (Changed in check round) letters are compared without their Latin diacritics: a PDF that
  // draws "´" beside "a" and an EPUB that writes "á" (or "𝑩̃" for B and "˜") say the same.
  // WP-K: the Arabic tatweel (U+0640) stretches a justified line; it is no letter.
  const plain = text
    .replace(LOOSE_ACCENT, "")
    .replace(/\u0640/gu, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036F]/gu, "")
    .normalize("NFKC");
  for (const raw of plain.split(/\s+/)) {
    let word = "";
    for (const c of raw) {
      if (SHAPED.test(c) || /[\u200C\u200D]/u.test(c)) {
        if (word) out.push(word);
        word = "";
        if (/\p{L}|\p{N}/u.test(c) && c !== "\u0640") out.push(FOLD[c] ?? c);
      } else if (!word && /\p{M}/u.test(c)) {
      } else if (NO_SPACES.test(c)) {
        if (word) out.push(word);
        word = "";
        out.push(FOLD[c] ?? c);
      } else if (/[\p{L}\p{N}\p{M}]/u.test(c)) word += c.toLowerCase();
      else {
        // Punctuation separates words: "well-known", "1273–1282", URLs.
        if (word) out.push(word);
        word = "";
      }
    }
    if (word) out.push(word);
  }
  return out;
}

export interface FloatBox {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

const PAGE_NO = /^(page\s*)?(\d{1,4}|[ivxlcdm]{1,7})(\s*(of|\/)\s*\d{1,4})?$/i;

/**
 * Running heads and page numbers by the PDF alone: a line in the top or bottom 9% of the page
 * that is a page number, or whose text (digits aside) comes back in that band on 3+ pages.
 * (Changed in check round) a head of the form "Book title — chapter" counts by its part before
 * the dash, which is the same on every page; its chapter part is furniture too when it comes
 * back on another page, and otherwise is kept as words (a title the reader set level with the
 * head, "— Frankenstein;"), in `kept`.
 * (Changed in WP-B) so is a line of four words or more whose text (digits aside) comes back
 * on at least half the pages (3+) at the same height (within 3 pt), in the top or bottom 15%:
 * a repeated notice set just above the bottom band ("… Author manuscript; available in PMC …",
 * a journal's disclaimer), which the converter drops as furniture too. A note repeated on
 * many pages at different heights stays text.
 * (Changed in WP-AV) half the pages of one side (odd or even) is enough: a paper's long title
 * set as the head of every odd page only, below the 9% band, came back on 30 of 62 pages.
 */
export function furnitureLines(
  pdf: PdfFacts,
  kept: Map<PdfLine, string> = new Map(),
): Set<PdfLine> {
  const band = (p: PdfPage, l: PdfLine) => l.y < 0.09 * p.height || l.y > 0.91 * p.height;
  const split = (l: PdfLine) => {
    const t = l.text.replace(/\d+/g, "#");
    const m = /\s[—–|·]\s?/u.exec(t);
    const head = m ? t.slice(0, m.index) : t;
    return m && head.trim().split(/\s+/).length >= 2
      ? { head: key(head), tail: key(t.slice(m.index + m[0].length)) }
      : undefined;
  };
  const shape = (l: PdfLine) => split(l)?.head ?? key(l.text.replace(/\d+/g, "#"));
  const pagesOf = new Map<string, Set<number>>();
  const tails = new Map<string, Set<number>>();
  const note = (m: Map<string, Set<number>>, s: string, i: number) => {
    let set = m.get(s);
    if (!set) {
      set = new Set();
      m.set(s, set);
    }
    set.add(i);
  };
  for (const p of pdf.pages)
    for (const l of p.lines) {
      if (!band(p, l)) continue;
      const s = shape(l);
      if (s) note(pagesOf, s, p.index);
      const tail = split(l)?.tail;
      if (tail) note(tails, tail, p.index);
    }
  const notice = (l: PdfLine) => `${Math.round(l.y / 3)} ${key(l.text.replace(/\d+/g, "#"))}`;
  const outer = (p: PdfPage, l: PdfLine) => l.y < 0.15 * p.height || l.y > 0.85 * p.height;
  const everywhere = new Map<string, Set<number>>();
  for (const p of pdf.pages)
    for (const l of p.lines)
      if (l.text.trim().split(/\s+/).length >= 4) note(everywhere, notice(l), p.index);
  // (Changed in WP-AV) or on half the pages of one side, odd or even: a long running head that
  // alternates with another (a paper's title over every odd page, the author over every even).
  const sidePages = [0, 1].map((k) => pdf.pages.filter((p) => p.index % 2 === k).length);
  const repeated = (p: PdfPage, l: PdfLine) => {
    const on = everywhere.get(notice(l)) ?? new Set<number>();
    if (on.size >= 3 && on.size >= 0.5 * pdf.pages.length) return true;
    const side = [...on].filter((i) => i % 2 === p.index % 2).length;
    return side >= 3 && side >= 0.5 * (sidePages[p.index % 2] ?? 0);
  };
  const out = new Set<PdfLine>();
  for (const p of pdf.pages) for (const l of marginNumbers(p)) out.add(l);
  for (const p of pdf.pages)
    for (const l of p.lines) {
      if (!band(p, l)) {
        if (outer(p, l) && l.text.trim().split(/\s+/).length >= 4 && repeated(p, l)) out.add(l);
        continue;
      }
      if (!PAGE_NO.test(l.text.trim()) && (pagesOf.get(shape(l))?.size ?? 0) < 3) continue;
      out.add(l);
      const tail = split(l)?.tail;
      if (tail && (tails.get(tail)?.size ?? 0) < 2) {
        const m = /\s[—–|·]\s?/u.exec(l.text);
        if (m) kept.set(l, l.text.slice(m.index + m[0].length));
      }
    }
  return out;
}

/**
 * (WP-R) A page's margin line numbers: whole numbers standing clear of the text block, left or
 * right, five or more down one side, each 1 to 10 above the one before (a manuscript's numbered
 * lines). They are page furniture, as the converter's W-160 takes them; text-missing does not
 * ask for them.
 */
function marginNumbers(p: PdfPage): PdfLine[] {
  const text = p.lines.filter((l) => l.text.trim().split(/\s+/).length >= 3);
  if (text.length < 5) return [];
  const at = (xs: number[], q: number) =>
    xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] ?? 0;
  const left = at(
    text.map((l) => l.x),
    0.05,
  );
  const right = at(
    text.map((l) => l.right),
    0.95,
  );
  const out: PdfLine[] = [];
  for (const side of ["left", "right"] as const) {
    const run = p.lines
      .filter(
        (l) =>
          /^\d{1,5}$/.test(l.text.trim()) &&
          (side === "left" ? l.right < left - 0.3 * l.size : l.x > right + 0.3 * l.size),
      )
      .sort((a, b) => a.y - b.y);
    if (run.length < 5) continue;
    const rises = run.every((l, i) => {
      const prev = run[i - 1];
      const d = prev ? Number(l.text) - Number(prev.text) : 1;
      return d > 0 && d <= 10;
    });
    if (rises) out.push(...run);
  }
  return out;
}

const inside = (l: PdfLine, f: FloatBox) => {
  const cx = (l.x + l.right) / 2;
  const cy = l.y + 0.4 * l.size;
  return cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height;
};

/**
 * WP-K: for content-lost, a line is inside a float when its middle height is and at least half
 * its width is: a display equation's subscript row runs on to its printed number, outside the
 * crop, and its middle falls outside the picture that shows it.
 */
const mostlyInside = (l: PdfLine, f: FloatBox) => {
  const cy = l.y + 0.4 * l.size;
  const over = Math.min(l.right, f.x + f.width) - Math.max(l.x, f.x);
  return cy >= f.y && cy <= f.y + f.height && over >= 0.5 * Math.max(1, l.right - l.x);
};

/**
 * (WP-B) A line of 8+ characters drawn again over an earlier one with the same text (a caption printed two or
 * three times a few points apart, a fake-bold copy): the page shows it once, and so does the
 * converter, so it counts once.
 */
function overprinted(lines: PdfLine[]): Set<PdfLine> {
  const out = new Set<PdfLine>();
  const seen = new Map<string, PdfLine[]>();
  for (const l of lines) {
    // A short piece (a bracket or bar built of stacked glyphs) is not an overprint.
    if (l.text.replace(/\s/g, "").length < 8) continue;
    const same = seen.get(l.text);
    if (!same) {
      seen.set(l.text, [l]);
      continue;
    }
    const over = same.some((o) => {
      if (Math.abs(o.y - l.y) >= Math.max(o.size, l.size)) return false;
      const x = Math.min(o.right, l.right) - Math.max(o.x, l.x);
      return x > 0.5 * Math.min(o.right - o.x, l.right - l.x);
    });
    if (over) out.add(l);
    else same.push(l);
  }
  return out;
}

/** Each page's lines apart from furniture, overprints and text inside floats. */
function proseLines(
  pdf: PdfFacts,
  floats: FloatBox[] = [],
  artifacts = true,
  furnitureToo = false,
): PdfLine[][] {
  const kept = new Map<PdfLine, string>();
  // WP-K: checkLost asks for furniture too (the drop ledger accounts for it).
  const furniture = furnitureToo ? new Set<PdfLine>() : furnitureLines(pdf, kept);
  return pdf.pages.map((p) => {
    const fl = floats.filter((f) => f.pageIndex === p.index);
    const twice = overprinted(p.lines);
    return p.lines
      .filter((l) => !twice.has(l) && (artifacts || !l.artifact))
      .filter(
        (l) =>
          (!furniture.has(l) || kept.has(l)) &&
          !fl.some((f) => (furnitureToo ? mostlyInside(l, f) : inside(l, f))),
      )
      .map((l) => (kept.has(l) ? { ...l, text: kept.get(l) ?? "" } : l));
  });
}

/** The PDF's words, apart from furniture and text inside floats; a hyphen at a line end joins. */
export function pdfWords(
  pdf: PdfFacts,
  floats: FloatBox[] = [],
  artifacts = true,
  furniture = true,
  breaks?: Map<string, Set<number>>,
): string[] {
  const out: string[] = [];
  for (const lines of proseLines(pdf, floats, artifacts, !furniture)) {
    let carry = "";
    lines.forEach((l, i) => {
      const words = l.text.split(/\s+/).filter(Boolean);
      if (carry && words.length) {
        // WP-K2: where the PDF breaks a word at a line-end hyphen, for the compound test.
        const a = tokens(carry).pop();
        const b = tokens(words[0] as string)[0];
        if (breaks && a && b) {
          const at = breaks.get(a + b) ?? new Set<number>();
          breaks.set(a + b, at.add([...a].length));
        }
        words[0] = carry + (words[0] as string);
      }
      carry = "";
      const last = words[words.length - 1] ?? "";
      const nextFirst = lines[i + 1]?.text.trim()[0] ?? "";
      if (/\p{L}[-­]$/u.test(last) && /\p{Ll}/u.test(nextFirst)) {
        carry = last.slice(0, -1);
        words.pop();
      }
      // MathType fonts map "(" and ")" to "ð" and "þ" around equation numbers ("ð10þ").
      out.push(...tokens(words.join(" ").replace(/[ðÐ](\d+[a-z]?)[þÞ]/gu, "($1)")));
    });
    if (carry) out.push(...tokens(carry));
  }
  return out;
}

/** Text with a word break at every block, line break, `sup` and `sub` edge. */
function spacedText(n: Node): string {
  if (typeof n === "string") return n;
  const tag = local(n.tag);
  if (tag === "br") return " ";
  const inner = n.children.map((c) => spacedText(c)).join("");
  return tag === "sup" || tag === "sub" || isBlock(n) ? ` ${inner} ` : inner;
}

export function epubWords(book: Book): string[] {
  // The converter's own "Notes" heading over the notes file is not the PDF's text; nor is a
  // table's header label repeated in each row block after the first (W-135).
  const notes = (n: Node): Node =>
    typeof n === "string" ||
    n.attrs.id === "notes" ||
    /(^|\s)narrow-repeat(\s|$)/.test(n.attrs.class ?? "")
      ? typeof n === "string"
        ? n
        : { ...n, children: [] }
      : { ...n, children: n.children.map(notes) };
  return bodyDocs(book).flatMap((d) => tokens(spacedText(notes(d.body))));
}

const counts = (words: string[]) => {
  const m = new Map<string, number>();
  for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
};

const SCRIPTS = ["Latin", "Han", "Arabic", "Devanagari", "Hebrew", "Cyrillic", "Greek"].map(
  (x) => [x, new RegExp(`\\p{Script=${x}}`, "u")] as const,
);

/** The main script of some words: the Unicode script most of their letters are in. */
function mainScript(words: string[]): string {
  const n = new Map<string, number>();
  for (const w of words)
    for (const c of w) {
      const s = SCRIPTS.find(([, re]) => re.test(c))?.[0];
      if (s) n.set(s, (n.get(s) ?? 0) + 1);
    }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/**
 * (Changed in check round.) Whether the PDF's text layer cannot be the reference, and why. A
 * converter that repairs a broken layer (W-121: glyphs mapped to control codes, a legacy font
 * encoding Devanagari as Latin letters, CID glyphs with no Unicode) is right to disagree with
 * it, so comparing words would only count the repair. Then the text is not compared.
 */
export function unreadableLayer(pdf: PdfFacts, pw: string[], ew: string[]): string | undefined {
  let chars = 0;
  let broken = 0;
  for (const p of pdf.pages)
    for (const l of p.lines)
      for (const c of l.text) {
        chars++;
        const code = c.codePointAt(0) ?? 32;
        if (code <= 8 || (code >= 14 && code <= 31) || code === 0xfffd) broken++;
      }
  if (ew.length >= 200 && pw.length < 0.05 * ew.length)
    return "the PDF's text layer has (almost) no text: its glyphs carry no Unicode";
  if (chars && broken / chars > 0.005)
    return `the PDF's text layer maps ${((100 * broken) / chars).toFixed(1)}% of its glyphs to control codes`;
  const ps = mainScript(pw);
  const es = mainScript(ew);
  if (ps && es && ps !== es)
    return `the PDF's text layer is in ${ps} letters, the book in ${es} (a legacy font encoding)`;
  return undefined;
}

/**
 * Every word of the PDF appears in the EPUB as many times as in the PDF. Returns the words
 * missing from the EPUB and the words the EPUB has that the PDF doesn't (or has fewer of).
 */
export function checkText(
  book: Book,
  pdf: PdfFacts,
  floats: FloatBox[] = [],
  hidden: string[] = [],
): { missing: Finding[]; extra: Finding[]; pdfWords: number; skipped?: string } {
  // (Changed in WP-F3) text the PDF marks as /Artifact (a letterhead, page furniture) is not
  // asked for: the producer says it is not the document's content. It still counts as the
  // PDF's text when text-extra asks whether the EPUB's words are anywhere in the PDF.
  const pwAll = pdfWords(pdf, floats);
  const pw = pdfWords(pdf, floats, false);
  const ew = epubWords(book);
  const skipped = unreadableLayer(pdf, pwAll, ew);
  if (skipped) return { missing: [], extra: [], pdfWords: pwAll.length, skipped };
  // (Changed in check round) missing words are the PDF's prose the EPUB lacks; extra words are
  // the EPUB's words the whole PDF lacks, floats included, so a table's cells are not "extra".
  // Each side's joined words are split where the other side has the halves to spare.
  const e0 = counts(ew);
  // (WP-C, W-200) text the extractor left out because a clip hides it (W-133: a hidden copy of
  // a page, text cut off at a crop edge) is not asked for: the reader of the PDF never sees it.
  // Only the clipped drops' own words are taken off, each once; anything else the converter
  // left out still counts, and drop-suspicious audits the clipped drops themselves.
  const asked = counts(pw);
  for (const w of hidden.flatMap((t) => tokens(t))) {
    const n = asked.get(w) ?? 0;
    if (n > 1) asked.set(w, n - 1);
    else if (n === 1) asked.delete(w);
  }
  const p = joinSplits(asked, e0);
  const e = joinSplits(counts(ew), p);
  // (Changed in WP-B) the whole PDF includes its rotated text (a landscape table), which the
  // lines leave out: the EPUB's copy of it is not extra.
  const rotated = pdf.pages.flatMap((pg) => (pg.rotated ?? []).flatMap((t) => tokens(t)));
  const all = joinSplits(counts([...pdfWords(pdf), ...rotated]), e0);
  const eAll = joinSplits(counts(ew), all);
  const diff = (a: Map<string, number>, b: Map<string, number>) =>
    [...a]
      .map(([w, n]) => ({ w, n: n - (b.get(w) ?? 0) }))
      .filter((x) => x.n > 0)
      .sort((x, y) => y.n - x.n || x.w.localeCompare(y.w))
      .map((x) => ({ where: "book", detail: x.w, count: x.n }));
  return {
    missing: diff(p, e),
    extra: diff(eAll, all),
    pdfWords: [...p.values()].reduce((s, n) => s + n, 0),
  };
}

/**
 * A word hyphenated at a line end ("con-tinues", "well-known") can be joined on one side and
 * two words on the other: split the joined ones back.
 */
function joinSplits(p: Map<string, number>, e: Map<string, number>): Map<string, number> {
  // (Changed in fix round) the order the words are met in decides which joined word takes a
  // spare half ("fsw" or "4fsw" the one spare "sw"): try them as met and longest first, and
  // keep whichever leaves fewer words unmatched.
  const asMet = splitIn([...p.keys()], new Map(p), e);
  const longest = splitIn(
    [...p.keys()].sort((x, y) => y.length - x.length),
    new Map(p),
    e,
  );
  const left = (m: Map<string, number>) =>
    [...m].reduce((s, [w, n]) => s + Math.max(0, n - (e.get(w) ?? 0)), 0);
  return left(longest) < left(asMet) ? longest : asMet;
}

function splitIn(
  order: string[],
  p: Map<string, number>,
  e: Map<string, number>,
): Map<string, number> {
  for (const w of order) {
    const n = p.get(w) ?? 0;
    let left = n - (e.get(w) ?? 0);
    for (let k = 1; left > 0 && k < w.length; k++) {
      const a = w.slice(0, k);
      const b = w.slice(k);
      const spare = (x: string) => (e.get(x) ?? 0) - (p.get(x) ?? 0);
      while (left > 0 && spare(a) > 0 && spare(b) > 0) {
        p.set(w, (p.get(w) ?? 0) - 1);
        p.set(a, (p.get(a) ?? 0) + 1);
        p.set(b, (p.get(b) ?? 0) + 1);
        left--;
      }
    }
  }
  return p;
}

// ---------------------------------------------------------------------------------------------
// Lost content (WP-K): the PDF's words, less the EPUB's, less what the converter's drop ledger
// (W-150) says it left out on purpose. What is left is "unexplained missing".

/** One entry of the converter's drop ledger (`Drop` in src/stages/s19-ledger.ts). */
export interface LedgerDrop {
  rule: string;
  kind: string;
  pageIndex: number;
  text: string;
  size?: number;
  wholePage?: boolean;
  /** At the page's top or bottom edge (the outer tenth). */
  edge?: boolean;
}

export interface Ledger {
  drops: LedgerDrop[];
  bodySize?: number;
}

/** WP-K audit: a single drop explaining more words than this is suspicious. */
export const DROP_SUSPICIOUS_WORDS = 25;
/** A whole-page drop is suspicious when it explains this many words of the page or more… */
export const DROP_PAGE_MIN_WORDS = 10;
/** …and this share of the page's words. */
export const DROP_PAGE_SHARE = 0.5;
/** Body-size text dropped on page 1 or 2: this many words or more is suspicious. */
export const DROP_FRONT_MIN_WORDS = 3;
/** Furniture that prints on one page only: this many words or more is suspicious. */
export const DROP_UNIQUE_MIN_WORDS = 3;
/** (WP-R) A jump line ends on a page reference: "continued on page 8". */
const JUMP_LINE = /\bpages?\s+\d{1,4}\.?$/iu;
/** (WP-R) A jump line is short: at most this many words. */
const JUMP_LINE_MAX_WORDS = 5;
/** WP-K2: a drop holding this share of a PDF line's letters, in another order, is that line. */
export const DROP_LETTERS_SHARE = 0.8;
/** A letter-spaced run with kerned pairs in it is at least this share single letters. */
export const SPACED_SINGLE_SHARE = 0.6;
/** A PDF line found in its page's dropped letters has this many letters or more. */
export const LINE_STREAM_MIN = 6;
/** A missing word printed with no spaces is found in the EPUB's letters at this length. */
export const GLUED_MIN = 10;
/** A drop whose text prints on this many pages or more is furniture by its repeats. */
export const DROP_REPEAT_PAGES = 3;

/**
 * WP-K: letter-spaced text ("C H A P T E R") comes as single letters: three or more single
 * letters in a row are one word, on both sides.
 */
export function joinSpaced(words: string[], vocabulary?: Set<string>): string[] {
  const out: string[] = [];
  let run: string[] = [];
  const single = (w: string) =>
    [...w].length === 1 && /\p{L}/u.test(w) && !NO_SPACES.test(w) && !SHAPED.test(w);
  // A kerned pair keeps no space between its letters ("C o m pa r i s o n s"): a piece of two
  // letters inside the run, with single letters on both sides, is part of it.
  const pair = (w: string) => [...w].length === 2 && /^\p{L}+$/u.test(w) && !NO_SPACES.test(w);
  // Three single letters or more in a row are one word (the rule before kerned pairs).
  const plain = (ws: string[]) => {
    let r: string[] = [];
    const done = () => {
      if (r.length >= 3)
        out.push(...(vocabulary ? splitSpaced(r.join(""), vocabulary) : [r.join("")]));
      else out.push(...r);
      r = [];
    };
    for (const w of ws)
      if (single(w)) r.push(w);
      else {
        done();
        out.push(w);
      }
    done();
  };
  const flush = () => {
    while (run.length && !single(run.at(-1) as string)) pending.unshift(run.pop() as string);
    const singles = run.filter(single).length;
    const joined = run.join("");
    const split = vocabulary ? splitSpaced(joined, vocabulary) : [joined];
    // A run holding pairs is taken whole only as a word the other side has: single letters
    // and pairs in a formula ("l a b", "δ ij i d") are no letter-spaced word.
    const made = singles === run.length || vocabulary?.has(joined) === true;
    if (singles >= 3 && singles >= SPACED_SINGLE_SHARE * run.length && made) out.push(...split);
    else plain(run);
    out.push(...pending);
    run = [];
    pending = [];
  };
  let pending: string[] = [];
  for (const w of words) {
    if (single(w) || (run.length && pair(w))) run.push(w);
    else {
      flush();
      out.push(w);
    }
  }
  flush();
  return out;
}

/**
 * WP-K: a letter-spaced run the other side does not have as one word ("chapterii")
 * is cut into the fewest of the other side's words that make it ("chapter", "ii").
 */
export function splitSpaced(w: string, vocabulary: Set<string>): string[] {
  if (vocabulary.has(w) || w.length > 60) return [w];
  {
    const best: Array<string[] | undefined> = [[]];
    for (let i = 1; i <= w.length; i++)
      for (let j = 0; j < i; j++) {
        const head = best[j];
        const piece = w.slice(j, i);
        if (head && vocabulary.has(piece) && (!best[i] || head.length + 1 < (best[i]?.length ?? 0)))
          best[i] = [...head, piece];
      }
    return best[w.length] ?? [w];
  }
}

/**
 * WP-K: words run together on one side ("bookstitle" for "book's title", a lost space in
 * right-to-left text) are not lost: a missing word inside a word only the EPUB has, or a
 * missing word made of words only the EPUB has, is found. Takes them out of `missing`.
 */
function glued(
  missing: Map<string, number>,
  p: Map<string, number>,
  e: Map<string, number>,
  breaks: Map<string, Set<number>> = new Map(),
) {
  const spare = new Map<string, number>();
  for (const [w, n] of e) if (n > (p.get(w) ?? 0)) spare.set(w, n - (p.get(w) ?? 0));
  if (!spare.size) return;
  const take = (w: string, n: number) => {
    const c = missing.get(w) ?? 0;
    if (c <= n) missing.delete(w);
    else missing.set(w, c - n);
  };
  // WP-K: a Hebrew or Arabic word the PDF's text layer holds in drawing order (left to right)
  // is the EPUB's word reversed.
  for (const [w, n] of [...missing]) {
    if (!/[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(w)) continue;
    const rev = (w.match(/\P{M}\p{M}*/gu) ?? []).reverse().join("");
    const k = Math.min(n, spare.get(rev) ?? 0);
    if (k <= 0 || rev === w) continue;
    spare.set(rev, (spare.get(rev) ?? 0) - k);
    take(w, k);
  }
  // A spare EPUB word holding several missing ones: each takes up its letters.
  const room = [...spare].flatMap(([w, n]) =>
    Array.from({ length: n }, () => ({ w, left: w.length })),
  );
  for (const [w, n] of [...missing].sort((a, b) => b[0].length - a[0].length)) {
    // A lone letter is found anywhere in Latin text; in Hebrew and Arabic one comes apart
    // from its word (a final form drawn on its own) and is looked for too.
    if ([...w].length < 2 && !/^[\p{Script=Hebrew}\p{Script=Arabic}]$/u.test(w)) continue;
    let left = n;
    for (const r of room) {
      if (!left) break;
      if (r.left >= w.length && r.w.includes(w)) {
        r.left -= w.length;
        left--;
      }
    }
    take(w, n - left);
  }
  for (const [w, n] of [...missing]) {
    const pieces = splitSpaced(w, new Set(spare.keys()));
    if (pieces.length < 2) continue;
    let k = 0;
    while (k < n && pieces.every((x) => (spare.get(x) ?? 0) > 0)) {
      for (const x of pieces) spare.set(x, (spare.get(x) ?? 0) - 1);
      k++;
    }
    take(w, k);
  }
  // WP-K: a compound broken at a line-end hyphen is joined on the PDF side ("tea-" over "time"
  // reads "teatime"); an EPUB that keeps the hyphen ("tea-time") has both halves.
  // (Changed in WP-K2) only where the PDF does break it there: a lost "nowhere" is not "no"
  // and "where" found elsewhere in the book.
  for (const [w, n] of [...missing]) {
    const cs = [...w];
    if (cs.length < 5 || !/^\p{L}+$/u.test(w)) continue;
    for (const i of breaks.get(w) ?? [])
      if (e.has(cs.slice(0, i).join("")) && e.has(cs.slice(i).join(""))) {
        take(w, n);
        break;
      }
  }
}

/** WP-K2: maths signs; a line with one of them and many short pieces is maths-dense. */
const MATH_SIGN = /[=<>≤≥≈≠±×÷∑∏∫∂∇∈∉⊂⊆∪∩→←↦∀∃∞√∼≡\p{Script=Greek}\u{1D400}-\u{1D7FF}]/u;
/** WP-K2: a maths-dense line: this share of its pieces are one or two characters… */
export const MATH_SHORT_SHARE = 0.3;
/** …and a run of its letters is matched in the EPUB when it is this long or longer. */
export const MATH_STREAM_MIN = 8;

const letterStream = (text: string) =>
  tokens(text)
    .join("")
    .replace(/[^\p{L}]/gu, "");

/**
 * WP-K2: maths variables of several letters ("lnb", "abc") are split differently on the two
 * sides (an inline formula's letters run together on one, apart on the other). In a
 * maths-dense PDF line, a run of pieces whose letters, spaces left out, are a run of the EPUB's
 * letters (spaces left out too) is found, however it was split.
 */
function mathStreams(
  missing: Map<string, number>,
  pages: PdfLine[][],
  epubStream: string,
  vocabulary: Set<string>,
): void {
  for (const lines of pages)
    for (const l of lines) {
      const pieces = l.text.split(/\s+/).filter(Boolean);
      if (!MATH_SIGN.test(l.text) || pieces.length < 3) continue;
      const short = pieces.filter((x) => [...x].length <= 2).length;
      if (short < MATH_SHORT_SHARE * pieces.length) continue;
      const toks = joinSpaced(tokens(l.text), vocabulary);
      if (!toks.some((t) => (missing.get(t) ?? 0) > 0)) continue;
      for (let i = 0; i < toks.length; ) {
        let j = i;
        let got = i;
        let run = "";
        while (j < toks.length) {
          const next = run + (toks[j] as string).replace(/[^\p{L}]/gu, "");
          if (next.length > run.length && !epubStream.includes(next)) break;
          run = next;
          j++;
          if (run.length >= MATH_STREAM_MIN) got = j;
        }
        if (got > i) {
          for (const t of toks.slice(i, got)) {
            const c = missing.get(t) ?? 0;
            if (c > 1) missing.set(t, c - 1);
            else if (c === 1) missing.delete(t);
          }
          i = got;
        } else i++;
      }
    }
}

const NUMERIC = /^(\d+|[ivxlcdm]+)$/;

/**
 * WP-K: the words content-lost counts: two letters or more, or one character of a script
 * written without spaces (Han, kana, Hangul, Thai and its kin). Numbers and lone letters are
 * left out: in maths they are variables and subscripts, which equation pictures and inline
 * maths split differently on the two sides, and they are no reader's lost sentence.
 */
const countable = (w: string) =>
  /\p{L}\p{M}*\p{L}/u.test(w) ||
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(
    w,
  );

const ALPHABETS = [/\p{Script=Latin}/u, /\p{Script=Greek}/u, /\p{Script=Cyrillic}/u];
const VOWELS = /[aeiouyαεηιουωаеёиоуыэюяіїє]/iu;

/**
 * WP-K: whether an unexplained token has the letters of a word. In the Latin, Greek and
 * Cyrillic alphabets a word has a vowel, keeps to one alphabet and is not one letter repeated;
 * maths symbol runs ("φφ", "αiγt") and table marks ("ooo", "xxx") are not words. They still
 * count in the report, not toward the content-lost verdict. Other scripts are words as they come.
 */
export function wordlike(w: string): boolean {
  const used = ALPHABETS.filter((a) => a.test(w)).length;
  if (!used) return true;
  if (used > 1) return false;
  const letters = [...w.normalize("NFD").replace(/\p{M}/gu, "")].filter((c) => /\p{L}/u.test(c));
  if (new Set(letters.map((c) => c.toLowerCase())).size <= 1) return false;
  return VOWELS.test(letters.join(""));
}

const furnitureKey = (t: string) =>
  t
    .toLowerCase()
    .replace(/[\d\s.·—–|-]+/g, " ")
    .trim();

/**
 * W-301 (WP-L): the EPUB's countable words page by page, cut at its page-break markers
 * (`id="page-N"`, the PDF's page N). Text before the first marker is page 1's.
 */
export function epubPageWords(book: Book): Map<number, string[]> {
  const out = new Map<number, string[]>();
  let page = 0;
  let buf: string[] = [];
  const flush = () => {
    const words = tokens(buf.join("")).filter(countable);
    if (words.length) out.set(page, [...(out.get(page) ?? []), ...words]);
    buf = [];
  };
  const walkNode = (n: Node) => {
    if (typeof n === "string") {
      buf.push(n);
      return;
    }
    const brk = /^page-(\d+)$/.exec(n.attrs.id ?? "");
    if (brk && (n.attrs["epub:type"] ?? "").includes("pagebreak")) {
      flush();
      page = Number(brk[1]) - 1;
      return;
    }
    const tag = local(n.tag);
    if (tag === "br") buf.push(" ");
    const spaced = tag === "sup" || tag === "sub" || isBlock(n);
    if (spaced) buf.push(" ");
    for (const c of n.children) walkNode(c);
    if (spaced) buf.push(" ");
  };
  for (const d of bodyDocs(book)) walkNode(d.body);
  flush();
  return out;
}

/** W-301: words a run may skip between two of a dropped line's words and still be "in order". */
export const IN_ORDER_GAP = 2;
/** W-301: a hidden copy is told by this many countable words or more. */
export const HIDDEN_COPY_MIN_WORDS = 2;

/** W-301: whether `seq` occurs in `stream` in order, at most IN_ORDER_GAP words skipped between
 * two of its words; how many times, without overlap, up to `max`. A word one side joins and
 * the other splits ("dnabinding", "dna binding") matches. */
export function inOrderCount(seq: string[], stream: string[], max = 1): number {
  if (!seq.length) return 0;
  // Where seq[k] matches stream at j: the stream index after it, or -1.
  const at = (k: number, j: number): [number, number] | undefined => {
    const w = seq[k] as string;
    if (stream[j] === w) return [k + 1, j + 1];
    if (j + 1 < stream.length && `${stream[j]}${stream[j + 1]}` === w) return [k + 1, j + 2];
    if (k + 1 < seq.length && `${w}${seq[k + 1]}` === stream[j]) return [k + 2, j + 1];
    return undefined;
  };
  let n = 0;
  for (let i = 0; i < stream.length && n < max; i++) {
    let m = at(0, i);
    if (!m) continue;
    while (m && m[0] < seq.length) {
      const [k, from] = m;
      m = undefined;
      for (let j = from; j < stream.length && j - from <= IN_ORDER_GAP && !m; j++) m = at(k, j);
    }
    if (m) {
      n++;
      i = m[1] - 1;
    }
  }
  return n;
}

export interface LostResult {
  /** Unexplained missing words, most first. */
  missing: Finding[];
  /** Suspicious deliberate drops (the ledger audit), kept apart from `missing`. */
  suspicious: Finding[];
  unexplained: number;
  /** Missing words the ledger explains. */
  explained: number;
  pdfWords: number;
  skipped?: string;
}

/**
 * WP-K: every PDF word (furniture and /Artifact text included; text inside floats and kept
 * pictures left out) must be in the EPUB or in the drop ledger. Returns the unexplained missing
 * words and the audit of the ledger's drops.
 */
export function checkLost(
  book: Book,
  pdf: PdfFacts,
  ledger: Ledger,
  pictures: FloatBox[] = [],
): LostResult {
  const breaks = new Map<string, Set<number>>();
  const pwAll = pdfWords(pdf, pictures, true, false, breaks);
  const ew0 = epubWords(book);
  const skipped = unreadableLayer(pdf, pwAll, ew0);
  if (skipped)
    return { missing: [], suspicious: [], unexplained: 0, explained: 0, pdfWords: 0, skipped };
  const ew = joinSpaced(ew0);
  const pw = joinSpaced(pwAll, new Set(ew));
  const e0 = counts(ew);
  const p = joinSplits(counts(pw), e0);
  const e = joinSplits(counts(ew), p);
  const missing = new Map<string, number>();
  for (const [w, n] of p) {
    const left = n - (e.get(w) ?? 0);
    if (left > 0) missing.set(w, left);
  }
  glued(missing, p, e, breaks);
  if (missing.size)
    mathStreams(
      missing,
      proseLines(pdf, pictures, true, true),
      letterStream(ew0.join(" ")),
      new Set(ew),
    );
  // The ledger explains missing words drop by drop, in page order; each drop keeps the words
  // it explained, for the audit.
  const budget = new Map(missing);
  // Line drops (furniture) explain words before whole pages do: a chapter title printed on
  // the contents page and in every running head is missing for the heads.
  const drops = [...ledger.drops].sort(
    (a, b) =>
      Number(a.wholePage ?? false) - Number(b.wholePage ?? false) || a.pageIndex - b.pageIndex,
  );
  // WP-K2: a drop whose letters are those of one of its page's PDF lines in another order (a
  // side tab of letters drawn one under another, which the two readers order differently, and
  // the converter may read with a few letters overprinted away) explains that line's words.
  const letterCounts = (t: string) => {
    const m = new Map<string, number>();
    for (const c of letterStream(t)) m.set(c, (m.get(c) ?? 0) + 1);
    return m;
  };
  const byLetters = new Map<string, string>();
  for (const d of drops) {
    const mine = letterCounts(d.text);
    const n = [...mine.values()].reduce((a, b) => a + b, 0);
    if (n < MATH_STREAM_MIN) continue;
    const pg = pdf.pages.find((x) => x.index === d.pageIndex);
    const line = pg?.lines.find((l) => {
      const theirs = letterCounts(l.text);
      const total = [...theirs.values()].reduce((a, b) => a + b, 0);
      return (
        n >= DROP_LETTERS_SHARE * total &&
        [...mine].every(([c, k]) => (theirs.get(c) ?? 0) >= k) &&
        letterStream(l.text) !== letterStream(d.text)
      );
    });
    if (line) byLetters.set(`${d.pageIndex}:${d.text}`, line.text);
  }
  // W-301 (WP-L): a clipped drop (W-133) that is a hidden copy of a line the page also shows
  // (its words in order twice in the page's text layer, pictures aside) stands for the shown
  // copy only when the EPUB keeps that copy: its words in order on the drop's page (or the next
  // or last, where floats move). When the check counted the two copies as one (an overprint),
  // a drop of a copy the EPUB lacks explains nothing, or the loss of the shown text reads as
  // explained by its hidden twin.
  const pageWordsOf = new Map<number, string[]>();
  const ePages = epubPageWords(book);
  const near = (i: number) => [i - 1, i, i + 1].flatMap((k) => ePages.get(k) ?? []);
  const proseByPage = proseLines(pdf, pictures, true, true);
  const hiddenCopy = new Map<LedgerDrop, { kept: boolean; explains: boolean }>();
  for (const d of drops) {
    if (d.rule !== "W-133") continue;
    const seq = tokens(d.text).filter(countable);
    if (seq.length < HIDDEN_COPY_MIN_WORDS) continue;
    const pg = pdf.pages.find((x) => x.index === d.pageIndex);
    if (!pg) continue;
    let raw = pageWordsOf.get(d.pageIndex);
    if (!raw) {
      const pics = pictures.filter((f) => f.pageIndex === d.pageIndex);
      raw = pg.lines
        .filter((l) => !pics.some((f) => mostlyInside(l, f)))
        .flatMap((l) => tokens(l.text).filter(countable));
      pageWordsOf.set(d.pageIndex, raw);
    }
    const kept = inOrderCount(seq, near(d.pageIndex)) > 0;
    if (kept || inOrderCount(seq, raw, 2) < 2) {
      hiddenCopy.set(d, { kept, explains: true });
      continue;
    }
    const at = pdf.pages.indexOf(pg);
    const prose = (proseByPage[at] ?? []).flatMap((l) => tokens(l.text).filter(countable));
    hiddenCopy.set(d, { kept, explains: inOrderCount(seq, prose, 2) >= 2 });
  }
  const explainedBy = drops.map((d) => {
    const got: string[] = [];
    if (hiddenCopy.get(d)?.explains === false) return got;
    const take = (w: string) => {
      const n = budget.get(w) ?? 0;
      if (n <= 0) return false;
      budget.set(w, n - 1);
      got.push(w);
      return true;
    };
    const text = byLetters.get(`${d.pageIndex}:${d.text}`) ?? d.text;
    for (const w of joinSpaced(tokens(text))) {
      if (take(w)) continue;
      // The PDF's text layer may cut a word the converter reads whole ("Fouch" and "e", an
      // accent drawn apart): a drop's word explains its two pieces.
      const cs = [...w];
      for (let i = 1; i < cs.length; i++) {
        const a = cs.slice(0, i).join("");
        const b = cs.slice(i).join("");
        if ((budget.get(a) ?? 0) > 0 && (budget.get(b) ?? 0) > 0 && a !== b) {
          take(a);
          take(b);
          break;
        }
      }
    }
    // W-1784: an invisible letter painted against a shown word reads as one word with it in the
    // PDF's text layer ("n" and "Transtorno" as "nTranstorno"): the drop explains that word when
    // the rest of it is a word the EPUB has.
    if (d.rule === "W-1784")
      for (const w of tokens(d.text))
        for (const [m, k] of budget)
          if (k > 0 && m !== w && (m.startsWith(w) || m.endsWith(w))) {
            const rest = m.startsWith(w) ? m.slice(w.length) : m.slice(0, -w.length);
            if (e.has(rest)) take(m);
          }
    return got;
  });
  // The PDF's text layer may also lose a line's spaces ("womeninthelab ourmarket" for a running
  // head the converter reads "Women in the labour market"): a missing piece of five letters or
  // more that no EPUB word is, inside a drop's text with its spaces taken out, is that drop's.
  const pieces = [...budget].filter(([w, n]) => n > 0 && [...w].length >= 5 && !e.has(w));
  if (pieces.length)
    drops.forEach((d, i) => {
      if (hiddenCopy.get(d)?.explains === false) return;
      let joined = joinSpaced(tokens(d.text)).join("");
      for (const [w] of pieces) {
        let at = joined.indexOf(w);
        while (at >= 0 && (budget.get(w) ?? 0) > 0) {
          budget.set(w, (budget.get(w) ?? 0) - 1);
          explainedBy[i]?.push(w);
          joined = joined.slice(0, at) + joined.slice(at + w.length);
          at = joined.indexOf(w);
        }
      }
    });
  // The two readers may cut a dropped line into words differently: a running head in letter-
  // spaced or small capitals ("LE REGARD É T RAN GER", "juli O - D i C i EM br E"), or one the
  // converter read in two pieces where its capital sits on another baseline ("FACULTAD DE
  // CIENCIAS E" and "XACTAS"). A PDF line whose letters, spaces left out, are a run of its
  // page's dropped letters (the page's drops in a row, spaces left out) is dropped; its words
  // are explained by the drop that holds most of it.
  const dropsByPage = new Map<number, number[]>();
  drops.forEach((d, i) => {
    if (hiddenCopy.get(d)?.explains === false) return;
    dropsByPage.set(d.pageIndex, [...(dropsByPage.get(d.pageIndex) ?? []), i]);
  });
  const vocabulary = new Set(ew);
  for (const [pageIndex, ids] of dropsByPage) {
    const pg = pdf.pages.find((x) => x.index === pageIndex);
    if (!pg) continue;
    const streams = ids.map((i) => letterStream(drops[i]?.text ?? ""));
    const all = streams.join("");
    for (const l of pg.lines) {
      const toks = joinSpaced(tokens(l.text), vocabulary);
      if (!toks.some((t) => (budget.get(t) ?? 0) > 0)) continue;
      const mine = letterStream(l.text);
      if ([...mine].length < LINE_STREAM_MIN || !all.includes(mine)) continue;
      let best = 0;
      streams.forEach((s, k) => {
        if (s.length > (streams[best] ?? "").length && (mine.includes(s) || s.includes(mine)))
          best = k;
      });
      for (const t of toks) {
        const n = budget.get(t) ?? 0;
        if (n <= 0) continue;
        budget.set(t, n - 1);
        explainedBy[ids[best] ?? 0]?.push(t);
      }
    }
  }
  // A word the PDF's text layer prints with no spaces ("TheResultsandEffects") that the
  // converter spaced from the glyphs' places: a missing token that is no EPUB word at all, of
  // GLUED_MIN letters or more, whose letters are in the EPUB's letter stream as often as it is
  // missing, is there.
  const glue = [...budget].filter(
    ([w, n]) => n > 0 && !e.has(w) && /^\p{L}+$/u.test(w) && [...w].length >= GLUED_MIN,
  );
  if (glue.length) {
    const stream = letterStream(ew0.join(" "));
    for (const [w, n] of glue) {
      let seen = 0;
      for (let at = stream.indexOf(w); at >= 0 && seen < n; at = stream.indexOf(w, at + 1)) seen++;
      budget.set(w, n - seen);
    }
  }
  let explained = 0;
  for (const [w, n] of missing) explained += n - (budget.get(w) ?? 0);
  const unexplained = [...budget].reduce((s, [w, n]) => s + (countable(w) ? n : 0), 0);
  const out = [...budget]
    .filter(([w, n]) => n > 0 && countable(w))
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .map(([w, n]) => ({ where: "book", detail: w, count: n }));

  // The audit.
  const suspicious: Finding[] = [];
  const pageWords = new Map<number, number>();
  for (const pg of pdf.pages)
    pageWords.set(pg.index, pdfWords({ pages: [pg], outline: [] }, pictures, true, false).length);
  // Where each drop's text (digits aside) prints: the ledger's own drops, and the PDF's lines
  // that hold it.
  const linePages = new Map<string, Set<number>>();
  for (const d of drops) {
    const k = furnitureKey(d.text);
    if (k) linePages.set(k, (linePages.get(k) ?? new Set<number>()).add(d.pageIndex));
  }
  const pdfKeys = pdf.pages.map((pg) => pg.lines.map((l) => furnitureKey(l.text)));
  const printedOn = (d: LedgerDrop) => {
    const k = furnitureKey(d.text);
    const s = new Set(linePages.get(k) ?? []);
    if (k.length >= 4)
      pdfKeys.forEach((keys, i) => {
        if (keys.some((x) => x.includes(k))) s.add(i);
      });
    return s.size;
  };
  const body = ledger.bodySize ?? 0;
  const coverPages = new Set(
    drops.filter((d) => d.kind === "cover-picture").map((d) => d.pageIndex),
  );
  drops.forEach((d, i) => {
    const words = (explainedBy[i] ?? []).filter((w) => !NUMERIC.test(w));
    const n = words.length;
    // Text shown in the cover picture is not lost to the eye (nor is the rest of that page's
    // text); a printed contents page is given back as the book's contents (its entries'
    // numbers and leaders are what it loses).
    if (!n || coverPages.has(d.pageIndex) || d.kind === "contents") return;
    // W-301 (WP-L): a hidden copy whose shown copy the EPUB keeps lost nothing.
    if (hiddenCopy.get(d)?.kept) return;
    // W-1784: text painted in the paper's colour shows nothing on the page, so dropping it
    // loses nothing a reader saw, however many words it holds.
    if (d.rule === "W-1784") return;
    const at = `page ${d.pageIndex + 1} ${d.rule} ${d.kind}`;
    const flag = (why: string) =>
      suspicious.push({
        where: at,
        detail: `${why}: ${words.slice(0, 12).join(" ")}`.slice(0, 200),
        count: n,
      });
    // A long drop printed again on several pages (a notice in every page's margin) is
    // furniture by its repeats.
    if (n > DROP_SUSPICIOUS_WORDS && (d.wholePage || printedOn(d) < DROP_REPEAT_PAGES))
      flag(`one drop of ${n} words`);
    else if (
      d.wholePage &&
      n >= DROP_PAGE_MIN_WORDS &&
      n >= DROP_PAGE_SHARE * (pageWords.get(d.pageIndex) ?? n)
    )
      flag("a whole page's text");
    // A line at the page's top or bottom edge, where running heads and stamps sit, is
    // furniture by its place (a head that changes with each chapter prints once).
    else if (d.wholePage || (!d.edge && printedOn(d) <= 1)) {
      // Text printed once only (a running head repeats, and that is its alibi).
      if (d.pageIndex <= 1 && body && (d.size ?? 0) >= 0.95 * body && n >= DROP_FRONT_MIN_WORDS)
        flag("body-size text on page 1 or 2");
      else if (
        ["running-head", "watermark", "artifact"].includes(d.kind) &&
        // W-311 (WP-M): a head beside a folio of the page-number sequence repeats by its
        // pattern, though its text (the page's section) prints once.
        d.rule !== "W-311" &&
        // W-2087: a head that says the heading under it.
        d.rule !== "W-2087" &&
        n >= DROP_UNIQUE_MIN_WORDS &&
        // (WP-R) a newsletter's jump line ("continued on page 8") points the eye to another
        // page; it is furniture with a number that changes each time it is printed.
        !(n <= JUMP_LINE_MAX_WORDS && JUMP_LINE.test(d.text.trim()))
      )
        flag("furniture printed on one page only");
    }
  });
  return {
    missing: out,
    suspicious,
    unexplained,
    explained,
    pdfWords: [...p].reduce((s, [w, x]) => s + (countable(w) ? x : 0), 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Script plausibility (WP-L): text that is in the PDF's words but is not readable

const LETTER_SCRIPTS = [
  "Latin",
  "Han",
  "Hiragana",
  "Katakana",
  "Hangul",
  "Arabic",
  "Hebrew",
  "Devanagari",
  "Bengali",
  "Tamil",
  "Thai",
  "Cyrillic",
  "Greek",
].map((x) => [x, new RegExp(`\\p{Script=${x}}`, "u")] as const);
/** ISO 15924 codes to the Unicode scripts their text is written in. */
const EXPECTED: Record<string, string[]> = {
  Deva: ["Devanagari"],
  Beng: ["Bengali"],
  Taml: ["Tamil"],
  Arab: ["Arabic"],
  Hebr: ["Hebrew"],
  Cyrl: ["Cyrillic"],
  Grek: ["Greek"],
  Thai: ["Thai"],
  Hans: ["Han"],
  Hant: ["Han"],
  Jpan: ["Han", "Hiragana", "Katakana"],
  Kore: ["Hangul", "Han"],
};
const INDIC_BLOCK = /[\u0900-\u0DFF]/u;
/** In the ISCII-derived blocks, offsets 0x3E-0x4D are the dependent vowel signs and the virama. */
const isVowelSign = (c: string) => {
  const cp = c.codePointAt(0) ?? 0;
  if (cp < 0x0900 || cp > 0x0dff) return false;
  const o = cp & 0x7f;
  return o >= 0x3e && o <= 0x4d;
};
const PUA = /[\uE000-\uF8FF\u{F0000}-\u{10FFFD}]/u;
const PRESENTATION = /[\uFB50-\uFDFF\uFE70-\uFEFC]/u;

/**
 * (WP-L) The text checks compare the EPUB with the PDF's text layer, so a layer that is wrong
 * the same way on both sides passes them: glyphs mapped to the Private Use Area, a legacy font
 * that writes Devanagari as Latin letters (checkText only skips it when the converter repaired
 * it), shaped letters given back in visual order. This looks at the EPUB's text alone. Serious
 * ("script"): over 1% of the characters in the Private Use Area; the book mostly not in the
 * script the document is known to be in (`expect`, ISO 15924, when the corpus knows it);
 * combining marks with no letter to sit on (at a word start, or vowel sign after vowel sign or
 * virama in the Indic scripts: a broken reordering, drawn as dotted circles); Arabic or Hebrew
 * words reversed (more words end in "لا" or start with "اه" than start with "ال" or end in
 * "ها"; more Hebrew final letters start words than end them). Minor ("script-form"): Arabic
 * presentation forms left in the text (search and line breaking need the base letters),
 * right-to-left text in documents with no dir="rtl", and documents with no language or English
 * over another script.
 */
export function checkScript(book: Book, expect?: string): { script: Finding[]; form: Finding[] } {
  const script: Finding[] = [];
  const form: Finding[] = [];
  const docs = bodyDocs(book);
  const raw = docs.map((d) => spacedText(d.body)).join(" ");
  let letters = 0;
  let pua = 0;
  let pres = 0;
  const by = new Map<string, number>();
  for (const c of raw) {
    if (PUA.test(c)) {
      pua++;
      continue;
    }
    if (PRESENTATION.test(c)) pres++;
    const n = c.normalize("NFKC");
    if (!/\p{L}/u.test(n)) continue;
    letters++;
    const s = LETTER_SCRIPTS.find(([, re]) => re.test(n))?.[0] ?? "other";
    by.set(s, (by.get(s) ?? 0) + 1);
  }
  const share = (names: string[]) =>
    letters ? names.reduce((s, x) => s + (by.get(x) ?? 0), 0) / letters : 0;
  const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
  if (pua >= 20 && pua / (letters + pua) > 0.01)
    script.push({
      where: "book",
      detail: `${pct(pua / (letters + pua))} of the letters are in the Private Use Area (glyphs with no Unicode)`,
    });
  const want = expect ? EXPECTED[expect] : undefined;
  if (want && letters >= 200 && share(want) < 0.3) {
    const main = [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    script.push({
      where: "book",
      detail: `the book is in ${main} letters (${want.join("/")} ${pct(share(want))}): a legacy font encoding or a broken text layer`,
    });
  }
  // Marks and reversals, word by word on the normalised text.
  const text = raw.normalize("NFKC");
  let orphan = 0;
  let marked = 0;
  // (WP-R) distinct words, not every use: one topic word ("تکیلا") repeated down a Persian
  // article ends in "لا" a hundred times in reading order.
  const fwdWords = new Set<string>();
  const revWords = new Set<string>();
  let hFwd = 0;
  let hRev = 0;
  const orphans: string[] = [];
  for (const w of text.split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (!w) continue;
    const cs = [...w];
    cs.forEach((c, i) => {
      if (/\p{M}/u.test(c)) marked++;
      const prev = cs[i - 1];
      const bad =
        (i === 0 && /\p{M}/u.test(c)) ||
        (INDIC_BLOCK.test(c) && isVowelSign(c) && prev !== undefined && isVowelSign(prev));
      if (bad) {
        orphan++;
        if (orphans.length < 4) orphans.push(w);
      }
    });
    if (/\p{Script=Arabic}/u.test(w) && cs.length >= 3) {
      if (w.startsWith("ال")) fwdWords.add(`^${w}`);
      if (w.endsWith("ها")) fwdWords.add(`${w}$`);
      if (w.endsWith("لا")) revWords.add(`${w}$`);
      if (w.startsWith("اه")) revWords.add(`^${w}`);
    }
    if (/\p{Script=Hebrew}/u.test(w) && cs.length >= 2) {
      if (/[ךםןףץ]$/u.test(w)) hFwd++;
      if (/^[ךםןףץ]/u.test(w)) hRev++;
    }
  }
  if (orphan >= 20 && orphan / Math.max(1, letters) > 0.01)
    script.push({
      where: "book",
      detail: `${orphan} combining marks with no letter to sit on (of ${marked}): ${short(orphans.join(" "), 60)}`,
    });
  // A lam-alef ligature (or another two-letter ligature) the font maps to its letters in
  // visual order: "الإقليمي" comes out "اإلقليمي". The article before a hamzated alef is
  // common; the alef before the lam never starts a word.
  const ligRev = (text.match(/(^|[^\p{L}\p{M}])ا[أإآ]ل/gu) ?? []).length;
  const ligFwd = (text.match(/(^|[^\p{L}\p{M}])ال[أإآ]/gu) ?? []).length;
  if (ligRev >= 10 && ligRev > ligFwd)
    script.push({
      where: "book",
      detail: `Arabic ligatures come out in visual order (${ligRev} words start "اإل/األ", ${ligFwd} start "الإ/الأ")`,
    });
  const rev = revWords.size;
  const fwd = fwdWords.size;
  if (rev >= 20 && rev > fwd)
    script.push({
      where: "book",
      detail: `Arabic words come out reversed (${rev} reversed affixes, ${fwd} in reading order)`,
    });
  if (hRev >= 20 && hRev > hFwd)
    script.push({
      where: "book",
      detail: `Hebrew words come out reversed (${hRev} final letters start a word, ${hFwd} end one)`,
    });
  const arabic = by.get("Arabic") ?? 0;
  if (pres >= 20 && pres / Math.max(1, arabic) > 0.05)
    form.push({
      where: "book",
      detail: `${pct(pres / Math.max(1, arabic))} of the Arabic letters are presentation forms`,
    });
  const rtl = share(["Arabic", "Hebrew"]);
  const htmlOf = (d: Doc) => findAll(d.root, (e) => local(e.tag) === "html")[0] ?? d.root;
  const dirs = docs.map((d) => [htmlOf(d), d.body].some((e) => /rtl/i.test(e.attrs.dir ?? "")));
  if (rtl > 0.5 && dirs.filter(Boolean).length < docs.length / 2)
    form.push({
      where: "book",
      detail: `right-to-left text (${pct(rtl)} of the letters) in documents with no dir="rtl"`,
    });
  const lang = (d: Doc) =>
    htmlOf(d).attrs.lang ?? htmlOf(d).attrs["xml:lang"] ?? d.body.attrs.lang ?? "";
  const latin = share(["Latin"]);
  if (letters >= 200 && latin < 0.5) {
    const langs = [...new Set(docs.map(lang))];
    if (langs.every((l) => !l || /^en\b/i.test(l)))
      form.push({
        where: "book",
        detail: `the documents say lang "${langs.join(", ") || "none"}" over ${pct(1 - latin)} non-Latin letters`,
      });
  }
  return { script, form };
}

// ---------------------------------------------------------------------------------------------
// Word order: the PDF's lines follow on from each other in the EPUB (WP-F)

/** N-gram length for the order check: long enough to be rare, short enough to fit a line edge. */
const ORDER_N = 4;
const gram = (ws: string[]) => ws.join("\u0001");
const RTL_TEXT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u;

/**
 * (WP-F) The text checks compare word bags, so a page whose lines of two paragraphs come out
 * interleaved passes them. This one tests each join between two lines that follow on in the
 * PDF: the next line in drawing order, starting just below the first (within 2.5 of its size),
 * in the same column (the two overlap sideways) and at the same size. The join is testable when
 * both lines' edges are in the EPUB (the last 4 words of the first line and the first 4 of the
 * second, each as a run); it holds when the 4 words across it (2 + 2) are a run in the EPUB too.
 * A legitimate move (a float, a footnote, a column, a caption) breaks the one join at its edge;
 * interleaved lines break every join of the paragraphs they mix. The first finding gives the
 * counts ("joins 412 broken 9 worst 3": the worst page's broken joins); each further one is a
 * page with 2+ broken joins.
 */
export function checkWordOrder(book: Book, pdf: PdfFacts, floats: FloatBox[] = []): Finding[] {
  const ew = epubWords(book);
  const grams = new Set<string>();
  for (let i = 0; i + ORDER_N <= ew.length; i++) grams.add(gram(ew.slice(i, i + ORDER_N)));
  let joins = 0;
  let broken = 0;
  const pages: Finding[] = [];
  proseLines(pdf, floats).forEach((lines, pi) => {
    const bad: string[] = [];
    // (WP-L) On a page set mostly right to left, the Latin and number runs inside its lines
    // are placed by the paragraph's direction, so drawing order says nothing of reading order.
    const rtlLines = lines.filter((l) => RTL_TEXT.test(l.text)).length;
    if (rtlLines > lines.length / 2) return;
    for (let i = 0; i + 1 < lines.length; i++) {
      const a = lines[i] as PdfLine;
      const b = lines[i + 1] as PdfLine;
      const size = Math.max(a.size, b.size);
      if (b.y <= a.y || b.y - a.y > 2.5 * size) continue;
      if (Math.abs(a.size - b.size) > 0.15 * size) continue;
      if (Math.min(a.right, b.right) - Math.max(a.x, b.x) <= 0) continue;
      // Right-to-left lines are read from pdf.js in drawing order, which need not be the
      // reading order: not tested.
      if (RTL_TEXT.test(a.text) || RTL_TEXT.test(b.text)) continue;
      let ta = tokens(a.text);
      let tb = tokens(b.text);
      // A hyphen at the line end joins the word, as in pdfWords.
      const last = a.text.trim().split(/\s+/).at(-1) ?? "";
      if (/\p{L}[-­]$/u.test(last) && /^\p{Ll}/u.test(b.text.trim()) && ta.length && tb.length) {
        ta = [...ta.slice(0, -1), `${ta.at(-1)}${tb[0]}`];
        tb = tb.slice(1);
      }
      if (ta.length < ORDER_N || tb.length < ORDER_N) continue;
      if (!grams.has(gram(ta.slice(-ORDER_N))) || !grams.has(gram(tb.slice(0, ORDER_N)))) continue;
      joins++;
      const half = ORDER_N / 2;
      if (grams.has(gram([...ta.slice(-half), ...tb.slice(0, half)]))) continue;
      broken++;
      bad.push(`${ta.slice(-half).join(" ")} / ${tb.slice(0, half).join(" ")}`);
    }
    if (bad.length >= 2)
      pages.push({
        where: `PDF page ${pi + 1}`,
        detail: `${bad.length} lines out of order: ${short(bad.slice(0, 3).join("; "), 120)}`,
        count: bad.length,
      });
  });
  if (!broken) return [];
  const worst = Math.max(0, ...pages.map((p) => p.count ?? 0));
  return [
    { where: "book", detail: `joins ${joins} broken ${broken} worst ${worst}`, count: 0 },
    ...pages,
  ];
}

// ---------------------------------------------------------------------------------------------
// Styles inside a word (WP-F)

const STYLE_TAGS = new Set(["b", "i", "code", "strong", "em"]);
/** A letter of a script written with spaces (CJK text has no word edges to test). */
const SPACED_LETTER =
  /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])\p{L}$/u;

/**
 * (WP-F) A style starts or ends only at a word edge: a `<b>`, `<i>` or `<code>` with a letter
 * on both sides of its start or end ("identi<code>fi</code>ed") is a style the converter read
 * from a glyph's font (a ligature or symbol side font), not the author's. The first finding
 * gives the book's styled spans ("styled 120"); each further one is a span cut into a word.
 */
export function checkStyleMidWord(book: Book): Finding[] {
  const out: Finding[] = [];
  let styled = 0;
  for (const d of bodyDocs(book)) {
    for (const block of findAll(
      d.body,
      (e) => isBlock(e) && !findAll(e, isBlock).slice(1).length,
    )) {
      let text = "";
      const edges: Array<{ el: El; start: number; end: number }> = [];
      const visit = (n: Node) => {
        if (typeof n === "string") {
          text += n;
          return;
        }
        const tag = local(n.tag);
        const brk = tag === "br" || tag === "sup" || tag === "sub" || tag === "img";
        if (brk) text += " ";
        const start = text.length;
        for (const c of n.children) visit(c);
        if (STYLE_TAGS.has(tag) && /\S/.test(textOf(n)))
          edges.push({ el: n, start, end: text.length });
        if (brk) text += " ";
      };
      visit(block);
      for (const e of edges) {
        styled++;
        const cut = (k: number) =>
          k > 0 &&
          k < text.length &&
          SPACED_LETTER.test(text[k - 1] as string) &&
          SPACED_LETTER.test(text[k] as string);
        if (!cut(e.start) && !cut(e.end)) continue;
        const ctx = `${text.slice(Math.max(0, e.start - 12), e.start)}<${local(e.el.tag)}>${text.slice(e.start, e.end)}</${local(e.el.tag)}>${text.slice(e.end, e.end + 12)}`;
        out.push({ where: where(book, e.el), detail: short(ctx.replace(/\s+/g, " "), 80) });
      }
    }
  }
  return out.length ? [{ where: "book", detail: `styled ${styled}`, count: 0 }, ...out] : [];
}

// ---------------------------------------------------------------------------------------------
// Floats: no crop overlaps a prose line (the X4-round bleed check, on the converter's pages)

export interface BleedPage {
  index: number;
  lines: Array<{
    text: string;
    box: { x: number; y: number; width: number; height: number };
    runs: Array<{
      baseline: number;
      size: number;
      y?: number;
      text?: string;
      script?: "sup" | "sub";
      style?: { math?: boolean };
    }>;
    furniture?: string;
    floatTail?: string;
  }>;
  floats?: Array<{
    id: string;
    kind: string;
    box: { x: number; y: number; width: number; height: number };
    crop?: { x: number; y: number; width: number; height: number };
    mask?: unknown[];
    grid?: unknown;
    keep?: Array<{ x: number; y: number; width: number; height: number }>;
  }>;
}

/**
 * A prose line's ink (each run from 0.85 em above its baseline to 0.25 em below) that falls
 * inside a float's crop, and that the crop's mask does not white out, is prose bleeding into
 * the picture. A run whose box starts less than 0.25 em above its baseline hangs from it (a big
 * sign from TeX's extension font draws under its baseline, inside its box): it is measured from
 * its box's top.
 */
export function checkBleed(pages: BleedPage[]): Finding[] {
  const out: Finding[] = [];
  for (const page of pages) {
    for (const f of page.floats ?? []) {
      const c = f.crop ?? f.box;
      for (const l of page.lines) {
        if (l.furniture && !l.floatTail) continue;
        if (!l.runs.length) continue;
        const ys = l.runs.map((r) =>
          r.y !== undefined && r.y > r.baseline - 0.25 * r.size ? r.y : r.baseline - 0.85 * r.size,
        );
        const ye = l.runs.map((r) => r.baseline + 0.25 * r.size);
        const lb = {
          x: l.box.x,
          y: Math.min(...ys),
          width: l.box.width,
          height: Math.max(...ye) - Math.min(...ys),
        };
        const w = Math.min(lb.x + lb.width, c.x + c.width) - Math.max(lb.x, c.x);
        const h = Math.min(lb.y + lb.height, c.y + c.height) - Math.max(lb.y, c.y);
        if (!(w > 0.5 && h > 0.5)) continue;
        const m = { x: Math.max(lb.x, c.x), y: Math.max(lb.y, c.y), w, h };
        let left = 0;
        for (const k of f.keep ?? []) {
          const kw = Math.min(m.x + m.w, k.x + k.width) - Math.max(m.x, k.x);
          const kh = Math.min(m.y + m.h, k.y + k.height) - Math.max(m.y, k.y);
          if (kw > 0.3 && kh > 0.3) left += kw * kh;
        }
        if (!f.mask || left > 1)
          out.push({
            where: `page ${page.index + 1} ${f.id}`,
            detail: `${f.kind}${f.mask ? ` (mask leaves ${left.toFixed(1)} pt²)` : ""}: ${short(l.text)}`,
          });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Display maths set as text (WP-Q): pieces of a display equation that stayed body lines, so
// they read as scattered glyphs ("P", "w=1 N", "k=1 k=1") instead of a picture. Signals, from
// the converter's lines that are not in a float:
// - a lone big operator: a line that is one ∑ ∏ ∫ (or, in a maths font, the letter a TeX
//   extension font draws it as: P X Q R Z), with at most two more characters;
// - a line made mostly of small or raised/lowered runs (limits under a sum, a superscript row)
//   with no word of three letters in a text font;
// - a big glyph cut by a crop: a line with a run over 1.2 B that a float's crop partly covers.
// Pieces within 3 B of each other on a page are one display.

interface DisplayRun {
  text?: string;
  size: number;
  baseline: number;
  script?: "sup" | "sub";
  style?: { math?: boolean };
}

const BIG_OP = /[∑∏∫∮⋃⋂⨁⨂]/u;
const TEX_BIG_OP = /^[PXQRZ]$/;

/** The size carrying the most characters over the pages' body lines. */
function bodySize(pages: BleedPage[]): number {
  const by = new Map<number, number>();
  for (const p of pages)
    for (const l of p.lines) {
      if (l.furniture) continue;
      for (const r of l.runs as DisplayRun[]) {
        const s = Math.round(r.size * 2) / 2;
        by.set(s, (by.get(s) ?? 0) + (r.text?.length ?? 1));
      }
    }
  return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

/** Why `l` is a piece of a display set as text, or undefined. */
export function displayPiece(
  l: BleedPage["lines"][number],
  B: number,
  crops: Array<{ x: number; y: number; width: number; height: number }>,
): string | undefined {
  const runs = l.runs as DisplayRun[];
  const t = l.text.replace(/\s+/g, "");
  if (!t) return undefined;
  if (t.length <= 3 && BIG_OP.test(t)) return "lone big operator";
  const math = runs.length > 0 && runs.every((r) => r.style?.math);
  if (TEX_BIG_OP.test(t.slice(0, 1)) && t.length <= 3 && math) return "lone big operator";
  const word = runs.some((r) => !r.style?.math && /\p{L}{3,}/u.test(r.text ?? ""));
  if (!word && t.length >= 2 && runs.every((r) => r.text !== undefined)) {
    let small = 0;
    let all = 0;
    for (const r of runs) {
      const n = (r.text ?? "").replace(/\s+/g, "").length;
      all += n;
      if (r.script || r.size <= 0.8 * B) small += n;
    }
    if (all && small / all >= 0.6 && /[=<>≤≥∈+−\-\d]/u.test(t)) return "scripts only";
  }
  if (runs.some((r) => r.size > 1.2 * B)) {
    const b = l.box;
    for (const c of crops) {
      const w = Math.min(b.x + b.width, c.x + c.width) - Math.max(b.x, c.x);
      const h = Math.min(b.y + b.height, c.y + c.height) - Math.max(b.y, c.y);
      if (w > 0.5 && h > 0.5 && h < b.height - 0.5) return "big glyph cut by a crop";
    }
  }
  return undefined;
}

/**
 * One finding per display set as text, after a first finding (count 0) that gives the
 * document's displays: equation floats plus these, so the report can judge the share.
 */
export function checkDisplayText(pages: BleedPage[]): Finding[] {
  const B = bodySize(pages);
  const out: Finding[] = [];
  let pictures = 0;
  for (const page of pages) {
    const crops = (page.floats ?? []).map((f) => f.crop ?? f.box);
    const eqCrops = (page.floats ?? [])
      .filter((f) => f.kind === "equation")
      .map((f) => f.crop ?? f.box);
    pictures += eqCrops.length;
    type Box = { x: number; y: number; width: number; height: number };
    const near = (a: Box, b: Box) =>
      Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height)) <= 2 * B &&
      Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width)) <= 2 * B;
    const found: Array<{ box: Box; why: string; text: string }> = [];
    for (const l of page.lines) {
      if (l.furniture && !l.floatTail) continue;
      const why = displayPiece(l, B, crops);
      if (why) found.push({ box: l.box, why, text: l.text });
    }
    // Small runs alone (a page number range in a reference, a table note) are pieces only
    // beside a big operator or a display's picture.
    const strong = found.filter((x) => x.why !== "scripts only");
    const pieces = found
      .filter(
        (x) =>
          x.why !== "scripts only" ||
          [...strong.map((s) => s.box), ...eqCrops].some((b) => near(x.box, b)),
      )
      .sort((a, b) => a.box.y - b.box.y);
    let last = Number.NEGATIVE_INFINITY;
    for (const x of pieces) {
      if (x.box.y - last > 3 * B)
        out.push({ where: `page ${page.index + 1}`, detail: `${x.why}: ${short(x.text)}` });
      last = Math.max(last, x.box.y + x.box.height);
    }
  }
  if (!out.length) return [];
  return [{ where: "book", detail: `displays ${pictures + out.length}`, count: 0 }, ...out];
}

// ---------------------------------------------------------------------------------------------
// Broken text layer (WP-AC)

/** Latin-script words a book needs before its letter pairs are judged. */
export const BROKEN_MIN_WORDS = 2000;
/** Letter "f"s a book needs before the f-ligature test (some languages write few). */
export const LIGATURE_MIN_F = 300;
/**
 * The share of a book's "f"s followed by f, i or l under which its f-ligatures are lost. In the
 * dev books' text it lies between 0.07 and 0.5 in English, German, French, Spanish, Italian and
 * Portuguese; a text layer that maps the "fi", "fl" and "ff" glyphs to other letters, to bars
 * or to nothing ("oveenth", "renects", "diferent") leaves only the f's of other words.
 */
export const LIGATURE_F_SHARE = 0.06;
/** Words that are a bar glued to two or more small letters ("|is", "|ey": a "Th" glyph read
 * as "|"), per thousand Latin words, and at least BAR_WORDS_MIN of them. Maths has "|x|",
 * "|a(x)|" and kets "|i⟩", never a bar and a plain word. */
const BAR_WORD = /^\|\p{Ll}{2,}[,.;:!?]?$/u;
export const BAR_WORDS_PER_K = 0.5;
export const BAR_WORDS_MIN = 10;

/**
 * (WP-AC) Text whose letters the PDF maps wrongly, so the reader sees other letters than the
 * page: f-ligatures ("fi", "fl", "ff", "ffi") given as other letters or dropped, and letter
 * pairs such as "Th" given as a bar. Both show in letter statistics that hold across the Latin
 * languages, with no word list: the share of "f"s followed by f, i or l, and words that start
 * with a bar glued to small letters. The PDF's own layer may be the cause; the EPUB still reads
 * wrongly, so this judges the EPUB's text. Not run on books with under BROKEN_MIN_WORDS Latin
 * words.
 */
export function checkBrokenText(book: Book): Finding[] {
  const text = bodyDocs(book)
    .map((d) => spacedText(d.body))
    .join(" ")
    .normalize("NFKC");
  const words = text.split(/\s+/).filter((w) => /\p{Script=Latin}/u.test(w));
  if (words.length < BROKEN_MIN_WORDS) return [];
  const out: Finding[] = [];
  const lower = words.join(" ").toLowerCase();
  const f = (lower.match(/f/g) ?? []).length;
  const lig = (lower.match(/f(?=[fil])/g) ?? []).length;
  if (f >= LIGATURE_MIN_F && lig / f < LIGATURE_F_SHARE)
    out.push({
      where: "book",
      detail: `ligatures lost: ${lig} of ${f} "f"s are followed by f, i or l (${((100 * lig) / f).toFixed(1)}%, under ${100 * LIGATURE_F_SHARE}%)`,
      count: 1,
    });
  const bars = words.filter((w) => BAR_WORD.test(w));
  if (bars.length >= BAR_WORDS_MIN && (1000 * bars.length) / words.length >= BAR_WORDS_PER_K)
    out.push({
      where: "book",
      detail: `letters given as a bar: ${bars.length} words start with "|" (${[...new Set(bars)].slice(0, 4).join(" ")})`,
      count: 1,
    });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Replaced glyphs

/** A character a reading system shows as "?" or a box: U+FFFD or a private-use code point. */
const UNSHOWN = /[\u{E000}-\u{F8FF}\u{F0000}-\u{10FFFD}�]/u;

/**
 * (WP-M) Glyphs the EPUB's text stands in for with "?", U+FFFD or a private-use character (a
 * big brace's pieces, a symbol font with no Unicode) where the PDF draws a glyph. A private-use
 * character counts even when the PDF's layer has it: the PDF's font draws it, the reader's
 * can't. A "?" counts only past the PDF's own count. Picture descriptions are not text.
 */
export function checkReplacedGlyphs(book: Book, pdf: PdfFacts): Finding[] {
  const out: Finding[] = [];
  let pdfQ = 0;
  for (const p of pdf.pages) for (const l of p.lines) pdfQ += (l.text.match(/\?/g) ?? []).length;
  const qs: Finding[] = [];
  for (const d of bodyDocs(book)) {
    const text = spacedText(d.body).replace(/\s+/g, " ");
    for (let i = 0; i < text.length; ) {
      const c = String.fromCodePoint(text.codePointAt(i) ?? 32);
      const at = () => ({ where: d.path, detail: short(text.slice(Math.max(0, i - 25), i + 25)) });
      if (UNSHOWN.test(c)) out.push(at());
      else if (c === "?") qs.push(at());
      i += c.length;
    }
  }
  return [...out, ...qs.slice(pdfQ)];
}

// ---------------------------------------------------------------------------------------------
// Centring

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))] ?? 0;
};

/** Whether a PDF line sits centred in its column (or on the page, for a line across both). */
export function isCentred(
  page: PdfPage,
  line: PdfLine,
  book?: { left: number; right: number },
): boolean {
  const body = page.lines.filter((l) => l.right - l.x > 0.2 * page.width);
  // A page with few lines (a title page) is measured against the book's usual text block.
  const own = body.length >= 8 || !book;
  const L = own
    ? pct(
        page.lines.map((l) => l.x),
        0.05,
      )
    : book.left;
  const R = own
    ? pct(
        page.lines.map((l) => l.right),
        0.95,
      )
    : book.right;
  const mid = (L + R) / 2;
  let lo = L;
  let hi = R;
  const leftCol = page.lines.filter((l) => l.right < mid + 2);
  const rightCol = page.lines.filter((l) => l.x > mid - 2);
  if (leftCol.length >= 8 && rightCol.length >= 8) {
    if (line.right < mid + 2)
      hi = pct(
        leftCol.map((l) => l.right),
        0.95,
      );
    else if (line.x > mid - 2)
      lo = pct(
        rightCol.map((l) => l.x),
        0.05,
      );
  }
  const w = hi - lo;
  const gl = line.x - lo;
  const gr = hi - line.right;
  if (gl > 0.04 * w && Math.abs(gl - gr) <= Math.max(0.04 * w, 3)) return true;
  // WP-K: a title page is often centred on the page, not on the text block (whose margins
  // differ left and right); with few lines, centred on the page counts.
  if (own) return false;
  const pl = line.x;
  const pr = page.width - line.right;
  return pl > 0.04 * page.width && Math.abs(pl - pr) <= Math.max(0.04 * page.width, 3);
}

/**
 * Nothing is centred in the EPUB that wasn't centred in the PDF: each EPUB block with the
 * `center` class is looked up among the PDF's lines; when found, at least one of its lines
 * must be centred there.
 */
export function checkCentred(book: Book, pdf: PdfFacts): Finding[] {
  const out: Finding[] = [];
  const full = pdf.pages.filter(
    (p) => p.lines.filter((l) => l.right - l.x > 0.2 * p.width).length >= 8,
  );
  const bounds = full.length
    ? {
        left: pct(
          full.map((p) =>
            pct(
              p.lines.map((l) => l.x),
              0.05,
            ),
          ),
          0.5,
        ),
        right: pct(
          full.map((p) =>
            pct(
              p.lines.map((l) => l.right),
              0.95,
            ),
          ),
          0.5,
        ),
      }
    : undefined;
  const all = pdf.pages.flatMap((p) => p.lines.map((l) => ({ p, l, k: key(l.text) })));
  const byStart = new Map<string, typeof all>();
  for (const x of all) {
    if (x.k.length < 4) continue;
    const s = x.k.slice(0, 4);
    let list = byStart.get(s);
    if (!list) {
      list = [];
      byStart.set(s, list);
    }
    list.push(x);
  }
  for (const d of bodyDocs(book)) {
    const centred = findAll(d.body, (e) =>
      (e.attrs.class ?? "").split(/\s+/).includes("center"),
    ).flatMap((e) => {
      const ps = findAll(e, (c) => local(c.tag) === "p");
      return ps.length ? ps : [e];
    });
    for (const e of centred) {
      const k = key(textOf(e));
      if (k.length < 6) continue;
      // PDF lines whose text is a piece of this block (the first line: its start is the block's).
      const cands = (byStart.get(k.slice(0, 4)) ?? []).filter(
        (x) => x.k.length >= Math.min(6, k.length) && k.startsWith(x.k),
      );
      if (!cands.length) continue;
      if (cands.some((x) => isCentred(x.p, x.l, bounds))) continue;
      const c = cands[0] as (typeof cands)[number];
      out.push({
        where: where(book, e),
        detail: `centred here, not on PDF page ${c.p.index + 1}: ${short(textOf(e).trim())}`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Order: page list, contents, spine

const ROMAN = /^[ivxlcdm]+$/i;
const romanValue = (s: string) => {
  const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let n = 0;
  const t = s.toLowerCase();
  for (let i = 0; i < t.length; i++) {
    const a = v[t[i] as string] ?? 0;
    const b = v[t[i + 1] as string] ?? 0;
    n += a < b ? -a : a;
  }
  return n;
};

/** Page-list labels only go up: roman numbers first, then arabic, each strictly rising. */
export function checkPageList(book: Book): Finding[] {
  const out: Finding[] = [];
  let lastArabic = Number.NEGATIVE_INFINITY;
  let lastRoman = Number.NEGATIVE_INFINITY;
  let sawArabic = false;
  for (const e of book.pageList) {
    const l = e.label.trim();
    if (/^\d+$/.test(l)) {
      const n = Number(l);
      if (n <= lastArabic)
        out.push({
          where: e.href,
          detail: `${n === lastArabic ? "repeats" : "goes down to"} ${l} after ${lastArabic}`,
        });
      lastArabic = Math.max(lastArabic, n);
      sawArabic = true;
    } else if (ROMAN.test(l)) {
      const n = romanValue(l);
      if (sawArabic) out.push({ where: e.href, detail: `roman ${l} after arabic ${lastArabic}` });
      else if (n <= lastRoman)
        out.push({ where: e.href, detail: `${n === lastRoman ? "repeats" : "goes down to"} ${l}` });
      lastRoman = Math.max(lastRoman, n);
    }
  }
  return out;
}

/** Contents entries are in book order, and so are the files they point into (spine order). */
export function checkOrder(book: Book): { contents: Finding[]; spine: Finding[] } {
  const order = orderOf(book);
  const contents: Finding[] = [];
  const spine: Finding[] = [];
  let last = -1;
  let lastLabel = "";
  let lastSpine = -1;
  for (const e of flatten(book.toc)) {
    const s = book.spine.indexOf(e.path);
    if (s >= 0 && s < lastSpine)
      spine.push({
        where: e.href,
        detail: `"${short(e.label, 40)}" is in an earlier file than "${short(lastLabel, 40)}"`,
      });
    const el = target(book, e.path, e.fragment);
    const o = el ? (order.get(el) ?? -1) : -1;
    if (o >= 0 && o < last)
      contents.push({
        where: e.href,
        detail: `"${short(e.label, 40)}" comes before "${short(lastLabel, 40)}" in the book`,
      });
    if (o >= 0) last = Math.max(last, o);
    if (s >= 0) lastSpine = Math.max(lastSpine, s);
    lastLabel = e.label;
  }
  return { contents, spine };
}

// ---------------------------------------------------------------------------------------------
// Structure

/** A label and a heading say the same thing: equal, or equal but for a number in front, or a cut-down form. */
export function sameTitle(label: string, heading: string, loose = false): boolean {
  const a = key(label);
  const b = key(heading);
  if (!a || !b) return false;
  if (a === b) return true;
  const strip = (s: string) => s.replace(/^(\d+|[ivxlc]+|[a-z])(?=\p{L})/u, "");
  if (strip(a) === strip(b)) return true;
  if (a.length >= 2 && b.length >= 2 && (a.endsWith(b) || b.endsWith(a))) {
    const extra = Math.abs(a.length - b.length);
    if (extra <= 12) return true; // "chapter 1" + "the beginning", "1" + "introduction"
  }
  const shorter = a.length < b.length ? a : b;
  return shorter.length >= (loose ? 6 : 16) && (a.startsWith(b) || b.startsWith(a));
}

/** Shared words of two titles (Dice), ignoring a leading section number. */
function wordOverlap(a: string, b: string): number {
  const words = (t: string) =>
    new Set(
      norm(t)
        .toLowerCase()
        .replace(/^\s*(?:[a-z]|\d+)(?:\.\d+)*\.?\s+/u, "")
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean),
    );
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return (2 * both) / (x.size + y.size);
}

/** (WP-F3) The text opens with the label as a run-in head: the label, then ":", "." or a dash. */
export function runInHead(text: string, label: string): boolean {
  const fold = (t: string) => t.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
  const l = fold(label).replace(/[.:]$/u, "");
  if (!l || l.split(" ").length > HEADING_MAX_WORDS) return false;
  const t = fold(text);
  return t.startsWith(l) && /^\s*[.:—–]/u.test(t.slice(l.length));
}

/**
 * (WP-P) The entry names its page, not a heading on it: the target is a converter block id
 * ("p12-b1", PDF page 12), and none of the label's words of three or more letters is printed on
 * that PDF page (case and accents aside). A label with no such word is not judged.
 */
export function namesPage(pdf: PdfFacts, fragment: string | undefined, label: string): boolean {
  const m = /^p(\d+)-b\d+/u.exec(fragment ?? "");
  const page = m ? pdf.pages[Number(m[1]) - 1] : undefined;
  if (!page) return false;
  const fold = (t: string) =>
    t.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().normalize("NFC");
  const words = fold(label)
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 3);
  if (!words.length) return false;
  const printed = new Set(
    fold(page.lines.map((l) => l.text).join(" "))
      .split(/[^\p{L}]+/u)
      .filter(Boolean),
  );
  return words.every((w) => !printed.has(w));
}

/** The heading a target lands on: itself, or the first heading at the very start of it. */
function headingAt(el: El | undefined): El | undefined {
  if (!el) return undefined;
  if (headingLevel(el)) return el;
  // The first element descendant chain: section > h1, body > section > h1.
  let cur: El | undefined = el;
  for (let depth = 0; cur && depth < 4; depth++) {
    const firstEl: El | undefined = cur.children.find(
      (c): c is El =>
        typeof c !== "string" &&
        !(local(c.tag) === "span" && (c.attrs["epub:type"] ?? "").includes("pagebreak")),
    );
    if (!firstEl) return undefined;
    // Text before the first element means the target is not a heading.
    const lead = cur.children.slice(0, cur.children.indexOf(firstEl));
    if (lead.some((c) => typeof c === "string" && c.trim())) return undefined;
    if (headingLevel(firstEl)) return firstEl;
    cur = firstEl;
  }
  return undefined;
}

export function checkStructure(
  book: Book,
  pdf?: PdfFacts,
): Record<
  | "nav-on-heading"
  | "nav-nesting"
  | "heading-skips"
  | "headings-in-nav"
  | "printed-contents"
  | "landmarks"
  | "bookmarks",
  Finding[]
> {
  const onHeading: Finding[] = [];
  const nesting: Finding[] = [];
  const skips: Finding[] = [];
  const inNav: Finding[] = [];
  const printed: Finding[] = [];
  const marks: Finding[] = [];
  const bookmarks: Finding[] = [];

  // Every contents entry lands on a heading with its text.
  const navHeading = new Map<NavEntry, El>();
  for (const e of flatten(book.toc)) {
    const el = target(book, e.path, e.fragment);
    if (!el) {
      onHeading.push({ where: e.href, detail: `"${short(e.label, 40)}" lands nowhere` });
      continue;
    }
    const h = headingAt(el);
    // (WP-F3) A run-in head: the target's text opens with the entry's label and a stop or
    // colon ("Methods: We studied …"). The entry lands where the section starts.
    if (!h && runInHead(textOf(el), e.label)) continue;
    // (WP-P) A page bookmark: no word of the entry is printed on the page it lands on
    // ("Colophon", "Back cover", "Slide 3"); it names the page, and there is no heading there.
    if (!h && pdf && namesPage(pdf, e.fragment, e.label)) continue;
    if (!h) {
      onHeading.push({
        where: e.href,
        detail: `"${short(e.label, 40)}" lands on <${local(el.tag)}> "${short(textOf(el).trim(), 40)}", not a heading`,
      });
      continue;
    }
    navHeading.set(e, h);
    // A bookmark may word the heading differently ("Where is w" for "4.3.1 WHERE IS w
    // COMPUTED?"): most of its words is enough.
    if (!sameTitle(e.label, textOf(h)) && wordOverlap(e.label, textOf(h)) < 0.6)
      onHeading.push({
        where: e.href,
        detail: `"${short(e.label, 40)}" lands on <${local(h.tag)}> "${short(textOf(h).trim(), 40)}"`,
      });
  }

  // Nesting follows heading levels.
  const nest = (list: NavEntry[], parent?: El) => {
    const levels = new Set<number>();
    for (const e of list) {
      const h = navHeading.get(e);
      if (h) {
        levels.add(headingLevel(h));
        if (parent && headingLevel(h) <= headingLevel(parent))
          nesting.push({
            where: e.href,
            detail: `"${short(e.label, 40)}" (h${headingLevel(h)}) is nested under h${headingLevel(parent)} "${short(textOf(parent).trim(), 30)}"`,
          });
      }
      nest(e.children, h ?? parent);
    }
    // (Changed in fix round) an article's title as the first entry, the book's only h1 and
    // with no entries under it, beside its h2 sections: the title is not their parent.
    const head = list[0];
    const titleH = head && navHeading.get(head);
    const titleBeside =
      levels.size === 2 &&
      levels.has(1) &&
      levels.has(2) &&
      !!titleH &&
      headingLevel(titleH) === 1 &&
      !head.children.length &&
      list.slice(1).every((e) => {
        const h = navHeading.get(e);
        return !h || headingLevel(h) === 2;
      }) &&
      headings(book).filter((h) => headingLevel(h) === 1).length === 1;
    if (levels.size > 1 && !titleBeside)
      nesting.push({
        where: list[0]?.href ?? "",
        detail: `entries at one depth land on ${[...levels]
          .sort()
          .map((l) => `h${l}`)
          .join(", ")}`,
      });
  };
  nest(book.toc);

  // No skipped heading levels.
  const hs = headings(book);
  let prev = 0;
  for (const h of hs) {
    const l = headingLevel(h);
    if (prev && l > prev + 1)
      skips.push({
        where: where(book, h),
        detail: `h${prev} → h${l}: "${short(textOf(h).trim(), 40)}"`,
      });
    prev = l;
  }

  // Every heading down to the deepest level the contents uses has an entry.
  const deepest = Math.max(0, ...[...navHeading.values()].map(headingLevel));
  const listed = new Set(navHeading.values());
  for (const h of hs)
    if (headingLevel(h) <= deepest && !listed.has(h))
      inNav.push({
        where: where(book, h),
        detail: `h${headingLevel(h)} "${short(textOf(h).trim(), 50)}" has no contents entry`,
      });

  // Printed contents pages: a block with 3+ links to headings is a contents list; each such
  // link (its text, or its line's text when the link is only the page number) names its heading.
  for (const d of bodyDocs(book)) {
    const links = findAll(
      d.body,
      (e) => local(e.tag) === "a" && !!e.attrs.href && !isExternal(e.attrs.href ?? ""),
    );
    const toHeading = links
      .map((a) => {
        const r = resolveHref(d.path, a.attrs.href ?? "");
        return { a, el: target(book, r.path, r.fragment) };
      })
      // A contents entry is a short line of its own; a cross-reference in prose ("see §3.4") is not.
      .filter((x) => x.el && textOf(blockOf(x.a) ?? x.a).trim().length <= 160);
    const byBlock = new Map<El, typeof toHeading>();
    for (const x of toHeading) {
      // A table written as row blocks (div.narrow-table) is one block, as the table was; its
      // rows are not.
      const b = ancestors(x.a).find(
        (e) =>
          ["ol", "ul", "table", "div", "section", "nav", "body"].includes(local(e.tag)) &&
          !/(^|\s)narrow-(row|cell|lead)(\s|$)/.test(e.attrs.class ?? ""),
      );
      if (!b) continue;
      let list = byBlock.get(b);
      if (!list) {
        list = [];
        byBlock.set(b, list);
      }
      list.push(x);
    }
    for (const [, list] of byBlock) {
      const heads = list.filter((x) => headingAt(x.el));
      if (heads.length < 3 || heads.length < 0.6 * list.length) continue;
      for (const x of list) {
        let label = textOf(x.a).trim();
        if (!/\p{L}/u.test(label)) label = textOf(blockOf(x.a) ?? x.a).trim();
        const bare = label.replace(/[\s.·…_-]*(\d+|[ivxlcdm]+)\s*$/i, "").trim();
        const h = headingAt(x.el);
        if (!h) {
          printed.push({
            where: where(book, x.a),
            detail: `"${short(label, 40)}" lands on <${local((x.el as El).tag)}>, not a heading`,
          });
          continue;
        }
        if (!sameTitle(label, textOf(h)) && !(bare && sameTitle(bare, textOf(h))))
          printed.push({
            where: where(book, x.a),
            detail: `"${short(label, 40)}" lands on "${short(textOf(h).trim(), 40)}"`,
          });
      }
    }
  }

  // Landmarks: a cover and a contents mark that land somewhere, and no "start here" mark
  // (W-105: every book opens at its first page).
  const types = (t: string) => book.landmarks.filter((l) => l.type.split(/\s+/).includes(t));
  if (!types("cover").length) marks.push({ where: "landmarks", detail: "no cover landmark" });
  if (!types("toc").length)
    marks.push({ where: "landmarks", detail: "no contents (toc) landmark" });
  for (const l of [...types("cover"), ...types("toc")])
    if (!book.files.has(l.path) || (l.fragment && !book.ids.has(`${l.path}#${l.fragment}`)))
      marks.push({ where: l.href, detail: `${l.type} landmark lands nowhere` });
  for (const l of types("bodymatter"))
    marks.push({ where: l.href, detail: "a start (bodymatter) landmark moves the first open" });
  if (book.guide.includes("text"))
    marks.push({ where: "guide", detail: 'a start (guide "text") reference moves the first open' });

  // Every PDF bookmark is in the contents (W-159: but a file, a code or a placeholder name).
  if (pdf) {
    const labels = flatten(book.toc).map((e) => e.label);
    for (const t of pdf.outline)
      if (key(t) && !junkEntryTitle(t) && !labels.some((l) => sameTitle(l, t, true)))
        bookmarks.push({
          where: "outline",
          detail: `bookmark "${short(t, 50)}" is not in the contents`,
        });
  }

  return {
    "nav-on-heading": onHeading,
    "nav-nesting": nesting,
    "heading-skips": skips,
    "headings-in-nav": inNav,
    "printed-contents": printed,
    landmarks: marks,
    bookmarks,
  };
}

// ---------------------------------------------------------------------------------------------
// All of them

export interface CheckInput {
  book: Book;
  pdf?: PdfFacts;
  /** The converter's pages (lines and floats), for the bleed check and float text. */
  pages?: BleedPage[];
  /** The document's script (ISO 15924) when the corpus knows it, for the script check. */
  script?: string;
  /** WP-K: the converter's drop ledger, for the content-lost check. */
  ledger?: Ledger;
  /** WP-K: pictures the book keeps (figures, the cover page), page points. */
  pictures?: FloatBox[];
}

export function runChecks(input: CheckInput): Partial<Record<CheckName, Finding[]>> {
  const { book, pdf, pages } = input;
  const sc = checkScript(book, input.script);
  const out: Partial<Record<CheckName, Finding[]>> = {
    "link-text": checkLinkText(book),
    "link-targets": checkLinkTargets(book),
    "page-list": checkPageList(book),
    "style-mid-word": checkStyleMidWord(book),
    script: sc.script,
    "script-form": sc.form,
  };
  const ord = checkOrder(book);
  out["contents-order"] = ord.contents;
  out["spine-order"] = ord.spine;
  Object.assign(out, checkStructure(book, pdf));
  if (pdf) {
    const floats: FloatBox[] = (pages ?? []).flatMap((p) =>
      (p.floats ?? []).map((f) => ({ pageIndex: p.index, ...(f.crop ?? f.box) })),
    );
    const hidden = (input.ledger?.drops ?? [])
      .filter((d) => d.kind === "clipped")
      .map((d) => d.text);
    const t = checkText(book, pdf, floats, hidden);
    // Not compared: the reason is kept as a finding that counts for nothing.
    if (t.skipped)
      t.missing.push({ where: "book", detail: `not compared: ${t.skipped}`, count: 0 });
    out["text-missing"] = t.missing;
    out["text-extra"] = t.extra;
    // WP-K: lost content, with the drop ledger.
    if (input.ledger) {
      const lost = checkLost(book, pdf, input.ledger, [...floats, ...(input.pictures ?? [])]);
      if (lost.skipped)
        lost.missing.push({ where: "book", detail: `not compared: ${lost.skipped}`, count: 0 });
      else
        lost.missing.unshift({
          where: "book",
          detail: `${lost.unexplained} of ${lost.pdfWords} PDF words unexplained (${lost.explained} explained by the drop ledger)`,
          count: 0,
        });
      out["content-lost"] = lost.missing;
      out["drop-suspicious"] = lost.suspicious;
    }
    out.centred = checkCentred(book, pdf);
    out["word-order"] = checkWordOrder(book, pdf, floats);
    out["replaced-glyph"] = checkReplacedGlyphs(book, pdf);
    out["broken-text"] = checkBrokenText(book);
  }
  if (pages) {
    out.bleed = checkBleed(pages);
    out["display-text"] = checkDisplayText(pages);
  }
  return out;
}

/** Findings per check as numbers (text checks count words). */
export function tally(
  r: Partial<Record<CheckName, Finding[]>>,
): Partial<Record<CheckName, number>> {
  const out: Partial<Record<CheckName, number>> = {};
  for (const [k, v] of Object.entries(r) as Array<[CheckName, Finding[]]>)
    out[k] = v.reduce((s, f) => s + (f.count ?? 1), 0);
  return out;
}
