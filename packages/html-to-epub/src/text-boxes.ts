// Boxes that hold the article's text or its pictures, and that the clean-up would take by their
// form or name: a page-wide form, a column named after the sidebar beside it, a wiki's framed
// notes, a quote marked as an aside, a picture with its file's details, a table of formula pictures.
import { all, linkDensity, tag, textOf, unwrap } from "./dom.ts";

/** Characters of a paragraph that count as the article's prose here. */
const PROSE_CHARS = 80;
/** Paragraphs of prose a box holds before it can be the text's own column (holdsPageText). */
const PROSE_PARAGRAPHS = 3;
/** Share of the page's prose such a column holds. */
const PROSE_SHARE = 0.6;

const chars = (el: Element) => textOf(el).replace(/\s+/g, " ").trim().length;

function proseParagraphs(root: ParentNode): Element[] {
  return all(root, "p").filter((p) => chars(p) >= PROSE_CHARS && linkDensity(p) < 0.5);
}

/**
 * A form round the whole page (a server framework that posts each page back to itself): it holds
 * the page's `<main>`, article or title and most of its text. A form is dropped with all it holds,
 * so this one is unwrapped; its fields and buttons go as any others. W-1982.
 */
export function unwrapPageForms(doc: Document): number {
  const body = doc.body;
  if (!body) return 0;
  let n = 0;
  for (const form of all(body, "form")) {
    if (!form.querySelector("main, article, h1, [role=main], [itemprop=articleBody]")) continue;
    if (visibleChars(form) < 0.5 * visibleChars(body)) continue;
    unwrap(form);
    n++;
  }
  return n;
}
function visibleChars(root: Element): number {
  let n = chars(root);
  for (const s of all(root, "script, style, template, noscript"))
    if (!s.parentElement?.closest("template, noscript")) n -= chars(s);
  return n;
}

const SIDEBAR = /sidebar/gi;
/** Words that make a box the site's even when it is the longest on the page. */
const NOT_TEXT = /comment|related|recommend|footer|newsletter|promo|disqus|replies|menu/i;

/**
 * Whether a box named "sidebar" holds the article instead (W-1980): the name says that the layout
 * has a sidebar, or that the text is set as narrow as one. It holds PROSE_PARAGRAPHS or more
 * paragraphs of prose and PROSE_SHARE of all such prose on the page. `prose`: the page's.
 */
export function holdsPageText(box: Element, names: string, prose: Element[]): boolean {
  if (!names.match(SIDEBAR) || NOT_TEXT.test(names)) return false;
  const own = prose.filter((p) => box.contains(p));
  if (own.length < PROSE_PARAGRAPHS) return false;
  const sum = (ps: Element[]) => ps.reduce((n, p) => n + chars(p), 0);
  return sum(own) >= PROSE_SHARE * sum(prose);
}
/** The boxes of the page that holdsPageText finds. */
export function textColumns(doc: ParentNode): Element[] {
  const boxes = all(doc, '[class*="sidebar" i], [id*="sidebar" i]').filter((b) =>
    /^(div|section|article|main)$/.test(tag(b)),
  );
  if (!boxes.length) return [];
  const prose = proseParagraphs(doc);
  return boxes.filter((b) =>
    holdsPageText(b, `${b.getAttribute("class") ?? ""} ${b.id ?? ""}`, prose),
  );
}

/** The word a wiki gives both its box of links to a topic's portal and a portal page's notes. */
const PORTAL = /(^|[\s_-])portal(?=[\s_-]|$)/gi;
/**
 * A framed note or card of a wiki's portal page (W-1980): named "portal", but it holds sentences,
 * where the box that links a topic's portal holds an icon and a link. `rest`: whether the names
 * read as furniture without that word.
 */
export function portalText(box: Element, names: string, junk: RegExp): boolean {
  if (!names.match(PORTAL) || junk.test(names.replace(PORTAL, " "))) return false;
  if (linkDensity(box) >= 0.4) return false;
  return all(box, "p, li").some((p) => chars(p) >= PROSE_CHARS && linkDensity(p) < 0.5);
}

/** Levels above a quote's box where the text round it is looked for, and its least length. */
const QUOTE_LEVELS = 4;
const QUOTE_TEXT_CHARS = 300;
/**
 * A quote that the page marks as an aside (a forum's `<aside><blockquote>`): the aside holds the
 * quote and little else, and unlinked text stands round it. An aside is dropped whatever it
 * holds, so the caller unwraps it once it is known to repeat nothing of the text. W-1981.
 */
export function quoteAside(box: Element): boolean {
  if (tag(box) !== "aside") return false;
  const quote = box.querySelector("blockquote");
  if (!quote || box.querySelector("form, input, iframe, nav, h1, h2, h3, h4")) return false;
  const own = chars(box);
  if (!own || linkDensity(box) >= 0.5) return false;
  const quoted = all(box, "blockquote")
    .filter((q) => !q.parentElement?.closest("blockquote"))
    .reduce((n, q) => n + chars(q), 0);
  if (quoted < 0.7 * own) return false;
  let up = box.parentElement;
  for (let i = 0; up && i < QUOTE_LEVELS && tag(up) !== "body"; i++, up = up.parentElement)
    if (chars(up) - own >= QUOTE_TEXT_CHARS && linkDensity(up) < 0.5) return true;
  return false;
}

const PICTURE_FILE = /\.(?:jpe?g|png|gif|webp|avif|svg)(?:[?#]|$)/i;
/** A picture's size in pixels, as a page prints it beside the picture's file name. */
const PIXELS = /\d{2,5}\s?[×x]\s?\d{2,5}/;
/**
 * A picture that links to its own full-size file, with the file's name and size printed in the
 * link ("chart 1017×1575 109 KB"): the words are the viewer's, not a caption, and the box round
 * the link reads as nothing but links. A box that holds only the link is made a figure; the
 * words are marked, and go once the page has been judged (dropViewerWords), so that a short post
 * is weighed as before. W-1983.
 */
export function largerPictures(doc: Document): number {
  let n = 0;
  for (const a of all(doc, "a[href]")) {
    if (!PICTURE_FILE.test(a.getAttribute("href") ?? "")) continue;
    const pics = all(a, "img");
    const pic = pics[0];
    if (pics.length !== 1 || !pic || !PIXELS.test(textOf(a))) continue;
    // (In a span: Readability remakes a box of loose words, and its marks are lost.)
    for (const c of [...a.childNodes]) {
      if (c === pic || c.contains(pic) || !textOf(c).trim()) continue;
      const span = doc.createElement("span");
      span.setAttribute(VIEWER_MARK, "1");
      span.textContent = textOf(c).replace(/\s+/g, " ");
      a.replaceChild(span, c);
    }
    const box = a.parentElement;
    if (
      box &&
      tag(box) === "div" &&
      box.children.length === 1 &&
      textOf(box).trim() === textOf(a).trim() &&
      !box.closest("figure")
    ) {
      const figure = doc.createElement("figure");
      box.replaceWith(figure);
      figure.appendChild(a);
    }
    n++;
  }
  return n;
}

const VIEWER_MARK = "data-h2e-viewer";
/** Takes out the words largerPictures marked. */
export function dropViewerWords(root: ParentNode): void {
  for (const e of all(root, `[${VIEWER_MARK}]`)) e.remove();
}
