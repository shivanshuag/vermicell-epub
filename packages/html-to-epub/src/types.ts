// Public types of html-to-epub.

export interface Author {
  name: string;
}

/** What the caller already knows; every field given here wins over what the page says. */
export interface MetadataOverride {
  title?: string;
  authors?: Author[];
  site?: string;
  published?: string;
  language?: string;
  description?: string;
}

/**
 * Fetches one image. Returns null (or throws) when it can't; the image is then left out.
 *
 * What it throws tells the converter what to do next (`PictureFailure`; `pictureFailure()` makes
 * one from a `Response`): after a 429 or 503 the site is given time and asked again slowly, after
 * a throw with no `status` (a dropped connection, a timeout) or a server error the picture is
 * tried once more after a wait, and any other status is final. A message that says "too large" is
 * final too. Null says nothing about why: the picture is tried once more at once.
 *
 * `signal` ends the request when the time for the book's pictures is up (`limits.imageTimeMs`).
 */
export type FetchImage = (
  url: string,
  options?: { signal?: AbortSignal },
) => Promise<Uint8Array | null>;

/** What a thrown error may say about an image that did not come. */
export interface PictureFailure extends Error {
  /** The HTTP status, when the site answered. */
  status?: number;
  /** How long the site asks to wait (its Retry-After header), in milliseconds. */
  retryAfterMs?: number;
}

/** Pictures that could not be fetched, by why. */
export interface PicturesNotFetched {
  /** The site kept answering that it is too busy (429, 503). */
  busy: number;
  /** The time for the book's pictures was up. */
  timeLimit: number;
  /** The site does not have them or refuses them (404, 410, 403 and the like). */
  gone: number;
  /** Everything else: no answer, a server error, no reason given. */
  failed: number;
}

/**
 * Fetches a page of the article's own site (a picture's page, for its larger copy): its HTML,
 * or null (or a throw) when it can't. The converter asks for few (MAX_PICTURE_PAGES a book).
 */
export type FetchPage = (url: string) => Promise<string | null>;

/** Pixels an SVG renderer gives: RGBA, 8 bits per channel, row by row. */
export interface SvgPixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/**
 * Draws an SVG picture: `markup` (a whole SVG document, its root sized `width` × `height`) as
 * `width` × `height` pixels. Null (or a throw) when it can't; the picture is then kept as SVG.
 */
export type RenderSvg = (
  markup: string,
  width: number,
  height: number,
) => Promise<SvgPixels | null>;

/**
 * Decodes a picture in a format the converter has no decoder of its own for (`type` is the
 * sniffed format: "avif") to RGBA pixels. Null (or a throw) when it can't; the picture is then
 * dropped, with a link to it in the text.
 */
export type DecodeImage = (bytes: Uint8Array, type: string) => Promise<SvgPixels | null>;

export interface ConvertOptions {
  /** The page's HTML, as served or as captured from the live DOM. */
  html: string;
  /** The page's address: resolves relative links and is the book's source. */
  url: string;
  /** Downloads images. Without it the book has no images (a title card is the cover). */
  fetchImage?: FetchImage;
  /**
   * Fetches a page of the article's site: a thumbnail that links to its picture's own page
   * (an encyclopedia's image page, a blog's attachment page) is replaced by the picture shown
   * there, when it is the same picture larger. Without it thumbnails stay as they are, unless
   * the page links to the larger picture file itself.
   */
  fetchPage?: FetchPage;
  metadata?: MetadataOverride;
  /** The modification time written into the book; defaults to the current time. */
  now?: Date;
  /**
   * Draws the book's SVG pictures (charts, maps), which go into it as PNG. Defaults to the
   * browser's own renderer where there is one; in Node pass one (`nodeSvgRenderer()` from the
   * `/node` entry). `null`, or no renderer at all, keeps them as SVG, with a warning.
   */
  renderSvg?: RenderSvg | null;
  /**
   * Decodes AVIF pictures, which go into the book as JPEG or PNG. Defaults to the browser's own
   * decoder where there is one; in Node pass one (`nodeImageDecoder()` from the `/node` entry).
   * `null`, or no decoder at all, drops them (a link to each stays in the text).
   */
  decodeImage?: DecodeImage | null;
  /** Limits (defaults in `DEFAULT_LIMITS`). */
  limits?: Partial<Limits>;
  /**
   * The following pages of a multi-page article, in order (fetched by the caller from
   * `report.nextPages`): their text is added to the first page's, in one book.
   */
  pages?: Array<{ html: string; url: string }>;
}

export interface Limits {
  /** Images fetched at most (the rest are left out). */
  maxImages: number;
  /** Bytes of images kept in the book, in total. */
  maxImageBytes: number;
  /** Longest side of an image in the book, in pixels. */
  maxImageSide: number;
  /** Images fetched at the same time. */
  concurrency: number;
  /**
   * Time for fetching all the images of a book together, in milliseconds. When it is up, the
   * images fetched so far stay and the rest become links, counted in `report.imagesNotFetched`.
   */
  imageTimeMs: number;
}

export type GiveUpCode =
  | "no-article"
  | "too-short"
  | "mostly-links"
  | "paywalled"
  | "blocked"
  | "bad-input";

export interface GiveUp {
  code: GiveUpCode;
  message: string;
}

export type Source = "override" | "json-ld" | "opengraph" | "meta" | "page" | "readability" | "url";

export interface ArticleMetadata {
  title: string;
  authors: Author[];
  site: string;
  /** ISO 8601 date or date-time, as the page gave it (normalised). */
  published?: string;
  modified?: string;
  language: string;
  description?: string;
  url: string;
  canonicalUrl: string;
  leadImage?: string;
  dir?: "ltr" | "rtl";
}

export interface ImageReport {
  url: string;
  status: "kept" | "duplicate" | "dropped";
  reason?: string;
  /** Format in the book (after any conversion). */
  type?: string;
  width?: number;
  height?: number;
  bytes?: number;
  converted?: string;
}

export interface Report {
  metadata?: ArticleMetadata;
  /** Where each metadata field came from. */
  sources: Partial<Record<keyof ArticleMetadata, Source>>;
  wordCount: number;
  readingMinutes: number;
  headings: number;
  paragraphs: number;
  codeBlocks: number;
  tables: number;
  footnotes: number;
  embeds: number;
  images: ImageReport[];
  /** Set when images could not be fetched: how many, by why (a warning says it in words). */
  imagesNotFetched?: PicturesNotFetched;
  imageBytes: number;
  cover: "lead-image" | "content-image" | "title-card" | "none";
  removed: string[];
  warnings: string[];
  /** Pages of the article in the book (1 unless `pages` were given). */
  pages: number;
  /**
   * Further pages of a multi-page article that were not given, in order (from rel=next,
   * "Next page" and numbered page links); fetch them and pass them as `pages`.
   */
  nextPages: string[];
  timings: Record<string, number>;
  epubBytes?: number;
  /** Set when the page was read as a discussion thread: its comments, and a submitted link. */
  thread?: { comments: number; link: boolean };
}

export type ConvertResult =
  | { epub: Uint8Array; report: Report; gaveUp?: undefined }
  | { gaveUp: GiveUp; report: Report; epub?: undefined };
