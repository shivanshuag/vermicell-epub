import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { epubcheckMessages } from "../epubcheck-cache.mts";
import { inputs, work as workRoot } from "../work.mts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const require = createRequire(join(root, "packages/pdf-to-epub/package.json"));
const { unzipSync, strFromU8 } = require("fflate") as typeof import("fflate");
const cache = join(inputs, "langs");
const work = join(workRoot, "langs");
/** Our runs are this checkout's; the baselines are shared. */
const runDir = (conv: keyof typeof CONVERTERS) =>
  join(conv.startsWith("ours") ? work : cache, CONVERTERS[conv]);
const withCheck = !process.argv.includes("--no-epubcheck");
const corpus = JSON.parse(readFileSync(join(root, "bench/pdf/langs/corpus.json"), "utf8")) as {
  books: Array<{ id: string; pages: number; language: string }>;
};

// ---------------------------------------------------------------------------------------------
// Reading an EPUB (copied from bench/pdf/score.mts)

interface Block {
  tag: string;
  text: string;
  file: string;
  /** The block sits in a front-matter section (a title page with its colophon). */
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
    const html = text(item.href)
      .replace(/<head[\s\S]*?<\/head>/i, "")
      .replace(/<[!?][^>]*>/g, ""); // (langs: drop <!DOCTYPE> and <?xml?>)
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

interface Truth {
  language: string;
  chapters: Array<{ title: string; level: number; label?: string }>;
  runningHeads?: { present: boolean; texts: string[] };
  footnotes?: { count: number };
  paragraphs?: Array<{ start: string; end: string }>;
  textFidelity: string[];
  giveUp?: boolean;
  flagExpected?: boolean;
}

/** Letters, marks and digits: what survives spacing and punctuation changes (marks matter here). */
const key = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const CJK_G = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const isCjkLang = (l: string) => /^(zh|ja)/.test(l);

const body = (e: Epub) => e.blocks.filter((b) => b.tag !== "nav");
const allText = (e: Epub) =>
  body(e)
    .map((b) => b.text.normalize("NFC"))
    .join("\n");

function fidelity(e: Epub, t: Truth) {
  const cjk = isCjkLang(t.language);
  const squash = (s: string) => (cjk ? s.replace(/\s+/g, "") : s.replace(/\s+/g, " "));
  const hay = squash(allText(e));
  const missing: string[] = [];
  let found = 0;
  let reversed = 0;
  for (const s of t.textFidelity) {
    const n = squash(s.normalize("NFC"));
    if (hay.includes(n)) found++;
    else {
      missing.push(s);
      if (hay.includes([...n].reverse().join(""))) reversed++;
    }
  }
  return { found, of: t.textFidelity.length, reversed, missing };
}

function garble(e: Epub, t: Truth) {
  const text = allText(e);
  const chars = [...text.replace(/\s+/g, "")];
  const latinBook = /^(en|fr|de)/.test(t.language);
  // WP-K: a title page's colophon prints Latin names (the typesetter, the export tool) in a
  // book of another script; they are the page's text, not garbling. Latin letters there are
  // not counted as garbled (broken glyphs still are).
  let latinFront = 0;
  if (!latinBook)
    for (const b of body(e))
      if (b.front)
        latinFront += [...b.text.normalize("NFC")].filter((c) => /[A-Za-z]/.test(c)).length;
  let bad = -latinFront;
  let compat = 0;
  for (const c of chars) {
    const cp = c.codePointAt(0) as number;
    // Kangxi/CJK radicals and Arabic presentation forms: look right, but are not the letters
    if (
      (cp >= 0x2e80 && cp <= 0x2fdf) ||
      (cp >= 0xfb50 && cp <= 0xfdff) ||
      (cp >= 0xfe70 && cp <= 0xfeff)
    )
      compat++;
    if (cp === 0xfffd || (cp >= 0xe000 && cp <= 0xf8ff) || cp < 0x20 || (cp >= 0x7f && cp < 0xa0))
      bad++;
    else if (!latinBook && /[A-Za-z]/.test(c)) bad++;
  }
  // Combining marks with no letter of the same script right before them.
  let orphans = 0;
  let script = 0;
  const re = t.language === "hi" ? /[ऀ-ॿ]/ : t.language === "ar" ? /[؀-ۿ]/ : null;
  if (re) {
    const arr = [...text];
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i] as string;
      if (!re.test(c)) continue;
      script++;
      if (/\p{M}/u.test(c)) {
        const prev = arr[i - 1] ?? " ";
        if (!re.test(prev)) orphans++;
      }
    }
  }
  return {
    garbledPct: chars.length ? (100 * bad) / chars.length : 0,
    compatPct: chars.length ? (100 * compat) / chars.length : 0,
    orphansPer1k: script ? (1000 * orphans) / script : 0,
    chars: chars.length,
  };
}

