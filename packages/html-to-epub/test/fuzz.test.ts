// Page shapes: no page may crash the converter. Real saved pages (a corpus in WEB_PAGES_DIR, when
// there is one) are cut into odd shapes (no body, no head, a fragment, a frameset, text
// outside the root, content inside the head, a nested <html>, an empty document, a page that is
// only a script, ...). Each converts to an EPUB or gives up cleanly; the shapes a browser reads
// the same way as the original give the original's outcome.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseHtml } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import type { ConvertResult } from "../src/types.ts";
import { repoRoot } from "./epubcheck.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const inner = (h: string) => /<body[^>]*>([\s\S]*)<\/body>/i.exec(h)?.[1] ?? h;
const headIn = (h: string) => /<head[^>]*>([\s\S]*?)<\/head>/i.exec(h)?.[1] ?? "";

/** Shapes a browser reads as the same page: the outcome must not change. */
const SAME: Record<string, (h: string) => string> = {
  noBody: (h) => h.replace(/<\/?body[^>]*>/gi, ""),
  noHead: (h) => h.replace(/<\/?head[^>]*>/gi, ""),
  noHtml: (h) => h.replace(/<\/?html[^>]*>/gi, ""),
  noHtmlHeadBody: (h) => h.replace(/<\/?(html|head|body)[^>]*>/gi, ""),
  strayText: (h) => `stray words ${h.replace(/<!doctype[^>]*>/i, "")} after`,
  commentsAtRoot: (h) => `<!-- a -->${h}<!-- c -->`,
  xmlDeclaration: (h) => `<?xml version="1.0" encoding="utf-8"?>${h}`,
  nestedHtml: (h) =>
    h
      .replace(/<body([^>]*)>/i, "<body$1><html><head><title>x</title></head><body><div>")
      .replace(/<\/body>/i, "</div></body></html></body>"),
  headSwallowsPage: (h) => h.replace(/<\/head>/i, "<div>").replace(/<body[^>]*>/i, ""),
  divInHead: (h) => h.replace(/<\/head>/i, "<div class=x>header words</div></head>"),
  frameset: (h) =>
    `<html><head>${headIn(h)}</head><frameset><frame src="a.html"><noframes><body>${inner(h)}</body></noframes></frameset></html>`,
};
/** Shapes that may change the outcome but must not crash. */
const ANY: Record<string, (h: string) => string> = {
  fragment: (h) => inner(h),
  textOnly: (h) =>
    inner(h)
      .replace(/<[^>]+>/g, " ")
      .slice(0, 20000),
  framesetOnly: (h) =>
    `<html><head>${headIn(h)}</head><frameset cols="50%,50%"><frame src="a"><frame src="b"></frameset></html>`,
  headOnly: (h) => `<html><head>${headIn(h)}</head></html>`,
  template: (h) =>
    h.replace(/<body([^>]*)>/i, "<body$1><template>").replace(/<\/body>/i, "</template></body>"),
  templateRoot: (h) => `<template>${h}</template>`,
  scriptBody: (h) => `<html><head>${headIn(h)}</head><body><script>var a=1</script></body></html>`,
  twoBodies: (h) => h.replace(/<\/body>/i, `</body><body><p>${"second ".repeat(80)}</p></body>`),
  cutInHalf: (h) => h.slice(0, Math.floor(h.length / 2)),
  noscriptInHead: (h) =>
    h.replace(/<\/head>/i, "<noscript>").replace(/<\/body>/i, "</noscript></body>"),
  afterHtml: (h) => `${h}<div><p>${"tail ".repeat(60)}</p></div>`,
  mathFirst: (h) => `<math><mi>x</mi></math>${inner(h)}`,
  tableRoot: (h) => `<table><tr><td>${inner(h)}</td></tr></table>`,
  orphanEndTags: (h) => `</div></p></html></body>${h}</td></tr>`,
};
const TINY = [
  "",
  "   ",
  "<!DOCTYPE html>",
  "<html></html>",
  "<!-- only a comment -->",
  "just a line of text",
  "<script>var a=1</script>",
  `<svg xmlns="http://www.w3.org/2000/svg"><text>hello</text></svg>`,
  "<template><p>t</p></template>",
  "<frameset><frame src=a></frameset>",
  "<html><body><html><body><p>nested</p></body></html></body></html>",
  "<p>a</p><p>b</p>",
];

