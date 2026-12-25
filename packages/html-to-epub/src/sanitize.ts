// The strict allow-list sanitiser: walks the article DOM and writes XHTML that only uses the
// elements and attributes below, with a valid content model (blocks never inside phrasing,
// links never nested). No scripts, styles, forms, iframes, event handlers or classes survive.
//
// Images are not written here: each becomes a token (\u0001n\u0001) and the converter puts
// the final <img> (or a placeholder) in once the image has been fetched.

import {
  all,
  classAndId,
  GALLERY_MARK,
  isElement,
  LARGER_MARK,
  linkDensity,
  PICTURE_PAGE_MARK,
  SMALLER_MARK,
  smallerOf,
  TEXT,
  TREE_MARK,
  tag,
  textOf,
} from "./dom.ts";
import { emojiAsText } from "./emoji.ts";
import { type Note, opensWithLabel } from "./footnotes.ts";
import { KEEP_TEX, mathLine, TEX_MARK, TEX_SIGN, texLine, texOf } from "./math.ts";
import { BOX_PITCH, DESCRIPTION, TOP_RANK } from "./preclean.ts";
import { SVG_MARK } from "./svg.ts";

export interface ImageRef {
  url: string;
  alt: string;
  /** Inside a link: a placeholder must not be a link itself. */
  inLink: boolean;
  /** Width and height attributes from the page, when given. */
  w?: number;
  h?: number;
  /** The page's lead image, added before the text: dropped rather than linked if unusable. */
  lead?: boolean;
  /** The page's lead image standing in for the picture beside the headline, if that fails. */
  standIn?: boolean;
  /** Smaller copies from the page's srcset, widest first, tried when `url` cannot be fetched. */
  smaller?: string[];
  /** A formula set as a picture (formulaPicture). */
  formula?: boolean;
  /** Larger copies the page links to, tried when `url` turns out a thumbnail. */
  larger?: string[];
  /** The picture's own page on the site, whose picture is the larger copy. */
  picturePage?: string;
}

export interface Heading {
  level: number;
  text: string;
  id: string;
  /** The page's own rank (1 for an h1), before the ranks are set to start at 2. */
  rank?: number;
  /** The heading of a part, not a section (a group of a list, a fold's label): not in the contents. */
  minor?: boolean;
}

export interface Sanitised {
  body: string;
  notes: string;
  images: ImageRef[];
  headings: Heading[];
  stats: {
    paragraphs: number;
    codeBlocks: number;
    tables: number;
    footnotes: number;
    embeds: number;
  };
}

/**
 * A label set straight before its value ("kcal" then "354", "Servings" then "4"): sites space
 * them apart with CSS only, so the words would run together. A `<label>` or an element whose
 * class name ends in "label", followed at once by a letter or digit, gets a space after it.
 */
function labelBeforeValue(el: Element): boolean {
  if (tag(el) !== "label" && !/label(\s|$)/i.test(el.getAttribute("class") ?? "")) return false;
  if (!/[\p{L}\p{N}]$/u.test(textOf(el))) return false;
  let next = el.nextSibling;
  while (next && next.nodeType !== TEXT && !isElement(next)) next = next.nextSibling;
  return !!next && /^[\p{L}\p{N}]/u.test(next.textContent ?? "");
}

/**
 * Unwrapped flow (a list item's content) gives the phrasing of a block it holds as is: a block
 * set after phrasing, or phrasing after a block's phrasing ("8g" then a box saying "low"),
 * starts a new line, not the same word.
 */
/** A numbered list's marks when not digits, from its `type` ("a", "I"; `listTypes` in
 * preclean.ts sets it from the list's own style), as a stylesheet class. */
function listKind(el: Element): string | undefined {
  return LIST_KINDS.get(el.getAttribute("type") ?? "");
}
const LIST_KINDS = new Map([
  ["a", "lower-alpha"],
  ["A", "upper-alpha"],
  ["i", "lower-roman"],
  ["I", "upper-roman"],
]);

function lineBreak(out: string, next: string): string {
  if (!out || !next || out.endsWith("\n") || /^\s/.test(next) || /\s$|<br\/>$/.test(out)) return "";
  return /^<(p|h[1-6]|ul|ol|dl|blockquote|pre|figure|table|hr|div|aside|section)[\s>]/.test(next)
    ? ""
    : "<br/>";
}

/** A heading's words with its numbers taken out ("Step 3" → "step"). */
const labelWords = (h: Element) =>
  textOf(h)
    .toLowerCase()
    .replace(/[\p{N}\p{P}\s]+/gu, " ")
    .trim();

/**
 * A heading at the head of a list item that only numbers it ("Step 1", "Step 2"): the items of
 * the list carry headings that differ only by their numbers. It is the item's label, not a
 * section, so it is set as bold text at the item's head and kept out of the contents (a recipe
 * would list every step there). Headings that name something ("1. The harbour") stay.
 */
function numberedLabel(h: Element): boolean {
  const li = h.parentElement;
  if (!li || tag(li) !== "li" || li.firstElementChild !== h || !/\p{N}/u.test(textOf(h)))
    return false;
  const words = labelWords(h);
  if (words.split(" ").filter(Boolean).length > LABEL_WORDS) return false;
  const list = li.parentElement;
  if (!list) return false;
  const same = Array.from(list.children).filter((item) => {
    const first = item.firstElementChild;
    return tag(item) === "li" && !!first && tag(first) === tag(h) && labelWords(first) === words;
  });
  return same.length >= 2;
}
/**
 * A card for another page set in the text (a live post's "read more" story): a heading whose
 * whole text is one link to another page, followed by a short blurb (CARD_BLURB_WORDS at
 * most, in one paragraph) and nothing else before its box ends; a heading alone in its box (a
 * wiki's linked section title in its heading wrapper) is no card. A card is no section of the
 * text, so it is set as a bold line, not a heading in the contents.
 */
function cardTitle(h: Element): boolean {
  const links = Array.from(h.querySelectorAll("a[href]"));
  const a = links[0];
  if (links.length !== 1 || !a || textOf(a).trim() !== textOf(h).trim()) return false;
  if (!/^https?:/i.test(a.getAttribute("href") ?? "")) return false;
  const after: Element[] = [];
  for (let n = h.nextElementSibling; n; n = n.nextElementSibling) after.push(n);
  const blurb = after[0];
  if (after.length !== 1 || !blurb) return false;
  return (
    tag(blurb) === "p" && textOf(blurb).split(/\s+/).filter(Boolean).length <= CARD_BLURB_WORDS
  );
}
/**
 * A kicker: a heading of a word or two (KICKER_WORDS at most) set straight over a heading of a
 * higher rank in the same box ("Deep Dive" over the question it answers). It labels that
 * heading's part, so it is a bold line, not a section of its own (which would be empty).
 */
function kicker(h: Element): boolean {
  if (textOf(h).trim().split(/\s+/).length > KICKER_WORDS) return false;
  const next = h.nextElementSibling;
  const head = next && /^h[1-6]$/.test(tag(next)) ? next : next?.firstElementChild;
  return !!head && /^h[1-6]$/.test(tag(head)) && Number(tag(head)[1]) < Number(tag(h)[1]);
}
/**
 * A group's heading: a heading followed at once by a box (a div) that opens with a
 * heading of the same rank ("Examples of …" over a box of examples, each "Example 1 of 5: …").
 * The page sets the group's title and its items' titles at one rank, so the group's would be
 * an empty section; its items' headings belong under it. Returns those headings: the first
 * heading of each box of the run of such boxes after it.
 */
function groupedHeadings(h: Element): Element[] {
  const out: Element[] = [];
  // A heading linking to another page names an item (a numbered card for it), not a group.
  if (h.querySelector("a[href]")) return out;
  const opening = (box: Element): Element | undefined => {
    const boxes = [box];
    let first = box.firstElementChild;
    // Readability makes a box of one heading a paragraph around it.
    while (first && /^(div|section|p)$/.test(tag(first))) {
      boxes.push(first);
      first = first.firstElementChild;
    }
    if (!first || tag(first) !== tag(h)) return undefined;
    // A box labelled by its heading (aria-labelledby) is a section of its own, a peer (a page
    // of sections, one left empty by a paywall).
    const id = first.getAttribute("id");
    if (id && boxes.some((b) => b.getAttribute("aria-labelledby") === id)) return undefined;
    return first;
  };
  // Boxes are divs: a <section> that opens with a heading is a section of its own, a peer (a
  // page of sections, one left empty by a paywall).
  for (let n = h.nextElementSibling; n && tag(n) === "div"; n = n.nextElementSibling) {
    const sub = opening(n);
    if (!sub) break;
    // A box under a heading of its own title (a card for the item the heading names) is the
    // heading's item, not a group's member.
    const own = textOf(sub).replace(/\s+/g, " ").trim().toLowerCase();
    if (own && textOf(h).replace(/\s+/g, " ").toLowerCase().includes(own)) break;
    out.push(sub);
  }
  return out;
}
/** A heading whose whole text is its links' text. */
function linkTitle(h: Element): boolean {
  const linked = Array.from(h.querySelectorAll("a[href]"))
    .map((a) => textOf(a))
    .join("")
    .replace(/\s+/g, "");
  return !!linked && linked === textOf(h).replace(/\s+/g, "");
}

/** Most words in a kicker (kicker). */
const KICKER_WORDS = 3;

/** Most words in a card's blurb (cardTitle). */
const CARD_BLURB_WORDS = 40;

/** Words (other than its number) a numbering heading may hold: "Step", "Schritt", "Stage". */
const LABEL_WORDS = 1;

/**
 * An address a reader app can open (W-1954): a browser forgives a bare "%", a space, a square
 * bracket, a brace, a bar or a backslash after the host, but they are not allowed there in an
 * EPUB. Written as their codes, they lead to the same page.
 */
