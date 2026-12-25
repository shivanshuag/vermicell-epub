// Metadata from JSON-LD, OpenGraph, meta tags and the page itself, read before Readability
// changes the document.

import { bareByline } from "./bylines.ts";
import { all, resolveUrl, textOf } from "./dom.ts";
import type { ArticleMetadata, Author, Source } from "./types.ts";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
type JsonObject = { [k: string]: Json };

export interface Candidates {
  title: Array<[string, Source]>;
  authors: Array<[Author[], Source]>;
  site: Array<[string, Source]>;
  published: Array<[string, Source]>;
  modified: Array<[string, Source]>;
  language: Array<[string, Source]>;
  description: Array<[string, Source]>;
  /** The second headline a page's data names: its standfirst (W-1950). */
  altHeadline: Array<[string, Source]>;
  canonicalUrl: Array<[string, Source]>;
  leadImage: Array<[string, Source]>;
  h1?: string;
  /** The page's visible text (before any cleaning), to check names against. */
  pageText?: string;
  /** Every h1 on the page, in order. */
  h1s?: string[];
  docTitle?: string;
  /** The page is a wiki (MediaWiki): no single author, and the date that matters is the last edit. */
  wiki?: boolean;
  /** The published date came from a visible dateline on the page. */
  dateline?: boolean;
  /** A short bold line that is the page's first text block on its own (W-1302). */
  opener?: string;
}

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTH =
  "(January|February|March|April|May|June|July|August|September|October|November|December)";

