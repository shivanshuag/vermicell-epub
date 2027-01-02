// W-97 precedence and W-89 PDF fallbacks: the book's metadata, field by field, with where each
// value came from.
//
// ISBN discovery (W-99) and language detection (W-100) run in S16 and arrive as `detected`.
// W-89: the title from the largest text on the first pages arrives as `detected.title` (S18).

import { scriptOfLanguage } from "../script/registry.ts";
import type {
  Author,
  BookMetadata,
  Identifier,
  MetadataInput,
  MetadataSource,
  PdfMetadata,
  Report,
} from "../types.ts";
import {
  authorNames,
  isJobName,
  isPrintedTitle,
  type Printed,
  repairField,
} from "./book-details.ts";
import { scriptTitleText } from "./s9-screenplay.ts";

/** Used when nothing else gives a date, so output never depends on the clock (W-96, W-98). */
export const FIXED_MODIFIED = "2000-01-01T00:00:00Z";

export interface ResolvedMetadata {
  metadata: BookMetadata;
  sources: Report["metadata"];
}

/** What S16 found in the text (W-99, W-100), for fields the caller left empty. */
export interface DetectedMetadata {
  /** The detected primary language, when detection was conclusive (W-100). */
  language?: string;
  /** A discovered ebook or unlabelled ISBN, written as a dc:identifier (W-99). */
  isbn?: Identifier;
  /** A discovered print-only ISBN, written as dc:source (W-99). */
  source?: Identifier;
  /** W-89: the largest text on the first pages, for a missing or junk PDF title. */
  title?: string;
  /**
   * W-1236: a screenplay's title-page title. It wins over the PDF title (scripts' PDF titles
   * are mostly a draft's file name or "Print").
   */
  scriptTitle?: string;
  /** W-1236 (WP-BY): the book is a screenplay (its PDF title is cut short of draft words). */
  screenplay?: boolean;
  /** W-1990, W-1991: what the first pages print, to check the PDF's title and authors by. */
  printed?: Printed;
  /** W-1992: the document's own DOI. */
  doi?: Identifier;
  /** W-1236 (WP-BY): the running head of a screenplay's pages, cut short of draft words. */
  scriptRunningTitle?: string;
}

// W-2614. Treat only complete, plain-text paragraph wrappers as markup.
// Do not interpret arbitrary angle brackets or render HTML from the document.
function descriptionText(value: string | undefined): string | undefined {
  if (!value || !/^<p[\s>]/iu.test(value)) return value;
  const paragraph = /<p(?:\s+[^<>]*)?>([^<]*)<\/p\s*>\s*/iuy;
  const parts: string[] = [];
  while (paragraph.lastIndex < value.length) {
    const match = paragraph.exec(value);
    if (!match) return value;
    parts.push(match[1]?.trim() ?? "");
  }
  return parts
    .join("\n\n")
    .replace(/^SUMMARY:\s+/u, "")
    .trim();
}

