// Parts of the text that the clean-up would drop with the furniture they look like, set right
// before it runs: panels that a labelled button opens, a wiki article's fact box, a time's unit
// written once for the eye and once for the ear. And the reverse: whole articles that the page
// loads below its own.

import {
  all,
  classAndId,
  linkDensity,
  pageKey,
  remove,
  spacedText,
  startsBefore,
  tag,
  textOf,
} from "./dom.ts";
import {
  BOX_PITCH,
  fourGrams,
  GALLERY_MARK,
  JUNK,
  JUNK_TEXT,
  SITE_HEADING,
  UNIT_MARK,
} from "./preclean.ts";

const wordsOf = (t: string) =>
  t
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const line = (n: Node | null | undefined) => textOf(n).replace(/\s+/g, " ").trim();

/** Characters of a paragraph that make a closed panel a part of the text (openPanels). */
const PANEL_PROSE = 100;
/** Share of a panel's runs of four words shown elsewhere that makes it a second copy. */
const PANEL_COPY = 0.3;
const PANELS = '[aria-hidden="true"], [hidden], [style*="display"]';
const hiddenPanel = (el: Element) =>
  /^(div|section)$/.test(tag(el)) &&
  (el.getAttribute("aria-hidden") === "true" ||
    el.hasAttribute("hidden") ||
    /display\s*:\s*none/i.test(el.getAttribute("style") ?? ""));

/**
 * A closed panel of the article (W-1870): a transcript or an answer that a button or a heading
 * with words of its own opens. The page ties the two together (`aria-controls`,
 * `aria-labelledby`, a link to the panel's id). The panel stays, opened, under the button's
 * words as a heading, when it holds a paragraph of prose, is not mostly links, asks nothing of
 * the reader, and says what the page does not already show. Share menus, notices, comment forms
 * and navigation fail one of these. Returns the number of panels opened.
 */
export function openPanels(doc: Document): number {
  const body = doc.body;
  if (!body) return 0;
  const panels = all(body, PANELS).filter(
    (el) =>
      hiddenPanel(el) &&
      !!el.closest('article, main, [role="main"]') &&
      !el.closest(
        '[role="dialog"], nav, aside, footer, header, form, figure, table, [data-h2e-note]',
      ) &&
      !JUNK.test(classAndId(el)) &&
      !el.querySelector("form, input, select, textarea, iframe") &&
      linkDensity(el) < 0.3 &&
      !panelPitch(el) &&
      all(el, "p").some((p) => textOf(p).trim().length >= PANEL_PROSE),
  );
  if (!panels.length) return 0;
  // The words the reader sees: the page's, without what is still closed.
  const shown = body.cloneNode(true) as Element;
  for (const e of all(shown, `script, style, template, noscript, ${PANELS}`))
    if (/^(script|style|template|noscript)$/.test(tag(e)) || hiddenPanel(e)) remove(e);
  const seen = fourGrams(textOf(shown));
  let n = 0;
  for (const el of panels) {
    if (
      el.parentElement?.closest(PANELS) &&
      all(body, PANELS).some((o) => o !== el && hiddenPanel(o) && o.contains(el))
    )
      continue;
    const control = controlOf(doc, el);
    if (!control) continue;
    const own = fourGrams(textOf(el));
    const copied = [...own.keys()].filter((g) => seen.has(g)).length;
    if (!own.size || copied / own.size >= PANEL_COPY) continue;
    el.removeAttribute("aria-hidden");
    el.removeAttribute("hidden");
    if (/display\s*:\s*none/i.test(el.getAttribute("style") ?? "")) el.removeAttribute("style");
    const label = line(control);
    const titled =
      control.closest("h2, h3, h4, h5, h6") ?? control.querySelector("h2, h3, h4, h5, h6");
    const h = doc.createElement(titled ? tag(titled) : `h${levelAt(body, el)}`);
    h.textContent = label;
    el.setAttribute(PANEL_MARK, String(n));
    // The button, and the heading whose whole text it is, give way to the panel's heading.
    const opener = titled?.contains(control) && line(titled) === label ? titled : control;
    opener.setAttribute(OPENER_MARK, el.getAttribute(PANEL_MARK) ?? "");
    el.prepend(h);
    for (const g of own.keys()) seen.set(g, 1);
    n++;
  }
  return n;
}

const PANEL_MARK = "data-h2e-panel";
const OPENER_MARK = "data-h2e-opener";

/** An opened panel set aside, and what stands before it: a paragraph's text or a picture. */
export interface ShelvedPanel {
  el: Element;
  id: string;
  before: string;
}
/** A paragraph by its words, a picture by its address; "" for a line too short to know by. */
const placeKey = (e: Element) => {
  if (tag(e) === "img") return e.getAttribute("src") ?? "";
  const t = line(e);
  return t.length >= PLACE_LETTERS ? t : "";
};
const PLACE_LETTERS = 25;

