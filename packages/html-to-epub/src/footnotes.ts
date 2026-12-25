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

import { all, isElement, linkDensity, tag, textOf } from "./dom.ts";

export interface Note {
  key: string;
  label: string;
  /** A detached copy of the note's content. */
  content: Element;
  /** The title of the list it came from, when the page has several ("Notes", "Sources"). */
  group?: string;
  /** Where its list stands in the page, to set the lists in the page's order. */
  groupAt?: number;
  /** The list it stands in on the page, when that list is written again whole, and its place. */
  list?: number;
  listAt?: number;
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
/** Ids and classes of notes and reference entries ("fn3", "cite_note-4", "bib.bib12", "ref-CR7"). */
const NOTE_MARK =
  /(^|[\s_.:-])(fn|ftn|f?en|foot-?notes?|end-?notes?|side-?notes?|notes?|cite|citations?|ref|refs|references?|bib|bibr?|biblio|bibitem|bibliography|cr)(?=[\s_.:-]|\d|$)/i;
/** Classes of a numbered statement, equation or listing of the text, which links cite by number. */
const NUMBERED_PART =
  /(^|[\s_-])(theorems?|lemmas?|propositions?|corollar(y|ies)|definitions?|remarks?|conjectures?|proofs?|equations?|equationgroup|eqn|algorithms?|listings?)(?=[\s_-]|$)/i;
const HEADINGS = "h1, h2, h3, h4, h5, h6";
const DRAWN = "figure, table, img, picture, svg, video";
/** Elements round a target that tell what it is (noteMark). */
const MARK_LEVELS = 3;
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

/** The target, or the list or box round it, is marked as a note or a reference entry. */
function noteMark(target: Element): boolean {
  let e: Element | null = target;
  for (let n = 0; e && n < MARK_LEVELS; n++, e = e.parentElement) {
    if (/^(body|main|article)$/.test(tag(e))) return false;
    if (NOTE_MARK.test(e.getAttribute("id") ?? "")) return true;
    if (tag(e) === "a" && NOTE_MARK.test(e.getAttribute("name") ?? "")) return true;
    if (NOTE_MARK.test(e.getAttribute("class") ?? "")) return true;
    if (/^doc-(endnotes?|footnote|biblio(entry|graphy))$/.test(e.getAttribute("role") ?? ""))
      return true;
  }
  return false;
}

/** The text that opens at `target`: its own, or what follows an empty anchor. */
function textAt(target: Element): string {
  const own = textOf(target).trim();
  const box = target.parentElement;
  if (own.length > 12 || !box) return own;
  let t = own;
  for (let n = target.nextSibling; n && t.length < 40; n = n.nextSibling) t += n.textContent ?? "";
  const prev = target.previousSibling;
  if (prev?.nodeType === 3 && /[[(]\s*$/.test(prev.textContent ?? "")) t = `[${t}`;
  return t.trim();
}

/** `text` opens with the label as notes print it: "[3] …", "3. …", "3) …", "* …". */
export function opensWithLabel(text: string, label: string): boolean {
  const l = label.replace(/^[[(]\s*|\s*[\])]$/g, "");
  if (!l) return false;
  const at = /^\s*[[(]?\s*/.exec(text)?.[0].length ?? 0;
  if (text.slice(at, at + l.length).toLowerCase() !== l.toLowerCase()) return false;
  const next = text.slice(at + l.length);
  return /^[*†‡§¶#]/.test(l) ? true : /^\s*[\]).:]/.test(next);
}

/**
 * Is what a short link leads to a note? Papers link the numbers in "Section 3", "Fig. 1",
 * "Theorem 2" and "(4)" too, and those targets are the text itself. Told from the target and
 * the link together (W-1800):
 * - a heading, figure, table, caption, or a numbered statement or equation is no note, nor
 *   anything inside a heading, unless it is marked as one (some sites set each note as a table);
 * - an anchor set just before a heading, figure or table is that block's;
 * - a box that holds a heading is a part of the text, unless the link itself is marked as a note's;
 *   one that holds a figure, table or picture is, unless link or target is marked as a note's;
 * - a bare number, or one in round brackets, not raised, needs a target that is marked as a note,
 *   links back, or (outside lists, whose items the text cites too) opens with that number.
 */
function isNote(
  ref: Element,
  target: Element,
  label: string,
  link: { explicit: boolean; sup: boolean },
): boolean {
  const marked = noteMark(target);
  const refId = ref.getAttribute("id") ?? ref.closest("sup")?.getAttribute("id") ?? "";
  const backs =
    !!refId && all(target, "a[href]").some((a) => a.getAttribute("href") === `#${refId}`);
  const sure = link.explicit || backs;
  if (target.closest(HEADINGS)) return false;
  if (!marked && !sure) {
    if (target.closest("figure, figcaption, caption")) return false;
    if (/^(table|tr|tbody|img|picture|svg|math)$/.test(tag(target))) return false;
    if (NUMBERED_PART.test(target.getAttribute("class") ?? "")) return false;
  }
  if (!sure && !textOf(target).trim()) {
    // An empty anchor: whose is it? The block it opens, when no words come between.
    let n: Node | null = target.nextSibling;
    while (n && !isElement(n) && !(n.textContent ?? "").trim()) n = n.nextSibling;
    if (n && isElement(n) && /^(h[1-6]|figure|table|section)$/.test(tag(n))) return false;
  }
  const box = BLOCK.test(tag(target)) ? target : undefined;
  if (box && !sure) {
    if (box.querySelector(HEADINGS)) return false;
    if (!marked && box.querySelector(DRAWN)) return false;
  }
  if (sure || marked || link.sup || /^\[/.test(label)) return true;
  return !target.closest("li") && opensWithLabel(textAt(target), label);
}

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
    if (!isNote(a, target, label, { explicit, sup: !!sup })) continue;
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
  let lists = 0;
  /** The note each entry holds: a list's item, or the note's own block. */
  const keys = new Map<Element, string>();
  for (const b of blocks) {
    // An item that holds one note and little else (its links to other sites' records) is the
    // list's entry; the note's block is a paragraph or a run of words inside it.
    const li = tag(b) === "li" ? null : b.closest("li");
    const one = li && [...blocks].filter((x) => li.contains(x)).length === 1;
    const entry = one && textOf(li).length <= textOf(b).length * 1.5 + 200 ? li : b;
    const p = entry.parentElement;
    if (!p) continue;
    keys.set(entry, b.getAttribute("data-h2e-note") ?? "");
    groups.set(p, [...(groups.get(p) ?? []), entry]);
  }
  // A list inside another's entry (sub-notes "2.1", "2.2" under note 2) goes with that list.
  const numbers = new Map<Element, number>();
  const outermost = (p: Element) => [...groups.keys()].find((g) => g !== p && g.contains(p)) ?? p;
  for (const p of groups.keys()) {
    const top = outermost(p);
    if (!numbers.has(top)) numbers.set(top, ++lists);
    numbers.set(p, numbers.get(top) as number);
  }
  for (const [parent, list] of groups) {
    let container: Element | null = parent;
    const listed = noteList(parent);
    if (
      /^(body|html|main|article)$/.test(tag(container)) ||
      (!listed && textOf(container).length > notesText(list) * 1.5 + 200)
    ) {
      for (const e of list)
        if (!e.hasAttribute("data-h2e-note")) e.setAttribute("data-h2e-notes", "1");
      continue;
    }
    wholeList(parent, list, keys, notes, numbers.get(parent) ?? 0, order);
    dropSubNotes(
      list.map((e) => notes.get(keys.get(e) ?? "")),
      [...groups.keys()].filter((p) => p !== parent && parent.contains(p) && noteList(p)),
    );
    // Words between the notes that are none of them (a line on the sources over the list, an
    // entry nothing cites among runs of text) stay in the text: only the notes are taken out.
    if (besideNotes(parent, keys) >= BESIDE_WORDS) {
      for (const e of list)
        if (!e.hasAttribute("data-h2e-note")) e.setAttribute("data-h2e-notes", "1");
      continue;
    }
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
        const note = notes.get(keys.get(b) ?? "");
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

/** A list whose every item is marked as a note or a reference: written again whole. */
function noteList(parent: Element): boolean {
  if (!/^(ol|ul)$/.test(tag(parent))) return false;
  const items = [...parent.children].filter((e) => tag(e) === "li" && textOf(e).trim());
  return items.every((li) =>
    [li, ...all(li, "[id], a[name]")].some(
      (e) =>
        NOTE_MARK.test(e.getAttribute("id") ?? e.getAttribute("name") ?? "") ||
        (e === li && NOTE_MARK.test(e.getAttribute("class") ?? "")),
    ),
  );
}

/**
 * A list of notes or references is written again as the page has it (W-1801): its entries in the
 * page's order, and those nothing cites too, for the list itself is left out of the text.
 */
function wholeList(
  parent: Element,
  cited: Element[],
  keys: Map<Element, string>,
  notes: Map<string, Note>,
  list: number,
  order: Map<Element, number>,
): void {
  // (spans are the runs cut out of a block by segment: what is between them is not a note)
  const kinds = new Set(cited.map(tag).filter((t) => t !== "span"));
  const entries = [...parent.children].filter((e) => keys.has(e) || kinds.has(tag(e)));
  for (const [i, e] of entries.entries()) {
    let note = notes.get(keys.get(e) ?? "");
    if (!note) {
      if (!textOf(e).trim() || e.querySelector(HEADINGS)) continue;
      const content = e.cloneNode(true) as Element;
      cleanBackLinks(content, new Set());
      dropRecordLinks(content);
      const key = String(notes.size + 1);
      const label = /^\s*[[(]?\s*(\d{1,3})\s*[\]).]/.exec(textOf(e))?.[1];
      note = { key, label: label ?? (tag(parent) === "ol" ? String(i + 1) : ""), content };
      notes.set(key, note);
      keys.set(e, key);
      e.setAttribute("data-h2e-note", key);
      cited.push(e);
    }
    note.list = list;
    note.listAt = order.get(e) ?? 0;
  }
}

/**
 * Sub-notes ("2.1", "2.2") that a page sets as a list inside the entry of the note they belong
 * to are notes of their own, with their labels and links: the entry does not say them again
 * (W-2032). `lists`: such lists, each written whole.
 */
function dropSubNotes(entries: (Note | undefined)[], lists: Element[]): void {
  const ids = new Set(lists.flatMap((l) => all(l, "li[id]").map((li) => li.getAttribute("id"))));
  if (!ids.size) return;
  for (const note of entries) {
    if (!note) continue;
    for (const li of all(note.content, "li[id]")) {
      const list = li.parentElement;
      if (!list || li === note.content || !ids.has(li.getAttribute("id"))) continue;
      li.remove();
      if (!textOf(list).trim() && list !== note.content) list.remove();
    }
  }
}

/** Words a list of notes holds outside its notes and headings. */
function besideNotes(parent: Element, keys: Map<Element, string>): number {
  let words = 0;
  for (const n of Array.from(parent.childNodes)) {
    if (isElement(n) && (keys.has(n) || n.matches(HEADINGS) || linkDensity(n) > 0.5)) continue;
    if (isElement(n) && n.querySelector("[data-h2e-note]")) continue;
    words += (n.textContent ?? "").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  }
  return words;
}
/** Words beside the notes that are text of their own (besideNotes). */
const BESIDE_WORDS = 5;

/** A row of links to a reference's records elsewhere ("View article", "Google Scholar") goes. */
function dropRecordLinks(entry: Element): void {
  for (const row of all(entry, "ul, ol, p, div").reverse()) {
    const text = textOf(row).trim();
    if (!text || row.contains(entry) || !entry.contains(row)) continue;
    if (textOf(entry).trim().length < text.length + 20) continue;
    if (text.length < RECORD_LINKS_CHARS && linkDensity(row) > 0.9) row.remove();
  }
}
/** Longest row of links to a reference's records (dropRecordLinks). */
const RECORD_LINKS_CHARS = 120;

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
  cleanBackLinks(source, refIds);
  return { content: source, block };
}

/** Takes a note's links back to the text out of a copy of it. */
function cleanBackLinks(source: Element, refIds: Set<string>): void {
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
