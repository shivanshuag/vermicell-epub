// Fetches the article's images through the injected fetcher and makes them fit for e-readers:
// JPEG, PNG and GIF are kept (downscaled to the longest side limit, re-encoded when too big);
// WebP is decoded (pure TypeScript, @stacksjs/ts-webp) and stored as JPEG, or PNG when it has
// transparency; AVIF is decoded by the caller's decoder (`decodeImage`: the browser's own, or
// `nodeImageDecoder()` in Node) and stored the same way, or, with no decoder, dropped and
// replaced by a link to the original (srcset/<picture> choice and the Node fetcher's Accept
// header avoid it where the site offers an alternative).
// SVG (picture files, and the page's own SVG charts sent as data URLs) is cleaned, with the
// pictures it holds put inside it (src/svg.ts), then drawn as a PNG (src/images/rasterize.ts)
// and stored like any other picture; with no renderer it stays SVG. Tiny images and tracking
// pixels are skipped and identical images are stored once.

import { parseHtml } from "../dom.ts";
import { base64, prepareSvgMarkup, svgFromDataUrl } from "../svg.ts";
import type {
  DecodeImage,
  FetchImage,
  FetchPage,
  ImageReport,
  Limits,
  PicturesNotFetched,
  RenderSvg,
} from "../types.ts";
import {
  decodeJpeg,
  decodePng,
  encodeJpeg,
  encodePng,
  isOpaque,
  type Rgba,
  resize,
} from "./codec.ts";
import { NotFetched, notFetchedWarning, PictureFetcher, Places } from "./fetching.ts";
import { decodeGifFirstFrame } from "./gif.ts";
import {
  LARGER_FACTOR,
  MAX_PICTURE_PAGES,
  pagePictures,
  pixelsOf,
  samePicture,
  sameStem,
  THUMB_WIDTH,
} from "./larger.ts";
import {
  blank,
  dataUrlBytes,
  drawSize,
  onWhite,
  sizedMarkup,
  wrappedPicture,
} from "./rasterize.ts";
import { sniff } from "./sniff.ts";
import { decodeWebp } from "./webp.ts";

export interface BookImage {
  href: string;
  mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/svg+xml";
  bytes: Uint8Array;
  width: number;
  height: number;
  /** Made from an SVG (drawn, or the one picture it wrapped): a chart or map, never the cover. */
  fromSvg?: boolean;
}

export type Prepared =
  | { ok: true; image: Omit<BookImage, "href">; converted?: string }
  | { ok: false; reason: string; width?: number; height?: number; why?: NotFetched["why"] };

const TRACKING =
  /(doubleclick\.net|google-analytics\.com|googletagmanager|facebook\.com\/tr|scorecardresearch|quantserve|chartbeat|parsely|pixel\.|\/pixel[./?]|\/beacon|\/track(ing)?[./?]|\/b\/ss\/|bat\.bing|analytics\.|stats\.wp\.com|\/1x1\.|spacer\.gif|blank\.gif|\/clear\.gif|cdn\.substack\.com\/open\?|\/ping\?|feeds\.feedburner)/i;

/** A picture over this many bytes is re-encoded (an e-reader page needs no more). */
const MAX_BYTES_AS_IS = 1_000_000;
/** A PNG over this many bytes is decoded to try it as JPEG (a photo saved as PNG). */
const PNG_TRY_JPEG = 600_000;
/** Pictures larger than this many pixels are left out rather than decoded (64 megapixels). */
const MAX_DECODE_PIXELS = 64_000_000;

