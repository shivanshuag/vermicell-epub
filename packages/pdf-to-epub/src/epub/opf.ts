// The package document (content.opf): metadata (W-98), manifest, spine and guide.
//
// Every metadata element we may later rewrite has a fixed id (W-112), and `ownedMetadata`
// lists exactly those, so `updateEpubMetadata` can replace them and keep everything else.

import type { BookMetadata, Identifier } from "../types.ts";
import { escapeXml, isRtlLanguage } from "./xhtml.ts";

export const COVER_IMAGE_ID = "cover-image";

export interface ManifestItem {
  id: string;
  href: string;
  mediaType: string;
  properties?: string;
}

export interface SpineItem {
  id: string;
  linear?: boolean;
}

export interface GuideReference {
  type: "cover" | "toc" | "text";
  title: string;
  href: string;
}

export interface OpfInput {
  metadata: BookMetadata;
  manifest: ManifestItem[];
  spine: SpineItem[];
  guide: GuideReference[];
  hasCover: boolean;
}

/** W-98: ISBNs as urn:isbn: + digits, DOIs as urn:doi:, others as scheme:value. */
export function identifierValue(id: Identifier): string {
  const value = id.value.trim();
  switch (id.scheme) {
    case "uuid":
      return value.startsWith("urn:uuid:") ? value : `urn:uuid:${value}`;
    case "isbn":
      return value.startsWith("urn:isbn:")
        ? value
        : `urn:isbn:${value.replace(/[^0-9Xx]/g, "").toUpperCase()}`;
    case "doi":
      return value.startsWith("urn:doi:") ? value : `urn:doi:${value.replace(/^doi:/i, "")}`;
    default:
      return value.startsWith(`${id.scheme}:`) ? value : `${id.scheme}:${value}`;
  }
}

/** The package's unique identifier element; it never changes after the first write (W-98). */
export function pubIdXml(uuid: string): string {
  return `<dc:identifier id="pub-id">${escapeXml(identifierValue({ scheme: "uuid", value: uuid }))}</dc:identifier>`;
}

/** The metadata elements we own, in a fixed order; everything but `pub-id`. */
export function ownedMetadata(m: BookMetadata, hasCover: boolean): string[] {
  const out: string[] = [];
  out.push(`<dc:title id="title">${escapeXml(m.title)}</dc:title>`);
  out.push(`<meta refines="#title" property="title-type">main</meta>`);
  if (m.titleSort)
    out.push(`<meta refines="#title" property="file-as">${escapeXml(m.titleSort)}</meta>`);
  if (m.subtitle) {
    out.push(`<dc:title id="subtitle">${escapeXml(m.subtitle)}</dc:title>`);
    out.push(`<meta refines="#subtitle" property="title-type">subtitle</meta>`);
  }
  m.authors.forEach((author, i) => {
    const id = `creator-${i + 1}`;
    out.push(`<dc:creator id="${id}">${escapeXml(author.name)}</dc:creator>`);
    out.push(
      `<meta refines="#${id}" property="role" scheme="marc:relators">${escapeXml(author.role ?? "aut")}</meta>`,
    );
    if (author.sortName)
      out.push(`<meta refines="#${id}" property="file-as">${escapeXml(author.sortName)}</meta>`);
  });
  let isbns = 0;
  m.identifiers.forEach((id, i) => {
    const attr = id.scheme === "isbn" ? (isbns++ === 0 ? "isbn" : `isbn-${isbns}`) : `id-${i + 1}`;
    out.push(`<dc:identifier id="${attr}">${escapeXml(identifierValue(id))}</dc:identifier>`);
  });
  // W-99: a print-only ISBN names the edition this book was made from.
  if (m.source)
    out.push(`<dc:source id="source">${escapeXml(identifierValue(m.source))}</dc:source>`);
  out.push(`<dc:language id="lang">${escapeXml(m.language)}</dc:language>`);
  if (m.description) out.push(`<dc:description>${escapeXml(m.description)}</dc:description>`);
  if (m.publisher) out.push(`<dc:publisher>${escapeXml(m.publisher)}</dc:publisher>`);
  if (m.published) out.push(`<dc:date>${escapeXml(m.published)}</dc:date>`);
  for (const subject of m.subjects) out.push(`<dc:subject>${escapeXml(subject)}</dc:subject>`);
  if (m.rights) out.push(`<dc:rights>${escapeXml(m.rights)}</dc:rights>`);
  if (m.series) {
    out.push(
      `<meta property="belongs-to-collection" id="series">${escapeXml(m.series.name)}</meta>`,
    );
    out.push(`<meta refines="#series" property="collection-type">series</meta>`);
    if (m.series.index !== undefined) {
      out.push(`<meta refines="#series" property="group-position">${m.series.index}</meta>`);
    }
    // The widely read legacy pair (read by many reading apps and libraries).
    out.push(`<meta name="calibre:series" content="${escapeXml(m.series.name)}"/>`);
    out.push(`<meta name="calibre:series_index" content="${m.series.index ?? 1}"/>`);
  }
  out.push(`<meta property="dcterms:modified">${escapeXml(m.modified)}</meta>`);
  if (hasCover) out.push(`<meta name="cover" content="${COVER_IMAGE_ID}"/>`);
  return out;
}

/**
 * Matches the elements `ownedMetadata` writes (and their counterparts in other EPUBs), so an
 * update can remove exactly those. `pub-id` is never matched.
 */
export const OWNED_METADATA: RegExp[] = [
  /<dc:(title|creator|language|description|publisher|date|subject|rights|source)\b[^>]*?(\/>|>[\s\S]*?<\/dc:\1>)/g,
  /<dc:identifier\b(?![^>]*\bid="pub-id")[^>]*?(\/>|>[\s\S]*?<\/dc:identifier>)/g,
  /<meta\b[^>]*\brefines="#(title|subtitle|creator-\d+|series|isbn(-\d+)?|id-\d+|lang)"[^>]*?(\/>|>[\s\S]*?<\/meta>)/g,
  /<meta\b[^>]*\bproperty="(belongs-to-collection|dcterms:modified)"[^>]*?(\/>|>[\s\S]*?<\/meta>)/g,
  /<meta\b[^>]*\bname="(calibre:series|calibre:series_index|cover)"[^>]*\/>/g,
];

export function metadataXml(m: BookMetadata, hasCover: boolean): string {
  return `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n${[pubIdXml(m.uuid), ...ownedMetadata(m, hasCover)].join("\n")}\n</metadata>`;
}

export function opfXml(input: OpfInput): string {
  const lang = escapeXml(input.metadata.language);
  const manifest = input.manifest
    .map((item) => {
      const props = item.properties ? ` properties="${item.properties}"` : "";
      return `<item id="${escapeXml(item.id)}" href="${escapeXml(item.href)}" media-type="${item.mediaType}"${props}/>`;
    })
    .join("\n");
  const spine = input.spine
    .map(
      (s) => `<itemref idref="${escapeXml(s.id)}" linear="${s.linear === false ? "no" : "yes"}"/>`,
    )
    .join("\n");
  const guide = input.guide.length
    ? `\n<guide>\n${input.guide
        .map(
          (g) =>
            `<reference type="${g.type}" title="${escapeXml(g.title)}" href="${escapeXml(g.href)}"/>`,
        )
        .join("\n")}\n</guide>`
    : "";
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${lang}">
${metadataXml(input.metadata, input.hasCover)}
<manifest>
${manifest}
</manifest>
<spine toc="ncx"${isRtlLanguage(input.metadata.language) ? ' page-progression-direction="rtl"' : ""}>
${spine}
</spine>${guide}
</package>
`;
}
