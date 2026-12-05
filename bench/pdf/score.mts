import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { epubcheckMessages } from "./epubcheck-cache.mts";
import { inputs, work } from "./work.mts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(join(root, "packages/pdf-to-epub/package.json"));
const { unzipSync, strFromU8 } = require("fflate") as typeof import("fflate");

const args = process.argv.slice(2);
const which = args.find((a) => !a.startsWith("--") && !a.endsWith(".json")) ?? "all";
const withCheck = args.includes("--epubcheck");
const verbose = args.includes("--verbose");
const jsonOut = args[args.indexOf("--json") + 1];
const corpus = JSON.parse(readFileSync(join(root, "bench/pdf/corpus.json"), "utf8")) as {
  books: Array<{ id: string; pages: number }>;
};
const cache = inputs;

// ---------------------------------------------------------------------------------------------
// Reading an EPUB

interface Block {
  tag: string;
  text: string;
  file: string;
  /** The block sits in a front-matter section (a title page). */
  front?: boolean;
}
interface NavItem {
  label: string;
  depth: number;
}
interface Epub {
  blocks: Block[];
  nav: NavItem[];
  ids: Set<string>;
  links: Array<{ file: string; href: string; text: string; noteref: boolean; index: number }>;
  footnoteIds: Set<string>;
  cover: boolean;
}

const BLOCK = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "div",
  "blockquote",
  "aside",
  "dd",
  "dt",
  "td",
  "th",
  "pre",
  "section",
  "nav",
  "figcaption",
  "tr",
  "body",
  "table",
  "figure",
]);

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "");
function resolvePath(base: string, href: string): string {
  const parts = (dirOf(base) + href).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return out.join("/");
}
const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "s").exec(tag)?.[2];