/**
 * Sets the opened panels aside while Readability looks for the article: a transcript many times
 * as long as the text around it would be taken for the whole article. Returns the panels, for
 * restorePanels.
 */
export function shelvePanels(doc: Document): ShelvedPanel[] {
  const out: ShelvedPanel[] = [];
  const marked = all(doc, `[${PANEL_MARK}]`);
  if (!marked.length) return out;
  let before = "";
  for (const e of all(doc.body, `p, img, [${PANEL_MARK}]`)) {
    if (marked.some((m) => m !== e && m.contains(e))) continue;
    if (e.hasAttribute(PANEL_MARK))
      out.push({ el: e, id: e.getAttribute(PANEL_MARK) ?? "", before });
    else before = placeKey(e) || before;
  }
  for (const { el } of out) {
    remove(el);
    el.removeAttribute(PANEL_MARK);
  }
  return out;
}

/**
 * Puts the panels back where they stood: in place of their button, else after what stood before
 * them. One whose surroundings are not in the article stays out, and the
 * report says so.
 */
export function restorePanels(article: Element, panels: ShelvedPanel[], removed: string[]): void {
  const last = new Map<string, Element>();
  const openers = all(article, `[${OPENER_MARK}]`);
  for (const { el, id, before } of panels) {
    const opener = openers.find((o) => o.getAttribute(OPENER_MARK) === id);
    const after =
      last.get(before) ??
      (before ? all(article, "p, img").find((p) => placeKey(p) === before) : undefined);
    if (opener) opener.replaceWith(el);
    else if (after) (after.closest("figure, a, p") ?? after).after(el);
    else {
      removed.push(`closed panel "${line(el).slice(0, 60)}"`);
      continue;
    }
    last.set(before, el);
  }
}

