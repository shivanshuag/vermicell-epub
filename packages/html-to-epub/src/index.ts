// html-to-epub: a saved web article in, a clean EPUB 3 out (or a reasoned give-up).

import { Readability } from "@mozilla/readability";
import { FIT_TABLE_CSS, fitTablesXhtml, SIX_INCH_CHARS } from "@vermicell/epub-narrow/fit";
import { cardCanDraw, titleCard } from "./cover/titlecard.ts";
import {
  all,
  linkDensity,
  linkedLength,
  PICTURE_PAGE_MARK,
  parseHtml,
  spacedText,
  startsBefore,
  TREE_MARK,
  tag,
  textBeside,
  textOf,
} from "./dom.ts";
import { emojiAsText } from "./emoji.ts";
import { type EpubWriter, minimalWriter, type NavEntry, type Resource } from "./epub/writer.ts";
import { findFootnotes } from "./footnotes.ts";
import { type BookImage, prepareImage, processImages } from "./images/process.ts";
import { browserImageDecoder, browserSvgRenderer } from "./images/rasterize.ts";
import {
  captionedBoxes,
  dropOtherArticles,
  dropOtherStories,
  factBoxes,
  keepUnits,
  openPanels,
  pictureButtons,
  restorePanels,
  shelvePanels,
} from "./kept-parts.ts";
import {
  accessSignals,
  collectCandidates,
  MONTHS,
  plainDate,
  resolveMetadata,
} from "./metadata.ts";
import { dropOtherParts, isWiki, markOtherStories, markSignUps } from "./other-stories.ts";
import {
  BOX_PITCH,
  captionBox,
  contactList,
  declaresRecipe,
  dropAuthorBio,
  dropBylineEcho,
  dropIcons,
  dropPromoPictures,
  dropTitleEcho,
  dropTrustBox,
  figureCaptions,
  figuresFromCaptions,
  fixUrlsAndImages,
  flattenRepeatedItems,
  fourGrams,
  GALLERY_MARK,
  joinSplitBody,
  keepTextBoxes,
  linkedProseBox,
  listTypes,
  markPromoPictures,
  markTitleLines,
  NEUTRAL_CLASS_WORDS,
  neutralProseBox,
  pictureGalleries,
  pictureTables,
  popupTables,
  postClean,
  removeBoilerplate,
  replaceEmbeds,
  restoreClasses,
  restoreCodeClasses,
  shieldCodeClasses,
  shieldHeadingIds,
  shieldRecipes,
  treeTables,
  unwrapInline,
} from "./preclean.ts";
import {
  captionLines,
  dropRepeatedCaptionLines,
  escapeAttr,
  escapeText,
  type Heading,
  type ImageRef,
  markPictureParagraphs,
  oncePerFigure,
  oncePerSlideshow,
  sanitise,
  saysDescription,
  withoutEmoji,
} from "./sanitize.ts";
import { chartBox } from "./svg.ts";
import { dropViewerWords, largerPictures, unwrapPageForms } from "./text-boxes.ts";
import { DISCUSSION, findThread, type Thread, threadArticle, threadText } from "./thread.ts";
import type {
  ArticleMetadata,
  ConvertOptions,
  ConvertResult,
  DecodeImage,
  GiveUp,
  Limits,
  RenderSvg,
  Report,
} from "./types.ts";

export { browserImageDecoder, browserSvgRenderer } from "./images/rasterize.ts";

/** The renderer SVG pictures are drawn with: the caller's, else the browser's; none for null. */
export function svgRenderer(given: RenderSvg | null | undefined): RenderSvg | undefined {
  return given === null ? undefined : (given ?? browserSvgRenderer());
}

/** The decoder AVIF pictures are read with: the caller's, else the browser's; none for null. */
export function imageDecoder(given: DecodeImage | null | undefined): DecodeImage | undefined {
  return given === null ? undefined : (given ?? browserImageDecoder());
}

export {
  convertDocument,
  type DocumentOptions,
  type DocumentReport,
  type DocumentResult,
} from "./document.ts";
export type { EpubPackage, EpubWriter } from "./epub/writer.ts";
export { minimalWriter } from "./epub/writer.ts";
export { pictureFailure, retryAfterMs } from "./images/failure.ts";
export { plainDate } from "./metadata.ts";
export type * from "./types.ts";

export const DEFAULT_LIMITS: Limits = {
  maxImages: 300,
  maxImageBytes: 20_000_000,
  maxImageSide: 1600,
  concurrency: 4,
  imageTimeMs: 180_000,
};

const BLOCKED =
  /access denied|attention required|are you a robot|verify (that )?you are (a )?human|please enable js and disable any ad ?blocker|request (was )?blocked|403 forbidden|just a moment\.\.\.|unusual traffic|captcha/i;
const ADBLOCK_WALL =
  /(disable|turn off|pause|whitelist|allow ?list)[\w\s]{0,30}ad ?-?block|ad ?-?block(er|ing)?[\w\s]{0,30}(detected|enabled|is on)|חוסם (ה)?פרסומות|werbeblocker|bloqueur de pub|bloqueador de anuncios|blocco degli annunci|блокировщик рекламы/i;
const PAYWALL =
  /(continue|keep) reading (with|for|by subscribing)|subscribe (now )?to (continue|read|keep)|already (a subscriber|have an account|subscribed)|this (article|story|content) is (only )?(available |reserved )?(for|to) (subscribers|members)|weiterlesen mit|zum weiterlesen|abonnieren sie|pour lire la suite|abonnez-vous|continua a leggere|sigue leyendo|suscríbete/i;

/**
 * Page 2 of a multi-page article: a rel=next link or a "Next page" link whose address extends
 * this page's path (`/review/x` → `/review/x/2`) or only adds a page number to its query.
 */
export function nextPageUrl(doc: Document, pageUrl: string | undefined): string | undefined {
  if (!pageUrl) return undefined;
  let here: URL;
  try {
    here = new URL(pageUrl);
  } catch {
    return undefined;
  }
  const links = [
    ...all(doc, 'link[rel~="next" i][href], a[rel~="next" i][href]'),
    ...all(doc, "a[href]").filter((a) =>
      /^(next page|next ›|next »|next →|nächste seite|page suivante|página siguiente)\s*[›»→>]?$/i.test(
        textOf(a).trim() || (a.getAttribute("title") ?? ""),
      ),
    ),
  ];
  for (const a of links) {
    let u: URL;
    try {
      u = new URL(a.getAttribute("href") ?? "", here);
    } catch {
      continue;
    }
    if (u.host !== here.host) continue;
    const base = here.pathname.replace(/\/(\d+)?\/?$/, "");
    const samePathPaged =
      u.pathname.startsWith(base) && /^\/?\d+\/?$/.test(u.pathname.slice(base.length));
    const sameQueryPaged =
      u.pathname === here.pathname && /(^|&)(page|p|pg|num)=\d+/.test(u.search.slice(1));
    if (samePathPaged || sameQueryPaged) return u.href;
  }
  return undefined;
}

/**
 * Every later page of a multi-page article linked from this page, in page order: the
 * rel=next / "Next page" link and numbered links (`/review/x/3`, `?page=3`) beside it.
 */
export function laterPageUrls(doc: Document, pageUrl: string): string[] {
  const next = nextPageUrl(doc, pageUrl);
  if (!next) return [];
  const here = new URL(pageUrl);
  const nextU = new URL(next);
  const numberOf = (u: URL): number | undefined => {
    if (u.host !== here.host) return undefined;
    if (nextU.pathname !== here.pathname) {
      const base = nextU.pathname.replace(/\/\d+\/?$/, "");
      const m = u.pathname.slice(base.length).match(/^\/(\d+)\/?$/);
      return u.pathname.startsWith(base) && m ? Number(m[1]) : undefined;
    }
    if (u.pathname !== here.pathname) return undefined;
    const m = u.search.match(/[?&](?:page|p|pg|num)=(\d+)/);
    return m ? Number(m[1]) : undefined;
  };
  const hereN = numberOf(here) ?? 1;
  const byNumber = new Map<number, string>();
  for (const a of all(doc, "a[href]")) {
    let u: URL;
    try {
      u = new URL(a.getAttribute("href") ?? "", here);
    } catch {
      continue;
    }
    u.hash = "";
    const n = numberOf(u);
    if (n !== undefined && n > hereN && n < hereN + 50 && !byNumber.has(n)) byNumber.set(n, u.href);
  }
  const nextN = numberOf(nextU);
  if (nextN !== undefined) byNumber.set(nextN, next);
  const urls = [...byNumber].sort((a, b) => a[0] - b[0]).map(([, u]) => u);
  return urls.length ? urls : [next];
}

/** Words per minute used for the reading time. */
export const READING_SPEED = 238;

export const STYLESHEET = `@namespace epub "http://www.idpf.org/2007/ops";
body { overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { text-align: left; text-indent: 0; hyphens: none; -webkit-hyphens: none; }
header.title-block { margin-bottom: 1.5em; text-align: left; }
header.title-block h1 { margin-bottom: 0.3em; }
header.title-block p { margin: 0.2em 0; text-indent: 0; font-size: 0.9em; }
header.title-block .source { font-size: 0.8em; }
figure { margin: 1em 0; text-align: center; }
figure img, p img { max-width: 100%; }
img { max-width: 100%; height: auto; max-height: 24em; max-height: 60vh; }
p.picture { text-indent: 0; text-align: center; margin: 0.5em 0; }
p.picture-first { text-indent: 0; }
p.formula { text-indent: 0; text-align: left; margin: 0.5em 0 0.5em 1.2em; }
p.goes-on { text-indent: 0; }
div.indented { margin-left: 1.2em; }
header.title-block + figure img { max-height: 18em; max-height: 45vh; }
p.continues { margin-top: 2em; text-indent: 0; font-style: italic; }
figcaption, p.caption { font-size: 0.85em; text-align: center; margin-top: 0.3em; }
figcaption .credit, p.caption .credit { font-size: 0.85em; font-style: italic; }
figure .panel { display: block; font-size: 0.85em; font-weight: bold; margin-top: 0.5em; }
pre { white-space: pre-wrap; font-family: monospace; font-size: 0.85em; margin: 1em 0; padding: 0.4em; border-left: 2px solid #999; }
code, kbd, samp { font-family: monospace; }
table { border-collapse: collapse; margin: 1em 0; font-size: 0.9em; }
th, td { border: 1px solid #888; padding: 0.2em 0.4em; vertical-align: top; }
th { font-weight: bold; }
caption { font-size: 0.85em; margin-bottom: 0.3em; }
${FIT_TABLE_CSS}blockquote { margin: 1em 1.5em; }
div.box { margin: 1em 0; padding: 0.2em 0.6em; border: 1px solid #888; }
div.box p { text-indent: 0; }
ul.tree, ul.tree ul { list-style-type: disc; margin: 0.2em 0; padding-left: 1.1em; }
ul.tree ul { border-left: 1px solid #888; }
ul.tree li { margin: 0.15em 0; text-indent: 0; }
[dir="rtl"] ul.tree, [dir="rtl"] ul.tree ul { padding-left: 0; padding-right: 1.1em; }
[dir="rtl"] ul.tree ul { border-left: none; border-right: 1px solid #888; }
ol.lower-alpha { list-style-type: lower-alpha; }
ol.upper-alpha { list-style-type: upper-alpha; }
ol.lower-roman { list-style-type: lower-roman; }
ol.upper-roman { list-style-type: upper-roman; }
ul.gallery, ol.gallery { list-style: none; padding-left: 0; }
p.embed { font-style: italic; }
sup, sub { line-height: 0; }
section.notes { margin-top: 2em; font-size: 0.9em; }
ol.notes { list-style: none; padding-left: 0; }
ol.notes li { margin-bottom: 0.5em; }
.note-label { margin-right: 0.3em; }
p.thread-link { text-indent: 0; margin: 0 0 1em 0; font-weight: bold; }
div.thread-op { margin-bottom: 1.5em; }
div.thread-op p, div.comment p { text-indent: 0; margin: 0.35em 0; }
div.comment { margin: 1em 0 0 0; }
p.comment-meta { font-family: sans-serif; font-size: 0.75em; margin: 0 0 0.2em 0; color: #555; }
div.c1, div.c2, div.c3, div.c4, div.c5, div.c6, div.c7, div.c8 { padding-left: 0.5em; border-left: 1px solid #888; }
div.c1 { margin-left: 0.8em; }
div.c2 { margin-left: 1.6em; }
div.c3 { margin-left: 2.4em; }
div.c4 { margin-left: 3.2em; }
div.c5 { margin-left: 4em; }
div.c6 { margin-left: 4.8em; }
div.c7 { margin-left: 5.6em; }
div.c8 { margin-left: 6.4em; }
`;

export interface ConvertExtras {
  /** Writes the EPUB; defaults to the minimal built-in writer. */
  writer?: EpubWriter;
  /** Called with the signals behind each give-up decision (for tests and corpus checks). */
  trace?: (decision: string, signals: Record<string, unknown>) => void;
}

function emptyReport(): Report {
  return {
    sources: {},
    wordCount: 0,
    readingMinutes: 0,
    headings: 0,
    paragraphs: 0,
    codeBlocks: 0,
    tables: 0,
    footnotes: 0,
    embeds: 0,
    images: [],
    imageBytes: 0,
    cover: "none",
    removed: [],
    warnings: [],
    pages: 1,
    nextPages: [],
    timings: {},
  };
}

export async function convertHtml(
  options: ConvertOptions,
  extras: ConvertExtras = {},
): Promise<ConvertResult> {
  try {
    return await convertPage(options, extras);
  } catch (e) {
    // No page shape may crash the converter: an error the rules did not foresee is a give-up,
    // with the error in the message (and the report's warnings) to find it again.
    const report = emptyReport();
    const why = e instanceof Error ? e.message : String(e);
    report.warnings.push(`Internal error: ${why}`);
    return {
      gaveUp: { code: "no-article", message: `The page could not be read (${why}).` },
      report,
    };
  }
}

