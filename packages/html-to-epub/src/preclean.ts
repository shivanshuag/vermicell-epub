// Cleaning before (and again after) Readability: absolute URLs, lazy-loaded images, embeds
// turned into links, and boilerplate (share bars, newsletter boxes, related lists, cookie
// banners) removed.

import {
  all,
  classAndId,
  GALLERY_MARK,
  hasText,
  isElement,
  LARGER_MARK,
  linkDensity,
  linkedLength,
  PICTURE_PAGE_MARK,
  pageKey,
  remove,
  resolveUrl,
  SMALLER_MARK,
  smallerValue,
  spacedText,
  startsBefore,
  TREE_MARK,
  tag,
  textBeside,
  textOf,
  unwrap,
} from "./dom.ts";
import { markFormulas, TEX_SIGN } from "./math.ts";
import { chartSvgs, SVG_MARK } from "./svg.ts";
import { portalText, quoteAside, textColumns } from "./text-boxes.ts";

export { GALLERY_MARK };

export interface Srcset {
  url: string;
  w?: number;
  x?: number;
}

export function parseSrcset(s: string, base: string): Srcset[] {
  const out: Srcset[] = [];
  // URLs may contain commas (some image CDNs): split on commas followed by whitespace,
  // or on commas after a descriptor.
  const parts = s.split(/,\s+|,(?=\s*https?:)|(?<=\s\d+(?:\.\d+)?[wx]),/);
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    const m = /^(\S+)(?:\s+(\d+(?:\.\d+)?)([wxh]))?\s*$/.exec(p);
    if (!m?.[1]) continue;
    const url = resolveUrl(m[1], base);
    if (!url) continue;
    const n = m[2] ? Number(m[2]) : undefined;
    out.push({ url, w: m[3] === "w" ? n : undefined, x: m[3] === "x" ? n : m[3] ? undefined : 1 });
  }
  return out;
}

const WEBP = /\.webp(\?|$)|[,/_]f_webp\b|format[:=]webp|fm=webp|\/format:webp\/|output=webp/i;
const AVIF = /\.avif(\?|$)|f_avif|format[:=]avif|fm=avif/i;

/**
 * The JPEG/PNG twin of a WebP/AVIF address on image CDNs that derive the format from the URL:
 * `photo.jpg.webp` → `photo.jpg` (several news CDNs), Cloudinary `f_avif`/`f_webp`/`f_auto` →
 * `f_jpg`, imgix `fm=webp` → `fm=jpg`. Any other address is returned unchanged, and so is a
 * CDN address signed over its transformations (Cloudinary `/s--<signature>--/`, imgix
 * `s=<md5>`): changed, the
 * server refuses it (404), while as written it answers in a format the fetcher accepts.
 */
