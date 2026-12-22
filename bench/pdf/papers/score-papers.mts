import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { epubcheckMessages } from "../epubcheck-cache.mts";
import { inputs, work as workRoot } from "../work.mts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const require = createRequire(join(root, "packages/pdf-to-epub/package.json"));
const { unzipSync, strFromU8 } = require("fflate") as typeof import("fflate");
const cache = join(inputs, "papers");
const work = join(workRoot, "papers");
const args = process.argv.slice(2);
const withCheck = !args.includes("--no-epubcheck");
const verbose = args.includes("--verbose");
const onlyArg = args.includes("--only") ? (args[args.indexOf("--only") + 1] ?? "") : "";
const only = onlyArg ? onlyArg.split(",") : [];
const corpus = JSON.parse(readFileSync(join(root, "bench/pdf/papers/corpus.json"), "utf8")) as {
  papers: Array<{ id: string; pages: number; style: string }>;
};
export const CONVERTERS = ["ours", "ours-forced"] as const;
type Conv = (typeof CONVERTERS)[number];
export const epubPath = (conv: Conv, id: string) =>
  conv.startsWith("ours")
    ? join(work, conv, `${id}.epub`)
    : join(cache, "baseline", conv, `${id}.epub`);

// ---------------------------------------------------------------------------------------------
// Reading an EPUB into a stream of items in spine order

interface Item {
  kind: "block" | "img" | "math";
  tag: string;
  text: string;
  file: string;
  /** Enclosing elements (figure, table, aside, nav, li…) at the item. */
  inside: string[];
  /** ids that start at or inside this item. */
  ids: string[];
  /** Sub/superscript markup inside the block. */
  supsub: number;
}
interface Link {
  file: string;
  href: string;
  target: string;
  text: string;
  noteref: boolean;
  item: number;
}
export interface Epub {
  items: Item[];
  nav: Array<{ label: string; depth: number; target: string }>;
  ids: Map<string, number>;
  links: Link[];
  footnoteIds: Set<string>;
  spineFiles: string[];
  css: string;
}

const BLOCK = new Set(
  "p h1 h2 h3 h4 h5 h6 li div blockquote aside dd dt td th pre section nav figcaption tr body table figure caption".split(
    " ",
  ),
);
const CONTAINERS = new Set([
  "figure",
  "table",
  "aside",
  "nav",
  "li",
  "ol",
  "ul",
  "blockquote",
  "pre",
  "figcaption",
  "math",
  "section",
  "dl",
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
  const out: string[] = [];
  for (const p of (dirOf(base) + href).split("/")) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return out.join("/");
}
const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "s").exec(tag)?.[2];
function target(file: string, href: string): string {
  const [path, frag] = href.split("#");
  const f = path ? resolvePath(file, decodeURIComponent(path)) : file;
  return frag ? `${f}#${frag}` : f;
}

