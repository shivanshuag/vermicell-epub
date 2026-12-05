// A minimal EPUB 3 writer behind a small interface. It is meant to be swapped for the shared
// writer exported by pdf-to-epub later: everything the converter needs from a writer is
// `EpubWriter.write(EpubPackage)`, and the package model below is plain data (XHTML bodies,
// resources, navigation, metadata) with no knowledge of articles.
//
// Determinism: entries are written in a fixed order with a fixed timestamp, the mimetype
// first and stored, so the same package always gives the same bytes.

import { strToU8, type Zippable, zipSync } from "fflate";
import { escapeAttr, escapeText } from "../sanitize.ts";

export interface PackageMetadata {
  /** A URN or URL; becomes dc:identifier. */
  identifier: string;
  title: string;
  creators: string[];
  language: string;
  /** dc:date: the publication date (ISO). */
  date?: string;
  publisher?: string;
  /** dc:source: where the content came from. */
  source?: string;
  description?: string;
  subjects?: string[];
  /** dcterms:modified. */
  modified: Date;
  /** Page progression. */
  dir?: "ltr" | "rtl";
}

export interface ContentDocument {
  /** Manifest id, e.g. "article". */
  id: string;
  /** Path relative to the OPF, e.g. "article.xhtml". */
  href: string;
  title: string;
  /** The inner XHTML of <body>. */
  body: string;
  /** Manifest properties (e.g. "svg"). */
  properties?: string;
}

export interface Resource {
  id: string;
  href: string;
  mediaType: string;
  bytes: Uint8Array;
  properties?: "cover-image";
}

export interface NavEntry {
  label: string;
  href: string;
  children?: NavEntry[];
}

export interface EpubPackage {
  metadata: PackageMetadata;
  /** In reading order. */
  documents: ContentDocument[];
  resources: Resource[];
  toc: NavEntry[];
  stylesheet: string;
}

export interface EpubWriter {
  write(pkg: EpubPackage): Uint8Array;
}

const OPF = "OEBPS/content.opf";
const FIXED_TIME = new Date(Date.UTC(2000, 0, 1, 0, 0, 0));

