// A whole HTML document in (a word processor file or Markdown already turned into HTML), an
// EPUB 3 out. Unlike `convertHtml` there is no page to clean: no Readability, no boilerplate
// rules, no give-ups. Everything in the body is the text. It goes through the same strict
// sanitiser, footnote finder, image pipeline, table fit and writer as an article.
//
// Images are never fetched: an <img> is kept when its src is a `data:` URI or a key of
// `options.images` (bytes the caller read from the file); any other picture becomes its alt
// text in brackets. Long documents are split into several XHTML files (at top-level headings,
// and at block boundaries past a size), so small readers never load one huge file.

import { fitTablesXhtml, SIX_INCH_CHARS } from "@vermicell/epub-narrow/fit";
import { cardCanDraw, titleCard } from "./cover/titlecard.ts";
import { all, parseHtml } from "./dom.ts";
import { emojiAsText } from "./emoji.ts";
import {
  type ContentDocument,
  type EpubWriter,
  minimalWriter,
  type NavEntry,
  type Resource,
} from "./epub/writer.ts";
import { findFootnotes } from "./footnotes.ts";
import { processImages } from "./images/process.ts";
import { imageDecoder, STYLESHEET, svgRenderer } from "./index.ts";
import {
  escapeAttr,
  escapeText,
  type Heading,
  markPictureParagraphs,
  sanitise,
} from "./sanitize.ts";
import type { DecodeImage, Limits, RenderSvg } from "./types.ts";

export interface DocumentOptions {
  /**
   * An HTML document or fragment: everything in it is the text. A `<p data-h2e-lines>` keeps
   * its lines as written (verse, an address): set flush left, its `<br/>`s kept.
   */
  html: string;
  /** The book's title (the caller's best: the file's own, else its name). */
  title: string;
  /** A line under the title in the title block (a document's subtitle). */
  subtitle?: string;
  authors?: string[];
  /** BCP 47; "und" when unknown. */
  language?: string;
  description?: string;
  /** ISO date. */
  date?: string;
  /** Picture bytes by the src they have in `html` (e.g. pictures read from a .docx). */
  images?: Map<string, Uint8Array>;
  /** Seeds the book's identifier, so the same file gives the same identifier. */
  identifierSeed?: string;
  /** dcterms:modified; defaults to the current time. */
  now?: Date;
  limits?: Partial<Limits>;
  /** Draws SVG pictures as PNG, as `ConvertOptions.renderSvg` does. */
  renderSvg?: RenderSvg | null;
  /** Decodes AVIF pictures, as `ConvertOptions.decodeImage` does. */
  decodeImage?: DecodeImage | null;
}

export interface DocumentReport {
  wordCount: number;
  headings: number;
  paragraphs: number;
  tables: number;
  footnotes: number;
  /** Pictures kept, and pictures left out (with why). */
  imagesKept: number;
  imagesDropped: Array<{ src: string; reason: string }>;
  /** XHTML files in the book. */
  documents: number;
  epubBytes: number;
  /** Why SVG pictures stayed SVG, when some did. */
  warnings: string[];
}

export interface DocumentResult {
  epub: Uint8Array;
  /** The cover picture written into the book (a title card), if any. */
  cover?: { bytes: Uint8Array; mediaType: string };
  report: DocumentReport;
}

export const DOCUMENT_LIMITS: Limits = {
  maxImages: 500,
  maxImageBytes: 60_000_000,
  maxImageSide: 1600,
  concurrency: 1,
  // The pictures are at hand; nothing is fetched.
  imageTimeMs: Number.POSITIVE_INFINITY,
};

/** A data: URI picture larger than this (decoded) is left out, like any too-large picture. */
const MAX_DATA_URI_BYTES = 15_000_000;
/**
 * Past this many characters of XHTML, the next top-level block starts a new file. Small
 * readers (ESP32 e-ink readers) lay out one file at a time; about 100 KB is a long chapter.
 */
const SPLIT_CHARS = 100_000;

const RTL_LANGS = /^(ar|arc|dv|fa|ha|he|iw|ks|ku|ps|sd|syr|ug|ur|yi)(-|$)/i;

const DOC_CSS = `header.title-block p.subtitle { font-size: 1.15em; font-style: italic; margin: 0 0 0.6em; }
header.title-block p.byline { font-size: 0.95em; }
p.lines { text-indent: 0; text-align: left; margin: 0.8em 0; }
`;