function readEpub(bytes: Uint8Array): Epub {
  const files = unzipSync(bytes);
  const text = (p: string) => (files[p] ? strFromU8(files[p] as Uint8Array) : "");
  const container = text("META-INF/container.xml");
  const opfPath = attr(/<rootfile\s[^>]*>/.exec(container)?.[0] ?? "", "full-path") ?? "";
  const opf = text(opfPath);
  const manifest = new Map<string, { href: string; props: string; type: string }>();
  for (const m of opf.matchAll(/<item\s[^>]*>/g)) {
    const id = attr(m[0], "id") ?? "";
    manifest.set(id, {
      href: resolvePath(opfPath, decodeURIComponent(attr(m[0], "href") ?? "")),
      props: attr(m[0], "properties") ?? "",
      type: attr(m[0], "media-type") ?? "",
    });
  }
  const coverMeta = /<meta[^>]*name=["']cover["'][^>]*>/.test(opf);
  const cover =
    [...manifest.values()].some((m) => m.props.includes("cover-image")) ||
    (coverMeta && [...manifest.values()].some((m) => m.type.startsWith("image/")));
  const spine = [...opf.matchAll(/<itemref\s[^>]*>/g)]
    .map((m) => manifest.get(attr(m[0], "idref") ?? ""))
    .filter((m): m is NonNullable<typeof m> => !!m && !m.props.includes("nav"));

  const blocks: Block[] = [];
  const ids = new Set<string>();
  const links: Epub["links"] = [];
  const footnoteIds = new Set<string>();
  for (const [p] of Object.entries(files)) {
    if (!/\.(x?html?)$/i.test(p)) continue;
    for (const m of text(p).matchAll(/<[^>]*\sid\s*=\s*["']([^"']+)["'][^>]*>/g)) {
      ids.add(`${p}#${m[1]}`);
      if (
        /epub:type\s*=\s*["'][^"']*(footnote|endnote|rearnote|note)\b/.test(m[0]) ||
        /^<aside/.test(m[0])
      )
        footnoteIds.add(`${p}#${m[1]}`);
    }
  }
  for (const item of spine) {
    const html = text(item.href).replace(/<head[\s\S]*?<\/head>/i, "");
    let buf = "";
    const stack: string[] = [];
    const front = /epub:type\s*=\s*["'][^"']*\bfrontmatter\b/.test(html);
    let link: { href: string; noteref: boolean; text: string } | undefined;
    const flush = () => {
      const t = buf
        .replace(/[ \t\r\f\v ]+/g, " ")
        .replace(/ ?\n ?/g, "\n")
        .trim();
      if (t)
        blocks.push({
          tag: stack.at(-1) ?? "body",
          text: t,
          file: item.href,
          ...(front ? { front } : {}),
        });
      buf = "";
    };
    for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9:]+)([^>]*?)(\/?)>|([^<]+)/g)) {
      if (m[5] !== undefined) {
        const t = decode(m[5]).replace(/\s+/g, " ");
        // A note reference's marker is not part of the sentence it sits in.
        if (!link?.noteref) buf += t;
        if (link) link.text += t;
        continue;
      }
      const closing = m[1] === "/";
      const name = (m[2] as string).toLowerCase();
      const self = m[4] === "/";
      if (name === "br") {
        buf += "\n";
        continue;
      }
      if (name === "a") {
        if (!closing) {
          const href = attr(m[0], "href");
          if (href && !self)
            link = { href, noteref: /noteref/.test(attr(m[0], "epub:type") ?? ""), text: "" };
        } else if (link) {
          links.push({
            file: item.href,
            href: link.href,
            text: link.text.trim(),
            noteref: link.noteref,
            index: blocks.length,
          });
          link = undefined;
        }
        continue;
      }
      if (!BLOCK.has(name)) continue;
      flush();
      if (closing) {
        const k = stack.lastIndexOf(name);
        if (k >= 0) stack.length = k;
      } else if (!self) stack.push(name);
    }
    flush();
  }

  // The table of contents: EPUB 3 nav, else NCX.
  const nav: NavItem[] = [];
  const navItem = [...manifest.values()].find((m) => m.props.includes("nav"));
  const navHtml = navItem ? text(navItem.href) : "";
  const toc = /<nav[^>]*epub:type=["'][^"']*toc[^"']*["'][^>]*>([\s\S]*?)<\/nav>/.exec(
    navHtml,
  )?.[1];
  if (toc) {
    let depth = 0;
    let inA = false;
    for (const m of toc.matchAll(/<(\/?)(ol|li|a)\b[^>]*>|<[^>]+>|([^<]+)/g)) {
      if (m[2] === "ol") depth += m[1] ? -1 : 1;
      else if (m[2] === "a") {
        inA = !m[1];
        if (inA) nav.push({ label: "", depth });
      } else if (m[3] && inA) (nav.at(-1) as NavItem).label += decode(m[3]);
    }
    for (const n of nav) n.label = n.label.replace(/\s+/g, " ").trim();
  } else {
    const ncxItem = [...manifest.values()].find((m) => m.type === "application/x-dtbncx+xml");
    const ncx = ncxItem ? text(ncxItem.href) : "";
    let depth = 0;
    for (const m of ncx.matchAll(/<(\/?)navPoint\b[^>]*>|<text>([\s\S]*?)<\/text>/g)) {
      if (m[2] !== undefined) {
        if (depth > 0) nav.push({ label: decode(m[2]).replace(/\s+/g, " ").trim(), depth });
      } else depth += m[1] ? -1 : 1;
    }
  }
  return { blocks, nav, ids, links, footnoteIds, cover };
}

// ---------------------------------------------------------------------------------------------
// Scoring

const norm = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/­/g, "")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—―]/g, "-")
    .toLowerCase();
/** Letters and digits only: what survives letter-spacing and punctuation changes. */
const key = (s: string) => norm(s).replace(/[^\p{L}\p{N}]+/gu, "");

interface Truth {
  chapters?: Array<{ title: string; level: number; label?: string }>;
  runningHeads?: { present: boolean; texts: string[] };
  footnotes?: { count: number };
  paragraphs?: Array<{ start: string; end: string }>;
  dropCaps?: { firstParagraphs: Array<{ start: string; end: string }> };
  hyphens?: Array<{ lineEnd: string; nextLineStart: string; correct: string; kind: string }>;
  verse?: Array<{ lines: string[] }>;
  printedContents?: boolean;
  cover?: boolean;
  giveUp?: boolean;
}

interface Score {
  chapters?: { found: number; levels: number; of: number; missing: string[] };
  heads?: number;
  pageNumbers?: number;
  paragraphs?: { intact: number; of: number; bad: string[] };
  hyphens?: { right: number; of: number; wrong: string[] };
  verse?: { right: number; of: number };
  footnotes?: { popups: number; linked: number; of: number };
  contents?: { resolved: number; links: number } | "n/a";
  deadLinks?: number;
  cover?: boolean | "n/a";
  giveUp?: boolean;
  ms?: number;
  peakMB?: number;
  epubcheck?: { errors: number; warnings: number };
}

