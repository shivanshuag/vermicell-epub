// W-113 updateEpubMetadata: change a book's metadata (and cover) without converting again.
// Rewrites only the OPF metadata we own, the NCX title and authors, the cover files, and on a
// language change the `lang` attributes of each XHTML root. Every other ZIP entry is copied
// byte for byte, without recompressing.

import { imageType, isoTimestamp } from "../stages/metadata.ts";
import type { Author, BookMetadata, Identifier, MetadataUpdate } from "../types.ts";
import { ncxDocTitle } from "./nav.ts";
import { COVER_IMAGE_ID, OWNED_METADATA, ownedMetadata } from "./opf.ts";
import { COVER_PAGE, coverHref, coverXhtml, zipEpub } from "./writer.ts";
import { escapeXml } from "./xhtml.ts";
import { entry, entryData, readZip, type ZipEntry } from "./zip.ts";

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/**
 * Returns new EPUB bytes with `update` applied: a present field replaces the old value, `null`
 * removes it, an absent field keeps it. The unique identifier never changes. Throws, and
 * returns nothing partial, when the EPUB or the cover can't be read.
 */
export function updateEpubMetadata(epub: Uint8Array, update: MetadataUpdate): Uint8Array {
  const entries = readZip(epub);
  const byName = new Map(entries.map((e) => [e.name, e]));
  const read = (name: string) => {
    const e = byName.get(name);
    return e ? decoder.decode(entryData(e)) : undefined;
  };
  const changed = new Map<string, Uint8Array>();
  const removed = new Set<string>();
  const added: ZipEntry[] = [];

  const opfPath = /full-path="([^"]+)"/.exec(read("META-INF/container.xml") ?? "")?.[1];
  let opf = opfPath ? read(opfPath) : undefined;
  if (!opfPath || opf === undefined) throw new Error("Not an EPUB: no package document found.");
  const dir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const uniqueId = /<package\b[^>]*\bunique-identifier="([^"]+)"/.exec(opf)?.[1] ?? "pub-id";

  const current = readOpfMetadata(opf);
  const merged = applyUpdate(current, update);

  // Cover first: it decides whether the metadata names one.
  const coverItem = /<item\b[^>]*\bproperties="[^"]*\bcover-image\b[^"]*"[^>]*\/>/.exec(opf)?.[0];
  let hasCover = coverItem !== undefined;
  if (update.cover === null && coverItem) {
    const href = attr(coverItem, "href");
    if (href) removed.add(dir + href);
    opf = opf.replace(coverItem, "");
    const page = /<item\b[^>]*\bid="cover"[^>]*\/>/.exec(opf)?.[0];
    if (page) {
      const pageHref = attr(page, "href");
      if (pageHref) removed.add(dir + pageHref);
      opf = opf.replace(page, "").replace(/<itemref\b[^>]*\bidref="cover"[^>]*\/>\s*/, "");
      opf = opf.replace(/<reference\b[^>]*\btype="cover"[^>]*\/>\s*/, "");
      const nav = navPath(opf, dir);
      const navText = nav ? read(nav) : undefined;
      if (nav && navText && pageHref) {
        const li = new RegExp(
          `<li><a epub:type="cover" href="${escapeRe(pageHref)}">[^<]*</a></li>\\s*`,
        );
        if (li.test(navText)) changed.set(nav, encoder.encode(navText.replace(li, "")));
      }
    }
    hasCover = false;
  } else if (update.cover) {
    const mediaType = imageType(update.cover);
    if (!mediaType) throw new Error("The cover must be a JPEG or PNG image.");
    const href = coverHref(mediaType);
    if (coverItem) {
      // W-113: an explicit replacement takes the place of a generated
      // facsimile and opens the book like a caller-supplied cover.
      const auxiliary = /<itemref idref="cover" linear="no"\/>\s*/;
      if (auxiliary.test(opf))
        opf = opf
          .replace(auxiliary, "")
          .replace(/<spine([^>]*)>/, `<spine$1>\n<itemref idref="cover" linear="yes"/>`);
      const oldHref = attr(coverItem, "href") ?? "";
      const item = coverItem
        .replace(/href="[^"]*"/, `href="${href}"`)
        .replace(/media-type="[^"]*"/, `media-type="${mediaType}"`);
      opf = opf.replace(coverItem, item);
      if (oldHref !== href) {
        removed.add(dir + oldHref);
        // Point the cover page at the new file name.
        const pageHref = attr(/<item\b[^>]*\bid="cover"[^>]*\/>/.exec(opf)?.[0] ?? "", "href");
        const page = pageHref ? read(dir + pageHref) : undefined;
        if (pageHref && page)
          changed.set(dir + pageHref, encoder.encode(page.replaceAll(`"${oldHref}"`, `"${href}"`)));
      }
    } else {
      opf = opf
        .replace(
          "</manifest>",
          `<item id="${COVER_IMAGE_ID}" href="${href}" media-type="${mediaType}" properties="cover-image"/>\n<item id="cover" href="${COVER_PAGE}" media-type="application/xhtml+xml"/>\n</manifest>`,
        )
        .replace(/<spine([^>]*)>/, `<spine$1>\n<itemref idref="cover" linear="yes"/>`);
      if (/<guide>/.test(opf)) {
        opf = opf.replace(
          "<guide>",
          `<guide>\n<reference type="cover" title="Cover" href="${COVER_PAGE}"/>`,
        );
      }
      added.push(entry(dir + COVER_PAGE, encoder.encode(coverXhtml(merged.language, href))));
    }
    if (byName.has(dir + href)) changed.set(dir + href, new Uint8Array(update.cover));
    else added.push(entry(dir + href, new Uint8Array(update.cover), false));
    removed.delete(dir + href);
    hasCover = true;
  }

  // The metadata elements we own are replaced; pub-id and anything unknown stay as they are.
  opf = opf.replace(
    /(<metadata\b[^>]*>)([\s\S]*?)(<\/metadata>)/,
    (_, open: string, body: string, close: string) => {
      let kept = body;
      for (const re of [...OWNED_METADATA, ownedIdentifier(uniqueId)]) {
        kept = kept.replace(re, (match) =>
          new RegExp(`\\bid="${escapeRe(uniqueId)}"`).test(match) ? match : "",
        );
      }
      const lines = kept
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      return `${open}\n${[...lines, ...ownedMetadata(merged, hasCover)].join("\n")}\n${close}`;
    },
  );
  if (merged.language !== current.language) {
    opf = opf.replace(/(<package\b[^>]*\bxml:lang=")[^"]*"/, `$1${escapeXml(merged.language)}"`);
  }
  changed.set(opfPath, encoder.encode(opf));

  // The NCX's own copy of the title and authors.
  const ncxHref = attr(
    /<item\b[^>]*\bmedia-type="application\/x-dtbncx\+xml"[^>]*\/>/.exec(opf)?.[0] ?? "",
    "href",
  );
  const ncx = ncxHref ? read(dir + ncxHref) : undefined;
  if (ncxHref && ncx) {
    let next = ncx.replace(
      /<docTitle>[\s\S]*?<\/docTitle>(\s*<docAuthor>[\s\S]*?<\/docAuthor>)*/,
      ncxDocTitle(merged),
    );
    if (merged.language !== current.language) {
      next = next.replace(/(<ncx\b[^>]*\bxml:lang=")[^"]*"/, `$1${escapeXml(merged.language)}"`);
    }
    if (next !== ncx) changed.set(dir + ncxHref, encoder.encode(next));
  }

  // A new language goes on the root element of every XHTML file, and nowhere else in them.
  if (merged.language !== current.language) {
    const lang = escapeXml(merged.language);
    for (const e of [...entries, ...added]) {
      if (!/\.x?html$/i.test(e.name)) continue;
      const before = changed.has(e.name)
        ? decoder.decode(changed.get(e.name))
        : decoder.decode(entryData(e));
      const after = before.replace(/<html\b[^>]*>/, (tag) =>
        tag.replace(/\b(xml:lang|lang)="[^"]*"/g, (_, name: string) => `${name}="${lang}"`),
      );
      if (after === before) continue;
      const addedIndex = added.indexOf(e);
      if (addedIndex >= 0) added[addedIndex] = entry(e.name, encoder.encode(after));
      else changed.set(e.name, encoder.encode(after));
    }
  }

  const out: ZipEntry[] = [];
  for (const e of entries) {
    if (removed.has(e.name) || e.name === "mimetype") continue;
    const data = changed.get(e.name);
    out.push(data ? entry(e.name, data, !/\.(jpe?g|png|gif)$/i.test(e.name)) : e);
  }
  return zipEpub([...out, ...added]);
}