export function readEpub(bytes: Uint8Array): Epub {
  const files = unzipSync(bytes);
  const text = (p: string) => (files[p] ? strFromU8(files[p] as Uint8Array) : "");
  const container = text("META-INF/container.xml");
  const opfPath = attr(/<rootfile\s[^>]*>/.exec(container)?.[0] ?? "", "full-path") ?? "";
  const opf = text(opfPath);
  const manifest = new Map<string, { href: string; props: string; type: string }>();
  for (const m of opf.matchAll(/<item\s[^>]*>/g)) {
    manifest.set(attr(m[0], "id") ?? "", {
      href: resolvePath(opfPath, decodeURIComponent(attr(m[0], "href") ?? "")),
      props: attr(m[0], "properties") ?? "",
      type: attr(m[0], "media-type") ?? "",
    });
  }
  const spine = [...opf.matchAll(/<itemref\s[^>]*>/g)]
    .map((m) => manifest.get(attr(m[0], "idref") ?? ""))
    .filter((m): m is NonNullable<typeof m> => !!m && !m.props.includes("nav"));
  const css = [...manifest.values()]
    .filter((m) => m.type === "text/css")
    .map((m) => text(m.href))
    .join("\n");

  const items: Item[] = [];
  const ids = new Map<string, number>();
  const links: Link[] = [];
  const footnoteIds = new Set<string>();
  for (const item of spine) {
    // XML declarations and doctypes can otherwise become a text block at
    // every chapter boundary, including after the final reference.
    const source = text(item.href);
    const start = source.search(/<body(?:\s|>)/i);
    const html = start >= 0 ? source.slice(start) : source.replace(/<head[\s\S]*?<\/head>/i, "");
    let buf = "";
    let supsub = 0;
    let pendingIds: string[] = [];
    const stack: string[] = [];
    let link: { href: string; noteref: boolean; text: string } | undefined;
    let mathDepth = 0;
    const flush = () => {
      const t = buf
        .replace(/[ \t\r\f\v ]+/g, " ")
        .replace(/ ?\n ?/g, "\n")
        .trim();
      if (t) {
        const tag = [...stack].reverse().find((s) => BLOCK.has(s)) ?? "body";
        items.push({
          kind: "block",
          tag,
          text: t,
          file: item.href,
          inside: stack.filter((s) => CONTAINERS.has(s)),
          ids: pendingIds,
          supsub,
        });
        for (const id of pendingIds) ids.set(`${item.href}#${id}`, items.length - 1);
        pendingIds = [];
      }
      buf = "";
      supsub = 0;
    };
    for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9:]+)([^>]*?)(\/?)>|([^<]+)/g)) {
      if (m[5] !== undefined) {
        const t = decode(m[5]).replace(/\s+/g, " ");
        if (!link?.noteref) buf += t;
        if (link) link.text += t;
        continue;
      }
      const closing = m[1] === "/";
      const name = (m[2] as string).toLowerCase();
      const self = m[4] === "/";
      if (!closing) {
        const id = attr(m[0], "id");
        if (id) {
          pendingIds.push(id);
          // Ids on inline elements map to the block they sit in (set at flush); keep a provisional one.
          ids.set(`${item.href}#${id}`, items.length);
          const et = attr(m[0], "epub:type") ?? "";
          const role = attr(m[0], "role") ?? "";
          if (
            /(footnote|endnote|rearnote)\b/.test(et) ||
            /doc-(foot|end)note/.test(role) ||
            name === "aside"
          )
            footnoteIds.add(`${item.href}#${id}`);
        }
      }
      if (name === "br") {
        buf += "\n";
        continue;
      }
      if (name === "sup" || name === "sub") {
        if (!closing) supsub++;
        continue;
      }
      if (name === "img" || name === "image" || name === "svg") {
        if (closing) continue;
        flush();
        items.push({
          kind: "img",
          tag: name,
          text: attr(m[0], "alt") ?? "",
          file: item.href,
          inside: stack.filter((s) => CONTAINERS.has(s)),
          ids: [],
          supsub: 0,
        });
        if (name === "svg" && !self) stack.push("svg");
        continue;
      }
      if (name === "math") {
        if (!closing) {
          mathDepth++;
          buf += " ";
        } else {
          mathDepth--;
          items.push({
            kind: "math",
            tag: "math",
            text: "",
            file: item.href,
            inside: [],
            ids: [],
            supsub: 0,
          });
        }
        continue;
      }
      if (name === "a") {
        if (!closing) {
          const href = attr(m[0], "href");
          if (href && !self) {
            const et = attr(m[0], "epub:type") ?? "";
            const role = attr(m[0], "role") ?? "";
            link = { href, noteref: /noteref/.test(et) || role === "doc-noteref", text: "" };
          }
        } else if (link) {
          links.push({
            file: item.href,
            href: link.href,
            target: target(item.href, link.href),
            text: link.text.trim(),
            noteref: link.noteref,
            item: items.length,
          });
          link = undefined;
        }
        continue;
      }
      if (!BLOCK.has(name) && !CONTAINERS.has(name)) continue;
      if (BLOCK.has(name)) flush();
      if (closing) {
        const k = stack.lastIndexOf(name);
        if (k >= 0) stack.length = k;
        if (name === "svg") continue;
      } else if (!self) {
        stack.push(name);
        // A table too wide for the screen written as row blocks (W-135) is still the table.
        if (name === "div" && /\bnarrow-table\b/.test(attr(m[0], "class") ?? ""))
          stack.push("table");
      }
    }
    flush();
    void mathDepth;
  }

  const nav: Epub["nav"] = [];
  const navItem = [...manifest.values()].find((m) => m.props.includes("nav"));
  const navHtml = navItem ? text(navItem.href) : "";
  const toc = /<nav[^>]*epub:type=["'][^"']*toc[^"']*["'][^>]*>([\s\S]*?)<\/nav>/.exec(
    navHtml,
  )?.[1];
  if (toc && navItem) {
    let depth = 0;
    let inA = false;
    for (const m of toc.matchAll(/<(\/?)(ol|li|a)\b([^>]*)>|<[^>]+>|([^<]+)/g)) {
      if (m[2] === "ol") depth += m[1] ? -1 : 1;
      else if (m[2] === "a") {
        inA = !m[1];
        if (inA)
          nav.push({ label: "", depth, target: target(navItem.href, attr(m[0], "href") ?? "") });
      } else if (m[4] && inA) (nav.at(-1) as Epub["nav"][number]).label += decode(m[4]);
    }
  } else {
    const ncxItem = [...manifest.values()].find((m) => m.type === "application/x-dtbncx+xml");
    const ncx = ncxItem ? text(ncxItem.href) : "";
    let depth = 0;
    let label = "";
    for (const m of ncx.matchAll(
      /<(\/?)navPoint\b[^>]*>|<text>([\s\S]*?)<\/text>|<content[^>]*src=["']([^"']+)["']/g,
    )) {
      if (m[2] !== undefined) label = decode(m[2]);
      else if (m[3] !== undefined && depth > 0)
        nav.push({ label, depth, target: target(ncxItem?.href ?? "", m[3]) });
      else if (m[3] === undefined) depth += m[1] ? -1 : 1;
    }
  }
  for (const n of nav) n.label = n.label.replace(/\s+/g, " ").trim();
  return { items, nav, ids, links, footnoteIds, spineFiles: spine.map((s) => s.href), css };
}

