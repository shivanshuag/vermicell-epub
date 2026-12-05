// Scores each system's output for every page against the hand-written answer keys in
// bench/articles/truth/<id>.json. Output: bench/.cache/articles/ours/<id>.epub, from
// run.mts.
//
// Every check scores 0..1; a page's score is the mean of the checks that apply to it:
//   title (or an accepted alternate), each author, date (day; month for month-only truths),
//   first and last paragraph present, headings recall, image count (min/max of found and
//   expected), captions present, code-block count and snippets inside <pre>, data-table count,
//   pop-up notes (min/max; plain links do not count), and each must-not-contain phrase absent.
// News pages (pages.json set "news") are scored for our two inputs instead: the server's HTML
// ("fetch") and the DOM after scripts ("rendered", what a bookmarklet sends). They also check
// middle paragraphs, that no block in the book is live ad or promo text (AD_LINE), each
// page-specific ad/promo phrase (adText), and, for pages that should not convert (paywall stub,
// gallery without prose), that the converter gave up.
//
//   node bench/articles/score.mts [--detail]   → prints a table, writes bench/.work/articles/scores.json

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const req = createRequire(join(repo, "packages/html-to-epub/package.json"));
const { parseHTML } = req("linkedom") as typeof import("linkedom");
const { unzipSync } = req("fflate") as typeof import("fflate");
const cache = join(repo, "bench/.cache/articles");

interface Truth {
  id: string;
  title: string;
  titleAlt?: string[];
  authors: string[] | null;
  date: string | null;
  first: string;
  last: string;
  headings: string[];
  images: number;
  captions: string[];
  code: number;
  codeSnippets: string[];
  tables: number;
  footnotes: number;
  mustNotContain: string[];
  /** Paragraphs from the middle of the article (text not lost). */
  middle?: string[];
  /** Phrases from ad, promo, newsletter and related boxes seen on the live page. */
  adText?: string[];
  /** The page should give up (paywall stub, gallery with no prose, a block page). */
  giveUp?: boolean;
}

/** What a system produced for one page, reduced to what the checks look at. */
interface Output {
  gaveUp?: string;
  title: string;
  authors: string[];
  date: string;
  html: string;
  images?: number;
}

const norm = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function unzip(file: string): Record<string, string> {
  const z = unzipSync(new Uint8Array(readFileSync(file)));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(z))
    if (/\.(x?html?|opf)$/.test(k)) out[k] = new TextDecoder().decode(v);
  return out;
}

function fromOpf(opf: string) {
  const all = (t: string) =>
    [...opf.matchAll(new RegExp(`<dc:${t}[^>]*>([^<]*)</dc:${t}>`, "g"))].map((m) =>
      (m[1] ?? "").replace(/&amp;/g, "&").trim(),
    );
  return { title: all("title")[0] ?? "", authors: all("creator"), date: all("date")[0] ?? "" };
}

function ours(id: string): Output | null {
  const f = join(cache, "ours", `${id}.epub`);
  const report = join(cache, "ours", `${id}.report.json`);
  if (!existsSync(f) && existsSync(report)) {
    const r = JSON.parse(readFileSync(report, "utf8")) as { gaveUp?: { code: string } };
    return { gaveUp: r.gaveUp?.code ?? "gave up", title: "", authors: [], date: "", html: "" };
  }
  if (!existsSync(f)) return null;
  const z = unzip(f);
  const opf = Object.entries(z).find(([k]) => k.endsWith(".opf"))?.[1] ?? "";
  return { ...fromOpf(opf), html: z["OEBPS/article.xhtml"] ?? "" };
}

interface Check {
  name: string;
  score: number;
  note?: string;
}

