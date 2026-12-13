// Fetches the article's images through the injected fetcher and makes them fit for e-readers:
// JPEG, PNG and GIF are kept (downscaled to the longest side limit, re-encoded when too big);
// WebP is decoded (pure TypeScript, @stacksjs/ts-webp) and stored as JPEG, or PNG when it has
// transparency; AVIF is dropped and replaced by a link to the original (srcset/<picture>
// choice and the Node fetcher's Accept header avoid it where the site offers an alternative).
// SVG (picture files, and the page's own SVG charts sent as data URLs) is kept as SVG, cleaned,
// with the pictures it holds put inside it (src/svg.ts). Tiny images and tracking pixels are
// skipped and identical images are stored once.

import { parseHtml } from "../dom.ts";
import { base64, prepareSvgMarkup, svgFromDataUrl } from "../svg.ts";
import type { FetchImage, ImageReport, Limits } from "../types.ts";
import {
  decodeJpeg,
  decodePng,
  encodeJpeg,
  encodePng,
  isOpaque,
  type Rgba,
  resize,
} from "./codec.ts";
import { decodeGifFirstFrame } from "./gif.ts";
import { sniff } from "./sniff.ts";
import { decodeWebp } from "./webp.ts";

export interface BookImage {
  href: string;
  mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/svg+xml";
  bytes: Uint8Array;
  width: number;
  height: number;
}

export type Prepared =
  | { ok: true; image: Omit<BookImage, "href">; converted?: string }
  | { ok: false; reason: string; width?: number; height?: number };

const TRACKING =
  /(doubleclick\.net|google-analytics\.com|googletagmanager|facebook\.com\/tr|scorecardresearch|quantserve|chartbeat|parsely|pixel\.|\/pixel[./?]|\/beacon|\/track(ing)?[./?]|\/b\/ss\/|bat\.bing|analytics\.|stats\.wp\.com|\/1x1\.|spacer\.gif|blank\.gif|\/clear\.gif|cdn\.substack\.com\/open\?|\/ping\?|feeds\.feedburner)/i;

const MAX_BYTES_AS_IS = 1_500_000;
/** Pictures larger than this many pixels are left out rather than decoded (64 megapixels). */
const MAX_DECODE_PIXELS = 64_000_000;

export function prepareImage(bytes: Uint8Array, maxSide: number): Prepared {
  const info = sniff(bytes);
  const { width: w, height: h } = info;
  if (info.type === "avif")
    return { ok: false, reason: "avif (not converted)", width: w, height: h };
  if (info.type === "svg") return { ok: false, reason: "svg (prepared apart)" };
  if (info.type !== "jpeg" && info.type !== "png" && info.type !== "gif" && info.type !== "webp")
    return { ok: false, reason: `format ${info.type}` };
  if (!w || !h) return { ok: false, reason: "unreadable" };
  if (w <= 2 || h <= 2) return { ok: false, reason: "tracking pixel", width: w, height: h };
  if (w < 48 && h < 48) return { ok: false, reason: "tiny", width: w, height: h };
  if (Math.min(w, h) <= 8) return { ok: false, reason: "spacer", width: w, height: h };
  const big = Math.max(w, h) > maxSide;
  // A GIF within the limits is kept as it is (animation included); a bigger one keeps its
  // first frame, downscaled and stored as PNG or JPEG.
  const gifFrame = info.type === "gif" && (big || bytes.length > 2_000_000);
  if (info.type === "gif" && !gifFrame)
    return { ok: true, image: { mediaType: "image/gif", bytes, width: w, height: h } };
  const needs =
    big ||
    bytes.length > MAX_BYTES_AS_IS ||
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
  const opaque = isOpaque(out);
  let png = encodePng(out);
  if (opaque && png.length > 600_000) {
    const jpg = encodeJpeg(out);
    if (jpg.length < png.length / 2)
      return {
        ok: true,
        image: { mediaType: "image/jpeg", bytes: jpg, width: out.width, height: out.height },
        converted: `${note}, PNG → JPEG`,
      };
  }
  if (png.length > bytes.length && s === 1 && !gifFrame && info.type === "png") png = bytes;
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
}

export interface ProcessedImages {
  /** By source URL: the stored image, or why it was dropped. */
  byUrl: Map<string, BookImage | { dropped: string }>;
  images: BookImage[];
  report: ImageReport[];
  bytes: number;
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

const EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/svg+xml": "svg",
} as const;

/** An SVG larger than this (with its pictures inside) is left out: e-readers draw it slowly. */
const MAX_SVG_BYTES = 3_000_000;

/**
 * An SVG made fit for the book (see src/svg.ts); the pictures it holds are fetched and prepared
 * as any other (downscaled, re-encoded) and put inside it.
 */
async function prepareSvg(
  bytes: Uint8Array,
  fetchImage: FetchImage | undefined,
  maxSide: number,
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
  const out = new TextEncoder().encode(got.markup);
  if (out.length > MAX_SVG_BYTES) return { ok: false, reason: "svg too large" };
  return {
    ok: true,
    image: { mediaType: "image/svg+xml", bytes: out, width: got.width, height: got.height },
  };
}

/** How a data URL is named in the report. */
const reportUrl = (url: string) => (/^data:/i.test(url) ? `${url.slice(0, 40)}…` : url);

export async function processImages(
  requests: ImageRequest[],
  fetchImage: FetchImage | undefined,
  limits: Limits,
): Promise<ProcessedImages> {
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
    } else if (todo.length >= limits.maxImages) {
      byUrl.set(r.url, { dropped: "image limit" });
      report.push({ url: reportUrl(r.url), status: "dropped", reason: "image limit" });
    } else todo.push(r);
  }
  // Fetch and prepare with bounded concurrency; results are used in document order.
  const prepared = new Array<Prepared | undefined>(todo.length);
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const i = next++;
      const r = todo[i];
      if (!r) continue;
      // The page's own SVG, sent as a data URL: nothing to fetch.
      const inline = svgFromDataUrl(r.url);
      if (inline !== undefined) {
        prepared[i] = await prepareSvg(
          new TextEncoder().encode(inline),
          fetchImage,
          limits.maxImageSide,
        );
        continue;
      }
      if (!fetchImage) continue;
      // One retry for a failed fetch.
      let bytes: Uint8Array | null = null;
      let reason = "fetch failed";
      for (let attempt = 0; attempt < 2 && !bytes?.length; attempt++) {
        try {
          bytes = await fetchImage(r.url);
        } catch (e) {
          bytes = null;
          // Too large is final: no retry, and the reason says so.
          if (/too large|over \d+ bytes/.test(String(e))) {
            reason = "too large to fetch";
            break;
          }
        }
      }
      prepared[i] = !bytes?.length
        ? { ok: false, reason }
        : sniff(bytes).type === "svg"
          ? await prepareSvg(bytes, fetchImage, limits.maxImageSide)
          : prepareImage(bytes, limits.maxImageSide);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, limits.concurrency) }, worker));

  const byHash = new Map<string, BookImage>();
  let total = 0;
  todo.forEach((r, i) => {
    const p = prepared[i] ?? { ok: false, reason: "fetch failed" };
    if (!p.ok) {
      byUrl.set(r.url, { dropped: p.reason });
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
  return { byUrl, images, report, bytes: total };
}