/** "July 2023", "13th May, 2021", "May 13, 2021" alone on a line → ISO date, else undefined. */
export function plainDate(line: string): string | undefined {
  if (line.length > 30) return undefined;
  const mm = (m: string) => String(MONTHS.indexOf(m) + 1).padStart(2, "0");
  const dd = (d: string) => d.padStart(2, "0");
  let m = new RegExp(`^${MONTH} (\\d{4})$`).exec(line);
  if (m?.[1] && m[2]) return `${m[2]}-${mm(m[1])}`;
  m = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? ${MONTH},? (\\d{4})$`).exec(line);
  if (m?.[1] && m[2] && m[3]) return `${m[3]}-${mm(m[2])}-${dd(m[1])}`;
  m = new RegExp(`^${MONTH} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})$`).exec(line);
  if (m?.[1] && m[2] && m[3]) return `${m[3]}-${mm(m[1])}-${dd(m[2])}`;
  return undefined;
}

/** Bylines that name no one: a platform, a collective or a placeholder. */
export const GENERIC_AUTHOR =
  /^(?:contributors to .+|.*\bcontributors|wiki(?:pedia|media|news)(?: .*)?|the editors|editors?|editorial (?:staff|team|board)|.+ staff|staff|admin(?:istrator)?|anonymous|unknown|guest|webmaster)$/i;

/** Elements whose text or attribute is the article's visible dateline (microformats, schema.org microdata, Wikinews). */
const DATELINE =
  '#publishDate[title], .published [title], abbr.published[title], time[pubdate][datetime], [itemprop="datePublished"][datetime], [itemprop="datePublished"][content], .dateline time[datetime]';

/** Order of the published-date sources after a visible dateline. */
// JSON-LD before article:published_time: some blog platforms put a later republish date there.
const DATE_RANK: Partial<Record<Source, number>> = { "json-ld": 0, opengraph: 1, meta: 2, page: 3 };

const ARTICLE_TYPES =
  /^(Article|NewsArticle|BlogPosting|Report|TechArticle|ScholarlyArticle|AnalysisNewsArticle|OpinionNewsArticle|ReportageNewsArticle|ReviewNewsArticle|LiveBlogPosting|SocialMediaPosting|Blog|WebPage|MedicalWebPage|ArticleOrWebPage)$/;

function jsonLdObjects(doc: Document): JsonObject[] {
  const out: JsonObject[] = [];
  const visit = (v: Json) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object") {
      out.push(v);
      if (v["@graph"]) visit(v["@graph"]);
    }
  };
  for (const s of all(doc, 'script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse((s.textContent ?? "").replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "")) as Json);
    } catch {
      // ignore broken JSON-LD
    }
  }
  return out;
}

export interface AccessSignals {
  /** The longest article length the structured data gives (`wordCount`, or `articleBody`'s words). */
  words: number;
  /** CSS selectors of the parts marked not free (schema.org `hasPart`). */
  closedParts: string[];
}

/** What a page's structured data says about the article's length and its closed parts. */
export function accessSignals(doc: Document): AccessSignals {
  let words = 0;
  const closedParts: string[] = [];
  for (const o of jsonLdObjects(doc)) {
    if (!types(o).some((t) => ARTICLE_TYPES.test(t))) continue;
    const wc = Number(o.wordCount);
    if (Number.isFinite(wc)) words = Math.max(words, wc);
    if (typeof o.articleBody === "string")
      words = Math.max(
        words,
        (o.articleBody.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length,
      );
    const parts = o.hasPart;
    for (const p of Array.isArray(parts) ? parts : parts ? [parts] : [])
      if (
        p &&
        typeof p === "object" &&
        !Array.isArray(p) &&
        /false/i.test(String(p.isAccessibleForFree)) &&
        typeof p.cssSelector === "string"
      )
        closedParts.push(p.cssSelector);
  }
  return { words, closedParts };
}

function types(o: JsonObject): string[] {
  const t = o["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string");
}

function str(v: Json | undefined): string | undefined {
  if (typeof v === "string") return clean(v);
  if (Array.isArray(v)) return str(v[0]);
  if (v && typeof v === "object") return str(v.name ?? v["@value"] ?? v.url);
  return undefined;
}

function clean(s: string): string | undefined {
  const t = decodeEntities(s).replace(/\s+/g, " ").trim();
  return t || undefined;
}

function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k[0] === "#") {
      const code = k[1] === "x" ? Number.parseInt(k.slice(2), 16) : Number.parseInt(k.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[k] ?? m;
  });
}

function people(v: Json | undefined): Author[] {
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  const out: Author[] = [];
  for (const p of list) {
    const name =
      typeof p === "string"
        ? clean(p)
        : p && typeof p === "object"
          ? str((p as JsonObject).name)
          : undefined;
    if (name && !/^https?:\/\//.test(name)) out.push({ name });
  }
  return out;
}

/** `metas`: the page's meta elements, found once (a search for each name reads the whole page). */
function meta(metas: Element[], ...keys: string[]): string | undefined {
  for (const key of keys) {
    const k = key.toLowerCase();
    for (const attr of ["property", "name", "itemprop"]) {
      const el = metas.find((m) => m.getAttribute(attr)?.toLowerCase() === k);
      const v = el?.getAttribute("content");
      if (v && clean(v)) return clean(v);
    }
  }
  return undefined;
}

function metaAll(doc: Document, key: string): string[] {
  return all(doc, `meta[name="${key}" i], meta[property="${key}" i]`)
    .map((m) => clean(m.getAttribute("content") ?? ""))
    .filter((x): x is string => !!x);
}

/** Splits "A, B and C" into names; drops "By" from a printed line (`stated`: from a meta tag). */
export function splitByline(s: string, stated = false): Author[] {
  const t = (stated ? s : s.replace(/^\s*(by|written by|von|par|por)\s+/i, ""))
    .replace(/\s*\|.*$/, "")
    .trim();
  if (!t || t.length > 200) return [];
  return t
    .split(/\s*(?:,|;|\band\b|&|\bund\b|\bet\b|\by\b)\s*/i)
    .map((n) => n.trim())
    .filter((n) => n.length > 1 && !/^(updated|published|posted)\b/i.test(n))
    .map((name) => ({ name }));
}

export function collectCandidates(doc: Document, url: string): Candidates {
  const metas = all(doc, "meta");
  const c: Candidates = {
    title: [],
    authors: [],
    site: [],
    published: [],
    modified: [],
    language: [],
    description: [],
    altHeadline: [],
    canonicalUrl: [],
    leadImage: [],
  };
  const push = <K extends keyof Candidates>(k: K, v: unknown, s: Source) => {
    if (v === undefined || v === null || v === "") return;
    if (Array.isArray(v) && v.length === 0 && k === "authors") return;
    (c[k] as Array<[unknown, Source]>).push([v, s]);
  };

  // Not the date of a comment, a review or a recipe rating further down.
  const notComment = (e: Element) =>
    !e.closest(
      '[itemtype*="Comment" i], [itemtype*="Review" i], [itemtype*="Rating" i], #comments, [class~="comment"], [class*="comment-" i], [class*="comments" i]',
    );
  const dl = [...doc.querySelectorAll(DATELINE)].find(notComment);
  const dateline =
    dl?.getAttribute("datetime") ?? dl?.getAttribute("content") ?? dl?.getAttribute("title");
  c.wiki = /^MediaWiki\b/i.test(meta(metas, "generator") ?? "");

  // JSON-LD: the article object first, then any other.
  const objs = jsonLdObjects(doc);
  const articles = objs.filter((o) => types(o).some((t) => ARTICLE_TYPES.test(t)));
  articles.sort(
    (a, b) =>
      Number(types(a).some((t) => /WebPage$/.test(t))) -
      Number(types(b).some((t) => /WebPage$/.test(t))),
  );
  // Yoast-style graphs refer to people and organisations by @id.
  const byId = new Map<string, JsonObject>();
  for (const o of objs)
    if (typeof o["@id"] === "string" && (o.name || o.headline)) byId.set(o["@id"], o);
  const deref = (v: Json | undefined): Json | undefined => {
    if (Array.isArray(v)) return v.map((x) => deref(x) ?? null);
    if (v && typeof v === "object" && !Array.isArray(v) && typeof v["@id"] === "string" && !v.name)
      return byId.get(v["@id"]) ?? v;
    return v;
  };
  for (const a of articles) {
    a.author = deref(a.author) ?? null;
    a.publisher = deref(a.publisher) ?? null;
    push("title", str(a.headline), "json-ld");
    push("title", str(a.name), "json-ld");
    push("authors", people(a.author ?? a.creator), "json-ld");
    push("published", str(a.datePublished ?? a.dateCreated), "json-ld");
    push("modified", str(a.dateModified), "json-ld");
    const pub = a.publisher;
    // A person as publisher (a one-author blog) is the author, not the site's name.
    const pubIsPerson =
      pub && typeof pub === "object" && types(pub as JsonObject).includes("Person");
    push(
      "site",
      pub && typeof pub === "object" && !pubIsPerson ? str((pub as JsonObject).name) : undefined,
      "json-ld",
    );
    push("description", str(a.description), "json-ld");
    push("altHeadline", str(a.alternativeHeadline), "json-ld");
    push("language", str(a.inLanguage), "json-ld");
    const img = a.image ?? a.thumbnailUrl;
    push("leadImage", Array.isArray(img) ? str(img[0]) : str(img), "json-ld");
  }
  for (const o of objs) if (types(o).includes("WebSite")) push("site", str(o.name), "json-ld");

  // OpenGraph and friends.
  push("title", meta(metas, "og:title"), "opengraph");
  push("site", meta(metas, "og:site_name"), "opengraph");
  push("description", meta(metas, "og:description"), "opengraph");
  push(
    "published",
    meta(metas, "article:published_time", "og:article:published_time"),
    "opengraph",
  );
  push("modified", meta(metas, "article:modified_time", "og:updated_time"), "opengraph");
  push("leadImage", meta(metas, "og:image:secure_url", "og:image", "og:image:url"), "opengraph");
  push("canonicalUrl", meta(metas, "og:url"), "opengraph");
  push("language", meta(metas, "og:locale"), "opengraph");
  const articleAuthors = metaAll(doc, "article:author").filter((a) => !/^https?:/.test(a));
  push(
    "authors",
    articleAuthors.map((name) => ({ name })),
    "opengraph",
  );

  // Other meta tags.
  push(
    "title",
    meta(metas, "twitter:title", "citation_title", "dc.title", "parsely-title", "sailthru.title"),
    "meta",
  );
  const metaAuthors = [
    ...metaAll(doc, "citation_author"),
    ...metaAll(doc, "dc.creator"),
    ...metaAll(doc, "author"),
    ...metaAll(doc, "parsely-author"),
    ...metaAll(doc, "sailthru.author"),
  ].filter((a) => !/^https?:/.test(a));
  push(
    "authors",
    [...new Set(metaAuthors)].flatMap((a) =>
      metaAuthors.length === 1 ? splitByline(a, true) : [{ name: a }],
    ),
    "meta",
  );
  push(
    "published",
    meta(
      metas,
      "citation_publication_date",
      "dc.date",
      "dcterms.date",
      "date",
      "pubdate",
      "publish-date",
      "publish_date",
      "parsely-pub-date",
      "sailthru.date",
      "datePublished",
    ),
    "meta",
  );
  push("description", meta(metas, "description", "twitter:description", "dc.description"), "meta");
  push("leadImage", meta(metas, "twitter:image", "twitter:image:src"), "meta");
  push("language", meta(metas, "dc.language", "content-language", "language"), "meta");
  const httpLang = doc
    .querySelector('meta[http-equiv="content-language" i]')
    ?.getAttribute("content");
  push("language", httpLang ? clean(httpLang) : undefined, "meta");

  // The page.
  push("language", doc.documentElement?.getAttribute("lang") ?? undefined, "page");
  const canonical = doc.querySelector('link[rel~="canonical" i]')?.getAttribute("href");
  push("canonicalUrl", canonical ? resolveUrl(canonical, url) : undefined, "page");
  const time =
    all(doc, "article time[datetime]").find(notComment) ??
    all(doc, "time[pubdate], time[datetime]").find(notComment);
  push("published", time?.getAttribute("datetime") ?? undefined, "page");
  const relAuthor = all(
    doc,
    'a[rel~="author"], [itemprop="author"] [itemprop="name"], .byline__name, .author-name',
  )
    // A commenter's name is not the article's author.
    .filter(notComment)
    .map((a) => textOf(a))
    .filter((t) => t && t.length < 80);
  push(
    "authors",
    [...new Set(relAuthor)].slice(0, 6).map((name) => ({ name })),
    "page",
  );
  // A plain-text byline: "Written by Jane Doe in Reviews on 18 November 2026 at 4 PM".
  const plain = all(doc, '.author, .byline, [class*="byline" i], .post-meta, .entry-meta')
    .filter(notComment)
    .map((e) => [e, textOf(e).replace(/\s+/g, " ").trim()] as const)
    .find(([, t]) => t.length < 250 && /^(?:written |posted )?by\s+\S/i.test(t));
  if (plain) {
    const [el, t] = plain;
    if (!relAuthor.length) {
      const link = el.querySelector("a");
      const name = link
        ? textOf(link).trim()
        : /^(?:written |posted )?by\s+(.+?)(?:\s+(?:in|on|at)\s|,|\s[|·–—-]\s|$)/i.exec(t)?.[1];
      if (name && name.length < 80) push("authors", [{ name }], "page");
    }
    const on = new RegExp(
      `\\bon (\\d{1,2}(?:st|nd|rd|th)? ${MONTH},? \\d{4}|${MONTH} \\d{1,2}(?:st|nd|rd|th)?,? \\d{4})`,
    ).exec(t);
    const d = on?.[1] ? plainDate(on[1]) : undefined;
    if (d) push("published", d, "page");
  }
  const h1s = all(doc, "h1")
    .map((h) => textOf(h))
    .filter(Boolean);
  c.h1 = h1s[0];
  c.h1s = h1s;
  c.pageText = textOf(doc.body ?? doc.documentElement).slice(0, 200_000);
  c.docTitle = textOf(doc.querySelector("title"));
  push("title", c.docTitle, "page");
  c.opener = boldOpener(doc);
  // Published date precedence: a visible dateline, then JSON-LD datePublished, then
  // article:published_time, then other meta tags, then the first <time> on the page.
  c.published = c.published
    .map((v, i) => ({ v, i }))
    .sort((a, b) => (DATE_RANK[a.v[1]] ?? 9) - (DATE_RANK[b.v[1]] ?? 9) || a.i - b.i)
    .map((x) => x.v);
  if (dateline && normaliseDate(dateline)) {
    c.published.unshift([dateline, "page"]);
    c.dateline = true;
  }
  for (const k of ["leadImage", "canonicalUrl"] as const)
    c[k] = c[k]
      .map(([v, s]): [string, Source] | undefined => {
        const r = resolveUrl(v, url);
        return r && /^https?:/.test(r) ? [r, s] : undefined;
      })
      .filter((x): x is [string, Source] => !!x);
  return c;
}

/** Elements whose text is not the page's own first words. */
const NOT_OPENER =
  /^(?:script|style|noscript|template|nav|header|footer|aside|form|button|select|option|label|svg|iframe|dialog|menu|figure|figcaption|table|ul|ol|dl)$/i;
const OPENER_BLOCK = /^(?:p|div|section|article|main|center|blockquote|body)$/i;
const OPENER_NOISE =
  /\b(?:advertisement|advertising|sponsored|cookies?|consent|privacy|gdpr|subscribe|newsletter|sign (?:in|up)|log ?in|menu|skip to|javascript|loading|accept|breaking)\b/i;

/**
 * W-1302: the page's first text block when it is one short line, bold or strong as a whole and
 * set on its own (a notice whose headline is `<p><strong>…</strong></p>`). Not a byline, a
 * date, a label ending in a colon, an advertisement or cookie notice, nor more than one sentence.
 */
function boldOpener(doc: Document): string | undefined {
  const body = doc.body;
  if (!body) return undefined;
  const skipped = (e: Element) =>
    NOT_OPENER.test(e.tagName) ||
    e.hasAttribute("hidden") ||
    e.getAttribute("aria-hidden") === "true" ||
    /^(?:navigation|banner|contentinfo|dialog|alertdialog|complementary)$/i.test(
      e.getAttribute("role") ?? "",
    ) ||
    /display\s*:\s*none|visibility\s*:\s*hidden/i.test(e.getAttribute("style") ?? "") ||
    /cookie|consent|gdpr/i.test(`${e.id} ${e.getAttribute("class") ?? ""}`);
  const firstText = (n: Node): Node | undefined => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        if ((c.nodeValue ?? "").trim()) return c;
      } else if (c.nodeType === 1 && !skipped(c as Element)) {
        const t = firstText(c);
        if (t) return t;
      }
    }
    return undefined;
  };
  const first = firstText(body);
  let block = first?.parentElement ?? null;
  while (block && block !== body && !OPENER_BLOCK.test(block.tagName)) {
    // A heading, a list item or a table cell is not a line standing alone.
    if (/^(?:h[1-6]|li|td|th|dt|dd|a|caption)$/i.test(block.tagName)) return undefined;
    block = block.parentElement;
  }
  if (!block || block === body) return undefined;
  const text = textOf(block);
  const bold = all(block, "b, strong").find((b) => textOf(b) === text);
  if (!bold || bold.querySelector("a") || bold.closest("a")) return undefined;
  const words = text.split(" ");
  if (words.length < 2 || words.length > 12 || text.length > 90) return undefined;
  if (!/\p{L}{2}/u.test(text) || /:$/.test(text) || /[.!?]\s+\S/.test(text)) return undefined;
  if (/^(?:by|written by|posted|published|updated|last updated|from)\b/i.test(text))
    return undefined;
  if (
    plainDate(text.replace(/[.,]$/, "")) ||
    /\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/.test(text) ||
    (new RegExp(MONTH).test(text) && /\d/.test(text))
  )
    return undefined;
  if (OPENER_NOISE.test(text)) return undefined;
  // Standing alone: the page goes on after it.
  if (textOf(body).length < text.length + 80) return undefined;
  return text.replace(/(?<!\.)\.$/, "");
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’“”"']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The title that matches the page's own heading, else the best-ranked one, without " | Site". */
function pickTitle(c: Candidates, site: string | undefined): [string, Source] | undefined {
  const strip = (t: string): string => {
    const once = stripOnce(t);
    return once === t ? t : strip(once);
  };
  const stripOnce = (t: string) => {
    if (site) {
      const parts = t.split(/\s+[|\-–—·:»]\s+/);
      if (parts.length > 1) {
        const last = parts[parts.length - 1] ?? "";
        const first = parts[0] ?? "";
        if (norm(last) === norm(site) || norm(site).includes(norm(last)))
          return parts.slice(0, -1).join(" - ");
        if (norm(first) === norm(site)) return parts.slice(1).join(" - ");
      }
    }
    return t;
  };
  const isSiteName = (t: string) => {
    const n = norm(t);
    return (
      !!site &&
      (n === norm(site) || (!n.includes(" ") && norm(site).replace(/\s/g, "").includes(n)))
    );
  };
  const firstTitle = c.title[0];
  const contentH1s = (c.h1s ?? []).filter((h) => h.length >= 4 && h.length < 200 && !isSiteName(h));
  // A metadata title that is only the site's name (single-page apps): the page's own h1.
  if (firstTitle && isSiteName(strip(firstTitle[0])) && contentH1s.length)
    return [contentH1s[contentH1s.length - 1] ?? firstTitle[0], "page"];
  const h1 = c.h1 && !isSiteName(c.h1) ? norm(c.h1) : "";
  if (h1) {
    for (const [t, s] of c.title) if (norm(strip(t)) === h1) return [strip(t), s];
    for (const [t] of c.title) {
      const n = norm(strip(t));
      if (n.length > 10 && (h1.startsWith(n) || n.startsWith(h1))) return [c.h1 ?? t, "page"];
    }
  }
  const first = c.title[0];
  const best = first ? strip(first[0]) : undefined;
  const h1s = contentH1s;
  if (best) {
    // The visible headline when the metadata title is a reworded version of it (news sites
    // write separate SEO titles): most words shared.
    const words = (t: string) =>
      new Set(
        norm(t)
          .split(/\s+/)
          .filter((w) => w.length > 2),
      );
    const bw = words(best);
    for (const h of h1s) {
      const hw = words(h);
      const common = [...hw].filter((w) => bw.has(w)).length;
      if (hw.size >= 3 && common / Math.max(hw.size, bw.size) >= 0.6) return [h, "page"];
    }
  }
  return first && best ? [best, first[1]] : undefined;
}

export function normaliseLanguage(l: string | undefined): string | undefined {
  if (!l) return undefined;
  const m = /^([a-z]{2,3})(?:[-_]([a-z0-9]{2,8}))?/i.exec(l.trim());
  if (!m?.[1]) return undefined;
  return m[2]
    ? `${m[1].toLowerCase()}-${m[2].length === 2 ? m[2].toUpperCase() : m[2]}`
    : m[1].toLowerCase();
}

/** ISO date (keeping the time when given); undefined when it can't be read. */
export function normaliseDate(d: string | undefined): string | undefined {
  if (!d) return undefined;
  const t = d.trim();
  const iso =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?)?/.exec(
      t,
    );
  if (iso) {
    const [, y, mo, da, h, mi, s, z] = iso;
    if (!h) return `${y}-${mo}-${da}`;
    const date = new Date(
      `${y}-${mo}-${da}T${h}:${mi}:${s ?? "00"}${z ? z.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2") : "Z"}`,
    );
    return Number.isNaN(date.getTime())
      ? `${y}-${mo}-${da}`
      : date.toISOString().replace(/\.000Z$/, "Z");
  }
  if (/^\d{8}$/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  const parsed = Date.parse(t);
  if (!Number.isNaN(parsed) && /\d{4}/.test(t)) return new Date(parsed).toISOString().slice(0, 10);
  return undefined;
}

