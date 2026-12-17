// Footnotes, found before Readability runs (it may drop or reshape the notes list). A note
// reference is an in-page link to a note: the common markups are
//   Pandoc / markdown-it   a.footnote-ref[href="#fn1"]        → li#fn1
//   kramdown / Jekyll      sup#fnref:1 > a.footnote           → li#fn:1
//   MediaWiki              sup.reference > a[href=#cite_note-…] → li#cite_note-…
//   newsletter platforms   a.footnote-anchor[href=#footnote-1] → div.footnote#footnote-1
//   WordPress              sup.fn > a                          → ol.wp-block-footnotes > li
//   hand-written           a[href=#f1n] "[1]"                  → a[name=f1n] inside a notes block
// plus any short numeric or symbol link to a later anchor. Notes are copied out, marked in the
// page, and written as EPUB notes (pop-ups) after the article.

import { all, isElement, tag, textOf } from "./dom.ts";

export interface Note {
  key: string;
  label: string;
  /** A detached copy of the note's content. */
  content: Element;
  /** The title of the list it came from, when the page has several ("Notes", "Sources"). */
  group?: string;
  /** Where its list stands in the page, to set the lists in the page's order. */
  groupAt?: number;
}

export interface Notes {
  notes: Map<string, Note>;
  heading?: string;
}

const EXPLICIT_REF =
  '.footnote-ref, .footnote-anchor, a.footnote, .fn-ref, .footnoteRef, [role="doc-noteref"], [rel="footnote"], [epub\\:type="noteref"]';
const REF_ID =
  /^(fnref|fn-?ref|ref-?fn|footnote-?ref|footnote-anchor|cite_ref|noteref|easy-footnote|ftnref|_ftnref|endnote-?ref|r-?fn)/i;
