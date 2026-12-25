// Text round the article that is not the article's: cards of the site's other stories, sign-up
// boxes and single words of controls. Found on the page as saved, where the boxes still stand,
// and marked; taken out of the text once it is known that there is an article (index.ts).
import { all, linkedLength, remove, startsBefore, tag, textOf } from "./dom.ts";

/** On each part of a box after the text's own box, and of one inside it. */
const AFTER_MARK = "data-h2e-after";
const WITHIN_MARK = "data-h2e-within";

/** Characters of a paragraph that count as the article's prose (a dek on a card has fewer). */
const PROSE_CHARS = 80;
/** Share of the page's prose that the text's own box holds, and the least words of it. */
const BODY_SHARE = 0.7;
const BODY_WORDS = 100;
/** How many times the next box's prose an article's own box holds. */
const BODY_LEAD = 1.5;
/** Most words of a card (title, dek, name and date), and the fewest of its title on average. */
const CARD_WORDS = 60;
const TITLE_WORDS = 3;
/** Most words of a box of cards that are in none of its cards: a label, "show more". */
const LABEL_WORDS = 8;
/** Most of the text's words that the cards after it may have. */
const CARDS_SHARE = 0.6;
/** Share of a box inside the text that is links to stories. */
const LINKED_SHARE = 0.85;
/** Most words of a sign-up box. */
const SIGN_UP_WORDS = 70;

const FILE = /\.(?:jpe?g|png|gif|webp|avif|svg|pdf|zip|docx?|xlsx?|pptx?|csv|epub|mp3|mp4)$/i;
const FURNITURE = "nav, footer, aside, form, header, [role=navigation], [role=contentinfo]";
/** What an article's text is set in. */
const FLOW = "p, h2, h3, h4, h5, h6, ul, ol, blockquote";
const NOT_CARDS = "table, pre, math, blockquote, [data-h2e-note], [data-h2e-ref], input, textarea";

/** The words that name a list of other stories: "Related posts:", "Lire aussi". */
const RELATED =
  /^(related|more|similar|read more|read also|also read|read next|you (may|might) (also )?(like|enjoy)|recommended|relacionad[oa]s?|art[ií]culos relacionados|te puede interesar|m[aá]s (sobre|en|de)|lire aussi|à lire aussi|sur le même sujet|les derni[eè]res actualit[eé]s|mehr zum thema|lesen sie auch|leggi anche|articoli correlati|leia (também|mais)|veja também|lees ook|zobacz (także|też)|czytaj (także|też)|przeczytaj także|läs (också|mer|även)|les også|læs også|читайте также|читайте також|相关|相關|関連|延伸|추천|관련)(?![\p{Ll}])/iu;

/** Lines that only name a control, printed after the text: they close a page, not the article. */
const CONTROL =
  /^(loading|show more|load more|see more|view more|back to top|top|share|get the app|menu|next|previous|powered by|\d+ (likes?|restacks?|shares?|comments?)∙?|ver más|cargar más|compartir|voir plus|mehr anzeigen|mostra altro|ver mais)$/iu;