// ---------------------------------------------------------------------------------------------
// Truth

interface Chapter {
  title: string;
  level: number;
  label: string | null;
  optional?: boolean;
  appendix?: boolean;
}
interface EqSample {
  before: string;
  after: string;
  tag: string;
  want: string;
}
interface Truth {
  id: string;
  title: string;
  titleBlock: { title: string; authors: string[] };
  abstract: { start: string; end: string };
  chapters: Chapter[];
  figures: { count: number; captions: string[] };
  tables: { count: number; captions: string[] };
  footnotes: { count: number };
  references: { count: number | null; starts: string[] };
  displayEquations: { count: number; samples: EqSample[] };
  runningHeads: { present: boolean; texts: string[]; pageNumbers: string };
  arxivStamp: string | null;
  paragraphs: Array<{ start: string; end: string }>;
  hyphens: Array<{ lineEnd: string; nextLineStart: string; correct: string; kind: string }>;
}

const norm = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/­/g, "")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—―−]/g, "-")
    .toLowerCase();
export const key = (s: string) => norm(s).replace(/[^\p{L}\p{N}]+/gu, "");

// ---------------------------------------------------------------------------------------------
// Checks

const isHeading = (it: Item) => it.kind === "block" && /^h[1-6]$/.test(it.tag);
const bodyItems = (e: Epub) => e.items.filter((it) => !it.inside.includes("nav"));

/** Title, authors and abstract present, and before the first numbered section. */
function frontMatter(e: Epub, t: Truth) {
  const items = bodyItems(e);
  const keys = items.map((it) => key(it.text));
  const firstSection = t.chapters.find((c) => c.label);
  const secKey = firstSection ? key(firstSection.title) : "";
  let introAt = items.findIndex((it, i) => isHeading(it) && (keys[i] as string).includes(secKey));
  if (introAt < 0)
    introAt = keys.findIndex((k) => k.length < 80 && k.endsWith(secKey) && secKey.length > 4);
  if (introAt < 0) introAt = Math.min(items.length, 60);
  const titleKey = key(t.titleBlock.title);
  // A title set on two lines may come out as two blocks: accept it across a pair of blocks.
  const titleAt = keys.findIndex(
    (k, i) =>
      k.includes(titleKey.slice(0, 40)) ||
      (k.length < titleKey.length && (k + (keys[i + 1] ?? "")).includes(titleKey.slice(0, 40))),
  );
  const authors = t.titleBlock.authors.map((a) => {
    const ak = key(a.split(" ").at(-1) as string);
    const i = keys.findIndex((k) => k.includes(ak));
    return { author: a, at: i };
  });
  const absStart = key(t.abstract.start);
  const absEnd = key(t.abstract.end);
  const absAt = keys.findIndex((k) => k.includes(absStart));
  const absEndAt = keys.findIndex((k, i) => i >= absAt && k.includes(absEnd));
  return {
    title: titleAt >= 0 && titleAt < introAt,
    titleFirst: titleAt >= 0 && titleAt <= 3,
    authors: authors.filter((a) => a.at >= 0 && a.at < introAt).length,
    authorsOf: authors.length,
    abstract: absAt >= 0 && absAt < introAt,
    // Intact: one block, and not set as hard-broken PDF lines (a <br/> after every line).
    abstractIntact: absAt >= 0 && absAt === absEndAt && !hardLines(items[absAt]?.text ?? ""),
    glued: authors.some(
      (a) =>
        a.at >= 0 &&
        new RegExp(`${key(a.author.split(" ").at(-1) as string)}[0-9*†‡]`, "u").test(
          keys[a.at] as string,
        ),
    ),
  };
}