export function prepareImage(bytes: Uint8Array, maxSide: number, formula = false): Prepared {
  const info = sniff(bytes);
  const { width: w, height: h } = info;
  if (info.type === "avif")
    return { ok: false, reason: "avif (not converted)", width: w, height: h };
  if (info.type === "svg") return { ok: false, reason: "svg (prepared apart)" };
  if (info.type !== "jpeg" && info.type !== "png" && info.type !== "gif" && info.type !== "webp")
    return { ok: false, reason: `format ${info.type}` };
  if (!w || !h) return { ok: false, reason: "unreadable" };
  if (w <= 2 || h <= 2) return { ok: false, reason: "tracking pixel", width: w, height: h };
  if (!formula && w < 48 && h < 48) return { ok: false, reason: "tiny", width: w, height: h };
  if (!formula && Math.min(w, h) <= 8) return { ok: false, reason: "spacer", width: w, height: h };
  const big = Math.max(w, h) > maxSide;
  // A GIF within the limits is kept as it is (animation included); a bigger one keeps its
  // first frame, downscaled and stored as PNG or JPEG.
  const gifFrame = info.type === "gif" && (big || bytes.length > MAX_BYTES_AS_IS);
  if (info.type === "gif" && !gifFrame)
    return { ok: true, image: { mediaType: "image/gif", bytes, width: w, height: h } };
  const needs =
    big ||
    bytes.length > MAX_BYTES_AS_IS ||
    (info.type === "png" && bytes.length > PNG_TRY_JPEG) ||
    (info.type === "jpeg" && info.cmyk) ||
    info.type === "webp";
  if (!needs) {
    return {
      ok: true,
      image: {
        mediaType: info.type === "jpeg" ? "image/jpeg" : "image/png",
        bytes,
        width: w,
        height: h,
      },
    };
  }
  // Decoding needs 4 bytes a pixel: a picture past this would take hundreds of megabytes.
  if (w * h > MAX_DECODE_PIXELS)
    return { ok: false, reason: "too many pixels", width: w, height: h };
  let rgba: Rgba;
  try {
    rgba =
      info.type === "jpeg"
        ? decodeJpeg(bytes)
        : info.type === "gif"
          ? decodeGifFirstFrame(bytes)
          : info.type === "webp"
            ? decodeWebp(bytes)
            : decodePng(bytes);
  } catch (e) {
    return { ok: false, reason: `decode failed (${(e as Error).message})`, width: w, height: h };
  }
  const s = Math.min(1, maxSide / Math.max(rgba.width, rgba.height));
  const out =
    s < 1
      ? resize(
          rgba,
          Math.max(1, Math.round(rgba.width * s)),
          Math.max(1, Math.round(rgba.height * s)),
        )
      : rgba;
  const note =
    (gifFrame ? "GIF first frame, " : "") +
    (info.type === "webp" ? "WebP → " : "") +
    (s < 1 ? `${w}x${h} → ${out.width}x${out.height}` : "re-encoded");
  if (info.type === "jpeg" || (info.type === "webp" && isOpaque(out))) {
    return {
      ok: true,
      image: {
        mediaType: "image/jpeg",
        bytes: encodeJpeg(out),
        width: out.width,
        height: out.height,
      },
      converted: note,
    };
  }
  return encodePixels(out, note, s === 1 && !gifFrame && info.type === "png" ? bytes : undefined);
}

/**
 * A picture in a format the converter has no decoder of its own for (AVIF), decoded by the
 * caller's `decodeImage` (the browser's, or @napi-rs/canvas in Node), then stored as a WebP is:
 * JPEG when opaque, else PNG, downscaled to `maxSide`. Without a decoder it is dropped, as before.
 */
