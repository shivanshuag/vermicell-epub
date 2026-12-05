import { fileURLToPath } from "node:url";
import { encode as encodeWebp } from "@stacksjs/ts-webp";
import { describe, expect, it } from "vitest";
import { allowed, checkLicences } from "../scripts/check-licences.mts";
import { parseHtml } from "../src/dom.ts";
import { decodeJpeg, decodePng, encodePng, resize } from "../src/images/codec.ts";
import { prepareImage } from "../src/images/process.ts";
import { sniff } from "../src/images/sniff.ts";
import { countWords, humanDate } from "../src/index.ts";
import {
  collectCandidates,
  GENERIC_AUTHOR,
  normaliseDate,
  normaliseLanguage,
  resolveMetadata,
  splitByline,
} from "../src/metadata.ts";
import { bestCandidate, parseSrcset } from "../src/preclean.ts";
import { gif, picture, webp } from "./helpers.ts";

describe("dependency licences", () => {
  it("are all MIT, Apache-2.0, BSD or ISC, embedded files included", () => {
    const entries = checkLicences(fileURLToPath(new URL("..", import.meta.url)));
    expect(entries.map((e) => e.name)).toEqual(
      expect.arrayContaining([
        "@mozilla/readability",
        "linkedom",
        "fflate",
        "jpeg-js",
        "opentype.js",
        "roboto-fontface",
      ]),
    );
    expect(entries.filter((e) => !e.ok)).toEqual([]);
  });
  it("reads SPDX expressions", () => {
    expect(allowed("(MIT OR GPL-3.0)")).toBe(true);
    expect(allowed("MIT AND GPL-3.0")).toBe(false);
    expect(allowed("MPL-2.0")).toBe(false);
    expect(allowed("UNKNOWN")).toBe(false);
  });
});

describe("images", () => {
  it("round-trips PNG", () => {
    const data = new Uint8Array(37 * 23 * 4).map((_, i) => (i * 7) & 255);
    const img = { width: 37, height: 23, data };
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(37);
    expect(Buffer.from(back.data).equals(Buffer.from(data))).toBe(true);
  });
  it("sniffs formats and sizes", () => {
    expect(sniff(picture(300, 200))).toMatchObject({ type: "jpeg", width: 300, height: 200 });
    expect(sniff(picture(64, 50, "png"))).toMatchObject({ type: "png", width: 64, height: 50 });
    expect(sniff(webp())).toMatchObject({ type: "webp", width: 800, height: 600 });
  });
  it("downscales to the longest side", () => {
    const p = prepareImage(picture(3200, 1000), 1600);
    expect(p.ok && p.image).toMatchObject({ width: 1600, height: 500, mediaType: "image/jpeg" });
    if (p.ok) expect(decodeJpeg(p.image.bytes).width).toBe(1600);
    expect(resize({ width: 4, height: 4, data: new Uint8Array(64).fill(200) }, 2, 2).data[0]).toBe(
      200,
    );
  });
  it("converts WebP: opaque to JPEG, with transparency to PNG", () => {
    const rgba = (alpha: number) => {
      const data = new Uint8Array(120 * 80 * 4);
      for (let i = 0; i < 120 * 80; i++) data.set([(i % 120) * 2, (i / 120) * 3, 90, alpha], i * 4);
      return { width: 120, height: 80, data };
    };
    for (const lossless of [false, true]) {
      const opaque = prepareImage(encodeWebp(rgba(255), { lossless, quality: 80 }), 1600);
      expect(opaque).toMatchObject({
        ok: true,
        image: { mediaType: "image/jpeg", width: 120, height: 80 },
      });
    }
    const clear = prepareImage(encodeWebp(rgba(100), { lossless: true }), 1600);
    expect(clear).toMatchObject({ ok: true, image: { mediaType: "image/png" } });
    const big = prepareImage(encodeWebp(rgba(255), { quality: 80 }), 60);
    expect(big).toMatchObject({ ok: true, image: { width: 60, height: 40 } });
  });
  it("drops a broken WebP, tracking pixels and tiny images", () => {
    expect(prepareImage(webp(), 1600)).toMatchObject({ ok: false });
    expect(prepareImage(picture(1, 1, "png"), 1600)).toMatchObject({ ok: false });
    expect(prepareImage(picture(20, 20, "png"), 1600)).toMatchObject({ ok: false });
  });
  it("keeps a small GIF as it is and the first frame of a big one", () => {
    expect(prepareImage(gif(200, 100), 1600)).toMatchObject({
      ok: true,
      image: { mediaType: "image/gif" },
    });
    const p = prepareImage(gif(2000, 60), 1600);
    expect(p.ok && p.image).toMatchObject({ width: 1600, height: 48, mediaType: "image/png" });
    if (!p.ok) return;
    const px = decodePng(p.image.bytes);
    // Stripes: red at the left edge, blue 10 source pixels (8 output pixels) further on.
    expect([...px.data.subarray(0, 3)]).toEqual([255, 0, 0]);
    const at = (12 * 4) | 0;
    expect([...px.data.subarray(at, at + 3)]).toEqual([0, 0, 255]);
  });
  it("picks the widest srcset candidate up to the limit, avoiding WebP", () => {
    const list = parseSrcset(
      "a-400.jpg 400w, a-1600.jpg 1600w, a-3000.jpg 3000w",
      "https://x.example/p/",
    );
    expect(bestCandidate(list)).toBe("https://x.example/p/a-1600.jpg");
    expect(bestCandidate(parseSrcset("b.webp 1200w, b.jpg 800w", "https://x.example/"))).toBe(
      "https://x.example/b.jpg",
    );
    expect(bestCandidate(parseSrcset("c.jpg, c@2x.jpg 2x", "https://x.example/"))).toBe(
      "https://x.example/c@2x.jpg",
    );
  });
});