export function plainImageUrl(url: string): string {
  const plain = url.replace(/\.(jpe?g|png|gif)\.(webp|avif)(?=\?|#|$)/i, ".$1");
  if (SIGNED.test(url)) return plain;
  return plain
    .replace(/([,/])f_(avif|webp|auto)(?=[,/])/i, "$1f_jpg")
    .replace(/([?&])fm=(webp|avif)\b/i, "$1fm=jpg");
}
const SIGNED = /\/s--[\w-]{8}--\/|[?&]s=[0-9a-f]{32}(&|$)/i;

/** The best candidate: the widest up to `maxSide` px (or the highest density), avoiding WebP/AVIF. */
export function bestCandidate(list: Srcset[], maxSide = 1600): string | undefined {
  return candidateOrder(list, maxSide)[0];
}

/**
 * The candidates in the order to try them: first the smallest at least `maxSide` px wide (the
 * size pictures are scaled to for the book; a larger one only costs bytes), else the widest;
 * then each smaller one, widest first, for when a fetch fails or the file is over the
 * fetcher's size cap (a full-size original of several MB). WebP and AVIF only when nothing
 * else is offered.
 */
export function candidateOrder(list: Srcset[], maxSide = 1600): string[] {
  if (!list.length) return [];
  list = list.map((c) => ({ ...c, url: plainImageUrl(c.url) }));
  const plain = list.filter((c) => !WEBP.test(c.url) && !AVIF.test(c.url));
  const pool = (plain.length ? plain : list).map((c) => ({
    url: c.url,
    w: c.w ?? (c.x ?? 1) * 800,
  }));
  const big = pool.filter((c) => c.w >= maxSide).sort((a, b) => a.w - b.w)[0];
  const rest = pool.filter((c) => c !== big && (!big || c.w < big.w)).sort((a, b) => b.w - a.w);
  const urls = [...(big ? [big.url] : []), ...rest.map((c) => c.url)];
  return urls.filter((u, i) => urls.indexOf(u) === i);
}

export function isWebpUrl(url: string): boolean {
  return WEBP.test(url) || AVIF.test(url);
}

const LAZY_SRC = [
  "data-src",
  "data-lazy-src",
  "data-original",
  "data-orig-src",
  "data-hi-res-src",
  "data-full-src",
  "data-url",
  "data-lazy",
  "data-echo",
  "data-original-src",
];
const LAZY_SRCSET = ["data-srcset", "data-lazy-srcset", "data-original-srcset"];

function isPlaceholder(src: string | null): boolean {
  if (!src) return true;
  if (/^data:/i.test(src)) return src.length < 3000; // tiny inline gif/svg placeholders
  return /(^|[/_.-])(blank|spacer|placeholder|transparent|lazy|grey|gray|pixel|loading)[._-]/i.test(
    src,
  );
}

/** Wrappers whose tag is dropped and whose text is kept, before anything reads the page. */
const UNWRAP =
  // <font> is not phrasing content to Readability, which then splits a paragraph around it
  // (hand-written footnote marks are often coloured with <font>). It carries nothing we keep.
  "font, " +
  // A saved page can keep the marks a site search put on the words searched for (Sphinx's
  // span.highlighted, mark.js): they show as boxes in a heading or the text, not emphasis.
  "span.highlighted, mark.highlighted, span.search-highlight, mark.search-highlight, mark[data-markjs]";

export function unwrapInline(doc: Document): void {
  for (const el of all(doc, UNWRAP)) el.replaceWith(...Array.from(el.childNodes));
  openAnchors(doc);
  linkCardTitles(doc);
  spaceBadges(doc);
  spaceTimes(doc);
  editorCode(doc);
  markFormulas(doc);
}

/**
 * A link target left open (`<a id="x">` or `<a name="x">` with no `</a>`, before a heading):
 * the parser nests the rest of its section inside it, headings and paragraphs, which then read
 * as one run of inline text in one link. An anchor with no address that holds a block gives its
 * contents back to its parent, after it, and stays an empty target.
 */
export function openAnchors(doc: Document): void {
  for (const a of all(doc, "a:not([href])")) {
    if (!a.querySelector(ANCHOR_BLOCKS)) continue;
    a.after(...Array.from(a.childNodes));
  }
}
const ANCHOR_BLOCKS =
  "h1, h2, h3, h4, h5, h6, p, ul, ol, dl, table, pre, blockquote, div, section, figure";

/**
 * A live code editor (CodeMirror's `.cm-content`) shows its code as one div per line, each
 * line's words in styled spans: read as it is, the code becomes a run of one-line paragraphs
 * with no indentation, and its `cm-scroller` box is one Readability scores as page chrome. The
 * editor (with its line-number gutter) is replaced by one `<pre><code>` holding its lines, as a
 * static code sample is written.
 */
export function editorCode(doc: Document): void {
  for (const box of all(doc, ".cm-content")) {
    const lines = Array.from(box.children);
    if (!lines.length || !lines.every((l) => l.classList.contains("cm-line"))) continue;
    const pre = doc.createElement("pre");
    const code = doc.createElement("code");
    code.textContent = lines.map((l) => l.textContent ?? "").join("\n");
    pre.append(code);
    (box.closest(".cm-editor") ?? box).replaceWith(pre);
  }
}

/**
 * A number badge set right against its label, the two spaced only by the page's CSS (a
 * picture's numbered legend: `<span>6</span><span>Light sensor</span>`): a space goes
 * between them, or the book reads "6Light". Only a span of one to three digits followed, with
 * nothing between, by a span or link whose text starts with a capital letter.
 */
export function spaceBadges(doc: Document): void {
  for (const badge of all(doc, "span")) {
    if (!/^\d{1,3}$/.test(textOf(badge)) || badge.children.length) continue;
    const next = badge.nextElementSibling;
    if (!next || badge.nextSibling !== next || !/^(span|a)$/.test(tag(next))) continue;
    if (!/^\p{Lu}/u.test(textOf(next))) continue;
    badge.after(doc.createTextNode(" "));
  }
}

/**
 * A time stamp set in a box of its own and run into the words after it with no space
 * (`<span><time>2 hours ago</time></span><span>Title</span>`, laid out apart by the page's
 * styles): a separator goes after it, " · " when the time opens its line, a space otherwise.
 */
export function spaceTimes(doc: Document): void {
  for (const time of all(doc, "time")) {
    const own = textOf(time);
    if (!own.trim() || /\s$/.test(own)) continue;
    // The next node after the time inside its phrasing, climbing out of inline wrappers.
    let at: Node = time;
    while (!at.nextSibling && at.parentNode && !isBlockEl(at.parentNode)) at = at.parentNode;
    let next = at.nextSibling;
    while (next && next.nodeType === 1 && !isBlockEl(next) && !textOf(next as Element))
      next = next.nextSibling;
    if (!next || (next.nodeType === 1 && isBlockEl(next))) continue;
    const after = next.nodeType === 3 ? (next.nodeValue ?? "") : textOf(next as Element);
    if (!/^[\p{L}\p{N}]/u.test(after)) continue;
    let line: Node | null = time.parentNode;
    while (line?.parentNode && !isBlockEl(line)) line = line.parentNode;
    const opens =
      !!line &&
      textOf(line as Element)
        .trimStart()
        .startsWith(own.trim());
    at.parentNode?.insertBefore(doc.createTextNode(opens ? " · " : " "), at.nextSibling);
  }
}
const isBlockEl = (n: Node) =>
  n.nodeType === 1 &&
  /^(address|article|aside|blockquote|body|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|li|main|nav|ol|p|section|table|td|th|tr|ul)$/.test(
    tag(n as Element),
  );

/**
 * Cards whose link is an empty box laid over the card ("stretched link"), named by the card's
 * title through aria-labelledby: the title is read as plain text, so a grid of such cards
 * (related reads, a playlist) looks like prose to Readability and to the link-density rules.
 * The title goes inside a link to the same address, as a reader sees it.
 */
export function linkCardTitles(doc: Document): void {
  for (const a of all(doc, "a[href][aria-labelledby]")) {
    if (textOf(a).trim() || a.querySelector("img")) continue;
    const id = (a.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/)[0];
    if (!id) continue;
    let title: Element | null = null;
    try {
      title = doc.getElementById(id);
    } catch {}
    if (!title || title.closest("a") || title.querySelector("a") || !textOf(title).trim()) continue;
    const link = doc.createElement("a");
    link.setAttribute("href", a.getAttribute("href") ?? "");
    link.append(...Array.from(title.childNodes));
    title.append(link);
  }
}

/** Resolves every link and image address, and gives each image its best real source. */
export function fixUrlsAndImages(doc: Document, pageUrl: string): void {
  const baseEl = doc.querySelector("base[href]");
  const base = (baseEl && resolveUrl(baseEl.getAttribute("href") ?? "", pageUrl)) || pageUrl;
  const here = pageKey(pageUrl);
  const canonical = doc.querySelector('link[rel~="canonical" i]')?.getAttribute("href");
  const canonicalKey = canonical ? pageKey(resolveUrl(canonical, base) ?? "") : "";

  for (const a of all(doc, "a[href]")) {
    const href = a.getAttribute("href") ?? "";
    if (href.startsWith("#")) continue;
    const abs = resolveUrl(href, base);
    if (!abs) {
      a.removeAttribute("href");
      continue;
    }
    const hash = abs.indexOf("#");
    if (hash > 0 && (pageKey(abs) === here || (canonicalKey && pageKey(abs) === canonicalKey))) {
      a.setAttribute("href", abs.slice(hash));
    } else a.setAttribute("href", abs);
  }

  // <noscript><img></noscript> after a lazy placeholder: the noscript image is the real one.
  for (const ns of all(doc, "noscript")) {
    const inner = ns.querySelector("img");
    let html = "";
    if (!inner) {
      // Some parsers keep noscript content as text.
      html = ns.textContent ?? "";
      if (!/<img\b/i.test(html)) {
        remove(ns);
        continue;
      }
    }
    const prev = ns.previousElementSibling;
    const prevImg = prev && (tag(prev) === "img" ? prev : prev.querySelector?.("img"));
    const replacement = inner ?? imgFromHtml(doc, html);
    if (!replacement) {
      remove(ns);
      continue;
    }
    if (prevImg && isPlaceholder(prevImg.getAttribute("src"))) {
      prevImg.replaceWith(replacement);
      remove(ns);
    } else if (prevImg) {
      remove(ns);
    } else {
      ns.replaceWith(replacement);
    }
  }

  // <picture>: the img inside, given a non-WebP source when the img has none.
  for (const pic of all(doc, "picture")) {
    const img = pic.querySelector("img");
    if (!img) {
      remove(pic);
      continue;
    }
    if (!img.getAttribute("srcset")) {
      const typed = all(pic, "source").filter((s) => !/avif/i.test(s.getAttribute("type") ?? ""));
      const plain = typed.filter((s) => !/webp/i.test(s.getAttribute("type") ?? ""));
      // WebP sources only (WebP is decoded and stored as JPEG or PNG): better than a placeholder.
      const sources = plain.length || !isPlaceholder(img.getAttribute("src")) ? plain : typed;
      const set = sources
        .map((s) => s.getAttribute("srcset") ?? s.getAttribute("data-srcset") ?? "")
        .filter(Boolean);
      if (set.length) img.setAttribute("data-h2e-srcset", set.join(", "));
    }
    // A caption some pages set inside the <picture> (against the markup's rules) follows it.
    const rest = [...pic.children].filter(
      (c) => c !== img && tag(c) !== "source" && !!textOf(c).trim(),
    );
    pic.replaceWith(img, ...rest);
  }

  pictureCards(doc, base);

  for (const img of all(doc, "img")) {
    let src = img.getAttribute("src");
    // A picture sent in the page as an SVG data URL (not a placeholder: those are small).
    if (src && /^data:image\/svg\+xml/i.test(src) && !isPlaceholder(src)) {
      img.setAttribute(SVG_MARK, "1");
      continue;
    }
    for (const k of LAZY_SRC) {
      const v = img.getAttribute(k);
      if (
        v &&
        !/^data:/.test(v) &&
        (isPlaceholder(src) || k === "data-src" || k === "data-lazy-src")
      ) {
        src = v;
        break;
      }
    }
    const sets = [
      ...LAZY_SRCSET.map((k) => img.getAttribute(k)),
      img.getAttribute("srcset"),
      img.getAttribute("data-h2e-srcset"),
    ].filter((s): s is string => !!s);
    const candidates = sets.flatMap((s) => parseSrcset(s, base));
    const abs = src && !/^data:/i.test(src) ? resolveUrl(src, base) : undefined;
    // (The plain src counts once: as the srcset's own width when it is one of its candidates.)
    if (abs && !candidates.some((c) => c.url === abs)) candidates.push({ url: abs, x: 1 });
    const order = candidateOrder(candidates);
    const best = order[0] ?? abs;
    for (const k of [...LAZY_SRC, ...LAZY_SRCSET, "srcset", "data-h2e-srcset", "sizes", "loading"])
      img.removeAttribute(k);
    if (best) img.setAttribute("src", best);
    else img.removeAttribute("src");
    // The article extractor gives a picture whose class says "lazy" the address of its last
    // attribute that has one, a blurred preview for one (W-1963). This one has its address.
    const cls = img.getAttribute("class");
    if (best && !isPlaceholder(best) && cls && /lazy/i.test(cls))
      img.setAttribute("class", cls.replace(/lazy/gi, "").trim());
    // The smaller copies, tried in turn when the first cannot be fetched (processImages);
    // kept already from an earlier pass when there is no srcset now.
    const smaller = order.slice(1);
    if (smaller.length) img.setAttribute(SMALLER_MARK, smallerValue(smaller));
    if (best) largerCopies(img, best, base);
  }
  // Charts and maps drawn in SVG become pictures before clean-up removes SVGs as icons.
  chartSvgs(doc, base);
}

/**
 * Larger copies of a picture the page offers besides the one it shows (a thumbnail that opens
 * its picture larger when clicked), marked on the img for processImages, which tries them only
 * when the picture turns out narrower than a thumbnail (THUMB_WIDTH) and keeps one only when it
 * is the same picture:
 *   - the link round it, or the one link beside it in its item (a gallery's caption link), to a
 *     picture file, on any host (LARGER_MARK);
 *   - a data attribute naming a large, full-size or zoomed copy (LARGE_ATTR: WordPress's
 *     `data-large-file`, `data-orig-file`; a zoom script's `data-zoom-image`);
 *   - that link to a page of the same site that is the picture's own page (picturePage: a
 *     picture folder, a page named like the picture's file, a blog's attachment page), whose
 *     picture is fetched in a second request (PICTURE_PAGE_MARK).
 * A wiki's file page ("…/File:Name.jpg") ends like a picture file but is a page.
 */
function largerCopies(img: Element, src: string, base: string): void {
  const files: string[] = [];
  let page: string | undefined;
  const link = img.closest("a[href]") ?? besideLink(img);
  const href = link && resolveUrl(link.getAttribute("href") ?? "", base);
  if (href && /^https?:/i.test(href)) {
    let to: URL | undefined;
    try {
      to = new URL(href);
    } catch {}
    const name = decodeSafe(to?.pathname.split("/").pop() ?? "");
    const filePage = WIKI_FILE_PAGE.test(name);
    if (to && PICTURE_FILE.test(to.pathname) && !filePage) files.push(href);
    else if (to && to.host === hostOf(base) && pageKey(href) !== pageKey(base)) {
      // Not a page merely named like the picture (a story card's link and its picture share
      // the story's id): a fetch is spent only on a page that says it shows a picture.
      if (filePage || picturePage(href, img, base, false)) page = href;
    }
  }
  // A large copy before a full-size original (fewer bytes for the same screen).
  const attrs = Array.from(img.attributes)
    .filter((at) => LARGE_ATTR.test(at.name))
    .sort((a, b) => Number(/orig|full/i.test(a.name)) - Number(/orig|full/i.test(b.name)));
  for (const at of attrs) {
    const v = (at.value ?? "").trim();
    const url = v && !/^data:/i.test(v) ? resolveUrl(v.split(/\s+/)[0] ?? "", base) : undefined;
    if (url && /^https?:/i.test(url)) files.push(url);
  }
  const resized = unsized(src);
  if (resized) files.push(resized);
  const larger = [...new Set(files.map(plainImageUrl))].filter((u) => u !== src);
  if (larger.length) img.setAttribute(LARGER_MARK, smallerValue(larger));
  if (page) img.setAttribute(PICTURE_PAGE_MARK, smallerValue([page]));
}
/**
 * The picture's address without the size a resizing service or a blog's upload folder put in it
 * (`photo-300x200.jpg`, `photo.jpg?resize=206,206`, `?w=250`): the full picture, or undefined
 * when the address names no size.
 */
export function unsized(src: string): string | undefined {
  let u: URL;
  try {
    u = new URL(src);
  } catch {
    return undefined;
  }
  let changed = false;
  const path = u.pathname.replace(/-\d{2,4}x\d{2,4}(\.(?:jpe?g|png|gif|webp))$/i, "$1");
  if (path !== u.pathname) {
    u.pathname = path;
    changed = true;
  }
  for (const k of [...u.searchParams.keys()]) {
    if (/^(resize|fit|w|width|h|height)$/i.test(k)) {
      u.searchParams.delete(k);
      changed = true;
    }
  }
  return changed ? u.href : undefined;
}
/** A wiki's page for a picture file: "File:Name.jpg" (any namespace word, any language). */
const WIKI_FILE_PAGE = /^[^:/.]+:.+\.(gif|jpe?g|png|webp|svg|tiff?)$/i;
/** Data attributes that name a larger copy of an img's picture (largerCopies). */
const LARGE_ATTR =
  /^data-(large|large-file|orig|orig-file|original-[a-z]+|full|full-url|full-src|fullsize|zoom|zoom-src|zoom-image|large-src|hires|hi-res|big|big-src|lightbox|lightbox-src)$/i;

/**
 * The one link beside a picture in its item: its parent or grandparent holds exactly this
 * picture and one link, the picture not inside it (`<li><img><a>Caption</a></li>`).
 */
function besideLink(img: Element): Element | undefined {
  let box = img.parentElement;
  for (let i = 0; box && i < 2; box = box.parentElement, i++) {
    if (/^(body|main|article|section|ul|ol|table|tbody)$/.test(tag(box))) return undefined;
    const links = all(box, "a[href]");
    if (links.length > 1 || all(box, "img").length !== 1) return undefined;
    if (links.length === 1) return links[0];
  }
  return undefined;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const PICTURE_FILE = /\.(gif|jpe?g|png|webp|avif)$/i;
const BACKGROUND_URL = /background(?:-image)?\s*:[^;]*url\(\s*(['"]?)([^'")]+)\1\s*\)/i;

/**
 * A preview card for a picture: a link to a picture file (a GIF, a photo) that shows it as the
 * background of an empty box, beside the picture's title and the host's name. A reader sees the
 * picture; the converter, which reads no styles, saw an empty box and a link-dense card. The card
 * becomes a figure of that picture, its first line of text the alt text. A box's background
 * elsewhere (a header's photo, a pattern, an avatar) is decoration and stays unread.
 */
function pictureCards(doc: Document, base: string): void {
  for (const a of all(doc, "a[href]")) {
    if (a.querySelector("img")) continue;
    let path = "";
    try {
      path = new URL(a.getAttribute("href") ?? "", base).pathname;
    } catch {
      continue;
    }
    if (!PICTURE_FILE.test(path)) continue;
    const box = all(a, "[style]").find(
      (e) =>
        !e.children.length &&
        !textOf(e).trim() &&
        BACKGROUND_URL.test(e.getAttribute("style") ?? ""),
    );
    const url =
      box && resolveUrl(BACKGROUND_URL.exec(box.getAttribute("style") ?? "")?.[2] ?? "", base);
    if (!url) continue;
    const img = doc.createElement("img");
    img.setAttribute("src", url);
    const line = all(a, "p, div, span, h2, h3, h4")
      .map((e) => (e.children.length ? "" : textOf(e).replace(/\s+/g, " ").trim()))
      .find(Boolean);
    img.setAttribute("alt", line ?? "");
    const fig = doc.createElement("figure");
    fig.append(img);
    a.replaceWith(fig);
  }
}

function imgFromHtml(doc: Document, html: string): Element | undefined {
  const m = /<img\b[^>]*>/i.exec(html);
  if (!m) return undefined;
  const img = doc.createElement("img");
  for (const attr of m[0].matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    const name = attr[1]?.toLowerCase();
    if (
      name === "src" ||
      name === "alt" ||
      name === "srcset" ||
      name === "width" ||
      name === "height"
    )
      img.setAttribute(name, attr[3] ?? attr[4] ?? attr[5] ?? "");
  }
  return img;
}

const VIDEO_HOSTS =
  /(youtube(-nocookie)?\.com|youtu\.be|vimeo\.com|dailymotion\.com|twitch\.tv|ted\.com|bilibili\.com|loom\.com|wistia|brightcove|jwplayer|spotify\.com|soundcloud\.com|podcasts\.apple|codepen\.io|twitter\.com|x\.com|instagram\.com|tiktok\.com|facebook\.com\/plugins|datawrapper|flourish|observablehq|bsky\.app|mastodon)/i;

function embedLabel(src: string, title: string | null): string {
  let host = "";
  try {
    host = new URL(src).hostname.replace(/^www\./, "");
  } catch {}
  const kind =
    /youtube|youtu\.be|vimeo|dailymotion|twitch|ted\.com|bilibili|loom|wistia|brightcove|jwplayer/i.test(
      host,
    )
      ? "Video"
      : /spotify|soundcloud|podcasts/i.test(host)
        ? "Audio"
        : /twitter|x\.com|bsky|mastodon|instagram|tiktok|facebook/i.test(host)
          ? "Post"
          : "Embedded content";
  const t = (title ?? "").trim();
  return t && !/^(youtube video player|embedded content|iframe)$/i.test(t)
    ? `${kind}: ${t}`
    : `${kind} (${host})`;
}

/** The address a viewer would open for an embed (YouTube embed → watch page). */
function embedLink(src: string): string {
  const yt = /youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/.exec(src);
  if (yt) return `https://www.youtube.com/watch?v=${yt[1]}`;
  const vimeo = /player\.vimeo\.com\/video\/(\d+)/.exec(src);
  if (vimeo) return `https://vimeo.com/${vimeo[1]}`;
  return src;
}

/** An object that shows a picture: an image type, or an image file named by its data. */
function objectImage(el: Element, src: string): boolean {
  const type = el.getAttribute("type") ?? "";
  if (type) return /^image\//i.test(type);
  return /\.(svg|png|jpe?g|gif|webp)(\?|#|$)/i.test(src);
}
/** TeX source: a command, a display or inline delimiter, or a braced super- or subscript. */
const TEX = /\\[a-z]+|\\[[(]|[\^_]\{/i;

/** Replaces videos, iframes and social embeds by a paragraph linking to them. */
export function replaceEmbeds(doc: Document, base: string): number {
  let n = 0;
  const make = (el: Element, href: string, label: string) => {
    const p = doc.createElement("p");
    p.setAttribute("data-h2e-embed", "1");
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    a.textContent = label;
    p.appendChild(a);
    el.replaceWith(p);
    n++;
  };
  for (const el of all(doc, "iframe, video, audio, embed, object, lite-youtube, lite-vimeo")) {
    if (!el.isConnected) continue;
    const t = tag(el);
    let src =
      el.getAttribute("src") ??
      el.getAttribute("data-src") ??
      el.querySelector("source[src]")?.getAttribute("src") ??
      el.getAttribute("data") ??
      "";
    if (t === "lite-youtube" && el.getAttribute("videoid"))
      src = `https://www.youtube.com/embed/${el.getAttribute("videoid")}`;
    const abs = src ? resolveUrl(src, base) : undefined;
    // A picture set as an object (an SVG of a formula, with its TeX as the fallback text) is
    // a picture, and its fallback text is its alt; a formula reads as its TeX.
    if (t === "object" && abs && objectImage(el, abs)) {
      const img = doc.createElement("img");
      img.setAttribute("src", abs);
      const alt = textOf(el).replace(/\s+/g, " ").trim();
      if (alt) img.setAttribute("alt", alt);
      if (TEX.test(alt) || /math|latex/i.test(el.getAttribute("class") ?? ""))
        img.setAttribute("data-h2e-math", "1");
      el.replaceWith(img);
      continue;
    }
    if (!abs || !/^https?:/.test(abs)) {
      remove(el);
      continue;
    }
    if (t === "iframe" && !VIDEO_HOSTS.test(abs)) {
      // An embed shown by its picture: the page's own snapshot of it (its noscript copy, an
      // img by now) right after it. The picture is what a reader sees; a link beside it would
      // make its box read as a card of links, which the extraction drops.
      const next = el.nextElementSibling;
      if (next && tag(next) === "img" && next.getAttribute("src")) {
        remove(el);
        continue;
      }
      // Ads, trackers and widgets (a sponsor or follow button): only keep iframes that look
      // like content.
      if (
        !el.getAttribute("title") ||
        /ad|track|pixel|widget|consent|newsletter|sponsor|button/i.test(abs)
      ) {
        remove(el);
        continue;
      }
    }
    make(
      el,
      embedLink(abs),
      embedLabel(abs, el.getAttribute("title") ?? el.getAttribute("aria-label")),
    );
  }
  // Tweets and other quoted posts are blockquotes with text and links: keep them, marked.
  for (const bq of all(
    doc,
    "blockquote.twitter-tweet, blockquote.instagram-media, blockquote.tiktok-embed, blockquote.bluesky-embed, blockquote.mastodon-embed",
  )) {
    bq.setAttribute("data-h2e-embed", "1");
    n++;
  }
  return n;
}

// Boilerplate. Matched against class and id words; only removed when the element is small or
// mostly links, so an article body that happens to carry such a class survives.
/** Class words naming how an element behaves (it opens a pop-up), which JUNK also matches. */
const POPUP = /(^|[\s_-])(modal|popup)(?=[\s_-]|$)/i;

/**
 * A picture that opens larger in a pop-up when clicked (a lightbox, "image-popup-fit"): a box
 * of pictures and no words, named for furniture only by how it behaves. The picture is the
 * article's: kept by the clean-up, and its class set aside from Readability (shieldHeadingIds).
 */
function isLightbox(el: Element, cls: string): boolean {
  return (
    POPUP.test(cls) &&
    !JUNK.test(cls.replace(new RegExp(POPUP.source, "gi"), " ")) &&
    !!el.querySelector("img, picture") &&
    !/[\p{L}\p{N}]/u.test(textOf(el))
  );
}

/**
 * An element set inside a line of text: its paragraph, list item or cell holds other words
 * (letters or digits) outside it ("2 teaspoons" before an ingredient's linked name).
 */
function inLine(el: Element): boolean {
  const line = el.parentElement?.closest("p, li, td, dd, dt");
  if (!line) return false;
  const own = textOf(el).trim();
  if (!own) return false;
  const rest = textOf(line).replace(own, " ");
  return /[\p{L}\p{N}]/u.test(rest);
}

export const JUNK =
  /(^|[\s_-])(share|sharing|sharebar|share-tools|social|socials|extras|social-share|newsletter|subscribe|subscription|signup|sign-up|optin|opt-in|related|recommended|recommendations|more-stories|read-next|readnext|promo|promoted|cta|donate|donation|adblock|ad-block|buybox|buy-box|post-actions|entry-actions|article-actions|story-actions|action-bar|actions-bar|sponsor|sponsored|advert|advertisement|ad-slot|ad-container|adslot|ads|dfp|cookie|cookies|consent|gdpr|cmp(?!-(?:text|title|image)(?:[\s_-]|$))|paywall|piano|modal|popup|toolbar|breadcrumbs?|comments?|disqus|author-bio|author-box|tags|tag-list|topics|follow|print-only|skip-link|screen-reader-text|sr-only|(?<!label-)visually-?hidden[a-z]*|(?<!overflow-|label-|label-visually[-_])hidden|jump-link|edit-link|post-navigation|pagination|nav-links|subscribe-widget|button-wrapper|subscription-widget|post-footer|footer|masthead|site-header|header-nav|menu|navbar|mw-editsection|navbox|vertical-navbox|metadata|ambox|sistersitebox|noprint|mw-jump-link|shortdescription|hatnote|infobox|sidebar|toc|mw-toc|catlinks|printfooter|reflist-talk|portal|mw-empty-elt|key-events|liveblog-key-events|no-print|print-button|jump-to-recipe)([\s_-]|$)/i;
// Never removed by the rule above (footnotes and figures often carry "hidden"-ish helper classes).
const KEEP =
  /(footnote|reference|cite_note|endnote|caption|figure|article-body|post-content|entry-content|story-body)/i;

export const JUNK_TEXT =
  /^(share( this( article| story| post)?)?|share on \w+|subscribe( now| today)?|sign up( now| for our newsletter)?|follow us( on \w+)?|advertisement|related( articles| stories| posts| content)?|read more|more from [\w\s]+|more (articles|posts|stories) by [\p{L}\s.-]+|about the author|(image|video|photo|audio|podcast|gallery|interactive) (article|story|gallery|feature|essay)|recommended( for you)?|you (may|might) also like|most (read|popular)|listen to this article|copy link|leave a comment|comments?|newsletter|subscribe to (our|the) newsletter|accept( all)? cookies|cookie settings|skip to (main )?content|advertisement - scroll to continue|tags|tagged|topics|related topics|categories|filed under|print( recipe)?|pin( recipe)?|jump to recipe|cook mode( prevent your screen from going dark)?|sponsored( content)?|(story|article) continues (below|after advertisement)( advertisement)?|continue reading below|scroll to continue( with content)?|ad feedback|key events|أخبار مقترحة|اقرأ أيضا|اقرأ أيضاً|مواضيع ذات صلة|相关新闻|相关报道|推荐阅读|延伸阅读|相關新聞|延伸閱讀|熱門新聞|發燒新聞|আরও প(?:ড়|ড়)ুন|altre notizie( su [\p{L}\p{N}.-]+)?|posted by|written by|संबंधित खबरें|ये भी पढ़ें|यह भी पढ़ें|mehr zum thema|das könnte sie auch interessieren|lesen sie auch|lire aussi|à lire aussi|leggi anche|te puede interesar|trending( now| videos| stories| news)?|विज्ञापन|إعلان|广告|廣告|anzeige|publicité|publicidad|pubblicità|реклама|werbung|article continues below( this)? ad|(new)?\s*you can now listen to [\p{L}\s]+ articles!?|click here to (download|get|sign up|subscribe)[\p{L}\s']*|\d+ min|(reading time|read time)\s*:?\s*\d+\s*min(ute)?s?|from|(from\s+)?\d+\s?(s|m|min|h|d|w)\s+ago)$/iu;

const RELATED_PREFIX =
  /^(read more|read also|also read|related|see also|more|watch|listen|recommended|lesen sie auch|mehr zum thema|lire aussi|à lire aussi|leggi anche|lee también|ये भी पढ़ें|यह भी पढ़ें|اقرأ أيضا|اقرأ أيضاً|相关报道|延伸阅读)\s*[:：|»>-]/iu;

/** Tags removed whatever their marks (scripts, forms, navigation). */
/** Most link share of a folded section that is shown (removeBoilerplate). */
const FOLD_LINKS = 0.5;
const BOILER_TAGS =
  "script, style, template, link, meta, form, button, input, select, textarea, svg, canvas, dialog, nav";

/** Removes boilerplate; returns a short note per removal for the report. */
/** Lower-case letters and digits of a text, joined by single hyphens. */
const slug = (t: string) =>
  t
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join("-");

/**
 * The element's id is made from its own words: a docs or essay section's anchor from its first
 * heading, or a heading's or a defined term's anchor from its text ("...---committer-date-is-
 * author-date" on the term "--committer-date-is-author-date").
 */
function headingSlug(el: Element): boolean {
  const id = el.getAttribute("id");
  // Words joined by hyphens or by underscores (a wiki's "Parada_extra").
  if (!id || !/[-_]/.test(id)) return false;
  const h = [...el.children].find((c) => /^h[1-6]$/.test(tag(c)));
  // A numbered heading ("3.2.1. Import-related ...") keeps its number out of the id.
  // A heading that is itself a pitch ("Sign up for our newsletter") names the box's kind.
  if (h) return slug(textOf(h)).endsWith(slug(id)) && !BOX_PITCH.test(textOf(h));
  const own = slug(textOf(el));
  // An entity's name can leak into a generated id ("h-4-nbsp-its-…" for "4.&nbsp;It's …").
  const idSlug = slug(id).replace(/(^|-)(nbsp|amp|quot)(?=-|$)/g, "");
  if (!/^(h[1-6]|dt)$/.test(tag(el))) return false;
  if (own.includes("-") && idSlug.endsWith(own)) return true;
  // A numbered heading whose id spells its number its own way ("six-scroll-triggered-…" on
  // "6. Scroll-triggered …"): the words after the number, two or more, end the id.
  const words = own.replace(/^(\p{N}+-)+/u, "");
  return words !== own && words.includes("-") && (idSlug === words || idSlug.endsWith(`-${words}`));
}

/**
 * A section heading whose id is a word of its own choosing ("sharing" over "Share by
 * communicating"): an h2 to h6 of a few words (HEAD_WORDS at most), not a pitch, followed at
 * once by a paragraph of prose or a list of written items (proseList). A box of share buttons
 * or comments has no prose paragraph after its heading.
 */
function headsProse(el: Element): boolean {
  if (!/^h[2-6]$/.test(tag(el))) return false;
  const t = textOf(el).trim();
  if (!t || t.split(/\s+/).length > HEAD_WORDS || BOX_PITCH.test(t)) return false;
  const next = el.nextElementSibling;
  return !!next && ((tag(next) === "p" && (prose(next) || leadsIn(el, next))) || proseList(next));
}
/**
 * The first line under a heading whose id is its own words ("community" over "Community"): a
 * short sentence outside links still shows that a section begins (W-2031). Not under the names a
 * site gives its own boxes.
 */
function leadsIn(h: Element, p: Element): boolean {
  if (slug(textOf(h)) !== slug(h.getAttribute("id") ?? "") || SITE_HEADING.test(textOf(h).trim()))
    return false;
  const t = textOf(p).trim();
  return (
    t.split(/\s+/).length >= LEAD_IN_WORDS &&
    /[.!?:]$/.test(t) &&
    linkDensity(p) < 0.3 &&
    !BOX_PITCH.test(t)
  );
}
/** Fewest words in the short sentence that opens a section (leadsIn). */
const LEAD_IN_WORDS = 8;
/**
 * A list of written items (a reference list: "Agency (2026) Title. Accessed …"): two or more
 * items, half or more of them with PROSE_ITEM_WORDS words outside links. A box of share
 * buttons or related links is links only.
 */
function proseList(el: Element): boolean {
  if (!/^(ul|ol)$/.test(tag(el))) return false;
  const items = [...el.children].filter((c) => tag(c) === "li");
  if (items.length < 2) return false;
  const own = (li: Element) => {
    const c = li.cloneNode(true) as Element;
    for (const a of all(c, "a")) a.remove();
    return textOf(c).split(/\s+/).filter(Boolean).length;
  };
  return items.filter((li) => own(li) >= PROSE_ITEM_WORDS).length * 2 >= items.length;
}
/** Words outside links that make a list item written text (proseList). */
const PROSE_ITEM_WORDS = 5;
/** Most words in a section heading (headsProse). */
const HEAD_WORDS = 12;

/** A heading whose whole text is one button's. */
function buttonHeading(h: Element): boolean {
  if (!/^h[1-6]$/.test(tag(h))) return false;
  const b = h.querySelector("button");
  const t = b ? textOf(b).trim() : "";
  return !!t && textOf(h).trim() === t;
}

/** A button that holds a figure with a caption of its own words. */
function holdsFigure(button: Element): boolean {
  return all(button, "figure").some(
    (f) =>
      !!f.querySelector("img, picture, table") && !!textOf(f.querySelector("figcaption")).trim(),
  );
}

/** The heading that opens a box, past empty anchors and one or two wrappers. */
function openingHeading(el: Element): Element | undefined {
  let box = el;
  for (let depth = 0; depth < 3; depth++) {
    const first = [...box.children].find((c) => textOf(c).trim());
    if (!first) return undefined;
    if (/^h[2-6]$/.test(tag(first))) return first;
    if (!/^(div|section|header)$/.test(tag(first))) return undefined;
    box = first;
  }
  return undefined;
}

/**
 * A folded box of the text: hidden from screen readers until its button opens it, inside the
 * article, opened by a heading, with a paragraph of prose; it asks nothing of the reader, is
 * named for no furniture, and is no second copy of text the page shows elsewhere.
 */
function foldedBox(el: Element): boolean {
  if (!/^(div|section)$/.test(tag(el)) || !el.closest("article, main")) return false;
  if (el.closest('[role="dialog"], nav, aside, footer, header, form, figure, [hidden]'))
    return false;
  if (JUNK.test(classAndId(el)) || el.querySelector("form, input, iframe")) return false;
  const h = openingHeading(el);
  if (!h || BOX_PITCH.test(textOf(el)) || linkDensity(el) >= 0.3) return false;
  const p = all(el, "p").find((x) => textOf(x).trim().length >= FOLD_PROSE);
  if (!p) return false;
  const own = textOf(p).trim();
  return all(el.ownerDocument, "p").filter((x) => textOf(x).trim() === own).length === 1;
}
/** The folded box that the button in the heading right before it opens. */
function foldedAnswer(el: Element, heading: Element | undefined): boolean {
  if (!heading || el.previousElementSibling !== heading) return false;
  if (el.closest("nav, aside, footer, header, form, figure, table")) return false;
  if (JUNK.test(classAndId(el)) || el.querySelector("form, input, iframe")) return false;
  if (SITE_HEADING.test(textOf(heading).trim()) || BOX_PITCH.test(textOf(el))) return false;
  return (
    linkDensity(el) < 0.3 && all(el, "p").some((p) => textOf(p).trim().length >= SECTION_PROSE)
  );
}
/** Characters of a paragraph that make a folded box a part of the text (foldedBox). */
const FOLD_PROSE = 100;

/** Boxes named for these are the site's, whatever heading they carry (textSection). */
const SITE_BOX =
  /newsletter|subscri|sign-?up|opt-?in|sponsor|advert|promo|donat|cookie|cta|buy-?box|share|sharing|follow|disqus|author-(bio|box)|breadcrumb|pagination|post-?footer|masthead|menu|nav/i;
/** A heading over readers' words or over links to other pages, in the common languages. */
export const SITE_HEADING =
  /\(\d+\)\s*$|^(comments?|commentaires?|kommentare|comentarios|coment\u00e1rios|commenti|reviews?|avis|related (reading|news|topics|links|items|coverage|recipes|products)|social media|table of contents|contents)\b/iu;

/**
 * A section of the text whose wrapper only seems named for furniture (W-1803). It opens with a
 * heading that is no pitch and no site heading, and:
 * - its name is made from that heading's words, with the publisher's counter after them
 *   ("Related Work_a3" over "2. Related Work"): it names the section's topic; or
 * - "toc-section" and the like say that the section is listed in the contents: it holds text of
 *   its own, a table or a figure (W-1821), where a contents list holds links; or
 * - its mark says only that it is not printed, and it holds prose without links, pictures or forms.
 */
function textSection(el: Element, ci: string): boolean {
  if (!/^(div|section)$/.test(tag(el))) return false;
  const h = openingHeading(el);
  if (!h) return false;
  const title = textOf(h).trim();
  if (JUNK_TEXT.test(title) || SITE_HEADING.test(title) || BOX_PITCH.test(title)) return false;
  if (el.querySelector("form, input, iframe")) return false;
  const rest = (name: RegExp) => !JUNK.test(ci.replace(name, " "));
  if (rest(/(^|\s)toc-(section|entry|item|target)(?=\s|$)/gi) && listedSection(el, title))
    return true;
  if (linkDensity(el) >= 0.3) return false;
  const id = slug(el.getAttribute("id") ?? "");
  const words = slug(title).replace(/^(\p{N}+-)+/u, "");
  if (words.includes("-") && id.replace(/-\p{L}?\p{N}+$/u, "") === words)
    return !SITE_BOX.test(el.getAttribute("class") ?? "");
  const prose = (chars: number) =>
    all(el, "p").some((p) => textOf(p).trim().length >= chars && linkDensity(p) < 0.5);
  if (rest(/(^|\s)([\p{L}-]*-)?(no-?print|hidden-print|print-hidden)(?=\s|$)/giu))
    return (
      !el.querySelector("img, picture, button") &&
      prose(SECTION_PROSE) &&
      !BOX_PITCH.test(textOf(el))
    );
  return false;
}
/**
 * A section that the page lists in its contents is no list of contents (W-1821) when it holds a
 * table of data or a figure of its own, whatever it links to, or text that is mostly not links.
 * An address printed in full ("https://doi.org/…") is text that names its thing, not a menu's link.
 */
function listedSection(el: Element, title: string): boolean {
  if (all(el, "table").some(dataTable) || all(el, "figure").some(ownFigure)) return true;
  const addresses = all(el, "a[href]")
    .map((a) => textOf(a).trim())
    .filter((t) => PRINTED_ADDRESS.test(t))
    .reduce((n, t) => n + t.length, 0);
  const text = textOf(el).length - addresses;
  if (linkedLength(el) - addresses >= 0.3 * text) return false;
  return text - title.length >= SECTION_PROSE || !!el.querySelector("dl, table, ul, ol");
}
const PRINTED_ADDRESS = /^(https?:\/\/|doi:\s?|www\.)\S+$/i;
/** Two rows or more of two cells or more, not mostly links. */
const dataTable = (t: Element) =>
  !t.querySelector("table") &&
  linkDensity(t) < 0.5 &&
  all(t, "tr").filter((r) => all(r, "td, th").length >= 2).length >= 2;
/** A picture or table that is no link to another page, as the cards of other articles are. */
const ownFigure = (f: Element) =>
  !!f.querySelector("table") ||
  all(f, "img").some((i) => {
    const a = i.closest("a[href]");
    return !a || IMAGE_LINK.test(a.getAttribute("href") ?? "");
  });
/** Set on such a box until Readability is about to run (shieldHeadingIds). */
const SECTION_MARK = "data-h2e-section";
/** Characters of a paragraph that make such a box a section of the text (textSection). */
const SECTION_PROSE = 40;

/**
 * Tables that the page keeps in a pop-up (W-1804): a thumbnail or a link in the text opens the
 * box, and the text itself has no copy. The table goes where the page opens it, after the box of
 * its title when the title is printed there, and the word on the opener ("Thumbnail") goes. Only
 * a pop-up that something in the text opens and that holds a table of data and no form or
 * pitch: a sign-in, cookie or sharing box has none. (A pop-up picture is the larger copy of a
 * thumbnail the text shows.)
 */
export function popupTables(doc: Document): number {
  const boxes = all(
    doc,
    '[id][class*="modal" i], [id][class*="popup" i], [id][role="dialog"]',
  ).filter((b) => b.querySelector("table"));
  if (!boxes.length) return 0;
  const inBox = (e: Element) => boxes.some((b) => b.contains(e)) || !!e.closest('[role="dialog"]');
  let n = 0;
  for (const box of boxes) {
    if (box.querySelector("form, input, iframe") || boxes.some((b) => b !== box && b.contains(box)))
      continue;
    const tables = all(box, "table").filter((t) => t.querySelectorAll("tr").length >= 2);
    if (!tables.length || linkDensity(box) >= 0.5) continue;
    if (tables.some((t) => BOX_PITCH.test(textOf(t)))) continue;
    const id = `#${box.getAttribute("id")}`;
    const openers = all(
      doc,
      "[data-bs-target], [data-target], [aria-controls], a[href^='#']",
    ).filter(
      (e) =>
        !inBox(e) &&
        (["data-bs-target", "data-target", "href"].some((k) => e.getAttribute(k) === id) ||
          `#${e.getAttribute("aria-controls")}` === id),
    );
    // The one set apart from the text's lines (the thumbnail), else the first that names it.
    const opener = openers.find((o) => !inLine(o)) ?? openers[0];
    if (!opener) continue;
    for (const x of all(box, "button, [class*='icon' i], [class*='close' i]"))
      if (!x.querySelector("table")) x.remove();
    const head = box.querySelector("[class*='header' i], h1, h2, h3, h4, h5, h6");
    const title = head && !head.querySelector("table") ? wordKey(textOf(head)) : "";
    const line = opener.closest("p, li, td, dd") ?? opener;
    let at: Element = inLine(opener) ? line : opener;
    // The box beside the opener that prints the table's title.
    let titled = false;
    if (title)
      for (let up: Element | null = at, i = 0; up && i < 5; i++, up = up.parentElement) {
        if (/^(body|main|article)$/.test(tag(up))) break;
        if (!wordKey(textOf(up)).includes(title)) continue;
        at = up;
        titled = true;
        break;
      }
    const holder = doc.createElement("div");
    if (head && title && !titled) {
      const p = doc.createElement("p");
      while (head.firstChild) p.appendChild(head.firstChild);
      holder.appendChild(p);
    }
    head?.remove();
    // The content without the pop-up's own wrappers, whose names would remove it again.
    for (const e of [box, ...all(box, "[class]")])
      if (POPUP.test(classAndId(e))) {
        e.removeAttribute("class");
        e.removeAttribute("role");
        if (e !== box) e.removeAttribute("id");
      }
    while (box.firstChild) holder.appendChild(box.firstChild);
    box.remove();
    at.after(holder);
    if (!inLine(opener) && !opener.querySelector("img") && textOf(opener).trim().length < 20)
      opener.remove();
    n++;
  }
  return n;
}
const wordKey = (t: string) =>
  t
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");

export function removeBoilerplate(root: Document | Element, removed: string[]): void {
  const doc = "documentElement" in root ? root : root.ownerDocument;
  const scope: ParentNode = "documentElement" in root ? root : root;
  // Still in the tree. Not isConnected: after Readability the article is a detached element.
  const live = (e: Element) => (root as Node).contains(e);
  /** Headings whose text was a button's (see below). */
  const tabNames = new Set<Element>();
  /** Such headings by the id of the box their button opens. */
  const opens = new Map<string, Element>();
  const title = pageTitle(doc);
  /** The article's own header (see articleHeader). */
  const ownHeader = (el: Element) => !!title && articleHeader(el, title);
  for (const el of all(
    scope,
    'script, style, template, link, meta, form, button, input, select, textarea, svg, canvas, dialog, nav, [hidden], [aria-hidden="true"], [role="navigation"], [role="banner"], [role="search"], [role="dialog"], [role="alertdialog"], [role="complementary"], [role="contentinfo"]',
  )) {
    if (!live(el)) continue;
    if (tag(el) === "img" && !el.hasAttribute("hidden")) continue;
    // A folded section ("until-found": the browser's find-in-page opens it) is the page's text,
    // set closed to save room, as a <details> is; not a fold in a table (an infobox's long
    // field, a table's extra rows), one that is only a table (a calendar) or one that is
    // mostly links (a folded list of links).
    if (
      el.getAttribute("hidden") === "until-found" &&
      !el.matches(BOILER_TAGS) &&
      !el.closest("table") &&
      !(el.querySelector("table") && !el.querySelector("p")) &&
      linkDensity(el) < FOLD_LINKS
    ) {
      el.removeAttribute("hidden");
      continue;
    }
    // A picture and its caption set in a button that opens the picture larger (W-1805): the
    // figure is the article's, the button only how it behaves. (A button's bare picture is an
    // icon, or a second copy in an index of the figures.)
    if (tag(el) === "button" && holdsFigure(el)) {
      unwrap(el);
      continue;
    }
    // A titled box of prose in the text, folded until the reader opens it (W-1807).
    if (el.getAttribute("aria-hidden") === "true" && foldedBox(el)) {
      el.removeAttribute("aria-hidden");
      continue;
    }
    // So too the answer under a question that is a button, folded by the plain `hidden`: the box
    // right after the heading, that the heading's button names, with a paragraph of prose.
    if (el.hasAttribute("hidden") && foldedAnswer(el, opens.get(el.getAttribute("id") ?? ""))) {
      el.removeAttribute("hidden");
      continue;
    }
    // aria-hidden footnote markers and figure parts stay.
    if (
      el.hasAttribute("aria-hidden") &&
      (KEEP.test(classAndId(el)) ||
        el.querySelector("img, [data-h2e-note], [data-h2e-noteref]") ||
        el.hasAttribute("data-h2e-noteref"))
    )
      continue;
    if (el.closest("[data-h2e-note]") && tag(el) !== "script" && tag(el) !== "style") continue;
    if (tag(el) === "svg" && el.closest("figure")) continue;
    // A button that is a heading's whole text (a fold-out panel's name, a question over its
    // answer; a tab's, "Ingredients") is the heading's text. Of a row of such tab headings
    // only the first is kept: it names the panel shown first, and the rest have no panel
    // beside them (the later panels usually carry their own label).
    const h = tag(el) === "button" ? el.parentElement : null;
    if (h && buttonHeading(h)) {
      const box = el.getAttribute("aria-controls");
      if (box) opens.set(box, h);
      const prev = h.previousElementSibling;
      if (prev && (buttonHeading(prev) || tabNames.has(prev))) {
        tabNames.add(h);
        remove(el);
      } else unwrap(el);
      tabNames.add(h);
      continue;
    }
    // A post header marked as the page banner (role=banner) that holds the title and standfirst.
    if (el.getAttribute("role") === "banner" && ownHeader(el)) continue;
    remove(el);
  }
  const body = "documentElement" in root ? root.body : root;
  if (!body) return;
  // Readability renames the blocks it joins to the text (an aside becomes a div): mark asides
  // so the clean-up after it still knows them.
  for (const a of all(body, "aside")) a.setAttribute("data-h2e-aside", "1");
  const totalText = textOf(body).length || 1;
  const headers: Element[] = [];
  const columns = new Set(textColumns(body));
  for (const el of all(body, "*")) {
    if (!live(el)) continue;
    const t = tag(el);
    if (t === "html" || t === "body" || t === "main" || t === "article") continue;
    if (
      el.hasAttribute("data-h2e-note") ||
      el.hasAttribute("data-h2e-noteref") ||
      el.hasAttribute("data-h2e-embed")
    )
      continue;
    // Code is never boilerplate: a highlighted `print` or `share` is a word of the program.
    if (el.closest("pre")) continue;
    // "with-sidebar", "has-comments": a state of the box (a layout that has a sidebar beside
    // the text), not the sidebar or the comments themselves.
    // An id made from the box's own heading ("import-related-attributes" under "Import-related
    // attributes") names its topic, not its kind.
    // Inside the article's own header (articleHeader), "masthead" names that header's
    // layout ("post-header--masthead", "recipe-masthead__description"), not the site's.
    const inHeader = headers.some((h) => h.contains(el));
    // So does a section heading's own id over a paragraph of prose (headsProse).
    const named = headingSlug(el) || headsProse(el);
    // A figure's block style ("is-style-sidebar": drawn beside the text) is its look, not a
    // sidebar box.
    const ci = (named ? (el.getAttribute("class") ?? "") : classAndId(el))
      .replace(/(^|[\s_])(with|has|beside|next-to|above|below)-[\w-]+/gi, "$1")
      .replace(t === "figure" ? /(^|\s)is-style-[\w-]+/gi : /$^/, "$1")
      .replace(inHeader ? /masthead/gi : /$^/, " ");
    const style = el.getAttribute("style") ?? "";
    if (
      /display\s*:\s*none|visibility\s*:\s*hidden/i.test(style) &&
      !el.querySelector("[data-h2e-note], [data-h2e-noteref]")
    ) {
      // MathML fallbacks are hidden on purpose; their image twin stays.
      remove(el);
      continue;
    }
    // "media__metadata-wrapper" holding a figure caption (a news site's figure) is not a wiki metadata box.
    const captionMeta =
      /metadata/i.test(ci) &&
      !JUNK.test(ci.replace(/metadata/gi, "")) &&
      el.querySelector('figcaption, [itemprop="caption"], [class*="caption"]');
    // A call-to-action box that is an embedded video ("cta-embed-container") is the article's
    // video, shown as its picture and caption.
    const ctaEmbed =
      /(^|[\s_-])cta([\s_-]|$)/i.test(ci) &&
      /embed|video/i.test(ci) &&
      !JUNK.test(ci.replace(/(^|[\s_-])cta(?=[\s_-]|$)/gi, " "));
    // A heading's own words in a link of their own (Sphinx's "toc-backref") are the heading.
    const heading = el.closest("h1, h2, h3, h4, h5, h6");
    const headingText =
      !!heading && heading !== el && textOf(el).length >= textOf(heading).length * 0.5;
    // A link or word that opens a pop-up ("product-modal" on an ingredient's name) inside a line
    // of text: how it behaves, not what it is; the words stay.
    const opensPopup =
      /^(a|span|em|strong|b|i|abbr|button)$/.test(t) &&
      POPUP.test(ci) &&
      !JUNK.test(ci.replace(new RegExp(POPUP.source, "gi"), " ")) &&
      inLine(el);
    const lightbox = isLightbox(el, ci);
    if (
      ci.trim() &&
      JUNK.test(ci) &&
      !KEEP.test(ci) &&
      !captionMeta &&
      !ctaEmbed &&
      !headingText &&
      !opensPopup &&
      !lightbox
    ) {
      const text = textOf(el).length;
      if (el.querySelector("[data-h2e-note], [data-h2e-noteref]")) continue;
      if (ownHeader(el)) {
        headers.push(el);
        continue;
      }
      // The article's own column or a wiki's framed note, whatever it is named.
      if (columns.has(el) || portalText(el, ci, JUNK)) continue;
      if (textSection(el, ci)) {
        el.setAttribute(SECTION_MARK, "");
        continue;
      }
      // A prose paragraph marked "paywall" (Condé Nast) or similar is still the article.
      if (
        t === "p" &&
        text >= 100 &&
        linkDensity(el) < 0.5 &&
        !/newsletter|subscri|sign-?up|sponsor|advert|promo|cookie|consent|comment/i.test(ci)
      )
        continue;
      // A heading, list or short paragraph marked only "paywall" (or "piano") among the
      // article's paragraphs that carry the same mark: the text sent whole and hidden by a
      // script, not a pitch to subscribe.
      if (
        /^(h[1-6]|p|ul|ol|blockquote|figure|table)$/.test(t) &&
        !JUNK.test(ci.replace(/paywall|piano/gi, " ")) &&
        !/subscri|sign.?up|log.?in|abonn|abbona|suscr/i.test(textOf(el)) &&
        [el.previousElementSibling, el.nextElementSibling].some(
          (s) =>
            !!s &&
            tag(s) === "p" &&
            classAndId(s) === classAndId(el) &&
            textOf(s).length >= 100 &&
            linkDensity(s) < 0.5,
        )
      )
        continue;
      // A box marked only "paywall" (or "piano") that holds the text itself, in two or more
      // prose paragraphs: sites send the full article in it and a script hides it.
      if (
        !JUNK.test(ci.replace(/paywall|piano/gi, " ")) &&
        all(el, "p").filter(
          (p) =>
            textOf(p).length >= 100 &&
            linkDensity(p) < 0.5 &&
            !/subscri|sign.?up|log.?in|abonn|abbona|suscr/i.test(textOf(p)),
        ).length >= 2
      )
        continue;
      // One "paywall" box per paragraph: a box marked only so that holds a paragraph or figure (no
      // pitch, no frame), among sibling boxes of the same marks holding paragraphs, one of
      // them prose, or after two or more sibling boxes of the free part of the text that do.
      const paragraphBox = (b: Element) =>
        !!b.querySelector("p, h2, h3, h4, h5, h6, ul, ol, blockquote, figure") &&
        !!textOf(b) &&
        !b.querySelector("iframe, form, button") &&
        !/subscri|sign.?up|log.?in|abonn|abbona|suscr/i.test(textOf(b));
      const boxes = paragraphBox(el)
        ? Array.from(el.parentElement?.children ?? []).filter(
            (b) => classAndId(b) === classAndId(el) && paragraphBox(b),
          )
        : [];
      const proseBox = (b: Element) =>
        all(b, "p").some((p) => textOf(p).length >= 100 && linkDensity(p) < 0.5);
      const freeBefore = (b: Element) => {
        let n = 0;
        for (let s = b.previousElementSibling; s; s = s.previousElementSibling)
          if (tag(s) === tag(b) && classAndId(s) !== classAndId(b) && proseBox(s)) n++;
        return n;
      };
      if (
        !JUNK.test(ci.replace(/paywall|piano/gi, " ")) &&
        boxes.length >= 2 &&
        (boxes.some(proseBox) || freeBefore(el) >= 2)
      )
        continue;
      if (
        text / totalText > 0.3 &&
        !/(^|[\s_-])(comments?|related|footer|sidebar)([\s_-]|$)/i.test(ci)
      )
        continue;
      const paras = all(el, "p").filter((p) => textOf(p).length > 150).length;
      if (paras >= 3 && text > 1200 && !/(^|[\s_-])(comments?|related|recommend)/i.test(ci))
        continue;
      removed.push(`${t}.${ci.trim().split(/\s+/).slice(0, 2).join(".")}`);
      remove(el);
      continue;
    }
    // A post's meta line (date, "gift link", an archive note): the title block says the date
    // and authors already. Only a short line with no paragraphs or pictures in it.
    if (
      /(^|\s)(post|entry|article|story)[-_]meta(\s|$)/i.test(ci) &&
      /^(div|span|p|header|section)$/.test(t) &&
      textOf(el).trim().length < 150 &&
      !el.querySelector("p, img, figure, h1, h2, h3")
    ) {
      removed.push(`${t}.${ci.trim().split(/\s+/)[0]}`);
      remove(el);
      continue;
    }
    if (/^(p|div|section|aside|span|ul|li|h[2-6])$/.test(t)) {
      const text = textOf(el);
      // (A recipe's "15 min", whose unit was kept for its number, is no card's reading time.)
      if (
        text.length < 60 &&
        !el.querySelector(`[${UNIT_MARK}]`) &&
        JUNK_TEXT.test(text.replace(/[:.!…>»→]+$/, "").trim())
      ) {
        // A "Related" heading takes its list with it.
        const next = el.nextElementSibling;
        if (
          /^h[2-6]$/.test(t) &&
          next &&
          /^(ul|ol|div)$/.test(tag(next)) &&
          linkDensity(next) > 0.5
        )
          remove(next);
        removed.push(`text "${text}"`);
        remove(el);
      }
    }
  }
  // A heading's permalink ("¶", "#", "§", "🔗" or nothing, linking to the heading itself), or
  // a link to the heading itself that opens it, whose few words are a label for screen readers
  // ("Link to this heading" beside an icon, hidden by the page's style sheet), before the
  // heading's own words.
  for (const a of all(
    body,
    "h1 a[href^='#'], h2 a[href^='#'], h3 a[href^='#'], h4 a[href^='#'], h5 a[href^='#'], h6 a[href^='#']",
  )) {
    if (!live(a) || a.querySelector("img")) continue;
    if (/^[\s¶#§🔗]*$/u.test(textOf(a))) {
      remove(a);
      continue;
    }
    const h = a.closest("h1, h2, h3, h4, h5, h6");
    const target = (a.getAttribute("href") ?? "").slice(1);
    const own = textOf(a).trim();
    if (!h || !target || own.split(/\s+/).length > 5) continue;
    if (target !== a.getAttribute("id") && target !== h.getAttribute("id")) continue;
    // It opens the heading: no words before it there, and the heading's words after it.
    const text = textOf(h);
    const at = text.indexOf(textOf(a));
    if (at < 0 || /[\p{L}\p{N}]/u.test(text.slice(0, at))) continue;
    if (/[\p{L}\p{N}]/u.test(text.slice(at + textOf(a).length))) remove(a);
  }
  // A menu of four or more links with no blocks inside ("Key events" on a live blog).
  for (const el of all(body, "div, span, p, details")) {
    if (!live(el) || el.closest("[data-h2e-note], li, figure, table")) continue;
    if (el.querySelector("p, li, h1, h2, h3, h4, h5, h6, figure, img, table, blockquote, pre"))
      continue;
    // Links the text before introduces ("here are the finalists:") are the article's own list.
    if (/[:：]\s*$/.test(textOf(el.previousElementSibling))) continue;
    if (all(el, "a").length >= 4 && linkDensity(el) > 0.85 && textOf(el).trim().length >= 40) {
      removed.push(`link menu "${textOf(el).trim().slice(0, 30)}"`);
      remove(el);
    }
  }
  // Inline "related story" links between paragraphs: a paragraph that is one link, in capitals
  // (Fox) or after "Read more:" / "Related:" (and the same in a few other languages).
  for (const p of all(body, "p")) {
    if (!live(p) || p.closest("[data-h2e-note], li, blockquote, figure")) continue;
    const text = textOf(p).replace(/\s+/g, " ").trim();
    if (text.length < 15 || text.length > 220 || linkDensity(p) < 0.8) continue;
    const letters = text.replace(/[^\p{L}]/gu, "");
    const caps =
      /[A-Z]/.test(letters) && letters === letters.toUpperCase() && text.split(" ").length >= 3;
    if (caps || RELATED_PREFIX.test(text)) {
      removed.push(`related link "${text.slice(0, 40)}"`);
      remove(p);
    }
  }
  // Lists that are only links, after a heading or alone at the end (related articles).
  for (const list of all(body, "ul, ol")) {
    if (!live(list) || list.closest("[data-h2e-note]") || list.querySelector("[data-h2e-note]"))
      continue;
    const items = all(list, "li");
    if (
      items.length >= 3 &&
      linkDensity(list) > 0.9 &&
      items.every((li) => textOf(li).length < 140)
    ) {
      const prev = list.previousElementSibling;
      if (
        prev &&
        /^h[2-6]$/.test(tag(prev)) &&
        /related|more|read|popular|recommend|also|latest|trending|see also|external links/i.test(
          textOf(prev),
        )
      ) {
        removed.push(`related list "${textOf(prev)}"`);
        remove(prev);
        remove(list);
      }
    }
  }
  void doc;
}

/** Elements Readability tends to keep from the page's furniture. */
const PITCH =
  /^(enjoying [\p{L}\p{N}\s'’.&-]{1,40}\s?\? (subscribe|sign up|join)\b|(if you (try|make|made) this recipe|did you (make|try) this recipe\?).{0,200}\b(comment|rate|tag|instagram|let us know)|if you (enjoyed|liked|value|appreciate) (this|our) (article|story|post|work|journalism)\b.{0,200}\b(premium|subscri|member|support|donat|patreon|tips?)\b|(did you )?(enjoy|like|love)(ed)? (this|our|the) (newsletter|issue|article|story|post)\?.{0,200}\b(forward|share|subscri|sign up|reply)|want more\b.{0,120}\b(subscri|sign up|newsletter)|was this (e-?mail|newsletter|issue) forwarded to you\b|if you (like|enjoy)(d|ed)? [\p{L}\p{N}\s'’.&-]{1,40}, (sign up|subscribe|join)\b|to support [\p{L}\p{N}\s'’.&-]{1,40}, (visit|become|join|consider)\b.{0,80}\b(patreon|member|donat|subscri)|join (our|the) [\p{L}\s]{0,40}\b(community|members|discord|newsletter)\b|(find|found) this (one )?(an? )?(interesting|useful|helpful|good) read\?.{0,200}\b(share|forward|subscri))/iu;

/** Lines that close a page, not the article: follow prompts, a filing line, a © line. */
const END_CHROME =
  /^(follow topics and authors\b|follow ([\p{L}\p{N}'’.&-]+ ){0,4}on (google news|google|facebook|twitter|x|instagram|whatsapp|telegram|linkedin|youtube|threads|bluesky)\b|(posted|filed) (in|under)\s*:|©)/iu;

/** A note that the page earns from its links: the site's policy, not the article. */
const AFFILIATE =
  /^(\(?disclosure:?\s*)?(this (post|article|page|story) (may )?contains? affiliate links\b|when you (buy|purchase|shop)\b.{0,40}\b(through|via|from) (the )?links?\b.{0,60}\b(earn|commission)|if you (buy|purchase) something (from|through|via) (a|our|one of our) links?\b.{0,60}\b(earn|commission)|we may earn (a )?(small )?commission\b)/i;

/**
 * The same block twice in a row (pages that send a phone and a desktop copy of the standfirst
 * or the lead image): the second goes. Only blocks with some text, or figures of one picture.
 */
export function dropRepeatedBlocks(article: Element, removed: string[]): void {
  // In reading order, each block against the one read just before it (the copy can sit in
  // another wrapper, as when the lead is put back beside Readability's own copy). A picture
  // is a figure or an image on its own; the same picture at another size or crop differs
  // only in its query string.
  const text = (e: Element) => textOf(e).replace(/\s+/g, " ").trim();
  const kind = (e: Element) =>
    tag(e) === "img" || (tag(e) === "p" && !text(e) && e.querySelector("img")) ? "figure" : tag(e);
  const src = (e: Element) =>
    ((tag(e) === "img" ? e : e.querySelector("img"))?.getAttribute("src") ?? "").split("?")[0];
  let prev: Element | undefined;
  for (const el of all(article, "p, figure, h2, h3, blockquote, img")) {
    if (!article.contains(el) || el.parentElement?.closest("p, figure, blockquote")) continue;
    const before = prev;
    prev = el;
    // Text twins sit in different wrappers; the same words twice in one box are the author's.
    // The same picture twice in a row is never meant.
    if (
      !before ||
      kind(before) !== kind(el) ||
      (kind(el) !== "figure" && before.parentElement === el.parentElement)
    )
      continue;
    const t = text(el);
    const same =
      kind(el) === "figure"
        ? !!src(el) && src(el) === src(before) && t === text(before)
        : t.length >= 30 && t === text(before);
    if (same) {
      remove(el);
      prev = before;
      removed.push(`repeated ${tag(el)} "${t.slice(0, 40)}"`);
    }
  }
}

/**
 * Sections and terms whose id is their own words ("import-related-attributes-on-module-objects")
 * hide that id from Readability, which drops any box whose id or class reads like furniture
 * ("related", "comment", "share") however much text it holds, and takes a short one whose id
 * says "author" for the byline. `postClean` gives it back.
 */
/** Words Readability (0.6) reads in a class or id as furniture or a byline. */
const READER_FURNITURE =
  /-ad-|banner|combx|comment|community|disqus|extra|footer|gdpr|header|legends|menu|related|remark|replies|rss|shoutbox|sidebar|skyscraper|social|sponsor|supplemental|pagination|pager|popup|hidden|com-|contact|masthead|media|meta|outbrain|promo|scroll|share|shopping|tags|widget|byline|author|dateline|writtenby/i;
/** Words Readability reads as the article's: such an id only helps its box, and stays. */
const READER_ARTICLE = /article|body|content|entry|main|page|post|text|blog|story/i;

/** Set on a unit that was kept for its number (keepUnits). */
export const UNIT_MARK = "data-h2e-unit";
/** Set on a heading that the page has as an h1 (shieldHeadingIds). */
export const TOP_RANK = "data-h2e-h1";
/** Set on the text a figure's picture names as its description (shieldHeadingIds). */
export const DESCRIPTION = "data-h2e-description";

/**
 * A heading that titles a box of cards for other pages ("More recipes": the heading, then
 * pictures and titles that are all links): the box goes as a whole, heading and all.
 */
function titlesCards(h: Element): boolean {
  const box = h.parentElement;
  if (!box || tag(box) === "body" || tag(box) === "article" || tag(box) === "main") return false;
  const rest = textOf(box).replace(/\s+/g, "").length - textOf(h).replace(/\s+/g, "").length;
  if (rest <= 0 || box.querySelector("p:not(a p)")) return false;
  const linked = all(box, "a")
    .filter((a) => !h.contains(a))
    .reduce((t, a) => t + textOf(a).replace(/\s+/g, "").length, 0);
  return all(box, "a[href]").filter((a) => !h.contains(a)).length >= 2 && linked >= 0.9 * rest;
}

export function shieldHeadingIds(doc: Document): number {
  let n = foldHeadingLabels(doc);
  for (const el of all(doc, "[id]")) {
    const id = el.getAttribute("id") ?? "";
    if (!READER_FURNITURE.test(id) || READER_ARTICLE.test(id)) continue;
    if (!headingSlug(el) && !headsProse(el)) continue;
    el.setAttribute("data-h2e-id", el.getAttribute("id") ?? "");
    el.removeAttribute("id");
    n++;
  }
  // A section heading whose class reads as furniture only by a layout word ("header" in
  // "subheader", "header-anchor", "callout__header"; "scroll" in a scroll-margin utility):
  // Readability drops it as an unlikely candidate, so its section loses its title. Its class
  // is set aside until Readability is done (`restoreClasses`). A heading whose class holds
  // another furniture word ("related", "share", "hidden") is left to it.
  for (const el of all(doc, "h1[class], h2[class], h3[class], h4[class], h5[class], h6[class]")) {
    const cls = el.getAttribute("class") ?? "";
    if (!LAYOUT_FURNITURE.test(cls) || READER_FURNITURE.test(cls.replace(LAYOUT_FURNITURE_G, "")))
      continue;
    if (!textOf(el).trim() || titlesCards(el)) continue;
    el.setAttribute("data-h2e-class", cls);
    el.removeAttribute("class");
    n++;
  }
  // So too the box that holds only such a heading (a fold's "header" box over its body), when
  // paragraphs follow it: a site's header box has none.
  for (const el of all(doc, "div[class], header[class]")) {
    const cls = el.getAttribute("class") ?? "";
    if (!LAYOUT_FURNITURE.test(cls) || READER_FURNITURE.test(cls.replace(LAYOUT_FURNITURE_G, "")))
      continue;
    const h = el.firstElementChild;
    if (h && el.childElementCount === 1 && /^h[2-6]$/.test(tag(h))) {
      const t = textOf(h).trim();
      if (!t || textOf(el).trim() !== t || titlesCards(el)) continue;
      const next = el.nextElementSibling;
      if (!next || !(tag(next) === "p" || next.querySelector("p"))) continue;
      el.setAttribute("data-h2e-class", cls);
      el.removeAttribute("class");
      n++;
      continue;
    }
    // A heading in such a box beside its buttons and links ("Download PDF", a share icon):
    // the heading steps out before the box, which Readability then drops with its buttons.
    if (moveHeadingOut(el)) n++;
  }
  // So too a table of data whose class names its header cells ("plainrowheaders",
  // "sticky-header"): Readability drops the whole table, rows and all. A data table has two or
  // more rows of two or more cells, no table inside and is not mostly links (a layout table
  // of navigation is left to it).
  for (const el of all(doc, "table[class]")) {
    const cls = el.getAttribute("class") ?? "";
    if (!LAYOUT_FURNITURE.test(cls) || READER_FURNITURE.test(cls.replace(LAYOUT_FURNITURE_G, "")))
      continue;
    const rows = all(el, "tr").filter((tr) => all(tr, "td, th").length >= 2);
    if (rows.length < 2 || el.querySelector("table") || linkDensity(el) >= 0.5) continue;
    el.setAttribute("data-h2e-class", cls);
    el.removeAttribute("class");
    n++;
  }
  for (const el of all(doc, "[class]")) {
    const cls = el.getAttribute("class") ?? "";
    if (!isLightbox(el, cls) && !remarkBox(el, cls)) continue;
    el.setAttribute("data-h2e-class", cls);
    el.removeAttribute("class");
    n++;
  }
  // The text's own column, named after the sidebar beside it (holdsPageText).
  for (const el of textColumns(doc)) {
    for (const name of ["id", "class"]) {
      const v = el.getAttribute(name);
      if (!v || !READER_FURNITURE.test(v)) continue;
      el.setAttribute(`data-h2e-${name}`, v);
      el.removeAttribute(name);
      n++;
    }
  }
  // A section of the text that is only named like furniture (textSection): Readability reads its
  // names too.
  for (const el of all(doc, `[${SECTION_MARK}]`)) {
    el.removeAttribute(SECTION_MARK);
    // One whose links are its files' names or its picture's address (listedSection): Readability
    // takes a box with so many for a menu, so its blocks stand beside the text's own.
    if (linkDensity(el) > 0.2) {
      for (const box of [...all(el, "div, section"), el]) {
        const first = box.firstElementChild;
        if (box.id && first && !first.id) first.id = box.id;
        if (![...box.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim()))
          unwrap(box);
      }
      n++;
      continue;
    }
    for (const name of ["id", "class"]) {
      const v = el.getAttribute(name) ?? "";
      if (!READER_FURNITURE.test(v)) continue;
      el.setAttribute(`data-h2e-${name}`, v);
      el.removeAttribute(name);
      n++;
    }
  }
  // Readability sets every h1 as an h2; the page's own rank says that the h2 after it is below
  // it, so the h1 is not an empty section (dropEmptySections).
  for (const el of all(doc, "h1")) el.setAttribute(TOP_RANK, "");
  // And a box with one paragraph becomes that paragraph: the id that a picture names as its
  // description's goes with it (figureText).
  for (const img of all(doc, "figure img[aria-describedby]"))
    for (const id of (img.getAttribute("aria-describedby") ?? "").split(/\s+/)) {
      const box = id ? doc.getElementById(id) : null;
      if (box && img.closest("figure")?.contains(box)) box.setAttribute(DESCRIPTION, "");
      const p = box?.childElementCount === 1 ? box.firstElementChild : null;
      if (p && tag(p) === "p" && box?.hasAttribute(DESCRIPTION)) p.setAttribute(DESCRIPTION, "");
    }
  n += unwrapHeadingWrappers(doc);
  n += headingsIntoBoxes(doc);
  return n;
}

/**
 * A numbered remark of a paper ("Remark 3.2."), set as its theorems are: Readability reads
 * "remark" as readers' comments and drops the box (W-1812). Its class also says theorem, or its
 * own first word is Remark and its class holds no other word of furniture (a comment system
 * names its box for itself, and opens with no such word).
 */
function remarkBox(el: Element, cls: string): boolean {
  if (!/remark/i.test(cls) || !/^(div|section|p|blockquote)$/.test(tag(el))) return false;
  if (el.querySelector("form, textarea, iframe") || linkDensity(el) >= 0.5) return false;
  if (READER_FURNITURE.test(cls.replace(/remarks?/gi, ""))) return false;
  return /theorem/i.test(cls) || /^\s*remarks?\b/i.test(textOf(el));
}

/**
 * A body built of component boxes, one per block ("ComponentWrapper" for each run of
 * paragraphs and each subheading): Readability keeps the boxes of paragraphs as siblings of its
 * pick (same class) but never weighs a box that holds only a heading, so the sections lose their
 * titles. A heading alone in its box (the box's text is the heading's), followed by a box of the
 * same tag and class that holds a prose paragraph, moves into that box, before its first block.
 */
function headingsIntoBoxes(doc: Document): number {
  let n = 0;
  for (const h of all(doc, "h2, h3, h4, h5, h6")) {
    const own = textOf(h).trim();
    if (!own) continue;
    let slot: Element = h;
    while (
      slot.parentElement &&
      !/^(body|main|article)$/.test(tag(slot.parentElement)) &&
      !textBeside(slot.parentElement, slot)
    )
      slot = slot.parentElement;
    if (slot === h) continue;
    const firstBlock = (box: Element) =>
      all(box, "p, ul, ol, blockquote, figure, pre, table").find((b) => !!textOf(b).trim());
    let next = slot.nextElementSibling;
    let first: Element | undefined;
    if (
      next &&
      slot.getAttribute("class")?.trim() &&
      tag(next) === tag(slot) &&
      next.getAttribute("class") === slot.getAttribute("class")
    ) {
      first = firstBlock(next);
      if (first && !all(next, "p").some(prose)) first = undefined;
    } else if (sectionBreak(slot, own)) {
      // A heading set alone in a box between the text's boxes (with a rule, in a "separator"):
      // past boxes with no text (an advert's slot), the next box that opens with a paragraph
      // of prose takes it, whatever its kind, when a paragraph of prose comes before it too.
      // Not a box with a heading of its own: that is the next section (after an empty one).
      while (next && !textOf(next).trim()) next = next.nextElementSibling;
      // Nor a box of one paragraph: Readability reads that box as the paragraph and keeps it
      // beside the heading's box, but not once the heading is in it.
      first =
        next && !next.querySelector(HEADINGS) && all(next, "p").length >= 2
          ? firstBlock(next)
          : undefined;
      if (first && (tag(first) !== "p" || !prose(first))) first = undefined;
    }
    if (!first?.parentElement) continue;
    first.parentElement.insertBefore(h, first);
    slot.remove();
    n++;
  }
  return n;
}

/**
 * A section heading's box between boxes of the text: a heading of a few words (HEAD_WORDS at
 * most, not a pitch) with a paragraph of prose in a box before its own, under the same parent.
 */
function sectionBreak(slot: Element, own: string): boolean {
  if (own.split(/\s+/).length > HEAD_WORDS || BOX_PITCH.test(own)) return false;
  for (let p = slot.previousElementSibling; p; p = p.previousElementSibling)
    if ((tag(p) === "p" && prose(p)) || all(p, "p").some(prose)) return true;
  return false;
}

/**
 * A box (classed as furniture by a layout word) holding one section heading, h2 to h6, and
 * otherwise only links, buttons and parts with no text of their own, followed by the text (a
 * paragraph, or a box or list holding one): the heading moves out before the box. Not a box of
 * cards (titlesCards) nor a heading that is itself a link.
 */
function moveHeadingOut(box: Element): boolean {
  const hs = all(box, HEADINGS);
  const h = hs[0];
  if (!h || hs.length !== 1 || !/^h[2-6]$/.test(tag(h))) return false;
  if (!textOf(h).trim() || h.closest("a") || h.querySelector("a[href]:not([href^='#'])"))
    return false;
  if (titlesCards(box) || box.querySelector("p, ul, ol, table, figure, pre, blockquote"))
    return false;
  const rest = box.cloneNode(true) as Element;
  for (const e of all(rest, `${HEADINGS}, a, button`)) e.remove();
  // Beside the heading, at most its number ("9"), set before it: that joins the heading.
  const num = textOf(rest).replace(/\s+/g, " ").trim();
  if (num && !(/^\p{N}{1,3}\.?$/u.test(num) && headingNumberFirst(box, h, num))) return false;
  const next = box.nextElementSibling;
  if (!next || !(/^(p|ol|ul)$/.test(tag(next)) || next.querySelector("p, ol, ul"))) return false;
  if (num) h.insertBefore(box.ownerDocument.createTextNode(`${num} `), h.firstChild);
  box.before(h);
  return true;
}

/** Whether the number beside a heading in its box (moveHeadingOut) comes before the heading. */
function headingNumberFirst(box: Element, h: Element, num: string): boolean {
  const t = textOf(box).replace(/\s+/g, " ");
  const i = t.indexOf(num);
  return i >= 0 && i < t.indexOf(textOf(h).replace(/\s+/g, " ").trim());
}

/** Furniture words in a heading's class that only say where it sits. */
const LAYOUT_FURNITURE = /header|scroll/i;
const LAYOUT_FURNITURE_G = /header|scroll/gi;

/**
 * A box that only wraps a section heading and its anchor link or copy button (a heading
 * component: the heading, then a "#" link holding an icon): Readability weighs it as a box of
 * no text and drops it, heading and all. The heading takes the box's place; the textless
 * links and buttons go with the box. So too when the heading sits in a box of its own inside
 * that box (a "title" box beside a "button" box).
 */
function unwrapHeadingWrappers(doc: Document): number {
  let n = 0;
  for (const h of all(doc, "h1, h2, h3, h4, h5, h6")) {
    // The heading may sit in a box of its own first ("title" box, beside the "button" box).
    let inner: Element = h;
    while (
      inner.parentElement?.tagName === "DIV" &&
      inner.parentElement.childElementCount === 1 &&
      inner.parentElement.parentElement?.tagName === "DIV" &&
      ![...inner.parentElement.childNodes].some(
        (c) => c.nodeType === 3 && (c.nodeValue ?? "").trim(),
      )
    )
      inner = inner.parentElement;
    const box = inner.parentElement;
    if (box?.tagName !== "DIV" || !box.parentElement) continue;
    const others = [...box.children].filter((c) => c !== inner);
    if (!others.length) continue;
    if (
      [...box.childNodes].some((c) => c.nodeType === 3 && (c.nodeValue ?? "").trim()) ||
      others.some(
        (c) =>
          hasText(c) ||
          !/^(A|SVG|BUTTON|SPAN|DIV)$/i.test(c.tagName) ||
          // A box left empty (a row of tabs whose buttons went), not one holding a picture.
          (c.tagName === "DIV" && c.querySelector(WRAPPER_MEDIA)),
      ) ||
      all(box, "h1, h2, h3, h4, h5, h6").length !== 1
    )
      continue;
    box.replaceWith(h);
    n++;
  }
  return n;
}

/**
 * A label set in a box of its own just before a heading, the two alone in their box ("Section
 * 1 of 4:", "Part 2 –"): it numbers the heading, so it joins it, and the box is the heading's
 * (which the rules for heading boxes after it then unwrap).
 */
function foldHeadingLabels(doc: Document): number {
  let n = 0;
  for (const h of all(doc, HEADINGS)) {
    const label = h.previousElementSibling;
    if (
      !label ||
      h.parentElement?.tagName !== "DIV" ||
      h.parentElement.childElementCount !== 2 ||
      !headingLabel(label)
    )
      continue;
    h.insertBefore(
      doc.createTextNode(`${textOf(label).replace(/\s+/g, " ").trim()} `),
      h.firstChild,
    );
    label.remove();
    n++;
  }
  return n;
}

/**
 * A heading's label box (foldHeadingLabels): a div or span of loose text, no links or
 * blocks, of LABEL_WORDS words at most, that ends in a colon or a dash and holds a number
 * ("Section 1 of 4:", "Part II –").
 */
function headingLabel(el: Element): boolean {
  if (
    !/^(DIV|SPAN)$/.test(el.tagName) ||
    el.querySelector("a, img, p, div, h1, h2, h3, h4, h5, h6")
  )
    return false;
  const t = textOf(el).replace(/\s+/g, " ").trim();
  return (
    !!t &&
    t.split(" ").length <= LABEL_WORDS &&
    /[:：–—-]$/.test(t) &&
    /(\p{N}|\b[IVXLC]+\b)/u.test(t)
  );
}
/** Most words in a heading's label box ("Section 1 of 4:"). */
const LABEL_WORDS = 6;

const HEADINGS = "h1, h2, h3, h4, h5, h6";
const WRAPPER_MEDIA = "img, picture, video, audio, iframe, canvas, svg, object, embed, figure";

/** A class, id or itemprop naming a recipe's ingredients ("recipe-ingredients", "ingredients-list"). */
const INGREDIENTS = /(^|[\s_-])ingredients?([\s_-]|$)|recipeingredient/i;
/** One naming its steps: a recipe's only on a page that declares one, inside a box named for it. */
const STEPS =
  /(^|[\s_-])(instructions?|directions?|method|steps?|preparation)([\s_-]|$)|recipeinstructions/i;
/** One naming a recipe (a recipe plugin's card, schema.org microdata). */
const RECIPE = /(^|[\s_-])recipes?([\s_-]|$)/i;
/** How far up from a list its name may be given ("…-ingredients-container" > group > list). */
const RECIPE_NAME_DEPTH = 4;
/** How many of the elements after a recipe box are marked as following it. */
const RECIPE_FOLLOWERS = 12;

/** An element's class, id and itemprop: what names it. */
const namesOf = (el: Element) => `${classAndId(el)} ${el.getAttribute("itemprop") ?? ""}`;

/** A page that declares a recipe (schema.org Recipe, as JSON-LD or microdata). */
export function declaresRecipe(doc: Document): boolean {
  if (
    all(doc, "[itemtype]").some((e) =>
      /schema\.org\/Recipe\b/i.test(e.getAttribute("itemtype") ?? ""),
    )
  )
    return true;
  return all(doc, 'script[type="application/ld+json"]').some((s) =>
    /"@type"\s*:\s*(\[[^\]]*)?"Recipe"/.test(s.textContent ?? ""),
  );
}

/**
 * A recipe's ingredients and steps, which Readability drops: a recipe card's class names hold
 * words it reads as furniture ("…-recipe-header" round the name and summary, "…-recipe-meta"
 * round servings and time), its ingredient lists are short items, often links to a shop or a
 * glossary ("a little linky"), and a card or tabbed ingredients panel set beside the text's
 * container scores too low to join it. So, before Readability:
 *
 * - every list named for ingredients (by its class, id or itemprop, an item's, or a wrapper's
 *   up to RECIPE_NAME_DEPTH levels), and on a page that declares a recipe every list named
 *   for its steps inside a box named for a recipe, is marked `data-h2e-recipe`; `reader()`
 *   keeps Readability's conditional clean-up off it and the boxes holding it;
 * - the box round such lists named for a recipe (its card: the outermost one, when it holds
 *   under half the page's paragraph words, so never the post itself) is marked
 *   `data-h2e-recipe-box`, and its own and its contents' class names and ids are set aside
 *   (`data-h2e-class`, `data-h2e-id`) until Readability is done, as the bare retry does;
 *   without a card, the outermost box named for ingredients is marked instead.
 *
 * Boilerplate inside a card (print and pin buttons, ratings) was taken out before, by class, and
 * with it the JSON-LD scripts: `declared` is read from the page before that (`declaresRecipe`).
 * `restoreRecipes` (index.ts) puts back a marked box Readability left out.
 */
export function shieldRecipes(doc: Document, declared = declaresRecipe(doc)): number {
  const body = doc.body;
  if (!body) return 0;
  const named = (list: Element, re: RegExp) => {
    if (re.test(namesOf(list)) || [...list.children].some((li) => re.test(namesOf(li))))
      return true;
    let up = list.parentElement;
    for (let i = 0; up && up !== body && i < RECIPE_NAME_DEPTH; i++, up = up.parentElement)
      if (re.test(namesOf(up))) return true;
    return false;
  };
  const inRecipe = (el: Element) => {
    for (let up = el.parentElement; up && up !== body; up = up.parentElement)
      if (
        RECIPE.test(namesOf(up)) ||
        /schema\.org\/Recipe\b/i.test(up.getAttribute("itemtype") ?? "")
      )
        return true;
    return false;
  };
  const lists = all(body, "ul, ol").filter(
    (l) =>
      !l.closest("nav, footer, form") &&
      l.querySelector("li") &&
      textOf(l).trim() &&
      (named(l, INGREDIENTS) || (declared && named(l, STEPS) && inRecipe(l))),
  );
  if (!lists.length) return 0;
  const words = (el: Element) =>
    all(el, "p").reduce((n, p) => n + textOf(p).split(/\s+/).filter(Boolean).length, 0);
  const pageWords = words(body);
  const boxes = new Set<Element>();
  for (const l of lists) {
    l.setAttribute("data-h2e-recipe", "1");
    let card: Element | undefined;
    let panel: Element | undefined;
    for (let up = l.parentElement; up && up !== body; up = up.parentElement) {
      if (words(up) * 2 >= pageWords && words(up) > 0) break;
      const names = namesOf(up);
      if (RECIPE.test(names) || /schema\.org\/Recipe\b/i.test(up.getAttribute("itemtype") ?? ""))
        card = up;
      if (INGREDIENTS.test(names)) panel = up;
    }
    const box = card ?? panel;
    if (box) boxes.add(box);
  }
  // The outermost boxes only.
  const outer = [...boxes].filter((b) => ![...boxes].some((o) => o !== b && o.contains(b)));
  for (const [k, box] of outer.entries()) {
    box.setAttribute("data-h2e-recipe-box", String(k));
    // What follows the box in the page (the method's heading after a tabbed ingredients
    // panel), so that a box put back goes before it rather than into the first step.
    let n = 0;
    for (
      let up: Element | null = box;
      up && up !== body && n < RECIPE_FOLLOWERS;
      up = up.parentElement
    )
      for (
        let sib = up.nextElementSibling;
        sib && n < RECIPE_FOLLOWERS;
        sib = sib.nextElementSibling
      )
        for (const el of [sib, ...all(sib, "*")]) {
          if (n >= RECIPE_FOLLOWERS) break;
          if (el.hasAttribute("data-h2e-follows") || !textOf(el).trim()) continue;
          el.setAttribute("data-h2e-follows", String(k));
          n++;
        }
    for (const el of [box, ...all(box, "[class], [id]")]) {
      if (el.hasAttribute("class")) {
        el.setAttribute("data-h2e-class", el.getAttribute("class") ?? "");
        el.removeAttribute("class");
      }
      if (el.hasAttribute("id")) {
        el.setAttribute("data-h2e-id", el.getAttribute("id") ?? "");
        el.removeAttribute("id");
      }
    }
  }
  return lists.length;
}

/**
 * Class names inside preformatted code, set aside (`data-h2e-code-class`) until Readability is
 * done: it drops elements whose class reads unlikely ("comment", "footer") unless they sit in a
 * table or a `code` element, so a syntax colourer's comment spans in a bare `pre` (`span.
 * ruby-comment`) went, and with them the code's comments. `restoreCodeClasses` puts them back
 * (the sanitiser reads them: line numbers).
 */
export function shieldCodeClasses(doc: Document): number {
  let n = 0;
  for (const pre of all(doc, "pre"))
    for (const el of all(pre, "[class]")) {
      el.setAttribute("data-h2e-code-class", el.getAttribute("class") ?? "");
      el.removeAttribute("class");
      n++;
    }
  return n;
}

/** Class names inside code set aside by `shieldCodeClasses`, put back. */
export function restoreCodeClasses(root: Element): void {
  for (const el of all(root, "[data-h2e-code-class]")) {
    el.setAttribute("class", el.getAttribute("data-h2e-code-class") ?? "");
    el.removeAttribute("data-h2e-code-class");
  }
}

/** Class names set aside before Readability (`shieldRecipes`, the bare retry) put back. */
export function restoreClasses(root: Element): void {
  for (const el of all(root, "[data-h2e-class]")) {
    el.setAttribute("class", el.getAttribute("data-h2e-class") ?? "");
    el.removeAttribute("data-h2e-class");
  }
  for (const el of all(root, "[data-h2e-follows], [data-h2e-recipe], [data-h2e-recipe-box]")) {
    el.removeAttribute("data-h2e-follows");
    el.removeAttribute("data-h2e-recipe");
    el.removeAttribute("data-h2e-recipe-box");
  }
}

/** A box named for the site's promotions: a podcast's tools, a sponsor, a newsletter, jobs. */
const PROMO_BOX =
  /(^|[-_\s])(promos?|promotions?|sponsors?|sponsored|sponsorship|podcasts?|newsletters?|subscribe|subscriptions?|sign-?up|jobs|careers?)([-_\s]|$)/i;
/** The same words inside a name written in camel case ("c-inlineSignup"). */
const PROMO_CAMEL =
  /[a-z](Promos?|Promotions?|Sponsors?|Sponsored|Podcasts?|Newsletters?|Subscribe|Subscriptions?|Sign-?[Uu]p)([-_\s]|$|[A-Z])/;
/** A picture laid over another: a deal badge, a sticker, a ribbon. */
const BADGE_NAME = /(^|[-_\s])(endorsements?|badges?|stickers?|ribbons?)([-_\s]|$)/i;
/** A promotion box holds a short pitch at most. */
const PROMO_BOX_CHARS = 300;
/** A related-story card holds a headline and a line or two, not an item's description. */
const CARD_WORDS = 60;
/** A page of the site's own sign-up, as a link's last path segment. */
const SIGN_UP_PAGE = /\/(newsletters?|subscribe|subscriptions?|sign-?up|join)\/?$/i;
const PROMO_MARK = "data-h2e-promo";
/** A caption that only credits its picture ("(Image credit: X)", "Photo: X", "© X"). */
const CREDIT_ONLY =
  /^[([]?\s*(©|\(c\)|(image|photo(graph)?|picture|illustration)s?\s*(credit|courtesy|by)?\s*[:\-–]|(image |photo |picture )?(credits?|courtesy)\b)/i;
const CREDIT_ONLY_CHARS = 80;

/**
 * Marks, on the page as saved (before Readability takes its boxes apart), the pictures that
 * promote by their boxes, for dropPromoPictures: a badge laid over another picture (no alt
 * text, its own class naming it a badge, sticker or endorsement, another picture in its figure
 * or box), and a picture in a small box named for a promotion (a podcast's tools, a sponsor, a
 * newsletter, jobs). Captioned figures are left alone. W-1310.
 * Then the promotions known by what is around them (W-1322 to W-1327, sponsorPictures).
 */
export function markPromoPictures(doc: Document, pageUrl = ""): void {
  for (const img of all(doc, "img")) {
    const alt = (img.getAttribute("alt") ?? "").trim();
    const box = img.closest("figure, picture")?.parentElement ?? img.parentElement;
    if (
      !alt &&
      BADGE_NAME.test(classAndId(img)) &&
      box &&
      all(box.closest("figure") ?? box, "img").some((o) => o !== img)
    ) {
      img.setAttribute(PROMO_MARK, "badge");
      continue;
    }
    if (img.closest("figure")?.querySelector("figcaption")) continue;
    for (let e = img.parentElement, i = 0; e && tag(e) !== "body" && i < 4; e = e.parentElement) {
      if (textOf(e).length > PROMO_BOX_CHARS) break;
      if (PROMO_BOX.test(classAndId(e)) || PROMO_CAMEL.test(classAndId(e))) {
        img.setAttribute(PROMO_MARK, "promotion");
        break;
      }
      i++;
    }
  }
  sponsorPictures(doc, pageUrl);
}

/**
 * A line that only says what follows is paid for: "Sponsored", "A message from our sponsor",
 * "Brought to you by". Not "Advertisement": it labels an ad's slot, often left empty, with the
 * article going on after it.
 */
const SPONSOR_LABEL =
  /^(sponsored( by| content| post| message)?|(a )?(message|word|note)s? from (our|this week's|today's|the) sponsors?|(today's |this week's |our )?sponsors?|(brought to you|presented|sponsored|supported) by|paid (post|content|partnership)|partner content)\s*:?$/i;
/** The blocks after a sponsor's label that make its message: a title, a picture, a pitch. */
const SPONSOR_BLOCKS = 6;
/** Each of them is a short block: a title, a paragraph, a row of logos. */
const SPONSOR_BLOCK_CHARS = 1000;
const SPONSOR_BLOCK_PICTURES = 6;
/** Of those, the ones before the pitch's text where its picture or logos stand. */
const SPONSOR_PICTURE_BLOCKS = 2;
/** A picture's alt text that is an appeal, not a description ("Support us", "Donate"). */
const PITCH_ALT =
  /^(support|donate|subscribe|join|sign up|follow|become a (member|supporter|patron|subscriber))( (us|now|today|here|our work))?\s*!?$/i;
/** An alt text that ends by naming the picture an advertisement ("… AD"). */
const AD_ALT = /(^|\s)(ad|advert|advertisement|sponsored)$/i;
/** A social network's profile or channel page: a picture-only link there is a "follow us". */
const FOLLOW_HOST =
  /^(www\.|m\.)?(whatsapp\.com|wa\.me|t\.me|telegram\.me|twitter\.com|x\.com|facebook\.com|instagram\.com|youtube\.com|tiktok\.com|linkedin\.com|threads\.(net|com)|bsky\.app|news\.google\.com)$/i;
const FOLLOW_PATH = /^\/((channel|c|company|user|profile|publications)\/[^/]+|@[^/]+|[^/@.]+)\/?$/i;
/** Names on those sites that are pages, not profiles: a video, a search, a share. */
const NOT_PROFILE =
  /^\/(watch|embed|shorts|live|results|search|hashtag|explore|share|sharer|sharing|intent|home|status|p|reel|tv|video|videos|playlist|events?|groups?|pages?|posts?)(\/|$)/i;
/** A query of tracking only (utm_…, ref, igsh): a profile's address may carry one. */
const TRACKING_QUERY = /^(\?((utm_\w+|ref|ref_src|igsh(id)?|si|s)=[^&]*&?)*)?$/i;
/** A section of a site, as a path: one to three short words, no digits, ending in a slash. */
const SECTION_PATH = /^(\/[a-z]+(-[a-z]+)?){1,3}\/$/i;
/** A section badge's alt text names the section in a few words. */
const SECTION_ALT_WORDS = 3;
/** A file name saying the picture is a logo. */
const LOGO_FILE = /(^|[-_.\s])logos?([-_.\s]|\d|$)/i;
/** A pitch beside its art is a short paragraph. */
const PITCH_CHARS = 300;

function siteOf(u: URL): string {
  return u.host.replace(/^www\./, "");
}

function linkUrl(a: Element | null, base: string): URL | undefined {
  const href = a?.getAttribute("href");
  if (!href) return undefined;
  try {
    const u = new URL(href, base || undefined);
    return /^https?:$/.test(u.protocol) ? u : undefined;
  } catch {
    return undefined;
  }
}

/** The element's next sibling element, or its ancestors' next one when it is the last. */
function nextBlock(el: Element): Element | undefined {
  let e: Element | null = el;
  for (let i = 0; e && tag(e) !== "body" && i <= NEXT_BLOCK_LEVELS; e = e.parentElement, i++)
    if (e.nextElementSibling) return e.nextElementSibling;
  return undefined;
}
/** How far up from a closing element its next block is looked for. */
const NEXT_BLOCK_LEVELS = 2;

/**
 * Promotions known by what is around them, on the page as saved (marked for
 * dropPromoPictures; captioned figures and pictures with words in their link stay unless said):
 * - W-1322: a sponsor's message. After a line that only says "Sponsored", "A message from our
 *   sponsor" or "Brought to you by", the pictures in the next two blocks (its banner, its
 *   logos), and, anywhere on the page, a picture-only link to an address the message links to
 *   (the same banner repeated at the top and the foot).
 * - W-1323: an appeal drawn as a picture. A picture whose alt text is an appeal ("Support us",
 *   "Donate"), with every other copy of it on the page; and a picture with no alt text beside a
 *   short paragraph linking to the site's sign-up page (a newsletter's art).
 * - W-1324: a site's logo: a picture with no alt text or caption whose file name says it is a
 *   logo.
 * - W-1325: a section's badge. A picture in a link to a section of the same site (an address of
 *   one to three short words ending in a slash), its alt text a few words: the section's name
 *   ("From the show [Sports]") or its banner. The alt text stays in place of it when the link
 *   has other words.
 * - W-1326: an advertisement named by its alt text ("… AD"), in a picture-only link.
 * - W-1327: a "follow us" banner: a picture-only link to a social network's profile or channel.
 */
function sponsorPictures(doc: Document, pageUrl: string): void {
  let here: URL | undefined;
  try {
    here = new URL(pageUrl);
  } catch {}
  const mark = (img: Element, why: string) => {
    if (!img.hasAttribute(PROMO_MARK)) img.setAttribute(PROMO_MARK, why);
  };
  const captioned = (img: Element) =>
    !!textOf(img.closest("figure")?.querySelector("figcaption") ?? doc.createElement("i")).trim();
  const pictureOnly = (a: Element | null) => !!a && !textOf(a).trim();
  const imgs = all(doc, "img");
  // W-1322: sponsor labels.
  const sponsorLinks = new Set<string>();
  const key = (u: URL) => `${siteOf(u)}${u.pathname.replace(/\/$/, "")}`;
  for (const el of all(doc, "p, h1, h2, h3, h4, h5, h6, div, span, strong, b")) {
    const t = textOf(el).replace(/\s+/g, " ").trim();
    if (!t || t.length > 50 || !SPONSOR_LABEL.test(t)) continue;
    if (el.querySelector("img, picture, svg, p, div, li")) continue;
    // The label's own line: climb to the block that holds only it.
    let line: Element = el;
    while (
      line.parentElement &&
      tag(line.parentElement) !== "body" &&
      textOf(line.parentElement).replace(/\s+/g, " ").trim() === t &&
      !line.parentElement.querySelector("img, picture")
    )
      line = line.parentElement;
    let b = nextBlock(line);
    let prose = false;
    for (let i = 0; b && i < SPONSOR_BLOCKS; i++, b = nextBlock(b)) {
      if (tag(b) === "hr") break;
      const words = textOf(b).trim();
      // An empty slot: the message is not on the page.
      if (i === 0 && !words && tag(b) !== "img" && !b.querySelector("img")) break;
      // A sponsor's message is a few short blocks, not the page's next part.
      if (words.length > SPONSOR_BLOCK_CHARS || all(b, "img").length > SPONSOR_BLOCK_PICTURES)
        break;
      if (i < SPONSOR_PICTURE_BLOCKS && !prose)
        for (const img of [b, ...all(b, "img")].filter((x) => tag(x) === "img"))
          if (!captioned(img)) mark(img, "sponsor picture");
      if (words && !/^h[1-6]$/.test(tag(b))) prose = true;
      // The message ends where another picture stands after its text (a divider, the next part).
      if (prose && !words && b.querySelector("img")) break;
      if (prose && /^h[1-6]$/.test(tag(b))) break;
      for (const a of [b, ...all(b, "a[href]")].filter((x) => tag(x) === "a")) {
        const u = linkUrl(a, pageUrl);
        if (u && (!here || siteOf(u) !== siteOf(here))) sponsorLinks.add(key(u));
      }
    }
  }
  if (sponsorLinks.size)
    for (const img of imgs) {
      const a = img.closest("a[href]");
      const u = linkUrl(a, pageUrl);
      if (u && pictureOnly(a) && sponsorLinks.has(key(u)) && !captioned(img))
        mark(img, "sponsor picture");
    }
  // W-1323: appeals.
  const appeals = new Set<string>();
  for (const img of imgs)
    if (PITCH_ALT.test((img.getAttribute("alt") ?? "").trim()))
      appeals.add(img.getAttribute("src") ?? "");
  appeals.delete("");
  for (const img of imgs) {
    const alt = (img.getAttribute("alt") ?? "").trim();
    if (appeals.has(img.getAttribute("src") ?? "") && !captioned(img)) {
      mark(img, "appeal picture");
      continue;
    }
    if (alt || captioned(img) || !here) continue;
    // A newsletter's art: the block holding only the picture, beside a short sign-up pitch.
    let box: Element = img;
    while (
      box.parentElement &&
      tag(box.parentElement) !== "body" &&
      !textOf(box.parentElement).trim() &&
      all(box.parentElement, "img").length === 1
    )
      box = box.parentElement;
    // (A paragraph: a sign-up box of its own beside a chart has its heading and button, and
    // the picture is the article's.)
    for (const side of [box.previousElementSibling, box.nextElementSibling]) {
      if (!side || tag(side) !== "p" || side.querySelector("img")) continue;
      const t = textOf(side).trim();
      if (!t || t.length > PITCH_CHARS) continue;
      const signUp = all(side, "a[href]").some((a) => {
        const u = linkUrl(a, pageUrl);
        return !!u && siteOf(u) === siteOf(here) && SIGN_UP_PAGE.test(u.pathname);
      });
      if (signUp) {
        mark(img, "newsletter art");
        break;
      }
    }
  }
  for (const img of imgs) {
    if (img.hasAttribute(PROMO_MARK) || captioned(img)) continue;
    const alt = (img.getAttribute("alt") ?? "").trim();
    const a = img.closest("a[href]");
    const to = linkUrl(a, pageUrl);
    // W-1324: a logo.
    const file =
      (img.getAttribute("src") ?? "")
        .replace(/[?#].*$/, "")
        .split("/")
        .pop() ?? "";
    if (!alt && LOGO_FILE.test(decodeSafe(file))) {
      mark(img, "logo");
      continue;
    }
    if (!to || !a) continue;
    // W-1325: a section's badge.
    const count = (t: string) => t.split(/\s+/).filter(Boolean).length;
    const own = textOf(a).trim();
    // Its words: a label beside it in the link ("From the show"), or none at all, not even a
    // caption linking to the same page (a picture's own page, an entry's illustration).
    const badge = own
      ? count(own) <= SECTION_ALT_WORDS && count(alt) <= SECTION_ALT_WORDS
      : !alt &&
        !all(a.parentElement?.parentElement ?? a, "a[href]").some(
          (b) => b !== a && textOf(b).trim() && linkUrl(b, pageUrl)?.href === to.href,
        );
    if (
      here &&
      badge &&
      siteOf(to) === siteOf(here) &&
      SECTION_PATH.test(to.pathname) &&
      to.pathname !== here.pathname &&
      !picturePage(to.href, img, pageUrl, false)
    ) {
      if (own && alt) img.setAttribute("data-h2e-promo-alt", alt);
      mark(img, "section badge");
      continue;
    }
    if (!pictureOnly(a)) continue;
    // W-1326: an advertisement by its alt text.
    if (AD_ALT.test(alt)) {
      mark(img, "advertisement");
      continue;
    }
    // W-1327: a "follow us" banner.
    if (
      FOLLOW_HOST.test(to.host) &&
      FOLLOW_PATH.test(to.pathname) &&
      !NOT_PROFILE.test(to.pathname) &&
      TRACKING_QUERY.test(to.search)
    )
      mark(img, "follow banner");
  }
}

/**
 * Pictures that promote rather than show (W-1310, W-1311), dropped by their markup alone:
 * - a badge laid over the article's picture ("Tech Deals"): no alt text, its own class naming
 *   it a badge, sticker or endorsement, beside another picture in its box;
 * - a picture in a small box named for a promotion (a podcast's tools, a sponsor, a newsletter,
 *   jobs), with no caption;
 * - a heading drawn as a picture (a section's logo): its alt text stands as the heading;
 * - a picture-only link to the site's own sign-up page;
 * - related-story cards: two or more pictures each in a link to another page of the same site
 *   whose words (or a link beside it to the same page) are a headline, in short items. The
 *   headlines stay; their pictures go.
 * The page's lead picture and captioned figures are never touched.
 */
export function dropPromoPictures(article: Element, pageUrl: string, removed: string[]): void {
  let here: URL;
  try {
    here = new URL(pageUrl);
  } catch {
    return;
  }
  const host = (u: URL) => u.host.replace(/^www\./, "");
  const captioned = (img: Element) => !!img.closest("figure")?.querySelector("figcaption");
  const lead = (img: Element) => img.hasAttribute("data-h2e-lead");
  // The picture and the boxes left holding nothing else.
  const drop = (img: Element, why: string) => {
    let at: Element = img;
    while (
      at.parentElement &&
      at.parentElement !== article &&
      /^(picture|figure|a|span|div|p)$/.test(tag(at.parentElement)) &&
      !textOf(at.parentElement).trim() &&
      all(at.parentElement, "img").length === 1
    )
      at = at.parentElement;
    // A figure left with only its caption goes too when that caption repeats another one's or
    // is only a picture credit (a badge's copy of the picture's credit, the picture itself put
    // back later as the lead); a caption that says something stays as text.
    const figure = at.parentElement?.closest("figure");
    remove(at);
    if (figure && article.contains(figure) && !figure.querySelector("img, picture, svg, video")) {
      const said = (figure.textContent ?? "").replace(/\s+/g, " ").trim();
      const twin = [...article.querySelectorAll("figcaption")].some(
        (c) => !figure.contains(c) && (c.textContent ?? "").replace(/\s+/g, " ").trim() === said,
      );
      if (!said || twin || (said.length <= CREDIT_ONLY_CHARS && CREDIT_ONLY.test(said)))
        remove(figure);
    }
    removed.push(why);
  };
  for (const img of all(article, "img")) {
    if (!article.contains(img) || lead(img)) continue;
    // Marked on the page as saved: a badge (even in a captioned figure, over its picture), or
    // a picture in a promotion box.
    const marked = img.getAttribute(PROMO_MARK);
    // A section's badge inside a link with other words: its name stays as words (W-1325).
    const named = img.getAttribute("data-h2e-promo-alt");
    if (marked && named) {
      img.replaceWith(article.ownerDocument.createTextNode(named));
      removed.push(marked);
      continue;
    }
    if (marked) {
      drop(img, marked === "badge" || marked === "promotion" ? `${marked} picture` : marked);
      continue;
    }
    if (captioned(img)) continue;
    const alt = (img.getAttribute("alt") ?? "").trim();
    // A heading drawn as a picture.
    const h = img.closest("h1, h2, h3, h4, h5, h6");
    if (h && !textOf(h).trim() && all(h, "img").length === 1) {
      h.textContent = alt;
      if (!alt) remove(h);
      removed.push("heading picture");
      continue;
    }
    // A picture-only link to the site's sign-up page.
    const a = img.closest("a[href]");
    if (a && !textOf(a).trim()) {
      let to: URL | undefined;
      try {
        to = new URL(a.getAttribute("href") ?? "", here);
      } catch {}
      if (to && host(to) === host(here) && SIGN_UP_PAGE.test(to.pathname)) {
        drop(img, "sign-up banner");
      }
    }
  }
  // Related-story cards.
  const words = (s: string | null | undefined) => (s ?? "").trim().split(/\s+/).filter(Boolean);
  const cards: { img: Element; a: Element }[] = [];
  for (const img of all(article, "img")) {
    if (lead(img) || captioned(img)) continue;
    const a = img.closest("a[href]");
    if (!a) continue;
    let to: URL;
    try {
      to = new URL(a.getAttribute("href") ?? "", here);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(to.protocol) || host(to) !== host(here)) continue;
    if (to.pathname === here.pathname || to.pathname === "/") continue;
    if (/\.(jpe?g|png|gif|webp|avif|svg|tiff?)$/i.test(to.pathname)) continue;
    const href = to.href;
    const same = (b: Element) => {
      try {
        return new URL(b.getAttribute("href") ?? "", here).href === href;
      } catch {
        return false;
      }
    };
    let headline = words(textOf(a)).length >= 3;
    const near = a.parentElement?.parentElement;
    if (!headline && near)
      headline = all(near, "a[href]").some(
        (b) => b !== a && same(b) && words(textOf(b)).length >= 3,
      );
    if (!headline) continue;
    const item = a.closest("li") ?? near ?? a;
    if (words(textOf(item)).length > CARD_WORDS) continue;
    cards.push({ img, a });
  }
  for (const c of cards) {
    const box = c.a.parentElement?.parentElement?.parentElement;
    if (!box || !cards.some((o) => o !== c && box.contains(o.a))) continue;
    if (article.contains(c.img)) drop(c.img, "story card picture");
  }
}

/** Elements that show something, or hold more than a line of words. */
const SHOWS = /^(img|picture|svg|video|audio|iframe|object|embed|canvas|math|table|pre)$/;
/** Blocks: a line is a block with text and none of these inside it. */
const LINE_BLOCKS =
  /^(p|div|section|article|aside|header|footer|figure|figcaption|blockquote|ul|ol|li|dl|dt|dd|table|h[1-6]|pre|hr|details|summary)$/;

/** A title box's name: a block the page styles as its title. */
const TITLE_BOX = /(^|[-_\s])(title|headline|heading)([-_\s]|$)/i;
/** The longest opening line weighed as the title again. */
const TITLE_ECHO_CHARS = 300;
const TITLE_MARK = "data-h2e-titled";

/**
 * Marks, on the page as saved, the short lines its class or id names a title ("page-title"),
 * for dropTitleEcho: Readability may rewrite such a box as a plain paragraph. W-1321.
 */
export function markTitleLines(doc: Document): void {
  for (const el of all(doc, "div, p, span, strong, b")) {
    if (!TITLE_BOX.test(classAndId(el)) || !hasText(el)) continue;
    if (textOf(el).length > TITLE_ECHO_CHARS) continue;
    if (all(el, "*").some((x) => LINE_BLOCKS.test(tag(x)) || SHOWS.test(tag(x)))) continue;
    if (el.closest(`[${TITLE_MARK}]`)) continue;
    // Inside the box: Readability replaces a box of words by a new paragraph of them.
    const mark = el.ownerDocument.createElement("span");
    mark.setAttribute(TITLE_MARK, "");
    while (el.firstChild) mark.appendChild(el.firstChild);
    el.appendChild(mark);
  }
}

/**
 * The article's first block when it says the title again (W-1321): the same words, case,
 * punctuation and a closing full stop aside, as a heading, a paragraph bold as a whole, or a
 * block the page names its title. The title block shows the title already. A first paragraph
 * that only starts with the title's words is the text's, and stays; pictures before it are
 * passed over and stay.
 */
export function dropTitleEcho(article: Element, title: string, removed: string[]): void {
  titleEcho(article, title, removed);
  for (const m of all(article, `[${TITLE_MARK}]`)) unwrap(m);
}

function titleEcho(article: Element, title: string, removed: string[]): void {
  const key = (t: string) =>
    t
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const want = key(title);
  if (!want) return;
  let first = undefined as Element | undefined;
  const find = (n: Element): boolean => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) {
        if ((c.nodeValue ?? "").trim()) return true;
        continue;
      }
      if (c.nodeType !== 1) continue;
      const e = c as Element;
      // Pictures before the text are passed over; a table or code first is the text's start.
      if (/^(figure|img|picture|svg|video|audio|iframe)$/.test(tag(e))) continue;
      if (SHOWS.test(tag(e))) {
        if (hasText(e)) return true;
        continue;
      }
      if (!hasText(e)) continue;
      if (all(e, "*").some((x) => LINE_BLOCKS.test(tag(x)) || SHOWS.test(tag(x)))) {
        if (find(e)) return true;
        continue;
      }
      first = e;
      return true;
    }
    return false;
  };
  find(article);
  if (!first) return;
  const text = textOf(first);
  if (text.length > TITLE_ECHO_CHARS || key(text) !== want) return;
  const bold = all(first, "b, strong").some((b) => textOf(b) === text);
  const named = (() => {
    for (let x: Element | null = first; x && x !== article; x = x.parentElement)
      if (x.hasAttribute(TITLE_MARK) || TITLE_BOX.test(classAndId(x))) return true;
    return all(first, `[${TITLE_MARK}]`).some((m) => textOf(m) === text);
  })();
  if (!/^h[1-6]$/.test(tag(first)) && !bold && !named) return;
  // The boxes it leaves holding nothing go with it.
  let at = first;
  while (
    at.parentElement &&
    at.parentElement !== article &&
    textOf(at.parentElement) === text &&
    !all(at.parentElement, "*").some((x) => SHOWS.test(tag(x)))
  )
    at = at.parentElement;
  remove(at);
  removed.push(`title again "${text.slice(0, 40)}"`);
}

/**
 * A link's query naming a marketing campaign or a discount or promotion code. Not a bare
 * coupon: a roundup of deals links its pictures with the readers' coupon.
 */
const OFFER_LINK = /[?&](utm_campaign|discount_?code|promo_?code)=/i;

export function postClean(article: Element, removed: string[]): void {
  for (const el of all(article, "[data-h2e-id]")) {
    if (!el.hasAttribute("id")) el.setAttribute("id", el.getAttribute("data-h2e-id") ?? "");
    el.removeAttribute("data-h2e-id");
  }
  removeBoilerplate(article, removed);
  // A banner for an offer: a link holding only pictures whose address carries a campaign or a
  // discount code. The site's own promotion, drawn as a picture, never the article's.
  for (const a of all(article, "a[href]")) {
    if (!article.contains(a) || textOf(a).trim() || !a.querySelector("img, picture")) continue;
    if (a.closest("figure")?.querySelector("figcaption")) continue;
    if (!OFFER_LINK.test(a.getAttribute("href") ?? "")) continue;
    remove(a);
    removed.push("offer banner");
  }
  for (const el of all(article, "*")) {
    if (!article.contains(el)) continue;
    if (
      /^(div|section|span|p)$/.test(tag(el)) &&
      !el.textContent?.trim() &&
      !el.querySelector("img, figure, table, pre, hr, br, [data-h2e-note], [id]") &&
      // A highlighted space in code (`<span class="w"> </span>`) is part of the program.
      !el.closest("pre")
    ) {
      // A span of spaces between words ("11.8<span>&nbsp;</span>km/s", a template's no-break
      // space) is the gap between them: it stays as a space.
      if (tag(el) === "span" && el.textContent) el.replaceWith(el.textContent);
      else remove(el);
    }
  }
  for (const el of all(article, "font, center")) unwrap(el);
  // A disclosure that the site earns from its links, wherever it sits.
  for (const p of all(article, "p")) {
    const t = textOf(p).replace(/\s+/g, " ").trim();
    if (t.length < 300 && AFFILIATE.test(t)) {
      remove(p);
      removed.push(`affiliate note "${t.slice(0, 40)}…"`);
    }
  }
  // Other posts as cards: two or more short <article>s side by side inside the article, at
  // least one headed by a link to its page (related posts, "more from"; the clean-up may have
  // emptied the others).
  const short = (e: Element) =>
    tag(e) === "article" && textOf(e).trim().length < 500 && !e.querySelector("[data-h2e-note]");
  const linked = (e: Element) =>
    all(e, "h2, h3, h4, h5").some(
      (h) => !!h.querySelector("a[href]") && linkDensity(h) > 0.8 && textOf(h).trim().length > 0,
    );
  for (const el of all(article, "article")) {
    if (!article.contains(el) || !el.parentElement || !short(el) || !linked(el)) continue;
    const sibs = [...el.parentElement.children].filter((c) => tag(c) === "article");
    if (sibs.length < 2 || !sibs.every(short)) continue;
    for (const c of sibs) remove(c);
    removed.push(`post cards "${textOf(el).trim().slice(0, 30)}"`);
  }
  // An aside closing the article (nothing but empty space after it) with links or headings in
  // it: the site's "explore more" cards or a sign-up box. Asides inside the text (pull
  // quotes, notes) stay.
  for (const el of all(article, "aside, [data-h2e-aside]")) {
    if (
      !article.contains(el) ||
      el.closest("[data-h2e-note]") ||
      el.querySelector("[data-h2e-note]")
    )
      continue;
    if (KEEP.test(classAndId(el)) || !el.querySelector("a[href], h2, h3, h4")) continue;
    let after = "";
    for (let x: Element | null = el; x && x !== article; x = x.parentElement)
      for (let n = x.nextSibling; n; n = n.nextSibling) after += n.textContent ?? "";
    const own = textOf(el).length;
    if (after.trim() || own > 0.4 * (textOf(article).length || 1)) continue;
    remove(el);
    removed.push(`closing aside "${textOf(el).trim().slice(0, 30)}"`);
  }
  // The site's own pitch ("If you enjoyed this article consider joining … Premium … tips are
  // also graciously accepted", "Was this email forwarded to you? Subscribe here"), anywhere;
  // closing lines (`END_CHROME`) in the last four paragraphs.
  const ps = all(article, "p");
  for (const [i, p] of ps.entries()) {
    const t = textOf(p).replace(/\s+/g, " ").trim();
    const last = i >= ps.length - 4;
    if ((PITCH.test(t) && t.length < 400) || (last && END_CHROME.test(t) && t.length < 300)) {
      remove(p);
      removed.push(`pitch "${t.slice(0, 40)}…"`);
    }
  }
  // An author line whose name was a link the clean-up took ("is a senior reporter covering
  // technology…"): the bio box, not the article.
  for (const p of all(article, "p")) {
    const t = textOf(p).replace(/\s+/g, " ").trim();
    if (/^(is|was) (a|an|the)\s/.test(t) && BIO.test(t) && t.length < 300) {
      remove(p);
      removed.push(`author bio "${t.slice(0, 40)}…"`);
    }
  }
  dropRepeatedBlocks(article, removed);
  dropEmptyBrackets(article);
  void isElement;
}

/**
 * Removes brackets left empty once their contents were cleaned away, such as a pronunciation
 * "Tardigrades (/ˈtɑːrdɪɡreɪdz/)" that became "Tardigrades (),", with the space before them.
 * Code, and brackets straight after a word ("map()"), are left alone.
 */
export function dropEmptyBrackets(root: Element): void {
  const texts: Text[] = [];
  const walk = (n: Node) => {
    for (const c of [...n.childNodes]) c.nodeType === 3 ? texts.push(c as Text) : walk(c);
  };
  walk(root);
  // Only after a space: "map()" is a call, not a removed aside.
  // Nor brackets set straight before a word: "a []T" is a type, not an emptied aside.
  const EMPTY = /\s+[([]\s*(?:[,;:·]\s*)*[)\]](?![\p{L}\p{N}_])/gu;
  for (const t of texts) {
    if (!t.parentNode || t.parentElement?.closest("pre, code, kbd, samp")) continue;
    // Join with following text siblings so "(" and ")" split by a removed element meet.
    let next = t.nextSibling;
    while (next && next.nodeType === 3) {
      t.data += (next as Text).data;
      const gone = next;
      next = next.nextSibling;
      gone.parentNode?.removeChild(gone);
    }
    if (EMPTY.test(t.data)) t.data = t.data.replace(EMPTY, "");
    EMPTY.lastIndex = 0;
  }
}

const ITEM_BLOCKS = "h1, h2, h3, h4, h5, h6, p, figure, ul, ol, blockquote, table, pre";

/** Inline content that is not text of its own: kept inside a run of loose text, never alone. */
const LOOSE_SKIP =
  /^(script|style|noscript|template|button|svg|iframe|form|input|select|textarea)$/;

/**
 * An item's content blocks (a definition list whole) in reading order, with the text set loose beside them (sentences
 * and bold labels between `<br>`s, straight inside a wrapper that also holds headings or
 * paragraphs) gathered into paragraphs of their own, so flattening the item does not drop it.
 * A wrapper without blocks of its own (an image's frame, a slide counter, an ad slot) adds
 * nothing, as before, and neither does a run that is only links (a "Buy" button) or only
 * elements with no words of its own (a "Link copied" toast). A wrapper holding a div of loose
 * text deeper down (a code sandbox's console: its message under a title bar) is walked into
 * when the item holds code.
 */
function itemContent(doc: Document, item: Element): Node[] {
  const out: Node[] = [];
  // Loose text deeper down is walked into only in an item holding code (a sandbox's code
  // panes over its console); elsewhere (an author's card) it stays out, as before.
  const blocks = !!item.querySelector("pre");
  // An item whose first words are a link to another page is a card (a teaser, a job ad):
  // its pictures are the card's, not the article's (framedPictures).
  const card = titledByLink(item);
  const walk = (box: Element) => {
    let run: Node[] = [];
    const flush = () => {
      const text = run.map((n) => n.textContent ?? "").join("");
      const linked = run
        .filter((n): n is Element => n.nodeType === 1)
        .map((e) => (tag(e) === "a" ? textOf(e) : all(e, "a").map(textOf).join("")))
        .join("");
      // A "Buy" or "Read more" link beside the item's text is the card's, not the author's;
      // a run that is only elements, with no words set loose (a "Link copied" toast in a
      // span), is the page's widget.
      const loose = run.some((n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent ?? ""));
      // A picture set straight in the item, outside a link (a formula's image, a step's photo).
      const picture = run.some(
        (n) =>
          n.nodeType === 1 &&
          (tag(n as Element) === "img" || (n as Element).querySelector("img")) &&
          !(tag(n as Element) === "a" || (n as Element).querySelector("a img")),
      );
      if (
        picture ||
        (loose && linked.replace(/\s+/g, "").length < text.replace(/\s+/g, "").length)
      ) {
        const p = doc.createElement("p");
        while (run[0] && run[0].nodeName === "BR") run.shift();
        for (const n of run) p.appendChild(n);
        const empty = (n: Node) =>
          !(n.textContent ?? "").trim() &&
          !(
            n.nodeType === 1 &&
            (tag(n as Element) === "img" || (n as Element).querySelector("img"))
          );
        while (p.lastChild && (p.lastChild.nodeName === "BR" || empty(p.lastChild)))
          p.removeChild(p.lastChild);
        out.push(p);
      }
      run = [];
    };
    for (const n of [...box.childNodes]) {
      if (n.nodeType === 3) {
        run.push(n);
        continue;
      }
      if (n.nodeType !== 1) continue;
      const e = n as Element;
      if (e.matches(ITEM_BLOCKS) || tag(e) === "dl") {
        flush();
        out.push(e);
      } else if (
        e.querySelector(ITEM_BLOCKS) ||
        e.querySelector("figcaption") ||
        (tag(e) === "div" && (looseText(e) || (blocks && all(e, "div").some(looseText))))
      ) {
        flush();
        walk(e);
      } else if (tag(e) === "figcaption" && textOf(e).trim() && linkDensity(e) < 0.5) {
        // A caption outside a figure (a video player's): its words, as a paragraph.
        flush();
        const p = doc.createElement("p");
        while (e.firstChild) p.appendChild(e.firstChild);
        out.push(p);
      } else if (/^(div|section|article|aside|header|footer|nav|li|dl|figcaption)$/.test(tag(e))) {
        flush();
        // A picture's frame beside the item's text (an image slot under its caption
        // slot): the picture, as a figure, not nothing.
        if ((tag(e) === "div" || tag(e) === "section") && !card)
          out.push(...framedPictures(doc, e));
      } else if (!LOOSE_SKIP.test(tag(e))) run.push(e);
    }
    flush();
  };
  walk(item);
  return out;
}

/**
 * The pictures in a frame with no text of its own (an image slot, a photo's wrapper)
 * that flattening an item would drop: each picture outside a link to another page, not a
 * person's or the site's mark (an avatar, a logo, an icon), as a figure of its own.
 */
function framedPictures(doc: Document, frame: Element): Element[] {
  if (textOf(frame).trim()) return [];
  const out: Element[] = [];
  for (const img of all(frame, "img[src]")) {
    // (In a link to another page, the frame's or one around it: a card's thumbnail.)
    const href = img.closest("a[href]")?.getAttribute("href");
    if (href && !href.startsWith("#") && !IMAGE_LINK.test(href)) continue;
    if (MARK_PICTURE.test(`${img.getAttribute("class") ?? ""} ${img.getAttribute("alt") ?? ""}`))
      continue;
    const fig = doc.createElement("figure");
    const pic = img.closest("picture");
    fig.appendChild(pic && frame.contains(pic) ? pic : img);
    out.push(fig);
  }
  return out;
}
/** Whether an element's first words are in a link to another page (not an anchor on this one). */
function titledByLink(el: Element): boolean {
  const first = (n: Node): Node | undefined => {
    if (n.nodeType === 3) return /[\p{L}\p{N}]/u.test(n.textContent ?? "") ? n : undefined;
    if (n.nodeType !== 1 || LOOSE_SKIP.test(tag(n as Element))) return undefined;
    for (const c of n.childNodes) {
      const t = first(c);
      if (t) return t;
    }
    return undefined;
  };
  const a = first(el)?.parentElement?.closest("a[href]");
  return !!a && el.contains(a) && !(a.getAttribute("href") ?? "").startsWith("#");
}

/** A link to an image file (a lightbox's full-size picture), not to another page. */
const IMAGE_LINK = /\.(?:jpe?g|png|gif|webp|avif|svg)(?:[?#]|$)/i;
/** A person's or the site's mark rather than the item's picture (framedPictures). */
const MARK_PICTURE = /\b(?:avatar|logo|icon|author|byline|profile)\b/i;

/**
 * A div that is a paragraph in all but name: text set straight inside it (sentences between
 * `<br>`s, a live post's update), LOOSE_LETTERS or more letters outside its block children.
 * A picture's frame, an ad slot or a slide counter ("3 / 12") holds no such text.
 */
function looseText(div: Element): boolean {
  let n = 0;
  for (const c of div.childNodes) {
    if (c.nodeType === 3) n += (c.textContent ?? "").match(/\p{L}/gu)?.length ?? 0;
    else if (
      c.nodeType === 1 &&
      !/^(div|section|article|aside|header|footer|nav|li|dl|figcaption)$/.test(tag(c as Element)) &&
      !LOOSE_SKIP.test(tag(c as Element))
    )
      n += textOf(c).match(/\p{L}/gu)?.length ?? 0;
    if (n >= LOOSE_LETTERS) return true;
  }
  return false;
}
/** Letters a div's loose text holds to be read as a paragraph (looseText). */
const LOOSE_LETTERS = 40;

/**
 * Listicles and galleries put each item in its own deep stack of wrappers ("subbuzz"), with ads
 * between them. Readability scores a few levels up from each paragraph, so it picks one item
 * and drops the rest. When five or more siblings share a class and each holds a paragraph or a
 * heading with some text, each is replaced by its own content blocks (and the loose text set
 * beside them, `itemContent`), so the items' paragraphs become siblings and their common parent
 * wins. A list item keeps its own element, with those blocks inside it.
 */
export function flattenRepeatedItems(doc: Document): number {
  let flattened = 0;
  for (const parent of all(doc, "body *")) {
    if (parent.children.length < 5 || !parent.isConnected) continue;
    const groups = new Map<string, Element[]>();
    for (const c of parent.children) {
      if (!/^(div|section|article|li)$/.test(tag(c))) continue;
      for (const k of (c.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).slice(0, 2)) {
        const g = groups.get(k) ?? [];
        g.push(c);
        groups.set(k, g);
      }
    }
    for (const items of groups.values()) {
      if (items.length < 5) continue;
      const blocks = items.map((it) =>
        all(it, ITEM_BLOCKS).filter((b) => {
          const outer = b.parentElement?.closest(ITEM_BLOCKS);
          return !outer || !it.contains(outer);
        }),
      );
      const withText = blocks.filter((bs) =>
        bs.some((b) => /^(p|h[1-6])$/.test(tag(b)) && textOf(b).trim().length >= 40),
      );
      if (withText.length < 5 || withText.length < items.length * 0.6) continue;
      // Only items that are themselves wrappers (a block inside a nested div).
      if (!blocks.some((bs, i) => bs.some((b) => b.parentElement !== items[i]))) continue;
      // A list item stays one: its content blocks take the place of its wrappers inside it,
      // so a numbered step keeps its label and its text together. An item whose heading
      // links to another page is a card (a job, a related story), set out as before.
      items.forEach((it) => {
        if (!it.isConnected) return;
        if (tag(it) === "li" && !it.querySelector(LINKED_HEADING))
          it.replaceChildren(...itemContent(doc, it));
        else it.replaceWith(...itemContent(doc, it));
      });
      flattened += items.length;
      break;
    }
  }
  return flattened;
}

/**
 * An article body split in two or more boxes of the same tag and class ("post-content" before
 * an ad and again after it, each in its own grid cell or wrapper): Readability scores the
 * paragraphs a few levels up, so it takes one box and leaves the rest. When boxes of one class
 * (none inside another, not all in one parent, their wrappers not all built alike, no
 * boilerplate class, no prose, picture, heading, quote or caption between them outside them) each hold MIN_SPLIT_PROSE or more prose
 * paragraphs and together hold SPLIT_SHARE of the page's prose, the later boxes' content is
 * moved to the end of the first, in page order. Of wrappers around the same boxes, the
 * innermost is taken. Returns the number of boxes joined. Boxes with the text's own wide pictures
 * between them (widePictures) are joined with those pictures, whatever their wrappers and
 * however little text a later box holds.
 */
export function joinSplitBody(doc: Document): number {
  if (!doc.body) return 0;
  const proseOf = (el: Element) => all(el, "p").filter(prose);
  const total = proseOf(doc.body).length;
  if (!total) return 0;
  const groups = new Map<string, Element[]>();
  for (const el of all(doc.body, "div, section, article")) {
    const cls = (el.getAttribute("class") ?? "").trim().replace(/\s+/g, " ");
    if (!cls || JUNK.test(cls)) continue;
    const k = `${tag(el)}.${cls}`;
    const g = groups.get(k) ?? [];
    g.push(el);
    groups.set(k, g);
  }
  let best: { boxes: Element[]; prose: number; wide?: Element[] } | undefined;
  for (const els of groups.values()) {
    if (els.length < 2) continue;
    if (els.some((e, i) => els.some((o, j) => i !== j && o.contains(e)))) continue;
    // Boxes side by side are Readability's to join (with what stands between them).
    if (els.every((e) => e.parentElement === els[0]?.parentElement)) continue;
    // A body split by its own wide pictures: they come along, in their places (W-1921).
    const wide = widePictures(els);
    // (With wide pictures, a wrapper that also holds a sidebar is no better than the text's box.)
    const counts = els.map((e) => proseOf(e).filter((p) => !wide || !p.closest("aside")).length);
    if (!wide) {
      if (textBetween(els)) continue;
      // Boxes in wrappers built alike (a stream of cards, one box in each) are scored together
      // through their common ancestor; a body split by the page sits in wrappers built apart.
      if (new Set(els.map((e) => wrapperPath(e, els))).size < 2) continue;
      if (counts.some((n) => n < MIN_SPLIT_PROSE)) continue;
    }
    const sum = counts.reduce((a, b) => a + b, 0);
    if (sum < SPLIT_SHARE * total) continue;
    // The same paragraphs in wrappers around the boxes: the innermost, whose paragraphs
    // Readability scores together once joined.
    if (
      !best ||
      sum > best.prose ||
      (sum === best.prose && !!best.boxes[0]?.contains(els[0] ?? null))
    )
      best = { boxes: els, prose: sum, wide };
  }
  if (!best) return 0;
  const [first, ...rest] = best.boxes;
  if (!first) return 0;
  const wide = best.wide ?? [];
  for (const box of rest) {
    while (wide[0] && startsBefore(wide[0], box)) first.append(wide.shift() as Element);
    first.append(...Array.from(box.childNodes));
    box.remove();
  }
  return rest.length;
}
/**
 * The pictures set between the boxes of a split body rather than in them (a picture as wide as
 * the page closes the column, and a new one opens after it): whole figures, or wrappers holding
 * only figures, that are children of the boxes' common ancestor, each showing pictures that are
 * not links. Undefined when there is none, when anything else of the text's own stands between
 * the boxes (a sidebar's does not count), or when a box holds neither prose nor a picture, or
 * the first no prose or the page's title.
 */
function widePictures(boxes: Element[]): Element[] | undefined {
  const [first] = boxes;
  const last = boxes[boxes.length - 1];
  let root = first?.parentElement;
  while (root && !root.contains(last ?? null)) root = root.parentElement;
  if (!first || !last || !root) return undefined;
  const wide = Array.from(root.children).filter(
    (c) =>
      startsBefore(first, c) &&
      startsBefore(c, last) &&
      !boxes.some((b) => c.contains(b)) &&
      onlyFigures(c),
  );
  // (A box with the page's title is not one of the text's parts, but a wrapper of the page's.)
  if (!wide.length || !all(first, "p").some(prose) || first.querySelector("h1")) return undefined;
  if (boxes.some((b) => !all(b, "p").some(prose) && !b.querySelector("figure img")))
    return undefined;
  const kept = [...boxes, ...wide, ...all(root, "aside, nav")];
  return textBetween(boxes, kept) ? undefined : wide;
}
/** A figure, or a wrapper with nothing but figures in it, whose pictures are not links. */
function onlyFigures(el: Element): boolean {
  if (/^(aside|nav|article|header|footer)$/.test(tag(el))) return false;
  const figures = tag(el) === "figure" ? [el] : all(el, "figure");
  return (
    figures.length > 0 &&
    figures.every(
      (f) => all(f, "img").length > 0 && all(f, "a").every((a) => !a.querySelector("img")),
    ) &&
    (figures[0] === el ||
      (!JUNK.test(el.getAttribute("class") ?? "") &&
        textOf(el).replace(/\s+/g, "") ===
          figures.map((f) => textOf(f).replace(/\s+/g, "")).join("")))
  );
}
/** The tags and classes of a box's ancestors below the common ancestor of all the boxes. */
function wrapperPath(box: Element, boxes: Element[]): string {
  const path: string[] = [];
  for (let el = box.parentElement; el; el = el.parentElement) {
    if (boxes.every((b) => el?.contains(b))) break;
    path.push(`${tag(el)}.${(el.getAttribute("class") ?? "").trim().replace(/\s+/g, " ")}`);
  }
  return path.join("<");
}
/**
 * Prose, a picture, a heading, a quote or a caption between the boxes of a split body, outside
 * them: the text's own, which joining the boxes would leave behind.
 */
function textBetween(boxes: Element[], known = boxes): boolean {
  const first = boxes[0];
  const last = boxes[boxes.length - 1];
  if (!first || !last) return false;
  return all(
    first.ownerDocument,
    "p, figure, figcaption, img, picture, h2, h3, h4, h5, h6, blockquote",
  ).some(
    (e) =>
      !known.some((b) => b.contains(e)) &&
      (tag(e) !== "p" || prose(e)) &&
      (!/^(h\d|blockquote|figcaption)$/.test(tag(e)) || !!textOf(e).trim()) &&
      startsBefore(first, e) &&
      startsBefore(e, last),
  );
}
/** Prose paragraphs each box of a split body holds. */
const MIN_SPLIT_PROSE = 2;
/** Share of the page's prose paragraphs the boxes of a split body hold together. */
const SPLIT_SHARE = 0.6;

/** Words in a box that ask the reader to do something for the site. */
export const BOX_PITCH =
  /subscri|newsletter|sign(ing)? ?up|log ?in|donat|support (us|our)|become a member|follow us|share this|abonn|suscr/i;

/** A table or code sample, whose words are the subject of the text around it. */
const SAMPLE = "pre, code, table, samp, kbd";

/** Classes inside a box that make it a card for another page or a pull quote. */
const BOX_NOT_TEXT = /pull-?quote|related|teaser|promo|(^|[\s_-])card/i;

/** Runs of four words (lower case, letters and digits only), with how often each occurs. */
export function fourGrams(text: string): Map<string, number> {
  const w = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const m = new Map<string, number>();
  for (let i = 0; i + 4 <= w.length; i++) {
    const g = w.slice(i, i + 4).join(" ");
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** A paragraph of prose: 15 or more words, mostly not links. */
function prose(p: Element): boolean {
  return textOf(p).split(/\s+/).filter(Boolean).length >= 15 && linkDensity(p) < 0.5;
}

/** The page's title as its head gives it (og:title, else <title>), or "". */
function pageTitle(doc: Document | null | undefined): string {
  if (!doc) return "";
  const og = doc.querySelector('meta[property="og:title"], meta[name="og:title"]');
  return (og?.getAttribute("content") || doc.querySelector("title")?.textContent || "").trim();
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * The article's own header, though its class or role reads as the site's ("masthead",
 * role=banner, a "hidden" overflow helper): it holds an h1 whose words are the page's title
 * (TITLE_WORD_SHARE of them in the head's title) and a paragraph of prose (the standfirst,
 * `prose`), and is not mostly links. Its furniture inside (share buttons, ratings, ads) is
 * still removed one piece at a time.
 */
function articleHeader(el: Element, title: string): boolean {
  const h1 = el.querySelector("h1");
  if (!h1 || linkDensity(el) >= 0.5) return false;
  const hw = words(textOf(h1));
  const tw = new Set(words(title));
  if (!hw.length || hw.filter((w) => tw.has(w)).length < TITLE_WORD_SHARE * hw.length) return false;
  return all(el, "p").some((p) => !p.closest("a") && prose(p));
}
/** Share of the h1's words found in the page title for it to be the article's title. */
const TITLE_WORD_SHARE = 0.8;

/** Words of an element's text outside its links. */
function unlinkedWords(el: Element): number {
  const c = el.cloneNode(true) as Element;
  for (const a of all(c, "a[href]")) a.remove();
  return textOf(c)
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * A note or callout box among the text's paragraphs (a docs page's "Note" or "Tip", a recipe's
 * "Serving suggestions"): a few sentences that link to other pages as they go, so a fifth or more
 * of its text is links. Readability's clean-up drops such a box when its class names carry no
 * weight ("low weight and a little linky"); `reader()` (index.ts) gives it the leeway it gives
 * boxes with a weighty class name: links up to half the text. A box is one when it holds
 * MIN_BOX_WORDS words outside its links, in sentences (MIN_NOTE_WORDS when its class names it a
 * note: "info", "tip", "warning" and the like); asks nothing of the reader (BOX_PITCH);
 * is no card for another page (a linked heading, a "related", "teaser", "promo" or "card"
 * class) and holds no form or frame; and sits among the text, which an element holding it
 * (up to BOX_TEXT_LEVELS above it) shows with two or more prose paragraphs of its own.
 */
export function linkedProseBox(box: Element): boolean {
  if (box.querySelector("form, input, select, textarea, iframe, nav, button")) return false;
  if (box.querySelector(LINKED_HEADING)) return false;
  if ([box, ...all(box, "[class]")].some((e) => BOX_NOT_TEXT.test(e.getAttribute("class") ?? "")))
    return false;
  const text = textOf(box).replace(/\s+/g, " ").trim();
  // A box its class names a note ("info", "tip", a docs page's "versionchanged") may be one
  // sentence long, and that sentence may end in a link without a stop.
  const note = NOTE_CLASS.test(classAndId(box)) || CREDIT_LINE.test(text);
  if (BOX_PITCH.test(text) || (!note && !/[.!?。！？]/u.test(text))) return false;
  const least = note ? MIN_NOTE_WORDS : MIN_BOX_WORDS;
  if (unlinkedWords(box) < least) return false;
  let up: Element | null = box.parentElement;
  for (let i = 0; up && i < BOX_TEXT_LEVELS; i++, up = up.parentElement) {
    const paras = all(up, "p").filter((p) => !box.contains(p) && prose(p));
    if (paras.length >= 2) return true;
  }
  return false;
}
/**
 * Words of a class or id that say how a box is laid out or animated, not what it holds: a
 * scrolling story's steps ("scroller__items"), a photo story's slides ("scroll-photo"),
 * a "media" row of picture and text. Readability weighs them as furniture, and its clean-up
 * drops any box with such a weight whatever it holds.
 */
export const NEUTRAL_CLASS_WORDS = /scroll|media/gi;

/**
 * A box of the article's prose that Readability's clean-up would drop by a layout word of its
 * class or id (NEUTRAL_CLASS_WORDS): it holds NEUTRAL_BOX_WORDS words outside its links, in
 * sentences, with links under a third of its text; asks nothing of the reader; is no card for
 * another page and holds no form or frame; and the text's paragraphs stand around it (two or
 * more prose paragraphs outside it in an element up to BOX_TEXT_LEVELS above it).
 */
export function neutralProseBox(box: Element): boolean {
  const names = `${box.getAttribute("class") ?? ""} ${box.getAttribute("id") ?? ""}`;
  NEUTRAL_CLASS_WORDS.lastIndex = 0;
  if (!NEUTRAL_CLASS_WORDS.test(names)) return false;
  NEUTRAL_CLASS_WORDS.lastIndex = 0;
  if (box.querySelector("form, input, select, textarea, iframe, nav, button")) return false;
  if (box.querySelector(LINKED_HEADING) || linkDensity(box) >= 0.3) return false;
  if ([box, ...all(box, "[class]")].some((e) => BOX_NOT_TEXT.test(e.getAttribute("class") ?? "")))
    return false;
  const text = textOf(box).replace(/\s+/g, " ").trim();
  if (BOX_PITCH.test(text) || !/[.!?।。！？]/u.test(text)) return false;
  if (unlinkedWords(box) < NEUTRAL_BOX_WORDS) return false;
  // Past the wrappers that hold only the box (a scrolling story's frame, its figure).
  let slot: Element = box;
  while (slot.parentElement && textOf(slot.parentElement).trim() === textOf(slot).trim())
    slot = slot.parentElement;
  let up: Element | null = slot.parentElement;
  for (let i = 0; up && i < BOX_TEXT_LEVELS; i++, up = up.parentElement) {
    const paras = all(up, "p").filter((p) => !box.contains(p) && prose(p));
    if (paras.length >= 2) return true;
  }
  return false;
}
/**
 * A picture's caption set in a box of its own beside the picture ("image__meta__caption"):
 * Readability weighs its class by the furniture word in it ("meta") and drops it. A box is one
 * when a part of its class names it a caption (or it wraps such a caption, which holds
 * CAPTION_SHARE of its text, and a credit line), it holds words in few links (CAPTION_MAX_CHARS
 * at most, under a third links, or CAPTION_LINKS_PICTURED in a small box with its pictures), no
 * heading, form or frame, asks nothing of the reader, and is
 * no card for another page.
 */
export function captionBox(box: Element): boolean {
  // First the test of size, which most boxes fail, before the walks up and down the page.
  const text = textOf(box).replace(/\s+/g, " ").trim();
  if (!text || text.length > CAPTION_MAX_CHARS) return false;
  const named = (e: Element) =>
    (e.getAttribute("class") ?? "")
      .split(/[\s_-]+/)
      .some((p) => /^(thumb|image|img)?caption$/i.test(p));
  // Or the box round such a caption and its credit line: the caption holds most of its text.
  // Or a box set as a caption by its place: inside a figure's caption, or the only text of a
  // small box with pictures (a gallery item's text under its picture).
  const captioned = captionedPicture(box);
  if (!named(box) && !box.closest("figcaption") && !onlyText(box) && !captioned) {
    const cap = all(box, "[class]").find(named);
    if (!cap || textOf(cap).trim().length < CAPTION_SHARE * textOf(box).trim().length) return false;
  }
  if (box.querySelector("h1, h2, h3, h4, h5, h6, form, input, iframe, button, nav")) return false;
  if ([box, ...all(box, "[class]")].some((e) => BOX_NOT_TEXT.test(e.getAttribute("class") ?? "")))
    return false;
  return (
    /\p{L}{2}/u.test(text) &&
    !BOX_PITCH.test(text) &&
    linkDensity(box) < (captioned || besidePicture(box, text) ? CAPTION_LINKS_PICTURED : 0.3)
  );
}

/**
 * The box holds one figure, a picture with its caption, and no text but that caption (a wiki's
 * panorama frame round its figure): the caption names what is shown.
 */
function captionedPicture(box: Element): boolean {
  const figs = box.tagName.toLowerCase() === "figure" ? [box] : all(box, "figure");
  const fig = figs.length === 1 ? figs[0] : undefined;
  const cap = fig?.querySelector("figcaption");
  if (!fig || !cap || !fig.querySelector("img, picture, svg[role=img]")) return false;
  const norm = (e: Element) => textOf(e).replace(/\s+/g, " ").trim();
  return norm(cap) === norm(box);
}

/**
 * The caption sits in a small box with its pictures (a wiki's multi-picture frame: rows of
 * pictures, then the caption): its links name what is shown, so it may be mostly links.
 */
function besidePicture(box: Element, text: string): boolean {
  let up = box.parentElement;
  for (let i = 0; up && i < 3; i++, up = up.parentElement) {
    if (textOf(up).replace(/\s+/g, " ").trim().length > text.length + 60) return false;
    if (all(up, "img").some((img) => !box.contains(img))) return true;
  }
  return false;
}
/**
 * The box is the only text of a box with pictures, up to 3 levels up (captionBox); not in the
 * site's header, nav or footer, and the pictures are no logo (a masthead's "Got a tip?" line).
 */
function onlyText(box: Element): boolean {
  const text = textOf(box).replace(/\s+/g, " ").trim();
  if (!text || box.closest("header, nav, footer, [role=banner]")) return false;
  const logo = (img: Element) =>
    /logo/i.test(
      ["class", "id", "alt", "src"].map((a) => img.getAttribute(a) ?? "").join(" ") +
        (img.closest("a[href]")?.getAttribute("class") ?? ""),
    );
  let inner = box;
  let up = box.parentElement;
  for (let i = 0; up && i < 3; i++, inner = up, up = up.parentElement) {
    if (textBeside(up, inner)) return false;
    const pics = all(up, "img, picture, svg[role=img]").filter((img) => !box.contains(img));
    if (pics.length) return !pics.some(logo);
  }
  return false;
}
/** Share of links a caption beside its pictures may hold (captionBox). */
const CAPTION_LINKS_PICTURED = 0.8;
/** Longest caption box kept by captionBox. */
const CAPTION_MAX_CHARS = 600;
/** Share of a caption's wrapper's text the caption holds (the rest a credit line). */
const CAPTION_SHARE = 0.6;

/** Words a prose box with a layout class word holds outside its links (neutralProseBox). */
const NEUTRAL_BOX_WORDS = 25;

/** A heading that is a link, or inside one: the title of a card for another page. */
const LINKED_HEADING = "a h1, a h2, a h3, a h4, a h5, a h6, h1 a, h2 a, h3 a, h4 a, h5 a, h6 a";

/**
 * A box of cards: half or more of its headings are links (a timeline whose entries link a
 * name now and then is text).
 */
function cardHeadings(box: Element): boolean {
  const heads = all(box, "h1, h2, h3, h4, h5, h6");
  const linked = heads.filter((h) => h.querySelector("a") || h.closest("a")).length;
  return linked > 0 && linked * 2 >= heads.length;
}
/** Words a linked prose box holds outside its links. */
const MIN_BOX_WORDS = 15;
/** A note box by its class word: a docs page's one-sentence "info" or "tip". */
const NOTE_CLASS =
  /(^|[\s_-])(note|notice|info|tip|hint|warning|caution|important|admonition|callout|version(added|changed|modified)|deprecated)([\s_-]|$)/i;
const MIN_NOTE_WORDS = 6;
/**
 * A line that says where the story comes from ("This story is produced by X in collaboration
 * with Y", "originally published by"): its partners are links, so it reads as links. Weighed
 * as a note (linkedProseBox). W-1313.
 */
const CREDIT_LINE =
  /\b(this (story|article|report|piece|post) (was|is) (co-?)?(produced|published|reported|written)|originally (appeared|published|ran)|republished (from|with|by)|in (collaboration|partnership) with)\b/i;
/** How far above a box the text's paragraphs are looked for (a note inside a list item). */
const BOX_TEXT_LEVELS = 3;

/**
 * Boxes set inside the article's text: a sidebar between two sections of an essay, a "how we
 * did it" note at the end of a report, a fact box in a news story, a note in a docs page. Sites
 * mark them `<aside>` (often with a "sidebar" class), and both Readability (which deletes every
 * aside in what it keeps) and the boilerplate classes then drop prose the author wrote. A box
 * is the text's own when it sits among the text's paragraphs (its container, past wrappers that
 * hold only it, has two or more prose paragraphs of its own, counting those of the sections
 * beside it when the container is a headed section of an essay), holds prose itself (20 or more
 * words in paragraphs or list items, or in loose text when it has neither; few links), carries no form or frame (a copy button on
 * its code is fine), no class word of boilerplate other than "sidebar", no pitch to the reader (in
 * its prose: a "login" in its table or code sample is the subject, not a pitch),
 * is not a card for another page (a linked headline, a "related", "card" or "teaser" class
 * inside) and does not repeat the page's text (a pull quote: half or more of its runs of four
 * words also stand elsewhere on the page, which catches a quote reworded from the text). Such a
 * box becomes a plain `div` marked `data-h2e-box`, without its class, id and role, so neither
 * Readability nor the clean-up takes it; it is set off as a box in the book, unfolded when the
 * page's script folds it shut. A div or section with a "sidebar" class word is weighed the same
 * way (a magazine's timeline box set among the paragraphs) (`aria-hidden`, `hidden` on its text). The page's own sidebars and the "more from" boxes beside the article sit next to the
 * article's container, not among its paragraphs, and stay out.
 */
const SIDE_BOX = 'aside, div[class*="sidebar" i], section[class*="sidebar" i]';

/**
 * The text a reader sees in `root`: no script, style, template or noscript contents. A
 * script-rendered page carries its whole text again as data in a script (a framework's
 * payload), which would make every box read as a quote of the page.
 */
function shownText(root: Element): string {
  const parts: string[] = [];
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) parts.push(c.nodeValue ?? "");
      else if (c.nodeType === 1 && !/^(script|style|template|noscript)$/.test(tag(c as Element)))
        walk(c);
    }
  };
  walk(root);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * A form, field, frame, nav or nested aside in a box (keepTextBoxes). A live code sample is
 * not one: its editor is a textarea over the sample's own code (beside a `pre` in its box), and
 * its preview an empty frame (no src, or a blank one) that the page's script fills.
 */
function formOrFrame(box: Element): boolean {
  return all(box, "form, input, iframe, select, textarea, nav, aside").some((e) => {
    if (tag(e) === "textarea") return !e.parentElement?.querySelector("pre");
    if (tag(e) === "iframe")
      return !!(
        e.getAttribute("srcdoc") || !/^(about:blank)?$/.test((e.getAttribute("src") ?? "").trim())
      );
    return true;
  });
}

/**
 * A list of contacts (keepTextBoxes): CONTACT_ITEMS or more items, each with a phone number
 * (CONTACT_DIGITS or more digits in one run of digits, spaces and dashes) outside its links.
 * W-1312.
 */
export function contactList(box: Element): boolean {
  const items = all(box, "li");
  if (items.length < CONTACT_ITEMS) return false;
  return items.every((li) => {
    const c = li.cloneNode(true) as Element;
    for (const a of all(c, "a[href]")) a.remove();
    return (textOf(c).match(/\+?\d[\d\s().-]*\d/g) ?? []).some(
      (m) => m.replace(/\D/g, "").length >= CONTACT_DIGITS,
    );
  });
}
/** Fewest items in a list of contacts, and fewest digits in a phone number (contactList). */
const CONTACT_ITEMS = 2;
const CONTACT_DIGITS = 6;
/** The share of a list of contacts its links (the names) may hold (keepTextBoxes). */
const CONTACT_LINKS = 0.7;

export function keepTextBoxes(doc: Document): number {
  let kept = 0;
  let page: Map<string, number> | undefined;
  // The page's text outside its asides and kept boxes, and each aside's text (as the box is
  // read below), for the test of a quote.
  let outside: Map<string, number> | undefined;
  const asides = all(doc, "aside").map((a) => textOf(a).replace(/\s+/g, " ").trim());
  for (const box of all(doc, SIDE_BOX)) {
    if (!box.isConnected || box.parentElement?.closest("aside, [data-h2e-box]")) continue;
    // A div classed as a sidebar box of the text (a timeline set beside it), not the page's.
    if (tag(box) !== "aside" && (box.closest("aside") || box.querySelector(SIDE_BOX))) continue;
    if (formOrFrame(box)) continue;
    if ([box, ...all(box, "[class]")].some((e) => BOX_NOT_TEXT.test(e.getAttribute("class") ?? "")))
      continue;
    if (cardHeadings(box)) continue;
    const ci = classAndId(box).replace(/(^|[\s_-])sidebar(?=[\s_-]|$)/gi, " ");
    if (ci.trim() && JUNK.test(ci)) continue;
    const text = textOf(box).replace(/\s+/g, " ").trim();
    // A pitch is in the box's prose: "login" in a table or code sample is the subject.
    let prosy = text;
    if (box.querySelector(SAMPLE)) {
      const c = box.cloneNode(true) as Element;
      for (const e of all(c, SAMPLE)) e.remove();
      prosy = textOf(c);
    }
    if (BOX_PITCH.test(prosy)) continue;
    // A picture set beside the text in a sidebar box, with its caption and credit.
    if (pictureBox(box)) {
      if (besideProse(box) < 2) continue;
      box.replaceWith(pictureFigure(doc, box));
      kept++;
      continue;
    }
    const own = all(box, "p, li").filter((p) => !p.querySelector("p, li"));
    const count = (t: string) => t.split(/\s+/).filter(Boolean).length;
    let words = own.reduce((n, p) => n + count(textOf(p)), 0);
    // A box written as loose text with line breaks, no paragraphs: its words outside headings.
    if (!own.length)
      words =
        count(text) - all(box, "h1, h2, h3, h4, h5, h6").reduce((n, h) => n + count(textOf(h)), 0);
    // A note by its class or label ("Note", "Tip"): a sentence will do, as for linkedProseBox.
    const note = NOTE_CLASS.test(`${classAndId(box)} ${box.getAttribute("aria-label") ?? ""}`);
    // A margin note of a sentence or two in loose text that credits its source by a link: up
    // to half links, with MIN_NOTE_WORDS words of its own.
    const unlinked = count(text) - all(box, "a").reduce((n, a) => n + count(textOf(a)), 0);
    const loose = !own.length && words >= MIN_BOX_WORDS && unlinked >= MIN_NOTE_WORDS;
    const density = linkDensity(box);
    // A list of places to call (a helpline box): each item names one by a link and gives its
    // number. The numbers are the text.
    const contacts = contactList(box) && density < CONTACT_LINKS;
    if (density > 0.3 && !(loose && density < 0.5) && !contacts) continue;
    // A quote marked as an aside: the text round it may be loose, and the quote short.
    const quote = quoteAside(box);
    if (!quote && words < (note ? MIN_NOTE_WORDS : loose ? MIN_BOX_WORDS : 20)) continue;
    let slot: Element = box;
    while (
      slot.parentElement &&
      tag(slot.parentElement) !== "body" &&
      textOf(slot.parentElement).trim().length === textOf(slot).trim().length
    )
      slot = slot.parentElement;
    const container = slot.parentElement;
    if (!container) continue;
    // An essay in sections: the box sits between the sections of a headed section, and their
    // paragraphs are the text around it.
    const around = [...container.children];
    if (tag(container) === "section" && around.some((c) => /^h[1-6]$/.test(tag(c))))
      for (const c of [...around])
        if (tag(c) === "section" && c !== slot) around.push(...c.children);
    const paras = around.filter((c) => tag(c) === "p" && prose(c));
    // A note needs fewer: one paragraph of prose beside it, or none in a list's step.
    if (!quote && paras.length < (note ? (tag(container) === "li" ? 0 : 1) : 2)) continue;
    const mine = fourGrams(text);
    let repeated = 0;
    if (tag(box) === "aside") {
      // An aside quotes the text, not another aside far from it: two margin notes worded
      // alike ("The chart starts in 2020 …" beside two charts) are both the author's. The same
      // aside twice (one for each screen size), or two versions of one note side by side (one
      // shown as the reader's browser allows), are still copies.
      if (asides.filter((t) => t === text).length > 1) continue;
      outside ??= (() => {
        const c = (doc.body ?? doc.documentElement).cloneNode(true) as Element;
        for (const e of all(c, "aside, [data-h2e-box]")) e.remove();
        return fourGrams(shownText(c));
      })();
      const near = [wordedSibling(slot, -1), wordedSibling(slot, 1)]
        .filter(
          (e): e is Element =>
            !!e &&
            (e.matches("aside, [data-h2e-box]") || !!e.querySelector("aside, [data-h2e-box]")),
        )
        .map((e) => fourGrams(textOf(e)));
      for (const [g, n] of mine) if (outside.has(g) || near.some((m) => m.has(g))) repeated += n;
    } else {
      page ??= fourGrams(shownText(doc.body ?? doc.documentElement));
      for (const [g, n] of mine) if ((page.get(g) ?? 0) > n) repeated += n;
    }
    const runs = [...mine.values()].reduce((a, b) => a + b, 0);
    if (runs && repeated * 2 >= runs) continue;
    if (quote) {
      unwrap(box);
      kept++;
      continue;
    }
    const div = doc.createElement("div");
    div.setAttribute("data-h2e-box", "1");
    // The box's title set in a box of its own just before it (a heading and a line of dek).
    const title = slot.previousElementSibling;
    if (title && titleBox(title, box)) {
      while (title.firstChild) div.appendChild(title.firstChild);
      title.remove();
    }
    while (box.firstChild) div.appendChild(box.firstChild);
    // A fact box folded shut by the page's script: its text is shown in the book.
    for (const e of all(div, "[aria-hidden], [hidden]"))
      if (textOf(e).trim()) {
        e.removeAttribute("aria-hidden");
        e.removeAttribute("hidden");
      }
    box.replaceWith(div);
    kept++;
  }
  return kept;
}

/**
 * A button that opens a dialog or a lightbox: `aria-haspopup`, or an attribute or class naming
 * a modal, lightbox, dialog or gallery ("data-toggle=modal").
 */
function opensLarger(button: Element): boolean {
  if (button.hasAttribute("aria-haspopup")) return true;
  return [...button.attributes].some(
    (a) => a.name !== "aria-label" && /modal|lightbox|dialog|gallery/i.test(a.value),
  );
}

/** The nearest element before (-1) or after (1) `el` that holds words, if any. */
function wordedSibling(el: Element, dir: -1 | 1): Element | undefined {
  let e = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
  while (e && !/[\p{L}\p{N}]/u.test(textOf(e)))
    e = dir < 0 ? e.previousElementSibling : e.nextElementSibling;
  return e ?? undefined;
}

/** Prose paragraphs beside a box (keepTextBoxes' test, past wrappers that hold only it). */
function besideProse(box: Element): number {
  let slot: Element = box;
  while (
    slot.parentElement &&
    tag(slot.parentElement) !== "body" &&
    textOf(slot.parentElement).trim().length === textOf(slot).trim().length
  )
    slot = slot.parentElement;
  const container = slot.parentElement;
  return container ? [...container.children].filter((c) => tag(c) === "p" && prose(c)).length : 0;
}

/**
 * A figure's caption that the clean-up would take for something else: one hidden from screen
 * readers because the picture's description says the same (the eye reads it), and words in the
 * figure's own `<footer>` (a caption, or the credit after the caption).
 */
export function figureCaptions(doc: Document): void {
  for (const fig of all(doc, "figure")) {
    if (!fig.querySelector("img")) continue;
    const said = (e: Element) => !!textOf(e).trim();
    const caps = all(fig, "figcaption").filter(said);
    // With a second caption that is not hidden, the hidden one is its copy for other screens.
    if (caps.length === 1)
      for (const e of [caps[0] as Element, ...all(caps[0] as Element, "[aria-hidden]")])
        if (said(e)) e.removeAttribute("aria-hidden");
    const feet = all(fig, "footer").filter((f) => said(f) && !f.closest("blockquote"));
    const foot = feet[0];
    if (!foot || feet.length > 1 || caps.length > 1) continue;
    if (foot.querySelector("img, ul, ol, table") || linkDensity(foot) > 0.5) continue;
    const cap = caps[0] ?? doc.createElement("figcaption");
    // Its paragraphs run on: as paragraphs they would weigh in the search for the text's box.
    for (const p of all(foot, "p, div").reverse()) {
      const span = doc.createElement("span");
      while (p.firstChild) span.appendChild(p.firstChild);
      p.replaceWith(span, doc.createTextNode(" "));
    }
    if (said(cap)) cap.appendChild(doc.createTextNode(" "));
    while (foot.firstChild) cap.appendChild(foot.firstChild);
    if (caps[0]) foot.remove();
    else foot.replaceWith(cap);
  }
}

/**
 * A sidebar box that is a picture beside the text: one picture, no heading, list or table, a
 * caption and credit of PICTURE_BOX_WORDS words at most, few links.
 */
function pictureBox(box: Element): boolean {
  if (all(box, "img").length !== 1 || box.querySelector("h1, h2, h3, h4, h5, h6, ul, ol, table"))
    return false;
  if (box.querySelector("figure")) return false;
  const words = textOf(box).split(/\s+/).filter(Boolean).length;
  return words <= PICTURE_BOX_WORDS && linkDensity(box) < 0.3;
}
/** Most words in a picture box's caption and credit (pictureBox). */
const PICTURE_BOX_WORDS = 60;

/** A picture box as a figure: the picture, then its text as the caption. */
function pictureFigure(doc: Document, box: Element): Element {
  const fig = doc.createElement("figure");
  const img = box.querySelector("img") as Element;
  const pic = img.closest("picture");
  fig.appendChild(pic && box.contains(pic) ? pic : img);
  const cap = doc.createElement("figcaption");
  for (const n of [...box.childNodes]) {
    if (!(n.textContent ?? "").trim()) continue;
    if (cap.childNodes.length) cap.appendChild(doc.createTextNode(" "));
    // Paragraphs inside become the caption's lines run on.
    const el = n.nodeType === 1 ? (n as Element) : undefined;
    if (el && all(el, "p").length)
      for (const p of all(el, "p")) {
        const span = doc.createElement("span");
        while (p.firstChild) span.appendChild(p.firstChild);
        p.replaceWith(span);
      }
    cap.appendChild(n);
  }
  if (cap.childNodes.length) fig.appendChild(cap);
  return fig;
}

/**
 * The title of a text box set in a box of its own right before it: the same tag and class,
 * a heading and at most one short line (TITLE_BOX_WORDS words) besides, no picture, few links.
 */
function titleBox(el: Element, box: Element): boolean {
  const cls = (e: Element) => (e.getAttribute("class") ?? "").trim().replace(/\s+/g, " ");
  if (tag(el) !== tag(box) || !cls(el) || cls(el) !== cls(box)) return false;
  const kids = [...el.children];
  const head = kids[0];
  if (!head || !/^h[2-6]$/.test(tag(head)) || kids.length > 2 || el.querySelector("img"))
    return false;
  const rest = kids[1];
  if (
    rest &&
    (tag(rest) !== "p" || textOf(rest).split(/\s+/).filter(Boolean).length > TITLE_BOX_WORDS)
  )
    return false;
  return linkDensity(el) < 0.3;
}
/** Most words in a title box's line (titleBox). */
const TITLE_BOX_WORDS = 25;

/**
 * Icons set in a line of text (a flag before a country's name, a file-type mark before a link):
 * an image whose declared width and height are both 32 or less, outside a figure, in a list
 * item, definition, cell or paragraph that has words of its own. The book leaves such icons out
 * (sanitise drops small pictures), and Readability counts them as pictures, so a list of prose
 * items each led by a flag reads to it as a gallery and goes. Emoji and maths images are words
 * and stay.
 *
 * A link's screen-reader label set in an element of its own inside it ("(opens in new tab)",
 * "external link"): a book has no tabs, and drawn as text it runs into the link's words. Only a
 * label that is the element's whole text goes, and only beside the link's own words.
 */
export function dropIcons(doc: Document): number {
  let n = 0;
  for (const el of all(doc, "a[href] *")) {
    const label = textOf(el);
    if (!el.isConnected || !LINK_LABEL.test(label)) continue;
    // Not the link's only words.
    const a = el.closest("a[href]");
    if (!a || !/[\p{L}\p{N}]/u.test(textOf(a).replace(label, ""))) continue;
    el.remove();
    n++;
  }
  for (const img of all(doc, "img[width][height]")) {
    const w = Number.parseInt(img.getAttribute("width") ?? "", 10);
    const h = Number.parseInt(img.getAttribute("height") ?? "", 10);
    if (!(w > 0 && h > 0 && w <= ICON_SIZE && h <= ICON_SIZE)) continue;
    if (img.closest("figure")) continue;
    const src = img.getAttribute("src") ?? "";
    if (/emoji|smiley|math/i.test(`${img.getAttribute("class") ?? ""} ${src}`)) continue;
    if (img.hasAttribute("data-h2e-math")) continue;
    if (TEX_SIGN.test((img.getAttribute("alt") ?? "").trim())) continue;
    const line = img.closest("li, dd, dt, td, th, p");
    if (!line || !/\p{L}/u.test(textOf(line))) continue;
    img.remove();
    n++;
  }
  return n;
}
const ICON_SIZE = 32;
/** A link's label for screen readers (dropIcons). */
const LINK_LABEL =
  /^[([]?\s*(?:(?:opens?|opening)\s+in\s+(?:a\s+)?new\s+(?:tab|window)|external\s+link|(?:this\s+)?link\s+is\s+external)\s*[.)\]]?$/i;

/**
 * A picture set in a small table with its caption in a row of its own (a wiki's annotated
 * diagram: one row holding the picture and its labels, the next the caption): Readability
 * weighs the labels' links and drops the table, caption and all. A table of PICTURE_TABLE_ROWS
 * rows or fewer, one cell each and no header cell, with one picture in one cell and words of
 * no more than CAPTION_MAX_CHARS in the others, becomes a figure: the picture's cell, then the
 * others as its caption.
 */
export function pictureTables(doc: Document): number {
  let made = 0;
  for (const table of all(doc, "table")) {
    if (!table.isConnected || table.closest("figure") || table.querySelector("table, th, pre"))
      continue;
    const rows = all(table, "tr");
    if (rows.length < 2 || rows.length > PICTURE_TABLE_ROWS) continue;
    const cells = rows.map((tr) => [...tr.children].filter((c) => tag(c) === "td"));
    if (cells.some((c) => c.length !== 1)) continue;
    const tds = cells.map((c) => c[0] as Element);
    const pictured = tds.filter((td) => td.querySelector("img, picture, [role=img]"));
    if (pictured.length !== 1 || all(table, "img").length > 1) continue;
    const pic = pictured[0] as Element;
    const rest = tds.filter((td) => td !== pic);
    const cap = rest
      .map((td) => textOf(td).replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join(" ");
    if (!cap || cap.length > CAPTION_MAX_CHARS || !/\p{L}{2}/u.test(cap)) continue;
    const figure = doc.createElement("figure");
    for (const c of [...pic.childNodes]) figure.appendChild(c);
    const fc = doc.createElement("figcaption");
    for (const td of rest) {
      if (fc.childNodes.length) fc.appendChild(doc.createTextNode(" "));
      for (const c of [...td.childNodes]) fc.appendChild(c);
    }
    figure.appendChild(fc);
    table.replaceWith(figure);
    made++;
  }
  return made;
}
/** Most rows of a picture's table made a figure (pictureTables). */
const PICTURE_TABLE_ROWS = 3;

interface Branch {
  label: Element;
  sub?: Element;
  body: Element;
  tree?: Branch[];
}

/**
 * The branches of a table drawn as one fork of a tree (a cladogram's template: each branch a
 * row of a label cell, drawn as the branch's line by its borders, and a cell spanning two rows
 * for what the branch leads to, then a row of one cell under the label for a second label), or
 * undefined. What a branch leads to is a leaf (names, pictures) or one table of the same shape.
 */
function treeFork(table: Element): Branch[] | undefined {
  const rows: Element[] = [];
  for (const c of [...table.children]) {
    const t = tag(c);
    if (t === "tr") rows.push(c);
    else if (t === "tbody" || t === "thead" || t === "tfoot")
      rows.push(...[...c.children].filter((r) => tag(r) === "tr"));
    else if (t !== "caption" && t !== "colgroup") return undefined;
  }
  const branches: Branch[] = [];
  for (const tr of rows) {
    const cells = [...tr.children];
    if (cells.some((c) => tag(c) !== "td")) return undefined;
    if (cells.length === 2 && Number((cells[1] as Element).getAttribute("rowspan")) === 2) {
      const [label, body] = cells as [Element, Element];
      if (label.querySelector("table") || textOf(label).trim().length > TREE_LABEL_CHARS)
        return undefined;
      const inner = all(body, "table").filter((t) => t.parentElement?.closest("table") === table);
      let tree: Branch[] | undefined;
      if (inner.length > 1) return undefined;
      if (inner.length === 1) {
        tree = treeFork(inner[0] as Element);
        if (!tree) return undefined;
      }
      branches.push({ label, body, ...(tree ? { tree } : {}) });
    } else if (cells.length === 1 && branches.length) {
      const last = branches[branches.length - 1] as Branch;
      const sub = cells[0] as Element;
      if (last.sub || sub.querySelector("table") || textOf(sub).trim().length > TREE_LABEL_CHARS)
        return undefined;
      last.sub = sub;
    } else if (cells.length) return undefined;
  }
  return branches.length ? branches : undefined;
}
/** Longest label on a tree's branch (treeTables). */
const TREE_LABEL_CHARS = 120;

/**
 * A gallery of thumbnails in a list (an encyclopedia's "Images" strip, a news photo's further
 * shots): each item one picture and at most a short caption, the picture or caption linking to
 * the picture itself or its own page. Readability drops such a list for its links. Its items
 * become figures (the caption as words, the links gone), so they are kept and put back
 * (restoreFigures) like any figure. A list of cards for other pages is not one: a card's link
 * leads to an article, and its headline makes a longer caption.
 *
 * A link leads to a picture when its address is a picture file, when a folder on its path names
 * pictures ("photo", "image", "gallery" …), or when its page's name and the picture's file name
 * share a stem of GALLERY_STEM characters ("…/photo/AB123.html" for "…/hw120/AB123.jpg"). Most
 * of the linked items must lead to pictures, and none may lead elsewhere off the site.
 */
export function pictureGalleries(doc: Document, pageUrl: string): number {
  let made = 0;
  const host = (u: string) => {
    try {
      return new URL(u, pageUrl).host;
    } catch {
      return "";
    }
  };
  for (const list of all(doc, "ul, ol")) {
    if (!list.isConnected || list.closest(`nav, header, footer, figure, [${TREE_MARK}]`)) continue;
    const items = [...list.children];
    if (items.length < 2 || items.some((li) => tag(li) !== "li")) continue;
    const pictures = items.map((li) => all(li, "img"));
    if (pictures.some((p) => p.length !== 1)) continue;
    // Each picture in a button of no words that opens it larger (a slider of thumbnails, the
    // full size shown in a lightbox: the button says it opens a dialog), with no link: the
    // gallery's pictures, not a row of icon buttons.
    const opens = items.every((li, k) => {
      const buttons = all(li, "button");
      const button = buttons[0];
      const img = pictures[k]?.[0] as Element;
      return (
        buttons.length === 1 &&
        !!button?.contains(img) &&
        !/[\p{L}\p{N}]/u.test(textOf(button)) &&
        opensLarger(button) &&
        !li.querySelector("a[href]")
      );
    });
    const short = items.every(
      (li) =>
        !li.querySelector(
          `h1, h2, h3, h4, h5, h6, p, ul, ol, time, form${opens ? "" : ", button"}`,
        ) && words(textOf(li)).length <= GALLERY_CAPTION_WORDS,
    );
    if (!short) continue;
    let linked = 0;
    let toPicture = 0;
    let away = false;
    for (const [k, li] of items.entries()) {
      const img = pictures[k]?.[0] as Element;
      const links = all(li, "a[href]");
      if (!links.length) continue;
      linked++;
      if (links.some((a) => host(a.getAttribute("href") ?? "") !== host(pageUrl))) away = true;
      if (links.every((a) => picturePage(a.getAttribute("href") ?? "", img, pageUrl))) toPicture++;
    }
    if (!opens && (away || !linked || toPicture * 2 <= linked)) continue;
    // The list stays (an item a figure): a box of figures alone reads to Readability as a
    // paragraph of pictures, which it drops.
    list.setAttribute(GALLERY_MARK, "1");
    for (const [k, li] of items.entries()) {
      const img = pictures[k]?.[0] as Element;
      const caption = spacedText(li).replace(/\s+/g, " ").trim();
      const figure = doc.createElement("figure");
      figure.setAttribute(GALLERY_MARK, "1");
      figure.appendChild(img);
      if (/[\p{L}\p{N}]/u.test(caption)) {
        const fc = doc.createElement("figcaption");
        fc.textContent = caption;
        figure.appendChild(fc);
      }
      li.replaceChildren(figure);
    }
    made++;
  }
  return made;
}
/** Most words in a gallery thumbnail's caption (pictureGalleries). */
const GALLERY_CAPTION_WORDS = 12;
/** Fewest characters of a stem a picture page's name shares with its picture's file. */
const GALLERY_STEM = 4;
const PICTURE_FOLDER =
  /^(photos?|images?|imagepages?|pictures?|pics?|gallery|galleries|fotos?|bilder?|media)$/i;

function picturePage(href: string, img: Element, pageUrl: string, byStem = true): boolean {
  let path: string;
  try {
    path = new URL(href, pageUrl).pathname;
  } catch {
    return false;
  }
  if (PICTURE_FILE.test(path)) return true;
  const segs = path.split("/").filter(Boolean);
  const last = segs.pop() ?? "";
  if (segs.some((s) => PICTURE_FOLDER.test(s))) return true;
  const stem = (s: string) =>
    s
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  let page: string;
  try {
    page = stem(decodeURIComponent(last));
  } catch {
    page = stem(last);
  }
  let file = "";
  try {
    file = stem(new URL(img.getAttribute("src") ?? "", pageUrl).pathname.split("/").pop() ?? "");
  } catch {
    return false;
  }
  if (
    byStem &&
    page.length >= GALLERY_STEM &&
    file.length >= GALLERY_STEM &&
    (file.startsWith(page) || page.startsWith(file))
  )
    return true;
  // A picture's own page named after its description ("…/brass-kettle-handle/" for "Brass
  // Kettle Handle"), the picture placed in the text by its blogging platform (an
  // "attachment-…" class; a story's card carries "wp-post-image" too).
  const cls = ` ${img.getAttribute("class") ?? ""} `;
  const alt = stem(img.getAttribute("alt") ?? "");
  return (
    /\sattachment-/.test(cls) &&
    !/\swp-post-image\s/.test(cls) &&
    alt.length >= GALLERY_STEM &&
    page.length >= GALLERY_STEM &&
    (alt.startsWith(page) || page.startsWith(alt))
  );
}

/**
 * A numbered list lettered or in roman numerals by its own style (`list-style-type:
 * lower-alpha`): the style is cleared with the others, so its marks go into `type`, which
 * the clean-up keeps and the writer sets as a class ("A) 70–100" in the text then matches).
 */
export function listTypes(doc: Document): void {
  for (const ol of all(doc, "ol[style]")) {
    if (ol.hasAttribute("type")) continue;
    const m = /list-style(?:-type)?\s*:[^;]*?\b(lower|upper)-(alpha|latin|roman)\b/i.exec(
      ol.getAttribute("style") ?? "",
    );
    if (!m) continue;
    const upper = (m[1] as string).toLowerCase() === "upper";
    const roman = (m[2] as string).toLowerCase() === "roman";
    ol.setAttribute("type", roman ? (upper ? "I" : "i") : upper ? "A" : "a");
  }
}

/**
 * A tree drawn with nested tables (a cladogram: each table one fork, `treeFork`) reads as a
 * jumble of cells, and Readability drops it for its links. It becomes nested lists, one item
 * a branch: the branch's labels, then its leaf (names and pictures) or the list of the branches
 * of its fork. Only a tree of two forks or more, every table in it a fork.
 */
export function treeTables(doc: Document): number {
  let made = 0;
  for (const table of all(doc, "table")) {
    if (!table.isConnected || table.parentElement?.closest("table")) continue;
    const tree = treeFork(table);
    if (!tree?.some((b) => b.tree)) continue;
    table.replaceWith(treeList(doc, tree));
    made++;
  }
  return made;
}

function treeList(doc: Document, branches: Branch[]): Element {
  const ul = doc.createElement("ul");
  ul.setAttribute(TREE_MARK, "1");
  const inlineOf = (cell: Element, into: Element) => {
    // The cell's paragraphs and line breaks as one line: an item is a line of the tree.
    for (const br of all(cell, "br")) br.replaceWith(doc.createTextNode(" "));
    for (const p of all(cell, "p, div")) {
      p.before(doc.createTextNode(" "));
      unwrap(p);
    }
    for (const c of [...cell.childNodes]) into.appendChild(c);
  };
  for (const b of branches) {
    const li = doc.createElement("li");
    const labels = [b.label, b.sub].filter(
      (c): c is Element => !!c && /[\p{L}\p{N}]/u.test(textOf(c)),
    );
    for (const [k, label] of labels.entries()) {
      if (k) li.appendChild(doc.createTextNode(" · "));
      inlineOf(label, li);
    }
    if (b.tree) {
      const table = all(b.body, "table")[0] as Element;
      table.remove();
      // Words beside the fork's table (rare): part of the branch's label.
      if (/[\p{L}\p{N}]/u.test(textOf(b.body))) {
        if (labels.length) li.appendChild(doc.createTextNode(" "));
        inlineOf(b.body, li);
      }
      li.appendChild(treeList(doc, b.tree));
    } else {
      if (labels.length && hasText(b.body)) li.appendChild(doc.createTextNode(": "));
      inlineOf(b.body, li);
    }
    if (li.childNodes.length) ul.appendChild(li);
  }
  return ul;
}

const CAPTION = 'figcaption, [itemprop="caption"], [class*="caption" i]';
/** Most pictures in one frame made a figure under one caption (figuresFromCaptions). */
const MULTI_FIGURE_MAX = 12;

/**
 * A box that the page names a figure (`class="figure"`), with one picture outside its paragraphs,
 * its caption, and a long description in paragraphs of its own or formula pictures in its words
 * (W-1815): the picture and the caption become a figure where the picture stands, and the
 * paragraphs stay after it as they are. The links to download the picture in other sizes go: the
 * picture is in the book.
 */
function figureOf(cap: Element): boolean {
  const box = cap.parentElement?.closest(".figure, .fig");
  if (!box || box.querySelector("h1, h2, h3, h4, h5, h6, figure")) return false;
  // (Pictures in the paragraphs and the caption are formulas and symbols of the description.)
  const [img, more] = all(box, "img").filter((i) => !i.closest("p") && !cap.contains(i));
  if (!img || more) return false;
  // (Without either, figuresFromCaptions makes the whole box the figure.)
  const long = all(box, "p").some((p) => !p.closest(CAPTION) && textOf(p).trim().length > 150);
  if (!long && all(box, "img").length === 1) return false;
  let slot: Element = img;
  while (slot.parentElement && slot.parentElement !== box) slot = slot.parentElement;
  if (slot.contains(cap) || textOf(slot).trim()) return false;
  const doc = box.ownerDocument;
  const figure = doc.createElement("figure");
  const fc = doc.createElement("figcaption");
  fc.append(...Array.from(cap.childNodes));
  slot.replaceWith(figure);
  figure.append(img, fc);
  cap.remove();
  for (const e of all(box, '[class*="download" i]'))
    if (e.isConnected && !e.contains(figure) && e.querySelector("a[href]") && !e.querySelector("p"))
      e.remove();
  return true;
}

/**
 * An image and its caption in plain divs (a news site's "image_large" with an itemprop caption
 * and a credit) become a <figure>, so Readability keeps them and the caption stays with the picture.
 * Stops at a box with prose, with a second image, or that is itself boilerplate (a related card);
 * a frame of several pictures whose only text is the caption becomes one figure of them all.
 */
export function figuresFromCaptions(doc: Document): number {
  let made = 0;
  const figures: Element[] = [];
  for (const cap of all(doc, CAPTION)) {
    if (!cap.isConnected || cap.closest("figure")) continue;
    if (figureOf(cap)) {
      made++;
      continue;
    }
    if (cap.querySelector("img")) continue;
    let box = cap.parentElement;
    for (let i = 0; box && i < 5 && tag(box) !== "body"; i++, box = box.parentElement) {
      const ci = classAndId(box).replace(/metadata/gi, "");
      if (ci.trim() && JUNK.test(ci) && !KEEP.test(ci)) break;
      // A box holding a heading is the article's header or a section, not the picture's frame:
      // the figure takes the picture's place and the box stays (its headline, standfirst and
      // byline would go with it).
      const headed = all(box, "h1, h2, h3, h4, h5, h6").some((h) => !h.closest(CAPTION));
      // One picture in two sizes (a desktop and a phone copy with the same alt) counts once,
      // as its largest copy (a smaller one may be a hidden placeholder).
      const alt = (im: Element) => (im.getAttribute("alt") ?? "").trim();
      const width = (e: Element) => Number(e.getAttribute("width")) || 0;
      const found = all(box, "img");
      const imgs = found.filter((im) => {
        if (!alt(im)) return true;
        const twins = found.filter((x) => alt(x) === alt(im));
        return twins.reduce((a, b) => (width(b) > width(a) ? b : a)) === im;
      });
      if (imgs.length > 1) {
        if (headed) break;
        // A frame of several pictures with one caption below them all (a wiki's multiple-image
        // box), when the caption is all the text the frame holds: one figure of them all.
        const own = textOf(box).replace(/\s+/g, " ").trim();
        const capText = textOf(cap).replace(/\s+/g, " ").trim();
        if (imgs.length <= MULTI_FIGURE_MAX && capText && own === capText) {
          const figure = doc.createElement("figure");
          for (const im of imgs) figure.appendChild(im);
          const fc = doc.createElement("figcaption");
          fc.textContent = spacedText(cap);
          figure.appendChild(fc);
          box.replaceWith(figure);
          made++;
        }
        break;
      }
      if (
        all(box, "p").some((p) => !p.closest(CAPTION) && textOf(p).trim().length > 150) ||
        tag(box) === "article" ||
        tag(box) === "main"
      )
        break;
      const img = imgs[0];
      if (!img) continue;
      // In a headed box, only this caption (its outermost caption box): others are not its.
      let own: Element = cap;
      for (let up = cap.parentElement; up && up !== box; up = up.parentElement)
        if (up.matches(CAPTION) && !up.querySelector("img")) own = up;
      // In a headed box the figure takes the place of the picture's highest box holding no
      // heading.
      let slot: Element = img;
      while (
        slot.parentElement &&
        slot.parentElement !== box &&
        !slot.parentElement.querySelector("h1, h2, h3, h4, h5, h6")
      )
        slot = slot.parentElement;
      // And the caption's branch of the box holds only the caption and its credit line (the
      // caption CAPTION_SHARE of it; not the body's first line), no heading and no picture.
      let capSlot: Element = cap;
      while (capSlot.parentElement && capSlot.parentElement !== box)
        capSlot = capSlot.parentElement;
      const flat = (e: Element) => textOf(e).replace(/\s+/g, " ").trim();
      if (
        headed &&
        (capSlot.contains(img) ||
          capSlot.querySelector("h1, h2, h3, h4, h5, h6") ||
          flat(own).length < CAPTION_SHARE * flat(capSlot).length)
      )
        break;
      // The picture's branch holds nothing but pictures and captions: it is the figure.
      if (headed) {
        const rest = slot.cloneNode(true) as Element;
        for (const c of all(rest, CAPTION)) c.remove();
        if (flat(rest)) break;
      }
      // The outermost captions in the box. The box's own class may name a caption too
      // ("wp-caption" around the picture and its "wp-caption-text"): an element holding the
      // picture is not a caption.
      const inner = (c: Element) => {
        for (let up = c.parentElement; up && up !== box; up = up.parentElement)
          if (up.matches(CAPTION) && !up.querySelector("img")) return true;
        return false;
      };
      const parts = headed
        ? [capSlot]
        : all(box, CAPTION).filter((c) => !c.querySelector("img") && !inner(c));
      const texts: string[] = [];
      for (const p of parts) {
        const t = spacedText(p);
        if (t && !texts.some((x) => x.includes(t))) texts.push(t);
      }
      const figure = doc.createElement("figure");
      // Of the branch's copies of the picture (sizes, an overlay), the largest.
      const pic = headed
        ? all(slot, "img").reduce((a, b) => (width(b) > width(a) ? b : a), img)
        : img;
      // A bare image can itself be the slot. Replace the slot while it is
      // still in the document, or replaceWith would insert figure into itself.
      const target = headed ? slot : box;
      if (target !== pic && !target.contains(pic)) break;
      target.replaceWith(figure);
      figure.appendChild(pic);
      if (texts.length) {
        const fc = doc.createElement("figcaption");
        fc.textContent = texts.join(" ");
        figure.appendChild(fc);
      }
      if (headed) capSlot.remove();
      made++;
      figures.push(figure);
      break;
    }
  }
  figureGroups(doc, figures);
  return made;
}

/** Most characters in the title of a frame of figures (figureGroups). */
const GROUP_TITLE_CHARS = 150;

/**
 * A frame of figures under a title line of its own (a wiki's multiple-image box: "Cars of 2021"
 * over two captioned pictures): Readability drops the title as links, or the whole frame. The
 * frame (up to 3 boxes above a figure made here) holds two or more figures, every picture in
 * them, no heading, and besides them only one element before the first figure, of at most
 * GROUP_TITLE_CHARS characters: it becomes one figure of the figures, the title its caption.
 * W-1314.
 */
function figureGroups(doc: Document, made: Element[]): void {
  const flat = (e: Element) => textOf(e).replace(/\s+/g, " ").trim();
  for (const f of made) {
    if (!f.isConnected || f.parentElement?.closest("figure")) continue;
    let box = f.parentElement;
    for (let i = 0; box && i < 3 && !/^(body|article|main)$/.test(tag(box)); i++) {
      const rest = box.cloneNode(true) as Element;
      for (const x of all(rest, "figure")) x.remove();
      const restText = flat(rest);
      if (!restText) {
        box = box.parentElement;
        continue;
      }
      const figs = all(box, "figure").filter((x) => !x.parentElement?.closest("figure"));
      if (
        figs.length < 2 ||
        restText.length > GROUP_TITLE_CHARS ||
        box.querySelector("h1, h2, h3, h4, h5, h6, p, ul, ol, table") ||
        all(box, "img").some((im) => !im.closest("figure"))
      )
        break;
      const title = all(box, "*").find(
        (e) => !e.querySelector("figure") && !e.closest("figure") && flat(e) === restText,
      );
      const first = figs[0] as Element;
      if (!title || !startsBefore(title, first)) break;
      const group = doc.createElement("figure");
      for (const x of figs) group.appendChild(x);
      const fc = doc.createElement("figcaption");
      while (title.firstChild) fc.appendChild(title.firstChild);
      group.appendChild(fc);
      // In place of the frame's wrappers too, which hold only it: Readability drops a box of
      // pictures and no paragraphs, and the figure went back after the next heading.
      let at: Element = box;
      while (
        at.parentElement &&
        at.parentElement.children.length === 1 &&
        !/^(body|article|main|section)$/.test(tag(at.parentElement))
      )
        at = at.parentElement;
      at.replaceWith(group);
      break;
    }
  }
}

const BIO =
  /^.{0,60}?\bis (a|an|the)\b.{0,80}\b(reporter|writer|editor|correspondent|journalist|contributor|columnist|producer|critic|fellow|(principal|lead|main) author|founder)\b/i;

/**
 * The author box at the end ("Jane Doe is a news reporter at the Daily Courier…"), with its photo,
 * job title and date lines. Only at the very end, and only when it names a byline author.
 */
export function dropAuthorBio(article: Element, authors: string[], removed: string[]): void {
  if (!authors.length) return;
  const blocks = all(article, "p, figure, h2, h3, h4, h5, h6, ul, ol, blockquote, table").filter(
    (b) => !b.parentElement?.closest("p, figure, ul, ol, blockquote, table"),
  );
  const tail = blocks.slice(-3);
  const bioAt = tail.findIndex((b) => {
    const t = textOf(b).replace(/\s+/g, " ").trim();
    return (
      tag(b) === "p" &&
      BIO.test(t) &&
      authors.some((a) => a && t.toLowerCase().startsWith(a.toLowerCase()))
    );
  });
  if (bioAt < 0) return;
  const bio = tail[bioAt];
  if (!bio) return;
  const at = blocks.indexOf(bio);
  const short = (b: Element) =>
    tag(b) === "figure"
      ? !textOf(b).trim() || /photo of|headshot|portrait/i.test(b.innerHTML)
      : textOf(b).trim().length < 40;
  let from = at;
  while (from > 0 && blocks[from - 1] && short(blocks[from - 1] as Element)) from--;
  const gone = blocks.slice(from).filter((b, i) => i + from <= at || short(b));
  // The box around it ("about-author", with its own <header>), when it holds nothing else.
  let box: Element | null = bio.parentElement;
  while (
    box &&
    box !== article &&
    !/about-?(the-?)?author|author-?(bio|box|info)/i.test(
      `${box.getAttribute("class") ?? ""} ${box.id}`,
    )
  )
    box = box.parentElement;
  if (box && box !== article && textOf(box).length < textOf(bio).length + 60) gone.push(box);
  for (const b of gone) remove(b);
  removed.push(`author bio "${textOf(bio).trim().slice(0, 40)}…"`);
}

/** A "Why trust us?" box closing a shopping list: the publisher's pitch, not the article. */
const TRUST = /^why (you can |should you |to )?trust\b/i;

export function dropTrustBox(article: Element, removed: string[]): void {
  const blocks = all(article, "p, figure, h2, h3, h4, h5, h6, ul, ol, blockquote, table").filter(
    (b) => !b.parentElement?.closest("p, figure, ul, ol, blockquote, table"),
  );
  const at = blocks.findIndex(
    (b, i) => /^h[2-6]$/.test(tag(b)) && i >= blocks.length - 6 && TRUST.test(textOf(b).trim()),
  );
  const head = blocks[at];
  if (!head) return;
  const level = Number(tag(head).slice(1));
  let end = at + 1;
  while (end < blocks.length && end <= at + 3) {
    const b = blocks[end] as Element;
    if (/^h[2-6]$/.test(tag(b)) && Number(tag(b).slice(1)) <= level) break;
    end++;
  }
  // Only a short box: one to three blocks after the heading.
  if (end < blocks.length && !/^h[2-6]$/.test(tag(blocks[end] as Element))) return;
  for (const b of blocks.slice(at, end)) remove(b);
  removed.push(`"${textOf(head).trim().slice(0, 40)}" box`);
}

/**
 * The byline and dateline repeated inside the article above the first paragraph (a news
 * service's list of authors and roles, then a list of dates): the title block already shows them.
 */
export function dropBylineEcho(article: Element, authors: string[], removed: string[]): void {
  const firstLong = all(article, "p").find((p) => textOf(p).trim().length >= 100);
  if (!firstLong) return;
  // Document order by index (compareDocumentPosition is unreliable on a detached tree).
  const order = new Map(all(article, "*").map((e, i) => [e, i]));
  const limit = order.get(firstLong) ?? 0;
  const before = (e: Element) => (order.get(e) ?? Infinity) < limit && !e.contains(firstLong);
  // Letters only: JSON-LD and the page may use different dots and spaces in a name.
  const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const names = authors.map(key).filter((a) => a.length > 2);
  for (const el of all(article, "ul, ol, dl, div, p")) {
    if (!article.contains(el) || !before(el) || el.querySelector("img, figure, table, pre"))
      continue;
    const text = textOf(el).replace(/\s+/g, " ").trim();
    if (!text || text.length > (tag(el) === "div" || tag(el) === "p" ? 120 : 300)) continue;
    if (all(el, "p").some((p) => textOf(p).trim().length >= 80)) continue;
    const lower = key(text);
    const named = /^(ul|ol|dl)$/.test(tag(el)) && names.some((n) => lower.includes(n));
    const dated = el.querySelector("time") !== null && text.length <= 60;
    if (named || dated) {
      removed.push(`byline echo "${text.slice(0, 30)}"`);
      remove(el);
    }
  }
}