/** Section headings: found as headings (h1–h6) or in the nav, at the right relative level, label kept. */
function headings(e: Epub, t: Truth) {
  const heads = e.items
    .filter(isHeading)
    .map((h) => ({ k: key(h.text), level: Number(h.tag[1]), text: h.text }));
  const want = t.chapters.filter((c) => !c.optional);
  let asHeading = 0;
  let inNav = 0;
  let labelled = 0;
  let labelsOf = 0;
  const pairs: Array<[number, number]> = [];
  const missing: string[] = [];
  const wrongLevel: string[] = [];
  const used = new Set<number>();
  const navUsed = new Set<number>();
  const navHits: Array<[number, number, number]> = [];
  for (const c of want) {
    const tk = key(c.title);
    const lk = c.label ? key(c.label) : "";
    const match = (k: string) =>
      k === tk ||
      k === lk + tk ||
      (tk.length >= 4 && k.endsWith(tk) && k.length - tk.length <= Math.max(10, lk.length + 9)) ||
      (tk.length >= 12 && k.startsWith(lk + tk.slice(0, 20)));
    const h = heads.findIndex((x, i) => !used.has(i) && match(x.k));
    if (h >= 0) {
      used.add(h);
      asHeading++;
      pairs.push([(heads[h] as { level: number }).level, c.level]);
      if (c.label) {
        labelsOf++;
        if ((heads[h] as { k: string }).k.startsWith(lk)) labelled++;
      }
    } else missing.push(`${c.label ?? ""} ${c.title}`.trim());
    const ni = e.nav.findIndex((n, i) => !navUsed.has(i) && match(key(n.label)));
    if (ni >= 0) {
      inNav++;
      navUsed.add(ni);
      navHits.push([ni, (e.nav[ni] as { depth: number }).depth, c.level]);
    }
  }
  // Nav entries in the printed order (longest increasing run of nav positions) and at the right
  // relative depth: a contents list that is complete but shuffled or flattened reads badly.
  const lis: number[] = [];
  for (const [ni] of navHits) {
    let lo = 0;
    let hi = lis.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if ((lis[m] as number) < ni) lo = m + 1;
      else hi = m;
    }
    lis[lo] = ni;
  }
  const navInOrder = lis.length;
  const noffs = new Map<number, number>();
  for (const [, d, l] of navHits) noffs.set(d - l, (noffs.get(d - l) ?? 0) + 1);
  const noff = [...noffs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const navLevels = navHits.filter(([, d, l]) => d - l === noff).length;
  // Levels are relative: the most common offset between EPUB heading level and section level.
  const offs = new Map<number, number>();
  for (const [h, l] of pairs) offs.set(h - l, (offs.get(h - l) ?? 0) + 1);
  const off = [...offs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  let levels = 0;
  pairs.forEach(([h, l], i) => {
    if (h - l === off) levels++;
    else wrongLevel.push(String(i));
  });
  // Body text wrongly made into headings: headings that match no chapter.
  const spurious = heads.filter((_, i) => !used.has(i)).length;
  return {
    of: want.length,
    asHeading,
    inNav,
    navInOrder,
    navLevels,
    levels,
    labelled,
    labelsOf,
    spurious,
    missing,
  };
}

/** Prose kept as the PDF's lines (three or more forced breaks inside one block) reads as ragged verse. */
function hardLines(text: string): boolean {
  return (text.match(/\n/g) ?? []).length >= 3;
}

function paragraphs(e: Epub, t: Truth) {
  const blocks = e.items.filter((it) => it.kind === "block");
  const keys = blocks.map((it) => key(it.text));
  let intact = 0;
  const bad: string[] = [];
  for (const s of t.paragraphs) {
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
    // A footnote marker or citation number left as text may trail the last word.
    if (end < 0) bad.push(`split: ${s.start} … ${s.end}`);
    else if (hardLines(blocks[i]?.text ?? "")) bad.push(`hard line breaks: ${s.start}`);
    else if (at > 3 || k.length - (end + z.length) > 3) bad.push(`merged: ${s.start}`);
    else intact++;
  }
  return { intact, of: t.paragraphs.length, bad };
}

function hyphens(e: Epub, t: Truth) {
  const all = ` ${e.items.map((b) => norm(b.text).replace(/\s+/g, " ")).join(" ")} `;
  const has = (w: string) =>
    new RegExp(
      `(^|[^\\p{L}\\p{N}-])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}-]|-(?![\\p{L}\\p{N}]))`,
      "u",
    ).test(all);
  let right = 0;
  const wrong: string[] = [];
  for (const s of t.hyphens) {
    const correct = norm(s.correct).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const parts = correct.split("-");
    const a =
      s.kind === "keep"
        ? parts.slice(0, -1).join("-")
        : correct.slice(
            0,
            norm(s.lineEnd)
              .replace(/[^\p{L}\p{N}-]/gu, "")
              .replace(/-$/, "").length,
          );
    const b = s.kind === "keep" ? (parts.at(-1) as string) : correct.slice(a.length);
    const wrongForms =
      s.kind === "join" ? [`${a}-${b}`, `${a} ${b}`] : [`${a}${b}`, `${a} ${b}`, `${a}- ${b}`];
    if (has(correct) && !wrongForms.some(has)) right++;
    else wrong.push(`${s.lineEnd}|${s.nextLineStart}`);
  }
  return { right, of: t.hyphens.length, wrong };
}

/** Running heads, page numbers and the arXiv stamp left in the text. */
function furniture(e: Epub, t: Truth) {
  const items = bodyItems(e).filter((it) => it.kind === "block");
  const skip = 4; // the title block may repeat the running head's words
  let heads = 0;
  for (const it of items.slice(skip)) {
    if (isHeading(it)) continue;
    const s = norm(it.text).replace(/\s+/g, " ");
    for (const h of t.runningHeads.texts) {
      const hn = norm(h).replace(/\s+/g, " ");
      if (hn.length < 6) {
        // Short heads ("SWE-Lancer", "PLOS ONE"): only a block that is the head (plus a page number).
        if (
          new RegExp(`^(\\d+\\s*)?${hn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s*\\d+)?$`).test(s)
        )
          heads++;
      } else heads += s.split(hn).length - 1;
    }
  }
  const pageNumbers =
    items.filter(
      (it) =>
        /^(\d{1,3}|\d{1,3} ?\/ ?\d{1,3})$/.test(it.text.trim()) && !it.inside.includes("table"),
    ).length +
    items.filter(
      (it) => /\b\d{1,3} \/ \d{2,3}\b/.test(it.text) && /PLOS|journal\.pone/.test(it.text),
    ).length;
  const stampKey = t.arxivStamp ? key(t.arxivStamp) : "";
  const stamp = stampKey ? items.filter((it) => key(it.text).includes(stampKey)).length : 0;
  return { heads, pageNumbers, stamp };
}

const near = (items: Item[], i: number, d: number, pred: (it: Item) => boolean) => {
  for (let j = Math.max(0, i - d); j <= Math.min(items.length - 1, i + d); j++)
    if (j !== i && pred(items[j] as Item)) return true;
  return false;
};

/** Figures: pictures in the body, and each caption found and attached (in a <figure> with the
 *  picture, or next to it). Tables: caption found, with a table or picture next to it. */
function floats(e: Epub, t: Truth) {
  const items = bodyItems(e);
  const keys = items.map((it) => key(it.text));
  const imgs = items.filter((it) => it.kind === "img" && !/cover/.test(it.file)).length;
  const tables = items.filter(
    (it) => it.kind === "block" && (it.tag === "td" || it.tag === "th"),
  ).length;
  const tableEls = new Set(
    items.filter((it) => it.inside.includes("table")).map((it) => it.file + it.ids.join()),
  ).size;
  const cap = (c: string, isTable: boolean) => {
    // 30 characters: captions taken from LaTeX lose their inline maths further on. Only text
    // blocks count: an image whose alt text repeats the caption is not the caption.
    const ck = key(c).slice(0, 30);
    const i = keys.findIndex((k, j) => (items[j] as Item).kind === "block" && k.includes(ck));
    if (i < 0) return "missing";
    const it = items[i] as Item;
    const attached = isTable
      ? // A real <table> next to the caption, or the table as an image right beside it. (A
        // flattened table followed by the next figure's image used to pass: seen in plos-llcl.)
        near(items, i, 4, (x) => x.inside.includes("table")) ||
        near(items, i, 2, (x) => x.kind === "img") ||
        it.inside.includes("table")
      : (it.inside.includes("figure") &&
          near(items, i, 4, (x) => x.kind === "img" && x.inside.includes("figure"))) ||
        near(items, i, 3, (x) => x.kind === "img");
    return attached ? "attached" : "loose";
  };
  const figCaps = t.figures.captions.map((c) => cap(c, false));
  const tabCaps = t.tables.captions.map((c) => cap(c, true));
  const count = (xs: string[], v: string) => xs.filter((x) => x === v).length;
  return {
    images: imgs,
    figuresInTruth: t.figures.count,
    figCaptions: {
      attached: count(figCaps, "attached"),
      loose: count(figCaps, "loose"),
      of: figCaps.length,
    },
    tableCells: tables,
    tableEls,
    tabCaptions: {
      attached: count(tabCaps, "attached"),
      loose: count(tabCaps, "loose"),
      of: tabCaps.length,
    },
  };
}

function lcs(a: string, b: string): number {
  if (!a || !b) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++)
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[b.length];
}