/** The element outside the panel that opens it, when it has words that are no site's label. */
function controlOf(doc: Document, panel: Element): Element | undefined {
  const id = panel.getAttribute("id");
  const by = (panel.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
  return all(
    doc,
    "[aria-controls], [data-target], [data-bs-target], a[href^='#'], [role='button'][id], [role='tab'][id], button[id], h2[id], h3[id], h4[id], h5[id], h6[id]",
  ).find((c) => {
    if (panel.contains(c) || c.closest("nav, header, footer, aside")) return false;
    const opens =
      (!!id &&
        ((c.getAttribute("aria-controls") ?? "").split(/\s+/).includes(id) ||
          ["data-target", "data-bs-target", "href"].some((k) => c.getAttribute(k) === `#${id}`))) ||
      by.includes(c.getAttribute("id") ?? "");
    if (!opens) return false;
    const t = line(c);
    return (
      wordsOf(t).length > 0 &&
      t.length <= 200 &&
      !JUNK_TEXT.test(t) &&
      !SITE_HEADING.test(t) &&
      !BOX_PITCH.test(t)
    );
  });
}

/** A pitch, by its paragraphs: a long transcript may say "newsletter" once. */
function panelPitch(el: Element): boolean {
  const ps = all(el, "p").filter((p) => textOf(p).trim());
  return ps.filter((p) => BOX_PITCH.test(textOf(p))).length * 5 > ps.length;
}

/** The level under the heading before `at`, for a heading set there. */
function levelAt(body: Element, at: Element): number {
  let level = 2;
  for (const h of all(body, "h1, h2, h3, h4, h5, h6")) {
    if (!startsBefore(h, at)) break;
    level = Number(tag(h)[1]);
  }
  return Math.min(6, Math.max(3, level + 1));
}

const FACT_BOX = /(^|[\s_-])infobox([\s_-]|$)/i;
/** Fewest rows of a name and its value in a fact box. */
const FACT_ROWS = 2;
/** Least width in CSS pixels of a fact box's picture: smaller ones are flags and icons. */
const FACT_PICTURE = 100;
/** The same for the longer side of one that stands beside a picture of that width. */
const FACT_PICTURE_BESIDE = 50;
const SITE_PARTS =
  "style, script, link, .noprint, .mw-editsection, .navbar, .mw-collapsible-toggle, a[href*='action=edit'][href*='section=']";
const PLACE_PARTS =
  ".geo-default, .geo-nondefault, .geo, #coordinates, .mw-kartographer-map, .mw-kartographer-maplink, .locmap";
/** What a cell can hold besides words. */
const MEDIA = "img, table, math, audio, video, iframe";
const MAP_FILE = /(^|[^\p{L}])(location|locator|lagekarte|positionskarte)([^\p{L}]|$)/iu;

/**
 * A wiki article's fact box (W-1871): rows of a name and its value, under a class that names an
 * infobox. The box stays where the page puts it, as a plain table: its title is the caption
 * (left out when it is the article's), a line across both columns stays one, and its pictures
 * go before it as figures. Maps, coordinates, edit links and the row of links to other sites
 * are the site's. A box of links to the neighbouring pages (years, centuries) and one with
 * columns of its own are not fact boxes and go as before. Returns the number of boxes kept.
 */
export function factBoxes(doc: Document, titles: string[]): number {
  const names = titles.map((t) => wordsOf(t).join(" "));
  let n = 0;
  for (const box of all(doc, '[class*="infobox" i]')) {
    if (!/^(table|div|aside)$/.test(tag(box)) || !doc.contains(box)) continue;
    if (!FACT_BOX.test(box.getAttribute("class") ?? "")) continue;
    if (box.closest("nav, footer, header, figure, li, [class*='navbox' i]")) continue;
    if (tag(box) !== "table" && !box.querySelector("table")) continue;
    const work = box.cloneNode(true) as Element;
    // The clean-up keeps a box that the notes are cited in; such a box loses nothing here.
    const cited = !!box.querySelector("[data-h2e-note], [data-h2e-noteref]");
    const cut = new Set<Element>();
    for (const e of all(work, cited ? SITE_PARTS : `${SITE_PARTS}, ${PLACE_PARTS}`)) {
      const row = e.closest("tr");
      if (row) cut.add(row);
      remove(e);
    }
    const out: FactBox = {
      rows: [],
      figures: [],
      pairs: 0,
      sibling: 0,
      cited,
      cut,
      emptied: new Set(),
    };
    if (tag(work) === "table") readRows(work, out);
    else readParts(work, out);
    if (out.pairs < FACT_ROWS || out.sibling * 2 > out.pairs) continue;
    const table = doc.createElement("table");
    // The page's own title among the box's first lines is not said again.
    const said = (r: Element[] | undefined) =>
      r?.length === 1 && names.includes(wordsOf(line(r[0])).join(" "));
    out.rows = out.rows.filter((r, i) => i >= TITLE_LINES || !said(r));
    const first = out.rows[0];
    if (first?.length === 1 && first[0]) {
      const caption = doc.createElement("caption");
      caption.append(...Array.from(first[0].childNodes));
      table.append(caption);
      out.rows.shift();
    }
    // A heading in the box whose pictures or maps moved out or went, with nothing left under it.
    out.rows = out.rows.filter((r, i) => {
      const next = out.rows[i + 1];
      return (
        !out.emptied.has(r) || !(next?.length !== 2 && tag(next?.[0] ?? (r[0] as Element)) === "th")
      );
    });
    for (const r of out.rows) {
      const tr = doc.createElement("tr");
      r.forEach((from, i) => {
        const cell = doc.createElement(r.length === 2 ? (i ? "td" : "th") : tag(from));
        if (r.length === 1) cell.setAttribute("colspan", "2");
        cell.append(...Array.from(from.childNodes));
        for (const e of [cell, ...all(cell, "[class]")]) dropLook(e);
        tr.append(cell);
      });
      table.append(tr);
    }
    box.before(...out.figures, table);
    remove(box);
    n++;
  }
  return n;
}

interface FactBox {
  /** A name and its value, or one cell across the box. */
  rows: Element[][];
  figures: Element[];
  pairs: number;
  /** Rows whose value is a run of links to numbered pages (years, centuries, episodes). */
  sibling: number;
  /** Notes are cited in it: maps and coordinates stay. */
  cited: boolean;
  /** Rows that a map, coordinates or a part of the site was taken out of. */
  cut: Set<Element>;
  /** Headings with a row under them that went or moved out. */
  emptied: Set<Element[]>;
}

/** Lines at the start of a fact box that may be the page's title. */
const TITLE_LINES = 3;
/** Longest name of a value, in characters, that counts as one. */
const FACT_NAME = 100;
/** Holds a word: not only signs, or the figures of a chart's axis. */
const worded = (e: Element) => /\p{L}/u.test(line(e)) || !!e.querySelector("math");

/** The box's own names for its parts, which the clean-up would remove them by. */
function dropLook(e: Element): void {
  const c = e.getAttribute("class") ?? "";
  // A caption whose picture moved out would take the whole table for its picture's frame.
  if (/caption/i.test(c) || (JUNK.test(c) && !/sr-only|screen-reader|hidden/i.test(c)))
    e.removeAttribute("class");
}

/**
 * Two cells of a row that is written as one line hold a value each (W-2056): a mark goes between
 * them, where the page's columns kept them apart. Not beside a sign of its own ("3 – 1"), after
 * a name's colon, or where a cell holds blocks, which are lines already.
 */
function standApart(a: Element, b: Element): boolean {
  const value = (e: Element) =>
    /[\p{L}\p{N}]/u.test(line(e)) && !e.querySelector("table, div, p, ul, ol, br");
  return value(a) && value(b) && !/[:：]$/.test(line(a));
}

/** A table inside a value (a list set in rows) reads as lines. */
function setAsLines(cell: Element): void {
  for (const t of all(cell, "table")) {
    const lines = all(t, "tr").map((r) => {
      const d = cell.ownerDocument.createElement("div");
      for (const c of Array.from(r.children)) d.append(...Array.from(c.childNodes), " ");
      return d;
    });
    t.replaceWith(...lines);
  }
}

function readRows(table: Element, out: FactBox): void {
  const emptied = () => {
    const r = out.rows[out.rows.length - 1];
    if (r?.length === 1 && r[0] && tag(r[0]) === "th") out.emptied.add(r);
  };
  const cap = Array.from(table.children).find((c) => tag(c) === "caption");
  if (cap && line(cap) && !/hidden/i.test(cap.getAttribute("class") ?? "")) {
    const th = table.ownerDocument.createElement("th");
    th.append(...Array.from(cap.childNodes));
    out.rows.push([th]);
  }
  const rows = all(table, "tr").filter((r) => r.closest("table") === table);
  // The pictures of the row before, one a cell: a row of as many lines names them.
  let above: Element[] = [];
  for (const tr of rows) {
    const cells = Array.from(tr.children).filter(
      (c) => /^t[dh]$/.test(tag(c)) && (/[^\s/\p{Cf}]/u.test(line(c)) || c.querySelector(MEDIA)),
    );
    const [a, b] = cells;
    if (!a) continue;
    const named = above;
    above = [];
    const said = /caption/i.test(a.getAttribute("class") ?? "");
    if (
      named.length === cells.length &&
      (b || said) &&
      cells.every((c) => worded(c) && line(c).length <= FACT_NAME && !c.querySelector("img, table"))
    ) {
      cells.forEach((c, i) => {
        named[i]?.append(captionOf(c));
      });
      continue;
    }
    const before = out.figures.length;
    const bare = cells.every((c) => !line(c) && all(c, "img").length === 1);
    // A name whose value was a map or coordinates goes with it. One whose value was empty all along
    // stays: it heads the rows under it.
    if (!b && out.cut.has(tr) && a.nextElementSibling && !a.querySelector("table, img")) {
      emptied();
      continue;
    }
    if (/infobox-below|navigation-only/i.test(a.getAttribute("class") ?? "")) continue;
    if (!b) {
      const inner = all(a, "table").filter((t) => t.parentElement?.closest("table") === table);
      for (const t of inner) remove(t);
      const own = pictures(a, out);
      if (bare && out.figures.length === before + 1) above = out.figures.slice(before);
      const at = out.rows.length;
      const drawnAt = out.figures.length;
      for (const t of inner) readRows(t, out);
      const under = out.rows.slice(at);
      const last = out.figures[out.figures.length - 1];
      const free = last && out.figures.length > before && !last.querySelector("figcaption");
      const media = (c: Element) => !!c.querySelector(MEDIA);
      if (own) {
        // A map over its key: the key, lines across the cell, is the picture's caption.
        if (free && under.length && under.every((r) => r.length === 1 && !media(r[0] as Element))) {
          const key = table.ownerDocument.createElement("td");
          for (const [c] of under) key.append(...Array.from((c as Element).childNodes), " ");
          last.append(captionOf(key));
          out.rows.length = at;
        } else if (!under.length) emptied();
      } else if (/[\p{L}\p{N}]/u.test(line(a)) || media(a)) {
        // Pictures set in a table of their own over one line: the line is their caption.
        if (free && out.figures.length > drawnAt && !under.length && !media(a))
          last.append(captionOf(a));
        else out.rows.splice(at, 0, [a]);
      }
      continue;
    }
    // More columns than two, or a value beside an icon: a line of its own.
    const drawn = !!a.querySelector("img") && !!b.querySelector("img");
    if (cells.length > 2 || drawn || !line(a) || !(line(b) || b.querySelector(MEDIA))) {
      // Pictures side by side, one a cell (a flag and its narrower coat of arms), move together.
      const beside = cells.every((c) => all(c, "img").length === 1) && cells.some(hasPicture);
      for (const c of cells) if (!c.querySelector("table")) pictures(c, out, beside);
      if (bare && out.figures.length === before + cells.length) above = out.figures.slice(before);
      const whole = table.ownerDocument.createElement("td");
      const apart = cells.map((c, i) => i > 0 && standApart(cells[i - 1] as Element, c));
      cells.forEach((c, i) => {
        whole.append(apart[i] ? "· " : "", ...Array.from(c.childNodes), " ");
      });
      setAsLines(whole);
      if (/[\p{L}\p{N}]/u.test(line(whole)) || whole.querySelector("math")) out.rows.push([whole]);
      continue;
    }
    setAsLines(b);
    out.rows.push([a, b]);
    if (line(a).length <= FACT_NAME) out.pairs++;
    const links = all(b, "a[href]");
    if (links.length >= 3 && links.every((x) => /\p{N}/u.test(textOf(x)))) out.sibling++;
  }
}

/** A box built of plain boxes around one or more tables: title, pictures, tables. */
function readParts(box: Element, out: FactBox): void {
  let titled = false;
  for (const part of Array.from(box.children)) {
    const tables = tag(part) === "table" ? [part] : all(part, "table");
    if (tables.length) {
      for (const t of tables) {
        if (t.parentElement?.closest("table")) continue;
        readRows(t, out);
      }
    } else if (part.querySelector("img")) pictures(part, out);
    else if (!titled && line(part) && !out.rows.length) {
      const th = box.ownerDocument.createElement("th");
      th.append(...Array.from(part.childNodes));
      out.rows.push([th]);
      titled = true;
    }
  }
}

/** A cell's words as a caption: plain, or a caption of links alone would go as a list of them. */
function captionOf(cell: Element): Element {
  const caption = cell.ownerDocument.createElement("figcaption");
  if (cell.querySelector("sup, sub, math")) {
    caption.append(...Array.from(cell.childNodes));
    for (const e of all(caption, "[class]")) dropLook(e);
  } else {
    // Readability drops hidden text by its style, which plain words no longer have.
    for (const e of all(cell, '[hidden], [style*="display:none" i], [style*="display: none" i]'))
      remove(e);
    caption.textContent = spacedText(cell).replace(/\s+/g, " ").trim();
    cell.replaceChildren();
  }
  return caption;
}

const pixels = (i: Element, side: "width" | "height") =>
  Number.parseInt(i.getAttribute(side) ?? "", 10);
const isPicture = (i: Element) =>
  !(pixels(i, "width") < FACT_PICTURE) && !i.closest("math, [class*='mwe-math']");
const hasPicture = (cell: Element) => all(cell, "img").some(isPicture);

/**
 * Moves a cell's pictures out as figures; false when it has none of a picture's size. `beside`:
 * the cell stands in a row of pictures, where a narrower one goes with the others.
 */
function pictures(from: Element, out: FactBox, beside = false): boolean {
  const imgs = all(from, "img").filter(
    (i) =>
      isPicture(i) ||
      (beside && Math.max(pixels(i, "width"), pixels(i, "height")) >= FACT_PICTURE_BESIDE),
  );
  if (!imgs.length) return false;
  const doc = from.ownerDocument;
  for (const i of all(from, "img")) if (!imgs.includes(i)) remove(i);
  // A picture shown again at another size (a press enlarges it) is the same picture.
  const files = new Set(
    out.figures.map((f) => f.querySelector("img")?.getAttribute("resource") ?? ""),
  );
  const seen = (i: Element) => {
    const file = i.getAttribute("resource") ?? "";
    const again = !!file && files.has(file);
    files.add(file);
    return again;
  };
  const kept = imgs.filter(
    (i) => (out.cited || !MAP_FILE.test(decode(i.getAttribute("src") ?? ""))) && !seen(i),
  );
  const figures = kept.map((i) => {
    const f = doc.createElement("figure");
    f.append(i);
    return f;
  });
  for (const i of imgs) if (!kept.includes(i)) remove(i);
  if (kept.length && line(from)) figures[figures.length - 1]?.append(captionOf(from));
  out.figures.push(...figures);
  return true;
}
const decode = (u: string) => {
  try {
    return decodeURIComponent(u.split("/").pop() ?? "").replace(/_/g, " ");
  } catch {
    return u;
  }
};

const FOR_THE_EAR =
  '[class*="sr-only" i], [class*="screen-reader" i], [class*="visually-hidden" i]';
/** Longest unit, in characters. */
const UNIT = 20;

/**
 * A number's unit written twice (W-1873), once for screen readers and once for the eye ("10
 * <span class=sr-only>minutes</span> <span aria-hidden>min</span>"): the clean-up drops both,
 * and the number stands alone. The one that is seen stays.
 */
export function keepUnits(doc: Document): number {
  let n = 0;
  for (const el of all(doc, 'span[aria-hidden="true"], abbr[aria-hidden="true"]')) {
    const unit = line(el);
    if (!unit || unit.length > UNIT || !/^\p{L}[\p{L}\p{M}. ]*$/u.test(unit)) continue;
    const twin = twinBefore(el);
    if (!twin || !shortFor(unit, line(twin))) continue;
    // The number it counts ends the text right before the twin.
    const before = twin.previousSibling ?? twin.parentElement?.previousSibling;
    if (!/[\p{N}¼-¾⅐-⅞]\s*$/u.test(before?.textContent ?? "")) continue;
    el.removeAttribute("aria-hidden");
    el.setAttribute(UNIT_MARK, "1");
    remove(twin);
    n++;
  }
  return n;
}
function twinBefore(el: Element): Element | undefined {
  const prev = el.previousElementSibling;
  if (!prev) return undefined;
  if (prev.matches(FOR_THE_EAR)) return prev;
  const last = prev.lastElementChild;
  return last?.matches(FOR_THE_EAR) ? last : undefined;
}
/** One word is the other, or its letters in order from the same first one ("hr", "hours"). */
function shortFor(a: string, b: string): boolean {
  const [s, l] = [a, b].map((t) => wordsOf(t).join("")).sort((x, y) => x.length - y.length) as [
    string,
    string,
  ];
  if (!s || s[0] !== l[0]) return false;
  let at = 0;
  for (const c of l) if (c === s[at]) at++;
  return at === s.length;
}

const ADDRESS = ["data-url", "data-href", "data-permalink", "data-link", "data-article-url"];

/**
 * Other articles that the page loads below its own (W-1874), each in a box like the first one's,
 * that states its address. They go when the first box states the page's own address and holds
 * its title, and the later one states another path and another title. A digest's boxes state
 * no address of the page, a thread's posts have no titles of their own, and the parts of one
 * article share its title or its path: those stay.
 */
export function dropOtherArticles(
  doc: Document,
  url: string,
  titles: string[],
  removed: string[],
): number {
  const own = [url, ...all(doc, 'link[rel="canonical"]').map((l) => l.getAttribute("href") ?? "")]
    .map((u) => path(u, url))
    .filter((p): p is string => !!p && p !== "/");
  const names = titles.map((t) => wordsOf(t).join(" ")).filter(Boolean);
  if (!own.length || !names.length) return 0;
  let n = 0;
  for (const first of all(doc, ADDRESS.map((a) => `[${a}]`).join(", "))) {
    if (!/^(section|article|div|main)$/.test(tag(first)) || !doc.contains(first)) continue;
    const at = address(first, url);
    if (!at || !own.includes(at)) continue;
    const name = titleOf(first);
    if (!name || !names.some((x) => x.startsWith(name) || name.startsWith(x))) continue;
    if (!all(first, "p").some((p) => textOf(p).trim())) continue;
    const kind = (e: Element) =>
      `${tag(e)}.${(e.getAttribute("class") ?? "").trim().split(/\s+/)[0]}`;
    const later: Element[] = [];
    for (let s = first.nextElementSibling; s; s = s.nextElementSibling)
      if (kind(s) === kind(first)) later.push(s);
    for (const other of later) {
      const to = address(other, url);
      const its = titleOf(other);
      if (!to || own.includes(to) || own.some((o) => to.startsWith(`${o}/`))) continue;
      if (!its || names.some((x) => x.startsWith(its)) || its === name) continue;
      removed.push(`another article "${(other.getAttribute("data-title") ?? its).slice(0, 40)}"`);
      remove(other);
      n++;
    }
    if (n) return n;
  }
  return n;
}
function path(u: string, base: string): string | undefined {
  try {
    const p = new URL(pageKey(new URL(u, base).href));
    return decodeURIComponent(p.pathname).replace(/\/$/, "") || "/";
  } catch {
    return undefined;
  }
}
const address = (el: Element, base: string) => {
  const u = ADDRESS.map((a) => el.getAttribute(a)).find(Boolean);
  return u ? path(u, base) : undefined;
};
/** The title a box gives itself: in an attribute, or in its first main heading. */
const titleOf = (el: Element) =>
  wordsOf(el.getAttribute("data-title") || line(el.querySelector('h1, [class~="h1"]'))).join(" ");

/** Longest line that is the story's day (dropOtherStories). */
const DATE_LINE = 80;
/** What a story says of itself under its headline: its author, its day. */
const STORY_MARK =
  'time, [rel~="author"], [itemprop="author"], [itemprop="datePublished"], [class*="byline" i], [class*="author" i], [class*="date" i]';
const kindOf = (e: Element) =>
  `${tag(e)}.${(e.getAttribute("class") ?? "").trim().split(/\s+/)[0]}`;

/**
 * Other stories on a page that scrolls on into them (W-1960), known by structure alone, where
 * no box states its address (dropOtherArticles): boxes of one kind, each holding one main
 * heading, the story's author, day or hour before its first paragraph, and a paragraph of
 * prose. When just one main heading on the page is the page's own title, and it stands in the
 * first of the boxes, the others go. A live blog, a digest, an article cut into sections under
 * main headings (they carry no author or day), and a page whose title stands outside the boxes
 * stay whole.
 */
export function dropOtherStories(doc: Document, removed: string[]): number {
  const heads = all(doc, "h1").filter((h) => wordsOf(line(h)).length > 0);
  if (heads.length < 2) return 0;
  const names = pageNames(doc);
  const own = heads.filter((h) => {
    const its = wordsOf(line(h)).join(" ");
    return names.some((n) => n === its || (its.length > 20 && n.startsWith(`${its} `)));
  });
  const mine = own[0];
  if (own.length !== 1 || !mine || LIVE_BLOG.test(doc.documentElement.innerHTML)) return 0;
  const others = heads.filter((h) => h !== mine);
  for (let box = mine.parentElement; box; box = box.parentElement) {
    const first = box;
    if (/^(body|html)$/.test(tag(first)) || others.some((h) => first.contains(h))) break;
    if (!first.getAttribute("class") || !isStory(first, mine)) continue;
    const kind = kindOf(first);
    const twins = others.flatMap((h) => {
      for (let e = h.parentElement; e; e = e.parentElement)
        if (kindOf(e) === kind) return [{ e, h }];
      return [];
    });
    if (!twins.length || twins.some(({ e }) => !startsBefore(first, e))) continue;
    const stories = twins.filter(
      ({ e, h }) => all(e, "h1").every((x) => x === h || !line(x)) && isStory(e, h),
    );
    if (stories.length !== twins.length) continue;
    for (const { e, h } of stories) {
      removed.push(`another story "${line(h).slice(0, 40)}"`);
      remove(e);
    }
    return stories.length;
  }
  return 0;
}
const LIVE_BLOG = /LiveBlogPosting/;
/**
 * The page's title as its head gives it, whole and without the site's name before or after it:
 * the title it is shared under, else the window's (which follows the story in view on a page
 * that was scrolled).
 */
function pageNames(doc: Document): string[] {
  const shared = doc.querySelector('meta[property="og:title"], meta[name="og:title"]');
  const told = shared?.getAttribute("content") || doc.querySelector("title")?.textContent || "";
  const parts = told.split(/\s+[|\-–—:·•»]\s+/);
  const names = new Set<string>();
  for (let i = 1; i <= parts.length; i++) names.add(wordsOf(parts.slice(0, i).join(" ")).join(" "));
  if (parts.length > 1) names.add(wordsOf(parts.slice(1).join(" ")).join(" "));
  names.delete("");
  return [...names];
}
/** A line that tells a day or an hour. */
const DATED = /\b(19|20)\d\d\b|\b\d{1,2}[:.]\d{2}\b/;
/** The box holds the story under the heading: its author or day, then its prose. */
function isStory(box: Element, head: Element): boolean {
  const text = all(box, "p").find(
    (p) => wordsOf(line(p)).length >= 15 && linkDensity(p) < 0.5 && startsBefore(head, p),
  );
  if (!text) return false;
  const above = (m: Element) =>
    !!line(m) && !m.contains(head) && !m.contains(text) && startsBefore(m, text);
  return (
    all(box, STORY_MARK).some(above) ||
    all(box, "div, span, p").some(
      (m) =>
        line(m).length <= DATE_LINE && DATED.test(line(m)) && above(m) && startsBefore(head, m),
    )
  );
}

/** A button that opens its picture larger, by its own words or class. */
const ENLARGES = /enlarge|zoom|expand|full.?(size|screen|width)|viewer|lightbox|gallery/i;
/** Narrowest picture, by its own width attribute, that is no icon. */
const BUTTON_PICTURE = 100;

/**
 * A picture that is itself the button that opens it larger (W-1961): it stays, without the
 * button, which the clean-up drops with all it holds. One picture, no icon, in a button that is
 * all a figure shows, or that says it opens the picture larger (its label, class or target), and
 * no words but a message that all the page's picture buttons repeat. A picture that the page
 * also shows outside a button is a second copy. In a row of such buttons, each in a cell with at
 * most a caption, each becomes a figure of a gallery, which goes after the text when the page
 * sets it there (restoreFigures). Returns the number of pictures kept.
 */
export function pictureButtons(doc: Document): number {
  const buttons = all(doc, "button").filter((b) => all(b, "img").length === 1);
  if (!buttons.length) return 0;
  const said = buttons.map(line);
  const src = (im: Element) =>
    (im.getAttribute("data-src") || im.getAttribute("src") || "").replace(/[?#].*$/, "");
  const shown = new Set(
    all(doc, "img")
      .filter((im) => !im.closest("button"))
      .map(src),
  );
  const cells = new Set<Element>();
  let n = 0;
  buttons.forEach((b, i) => {
    const img = b.querySelector("img") as Element;
    const at = src(img);
    const width = Number(img.getAttribute("width")) || undefined;
    if (!at || /\.svg$|^data:/i.test(at) || shown.has(at)) return;
    if (width !== undefined && width < BUTTON_PICTURE) return;
    if (b.closest("nav, header, footer, aside, form, [role='dialog']")) return;
    const says = [...b.attributes].some((a) => ENLARGES.test(a.value));
    const words = said[i] ?? "";
    if (words && (!says || said.filter((t) => t === words).length < 2)) return;
    if (!says && !b.closest("figure")) return;
    // In a gallery of such buttons, each in a cell of its own with at most a caption.
    const cell = b.parentElement as Element;
    const rest = [...cell.children].filter((e) => e !== b);
    const caption = rest.map(spacedText).join(" ").replace(/\s+/g, " ").trim();
    const row = [...(cell.parentElement?.children ?? [])].filter((e) => kindOf(e) === kindOf(cell));
    const gallery =
      says &&
      tag(cell) !== "figure" &&
      !!cell.getAttribute("class") &&
      row.length > 1 &&
      row.every(
        (e) => all(e, "img").length === 1 && (cells.has(e) || !!e.querySelector("button")),
      ) &&
      rest.every((e) => e.matches('[class*="caption" i]')) &&
      caption.length <= BOX_CAPTION;
    const pic = img.closest("picture") ?? img;
    if (!gallery) b.replaceWith(pic);
    else {
      cells.add(cell);
      const figure = doc.createElement("figure");
      figure.setAttribute(GALLERY_MARK, "opens");
      figure.append(pic);
      if (caption) {
        const fc = doc.createElement("figcaption");
        fc.textContent = caption;
        figure.append(fc);
      }
      cell.replaceChildren(figure);
    }
    n++;
  });
  return n;
}

/** Longest line under a picture that is its caption (captionedBoxes). */
const BOX_CAPTION = 300;
/** A caption's label: a word or two and a number ("Figure 4.", "图 2:"). */
const BOX_LABEL = /^\p{L}{1,12}\.?\s?\d+(\.\d+)*\s?[.:：–—-]/u;

/**
 * A plain box of one picture and one line under it, among the text's paragraphs (W-1962): a
 * figure whose page does not call it one. The line is its caption when it opens with a label
 * and a number, or says what the picture's description says. As a figure it is kept, and goes
 * back into the text when the reader leaves its box out. Returns the number of figures made.
 */
export function captionedBoxes(doc: Document): number {
  let n = 0;
  for (const img of all(doc, "img")) {
    if (img.closest("figure, a[href], button, table, li, nav, header, footer, aside, form"))
      continue;
    let pic: Element = img;
    while (pic.parentElement && pic.parentElement.children.length === 1 && !line(pic.parentElement))
      pic = pic.parentElement;
    const box = pic.parentElement;
    const under = pic.nextElementSibling;
    if (!box || !under || !/^(div|section)$/.test(tag(box)) || box.children.length !== 2) continue;
    const text = line(under);
    if (!/^(div|p|span)$/.test(tag(under)) || !text || text.length > BOX_CAPTION) continue;
    if (
      line(box) !== text ||
      under.querySelector("h1, h2, h3, h4, h5, h6, ul, ol, table, div, p + p, img")
    )
      continue;
    const alt = wordsOf(img.getAttribute("alt") ?? "").join(" ");
    const said = wordsOf(text).join(" ");
    if (!BOX_LABEL.test(text) && !(alt.length > 10 && (said.includes(alt) || alt.includes(said))))
      continue;
    const beside = [...(box.parentElement?.children ?? [])].filter(
      (p) =>
        p !== box &&
        (tag(p) === "p" ? p : p.querySelector(":scope > p")) &&
        wordsOf(line(p)).length >= 15,
    );
    if (beside.length < 2 || linkDensity(under) >= 0.5) continue;
    const figure = doc.createElement("figure");
    const caption = doc.createElement("figcaption");
    caption.append(...Array.from(under.childNodes));
    figure.append(pic, caption);
    box.replaceWith(figure);
    n++;
  }
  return n;
}