function openableUrl(href: string): string {
  const host = /^https?:\/\/[^/?#]*/i.exec(href)?.[0] ?? "";
  const rest = href
    .slice(host.length)
    .replace(/%(?![0-9A-Fa-f]{2})/g, "%25")
    .replace(/[[\]<>"{}|\\^`\s]/g, (c) => encodeURIComponent(c));
  return host + rest;
}

/** Phrasing tags that sites also use as boxes (blockish). */
const WRAPPERS = new Set(["span", "a", "label", "b", "strong", "em", "i", "small", "u"]);
/** Blocks of text such a wrapper may hold. */
const TEXT_BLOCKS = "h1, h2, h3, h4, h5, h6, p, ul, ol, dl, table, pre, blockquote";
/** TEXT_BLOCKS without the paragraph (blockish, for emphasis tags). */
const STRUCTURE_BLOCKS = "h1, h2, h3, h4, h5, h6, ul, ol, dl, table, pre, blockquote";
/** Emphasis tags among WRAPPERS. */
const EMPHASIS = new Set(["b", "strong", "em", "i", "small", "u"]);

const BLOCK_TAGS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "dl",
  "blockquote",
  "pre",
  "figure",
  "table",
  "hr",
  "div",
  "section",
  "article",
  "main",
  "header",
  "footer",
  "aside",
  "center",
  "address",
  "details",
  "summary",
  "hgroup",
  "fieldset",
  "figcaption",
  "li",
  "dt",
  "dd",
  "caption",
  "tr",
  "td",
  "th",
  "tbody",
  "thead",
  "tfoot",
  "legend",
  "menu",
  "dialog",
  "search",
]);
const INLINE_KEEP: Record<string, string> = {
  em: "em",
  i: "i",
  strong: "strong",
  b: "b",
  u: "u",
  s: "s",
  strike: "s",
  del: "del",
  ins: "ins",
  mark: "mark",
  small: "small",
  sub: "sub",
  sup: "sup",
  q: "q",
  cite: "cite",
  abbr: "abbr",
  dfn: "dfn",
  code: "code",
  kbd: "kbd",
  samp: "samp",
  var: "var",
  tt: "code",
};
const DROP = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "option",
  "nav",
  "svg",
  "canvas",
  "map",
  "area",
  "head",
  "meta",
  "link",
  "title",
  "object",
  "embed",
  "iframe",
  "video",
  "audio",
  "source",
  "track",
  "picture",
  "dialog",
  "menu",
  "slot",
  "frame",
  "frameset",
  "applet",
  "param",
  "base",
  "rp",
]);
const CODE_FURNITURE =
  /(example-header|code-header|codeblock-header|code-toolbar__|language-name|copy-?button|clipboard|code-lang|highlight-title)/i;
const CREDIT =
  /(^|[\s_-])(credit|credits|source|copyright|attribution|photographer|courtesy|photo-?by)([\s_-]|$)/i;
const CAPTION =
  /(^|[\s_-])(caption|figcaption|wp-caption-text|image-caption|photo-caption|media-caption|credit|thumbcaption|gallery-caption)([\s_-]|$)/i;
const LINE_NUMBER =
  /(^|[\s_-])(line-?numbers?|linenos?|lineno|gutter|ln-num|hljs-ln-numbers|blob-num|line-number)([\s_-]|$)/i;

// The characters XML 1.0 forbids, and lone surrogates.
const INVALID_XML =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these are exactly the forbidden ones.
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function escapeText(s: string): string {
  return s
    .replace(INVALID_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, "&quot;");
}

/** Inline wrappers a picture may sit in at the start of a paragraph. */
const PICTURE_WRAP = "(?:a|b|strong|i|em|span|small|big|u|s|mark|cite|q|sub|sup)";
const PARAGRAPH = /<p(\s[^>]*)?>([\s\S]*?)<\/p>/g;
const LEADS_WITH_PICTURE = new RegExp(`^(?:\\s|<${PICTURE_WRAP}\\b[^>]*>)*<img\\b`);
const NOT_PICTURE = new RegExp(`<img\\b[^>]*>|</?${PICTURE_WRAP}\\b[^>]*>|<br\\s*/?>|\\s+`, "g");

/**
 * Marks the paragraphs that open with a picture, once pictures are in the XHTML. Readers indent
 * a paragraph's first line (KOReader's default stylesheet: 1.2em), and a picture opening it
 * starts after the indent, so one as wide as the text runs off the screen's edge and is cut
 * off. `picture` marks a paragraph of pictures only (laid out like a figure: no indent,
 * centred), `picture-first` one whose text follows the picture (no indent). Other paragraphs
 * are left exactly as they are.
 */
export function markPictureParagraphs(html: string): string {
  return html.replace(PARAGRAPH, (whole, attrs: string | undefined, inner: string) => {
    if (!LEADS_WITH_PICTURE.test(inner)) return whole;
    const only = inner.replace(NOT_PICTURE, "") === "";
    const cls = only ? "picture" : "picture-first";
    const a = attrs ?? "";
    const withClass = /\sclass="/.test(a)
      ? a.replace(/\sclass="([^"]*)"/, (_, c: string) => ` class="${c} ${cls}"`)
      : `${a} class="${cls}"`;
    return `<p${withClass}>${inner}</p>`;
  });
}

/** A line that only credits a picture ("Photo: X", "(Image credit: X)", "© X"). */
const CREDIT_LINE =
  /^[([]?\s*(©|\(c\)|(image|photo(graph)?|picture|illustration)s?\s*(credit|courtesy|by)?\s*[:\-–]|(image |photo |picture )?(credits?|courtesy)\b)/i;
/** The longest caption line weighed for a copy, and the longest credit line. */
const CAPTION_LINE_CHARS = 400;
const CREDIT_LINE_CHARS = 80;
/** A block the book's text is written in, one a line: a paragraph, or a figure ending in its caption. */
const CAPTION_AT_END = /<figcaption>((?:(?!<\/?figcaption)[\s\S])*)<\/figcaption><\/figure>$/;
const WHOLE_P = /^<p(?: class="([^"]*)")?>((?:(?!<\/?p[\s>])[\s\S])*)<\/p>$/;
const CAPTION_ONLY_FIGURE =
  /^<figure(?: class="[^"]*")?><figcaption>((?:(?!<\/?figcaption)[\s\S])*)<\/figcaption><\/figure>$/;

/**
 * A figure that shows one picture two or more times (a small copy and the one a press enlarges,
 * a copy in its caption) shows it once, with the longest description (W-2002). A figure with a
 * table or with other pictures stays as it is.
 */
export function oncePerFigure(body: string, removed: string[]): string {
  return body.replace(/<figure\b(?:(?!<\/?figure\b)[\s\S])*<\/figure>/g, (figure) => {
    const pictures = figure.match(/<img [^>]*>/g) ?? [];
    const at = (img: string) => / src="([^"]*)"/.exec(img)?.[1];
    if (pictures.length < 2 || new Set(pictures.map(at)).size > 1 || /<table\b/.test(figure))
      return figure;
    const alt = (img: string) => / alt="([^"]*)"/.exec(img)?.[1] ?? "";
    const best = pictures.reduce((a, b) => (alt(b).length > alt(a).length ? b : a));
    let shown = false;
    removed.push(`the same picture again in its figure "${alt(best).slice(0, 60)}"`);
    return figure
      .replace(/<img [^>]*>/g, () => {
        if (shown) return "";
        shown = true;
        return best;
      })
      .replace(/<a [^>]*>\s*<\/a>/g, "")
      .replace(/<figcaption>\s+/g, "<figcaption>");
  });
}

/**
 * A caption line read twice in a row (W-1320): a picture's caption, then the same words again
 * on the next line (the page's caption beside the copy taken for the lead picture, a video's
 * credit written once for its figure and once from its caption box, two copies of a credit).
 * The copy goes; the first stays with its picture. A caption is a figure's, a caption line
 * (`p.caption`), or a line that only credits a picture. The same caption under two pictures
 * stays: a picture stands between them.
 */
export function dropRepeatedCaptionLines(html: string, removed: string[]): string {
  const words = (s: string) =>
    s
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;|&#160;/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  const lines = html.split("\n");
  // A paragraph's words, and whether it is a caption line; none for a picture paragraph.
  const para = (line: string): { text: string; caption: boolean } | undefined => {
    const p = WHOLE_P.exec(line);
    if (!p || /<img\b/.test(p[2] ?? "")) return undefined;
    return { text: words(p[2] ?? ""), caption: /(^|\s)caption(\s|$)/.test(p[1] ?? "") };
  };
  // The caption a line ends with: a figure's, or the line itself.
  const ending = (line: string) => {
    const fig = CAPTION_AT_END.exec(line);
    return fig ? { text: words(fig[1] ?? ""), caption: true } : para(line);
  };
  // A line that may be a copy: a paragraph, or a figure holding only its caption.
  const copy = (line: string) => {
    const fig = CAPTION_ONLY_FIGURE.exec(line);
    return fig ? { text: words(fig[1] ?? ""), caption: true } : para(line);
  };
  const out: string[] = [];
  let last: { text: string; caption: boolean } | undefined;
  for (const line of lines) {
    if (!line.trim()) {
      out.push(line);
      continue;
    }
    const c = copy(line);
    if (
      last &&
      c?.text &&
      c.text === last.text &&
      c.text.length <= CAPTION_LINE_CHARS &&
      (last.caption ||
        c.caption ||
        (c.text.length <= CREDIT_LINE_CHARS && CREDIT_LINE.test(c.text)))
    ) {
      removed.push(`repeated caption "${c.text.slice(0, 40)}"`);
      continue;
    }
    last = ending(line);
    out.push(line);
  }
  return out.join("\n");
}

export interface SanitiseOptions {
  title: string;
  notes: Map<string, Note>;
  notesHeading?: string;
  /** Author names: an image whose alt is one is a portrait, not content. */
  authors?: string[];
}

export function sanitise(article: Element, opts: SanitiseOptions): Sanitised {
  return new Sanitiser(article, opts).run();
}