export async function prepareDecoded(
  bytes: Uint8Array,
  maxSide: number,
  decodeImage: DecodeImage | undefined,
): Promise<Prepared> {
  const info = sniff(bytes);
  const { width: w, height: h } = info;
  const label = info.type.toUpperCase();
  if (!decodeImage)
    return { ok: false, reason: `${info.type} (not converted)`, width: w, height: h };
  if (w && h && w * h > MAX_DECODE_PIXELS)
    return { ok: false, reason: "too many pixels", width: w, height: h };
  let px: Awaited<ReturnType<DecodeImage>>;
  try {
    px = await decodeImage(bytes, info.type);
  } catch (e) {
    return { ok: false, reason: `decode failed (${(e as Error).message})`, width: w, height: h };
  }
  if (!px?.width || !px.height || px.data.length < px.width * px.height * 4)
    return { ok: false, reason: "decode failed", width: w, height: h };
  const rgba: Rgba = {
    width: px.width,
    height: px.height,
    data: new Uint8Array(px.data.buffer, px.data.byteOffset, px.width * px.height * 4),
  };
  if (rgba.width <= 2 || rgba.height <= 2)
    return { ok: false, reason: "tracking pixel", width: rgba.width, height: rgba.height };
  if (rgba.width < 48 && rgba.height < 48)
    return { ok: false, reason: "tiny", width: rgba.width, height: rgba.height };
  const s = Math.min(1, maxSide / Math.max(rgba.width, rgba.height));
  const out =
    s < 1
      ? resize(
          rgba,
          Math.max(1, Math.round(rgba.width * s)),
          Math.max(1, Math.round(rgba.height * s)),
        )
      : rgba;
  const note = `${label} → ${s < 1 ? `${rgba.width}x${rgba.height} → ${out.width}x${out.height}` : "re-encoded"}`;
  if (isOpaque(out))
    return {
      ok: true,
      image: {
        mediaType: "image/jpeg",
        bytes: encodeJpeg(out),
        width: out.width,
        height: out.height,
      },
      converted: note,
    };
  return encodePixels(out, note);
}

/**
 * Pixels stored as PNG, or as JPEG when a PNG over PNG_TRY_JPEG would be more than twice the
 * JPEG (see-through pixels put on white first: a photo saved with an alpha channel). `original`
 * (a PNG of the same pixels) is kept when the new PNG is no smaller.
 * `level` is the PNG deflate effort (see encodePng).
 */
function encodePixels(out: Rgba, note: string, original?: Uint8Array, level: 6 | 9 = 9): Prepared {
  const opaque = isOpaque(out);
  let png = encodePng(out, level);
  if (png.length > PNG_TRY_JPEG) {
    // A photo with an alpha channel (a WebP or PNG saved with one) goes on white, as the page is.
    const jpg = encodeJpeg(opaque ? out : onWhite(out));
    if (jpg.length < png.length / 2)
      return {
        ok: true,
        image: { mediaType: "image/jpeg", bytes: jpg, width: out.width, height: out.height },
        converted: `${note}, PNG → JPEG${opaque ? "" : " on white"}`,
      };
  }
  if (original && png.length > original.length) png = original;
  return {
    ok: true,
    image: { mediaType: "image/png", bytes: png, width: out.width, height: out.height },
    converted: note,
  };
}

export interface ImageRequest {
  url: string;
  w?: number;
  h?: number;
  /** A formula set as a picture: kept however small, and not counted in `maxImages` (W-1810). */
  formula?: boolean;
  /** Smaller copies (the page's srcset), widest first: tried in turn when `url` fails. */
  smaller?: string[];
  /** Larger copies the page links to: tried when `url` gives a thumbnail (images/larger.ts). */
  larger?: string[];
  /** The picture's own page on the site, whose picture may be the larger copy. */
  picturePage?: string;
}

export interface ProcessedImages {
  /** By source URL: the stored image, or why it was dropped. */
  byUrl: Map<string, BookImage | { dropped: string }>;
  images: BookImage[];
  report: ImageReport[];
  bytes: number;
  /** Why SVG pictures stayed SVG, when some did; how many pictures could not be fetched. */
  warnings: string[];
  /** Pictures that could not be fetched, by why, when some could not. */
  notFetched?: PicturesNotFetched;
  /** Fetches one more picture (the cover) with the same manners, in the time that is left. */
  fetchMore: FetchImage;
}