export async function convertDocument(
  options: DocumentOptions,
  extras: { writer?: EpubWriter } = {},
): Promise<DocumentResult> {
  const limits = { ...DOCUMENT_LIMITS, ...options.limits };
  const title = options.title.trim() || "Untitled";
  const authors = (options.authors ?? []).map((a) => a.trim()).filter(Boolean);
  const language = options.language?.trim() || "und";
  const dir = RTL_LANGS.test(language) ? ("rtl" as const) : undefined;

  const doc = await parseHtml(options.html);
  const { notes, heading: notesHeading } = findFootnotes(doc);

  // Pictures: the file's own bytes, under a stand-in address the sanitiser accepts.
  const bytesByUrl = new Map<string, Uint8Array>();
  const dropped: DocumentReport["imagesDropped"] = [];
  let n = 0;
  for (const img of all(doc, "img")) {
    const src = (img.getAttribute("src") ?? "").trim();
    const bytes = options.images?.get(src) ?? (src.startsWith("data:") ? dataUri(src) : null);
    if (!bytes) {
      dropped.push({
        src: src.slice(0, 80),
        reason: src.startsWith("data:") ? "unreadable" : "not in the file",
      });
      const alt = (img.getAttribute("alt") ?? "").trim();
      img.replaceWith(doc.createTextNode(`[Image${alt ? `: ${alt}` : ""}]`));
      continue;
    }
    const url = `https://document.invalid/image/${++n}`;
    bytesByUrl.set(url, bytes);
    img.setAttribute("src", url);
  }

  const body = doc.body ?? doc.documentElement;
  const s = sanitise(body as Element, { title, notes, notesHeading, authors });
  const processed = await processImages(
    s.images,
    async (url) => bytesByUrl.get(url) ?? null,
    limits,
    svgRenderer(options.renderSvg),
    imageDecoder(options.decodeImage),
  );
  const resources: Resource[] = processed.images.map((img, i) => ({
    id: `img${i + 1}`,
    href: img.href,
    mediaType: img.mediaType,
    bytes: img.bytes,
  }));
  const fill = (html: string) =>
    // biome-ignore lint/suspicious/noControlCharactersInRegex: \u0001 delimits image tokens.
    html.replace(/\u0001(\d+)\u0001/g, (_, k: string) => {
      const ref = s.images[Number(k)];
      if (!ref) return "";
      const got = processed.byUrl.get(ref.url);
      if (got && "href" in got)
        return `<img src="${escapeAttr(got.href)}" alt="${escapeAttr(ref.alt)}"/>`;
      const reason = got?.dropped ?? "unreadable";
      dropped.push({ src: `image ${k}`, reason });
      // A formula is part of its sentence: its description when there is no picture of it.
      if (ref.formula && ref.alt) return escapeText(ref.alt);
      // Spacers and tracking-sized pictures are decoration; anything else is said in words.
      if (/tracking|tiny|spacer/.test(reason)) return "";
      return emojiAsText(escapeText(`[Image${ref.alt ? `: ${ref.alt}` : ""}]`));
    });
  const bodyHtml = fitTablesXhtml(markPictureParagraphs(fill(s.body)), SIX_INCH_CHARS);
  const notesHtml = markPictureParagraphs(fill(s.notes));

  // The cover: a title card, when its font can draw the title.
  let cover: DocumentResult["cover"];
  if (cardCanDraw(title)) {
    const names = joinNames(authors);
    const bytes = titleCard({
      title,
      site: "",
      byline: names && cardCanDraw(names) ? `By ${names}` : undefined,
    });
    resources.push({
      id: "cover",
      href: "images/cover.png",
      mediaType: "image/png",
      bytes,
      properties: "cover-image",
    });
    cover = { bytes, mediaType: "image/png" };
  }

  const head = titleBlock(title, options.subtitle?.trim() || undefined, authors, dir);
  const documents = splitDocuments(`${head}\n${bodyHtml}${notesHtml}`, title);
  const toc = tocOf(title, s.headings, documents);
  const pkg = {
    metadata: {
      identifier: `urn:uuid:${uuidFrom(options.identifierSeed ?? `${title}\n${authors.join(",")}`)}`,
      title,
      creators: authors,
      language,
      date: options.date,
      description: options.description,
      modified: options.now ?? new Date(),
      dir,
    },
    documents,
    resources,
    toc,
    // STYLESHEET already carries the table-fit rules.
    stylesheet: `${STYLESHEET}${DOC_CSS}`,
  };
  const epub = (extras.writer ?? minimalWriter).write(pkg);
  const text = `${bodyHtml}${notesHtml}`.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");
  return {
    epub,
    cover,
    report: {
      wordCount: (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length,
      headings: s.headings.length,
      paragraphs: s.stats.paragraphs,
      tables: s.stats.tables,
      footnotes: s.stats.footnotes,
      imagesKept: processed.images.length,
      imagesDropped: dropped,
      documents: documents.length,
      epubBytes: epub.length,
      warnings: processed.warnings,
    },
  };
}

/** The bytes of a base64 (or percent-encoded) data: URI, or null. */
function dataUri(src: string): Uint8Array | null {
  const m = /^data:([^,]*?),(.*)$/s.exec(src);
  if (!m) return null;
  const meta = m[1] ?? "";
  const payload = m[2] ?? "";
  // Base64 is 4 characters for 3 bytes: refuse before decoding anything too large.
  if (payload.length > (MAX_DATA_URI_BYTES / 3) * 4 + 4) return null;
  try {
    if (/;base64$/i.test(meta)) {
      const bin = atob(payload.replace(/\s+/g, ""));
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.length ? out : null;
    }
    const out = new TextEncoder().encode(decodeURIComponent(payload));
    return out.length ? out : null;
  } catch {
    return null;
  }
}

function titleBlock(
  title: string,
  subtitle: string | undefined,
  authors: string[],
  dir: "rtl" | undefined,
): string {
  const lines = [`<header class="title-block">`, `<h1 id="title">${escapeText(title)}</h1>`];
  if (subtitle) lines.push(`<p class="subtitle">${escapeText(subtitle)}</p>`);
  if (authors.length) {
    const names = escapeText(joinNames(authors));
    lines.push(
      dir === "rtl"
        ? `<p class="byline" dir="auto">By <bdi>${names}</bdi></p>`
        : `<p class="byline">By ${names}</p>`,
    );
  }
  lines.push("</header>");
  return lines.join("\n");
}

const VOID = new Set(["br", "hr", "img", "col", "wbr"]);

/**
 * Splits the book's XHTML into files: a new one at each top-level <h2> (a chapter), and at the
 * next top-level block once a file passes SPLIT_CHARS. In-book links are pointed at the file
 * that holds their target.
 */
export function splitDocuments(xhtml: string, title: string): ContentDocument[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;
  for (let m = tagRe.exec(xhtml); m; m = tagRe.exec(xhtml)) {
    const closing = m[1] === "/";
    const name = (m[2] ?? "").toLowerCase();
    const selfClosing = m[3] === "/" || VOID.has(name);
    if (!closing && depth === 0 && m.index > start) {
      // Short documents stay one file: a page turn per short section reads choppy.
      const chapter = name === "h2" && xhtml.length > SPLIT_CHARS / 2;
      const long = m.index - start > SPLIT_CHARS;
      if ((chapter || long) && xhtml.slice(start, m.index).trim()) {
        parts.push(xhtml.slice(start, m.index));
        start = m.index;
      }
    }
    if (closing) depth = Math.max(0, depth - 1);
    else if (!selfClosing) depth++;
  }
  parts.push(xhtml.slice(start));
  // A part holding only the title block joins the next one.
  const merged: string[] = [];
  for (const p of parts) {
    const prev = merged.at(-1);
    if (prev !== undefined && /^\s*<header class="title-block">[\s\S]*<\/header>\s*$/.test(prev))
      merged[merged.length - 1] = prev + p;
    else merged.push(p);
  }
  const href = (i: number) => `text-${String(i + 1).padStart(3, "0")}.xhtml`;
  const home = new Map<string, number>();
  merged.forEach((p, i) => {
    for (const m of p.matchAll(/\sid="([^"]+)"/g))
      if (!home.has(m[1] ?? "")) home.set(m[1] ?? "", i);
  });
  return merged.map((p, i) => ({
    id: `text${i + 1}`,
    href: href(i),
    title:
      i === 0 ? title : (/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(p)?.[1] ?? title).replace(/<[^>]+>/g, ""),
    body: p.replace(/href="#([^"]+)"/g, (all, id: string) => {
      const at = home.get(id);
      return at === undefined || at === i ? all : `href="${href(at)}#${id}"`;
    }),
  }));
}

function tocOf(title: string, headings: Heading[], documents: ContentDocument[]): NavEntry[] {
  const where = (id: string) =>
    documents.find((d) => d.body.includes(` id="${id}"`))?.href ?? documents[0]?.href ?? "";
  const top: NavEntry[] = [{ label: title, href: `${where("title")}#title` }];
  let current: NavEntry | undefined;
  for (const h of headings) {
    const entry: NavEntry = {
      label: h.text.replace(/\s+/g, " ").trim().slice(0, 120) || "Section",
      href: `${where(h.id)}#${h.id}`,
    };
    if (h.level <= 2 || !current) {
      top.push(entry);
      current = entry;
    } else current.children = [...(current.children ?? []), entry];
  }
  return top;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** A stable UUID-shaped string from a string. */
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