/** A whole block that is ad, promo or furniture text, not article prose. */
const AD_LINE =
  /^(advertisement|advertisement - scroll to continue|ad|sponsored( content| by .*)?|paid (post|content)|promoted( content| stories)?|read more:.*|related:.*|related (articles|stories|content|coverage)|recommended( for you| stories| videos)?|more from .*|you may also like|you might also like|most (read|popular|viewed)|trending( now| stories)?|sign up .*newsletter.*|.*newsletter sign[- ]?up.*|subscribe( now| today| to .*)?|get (our|the) .*newsletter.*|by (clicking|subscribing|signing up).*|(we use )?cookies?.*(accept|consent|settings).*|accept (all )?cookies|outbrain|taboola|feeds by outbrain|around the web|from our partners|watch:.*|listen to this article|skip advertisement|story continues below.*|continue reading( below)?)$/i;

function adLeaks(body: Element): string[] {
  const out: string[] = [];
  for (const el of body.querySelectorAll("p, li, h2, h3, h4, h5, h6, div, span, figcaption, a")) {
    const own = el.querySelector("p, li, div, h2, h3, h4") ? "" : (el.textContent ?? "");
    const t = own.replace(/\s+/g, " ").trim();
    if (t && t.length < 140 && AD_LINE.test(t.replace(/[.!…»→›]+$/, "").trim())) out.push(t);
  }
  return [...new Set(out)];
}