describe("metadata helpers", () => {
  it("normalises dates and languages", () => {
    expect(normaliseDate("2026-03-04T08:00:00+01:00")).toMatch(/^2026-03-04/);
    expect(normaliseDate("not a date")).toBeUndefined();
    expect(normaliseLanguage("en_us")).toBe("en-US");
    expect(normaliseLanguage("DE")).toBe("de");
    expect(humanDate("2026-11-18T05:00:00Z", "en")).toBe("18 November 2026");
  });
  it("splits bylines", () => {
    expect(splitByline("By Ada Lovelace and Charles Babbage").map((a) => a.name)).toEqual([
      "Ada Lovelace",
      "Charles Babbage",
    ]);
    expect(splitByline("Ann Lee, Bo Kim & Cy Tan").length).toBe(3);
  });
  it("prefers a visible dateline, and a wiki's last edit, and drops generic bylines", async () => {
    const meta = async (head: string, body = "") => {
      const doc = await parseHtml(
        `<html><head>${head}</head><body>${body}<h1>T</h1></body></html>`,
      );
      return resolveMetadata(
        collectCandidates(doc, "https://w.example/a"),
        "https://w.example/a",
        {},
      ).metadata;
    };
    const ld = (o: object) =>
      `<script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", ...o })}</script>`;
    const news = await meta(
      `${ld({ datePublished: "2025-06-28T17:00:00Z" })}<meta name="generator" content="MediaWiki 1.48">`,
      `<p><strong class="published"><span id="publishDate" title="2025-07-10"></span>Thursday, July 10, 2025</strong></p>`,
    );
    expect(news.published).toBe("2025-07-10");
    const wiki = await meta(
      `${ld({ datePublished: "2002-03-06T22:10:49Z", dateModified: "2026-11-11T15:09:15Z", author: { "@type": "Organization", name: "Contributors to Wikimedia projects" } })}<meta name="generator" content="MediaWiki 1.48">`,
    );
    expect(wiki.published).toBe("2026-11-11T15:09:15Z");
    expect(wiki.authors).toEqual([]);
    const blog = await meta(
      `${ld({ datePublished: "2017-11-11T00:00:00Z" })}<meta property="article:published_time" content="2021-03-13T00:00:00Z">`,
    );
    expect(blog.published).toBe("2017-11-11T00:00:00Z");
    for (const g of ["Contributors to Wikimedia projects", "Staff", "Example News staff", "admin"])
      expect(GENERIC_AUTHOR.test(g)).toBe(true);
    expect(GENERIC_AUTHOR.test("Ada Staffordshire")).toBe(false);
  });
  it("counts words", () => {
    expect(countWords("It's a river — of some 3.5 km.")).toBe(7);
  });
});