/** Display equations: what is between the text before and after each sample. */
function equations(e: Epub, t: Truth) {
  const items = bodyItems(e);
  const out: Array<{ tag: string; verdict: string; detail: string }> = [];
  // One string, items separated, with each item's start offset.
  const starts: number[] = [];
  let s = "";
  for (const it of items) {
    starts.push(s.length);
    s += `${it.kind === "img" ? "\u0001" : it.kind === "math" ? "\u0002" : key(it.text)}\u0000`;
  }
  const itemAt = (pos: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  for (const q of t.displayEquations.samples) {
    const bk = key(q.before).slice(-40);
    const ak = key(q.after).slice(0, 30);
    const b = s.indexOf(bk);
    const a = b >= 0 ? s.indexOf(ak, b + bk.length) : -1;
    if (b < 0 || a < 0) {
      out.push({
        tag: q.tag,
        verdict: "lost",
        detail: b < 0 ? "text before not found" : "text after not found",
      });
      continue;
    }
    const region = s.slice(b + bk.length, a);
    const want = key(q.want);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: \u0000–\u0002 are our own markers
    const got = region.replace(/[\u0000\u0001\u0002]/g, "");
    // biome-ignore lint/suspicious/noControlCharactersInRegex: same markers
    const pieces = region.split("\u0000").filter((x) => x.replace(/[\u0001\u0002]/g, "")).length;
    const order = lcs(want, got) / Math.max(1, want.length);
    const multiset = (() => {
      const m = new Map<string, number>();
      for (const c of got) m.set(c, (m.get(c) ?? 0) + 1);
      let hit = 0;
      for (const c of want) {
        const n = m.get(c) ?? 0;
        if (n > 0) {
          hit++;
          m.set(c, n - 1);
        }
      }
      return hit / Math.max(1, want.length);
    })();
    const iFrom = itemAt(b);
    const iTo = itemAt(a);
    const between = items.slice(iFrom, iTo + 1);
    const supsub = between.reduce((n, it) => n + it.supsub, 0);
    // key() drops operators, so a lost ∫ or Σ would not show in `order`: the operators of the
    // wanted formula must all appear in the text between the anchors (screenshots showed a
    // display "readable" with its integral sign gone).
    const ops = (x: string) =>
      [...x.normalize("NFKC")].filter((c) => /[\p{Sm}∫∑∏√∂∇]/u.test(c) && !/[=+<>−-]/.test(c));
    const pool = ops(between.map((it) => it.text).join(" "));
    const lostSymbols: string[] = [];
    for (const c of ops(q.want)) {
      const j = pool.indexOf(c);
      if (j < 0) lostSymbols.push(c);
      else pool.splice(j, 1);
    }
    let verdict: string;
    if (region.includes("\u0002")) verdict = "mathml";
    else if (region.includes("\u0001") && got.length < want.length * 0.5) verdict = "image";
    else if (got.length > want.length * 4 + 40)
      verdict = "far"; // anchors too far apart: text moved
    else if (order >= 0.75 && pieces <= 2 && lostSymbols.length === 0)
      verdict = "readable"; // the formula plus its number: a third piece is a broken line (a fraction or Σ split up)
    else if (multiset >= 0.6) verdict = "scrambled";
    else verdict = "garbage";
    out.push({
      tag: q.tag,
      verdict,
      detail: `order ${order.toFixed(2)} chars ${multiset.toFixed(2)} pieces ${pieces} sup/sub ${supsub}${lostSymbols.length ? ` lost ${lostSymbols.join("")}` : ""}`,
    });
  }
  return out;
}

function noteLinks(e: Epub, t: Truth) {
  const internal = e.links.filter((l) => !/^[a-z]+:/i.test(l.href));
  const markers = internal.filter((l) => /^[\d*†‡§¶]{1,3}$/.test(l.text));
  const popups = markers.filter((l) => l.noteref && e.footnoteIds.has(l.target)).length;
  return { popups, of: t.footnotes.count };
}

/** Reference list: the items after a References heading up to the next heading. */
function references(e: Epub, t: Truth) {
  const items = bodyItems(e);
  let at = items.findIndex(
    (it) => isHeading(it) && /^(\d+\.?\s*)?(references|bibliography)$/i.test(it.text.trim()),
  );
  let heading = at >= 0;
  if (at < 0)
    at = items.findIndex((it) => /^(\d+\.?\s*)?(references|bibliography)$/i.test(it.text.trim()));
  if (at < 0)
    return {
      found: false,
      heading: false,
      entries: 0,
      of: t.references.count,
      starts: 0,
      startsOf: t.references.starts.length,
      citeLinks: 0,
      falseLinks: 0,
      inRefs: new Set<number>(),
    };
  let end = items.findIndex((it, i) => i > at && isHeading(it));
  if (end < 0) end = items.length;
  const list = items.slice(at + 1, end).filter((it) => it.kind === "block" && it.text.length > 15);
  const startsOk = t.references.starts.filter((s) =>
    list.some((it) => key(it.text).startsWith(key(s))),
  ).length;
  const inRefs = new Set<number>();
  for (let i = at; i < end; i++) inRefs.add(i);
  // Links into the reference list from the text.
  const itemIndex = new Map(items.map((it, i) => [it, i] as const));
  const all = e.items;
  const citeLinks = e.links.filter((l) => {
    if (/^[a-z]+:/i.test(l.href)) return false;
    const ti = e.ids.get(l.target);
    if (ti === undefined) return false;
    const it = all[ti];
    const bi = it ? itemIndex.get(it) : undefined;
    return (
      bi !== undefined &&
      inRefs.has(bi) &&
      !(l.item >= 0 && inRefs.has(itemIndex.get(all[l.item] as Item) ?? -1))
    );
  }).length;
  heading = heading || false;
  // Numbers inside the entries (volume, pages, DOI digits) wrongly made into citation links:
  // seen in plos-llcl ("vol. 54", "5227", "2813967" linked to entries 54, 52, 28…).
  const falseLinks = e.links.filter((l) => {
    if (/^[a-z]+:/i.test(l.href) || !/^\d+$/.test(l.text)) return false;
    const src = l.item >= 0 ? itemIndex.get(all[l.item] as Item) : undefined;
    return src !== undefined && inRefs.has(src);
  }).length;
  return {
    found: true,
    heading,
    entries: list.length,
    of: t.references.count,
    starts: startsOk,
    startsOf: t.references.starts.length,
    citeLinks,
    falseLinks,
    inRefs,
  };
}

function links(e: Epub) {
  const internal = e.links.filter((l) => !/^[a-z]+:/i.test(l.href));
  const dead = internal.filter((l) =>
    l.target.includes("#") ? !e.ids.has(l.target) : !e.spineFiles.includes(l.target),
  ).length;
  const external = e.links.length - internal.length;
  return {
    internal: internal.length,
    dead,
    external,
    navDead: e.nav.filter((n) =>
      n.target.includes("#") ? !e.ids.has(n.target) : !e.spineFiles.includes(n.target),
    ).length,
  };
}

function epubcheck(file: string) {
  const messages = epubcheckMessages(file, ["-q"]);
  const errs = messages.filter((m) => m.severity === "ERROR" || m.severity === "FATAL");
  return {
    errors: errs.length,
    warnings: messages.filter((m) => m.severity === "WARNING").length,
    first: errs.slice(0, 3).map((m) => `${m.ID}: ${m.message.slice(0, 100)}`),
  };
}

/** PDF links (internal, external, citations) counted with pdf.js from the package. */
async function pdfLinks(id: string) {
  const pdfjs = (await import(
    require.resolve("pdfjs-dist/legacy/build/pdf.mjs")
  )) as typeof import("pdfjs-dist");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(readFileSync(join(cache, "corpus", `${id}.pdf`))),
    verbosity: 0,
  }).promise;
  let internal = 0;
  let external = 0;
  let cite = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    for (const a of (await page.getAnnotations()) as Array<{
      subtype: string;
      dest?: unknown;
      url?: string;
    }>) {
      if (a.subtype !== "Link") continue;
      if (a.url) external++;
      else if (a.dest) {
        internal++;
        if (typeof a.dest === "string" && /^cite\./.test(a.dest)) cite++;
      }
    }
  }
  await doc.cleanup?.();
  return { internal, external, cite };
}