class Sanitiser {
  images: ImageRef[] = [];
  headings: Heading[] = [];
  stats = { paragraphs: 0, codeBlocks: 0, tables: 0, footnotes: 0, embeds: 0 };
  private wanted = new Set<string>();
  private idMap = new Map<string, string>();
  private usedIds = new Set<string>();
  private headingShift = 0;
  private titleDropped = false;
  private refCount = new Map<string, number>();
  private noteOrder: string[] = [];
  private inLink = 0;
  private inNotes = false;
  /** Inside a list's group heading or a fold's label: headings there are minor. */
  private minor = 0;
  /** A fold's kicker: a heading set over the fold's own heading ("Deep dive" over a question). */
  private kickers = new Set<Element>();
  /** Headings under a group's heading of the same rank (groupedHeadings): set a rank lower. */
  private grouped = new Set<Element>();

  private article: Element;
  private opts: SanitiseOptions;

  constructor(article: Element, opts: SanitiseOptions) {
    this.article = article;
    this.opts = opts;
    for (const a of all(article, 'a[href^="#"]')) {
      if (a.hasAttribute("data-h2e-noteref")) continue;
      let f = (a.getAttribute("href") ?? "").slice(1);
      try {
        f = decodeURIComponent(f);
      } catch {}
      if (f) this.wanted.add(f);
    }
    const levels = all(article, "h1, h2, h3, h4, h5, h6")
      .filter((h) => !this.isTitle(h))
      .map((h) => Number(tag(h)[1]));
    const min = levels.length ? Math.min(...levels) : 2;
    this.headingShift = 2 - min;
  }

  run(): Sanitised {
    let body = markContinuations(this.flow(this.article, true));
    let notes = "";
    if (this.noteOrder.length) {
      const items: Array<{ group?: string; html: string; rank: number; at: number }> = [];
      this.inNotes = true;
      const done = new Set<string>();
      // A list's rank is its first cited note's; a list is written whole, in the page's order
      // (W-1801), a note without a list where it is first cited.
      const ranks = new Map<number, number>();
      const write = (key: string, note: Note, rank: number) => {
        if (done.has(key)) return;
        done.add(key);
        dropPrintedLabel(note);
        const content = markContinuations(this.flow(note.content, false)).trim();
        const cited = (this.refCount.get(key) ?? 0) > 0;
        const label = escapeText(note.label);
        const mark = cited
          ? `<a class="note-label" href="#fnref-${key}">${label}</a> `
          : label
            ? `<span class="note-label">${label}</span> `
            : "";
        items.push({
          group: note.group,
          html: `<li id="fn-${key}" epub:type="footnote">${mark}${content}</li>`,
          rank,
          at: note.list === undefined ? 0 : (note.listAt ?? 0),
        });
      };
      for (const [i, key] of this.noteOrder.entries()) {
        const note = this.opts.notes.get(key);
        if (!note) continue;
        if (note.list !== undefined && !ranks.has(note.list)) ranks.set(note.list, i);
        write(key, note, note.list === undefined ? i : (ranks.get(note.list) ?? i));
      }
      for (const note of [...this.opts.notes.values()])
        if (note.list !== undefined && ranks.has(note.list))
          write(note.key, note, ranks.get(note.list) ?? 0);
      items.sort((a, b) => a.rank - b.rank || a.at - b.at);
      this.inNotes = false;
      const heading =
        this.opts.notesHeading && this.opts.notesHeading.length < 40
          ? this.opts.notesHeading
          : "Notes";
      // Notes from two or more titled lists ("Notes" and "Sources"): a list under each title,
      // in the order the page gives the lists. Under the notes' heading, or each title a
      // heading of its own when one of them is that heading.
      const groups = [...new Set(items.map((i) => i.group))];
      if (groups.length >= 2 && groups.every((g) => g && g.length < 40)) {
        const at = (g: string | undefined) =>
          Math.min(
            ...[...this.opts.notes.values()]
              .filter((n) => n.group === g)
              .map((n) => n.groupAt ?? 0),
          );
        groups.sort((a, b) => at(a) - at(b));
        const top = groups.includes(heading);
        let out = top ? "" : `<h2 id="h-notes">${escapeText(heading)}</h2>\n`;
        if (!top) this.headings.push({ level: 2, text: heading, id: "h-notes" });
        groups.forEach((g, n) => {
          const id = n === 0 && top ? "h-notes" : `h-notes-${n + 1}`;
          const level = top ? 2 : 3;
          out += `<h${level} id="${id}">${escapeText(g as string)}</h${level}>\n<ol class="notes">\n${items
            .filter((i) => i.group === g)
            .map((i) => i.html)
            .join("\n")}\n</ol>\n`;
          this.headings.push({ level, text: g as string, id });
        });
        notes = `<section class="notes" epub:type="endnotes" id="notes">\n${out}</section>`;
      } else {
        notes = `<section class="notes" epub:type="endnotes" id="notes">\n<h2 id="h-notes">${escapeText(heading)}</h2>\n<ol class="notes">\n${items.map((i) => i.html).join("\n")}\n</ol>\n</section>`;
        this.headings.push({ level: 2, text: heading, id: "h-notes" });
      }
    }
    // Internal links whose target didn't survive become plain text (EPUBCheck RSC-012).
    const ids = new Set([...`${body}${notes}`.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    const fix = (s: string) =>
      s.replace(/<a href="#([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g, (m, id: string, _a, inner: string) =>
        ids.has(id) ? m : inner,
      );
    // Emoji no e-reader font draws: decoration dropped, the others named (src/emoji.ts).
    body = emojiAsText(fix(body));
    notes = emojiAsText(fix(notes));
    return { body, notes, images: this.images, headings: this.headings, stats: this.stats };
  }

  private isTitle(h: Element): boolean {
    return norm(withoutEmoji(textOf(h))) === norm(withoutEmoji(this.opts.title));
  }

  private idFor(el: Element): string | undefined {
    for (const raw of [el.getAttribute("id"), tag(el) === "a" ? el.getAttribute("name") : null]) {
      if (!raw || !this.wanted.has(raw)) continue;
      if (this.idMap.has(raw)) continue; // only the first element with an id keeps it
      let id = `a-${raw.replace(/[^A-Za-z0-9_.-]/g, "_")}`;
      while (this.usedIds.has(id)) id += "_";
      this.usedIds.add(id);
      this.idMap.set(raw, id);
      return id;
    }
    return undefined;
  }

  private skip(el: Element): boolean {
    const t = tag(el);
    if (DROP.has(t)) return true;
    if (el.hasAttribute("data-h2e-notes") && !this.inNotes) return true;
    if (el.hasAttribute("data-h2e-note") && !this.inNotes) return true;
    if (CODE_FURNITURE.test(classAndId(el)) && textOf(el).length < 40 && !el.querySelector("pre"))
      return true;
    return false;
  }

  /** Flow content: blocks, with stray phrasing wrapped in <p> when `wrap` is set. */
  flow(parent: Node, wrap: boolean): string {
    let out = "";
    let buf = "";
    let from: Node[] = [];
    const flush = () => {
      const t = tidyInline(buf);
      const nodes = from;
      buf = "";
      from = [];
      if (!t) return;
      // The same paragraph, after its display formula (W-1823).
      const goesOn = isElement(parent) && tag(parent) === "p" && endsWithFormula(out);
      if (wrap) {
        if (nodes.some(holdsFormula) && onlyFormula(nodes)) {
          out += `<p class="formula">${t}</p>\n`;
          this.stats.paragraphs++;
        } else if (onlyImages(t)) out += `<figure>${t}</figure>\n`;
        else {
          out += `<p${goesOn ? ' class="goes-on"' : ""}>${t}</p>\n`;
          this.stats.paragraphs++;
        }
      } else out += lineBreak(out, t) + t;
    };
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === TEXT) {
        let text = collapse(child.textContent ?? "");
        // The comma or full stop after a display formula stands on its line.
        const stop = !buf && endsWithFormula(out) ? /^\s*([.,;:]+)(?=\s|$)/.exec(text) : null;
        if (stop) {
          out = `${out.slice(0, -"</p>\n".length)}${stop[1]}</p>\n`;
          text = text.slice(stop[0].length);
        }
        buf += escapeText(text);
        from.push(child);
        continue;
      }
      if (!isElement(child) || this.skip(child)) continue;
      const t = tag(child);
      if (BLOCK_TAGS.has(t) || this.blockish(child)) {
        flush();
        const b = this.block(child, wrap);
        out += wrap ? b : lineBreak(out, b) + b;
      } else {
        buf += this.inline(child);
        from.push(child);
      }
    }
    flush();
    return out;
  }

  /** Inline elements that act as blocks: display-block code, lone images in a figure-ish span. */
  private blockish(el: Element): boolean {
    const t = tag(el);
    if (t === "code" && (el.textContent ?? "").includes("\n") && !el.closest("p, li, td, th"))
      return true;
    if (t === "math" && el.getAttribute("display") === "block") return true;
    if (el.hasAttribute(TEX_MARK)) {
      // A display in the middle of a paragraph stands on its own line (W-1823).
      const p = el.closest("p");
      return (
        el.getAttribute(TEX_MARK) === "display" && !el.closest("td, th") && !(p && onlyFormula([p]))
      );
    }
    // A custom element (web component: the tag has a hyphen) holding headings, paragraphs or
    // lists is a container, not phrasing: flattening it would run them into one paragraph.
    if (t.includes("-") && Array.from(el.querySelectorAll("*")).some((d) => BLOCK_TAGS.has(tag(d))))
      return true;
    // So too a phrasing wrapper with no address (a span round a card's title heading, a link
    // target left open) that holds a heading or another block of text.
    // An emphasis tag counts only round a heading, list, table or code: the paragraphs Readability
    // makes from line breaks inside bold or italic text are still one run of emphasis.
    if (WRAPPERS.has(t) && !(t === "a" && el.hasAttribute("href")))
      return !!el.querySelector(EMPHASIS.has(t) ? STRUCTURE_BLOCKS : TEXT_BLOCKS);
    return false;
  }