export function resolveMetadata(
  input: MetadataInput,
  pdf: PdfMetadata,
  fingerprint: Uint8Array,
  detected: DetectedMetadata = {},
): ResolvedMetadata {
  const sources: Report["metadata"] = {};
  const pick = <T>(
    field: string,
    ...candidates: Array<[MetadataSource, T | undefined]>
  ): T | undefined => {
    for (const [source, value] of candidates) {
      if (given(value)) {
        sources[field] = { value, source };
        return value;
      }
    }
    return undefined;
  };
  const caller = (value: string | undefined) => (value === undefined ? undefined : value.trim());
  const xmp = (key: string) => repairField(pdf.xmp[key]);
  const junkTitle = (t: string | undefined) => {
    const title = usableTitle(repairField(t), [pdf.producer, pdf.creator]);
    // W-1990: a title the first pages don't print gives way to the one they do.
    if (!title || !detected.title || detected.screenplay || !detected.printed) return title;
    return isPrintedTitle(title, detected.printed, detected.title) ? title : undefined;
  };

  const pdfTitle = junkTitle(xmp("dc:title")) ?? junkTitle(pdf.title);
  // W-1236 (changed in WP-BY): a screenplay's PDF title is mostly its draft's file name; it
  // counts as it is only when it holds no draft words, else after the running head, cut.
  // The largest text of its first pages (W-89) is a scene heading, never the title.
  const scriptPdf = detected.screenplay ? scriptTitleText(pdfTitle) : undefined;
  const title =
    pick<string>(
      "title",
      ["caller", caller(input.title)],
      ["detected", clean(detected.scriptTitle)],
      ["pdf", scriptPdf ? (scriptPdf.clean ? scriptPdf.title : undefined) : pdfTitle],
      ["detected", clean(detected.scriptRunningTitle)],
      ["pdf", scriptPdf?.title],
      ["detected", detected.screenplay ? undefined : clean(detected.title)],
      ["detected", titleFromFileName(input.fileName)],
      ["default", "Untitled"],
    ) ?? "Untitled";
  const authors =
    pick<Author[]>(
      "authors",
      ["caller", input.authors?.filter((a) => a.name.trim()).map(trimAuthor)],
      [
        "pdf",
        usableAuthors(
          repairField(pdf.xmp["dc:creator"]) ?? repairField(pdf.author),
          pdf.producer,
          detected.printed,
        ).map((name) => ({ name })),
      ],
    ) ?? [];
  const language =
    pick<string>(
      "language",
      ["caller", caller(input.language)],
      // W-100: the PDF's language counts only when it agrees with the text ("en-GB" refines
      // "en"), or when detection was inconclusive.
      [
        "pdf",
        pdfLanguage(
          languageTag(clean(pdf.language)) ?? languageTag(xmp("dc:language")),
          detected.language,
        ),
      ],
      ["detected", detected.language],
      ["default", "und"],
    ) ?? "und";

  const identifiers: Identifier[] = [...(input.identifiers ?? [])]
    .map((id) => ({ scheme: id.scheme.trim().toLowerCase(), value: id.value.trim() }))
    .filter((id) => id.value);
  const isbn = caller(input.isbn);
  if (isbn && !identifiers.some((id) => id.scheme === "isbn"))
    identifiers.unshift({ scheme: "isbn", value: isbn });
  if (identifiers.length) sources.identifiers = { value: identifiers, source: "caller" };
  // W-99: a discovered ISBN only when the caller gave none.
  let source: Identifier | undefined;
  if (!identifiers.some((id) => id.scheme === "isbn")) {
    if (detected.isbn) {
      identifiers.push(detected.isbn);
      sources.isbn = { value: detected.isbn.value, source: "detected" };
    } else if (detected.source) {
      source = detected.source;
      sources.source = { value: detected.source.value, source: "detected" };
    }
  }

  // W-1992: the document's own DOI, as an identifier.
  if (detected.doi && !identifiers.some((id) => id.scheme === "doi")) {
    identifiers.push(detected.doi);
    sources.doi = { value: detected.doi.value, source: "detected" };
  }

  const xmpDescription = descriptionText(xmp("dc:description"));
  const metadata: BookMetadata = {
    title,
    titleSort: pick("titleSort", ["caller", caller(input.titleSort)]),
    subtitle: pick("subtitle", ["caller", caller(input.subtitle)]),
    authors,
    language,
    uuid: uuidFromHash(fingerprint),
    identifiers,
    ...(source ? { source } : {}),
    series: pick("series", [
      "caller",
      input.series?.name.trim()
        ? { name: input.series.name.trim(), index: input.series.index }
        : undefined,
    ]),
    description: pick<string>(
      "description",
      ["caller", caller(input.description)],
      [
        "pdf",
        xmpDescription && xmpDescription.length > 40 && xmpDescription !== title
          ? xmpDescription
          : undefined,
      ],
    ),
    publisher: pick<string>(
      "publisher",
      ["caller", caller(input.publisher)],
      ["pdf", xmp("dc:publisher")],
    ),
    published: pick<string>(
      "published",
      ["caller", caller(input.published)],
      ["pdf", xmpDate(xmp("dc:date"))],
    ),
    subjects:
      pick<string[]>(
        "subjects",
        ["caller", input.subjects?.map((s) => s.trim()).filter(Boolean)],
        [
          "pdf",
          xmp("dc:subject")
            ?.split(/\s*[,;]\s*/)
            .filter(Boolean),
        ],
      ) ?? [],
    rights: pick<string>("rights", ["caller", caller(input.rights)]),
    modified:
      pick<string>(
        "modified",
        ["caller", isoTimestamp(input.modified)],
        ["pdf", pdfDate(pdf.modDate)],
        ["default", FIXED_MODIFIED],
      ) ?? FIXED_MODIFIED,
  };
  return { metadata, sources };
}