function timing(conv: Conv, id: string): { ms?: number; gaveUp?: string } {
  if (conv.startsWith("ours")) {
    const p = join(work, conv, `${id}.report.json`);
    if (!existsSync(p)) return {};
    const r = JSON.parse(readFileSync(p, "utf8")) as {
      totalMs: number;
      gaveUp?: { code: string; rule: string };
      warnings?: string[];
    };
    const forced = (r.warnings ?? [])
      .filter((w) => w.startsWith("forced:"))
      .map((w) => w.split(":")[1]?.trim());
    return {
      ms: r.totalMs,
      gaveUp: r.gaveUp
        ? `${r.gaveUp.rule} ${r.gaveUp.code}`
        : forced.length
          ? `forced past ${forced.join(", ")}`
          : undefined,
    };
  }
  const p = join(cache, "baseline", conv, "results.json");
  if (!existsSync(p)) return {};
  const raw = JSON.parse(readFileSync(p, "utf8")) as unknown;
  const list = (Array.isArray(raw) ? raw : (raw as { results: unknown[] }).results) as Array<
    Record<string, unknown>
  >;
  const r = list.find((x) => x.id === id);
  return r
    ? {
        ms: (r.totalMs ?? r.wallMs ?? r.ms) as number,
        gaveUp: r.status === "done" ? undefined : "failed",
      }
    : {};
}