const LABEL = /^[[(]?\s*(\d{1,3}|[a-z]|[ivx]{1,5}|[*†‡§¶#]+)\s*[\])]?$/i;
const BACK = /^(↩︎?|↩|\^|↑|⏎|back|return|↩︎?)$/i;
const BACK_CLASS =
  /(backlink|footnote-back|reversefootnote|footnote-return|mw-cite-backlink|footnote-number|fn-back|backref)/i;
const BLOCK = /^(li|p|div|aside|dd|section|td|blockquote|footer)$/;
const NOTES_HEADING =
  /^(notes?|foot ?notes?|end ?notes?|references?|sources?|citations?|notes and references)\b/i;
/** Most words and characters in a heading set straight before the notes, in any language. */
const NOTES_HEADING_WORDS = 2;
const NOTES_HEADING_CHARS = 30;
const NOTES_HEADING_BESIDE = 4;
/** Letters beside heading `h` in its wrapper `box`, outside links. */
function besideHeading(box: Element, h: Element): number {
  if (box === h) return 0;
  const copy = box.cloneNode(true) as Element;
  for (const e of all(copy, "h1, h2, h3, h4, h5, h6, a")) e.remove();
  return (textOf(copy).match(/\p{L}/gu) ?? []).length;
}
const shortHeading = (t: string) =>
  !!t.trim() &&
  t.trim().split(/\s+/).length <= NOTES_HEADING_WORDS &&
  t.trim().length <= NOTES_HEADING_CHARS;

/** The superscript a note link sits in, or the one that is its whole text (a > sup). */
function supOf(a: Element): Element | null {
  const around = a.closest("sup");
  if (around) return around;
  const inner = a.querySelector("sup");
  return inner && textOf(inner) === textOf(a) ? inner : null;
}

export function findFootnotes(doc: Document): Notes {
  const order = new Map<Element, number>();
  for (const [i, el] of all(doc, "*").entries()) order.set(el, i);
  const byId = new Map<string, Element>();
  for (const el of all(doc, "[id]")) {
    const id = el.getAttribute("id");
    if (id && !byId.has(id)) byId.set(id, el);
  }
  for (const a of all(doc, "a[name]")) {
    const n = a.getAttribute("name");
    if (n && !byId.has(n)) byId.set(n, a);
  }

  interface Found {
    ref: Element;
    target: Element;
    label: string;
  }
  const found: Found[] = [];
  for (const a of all(doc, 'a[href^="#"]')) {
    const href = a.getAttribute("href") ?? "";
    let frag = href.slice(1);
    try {
      frag = decodeURIComponent(frag);
    } catch {}
    const target = frag && byId.get(frag);
    if (!target || target === a || target.contains(a)) continue;
    const ai = order.get(a) ?? 0;
    const ti = order.get(target) ?? 0;
    if (ti <= ai) continue; // back-links point up
    if (/^h[1-6]$/.test(tag(target)) || /^(section|main|article|body|ol|ul)$/.test(tag(target)))
      continue;
    const label = textOf(a);
    const sup = supOf(a);
    const explicit =
      a.matches(EXPLICIT_REF) ||
      !!a.closest("sup.reference, sup.footnote-ref, sup.fn, .footnote-ref") ||
      REF_ID.test(a.getAttribute("id") ?? "") ||
      REF_ID.test(sup?.getAttribute("id") ?? "");
    const generic = LABEL.test(label) && (!!sup || /^[[(]/.test(label) || /^\d+$/.test(label));
    if (!explicit && !generic) continue;
    if (!label || label.length > 12) continue;
    if (!textOf(target) && !target.parentElement) continue;
    found.push({ ref: a, target, label });
  }
  // A generic match needs company: one stray numeric link is not a notes system.
  const lone = found.length === 1 ? found[0]?.ref : undefined;
  if (lone && !lone.matches(EXPLICIT_REF) && !supOf(lone)) return { notes: new Map() };

  const notes = new Map<string, Note>();
  const targets = new Set(found.map((f) => f.target));
  const refIds = new Set<string>();
  for (const f of found) {
    const id = f.ref.getAttribute("id") ?? f.ref.closest("sup")?.getAttribute("id");
    if (id) refIds.add(id);
  }
  const keyOf = new Map<Element, string>();
  const blocks = new Set<Element>();
  for (const f of found) {
    let key = keyOf.get(f.target);
    if (!key) {
      const got = extract(f.target, targets, refIds, doc);
      const content = got?.content;
      if (!got || !content || !textOf(content)) continue;
      key = String(notes.size + 1);
      keyOf.set(f.target, key);
      notes.set(key, { key, label: f.label.replace(/^[[(]\s*|\s*[\])]$/g, ""), content });
      const block = got.block ?? noteBlock(f.target);
      if (block) {
        block.setAttribute("data-h2e-note", key);
        blocks.add(block);
      }
    }
    f.ref.setAttribute("data-h2e-noteref", key);
  }
  if (!notes.size) return { notes };
  // A note may cite another note (an explanatory note citing its source): the copies were
  // made before those inner links were marked, so mark them in the copies too. A note cited
  // only from another note is then written as well.
  for (const note of notes.values()) {
    for (const a of all(note.content, 'a[href^="#"]')) {
      let frag = (a.getAttribute("href") ?? "").slice(1);
      try {
        frag = decodeURIComponent(frag);
      } catch {}
      const target = frag ? byId.get(frag) : undefined;
      const key = target && keyOf.get(target);
      if (key) a.setAttribute("data-h2e-noteref", key);
    }
  }

  // An inline "Notes" label before the first wrapped note (<b>Notes</b><br/><br/>[1] …).
  let heading: string | undefined;
  const firstWrapped = [...blocks].find((b) => tag(b) === "span");
  if (firstWrapped) {
    let prev = firstWrapped.previousSibling;
    while (
      prev &&
      (tag(prev) === "br" || (prev.nodeType === 3 && !(prev.textContent ?? "").trim()))
    )
      prev = prev.previousSibling;
    if (
      prev &&
      isElement(prev) &&
      /^(b|strong|h[1-6]|p)$/.test(tag(prev)) &&
      NOTES_HEADING.test(textOf(prev)) &&
      textOf(prev).length < 40
    ) {
      heading = textOf(prev);
      prev.setAttribute("data-h2e-notes", "1");
    }
  }

  let named: string | undefined;
  let namedEl: Element | undefined;
  // The container holding the notes, and its heading, are dropped from the article: the notes
  // are written again, cleaned, in a section of their own.
  const groups = new Map<Element, Element[]>();
  for (const b of blocks) {
    const p = b.parentElement;
    if (!p) continue;
    groups.set(p, [...(groups.get(p) ?? []), b]);
  }
  for (const [parent, list] of groups) {
    let container: Element | null = parent;
    if (
      /^(body|html|main|article)$/.test(tag(container)) ||
      textOf(container).length > notesText(list) * 1.5 + 200
    )
      continue;
    // Climb while the wrapper holds little besides the notes (div.reflist > ol.references).
    while (
      container.parentElement &&
      !/^(body|html|main|article)$/.test(tag(container.parentElement)) &&
      textOf(container.parentElement).length < textOf(container).length + 40
    )
      container = container.parentElement;
    container.setAttribute("data-h2e-notes", "1");
    let got = false;
    // The notes' section climbed into whole: its heading is inside, before the first note.
    const inner = container.querySelector("h1, h2, h3, h4, h5, h6");
    const firstNote = list[0];
    // W-1316: the list's own title (the last heading inside before its first note, or a short heading
    // straight before it), kept with its notes: a page with two lists ("Notes" and "Sources")
    // shows both titles.
    const before = container.previousElementSibling;
    const beforeHeading =
      before && (/^h[1-6]$/.test(tag(before)) ? before : before.querySelector("h2, h3, h4"));
    const own = firstNote
      ? all(container, "h1, h2, h3, h4, h5, h6")
          .filter(
            (h) => (order.get(h) ?? 0) < (order.get(firstNote) ?? 0) && !h.contains(firstNote),
          )
          .pop()
      : undefined;
    const title =
      own && shortHeading(textOf(own))
        ? textOf(own)
        : before &&
            beforeHeading &&
            !before.querySelector("ul, ol, dl, p, table, figure") &&
            besideHeading(before, beforeHeading) <= NOTES_HEADING_BESIDE &&
            shortHeading(textOf(beforeHeading))
          ? textOf(beforeHeading)
          : undefined;
    if (title)
      for (const b of list) {
        const note = notes.get(b.getAttribute("data-h2e-note") ?? "");
        if (!note) continue;
        note.group = title.replace(/\s+/g, " ").trim();
        note.groupAt = order.get(b) ?? 0;
      }
    if (
      inner &&
      firstNote &&
      (order.get(inner) ?? 0) < (order.get(firstNote) ?? 0) &&
      !inner.contains(firstNote) &&
      shortHeading(textOf(inner))
    ) {
      // (an English name there is a part's, "Notes" beside "References": the heading over the
      // section, found below, names them all)
      if (!NOTES_HEADING.test(textOf(inner))) named ??= textOf(inner).trim();
    }
    let probe: Element | null = container;
    for (let up = 0; probe && up < 3 && !got; up++) {
      let prev = probe.previousElementSibling;
      for (let i = 0; prev && i < 3; i++, prev = prev.previousElementSibling) {
        const h = /^h[1-6]$/.test(tag(prev)) ? prev : prev.querySelector("h2, h3, h4");
        if (h && NOTES_HEADING.test(textOf(h)) && textOf(prev).length < 80) {
          heading ??= textOf(h);
          got = true;
          prev.setAttribute("data-h2e-notes", "1");
          break;
        }
        // In any language: the heading set straight before the notes, a word or a few, heads
        // them ("出典", "הערות שוליים"); the page's own name for its notes, if no English one.
        // Only when no English name is found (then the heading stays, as a heading of the text).
        // (straight before the notes' own box: one before a box holding them and more is
        // another section's, "Author information" over a box of affiliations and references)
        if (
          up === 0 &&
          i === 0 &&
          h &&
          // (a wrapper of the heading alone, beside it only links: an edit link)
          !prev.querySelector("ul, ol, dl, p, table, figure") &&
          besideHeading(prev, h) <= NOTES_HEADING_BESIDE &&
          shortHeading(textOf(h))
        ) {
          if (!named) {
            named = textOf(h).trim();
            namedEl = prev;
          }
          got = true;
          break;
        }
        if (textOf(prev).length > 80) break;
      }
      probe = probe.parentElement;
      if (probe && textOf(probe).length > notesText(list) * 1.5 + 300) break;
    }
  }
  if (!heading && namedEl) namedEl.setAttribute("data-h2e-notes", "1");
  return { notes, heading: heading ?? named };
}

function notesText(list: Element[]): number {
  return list.reduce((n, el) => n + textOf(el).length, 0);
}

/** The element to remove from the article for this note. */
function noteBlock(target: Element): Element | undefined {
  if (BLOCK.test(tag(target))) return target;
  return (
    target.parentElement?.closest("li, p, div, dd, td, aside, section, blockquote, font") ??
    undefined
  );
}

/** A detached copy of one note's content, without its back-links. */
function extract(
  target: Element,
  targets: Set<Element>,
  refIds: Set<string>,
  doc: Document,
): { content: Element; block?: Element } | undefined {
  let source: Element;
  let block: Element | undefined;
  if (BLOCK.test(tag(target))) {
    source = target.cloneNode(true) as Element;
  } else {
    // An anchor inside a block: the block if it holds this note alone, else the run of nodes
    // from this anchor up to the next note's anchor.
    const outer = target.parentElement?.closest(
      "li, p, div, dd, td, aside, section, blockquote, font",
    );
    if (!outer) return undefined;
    const others = [...targets].filter((t) => t !== target && outer.contains(t));
    if (!others.length && textOf(outer).length < 4000) source = outer.cloneNode(true) as Element;
    else ({ content: source, wrapper: block } = segment(target, targets, doc));
  }
  for (const a of all(source, "a")) {
    const href = a.getAttribute("href") ?? "";
    const text = textOf(a);
    const id = href.startsWith("#") ? href.slice(1) : "";
    if (
      BACK.test(text) ||
      BACK_CLASS.test(a.getAttribute("class") ?? "") ||
      (id && refIds.has(id))
    ) {
      const parent = a.parentElement;
      a.remove();
      if (
        parent &&
        BACK_CLASS.test(parent.getAttribute("class") ?? "") &&
        !textOf(parent).replace(/[\s^↑]/g, "")
      )
        parent.remove();
    }
  }
  for (const el of all(source, ".mw-cite-backlink, .footnote-back, .reversefootnote")) el.remove();
  return { content: source, block };
}

/**
 * One note out of a block holding several (or the article itself, as on hand-written pages):
 * the nodes from this anchor up to the next. The originals are moved into a wrapper so that
 * only they, not the whole block, are dropped from the article.
 */
function segment(
  target: Element,
  targets: Set<Element>,
  doc: Document,
): { content: Element; wrapper: Element } {
  const out = doc.createElement("div");
  const run: Node[] = [];
  // Climb to the anchor's top-level position inside its block.
  let start: Node = target;
  while (
    start.parentElement &&
    !BLOCK.test(tag(start.parentElement)) &&
    start.parentElement.childNodes.length === 1
  )
    start = start.parentElement;
  let node: Node | null = start;
  let first = true;
  while (node) {
    if (
      !first &&
      isElement(node) &&
      [...targets].some((t) => t === node || (node as Element).contains(t))
    )
      break;
    out.appendChild(node.cloneNode(true));
    run.push(node);
    first = false;
    node = node.nextSibling;
  }
  const before = start.previousSibling;
  if (before && before.nodeType === 3)
    before.textContent = (before.textContent ?? "").replace(/[[(]\s*$/, "");
  const wrapper = doc.createElement("span");
  start.parentNode?.insertBefore(wrapper, start);
  for (const n of run) wrapper.appendChild(n);
  // "[1] text [2" → drop the target's own label and trailing brackets and breaks.
  const firstEl = out.firstChild;
  if (firstEl && isElement(firstEl) && LABEL.test(textOf(firstEl))) firstEl.remove();
  const lead = out.firstChild;
  if (lead && lead.nodeType === 3)
    lead.textContent = (lead.textContent ?? "").replace(/^\s*[\])]?\s*/, "");
  while (
    out.lastChild &&
    (tag(out.lastChild) === "br" ||
      (out.lastChild.nodeType === 3 && /^[\s[(]*$/.test(out.lastChild.textContent ?? "")))
  )
    out.lastChild.remove();
  const tail = out.lastChild;
  if (tail && tail.nodeType === 3)
    tail.textContent = (tail.textContent ?? "").replace(/\s*[[(]\s*$/, "");
  return { content: out, wrapper };
}