  private block(el: Element, wrap: boolean): string {
    const t = tag(el);
    const id = this.idFor(el);
    const idAttr = id ? ` id="${id}"` : "";
    switch (t) {
      case "p": {
        if (el.hasAttribute("data-h2e-embed")) {
          this.stats.embeds++;
          return `<p class="embed"${idAttr}>${tidyInline(this.inlineChildren(el))}</p>\n`;
        }
        // Readability turns <div><h2>…</h2></div> into <p><h2>…</h2></p>: treat as flow.
        if (Array.from(el.children).some((c) => BLOCK_TAGS.has(tag(c)) || this.blockish(c))) {
          return `${id ? `<div${idAttr}></div>\n` : ""}${this.flow(el, wrap)}`;
        }
        const inner = tidyInline(this.inlineChildren(el));
        if (!inner) return id ? `<div${idAttr}></div>\n` : "";
        if (el.querySelector(FORMULA_NODES) && onlyFormula([el])) {
          this.stats.paragraphs++;
          return `<p class="formula"${idAttr}>${inner}</p>\n`;
        }
        if (onlyImages(inner)) return `<figure${idAttr}>${inner}</figure>\n`;
        this.stats.paragraphs++;
        // Lines kept as written (verse, an address) from a whole-document caller (document.ts).
        const lines = el.hasAttribute("data-h2e-lines") ? ' class="lines"' : "";
        return `<p${lines}${idAttr}>${inner}</p>\n`;
      }
      case "h1":
      case "h2":
      case "h3":
      case "h4":
      case "h5":
      case "h6": {
        if (!this.titleDropped && this.isTitle(el)) {
          this.titleDropped = true;
          return "";
        }
        const inner = tidyInline(headingWithoutEmoji(this.inlineChildren(el)));
        if (!inner) return "";
        if (numberedLabel(el) || cardTitle(el) || this.kickers.has(el) || kicker(el)) {
          this.stats.paragraphs++;
          return `<p${idAttr}><strong>${inner}</strong></p>\n`;
        }
        // A group's heading over boxes that each open with a heading of its own rank ("Examples
        // of …" over "Example 1 of 5: …"): those headings go one rank down, under it.
        for (const sub of groupedHeadings(el)) this.grouped.add(sub);
        const shift = this.headingShift + (this.grouped.has(el) ? 1 : 0);
        const level = Math.min(6, Math.max(2, Number(t[1]) + shift));
        const hid = id ?? `h-${this.headings.length + 1}`;
        this.headings.push({
          level,
          rank: el.hasAttribute(TOP_RANK) ? 1 : Number(t[1]),
          text: withoutEmoji(textOf(el)),
          id: hid,
          ...(this.minor || el.hasAttribute("data-h2e-minor") ? { minor: true } : {}),
        });
        return `<h${level} id="${hid}">${inner}</h${level}>\n`;
      }
      case "ul":
      case "ol":
      case "menu":
        return this.list(el, idAttr);
      case "dl":
        return this.dl(el, idAttr, wrap);
      case "blockquote": {
        const inner = this.flow(el, true);
        if (!inner.trim()) return "";
        if (el.hasAttribute("data-h2e-embed")) this.stats.embeds++;
        return `<blockquote${idAttr}>\n${inner}</blockquote>\n`;
      }
      case "pre":
        return this.pre(el, idAttr);
      case "code":
        return this.pre(el, idAttr);
      case "figure":
        return this.figure(el, idAttr, wrap);
      case "table":
        return this.table(el, idAttr, wrap);
      case "hr":
        return "<hr/>\n";
      case "summary":
        // A fold's label set as headings (a kicker over a question): the headings, kept out of
        // the contents, not one run of text.
        if (el.querySelector("h1, h2, h3, h4, h5, h6")) {
          for (const h of all(el, "h1, h2, h3, h4, h5, h6").slice(0, -1)) this.kickers.add(h);
          this.minor++;
          const out = this.flow(el, true);
          this.minor--;
          return out;
        }
        return this.label(el, "summary", idAttr);
      case "legend":
      case "caption":
      case "figcaption":
        return this.label(
          el,
          t === "figcaption" || t === "caption" ? "caption" : "summary",
          idAttr,
        );
      case "math":
        return `<p class="formula"${idAttr}>${mathText(el)}</p>\n`;
      default: {
        if (el.hasAttribute(TEX_MARK)) {
          this.stats.paragraphs++;
          return `<p class="formula"${idAttr}>${texText(el)}</p>\n`;
        }
        // A discussion thread's blocks (thread.ts): the link, the opening post, each comment
        // with its depth class, and the small author · time line.
        const role = el.getAttribute("data-h2e-thread");
        if (role) return this.threadBlock(el, role, wrap);
        // Containers (div, section, li or cells out of place …): a figure when they hold one
        // image and its caption, else their content.
        const fig = this.figureLike(el);
        if (fig) return this.figure(el, idAttr, wrap, fig);
        const inner = this.flow(el, wrap);
        // A box set inside the text (keepTextBoxes in preclean.ts): set off as a box.
        if (el.hasAttribute("data-h2e-box"))
          return inner.trim() ? `<div class="box"${idAttr}>\n${inner}</div>\n` : "";
        return id ? `<div${idAttr}>\n${inner}</div>\n` : inner;
      }
    }
  }

  private label(el: Element, cls: string, idAttr: string): string {
    const inner = tidyInline(this.inlineChildren(el));
    return inner ? `<p class="${cls}"${idAttr}>${inner}</p>\n` : "";
  }

  private threadBlock(el: Element, role: string, wrap: boolean): string {
    if (role === "meta" || role === "link") {
      const inner = tidyInline(this.inlineChildren(el));
      return inner
        ? `<p class="${role === "meta" ? "comment-meta" : "thread-link"}">${inner}</p>\n`
        : "";
    }
    const inner = this.flow(el, wrap);
    if (!inner.trim()) return "";
    const depth = /^c(\d+)$/.exec(role)?.[1];
    if (role === "op") return `<div class="thread-op">\n${inner}</div>\n`;
    if (depth === undefined) return inner;
    return `<div class="comment c${Math.min(Number(depth), THREAD_INDENT)}">\n${inner}</div>\n`;
  }

  private list(el: Element, idAttr: string): string {
    const items: string[] = [];
    const groups: Array<{ items: string[]; head: string }> = [];
    let stray = "";
    for (const child of Array.from(el.childNodes)) {
      if (isElement(child) && tag(child) === "li") {
        if (this.skip(child)) continue;
        if (stray.trim()) items.push(`<li>${tidyInline(stray)}</li>`);
        stray = "";
        const lid = this.idFor(child);
        const inner = this.flow(child, false).trim();
        const value = child.getAttribute("value");
        if (inner || lid)
          items.push(
            `<li${lid ? ` id="${lid}"` : ""}${value && /^-?\d+$/.test(value) ? ` value="${value}"` : ""}>${inner}</li>`,
          );
      } else if (child.nodeType === TEXT) stray += escapeText(collapse(child.textContent ?? ""));
      else if (isElement(child) && !this.skip(child)) {
        if (/^h[1-6]$/.test(tag(child)) && textOf(child).trim() && !linkTitle(child)) {
          // A group's heading set straight in the list ("For the sauce" among the
          // ingredients): the list closes before it and opens again after, and the heading
          // stays out of the contents. A heading that is wholly a link is a card's title in a
          // list of cards for other pages: an item, as before.
          if (stray.trim()) items.push(`<li>${tidyInline(stray)}</li>`);
          stray = "";
          this.minor++;
          groups.push({ items: items.splice(0), head: this.block(child, true) });
          this.minor--;
          continue;
        }
        if (BLOCK_TAGS.has(tag(child)) || this.blockish(child)) {
          const inner = this.flow(child, false).trim();
          if (inner) items.push(`<li>${inner}</li>`);
        } else stray += this.inline(child);
      }
    }
    if (stray.trim()) items.push(`<li>${tidyInline(stray)}</li>`);
    const t = tag(el) === "ol" ? "ol" : "ul";
    const start = el.getAttribute("start");
    // A tree drawn as nested tables (treeTables in preclean.ts), set off by its lines.
    // A list lettered or numbered in roman by its type or its own style ("a.", "iv."): the
    // marks the text may refer to ("see (b)"), kept by a class the stylesheet sets.
    const kind = t === "ol" ? listKind(el) : undefined;
    // A gallery's list (pictureGalleries) holds figures: no marks beside them.
    const cls = el.hasAttribute(TREE_MARK)
      ? ' class="tree"'
      : el.hasAttribute(GALLERY_MARK)
        ? ' class="gallery"'
        : kind
          ? ` class="${kind}"`
          : "";
    const attrs = `${cls}${idAttr}${t === "ol" && start && /^-?\d+$/.test(start) ? ` start="${start}"` : ""}${t === "ol" && el.hasAttribute("reversed") ? ' reversed="reversed"' : ""}`;
    if (groups.length) {
      // Each run of items after its group's heading; the list's id and start on the first.
      let out = "";
      let at = attrs;
      const runs = [...groups.map((g) => g.items), items];
      for (const [k, run] of runs.entries()) {
        if (run.length) {
          out += `<${t}${at}>\n${run.join("\n")}\n</${t}>\n`;
          at = "";
        }
        out += groups[k]?.head ?? "";
      }
      return out;
    }
    if (!items.length) return "";
    return `<${t}${attrs}>\n${items.join("\n")}\n</${t}>\n`;
  }