export function scorePaper(conv: Conv, id: string, check = withCheck) {
  const t = JSON.parse(
    readFileSync(join(root, "bench/pdf/papers/truth", `${id}.json`), "utf8"),
  ) as Truth;
  const time = timing(conv, id);
  const file = epubPath(conv, id);
  if (!existsSync(file)) return { epub: false as const, ...time };
  const e = readEpub(new Uint8Array(readFileSync(file)));
  const refs = references(e, t);
  const { inRefs: _drop, ...refsOut } = refs;
  return {
    epub: true as const,
    ...time,
    front: frontMatter(e, t),
    headings: headings(e, t),
    paragraphs: paragraphs(e, t),
    hyphens: hyphens(e, t),
    furniture: furniture(e, t),
    floats: floats(e, t),
    equations: equations(e, t),
    footnotes: noteLinks(e, t),
    references: refsOut,
    links: links(e),
    epubcheck: check ? epubcheck(file) : undefined,
  };
}
export type PaperScore = ReturnType<typeof scorePaper>;

// ---------------------------------------------------------------------------------------------
// Summary: one 0–100 number per paper and converter, from the parts above (weights in the table).

export function summary(
  s: PaperScore,
): { total: number; parts: Record<string, number> } | undefined {
  if (!s.epub) return undefined;
  const f = (a: number, b: number) => (b ? a / b : 1);
  const eqs = s.equations;
  const eqGood = eqs.filter((q) => ["readable", "image", "mathml"].includes(q.verdict)).length;
  const parts: Record<string, number> = {
    front:
      (Number(s.front.title) +
        f(s.front.authors, s.front.authorsOf) +
        Number(s.front.abstract && s.front.abstractIntact)) /
      3,
    // Half for the contents list (complete, in order, right depth), half for headings in the text.
    headings:
      (f(Math.min(s.headings.navInOrder, s.headings.navLevels), s.headings.of) +
        f(s.headings.asHeading, s.headings.of) *
          (0.5 + 0.5 * f(s.headings.levels, Math.max(1, s.headings.asHeading)))) /
      2,
    paragraphs: f(s.paragraphs.intact, s.paragraphs.of),
    hyphens: f(s.hyphens.right, s.hyphens.of),
    furniture: 1 / (1 + s.furniture.heads + s.furniture.pageNumbers + s.furniture.stamp),
    figures: f(s.floats.figCaptions.attached, s.floats.figCaptions.of),
    tables: f(s.floats.tabCaptions.attached, s.floats.tabCaptions.of),
    equations: f(eqGood, eqs.length),
    footnotes: f(Math.min(s.footnotes.popups, s.footnotes.of), s.footnotes.of),
    references:
      s.references.found && s.references.of
        ? Math.max(0, 1 - Math.abs(s.references.entries - s.references.of) / s.references.of) *
          (1 - Math.min(0.5, (s.references.falseLinks ?? 0) / s.references.of))
        : 0,
    epubcheck: s.epubcheck ? Number(s.epubcheck.errors === 0) : 1,
  };
  const w: Record<string, number> = {
    front: 10,
    headings: 15,
    paragraphs: 15,
    hyphens: 5,
    furniture: 10,
    figures: 10,
    tables: 5,
    equations: 10,
    footnotes: 5,
    references: 10,
    epubcheck: 5,
  };
  let total = 0;
  for (const [k, v] of Object.entries(parts)) total += v * (w[k] as number);
  return { total: Math.round(total), parts };
}