function given(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function trimAuthor(a: Author): Author {
  const out: Author = { name: a.name.trim() };
  if (a.sortName?.trim()) out.sortName = a.sortName.trim();
  if (a.role?.trim()) out.role = a.role.trim();
  return out;
}

const PLACEHOLDER_TITLE =
  /^(untitled|document|title|book|new document|untitled document|pr[eé]sentation powerpoint|powerpoint presentation)\s*\d*$/i;
const APP_PREFIX =
  /^(microsoft (word|powerpoint|excel)|libreoffice|openoffice|adobe [a-z]+|pages)\s*-/i;

/**
 * W-1992: a language tag in its standard form ("EN" is "en", the old "iw" is "he"), or undefined
 * for what is no tag ("English").
 */
function languageTag(value: string | undefined): string | undefined {
  if (!value || !/^[a-z]{2,3}([-_][a-z0-9]{2,8})*$/i.test(value)) return undefined;
  try {
    return Intl.getCanonicalLocales(value.replace(/_/g, "-"))[0];
  } catch {
    return undefined;
  }
}

function pdfLanguage(pdf: string | undefined, detected: string | undefined) {
  if (!pdf || !detected) return pdf;
  if (pdf.toLowerCase().split(/[-_]/)[0] === detected.toLowerCase()) return pdf;
  // W-145 (WP-L2): a PDF's language written in the detected one's non-Latin script is kept
  // ("fa" or "ur" over text S16 calls Arabic: S16 cannot tell those apart). Latin and Cyrillic
  // name no single language, and there S16's stop words decide.
  const script = scriptOfLanguage(detected);
  return script?.lang && scriptOfLanguage(pdf) === script ? pdf : undefined;
}

/** W-89: drops titles that are placeholders, file names or tool boilerplate. */
export function usableTitle(
  title: string | undefined,
  apps: Array<string | undefined> = [],
): string | undefined {
  const t = clean(title);
  if (!t) return undefined;
  if (/^[\p{P}\p{S}\s]*$/u.test(t) || /^\d+$/.test(t)) return undefined;
  if (PLACEHOLDER_TITLE.test(t) || APP_PREFIX.test(t) || isJobName(t)) return undefined;
  if (/\.(pdf|docx?|odt|rtf|txt|indd|tex|pages)$/i.test(t)) return undefined;
  if (/_/.test(t) && !/\s/.test(t)) return undefined;
  if (apps.some((app) => app && clean(app)?.toLowerCase() === t.toLowerCase())) return undefined;
  return t;
}

/** W-89: "the_time_machine.pdf" → "the time machine". */
export function titleFromFileName(fileName: string | undefined): string | undefined {
  const base = fileName
    ?.split(/[\\/]/)
    .pop()
    ?.replace(/\.[a-z0-9]{1,5}$/i, "");
  return clean(base?.replace(/_+/g, " "));
}

export function usableAuthors(
  author: string | undefined,
  producer?: string,
  printed?: Printed,
): string[] {
  const a = clean(author);
  if (!a) return [];
  const names = a
    .split(/\s*;\s*/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s &&
        !/@/.test(s) &&
        !/^[a-z]*\d[a-z0-9]*$/.test(s) && // a login name
        s !== clean(producer),
    );
  return authorNames(names, printed);
}

function clean(text: string | undefined): string | undefined {
  const t = text?.replace(/\s+/g, " ").trim();
  return t || undefined;
}

/** "D:20261110233058+00'00'" → "2026-11-10T23:30:58Z". */
export function pdfDate(date: string | undefined): string | undefined {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(date ?? "");
  if (!m) return undefined;
  const [, y, mo = "01", d = "01", h = "00", mi = "00", s = "00"] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
}

/** Any ISO 8601 date or timestamp → the CCYY-MM-DDThh:mm:ssZ form dcterms:modified needs. */
export function isoTimestamp(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)) return v;
  const parsed = Date.parse(/^\d{4}(-\d{2}){0,2}$/.test(v) ? `${v}T00:00:00Z` : v);
  return Number.isNaN(parsed)
    ? undefined
    : new Date(parsed).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function xmpDate(date: string | undefined): string | undefined {
  const m = /^(\d{4})(-\d{2})?(-\d{2})?/.exec(date ?? "");
  return m ? m[0] : undefined;
}

/** A name-based (version 5 layout) UUID from the file's hash, so it never changes (W-96). */
export function uuidFromHash(hash: Uint8Array): string {
  const b = Array.from(hash.slice(0, 16));
  while (b.length < 16) b.push(0);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x50;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const hex = b.map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
}

/** The cover's media type from its first bytes, or undefined when it is neither JPEG nor PNG. */
export function imageType(bytes: Uint8Array): "image/jpeg" | "image/png" | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "image/png";
  return undefined;
}