function scoreChapters(epub: Epub, t: Truth): Score["chapters"] {
  const want = t.chapters ?? [];
  let j = 0;
  let found = 0;
  const matched: Array<[number, number]> = [];
  const missing: string[] = [];
  for (const w of want) {
    const keys = [w.title, w.label && `${w.label} ${w.title}`]
      .filter(Boolean)
      .map((s) => key(s as string));
    const k = epub.nav.findIndex((g, i) => {
      if (i < j) return false;
      const gk = key(g.label);
      return keys.some(
        (wk) =>
          gk === wk ||
          (wk.length >= 3 && (gk.endsWith(wk) || (gk.startsWith(wk) && gk.length - wk.length < 4))),
      );
    });
    if (k < 0) {
      missing.push(w.title);
      continue;
    }
    found++;
    matched.push([(epub.nav[k] as NavItem).depth, w.level]);
    j = k + 1;
  }
  // Levels are relative: an outline may wrap the book in "Front Matter" / "Main Matter".
  const offset = Math.min(...matched.map(([d]) => d)) - 1;
  const levels = matched.filter(([d, l]) => d - offset === l).length;
  return { found, levels, of: want.length, missing };
}

const body = (epub: Epub) => epub.blocks.filter((b) => !/^h[1-6]$/.test(b.tag) && b.tag !== "nav");

function scoreHeads(epub: Epub, t: Truth): number {
  const texts = (t.runningHeads?.texts ?? [])
    .map((s) => norm(s).replace(/\s+/g, " ").trim())
    .filter((s) => s.split(" ").length >= 2 && s.length >= 10);
  // The longest first, so a head that contains another counts once.
  texts.sort((a, b) => b.length - a.length);
  let n = 0;
  // WP-K: a title page prints the book title, which the running heads repeat; there it is the
  // page's text, not a leaked head.
  for (const b of body(epub).filter((x) => !x.front)) {
    let s = norm(b.text).replace(/\s+/g, " ");
    for (const h of texts) {
      const parts = s.split(h);
      n += parts.length - 1;
      s = parts.join(" ");
    }
  }
  return n;
}

function scorePageNumbers(epub: Epub): number {
  return body(epub).filter((b) => /^(\d{1,4}|[ivxlcdm]{1,7})\.?$/i.test(b.text.trim())).length;
}

function scoreParagraphs(epub: Epub, t: Truth): Score["paragraphs"] {
  const samples = [...(t.paragraphs ?? []), ...(t.dropCaps?.firstParagraphs ?? [])];
  const keys = epub.blocks.map((b) => key(b.text));
  let intact = 0;
  const bad: string[] = [];
  for (const s of samples) {
    const a = key(s.start);
    const z = key(s.end);
    const i = keys.findIndex((k) => k.includes(a));
    if (i < 0) {
      bad.push(`missing: ${s.start}`);
      continue;
    }
    const k = keys[i] as string;
    const at = k.indexOf(a);
    const end = k.indexOf(z, at);
    if (end < 0) bad.push(`split: ${s.start} … ${s.end}`);
    else if (at > 0 || end + z.length < k.length) bad.push(`merged: ${s.start}`);
    else intact++;
  }
  return { intact, of: samples.length, bad };
}

function scoreHyphens(epub: Epub, t: Truth): Score["hyphens"] {
  const samples = t.hyphens ?? [];
  const all = ` ${epub.blocks.map((b) => norm(b.text).replace(/\s+/g, " ")).join(" ")} `;
  // A dash after the word (normalised to "-") ends it; a hyphen before a letter does not.
  const has = (w: string) =>
    new RegExp(
      `(^|[^\\p{L}\\p{N}-])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}-]|-(?![\\p{L}\\p{N}]))`,
      "u",
    ).test(all);
  let right = 0;
  const wrong: string[] = [];
  for (const s of samples) {
    if (/--$/.test(s.lineEnd)) {
      // A dash at a line end: kept as a dash, and the next paragraph starts afresh.
      const ok =
        all.includes(norm(s.correct).replace(/--$/, "")) &&
        !all.includes(`${norm(s.correct)}${norm(s.nextLineStart).slice(0, 1)}`);
      if (ok) right++;
      else wrong.push(s.lineEnd);
      continue;
    }
    const correct = norm(s.correct).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const a = norm(s.lineEnd)
      .replace(/^[^\p{L}\p{N}]+/u, "")
      .replace(/[-­]+$/u, "");
    const b = (norm(s.nextLineStart).match(/^[\p{L}\p{N}-]+/u)?.[0] ?? "").replace(/^-/, "");
    const wrongForms =
      s.kind === "join" ? [`${a}-${b}`, `${a} ${b}`] : [`${a}${b}`, `${a} ${b}`, `${a}- ${b}`];
    const ok = has(correct) && !wrongForms.some(has);
    if (ok) right++;
    else wrong.push(`${s.lineEnd}|${s.nextLineStart}`);
  }
  return { right, of: samples.length, wrong };
}