/** Identifiers other than the package's unique one. */
function ownedIdentifier(uniqueId: string): RegExp {
  return new RegExp(
    `<dc:identifier\\b(?![^>]*\\bid="${escapeRe(uniqueId)}")[^>]*?(\\/>|>[\\s\\S]*?<\\/dc:identifier>)`,
    "g",
  );
}

function applyUpdate(current: BookMetadata, update: MetadataUpdate): BookMetadata {
  const pick = <K extends keyof BookMetadata>(key: K, value: BookMetadata[K] | null | undefined) =>
    value === undefined ? current[key] : (value ?? undefined);
  const text = (value: string | null | undefined) =>
    value === undefined || value === null ? value : value.trim() || null;

  let identifiers = current.identifiers;
  if (update.identifiers !== undefined) {
    identifiers = (update.identifiers ?? []).filter((id) => id.value.trim());
  }
  if (update.isbn !== undefined) {
    identifiers = identifiers.filter((id) => id.scheme !== "isbn");
    if (update.isbn?.trim()) identifiers.unshift({ scheme: "isbn", value: update.isbn.trim() });
  }
  return {
    title: update.title === null ? "Untitled" : (text(update.title) ?? current.title),
    titleSort: pick("titleSort", text(update.titleSort)),
    subtitle: pick("subtitle", text(update.subtitle)),
    authors:
      update.authors === undefined
        ? current.authors
        : (update.authors ?? []).filter((a) => a.name.trim()),
    language: update.language === null ? "und" : (text(update.language) ?? current.language),
    uuid: current.uuid,
    identifiers,
    series: pick(
      "series",
      update.series === undefined ? undefined : update.series?.name.trim() ? update.series : null,
    ),
    description: pick("description", text(update.description)),
    publisher: pick("publisher", text(update.publisher)),
    published: pick("published", text(update.published)),
    subjects: update.subjects === undefined ? current.subjects : (update.subjects ?? []),
    rights: pick("rights", text(update.rights)),
    modified: isoTimestamp(update.modified ?? undefined) ?? current.modified,
  };
}