export interface ReadabilityMeta {
  title?: string | null;
  byline?: string | null;
  siteName?: string | null;
  publishedTime?: string | null;
  lang?: string | null;
  excerpt?: string | null;
  dir?: string | null;
}

export function resolveMetadata(
  c: Candidates,
  url: string,
  r: ReadabilityMeta,
  override: Partial<
    Pick<ArticleMetadata, "title" | "authors" | "site" | "published" | "language" | "description">
  > = {},
): { metadata: ArticleMetadata; sources: Partial<Record<keyof ArticleMetadata, Source>> } {
  const sources: Partial<Record<keyof ArticleMetadata, Source>> = {};
  const pick = <T>(
    key: keyof ArticleMetadata,
    list: Array<[T, Source]>,
    fallback?: [T, Source],
  ): T | undefined => {
    const o = override[key as keyof typeof override] as T | undefined;
    if (o !== undefined) {
      sources[key] = "override";
      return o;
    }
    const v = list[0] ?? fallback;
    if (v) sources[key] = v[1];
    return v?.[0];
  };
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {}
  // The same name written better elsewhere ("Dailycourier" in JSON-LD, "Daily Courier" in OpenGraph):
  // the spelling with word breaks and capitals.
  const squash = (t: string) => t.toLowerCase().replace(/[\s._-]+/g, "");
  const form = (t: string) =>
    (t.match(/\s/g)?.length ?? 0) * 10 + (t.match(/\b\p{Lu}/gu)?.length ?? 0);
  const firstSite = c.site[0]?.[0];
  const sites = firstSite
    ? [
        c.site
          .filter(([t]) => squash(t) === squash(firstSite))
          .sort((a, b) => form(b[0]) - form(a[0]))[0] ?? c.site[0],
        ...c.site,
      ].filter((x): x is [string, Source] => !!x)
    : c.site;
  const site =
    pick("site", sites, r.siteName ? [r.siteName, "readability"] : undefined) ??
    (host || "Web page");
  if (!sources.site) sources.site = "url";
  let title: string | undefined;
  if (override.title) {
    title = override.title;
    sources.title = "override";
  } else {
    // W-1302: a page with no title anywhere is named by its bold opening line, else by its site.
    const named = site !== "Web page" || sources.site !== "url";
    const t = [
      pickTitle(c, site),
      r.title ? ([r.title, "readability"] as [string, Source]) : undefined,
      c.opener ? ([c.opener, "page"] as [string, Source]) : undefined,
      named ? ([site, sources.site ?? "url"] as [string, Source]) : undefined,
    ].find((x) => x?.[0].trim());
    title = t?.[0];
    if (t) sources.title = t[1];
  }
  const authorsFromByline = r.byline ? splitByline(r.byline) : [];
  let authors =
    pick(
      "authors",
      c.authors,
      authorsFromByline.length ? [authorsFromByline, "readability"] : undefined,
    ) ?? [];
  // A metadata author the page never shows (a CMS account like "admin"), while the visible
  // byline names someone: the byline wins.
  if (
    sources.authors !== "override" &&
    c.pageText &&
    authors.length &&
    authorsFromByline.length &&
    !authors.some((a) => norm(c.pageText ?? "").includes(norm(a.name))) &&
    authorsFromByline.every((a) => norm(c.pageText ?? "").includes(norm(a.name)))
  ) {
    authors = authorsFromByline;
    sources.authors = "readability";
  }
  // Organisation-only "authors" equal to the site carry no information.
  // as do generic bylines ("Contributors to Wikimedia projects", "Staff").
  if (sources.authors !== "override") {
    // (Readability's byline has lost its "By" already, in splitByline.)
    const stated = sources.authors === "page" ? undefined : { language: c.language[0]?.[0] };
    authors = authors.map((a) => ({ ...a, name: bareByline(a.name, stated) }));
  }
  authors = dedupeAuthors(authors).filter(
    (a) => norm(a.name) !== norm(site) && !GENERIC_AUTHOR.test(a.name.trim()),
  );
  // A wiki has no single author: its byline is "the contributors" in the wiki's own language
  // ("维基媒体项目贡献者", "Συνεισφέροντες στα εγχειρήματα Wikimedia").
  if (c.wiki && sources.authors !== "override" && authors.length) {
    authors = [];
    delete sources.authors;
  }
  const modified = normaliseDate(pick("modified", c.modified));
  // A wiki page's creation date says little; its last edit is the version being saved.
  const wikiDate = c.wiki && !c.dateline && modified && override.published === undefined;
  const published = wikiDate
    ? modified
    : normaliseDate(
        pick(
          "published",
          c.published,
          r.publishedTime ? [r.publishedTime, "readability"] : undefined,
        ),
      );
  if (wikiDate) sources.published = sources.modified;
  const language =
    normaliseLanguage(pick("language", c.language, r.lang ? [r.lang, "readability"] : undefined)) ??
    "en";
  if (!sources.language) sources.language = "url";
  const description = pick(
    "description",
    c.description,
    r.excerpt ? [r.excerpt, "readability"] : undefined,
  );
  const canonicalUrl = pick("canonicalUrl", c.canonicalUrl) ?? url;
  const leadImage = pick("leadImage", c.leadImage);
  return {
    metadata: {
      title: title || "Untitled article",
      authors,
      site,
      published,
      modified,
      language,
      description: description ? truncate(description, 600) : undefined,
      url,
      canonicalUrl,
      leadImage,
      dir: r.dir === "rtl" ? "rtl" : undefined,
    },
    sources,
  };
}

function dedupeAuthors(list: Author[]): Author[] {
  const seen = new Set<string>();
  const out: Author[] = [];
  for (const a of list) {
    const k = norm(a.name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ name: a.name });
  }
  return out.slice(0, 10);
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}
