// Node helpers: fetching a page and its images with size and time caps, and drawing SVG
// pictures. The converter itself never touches the network; callers pass `nodeImageFetcher()`
// as `fetchImage`, `nodeSvgRenderer()` as `renderSvg` and `nodeImageDecoder()` as
// `decodeImage`.
//
// No SSRF protection here: a server that fetches URLs given by users must resolve and check
// addresses itself before calling these.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { DOMParser } from "linkedom";
import { retryAfterMs } from "./images/failure.ts";
import { flattenSvg } from "./images/flatten.ts";
import { bundledLetters, inFace } from "./images/rasterize.ts";
import type { DecodeImage, FetchImage, FetchPage, PictureFailure, RenderSvg } from "./types.ts";

export interface FetchCaps {
  /** Per request, in milliseconds. */
  timeoutMs: number;
  /** Largest body accepted, in bytes. */
  maxBytes: number;
  userAgent: string;
  accept: string;
}

export const PAGE_CAPS: FetchCaps = {
  timeoutMs: 10_000,
  maxBytes: 5_000_000,
  userAgent:
    "Mozilla/5.0 (compatible; html-to-epub/0.1; +https://github.com/shivanshuag/vermicell-epub)",
  accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
};

/** No WebP or AVIF in Accept: content-negotiating CDNs then send JPEG or PNG. */
export const IMAGE_CAPS: FetchCaps = {
  ...PAGE_CAPS,
  // Lead images on magazine sites are often 3–5 MB PNGs; they are scaled down afterwards.
  maxBytes: 8_000_000,
  accept: "image/jpeg,image/png,image/gif;q=0.9,image/*;q=0.5",
};

export class FetchError extends Error implements PictureFailure {
  /** The HTTP status, when the site answered with an error. */
  readonly status?: number;
  /** How long the site asks to wait (Retry-After), in milliseconds. */
  readonly retryAfterMs?: number;
  constructor(message: string, status?: number, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfter;
  }
}

