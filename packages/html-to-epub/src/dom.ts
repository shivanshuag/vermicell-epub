// Parsing and small DOM helpers. Only standard DOM calls are used, so the same code runs on
// the browser's DOMParser and on linkedom in Node.

import { resolveStreamedSegments } from "./streamed.ts";

export const ELEMENT = 1;
export const TEXT = 3;
/** On an `<img>`: the smaller copies of its picture from the page's srcset, widest first. */
export const SMALLER_MARK = "data-h2e-smaller";
/**
 * On an `<img>`: larger copies of its picture the page links to (a picture file round it or
 * named in a data attribute), tried when the picture itself turns out a thumbnail.
 */
export const LARGER_MARK = "data-h2e-larger";
/** On an `<img>`: the page of the site that shows its picture larger (its picture page). */
export const PICTURE_PAGE_MARK = "data-h2e-picture-page";
/** Marks a tree's lists (treeTables), shielded from Readability and set as a tree after. */
export const TREE_MARK = "data-h2e-tree";
/** Marks the figures made from a gallery of thumbnails, and their list (pictureGalleries). */
export const GALLERY_MARK = "data-h2e-gallery";
/**
 * The smaller copies as the mark's value: a JSON list written with spaces, so that no value
 * reads as a picture's address (Readability copies such a value of a lazy image into its src).
 */
export const smallerValue = (urls: string[]) =>
  `[ ${urls.map((u) => JSON.stringify(u)).join(" , ")} ]`;
/** The smaller copies read back from the mark's value. */
export function smallerOf(value: string | null): string[] {
  try {
    const v = JSON.parse(value ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((u): u is string => typeof u === "string") : [];
  } catch {
    return [];
  }
}

/** Parses HTML with the browser's DOMParser, or linkedom where there is none (Node). */
export async function parseHtml(html: string): Promise<Document> {
  const native = (globalThis as { DOMParser?: typeof DOMParser }).DOMParser;
  if (native) {
    const parsed = new native().parseFromString(html, "text/html");
    resolveStreamedSegments(parsed);
    return parsed;
  }
  const { DOMParser: Linkedom } = await import("linkedom");
  const doc = new Linkedom().parseFromString(html, "text/html") as unknown as Document;
  // linkedom keeps attribute case as written (srcSet, onClick); the HTML parser in browsers
  // lowercases them. Do the same so both give the same document.
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const name of el.getAttributeNames()) {
      const lower = name.toLowerCase();
      if (lower === name) continue;
      const value = el.getAttribute(name) ?? "";
      el.removeAttribute(name);
      if (!el.hasAttribute(lower)) el.setAttribute(lower, value);
    }
  }
  normaliseDocument(doc);
  resolveStreamedSegments(doc);
  return doc;
}

const HEAD_TAGS = new Set([
  "meta",
  "title",
  "style",
  "link",
  "base",
  "script",
  "noscript",
  "template",
]);
const DOCTYPE = 10;
const COMMENT = 8;
/** Elements that make a head element (an unclosed `<noscript>`, say) hold page content. */
const CONTENT = "p, div, article, main, section, h1, h2, h3, h4, h5, h6, ul, ol, table, pre";

/**
 * Gives every parsed page the shape the HTML parser in browsers gives it: one `<html>` root
 * holding `<head>` then `<body>`, with all page content inside the body. linkedom keeps what it
 * is given, so a fragment, a page without `<body>` or `<html>`, text outside the root, content
 * inside `<head>` (an element browsers would end the head at), a second `<body>`, a nested
 * `<html>` or a frameset's `<noframes>` text would otherwise lie outside the body, where
 * Readability (which walks up to BODY) fails on it.
 */
export function normaliseDocument(doc: Document): void {
  let html = doc.firstElementChild;
  const loose = Array.from(doc.childNodes).filter(
    (n) => n !== html && n.nodeType !== DOCTYPE && n.nodeType !== COMMENT,
  );
  if (!html || tag(html) !== "html" || loose.length) {
    const root = html && tag(html) === "html" ? html : doc.createElement("html");
    const first = root.firstChild;
    let passed = !root.parentNode;
    for (const n of Array.from(doc.childNodes)) {
      if (n === root) passed = true;
      else if (n.nodeType !== DOCTYPE && n.nodeType !== COMMENT)
        passed ? root.appendChild(n) : root.insertBefore(n, first);
    }
    if (!root.parentNode) doc.appendChild(root);
    html = root;
  }
  const kids = Array.from(html.children);
  const head = kids.find((k) => tag(k) === "head") ?? doc.createElement("head");
  const bodies = kids.filter((k) => tag(k) === "body");
  const body = bodies[0] ?? doc.createElement("body");
  // A body after other content: what comes before it goes to its start, the rest to its end.
  const before: Node[] = [];
  const after: Node[] = [];
  let seenBody = false;
  let inBody = false;
  for (const n of Array.from(html.childNodes)) {
    if (n === head) continue;
    if (n === body) {
      seenBody = true;
      continue;
    }
    if (isElement(n) && tag(n) === "body") {
      after.push(...Array.from(n.childNodes));
      n.remove();
      continue;
    }
    if (isElement(n) && tag(n) === "frameset") {
      // A frameset page reads as its <noframes> text, if any.
      for (const nf of all(n, "noframes")) (seenBody ? after : before).push(...nf.childNodes);
      n.remove();
      continue;
    }
    if (!inBody && !seenBody && n.nodeType !== TEXT && !startsBody(n)) {
      head.appendChild(n);
      continue;
    }
    if (n.nodeType === TEXT && !n.textContent?.trim() && !inBody && !seenBody) {
      head.appendChild(n);
      continue;
    }
    inBody = true;
    (seenBody ? after : before).push(n);
  }
  // Content in the head: the body starts at the first element browsers would end the head at.
  const headKids = Array.from(head.childNodes);
  // (An empty element there, a script's mount point, ends nothing: it holds no text.)
  const cut = headKids.findIndex(
    (n) => !!n.textContent?.trim() && (n.nodeType === TEXT || startsBody(n)),
  );
  if (cut >= 0) before.unshift(...headKids.slice(cut));
  html.insertBefore(head, html.firstChild);
  html.insertBefore(body, head.nextSibling);
  body.prepend(...before);
  body.append(...after);
  // Nested <html>, <head> and <body> tags inside the body: browsers drop the tags, not the text.
  for (const el of all(body, "html, head, body, frameset").reverse())
    if (tag(el) === "frameset")
      el.replaceWith(...all(el, "noframes").flatMap((nf) => [...nf.childNodes]));
    else unwrap(el);
}