export function xhtmlDocument(o: {
  title: string;
  language: string;
  body: string;
  dir?: string;
  stylesheet?: string;
}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escapeAttr(o.language)}" xml:lang="${escapeAttr(o.language)}"${o.dir === "rtl" ? ' dir="rtl"' : ""}>
<head>
<meta charset="UTF-8"/>
<title>${escapeText(o.title)}</title>
${o.stylesheet ? `<link rel="stylesheet" type="text/css" href="${o.stylesheet}"/>\n` : ""}</head>
<body>
${o.body}
</body>
</html>
`;
}

function navXhtml(pkg: EpubPackage): string {
  const list = (entries: NavEntry[]): string =>
    `<ol>\n${entries
      .map(
        (e) =>
          `<li><a href="${escapeAttr(e.href)}">${escapeText(e.label)}</a>${e.children?.length ? `\n${list(e.children)}` : ""}</li>`,
      )
      .join("\n")}\n</ol>`;
  // No "start here" mark: a reader opens the book at its first page. The cover and the
  // contents get landmarks; both are spine items out of the linear reading order.
  const marks = [
    ...(coverOf(pkg) ? [`<li><a epub:type="cover" href="${COVER_PAGE}">Cover</a></li>`] : []),
    `<li><a epub:type="toc" href="nav.xhtml#toc">Contents</a></li>`,
  ];
  return xhtmlDocument({
    title: "Contents",
    language: pkg.metadata.language,
    dir: pkg.metadata.dir,
    body: `<nav epub:type="toc" id="toc">\n<h1>Contents</h1>\n${list(pkg.toc)}\n</nav>\n<nav epub:type="landmarks" id="landmarks" hidden="hidden">\n<ol>\n${marks.join("\n")}\n</ol>\n</nav>`,
  });
}

const COVER_PAGE = "cover.xhtml";
const coverOf = (pkg: EpubPackage) => pkg.resources.find((r) => r.properties === "cover-image");

function coverXhtml(pkg: EpubPackage, image: Resource): string {
  return xhtmlDocument({
    title: "Cover",
    language: pkg.metadata.language,
    dir: pkg.metadata.dir,
    body: `<div class="cover" epub:type="cover"><img src="${escapeAttr(image.href)}" alt="Cover" style="max-width:100%;max-height:100%"/></div>`,
    stylesheet: "style.css",
  });
}

function opfXml(pkg: EpubPackage): string {
  const m = pkg.metadata;
  const meta: string[] = [
    `<dc:identifier id="uid">${escapeText(m.identifier)}</dc:identifier>`,
    `<dc:title>${escapeText(m.title)}</dc:title>`,
    ...m.creators.map((c, i) => `<dc:creator id="creator${i + 1}">${escapeText(c)}</dc:creator>`),
    ...m.creators.map(
      (_, i) =>
        `<meta refines="#creator${i + 1}" property="role" scheme="marc:relators">aut</meta>`,
    ),
    `<dc:language>${escapeText(m.language)}</dc:language>`,
  ];
  if (m.date) meta.push(`<dc:date>${escapeText(m.date)}</dc:date>`);
  if (m.publisher) meta.push(`<dc:publisher>${escapeText(m.publisher)}</dc:publisher>`);
  if (m.source) meta.push(`<dc:source>${escapeText(m.source)}</dc:source>`);
  if (m.description) meta.push(`<dc:description>${escapeText(m.description)}</dc:description>`);
  for (const s of m.subjects ?? []) meta.push(`<dc:subject>${escapeText(s)}</dc:subject>`);
  meta.push(
    `<meta property="dcterms:modified">${m.modified.toISOString().replace(/\.\d{3}Z$/, "Z")}</meta>`,
  );
  const cover = coverOf(pkg);
  if (cover) meta.push(`<meta name="cover" content="${escapeAttr(cover.id)}"/>`);
  const items = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="style" href="style.css" media-type="text/css"/>`,
    ...(cover
      ? [`<item id="cover-page" href="${COVER_PAGE}" media-type="application/xhtml+xml"/>`]
      : []),
    ...pkg.documents.map(
      (d) =>
        `<item id="${escapeAttr(d.id)}" href="${escapeAttr(d.href)}" media-type="application/xhtml+xml"${d.properties ? ` properties="${d.properties}"` : ""}/>`,
    ),
    ...pkg.resources.map(
      (r) =>
        `<item id="${escapeAttr(r.id)}" href="${escapeAttr(r.href)}" media-type="${r.mediaType}"${r.properties ? ` properties="${r.properties}"` : ""}/>`,
    ),
  ];
  const spine = [
    ...(cover ? [`<itemref idref="cover-page" linear="no"/>`] : []),
    ...pkg.documents.map((d) => `<itemref idref="${escapeAttr(d.id)}"/>`),
    `<itemref idref="nav" linear="no"/>`,
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${escapeAttr(m.language)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
${meta.join("\n")}
</metadata>
<manifest>
${items.join("\n")}
</manifest>
<spine${m.dir === "rtl" ? ' page-progression-direction="rtl"' : ""}>
${spine.join("\n")}
</spine>
</package>
`;
}

const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="${OPF}" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`;

export const minimalWriter: EpubWriter = {
  write(pkg: EpubPackage): Uint8Array {
    const files: Zippable = {};
    const opts = { mtime: FIXED_TIME };
    files.mimetype = [strToU8("application/epub+zip"), { level: 0, mtime: FIXED_TIME }];
    files["META-INF/container.xml"] = [strToU8(CONTAINER), opts];
    files[OPF] = [strToU8(opfXml(pkg)), opts];
    files["OEBPS/nav.xhtml"] = [strToU8(navXhtml(pkg)), opts];
    files["OEBPS/style.css"] = [strToU8(pkg.stylesheet), opts];
    const cover = coverOf(pkg);
    if (cover) files[`OEBPS/${COVER_PAGE}`] = [strToU8(coverXhtml(pkg, cover)), opts];
    for (const d of pkg.documents) {
      const xhtml = xhtmlDocument({
        title: d.title,
        language: pkg.metadata.language,
        dir: pkg.metadata.dir,
        body: d.body,
        stylesheet: relative(d.href, "style.css"),
      });
      files[`OEBPS/${d.href}`] = [strToU8(xhtml), opts];
    }
    // Images are already compressed: store them.
    for (const r of pkg.resources)
      files[`OEBPS/${r.href}`] = [r.bytes, { level: 0, mtime: FIXED_TIME }];
    return zipSync(files, { level: 9 });
  },
};

function relative(from: string, to: string): string {
  const depth = from.split("/").length - 1;
  return `${"../".repeat(depth)}${to}`;
}
