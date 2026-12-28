// S18 basics: the EPUB 3 container. The mimetype entry comes first and is stored
// uncompressed, as the OCF spec requires; the other entries follow in a fixed order with a
// fixed timestamp, so the same book always gives the same bytes (W-96, W-112).

import { FIT_TABLE_CSS, fitTablesXhtml, SIX_INCH_CHARS } from "@vermicell/epub-narrow/fit";
import { SCRIPT_CSS } from "../stages/s9-screenplay.ts";
import { contentsLabel } from "./labels.ts";
import type { EpubBook, EpubChapter, Landmark } from "./model.ts";
import { navXhtml, ncxXml } from "./nav.ts";
import {
  COVER_IMAGE_ID,
  type GuideReference,
  type ManifestItem,
  opfXml,
  type SpineItem,
} from "./opf.ts";
import { HANG_MAX, HANG_MIN, renderBlocks, xhtmlDocument } from "./xhtml.ts";
import { entry, writeZip, type ZipEntry, zipParts } from "./zip.ts";

export const OPF_PATH = "OEBPS/content.opf";
export const COVER_PAGE = "cover.xhtml";
const STYLESHEET = "style.css";

const encoder = new TextEncoder();

/**
 * W-106: only the semantic classes are styled, in em or percent. Body text, paragraphs and
 * headings get no font, size, line height, indent, justification, margin or padding from us.
 */
/**
 * W-1258 (new in WP-CQ): a marked list hangs each item from its marker. The item is padded by
 * the list's indent and its first line pulled back by as much; the marker (with its space) is a
 * box that wide, so the text after it starts where the wrapped lines do. In a right-to-left
 * book the padding is on the right. A reader without inline boxes still pulls the marker into
 * the margin; only the first line's text starts a little early.
 */
const HANG_CSS = (() => {
  let css =
    ".hang { padding: 0; margin-left: 1em; margin-right: 0; }\n" +
    ".hang .hang { margin-left: 0; margin-right: 0; }\n" +
    '[dir="rtl"] .hang { margin-left: 0; margin-right: 1em; }\n' +
    '[dir="rtl"] .hang .hang { margin-left: 0; margin-right: 0; }\n' +
    ".hang > li { display: block; }\n" +
    ".hang .lbl { display: inline-block; text-indent: 0; white-space: nowrap; }";
  for (let n = HANG_MIN; n <= HANG_MAX; n++) {
    const em = `${n / 2}em`;
    css +=
      `\n.hang-${n} > li { padding-left: ${em}; text-indent: -${em}; }` +
      `\n.hang-${n} > li > .lbl { width: ${em}; }` +
      `\n[dir="rtl"] .hang-${n} > li { padding-left: 0; padding-right: ${em}; }`;
  }
  return css;
})();

/**
 * W-1305 (new in WP-DO): a head cut off the start of its paragraph runs into it, at the text's
 * size (readers that know no run-in show it as a bold line of text size over its paragraph).
 */
export const RUN_IN_CSS = `h1.run-in, h2.run-in, h3.run-in, h4.run-in, h5.run-in, h6.run-in { display: run-in; font-size: 1em; margin: 0.6em 0 0; text-indent: 0; page-break-after: avoid; }
h1.run-in::after, h2.run-in::after, h3.run-in::after, h4.run-in::after, h5.run-in::after, h6.run-in::after { content: " "; }
`;

/** W-1530: the lower level is the cell and the superscript is its top caption. */
const SCRIPT_STACK_CSS = `
@supports (display: inline-table) {
  .math-stack { display: inline-block; white-space: nowrap; vertical-align: baseline; }
  .math-levels { display: inline-table; vertical-align: middle; }
  .math-levels > sub { display: table-cell; font-size: .7em; vertical-align: baseline; }
  .math-levels > sup { display: table-caption; caption-side: top; font-size: .7em; }
}
`;