if (import.meta.main) {
  const results: Record<string, Record<string, unknown>> = {};
  const pdf: Record<string, unknown> = {};
  for (const { id } of corpus.papers) {
    if (only.length && !only.includes(id)) continue;
    pdf[id] = await pdfLinks(id);
    results[id] = {};
    for (const conv of CONVERTERS) {
      const s = scorePaper(conv, id);
      (results[id] as Record<string, unknown>)[conv] = { ...s, summary: summary(s) };
      if (verbose && s.epub) console.error(id, conv, JSON.stringify(s));
    }
  }
  const out = { generated: new Date().toISOString(), pdfLinks: pdf, results };
  if (!only.length) writeFileSync(join(work, "results.json"), `${JSON.stringify(out, null, 1)}\n`);
  // Console table
  const pct = (a: number, b: number) => (b ? `${a}/${b}` : "-");
  for (const [id, r] of Object.entries(results)) {
    for (const conv of CONVERTERS) {
      const s = r[conv] as PaperScore & { summary?: { total: number } };
      if (!s.epub) {
        console.log(
          `${id.padEnd(17)} ${conv.padEnd(12)} no EPUB${s.gaveUp ? ` (gave up: ${s.gaveUp})` : ""}`,
        );
        continue;
      }
      const eq = s.equations.map((q) => q.verdict[0]).join("");
      console.log(
        [
          id.padEnd(17),
          conv.padEnd(12),
          `score ${String(s.summary?.total).padStart(3)}`,
          `front ${s.front.title ? "T" : "-"}${s.front.authors}/${s.front.authorsOf}${s.front.abstract ? (s.front.abstractIntact ? "A" : "a") : "-"}`,
          `head ${pct(s.headings.asHeading, s.headings.of)} nav${s.headings.navInOrder} lv${s.headings.levels} lab${s.headings.labelled} +${s.headings.spurious}`.padEnd(
            30,
          ),
          `para ${pct(s.paragraphs.intact, s.paragraphs.of)}`,
          `hy ${pct(s.hyphens.right, s.hyphens.of)}`,
          `furn ${s.furniture.heads}/${s.furniture.pageNumbers}/${s.furniture.stamp}`,
          `img ${s.floats.images} fig ${pct(s.floats.figCaptions.attached, s.floats.figCaptions.of)} tab ${pct(s.floats.tabCaptions.attached, s.floats.tabCaptions.of)}`,
          `eq ${eq || "-"}`,
          `fn ${pct(s.footnotes.popups, s.footnotes.of)}`,
          `refs ${s.references.found ? `${s.references.entries}/${s.references.of}` : "none"} cite ${s.references.citeLinks} bad${s.references.falseLinks ?? 0}`,
          `links ${s.links.internal}i ${s.links.dead}dead`,
          s.epubcheck ? `check ${s.epubcheck.errors}E` : "",
          `${s.ms ?? "-"}ms`,
        ].join("  "),
      );
    }
  }
}