  private dl(el: Element, idAttr: string, wrap: boolean): string {
    const parts: Array<[string, string]> = [];
    for (const child of Array.from(el.children)) {
      const t = tag(child);
      if (t === "dt") parts.push(["dt", tidyInline(this.inlineChildren(child))]);
      else if (t === "dd") parts.push(["dd", this.flow(child, false).trim()]);
      else if (t === "div") {
        for (const c of Array.from(child.children)) {
          if (tag(c) === "dt") parts.push(["dt", tidyInline(this.inlineChildren(c))]);
          else if (tag(c) === "dd") parts.push(["dd", this.flow(c, false).trim()]);
        }
      }
    }
    const kept = parts.filter(([, v]) => v);
    const valid = kept.length > 1 && kept[0]?.[0] === "dt" && kept[kept.length - 1]?.[0] === "dd";
    // A list of descriptions with no term is how a wiki indents a line (W-1819): an indented
    // block. One that holds only formulas is set as they are.
    if (wrap && kept.length && kept.every(([t]) => t === "dd")) {
      const dds = all(el, "dd").filter((d) => d.closest("dl") === el);
      const inner = dds.map((d) => this.flow(d, true)).join("");
      if (!inner.trim()) return "";
      if (dds.every((d) => !textOf(d).trim() || onlyFormula([d]))) return id2div(idAttr, inner);
      return `<div class="indented"${idAttr}>\n${inner}</div>\n`;
    }
    if (!valid) return this.flow(el, wrap);
    return `<dl${idAttr}>\n${kept.map(([t, v]) => `<${t}>${v}</${t}>`).join("\n")}\n</dl>\n`;
  }

  private pre(el: Element, idAttr: string): string {
    let text = codeText(el).replace(/^\n/, "").replace(/\s+$/, "");
    if (!text.trim()) return "";
    text = text.replace(/\t/g, "    ");
    this.stats.codeBlocks++;
    return `<pre${idAttr}><code>${escapeText(text)}</code></pre>\n`;
  }

  /** A container that is really a figure: one image (maybe in a link) plus a caption. */
  private figureLike(el: Element): Element | undefined {
    const imgs = all(el, "img").filter((i) => i.getAttribute("src"));
    if (imgs.length !== 1) return undefined;
    const caption = all(el, "*").find((c) => CAPTION.test(classAndId(c)) && textOf(c));
    if (!caption) return undefined;
    if (textOf(el).length > textOf(caption).length + 40) return undefined;
    return caption;
  }

  /**
   * A caption's markup, with the photo credit kept apart from the text: sites print it in its
   * own element ("The mayor after the vote Wednesday." + "Jane Doe / Photo Agency"), which would
   * otherwise run into the last word.
   */
  private captionHtml(caption: Element): string {
    const credits = all(caption, "*").filter(
      (c) =>
        CREDIT.test(classAndId(c)) &&
        textOf(c).trim() &&
        textOf(caption).trim() !== textOf(c).trim(),
    );
    // A caption with a title heading over its text (a chart's name, then what it shows): the
    // title in bold on a line of its own, not run into the first sentence.
    const kids = Array.from(caption.children);
    const head = kids[0];
    if (
      !credits.length &&
      head &&
      /^h[1-6]$/.test(tag(head)) &&
      kids.length >= 2 &&
      kids.every((k) => /^(h[1-6]|p|div)$/.test(tag(k))) &&
      !Array.from(caption.childNodes).some((n) => n.nodeType === TEXT && n.textContent?.trim())
    ) {
      const parts = kids.map((k) => tidyInline(this.inlineChildren(k))).filter(Boolean);
      const [first, ...more] = parts;
      return `<strong>${first}</strong>${more.length ? `<br/>${more.join("<br/>")}` : ""}`;
    }
    if (!credits.length) return tidyInline(this.inlineChildren(caption));
    credits.splice(
      0,
      credits.length,
      ...credits.filter((c) => !credits.some((o) => o !== c && o.contains(c))),
    );
    const parts = credits.map((c) => tidyInline(this.inlineChildren(c)));
    for (const c of credits) c.remove();
    const text = tidyInline(this.inlineChildren(caption));
    const credit = `<span class="credit">${parts.join(" ")}</span>`;
    return text ? `${text} ${credit}` : credit;
  }

  private figure(el: Element, idAttr: string, _wrap: boolean, captionEl?: Element): string {
    // A gallery: a figure of figures, two or more pictures each with its own caption (a
    // recipe's step photos with the step under each), and no picture outside them. Each
    // figure is set on its own, then the gallery's caption; read as one figure, all captions
    // but the first were lost.
    const inner = all(el, "figure").filter((f) => f.parentElement?.closest("figure") === el);
    const captioned = (f: Element) =>
      all(f, "figcaption").some((c) => c.closest("figure") === f && textOf(c).trim());
    if (
      !captionEl &&
      inner.length >= 2 &&
      inner.every((f) => f.querySelector("img") && captioned(f)) &&
      all(el, "img").every((i) => inner.some((f) => f.contains(i)))
    ) {
      let out = "";
      for (const f of inner) out += this.skip(f) ? "" : this.figure(f, "", _wrap);
      const own = all(el, "figcaption").find((c) => c.closest("figure") === el);
      const cap = own ? this.captionHtml(own) : "";
      return `${idAttr ? `<div${idAttr}></div>` : ""}${out}${cap ? `<p class="caption">${cap}</p>\n` : ""}`;
    }
    // The figure's own caption before one inside a figure nested in it (a before-and-after
    // slider repeats its pictures in a screen-reader figure captioned "Before and after
    // images"; the outer caption says what they show).
    const caption =
      captionEl ??
      all(el, "figcaption").find((c) => c.closest("figure") === el && textOf(c).trim()) ??
      el.querySelector("figcaption") ??
      all(el, "*").find((c) => CAPTION.test(classAndId(c)) && textOf(c)) ??
      undefined;
    // (A formula set as a picture in the caption's sentence stays there, W-2033.)
    const imgs = all(el, "img").filter(
      (i) => i.getAttribute("src") && !this.skip(i) && !(caption?.contains(i) && formulaPicture(i)),
    );
    if (!imgs.length) {
      // A figure around a table, a code sample or a quote.
      let inner = "";
      for (const child of Array.from(el.childNodes)) {
        if (isElement(child) && child === caption) continue;
        if (isElement(child))
          inner += this.skip(child)
            ? ""
            : BLOCK_TAGS.has(tag(child)) || this.blockish(child)
              ? this.block(child, true)
              : wrapP(this.inline(child));
        else if (child.nodeType === TEXT && child.textContent?.trim())
          inner += wrapP(escapeText(collapse(child.textContent)));
      }
      const cap = caption ? this.captionHtml(caption) : "";
      return `${inner}${cap ? `<p class="caption">${cap}</p>\n` : ""}`;
    }
    // Panels: two or more pictures each set in its own box with a short label ("North America",
    // "Europe" over two maps). The label goes over its picture, not after the figure. Charts
    // drawn in the page only: a photo gallery's boxes hold its controls ("Slide", "1 of 5").
    const panels = new Map<Element, Element>();
    if (imgs.length >= 2 && imgs.every((i) => i.hasAttribute(SVG_MARK))) {
      for (const img of imgs) {
        let box: Element | undefined;
        for (let p = img.parentElement; p && p !== el; p = p.parentElement) {
          if (imgs.some((o) => o !== img && p?.contains(o))) break;
          if (caption && (p.contains(caption) || caption.contains(p))) break;
          box = p;
        }
        const label = box ? textOf(withoutPictures(box)).replace(/\s+/g, " ").trim() : "";
        if (box && label && label.length <= 60) panels.set(img, box);
      }
    }
    const tokens = imgs
      .map((img) => {
        const t = this.image(img, false);
        const box = panels.get(img);
        if (!t || !box) return t;
        const label = escapeText(textOf(withoutPictures(box)).replace(/\s+/g, " ").trim());
        return `<span class="panel">${label}</span>${t}`;
      })
      .filter(Boolean)
      .join("");
    let cap = caption
      ? this.captionHtml(caption)
      : // No element names the caption (Readability turns a caption <div> into a bare <p>):
        // the figure's own text beside its pictures is the caption.
        this.captionHtml(withoutPictures(el));
    if (caption) {
      // A photo credit the figure prints beside its caption, not in it (a credit line over
      // the picture), joins the caption as its credit rather than being left out.
      const loose = all(el, "*").filter(
        (c) =>
          CREDIT.test(classAndId(c)) &&
          !caption.contains(c) &&
          !c.contains(caption) &&
          !c.querySelector("img, picture, video") &&
          textOf(c).trim(),
      );
      const outer = loose.filter((c) => !loose.some((o) => o !== c && o.contains(c)));
      const parts = outer.map((c) => tidyInline(this.inlineChildren(c))).filter(Boolean);
      if (parts.length)
        cap = `${cap ? `${cap} ` : ""}<span class="credit">${parts.join(" ")}</span>`;
    }
    // Text that the figure prints below its caption (a description of what it shows).
    let after = "";
    if (caption && tokens) {
      const more = figureText(el, caption, [...panels.values()], this.opts.title ?? "")
        .map((c) => tidyInline(this.inlineChildren(c)))
        .filter(Boolean);
      const length = more.join(" ").replace(/<[^>]+>/g, "").length;
      if (length && length <= FIGURE_TEXT_CHARS) cap = [cap, ...more].filter(Boolean).join("<br/>");
      else after = more.map((m) => `<p class="caption">${m}</p>\n`).join("");
    }
    if (!tokens && !cap) return "";
    // The picture beside the headline, put back: set out as the lead.
    const lead =
      imgs.length && imgs.every((i) => i.hasAttribute("data-h2e-lead")) ? ' class="lead"' : "";
    return `<figure${idAttr}${lead}>${tokens}${cap ? `<figcaption>${cap}</figcaption>` : ""}</figure>\n${after}${this.figureRest(el, [...(caption ? [caption] : []), ...panels.values()])}`;
  }