function hash(b: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < b.length; i++) {
    const x = b[i] ?? 0;
    h1 = Math.imul(h1 ^ x, 0x01000193);
    h2 = Math.imul(h2 + x, 0x5bd1e995) ^ (h2 >>> 13);
  }
  return `${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}-${b.length}`;
}

/** Pictures tried whatever room is left in the book, and the share of it that is as good as full. */
const ALWAYS_TRIED = 100;
const FULL_SHARE = 0.95;

const EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/svg+xml": "svg",
} as const;

/** An SVG larger than this (with its pictures inside) is left out: e-readers draw it slowly. */
const MAX_SVG_BYTES = 3_000_000;

/** How SVG pictures are drawn, and where the ones kept as SVG are told. */
export interface SvgDrawing {
  render?: RenderSvg;
  /** Called with why an SVG picture stays SVG (no renderer, or it failed). */
  kept: (why: string) => void;
}

/**
 * An SVG made fit for the book (see src/svg.ts); the pictures it holds are fetched and prepared
 * as any other (downscaled, re-encoded) and put inside it. Then drawn as pixels and stored as any
 * other picture (src/images/rasterize.ts); one that only wraps a picture gives that picture.
 */
export async function prepareSvg(
  bytes: Uint8Array,
  fetchImage: FetchImage | undefined,
  maxSide: number,
  drawing: SvgDrawing,
): Promise<Prepared> {
  const text = new TextDecoder().decode(bytes);
  const got = await prepareSvgMarkup(text, parseHtml, async (url) => {
    if (!fetchImage || TRACKING.test(url)) return undefined;
    try {
      const raw = await fetchImage(url);
      if (!raw?.length) return undefined;
      const p = prepareImage(raw, maxSide);
      if (!p.ok || p.image.mediaType === "image/svg+xml") return undefined;
      return `data:${p.image.mediaType};base64,${base64(p.image.bytes)}`;
    } catch {
      return undefined;
    }
  });
  if ("dropped" in got) return { ok: false, reason: got.dropped };
  const wrapped = wrappedPicture(got.markup, got.width, got.height);
  if (wrapped) {
    const p = prepareImage(dataUrlBytes(wrapped), maxSide);
    if (p.ok)
      return {
        ...p,
        image: { ...p.image, fromSvg: true },
        converted: "SVG of one picture → the picture",
      };
  }
  const drawn = await drawSvg(got.markup, got.width, got.height, maxSide, drawing);
  if (drawn?.ok) return { ...drawn, image: { ...drawn.image, fromSvg: true } };
  const out = new TextEncoder().encode(got.markup);
  if (out.length > MAX_SVG_BYTES) return { ok: false, reason: "svg too large" };
  return {
    ok: true,
    image: { mediaType: "image/svg+xml", bytes: out, width: got.width, height: got.height },
  };
}

/**
 * The SVG drawn on white at twice its size (the longest side at most `maxSide`) and encoded as
 * any other picture; undefined (told to `drawing.kept`) when there is no renderer or it fails.
 */
async function drawSvg(
  markup: string,
  w: number,
  h: number,
  maxSide: number,
  drawing: SvgDrawing,
): Promise<Prepared | undefined> {
  if (!drawing.render) {
    drawing.kept("no SVG renderer");
    return undefined;
  }
  const size = drawSize(w, h, maxSide);
  try {
    const px = await drawing.render(
      sizedMarkup(markup, w, h, size.width, size.height),
      size.width,
      size.height,
    );
    if (!px) {
      drawing.kept("the SVG renderer could not draw it");
      return undefined;
    }
    if (px.width !== size.width || px.height !== size.height)
      throw new Error(`drawn ${px.width}x${px.height}, not ${size.width}x${size.height}`);
    const rgba = onWhite(px);
    if (blank(rgba)) {
      drawing.kept("the SVG renderer drew nothing");
      return undefined;
    }
    // Drawings are large and flat: a faster deflate costs a few per cent of bytes, not seconds.
    return encodePixels(rgba, `SVG → ${size.width}x${size.height}`, undefined, 6);
  } catch (e) {
    drawing.kept(`the SVG renderer failed (${e instanceof Error ? e.message : String(e)})`);
    return undefined;
  }
}