export async function fetchCapped(
  url: string,
  caps: FetchCaps,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; url: string; type: string }> {
  if (!/^https?:\/\//i.test(url)) throw new FetchError(`not an http(s) URL: ${url}`);
  const timeout = AbortSignal.timeout(caps.timeoutMs);
  const res = await fetch(url, {
    headers: { "user-agent": caps.userAgent, accept: caps.accept },
    redirect: "follow",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new FetchError(
      `HTTP ${res.status} for ${url}`,
      res.status,
      retryAfterMs(res.headers.get("retry-after")),
    );
  }
  const length = Number(res.headers.get("content-length") ?? "0");
  if (length > caps.maxBytes) throw new FetchError(`too large (${length} bytes) for ${url}`);
  const reader = res.body?.getReader();
  if (!reader) throw new FetchError(`no body for ${url}`);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > caps.maxBytes) {
      await reader.cancel();
      throw new FetchError(`over ${caps.maxBytes} bytes: ${url}`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    bytes.set(c, o);
    o += c.length;
  }
  return { bytes, url: res.url || url, type: res.headers.get("content-type") ?? "" };
}

/** Fetches a page and decodes it (charset from the header or a <meta>, UTF-8 by default). */
export async function fetchPage(
  url: string,
  caps: FetchCaps = PAGE_CAPS,
): Promise<{ html: string; url: string }> {
  const r = await fetchCapped(url, caps);
  if (r.type && !/html|xml|text\/plain/i.test(r.type))
    throw new FetchError(`not HTML (${r.type}): ${url}`);
  return { html: decodeHtml(r.bytes, r.type), url: r.url };
}

/**
 * The converter's `fetchPage` (a picture's own page, for its larger copy): the page's HTML,
 * or null when it cannot be fetched or is not a page.
 */
export function nodePageFetcher(caps: FetchCaps = PAGE_CAPS): FetchPage {
  return async (url) => {
    try {
      return (await fetchPage(url, caps)).html;
    } catch {
      return null;
    }
  };
}

export function decodeHtml(bytes: Uint8Array, contentType = ""): string {
  let charset = /charset=([\w-]+)/i.exec(contentType)?.[1];
  if (!charset) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
    charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/**
 * A `fetchImage` for the converter, with caps per image. It throws a `FetchError` when the image
 * does not come (its status and Retry-After, for the converter's retries); null for an address
 * that is not http(s).
 */
export function nodeImageFetcher(caps: FetchCaps = IMAGE_CAPS): FetchImage {
  return async (url, options) => {
    if (!/^https?:\/\//i.test(url)) return null;
    return (await fetchCapped(url, caps, options?.signal)).bytes;
  };
}

/** Wraps a fetcher with a directory cache (hits and misses), so each image is fetched once. */
export function cachedFetcher(dir: string, inner: FetchImage): FetchImage {
  mkdirSync(dir, { recursive: true });
  // Failures are remembered for this process only (a converter retries), not on disk, so a
  // transient error does not stick. A site too busy to answer is not a failure of the image.
  const misses = new Map<string, number>();
  return async (u, options) => {
    const key = createHash("sha1").update(u).digest("hex");
    const file = join(dir, `${key}.bin`);
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
    if ((misses.get(u) ?? 0) >= 2) return null;
    const missed = () => misses.set(u, (misses.get(u) ?? 0) + 1);
    let bytes: Uint8Array | null;
    try {
      bytes = await inner(u, options);
    } catch (e) {
      const status = (e as PictureFailure | null)?.status;
      if (status !== 429 && status !== 503 && !options?.signal?.aborted) missed();
      throw e;
    }
    if (bytes) writeFileSync(file, bytes);
    else missed();
    return bytes;
  };
}

/** The parts of @napi-rs/canvas the SVG renderer uses. */
interface NapiCanvas {
  GlobalFonts: { register(font: Buffer, family: string): unknown };
  Image: new () => { width: number; height: number; src: Buffer };
  loadImage(source: Buffer): Promise<{ width: number; height: number }>;
  createCanvas(
    width: number,
    height: number,
  ): {
    getContext(kind: "2d"): {
      fillStyle: string;
      fillRect(x: number, y: number, w: number, h: number): void;
      drawImage(img: unknown, x: number, y: number, w: number, h: number): void;
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
  };
}

/** The face SVG text is set in (Arimo, SIL OFL 1.1, in fonts/), registered under this name. */
export const SVG_FACE = "H2E Arimo";
const SVG_BOLD_FACE = "H2E Arimo Bold";
/** W-2571: midpoint between the two bundled weights (400 and 700). */
const SVG_BOLD_WEIGHT = 550;
let canvas: NapiCanvas | null | undefined;

function loadCanvas(): NapiCanvas | null {
  if (canvas !== undefined) return canvas;
  try {
    const napi = createRequire(import.meta.url)("@napi-rs/canvas") as NapiCanvas;
    // Canvas 1.2 can use the last registered face for every weight in a namespaced SVG.
    for (const [file, family] of [
      ["Arimo-Regular.woff2", SVG_FACE],
      ["Arimo-Bold.woff2", SVG_BOLD_FACE],
    ] as const)
      napi.GlobalFonts.register(readFileSync(new URL(`../fonts/${file}`, import.meta.url)), family);
    canvas = napi;
  } catch {
    canvas = null;
  }
  return canvas;
}

/**
 * The SVG with its styles as attributes and its markers as shapes (images/flatten.ts), which
 * Skia's SVG module needs: it reads few CSS lengths and draws no markers. As it was when it
 * does not parse as XML.
 */
export function plainSvg(markup: string, setFonts = false): string {
  try {
    const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
    const svg = doc.documentElement as unknown as Element | null;
    if (svg?.localName !== "svg") return markup;
    flattenSvg(svg);
    const flat = svg.toString();
    if (!setFonts) return flat;
    if (!flat.includes("font-weight=")) return inFace(flat, SVG_FACE);
    if (!bundledLetters(flat)) return flat;
    // A family on a child must respect the weight it inherits from the enclosing group.
    for (const el of [svg, ...svg.querySelectorAll("[font-weight], [font-family]")]) {
      const weight = el.closest("[font-weight]")?.getAttribute("font-weight")?.trim() ?? "";
      const bold = /^bold(er)?$/i.test(weight) || Number(weight) >= SVG_BOLD_WEIGHT;
      el.setAttribute("font-family", bold ? SVG_BOLD_FACE : SVG_FACE);
    }
    return svg.toString();
  } catch {
    return markup;
  }
}

/**
 * A `decodeImage` for Node, on @napi-rs/canvas (Skia; an optional dependency): AVIF pictures
 * read to RGBA pixels. Undefined when @napi-rs/canvas is not installed: the converter then
 * drops them, with a link to each.
 */
export function nodeImageDecoder(): DecodeImage | undefined {
  const napi = loadCanvas();
  if (!napi) return undefined;
  return async (bytes) => {
    // The asynchronous loader: an AVIF given to `new Image()` decodes to nothing.
    const img = await napi.loadImage(Buffer.from(bytes));
    const { width, height } = img;
    if (!width || !height) return null;
    const c = napi.createCanvas(width, height).getContext("2d");
    c.drawImage(img, 0, 0, width, height);
    const { data } = c.getImageData(0, 0, width, height);
    return { width, height, data };
  };
}

/**
 * A `renderSvg` for Node, on @napi-rs/canvas (Skia; an optional dependency): the SVG loaded as
 * a picture of the size asked and drawn on white. Its text is set in the bundled Arimo when
 * Arimo holds every letter (so it draws the same with no fonts installed), else in the
 * machine's fonts. Undefined when @napi-rs/canvas is not installed: the converter then keeps
 * SVG as SVG and says so.
 */
export function nodeSvgRenderer(): RenderSvg | undefined {
  const napi = loadCanvas();
  if (!napi) return undefined;
  return async (markup, width, height) => {
    const img = new napi.Image();
    img.width = width;
    img.height = height;
    img.src = Buffer.from(plainSvg(markup, true));
    const c = napi.createCanvas(width, height).getContext("2d");
    c.fillStyle = "#fff";
    c.fillRect(0, 0, width, height);
    c.drawImage(img, 0, 0, width, height);
    const { data } = c.getImageData(0, 0, width, height);
    return { width, height, data };
  };
}