  /**
   * What a figure holds besides its pictures and caption, when that is a table, a list or
   * code: a chart's data table (a chart with a "table" view). It follows the figure; read as a
   * picture's figure only, it was lost. (Loose paragraphs are not taken: in a photo's figure
   * they are its caption and credit again.)
   */
  private figureRest(el: Element, written: Element[]): string {
    // The copy's elements are found by their places in the figure (taken before any removal).
    const copyOf = (root: Element) => {
      const path: number[] = [];
      for (let c: Element | null = root; c && c !== el; c = c.parentElement) {
        const parent: Element | null = c.parentElement;
        if (!parent) return undefined;
        path.unshift(Array.from(parent.children).indexOf(c));
      }
      return path;
    };
    const paths = written.map(copyOf);
    const rest = el.cloneNode(true) as Element;
    const copies = paths.map((path) => {
      let copy: Element | undefined = rest;
      for (const i of path ?? []) copy = copy?.children[i];
      return path ? copy : undefined;
    });
    for (const c of copies) c?.remove();
    for (const p of all(rest, "img, picture, svg, video, audio, canvas")) p.remove();
    if (!all(rest, "table, ul, ol, dl, pre").some((b) => textOf(b).trim())) return "";
    for (const f of all(rest, "figcaption")) f.remove();
    for (const c of all(rest, "*"))
      if (CREDIT.test(classAndId(c)) && !c.querySelector("table, ul, ol, p")) c.remove();
    let out = "";
    for (const child of Array.from(rest.childNodes)) {
      if (isElement(child))
        out += this.skip(child)
          ? ""
          : BLOCK_TAGS.has(tag(child)) || this.blockish(child)
            ? this.block(child, true)
            : wrapP(this.inline(child));
      else if (child.nodeType === TEXT && child.textContent?.trim())
        out += wrapP(escapeText(collapse(child.textContent)));
    }
    return out;
  }

  private table(el: Element, idAttr: string, wrap: boolean): string {
    // Code with a line-number gutter: just the code.
    if (
      el.querySelector(
        "td.gutter, td.line-numbers, td.linenos, td.blob-num, td.hljs-ln-numbers, .lineno",
      )
    ) {
      const pres = all(el, "pre").filter(
        (p) =>
          !LINE_NUMBER.test(classAndId(p)) && !LINE_NUMBER.test(classAndId(p.parentElement ?? p)),
      );
      if (pres.length) return pres.map((p) => this.pre(p, "")).join("");
      const code = all(el, "td").filter((td) => !LINE_NUMBER.test(classAndId(td)));
      return `<pre><code>${escapeText(
        code
          .map((c) => codeText(c))
          .join("\n")
          .replace(/\s+$/, ""),
      )}</code></pre>\n`;
    }
    // Formulas aligned by a table: a line each, its number after it (W-1818).
    if (
      wrap &&
      EQUATION_TABLE.test(classAndId(el)) &&
      el.querySelector(FORMULA_NODES) &&
      !el.querySelector("th")
    ) {
      const lines = all(el, "tr").map((tr) => {
        const ids = [tr, tr.parentElement ?? tr].map((e) => this.idFor(e)).filter(Boolean);
        const cells = Array.from(tr.children)
          .map((c) => tidyInline(this.inlineChildren(c)))
          .filter(Boolean);
        const at = ids.map((i) => `<span id="${i}"></span>`).join("");
        return cells.length ? `<p class="formula">${at}${cells.join(" ")}</p>\n` : "";
      });
      if (!el.querySelector("table table")) return id2div(idAttr, lines.join(""));
    }
    const rows: Array<{ section: "thead" | "tbody" | "tfoot"; tr: Element }> = [];
    const visit = (parent: Element, section: "thead" | "tbody" | "tfoot") => {
      for (const c of Array.from(parent.children)) {
        const t = tag(c);
        if (t === "tr") rows.push({ section, tr: c });
        else if (t === "thead" || t === "tbody" || t === "tfoot") visit(c, t);
      }
    };
    visit(el, "tbody");
    const cellsOf = (tr: Element) =>
      Array.from(tr.children).filter((c) => tag(c) === "td" || tag(c) === "th");
    const cellCount = rows.reduce((n, r) => n + cellsOf(r.tr).length, 0);
    const heavy = rows.some((r) =>
      cellsOf(r.tr).some(
        (c) => c.querySelector("table") || textOf(c).length > 1500 || all(c, "p").length > 3,
      ),
    );
    // Cladograms (tree diagrams drawn with nested tables) make no sense as text.
    if (/(^|\s)clade(\s|$)/.test(el.getAttribute("class") ?? "")) return "";
    const layout =
      el.getAttribute("role") === "presentation" ||
      cellCount <= 1 ||
      (rows.length <= 1 && cellCount <= 2 && !el.querySelector("th")) ||
      heavy;
    if (layout) {
      let out = "";
      for (const r of rows) for (const c of cellsOf(r.tr)) out += this.flow(c, wrap);
      // A table laid out for pictures keeps its caption, as a caption line: after the cells
      // when the page sets it at the bottom, before them otherwise.
      const capEl = Array.from(el.children).find((c) => tag(c) === "caption");
      const cap = capEl ? tidyInline(this.inlineChildren(capEl)) : "";
      if (cap && out) {
        const line = `<p class="caption">${cap}</p>\n`;
        const bottom = /caption-side\s*:\s*bottom/i.test(
          `${capEl?.getAttribute("style") ?? ""} ${el.getAttribute("style") ?? ""}`,
        );
        out = bottom ? out + line : line + out;
      }
      return id2div(idAttr, out);
    }
    const sections: Record<string, string[]> = { thead: [], tbody: [], tfoot: [] };
    for (const r of rows) {
      const cells = cellsOf(r.tr)
        .map((c) => {
          const t = tag(c);
          const span = (k: string) => {
            const v = Number(c.getAttribute(k));
            return Number.isInteger(v) && v > 1 && v <= 1000 ? ` ${k}="${v}"` : "";
          };
          const cid = this.idFor(c);
          return `<${t}${cid ? ` id="${cid}"` : ""}${span("colspan")}${span("rowspan")}>${this.flow(c, false).trim()}</${t}>`;
        })
        .join("");
      if (cells) sections[r.section]?.push(`<tr>${cells}</tr>`);
    }
    if (!sections.tbody?.length) {
      sections.tbody = [...(sections.thead ?? [])];
      sections.thead = [];
    }
    if (!sections.tbody.length) return "";
    const captionEl = Array.from(el.children).find((c) => tag(c) === "caption");
    const caption = captionEl ? tidyInline(this.inlineChildren(captionEl)) : "";
    this.stats.tables++;
    const part = (k: string) =>
      sections[k]?.length ? `<${k}>\n${sections[k].join("\n")}\n</${k}>\n` : "";
    return `<table${idAttr}>\n${caption ? `<caption>${caption}</caption>\n` : ""}${part("thead")}${part("tbody")}${part("tfoot")}</table>\n`;
  }