/** Reads back the metadata this package writes (and the common Dublin Core fields of others). */
export function readOpfMetadata(opf: string): BookMetadata {
  const block = /<metadata\b[\s\S]*?<\/metadata>/.exec(opf)?.[0] ?? "";
  const uniqueId = /<package\b[^>]*\bunique-identifier="([^"]+)"/.exec(opf)?.[1];
  const elements = (tag: string) =>
    [...block.matchAll(new RegExp(`<dc:${tag}\\b([^>]*)>([\\s\\S]*?)</dc:${tag}>`, "g"))].map(
      (m) => ({
        id: attr(m[1] ?? "", "id"),
        text: unescapeXml(m[2] ?? "").trim(),
      }),
    );
  const refines = (id: string | undefined, property: string) =>
    id === undefined
      ? undefined
      : unescapeXml(
          new RegExp(
            `<meta\\b(?=[^>]*\\brefines="#${escapeRe(id)}")(?=[^>]*\\bproperty="${property}")[^>]*>([^<]*)</meta>`,
          ).exec(block)?.[1] ?? "",
        ).trim() || undefined;
  const meta = (property: string) =>
    unescapeXml(
      new RegExp(`<meta\\b[^>]*\\bproperty="${property}"[^>]*>([^<]*)</meta>`).exec(block)?.[1] ??
        "",
    ).trim() || undefined;
  const named = (name: string) => {
    const value = new RegExp(
      `<meta\\b(?=[^>]*\\bname="${escapeRe(name)}")[^>]*\\bcontent="([^"]*)"`,
    ).exec(block)?.[1];
    return value === undefined ? undefined : unescapeXml(value);
  };

  const titles = elements("title");
  const main = titles.find((t) => refines(t.id, "title-type") === "main") ?? titles[0];
  const subtitle = titles.find((t) => t !== main && refines(t.id, "title-type") === "subtitle");
  const authors: Author[] = elements("creator").map((c) => {
    const a: Author = { name: c.text };
    const sortName = refines(c.id, "file-as");
    const role = refines(c.id, "role");
    if (sortName) a.sortName = sortName;
    if (role && role !== "aut") a.role = role;
    return a;
  });

  let uuid = "";
  const identifiers: Identifier[] = [];
  for (const id of elements("identifier")) {
    if (id.id !== undefined && id.id === uniqueId) {
      uuid = id.text.replace(/^urn:uuid:/, "");
      continue;
    }
    const m =
      /^urn:(isbn|doi|uuid):(.*)$/.exec(id.text) ?? /^([a-z][a-z0-9-]*):(.*)$/i.exec(id.text);
    identifiers.push(
      m
        ? { scheme: (m[1] as string).toLowerCase(), value: m[2] as string }
        : { scheme: "other", value: id.text },
    );
  }

  const seriesName = meta("belongs-to-collection") ?? named("calibre:series");
  const position = meta("group-position") ?? named("calibre:series_index");
  const index = position !== undefined && position !== "" ? Number(position) : undefined;
  return {
    title: main?.text ?? "",
    titleSort: refines(main?.id, "file-as"),
    subtitle: subtitle?.text,
    authors,
    language: elements("language")[0]?.text ?? "und",
    uuid,
    identifiers,
    series: seriesName
      ? { name: seriesName, index: Number.isFinite(index) ? index : undefined }
      : undefined,
    description: elements("description")[0]?.text,
    publisher: elements("publisher")[0]?.text,
    published: elements("date")[0]?.text,
    subjects: elements("subject").map((s) => s.text),
    rights: elements("rights")[0]?.text,
    modified: meta("dcterms:modified") ?? "2000-01-01T00:00:00Z",
  };
}

function navPath(opf: string, dir: string): string | undefined {
  const href = attr(
    /<item\b[^>]*\bproperties="[^"]*\bnav\b[^"]*"[^>]*\/>/.exec(opf)?.[0] ?? "",
    "href",
  );
  return href ? dir + href : undefined;
}

function attr(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}