function scoreVerse(epub: Epub, t: Truth): Score["verse"] {
  const samples = t.verse ?? [];
  const lines = epub.blocks.flatMap((b) => b.text.split("\n").map(key)).filter(Boolean);
  let right = 0;
  for (const v of samples) {
    const ks = v.lines.map(key);
    const i = lines.findIndex((l) => l === ks[0] || l.endsWith(ks[0] as string));
    if (i >= 0 && ks.every((k, j) => j === 0 || lines[i + j] === k)) right++;
  }
  return { right, of: samples.length };
}

function scoreLinks(epub: Epub, t: Truth) {
  const target = (l: Epub["links"][number]) => {
    const [path, frag] = l.href.split("#");
    const file = path ? resolvePath(l.file, decodeURIComponent(path)) : l.file;
    return frag ? `${file}#${frag}` : file;
  };
  const internal = epub.links.filter((l) => !/^[a-z]+:/i.test(l.href));
  const resolves = (l: Epub["links"][number]) => {
    const t2 = target(l);
    return t2.includes("#") ? epub.ids.has(t2) : epub.blocks.some((b) => b.file === t2);
  };
  const dead = internal.filter((l) => !resolves(l)).length;
  // Notes: a marker link (a number or symbol) into a note element.
  const markers = internal.filter((l) => /^[\d*†‡§¶]{1,3}$/.test(l.text) && !/page/.test(l.href));
  const popups = markers.filter((l) => l.noteref && epub.footnoteIds.has(target(l))).length;
  const linked = markers.filter(
    (l) => resolves(l) && !/^#?ref/.test(l.href.split("#")[1] ?? ""),
  ).length;
  let contents: Score["contents"] = "n/a";
  if (t.printedContents) {
    // The printed contents: links in the first tenth of the book's blocks (not the nav).
    const cut = Math.max(20, Math.floor(epub.blocks.length / 10));
    const front = internal.filter((l) => l.index < cut && !markers.includes(l));
    contents = { resolved: front.filter(resolves).length, links: front.length };
  }
  return { dead, popups, linked, contents };
}

function epubcheckCounts(file: string) {
  const messages = epubcheckMessages(file);
  return {
    errors: messages.filter((m) => m.severity === "ERROR" || m.severity === "FATAL").length,
    warnings: messages.filter((m) => m.severity === "WARNING").length,
  };
}

export function timing(
  conv: string,
  id: string,
): { ms?: number; peakMB?: number; gaveUp?: boolean } {
  if (conv === "ours") {
    const p = join(work, "ours", `${id}.report.json`);
    if (!existsSync(p)) return {};
    const r = JSON.parse(readFileSync(p, "utf8")) as {
      totalMs: number;
      peakRssBytes?: number;
      gaveUp?: unknown;
    };
    return {
      ms: r.totalMs,
      peakMB: r.peakRssBytes ? Math.round(r.peakRssBytes / 1048576) : undefined,
      gaveUp: !!r.gaveUp,
    };
  }
  const p = join(cache, "baseline", conv, "results.json");
  if (!existsSync(p)) return {};
  const raw = JSON.parse(readFileSync(p, "utf8")) as unknown;
  const list = (Array.isArray(raw) ? raw : (raw as { results: unknown[] }).results) as Array<
    Record<string, unknown>
  >;
  const r = list.find((x) => x.id === id);
  if (!r) return {};
  return { ms: (r.totalMs ?? r.ms) as number, gaveUp: r.status !== "done" };
}

function scoreBook(conv: string, id: string): Score | undefined {
  const file =
    conv === "ours"
      ? join(work, "ours", `${id}.epub`)
      : join(cache, "baseline", conv, `${id}.epub`);
  return scoreEpub(id, file, timing(conv, id), withCheck);
}