async function convertPage(options: ConvertOptions, extras: ConvertExtras): Promise<ConvertResult> {
  const report = emptyReport();
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const t0 = now();
  let t = t0;
  const lap = (name: string) => {
    const n = now();
    report.timings[name] = Math.round(n - t);
    t = n;
  };
  const giveUp = (code: GiveUp["code"], message: string): ConvertResult => {
    report.timings.total = Math.round(now() - t0);
    return { gaveUp: { code, message }, report };
  };
  if (typeof options.html !== "string" || !options.html.trim())
    return giveUp("bad-input", "The page is empty.");
  let pageUrl: string;
  try {
    pageUrl = new URL(options.url).href;
  } catch {
    return giveUp("bad-input", `Not a URL: ${options.url}`);
  }

  const doc = await parseHtml(options.html);
  const pageTitle = textOf(doc.querySelector("title"));
  // A bot wall or error page instead of the article (the reader may still see it in a browser).
  const pageWords = countWords(textOf(doc.body ?? doc.documentElement));
  if (pageWords < 150 && BLOCKED.test(textOf(doc.body ?? doc.documentElement)))
    return giveUp("blocked", "The site sent a bot check or an error page instead of the article.");
  const firstLater = laterPageUrls(doc, pageUrl);
  const notFree = /"isAccessibleForFree"\s*:\s*"?false/i.test(options.html);
  // What the page itself holds, before any clean-up: its paragraph words (furniture rarely
  // sits in <p>) and whether it shows a subscription prompt anywhere.
  const pageParaWords = countWords(
    all(doc, "p")
      .map((p) => textOf(p))
      .join(" "),
  );
  const access = accessSignals(doc);
  // Words the page holds in its parts marked not free (none when the part is not sent).
  const closedWords = access.closedParts.reduce((n, s) => {
    try {
      // Paragraph by paragraph: an element's text runs one paragraph's last word into the next.
      const inside = (el: Element) => {
        const ps = all(el, "p, li");
        return ps.length
          ? ps.reduce((m, p) => m + countWords(textOf(p)), 0)
          : countWords(textOf(el));
      };
      return n + all(doc, s).reduce((m, el) => m + inside(el), 0);
    } catch {
      return n; // not a selector this DOM understands
    }
  }, 0);
  const pagePrompt = PAYWALL.test(textOf(doc.body));
  lap("parse");
  const candidates = collectCandidates(doc, pageUrl);
  // Read before the clean-up, which drops the JSON-LD scripts that declare it.
  const recipe = declaresRecipe(doc);
  // (Before the clean-up of links with no address, which the openers are.)
  popupTables(doc);
  unwrapPageForms(doc);
  const titles = candidates.title.map(([t]) => t);
  if (!dropOtherArticles(doc, pageUrl, titles, report.removed))
    dropOtherStories(doc, report.removed);
  openPanels(doc);
  keepUnits(doc);
  unwrapInline(doc);
  fixUrlsAndImages(doc, pageUrl);
  markPromoPictures(doc, pageUrl);
  markTitleLines(doc);
  // The lead image's alt and caption, read before clean-up and Readability (which often drop
  // the hero and its caption).
  const leadInfo = leadImageInfo(doc, candidates.leadImage[0]?.[0]);
  const { notes, heading: notesHeading } = findFootnotes(doc);
  const wiki = isWiki(doc);
  markOtherStories(doc, pageUrl);
  markSignUps(doc);
  factBoxes(doc, titles);
  report.embeds = replaceEmbeds(doc, pageUrl);
  listTypes(doc);
  treeTables(doc);
  largerPictures(doc);
  pictureTables(doc);
  pictureGalleries(doc, pageUrl);
  pictureButtons(doc);
  figureCaptions(doc);
  captionedBoxes(doc);
  figuresFromCaptions(doc);
  dropIcons(doc);
  keepTextBoxes(doc);
  const under = standfirsts(doc, titles, [...candidates.description, ...candidates.altHeadline]);
  removeBoilerplate(doc, report.removed);
  const panels = shelvePanels(doc);
  flattenRepeatedItems(doc);
  joinSplitBody(doc);
  shieldHeadingIds(doc);
  shieldRecipes(doc, recipe);
  shieldCodeClasses(doc);
  lap("clean");

  // Figures and paragraphs in page order, to find a hero figure Readability leaves out.
  const order = new Map<Element, number>();
  // A picture outside any figure (a hero set in a plain box) takes the place just before the
  // next block, so the blocks keep their own numbering (heroPictures, restoreLead).
  const heroImgs: Array<[Element, number]> = [];
  for (const el of all(doc, "figure, p, h1, h2, dd, [data-h2e-recipe-box], img")) {
    if (tag(el) !== "img") order.set(el, order.size);
    else if (!el.closest("figure")) heroImgs.push([el, order.size - 0.5]);
  }
  const toBlock = ([el, i]: [Element, number]): Block => ({
    el,
    i,
    kind: el.hasAttribute("data-h2e-recipe-box") ? "recipe" : tag(el),
    clone: el.cloneNode(true) as Element,
    text: textOf(el).replace(/\s+/g, " ").trim(),
    src:
      tag(el) === "figure"
        ? (el.querySelector("img[src]")?.getAttribute("src") ?? "")
        : tag(el) === "img"
          ? (el.getAttribute("src") ?? "")
          : "",
    box: `${boxKind(el.parentElement)} ${boxKind(el.parentElement?.parentElement)}`,
    up: el.parentElement,
    up2: el.parentElement?.parentElement ?? null,
    head: boxHeading(el) ?? galleryHeading(el),
    item: listItem(el),
    side: !!el.closest("aside, nav, footer, form"),
    body: el.closest(ARTICLE_BODY),
    story: el.closest("article"),
    stories: outermost(el, "article"),
  });
  const blocks = [...order].map(toBlock);
  // (One known by its class alone, and dropped by the clean-up, stays out.)
  const decks = under.filter((d) => d.said || doc.documentElement.contains(d.el));
  for (const d of decks) {
    const last = d.seq.slice(0, d.before).findLast((e) => order.has(e));
    d.i = ((last && order.get(last)) ?? -1) + 0.4;
  }
  const loose = heroImgs.map((e) => ({ ...toBlock(e), caption: captionAfter(e[0]) }));
  const alone = picturesAlone(doc, loose, blocks);
  const lists = textLists(doc);
  const rows = textRows(blocks);
  // Readability changes the page as it reads it; keep a copy for a second look (below).
  const spare = doc.cloneNode(true) as Document;
  // Readability throws on shapes it does not expect: that is no article found, not a crash.
  const readability = (d: Document, charThreshold: number) => {
    try {
      return reader(d, {
        keepClasses: true,
        charThreshold,
        serializer: (el: Node) => el as Element,
      }).parse();
    } catch (e) {
      report.warnings.push(`Readability failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  let parsed = readability(doc, 400);
  // When its best block is under 400 characters (a short link post), Readability tries again
  // with looser rules and keeps the longest result, which can be the footer or a sidebar. If
  // the page's own description opens its first pick and not the result, the first pick is the
  // post: take it.
  const parsedText = textOf(parsed?.content);
  // A copy for a look without class names (below); taken before the looser retry uses `spare`.
  const bare = countWords(parsedText) < 150 ? (spare.cloneNode(true) as Document) : undefined;
  if (countWords(parsedText) < 150) {
    const opens = (text: string) => {
      const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
      return candidates.description.some(([d]) => {
        const k = key(String(d)).slice(0, 40);
        return k.length >= 20 && key(text).includes(k);
      });
    };
    if (!opens(parsedText)) {
      const first = readability(spare, 1);
      if (first && opens(textOf(first.content))) parsed = first;
    }
  }
  // Still short: Readability marks blocks down by words in their class names ("media",
  // "meta", "header", "extra"), which component names hold ("media-detail__description"), so
  // a page can lose its whole text that way. Our clean-up has already removed boilerplate by
  // class, so look once more with the class names set aside, and keep that result when it
  // holds at least twice the words.
  const shortWords = countWords(textOf(parsed?.content));
  if (bare && shortWords < 150) {
    for (const el of all(bare, "[class]")) {
      el.setAttribute("data-h2e-class", el.getAttribute("class") ?? "");
      el.removeAttribute("class");
    }
    const again = readability(bare, 400);
    // It must also hold most of the first find's words: a retry that lands on the site's
    // footer instead (a short link post) is not the article.
    const firstWords = new Set(textOf(parsed?.content).toLowerCase().split(/\s+/).filter(Boolean));
    const againText = textOf(again?.content).toLowerCase();
    const kept = [...firstWords].filter((w) => againText.includes(w)).length;
    // And what it adds must be prose (paragraphs of 25+ words), not a footer's short lines.
    const firstText = textOf(parsed?.content).replace(/\s+/g, " ");
    const prose = again?.content
      ? all(again.content, "p")
          .map((p) => textOf(p).replace(/\s+/g, " ").trim())
          .filter((t) => countWords(t) >= 25 && !firstText.includes(t))
          .reduce((n, t) => n + countWords(t), 0)
      : 0;
    if (
      again?.content &&
      countWords(textOf(again.content)) >= 2 * shortWords + 20 &&
      kept >= 0.6 * firstWords.size &&
      prose >= shortWords + 20
    ) {
      parsed = again;
    }
  }
  // (A short text has used `spare` up above.)
  if (parsed?.content && !bare) restoreSections(parsed.content, spare);
  if (parsed?.content) {
    restoreRecipes(parsed.content, blocks);
    restoreClasses(parsed.content);
  }
  lap("readability");
  // A discussion thread (a link aggregator's item page, a forum topic): the opening post and
  // the comments, read from a fresh copy of the page (the clean-up above drops comments). Taken
  // when the page says it is a discussion, or when it would otherwise give up as an article.
  const threadFrom = async (declared: boolean): Promise<Thread | undefined> => {
    const tdoc = await parseHtml(options.html);
    unwrapInline(tdoc);
    fixUrlsAndImages(tdoc, pageUrl);
    markPromoPictures(tdoc, pageUrl);
    replaceEmbeds(tdoc, pageUrl);
    const t = findThread(tdoc, pageTitle);
    if (!t) return undefined;
    if (declared) return t.comments.length ? t : undefined;
    if (!t.replyMarks) return undefined;
    return t.comments.length || t.link || countWords(threadText(t)) >= 50 ? t : undefined;
  };
  let thread = DISCUSSION.test(options.html) ? await threadFrom(true) : undefined;
  let article = thread ? threadArticle(doc, thread) : parsed?.content;
  if (!article) {
    thread = await threadFrom(false);
    if (!thread) return giveUp("no-article", "No article was found on this page.");
    article = threadArticle(doc, thread);
  }
  const { metadata, sources } = resolveMetadata(
    candidates,
    pageUrl,
    parsed ?? { title: pageTitle },
    options.metadata,
  );
  report.metadata = metadata;
  report.sources = sources;
  const authorNames = metadata.authors.map((a) => a.name);
  if (!thread) {
    restoreLead(
      article,
      blocks,
      loose,
      decks,
      // The lead image, as the page names it and as its meta tag does: shown as before (put
      // first, or the cover), not again beside the headline in another size or format.
      [leadInfo.src, metadata.leadImage].filter((u): u is string => !!u),
    );
    restoreFigures(article, blocks);
    restorePictures(article, alone);
    restoreProse(article, blocks, decks);
    restoreLists(article, lists);
    restoreRows(article, rows);
    restoreOpening(article, blocks);
    const now = slotKey(article);
    const late = decks.filter((x) => x.said && !deckIn(x, now)).reverse();
    for (const d of late) putDeck(article, d, article.firstChild);
    // The paragraphs that follow the late one in its box.
    if (late.length) restoreProse(article, blocks, decks);
    // Code class names set aside before Readability (shieldCodeClasses), in the text it kept
    // and in what was put back from the copies taken before it.
    restorePanels(article, panels, report.removed);
    restoreCodeClasses(article);
    postClean(article, report.removed);
    dropAuthorBio(article, authorNames, report.removed);
    dropTrustBox(article, report.removed);
    dropBylineEcho(article, authorNames, report.removed);
    dropLeadingJunk(article, authorNames);
    dropPromoPictures(article, pageUrl, report.removed);
  }

  // The following pages of a multi-page article, given by the caller: their text goes after
  // this page's (a heading repeating the title, as most paged sites print, is left out).
  if (!thread && (firstLater.length || options.pages?.length)) dropPageNav(article, report.removed);
  let later = thread ? [] : firstLater;
  const given = new Set([pageUrl]);
  for (const [i, more] of (thread ? [] : (options.pages ?? [])).entries()) {
    const got = await laterPage(more, metadata.title, authorNames, report.removed);
    if (typeof got === "string") {
      report.warnings.push(`Page ${i + 2} (${more.url}) left out: ${got}`);
      continue;
    }
    const part = doc.createElement("div");
    part.setAttribute("class", "page-part");
    part.innerHTML = got.article.innerHTML;
    article.append(part);
    given.add(got.url);
    later = got.later;
    report.pages++;
  }
  report.nextPages = later.filter((u) => !given.has(u));
  const nextPage = report.nextPages[0];

  // Essays that only print "July 2023" or "13th May, 2021" as a line near the top.
  if (!metadata.published && !thread) {
    const lines = all(article, "p, div, time, span, h2, h3, h4, h5, h6")
      .filter((e) => !e.children.length || tag(e) === "time")
      .map((e) => [e, textOf(e).replace(/\s+/g, " ").trim()] as const)
      .filter(([, t]) => t)
      .slice(0, 3);
    for (const [el, line] of lines) {
      const d = plainDate(line);
      if (d) {
        metadata.published = d;
        report.sources.published = "page";
        // The title block shows it now.
        el.remove();
        report.removed.push(`date line "${line}"`);
        break;
      }
    }
  }
  if (!thread) {
    const words = countWords(textOf(article));
    const linkText = linkedLength(article);
    const text = textOf(article).length;
    const articleText = textOf(article);
    extras.trace?.("article", {
      words,
      linkShare: text ? linkText / text : 0,
      notFree,
      promptInArticle: PAYWALL.test(articleText),
      promptAtEnd: PAYWALL.test(articleText.slice(-400)),
      endsCut: /(…|\.\.\.)$/.test(articleText),
      promptInPage: pagePrompt,
      adblock: ADBLOCK_WALL.test(articleText),
      pageParaWords,
      ldWords: access.words,
      closedParts: access.closedParts,
      closedWords,
      wiki: candidates.wiki,
    });
    // An ad-blocker wall in place of the article ("turn off your ad blocker to continue").
    if (words < 150 && ADBLOCK_WALL.test(articleText))
      return giveUp("blocked", "The site showed an ad-blocker wall instead of the article.");
    // Only the teaser of a subscriber article: a short text, marked not free or showing a
    // subscription prompt, and evidence that the text is cut off. A paywall flag alone is not
    // enough: metered sites flag every article, and send the whole text to every reader.
    const prompt = PAYWALL.test(articleText);
    const cutOff =
      // a prompt inside the text read, where the rest of the article would be;
      prompt ||
      // the text stops mid-sentence ("…"), as teasers are cut;
      /(…|\.\.\.)$/.test(articleText) ||
      // the page marks a part not free, and that part holds less than what was read (nothing,
      // or the teaser alone): the rest was not sent;
      (access.closedParts.length > 0 && closedWords < words) ||
      // the page's structured data gives a longer article than the page shows.
      access.words > words * 1.5 + 50 ||
      // (Under 50 words, too short to read anyway: a prompt anywhere on the page names why.)
      (words < 50 && pagePrompt);
    if (words < 400 && (notFree || prompt) && cutOff)
      return giveUp("paywalled", `Only a ${words}-word teaser: the article is for subscribers.`);
    // A wiki's list article (years, centuries, "list of …") is mostly links to other articles,
    // and is still read as an article.
    const fail: [GiveUp["code"], string] | undefined =
      words < 50
        ? ["too-short", `The article has only ${words} words.`]
        : text && linkText / text > 0.5 && !candidates.wiki
          ? ["mostly-links", "The page is mostly links, not an article."]
          : undefined;
    if (fail) {
      thread = await threadFrom(false);
      if (!thread) return giveUp(...fail);
      article = threadArticle(doc, thread);
    }
  }
  // A submitted link nobody has answered yet: nothing to read but the link.
  if (thread && !thread.comments.length && countWords(threadText(thread)) < 50)
    return giveUp("too-short", "The thread is only a link, with no comments yet.");
  if (thread) {
    // "Title | Site": the submitted link's text is the title without the site's name.
    const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    const linkText = thread.link?.text ?? "";
    if (
      linkText &&
      options.metadata?.title === undefined &&
      key(metadata.title).startsWith(key(linkText)) &&
      key(metadata.title) !== key(linkText)
    )
      metadata.title = linkText;
    // The opening post's author and time stand for the thread's when the page names none.
    if (!metadata.authors.length && thread.op.author && !options.metadata?.authors) {
      metadata.authors = [{ name: thread.op.author }];
      report.sources.authors = "page";
    }
    if (!metadata.published && thread.op.date && !options.metadata?.published) {
      metadata.published = thread.op.date;
      report.sources.published = "page";
    }
    report.thread = { comments: thread.comments.length, link: !!thread.link };
  }
  // The title is drawn on the title page, the cover card and in the contents: no emoji boxes.
  metadata.title = withoutEmoji(metadata.title);

  // The headline again as the body's first line (after the length check, which counts it, as
  // the sanitiser's own title heading drop always did).
  if (!thread && !wiki) dropOtherParts(article, report.removed);
  if (!thread) dropTitleEcho(article, metadata.title, report.removed);
  dropViewerWords(article);
  const s = sanitise(article, {
    title: metadata.title,
    notes,
    notesHeading,
    authors: metadata.authors.map((a) => a.name),
  });
  lap("sanitise");
  // No picture in the text but a real lead image (often outside the article element): put it first.
  // Or a hero shown on the page above the text but outside what Readability kept (a news site's hero image).
  // A picture is known by its source: the same address in another crop of a resizing proxy, or
  // the same file saved at another size ("ship-1152x648.jpg" and "ship-640x427.jpg").
  const pathKey = (u: string | undefined) =>
    u
      ? pictureSource(u)
          .toLowerCase()
          .replace(/-\d{2,5}x\d{2,5}(?=\.\w+$)/, "")
      : "";
  // When the picture beside the headline is back already, the lead image is only its stand-in:
  // shown when that picture cannot be (one lead).
  const sameAsLead = (i: ImageRef) =>
    pathKey(i.url) === pathKey(leadInfo.src ?? metadata.leadImage);
  const heroOutside = leadInfo.src !== undefined && !s.images.some(sameAsLead);
  const headlineLead = s.images.some((i) => i.lead);
  if (
    metadata.leadImage &&
    (!s.images.some((i) => !i.lead) || heroOutside) &&
    !GENERIC_IMAGE.test(metadata.leadImage)
  ) {
    s.images.push({
      url: leadInfo.src ?? metadata.leadImage,
      alt: leadInfo.alt,
      inLink: false,
      lead: true,
      ...(headlineLead ? { standIn: true } : {}),
    });
    const cap = leadInfo.caption ? `<figcaption>${escapeText(leadInfo.caption)}</figcaption>` : "";
    s.body = `<figure class="lead">\u0001${s.images.length - 1}\u0001${cap}</figure>\n${s.body}`;
  }
  report.headings = s.headings.length;
  report.paragraphs = s.stats.paragraphs;
  report.codeBlocks = s.stats.codeBlocks;
  report.tables = s.stats.tables;
  report.footnotes = s.stats.footnotes;
  report.embeds = s.stats.embeds;

  // Images, then the cover.
  const renderSvg = svgRenderer(options.renderSvg);
  const processed = await processImages(
    s.images,
    options.fetchImage,
    limits,
    renderSvg,
    imageDecoder(options.decodeImage),
    options.fetchPage,
  );
  report.warnings.push(...processed.warnings);
  report.images = processed.report;
  if (processed.notFetched) report.imagesNotFetched = processed.notFetched;
  report.imageBytes = processed.bytes;
  const resources: Resource[] = processed.images.map((img, i) => ({
    id: `img${i + 1}`,
    href: img.href,
    mediaType: img.mediaType,
    bytes: img.bytes,
  }));
  const usableLead = (ref: ImageRef) => {
    const got = processed.byUrl.get(ref.url);
    return !!got && "href" in got && got.width >= 400;
  };
  const headlineShown = s.images.some((i) => i.lead && !i.standIn && usableLead(i));
  const fill = (html: string) =>
    // biome-ignore lint/suspicious/noControlCharactersInRegex: \u0001 delimits image tokens.
    html.replace(/\u0001(\d+)\u0001/g, (_, n: string) => {
      const ref = s.images[Number(n)];
      if (!ref) return "";
      if (ref.standIn && headlineShown) return "";
      const got = processed.byUrl.get(ref.url);
      if (got && "href" in got) {
        if (ref.lead && got.width < LEAD_WIDTH) return "";
        return `<img src="${escapeAttr(got.href)}" alt="${escapeAttr(ref.alt)}"/>`;
      }
      if (ref.lead) return "";
      const reason = got?.dropped ?? "";
      // A formula is part of its sentence: its description when there is no picture of it.
      if (ref.formula && ref.alt) return escapeText(ref.alt);
      if (/tracking|tiny|spacer/.test(reason)) return "";
      // An SVG with no alt text is decoration (theme shapes, icons).
      if (/svg/.test(reason) && !ref.alt) return "";
      // (Its alt text is shown, so its emoji are treated as the body's are.)
      const label = emojiAsText(`[Image${ref.alt ? `: ${escapeText(ref.alt)}` : ""}]`);
      // A drawing from the page itself has no address to link to: its description stays.
      if (/^data:/i.test(ref.url)) return ref.alt ? label : "";
      return ref.inLink ? label : `<a href="${escapeAttr(ref.url)}">${label}</a>`;
    });
  const titled = joinRepeatedHeadings(fill(s.body), s.headings);
  let body = markPictureParagraphs(dropEmptySections(titled.html, s.headings, titled.kept));
  const notesHtml = markPictureParagraphs(fill(s.notes));
  body = body.replace(
    /<figure( class="lead")?>\s*(<figcaption>[^<]*<\/figcaption>)?\s*<\/figure>\n?/g,
    "",
  );
  body = dropRepeatedCaptionLines(oncePerFigure(body, report.removed), report.removed);
  body = oncePerSlideshow(captionLines(body), report.removed);
  // The label of the button to report a video's advertisement (W-2074). Taken out only here: it
  // stands between a video's picture and its headline, which would be read as something else.
  body = body.replace(/^<p>video ad feedback<\/p>\n/gim, () => {
    report.removed.push('text "Video Ad Feedback"');
    return "";
  });
  lap("images");
  // A multi-page article whose next page was not given: say so at the end, with its address.
  if (nextPage) {
    body += `\n<p class="continues">The article continues on the next page: <a href="${escapeAttr(nextPage)}">${escapeText(nextPage.replace(/^https?:\/\/(www\.)?/, ""))}</a></p>`;
    report.warnings.push(
      report.pages > 1
        ? `Only ${report.pages} pages of a multi-page article: ${nextPage} is next`
        : `Only the first page of a multi-page article: ${nextPage}`,
    );
  }

  let coverDone = false;
  if (metadata.leadImage && options.fetchImage && !GENERIC_IMAGE.test(metadata.leadImage)) {
    const inBook =
      processed.byUrl.get(metadata.leadImage) ??
      (leadInfo.src ? processed.byUrl.get(leadInfo.src) : undefined);
    if (
      inBook &&
      "href" in inBook &&
      inBook.mediaType !== "image/gif" &&
      inBook.mediaType !== "image/svg+xml" &&
      !inBook.fromSvg &&
      inBook.width >= 400
    ) {
      const r = resources.find((x) => x.href === inBook.href);
      if (r) {
        r.properties = "cover-image";
        coverDone = true;
        report.cover = "lead-image";
      }
    } else if (!inBook) {
      const cover = await fetchCover(
        leadInfo.src ?? metadata.leadImage,
        processed.fetchMore,
        limits.maxImageSide,
      );
      if (cover) {
        resources.push({
          id: "cover",
          href: `images/cover.${cover.mediaType === "image/png" ? "png" : "jpg"}`,
          mediaType: cover.mediaType,
          bytes: cover.bytes,
          properties: "cover-image",
        });
        coverDone = true;
        report.cover = "lead-image";
      }
    }
  }
  if (!coverDone) {
    const big = resources.find((_r, i) => {
      const img = processed.images[i];
      return (
        img &&
        /^image\/(jpeg|png)$/.test(img.mediaType) &&
        !img.fromSvg &&
        img.width >= 600 &&
        img.height >= 300
      );
    });
    if (big) {
      big.properties = "cover-image";
      report.cover = "content-image";
    } else if (cardCanDraw(metadata.title)) {
      resources.push({
        id: "cover",
        href: "images/cover.png",
        mediaType: "image/png",
        bytes: titleCard({
          title: metadata.title,
          site: metadata.site,
          date: humanDate(metadata.published, metadata.language),
          byline:
            metadata.authors.length && cardCanDraw(joinNames(metadata.authors.map((a) => a.name)))
              ? `By ${joinNames(metadata.authors.map((a) => a.name))}`
              : undefined,
        }),
        properties: "cover-image",
      });
      report.cover = "title-card";
    }
  }
  lap("cover");

  report.wordCount = countWords(stripTags(body));
  report.readingMinutes = Math.max(1, Math.round(report.wordCount / READING_SPEED));
  // Every table fitted to a 6-inch screen: kept, wrapped, set smaller or written as row blocks
  // (epub-narrow's fit pass; the same one pdf-to-epub uses).
  const fitted = fitTablesXhtml(body, SIX_INCH_CHARS);
  const xhtml = `<article>\n${titleBlock(metadata, report.readingMinutes)}\n${fitted}</article>\n${notesHtml}`;
  const pkg = {
    metadata: {
      identifier: `urn:uuid:${uuidFrom(metadata.canonicalUrl || pageUrl)}`,
      title: metadata.title,
      creators: metadata.authors.map((a) => a.name),
      language: metadata.language,
      date: metadata.published,
      publisher: metadata.site,
      source: metadata.canonicalUrl || pageUrl,
      description: metadata.description,
      modified: options.now ?? new Date(),
      dir: metadata.dir,
    },
    documents: [{ id: "article", href: "article.xhtml", title: metadata.title, body: xhtml }],
    resources,
    toc: toc(metadata.title, s.headings),
    stylesheet: STYLESHEET,
  };
  const epub = (extras.writer ?? minimalWriter).write(pkg);
  lap("write");
  report.epubBytes = epub.length;
  report.timings.total = Math.round(now() - t0);
  return { epub, report };
}

/**
 * Lines at the top of the text that repeat what the title block already says: "9 min read",
 * a bare "--", or the authors' names (with their job titles run on).
 */
/** "Page 5 of 6", "10 Comments - Next Page": the page's own navigation, left out of the book. */
function dropPageNav(article: Element, removed: string[]): void {
  const NAV =
    /\bpage \d+ of \d+\b|^(\d+ comments?\s*[-–|·]?\s*)?(next|previous) page\s*[›»→>]?$|^(next|previous) page\b.{0,80}$/i;
  for (const el of all(article, "p, div, nav, ul")) {
    if (!article.contains(el)) continue;
    const t = textOf(el).replace(/\s+/g, " ").trim();
    if (t && countWords(t) <= 30 && NAV.test(t)) {
      el.remove();
      removed.push(`page navigation "${t.slice(0, 60)}"`);
    }
  }
}

/**
 * Readability's class weight of an element whose class and id are read without their layout
 * words (NEUTRAL_CLASS_WORDS): -25 or +25 for each of the class and id that its negative or
 * positive words name, as `_getClassWeight` counts.
 */
function neutralClassWeight(e: Element, inside: ReadabilityInside): number {
  if (!(inside._flags & inside.FLAG_WEIGHT_CLASSES)) return 0;
  let w = 0;
  for (const name of [e.getAttribute("class") ?? "", e.getAttribute("id") ?? ""]) {
    const s = name.replace(NEUTRAL_CLASS_WORDS, " ");
    if (!s.trim()) continue;
    if (inside.REGEXPS.negative.test(s)) w -= 25;
    if (inside.REGEXPS.positive.test(s)) w += 25;
  }
  return w;
}

/** A paragraph this long before a heading like the title makes it a section's (reader). */
const TITLE_PROSE_CHARS = 100;
/** The share of a linked prose box's text that links may hold (Readability's for weighty boxes). */
const BOX_LINK_SHARE = 0.5;

interface ReadabilityInside {
  _headerDuplicatesTitle(node: Element): boolean;
  _textSimilarity(a: string, b: string): number;
  _articleTitle: string;
  _linkDensityModifier: number;
  _getClassWeight(e: Element): number;
  _flags: number;
  FLAG_WEIGHT_CLASSES: number;
  REGEXPS: { positive: RegExp; negative: RegExp };
  _cleanConditionally(e: Element, tag: string): void;
  _removeNodes(
    list: ArrayLike<Element>,
    filter?: (this: unknown, node: Element, i: number, list: ArrayLike<Element>) => boolean,
  ): void;
}

/**
 * The box of the picture in a figure that has a caption (W-1814): the picture and a short link
 * under it ("Full size image"), which reads as mostly links. The caption outside it says that the
 * picture is the text's. Not a picture that is itself a link to somewhere (a card's).
 */
function figurePictureBox(node: Element): boolean {
  const figure = node.closest("figure");
  if (!figure || node === figure || !node.querySelector("img")) return false;
  const caption = figure.querySelector("figcaption");
  if (!caption || node.contains(caption) || !textOf(caption).trim()) return false;
  if (node.querySelector("h1, h2, h3, h4, h5, h6, li, a img")) return false;
  return textOf(node).trim().length <= PICTURE_LINK_CHARS;
}
/** Longest text beside a figure's picture in its box (figurePictureBox). */
const PICTURE_LINK_CHARS = 60;

/**
 * Readability, except that it drops the first h1 or h2 whose words are mostly in the title
 * only when the title's words are mostly in it too: a section heading such as "Try X" under
 * the title "X does Y" is the text's, not the title again. (The title heading itself is
 * removed later, by the sanitiser and laterPage.) And its conditional clean-up (lists, divs
 * and tables of short or linked lines) leaves a recipe's ingredients and steps alone, and the
 * boxes that hold them (`data-h2e-recipe`, shieldRecipes).
 */
function reader(
  doc: Document,
  options: { keepClasses: boolean; charThreshold: number; serializer: (el: Node) => Element },
): Readability<Element> {
  // Embeds come only from replaceEmbeds, before Readability: none in the page, none to weigh.
  const embeds = !!doc.querySelector("[data-h2e-embed]");
  const r = new Readability<Element>(doc, options);
  const inside = r as unknown as ReadabilityInside;
  const own = inside._headerDuplicatesTitle.bind(r);
  // Nor a heading like the title, not the same words, that follows the text's prose: a
  // paragraph of TITLE_PROSE_CHARS before it means the title is behind, and the heading opens
  // a section.
  const afterProse = (node: Element) =>
    all(node.ownerDocument, "p").some(
      (p) =>
        textOf(p).replace(/\s+/g, " ").trim().length > TITLE_PROSE_CHARS && startsBefore(p, node),
    );
  const bare = (s: string) =>
    s
      .replace(/[\s\p{P}]+/gu, " ")
      .trim()
      .toLowerCase();
  inside._headerDuplicatesTitle = (node) =>
    own(node) &&
    inside._textSimilarity(textOf(node), inside._articleTitle) > 0.75 &&
    (bare(textOf(node)) === bare(inside._articleTitle) || !afterProse(node));
  const clean = inside._cleanConditionally.bind(r);
  const removeNodes = inside._removeNodes;
  inside._cleanConditionally = (e, tagName) => {
    inside._removeNodes = function (list, filter) {
      return removeNodes.call(this, list, function (this: unknown, node, i, l) {
        if (node.hasAttribute("data-h2e-recipe") || node.querySelector("[data-h2e-recipe]"))
          return false;
        // A tree drawn as nested tables, set as lists (treeTables): its names are links.
        if (node.hasAttribute(TREE_MARK) || node.querySelector(`[${TREE_MARK}]`)) return false;
        // A gallery of thumbnails made figures (pictureGalleries): its box.
        // Or a plain box (a centring div) with nothing else in it.
        const gallery = node.hasAttribute(GALLERY_MARK)
          ? node
          : node.querySelector(`[${GALLERY_MARK}]`);
        if (gallery && (gallery === node || textOf(gallery).trim() === textOf(node).trim()))
          return false;
        if (!filter) return true;
        // A picture's caption in a box of its own (captionBox), weighed down by its class.
        if (captionBox(node)) return false;
        // The box of a captioned figure's picture, whose only words link to a larger copy.
        if (figurePictureBox(node)) return false;
        // A chart with no more than a source link beside it (chartBox).
        if (chartBox(node)) return false;
        // A code sample's box (a live sandbox's panes: files, code, a preview), whose class
        // reads as furniture by a layout word ("overflow-hidden"): its code is the text.
        if (codeBox(node)) return false;
        // A table of names and what each is (a reference's linked names, each described).
        if (describedTable(node)) return false;
        // One of a run of boxes that each name a thing and describe it (a labelled picture's
        // parts): its name is a link, the run is prose.
        // (Or a box inside one, its description: cleaned first, it goes as a linked line.)
        if (
          tagName === "div" &&
          (describedItem(node) ||
            (!!node.parentElement && describedItem(node.parentElement) && linkDensity(node) < 0.5))
        )
          return false;
        // An embedded chart or video in a box of its own, with its heading and caption.
        if (embeds && embedBox(node)) {
          // Its heading titles the frame: kept out of the contents, as a box's heading is.
          for (const h of all(node, "h1, h2, h3, h4, h5, h6"))
            h.setAttribute("data-h2e-minor", "1");
          return false;
        }
        // A box of the text (keepTextBoxes) of a sentence or two that credits its source by a
        // link: judged the text's own already, short and up to half links.
        if (node.hasAttribute("data-h2e-box") && linkDensity(node) < 0.5) return false;
        // A list of contacts in such a box (a helpline box): linked names and their numbers.
        if (node.closest("[data-h2e-box]") && contactList(node)) return false;
        // A box of the text's prose whose class names read as furniture to Readability only
        // by a layout word ("scroll", "media": neutralProseBox) is weighed without that word.
        if (inside._getClassWeight(node) < 0 && neutralProseBox(node)) {
          const weigh = inside._getClassWeight;
          inside._getClassWeight = (e: Element) =>
            e === node ? neutralClassWeight(e, inside) : weigh.call(this, e);
          try {
            return filter.call(this, node, i, l);
          } finally {
            inside._getClassWeight = weigh;
          }
        }
        // A note or callout of a few linked sentences among the text (linkedProseBox): links
        // may hold up to half its text, as Readability allows a box with a weighty class name.
        if (tagName === "div" && linkedProseBox(node)) {
          const modifier = inside._linkDensityModifier;
          inside._linkDensityModifier = Math.max(modifier, BOX_LINK_SHARE - 0.2);
          try {
            return filter.call(this, node, i, l);
          } finally {
            inside._linkDensityModifier = modifier;
          }
        }
        return filter.call(this, node, i, l);
      });
    };
    try {
      clean(e, tagName);
    } finally {
      inside._removeNodes = removeNodes;
    }
  };
  return r;
}

/**
 * A box that is mostly code: its `<pre>` blocks hold CODE_BOX_CHARS characters or more and at
 * least CODE_BOX_SHARE of its text (the rest is tab names, buttons and a preview's few words).
 */
function codeBox(node: Element): boolean {
  const pres = all(node, "pre").filter((p) => !p.parentElement?.closest("pre"));
  if (!pres.length) return false;
  const code = pres.reduce((n, p) => n + textOf(p).replace(/\s+/g, "").length, 0);
  const text = textOf(node).replace(/\s+/g, "").length;
  return code >= CODE_BOX_CHARS && code >= CODE_BOX_SHARE * text;
}
/**
 * A box for one embedded frame (replaceEmbeds: a chart, a video) with its title and caption:
 * Readability reads the frame's link as the box's text and drops the box, heading and caption
 * with it. One embed, not a social post or page (a "follow us" page plugin), at most one
 * heading, no list or form, and some text beside the embed's link, no more than
 * EMBED_TEXT_CHARS and no pitch (its heading, title, caption and source). A frame alone in its
 * box (a player, a sandbox's preview) is left to Readability, unless a box up to three levels
 * up is such a box (the player's own box inside the box with its title).
 */
function embedBox(node: Element): boolean {
  if (titledEmbed(node) || soleEmbed(node)) return true;
  let up = node.parentElement;
  for (let i = 0; up && i < 3; i++, up = up.parentElement)
    if (titledEmbed(up) || soleEmbed(up)) return true;
  return false;
}
/**
 * A video that is all a section holds (W-1813): a box with one embed's link and nothing else,
 * between the section's heading and the next one.
 */
function soleEmbed(node: Element): boolean {
  // (Its neighbours first: they are quick to check, and reading every box's text is not.)
  const heading = (e: Element | null) => !!e && /^h[2-6]$/.test(tag(e));
  if (!heading(node.previousElementSibling) || !heading(node.nextElementSibling)) return false;
  const embeds = all(node, "[data-h2e-embed]");
  return embeds.length === 1 && spoken(node) === spoken(embeds[0]);
}
function titledEmbed(node: Element): boolean {
  const embeds = all(node, "[data-h2e-embed]");
  if (embeds.length !== 1 || /^Post\b/.test(textOf(embeds[0] as Element).trim())) return false;
  if (all(node, "h1, h2, h3, h4, h5, h6").length > 1) return false;
  if (node.querySelector("form, input, button, nav, li")) return false;
  const copy = node.cloneNode(true) as Element;
  for (const el of all(copy, "[data-h2e-embed]")) el.remove();
  const text = textOf(copy).replace(/\s+/g, " ").trim();
  return /[\p{L}\p{N}]/u.test(text) && text.length <= EMBED_TEXT_CHARS && !BOX_PITCH.test(text);
}
/**
 * A table of linked names, each described in words of its own (a reference listing: a module
 * and its licence, a class and what it does): Readability drops a small one as links. Each row
 * holds a cell of DESCRIBED_WORDS or more words with no link, and links hold under half its
 * text; each row names its subject by a link. The table, or a box holding only it.
 */
function describedTable(box: Element): boolean {
  // The table, or a box holding only it.
  const node =
    tag(box) === "table"
      ? box
      : box.children.length === 1 && tag(box.children[0] as Element) === "table"
        ? (box.children[0] as Element)
        : undefined;
  if (!node) return false;
  const rows = all(node, "tr");
  if (!rows.length || node.querySelector("table, form, input, button")) return false;
  const described = (tr: Element) =>
    [...tr.children].some(
      (c) =>
        /^t[dh]$/.test(tag(c)) &&
        !c.querySelector("a[href]") &&
        countWords(textOf(c)) >= DESCRIBED_WORDS,
    );
  const named = (tr: Element) => !!tr.querySelector("a[href]");
  return rows.every((tr) => named(tr) && described(tr)) && linkDensity(node) < 0.5;
}
/**
 * W-1315: one of a run of boxes that each name a thing and say what it is, in a sentence (an
 * interactive picture's numbered parts, each a name and a description): Readability drops the
 * ones whose name is a link as links. The box and DESCRIBED_RUN or more siblings of its tag and
 * first class word each hold a sentence with DESCRIBED_WORDS or more words outside links, no
 * heading, form or button; links hold under DESCRIBED_RUN_LINKS of the run's text and under
 * half the box's. A row of story cards is mostly links.
 */
function describedItem(node: Element): boolean {
  const first = (e: Element) => (e.getAttribute("class") ?? "").trim().split(/\s+/)[0] ?? "";
  const kind = first(node);
  const parent = node.parentElement;
  if (!kind || !parent) return false;
  const run = [...parent.children].filter((c) => tag(c) === tag(node) && first(c) === kind);
  if (run.length < DESCRIBED_RUN) return false;
  const described = (e: Element) => {
    if (e.querySelector("form, input, button, select, textarea, iframe, h1, h2, h3, h4, h5, h6"))
      return false;
    const c = e.cloneNode(true) as Element;
    for (const a of all(c, "a[href]")) a.remove();
    const own = textOf(c).replace(/\s+/g, " ").trim();
    return /[.!?。！？]/u.test(own) && countWords(own) >= DESCRIBED_WORDS;
  };
  if (!run.every(described) || linkDensity(node) >= 0.5) return false;
  const text = run.reduce((n, e) => n + textOf(e).replace(/\s+/g, " ").trim().length, 0);
  const links = run.reduce((n, e) => n + linkedLength(e), 0);
  return text > 0 && links < DESCRIBED_RUN_LINKS * text;
}
/** Fewest boxes in a run of described names (describedItem). */
const DESCRIBED_RUN = 3;
/** The share of a run of described names (describedItem) its links may hold. */
const DESCRIBED_RUN_LINKS = 0.3;
/** Fewest words of a row's description in a table of described names (describedTable). */
const DESCRIBED_WORDS = 3;
/** Most text beside the embed's link in an embedded frame's box (embedBox). */
const EMBED_TEXT_CHARS = 300;

/** Fewest characters of code in a code sample's box (codeBox). */
const CODE_BOX_CHARS = 40;
/** Least share of a code sample's box its code holds (codeBox). */
const CODE_BOX_SHARE = 0.5;

/** A later page of a multi-page article: its text, cleaned as the first page's is. */
async function laterPage(
  page: { html: string; url: string },
  title: string,
  authors: string[],
  removed: string[],
): Promise<{ article: Element; later: string[]; url: string } | string> {
  let url: string;
  try {
    url = new URL(page.url).href;
  } catch {
    return "not a URL";
  }
  if (typeof page.html !== "string" || !page.html.trim()) return "empty";
  const doc = await parseHtml(page.html);
  // Read before clean-up, which drops the page links.
  const later = laterPageUrls(doc, url);
  unwrapInline(doc);
  fixUrlsAndImages(doc, url);
  markPromoPictures(doc, url);
  replaceEmbeds(doc, url);
  listTypes(doc);
  treeTables(doc);
  pictureTables(doc);
  figuresFromCaptions(doc);
  removeBoilerplate(doc, removed);
  flattenRepeatedItems(doc);
  joinSplitBody(doc);
  shieldCodeClasses(doc);
  const parsed = reader(doc, {
    keepClasses: true,
    charThreshold: 400,
    serializer: (el: Node) => el as Element,
  }).parse();
  const article = parsed?.content;
  if (!parsed || !article) return "no article found";
  restoreCodeClasses(article);
  postClean(article, removed);
  dropAuthorBio(article, authors, removed);
  dropTrustBox(article, removed);
  dropBylineEcho(article, authors, removed);
  dropPromoPictures(article, url, removed);
  dropLeadingJunk(article, authors);
  dropPageNav(article, removed);
  const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  for (const h of all(article, "h1, h2").slice(0, 2))
    if (key(textOf(h)).startsWith(key(title)) && key(title).length > 8) h.remove();
  if (countWords(textOf(article)) < 30) return "no text";
  return { article, later, url };
}

function dropLeadingJunk(article: Element, authors: string[]): void {
  const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
  const names = authors.map(norm).filter(Boolean);
  // Everything before the first real paragraph.
  for (const el of all(article, "p, div, span")) {
    if (el.closest("figure, figcaption")) continue;
    const long = tag(el) === "p" && textOf(el).trim().length >= 60 && !el.querySelector("p, div");
    // (Not the standfirst: the byline may follow it.)
    if (long && !el.matches(".lede")) break;
    if (!article.contains(el) || !textOf(el).trim()) continue;
    if (el.querySelector("img, picture, figure")) continue;
    const t = norm(textOf(el));
    if (t.length > 120) continue;
    const junk =
      /^\d+\s*min(ute)?s?\s+read\b/.test(t) ||
      (!/[\p{L}\p{N}]/u.test(t) && !insideWords(el)) ||
      /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? \d{4}$/.test(t) ||
      (names.length > 0 &&
        names.every((n) => t.includes(n)) &&
        t.length < names.join(" ").length + 40);
    if (junk) el.remove();
  }
}

/** A sign set in an element of its own between two words or numbers ("89<span>–</span>90"). */
function insideWords(el: Element): boolean {
  const before = el.previousSibling;
  const after = el.nextSibling;
  return (
    before?.nodeType === 3 &&
    after?.nodeType === 3 &&
    /[\p{L}\p{N}]\s*$/u.test(before.textContent ?? "") &&
    /^\s*[\p{L}\p{N}]/u.test(after.textContent ?? "")
  );
}

/** Fewest words in a description under the headline read as its standfirst (restoreLead). */
const LEDE_DD_WORDS = 20;
/** Fewest words of a standfirst under 60 characters, when it is a sentence (restoreLead). */
const LEDE_SENTENCE_WORDS = 6;

interface Block {
  el: Element;
  i: number;
  kind: string;
  clone: Element;
  text: string;
  src: string;
  /** The caption set right after a picture outside a figure (captionAfter). */
  caption?: string;
  /** The kind (tag and first class) of its parent and grandparent in the page, before Readability. */
  box: string;
  /**
   * The list item it is in, with the list and its item count, as the page has them before
   * Readability; `out` when the list is in the page's navigation, footer, a sidebar, a form or
   * a figure.
   */
  item?: { li: Element; list: Element; items: number; out: boolean };
  /** In a sidebar, the page's navigation or footer or a form, before Readability. */
  side: boolean;
  /** The box the page names the article's body, and the article element, that it sits in. */
  body: Element | null;
  story: Element | null;
  /** The outermost article element around it. */
  stories: Element | null;
  /** Its parent and grandparent in the page, before Readability (which moves elements). */
  up: Element | null;
  up2: Element | null;
  /** A copy of the heading that opens its box right before it (boxHeading). */
  head?: Element;
}

/**
 * The heading that opens a box of paragraphs, right before `el` (its parent's first element):
 * a summary box's "In short", a note's title. Short (BOX_HEAD_WORDS at most), not a link, not
 * a pitch. A copy, taken before Readability (which may drop the heading and keep the text).
 */
function boxHeading(el: Element, h = el.previousElementSibling): Element | undefined {
  if (!h || el.parentElement?.firstElementChild !== h) return undefined;
  // A header box whose only words are its heading (the heading beside a slider's arrows).
  if (!/^h[2-6]$/.test(tag(h))) {
    const heads = all(h, "h2, h3, h4, h5, h6");
    if (heads.length !== 1 || h.querySelector("img") || spoken(heads[0]) !== spoken(h))
      return undefined;
    h = heads[0] as Element;
  }
  const t = spoken(h);
  if (!t || countWords(t) > BOX_HEAD_WORDS || BOX_PITCH.test(t)) return undefined;
  if (linkedLength(h) > 0.5 * t.length) return undefined;
  return h.cloneNode(true) as Element;
}
const spoken = (e: Element | undefined) => (e ? textOf(e).replace(/\s+/g, " ").trim() : "");
/**
 * The heading of a gallery (pictureGalleries), for its first figure: the short heading that
 * opens the gallery's box (a slideshow's title above its pictures), past boxes of no words or
 * pictures between them (a slider's emptied arrow buttons).
 */
function galleryHeading(el: Element): Element | undefined {
  if (!el.hasAttribute(GALLERY_MARK)) return undefined;
  const li = el.parentElement;
  const list = li?.parentElement;
  if (!li || !list || li.firstElementChild !== el || list.firstElementChild !== li)
    return undefined;
  let h = list.previousElementSibling;
  while (h && !/[\p{L}\p{N}]/u.test(textOf(h)) && !h.querySelector("img"))
    h = h.previousElementSibling;
  return boxHeading(list, h);
}
/** Most words in a box's opening heading brought back with its text (boxHeading). */
const BOX_HEAD_WORDS = 6;

/**
 * Puts back the heading of a box whose first paragraph `node` (a copy put back in the article)
 * is, unless the article already holds a heading of that text. The heading is marked minor
 * (`data-h2e-minor`): it labels the box, the contents list keeps to the text's own sections.
 */
function restoreBoxHeading(article: Element, b: { head?: Element }, node: Element): void {
  if (!b.head) return;
  const key = (e: Element) => textOf(e).replace(/\s+/g, " ").trim();
  const t = key(b.head);
  if (all(article, "h1, h2, h3, h4, h5, h6").some((h) => key(h) === t)) return;
  const h = article.ownerDocument.importNode(b.head, true) as Element;
  h.setAttribute("data-h2e-minor", "1");
  node.before(h);
}

function boxKind(e: Element | null | undefined): string {
  return e ? `${tag(e)}.${(e.getAttribute("class") ?? "").trim().split(/\s+/)[0]}` : "";
}

/**
 * A summary of the story in points, set between the headline and the text (often folded in a
 * `details` box): the paragraphs `before` (those under the headline that Readability left out)
 * that are the items of one list, one paragraph to an item, every item of it, one after the
 * other. Two or more items of SUMMARY_ITEM_WORDS words or more, TEXT_LIST_WORDS in all, under
 * 30% links, not in the page's navigation, footer, a sidebar, a form or a figure.
 */
function leadSummary(before: Block[]): Block[] {
  for (const [k, b] of before.entries()) {
    const item = b.kind === "p" ? b.item : undefined;
    if (!item || item.out || item.items < 2) continue;
    const run = before.slice(k, k + item.items);
    const lis = new Set(run.map((r) => r.item?.li));
    if (
      run.length !== item.items ||
      lis.size !== item.items ||
      !run.every(
        (r, j) =>
          r.kind === "p" &&
          r.item?.list === item.list &&
          (j === 0 || r.i === (run[j - 1]?.i ?? -2) + 1),
      )
    )
      continue;
    const text = run.map((r) => r.text).join(" ");
    if (run.some((r) => countWords(r.text) < SUMMARY_ITEM_WORDS)) continue;
    if (countWords(text) < TEXT_LIST_WORDS) continue;
    const links = run.reduce((n, r) => n + linkedLength(r.clone), 0);
    if (links < 0.3 * text.length) return run;
  }
  return [];
}

/** The list item a paragraph is in, before Readability (Block.item). */
function listItem(el: Element): Block["item"] {
  const li = el.closest("li");
  const list = li?.parentElement;
  if (!li || !list || !/^(ul|ol)$/.test(tag(list))) return undefined;
  return {
    li,
    list,
    items: list.childElementCount,
    out: !!list.closest("nav, footer, aside, form, figure"),
  };
}
/** Fewest words in each point of a lead summary (leadSummary). */
const SUMMARY_ITEM_WORDS = 6;

/** A line under the headline (standfirsts). */
interface Deck {
  el: Element;
  /** Its place among the page's blocks, just after the block before it. */
  i: number;
  text: string;
  clone: Element;
  /** The heading that opens its box ("Abstract"), a copy. */
  head?: Element;
  /** The page's own description opens with the same words. */
  said: boolean;
  /** The page's blocks, from the headline on, and how many of them come before it. */
  seq: Element[];
  before: number;
}
/** Blocks that hold others: an element with one of these inside is not a line of text itself. */
const HOLDS_BLOCKS =
  "p, div, section, article, header, ul, ol, dl, table, figure, blockquote, pre, h1, h2, h3, h4, h5, h6, form, button, input, img, video, audio, iframe";
/** A class part that names a standfirst (standfirsts). */
const DECK_NAME =
  /(^|[^a-z])(dek|standfirst|strapline|sub-?(title|head|heading|headline|deck)|chapo|entradilla|bajada|sottotitolo|abstract)([^a-z]|$)/i;
/** Marks a standfirst put back (putDeck), for the rules after it. */
const DECK_MARK = "data-h2e-deck";
/** The writer's name inside a standfirst, which the header says. */
const DECK_BYLINE = '[class*="byline" i], [class*="author" i], [rel~="author"]';
/** A class or id part of the site's own motto (standfirsts). */
const MOTTO = /tag-?line|slogan|site-?(desc|title|name)|branding|logo/i;
/** A line of facts about the story: its day, its length, the parts of a byline set by bars. */
const DECK_FACTS =
  /\b(19|20)\d\d\b.*\||\|.*\b(19|20)\d\d\b|\b[\d,.]+ (words|min(ute)?s?)\b|\bmin(ute)?s? read\b/i;
/** Letters of a line and of the page's description that must be the same (standfirsts). */
const DECK_LETTERS = 20;
/** Letters compared when both are longer. */
const DECK_KEY = 40;
/** Fewest words of a standfirst known by its class, or by a description that says more. */
const DECK_WORDS = 6;

/**
 * The standfirst under the headline, wherever the page sets it (W-1950): a plain box, a small
 * heading, a paragraph after the byline, with or without a full stop. Known by the page itself:
 * its own description or second headline opens with the same words, or the box is named a
 * standfirst (then it is DECK_WORDS words or more, and no line of facts). After the headline
 * (restoreLead takes those before the text), not a link, a pitch, a line that leads into a list
 * or the site's motto, nor in a sidebar, the navigation, a form or a figure. Read before the
 * clean-up, which can drop the whole header they sit in.
 */
function standfirsts(
  doc: Document,
  titles: string[],
  descriptions: Array<[string, unknown]>,
): Deck[] {
  const heads = titles.map(lettersOf).filter(Boolean);
  const told = descriptions
    .map(([d]) => lettersOf(String(d)))
    .filter((d) => d.length >= DECK_LETTERS);
  const out: Deck[] = [];
  let seq: Element[] | undefined;
  for (const el of all(doc, "p, h1, h2, h3, h4, h5, h6, div, span, section, header, figure, dd")) {
    const t = tag(el);
    if (!seq && (t === "h1" || t === "h2")) {
      // The page's headline: what comes before it is not under it.
      const k = slotKey(el);
      if (k && heads.some((h) => h.startsWith(k) || k.startsWith(h))) {
        seq = [el];
        continue;
      }
    }
    if (!seq) continue;
    const before = seq.length;
    if (/^(p|h1|h2|dd|figure)$/.test(t)) seq.push(el);
    if (t === "figure" || t === "dd" || t === "h1" || el.querySelector(HOLDS_BLOCKS)) continue;
    if (t === "span" && el.parentElement?.closest("p, h1, h2, h3, h4, h5, h6, li, span")) continue;
    const text = spoken(el);
    const key = lettersOf(text);
    if (key.length < DECK_LETTERS || /[:：]$/.test(text)) continue;
    // (The first name in the description, on its own in some box, is not the description.)
    const said = told.some(
      (d) =>
        key.startsWith(d.slice(0, DECK_KEY)) ||
        (d.startsWith(key.slice(0, DECK_KEY)) && (key.length >= DECK_KEY || d === key)),
    );
    const named = [el, el.parentElement].find((e) =>
      DECK_NAME.test(e?.getAttribute("class") ?? ""),
    );
    if (!said) {
      if (!named || countWords(text) < DECK_WORDS || DECK_FACTS.test(text)) continue;
      // (A box of the same name with other words: the cards of other stories.)
      const kind = boxKind(named);
      if (all(doc, tag(named)).some((e) => boxKind(e) === kind && lettersOf(spoken(e)) !== key))
        continue;
    }
    if (out.some((d) => lettersOf(d.text) === key)) continue;
    if (heads.some((h) => h.startsWith(key) || key.startsWith(h))) continue;
    if (linkedLength(el) >= 0.3 * text.length || BOX_PITCH.test(text)) continue;
    if (el.closest(`${STRAY_BOXES}, a, li`) || motto(el)) continue;
    const clone = el.cloneNode(true) as Element;
    for (const by of all(clone, DECK_BYLINE)) by.remove();
    const parent = el.parentElement;
    const head =
      boxHeading(el) ?? (parent?.childElementCount === 1 ? boxHeading(parent) : undefined);
    // (A fold's own buttons are no heading.)
    const fold = !!head && /\b(read|show|see|view) (more|less)\b/i.test(textOf(head));
    out.push({ el, i: 0, text, clone, head: fold ? undefined : head, said, seq, before });
  }
  return out;
}
/** Puts a standfirst into the article, as a paragraph, with the heading of its box. */
function putDeck(at: Element, d: Deck, anchor: Node | null): void {
  const p = at.ownerDocument.createElement("p");
  p.setAttribute("class", "lede");
  p.setAttribute(DECK_MARK, "");
  p.append(...Array.from(at.ownerDocument.importNode(d.clone, true).childNodes));
  at.insertBefore(p, anchor);
  restoreBoxHeading(at, d, p);
}
const lettersOf = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** The article has it: its words before the clean-up, or after it (a hidden "Permalink"). */
const deckIn = (d: Deck, letters: string) =>
  [lettersOf(d.text), slotKey(d.el)].some((t) => t !== "" && letters.includes(t));
function motto(el: Element): boolean {
  for (const e of [el, el.parentElement, el.parentElement?.parentElement])
    if (e && MOTTO.test(`${e.getAttribute("class") ?? ""} ${e.id}`)) return true;
  return false;
}

/**
 * What sits between the page's headline and the article's container, which Readability leaves
 * out: a standfirst or summary paragraph right under the <h1>, and a hero figure (the last one
 * before the text, with its caption). Both go back at the top, in page order.
 */
function restoreLead(
  article: Element,
  blocks: Block[],
  loose: Block[],
  decks: Deck[],
  leadSrcs: string[],
): void {
  const long = (b: Block) => b.kind === "p" && b.text.length > 100;
  // Readability may re-parse the page on a retry, so match by text as well as by node.
  const inArticle = new Set(
    all(article, "p, h1, h2").map((e) => textOf(e).replace(/\s+/g, " ").trim()),
  );
  const kept = (b: Block) => article.contains(b.el) || (b.text !== "" && inArticle.has(b.text));
  const letters = slotKey(article);
  const lost = decks.filter((d) => !deckIn(d, letters));
  // (With no such paragraph, a text set in boxes, only what the page itself calls its description
  // comes back: convertPage.)
  const first = blocks.find((b) => long(b) && kept(b));
  if (!first) return;
  const before = blocks.filter((b) => b.i < first.i && !kept(b));
  const h1 = before.findLast((b) => b.kind === "h1");
  // A short standfirst is still one when it is a sentence: LEDE_SENTENCE_WORDS or more words
  // ending in a full stop (a one-line dek, "Some models fare better, but all fail.").
  const sentence = (t: string) =>
    countWords(t) >= LEDE_SENTENCE_WORDS && /[.!?。！？…]["'”’»)]*$/u.test(t);
  // A summary set as a term's description under the headline (Date, Source, Summary): a
  // description of LEDE_DD_WORDS or more words counts as a standfirst.
  // A standfirst set as a heading right under the headline (its "alternative headline"),
  // when it is a sentence.
  const ledeKind = (b: Block) =>
    b.kind === "p" ||
    (b.kind === "dd" && countWords(b.text) >= LEDE_DD_WORDS) ||
    (b.kind === "h2" && !!h1 && blocks[blocks.indexOf(h1) + 1] === b && sentence(b.text));
  const isLede = (b: Block) => {
    if (!h1 || b.i < h1.i || !ledeKind(b)) return false;
    if (b.text.length < 60 && !sentence(b.text)) return false;
    const links = all(b.clone, "a").reduce((n, a) => n + textOf(a).length, 0);
    return links / b.text.length < 0.3;
  };
  // Only paragraphs directly under the headline: the first non-lede paragraph ends the run.
  const ledes: Block[] = [];
  // Nor a line in an author's bio box.
  const aside = (b: Block) =>
    b.el.closest("figure, figcaption, details, aside, nav, footer, form, button") !== null ||
    inBio(b);
  for (const b of before.filter((x) => h1 && x.i > h1.i && ledeKind(x) && !aside(x))) {
    if (!isLede(b)) break;
    ledes.push(b);
  }
  // And a standfirst the run above does not see (standfirsts), unless the text has its words.
  // (Not the first of a run of paragraphs that were all left out: that may be the text's
  // opening, which restoreOpening puts back whole.)
  const opens = (d: Deck) => {
    const [own, next] = blocks.filter((b) => b.kind === "p" && b.i > d.i);
    return own?.el === d.el && !!next && long(next) && !kept(next) && next.box === own.box;
  };
  const back = lost.filter(
    (d) =>
      d.i < first.i &&
      !opens(d) &&
      !ledes.some((x) => x.el.contains(d.el) || d.el.contains(x.el) || x.text === d.text),
  );
  // (A caption's paragraph is not the text: the hero's own caption comes after it.)
  const prevPara = before.findLast(
    (b) =>
      long(b) &&
      ![...ledes, ...back].some((l) => l.el === b.el || l.text === b.text) &&
      !b.el.closest("figure") &&
      !inBio(b),
  );
  // (With a standfirst put back, not a picture above the headline.)
  const above = prevPara?.i ?? (back.length ? (h1?.i ?? back[0]?.i ?? -1) : -1);
  const srcs = new Set(all(article, "img").map((i) => i.getAttribute("src")));
  const stems = new Set(
    all(article, "img")
      .map((i) => pictureStem(i.getAttribute("src") ?? ""))
      .filter(Boolean),
  );
  const fresh = (b: Block) =>
    !!b.src &&
    !srcs.has(b.src) &&
    !GENERIC_IMAGE.test(b.src) &&
    !stems.has(pictureStem(b.src) ?? "\u0000");
  // (Not a gallery's thumbnail, pictureGalleries: the hero is the picture they follow.)
  let hero = before.findLast(
    (b) =>
      b.kind === "figure" && b.src && b.i > above && fresh(b) && !b.el.hasAttribute(GALLERY_MARK),
  );
  // Else the picture set beside the headline: the page's hero, often in a plain box
  // rather than a figure, or above a note ("co-published with …") that ends the run above.
  // (Not the page's lead image itself: that one is put first later, with its caption.)
  const bare = (u: string) => u.replace(/[?#].*$/, "");
  const notLead = (b: Block) =>
    leadSrcs.every((l) => {
      const stem = pictureStem(l);
      return bare(b.src) !== bare(l) && (!stem || pictureStem(b.src) !== stem);
    });
  const near =
    hero || !h1
      ? undefined
      : headlinePicture(h1, before, loose, first, ledes, fresh, (b) => !notLead(b));
  const headline = near && notLead(near) ? near : undefined;
  hero ??= headline;
  const summary = h1 ? leadSummary(before.filter((b) => b.i > h1.i)) : [];
  // A hero that is one slide of a carousel above the text: the carousel's other slides the
  // text does not show come back with it, in order.
  const slides =
    hero && hero !== headline
      ? slideRun(hero, before).filter(
          (b) => b.i > (prevPara?.i ?? -1) && fresh(b) && !b.el.hasAttribute(GALLERY_MARK),
        )
      : [];
  const heroes = slides.length > 1 ? slides : hero ? [hero] : [];
  const add: Array<Block | Deck> = [...ledes, ...back, ...heroes, ...summary.slice(0, 1)];
  add.sort((a, b) => a.i - b.i);
  if (!add.length) return;
  const at =
    article.childElementCount === 1 && article.firstElementChild?.firstElementChild
      ? article.firstElementChild
      : article;
  const anchor = at.firstChild;
  for (const b of add) {
    if ("said" in b) {
      putDeck(at, b, anchor);
      continue;
    }
    if (b === summary[0]) {
      // The summary's points, as the list they were.
      const doc = article.ownerDocument;
      const list = doc.createElement(b.item ? tag(b.item.list) : "ul");
      for (const s of summary) {
        const li = doc.createElement("li");
        li.appendChild(doc.importNode(s.clone, true));
        list.appendChild(li);
      }
      at.insertBefore(list, anchor);
      continue;
    }
    let node = article.ownerDocument.importNode(b.clone, true) as Element;
    if (b === headline) {
      // Marked as the lead: dropped, not linked, when it is small or cannot be fetched.
      if (b.kind === "img") {
        const fig = article.ownerDocument.createElement("figure");
        fig.appendChild(node);
        // The caption set beside it on the page (W-2071).
        if (b.caption) {
          const line = article.ownerDocument.createElement("figcaption");
          line.textContent = b.caption;
          fig.appendChild(line);
        }
        node = fig;
      }
      for (const img of all(node, "img")) img.setAttribute("data-h2e-lead", "");
    }
    if (b.kind === "dd" || b.kind === "h2") {
      const p = article.ownerDocument.createElement("p");
      while (node.firstChild) p.appendChild(node.firstChild);
      node = p;
    }
    if (b.kind !== "figure" && b.kind !== "img") node.setAttribute("class", "lede");
    at.insertBefore(node, anchor);
    if (b.kind === "p") {
      const deck = lost.find((d) => d.text === b.text);
      restoreBoxHeading(article, deck?.head ? deck : b, node);
    }
  }
}

/**
 * The figures of the carousel a figure is a slide of: boxes side by side of one kind (the same
 * tag and class), SLIDE_RUN or more, each holding one picture and no heading or linked words
 * (a row of cards for other pages is not one). The figure is its slide's, or the slide itself.
 */
function slideRun(hero: Block, before: Block[]): Block[] {
  const kind = (e: Element) => `${tag(e)}.${(e.getAttribute("class") ?? "").trim()}`;
  const slide = (e: Element) =>
    all(e, "img").length === 1 &&
    !e.querySelector("h1, h2, h3, h4, h5, h6") &&
    all(e, "a").every((a) => !/[\p{L}\p{N}]/u.test(textOf(a)));
  let box: Element = hero.el;
  for (let up = 0; up < 3 && box.parentElement; up++) {
    const k = kind(box);
    const row = [...box.parentElement.children].filter((e) => kind(e) === k);
    if (row.length >= SLIDE_RUN && row.every(slide))
      return before.filter((b) => b.kind === "figure" && row.some((e) => e.contains(b.el)));
    box = box.parentElement;
  }
  return [];
}
/** Fewest slides side by side that make a carousel (slideRun). */
const SLIDE_RUN = 3;

/**
 * The picture set beside the page's headline, when Readability left it out: the
 * nearest figure, or picture outside a figure (`loose`), after the `<h1>`, else the nearest
 * before it, with no paragraph of prose (other than the standfirst, `ledes`) and no section
 * heading between it and the headline, before the text's first paragraph. Not in a link (a
 * card), the page's navigation, a sidebar, footer or form, or an author's bio.
 */
function headlinePicture(
  h1: Block,
  before: Block[],
  loose: Block[],
  first: Block,
  ledes: Block[],
  fresh: (b: Block) => boolean,
  isLead: (b: Block) => boolean,
): Block | undefined {
  const ok = (b: Block) =>
    fresh(b) &&
    !b.side &&
    !b.el.closest(`a[href], [role=banner], [${GALLERY_MARK}]`) &&
    !inBio(b) &&
    !markPicture(b);
  const pics = [
    ...before.filter((b) => b.kind === "figure"),
    ...loose.filter((b) => b.i < first.i),
  ].filter(ok);
  const clear = (b: Block) => {
    const [lo, hi] = b.i < h1.i ? [b.i, h1.i] : [h1.i, b.i];
    return !before.some(
      (x) =>
        x.i > lo &&
        x.i < hi &&
        (x.kind === "h2" ||
          (x.kind === "p" && x.text.length > 100 && !ledes.includes(x) && !x.el.closest("figure"))),
    );
  };
  const after = pics.filter((b) => b.i > h1.i).sort((a, b) => a.i - b.i)[0];
  if (after && clear(after)) return after;
  // Pictures outside figures that follow one another share a place. The one the page names as
  // its own wins there (a strip of other stories' thumbnails can stand before it).
  const above = pics
    .filter((b) => b.i < h1.i)
    .sort((a, b) => b.i - a.i || Number(isLead(b)) - Number(isLead(a)))[0];
  return above && clear(above) ? above : undefined;
}

/**
 * An icon, a logo or a counter rather than a photo: a drawing file (SVG), a picture declared
 * under 100 px a side, one named as an icon, logo or avatar, or one with a query and no file
 * name (a tracking counter).
 */
function markPicture(b: Block): boolean {
  const img = tag(b.el) === "img" ? b.el : b.el.querySelector("img[src]");
  if (!img) return true;
  if (/\.svg(?:[?#]|$)/i.test(b.src)) return true;
  if (
    /(^|[-_\s/.])(icons?|logos?|avatars?|sprite)([-_\s/.]|$)/i.test(
      `${img.getAttribute("class") ?? ""} ${b.src}`,
    )
  )
    return true;
  const w = Number.parseInt(img.getAttribute("width") ?? "", 10);
  const h = Number.parseInt(img.getAttribute("height") ?? "", 10);
  if ((w > 0 && w < 100) || (h > 0 && h < 100)) return true;
  return /^[a-z]+:\/\/[^/]+\/[^/.]{0,3}\?/i.test(b.src);
}

/** A picture file's name without its extension and size suffix, to know a copy at another size. */
function pictureStem(url: string): string | undefined {
  url = pictureSource(url);
  const path = url.replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/[?#].*$/, "");
  let last = (path.split("/").filter(Boolean).pop() ?? "").toLowerCase();
  try {
    last = decodeURIComponent(last);
  } catch {}
  last = last
    .replace(/(\.(jpe?g|png|gif|webp|avif|svg))+$/g, "")
    .replace(/[-_]\d{2,5}x\d{2,5}$/, "")
    .replace(/@\dx$/, "")
    .replace(/-(scaled|large|medium|thumb)$/, "");
  return last.length >= 6 ? last : undefined;
}

/**
 * The address of the picture itself: a resizing proxy names its source in a query parameter
 * ("…/crop/1200x800/resize/440/?url=https%3A…"), the same for every crop; any other address
 * without its query.
 */
function pictureSource(url: string): string {
  const inner = /[?&](?:url|src|image)=(https?(?::|%3A)[^&#]+)/i.exec(url)?.[1];
  if (inner) {
    try {
      return decodeURIComponent(inner).replace(/[?#].*$/, "");
    } catch {}
  }
  return url.replace(/[?#].*$/, "");
}

/**
 * Pictures in the run of the text that Readability left out. It drops a picture's wrapper by
 * its class name ("media", "image-container") or never takes it in when the wrapper sits beside
 * the paragraphs' own, and the caption goes with it. A figure with a picture that sat between
 * two paragraphs next to each other in the page, both kept, goes back between them.
 */
function restoreFigures(article: Element, blocks: Block[]): void {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const paraEls = all(article, "p");
  const inArticle = new Map(paraEls.map((p) => [norm(textOf(p)), p] as const));
  const nodeOf = (b: Block) =>
    article.contains(b.el) ? b.el : b.text ? inArticle.get(b.text) : undefined;
  const srcs = new Set(all(article, "img").map((i) => i.getAttribute("src")));
  const text = norm(textOf(article));
  const lines = new Set(
    all(article, "p, div, figcaption, li, td, h1, h2, h3, h4, h5, h6").map((e) => norm(textOf(e))),
  );
  // The page's paragraphs, not a caption's, nor a sidebar's set between the text's boxes (a
  // newsletter box's line before a full-width picture).
  const paras = blocks.filter(
    (b) => b.kind === "p" && b.text && !b.side && !b.el.closest("figure"),
  );
  // The closing pictures put back after the last kept paragraph, the latest one last.
  const closing = new Map<Block, Element>();
  for (const f of blocks) {
    if (f.kind !== "figure" || !f.src || f.el.parentElement?.closest("figure")) continue;
    if (article.contains(f.el) || srcs.has(f.src) || GENERIC_IMAGE.test(f.src)) continue;
    // A card (the figure inside a link, or a caption that is mostly links), or a caption
    // already in the text.
    if (f.el.closest("a[href]")) continue;
    // A gallery's thumbnail (pictureGalleries) is known by its picture: its caption may name
    // something the text names too.
    const gallery = f.el.hasAttribute(GALLERY_MARK);
    if (f.text && !gallery) {
      if (linkedLength(f.clone) > 0.5 * f.text.length && !opensItself(f.clone)) continue;
      // A caption of a few words (a speaker's name) may stand in a sentence of the text: it is
      // there already only as a line of its own.
      const short = countWords(f.text) < SHORT_CAPTION && !/[.!?。！？]$/u.test(f.text);
      if (short ? lines.has(f.text) : text.includes(f.text)) continue;
    }
    // A gallery of buttons may stand below the page's facts, which are no part of the article.
    const opens = f.el.getAttribute(GALLERY_MARK) === "opens";
    const prev = paras.findLast((p) => p.i < f.i && (!opens || !!nodeOf(p)));
    const next = paras.find((p) => p.i > f.i);
    const after = prev && nodeOf(prev);
    const anchor = next && nodeOf(next);
    // A gallery between the headline and the text's first paragraph (a lead photo's further
    // shots) goes before that paragraph.
    const headed = blocks.some((b) => b.kind === "h1" && b.i < f.i);
    if (gallery && !prev && headed && anchor?.parentNode) {
      const node = article.ownerDocument.importNode(f.clone, true) as Element;
      anchor.parentNode.insertBefore(node, anchor);
      restoreBoxHeading(article, f, node);
      srcs.add(f.src);
      continue;
    }
    if (!prev || !after) continue;
    if (anchor?.parentNode) {
      let at: Element = anchor;
      if (gallery) {
        // Before the headings of the sections that follow it in the page, not under them.
        const lead = anchor;
        // The block just before the paragraph, in the article's order: a section's heading?
        const order = all(article, "h1, h2, h3, h4, h5, h6, p, figure, li, table, pre");
        const sectionHead = order[order.indexOf(lead) - 1];
        const headBlock =
          sectionHead &&
          /^h[1-6]$/.test(tag(sectionHead)) &&
          blocks.find(
            (x) =>
              x.el === sectionHead ||
              (x.kind === tag(sectionHead) && x.text === norm(textOf(sectionHead))),
          );
        if (sectionHead && headBlock && headBlock.i > f.i) {
          at = sectionHead;
          while (
            at.parentElement &&
            at.parentElement !== article &&
            !at.parentElement.contains(lead)
          )
            at = at.parentElement;
        }
        // The gallery's own section heading ("Images") when it went with it.
        const head = blocks.findLast((b) => b.i < f.i);
        if (
          f.el.parentElement?.firstElementChild === f.el &&
          head?.kind === "h2" &&
          head.text &&
          !all(article, "h1, h2, h3, h4, h5, h6").some((h) => norm(textOf(h)) === head.text)
        )
          at.parentNode?.insertBefore(article.ownerDocument.importNode(head.clone, true), at);
      }
      const node = article.ownerDocument.importNode(f.clone, true) as Element;
      at.parentNode?.insertBefore(node, at);
      // A gallery's own title, from its box (galleryHeading).
      if (gallery) restoreBoxHeading(article, f, node);
      srcs.add(f.src);
      continue;
    }
    // A closing picture: after the last kept paragraph, in the same kind of box as it (a
    // teaser for the next story sits in a box of its own kind and stays out).
    if (paras.some((p) => p.i > prev.i && nodeOf(p)) || (f.box !== prev.box && !opens)) continue;
    const node = article.ownerDocument.importNode(f.clone, true) as Element;
    (closing.get(prev) ?? after).after(node);
    closing.set(prev, node);
    srcs.add(f.src);
  }
}

/** A picture outside a figure that stands alone between two paragraphs (picturesAlone). */
interface AlonePicture {
  fig: Element;
  src: string;
  prev: Block;
  next: Block;
  /** A heading stands between the picture and the next paragraph. */
  headed: boolean;
}
/**
 * Pictures outside figures that stand alone between two paragraphs of the text: no words in
 * their boxes, up to the box that holds both paragraphs. Not a mark (markPicture), nor one in a
 * sidebar, in a line of text, or in a link other than to its own file or page.
 */
function picturesAlone(doc: Document, loose: Block[], blocks: Block[]): AlonePicture[] {
  const paras = blocks.filter((b) => b.kind === "p" && b.text && !b.el.closest("figure"));
  const heads = all(doc, "h2, h3, h4, h5, h6");
  const out: AlonePicture[] = [];
  for (const b of loose) {
    if (!b.src || b.side || GENERIC_IMAGE.test(b.src) || markPicture(b)) continue;
    const next = paras.find((p) => p.i > b.i);
    const prev = next && paras[paras.indexOf(next) - 1];
    if (!prev || prev.side || next.side) continue;
    let box = b.el;
    while (box.parentElement && !textBeside(box.parentElement, box)) box = box.parentElement;
    const flow = box.parentElement;
    if (!flow?.contains(prev.el) || !flow.contains(next.el)) continue;
    if (box.contains(prev.el) || box.contains(next.el)) continue;
    const link = b.el.closest("a[href]");
    if (link && !opensPicture(link, b.el)) continue;
    const fig = doc.createElement("figure");
    fig.append(b.clone);
    const headed = heads.some((h) => startsBefore(b.el, h) && startsBefore(h, next.el));
    out.push({ fig, src: b.src, prev, next, headed });
  }
  return out;
}

/** A link to its picture's own file or page, not to another story. */
function opensPicture(link: Element, img: Element): boolean {
  const file = /\.(gif|jpe?g|png|webp|avif|svg)([?#]|$)/i.test(link.getAttribute("href") ?? "");
  return file || img.hasAttribute(PICTURE_PAGE_MARK);
}

/**
 * Pictures alone between two paragraphs of the text (picturesAlone) that Readability left out
 * (it drops a box by its name, "media", and passes over a box with no words beside the text's
 * own) go back between them, when it kept both.
 */
function restorePictures(article: Element, alone: AlonePicture[]): void {
  if (!alone.length) return;
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const said = new Map(all(article, "p").map((p) => [norm(textOf(p)), p] as const));
  const nodeOf = (b: Block) => (article.contains(b.el) ? b.el : said.get(b.text));
  const shown = all(article, "img").map((i) => i.getAttribute("src") ?? "");
  const srcs = new Set(shown);
  const stems = new Set(shown.map(pictureStem).filter(Boolean));
  for (const p of alone) {
    if (srcs.has(p.src) || stems.has(pictureStem(p.src) ?? "\u0000")) continue;
    const next = nodeOf(p.next);
    if (!next || !nodeOf(p.prev)) continue;
    let at = next;
    // Before the headings that follow it in the page, not under them.
    if (p.headed) {
      const order = all(article, "h1, h2, h3, h4, h5, h6, p, figure, li, table, pre");
      for (let k = order.indexOf(next) - 1; /^h[1-6]$/.test(tag(order[k] ?? next)); k--)
        at = order[k] as Element;
    }
    at.parentNode?.insertBefore(article.ownerDocument.importNode(p.fig, true), at);
    srcs.add(p.src);
  }
}

/** Fewest words of a caption that is looked up inside the text's sentences (restoreFigures). */
const SHORT_CAPTION = 8;
/**
 * A figure whose one link goes round its picture and its caption, to that picture's own page or
 * file (largerCopies): not a card for another story.
 */
function opensItself(fig: Element): boolean {
  const [link, more] = all(fig, "a[href]");
  const img = link?.querySelector("img");
  return !more && !!link && !!img && opensPicture(link, img);
}

/** Fewest words of prose that sections must lack to be put back (restoreSections). */
const SECTION_LOST = 100;
/** Fewest words of a line that counts as prose there. */
const SECTION_LINE = 8;
/** Least share of a section's prose, or of the article's, that makes it kept (or in the row). */
const SECTION_KEPT = 0.5;

/**
 * Whole sections that Readability left out beside kept ones (W-1951): a manual page cut into a
 * row of boxes of one kind, each opened by its own heading, of which it takes one, or only a
 * large table in one. When half or more of the article comes from such a row, and sections of
 * the row it lacks hold SECTION_LOST words of prose or more, the row stands in for the article:
 * its sections in page order, and beside them only what the article already had. Not a section of
 * links, a pitch, or one in a sidebar, footer or form. `page` is the cleaned page.
 */
function restoreSections(article: Element, page: Document): void {
  const norm = (s: string) => s.replace(/\s+/g, "");
  const rows = new Map<Element, Set<Element>>();
  for (const h of all(page, "h2, h3, h4")) {
    let e: Element = h;
    while (e.parentElement?.firstElementChild === e) {
      e = e.parentElement;
      const up = e.parentElement;
      if (!up || !/^(div|section)$/.test(tag(e))) continue;
      const kind = boxKind(e);
      if (Array.from(up.children).filter((c) => boxKind(c) === kind).length < 2) continue;
      rows.set(up, (rows.get(up) ?? new Set()).add(e));
    }
  }
  let have: string | undefined;
  let runs = new Map<string, number>();
  // (A line that the article holds cut in two, or without the caption in it, is there too.)
  const there = (t: string, words: string) => {
    if (have?.includes(t)) return true;
    const mine = [...fourGrams(words).keys()];
    return mine.length > 0 && mine.filter((g) => runs.has(g)).length >= 0.5 * mine.length;
  };
  for (const [box, sections] of rows) {
    if (sections.size < 2 || box.closest(STRAY_BOXES)) continue;
    if (have === undefined) {
      have = norm(textOf(article));
      runs = fourGrams(textOf(article).replace(/\s+/g, " ").trim());
    }
    const text = have;
    const lines = (root: Element) =>
      all(root, "p, li, dd, pre, td")
        // (In page order: one that holds another is followed by it.)
        .filter((e, i, found) => !found[i + 1] || !e.contains(found[i + 1] as Element))
        .map((e) => {
          const t = textOf(e).replace(/\s+/g, " ").trim();
          return [norm(t), countWords(t), t] as const;
        })
        .filter(([, n]) => n >= SECTION_LINE);
    let kept = 0;
    let lost = 0;
    const bad = new Set<Element>();
    for (const sec of sections) {
      const said = lines(sec);
      const words = said.reduce((n, [, w]) => n + w, 0);
      const got = said.reduce((n, [t, w, line]) => n + (there(t, line) ? w : 0), 0);
      kept += got;
      if (words && got >= SECTION_KEPT * words) continue;
      const t = textOf(sec).trim();
      if (linkedLength(sec) >= 0.3 * t.length || BOX_PITCH.test(t.slice(0, 200))) {
        if (!got) bad.add(sec);
      } else lost += words - got;
    }
    const mine = lines(article);
    const total = mine.reduce((n, [, w]) => n + w, 0);
    if (lost < SECTION_LOST || kept < SECTION_KEPT * total) continue;
    const at = article.querySelector("#readability-page-1") ?? article;
    const parts = Array.from(box.children).filter((c) => {
      if (sections.has(c)) return !bad.has(c);
      const t = norm(textOf(c));
      if (t && text.includes(t)) return true;
      // The page's own words before and between its sections.
      return (
        (lines(c).length > 0 || (tag(c) === "p" && t !== "")) &&
        !c.matches(STRAY_BOXES) &&
        linkedLength(c) < 0.3 * textOf(c).length &&
        !BOX_PITCH.test(textOf(c))
      );
    });
    // Nothing that the article has may go missing.
    const now = parts.map((c) => norm(textOf(c))).join("\n");
    if (mine.some(([t]) => !now.includes(t))) continue;
    at.replaceChildren(...parts.map((c) => article.ownerDocument.importNode(c, true)));
    return;
  }
}

/**
 * Paragraphs of the text that Readability left out among kept ones: a body cut into many small
 * boxes of a paragraph or two, of which it keeps the larger ones. A paragraph of prose (15 or more
 * words, under 30% links) that sits in the same kind of container as a kept paragraph next to it
 * in the page (the tag and first class of its parent and grandparent) goes back after the kept
 * paragraph before it: when that one shares its container kind, or when the kept paragraph after
 * it does. After the last kept paragraph only the paragraphs that follow it straight on, in its
 * kind of container, are taken (further on is what Readability judged not the text). Not taken: a pitch, a paragraph in a link, figure, aside, nav, footer, header,
 * form, button, details or table cell (a cell's text out of its table loses its row), a hidden
 * one, or one that repeats the text (a pull quote: half or more of its runs of four words are in
 * the article).
 */
function restoreProse(article: Element, blocks: Block[], decks: Deck[]): void {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // (A standfirst put back stands for its own element only: the page's cards of stories may say
  // it again, and their neighbours are other stories.)
  const inArticle = new Map(
    all(article, `p:not([${DECK_MARK}])`).map((p) => [norm(textOf(p)), p] as const),
  );
  const deckAt = new Map(
    decks.flatMap((d) => {
      const p = all(article, `p[${DECK_MARK}]`).find((x) => textOf(x) === textOf(d.clone));
      return p ? [[d.el, p] as const] : [];
    }),
  );
  const back = new Map<Block, Element>();
  const paras = blocks.filter((b) => b.kind === "p" && b.text && !b.el.closest("figure"));
  const nodeOf = (b: Block) =>
    article.contains(b.el)
      ? b.el
      : (back.get(b) ?? deckAt.get(b.el) ?? (b.text ? inArticle.get(b.text) : undefined));
  // A paragraph the page repeats (two embeds' "Video (youtube.com)" lines) is not taken for the
  // last kept one by its text: the kept one may be the other.
  const seen = new Map<string, number>();
  for (const b of paras) seen.set(b.text, (seen.get(b.text) ?? 0) + 1);
  const text = norm(textOf(article));
  const page = fourGrams(text);
  const stray = (b: Block) => {
    if (countWords(b.text) < 15 || linkedLength(b.clone) >= 0.3 * b.text.length) return false;
    if (BOX_PITCH.test(b.text) || text.includes(b.text)) return false;
    if (b.el.closest(STRAY_NOT_TEXT) || inBio(b)) return false;
    const mine = fourGrams(b.text);
    let repeated = 0;
    let runs = 0;
    for (const [g, n] of mine) {
      runs += n;
      if (page.has(g)) repeated += n;
    }
    return !(runs && repeated * 2 >= runs);
  };
  // The last paragraph Readability kept, and a closing box right after its box (closingBox):
  // that box's paragraphs go back, whatever sits between them inside it (an embed's line).
  const last = paras.findLastIndex(
    (x) => article.contains(x.el) || (seen.get(x.text) === 1 && nodeOf(x)),
  );
  const closing = (k: number) => {
    const lastKept = paras[last];
    const b = paras[k];
    if (!lastKept || !b || k <= last || !closingBox(lastKept, b, paras)) return false;
    const box = b.up;
    return !!box && paras.slice(last + 1, k).every((x) => x.up === box || box.contains(x.el));
  };
  const headed = new Set<Element>();
  for (const [k, b] of paras.entries()) {
    if (nodeOf(b) || !stray(b)) continue;
    const prev = paras.slice(0, k).findLast((x) => nodeOf(x));
    const next = paras.slice(k + 1).find((x) => nodeOf(x));
    const at = prev && nodeOf(prev);
    if (!prev || !at) continue;
    if (next) {
      if (prev.box !== b.box && next.box !== b.box) continue;
    } else if (!(paras[k - 1] === prev && prev.box === b.box) && !closing(k)) {
      // Past the last kept paragraph, only the paragraphs right after it in its kind of box
      // (an article's last lines), or in a box of prose set right after its box (a
      // newsletter's closing box of another colour): further on is what Readability judged
      // not the text.
      continue;
    }
    // Never inside a list, table or quote: after it.
    const box = at.parentElement?.closest("ul, ol, dl, table, blockquote");
    const anchor = box && article.contains(box) ? box : at;
    const node = article.ownerDocument.importNode(b.clone, true) as Element;
    anchor.after(node);
    back.set(b, node);
    // A closing box's own heading, set before its first paragraph, comes back with it.
    const head = b.up?.firstElementChild;
    if (
      head &&
      /^h[2-6]$/.test(tag(head)) &&
      !headed.has(b.up as Element) &&
      closing(k) &&
      countWords(textOf(head)) <= 12
    ) {
      node.before(article.ownerDocument.importNode(head, true));
      headed.add(b.up as Element);
    }
    // Else the heading that opens its box, right before it ("In short" over a summary).
    restoreBoxHeading(article, b, node);
  }
}

interface TextList {
  el: Element;
  clone: Element;
  /** The paragraphs right before and after it in the page, and their text. */
  prev: Element;
  next: Element;
  prevText: string;
  nextText: string;
}

/** Fewest words in a list of the text's prose put back by restoreLists. */
const TEXT_LIST_WORDS = 30;

/**
 * Lists set between two paragraphs of the text, as the page has them before Readability: a
 * list of points written as prose (TEXT_LIST_WORDS or more words, under 30% links), not
 * inside another list, a recipe or the page's furniture.
 */
function textLists(doc: Document): TextList[] {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const out: TextList[] = [];
  for (const el of all(doc, "ul, ol")) {
    if (
      el.parentElement?.closest(
        "ul, ol, nav, header, footer, aside, form, table, [data-h2e-recipe-box]",
      )
    )
      continue;
    if (el.hasAttribute("data-h2e-recipe")) continue;
    const prev = el.previousElementSibling;
    const next = el.nextElementSibling;
    if (!prev || !next || tag(prev) !== "p" || tag(next) !== "p") continue;
    const text = norm(textOf(el));
    if (countWords(text) < TEXT_LIST_WORDS || linkDensity(el) >= 0.3) continue;
    const prevText = norm(textOf(prev));
    const nextText = norm(textOf(next));
    if (!prevText || !nextText) continue;
    out.push({ el, clone: el.cloneNode(true) as Element, prev, next, prevText, nextText });
  }
  return out;
}

/**
 * A list of the text's prose that Readability left out while it kept the paragraphs on both
 * sides of it (it scores the paragraphs one by one and takes a list beside them only on a
 * score of its own): it goes back between them. Only when none of its items is in the article
 * already, and the two paragraphs are still next to each other there.
 */
function restoreLists(article: Element, lists: TextList[]): void {
  if (!lists.length) return;
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const paras = new Map(all(article, "p").map((p) => [norm(textOf(p)), p] as const));
  const text = norm(textOf(article));
  for (const l of lists) {
    if (article.contains(l.el)) continue;
    const items = all(l.clone, "li")
      .map((li) => norm(textOf(li)))
      .filter(Boolean);
    if (!items.length || items.some((t) => text.includes(t))) continue;
    // Readability splits a paragraph at its double line breaks: the one before the list is
    // then the last of those, the one after it the first.
    const prev =
      (article.contains(l.prev) ? l.prev : undefined) ??
      paras.get(l.prevText) ??
      [...paras].find(([t]) => t.length >= 20 && l.prevText.endsWith(t))?.[1];
    const next =
      (article.contains(l.next) ? l.next : undefined) ??
      paras.get(l.nextText) ??
      [...paras].find(([t]) => t.length >= 20 && l.nextText.startsWith(t))?.[1];
    if (!prev || !next) continue;
    // Next to each other, or the last and first of two wrappers Readability made, one after
    // the other.
    let after: Element = prev;
    if (prev.nextElementSibling !== next) {
      const a = prev.parentElement;
      const b = next.parentElement;
      if (!a || !b || a === b || a.nextElementSibling !== b) continue;
      if (a.lastElementChild !== prev || b.firstElementChild !== next) continue;
      after = a;
    }
    after.after(article.ownerDocument.importNode(l.clone, true));
  }
}

/** One box of the text's blocks in a row (textRows): what it is, and a copy of what can go back. */
interface Slot {
  key: string;
  kind: "heading" | "list" | "table" | "p" | "other";
  clone?: Element;
}
/** Characters by which a kept block is known again (restoreRows). */
const SLOT_KEY = 48;
/** Kept blocks of a row that show the row is the article's text (restoreRows). */
const ROW_KEPT = 3;
function outermost(el: Element, name: string): Element | null {
  let found: Element | null = null;
  for (let e = el.closest(name); e; e = e.parentElement?.closest(name) ?? null) found = e;
  return found;
}
const slotKey = (e: Element) =>
  textOf(e)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * The boxes that hold the page's paragraphs, each as the row of its blocks, before Readability
 * (for restoreRows). A block may sit in a wrapper of its own.
 */
function textRows(blocks: Block[]): Slot[][] {
  const boxes = new Set<Element>();
  for (const b of blocks)
    if (b.kind === "p" && !b.side && b.text.length >= SLOT_KEY)
      for (const box of [b.up, b.up2])
        if (box && box.childElementCount >= 2 && !box.closest(NOT_ROWS)) boxes.add(box);
  const rows: Slot[][] = [];
  for (const box of boxes) {
    const row: Slot[] = [];
    for (const el of Array.from(box.children)) {
      const key = slotKey(el);
      if (!key) continue;
      const slot: Slot = { key, kind: "other" };
      // The block itself, out of wrappers that hold nothing else.
      let own = el;
      while (own.childElementCount === 1 && /^(div|section)$/.test(tag(own))) {
        const only = own.firstElementChild as Element;
        if (slotKey(only) !== key) break;
        own = only;
      }
      // (The row's box is in none of these: NOT_ROWS.)
      if (/^(aside|nav|footer|form|header)$/.test(tag(el)) || own.hasAttribute("data-h2e-recipe"))
        row.push(slot);
      else {
        const t = tag(own);
        if (/^h[2-6]$/.test(t)) slot.kind = "heading";
        else if (t === "ul" || t === "ol") slot.kind = "list";
        else if (t === "table") slot.kind = "table";
        else if (t === "p") slot.kind = "p";
        if (slot.kind !== "other" && goesBack(own, slot.kind))
          slot.clone = own.cloneNode(true) as Element;
        row.push(slot);
      }
    }
    if (row.length >= 2) rows.push(row);
  }
  return rows;
}
const NOT_ROWS = "aside, nav, footer, form, header, figure, table, ul, ol, blockquote, details";

/** Words in a paragraph that ask the reader to do something for the site (goesBack). */
const CALL =
  /subscrib|sign(ing)? ?up|log ?in\b|donat|support (us|our)|become a (paid |paying )?(member|supporter)|follow us|share this|abonn|suscr|view (this|it) in (your|a) browser|forwarded (this|to you)/i;

/** A block of a row that is the text's by what it holds, wherever its neighbours are kept. */
function goesBack(el: Element, kind: Slot["kind"]): boolean {
  const text = textOf(el).replace(/\s+/g, " ").trim();
  // (A paragraph is prose: a newsletter's own first lines may say that it is one.)
  if ((kind === "p" ? CALL.test(text) : BOX_PITCH.test(text)) || linkDensity(el) >= 0.3)
    return false;
  if (el.querySelector("form, input, button, iframe")) return false;
  if (kind === "heading") return !!text;
  if (kind === "list") return countWords(text) >= SUMMARY_ITEM_WORDS;
  if (kind === "table")
    return all(el, "tr").filter((tr) => all(tr, "td, th").length >= 2).length >= 2;
  // A paragraph of prose, or the line that leads into a list.
  return countWords(text) >= 15 || (countWords(text) >= 4 && /[:：]$/.test(text));
}

/**
 * Blocks of the text that Readability left out because it kept their neighbours one by one
 * (W-1808): when a box inside the text, or one long paragraph, scores above the box that holds
 * the whole text, it is taken, and of its siblings only paragraphs join it. The headings, the
 * lists, the tables and the lines that lead into them go back to their places between kept
 * blocks of the same row (ROW_KEPT or more of them kept), and a paragraph of prose that opens
 * the row goes back before its first kept block. A box of links or a pitch does not.
 */
function restoreRows(article: Element, rows: Slot[][]): void {
  const page = article.querySelector("#readability-page-1") ?? article;
  const kids = new Map<string, { el: Element; length: number }>();
  for (const el of Array.from(page.children)) {
    const key = slotKey(el);
    if (key.length < SLOT_KEY / 2) continue;
    const k = key.slice(0, SLOT_KEY);
    if (!kids.has(k)) kids.set(k, { el, length: key.length });
  }
  if (!kids.size) return;
  let text: string | undefined;
  for (const row of rows) {
    // Kept as a block of its own (its clean-up may have shortened it), not the row's own box.
    const kept = row.map((s) => {
      const kid = kids.get(s.key.slice(0, SLOT_KEY));
      return kid && kid.length <= s.key.length ? kid.el : undefined;
    });
    const n = new Set(kept.filter(Boolean)).size;
    if (!n) continue;
    text ??= slotKey(article);
    let waiting: Slot[] = [];
    let begun = false;
    for (const [i, slot] of row.entries()) {
      const at = kept[i];
      if (!at) {
        if (!slot.clone || text.includes(slot.key)) {
          // A heading said elsewhere in the text is looked at by itself.
          if (!slot.clone || slot.kind !== "heading" || hasHeading(article, slot.key)) continue;
        }
        if (
          begun ? n >= ROW_KEPT : slot.kind === "p" && !/[:：]$/.test(slot.clone.textContent ?? "")
        )
          waiting.push(slot);
        continue;
      }
      for (const s of waiting) {
        const back = article.ownerDocument.importNode(s.clone as Element, true);
        // Its own paragraphs that the reader kept loose, without the list or table round them,
        // are not said twice (W-2032).
        for (const p of all(back, "p")) {
          const key = slotKey(p);
          const kid = key.length >= SLOT_KEY / 2 ? kids.get(key.slice(0, SLOT_KEY)) : undefined;
          if (kid?.length === key.length && tag(kid.el) === "p" && !kept.includes(kid.el))
            kid.el.remove();
        }
        at.before(back);
      }
      waiting = [];
      begun = true;
    }
  }
}
const hasHeading = (article: Element, key: string) =>
  all(article, "h1, h2, h3, h4, h5, h6").some((h) => slotKey(h) === key);

/** Boxes that a page names the article's body (restoreOpening). */
const ARTICLE_BODY =
  '[itemprop="articleBody"], [class*="article-body" i], [class*="articleBody" i], [class*="entry-content" i]';
/** Fewest paragraphs of prose in an opening part put back (restoreOpening). */
const OPENING_PARAGRAPHS = 3;

/**
 * The first part of an article in two parts, when Readability kept only the second (W-1809): a
 * report above the posts of a live page, each part in a column of its own. Its paragraphs of
 * prose go back, each before the kept block that follows it in the page, when the page itself
 * names the box of OPENING_PARAGRAPHS or more of them the article's body and they are in the same
 * article element as the kept text (or the posts' own elements are inside that one).
 */
function restoreOpening(article: Element, blocks: Block[]): void {
  const nodes = new Map<string, Element>();
  for (const p of all(article, "p")) {
    const t = textOf(p).replace(/\s+/g, " ").trim();
    if (t && !nodes.has(t)) nodes.set(t, p);
  }
  const paras = blocks.filter((b) => b.kind === "p" && countWords(b.text) >= 15 && !b.side);
  const named = paras.find((b) => b.body);
  if (!named?.story || nodes.has(named.text)) return;
  const own = (b: Block) => b.story === named.story;
  const same = (b: Block) => b.stories === named.stories;
  // The text Readability kept: the first kept paragraph of another article element inside the
  // page's own; when it has none, the first kept one.
  const posts = paras.findIndex((b) => nodes.has(b.text) && !own(b) && same(b));
  const end = posts >= 0 ? posts : paras.findIndex((b) => nodes.has(b.text));
  if (end < OPENING_PARAGRAPHS) return;
  const part = paras
    .slice(paras.indexOf(named), end)
    .filter((b) => own(b) && !nodes.has(b.text) && !b.el.closest(STRAY_NOT_TEXT) && !inBio(b))
    .filter((b) => !BOX_PITCH.test(b.text) && linkedLength(b.clone) < 0.5 * b.text.length);
  if (part.filter((b) => b.body).length < OPENING_PARAGRAPHS) return;
  const page = article.querySelector("#readability-page-1") ?? article;
  for (const b of part) {
    const next = paras.slice(paras.indexOf(b) + 1).find((x) => nodes.has(x.text));
    let at = next && nodes.get(next.text);
    while (at?.parentElement && at.parentElement !== page) at = at.parentElement;
    if (!at || !page.contains(at)) return;
    at.before(article.ownerDocument.importNode(b.clone, true));
  }
}

/**
 * The box of `b` is a later sibling of the box of `prev` (the last kept paragraph) in the page,
 * with no paragraph between them, and holds two or more paragraphs of prose (15 or more words,
 * under 30% links, not a pitch) that make most of its text: the text's closing box, which
 * Readability scores apart because its class differs. (Parents as they were before Readability,
 * which moves the boxes it keeps.)
 */
function closingBox(prev: Block, b: Block, paras: Block[]): boolean {
  const box = b.up;
  if (!box || !prev.up || box === prev.up || !b.up2 || b.up2 !== prev.up2) return false;
  if (!/^(div|section)$/.test(tag(box))) return false;
  const prose = paras.filter(
    (x) =>
      x.up === box &&
      countWords(x.text) >= 15 &&
      linkedLength(x.clone) < 0.3 * x.text.length &&
      !BOX_PITCH.test(x.text),
  );
  const all = paras.filter((x) => x.up === box).reduce((n, x) => n + countWords(x.text), 0);
  const words = prose.reduce((n, x) => n + countWords(x.text), 0);
  return prose.length >= 2 && words >= 0.6 * all;
}

const STRAY_BOXES =
  'figure, aside, nav, footer, form, button, details, table, [hidden], [aria-hidden="true"], [style*="display:none" i], [style*="display: none" i]';
const STRAY_NOT_TEXT =
  'a, figure, aside, nav, footer, header, form, button, details, td, th, [hidden], [aria-hidden="true"], [style*="display:none" i], [style*="display: none" i]';

/**
 * A recipe's card or ingredients panel (`data-h2e-recipe-box`, shieldRecipes) that Readability
 * left out: it sits beside the text's container (a tabbed ingredients panel before the method)
 * and scores too low to join it. When the box's list items are mostly not in the article and a
 * paragraph the article kept follows it in the page, with no paragraph of prose left out in
 * between, it goes back before that paragraph; else after the last kept paragraph before it,
 * on the same terms.
 */
function restoreRecipes(article: Element, blocks: Block[]): void {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const text = norm(textOf(article));
  const paras = new Map(all(article, "p").map((p) => [norm(textOf(p)), p] as const));
  const nodeOf = (b: Block) =>
    article.contains(b.el) ? b.el : b.text ? paras.get(b.text) : undefined;
  const prose = (b: Block) => b.kind === "p" && countWords(b.text) >= 25;
  for (const box of blocks) {
    if (box.kind !== "recipe" || article.contains(box.el)) continue;
    if (box.el.parentElement?.closest("[data-h2e-recipe-box]")) continue;
    const items = all(box.clone, "li")
      .map((li) => norm(textOf(li)))
      .filter(Boolean);
    if (!items.length || items.filter((t) => text.includes(t)).length * 2 >= items.length) continue;
    const outside = (b: Block) => b.el !== box.el && !box.el.contains(b.el);
    const after = blocks.filter((b) => b.i > box.i && outside(b) && b.kind === "p");
    const before = blocks.filter((b) => b.i < box.i && outside(b) && b.kind === "p").reverse();
    const firstKept = (run: Block[]) => {
      for (const b of run) {
        const node = nodeOf(b);
        if (node?.parentNode) return node;
        if (prose(b)) return undefined;
      }
      return undefined;
    };
    const node = article.ownerDocument.importNode(box.clone, true) as Element;
    let next: Element | undefined = firstKept(after);
    // Before what followed the box in the page (a heading over the first step), when the
    // article kept it; never inside a list or table.
    const k = box.el.getAttribute("data-h2e-recipe-box");
    const follower = all(article, `[data-h2e-follows="${k}"]`)[0];
    if (follower && (!next || follower === next || startsBefore(follower, next))) next = follower;
    if (next) next = next.parentElement?.closest("ul, ol, table, dl") ?? next;
    if (next && article.contains(next) && next !== article)
      next.parentNode?.insertBefore(node, next);
    else firstKept(before)?.after(node);
  }
}

/** Site-wide share images: a logo is neither a cover nor a picture of the article. */
const GENERIC_IMAGE =
  /(logo|social[-_]?image|meta[-_]?image|default[-_]?(og|share|image)|og[-_]?default|placeholder|fallback|site[-_]?image|share[-_]?image)[^/]*$/i;

/** Narrowest picture shown as the lead, in pixels. */
const LEAD_WIDTH = 400;

function leadImageInfo(
  doc: Document,
  url: string | undefined,
): { alt: string; caption?: string; src?: string } {
  if (!url) return { alt: "" };
  const key = (u: string) => {
    try {
      const x = new URL(u);
      return `${x.host}${x.pathname}`.replace(/-\d+x\d+(?=\.\w+$)/, "");
    } catch {
      return u;
    }
  };
  const want = key(url);
  const imgs = all(doc, "img");
  // The first copy on the page, but not a gallery's thumbnail when the page has a larger one
  // (W-2070): the thumbnail is too small to be shown as the lead.
  const width = (i: Element) =>
    Number(/-(\d+)x\d+\.\w+$/.exec((i.getAttribute("src") ?? "").replace(/[?#].*$/, ""))?.[1]);
  const copies = imgs.filter((i) => key(i.getAttribute("src") ?? "") === want);
  let img =
    copies[0] && width(copies[0]) < LEAD_WIDTH
      ? (copies.find((i) => !(width(i) < LEAD_WIDTH)) ?? copies[0])
      : copies[0];
  if (!img) {
    // The same picture in another size or crop (a resizing service puts its settings in the
    // path): the one picture on the page whose file is the lead's. When pictures of several
    // addresses share it (a site that names every file alike), none is taken.
    const stem = pictureStem(url);
    const same = stem ? imgs.filter((i) => pictureStem(i.getAttribute("src") ?? "") === stem) : [];
    if (
      same.length &&
      new Set(same.map((i) => pictureSource(i.getAttribute("src") ?? ""))).size === 1
    )
      img = same[0];
  }
  if (!img) return { alt: "" };
  const caption = captionNear(img);
  return {
    alt: (img.getAttribute("alt") ?? "").replace(/\s+/g, " ").trim(),
    caption: caption || undefined,
    src: img.getAttribute("src") ?? undefined,
  };
}

/** A box that is a caption by its tag or by a part of its class name. */
const isCaption = (e: Element) =>
  tag(e) === "figcaption" ||
  /(^|[^a-z])caption([^a-z]|$)/i.test(
    (e.getAttribute("class") ?? "").replace(/([a-z])([A-Z])/g, "$1-$2"),
  );

/** A line under a picture that says the picture's description, on a page that calls it no caption (W-2071). */
const describes = (img: Element, e: Element) =>
  !e.querySelector("h1, h2, h3, h4, h5, h6, a") &&
  !/^h[1-6]$/.test(tag(e)) &&
  saysDescription(img.getAttribute("alt") ?? "", spacedText(e));

/** The label of a list of links ("On this page"), set in a small type named "caption" (W-2073). */
const labelsLinks = (e: Element) =>
  !!e.closest("nav") || (!!e.nextElementSibling && tag(e.nextElementSibling) === "nav");

const captionText = (e: Element) => {
  const t = spacedText(e);
  return t.length >= 3 && t.length <= 400 ? t : undefined;
};

/** The caption set right after the box or the link that holds only the picture (W-1953). */
function captionAfter(img: Element): string | undefined {
  let box: Element = img;
  while (box.parentElement && all(box.parentElement, "img").length === 1 && !box.nextElementSibling)
    box = box.parentElement;
  const after = box.nextElementSibling;
  return after &&
    !spacedText(box) &&
    !after.querySelector("img, p + p") &&
    (isCaption(after) || describes(img, after)) &&
    !labelsLinks(after) &&
    countWords(textOf(after)) > 1
    ? captionText(after)
    : undefined;
}

/**
 * The caption of a hero image: its figure's figcaption, else a caption-like element (a class
 * naming a caption, or <small>) right after it or beside it within a few levels up.
 */
function captionNear(img: Element): string | undefined {
  const fig = img.closest("figure");
  const own = fig?.querySelector("figcaption");
  if (own) return captionText(own);
  const after = captionAfter(img);
  if (after) return after;
  if (fig) return undefined;
  let up: Element | null = img.parentElement;
  for (let i = 0; i < 8 && up && all(up, "img").length === 1; i++, up = up.parentElement) {
    const near = all(up, 'figcaption, [class*="caption" i], small').find(
      (e) => !e.contains(img) && !labelsLinks(e),
    );
    if (near) return captionText(near);
  }
  return undefined;
}

async function fetchCover(
  url: string,
  fetchImage: NonNullable<ConvertOptions["fetchImage"]>,
  maxSide: number,
): Promise<BookImage | undefined> {
  try {
    const bytes = await fetchImage(url);
    if (!bytes?.length) return undefined;
    // An SVG (prepareImage refuses it) is never the cover, drawn or not.
    const p = prepareImage(bytes, maxSide);
    if (!p.ok || p.image.mediaType === "image/gif" || p.image.width < 400 || p.image.height < 200)
      return undefined;
    return { ...p.image, href: "" };
  } catch {
    return undefined;
  }
}

/**
 * An item's heading said twice (W-1872): a roundup numbers and links its items ("4. French
 * Toast"), and the card set under each opens with its own title at the same level. The first
 * heading, with its number and link, is the item's; the plain one after it goes, and when it
 * only adds words ("French Toast Recipe") the first takes them. Two headings that say different
 * things both stay where the page pairs its items this way (CARD_PAIRS or more).
 */
function joinRepeatedHeadings(
  html: string,
  headings: Heading[],
): { html: string; kept: Set<string> } {
  const words = (t: string) =>
    t
      .replace(/<[^>]+>/g, " ")
      .replace(/&#?\w+;/g, " ")
      .toLowerCase()
      .replace(/^\s*\d+\s*[.):]\s/, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const kept = new Set<string>();
  const others: string[] = [];
  const now = new Map<string, string>();
  const re =
    /<h([2-6]) id="([^"]+)">((?:(?!<\/h\1>)[\s\S])*)<\/h\1>\n<h\1 id="([^"]+)">((?:(?!<\/h\1>)[\s\S])*)<\/h\1>\n/g;
  const out = html.replace(re, (both, level, id, first, under, second) => {
    const link = /^((?:\s*\d+\s*[.):])?\s*)(<a [^>]*>)([^<]*)<\/a>\s*$/.exec(first);
    if (!link || /<(a|img)\b/.test(second)) return both;
    const [a, b] = [words(first), words(second)];
    if (!a.length || !b.length) return both;
    const adds = a.every((w) => b.includes(w));
    if (!adds && !b.every((w) => a.includes(w))) {
      if (/\d/.test(link[1] as string)) others.push(id);
      return both;
    }
    now.set(under, id);
    const at = headings.findIndex((h) => h.id === under);
    const [gone] = at >= 0 ? headings.splice(at, 1) : [];
    let text = first;
    if (adds && b.length > a.length) {
      const own = second.replace(/<[^>]+>/g, "").trim();
      text = `${link[1]}${link[2]}${own}</a>`;
      const h = headings.find((x) => x.id === id);
      if (h && gone) h.text = `${(link[1] as string).trim()} ${gone.text}`.trim();
    }
    return `<h${level} id="${id}">${text}</h${level}>\n`;
  });
  if (now.size >= CARD_PAIRS) for (const id of others) kept.add(id);
  if (!now.size) return { html, kept };
  // A link to the heading that went leads to the one that stays.
  const linked = out.replace(/href="#([^"]+)"/g, (h, id) =>
    now.has(id) ? `href="#${now.get(id)}"` : h,
  );
  return { html: linked, kept };
}
/** Repeated pairs that show how a page sets its items (joinRepeatedHeadings). */
const CARD_PAIRS = 2;

/**
 * Headings left with nothing under them (their link lists were removed) go too. A heading at the
 * very end that is a sentence (CLOSING_WORDS or more words, ending in a full stop, a question or
 * an exclamation mark: a closing line set large) is no empty section: it stays as a line in bold.
 * Nor is a heading empty (W-1813)
 * - over one that the page itself ranks lower (an h1 over an h2, both set as h2 here): it opens
 *   the part that the next one is in;
 * - that is a speaker's line: in an interview that sets one speaker's lines as headings, two can
 *   follow each other. SPOKEN_HEADINGS or more headings of its rank, and half of them or more,
 *   are sentences, and so is this one.
 */
function dropEmptySections(html: string, headings: Heading[], kept: Set<string>): string {
  const ranks = new Map(headings.map((h) => [h.id, h.rank ?? h.level]));
  const sentence = (t: string) =>
    t.split(/\s+/).length >= CLOSING_WORDS && /[.!?…:]["'”’»)]*$/u.test(t.trim());
  const spoken = (level: number) => {
    const of = headings.filter((h) => h.level === level);
    const said = of.filter((h) => sentence(h.text)).length;
    return said >= SPOKEN_HEADINGS && said * 2 >= of.length;
  };
  const interview = new Map([2, 3, 4, 5, 6].map((l) => [l, spoken(l)]));
  const re = /<h([2-6]) id="([^"]+)">((?:(?!<\/h\1>)[\s\S])*)<\/h\1>\n(?=<h([2-6])[ >]|\s*$)/g;
  for (;;) {
    let changed = false;
    html = html.replace(re, (...m: unknown[]): string => {
      const [all, level, id, inner] = m as string[] as [string, string, string, string];
      const next = m[4] as string | undefined;
      const at = m.find((x) => typeof x === "number") as number;
      if (next && (kept.has(id) || Number(next) > Number(level))) return all;
      if (next) {
        const under = /^<h[2-6] id="([^"]+)"/.exec(
          html.slice(at + all.length, at + all.length + 300),
        );
        const below = under ? ranks.get(under[1] as string) : undefined;
        if (below !== undefined && below > (ranks.get(id) ?? 6)) return all;
        const said = inner.replace(/<[^>]+>/g, "").trim();
        if (next === level && !/<a /.test(inner) && sentence(said) && interview.get(Number(level)))
          return all;
      }
      const i = headings.findIndex((h) => h.id === id);
      if (i >= 0) headings.splice(i, 1);
      changed = true;
      const words = inner.replace(/<[^>]+>/g, " ").trim();
      // A closing line sits inside the last section: of a rank no higher than that section's
      // heading. One of a higher rank after it is the site's own line (a tagline in a sidebar).
      const before = [...html.slice(0, at).matchAll(/<h([2-6])[ >]/g)].pop()?.[1];
      if (
        !next &&
        (!before || Number(level) >= Number(before)) &&
        words.split(/\s+/).length >= CLOSING_WORDS &&
        /[.!?…]["'”’»)]*$/u.test(words)
      )
        return `<p class="closing"><strong>${inner}</strong></p>\n`;
      return "";
    });
    if (!changed) return html;
  }
}

function titleBlock(m: ArticleMetadata, minutes: number): string {
  const lines = [`<header class="title-block">`, `<h1 id="title">${escapeText(m.title)}</h1>`];
  if (m.authors.length)
    lines.push(
      m.dir === "rtl"
        ? `<p class="byline" dir="auto">By <bdi>${escapeText(joinNames(m.authors.map((a) => a.name)))}</bdi></p>`
        : `<p class="byline">By ${escapeText(joinNames(m.authors.map((a) => a.name)))}</p>`,
    );
  const date = humanDate(m.published, m.language);
  const bits = [
    escapeText(m.site),
    date ? `<time datetime="${escapeAttr(m.published ?? "")}">${escapeText(date)}</time>` : "",
    `${minutes} min read`,
  ].filter(Boolean);
  // In a right-to-left book each part keeps its own direction (an Arabic site name beside an
  // English date and "2 min read").
  const rtl = m.dir === "rtl";
  lines.push(
    rtl
      ? `<p class="site" dir="auto">${bits.map((b) => `<bdi>${b}</bdi>`).join(" · ")}</p>`
      : `<p class="site">${bits.join(" · ")}</p>`,
  );
  const link = m.canonicalUrl || m.url;
  lines.push(
    `<p class="source"${rtl ? ' dir="ltr"' : ""}><a href="${escapeAttr(link)}">${escapeText(displayUrl(link))}</a></p>`,
  );
  lines.push("</header>");
  return lines.join("\n");
}

/** Fewest headings of a rank that are sentences for them to be a speaker's (dropEmptySections). */
const SPOKEN_HEADINGS = 3;
/** Fewest words in a closing line set as a heading (dropEmptySections). */
const CLOSING_WORDS = 4;

function toc(title: string, headings: Heading[]): NavEntry[] {
  const top: NavEntry[] = [{ label: title, href: "article.xhtml#title" }];
  let current: NavEntry | undefined;
  // A list group's heading or a fold's label is part of a section, not one.
  for (const h of headings.filter((x) => !x.minor)) {
    const entry: NavEntry = {
      label: h.text.slice(0, 120) || "Section",
      href: `article.xhtml#${h.id}`,
    };
    if (h.level <= 2 || !current) {
      top.push(entry);
      current = entry;
    } else {
      current.children = [...(current.children ?? []), entry];
    }
  }
  return top;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function displayUrl(u: string): string {
  try {
    const url = new URL(u);
    let path = url.pathname === "/" ? "" : url.pathname;
    // Non-Latin addresses as their readers know them, not as %d8%a3…
    try {
      path = decodeURI(path);
    } catch {}
    const s = `${url.hostname.replace(/^www\./, "")}${path}`;
    return s.length > 70 ? `${s.slice(0, 69)}…` : s;
  } catch {
    return u;
  }
}

/** "18 November 2026" (fixed English format, so output never depends on the runtime's locale). */
export function humanDate(iso: string | undefined, _lang: string): string | undefined {
  const ym = iso && /^(\d{4})-(\d{2})$/.exec(iso);
  if (ym) return `${MONTHS[Number(ym[2]) - 1]} ${ym[1]}`;
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return undefined;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function countWords(text: string): number {
  const cjk = (text.match(/[぀-ヿ㐀-鿿가-힯]/g) ?? []).length;
  const rest = text.replace(/[぀-ヿ㐀-鿿가-힯]/g, " ");
  return (rest.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length + Math.round(cjk / 2);
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ");
}

/** A stable UUID (v5-shaped) from a string, so the same article keeps the same identifier. */
function uuidFrom(s: string): string {
  const h = [0x811c9dc5, 0x01000193, 0x5bd1e995, 0x27d4eb2d];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    for (let k = 0; k < 4; k++)
      h[k] = Math.imul((h[k] ?? 0) ^ (c + k * 131), 0x01000193 + k * 2654435761);
  }
  const hex = h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((Number.parseInt(hex[16] ?? "0", 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * A block inside a box whose class names a bio ("minibios", "author-bio"): the author's line.
 * Read from its parent and grandparent as they were before extraction, which may detach it.
 */
function inBio(b: Block): boolean {
  const bio = (e: Element) =>
    (e.getAttribute("class") ?? "").split(/[\s_-]+/).some((c) => /^(mini)?bios?$/i.test(c));
  for (const start of [b.el, b.up, b.up2])
    for (let up = start?.parentElement ?? null; up; up = up.parentElement) if (bio(up)) return true;
  return !!(b.up && bio(b.up)) || !!(b.up2 && bio(b.up2));
}