function startsBody(n: Node): boolean {
  if (!isElement(n)) return false;
  return !HEAD_TAGS.has(tag(n)) || !!n.querySelector(CONTENT);
}

export function isElement(n: Node | null | undefined): n is Element {
  return !!n && n.nodeType === ELEMENT;
}

export function tag(n: Node): string {
  return isElement(n) ? (n.localName || n.nodeName).toLowerCase() : "";
}

export function all(root: ParentNode, selector: string): Element[] {
  return Array.from(root.querySelectorAll(selector));
}

/**
 * Whether `a` starts before `b` on the page (an element starts before what is in it). Not
 * `compareDocumentPosition`: linkedom's compares how deep the two are nested, so in Node it
 * gave another answer than a browser for the same page (W-1924).
 */
export function startsBefore(a: Node, b: Node): boolean {
  const path = (n: Node) => {
    const up: Node[] = [];
    for (let e: Node | null = n; e; e = e.parentNode) up.push(e);
    return up.reverse();
  };
  const pa = path(a);
  const pb = path(b);
  if (a === b || pa[0] !== pb[0]) return false;
  let i = 1;
  while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
  const ca = pa[i];
  const cb = pb[i];
  if (!ca || !cb) return !ca;
  for (let s = ca.nextSibling; s; s = s.nextSibling) if (s === cb) return true;
  return false;
}

/** Collapsed, trimmed text. */
export function textOf(n: Node | null | undefined): string {
  return (n?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Whether `n` holds any text but white space (as textOf, stopping at the first word). */
export function hasText(n: Node): boolean {
  for (let c = n.firstChild; c; c = c.nextSibling) {
    if (c.nodeType === 3 || c.nodeType === 4) {
      if ((c.nodeValue ?? "").trim()) return true;
    } else if (c.nodeType === 1 && hasText(c)) return true;
  }
  return false;
}

/**
 * Whether `up` holds text outside its child `inner`: textOf(up) differs from textOf(inner)
 * just when it does, found without reading the whole of `up`'s text.
 */
export function textBeside(up: Element, inner: Element): boolean {
  for (let c = up.firstChild; c; c = c.nextSibling) {
    if (c === inner) continue;
    if (c.nodeType === 3 || c.nodeType === 4) {
      if ((c.nodeValue ?? "").trim()) return true;
    } else if (c.nodeType === 1 && hasText(c)) return true;
  }
  return false;
}

const BLOCK_EDGE =
  /^(address|article|aside|blockquote|br|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|ol|p|section|table|td|th|tr|ul)$/;

/**
 * An element's text as it reads on the page, with a space where a block (a div, a paragraph,
 * a line break) begins or ends: a caption's text and its credit set in two divs do not run
 * into one word, as they do in `textContent`.
 */
export function spacedText(n: Node | null | undefined): string {
  if (!n) return "";
  const parts: string[] = [];
  const walk = (x: Node) => {
    if (x.nodeType === TEXT) parts.push(x.nodeValue ?? "");
    else if (isElement(x)) {
      const edge = BLOCK_EDGE.test(tag(x));
      if (edge) parts.push(" ");
      for (const c of Array.from(x.childNodes)) walk(c);
      if (edge) parts.push(" ");
    }
  };
  walk(n);
  return parts.join("").replace(/\s+/g, " ").trim();
}

export function classAndId(el: Element): string {
  return `${el.getAttribute("class") ?? ""} ${el.getAttribute("id") ?? ""}`;
}

/** Share of an element's text that sits inside links. */
export function linkDensity(el: Element): number {
  const total = textOf(el).length;
  if (!total) return 0;
  return Math.min(1, linkedLength(el) / total);
}

/**
 * Characters of text inside links: `<a href>` only (a named anchor, `<a id=x>`, is not a link,
 * and an unclosed one can hold the rest of the page), each counted once when links nest.
 */
export function linkedLength(el: Element): number {
  let linked = 0;
  for (const a of all(el, "a[href]")) {
    const outer = a.parentElement?.closest("a[href]");
    if (!outer || !el.contains(outer)) linked += textOf(a).length;
  }
  return linked;
}

export function remove(n: Node): void {
  n.parentNode?.removeChild(n);
}

/** Replaces an element by its children. */
export function unwrap(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

export function resolveUrl(href: string, base: string): string | undefined {
  try {
    return new URL(href.trim(), base).href;
  } catch {
    return undefined;
  }
}

/** The URL without its fragment, for comparing pages. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.href.replace(/\/$/, "");
  } catch {
    return url;
  }
}