/**
 * Scores one EPUB against bench/pdf/truth/<id>.json. `time` is what the converter reported;
 * a missing file or `gaveUp` scores as "gave up". Used by compare.mts too.
 */
export function scoreEpub(
  id: string,
  file: string | undefined,
  time: { ms?: number; peakMB?: number; gaveUp?: boolean },
  check = false,
): Score {
  const t = JSON.parse(readFileSync(join(root, "bench/pdf/truth", `${id}.json`), "utf8")) as Truth;
  const gaveUp = time.gaveUp ?? !(file && existsSync(file));
  if (t.giveUp) return { giveUp: gaveUp, ms: time.ms, peakMB: time.peakMB };
  if (!file || !existsSync(file) || gaveUp)
    return { giveUp: true, ms: time.ms, peakMB: time.peakMB };
  const epub = readEpub(new Uint8Array(readFileSync(file)));
  const links = scoreLinks(epub, t);
  return {
    chapters: scoreChapters(epub, t),
    heads: scoreHeads(epub, t),
    pageNumbers: scorePageNumbers(epub),
    paragraphs: scoreParagraphs(epub, t),
    hyphens: scoreHyphens(epub, t),
    verse: scoreVerse(epub, t),
    footnotes: { popups: links.popups, linked: links.linked, of: t.footnotes?.count ?? 0 },
    contents: links.contents,
    deadLinks: links.dead,
    cover: t.cover ? epub.cover : "n/a",
    giveUp: false,
    ms: time.ms,
    peakMB: time.peakMB,
    epubcheck: check ? epubcheckCounts(file) : undefined,
  };
}

export type { Score };

// The CLI runs only when this file is the entry point (compare.mts imports it).
if (import.meta.main) {
  const convs = which === "all" ? ["ours"] : [which];
  const results: Record<string, Record<string, Score | undefined>> = {};
  for (const conv of convs) {
    results[conv] = {};
    for (const { id } of corpus.books) results[conv][id] = scoreBook(conv, id);
  }

  const frac = (a?: number, b?: number) => (b ? `${a}/${b}` : "-");
  const line = (id: string, conv: string, s?: Score) => {
    if (!s) return `${id.padEnd(16)} ${conv.padEnd(8)} (missing)`;
    if (s.chapters === undefined)
      return `${id.padEnd(16)} ${conv.padEnd(8)} gave up: ${s.giveUp ? "yes" : "NO"}  ${s.ms ?? "-"} ms`;
    const c =
      s.contents === "n/a" || !s.contents ? "-" : frac(s.contents.resolved, s.contents.links);
    return [
      id.padEnd(16),
      conv.padEnd(8),
      `ch ${frac(s.chapters.found, s.chapters.of)} lv ${s.chapters.levels}`.padEnd(18),
      `heads ${s.heads} pn ${s.pageNumbers}`.padEnd(15),
      `para ${frac(s.paragraphs?.intact, s.paragraphs?.of)}`.padEnd(11),
      `hy ${frac(s.hyphens?.right, s.hyphens?.of)}`.padEnd(9),
      `verse ${frac(s.verse?.right, s.verse?.of)}`.padEnd(11),
      `notes ${s.footnotes?.popups}/${s.footnotes?.linked}/${s.footnotes?.of}`.padEnd(15),
      `toc ${c}`.padEnd(10),
      `dead ${s.deadLinks}`.padEnd(8),
      `cover ${s.cover === "n/a" ? "-" : s.cover ? "yes" : "NO"}`.padEnd(10),
      `${s.ms ?? "-"} ms${s.peakMB ? ` ${s.peakMB} MB` : ""}`.padEnd(16),
      s.epubcheck ? `check ${s.epubcheck.errors}E ${s.epubcheck.warnings}W` : "",
    ].join(" ");
  };
  for (const { id } of corpus.books) {
    for (const conv of convs) {
      const s = results[conv]?.[id];
      console.log(line(id, conv, s));
      if (verbose && s?.chapters) {
        if (s.chapters.missing.length)
          console.log(`    missing chapters: ${s.chapters.missing.join(" | ")}`);
        for (const b of s.paragraphs?.bad ?? []) console.log(`    ${b}`);
        if (s.hyphens?.wrong.length) console.log(`    hyphens wrong: ${s.hyphens.wrong.join(" ")}`);
      }
    }
  }
  if (jsonOut && args.includes("--json")) writeFileSync(jsonOut, JSON.stringify(results, null, 1));
}