function cjkSpaces(e: Epub) {
  let spaces = 0;
  let cjk = 0;
  for (const b of body(e)) {
    cjk += (b.text.match(CJK_G) ?? []).length;
    const m = b.text.match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}　-〿＀-￯][   - ]+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}　-〿＀-￯])/gu,
    );
    spaces += m?.length ?? 0;
  }
  return cjk ? (1000 * spaces) / cjk : 0;
}

function chapters(e: Epub, t: Truth) {
  let j = 0;
  let found = 0;
  const missing: string[] = [];
  for (const w of t.chapters) {
    const keys = [w.title, w.label && `${w.label} ${w.title}`]
      .filter(Boolean)
      .map((s) => key(s as string));
    const k = e.nav.findIndex((g, i) => {
      if (i < j) return false;
      const gk = key(g.label);
      return keys.some(
        (wk) => gk === wk || (wk.length >= 2 && gk.endsWith(wk) && gk.length - wk.length <= 8),
      );
    });
    if (k < 0) missing.push(w.title);
    else {
      found++;
      j = k + 1;
    }
  }
  return { found, of: t.chapters.length, missing, navItems: e.nav.length };
}

function paragraphs(e: Epub, t: Truth) {
  const keys = e.blocks.map((b) => key(b.text));
  let intact = 0;
  const bad: string[] = [];
  for (const s of t.paragraphs ?? []) {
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
  return { intact, of: (t.paragraphs ?? []).length, bad };
}

function furniture(e: Epub, t: Truth) {
  const heads = new Set((t.runningHeads?.texts ?? []).map(key).filter((k) => k.length >= 2));
  let headLines = 0;
  let pageNums = 0;
  for (const b of body(e)) {
    if (/^h[1-6]$/.test(b.tag)) continue;
    const k = key(b.text);
    // WP-K: the title page's title is the book title, which the running heads repeat; there
    // it is the page's text, not a leaked head.
    if (heads.has(k) && !b.front) headLines++;
    for (const line of b.text.split("\n")) {
      if (/^\s*[\p{Nd}０-９]{1,4}\s*$/u.test(line)) pageNums++;
    }
    // a head or number glued to the start/end of a paragraph
    for (const h of heads)
      if (k.length > h.length + 20 && (k.startsWith(h) || k.endsWith(h))) headLines++;
  }
  return { headLines, pageNums };
}

function notes(e: Epub, t: Truth) {
  const target = (l: Epub["links"][number]) => {
    const [path, frag] = l.href.split("#");
    const file = path ? resolvePath(l.file, decodeURIComponent(path)) : l.file;
    return frag ? `${file}#${frag}` : file;
  };
  const popups = e.links.filter((l) => l.noteref && e.footnoteIds.has(target(l))).length;
  return { popups, of: t.footnotes?.count ?? 0 };
}

function epubcheckCounts(file: string) {
  const messages = epubcheckMessages(file);
  const errs = messages.filter((m) => m.severity === "ERROR" || m.severity === "FATAL");
  return {
    errors: errs.length,
    warnings: messages.filter((m) => m.severity === "WARNING").length,
    ids: [...new Set(errs.map((m) => m.ID))],
  };
}

const CONVERTERS = {
  "ours-default": "ours-default",
  "ours-cmaps": "ours-cmaps",
} as const;

function runInfo(conv: keyof typeof CONVERTERS, id: string) {
  const dir = runDir(conv);
  if (conv.startsWith("ours")) {
    const p = join(dir, `${id}.report.json`);
    if (!existsSync(p)) return undefined;
    const r = JSON.parse(readFileSync(p, "utf8")) as {
      totalMs: number;
      gaveUp?: { code: string; rule?: string } | null;
      warnings?: unknown[];
      error?: string;
    };
    return {
      ms: r.totalMs,
      gaveUp: r.gaveUp ? `${r.gaveUp.code} (${r.gaveUp.rule ?? ""})` : r.error ? "crash" : null,
      warnings: (r.warnings ?? []).filter((w) =>
        /garbl|letter|font|unicode|encod|text layer/i.test(JSON.stringify(w)),
      ).length,
    };
  }
  const p = join(dir, `${id}.result.json`);
  if (!existsSync(p)) return undefined;
  const row = JSON.parse(readFileSync(p, "utf8")) as { status: string; totalMs: number };
  return { ms: row.totalMs, gaveUp: row.status === "done" ? null : row.status, warnings: 0 };
}

const results: Record<string, Record<string, unknown>> = {};
for (const book of corpus.books) {
  const t = JSON.parse(
    readFileSync(join(root, "bench/pdf/langs/truth", `${book.id}.json`), "utf8"),
  ) as Truth;
  results[book.id] = {};
  for (const conv of Object.keys(CONVERTERS) as (keyof typeof CONVERTERS)[]) {
    const info = runInfo(conv, book.id);
    const file = join(runDir(conv), `${book.id}.epub`);
    if (!info) continue;
    const has = existsSync(file);
    const gaveUp = !!info.gaveUp || !has;
    let giveUpOk: boolean;
    let row: Record<string, unknown> = {
      ms: info.ms,
      gaveUp: info.gaveUp ?? (has ? null : "no epub"),
    };
    if (has) {
      const e = readEpub(new Uint8Array(readFileSync(file)));
      const f = fidelity(e, t);
      const g = garble(e, t);
      row = {
        ...row,
        fidelity: f,
        ...g,
        cjkSpacesPer1k: isCjkLang(t.language) ? cjkSpaces(e) : undefined,
        chapters: chapters(e, t),
        paragraphs: paragraphs(e, t),
        footnotes: notes(e, t),
        furniture: furniture(e, t),
        epubcheck: withCheck ? epubcheckCounts(file) : undefined,
      };
      giveUpOk = t.giveUp
        ? false
        : t.flagExpected
          ? info.warnings > 0 || f.found / Math.max(1, f.of) >= 0.8
          : true;
    } else {
      giveUpOk = !!t.giveUp || !!t.flagExpected;
    }
    row.giveUpOk = giveUpOk;
    results[book.id][conv] = row;
    void gaveUp;
  }
}

writeFileSync(join(work, "results.json"), `${JSON.stringify(results, null, 1)}\n`);

// Markdown
const pct = (a: number, b: number) => (b ? `${a}/${b}` : "–");
const md: string[] = [
  "# Language corpus: scores",
  "",
  "fid = text-fidelity samples found exactly (NFC, logical order); garb = % of non-space chars that are U+FFFD/PUA/control or Latin letters in a non-Latin book; compat = % that are Kangxi/CJK radicals or Arabic presentation forms (look right, wrong letters); orph = combining marks without a base letter per 1000 Devanagari/Arabic chars; sp = spaces between CJK chars per 1000 CJK chars; ch = chapters in the nav; para = paragraph samples intact; fn = footnote pop-ups; furn = running-head + page-number lines left in the text; chk = EPUBCheck errors/warnings; ok = gave up exactly when it should (or, for hi-godan, flagged / kept the text right).",
  "",
  "| book | converter | result | ok | fid | garb % | compat % | orph | sp | ch | para | fn | furn | chk | ms |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
];
for (const [id, convs] of Object.entries(results)) {
  for (const [conv, r] of Object.entries(convs)) {
    const x = r as {
      gaveUp: string | null;
      giveUpOk: boolean;
      ms: number;
      fidelity?: { found: number; of: number; reversed: number };
      garbledPct?: number;
      compatPct?: number;
      orphansPer1k?: number;
      cjkSpacesPer1k?: number;
      chapters?: { found: number; of: number };
      paragraphs?: { intact: number; of: number };
      footnotes?: { popups: number; of: number };
      furniture?: { headLines: number; pageNums: number };
      epubcheck?: { errors: number; warnings: number };
    };
    md.push(
      `| ${id} | ${conv} | ${x.gaveUp ? `gave up: ${x.gaveUp}` : "epub"} | ${x.giveUpOk ? "yes" : "**no**"} | ${
        x.fidelity
          ? `${x.fidelity.found}/${x.fidelity.of}${x.fidelity.reversed ? ` (${x.fidelity.reversed} reversed)` : ""}`
          : "–"
      } | ${x.garbledPct?.toFixed(1) ?? "–"} | ${x.compatPct?.toFixed(1) ?? "–"} | ${x.orphansPer1k?.toFixed(1) ?? "–"} | ${x.cjkSpacesPer1k?.toFixed(1) ?? "–"} | ${
        x.chapters ? pct(x.chapters.found, x.chapters.of) : "–"
      } | ${x.paragraphs ? pct(x.paragraphs.intact, x.paragraphs.of) : "–"} | ${x.footnotes ? pct(x.footnotes.popups, x.footnotes.of) : "–"} | ${
        x.furniture ? `${x.furniture.headLines}+${x.furniture.pageNums}` : "–"
      } | ${x.epubcheck ? `${x.epubcheck.errors}/${x.epubcheck.warnings}` : "–"} | ${x.ms} |`,
    );
  }
}
writeFileSync(join(work, "results.md"), `${md.join("\n")}\n`);
console.log(md.join("\n"));