export function stylesheet(): string {
  // W-922 (WP-AU): headings are set ragged, never justified; before .center/.right so those win.
  // W-1124 (WP-BE): so are Thai, Lao, Khmer and Myanmar paragraphs (`.ragged`).
  // W-135: the user can enlarge text after table fitting. Keep overflow local.
  return `@namespace epub "http://www.idpf.org/2007/ops";
body { overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6, .heading-like { text-align: left; }
.ragged { text-align: left; }
.center { text-align: center; }
.right { text-align: right; }
.small { font-size: smaller; }
.small-caps { font-variant: small-caps; }
.dropcap { font-size: 1.5em; }
blockquote { margin-left: 1.5em; }
.verse { margin: 1em 0 1em 1.5em; }
.verse p { margin: 0; text-indent: -1.5em; padding-left: 1.5em; text-align: left; }
.verse.center p { text-indent: 0; padding-left: 0; text-align: center; }
.verse .i1 { padding-left: 3em; }
.verse .i2 { padding-left: 4.5em; }
.verse .i3 { padding-left: 6em; }
.scene { text-align: center; }
.scene-gap { border: none; height: 0; margin: 0.75em 0; }
figure { text-align: center; }
figcaption { font-size: smaller; }
img { max-width: 100%; }
.equation { text-align: center; margin: 0.6em 0; }
p.reference { text-indent: -1.5em; padding-left: 1.5em; text-align: left; margin: 0 0 0.3em; }
figure.float-figure, figure.float-table, figure.float-algorithm { margin: 1em 0; }
figure.float-table { overflow-x: auto; }
figure.float-table table { border-collapse: collapse; font-size: 0.9em; margin: 0.4em 0; }
figure.float-table th, figure.float-table td { border-top: thin solid; border-bottom: thin solid; padding: 0.15em 0.4em; text-align: left; vertical-align: top; }
figure.float-table th { font-weight: bold; }
p.table-note { font-size: 0.85em; margin: 0.2em 0 0; }
.equation img { vertical-align: middle; }
.eqno { margin-left: 1em; white-space: nowrap; }
aside[epub|type~="footnote"] { font-size: smaller; }
ol.marked, ul.marked { list-style: none; }
${HANG_CSS}
pre, pre code { font-family: monospace; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; text-align: left; text-indent: 0; border-left: thin solid; padding-left: 0.5em; }
.title-page { text-align: center; }
p.title { font-size: 1.2em; font-weight: bold; margin: 1em 0 0.8em; }
p.byline { margin: 0 0 1.5em; }
p.title.left, p.byline.left { text-align: left; }
p.title.center, p.byline.center { text-align: center; }
.heading-like { font-weight: bold; }
.bold { font-weight: bold; }
.cover { text-align: center; }
.cover img { max-height: 100%; }
${FIT_TABLE_CSS}`;
}

export function chapterXhtml(chapter: EpubChapter, book: EpubBook): string {
  // W-135: every table fitted to a 6-inch screen (kept, wrapped, set smaller or row blocks).
  const body = fitTablesXhtml(
    renderBlocks(chapter.blocks, {
      images: book.images,
      file: `${chapter.id}.xhtml`,
      anchorFiles: book.anchorFiles,
      language: book.metadata.language,
    }),
    SIX_INCH_CHARS,
  );
  // W-105: every section says whether it is front, body or back matter.
  const type = {
    chapter: "bodymatter chapter",
    frontmatter: "frontmatter",
    backmatter: "backmatter",
    toc: "frontmatter toc",
  }[chapter.type ?? "chapter"];
  return xhtmlDocument({
    // W-112: the chapter's own title, never the book's.
    title: chapter.title || "Chapter",
    language: book.metadata.language,
    body: `<section epub:type="${type}" id="${chapter.id}">\n${body}\n</section>`,
    stylesheet: STYLESHEET,
  });
}

export function coverXhtml(language: string, imageHref: string): string {
  return xhtmlDocument({
    title: "Cover",
    language,
    body: `<div class="cover" epub:type="cover"><img src="${imageHref}" alt="Cover"/></div>`,
    stylesheet: STYLESHEET,
  });
}

export function coverHref(mediaType: string): string {
  return mediaType === "image/png" ? "images/cover.png" : "images/cover.jpg";
}

export function writeEpub(book: EpubBook): Uint8Array {
  return zipEpub(epubEntries(book));
}