/** How a data URL is named in the report. */
const reportUrl = (url: string) => (/^data:/i.test(url) ? `${url.slice(0, 40)}…` : url);

export async function processImages(
  requests: ImageRequest[],
  fetchImage: FetchImage | undefined,
  limits: Limits,
  renderSvg?: RenderSvg,
  decodeImage?: DecodeImage,
  fetchPage?: FetchPage,
): Promise<ProcessedImages> {
  let pagesLeft = MAX_PICTURE_PAGES;
  const kept = new Map<string, number>();
  const drawing: SvgDrawing = {
    render: renderSvg,
    kept: (why) => kept.set(why, (kept.get(why) ?? 0) + 1),
  };
  const fetcher = new PictureFetcher(fetchImage ?? (async () => null), limits.imageTimeMs);
  const notFetched: PicturesNotFetched = { busy: 0, timeLimit: 0, gone: 0, failed: 0 };
  const byUrl = new Map<string, BookImage | { dropped: string }>();
  const report: ImageReport[] = [];
  const images: BookImage[] = [];
  const unique: ImageRequest[] = [];
  const seen = new Set<string>();
  for (const r of requests) {
    if (seen.has(r.url)) continue;
    seen.add(r.url);
    unique.push(r);
  }
  const todo: ImageRequest[] = [];
  let formulas = 0;
  for (const r of unique) {
    if (
      (!/^data:/i.test(r.url) && TRACKING.test(r.url)) ||
      (r.w !== undefined && r.w <= 2) ||
      (r.h !== undefined && r.h <= 2)
    ) {
      byUrl.set(r.url, { dropped: "tracking" });
      report.push({ url: reportUrl(r.url), status: "dropped", reason: "tracking" });
    } else if (!fetchImage && svgFromDataUrl(r.url) === undefined) {
      byUrl.set(r.url, { dropped: "no fetcher" });
      report.push({ url: reportUrl(r.url), status: "dropped", reason: "no fetcher" });
    } else if (!r.formula && todo.length - formulas >= limits.maxImages) {
      byUrl.set(r.url, { dropped: "image limit" });
      report.push({ url: reportUrl(r.url), status: "dropped", reason: "image limit" });
    } else {
      todo.push(r);
      if (r.formula) formulas++;
    }
  }
  // Fetch and prepare with bounded concurrency; results are used in document order.
  const prepared = new Array<Prepared | undefined>(todo.length);
  // The thumbnail each larger copy replaced (by index), kept in case the copy repeats a picture.
  const thumbs = new Map<number, Prepared>();
  const own = new Set<string>();
  // Pictures the book has no room for are let go as soon as that is known, in page order (the
  // same count as below), so a page of hundreds holds no more than the book's own and the few
  // being read. Past ALWAYS_TRIED pictures, a book as good as full takes no more, and the rest
  // are not fetched. Not past a larger copy, whose place is settled at the end (W-1923).
  const noRoom: Prepared = { ok: false, reason: "size budget" };
  let settled = 0;
  let sure = 0;
  // Bytes of finished pictures behind one that waits for its site.
  let ahead = 0;
  const sizeOf = (p: Prepared | undefined) => (p?.ok ? p.image.bytes.length : 0);
  const sureOf = new Set<string>();
  const full = () => settled >= ALWAYS_TRIED && sure > FULL_SHARE * limits.maxImageBytes;
  const letGo = () => {
    for (; settled < todo.length && prepared[settled]; settled++) {
      if (!full() && thumbs.has(settled)) return;
      ahead -= sizeOf(prepared[settled]);
      if (full()) {
        thumbs.delete(settled);
        prepared[settled] = noRoom;
        continue;
      }
      const p = prepared[settled] as Prepared;
      if (!p.ok) continue;
      const key = hash(p.image.bytes);
      if (sureOf.has(key)) continue;
      if (sure + p.image.bytes.length > limits.maxImageBytes) {
        own.add(key);
        prepared[settled] = noRoom;
      } else {
        sureOf.add(key);
        sure += p.image.bytes.length;
      }
    }
  };
  const done = (i: number, p: Prepared) => {
    prepared[i] = p;
    ahead += sizeOf(p);
    letGo();
  };
  const places = new Places(limits.concurrency, () => ahead > limits.maxImageBytes);
  const get = (url: string) => fetcher.get(url, places);
  // The few picture pages go to the first thumbnails on the page, not to the first that arrive.
  const over = new Set<number>();
  let before = 0;
  const waiting = new Map<number, () => void>();
  const isOver = (i: number) => {
    over.add(i);
    while (over.has(before)) before++;
    for (const [at, go] of waiting)
      if (at <= before || pagesLeft === 0) {
        waiting.delete(at);
        go();
      }
  };
  const allBefore = async (i: number) => {
    if (i > before) await places.without(new Promise((go) => waiting.set(i, go)));
  };
  const prepareOne = async (r: ImageRequest, i: number): Promise<void> => {
    if (full()) {
      prepared[i] = noRoom;
      return;
    }
    // The page's own SVG, sent as a data URL: nothing to fetch.
    const inline = svgFromDataUrl(r.url);
    if (inline !== undefined) {
      const svg = new TextEncoder().encode(inline);
      done(i, await prepareSvg(svg, fetchImage && get, limits.maxImageSide, drawing));
      return;
    }
    if (!fetchImage) return;
    const fetchOne = async (url: string): Promise<Prepared> => {
      let bytes: Uint8Array;
      try {
        bytes = await get(url);
      } catch (e) {
        if (!(e instanceof NotFetched)) throw e;
        return { ok: false, reason: e.message, why: e.why };
      }
      return sniff(bytes).type === "svg"
        ? await prepareSvg(bytes, get, limits.maxImageSide, drawing)
        : sniff(bytes).type === "avif"
          ? await prepareDecoded(bytes, limits.maxImageSide, decodeImage)
          : prepareImage(bytes, limits.maxImageSide, r.formula);
    };
    let p = await fetchOne(r.url);
    // A copy that failed or was too large to fetch (a full-size original over the
    // fetcher's cap): the page's smaller copies in turn, widest first.
    for (const url of r.smaller ?? []) {
      if (p.ok || !/fetch failed|too large/.test(p.reason)) break;
      const q = await fetchOne(url);
      if (q.ok)
        p = { ...q, converted: [`smaller copy ${url}`, q.converted].filter(Boolean).join(", ") };
    }
    // A thumbnail: the larger copy the page offers, when it is the same picture.
    if (
      p.ok &&
      p.image.width < THUMB_WIDTH &&
      !p.image.fromSvg &&
      p.image.mediaType !== "image/svg+xml" &&
      (r.larger?.length || (r.picturePage && fetchPage))
    ) {
      const thumb = pixelsOf(p.image.bytes);
      const tryCopy = async (url: string, via: string): Promise<Prepared | undefined> => {
        if (!thumb) return undefined;
        const q = await fetchOne(url);
        if (!q.ok || q.image.width < thumb.width * LARGER_FACTOR) return undefined;
        const big = pixelsOf(q.image.bytes);
        if (!big || !samePicture(thumb, big, sameStem(r.url, url))) return undefined;
        return { ...q, converted: [`${via} ${url}`, q.converted].filter(Boolean).join(", ") };
      };
      let up: Prepared | undefined;
      for (const url of r.larger ?? []) {
        up = await tryCopy(url, "larger copy");
        if (up) break;
      }
      if (!up && thumb && r.picturePage && fetchPage && pagesLeft > 0) await allBefore(i);
      if (!up && thumb && r.picturePage && fetchPage && pagesLeft > 0) {
        pagesLeft--;
        const html = await fetcher.page(r.picturePage, fetchPage);
        for (const url of html ? await pagePictures(html, r.picturePage, r.url) : []) {
          up = await tryCopy(url, `larger copy from ${r.picturePage}:`);
          if (up) break;
        }
      }
      if (up) {
        thumbs.set(i, p);
        p = up;
      }
    }
    done(i, p);
  };
  const failures: unknown[] = [];
  const running: Array<Promise<void>> = [];
  for (const [i, r] of todo.entries()) {
    await places.take();
    running.push(
      prepareOne(r, i)
        .catch((e) => void failures.push(e))
        .finally(() => {
          isOver(i);
          places.leave();
        }),
    );
  }
  await Promise.all(running);
  if (failures.length > 0) throw failures[0];

  // A larger copy that is a picture the book has already (a gallery's thumbnail of the figure
  // above it, a recipe card's square of the lead photo) would show that picture twice: the
  // thumbnail stays instead.
  prepared.forEach((p, i) => {
    if (p?.ok && !thumbs.has(i)) own.add(hash(p.image.bytes));
  });
  for (const [i, thumb] of [...thumbs].sort((a, b) => a[0] - b[0])) {
    const p = prepared[i];
    if (!p?.ok) continue;
    const key = hash(p.image.bytes);
    if (own.has(key)) prepared[i] = thumb;
    else own.add(key);
  }
  const byHash = new Map<string, BookImage>();
  let total = 0;
  todo.forEach((r, i) => {
    const p = prepared[i] ?? { ok: false, reason: "fetch failed" };
    if (!p.ok) {
      byUrl.set(r.url, { dropped: p.reason });
      if (p.why && p.why !== "tooLarge") notFetched[p.why]++;
      report.push({
        url: reportUrl(r.url),
        status: "dropped",
        reason: p.reason,
        width: p.width,
        height: p.height,
      });
      return;
    }
    const key = hash(p.image.bytes);
    const dup = byHash.get(key);
    if (dup) {
      byUrl.set(r.url, dup);
      report.push({
        url: reportUrl(r.url),
        status: "duplicate",
        type: dup.mediaType,
        width: dup.width,
        height: dup.height,
      });
      return;
    }
    if (total + p.image.bytes.length > limits.maxImageBytes) {
      byUrl.set(r.url, { dropped: "size budget" });
      report.push({ url: reportUrl(r.url), status: "dropped", reason: "size budget" });
      return;
    }
    total += p.image.bytes.length;
    const image: BookImage = {
      ...p.image,
      href: `images/img-${String(images.length + 1).padStart(3, "0")}.${EXT[p.image.mediaType]}`,
    };
    images.push(image);
    byHash.set(key, image);
    byUrl.set(r.url, image);
    report.push({
      url: reportUrl(r.url),
      status: "kept",
      type: image.mediaType,
      width: image.width,
      height: image.height,
      bytes: image.bytes.length,
      converted: p.converted,
    });
  });
  const svgKept = images.filter((i) => i.mediaType === "image/svg+xml").length;
  const warnings =
    svgKept > 0
      ? [
          `${svgKept} SVG picture${svgKept === 1 ? "" : "s"} kept as SVG: ${[...kept.keys()].join("; ")}`,
        ]
      : [];
  const missing = notFetchedWarning(notFetched, limits.imageTimeMs);
  if (missing) warnings.push(missing);
  return {
    byUrl,
    images,
    report,
    bytes: total,
    warnings,
    notFetched: missing ? notFetched : undefined,
    fetchMore: (url) => fetcher.get(url),
  };
}
