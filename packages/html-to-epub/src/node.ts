// Node helpers: fetching a page and its images with size and time caps. The converter itself
// never touches the network; callers pass `nodeImageFetcher()` as `fetchImage`.
//
// No SSRF protection here: a server that fetches URLs given by users must resolve and check
// addresses itself before calling these.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FetchImage } from "./types.ts";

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

export class FetchError extends Error {}

export async function fetchCapped(
  url: string,
  caps: FetchCaps,
): Promise<{ bytes: Uint8Array; url: string; type: string }> {
  if (!/^https?:\/\//i.test(url)) throw new FetchError(`not an http(s) URL: ${url}`);
  const res = await fetch(url, {
    headers: { "user-agent": caps.userAgent, accept: caps.accept },
    redirect: "follow",
    signal: AbortSignal.timeout(caps.timeoutMs),
  });
  if (!res.ok) throw new FetchError(`HTTP ${res.status} for ${url}`);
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

/** A `fetchImage` for the converter: caps per image, null on any failure. */
export function nodeImageFetcher(
  caps: FetchCaps = IMAGE_CAPS,
): (url: string) => Promise<Uint8Array | null> {
  return async (url) => {
    try {
      return (await fetchCapped(url, caps)).bytes;
    } catch {
      return null;
    }
  };
}

/** Wraps a fetcher with a directory cache (hits and misses), so each image is fetched once. */
export function cachedFetcher(dir: string, inner: FetchImage): FetchImage {
  mkdirSync(dir, { recursive: true });
  // Failures are remembered for this process only (a converter retries once), not on disk, so
  // a transient error does not stick.
  const misses = new Map<string, number>();
  return async (u) => {
    const key = createHash("sha1").update(u).digest("hex");
    const file = join(dir, `${key}.bin`);
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
    if ((misses.get(u) ?? 0) >= 2) return null;
    const bytes = await inner(u).catch(() => null);
    if (bytes) writeFileSync(file, bytes);
    else misses.set(u, (misses.get(u) ?? 0) + 1);
    return bytes;
  };
}