const words = (t: string) => {
  const cjk = (t.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length;
  return (
    (t.match(/[\p{L}\p{M}\p{N}'’.-]*[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.-]*/gu) ?? []).length + cjk / 2
  );
};
/** A story's title, not a topic's name ("Science") or a control ("Read more"). */
const plain = (e: Element) => textOf(e).replace(/\u00ad/g, "");
const isTitle = (t: string) => words(t) >= TITLE_WORDS || (t.length >= 12 && !/\s/.test(t));

/** The address of another page of the same site; none for a file, this page or a part of it. */
function storyAddress(a: Element, page: URL): string | undefined {
  const href = a.getAttribute("href") ?? "";
  if (!href || href.startsWith("#")) return undefined;
  let u: URL;
  try {
    u = new URL(href, page);
  } catch {
    return undefined;
  }
  const site = (h: string) => h.replace(/^www\./, "");
  if (!/^https?:$/.test(u.protocol) || site(u.host) !== site(page.host)) return undefined;
  const path = u.pathname.replace(/\/$/, "");
  const own = page.pathname.replace(/\/$/, "");
  if (!path && !u.search) return undefined;
  if (FILE.test(path) || (path === own && u.search === page.search)) return undefined;
  // Further pages and chapters of this one.
  if (own && path.startsWith(`${own}/`)) return undefined;
  return path + u.search;
}

/** Whether a link's words are a story's title, or it stands under one ("Read more"). */
function namesStory(a: Element): boolean {
  if (isTitle(plain(a))) return true;
  const beside = [...(a.parentElement?.children ?? [])];
  return beside.some((e) => /^h[2-6]$/.test(tag(e)) && isTitle(plain(e)));
}

/** A wiki: its sections are boxes side by side, and its lists of links to its own pages are text. */
export const isWiki = (doc: Document): boolean =>
  /^MediaWiki\b/i.test(doc.querySelector("meta[name=generator]")?.getAttribute("content") ?? "");

/** The smallest box that holds most of the page's prose: the text's own. */
export function textBox(doc: Document): { prose: Element; text: Element } | undefined {
  const sums = new Map<Element, number>();
  for (const p of all(doc, "p")) {
    const t = textOf(p);
    if (t.length < PROSE_CHARS || linkedLength(p) > 0.5 * t.length || p.closest(FURNITURE))
      continue;
    for (let e = p.parentElement; e; e = e.parentElement)
      sums.set(e, (sums.get(e) ?? 0) + t.length);
  }
  let box: Element | undefined;
  for (let e = doc.body as Element | null | undefined; e; ) {
    const kids = [...e.children].map((c) => [c, sums.get(c) ?? 0] as const);
    const [first, second] = kids.sort((x, y) => y[1] - x[1]);
    if (!first?.[1]) break;
    // Notices, comments and forms round an article are prose too: an <article> far above the
    // rest is the text's all the same.
    const most = first[1] >= BODY_SHARE * (sums.get(e) ?? 0);
    const named = first[0].matches("article, main") || first[0].querySelector("article, main");
    if (!most && !(named && first[1] >= BODY_LEAD * (second?.[1] ?? 0))) break;
    box = e = first[0];
  }
  const prose = box;
  // A list or a section of the text is not all of it: its box is the one the paragraphs,
  // headings and lists beside it stand in.
  for (let up = box?.parentElement; up && tag(up) !== "body"; up = up.parentElement)
    if ([...up.children].some((c) => c !== box && c.matches(FLOW) && textOf(c))) box = up;
  return prose && box && words(textOf(box)) >= BODY_WORDS ? { prose, text: box } : undefined;
}

function mark(box: Element, name: string): void {
  box.setAttribute(name, "");
  for (const e of all(box, "*")) e.setAttribute(name, "");
}

/**
 * Marks the boxes of cards on the page: two or more parts alike in a box, each about one other
 * page of the site (its title a link, with a dek, a name or a date), and nothing else in the
 * box but a label (W-2000). A box after the text's own box is the site's. One inside it is a
 * card box only when all its text is links that hold a picture or blocks, or it is labelled as
 * related stories; a plain list of links there is the author's.
 */
export function markOtherStories(doc: Document, url: string): number {
  let page: URL;
  try {
    page = new URL(url);
  } catch {
    return 0;
  }
  if (isWiki(doc)) return 0;
  const found = textBox(doc);
  if (!found) return 0;
  const { prose, text } = found;
  const under = new Map<Element, Set<string>>();
  for (const a of all(doc, "a[href]")) {
    const to = storyAddress(a, page);
    if (!to || !namesStory(a)) continue;
    for (let e: Element | null = a; e && !e.contains(text); e = e.parentElement) {
      const s = under.get(e);
      if (s) s.add(to);
      else under.set(e, new Set([to]));
    }
  }
  const lists = new Map<Element, Element[]>();
  for (const [e, s] of under) {
    const up = e.parentElement;
    if (s.size !== 1 || !up || (under.get(up)?.size ?? 0) < 2) continue;
    const l = lists.get(up);
    if (l) l.push(e);
    else lists.set(up, [e]);
  }
  const cards = new Map<Element, Element[]>();
  for (const [box, items] of lists) if (cardsOf(box, items)) cards.set(box, items);
  let n = 0;
  for (const [box, items] of cards) {
    if (box.hasAttribute(AFTER_MARK) || box.hasAttribute(WITHIN_MARK)) continue;
    const inside = text.contains(box);
    // The boxes round it, as long as they hold cards and labels alone.
    let at = box;
    let own = items;
    for (
      let up = box.parentElement;
      up && up !== text && !up.contains(text);
      up = up.parentElement
    ) {
      const parts = [...cards].filter(([b]) => up?.contains(b)).flatMap(([, i]) => i);
      if (!onlyCards(up, parts)) break;
      at = up;
      own = parts;
    }
    // Below the prose, a box of its own whose parts are all headed by links holds cards too.
    const below =
      inside &&
      /^(div|section|aside|article)$/.test(tag(at)) &&
      !prose.contains(at) &&
      startsBefore(prose, at) &&
      own.every((i) => i.querySelector("h2 a, h3 a, h4 a, h5 a, a h2, a h3, a h4, a h5"));
    if (inside ? !below && !cardLinks(at, own) : !startsBefore(text, at)) continue;
    // Outside the text too, a plain list ("See also", the authors) can be the article's.
    if (!inside && !RELATED.test(plain(at)) && !own.every(isCard)) continue;
    if (!inside && words(textOf(at)) > CARDS_SHARE * words(textOf(text))) continue;
    mark(at, inside ? WITHIN_MARK : AFTER_MARK);
    n++;
  }
  return n;
}

/** Whether a box is a run of cards: parts of one kind, short, most with a story's title. */
function cardsOf(box: Element, items: Element[]): boolean {
  if (items.length < 2 || !onlyCards(box, items)) return false;
  if (items.some((i) => words(textOf(i)) > CARD_WORDS)) return false;
  const titled = items.filter((i) => {
    const links = i.matches("a[href]") ? [i] : all(i, "a[href]");
    return [...links, ...all(i, "h2, h3, h4, h5, h6")].some((x) => isTitle(textOf(x)));
  });
  return titled.length >= 2 && titled.length * 3 >= items.length * 2;
}

/** Whether a box holds nothing but its cards and a label or two. */
function onlyCards(box: Element, items: Element[]): boolean {
  if (box.querySelector(NOT_CARDS)) return false;
  const rest = words(textOf(box)) - items.reduce((n, i) => n + words(textOf(i)), 0);
  return rest <= LABEL_WORDS;
}

/** A part with a picture, or headed by its story's title. */
function isCard(part: Element): boolean {
  if (part.querySelector("img, picture")) return true;
  return all(part, "h2, h3, h4, h5, h6").some(
    (h) => h.closest("a[href]") || linkedLength(h) >= 0.9 * textOf(h).length,
  );
}

function cardLinks(box: Element, items: Element[]): boolean {
  const t = textOf(box).length;
  if (!t || linkedLength(box) < LINKED_SHARE * t) return false;
  if (RELATED.test(plain(box))) return true;
  return items.every((i) => {
    const links = i.matches("a[href]") ? [i] : all(i, "a[href]");
    return links.some((a) => a.querySelector("img, picture, h2, h3, h4, h5, h6, p, div"));
  });
}

/**
 * Marks the sign-up boxes: the largest box round an e-mail field that holds no more than a
 * pitch (W-2001).
 */
export function markSignUps(doc: Document): number {
  let n = 0;
  for (const field of all(doc, "input[type=email], input[name=email], input[name=EMAIL]")) {
    let box: Element | undefined;
    for (let up = field.parentElement; up && tag(up) !== "body"; up = up.parentElement) {
      if (words(textOf(up)) > SIGN_UP_WORDS || up.querySelector(NOT_SIGN_UP)) break;
      box = up;
    }
    if (!box || box.hasAttribute(AFTER_MARK) || !textOf(box)) continue;
    mark(box, AFTER_MARK);
    n++;
  }
  return n;
}
const NOT_SIGN_UP =
  "h1, table, pre, math, blockquote, figcaption, textarea, [type=password], [data-h2e-note], [data-h2e-ref]";

const BLOCKS =
  "p, h1, h2, h3, h4, h5, h6, li, dt, dd, figure, figcaption, table, pre, blockquote, img, hr, math, video, audio, iframe";

/** The article's blocks in page order, without those inside another one (a list's items count). */
function blocksOf(article: Element): Element[] {
  return all(article, BLOCKS).filter((b) => {
    if (
      !textOf(b) &&
      !b.matches("img, table, math, video, audio, iframe") &&
      !b.querySelector("img, math, video, audio, iframe")
    )
      return false;
    const up = b.parentElement?.closest(BLOCKS);
    return !up || !article.contains(up);
  });
}

const clip = (t: string) => (t.length > 60 ? `${t.slice(0, 60)}…` : t);

/** Takes the marked boxes out of the article: those after the text, and cards that close it. */
export function dropOtherParts(article: Element, url: string, removed: string[]): void {
  const all_ = words(textOf(article));
  const outer = (name: string) =>
    all(article, `[${name}]`).filter((e) => !e.parentElement?.closest(`[${name}]`));
  const after = outer(AFTER_MARK);
  const gone = after.reduce((n, e) => n + words(textOf(e)), 0);
  if (all_ - gone >= BODY_WORDS)
    for (const e of after) {
      const t = textOf(e);
      const n = all(e, "img").length;
      remove(e);
      if (t || n) removed.push(`outside the text "${t ? clip(t) : `${n} pictures`}"`);
    }
  dropEndRun(article, url, removed);
  for (;;) {
    const last = blocksOf(article).at(-1);
    if (!last) return;
    const within = last.closest(`[${WITHIN_MARK}]`) ? last : undefined;
    const t = textOf(last);
    if (!within && !(tag(last) !== "li" && CONTROL.test(t))) return;
    remove(last);
    removed.push(`${within ? "card" : "control"} at the end "${clip(t)}"`);
  }
}

/**
 * Links to other stories set as the article's last lines: two or more paragraphs that are each
 * only a link to another page of the site, or a list of such links under a label that names
 * them as related. The label goes with them. A list of links under words of the author's own
 * stays.
 */
function dropEndRun(article: Element, url: string, removed: string[]): void {
  let page: URL;
  try {
    page = new URL(url);
  } catch {
    return;
  }
  const story = (b: Element) => {
    const links = all(b, "a[href]");
    const t = textOf(b);
    return (
      links.length > 0 &&
      !b.querySelector("img, picture") &&
      linkedLength(b) >= 0.95 * t.length &&
      new Set(links.map((a) => storyAddress(a, page) ?? "")).size === 1 &&
      links.every((a) => storyAddress(a, page))
    );
  };
  const blocks = blocksOf(article);
  let end = blocks.length;
  // The author's line may close the page below them.
  for (let k = 0; k < 2 && end > 0 && !story(blocks[end - 1] as Element); k++) end--;
  let from = end;
  while (from > 0 && story(blocks[from - 1] as Element)) from--;
  const run = blocks.slice(from, end);
  if (run.filter((b) => isTitle(plain(b))).length < 2) return;
  const before = blocks[from - 1];
  const name = before ? plain(before) : "";
  const related = !!before && words(name) <= LABEL_WORDS && RELATED.test(name);
  // Lines that the author introduces ("The best guides:") are the author's.
  if (!related && (/[:：]$/.test(name) || end < blocks.length || run.some((b) => tag(b) !== "p")))
    return;
  const out = related ? [before as Element, ...run] : run;
  if (words(textOf(article)) - out.reduce((n, b) => n + words(textOf(b)), 0) < BODY_WORDS) return;
  for (const b of out) remove(b);
  removed.push(`other stories at the end "${clip(out.map((b) => textOf(b)).join(" · "))}"`);
}