const clean = (r: ConvertResult) => {
  expect(r.gaveUp || r.epub).toBeTruthy();
  expect(r.report.warnings.filter((w) => /Internal error|Readability failed/.test(w))).toEqual([]);
};

describe("odd documents", () => {
  it.each(TINY)("%j converts or gives up cleanly", async (html) => {
    clean(await convertHtml({ html, url: "https://site.example/a", now: NOW }));
  });

  it("puts everything into one html > head + body", async () => {
    for (const html of [
      "<p>a</p><p>b</p>",
      "text <b>x</b>",
      "<html><head><title>t</title><div><p>in head</p></div></head><body><p>x</p></body></html>",
      "<math><mi>x</mi></math><p>p1</p>",
      "<html><body><p>a</p></body></html><p>after html</p>",
      "<html><frameset><noframes><p>nf</p></noframes></frameset></html>",
    ]) {
      const doc = await parseHtml(html);
      expect(doc.documentElement.localName).toBe("html");
      expect([...doc.documentElement.children].map((c) => c.localName)).toEqual(["head", "body"]);
      expect(doc.head.querySelector("p, div, math")).toBeNull();
      expect(doc.querySelectorAll("html").length).toBe(1);
    }
    const doc = await parseHtml(
      "<html><head><title>t</title><div><p>in head</p></div></head><body><p>x</p></body></html>",
    );
    expect(doc.body.textContent).toBe("in headx");
    expect(doc.querySelector("title")?.parentNode).toBe(doc.head);
  });
});

// Two pages of every web kind in the saved-page corpus: WEB_PAGES_DIR holds manifest.jsonl
// (id, url, kind, category per line) and web/<id>/{rendered,raw}.html.gz.
const savedPages = process.env.WEB_PAGES_DIR ?? join(repoRoot, "bench/.cache/web-pages");
const manifest = join(savedPages, "manifest.jsonl");
const pages = existsSync(manifest)
  ? (() => {
      const seen = new Map<string, { id: string; url: string }[]>();
      for (const line of readFileSync(manifest, "utf8").split("\n").filter(Boolean)) {
        const e = JSON.parse(line) as { id: string; url: string; kind: string; category: string };
        if (e.kind !== "web") continue;
        const got = seen.get(e.category) ?? [];
        if (got.length < 2 && !got.some((g) => g.id === e.id)) got.push(e);
        seen.set(e.category, got);
      }
      return [...seen.values()].flat();
    })()
  : [];
const read = (id: string) => {
  for (const v of ["rendered", "raw"]) {
    const f = join(savedPages, "web", id, `${v}.html.gz`);
    if (existsSync(f)) return gunzipSync(readFileSync(f)).toString("utf8");
  }
  return undefined;
};

describe.skipIf(pages.length < 30)("real pages in odd shapes", () => {
  // Each page gets four of the same-outcome shapes and two of the others, in turn, so every
  // shape meets several kinds of page and the run stays short.
  const sameNames = Object.keys(SAME);
  const anyNames = Object.keys(ANY);
  it.each(pages.map((p, i) => [p.id, p, i] as const))(
    "%s",
    { timeout: 120_000 },
    async (_id, page, i) => {
      const html = read(page.id);
      if (!html) return;
      const convert = (h: string) => convertHtml({ html: h, url: page.url, now: NOW });
      // An EPUB stays an EPUB; a give-up stays a give-up (an emptied page may give up earlier).
      const kind = (r: ConvertResult) => (r.gaveUp ? "give-up" : "epub");
      const base = kind(await convert(html));
      for (let k = 0; k < 4; k++) {
        const name = sameNames[(i * 4 + k) % sameNames.length] as string;
        const r = await convert((SAME[name] as (h: string) => string)(html));
        clean(r);
        expect(`${name}: ${kind(r)}`).toBe(`${name}: ${base}`);
      }
      for (let k = 0; k < 2; k++) {
        const name = anyNames[(i * 2 + k) % anyNames.length] as string;
        clean(await convert((ANY[name] as (h: string) => string)(html)));
      }
    },
  );
});