  inlineChildren(el: Element): string {
    let out = "";
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === TEXT) out += escapeText(collapse(child.textContent ?? ""));
      else if (isElement(child) && !this.skip(child)) out += this.inline(child);
    }
    return out;
  }

  /** Phrasing content. Blocks met here are flattened into their phrasing. */
  inline(el: Element): string {
    const t = tag(el);
    if (t === "br") return "<br/>";
    if (t === "wbr") return "";
    if (t === "img") return this.image(el, this.inLink > 0);
    if (t === "math") return mathText(el);
    if (el.hasAttribute(TEX_MARK)) return texText(el);
    if (t === "a") return this.link(el);
    const id = this.idFor(el);
    if (t === "ruby" || t === "rt") {
      const inner = this.inlineChildren(el);
      return inner ? `<${t}>${inner}</${t}>` : "";
    }
    const keep = INLINE_KEEP[t];
    if (keep) {
      const inner = this.inlineChildren(el);
      if (!inner.trim() && !id) return inner;
      return `<${keep}${id ? ` id="${id}"` : ""}>${inner}</${keep}>`;
    }
    if (BLOCK_TAGS.has(t)) {
      if (t === "pre") return `<code>${escapeText(codeText(el))}</code>`;
      const inner = this.inlineChildren(el);
      return ` ${id ? `<span id="${id}">${inner}</span>` : inner} `;
    }
    // span, font, label, time, bdi … : just the content.
    const inner = this.inlineChildren(el);
    const out = id ? `<span id="${id}">${inner}</span>` : inner;
    return labelBeforeValue(el) ? `${out} ` : out;
  }

  private link(a: Element): string {
    const key = a.getAttribute("data-h2e-noteref");
    // A note's own citations of other notes count too: a note cited only from another note
    // is written after the others.
    if (key && this.opts.notes.has(key) && !this.inLink) {
      const n = (this.refCount.get(key) ?? 0) + 1;
      this.refCount.set(key, n);
      if (n === 1) this.noteOrder.push(key);
      this.stats.footnotes += n === 1 ? 1 : 0;
      const id = n === 1 ? `fnref-${key}` : `fnref-${key}-${n}`;
      const label = escapeText(textOf(a)) || key;
      const ref = `<a epub:type="noteref" href="#fn-${key}" id="${id}">${label}</a>`;
      return a.closest("sup") ? ref : `<sup>${ref}</sup>`;
    }
    const id = this.idFor(a);
    const href = (a.getAttribute("href") ?? "").trim();
    let target: string | undefined;
    if (href.startsWith("#") && href.length > 1 && !this.inNotes) {
      let f = href.slice(1);
      try {
        f = decodeURIComponent(f);
      } catch {}
      target = `#${this.mapId(f)}`;
    } else if (/^(https?:|mailto:)/i.test(href)) target = openableUrl(href);
    if (this.inLink || !target) {
      const inner = this.inlineChildren(a);
      return id ? `<span id="${id}">${inner}</span>` : inner;
    }
    // A link around an image that only opens the image itself.
    const imgs = all(a, "img");
    if (
      imgs.length &&
      !textOf(a) &&
      /\.(jpe?g|png|gif|webp|avif|svg)(\?|$)|\/image\/|\/images?\//i.test(href)
    ) {
      return this.inlineChildren(a);
    }
    this.inLink++;
    const inner = this.inlineChildren(a);
    this.inLink--;
    // A link with nothing to show goes, but a space it held stays: it parts the words beside it.
    if (!inner.trim()) {
      const space = /\s/.test(inner) ? " " : "";
      return id ? `<span id="${id}"></span>${space}` : space;
    }
    return `<a href="${escapeAttr(target)}"${id ? ` id="${id}"` : ""}>${inner}</a>`;
  }

  /** Internal link targets map to the ids written for them (filled in as elements are met). */
  private mapId(raw: string): string {
    const known = this.idMap.get(raw);
    if (known) return known;
    // Not yet written (a link to a later element): reserve the same name idFor will give it.
    let id = `a-${raw.replace(/[^A-Za-z0-9_.-]/g, "_")}`;
    while (this.usedIds.has(id) && this.idMap.get(raw) !== id) id += "_";
    return id;
  }

  private image(img: Element, inLink: boolean): string {
    const src = img.getAttribute("src");
    // An SVG drawn in the page comes as a data URL (src/svg.ts).
    if (!src || !(/^https?:/i.test(src) || /^data:image\/svg\+xml/i.test(src))) return "";
    const alt = (img.getAttribute("alt") ?? "").replace(/\s+/g, " ").trim();
    const cls = classAndId(img);
    // Emoji and maths images read better as their text.
    if (/(^|\s)(emoji|wp-smiley)(\s|$)/.test(cls) || /\/emoji\//.test(src)) return escapeText(alt);
    // A picture drawn from TeX, its alt: text that keeps the formula's grouping, else the
    // picture itself (W-1816). An alt that is no TeX is the page's own text for it.
    const drawn = drawnFromTex(img) && !!alt;
    if (drawn) {
      const line = texLine(alt, true);
      if (line !== undefined) return line;
      if (img.hasAttribute("data-h2e-math") && !TEX_SOURCE.test(alt)) return escapeText(alt);
    } else if (wikiFormula(img)) return "";
    const num = (k: string) => {
      const v = Number.parseInt(img.getAttribute(k) ?? "", 10);
      return Number.isFinite(v) && v > 0 ? v : undefined;
    };
    // Avatars and icons: small declared size (unless it is a figure of its own, or a table's
    // cell, like the thumbnails in a comparison table or the portraits in a list of office
    // holders), or an author photo.
    const w = num("width");
    const h = num("height");
    const formula = drawn || formulaPicture(img);
    // A tree's pictures (treeTables) are small by design: one side of 40 px will do.
    if (
      !formula &&
      w &&
      h &&
      w <= 100 &&
      h <= 100 &&
      !(img.closest("figure, td, th") && Math.min(w, h) >= 40) &&
      !(img.closest(`[${TREE_MARK}]`) && Math.max(w, h) >= 40)
    )
      return "";
    if (
      /avatar|author-?photo|authorPhoto|profile-?pic/i.test(
        `${cls} ${img.getAttribute("data-testid") ?? ""}`,
      )
    )
      return "";
    if (alt && this.opts.authors?.some((a) => a.toLowerCase() === alt.toLowerCase())) return "";
    const ref: ImageRef = { url: src, alt: drawn ? latexText(alt) : alt, inLink, w, h };
    if (formula) ref.formula = true;
    // The page's hero put back beside the headline: dropped, not linked, if unusable.
    if (img.hasAttribute("data-h2e-lead")) ref.lead = true;
    const smaller = smallerOf(img.getAttribute(SMALLER_MARK));
    if (smaller.length) ref.smaller = smaller;
    const larger = smallerOf(img.getAttribute(LARGER_MARK));
    if (larger.length) ref.larger = larger;
    const page = smallerOf(img.getAttribute(PICTURE_PAGE_MARK))[0];
    if (page) ref.picturePage = page;
    this.images.push(ref);
    return `\u0001${this.images.length - 1}\u0001`;
  }
}

/** Longest text of a figure's own set with its caption; more follows the figure (figureText). */
const FIGURE_TEXT_CHARS = 300;
/** Fewest words in a line of a figure's text (figureText). */
const FIGURE_TEXT_WORDS = 5;

/**
 * The lines of text a figure holds beside its caption (W-1806): what the page names as the
 * description of the picture (`aria-describedby`), and lines that are sentences. Not a
 * credit, a label, a video's length, a control, a pitch or what the caption says already.
 */
function figureText(el: Element, caption: Element, panels: Element[], title: string): Element[] {
  const norm = (s: string) =>
    s
      .replace(/[\s\p{P}]+/gu, " ")
      .trim()
      .toLowerCase();
  const said = `${norm(textOf(caption))} ${norm(title)}`;
  const out: Element[] = [];
  for (const c of all(el, "p, div, span")) {
    if (out.some((o) => o.contains(c)) || caption.contains(c) || c.contains(caption)) continue;
    if (panels.some((p) => p.contains(c) || c.contains(p))) continue;
    if (
      c.querySelector(
        "img, picture, svg, video, button, input, table, ul, ol, dl, pre, h1, h2, h3, h4, h5, h6",
      )
    )
      continue;
    const described = c.hasAttribute(DESCRIPTION);
    // The lines themselves, not a box of several; a description's box as a whole.
    if (!described && c.querySelector("p, div")) continue;
    const inside = c.closest("figcaption, a, button, table, ul, ol, dl, pre, [hidden]");
    if (inside && el !== inside && el.contains(inside)) continue;
    if (tag(c) === "span" && c.parentElement?.closest("p")) continue;
    let credit = false;
    for (let up: Element | null = c; up && up !== el; up = up.parentElement)
      if (CREDIT.test(classAndId(up)) || CAPTION.test(classAndId(up))) credit = true;
    if (credit) continue;
    const text = textOf(c).replace(/\s+/g, " ").trim();
    const key = norm(text);
    if (!key || said.includes(key) || CREDIT_LINE.test(text) || BOX_PITCH.test(text)) continue;
    if (linkDensity(c) >= 0.5) continue;
    if (
      !described &&
      (text.split(" ").length < FIGURE_TEXT_WORDS || !/[.!?…。]["'”’»)]*$/u.test(text))
    )
      continue;
    if (out.some((o) => norm(textOf(o)).includes(key))) continue;
    out.push(c);
  }
  return out;
}

/** Names that a page gives a formula set as a picture, and services that draw one from TeX. */
const FORMULA =
  /(^|[\s_-])(latex|tex|math|formula|equation|inline-graphic|(inline|disp(lay)?)-?formula)([\s_-]|$)/i;
const FORMULA_SOURCE = /\/latex\.php\?|\blatex\.codecogs\.com\/|\/(mathtex|mimetex)\.cgi\?/i;

/**
 * A formula set as a picture in the text (W-1810): the picture, or the box that holds only it
 * and its number, is named for a formula, or a service that draws TeX made it. A symbol of one
 * letter is a few pixels wide and is still a word of its sentence.
 */
function formulaPicture(img: Element): boolean {
  if (FORMULA_SOURCE.test(img.getAttribute("src") ?? "")) return true;
  const cls = (e: Element | null) => e?.getAttribute("class") ?? "";
  if (FORMULA.test(cls(img))) return true;
  const box = img.parentElement;
  return !!box && FORMULA.test(cls(box)) && textOf(box).trim().length <= 12;
}

/** A thread's deepest indented level (deeper replies say their level in their meta line). */
export const THREAD_INDENT = 8;

function id2div(idAttr: string, inner: string): string {
  return idAttr ? `<div${idAttr}>\n${inner}</div>\n` : inner;
}

/**
 * The number a note prints before its text goes when it is the number its link back shows
 * ("44 [44] …"): the link is the label (W-1802). Only a label that opens the note: in an element
 * of its own, or set off by a bracket, full stop or colon.
 */
function dropPrintedLabel(note: Note): void {
  const l = note.label;
  if (!l || note.content.querySelector("pre")?.contains(note.content.firstElementChild)) return;
  let n: Node | null = note.content;
  for (;;) {
    let c: Node | null = n.firstChild;
    while (c && !(c.textContent ?? "").trim() && !(isElement(c) && c.querySelector("img")))
      c = c.nextSibling;
    if (!c) return;
    if (!isElement(c)) {
      const text: string = c.textContent ?? "";
      if (!opensWithLabel(text, l) || /^\s*[*†‡§¶#]/.test(text) !== /^[*†‡§¶#]/.test(l)) return;
      const at = text.toLowerCase().indexOf(l.toLowerCase()) + l.length;
      const rest = text.slice(at).replace(/^\s*[\]).:]*\s*/, "");
      // "1.5 million …" is the note's own words.
      if (/^\d/.test(rest) && /^\.\d/.test(text.slice(at))) return;
      c.textContent = rest;
      return;
    }
    const own = textOf(c).trim();
    if (own.replace(/^[[(]\s*|\s*[\]).:]+$/g, "").toLowerCase() === l.toLowerCase()) {
      if (all(note.content, "img, table").some((e) => (c as Element).contains(e))) return;
      c.remove();
      return;
    }
    n = c;
  }
}

function wrapP(s: string): string {
  const t = tidyInline(s);
  return t ? `<p>${t}</p>\n` : "";
}

function collapse(s: string): string {
  return s.replace(/[ \t\n\r\f\v]+/g, " ");
}

/** Trims phrasing and drops leading/trailing <br/>. */
/** A copy of a figure without its pictures: what is left is text. */
function withoutPictures(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const p of all(copy, "img, picture, svg, video, audio, canvas")) p.remove();
  return copy;
}

/**
 * A pictograph drawn as a colour emoji ("🚀", "✨", "⚠️", a flag, "👋🏽", a joined family),
 * with its modifiers and joins, and the variation and keycap marks left over ("1️⃣" keeps its
 * "1"). Symbols drawn as text ("©", "™", "★", "→") are not.
 */
const EMOJI =
  /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}️)(?:[\u{1F3FB}-\u{1F3FF}️⃣]|[\u{E0020}-\u{E007F}]|‍(?:\p{Emoji_Presentation}|\p{Extended_Pictographic})️?)*|[️⃣]/gu;