function score(t: Truth, o: Output): Check[] {
  if (t.giveUp)
    return [{ name: "gives up", score: o.gaveUp ? 1 : 0, note: o.gaveUp ?? "converted" }];
  if (o.gaveUp) return [{ name: "converted", score: 0, note: o.gaveUp }];
  const { document } = parseHTML(`<!doctype html><html><body>${o.html}</body></html>`);
  const body = document.body;
  const text = norm(body.textContent ?? "");
  const checks: Check[] = [];
  const add = (name: string, score: number, note?: string) => checks.push({ name, score, note });
  const ratio = (found: number, want: number) =>
    found === want ? 1 : Math.min(found, want) / Math.max(found, want);

  const titles = [t.title, ...(t.titleAlt ?? [])].map(norm);
  add("title", titles.includes(norm(o.title)) ? 1 : 0, o.title);
  if (t.authors)
    for (const a of t.authors)
      add(`author ${a}`, o.authors.some((x) => norm(x) === norm(a)) ? 1 : 0, o.authors.join("; "));
  if (t.date) add("date", o.date.startsWith(t.date) ? 1 : 0, o.date);
  add("first", text.includes(norm(t.first)) ? 1 : 0);
  add("last", text.includes(norm(t.last)) ? 1 : 0);
  if (t.middle?.length) {
    const found = t.middle.filter((m) => text.includes(norm(m)));
    add("middle", found.length / t.middle.length, `${found.length}/${t.middle.length}`);
  }
  if (t.headings.length) {
    const hs = [...body.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((h) =>
      norm(h.textContent ?? "")
        .replace(/\[edit\]/g, "")
        .trim(),
    );
    const found = t.headings.filter((h) => hs.some((x) => x === norm(h) || x.includes(norm(h))));
    add("headings", found.length / t.headings.length, `${found.length}/${t.headings.length}`);
  }
  // The cover and the title card are not article images.
  const imgs = [...body.querySelectorAll("img")].filter(
    (i) => !/cover/.test(i.getAttribute("src") ?? ""),
  );
  add("images", ratio(imgs.length, t.images), `${imgs.length}/${t.images}`);
  if (t.captions.length) {
    const found = t.captions.filter((c) => text.includes(norm(c)));
    add("captions", found.length / t.captions.length, `${found.length}/${t.captions.length}`);
  }
  const pres = [...body.querySelectorAll("pre")];
  add("code", ratio(pres.length, t.code), `${pres.length}/${t.code}`);
  if (t.codeSnippets.length) {
    const code = norm(pres.map((p) => p.textContent).join("\n"));
    const found = t.codeSnippets.filter((c) => code.includes(norm(c)));
    add("code text", found.length / t.codeSnippets.length);
  }
  // A wide table written as one block per row counts as a table.
  const tables = body.querySelectorAll("table, div.table-rows").length;
  add("tables", ratio(tables, t.tables), `${tables}/${t.tables}`);
  if (t.footnotes) {
    const notes = [...body.querySelectorAll("*")].filter(
      (e) => e.getAttribute("epub:type") === "footnote",
    ).length;
    add("notes", ratio(notes, t.footnotes), `${notes}/${t.footnotes}`);
  }
  for (const m of t.mustNotContain) add(`no "${m}"`, text.includes(norm(m)) ? 0 : 1);
  for (const m of t.adText ?? []) add(`no ad "${m}"`, text.includes(norm(m)) ? 0 : 1);
  if (t.adText) {
    const leaks = adLeaks(body);
    add("no ad lines", leaks.length ? 0 : 1, leaks.slice(0, 5).join(" | "));
  }
  return checks;
}

const systems = { ours } as const;
const newsSystems = {
  fetch: (id: string) => ours(`${id}@raw`),
  rendered: (id: string) => ours(`${id}@rendered`),
} as const;
const ids = readdirSync(join(repo, "bench/articles/truth"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.replace(/\.json$/, ""));
const pageList = (
  JSON.parse(readFileSync(join(repo, "bench/articles/pages.json"), "utf8")) as {
    pages: { id: string; set?: string }[];
  }
).pages;
const order = pageList.map((p) => p.id);
const news = new Set(pageList.filter((p) => p.set === "news").map((p) => p.id));
ids.sort((a, b) => order.indexOf(a) - order.indexOf(b));

const detail = process.argv.includes("--detail");
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const results: Record<string, Record<string, { score: number; checks: Check[] } | null>> = {};
const pad = (s: string, n: number) => s.padEnd(n);
console.log(`${pad("page", 22)} ${["ours"].map((s) => pad(s, 12)).join("")}`);
const totals: Record<string, number[]> = { ours: [] };
const newsTotals: Record<string, number[]> = { fetch: [], rendered: [] };
let newsHeader = false;
for (const id of ids) {
  if (news.has(id) && !newsHeader) {
    newsHeader = true;
    console.log(
      `${pad("mean", 22)} ${Object.values(totals)
        .map((a) => pad(mean(a).toFixed(2), 12))
        .join("")}\n\n${pad("news page", 22)} ${pad("fetch", 12)}${pad("rendered", 12)}`,
    );
  }
  const truth = JSON.parse(
    readFileSync(join(repo, "bench/articles/truth", `${id}.json`), "utf8"),
  ) as Truth;
  results[id] = {};
  const row: string[] = [];
  const sys = news.has(id) ? newsSystems : systems;
  const tot = news.has(id) ? newsTotals : totals;
  for (const [name, get] of Object.entries(sys)) {
    const out = get(id);
    if (!out) {
      results[id][name] = null;
      row.push(pad("-", 12));
      continue;
    }
    const checks = score(truth, out);
    const s = checks.reduce((a, c) => a + c.score, 0) / checks.length;
    results[id][name] = { score: s, checks };
    tot[name]?.push(s);
    row.push(pad(s.toFixed(2), 12));
    if (detail)
      for (const c of checks.filter((c) => c.score < 1))
        console.log(`    ${id} ${name} ${c.name}: ${c.score.toFixed(2)} ${c.note ?? ""}`);
  }
  console.log(`${pad(id, 22)} ${row.join("")}`);
}
console.log(
  `${pad("mean", 22)} ${Object.values(newsHeader ? newsTotals : totals)
    .map((a) => pad(mean(a).toFixed(2), 12))
    .join("")}`,
);
mkdirSync(join(repo, "bench/.work/articles"), { recursive: true });
writeFileSync(
  join(repo, "bench/.work/articles/scores.json"),
  `${JSON.stringify(results, null, 2)}\n`,
);