/** Every entry of the book, before zipping (the W-110 link check reads these). */
export function epubEntries(book: EpubBook): ZipEntry[] {
  const files: ZipEntry[] = [];
  const text = (path: string, content: string) => files.push(entry(path, encoder.encode(content)));

  const manifest: ManifestItem[] = [
    { id: "nav", href: "nav.xhtml", mediaType: "application/xhtml+xml", properties: "nav" },
    { id: "ncx", href: "toc.ncx", mediaType: "application/x-dtbncx+xml" },
    { id: "css", href: STYLESHEET, mediaType: "text/css" },
  ];
  const spine: SpineItem[] = [];
  const guide: GuideReference[] = [];
  // W-105: only the cover and the contents are landmarks. No "start here" mark (nor the OPF
  // guide's "text" reference): a reader opens the book at its first page.
  const landmarks: Landmark[] = [];
  // W-105: a linked printed contents page is the toc landmark; else the nav document.
  const printedToc = book.landmarks.find((l) => l.type === "toc");
  const navTitle = contentsLabel(book.metadata.language);
  const first = book.chapters[0];

  // W-112: a dedicated cover opens the spine. A rendered copy of
  // reflowable opening prose is available from the cover landmark.
  const auxiliaryCover = book.cover?.auxiliary && first !== undefined;
  if (book.cover) {
    const href = coverHref(book.cover.mediaType);
    manifest.push({
      id: COVER_IMAGE_ID,
      href,
      mediaType: book.cover.mediaType,
      properties: "cover-image",
    });
    manifest.push({ id: "cover", href: COVER_PAGE, mediaType: "application/xhtml+xml" });
    if (!auxiliaryCover) spine.push({ id: "cover" });
    files.push(entry(`OEBPS/${href}`, book.cover.bytes, false));
    text(`OEBPS/${COVER_PAGE}`, coverXhtml(book.metadata.language, href));
    landmarks.unshift({ type: "cover", label: "Cover", href: COVER_PAGE });
    guide.push({ type: "cover", title: "Cover", href: COVER_PAGE });
  }
  // W-105: without a linked printed contents page, the toc landmark is the nav document,
  // which must then be in the spine; it is kept out of the linear reading order.
  landmarks.splice(
    book.cover ? 1 : 0,
    0,
    printedToc ?? { type: "toc", label: navTitle, href: "nav.xhtml#toc" },
  );
  guide.push({
    type: "toc",
    title: printedToc?.label ?? navTitle,
    href: printedToc?.href ?? "nav.xhtml",
  });

  let script = false;
  let runIn = false;
  let scriptStack = false;
  let preformatted = false;
  for (const chapter of book.chapters) {
    const href = `${chapter.id}.xhtml`;
    manifest.push({ id: chapter.id, href, mediaType: "application/xhtml+xml" });
    spine.push(chapter.linear === false ? { id: chapter.id, linear: false } : { id: chapter.id });
    const xhtml = chapterXhtml(chapter, book);
    // Keep wrapped spaces within the code block. Older readers retain pre-wrap.
    if (/<pre[ >]/.test(xhtml)) preformatted = true;
    // W-1231: a screenplay's look is written only into books that have script elements.
    if (xhtml.includes(' class="script-')) script = true;
    // W-1305: so is the look of run-in heads.
    if (xhtml.includes(' class="run-in"')) runIn = true;
    // W-1530: keep markup and CSS byte-identical for books without an eligible stack.
    if (xhtml.includes(' class="math-stack"')) scriptStack = true;
    text(`OEBPS/${href}`, xhtml);
  }
  if (auxiliaryCover) spine.push({ id: "cover", linear: false });
  // The nav is in the spine only as the toc landmark; a printed contents page replaces it.
  if (!printedToc) spine.push({ id: "nav", linear: false });
  Object.entries(book.images).forEach(([, image], i) => {
    manifest.push({ id: `img-${i + 1}`, href: image.href, mediaType: image.mediaType });
    files.push(entry(`OEBPS/${image.href}`, image.bytes, image.mediaType === "image/svg+xml"));
  });

  const toc = book.toc.length
    ? book.toc
    : first
      ? [{ label: "Start", href: `${first.id}.xhtml`, children: [] }]
      : [];
  text("OEBPS/nav.xhtml", navXhtml({ ...book, toc, landmarks, stylesheet: STYLESHEET }));
  text("OEBPS/toc.ncx", ncxXml({ metadata: book.metadata, toc, pageList: book.pageList }));
  text(
    `OEBPS/${STYLESHEET}`,
    stylesheet() +
      (preformatted ? "\npre { white-space: break-spaces; }\n" : "") +
      (script ? SCRIPT_CSS : "") +
      (runIn ? RUN_IN_CSS : "") +
      (scriptStack ? SCRIPT_STACK_CSS : ""),
  );
  text(
    OPF_PATH,
    opfXml({ metadata: book.metadata, manifest, spine, guide, hasCover: !!book.cover }),
  );

  return [entry("META-INF/container.xml", encoder.encode(containerXml())), ...files];
}

export function containerXml(opfPath = OPF_PATH): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="${opfPath}" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`;
}

/** Zips the entries in order after a stored `mimetype` entry. */
export function zipEpub(entries: ZipEntry[]): Uint8Array {
  return writeZip(withMimetype(entries));
}

export function zipEpubParts(entries: ZipEntry[]): Uint8Array[] {
  return zipParts(withMimetype(entries));
}

function withMimetype(entries: ZipEntry[]): ZipEntry[] {
  const mimetype = entry("mimetype", encoder.encode("application/epub+zip"), false);
  return [mimetype, ...entries.filter((e) => e.name !== "mimetype")];
}