/**
 * A heading's or title's text without its emoji. E-ink readers' fonts have no emoji, so they
 * draw a box for each, large in a heading, on the title page and in the contents. Words stay; a
 * text that is only emoji is kept as it is. Emoji in the body: src/emoji.ts.
 */
export function withoutEmoji(s: string): string {
  if (!EMOJI.test(s)) return s;
  EMOJI.lastIndex = 0;
  const out = s
    .replace(EMOJI, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return /[\p{L}\p{N}]/u.test(out) ? out : s;
}

/** withoutEmoji on the text between the tags of a heading's markup. */
function headingWithoutEmoji(html: string): string {
  const out = html.replace(/(^|>)([^<]*)/g, (_m, a: string, t: string) => a + t.replace(EMOJI, ""));
  return /[\p{L}\p{N}]/u.test(out.replace(/<[^>]*>/g, "")) ? out.replace(/ {2,}/g, " ") : html;
}

function tidyInline(s: string): string {
  return s
    .replace(/^(\s|<br\/>)+/, "")
    .replace(/(\s|<br\/>)+$/, "")
    .replace(/ {2,}/g, " ")
    .replace(/(<br\/>\s*){3,}/g, "<br/><br/>");
}

function onlyImages(s: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: \u0001 delimits image tokens.
  return /^(\s*\u0001\d+\u0001\s*)+$/.test(s);
}

function codeText(el: Node): string {
  let out = "";
  const walk = (n: Node) => {
    if (n.nodeType === TEXT) {
      out += n.textContent ?? "";
      return;
    }
    if (!isElement(n)) return;
    const t = tag(n);
    if (t === "br") {
      out += "\n";
      return;
    }
    if (t === "script" || t === "style" || t === "button") return;
    if (LINE_NUMBER.test(classAndId(n)) || n.hasAttribute("data-line-number")) return;
    for (const c of Array.from(n.childNodes)) walk(c);
    if ((t === "div" || t === "p" || t === "li" || t === "tr") && !out.endsWith("\n")) out += "\n";
  };
  for (const c of Array.from(el.childNodes)) walk(c);
  return out.replace(/ /g, " ");
}

/**
 * A MathML formula as text (W-1816): a line that keeps its grouping, from the MathML or the TeX
 * kept with it. A formula with no safe line shows its TeX, and without one its signs.
 */
function mathText(el: Element): string {
  const tex = texOf(el);
  if (tex && el.hasAttribute(KEEP_TEX)) return escapeText(latexText(tex));
  const line = mathLine(el);
  if (line !== undefined) return line;
  return tex ? (texLine(tex) ?? escapeText(latexText(tex))) : escapeText(textOf(el));
}
/** A formula the page prints as TeX (markFormulas): a line of text, or the TeX as it stands. */
function texText(el: Element): string {
  const tex = textOf(el);
  return (el.hasAttribute(KEEP_TEX) ? undefined : texLine(tex)) ?? escapeText(collapse(tex));
}

/** What is written so far ends with a display formula. */
const endsWithFormula = (out: string) =>
  out.endsWith("</p>\n") &&
  out.startsWith('<p class="formula"', out.lastIndexOf("\n", out.length - 2) + 1);

/** One formula: MathML, marked TeX, or a picture of one. */
const isFormula = (el: Element): boolean =>
  tag(el) === "math" ||
  el.hasAttribute(TEX_MARK) ||
  (tag(el) === "img" && wikiFormula(el)) ||
  (tag(el) === "img" && formulaPicture(el));
const holdsFormula = (n: Node) =>
  isElement(n) && (isFormula(n) || !!n.querySelector(FORMULA_NODES));
const FORMULA_NODES = `math, img, [${TEX_MARK}]`;
/** What stands beside a formula on its own line: its number, and the sentence's punctuation. */
const BESIDE_FORMULA = /^[\s.,;:\u200b\u2060]*(\(?[A-Z]?\.?\d+([.\-–]\d+)*[a-z]?\)?)?[\s.,;:]*$/;

/** A line that holds a formula and nothing else but its number. */
function onlyFormula(nodes: Node[]): boolean {
  let formulas = 0;
  let rest = "";
  const visit = (n: Node): boolean => {
    if (n.nodeType === TEXT) rest += n.textContent ?? "";
    else if (isElement(n)) {
      if (isFormula(n)) formulas++;
      else if (tag(n) === "img") return false;
      else return Array.from(n.childNodes).every(visit);
    }
    return true;
  };
  return nodes.every(visit) && formulas > 0 && BESIDE_FORMULA.test(rest);
}

/** TeX source: a command, or a braced or signed super- or subscript. */
const TEX_SOURCE = /\\[a-z]+|[\^_]/i;

/** A wiki's picture of a formula, with the TeX as its alt. */
function wikiFormula(img: Element): boolean {
  return (
    /mwe-math-fallback/.test(img.getAttribute("class") ?? "") ||
    /\/math\/render\//.test(img.getAttribute("src") ?? "") ||
    img.hasAttribute("data-h2e-math")
  );
}
/** A picture whose alt is by its name or its service the TeX it was drawn from. */
function drawnFromTex(img: Element): boolean {
  return (
    wikiFormula(img) ||
    FORMULA_SOURCE.test(img.getAttribute("src") ?? "") ||
    TEX_SIGN.test((img.getAttribute("alt") ?? "").trim()) ||
    /(^|\s)(latex|tex)(\s|$)/i.test(img.getAttribute("class") ?? "")
  );
}

/** A table that only sets formulas on lines of their own, by its name ("align" says how any
 * table stands). */
const EQUATION_TABLE = /(^|[\s_-])(eqn|equation(group)?)([\s_-]|$)/i;

/**
 * The paragraph after a display formula that goes on with its sentence (W-1818): it opens with a
 * small letter, and is no new paragraph to indent.
 */
function markContinuations(html: string): string {
  return html
    .replace(
      /(<p class="formula"[^>]*>[^\n]*)<\/p>\n<p>(\([\dA-Za-z.\-–]{1,8}\))<\/p>/g,
      "$1 \u00a0 $2</p>",
    )
    .replace(
      /(<p class="formula"[^>]*>[^\n]*<\/p>\n(?:<\/?div[^>]*>\n)*)<p(?=[ >])(?![^>]*class=)([^>]*)>(?=(?:<(?:i|em|b|strong|a|span)\b[^>]*>)*\p{Ll})/gu,
      '$1<p class="goes-on"$2>',
    );
}
/** Longest text a caption adds to its picture's description: a credit (saysDescription). */
const CREDIT_CHARS = 60;
/**
 * Whether a line is a picture's own description word for word, or that and a short credit. A
 * single word is no description.
 */
export function saysDescription(alt: string, line: string): boolean {
  const said = norm(alt);
  const words = norm(line);
  if (said.length < 8 || !said.includes(" ") || !words.startsWith(said)) return false;
  if (words.length > said.length && words[said.length] !== " ") return false;
  return words.length - said.length <= CREDIT_CHARS;
}
/**
 * The line right under a picture that has no caption, when it is the picture's own description
 * (saysDescription): the caption, on a page that does not call it one (W-2034).
 */
export function captionLines(html: string): string {
  return html.replace(
    /(<figure[^>]*><img [^>]*?alt="([^"]+)"[^>]*\/>)<\/figure>\n<p(?: class="caption")?>([^\n]*)<\/p>/g,
    (all: string, figure: string, alt: string, line: string) =>
      saysDescription(plain(alt), plain(line))
        ? `${figure}<figcaption>${line}</figcaption></figure>`
        : all,
  );
}
/**
 * A picture shown twice in a row with the same caption, as a slideshow of one picture is (its
 * cover, then its only slide), with at most the slideshow's count between ("View 1 Images"):
 * shown once (W-2072).
 */
export function oncePerSlideshow(html: string, removed: string[]): string {
  return html.replace(
    /(<figure[^>]*>(?:(?!<\/?figure\b)[\s\S])*<\/figure>)\n(?:<p>([^<\n]*)<\/p>\n)?(<figure[^>]*>(?:(?!<\/?figure\b)[\s\S])*<\/figure>)(?=\n|$)/g,
    (all: string, first: string, between: string | undefined, second: string) => {
      const src = (f: string) =>
        f.match(/<img [^>]*? ?src="[^"]*"/g)?.map((i) => i.replace(/.*src=/, ""));
      const cap = (f: string) =>
        norm(plain(/<figcaption>([\s\S]*)<\/figcaption>/.exec(f)?.[1] ?? ""));
      const [a, b] = [src(first), src(second)];
      if (a?.length !== 1 || b?.length !== 1 || a[0] !== b[0]) return all;
      if (!cap(first) || cap(first) !== cap(second)) return all;
      if (between !== undefined && (!/\d/.test(between) || between.trim().split(/\s+/).length > 4))
        return all;
      removed.push(`the same picture again in its slideshow "${cap(first).slice(0, 60)}"`);
      return first;
    },
  );
}
const plain = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&(lt|gt|quot|amp|#39|#x27);/g, " ");

function latexText(s: string): string {
  // "{\displaystyle …}" (a wiki's alt) or "\[ … \]" / "\( … \)" (a formula's delimiters).
  const inner =
    /^\s*\{\\displaystyle\s*([\s\S]*)\}\s*$/.exec(s)?.[1] ??
    /^\s*\\[[(]\s*([\s\S]*?)\s*\\[\])]\s*$/.exec(s)?.[1] ??
    s;
  return inner
    .replace(/\\,|\\;|\\!/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’“”"']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
